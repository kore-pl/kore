> 状态: C5 独立验收完成（结论 FAIL，阻塞合入）· 角色: alert-verifier（verifier，独立于 C1/C2/C3/C4 实现者）· 日期: 2026-12-12 · 里程碑: M5
> 上游: [ADR-0077](../../docs/DECISIONS/0077-alert-storm-design.md) §5/§6 · [DESIGN-ALERT-STORM](../../docs/DESIGN-ALERT-STORM.md) §2/§3/§6 · [VM 可行性](alert-storm-vm-feasibility.md)（结论 A：KVM 可用）
> 写域: 仅本报告 + `.agents/specs/0011-alert-storm-c5-verification/evidence/ubuntu/` + 自建 VM `kore-c5`。未改生产代码 / 文档 / Makefile / 他人证据，未提交。

# ADR-0077 C5 独立验收报告（告警风暴修复）

## 0. 总评（据实判定，不粉饰）

**FAIL —— 阻塞合入。建议 lead 先修复 F1/F2/F3 三项后重跑 A 面，不建议整体回退设计实现。**

| 面 | 结论 | 一句话 |
| --- | --- | --- |
| A · 全套门禁 | **FAIL** | `go vet` / `go test` / `make race-full` / `make cross-build` / `make check` 均真红；其中 C1 一处编译错误使 `cmd/kored` 根本编不过，C3 的迁移审计在新建库也写入，打红 11+ 条既有审计计数测试。 |
| B · 断言覆盖复核 | **部分通过** | C1 三 GET 零写 / 通知一次派发、C2 稳定 title+seen、C3 迁移四组断言、C4 版本与文档一致性均核对并实跑通过；但 C1 新增的 `TestRetryExhaustedEmitsExactlyOneAlert` 断言用子串计数，把「已达上限」标题误算进「启动失败」，自身红。 |
| C · 真机四项判据 | **PASS（4/4）** | VM 内隔离实例（非 8787）实测：面板读零增长、构造耗尽事件 1 条告警+1 次 webhook、已读不回弹/新签名回红点、存量 5 旧签名一次清理且二次 0 删除+审计 1 条。 |

**是否建议 lead 修复或回退**：必须修复后重验（F1 编译错误是阻断级，当前 HEAD 不可构建）；设计方向（埋点迁出读端点、稳定 title、保留 seen、一次性迁移）经 C 面真机验证是正确且生效的，**不建议回退到旧实现**。F5（imp-kore 的 embed 缺口）属并行提交引入，另案处理，不计入告警修复回归但同样阻塞全量门禁。

## 1. 独立性与边界声明（G-09 / G-29）

