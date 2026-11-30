package httpapi

import (
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

// invoke 在途字节预算的取值口径（task-89 / b1-real-faults P1）。
//
// 背景：/invoke 允许 8 MiB 请求体，但读取、转发与插件侧各持一份副本，
// 64 MiB cgroup 下两个 7.34 MB 并发请求会先于应用层把内核 OOM kill。
// 这里不做"事后统计"，而是在读 body 前按 Content-Length 预留，用预算把
// 并发在途字节压到 cgroup 能承受的范围内；拒绝是立即 413，不排队。
const (
	// invokeBudgetDefault 是默认预算上限：16 MiB。
	invokeBudgetDefault = 16 << 20
	// invokeBudgetCgroupDivisor 是无 env 覆盖时按 cgroup memory.max 的 1/4 取预算。
	invokeBudgetCgroupDivisor = 4
	// invokeBudgetMaxOverride 是 KORE_INVOKE_BUDGET 允许的最大值：64 MiB。
	invokeBudgetMaxOverride = 64 << 20
	// invokeBudgetEnv 是预算覆盖变量名，单位字节。
	invokeBudgetEnv = "KORE_INVOKE_BUDGET"
	// invokeBudgetChargeFactor 是在途字节放大系数：请求体读入后还要经 bus 转发
	// 给插件，内核侧同时持有「已读 body」与「转发中的 params」两份，故按 2 倍计价。
	// 该系数是准入下限而非 RSS 估算：B1 实测单个 7.34 MB 请求在 64 MiB cgroup 下
	// 峰值约 62 MiB（含插件进程），2 倍仍偏乐观，但足以让两个同尺寸请求互斥。
	invokeBudgetChargeFactor = 2

	// procSelfCgroupPath 是 cgroup v2 归属文件（0::<path>）。
	procSelfCgroupPath = "/proc/self/cgroup"
	// cgroupV2Root 是 cgroup v2 挂载点。
	cgroupV2Root = "/sys/fs/cgroup"
)

// invokeBudget 是进程级在途 invoke 字节预算：并发安全，纯内存，零后台 goroutine（G-19）。
type invokeBudget struct {
	mu       sync.Mutex
	limit    int64
	inFlight int64
}

// newInvokeBudget 解析生效预算并打启动日志（effective budget + 来源）。
// 解析顺序：env 覆盖 > cgroup memory.max/4 > 默认 16 MiB。
func newInvokeBudget() *invokeBudget {
	limit, source := resolveInvokeBudget(os.Getenv, cgroupMemoryMax)
	slog.Info("invoke 在途字节预算", "budget_bytes", limit, "budget_source", source,
		"charge_factor", invokeBudgetChargeFactor)
	return &invokeBudget{limit: limit}
}

// resolveInvokeBudget 计算生效预算与来源；纯函数便于单测。
//
// cgroupMax 返回宿主 cgroup 的 memory.max（ok=false 表示无限额或不可读）。
// env 值非法（非正整数）时只记 WARN 并回退，不阻断启动；超过 64 MiB 截断到上限。
func resolveInvokeBudget(getenv func(string) string, cgroupMax func() (int64, bool)) (int64, string) {
	if raw := strings.TrimSpace(getenv(invokeBudgetEnv)); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			if n > invokeBudgetMaxOverride {
				return invokeBudgetMaxOverride, "env(" + invokeBudgetEnv + "，超过上限已截断)"
			}
			return n, "env(" + invokeBudgetEnv + ")"
		}
		slog.Warn("invoke 预算环境变量非法，已忽略（需正整数，单位字节）",
			"env", invokeBudgetEnv, "value", raw)
	}
	if max, ok := cgroupMax(); ok && max > 0 {
		limit := max / invokeBudgetCgroupDivisor
		if limit < 1 {
			limit = 1
		}
		if limit > invokeBudgetDefault {
			limit = invokeBudgetDefault
		}
		return limit, "cgroup(memory.max=" + strconv.FormatInt(max, 10) + " 的 1/" +
			strconv.Itoa(invokeBudgetCgroupDivisor) + ")"
	}
	return invokeBudgetDefault, "default(无 cgroup 限额)"
}

