---
title: Round 73 资源守护交付报告独立验收（G-09 verifier）
owner: resource-guard-verifier
date: 2026-11-30
gate: G-09 / G-07（只读复核，不复用实现者结论）
status: PASS
---

# Round 73 资源守护报告独立验收（resource-guard-r73.md）

被测对象：`.agents/verify/resource-guard-r73.md`（118 行，commit `99b64ba`，`[agent:resource-guard] docs(verify): 当前版本 v0.1.11 隔离资源指标守护实测（无回归）`）。
复核性质：**G-09 独立验收，全程只读**；verifier 不复用实现者结论，仅用 read/grep/glob/git 只读查询 + `curl` 只读 healthz。
被测版本 v0.1.11 / 实现 HEAD `e262f4c`；报告 commit `99b64ba` 现为 HEAD（`e262f4c` 为 HEAD~1，仍在历史中）。

## 总评：PASS（八项逐项通过；第 6 项按约定标注运行态未独立重放）

| # | 验收项 | 结论 |
| --- | --- | --- |
| 1 | 数字自洽 | PASS |
| 2 | 口径一致性（readRSSKiB vs /proc VmRSS） | PASS |
| 3 | RSS 判定逻辑（sha / smaps / RssAnon） | PASS（运行态证据采信报告原始记录 + 逻辑自洽复核） |
| 4 | 基线逐字一致 | PASS |
| 5 | 诚实边界 | PASS |
| 6 | 只读可复跑 | PASS（明确标注运行态数值未独立重放） |
| 7 | git 合规 | PASS |
| 8 | 清理 | PASS |

---

## 1. 数字自洽 — PASS

命令（`bash`，独立算术复算）：

```
printf '%s\n' 17376 17376 17376 17328 17328 17328 17352 | sort -n | awk '{a[NR]=$1} END{...}'
echo $((17352-14744)); echo $((14744-14656)) ...
```

- exit=0；排序后 `17328 17328 17328 17352 17376 17376 17376`，第 4 位（中位）= **17352**，min=17328，max=17376 —— 与报告 §2 ①、§3 表 A 行逐字一致。**算对**。
- A−B = `17352−14744` = **2608 KiB** —— 与报告 §0、§3「差 2608 KiB」一致。**算对**。
- 干净读数对基线 14656 之差：B `+88 KiB`(=+0.086 MiB)、C `−96 KiB`、D `−148 KiB`；四组最大正偏差 +0.086 MiB，四组互相最大差 `14744−14508=236 KiB`(=0.23 MiB)。报告 §3/§4「齐平（≤ +1.1 MiB 抖动）」是保守上界，**表述准确，未夸大**（实际偏差远小于 1.1 MiB）。
- RssAnon 四组实测 5240 / 5128 / 4944 / 5064 → min 4944、max 5240，全部落在报告 §0/§3 所述「4944–5264 KiB」区间内，自洽。
- §2、§3、§4 之间所有数字（9/9、9、10ms、0、0、1行、17352/14744/14560/14508、2608、14656）逐字互相对得上，无前后矛盾。

## 2. 口径一致性 — PASS

源码只读回读：

```
grep -n 'var version' cmd/kored/main.go                  → 17:var version = "0.1.11"
read internal/core/metrics/metrics.go                     → :58 Goroutines: runtime.NumGoroutine()
                                                          → :135-155 func readRSSKiB() 读 /proc/self/status "VmRSS:" fields[1] 按 KiB 解析
read internal/core/scheduler/loop.go                      → :18 ticker := time.NewTicker(s.tick)
```

- `readRSSKiB()`（metrics.go:135–155）读 `/proc/self/status` 的 `VmRSS:`，字段[1] 直接按十进制 KiB 解析；报告 §2 ① / §3 手工采样读 `/proc/<pid>/status` 的 `VmRSS:` —— **同一内核字段、同一单位**，可直接比较。
- 报告 §3:102 引用 `metrics.go:134-154`（注释起 134、函数止 155，引用区间含函数体），与 task 卡的 `135-155` 只是起止行±1 的引用差异，**不构成口径误判**。
- goroutine：报告 §2 ③ 引 `metrics.go:58` 调 `runtime.NumGoroutine()`，与源码逐字一致。
- 结论：`metrics rss_kib` 与手工 `/proc/<pid>/status VmRSS` 口径一致，无误报。

## 3. RSS 判定逻辑 — PASS

