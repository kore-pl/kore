# v0.2.0 · 带兄弟仓全量 make check（21 段）独立复核报告（gate-full / G-09）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁复核
- 执行者：`gate-full`（独立 verifier，G-09；只读源码，未改任何代码、未 commit/push、未碰宿主运行态、未装宿主包、未打印凭据）
- 执行时间：2026-12-24 14:07–14:40 CST；`make check` 本体 14:27:57–14:34:10 CST（6m13s）
- 依据：[kore/AGENTS.md §2 门禁表](../../../AGENTS.md)、[.agents/QUALITY-GATES.md](../../QUALITY-GATES.md)、[integration-build2.md §12/§13](../0018-frontend-solidjs/integration-build2.md)、[merge-github.md](./merge-github.md)、[vm-prep.log](../0017-r5-fix-reverify/evidence/ubuntu-noble/)

## 1. 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-24T14:17:39+08:00`，宿主 `/home/pt/Work/GolandProjects/kore-pl` 工作树（含 `kore/.git` 与 29 个 `kore-plugin-*` 兄弟仓 + `kore-plugins`） |
| 快照包 | 975,057,947 字节；sha256 `400bbfe41044920675f2ceca5708d826d7d255bd8cb2128bdf1d454c4e0c7ebb`（VM 内 sha256 逐字一致） |
| 排除 | `.verify-gocache*`、`.verify-gomodcache*`、`.gomodcache*`、`.tmp*`、`.screenshots`、`node_modules`、`.pnpm-store`、`kore/web/dist`、`kore/dist-legacy`、`kore/data`、`kore/config`、`kore/logs`、`kore/run`、`kore/bin`、`kore/.kore-local*`、各仓 `dist/`（保留 `internal/core/config` 等源码目录） |
| VM | `kore-gf1`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.202`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay（一次性 ed25519 key + cloud-localds NoCloud seed） |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 · Python 3.12.3 · xz 5.4.5 |
| 网络 | `GOPROXY=https://goproxy.cn,direct`（VM 内探测 `goproxy.cn` 200 / 0.026s、`proxy.golang.org` 200 / 0.526s）；**全程未触发模块下载超时**，因此无需「离线复跑」，下表即默认网络结果 |
| 命令 | `cd /home/kore/work/kore && make check` → 脚本 recipe `exit 1`，`make` 退出码 **2**（`make: *** [Makefile:546: check] Error 1`），完整输出 1,175 行见 `evidence/ubuntu-noble/gate-full/07-make-check-final.log` |
| 快照时点说明 | 宿主 `kore/AGENTS.md` 于 14:21:51（快照后）更新 G-26「27 仓」→「30 仓（29 插件 + 索引仓）」与首段「29 个已交付插件仓均已进索引发版」；脚本按目录 glob 动态扫描，执行面无差异，仅 Makefile 第 603 段标题文案仍写「27 仓」 |

> 首轮试跑（14:14）因快照排除式 `*/config` 误伤 `kore/internal/core/config` 导致 11 段构建失败，已中止作废并重建精确快照；下表与全部 FAIL 均来自 14:27 的正式复跑。

## 2. 21 段结果表