// acquire 预留 charge 字节；预算不足立即返回 false（不排队、不自旋）。
func (b *invokeBudget) acquire(charge int64) bool {
	if charge < 0 {
		charge = 0
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if charge > b.limit-b.inFlight {
		return false
	}
	b.inFlight += charge
	return true
}

// release 归还 acquire 预留的字节；必须在请求结束时调用一次。
func (b *invokeBudget) release(charge int64) {
	if charge <= 0 {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.inFlight -= charge
	if b.inFlight < 0 {
		b.inFlight = 0
	}
}

// limitBytes 返回生效预算（日志与 413 文案用）。
func (b *invokeBudget) limitBytes() int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.limit
}

// inFlightBytes 返回当前在途字节（测试与自检用）。
func (b *invokeBudget) inFlightBytes() int64 {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.inFlight
}

// invokeCharge 把 Content-Length 折算为在途计价字节（乘放大系数，防溢出）。
func invokeCharge(contentLength int64) int64 {
	if contentLength <= 0 {
		return 0
	}
	if contentLength > (1<<62)/invokeBudgetChargeFactor {
		return 1 << 62
	}
	return contentLength * invokeBudgetChargeFactor
}

// formatBudget 把字节数格式化为 MiB 文案（413 与启动日志用，避免只给裸字节）。
func formatBudget(n int64) string {
	if n%(1<<20) == 0 {
		return strconv.FormatInt(n>>20, 10) + " MiB"
	}
	return strconv.FormatFloat(float64(n)/float64(1<<20), 'f', 1, 64) + " MiB"
}

// cgroupMemoryMax 读取当前进程所属 cgroup v2 的 memory.max。
// 并行/嵌套 cgroup（systemd scope）取 /proc/self/cgroup 的 0::<path> 精确落点，
// 不假设进程一定在根 cgroup。
func cgroupMemoryMax() (int64, bool) {
	data, err := os.ReadFile(procSelfCgroupPath)
	if err != nil {
		return 0, false
	}
	rel, ok := parseCgroupV2Path(string(data))
	if !ok {
		return 0, false
	}
	raw, err := os.ReadFile(filepath.Join(cgroupV2Root, rel, "memory.max"))
	if err != nil {
		return 0, false
	}
	return parseCgroupMemoryMax(string(raw))
}

// parseCgroupV2Path 从 /proc/self/cgroup 提取 cgroup v2 统一层级路径（0::<path>）。
// 取不到或路径含 ".." 时返回 false（路径只用于拼 memory.max，不跟随异常输入）。
func parseCgroupV2Path(data string) (string, bool) {
	for _, line := range strings.Split(data, "\n") {
		rest, ok := strings.CutPrefix(strings.TrimSpace(line), "0::")
		if !ok {
			continue
		}
		// 路径只用于拼 memory.max：拒绝空值、上跳与根（根 cgroup 的限额不是
		// 本进程所属子 cgroup 的限额，读了反而误判）。
		if rest == "" || strings.Contains(rest, "..") {
			return "", false
		}
		cleaned := filepath.Clean("/" + rest)
		if cleaned == "/" {
			return "", false
		}
		return cleaned, true
	}
	return "", false
}

// parseCgroupMemoryMax 解析 memory.max 文本：数字为字节上限，"max" 表示无上限。
func parseCgroupMemoryMax(raw string) (int64, bool) {
	s := strings.TrimSpace(raw)
	if s == "" || s == "max" {
		return 0, false
	}
	n, err := strconv.ParseInt(s, 10, 64)
	if err != nil || n <= 0 {
		return 0, false
	}
	return n, true
}
