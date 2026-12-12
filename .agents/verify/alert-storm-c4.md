# ADR-0077 C4 · 版本 bump + 文档同步（G-06）证据

> 卡: C4（版本 / 文档 / 台账同步）· 归属: alert-docs-impl（scribe）· 日期: 2026-12-12
> 上游: [ADR-0077](../../docs/DECISIONS/0077-alert-storm-design.md) §1.5 / [DESIGN-ALERT-STORM](../../docs/DESIGN-ALERT-STORM.md) §1 C4 行、§6 C4 行
> 纪律: 只改文档 / 版本文件，不碰代码逻辑、不碰运行态、不在宿主机跑 go / make 编译类命令。

## 1. 改动清单（file:line，相对 `kore` 仓根）

| 文件 | 行 | 改动 |
| --- | --- | --- |
| `Makefile` | 29 | `VERSION ?= 0.1.17` → `0.1.18` |
| `cmd/kored/main.go` | 17 | `var version` 默认值 `0.1.16` → `0.1.18`（仅此一行，注释要求与 Makefile 一致） |
| `CHANGELOG.md` | 12–21 | 在 `## [Unreleased]` 段之后、`## [0.1.17]` 之前新增 `## [0.1.18] - 2026-12-12`：patch 口径 + 摘要，`### Fixed` 四条（读端点不再写告警 / 已读不被合并翻转 / 一次性清理存量噪声 / 运行时资源红线告警撤销且红线仍由 G-03 守护，明确不提供运行时超线通知） |
| `docs/CORE.md` | 13 | 版本基线 `0.1.16` → `0.1.18`，简述本版 fix（告警风暴）；原 imp-kore 的「站点迁移功能已于 2026-12-12 移除」括注原样保留 |
| `docs/CORE.md` | 64 | §2.4 `**告警写入埋点**` 段删去插件 `state=failed`/`restarts>3`（`GET /plugins`）、资源红线 RSS/goroutine（`GET /system/metrics`）、槽位 resident≥3（`GET /system/info`）三处读端点埋点描述；改为插件类告警由 supervisor `plugin.retry_exhausted`/`plugin.crash` 经窄接口 `AlertRecorder` 产生、资源/槽位运行时不再写 critical、前端 WARN 保留、G-03 离线门禁守红线；合并保留 `Seen` |
| `docs/CORE.md` | 182 | §3 `Collect()` 输入输出句：删「供 `GET /system/metrics` 观测点的资源红线告警埋点」，改为采样值只供前端本地 WARN、红线判据为 G-03 空载 60s 中位数、见 ADR-0077 §1.3 |
| `docs/DATA-MODEL.md` | 179 | §5 `alerts` bucket 契约：`合并即删旧键按当前时刻重写、seen 归 false` → 命中 5 分钟窗口累加 `count`、detail 取最新、**保留原 `Seen`**；仅新签名/超窗记录 `Seen=false`（ADR-0077 §1.4） |
| `docs/DATA-MODEL.md` | 181 | §5 表后补「告警 title 与存量清理」：稳定 title（数值入 detail）、红点语义、无 TTL 故随 0.1.18 一次性幂等清理（写审计、可追溯）、不手改运行态 `state.db`（G-29） |
| `docs/DATA-MODEL.md` | 410 | §11 deny 写放大段同步 seen 语义：同源突发合并命中窗口 `count+=n` 并保留原 `Seen`，已读后同类拒绝不再点亮（ADR-0077 §1.4） |
| `docs/RESOURCE-MODEL.md` | 318 | §7 判定阈值 / CI 规则后补「红线判据归属（ADR-0077 §1.3）」：红线为 G-03 离线门禁（`make mem` 空载 60s 中位数 / `make idle`），运行时 GET 采样不写 critical，前端 WARN 保留，未来运行时通知须另开 ADR（G-19 定时器白名单） |
| `docs/DECISIONS/0071-supervisor-backoff-retry.md` | 195–199 | 文末 append-only 追加 §8 注记：§4「反复重启告警更早触发属期望行为」是旧告警信号（累计水位）的历史描述；ADR-0077 §1.2 已把告警信号源换为连续失败事件，对外 `restarts` 单调语义不变，§7.3 / §7.4 R2 未被 supersede；原文未改一字 |
| `.agents/verify/alert-storm-c4.md` | 本文件 | 本证据 |

**未改**：`AGENTS.md`（门禁表不动）、`.agents/LOG/DECISIONS.md`（ADR-0077 行 architect 已写，不重复）、`.agents/LOG/DISPATCH.md`（见 §4）、任何 `.go`（除 `cmd/kored/main.go` 的 version 一行）、`web/**`、脚本、其它 ADR / 文档、`pkg/pluginapi/nginxconf.go`、运行态、其它仓库。

## 2. 版本三处一致性核对

| 位置 | 命令 | 值 |
| --- | --- | --- |
| `Makefile:29` | `sed -n 's/^VERSION[[:space:]]*?=[[:space:]]*//p' Makefile` | `0.1.18` |
| `cmd/kored/main.go:17` | `sed -n 's/^var version = "\(.*\)"/\1/p' cmd/kored/main.go` | `0.1.18` |
| `docs/CORE.md:13` | `sed -n '13p' docs/CORE.md \| grep -oE '当前 MVP 版本 [0-9.]+' \| awk '{print $4}'` | `0.1.18` |