- **G-09**：本报告由 verifier `alert-verifier` 独立产出。开工前读过 C1/C2/C3/C4 证据的**断言清单**，但**未采信其"通过"结论**——所有命令均按 ADR-0077 §5 / DESIGN §2 原文在自建 VM 中独立复跑，证据自行落盘；对失败项自行做 file:line 根因定位与 C3 前对照实验。
- **G-29**：**本轮是否改动过主实例的运行态配置：否。** 未读写 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`、8787 端口、宿主系统配置或任何他人 VM。真机实例独立 `--config=/tmp/kore-c5-iso/config.yaml`，state/run/log 全在 `/tmp/kore-c5-iso/`，监听 `127.0.0.1:18787`（非 8787）。
- **写域**：仅本报告、自建证据目录、自建 VM `kore-c5`（用完已清理，见 §8）。未改任何生产代码 / 文档 / Makefile / 其它 ADR / 他人证据；未 git add / commit / push。
- **被验对象**：`git archive HEAD | tar -x` 快照，`HEAD=1dbf2b1`（C4），包含 C1 `b05129f` / C2 `12830d7` / C3 `54dc6b6` / C4 `1dbf2b1` 与并行 imp-kore 三笔提交。验收期间 HEAD 又前进到 `6d026a4`（lead 补落文档/证据，无代码改动），不影响本结论。工作树有 143 项他人未跟踪/在途文件，故一律用干净归档快照作判据。

## 2. 环境与方法（关键：VM 内执行）

- VM：`kore-c5`，Ubuntu 24.04 noble，KVM domain（`--virt-type kvm --cpu host-passthrough`，4 vCPU/4 GiB），IP `192.168.122.135`；cloud-init 装 git/make/gcc/libc6-dev/jq/python3。
- Go：宿主 `/usr/lib/go-1.26` 打包进 VM，`go version go1.26.8 linux/amd64`，满足 `kore/go.mod` 的 `go 1.26`。
- 代码：宿主 `git archive HEAD` → VM `/home/kore/work/kore`；兄弟仓（26 插件 + `kore-plugins`）同样以各自 HEAD 归档进 `/home/kore/work/`，供 `make check` 跨仓段使用。
- **首次 A 轮 invalidate**：第一次拷贝 Go 工具链未解符号链接（`/usr/lib/go-1.26/src → ../../share/go-1.26/src`），导致全包报 `package net is not in std`，不是代码问题；重拷 `tar -h` 后该现象消失。首次 A 日志保留在 `evidence/ubuntu/A/`，**权威结果为 A2**。
- **VM 内验证适配（均未落工作区、未提交，HEAD 缺陷仍判 FAIL）**：
  1. imp-kore `d4b362e` 删除 `web/migrate-cron.js` 等 4 个源文件，却未同步改 `web/embed.go:111` 的 `//go:embed` 清单（`dist/migrate-cron.js` 等 4 项无源）→ 干净树编译必失败。VM 快照中 `make web-dist` 后补 4 个**空占位 js** 仅用于让编译继续，以验证告警逻辑。
  2. C1 编译期守卫 `var _ recordAlertFunc = (*httpapi.Server).RecordAlert` 类型不匹配（方法表达式带 receiver 参数），VM 快照中改为 `var _ recordAlertFunc = (&httpapi.Server{}).RecordAlert`（方法值）以继续跑运行时验证。**该改动仅存在于 VM 快照；原始 F1 缺陷仍判 FAIL。**
  3. `make check` 的 frontend 段会重建 `web/dist` 并清掉占位文件，B/C 面每轮前重新补占位。

## 3. A 面：全套门禁（命令原文 + 退出码 + 关键输出）

证据：`evidence/ubuntu/A2/*.{cmd,exit,log}`（权威）、`A/*.{cmd,exit,log}`（首次工具链故障轮）。

| 命令 | 退出码 | 关键输出 / 归因 |
| --- | --- | --- |
| `make docs-check` | 2（A 轮；A2 未重复） | `docs-check: 4 pass, 1 warn, 1 fail`；唯一 FAIL 是 7 条相对链接断链，指向 `.agents/verify/fault-serial.md`、`.agents/verify/g28-appdeploy-discover-maturity.md`、`.agents/specs/0008-db-package-surface/vm-verify.log` 等**未被 git 跟踪、因而不在归档快照中**的证据文件。lead 提醒的工作树侧 0010 spec 缺「里程碑」FAIL 同样来自未跟踪文件。**两者都不是告警修复回归**，不在本卡写域，未修。 |
| `make secret-check` | 0 | `secret-check: 0 FAIL / 52 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |
| `bash scripts/log-check.sh` | 0 | `log-check: 8 pass, 0 warn`（G-23 台账齐） |
| `bash scripts/thin-shell-check.sh` | 0 | `thin-shell-check: 4 pass, 0 fail（扫描 219 个可执行 .go 文件）`；supervisor 未 import store/httpapi（G-01） |
| `go vet ./...` | 1 | `cmd/kored/serve_alert_notifier.go:17:25: cannot use (*httpapi.Server).RecordAlert ... as recordAlertFunc` → **F1，C1 引入，告警修复回归** |
| `go test -count=1 -timeout 200s ./...` | 1 | `cmd/kored [build failed]`（F1）；`httpapi/TestAuditQuerySinceKeyFilter`、`scheduler/TestAuditCleanMaxRecordsTrim`、`store` 7 条审计计数测试、`supervisor/TestRetryExhaustedEmitsExactlyOneAlert` FAIL → **F2（C3）+ F3（C1 测试断言）** |
| `make race-full` | 1（make 退出 2） | 同为上述 FAIL；`pluginapi` 外的全仓 `-race` 未通过 |
| `make pluginapi-race` | 0 | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，零 DATA RACE）` —— 新增适配器/合并状态无数据竞争 |
| `make cross-build` | 1（make 退出 2） | 首个编译错误同为 `serve_alert_notifier.go:17:25`（F1），五目标真编译未过 |
| `make check` | 1（make 退出 2） | 21 段中：docs-check（未跟踪证据）、`repo-check` 的 `kore-plugin-` 测试夹具引用（这些文件最近提交为 `850b913`/`a147000`/`c37f319`，**四张告警卡均未触碰**）、`zero-intrusion` 构建 kored（F1）、插件仓 boundary/fault/race（firewall ulimit 段错误、runtime-node 缺 Node.js、ssh-guard 真主机进程）、`cross-build`（F1）、全仓 `-race`（F2/F3）、G-33 usability（stage WARN）等多段 FAIL；逐段原文见 `A2/make_check.log`。**告警修复相关红项为 F1/F2/F3，其余归因并行提交/环境/存量。** |

