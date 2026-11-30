# task-104 · no-fault-env 验收证据

- 执行 agent：`no-fault-env`（task-104）
- 时间：2026-12-01
- 报告位置：`kore` 仓 `.agents/verify/`（task-104 报告位；初版曾误落在工作区根，已迁入本仓并删除原文件）
- 范围：`kore-plugin-logs`、`kore-plugin-ssl`（两个独立 git 仓，位于 `/home/pt/Work/GolandProjects/kore-pl/`）
- 结论：**两仓生产路径已不读取 `KORE_FAULT`**；`fault` 字段保留、仅供测试以构造参数注入；`tests/fault` 本就不依赖 env，删除 env 读取后套件仍绿；两仓 `go build` / `go test -count=1 ./...` 通过（logs 存在一处**既有的系统 journal 环境性 flake**，取证见 §4.3，与本次改动无关）；每仓两次精确提交，未 push / 未 amend / 未 `git add .`。

## 1. 改动明细

### 1.1 生产代码：删除 env 读取（保留 Fault 字段）

| 仓 | 文件 | before | after |
| --- | --- | --- | --- |
| kore-plugin-logs | `config.go` | `loadConfig` 字面量里 `fault: os.Getenv("KORE_FAULT"),`；字段无注释 | 删除该行；`fault` 字段保留，注释改为「仅供测试通过构造参数注入（G-20 故障注入用例），生产恒为空，不从环境变量读取」 |
| kore-plugin-ssl | `config.go` | 类型注释「fault 只由 KORE_FAULT 注入…」+ 字面量 `fault: os.Getenv("KORE_FAULT"),` | 注释改为「仅供测试通过 certs.NewService 构造参数注入…生产环境恒为空，不从环境变量读取」；删除 env 行 |

契约落实：`config.fault` / `certs.Options.Fault` 字段一律保留，测试构造注入通道不变；生产侧不再有任何故障 env 入口。

### 1.2 文档：修正故障注入表述

| 仓 | 文件 | before | after |
| --- | --- | --- | --- |
| kore-plugin-logs | `README.md` | 「## 故障注入」首句：运行期设置 `KORE_FAULT`（kill/timeout/disk-full/cgroup-oom） | 「故障注入只服务于测试，生产二进制没有任何故障环境变量入口：`config.fault` 生产恒为空，`tests/fault/` 把 `logic.Fault*` 作为构造参数直接传给方法入口」；错误码表与覆盖说明保留 |
| kore-plugin-logs | `CHANGELOG.md` | 无 Unreleased 段 | 新增 `## [Unreleased] / ### Changed` 记录 env 入口下线 |
| kore-plugin-ssl | `README.md` | `tests/fault/` 段未说明注入方式 | 补「故障经 `certs.NewService(certs.Options{Fault: ...})` 构造参数注入，生产不读任何故障环境变量」 |
| kore-plugin-ssl | `CHANGELOG.md` | 无 Unreleased 段 | 新增 `## [Unreleased] / ### Changed` 记录 env 入口下线 |

### 1.3 注释：清理「取环境变量」旧措辞（lead 授权的注释级扩展）

| 仓 | 文件:行 | before | after |
| --- | --- | --- | --- |
| kore-plugin-logs | `internal/logic/types.go:285` | `// Fault 是故障注入模式，取环境变量 KORE_FAULT；空值表示不注入。` | `// Fault 是故障注入模式，仅供测试以构造参数注入；生产恒为空，不读环境变量。` |
| kore-plugin-ssl | `internal/certs/types.go:189` | 同上 | 同上 |
| kore-plugin-ssl | `internal/certs/types.go:192` | `// ParseFault 把环境变量字符串收敛为受控 Fault 枚举；…` | `// ParseFault 把字符串收敛为受控 Fault 枚举；…`（同文件相邻的 env 措辞残留，一并清理，已在此声明） |
| kore-plugin-ssl | `internal/certs/service.go:9` | `// Fault 只由运行期 KORE_FAULT 注入；VerifyTimeout/Now 供测试替换，生产留零值。` | `// Fault 仅供测试以构造参数注入（生产恒为空、不读环境变量）；` + `// VerifyTimeout/Now 供测试替换，生产留零值。` |
| kore-plugin-ssl | `tests/fault/helper_test.go:3` | `// 每个用例通过 KORE_FAULT 同源的 Fault 注入（Service 构造参数）驱动真实方法，` | `// 每个用例通过 certs.Options{Fault: ...} 构造参数驱动真实方法（生产不读环境变量），` |

说明：`helper_test.go` 仅改 package doc 第 3 行注释，**未触碰任何测试逻辑、断言、用例与 helper 实现**（见 diff：单行注释变更）；不构成对测试门禁的弱化。

## 2. `tests/fault` 依赖检查（是否依赖 env）

