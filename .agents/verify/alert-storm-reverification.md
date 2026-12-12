> 状态: C5 复验完成（结论 **PASS**，告警修复范围可合入）· 角色: alert-reverify（verifier，独立于 C1/C2/C3 修复实现者）· 日期: 2026-12-12 · 里程碑: M5
> 上游: [C5 首轮 FAIL 报告](alert-storm-verification.md) §3/§4/§6 · [VM 可行性](alert-storm-vm-feasibility.md)（结论 A）· [ADR-0077](../../docs/DECISIONS/0077-alert-storm-design.md) §5/§6
> 写域: 仅本报告 + `.agents/specs/0012-alert-storm-reverify/evidence/ubuntu/` + 自建 VM `kore-c6`（已清理，见 §7）。未改生产代码 / 文档 / Makefile / 台账 / 他人证据，未 git add / commit / push。

# ADR-0077 告警风暴修复 · 独立复验报告

## 0. 总评与合入建议

**PASS（告警修复范围）。建议合入 F1+F3 `f5f7d75` 与 F2 `346558d`，不需要继续修复告警三缺陷，也不回退设计实现。**

| 面 | 结论 | 一句话 |
| --- | --- | --- |
| A · 门禁 | **告警相关全绿** | `go vet` / `go test` / `race-full` / `cross-build` / `pluginapi-race` 五项 exit 0；`make check` 与 `make docs-check` 仍 exit 2，但逐段核对后**所有 FAIL 均为非告警归因**（他人未跟踪证据 / 夹具 / 插件仓环境 / G-33 WARN），原先由 F1/F2/F3 打红的 11/21、17/21、19/21、21/21 段已转绿。 |
| B · 三处精确对照 | **PASS** | F1 守卫已是方法值且 `go vet` 零命中；F2 新库零审计 + 10 条原红审计计数测试恢复 + 79ce6fd 基线仍绿 + C3 deleted>0 四断言保持；F3 耗尽测试转绿且断言改用完整 title。 |
| C · 真机抽验 | **PASS（1/1）** | 隔离实例 30 次面板读端点请求后 `count=0 / unread=0`，零增长，未破坏真机行为。 |

**边界说明**：本报告只对 ADR-0077 告警修复三处缺陷下 PASS 结论。`make check` / `make docs-check` 的全仓红项不属于本卡写域、不归咎告警修复，**仍由各自 owner 处理**（见 §3 非告警归因清单）；全仓整体门禁目前不是全绿状态，lead 合入时应知悉这一点，但不应因此再用 F1/F2/F3 阻塞告警修复。

## 1. 独立性与边界声明（G-09 / G-29）

- **G-09（角色不可兼任）**：本报告由 verifier `alert-reverify` 独立产出，与 implementer `alert-embed-fix`（F1/F3）、`alert-migrate-fix`（F2）不是同一角色。开工前**读过**三份修复证据/`c5` 报告的断言清单，但**不采信其"通过/预期"结论**：全部命令在自建 VM `kore-c6` 内按 ADR-0077 §5 / C5 报告 §3 原文独立复跑，证据自行落盘；对基线 F5 embed 缺口自行做了 file:line 定位与 VM-only 处置。
- **G-29（运行态写边界）**：**本轮未改动主实例任何运行态**——未读写宿主机 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未触碰 8787 端口、宿主系统配置或他人 VM。C 面真机抽验在 VM 内独立实例 `--config=/tmp/kore-c6-iso/config.yaml`，state/run/log 全在 `/tmp/kore-c6-iso/`，监听 `127.0.0.1:18787`（非 8787）。
- **写域**：仅本报告、`.agents/specs/0012-alert-storm-reverify/evidence/ubuntu/`、自建 VM `kore-c6` 及宿主 `/mnt/data/vm/kore-c6-evidence/`（VM 临时镜像/工具链/证据暂存，用完已删）。无生产代码 / 文档 / Makefile / 台账 / 他人证据改动，无提交。

## 2. 环境与被验对象