| 段 | 门禁 | 结果 | 退出码 | 关键输出 / 归因 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | PASS（WARN） | 0 | `5 pass, 1 warn, 0 fail`；245 份文档元信息合规，2,155 条相对链接可达；15 份行数越界 WARN（不阻断） |
| 2 | 依赖白名单 + 兼容基线 | PASS | 0 | `dep-check: 2 pass, 0 fail`；第三方 2/3，同仓 module `replace => ./pkg/pluginapi` |
| 3 | 薄壳边界 | PASS | 0 | `thin-shell-check: 4 pass, 0 fail`（222 个 .go 文件） |
| 4 | repo-check | PASS | 0 | `5 pass, 0 fail`（6 处 `kore-plugin-` 引用均在允许清单） |
| 5 | canonical-check | PASS | 0 | `15 pass, 0 fail`（含 `copy-consistency-check: 20 pass`，29 目录口径一致） |
| 6 | log-check | PASS | 0 | `8 pass, 0 warn` |
| 7 | wt-check | PASS | 0 | `4 pass, 0 warn`（仅主工作树） |
| 8 | oss-check | PASS | 0 | `8 pass, 0 warn, 0 fail` |
| 9 | case-check | PASS（WARN） | 0 | `32 pass, 1 warn, 0 fail`（4 个文档 URL owner 大写） |
| 10 | frontend 首屏体积 | PASS | 0 | 首屏 gzip 合计 70,261 B ≤ 307,200 B（index.js 52,955 / index.css 17,047） |
| 11 | 零侵入门禁 | PASS | 0 | `17 pass, 1 info, 0 fail`（隔离安装根零新增） |
| 12 | secret-check | PASS（WARN） | 0 | `0 FAIL / 56 处匹配`，5 WARN 均为 grep 正则模式片段 |
| 13 | 插件仓开源资产（G-26） | PASS | 0 | `汇总: 30 pass / 0 warn / 0 fail`（29 插件 + `kore-plugins`） |
| 14 | store-check（G-17） | PASS-WARN | 0 | `29 pass, 0 fail, 100 warn`（100 条 `DOC_VERSION_DRIFT`，WARN 级） |
| 15 | presets-check（G-18/G-20） | **FAIL** | 1 | `8 pass, 21 warn, 3 fail`（3 个仓 / 5 条 FAIL：firewall 环境限制；panel-desktop、panel-web 判据与架构不符） |
| 16 | 公钥单一真源 + market | PASS | 0 | 公钥 `3e461a07…` 两端一致；`market/plugins.js` 与索引逐字节一致（29 插件） |
| 17 | 交叉编译五目标（G-16） | PASS | 0 | `exit 0，耗时 27757ms`，五目标全仓 `go build ./...` + 五产物 |
| 18 | race 门禁（跨仓） | **FAIL** | 1 | 有边界用例 27 仓 · `-race` 真跑通过 25 仓；firewall（环境限制）+ logs（时序 flake）失败 |
| 19 | 全仓 `-race` | **FAIL** | 1 | `exit=1，88s`；**代码/测试真问题**：`cmd/kored` 6 个用例用旧 `requires_kore <0.2.0` 夹具，与内核 0.2.0 冲突；零 DATA RACE |
| 20 | usability-check（G-33） | WARN（不阻断） | 1（段内收敛为 WARN） | `0 pass, 280 warn, 1 fail, 282 unverified`；A1 waf 因 VM `unshare uid_map` 受限失败 |
| 21 | `pkg/pluginapi` `-race` | PASS | 0 | 2 包 / 3s / 零 DATA RACE |

汇总：**18 段 PASS（含 5 段带 WARN）、3 段阻断 FAIL（15 / 18 / 19）、1 段 WARN 非阻断（20）**；`make check` 总退出码 2。第 20 段单跑 exit 1 但 `make check` 内按 G-33 现行口径收敛为 WARN（`[WARN] usability-check 有 2 处新违规`）。

## 3. FAIL 原文与精确归因

### 3.1 第 15 段 · presets-check（阻断，5 条 FAIL / 3 仓）

```text
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: firewall: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.2s）：--- FAIL: TestResourceExhaustion (0.00s)
[FAIL] production 判据②不满足（硬判据，清单不豁免）: panel-desktop: 判据②不满足：缺 tests/fault/
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: panel-desktop: 判据①不满足：缺 tests/boundary/
[FAIL] production 判据②不满足（硬判据，清单不豁免）: panel-web: 判据②不满足：缺 tests/fault/
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: panel-web: 判据①不满足：缺 tests/boundary/
presets-check: 8 pass, 21 warn, 3 fail
```

归因与修复：