结果：三处均为 `0.1.18`（`[ "$cur" = "$mver" ] && [ "$cur" = "$cver" ]` → 真）。`CHANGELOG.md:12` 版本标题同为 `0.1.18`。G-14 不触发：协议 / 端点 / `requires_kore` 不变，0.1.18 < 0.2.0 在插件上界内，无需跨仓变更集。

## 3. 验证状态

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 文档门禁 | `bash scripts/docs-check.sh`（脚本内确认无 go / make 调用） | **exit 1**：4 pass / 1 warn / 1 fail。FAIL 仅 2/6 元信息 `.agents/specs/0010-siteroot-d1-verification/spec.md` 缺「里程碑」，属他人未跟踪文件、不在本卡写域；与本卡改动无关的 3/6 相对链接（1983 条全可达，含本卡新增 ADR-0077 链接）、4/6 占位词、6/6 关键口径均 PASS；5/6 行数 WARN 为存量（CORE 455 / DATA-MODEL 446 / RESOURCE-MODEL 379，改动前后均在同一 WARN 区间，C4 净增 0/+2/+2 行） |
| 台账门禁 | `bash scripts/log-check.sh`（脚本内确认无 go / make 调用） | **exit 0**：8 pass / 0 warn / 0 fail |
| diff 卫生 | `git diff --check -- <本卡 7 个文件>` | 无输出（clean） |
| 明文凭据（G-30） | 对本卡改动文档 grep `MYSQL_ROOT_PASSWORD=` / `MYSQL_PWD=` / `REDIS_PASSWORD=` / `REDISCLI_AUTH=` / `KORE_MYSQL_PASSWORD=` / `ADMIN_PASSWORD=` / JSON `"password"`/`"secret"`/`"token"` | 零命中 |
| 相对链接 | docs-check 3/6 | 1983 条相对链接全部可达 |
| 版本一致性 | 见 §2 | 三处一致 0.1.18 |

**未跑（按写域 / VM 规则）**：未跑任何 `go` 命令、`make check`、`make` 编译类目标；C1/C2/C3 的编译 / 测试 / race / docs-check 全量复跑与隔离实例真机复验属 C5 verifier 在 VM 内的职责（项目 AGENTS「测试与验证默认在虚拟机内执行」）。本卡结论只覆盖文档与版本一致性，不宣称代码门禁全绿。

## 4. 共享文件与提交隔离（lead 要求）

- 开工时 `git status` 显示 `Makefile` / `CHANGELOG.md` / `docs/CORE.md` / `AGENTS.md` / `.agents/LOG/DISPATCH.md` 均为 M 态（imp-kore 竞品移除在途写）。逐 `git diff` 核对后确认：其改动是端点计数 95→88、竞品端点与前端页删除、CORE:13 的「站点迁移功能已于 2026-12-12 移除」括注等，**原样保留、未覆盖、未回滚**；未发现与 C4 的版本号 / CHANGELOG 头部语义冲突。
- 复核期间 imp-kore 已提交 `d4b362e`，`Makefile` / `CHANGELOG.md` / `docs/CORE.md` / `AGENTS.md` 转为 clean；本卡的 hunk 在这些文件的 HEAD 内容之上追加。C3 亦已落地（`54dc6b6`，`internal/core/store/alert_migrate.go`），CHANGELOG「一次性清理存量噪声」与实现相符。
- `AGENTS.md` 全程未碰。`.agents/LOG/DISPATCH.md` 仍有他人未提交行，按 lead 指令**未追加、未提交**；C3/C4/C5 派发登记需 lead 在收尾时回填（G-23）。
- `cmd/kored/main.go` 在编辑前后复核 `git status --short cmd/kored/main.go`，确认只有本卡 version 一行改动（C1 已完成提交、未碰该文件）。
- 提交采用精确 pathspec + AGENTS §3 的一步到位 `git commit -m "..." -- <精确路径>`，不开 `git add` → `commit` 两步窗口；不 push / amend / reset / `git add .`。提交后立即 `git show --stat` 回读核对只含本卡路径。

## 5. 运行态声明（G-29）

本轮**未改动过主实例的运行态配置**：`.kore-local.yaml`、`.kore-local-state/`（state.db / plugins / ssl / backups）、`.kore-local-run/`、8787 端口上的 `kored`、`bin/kored` 一律未读写、未重启；存量告警清理由 C3 的实现在隔离实例内完成，本卡只同步文档口径。

## 6. 不确定点 / 交接

1. `docs-check.sh` 的 1 个 FAIL 来自他人未跟踪的 `.agents/specs/0010-siteroot-d1-verification/spec.md` 元信息缺「里程碑」，不在本卡写域、未修；C5/lead 收口全量门禁时需先补该元信息才能全绿。本卡相关检查项均 PASS / WARN。
2. `.agents/LOG/DISPATCH.md` 的 C3/C4/C5 派发行未由本卡追加（并发写冲突规避），需 lead 回填。
3. 本卡未跑代码门禁，文档与代码的行为一致性由 C5 在 VM 内独立复验（尤其「GET 纯读」「同签名合并保留 seen」「一次性清理幂等」三项）。