- **A vs B**：报告称 A（宿主 `bin/kored`）与 B（字节一致私有副本）sha256 同为 `21c0a5f5…`，仅启动路径不同。只读独立核验宿主二进制：`sha256sum bin/kored` = `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（exit 0），`stat` = 13,496,482 B，与报告 §1 逐字一致。字节相同 ⇒ 代码相同，RSS 差 2608 KiB 只能来自启动路径/页缓存共享，**排除代码回归**的逻辑成立。
- **smaps 证据**（§3 原文）：宿主路径 `r-xp` 段 `Rss 4872 / Pss 2436 / Shared_Clean 4872 / Private_Clean 0`；私有副本同段 `Rss 4488 / Pss 4488 / Shared_Clean 0 / Private_Clean 4488`。两组内部自洽：宿主 Pss≈Rss 的一半且 Shared_Clean=Rss、Private_Clean=0（页被共享）；私有副本 Pss=Rss 且 Private_Clean=Rss（页私有）。机制解释与数值一致，**「共享文件页计入假象」判定成立**。
- **RssAnon** 四组 4944–5264 KiB（见第 1 项），无版本性增长；差异集中在 RssFile（文件映射页）——与「共享页假象」同向，逻辑闭环。
- **边界**：运行态采样（A/B/C/D 的 VmRSS、smaps 数字）因进程与临时二进制已删，**未独立重放**（详见第 6 项）。本项采信报告一手原始记录，并对其内部逻辑/算术/源码口径做独立自洽复核；未发现漏洞或证据不足。判定「无回归」有 A/B 字节同 sha 对照 + C/D 同环境跨版本对照 + smaps 机制证据三重支撑，证据充分。

## 4. 基线逐字 — PASS

基线 `.agents/verify/g19-idle-live.md:36-47`（v0.1.4）逐条对报告 §2「v0.1.4 基线」列：

| 指标 | 基线原文（g19:36-47） | 报告 §2 基线列 | 一致 |
| --- | --- | --- | --- |
| RSS | `:36 rss_kib 14656`（metrics 单点，多点未记） | `14656 KiB（metrics 单点）；VmRSS 多点未记` | ✓ |
| fd | `:45 /proc/9/fd T0=10→T1=10；采样 fds=12` | `T0/T1=10、采样 12` | ✓ |
| goroutine | `:44 NumGoroutine()=9；Threads 14` | `9，Threads 14` | ✓ |
| CPU | `:43 0 ms/60s` | `0 ms/60s` | ✓ |
| 出站 | `:46 T0=0 行、T1=0 行` | `0 行` | ✓ |
| ticker | `:37 全量 1 行 scheduler/loop.go:18；白名单外 0 行` | `同 1 行 / 0 行` | ✓ |
| healthz | `:34 200` | `200` | ✓ |

命令：`read .agents/verify/g19-idle-live.md`（exit 0，全文 74 行）+ `read .agents/verify/resource-guard-r73.md`（exit 0，118 行）。逐字一致。

## 5. 诚实边界 — PASS

- **不作超越竞品断言**：报告 §0:13 / §4:109 明写「不作超越竞品断言：本测只做同版本跨路径 / 跨版本同环境对照，无竞品同口径数据」；§0 结论仅针对「当前版本无资源回归」，未声称超越任何竞品。✓
- **CPU 抖动如实记**：主采 10 ms（Δ1 tick，CLK_TCK=100，60s）对比基线 0 ms，报告 §2 ④ 给出原始 ticks（T0=3→T1=4）、§5 明确「属纳秒级抖动内差异…对照 D 复现 0 ms；0 tick 不代表零指令，是分辨率内无可测增量」。未掩盖、未夸大。✓
- **单机单实例隔离声明齐全**：§1「隔离实例 127.0.0.1:51989（非 8787）、沙箱 pid=13、独立 config+state/run/log/index」；§5 复述隔离边界；主实例保护声明（§1 表末行）。✓
- **不调参 / G-22**：§0:20、§4:108「按 G-22 未改任何生产代码 / 参数、未调 GC、未改 ADR；不回派优化卡，不调参」。✓

## 6. 只读可复跑 — PASS（附运行态未重放标注）

- **明确标注**：隔离实例与临时二进制/目录在报告落盘后已删除（第 8 项核验为空），A/B/C/D 的 VmRSS、smaps、CPU ticks、metrics 原文等**运行态数值无法逐字重放**。本 verifier **未伪造重放**；判定口径为「运行态数值未独立重放，采信报告原始证据 + 逻辑自洽复核」。
- 只读可复跑部分（均已独立执行，exit 0）：
  - `grep -n 'var version' cmd/kored/main.go` → `17:var version = "0.1.11"`
  - `read metrics.go` → `:58 NumGoroutine()`、`:135-155 readRSSKiB()` 口径确认（第 2 项）
  - `grep -rnE 'time\.NewTicker|time\.AfterFunc' internal/ cmd/ --include='*.go'` → exit 0 仅 `internal/core/scheduler/loop.go:18` 1 行；去 `cert_renew` 与 `^internal/core/scheduler/` 后 exit 1、0 行（唯一 ticker 复现）
  - `git show --stat 99b64ba`（git 对象核验，第 7 项）
- G-21 副作用检查说明：对全仓（含 `.tmp/gomodcache` 第三方测试源码）`grep 'SetGCPercent(-1)'` 命中都在 `x/sys` 上游 `*_test.go`（非本仓生产代码、非本次报告产物），`SetMemoryLimit(-1)` 零命中；与本次报告无关，不构成本项缺口。

## 7. git 合规 — PASS

命令：`git show --stat --format=... 99b64ba`、`git rev-parse HEAD`、`git log -5 --oneline`、`git tag --points-at HEAD`、`git branch -r --contains 99b64ba`、`git status -sb`、`git remote -v`（均 exit 0）。

- `git show --stat 99b64ba`：单文件 `.agents/verify/resource-guard-r73.md`，**118 insertions(+)**，1 file changed ✓
- 提交信息：`[agent:resource-guard] docs(verify): 当前版本 v0.1.11 隔离资源指标守护实测（无回归）` —— `[agent:resource-guard]` 前缀 ✓
- DCO：BODY 含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` ✓
- HEAD = `99b64ba95006ae525e3b55b6a09e11cd28a2cf0c`，报告 commit 即 HEAD、未被后续提交覆盖；被测实现 `e262f4c` 为 HEAD~1 仍在历史 ✓
- 未 push：`git branch -r --contains 99b64ba` 无输出；`git status -sb` 显示 `## main...origin/main [领先 1]`（领先 1，未推）✓
- 未 tag：`git tag --points-at HEAD` 无输出；`99b64ba` 不在任何 tag ✓
- 他人 dirty 原样：`git status --short` 中 `M scripts/usability-pending.txt`、多个 `?? .agents/verify/*.md`、`?? data/`、`?? dist/kore-*.tar.gz(.sha256)` 等均保持原状，本 verifier 未触碰 ✓