1. **`firewall` — 兄弟仓测试环境限制（ulimit -v 段错误）**。独立复现 `kore-plugin-firewall/tests/boundary/resource_test.go:61` 原文：
   ```text
   --- FAIL: TestResourceExhaustion (0.00s)
       --- PASS: TestResourceExhaustion/磁盘满-写规则文件 (0.00s)
       --- FAIL: TestResourceExhaustion/内存耗尽-ulimit-v (0.00s)
           resource_test.go:61: 错误信息未保留真实内存耗尽原因: "执行 `/tmp/TestResourceExhaustion内存耗尽-ulimit-v693126840/001/exhaust.sh allow proto tcp from any to any port 8081` 失败: signal: segmentation fault"
   ```
   VM 内直接复现 `bash -c "ulimit -v 8192; exec python3 -c 'x = bytearray(64 * 1024 * 1024)'"` → `Segmentation fault`，exit=139（期望 Python `MemoryError`）；Ubuntu 24.04 的 python3 在 8 MiB `RLIMIT_AS` 下被信号终止而非抛异常，测试关键词表 `memory / map segment / cannot allocate / allocate / memoryerror` 不含 `segmentation fault`。与 v0.2.0 发版改动无关（[batch3.md](../0020-v020-release/batch3.md) 已记录同一现象）。**修复建议**：在 `kore-plugin-firewall/tests/boundary/resource_test.go:55-61` 把 `segmentation fault`（或 `signal:`) 纳入内存耗尽信号白名单，或改用不会在 8 MiB RLIMIT_AS 下 SIGSEGV 的探测方式（如 `ulimit -v` + 自写 C/Go 分配器返回 ENOMEM）；属测试健壮性问题，不阻塞代码发布。
2. **`panel-desktop` / `panel-web` — 判据自身与当前架构不符（G-20 判据①②对新面板仓）**。两仓 `info.json` 声明 `depth_level: "production"`（`kore-plugin-panel-desktop/info.json:8`、`kore-plugin-panel-web/info.json:8`），但目录内没有 `tests/fault/` 与 `tests/boundary/`；`scripts/presets-check.sh` 对所有索引内 `production` 插件统一硬判据，而这两个仓是桌面/Web 管理面板（UI 二进制 + manifest/握手/配置方法），并非带 `tests/fault` 四类故障注入机制的服务型 Go 插件。索引 29 条中其余 27 个插件 26/26 `tests/fault` 实跑 PASS、25/26 `tests/boundary` 实跑 PASS，仅 firewall 失败。**修复建议（二选一，需 lead 裁决并记 ADR/DECISIONS）**：① 在两面板仓补最小 `tests/fault/`（四类硬检查）+ `tests/boundary/`（用例/并发/四类）以符合 G-20 硬判据；② 按面板仓架构修订 G-20/G-18 适用范围（或把两仓 `info.json.depth_level` 降为 `basic` 并重签索引——已核对 `kore-plugins/presets/*.json` 无对 `panel-desktop`/`panel-web` 的引用，不会触发 `out_of_box × basic` 冲突）。

### 3.2 第 18 段 · race 门禁（阻断，3 条 FAIL / 2 仓）

```text
[FAIL] kore-plugin-firewall: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
[FAIL] kore-plugin-logs: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
[FAIL] race 门禁未通过
```

原始测试输出：