- **被验对象**：`git archive <HEAD> | tar -x` 干净快照；`HEAD=346558df13328ea2694ea9af86af70c1ddc3296b`（F2），含 F1/F3 `f5f7d7578b8b0d15f015fc8ea3c737ee89cc8554`；对照基线 `79ce6fd5df586bb5f67ec283cd4d4b17eec632b6`（C3 之前）。兄弟仓（26 插件 + `kore-plugins`）各自 `git archive HEAD` 进同一工作层，供 `make check` 跨仓段使用。工作树有 138 项他人未跟踪/在途文件，故一律用干净归档快照作判据。
- **F5 前提已核实**：`9c81a9a`（embed 清单移除 site-migrate / migrate-db / migrate-cron / migrate-rewrite 四个已删 js）+ `374a95d`（恢复被并发误卷入的清单）均为 HEAD 祖先；HEAD 的 `web/embed.go` 清单已不含那四项，归档快照 `make web-dist` 后 71 个 embed 路径全部有源，**F1 修完后干净树编译不再受 F5 阻断**，本轮 HEAD 快照未补任何占位。
- **VM**：`kore-c6`，Ubuntu 24.04 noble，KVM domain（`--virt-type kvm` / `--cpu host-passthrough`，4 vCPU / 4 GiB），IP `192.168.122.30`；cloud-init 装 git/make/gcc/libc6-dev/jq/python3/curl/rsync/file。构建期只见 `kore-c6` 与关闭态 `tiny10-live` / `win11-live`（另一 agent 的 `kore-d2` 期间由其自己清理，本轮未触碰）。
- **Go**：宿主 `/usr/lib/go-1.26` 用 `tar -h` 解符号链接打包 scp 进 VM，`go version go1.26.8 linux/amd64`，满足 `kore/go.mod` 的 `go 1.26`。
- **VM-only 适配（如实披露）**：**仅基线快照** `79ce6fd` 早于 F5 修复，`web/embed.go` 仍列已删的 4 个 js → 归档后 `go test ./internal/core/httpapi/...` 报 `pattern dist/alert-rules.js: no matching files found`（先跑 `make web-dist` 后缺的是那 4 项）。为完成 F2 基线对照，**只在 VM 内该基线快照补 4 个空占位 js**（`site-migrate.js` / `migrate-db.js` / `migrate-cron.js` / `migrate-rewrite.js`），不落工作区、不提交；HEAD 快照无需此适配。这一缺口是基线自身的历史 F5 状态，不归咎 F2，也不改变基线审计计数结论。

## 3. A 面：7 条命令（原文 + 退出码 + 关键输出）

证据：`evidence/ubuntu/A/*.{cmd,exit,log}`（21 个文件）。下列退出码为 **VM 内实测**，逐字落盘。

