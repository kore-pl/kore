package httpapi

import (
	"fmt"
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
	// invokeBudgetDefault 是默认预算上限，也是 cgroup 公式的封顶值：16 MiB。
	invokeBudgetDefault = 16 << 20
	// invokeBudgetMin 是 cgroup 公式的下限：4 MiB。64 MiB 级限额下探到
	// 12.8 MiB 后，4 MiB body（×2=8 MiB 计价）仍可准入；再低只会把健康小请求
	// 一起拒掉，故不再继续下调。
	invokeBudgetMin = 4 << 20
	// invokeBudgetCgroupDivisor 是自适应公式的分母：memory.max/5。
	// 64 MiB → 12.8 MiB：8 MiB body 的 16 MiB 计价在读前即 413；128 MiB → 16 MiB
	// 封顶，8 MiB body 恰好准入。
	invokeBudgetCgroupDivisor = 5
	// invokeBudgetEnv 是预算覆盖变量名，单位字节；只能进一步下调预算。
	invokeBudgetEnv = "KORE_INVOKE_BUDGET"
	// invokeBudgetChargeFactor 是在途字节放大系数：请求体读入后还要经 bus 转发
	// 给插件，内核侧同时持有「已读 body」与「转发中的 params」两份，故按 2 倍计价。
	// 该系数是准入下限而非 RSS 估算：B1 实测单个 7.34 MB 请求在 64 MiB cgroup 下
	// 峰值约 62 MiB（含插件进程），2 倍仍偏乐观，但足以让两个同尺寸请求互斥。
	invokeBudgetChargeFactor = 2
	// invokeMemoryMinRecommended 是 /invoke 8 MiB 顶格请求体的建议内存下限：
	// 64 MiB cgroup 下单请求峰值实测约 62–64 MiB（≈100%），留不出内核/插件余量；
	// 128 MiB 才能把「8 MiB body × 2 倍计价 + 插件副本」压在限额内。
	invokeMemoryMinRecommended = 128 << 20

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
	// source 是生效预算的公式来源（env / cgroup / default），只读、构造后不变；
	// 供启动日志与 /-/healthz 如实说明"预算为什么是这个数"。
	source string
	// memoryMax / memoryKnown 是启动时探测到的 cgroup memory.max，只读、构造后不变；
	// 仅用于启动日志、413 文案与 /-/healthz 的只读提示，不参与准入判定。
	memoryMax   int64
	memoryKnown bool
}

// newInvokeBudget 解析生效预算并打启动日志（effective budget + 公式来源 + 内存提示）。
// 公式：effective = min(env, clamp(cgroup memory.max/5, 4 MiB, 16 MiB))；无 cgroup 时
// 自适应部分取默认 16 MiB。
func newInvokeBudget() *invokeBudget {
	// cgroup 限额只读一次：既供预算公式，也供日志/健康提示，避免请求路径重复读文件。
	memoryMax, memoryKnown := cgroupMemoryMax()
	limit, source := resolveInvokeBudget(os.Getenv, func() (int64, bool) {
		return memoryMax, memoryKnown
	})
	slog.Info("invoke 在途字节预算", "budget_bytes", limit, "budget_source", source,
		"charge_factor", invokeBudgetChargeFactor,
		"memory_limit_bytes", memoryMax, "memory_hint", memoryHint(limit, memoryMax, memoryKnown))
	return &invokeBudget{limit: limit, source: source, memoryMax: memoryMax, memoryKnown: memoryKnown}
}

// sourceInfo 返回预算公式来源（只读，启动后不变）。
func (b *invokeBudget) sourceInfo() string {
	return b.source
}

// memoryInfo 返回启动时探测到的 cgroup memory.max 与是否可读（只读、不参与准入）。
func (b *invokeBudget) memoryInfo() (int64, bool) {
	return b.memoryMax, b.memoryKnown
}