```text
[RUN ] kore-plugin-firewall: make race（5 个边界测试文件，-race 真跑）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
--- FAIL: TestResourceExhaustion (0.00s)
    --- FAIL: TestResourceExhaustion/内存耗尽-ulimit-v (0.00s)
        resource_test.go:61: 错误信息未保留真实内存耗尽原因: "执行 `/tmp/TestResourceExhaustion内存耗尽-ulimit-v2232163217/001/exhaust.sh allow proto tcp from any to any port 8081` 失败: signal: segmentation fault"
FAIL
FAIL	github.com/pengtang1024/kore-plugin-firewall/tests/boundary	0.146s
make[1]: *** [Makefile:119: race] Error 1

[RUN ] kore-plugin-logs: make race（7 个边界测试文件，-race 真跑）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
--- FAIL: TestBoundaryConcurrentRetentionSet (7.92s)
    retention_test.go:84: 来源 nginx 第 0 轮 RetentionSet 失败: E_INTERNAL: 获取保留策略写入锁失败: 等待文件锁超时（5s），可能有异常持有者
FAIL
FAIL	github.com/pengtang1024/kore-plugin-logs/tests/boundary	7.983s
make[1]: *** [Makefile:119: race] Error 1
[INFO] race 门禁：有边界用例 27 仓 · -race 真跑通过 25 仓
```

归因与修复：

1. **`firewall`**：与 §3.1① 同一 `ulimit -v` 段错误（兄弟仓测试环境 + 测试断言白名单缺项），同一修法。
2. **`logs` — 兄弟仓测试环境时序 flake（非数据竞争）**：`TestBoundaryConcurrentRetentionSet` 在 `-race` + 4 vCPU 全链并发负载下等待文件锁 5s 超时；隔离单仓复跑 `make race` → `ok github.com/pengtang1024/kore-plugin-logs/tests/boundary 1.161s` / exit 0（`10-logs-race-retry.log`）。**修复建议**：在 `kore-plugin-logs/tests/boundary/retention_test.go` 把锁等待预算按 `-race` 场景放宽（或降低并发轮次 / 用 `testing.Short()` 之外的 race 自适应超时），避免 5s 硬超时在 CI/VM 负载下抖动；无需改生产代码。

### 3.3 第 19 段 · 全仓 `-race`（阻断，**代码/配置真问题**）