## 4. B 面：单测断言覆盖复核（不只绿，核对断言）

证据：`evidence/ubuntu/D/*.{cmd,exit,log}`、`B2/*.log`。以下定向命令均在 VM 快照（含 §2 的 VM-only 适配）执行。

### C1（埋点迁出 + 通知出口）
- 断言原文核对：`handlers_alerts_test.go:366/386/402` 三个 GET 用 `fakeAlertSink` 断言 `len(sink.records)==0`；`:447` 一次 `RecordAlert` → 1 落库 + 1 webhook 且 150ms 无第二条；`:487` 落库失败 → 0 派发（ADR-0054 不回退）。旧 `TestPluginAlerts`/`TestMetricsRedlineAlert`/`TestSlotAlert` 已删除，未留假绿。
- 定向实跑：`go test -count=1 -timeout 200s -run '^(TestPluginReadHasNoAlertSideEffect|TestMetricsReadHasNoAlertSideEffect|TestSystemInfoReadHasNoAlertSideEffect|TestRecordAlertPersistsThenDispatchesOnce|TestRecordAlertNoDispatchOnPersistFailure)$' ./internal/core/httpapi/...` → **exit 0**。
- `serve_alert_notifier_test.go:46/71/106/123` 四个绑定测试（回填前落库、回填后首条派发、错误上抛、nil 静默）→ 定向 `go test ... ./cmd/kored/...` **exit 0**。
- `supervisor/alert_test.go:153` 一次耗尽断言「已达上限恰好 1 条、意外退出 1 条、启动失败 3 条、detail 含 attempts/next_delay/err」；整链确为 1 crash + 3 start-failed + 1 exhausted。**F3**：`countAlertTitle` 用 `strings.Contains`，"连续启动失败已达上限" 也被算作"启动失败"，断言得到 4≠3 → 该新增测试自身红；生产事件数量本身正确（日志显示恰好 3 条"启动失败"+1 条"已达上限"）。按 lead 拍板：稳定 title + 5 分钟合并会把 3 条并为 1 条 `count=3`，用户看到 2 条——C 面观测与此一致。

### C2（稳定 title + 合并保留 seen）
- 断言原文核对：`alerts_test.go:83` 数值 `restarts=17→18` 仍命中合并、`count=2`、`Seen` 保持；`:111` `capability.denied` n=10→n=5 合并为 15 且已读保持、窗口外 n=2 新记录未读；`:153` 窗口外新记录 `Seen=false`；`:203` 500 条裁剪回归；`store/alerts.go:151` 已删 `rec.Seen=false`。
- 定向实跑（含 **`deny_opt_test.go::TestPutAlertCountedSingleTransaction` 仍绿**）：`go test -count=1 -timeout 200s -run '^(TestPutAlertDedupMerge|TestPutAlertStableTitleNumericDetailMerge|TestPutAlertCountedDenyBurstKeepsSeen|TestPutAlertMergeWindowExpiry|TestPutAlertDifferentTitleOrSource|TestAlertsTrimToMax|TestPutAlertCountedSingleTransaction)$' ./internal/core/store/...` → **exit 0**（`ok .../internal/core/store 0.841s`）。

