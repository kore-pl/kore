package bus

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"

	"github.com/pengtang1024/kore/pkg/pluginapi"
)

// CallFinisher 是连接可选实现的「调用边界收尾」钩子。
//
// 存在的理由：超时路径上 bus 故意不关闭 resident/lazy 连接（迟到帧由 reader
// 丢弃重同步），于是「一次调用已经结束」这件事没有出口。对 oneshot 这类
// **一次调用后必须回收**的连接，回收只能由调用边界驱动：Call 在返回前
// （成功、超时、协议错误一律）回调一次。
//
// 契约：实现即声明该连接**在本次调用后不再复用**（下一次调用由 provider 重新
// 提供新连接）。非一次性连接（resident/lazy）不要实现本接口。
type CallFinisher interface {
	// FinishCall 在本次调用结束时被调用一次；实现必须幂等（响应帧观察与
	// 连接关闭可能已先触发过同一收尾）。
	FinishCall()
}

// Call 转发一次方法调用并等待响应。
//
// reqID 是跨进程追踪标识：非空时原样写入请求帧，插件必须回显；为空时自动生成
// （r-<8 位 hex>）。插件回显不一致或缺 req_id 按协议违规处理（E_INVALID）。
//
// 超时语义：调用级 deadline 只结束本次调用；reader 共享连接，迟到响应按 id
// 丢弃。只有「本次调用移除后已无其他 pending」且 reader 卡在半个帧里时，才弃连接。
func (b *Bus) Call(ctx context.Context, plugin, method string, params json.RawMessage, reqID string) (*Reply, error) {
	if plugin == "" || method == "" {
		return nil, errf(pluginapi.E_INVALID, "插件 id 与方法名不能为空")
	}
	if len(params) == 0 {
		params = json.RawMessage(`{}`)
	}
	timeout := b.timeout(ctx)
	callCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	limiter := b.limiter(plugin)
	if err := limiter.acquire(callCtx); err != nil {
		if callCtx.Err() != nil {
			return nil, b.callEndError(ctx, plugin)
		}
		return nil, err
	}
	defer limiter.release()

	conn, err := b.provider.Ensure(callCtx, plugin)
	if err != nil {
		return nil, err
	}
	if finisher, ok := conn.(CallFinisher); ok {
		defer finisher.FinishCall()
	}
	requestID, err := randomHex(16)
	if err != nil {
		return nil, errf(pluginapi.E_INTERNAL, "生成请求 id 失败：%v", err)
	}
	if reqID == "" {
		reqID = "r-" + requestID[:8]
	}
	state := b.stateFor(conn, plugin)
	pending, err := state.register(requestID, reqID)
	if err != nil {
		return nil, err
	}
	request := &pluginapi.Request{
		Type:      pluginapi.TypeRequest,
		ID:        requestID,
		ReqID:     reqID,
		Method:    method,
		Params:    params,
		TimeoutMS: pluginapi.Timeout(int(timeout / time.Millisecond)),
	}
	if err := state.write(request, timeout); err != nil {
		state.removePending(requestID)
		writeErr := b.writeError(plugin, err)
		state.fail(writeErr)
		return nil, writeErr
	}

	select {
	case result := <-pending.ch:
		return result.reply, result.err
	case <-callCtx.Done():
		found, last := state.removePending(requestID)
		if ctx.Err() != nil {
			return nil, b.callEndError(ctx, plugin)
		}
		// 只有确认请求仍在 pending 里、且它是最后一个在途调用时，半帧才意味着
		// 整条连接不可用；并发场景下别的调用可能正等着同一个帧。
		if found && last && state.progress.Load() > 0 {
			state.fail(errf(pluginapi.E_UPSTREAM,
				"插件 %s 调用超时（帧读取中断，连接已断开）", plugin))
			return nil, errf(pluginapi.E_UPSTREAM,
				"插件 %s 调用超时（帧读取中断，连接已断开）", plugin)
		}
		return nil, errf(pluginapi.E_UPSTREAM, "插件 %s 调用超时", plugin)
	}
}

// callEndError 区分「调用方取消」与「调用超时」，两者都按 E_UPSTREAM 返回。
func (b *Bus) callEndError(ctx context.Context, plugin string) error {
	if ctx.Err() != nil {
		return errf(pluginapi.E_UPSTREAM, "插件 %s 调用被取消", plugin)
	}
	return errf(pluginapi.E_UPSTREAM, "插件 %s 调用超时", plugin)
}

// writeError 把写失败映射成协议错误；连接已给出具体原因时原样透传。
func (b *Bus) writeError(plugin string, err error) error {
	var protocolErr *pluginapi.Error
	if errors.As(err, &protocolErr) {
		return protocolErr
	}
	return errf(pluginapi.E_UPSTREAM, "插件 %s 写请求帧失败：%v", plugin, err)
}

// replyOf 校验响应的 id 与 req_id 并转成 Reply；错误体原样透传。
func replyOf(response *pluginapi.Response, requestID, reqID string) (*Reply, error) {
	if response.ID != requestID {
		return nil, errf(pluginapi.E_INVALID,
			"响应 id=%s 与请求 id=%s 不匹配，连接不再可信", response.ID, requestID)
	}
	if response.ReqID != reqID {
		return nil, errf(pluginapi.E_INVALID,
			"响应未回显 req_id（期望 %s，实际 %q）", reqID, response.ReqID)
	}
	if response.Error != nil {
		return nil, response.Error
	}
	return &Reply{ReqID: response.ReqID, Result: response.Result}, nil
}

// randomHex 生成 n 字节随机数的 hex 串；失败按内核内部错误处理。
func randomHex(n int) (string, error) {
	buf := make([]byte, n)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}