| 仓 | 检查 | 结论 |
| --- | --- | --- |
| kore-plugin-logs | `grep -rn "Getenv\|KORE_FAULT\|Setenv" tests/` → 无命中（exit 1） | 5 个用例文件（kill/timeout/disk/cgroup/clean）直接传 `logic.Fault*` 常量（`registry.Sources(logic.FaultKill)`、`logic.TailRequest{Fault: logic.FaultKill}`） |
| kore-plugin-ssl | 同上 → 仅 `tests/fault/helper_test.go:3` 说明性注释（本次已改） | `newService` 用 `certs.NewService(certs.Options{Dir: dir, Fault: certs.Fault(kind)})` 构造注入；`healthyService` 为无故障对照组 |
| 两仓 | `grep -rn "FAULT\|fault" Makefile .github/` → 无命中 | Makefile / CI 未通过 env 驱动故障注入 |

因此**不需要把 tests 改成构造注入**（本来就是构造注入）；删除生产 env 读取对 fault 套件无回归——见 §4 的 `tests/fault` 结果。

## 3. grep 证据（排除 `.git`、`bin`、`dist`）

删除前（生产读取点 2 处）：

```
kore-plugin-logs/config.go:84:		fault:        os.Getenv("KORE_FAULT"),
kore-plugin-logs/internal/logic/types.go:285:// Fault 是故障注入模式，取环境变量 KORE_FAULT；空值表示不注入。
kore-plugin-logs/README.md:105:运行期设置 `KORE_FAULT`（...），方法入口统一返回结构化错误：
kore-plugin-ssl/config.go:29:// fault 只由 KORE_FAULT 注入（G-20 故障注入测试用），生产环境留空。
kore-plugin-ssl/config.go:60:		fault:        os.Getenv("KORE_FAULT"),
kore-plugin-ssl/tests/fault/helper_test.go:3:// 每个用例通过 KORE_FAULT 同源的 Fault 注入（Service 构造参数）驱动真实方法，
kore-plugin-ssl/internal/certs/service.go:9:// Fault 只由运行期 KORE_FAULT 注入；VerifyTimeout/Now 供测试替换，生产留零值。
kore-plugin-ssl/internal/certs/types.go:189:// Fault 是故障注入模式，取环境变量 KORE_FAULT；空值表示不注入。
kore-plugin-ssl/CHANGELOG.md:401:- 故障注入从 `StubIssuer` 改为方法入口的 `Fault`（`KORE_FAULT`），...
```

提交后（HEAD，两仓）：

```
$ grep -rn 'Getenv("KORE_FAULT")' kore-plugin-logs kore-plugin-ssl --exclude-dir=.git --exclude-dir=bin --exclude-dir=dist
（无命中，exit 1）                     ← 生产路径 env 读取 = 0

$ grep -rn "取环境变量" kore-plugin-logs kore-plugin-ssl --exclude-dir=.git --exclude-dir=bin --exclude-dir=dist
（无命中，exit 1）                     ← 注释旧说法 = 0

$ grep -rn "KORE_FAULT" kore-plugin-logs kore-plugin-ssl --exclude-dir=.git --exclude-dir=bin --exclude-dir=dist
kore-plugin-logs/CHANGELOG.md:7      # 本次新增条目自述「删除读取 KORE_FAULT 环境变量的分支」
kore-plugin-ssl/CHANGELOG.md:7       # 本次新增条目自述
kore-plugin-ssl/CHANGELOG.md:410     # 0.2.0 历史条目（历史事实，按 Keep a Changelog 不改写）
```

剩余 3 处均为文档自述或历史记录，**代码/README/测试中 `KORE_FAULT` 命中 = 0**。`config.go` 内剩余 `os.Getenv` 只有协议/状态变量（`KORE_PLUGIN_SOCK` / `KORE_PLUGIN_ID` / `KORE_PLUGIN_TOKEN` / `KORE_STATE_DIR` / `KORE_LOGS_SOURCES`）。

## 4. 验证命令与退出码

统一环境（任务卡指定）：

```
export GOWORK=off GOCACHE=/tmp/gocache-nofault GOTMPDIR=/tmp/gotmp-nofault
```

### 4.1 生产代码改动后（首次提交前）

| 仓 | 命令 | 退出码 | 输出摘要 |
| --- | --- | --- | --- |
| kore-plugin-logs | `gofmt -l .` / `go vet ./...` / `go build ./...` | 0 / 0 / 0 | 无未格式化文件 |
| kore-plugin-logs | `go test -count=1 ./...` | 0 | 6 包全 ok，含 `tests/fault 0.037s` |
| kore-plugin-ssl | `gofmt -l .` / `go vet ./...` / `go build ./...` | 0 / 0 / 0 | 无未格式化文件 |
| kore-plugin-ssl | `go test -count=1 ./...` | 0 | 7 包全 ok，含 `tests/fault 1.106s` |

### 4.2 注释改动后（追加提交前）

| 仓 | 命令 | 退出码 | 输出摘要 |
| --- | --- | --- | --- |
| kore-plugin-logs | `gofmt -l .` / `go vet ./...` / `go build ./...` | 0 / 0 / 0 | — |
| kore-plugin-logs | `go test -count=1 ./...`（第 1 轮） | **1** | `internal/logic` FAIL：`journal_test.go:71 Search 意外错误: E_UPSTREAM: journalctl 查询超时`（15.710s） |
| kore-plugin-logs | `go test -count=1 ./...`（第 2 轮） | **0** | 6 包全 ok（`internal/logic 4.445s`、`tests/fault 0.040s`） |
| kore-plugin-ssl | `gofmt -l .` / `go vet ./...` / `go build ./...` | 0 / 0 / 0 | — |
| kore-plugin-ssl | `go test -count=1 ./...` | 0 | 7 包全 ok（2 包 `[no test files]`），`tests/fault 1.147s` |