// memoryHint 生成只读内存建议：cgroup 限额不足 128 MiB 时明确给出两条可行路径
// （提高限额 / 减小 body），并写明当前自动预算。纯函数便于单测；只生成文案，
// 不改变预算或任何运行时状态（G-21）。
func memoryHint(limit, cgroupMax int64, known bool) string {
	if !known || cgroupMax <= 0 {
		return fmt.Sprintf("未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 %s 运行，无额外内存限制建议", formatBudget(limit))
	}
	if cgroupMax < invokeMemoryMinRecommended {
		return fmt.Sprintf("cgroup memory.max=%s 低于建议下限 %s：生效预算 %s（memory.max/5 夹取 4–16 MiB），单请求 8 MiB body（×2=16 MiB 计价）会在读前 413；64 MiB 下建议单请求 body ≤6 MiB，或把内存限额提高到 ≥%s（预算 16 MiB，可承载 8 MiB 顶格 body）",
			formatBudget(cgroupMax), formatBudget(invokeMemoryMinRecommended), formatBudget(limit),
			formatBudget(invokeMemoryMinRecommended))
	}
	return fmt.Sprintf("cgroup memory.max=%s ≥ 建议下限 %s：生效预算 %s，8 MiB 顶格 body（16 MiB 计价）在预算内，无额外内存建议",
		formatBudget(cgroupMax), formatBudget(invokeMemoryMinRecommended), formatBudget(limit))
}

// resolveInvokeBudget 计算生效预算与公式来源；纯函数便于单测。
//
// 公式：effective = min(env, clamp(cgroup memory.max/5, 4 MiB, 16 MiB))。
// env（KORE_INVOKE_BUDGET，单位字节）是"只降不升"的上界：只能进一步收紧预算，
// 不能突破内存限额推导出的自适应值；非法值（非正整数）只记 WARN 并回退，不阻断启动。
func resolveInvokeBudget(getenv func(string) string, cgroupMax func() (int64, bool)) (int64, string) {
	adaptive, adaptiveSource := adaptiveInvokeBudget(cgroupMax)
	raw := strings.TrimSpace(getenv(invokeBudgetEnv))
	if raw == "" {
		return adaptive, adaptiveSource
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 {
		slog.Warn("invoke 预算环境变量非法，已忽略（需正整数，单位字节）",
			"env", invokeBudgetEnv, "value", raw)
		return adaptive, adaptiveSource
	}
	if n < adaptive {
		return n, "env(" + invokeBudgetEnv + "=" + strconv.FormatInt(n, 10) +
			"，低于自适应预算 " + formatBudget(adaptive) + "，取 min)"
	}
	return adaptive, adaptiveSource + "，env(" + invokeBudgetEnv + "=" + strconv.FormatInt(n, 10) +
		") 不低于预算，取 min 后未生效"
}

// adaptiveInvokeBudget 计算与 env 无关的自适应预算：无 cgroup 限额 → 默认 16 MiB；
// 有 cgroup → clamp(memory.max/5, 4 MiB, 16 MiB)，并在来源里写明夹取方向。
func adaptiveInvokeBudget(cgroupMax func() (int64, bool)) (int64, string) {
	max, ok := cgroupMax()
	if !ok || max <= 0 {
		return invokeBudgetDefault, "default(无 cgroup 限额，16 MiB)"
	}
	raw := max / invokeBudgetCgroupDivisor
	limit, note := raw, ""
	if limit < invokeBudgetMin {
		limit, note = invokeBudgetMin, "，按 4 MiB 下限"
	}
	if limit > invokeBudgetDefault {
		limit, note = invokeBudgetDefault, "，按 16 MiB 上限"
	}
	return limit, "cgroup(memory.max=" + formatBudget(max) + "/" +
		strconv.Itoa(invokeBudgetCgroupDivisor) + "=" + formatBudget(raw) + note + ")"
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

// budgetRejectMessage 生成预算耗尽的 413 文案：把生效预算、本次计价、内存限额
// 与可操作调法写全（提高限额 / 减小 body / 降并发 / env 只能降不能升），
// 避免用户只看到"预算用尽"却不知道改哪里。纯函数便于单测。
func budgetRejectMessage(limit, charge, memoryMax int64, memoryKnown bool) string {
	scope := "未检测到 cgroup memory.max，按内建预算保护"
	if memoryKnown && memoryMax > 0 {
		scope = "当前 cgroup memory.max=" + formatBudget(memoryMax)
	}
	// 计价=Content-Length×2，故单请求 body 的可承载上限约为预算的一半。
	bodyCap := limit / invokeBudgetChargeFactor
	return fmt.Sprintf("在途请求体预算已用尽（生效预算 %s，本次需 %s，计价=Content-Length×2；%s）。调法：① 提高部署内存限额到 ≥%s（预算封顶 16 MiB，可承载 8 MiB 顶格 body）；② 把单请求 body 降到 %s 以内，或降低并发后按 Retry-After 重试；③ %s 只能进一步下调预算，不能突破内存限额",
		formatBudget(limit), formatBudget(charge), scope,
		formatBudget(invokeMemoryMinRecommended), formatBudget(bodyCap), invokeBudgetEnv)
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