```text
[RUN ] 全仓 -race: GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...
--- FAIL: TestScenarioDigestFromIndexTakesPriority (0.74s)
    install_scenario_test.go:580: 索引命中应安装成功，code=2 stdout=场景预设 "digest-index" 离线批量安装：共 1 项（按依赖序）
        [1/1] echo 0.1.0（摘要来源: 索引）
            配置: /tmp/TestScenarioDigestFromIndexTakesPriority3522412931/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestFromIndexTakesPriority3522412931/001/state
        离线批量汇总: 共 1 项，成功 0 项，失败 1 项
         stderr=离线批量安装需先停止 Kore 服务，请执行 systemctl --user stop kored-local（或 sudo systemctl stop kore）；CLI 与 serve 独占同一个 state.db（bbolt 独占锁），服务运行时逐条安装会撞锁并返回退出码 3。
            初始管理员凭据已生成，请在自己的终端读取：/tmp/TestScenarioDigestFromIndexTakesPriority3522412931/001/state/initial-admin-credential（权限 0600）。
            请用 cat /tmp/TestScenarioDigestFromIndexTakesPriority3522412931/001/state/initial-admin-credential 读取，文件为两行：username: 账号、password: 口令。
            打开面板输入凭据文件里的账号与口令，建议登录后设置一个新口令（可选，不强制）；改密成功后该文件会自动删除。
            安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
        [1/1] echo 0.1.0（摘要来源: 索引） 失败（退出码 2）: 安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
          - echo 0.1.0: 退出码 2，安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
        提示: 失败项可单独重跑（修好包或停服后），成功项不会被回滚。
--- FAIL: TestScenarioDigestFromSidecar (1.54s)
    --- FAIL: TestScenarioDigestFromSidecar/包名全称 (0.74s)
        install_scenario_test.go:616: sidecar 命中应安装成功，code=2 stdout=场景预设 "digest-sidecar" 离线批量安装：共 1 项（按依赖序）
            [1/1] echo 0.1.0（摘要来源: 包旁 .sha256）
                配置: /tmp/TestScenarioDigestFromSidecar包名全称3598261390/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestFromSidecar包名全称3598261390/001/state
            离线批量汇总: 共 1 项，成功 0 项，失败 1 项
             stderr=离线批量安装需先停止 Kore 服务，请执行 systemctl --user stop kored-local（或 sudo systemctl stop kore）；CLI 与 serve 独占同一个 state.db（bbolt 独占锁），服务运行时逐条安装会撞锁并返回退出码 3。
                提示: 未读到索引 depends_on（可用 --index-dir / KORE_INDEX_DIR 指定），按预设文件顺序安装
                初始管理员凭据已生成，请在自己的终端读取：/tmp/TestScenarioDigestFromSidecar包名全称3598261390/001/state/initial-admin-credential（权限 0600）。
                请用 cat /tmp/TestScenarioDigestFromSidecar包名全称3598261390/001/state/initial-admin-credential 读取，文件为两行：username: 账号、password: 口令。
                打开面板输入凭据文件里的账号与口令，建议登录后设置一个新口令（可选，不强制）；改密成功后该文件会自动删除。
                安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
            [1/1] echo 0.1.0（摘要来源: 包旁 .sha256） 失败（退出码 2）: 安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
              - echo 0.1.0: 退出码 2，安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
            提示: 失败项可单独重跑（修好包或停服后），成功项不会被回滚。
    --- FAIL: TestScenarioDigestFromSidecar/去arch后缀 (0.80s)
        install_scenario_test.go:616: sidecar 命中应安装成功，code=2 stdout=场景预设 "digest-sidecar" 离线批量安装：共 1 项（按依赖序）
            [1/1] echo 0.1.0（摘要来源: 包旁 .sha256）
                配置: /tmp/TestScenarioDigestFromSidecar去arch后缀1803905465/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestFromSidecar去arch后缀1803905465/001/state
            离线批量汇总: 共 1 项，成功 0 项，失败 1 项
             stderr=离线批量安装需先停止 Kore 服务，请执行 systemctl --user stop kored-local（或 sudo systemctl stop kore）；CLI 与 serve 独占同一个 state.db（bbolt 独占锁），服务运行时逐条安装会撞锁并返回退出码 3。
                提示: 未读到索引 depends_on（可用 --index-dir / KORE_INDEX_DIR 指定），按预设文件顺序安装
                初始管理员凭据已生成，请在自己的终端读取：/tmp/TestScenarioDigestFromSidecar去arch后缀1803905465/001/state/initial-admin-credential（权限 0600）。
                请用 cat /tmp/TestScenarioDigestFromSidecar去arch后缀1803905465/001/state/initial-admin-credential 读取，文件为两行：username: 账号、password: 口令。
                打开面板输入凭据文件里的账号与口令，建议登录后设置一个新口令（可选，不强制）；改密成功后该文件会自动删除。
                安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
            [1/1] echo 0.1.0（摘要来源: 包旁 .sha256） 失败（退出码 2）: 安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
              - echo 0.1.0: 退出码 2，安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
            提示: 失败项可单独重跑（修好包或停服后），成功项不会被回滚。
--- FAIL: TestScenarioDigestPartialFailureSummary (0.74s)
    install_scenario_test.go:747: 汇总缺 "共 3 项，成功 1 项，失败 2 项"：场景预设 "digest-partial" 离线批量安装：共 3 项（按依赖序）
        [1/3] echo 0.1.0（摘要来源: 索引）
            配置: /tmp/TestScenarioDigestPartialFailureSummary3090824624/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestPartialFailureSummary3090824624/001/state
        [3/3] site 0.2.0（摘要来源: 索引）
            配置: /tmp/TestScenarioDigestPartialFailureSummary3090824624/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestPartialFailureSummary3090824624/001/state
        离线批量汇总: 共 3 项，成功 0 项，失败 3 项
--- FAIL: TestScenarioDigestDefaultIndexFromConfig (0.72s)
    install_scenario_test.go:797: 默认索引命中应安装成功，code=2 stdout=场景预设 "digest-default-index" 离线批量安装：共 1 项（按依赖序）
        [1/1] echo 0.1.0（摘要来源: 索引）
            配置: /tmp/TestScenarioDigestDefaultIndexFromConfig604458137/001/cfg-default/config.yaml（存在）｜状态目录: /tmp/TestScenarioDigestDefaultIndexFromConfig604458137/001/state
        离线批量汇总: 共 1 项，成功 0 项，失败 1 项
         stderr=离线批量安装需先停止 Kore 服务，请执行 systemctl --user stop kored-local（或 sudo systemctl stop kore）；CLI 与 serve 独占同一个 state.db（bbolt 独占锁），服务运行时逐条安装会撞锁并返回退出码 3。
            初始管理员凭据已生成，请在自己的终端读取：/tmp/TestScenarioDigestDefaultIndexFromConfig604458137/001/cfg-default/state/initial-admin-credential（权限 0600）。
            请用 cat /tmp/TestScenarioDigestDefaultIndexFromConfig604458137/001/cfg-default/state/initial-admin-credential 读取，文件为两行：username: 账号、password: 口令。
            打开面板输入凭据文件里的账号与口令，建议登录后设置一个新口令（可选，不强制）；改密成功后该文件会自动删除。
            安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
        [1/1] echo 0.1.0（摘要来源: 索引） 失败（退出码 2）: 安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
          - echo 0.1.0: 退出码 2，安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
        提示: 失败项可单独重跑（修好包或停服后），成功项不会被回滚。
--- FAIL: TestInstallPackageSHA256MatchInstalls (0.72s)
    install_test.go:142: 退出码 = 2，期望 0；stdout=配置: /tmp/TestInstallPackageSHA256MatchInstalls4228717954/001/cfg/config.yaml（存在）｜状态目录: /tmp/TestInstallPackageSHA256MatchInstalls4228717954/001/state
         stderr=初始管理员凭据已生成，请在自己的终端读取：/tmp/TestInstallPackageSHA256MatchInstalls4228717954/001/state/initial-admin-credential（权限 0600）。
        请用 cat /tmp/TestInstallPackageSHA256MatchInstalls4228717954/001/state/initial-admin-credential 读取，文件为两行：username: 账号、password: 口令。
        打开面板输入凭据文件里的账号与口令，建议登录后设置一个新口令（可选，不强制）；改密成功后该文件会自动删除。
        安装失败: installer: 内核版本不满足: requires_kore=">=0.1.0 <0.2.0" 不满足当前内核 0.2.0
FAIL
FAIL	github.com/pengtang1024/kore/cmd/kored	84.019s
...
[FAIL] 全仓 -race 未通过（exit=1，88s）—— 数据竞争 / 测试失败 / 编译失败均阻断
```