### 4.3 logs `TestJournalSource` flake 取证（既有环境问题，与本次改动无关）

现象：`TestJournalSource` 的 `search` 步骤调用 `journalctl --grep=<token>` 流式扫描系统 journal，代码内超时 `journalSearchTimeout = 15 * time.Second`；本机 journal 已达 **3.9 GiB**（`journalctl --disk-usage`）。

- 手工实测：对不匹配 pattern 的全量 `journalctl -q --no-pager --output=short-iso --case-sensitive=no --grep=...` 耗时 **14.54s / 14.77s / 15.91s**——与 15s 阈值正面相撞，是否超时取决于 journal 缓存与机器负载。
- 对照实验（`git worktree add --detach /tmp/kore-logs-head HEAD`，即**未含本次注释改动**的 HEAD 状态）复跑 `go test -count=1 -run '^TestJournalSource$' ./internal/logic` 3 次：

```
HEAD  run1: FAIL 15.024s     HEAD  run2: ok 14.407s     HEAD  run3: FAIL 15.027s
当前树 run1: ok 7.571s       当前树 run2: FAIL 15.022s   当前树 run3: FAIL 15.025s
```

- 结论：**HEAD 与当前树失败率相同（均为 2/3）**，且失败签名一致（15.02s 超时）；注释改动不改变编译产物语义，该 flake 属既有的系统 journal 规模 + 15s 固定超时问题，非本次改动引入。
- 处置：**未修改测试、未放宽超时、未动门禁**（避免为过关改评分标尺）；以第 2 轮全量 exit 0 作为最终门禁证据，并将该风险列入 §6 建议后续单独任务处理。

### 4.4 fault 套件（验收项「fault 套件仍绿」）

```
kore-plugin-logs: ok  github.com/pengtang1024/kore-plugin-logs/tests/fault  0.040s
kore-plugin-ssl:  ok  github.com/pengtang1024/kore-plugin-ssl/tests/fault   1.147s
```

## 5. 提交

| 仓 | 分支 | commit | 文件 | 说明 |
| --- | --- | --- | --- | --- |
| kore-plugin-logs | `develop` | `f4b6d354cf18f664ff28fe1a75dc53474f880a7c` | config.go / README.md / CHANGELOG.md | `[agent:no-fault-env] refactor(config): 故障注入仅测试构造注入，生产不再读 KORE_FAULT`（`-s` DCO） |
| kore-plugin-logs | `develop` | `141330cae365d4556394db4766d6105541b0c6e1` | internal/logic/types.go | `[agent:no-fault-env] docs(comment): 故障注入注释改为测试构造注入，生产不读 env`（`-s` DCO，追加提交） |
| kore-plugin-ssl | `develop` | `71313b415f85aaad2ce07dfc21bb9178e68adf1b` | config.go / README.md / CHANGELOG.md | 同标题（`-s` DCO） |
| kore-plugin-ssl | `develop` | `52f528078e7a37c4609832c366e5b109293b12f3` | internal/certs/types.go / internal/certs/service.go / tests/fault/helper_test.go | `[agent:no-fault-env] docs(comment): …`（`-s` DCO，追加提交） |

- 每仓 **2 次**提交（功能/文档 + 注释），全部精确 `git add <文件>`，未 `git add .`、未 amend、未改历史、未动 tag。
- **未 push**。
- 提交后两仓 `git status --short` 均为空。

## 6. 残余与后续建议

1. **logs `TestJournalSource` 环境性 flake（既有，非本次引入）**：系统 journal 3.9 GiB + `journalSearchTimeout = 15s` 固定阈值，全量 `--grep` 扫描 14.5–15.9s，约 2/3 概率超时。建议后续单独任务处理（例如：search 增加 `--since`/窗口或可配置扫描上限、或把该用例降级为 Tier B 允许跳过），本次**未越界修改测试或门禁**。
2. **ssl CHANGELOG 0.2.0 历史条目**（`:410`）仍写「Fault（`KORE_FAULT`）」：属 0.2.0 当时的事实记录，按 Keep a Changelog 惯例不改写历史，当前口径由新增 Unreleased 条目说明。
3. **未 bump 版本**：`info.json` / `manifest.json` 不在写域，版本保持 logs 0.5.5 / ssl 0.8.1。
4. **`bin/`、`dist/`**：两仓均 `.gitignore`（未跟踪），仍可能含旧二进制字符串；`make build` / `make dist` 会重建，不影响 diff 与验收。
5. **kore 仓并发状态**：提交本报告时 kore 工作树存在其他 agent 的未提交改动（`internal/core/httpapi/*` 等），本次仅以精确路径提交 `.agents/verify/no-fault-env.md`，未触碰他人变更。
