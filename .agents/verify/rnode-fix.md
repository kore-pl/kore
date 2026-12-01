# runtime-node cgroup OOM 断言双形态修复验收（task-175）

> 状态：**已闭环** · 归属：`[agent:rnode-fix]` · 日期：2026-12-01
> 仓：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-runtime-node`（develop，只改 `tests/fault/**`）· 修复提交 `55928df` · 本报告入 kore 仓一次提交，不 push / 不 amend / 不 `git add .`

## 1. 根因引用

- [round21-final-gate.md §4.2](./round21-final-gate.md)：6 跑 4 败、journal 每轮 OOM 真实发生、死亡形态掷硬币（A=137 / B=`signal: killed`）；定性为测试断言脆弱性（非生产回归），修复归 rnode-real。
- 本轮一次性复现取证（2026-12-01，/tmp 一次性诊断 12+12 跑，用后即删）把机制钉到底：
  - **钉死在内核层生效**：有钉组 12/12 内核 journal `Killed process … (MainThread) … oom_score_adj:1000`——node 永远是 OOM#1 受害者（rphp 先例同款）；
  - **形态 B 的真机制不在受害者选择，而在 node 死后的回收窗口**：OOM#1 杀 node 后 scope usage 仍 ≥32M（贴线），替身收尾 fork 外部命令（`cat`/`sleep`）的页表+匿名内存（~0.3–0.5M）再次触发 OOM#2，内核在只剩小内存任务时掷硬币选中**替身自身**——而替身 = `npm` wrapper exec 链上的 systemd-run = Go 的直接子进程 → Go 报 `signal: killed`，且 events 取证块随替身一起丢失（12 跑实测：失败组 `hog_status=137` 在册、`events:` 空）；
  - 本会话进程树继承 `oom_score_adj=200`（journal 实证），非特权无法下调，替身无法自我保护——只能让它在窗口内不分配。

## 2. 修法（四层，断言语义零放宽）

文件：`tests/fault/real_cgroup_test.go`（唯一改动，64+/13−）。

1. **受害者钉死（rphp 先例，卡片项②）**：node `-e` 首语句 `writeFileSync("/proc/self/oom_score_adj","1000")`；写入失败以 exit 3 退出，断言响亮报出（不静默回掷硬币）。
2. **收尾取证去 fork（RCA 新增，等价于把 OOM#2 触发源砍掉）**：`wait` 后的 events 读取改 `while read`/`printf` builtin，不 fork 外部命令——回收窗口内替身只做 KB 级 charge，贴线余量容得下。
3. **死亡形态双形态断言（rpy 先例，卡片项①）**：接受 `exit status 137` 或 `signal: killed`，任一命中即过；`requireReadableFailure`（E_INTERNAL + 非静默成功 + message 含 "npm"）与 `requireFastReturn`（排除超时分支）原样保留。
4. **events 缺失时的内核事实旁证（round21 §4.2 同款取证）**：替身在回收窗口被杀时 events 块缺失，改由 ①journalctl --user 本 unit 的 "kernel OOM killer killed" 记录 + ②已落盘的 `hog_status=137`（node 被 SIGKILL 的直接观测）双路旁证；两者缺一即失败——「内核 OOM 真实发生于本 scope」的语义不变。

## 3. 验证证据（命令 + 退出码；环境 `GOWORK=off GOCACHE=/tmp/gocache-rn2 GOTMPDIR=/tmp/gotmp-rn2`）

| # | 命令 | 结果 | rc |
| --- | --- | --- | ---: |
| 1 | `gofmt -l .` → `go vet ./...` | clean / 通过 | 0 |
| 2 | `KORE_REAL_FAULT=1 go test -count=6 -run '^TestRealCgroupOOMExtNodeReadableFailure$' ./tests/fault/` | **6/6 PASS**（6 连跑） | 0 |
| 3 | `KORE_REAL_FAULT=1 go test -count=40 -v -run '…'`（round21 要求的 `-count≥40` 稳定性口径） | **40/40 PASS / 0 FAIL**，全部 137 形态、`hog_status=137`、events 证据完整、journal 兜底零触发 | 0 |
| 4 | `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（全量真跑） | 12/12 PASS（4 条真实用例 + 120s 生产预算真跑全程） | **0** |
| 5 | `make check`（gofmt → vet → 默认模式 test → race 段） | 全绿；`tests/fault` 默认模式 `[SKIP] … KORE_REAL_FAULT=""` 原文可见（skip 非静默通过） | **0** |

修复后 46 连跑（6+40）零失败、零形态 B 复现；对照修复前 12 跑 6 败。

## 4. 提交

| 项 | 值 |
| --- | --- |
| 仓 | kore-plugin-runtime-node（develop） |
| sha | `55928df` |
| 信息 | `[agent:rnode-fix] test(fault): cgroup OOM 用例 hog 自升 oom_score_adj=1000 钉死受害者 + 收尾取证去 fork + 死亡形态双形态断言（修 round21 P1 flaky）`（`-s` 签 DCO） |
| 范围 | 仅 `tests/fault/real_cgroup_test.go`；提交后 `git status --porcelain` = 0 行 |

## 5. 残余

1. 形态 B 的「双形态 + journal 旁证」为兜底路径：46 连跑未触发，无法在本轮给出其触发率实测数据；若未来宿主内存压力变化使窗口拉长，兜底按设计接管（journal 证据链与 round21 §4.2 同源）。
2. OOM#2 回收窗口的内核级机制（页缓存 charge 归属 / oom_reaper 时序）未继续深挖到内核源码级——修法不依赖该细节（去 fork + 钉死 + 兜底三层已实证够用），留作残余认知，不影响验收。
3. 本轮未 push（任务卡口径）；kore main 领先 origin 的既有 P1 发布链问题与本卡无关，照旧顺延。