### C3（存量一次性清理）
- 正则与源码逐字对照：`b05129f^:internal/core/httpapi/alerts.go` 旧 title 为 `插件 <name> 运行失败`、`插件 <name> 反复重启（N 次）`、`主壳内存超红线`、`goroutine 数超红线（N）`、`常驻槽位已满（N / 3）`；`alert_migrate.go:28-37` 五条正则（全角括号、`[0-9]+`）逐字匹配，source 收口；C1 新签名不命中。
- 断言原文核对：`alert_migrate_test.go:34` 删 5 留 7 + 审计 + 标记值；`:113` 同实例重复 0 删、两次重开仍 0 删、审计恒 1 条、bbolt 锁释放；`:191` 审计桶缺失回滚（fail-closed）。
- 定向实跑：`go test -count=1 -timeout 200s -run '^(TestMigrateLegacyAlertsDeletesOnlyLegacySignatures|TestMigrateLegacyAlertsIdempotentAcrossReopen|TestIsLegacyAlertSignatures|TestMigrateLegacyAlertsAuditFailureRollsBack)$' ./internal/core/store/...` → **exit 0**（`ok 0.063s`）。
- **F2（C3 回归）**：`MigrateLegacyAlerts()` 在无旧记录时也走 `writeAlertMigrateAudit(tx, 0)`，导致每个新库 `store.Open` 都多一条 `{action=store.alert_migrate,deleted=0}` 审计；`TestAuditPutAndListRoundTrip` 等 11+ 条既有审计计数测试因此红。对照实验：VM 内归档 `79ce6fd`（C3 前）跑同两条测试 → **exit 0**；当前 HEAD → FAIL。**归因 C3，非 imp-kore、非告警设计回归。**

### C4（版本 / 文档）
- 版本三处一致：`Makefile:29`、`cmd/kored/main.go:17`、`docs/CORE.md:13` 均为 `0.1.18`（`CHANGELOG.md:12` 同为 0.1.18），与 C4 证据相符。
- `docs/DATA-MODEL.md:179/181/410` seen 契约与存量清理口径已改；`docs/CORE.md:64/182` 读端点埋点描述已删；`docs/RESOURCE-MODEL.md:318` 红线归属已补；`docs/DECISIONS/0071-...:195-199` append-only §8 注记存在且原文未改。
- 四张告警卡均未改 imp-kore 相关文件（line 66 的 `kore-plugin-` 夹具引用文件最近提交为 `850b913`/`a147000`/`c37f319`）；`git status` 复核四卡的 `.go` / 文档路径均 clean。

## 5. C 面：真机四项判据（VM 内隔离实例，G-29）

证据：`evidence/ubuntu/C/summary.txt`、`panel_*.json`、`t2_*.json`、`t3_*.json`、`migrate_*.json`、`webhook_payloads.log`、`kored.log`。

| 判据 | 结果 | 实测原文（命令 → 响应） |
| --- | --- | --- |
| ① 打开告警面板不写告警 | **PASS** | 隔离实例 `GET /api/v1/plugins`、`/system/metrics`、`/system/info` 各 10 次；`GET /api/v1/alerts`：`panel_before count=0 unread=0` → `panel_after count=0 unread=0`。 |
| ② 一次 retry_exhausted → total+1 且 webhook 收到 1 次 | **PASS** | 构造一次耗尽签名事件 `POST /api/v1/alerts {severity:critical,source:plugin,title:"插件 c5fake 连续启动失败已达上限"}` → 返回 `id=01797055729656665561-000000,count=1,seen=false`；`t2_after count=1 unread=1`；webhook 日志该事件恰好 1 条 payload（日志中另 2 条来自判据③的两次写入，title/detail 可区分）。说明：用管理桥构造事件而非真实假插件崩溃（G-29 隔离实例无插件包），与任务卡「用假插件或构造」口径一致。 |
| ③ 已读不回弹 / 新签名回红点 | **PASS** | `POST /alerts/<id>/seen` → `{"seen":true}`；同签名再写 → `count=2,seen=true,unread=0`（红点不回归）；新签名 `插件 c5fake 意外退出` → `unread=1`（红点回归）。 |
| ④ 存量清理幂等 + 审计 | **PASS** | 构造 state.db：`seeded legacy=5 keep=3`；第 1 次启动 `alerts=3`，仅 3 条保留项存活；第 2 次启动仍 `alerts=3`（0 删除）；`GET /api/v1/audit?since=2020-01-01T00:00:00Z&action=store.alert_migrate` → `total=1`，`result=ok`，`detail=[{deleted:5},{marker_key:alert_legacy_noise_cleaned_v1}]`。 |

