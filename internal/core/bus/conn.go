package bus

import (
	"errors"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// pongWriteTimeout 是回写传输层 pong 的写上限；pong 是小帧，5s 足够。
const pongWriteTimeout = 5 * time.Second

// pendingCall 是一次在途调用的等待槽。
type pendingCall struct {
	requestID string
	reqID     string
	ch        chan callResult
}

// callResult 是 reader 投递给调用方的一次结果。
type callResult struct {
	reply *Reply
	err   error
}

// connState 是一条 UDS 连接的全部运行态：一个 reader、一把写锁、一张 pending 表。
//
// 所有 pending 读写都在 mu 下；reader 是唯一从连接读字节的 goroutine，
// 因此不需要连接级读 deadline，也不会出现两个调用互相踩超时。
type connState struct {
	bus    *Bus
	conn   net.Conn
	plugin string

	writeMu sync.Mutex
	mu      sync.Mutex
	pending map[string]*pendingCall
	closed  bool
	lastErr error

	// progress 是「当前帧已读字节数」：帧完整读完后归零。
	// 超时路径据此区分「停在帧边界」与「卡在半个帧里」。
	progress atomic.Int64
	done     chan struct{}
}

// newConnState 构造未关闭的连接状态。
func newConnState(bus *Bus, conn net.Conn, plugin string) *connState {
	return &connState{
		bus:     bus,
		conn:    conn,
		plugin:  plugin,
		pending: make(map[string]*pendingCall),
		done:    make(chan struct{}),
	}
}

// register 登记一次在途调用；连接已关闭时返回终止原因。
func (st *connState) register(requestID, reqID string) (*pendingCall, error) {
	st.mu.Lock()
	defer st.mu.Unlock()
	if st.closed {
		return nil, st.terminalErrorLocked()
	}
	pending := &pendingCall{requestID: requestID, reqID: reqID, ch: make(chan callResult, 1)}
	st.pending[requestID] = pending
	return pending, nil
}

// removePending 移除一次在途调用，返回「是否找到」与「移除后是否已无 pending」。
//
// 超时路径必须拿到 found：若响应恰好先一步送达并删除了 pending，就不能把
// 健康连接误判成半帧而关闭。
func (st *connState) removePending(requestID string) (found, last bool) {
	st.mu.Lock()
	defer st.mu.Unlock()
	if _, ok := st.pending[requestID]; ok {
		delete(st.pending, requestID)
		found = true
	}
	return found, len(st.pending) == 0
}

// terminalErrorLocked 返回连接终止原因；调用方须持有 st.mu。
func (st *connState) terminalErrorLocked() error {
	if st.lastErr != nil {
		return st.lastErr
	}
	return errf(pluginapi.E_UPSTREAM, "插件 %s 连接已断开", st.plugin)
}

// write 串行写出一帧；写侧使用 deadline，避免对端不读时无限阻塞。
func (st *connState) write(value any, timeout time.Duration) error {
	select {
	case <-st.done:
		st.mu.Lock()
		err := st.terminalErrorLocked()
		st.mu.Unlock()
		return err
	default:
	}
	st.writeMu.Lock()
	defer st.writeMu.Unlock()
	select {
	case <-st.done:
		st.mu.Lock()
		err := st.terminalErrorLocked()
		st.mu.Unlock()
		return err
	default:
	}
	if err := st.conn.SetWriteDeadline(time.Now().Add(timeout)); err != nil {
		return err
	}
	err := pluginapi.WriteJSON(st.conn, value)
	_ = st.conn.SetWriteDeadline(time.Time{})
	return err
}

// progressReader 统计「当前帧已读字节数」，供超时路径判断是否卡在半个帧里。
type progressReader struct {
	conn     net.Conn
	progress *atomic.Int64
}

// Read 透传读取并累计字节数。
func (r *progressReader) Read(p []byte) (int, error) {
	n, err := r.conn.Read(p)
	if n > 0 {
		r.progress.Add(int64(n))
	}
	return n, err
}

// readLoop 是该连接唯一的读循环，直到连接关闭才退出。
func (st *connState) readLoop() {
	reader := &progressReader{conn: st.conn, progress: &st.progress}
	for {
		st.progress.Store(0)
		payload, err := pluginapi.ReadFrame(reader, pluginapi.MaxFrameSize)
		if err != nil {
			st.fail(err)
			return
		}
		// 帧已完整读出：回到帧边界，之后超时不再视为半帧。
		st.progress.Store(0)
		envelope, err := pluginapi.DecodeFrame(payload)
		if err != nil {
			st.bus.logger.Warn("插件响应不是合法信封，断开连接",
				"plugin_id", st.plugin, "err", err)
			st.fail(errf(pluginapi.E_INVALID, "插件 %s 响应不是合法信封：%v", st.plugin, err))
			return
		}
		switch value := envelope.(type) {
		case *pluginapi.Response:
			st.deliver(value)
		case *pluginapi.Event:
			st.bus.hub.Publish(st.plugin, value)
		case *pluginapi.Ping:
			if err := st.write(&pluginapi.Pong{Type: pluginapi.TypePong, TS: value.TS}, pongWriteTimeout); err != nil {
				st.fail(errf(pluginapi.E_UPSTREAM, "插件 %s 回写 pong 失败：%v", st.plugin, err))
				return
			}
		default:
			st.fail(errf(pluginapi.E_INVALID, "插件 %s 协议违规：收到 %T", st.plugin, envelope))
			return
		}
	}
}

// deliver 把响应投递给对应调用；无法关联的响应（迟到帧）只丢弃、不断连。
func (st *connState) deliver(response *pluginapi.Response) {
	st.mu.Lock()
	pending, ok := st.pending[response.ID]
	if ok {
		delete(st.pending, response.ID)
	}
	st.mu.Unlock()
	if !ok {
		st.bus.logger.Debug("丢弃无法关联的响应帧",
			"plugin_id", st.plugin, "id", response.ID, "req_id", response.ReqID)
		return
	}
	reply, err := replyOf(response, pending.requestID, pending.reqID)
	pending.ch <- callResult{reply: reply, err: err}
}

// fail 收敛连接：标记关闭、清空 pending、回收状态并关闭连接。
//
// 由 reader 读错误、协议违规、写失败与半帧超时调用；重复调用安全。
func (st *connState) fail(cause error) {
	err := st.mapError(cause)
	st.mu.Lock()
	if st.closed {
		st.mu.Unlock()
		return
	}
	st.closed = true
	st.lastErr = err
	pending := st.pending
	st.pending = make(map[string]*pendingCall)
	close(st.done)
	st.mu.Unlock()

	st.bus.dropState(st)
	_ = st.conn.Close()
	for _, call := range pending {
		call.ch <- callResult{err: err}
	}
}

// mapError 把底层错误映射成协议错误；已带错误码的原样透传。
func (st *connState) mapError(cause error) error {
	if cause == nil {
		return errf(pluginapi.E_UPSTREAM, "插件 %s 连接已断开", st.plugin)
	}
	var protocolErr *pluginapi.Error
	if errors.As(cause, &protocolErr) {
		return protocolErr
	}
	if errors.Is(cause, pluginapi.ErrFrameTooLarge) {
		st.bus.logger.Warn("响应帧超过 8 MiB 上限，断开连接",
			"plugin_id", st.plugin, "limit", pluginapi.MaxFrameSize)
		return errf(pluginapi.E_INVALID, "插件 %s 响应帧超过 8 MiB 上限，连接已断开", st.plugin)
	}
	if errors.Is(cause, io.EOF) {
		return errf(pluginapi.E_UPSTREAM, "插件 %s 连接已断开", st.plugin)
	}
	return errf(pluginapi.E_UPSTREAM, "插件 %s 响应读取失败：%v", st.plugin, cause)
}