| # | 命令原文 | 退出码 | 关键输出 / 归因 |
| --- | --- | --- | --- |
| 1 | `go vet ./...` | **0** | 日志仅 `go: downloading ...`（首次拉依赖）；`grep -c serve_alert_notifier = 0`。**F1 已消除**：首轮 `serve_alert_notifier.go:17:25` 类型不匹配不再出现。 |
| 2 | `go test -count=1 -timeout 200s ./...` | **0** | `grep -c FAIL = 0`，17 个包 `ok`；`internal/core/store 3.273s`、`internal/core/supervisor 9.612s`、`internal/core/httpapi 9.923s` 全绿。**F2 的 11+ 审计计数测试、F3 的 supervisor 测试均恢复**。 |
| 3 | `make race-full` | **0** | 全仓 `-race` 通过，零 DATA RACE（首轮 exit 2 由 F2/F3 打红）。 |
| 4 | `make cross-build` | **0** | `[OK] 全仓五目标可编译`；`[OK] 交叉产物: linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64`；`[OK] 全仓交叉编译五目标全通过（exit 0，耗时 42141ms）`。首轮 F1 阻断已解除。 |
| 5 | `make pluginapi-race` | **0** | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，3s，零 DATA RACE）` —— 仍为首轮的 0。 |
| 6 | `make check` | **2**（make 聚合退出码） | 21 段中**告警修复相关段全部转绿**：第 11 段零侵入（构建 kored，首轮 FAIL）不再出现 FAIL、第 17 段 cross-build（首轮 FAIL）不再出现 FAIL、第 19 段全仓 `-race`（首轮 FAIL）不再出现 FAIL、第 21 段 `pkg/pluginapi` `-race` 明确 `[OK]`。剩余 FAIL 全为非告警归因，逐条如下。 |
| 7 | `make docs-check` | **2** | `docs-check: 3 pass, 1 warn, 2 fail`；2 FAIL 均为他人未跟踪证据/spec 元信息（逐条如下），**无一条涉及 ADR-0077 / DATA-MODEL / CORE / RESOURCE-MODEL 等告警同步文档**。 |

### 非告警归因红项逐条列明（`make check` / `make docs-check`）

| 出处 | FAIL 原文（摘要） | 归因 |
| --- | --- | --- |
| check 1/21 + docs-check 2/6 | `元信息不合规 3 处`（`.agents/specs/0010-siteroot-d1-verification/spec.md` 缺里程碑；`.agents/specs/0011-siteroot-d1-fix-redteam/spec.md` 缺状态/里程碑） | 他人未跟踪 spec，不在归档快照对应修复写域。 |
| check 1/21 + docs-check 3/6 | `相对链接断链 8 条`：`.agents/QUALITY-GATES.md → verify/fault-serial.md`；`0008-db-package-surface/vm-evidence.md → ./vm-verify.log`；`0076-site-root-unified-dir-review.md → portable-unified-dir-isolated-round23.md`；`FEATURE-GAP-BACKLOG.md` / `PLUGIN-MATURITY.md`（×4）→ `g28-appdeploy-discover-maturity.md` | 指向**未被 git 跟踪**的证据文件，干净归档快照中不存在；首轮报告 §3 已记录同类断链，数量由 7→8 随并行提交增加。 |
| check 4/21 | `源码中出现 kore-plugin- 引用（内核不得 import 插件仓库）` | 测试夹具引用，相关文件最近提交为 `850b913` / `a147000` / `c37f319`，四张告警卡均未触碰（首轮 F6）。 |
| check 15/21 | `firewall: 判据①不满足：go test ./tests/boundary/... → TestResourceExhaustion FAIL`；`runtime-node: 判据②不满足：E_NOTFOUND 未检测到 Node.js` | 插件仓环境/已登记缺类，非内核告警代码。 |
| check 18/21 | `kore-plugin-firewall: make race 未通过`、`race 门禁未通过`（ssh-guard 真主机进程类同首轮） | 插件仓 `-race` 环境问题（VM 内缺 Node.js / ulimit 段错误 / 真主机进程），与内核告警无关。 |
| check 20/21 | `A1 service 无 Test.*ZeroParam`、`A1 waf ZeroParam 真跑失败`、`G-33 有新违规` | 日志同时明确 `[WARN] usability-check 有 3 处新违规（WARN 级不阻断）`（AGENTS G-33 第 20 段暂 WARN 级，首轮 F6 同项）。 |

结论：**告警修复相关段是否全绿 —— 是。** 上表无一项可归因于 F1/F2/F3 或 ADR-0077 设计实现。

## 4. B 面：三处修复精确对照（不只全量绿）

证据：`evidence/ubuntu/B/*.{cmd,exit,log}`（15 个文件）。以下均为 HEAD 干净快照 / 79ce6fd 基线快照内独立实跑。

### F1 —— 编译守卫方法值 + vet 零命中

- `go vet ./...` exit 0，`serve_alert_notifier` **0 命中**（A 面第 1 条，日志已落盘）。
- 源码复核：`cmd/kored/serve_alert_notifier.go:14` 的 `recordAlertFunc` 仍是 4-string 签名；`:18` 守卫为 `var _ recordAlertFunc = (&httpapi.Server{}).RecordAlert` —— **方法值**（已绑定 receiver，类型恰为 `func(string,string,string,string) error`），不是首轮失败的方法表达式 `(*httpapi.Server).RecordAlert`（首参带 receiver，5 参数）。`recordAlertFunc` 定义与回填点 `:43 bind` / `:61 record(...)` 未动。
- 判定：**已彻底修复**，无 file:line 残留。

### F2 —— 新库零审计噪声 + 既有审计计数恢复 + 基线未变 + deleted>0 未误伤

| 对照项 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| ① 新库零审计/零标记 | `go test -count=1 -timeout 200s -run '^TestMigrateFreshStoreHasNoAuditOrMarker$' ./internal/core/store/` | 0 | `ok .../internal/core/store 0.021s`。新增测试对同一全新库连续两次 `Open`，审计桶与 `store.alert_migrate` 均 0 条、meta 标记 not-found。 |
| ② 原 11+ 红审计计数测试恢复 | `go test -count=1 -timeout 200s -run '^(TestAuditPutAndListRoundTrip\|TestAuditQuerySinceKeyFilter\|TestAuditCleanMaxRecordsTrim\|...\|TestTrimAuditToMax)$' ./internal/core/store/... ./internal/core/httpapi/... ./internal/core/scheduler/...` | 0 | 三个包全 `ok`（0.348s / 0.044s / 0.069s）；首轮红的 10 条具名测试（`TestAuditQuerySinceKeyFilter`、`TestAuditCleanMaxRecordsTrim`、`TestAuditEventPersistence`、`TestAuditRejectedByControlledDetail`、`TestCleanAuditDeletesOnlyExpired`、`TestCleanAuditBatchLimitAndIdempotent`、`TestCleanAuditKeepsUnparsableKeys`、`TestCleanAuditRejectsNonPositiveLimit`、`TestAuditPutAndListRoundTrip`、`TestTrimAuditToMax`）逐条恢复。 |
| ③ **79ce6fd 基线对照** | 同②命令，在 `/tmp/kore-c6-verify/baseline79/kore` | 0 | store 1.774s / httpapi 0.030s / scheduler 0.047s 全 `ok` —— 证明修复未改变 C3 前的基线行为（首轮该对照同为 0，但当时 HEAD FAIL；现在 HEAD 也 0）。基线因自身早于 F5 需 VM-only 4 空占位（见 §2 披露）。 |
| ④ C3 存量清理四项断言（deleted>0 路径） | `go test -count=1 -timeout 200s -run '^(TestMigrateLegacyAlertsDeletesOnlyLegacySignatures\|TestMigrateLegacyAlertsIdempotentAcrossReopen\|TestIsLegacyAlertSignatures\|TestMigrateLegacyAlertsAuditFailureRollsBack)$' ./internal/core/store/` | 0 | `ok .../internal/core/store 0.088s` —— 早返回 `if len(keys)==0 { return nil }`（`alert_migrate.go:96-100`）只截断无旧记录路径，未误伤删 5 留 7 / 审计 1 条 / 标记 / 幂等 / 回滚断言。 |

- 源码复核：`internal/core/store/alert_migrate.go:96-100` 为收集 `keys` 后的 `len(keys)==0 → return nil`；`deleted>0` 的「删除 → 审计 → 写标记」三步仍在**同一写事务**内（`:107-116`），fail-closed 语义未变。
- 判定：**已彻底修复**；①②③④ 四路对照无红项，无需 file:line 再定位。

### F3 —— 耗尽告警测试断言改完整 title

- `go test -count=1 -timeout 200s -run '^TestRetryExhaustedEmitsExactlyOneAlert$' ./internal/core/supervisor/` → **exit 0**，`ok .../internal/core/supervisor 0.228s`（首轮 4≠3 红）。
- 断言复核：`internal/core/supervisor/alert_test.go:197` 的 start-failed 计数片段已由 `"启动失败"` 改为完整稳定 title `"插件 echo 启动失败"`；生产三条 title 中 start-failed=`插件 echo 启动失败` 命中，exhausted=`插件 echo 连续启动失败已达上限`（`echo ` 后接「连续」，不含该连续子串）、crash=`插件 echo 意外退出` 均不命中 → 精确 3。`countAlertTitle` 实现与其它断言未动，生产事件逻辑未动。
- 判定：**已彻底修复**，不是靠放宽断言掩盖事件数。

## 5. C 面回归抽验（A 面告警相关全绿后做 1 项，G-29）

证据：`evidence/ubuntu/C/{panel_zero_growth.cmd,panel_before.json,panel_after.json,summary.txt,prep_build.log}`。

- 选最关键一项：**面板读零增长**（首轮 C 面判据①）。VM 内用 HEAD 快照 `make build`（exit 0）起隔离实例，`--config=/tmp/kore-c6-iso/config.yaml`，state/run/log 全落 `/tmp/kore-c6-iso/`，监听 `127.0.0.1:18787`；登录 HTTP 200、healthz 200，进程跨 SSH 调用存活。
- 命令：登录取 cookie → `GET /api/v1/alerts` 记 before → 对 `plugins` / `system/metrics` / `system/info` 各 10 次 GET（共 30 次）→ 再 `GET /api/v1/alerts` 记 after → python 比对。
- 实测：before `{"alerts":[],"count":0,"unread":0,"limit":100}`；after 同值；`panel_zero_growth=True`。
- 结论：修复未破坏真机面板零副作用行为。G-29 未碰 8787 主实例。

## 6. 失败项归属总表（对首轮 F1–F6 的处置）

| 编号 | 首轮现象 | 本轮复验 | 归属/结论 |
| --- | --- | --- | --- |
| F1 | `serve_alert_notifier.go:17` 方法表达式类型不匹配，全链红 | `go vet` / `cross-build` exit 0，零命中 | **已修**（`f5f7d75`），方法值守卫成立 |
| F2 | 新库 `deleted=0` 噪声审计打红 11+ 审计测试 | 四路对照全 0，基线仍 0 | **已修**（`346558d`），早返回仅截无旧记录路径 |
| F3 | `countAlertTitle` 子串把 exhausted 计入 start-failed，4≠3 | 定向测试 exit 0，断言用完整 title | **已修**（`f5f7d75`），生产事件数未改 |
| F4/F6 | docs 断链 / repo 夹具 / 插件 boundary·fault·race / G-33 WARN | 仍红，逐条见 §3 | 非告警归因；不修他人文件，不在本卡写域 |
| F5 | embed 清单含 4 个已删 js | HEAD 已不含（`9c81a9a`/`374a95d` 核实），HEAD 快照未补占位即编译通过 | 另案已修；仅 79ce6fd 基线快照需 VM-only 占位（§2） |

## 7. VM 清理确认

- `virsh dominfo kore-c6` 清理前核对：名称 `kore-c6`、UUID `b62af39c-e58c-4b0f-b888-0f77c3a5a788`、状态运行；`/mnt/data/vm/kore-c6-evidence` 为本轮自建目录（root 属主）。
- `virsh destroy kore-c6` exit 0（「域 'kore-c6' 已销毁」）；`virsh undefine kore-c6 --remove-all-storage` exit 0（删除卷 `hda`=`kore-c6.qcow2`、`hdb`=`seed.iso`）；`rm -rf /mnt/data/vm/kore-c6-evidence` 后回读 `SCRATCH_GONE`。
- 回读 `virsh list --all`：仅 `tiny10-live` / `win11-live`（均关闭），`virsh dominfo kore-c6` 报「无法获得域」——**kore-c6 已彻底销毁并解除定义**；未触碰他人 VM。宿主端归档 tarball / stage 暂存（约 400 MB）已从证据目录删除，仅留 41 个证据文件。

## 8. 证据索引

- 本报告：`.agents/verify/alert-storm-reverification.md`
- 证据：`.agents/specs/0012-alert-storm-reverify/evidence/ubuntu/`（41 文件）
  - `A/`（21）：7 条命令各 `.cmd` + `.exit` + `.log`
  - `B/`（15）：F2 四项 + F3 一项各 `.cmd` + `.exit` + `.log`
  - `C/`（5）：抽验命令、before/after JSON、build 日志、summary
- 未提交（lead 统一处理）。