> 注：`TestScenarioDigestDefaultIndexFromConfig` 日志中临时凭据路径原文为 `/tmp/TestScenarioDigestDefaultIndexFromConfig604458137/001/state/initial-admin-credential`（此处按日志原文保留，仅为路径、非凭据内容；G-30 不命中，测试临时目录随机名）。

归因（**代码/配置真问题，v0.2.0 bump 遗漏的测试夹具**）：`kore` 内核 `VERSION` 已升至 `0.2.0`，但 `cmd/kored` 的测试包夹具仍写死 `requires_kore: ">=0.1.0 <0.2.0"`：

- `kore/cmd/kored/install_test.go:198`（`writeCLITestPackage` 内 manifest 常量）——直接造成 5 个顶层失败用例（含 `TestScenarioDigestFromSidecar` 2 个子用例，共 7 条 `--- FAIL:`）。
- 同一文件族中还可核查 `kore/cmd/kored/serve_fixture_test.go:19`（`testRequiresKore = ">=0.1.0 <0.2.0"`，供 `serve_package_test.go:41` 使用）与 `kore/cmd/kored/testdata/echoplugin/main.go:19`（`requiresKore = ">=0.1.0 <0.2.0"`）；两者目前未直接驱动上述 5 个失败，但同属 0.2.0 兼容口径滞后。
- 其余 17 个包全部 `ok`，**零 `WARNING: DATA RACE`**——不是竞态，也不是网络/缓存问题。