## 6. FAIL 明细与归属

| 编号 | 现象 | 归属 | 阻断级别 |
| --- | --- | --- | --- |
| F1 | `cmd/kored/serve_alert_notifier.go:17` 方法表达式签名为 `recordAlertFunc` 赋值失败 → `go vet`/`go test`/`race-full`/`cross-build`/`make check` 全红 | **C1 告警修复引入**（`b05129f`） | 阻断，必须修 |
| F2 | `store.Open` 每次新库写 `deleted=0` 的 `store.alert_migrate` 审计，打红 11+ 条既有审计计数测试；`httpapi`/`cmd/kored`/`scheduler`/`store` 全量测试红 | **C3 告警修复引入**（`54dc6b6`）；C3 前 `79ce6fd` 对照 exit 0 | 阻断，必须修 |
| F3 | `supervisor/alert_test.go:37` `countAlertTitle` 子串匹配把「连续启动失败已达上限」计入「启动失败」，`TestRetryExhaustedEmitsExactlyOneAlert` 断言 4≠3 | **C1 新增测试自身缺陷**（`b05129f`） | 阻断（全量测试红），必须修 |
| F4 | `make docs-check` 断链 7 条 / 工作树 0010 spec 缺里程碑 | 未跟踪证据文件，不在告警卡写域；lead 已提示 | 不归咎告警修复 |
| F5 | `web/embed.go:111` 仍嵌入 imp-kore 已删的 4 个 js → 干净树编译失败 | imp-kore `d4b362e` 并行提交 | 阻断全量门禁，另案 |
| F6 | `make check` 的 repo-check / 插件 boundary/fault/race / G-33 usability 多段 FAIL | 存量夹具、VM 环境（缺 Node.js、ulimit 段错误、真主机进程）与既有 WARN 清单；四张告警卡均未触碰相关文件 | 不归咎告警修复 |

## 7. 修复建议（供 lead）

1. **F1**：把守卫改成方法值 `var _ recordAlertFunc = (&httpapi.Server{}).RecordAlert`（或改 `recordAlertFunc` 为带 receiver 的方法表达式签名并使回填点相应调整），重跑 `go vet ./...` + `make cross-build`。
2. **F2**：`MigrateLegacyAlerts` 仅在 `deleted > 0`（或首次有旧记录）时写审计/标记，避免新库产生噪声审计；或显式更新受影响的既有审计计数测试基线（需裁决）。重跑 `go test ./...` 全绿。
3. **F3**：把 `countAlertTitle` 改为精确 title 匹配（或断言用不同子串如「启动失败已达上限」区分），重跑 supervisor 包。
4. **F5**：由 imp-kore owner 同步 `web/embed.go` 清单（删 4 项），否则任何干净构建仍红。
5. 修完 1–3 后由 verifier 在 VM 内重跑 A 面全套；C 面四项已 PASS，逻辑无需回退。

## 8. 证据与 VM 清理

- 证据目录：`.agents/specs/0011-alert-storm-c5-verification/evidence/ubuntu/`（`A/`、`A2/`、`B/`、`B2/`、`C/`、`D/`，共 107 个文件；每步含 `.cmd` 命令原文、`.exit` 退出码、`.log` 输出）。
- VM 清理：`virsh destroy kore-c5` + `virsh undefine kore-c5 --remove-all-storage`，并清理宿主 `/mnt/data/vm/kore-evidence/` 下的临时镜像 / seed / 归档快照；未触碰 `tiny10-live` / `win11-live` 或其它 agent 的 VM。清理回执见 `evidence/ubuntu/vm-cleanup.txt`。