## 8. 清理 — PASS

命令（均 exit 0，除注明）：

```
for f in .tmp-r73-probe.py .tmp-r73-maps.py .tmp-r73-smaps.py; do [ -e $f ] ...; done  → 三者均 GONE
ls -d .tmp-r73-*                            → 无匹配（ls exit=2）
find . -maxdepth 3 \( -name '*r73*' -o -name '.tmp-r73*' \) -not -path './.git/*'  → 仅 resource-guard-r73.md 本身，无其它 r73 产物
find . -maxdepth 3 -type f -name 'kored' -not -path './bin/*' -not -path './.git/*'  → 空（无遗留对照二进制）
find . -maxdepth 3 -type f \( -name '*r73*.txt' -o -name '*r73*.log' \)  → 空（无 raw 日志）
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz  → http_code=200，curl_exit=0
stat -c '%y %s %a' .kore-local.yaml         → mtime 2026-11-25 20:15:44（早于本测 2026-11-30），未改动
```

- 一次性 harness 三个脚本、`.tmp-r73-*` 隔离目录、对照二进制、raw 日志均**确实不存在** ✓
- 全文 grep `tmp-r73|51989|21c0a5f5` 的其它命中经逐条核对均为无关误报：`21c0a5f5` 出现在另一份验收文档（引用发布 checksums，非 r73 临时产物）与 `state.db` 二进制串；`51989` 无独立命中 —— 均非 r73 临时资产，不构成清理遗漏 ✓
- 8787 主实例 healthz 200，未受影响 ✓；`.kore-local.yaml` mtime 停在 2026-11-25，未被本轮改动 ✓

---

## 交付与纪律声明

- 全程只读：未改生产代码/参数、未 pull、未装包、未跑容器、未联网业务、未碰主实例运行态；仅新增本报告一个产物。
- G-09：verifier 与 implementer（resource-guard）为不同角色，未复用实现者结论。
- 唯一可写产物：`.agents/verify/resource-guard-r73-verification.md`；精确 `git commit -s -m ... -- <精确路径>`，只 commit 不 push/tag；未用 `git add .` / `amend` / `reset` / `force`。
- 总评 **PASS**：被测报告「当前版本无资源回归」结论成立；未发现数字不自洽、口径误判、夸大超越竞品、git 越界或清理遗漏。按约定保留第 6 项「运行态数值未独立重放，采信报告原始证据 + 逻辑自洽复核」边界。