**可执行修复**：把 `kore/cmd/kored/install_test.go:198` 的夹具 `requires_kore` 抬为 `>=0.1.0 <0.3.0`（与 29 个兄弟仓及索引的 v0.2.0 口径一致），同步核查 `serve_fixture_test.go:19` 与 `testdata/echoplugin/main.go:19`；注意保留 `install_scenario_test.go:284-285` 的纯版本区间比较表（`{">=0.1.0 <0.2.0", "0.2.0", false}` 是合法单测，不应改）。改后重跑 `make race-full`（第 19 段判据本体）与 `make check`。

### 3.4 第 20 段 · usability-check（WARN 级，不阻断）

```text
[FAIL] A1 waf: ZeroParam 真跑失败: FAIL	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.461s / ok  	github.com/pengtang1024/kore-plugin-waf/tests/fault	0.005s [no tests to run] / FAIL
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
usability-check: 0 pass, 280 warn, 1 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）
[WARN] usability-check 有 2 处新违规（WARN 级不阻断：判据未放宽，单跑 bash scripts/usability-check.sh 为 exit 1；转阻断条件见 .agents/QUALITY-GATES.md §G-33）
```

归因（**兄弟仓测试环境限制：unshare uid_map**）：单仓复现 `cd kore-plugin-waf && GOWORK=off go test -run ZeroParam -count=1 ./...`：

```text
unshare: write failed /proc/self/uid_map: Operation not permitted
FAIL	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.184s
```

VM 未提供可用 user namespace（`unshare -Urm` 写 `/proc/self/uid_map` 被拒），`tests/e2e` 依赖该能力；与 waf 代码或 v0.2.0 发版无关。**修复建议**：在 `usability-check.sh` A1 的 `go test -run ZeroParam ./...` 排除需要 `unshare`/root 的 `tests/e2e` 包（仅跑 in-process 零参数用例所在的包），或在 CI/VM 开启 user namespace；当前按 G-33 仅 WARN，不阻断 `make check`。

## 4. 判据文本与当前架构不符（非阻断，需同步）

| 位置 | 现状 | 事实 | 建议 |
| --- | --- | --- | --- |
| `kore/Makefile:603`（第 13 段标题） | `插件仓开源资产（G-26 延伸：27 仓九件套 + ...）` | 脚本 `plugin-oss-check.sh` 动态 glob 扫描，实跑 **30 pass**（29 插件 + 索引仓）；宿主 `AGENTS.md` G-26 已于 14:21:51 更新为 30 仓 | 把第 13 段文案「27 仓」同步为「30 仓」 |
| G-20 判据①②（`presets-check.sh`） | 对所有索引 `depth_level=production` 插件硬要 `tests/fault/` + `tests/boundary/` | `panel-desktop` / `panel-web` 为 UI 面板仓，无 Go 服务插件故障注入面；造成 §3.1② 4 条阻断 FAIL | 按 §3.1② 二选一裁决并留痕 |
| G-33 A1（`usability-check.sh`） | 要求所有 `kore-plugin-*` 均含 `Test.*ZeroParam` in-process 用例 | 两面板仓已补 `usability_test.go:17 TestWriteMethodsZeroParam`，本轮 A1 实际 PASS；旧的「A1 对新面板仓 FAIL」（integration-build2 §12.4）已随面板仓补齐消失 | 无需改动，仅在后续新增非 Go 插件仓时注意边界 |

## 5. WARN 与非阻断项

- 1/21 `docs-check`：15 份文档行数越界 WARN；
- 9/21 `case-check`：4 个文档 URL owner 段含大写；
- 12/21 `secret-check`：5 处 grep 正则模式片段，非明文凭据；
- 14/21 `store-check`：100 条 `DOC_VERSION_DRIFT`（兄弟仓 README/CONTRIBUTING 中 `dist/<id>-<ver>.tar.gz` 示例版本滞后于 `info.json.version`；WARN 级，单跑 exit 1、段内不阻断；涉及 app-deploy / backup / container / … / waf 等 27 仓）；
- 15/21 `presets-check`：21 WARN（20 条 `fault-synthetic-pending.txt` 合成登记期限 v1.1 + 1 条 `ssh-guard` 陈旧登记提示移除）；
- 18/21 `race 门禁`：`panel-desktop` / `panel-web` 无 `tests/boundary/*_test.go` → SKIP（接线完整，新增用例自动生效），本仓 `make race` SKIP（无 `tests/boundary`）；
- 20/21 `usability-check`：280 WARN（其中 A3/A4/A5 存量见 `scripts/usability-pending.txt`，A3 282 处变量入参仅 INFO 人工核）。

## 6. 未验证项

- `make check` 之外的信息入口未跑：`make cross-vet`、`make compat-info`、`make idle`、`make budget-check`、`make mem`、`pnpm -C web test`（≥100 例前端单测，前轮 integration-build2 §13.2 已绿，本轮未重复）；
- 宿主 Gitea/GitHub/Gitee 三端 CI 未跑（仅本地 VM 21 段）；
- 离线复跑未触发：本轮 `goproxy.cn` 全程可达，无模块下载超时，故无「默认网络 vs 离线复跑」双结果需要对照；
- `kore/AGENTS.md` 14:21:51 之后的新文档未在 14:17:39 快照内（仅文档文案变更，脚本按 glob 动态扫描，不影响执行结果）。

## 7. 证据索引与 VM 清理

证据目录：`kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/gate-full/`

| 文件 | 内容 |
| --- | --- |
| `00-keygen.log` / `00-seed.log` / `00-seed-copy.log` / `00-qcow.log` / `00-virt-install.log` / `01-vm-ip.log` / `01-ssh.log` | VM 创建与登录 |
| `02-toolchain-before.log` / `02-vm-toolchain.log` / `02-vm-toolchain2.log` | VM 工具链安装（Node 24.21.0 / pnpm 12.26.0 / Go 1.26.8 / make/gcc/git/python3/xz） |
| `02-snapshot-sha256.txt` / `03-transfer.log` / `03-transfer2.log` | 快照校验与传入（首轮排除规则误伤记录 + 修正后正式快照） |
| `04-proxy-probe.log` | Go proxy 可达性探测 |
| `05-make-check-wrap.log` / `07-make-check-wrap.log` / `07-scp.log` / **`07-make-check-final.log`** | 首轮作废记录与正式 21 段完整输出（1,175 行，`MAKE_CHECK_EXIT=2`） |
| `06-zero-intrusion-build-probe.log` | 首轮快照误伤 `internal/core/config` 的构建错误原文（作废证据） |
| `08-firewall-boundary-repro.log` / `08-ulimit-repro.log` | firewall `ulimit -v` SIGSEGV 独立复现 |
| `09-waf-a1-repro.log` | waf A1 `unshare uid_map` 独立复现 |
| `10-logs-race-retry.log` | logs `make race` 隔离复跑 PASS（证实 flake） |
| `11-vm-cleanup.log` | VM 清理 |

VM 清理：`virsh destroy kore-gf1` exit 0、`virsh undefine kore-gf1 --remove-all-storage` exit 0（删除 `vda` qcow2 与 `hda` seed.iso），`/mnt/data/vm/kore-gf1-seed.iso` 与本地一次性 key / seed / 快照 tarball 已删除；`virsh list --all` 仅余原有 `tiny10-live`、`win11-live`（均关闭），未碰在跑 VM。
