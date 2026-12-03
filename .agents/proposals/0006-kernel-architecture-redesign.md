> 状态: draft · 归属: architect · 更新: 2026-12-03 · 里程碑: M5
> 定位: 内核架构重设计提案（doc-first）。只做设计与取证，不改代码、不改门禁文档；审阅通过后再拆实现任务。

# kore 内核架构设计（能力与性能优先）

## 0. 口径与结论先行

| 项 | 本次口径（用户 2026-12-03 确认） |
| --- | --- |
| 必须项 | **能力**（该有的能力都要落地）+ **性能**（运行快、稳） |
| 目标参考（不作一票否决） | 第三方直接依赖 ≤3、主壳空载 RSS、常驻插件数、单二进制体积、goroutine/fd 等资源红线 |
| 不变的结构约束 | ① 插件独立进程 + UDS；② 内核不承载业务语义；③ 不引入常驻中间件 |

**结论**：当前内核的问题不是"代码太多"，而是两处结构性问题同时压住了能力与性能：

1. **业务语义回流内核**：`internal/core/httpapi` 直接实现了站点迁移扫描、站点重写/数据库/Cron 导入、网络与防火墙地址校验。G-01「内核不含业务语义」事实上失守，每加一个业务细节都要升内核版本。
2. **IPC 引擎是单飞的**：同一插件连接上的调用被串行锁住；超时用连接级 `SetDeadline`，并发调用会互相踩；插件事件帧在读取时被直接丢弃。结果是"插件并发"和"插件推事件"这两项能力在内核侧不成立。

设计主张：**保留已验证的生命周期/隔离骨架，重写 IPC 与内核边界**——内核只保留四类规则引擎 + 基座 + 控制面；能力通过协议原语表达，业务全部回到插件。

## 1. 现状取证（v0.1.15，代码为准）

### 1.1 规模与模块

- 内核 15 个包（`ls internal/core/`）：auth / bus / config / credential / envprobe / filewrite / httpapi / installer / market / metrics / privilege / registry / scheduler / store / supervisor。
- 端点口径约 94 个（`docs/CORE.md` §2.4）；实测二进制 14,540,962 B（≈13.9 MiB）、运行中 RSS 11,844 KiB（≈11.6 MiB）。
- `cmd/kored` 非测试代码约 8.4k 行（含测试共 16k），`install/upgrade/selfupdate/ledger_rollback` 与 `serve` 同包（`cmd/kored/serve.go:13`）。
- 直接依赖：`gopkg.in/yaml.v3`、`go.etcd.io/bbolt`（`go.mod`），协议 SDK 为同仓嵌套 module `pkg/pluginapi`。

### 1.2 漂移点 A：业务语义回流 httpapi

| 文件 | 内核里做了什么 | 业务属性 |
| --- | --- | --- |
| `internal/core/httpapi/handlers_site_import.go:17-31` | 扫描宝塔 / 1Panel 的 nginx 站点配置，解析 server_name/root/证书 | 站点 + nginx 业务 |
| `internal/core/httpapi/siteimport_parse.go`、`siteimport_rewrite.go`、`siteimport_db.go`、`siteimport_cron.go`（合计约 4.1k 行） | 站点重写规则、数据库、Cron 的迁移解析与落库 | 站点业务 |
| `internal/core/httpapi/handlers_migrate_rewrite.go`、`handlers_migrate_db.go`、`handlers_migrate_cron.go`（合计约 1.8k 行） | 迁移预览/应用的站点侧实现 | 站点业务 |
| `internal/core/httpapi/handlers_site_rewrite.go`（208 行） | 站点 rewrite 规则读写 | 站点业务 |
| `internal/core/httpapi/handlers_network.go:1-20`、`handlers_firewall_v6.go:1-16` | 网络/防火墙地址的权威校验（CIDR、网卡名、IPv6 归一化） | 网络 / 防火墙业务域知识 |

说明：`handlers_migrate.go` 导出的是内核配置与插件启停态（`kore-migrate-format v1`），属于**控制面**，不在此列，保留内核。

### 1.3 漂移点 B：IPC 单飞与事件丢失

| 事实 | 证据 | 后果 |
| --- | --- | --- |
| 同一连接按锁串行，注释明确"多路复用归 M1-09，不在本包范围" | `internal/core/bus/bus.go:6-8`、`internal/core/bus/call.go:78-80` | 单插件并发上限 = 1，长调用阻塞同插件所有请求 |
| 超时用 `conn.SetDeadline` 设在共享连接上 | `internal/core/bus/call.go:81-83` | 并发调用会互相重置/触发超时，只能靠串行规避 |
| 读到 `Event` 帧直接丢弃 | `internal/core/bus/call.go:145-146` | 插件无法向 UI 推事件；SSE 目前只推安装任务（`internal/core/httpapi/sse.go:13-23`） |
| 单帧硬上限 8 MiB、载荷 JSON | `pkg/pluginapi/frame.go:10-13` | 大结果（备份列表、日志、表数据）只能分页或撑爆帧 |

### 1.4 可保留的优点（不推倒重来）

- supervisor 生命周期状态机、退避重试、热升级 handover、resident/lazy/oneshot 配额已成型（`internal/core/supervisor/*.go`，`Ensure` 见 `manager.go:193-226`）。
- 能力三处校验（安装/启用/调用）与宿主特权代理（`privilege`、`filewrite`、root-action）边界清晰，是隔离底座而不是业务。
- bbolt 六类 bucket、零常驻 ticker、单二进制 embed 前端等选择经得起检验。

## 2. 目标架构

```
L4 前端（主壳 + 插件视图）
        │ HTTP /api/v1/* · SSE
L3 控制面   httpapi（路由/中间件） · registry+installer · market · scheduler
        │ 进程内调用
L2 四规则引擎
    lifecycle(supervisor) · permission(auth+capability+privilege)
    routing(bus)          · isolation(platform+cgroup+file 边界)
L1 基座     config · store(bbolt) · log/audit · metrics · transport
L0 协议     pkg/pluginapi（帧/信封/错误码/能力语法）
        │ UDS（每插件每代 1 条长连接，多路复用）
L-1 插件进程 resident / lazy / oneshot（业务唯一实现方）
```

### 2.1 模块归属

| 处置 | 模块 | 理由 |
| --- | --- | --- |
| 保留 | `supervisor` `bus` `auth` `privilege` `filewrite` `platform` `config` `store` `metrics` `registry` `installer` `market` `scheduler` `httpapi` | 四引擎 + 基座 + 控制面，均为规则性职责 |
| 迁出 | site-import / site-rewrite / migrate-site / network、firewall 校验器 | 业务域知识，应由 `site` `network` `firewall` 插件以方法提供 |
| 新增 | 事件扇出、调用并发与背压、流式结果帧、长任务原语 | 能力项，见 §2.3/§2.4 |
| 拆分 | `cmd/kored` → `internal/daemon`（常驻装配）+ `internal/cli`（install/upgrade/selfupdate） | daemon 测试面不被 CLI 牵连；仍是单二进制 |

### 2.2 四规则引擎（每项只有一条正确路径）

| 引擎 | 唯一职责 | 明确禁止 |
| --- | --- | --- |
| lifecycle | 进程拉起/就绪/退避/热升级/回收/配额 | 解析业务参数、写业务数据 |
| permission | 会话、能力白名单、方法级授权、特权动作确认 | 维护业务域名词表（只认 6 个特权能力 + `<plugin-id>:<action>` 语法） |
| routing | 帧编解码、请求-响应关联、超时、事件扇出、背压 | 业务路由决策、消息持久化、业务重试 |
| isolation | 用户/cgroup/目录/文件权限、UDS 对端校验、受控写形状表 | 具体业务文件内容生成 |

### 2.3 IPC 引擎（性能核心，重写 bus）

- **连接模型**：每插件每代 1 条 UDS 长连接。写侧保持单写锁（帧不交错），读侧改为**每连接一个 reader goroutine + `pending[reqID]`**，读线程把 Response 分发给等待者、把 Event 交给扇出、Ping 回 Pong。
- **超时**：改为**请求级 deadline**（`time.AfterFunc`/context），不再 `conn.SetDeadline`；超时只结束该请求，迟到帧按 `reqID` 丢弃。半帧超时仍弃连接（保留现有重同步语义）。
- **并发与背压**：每插件 `max_inflight`（目标 64）+ 等待队列（目标 256）；超限返回 `E_RATELIMIT`。并发数按需可配，不做全局串行。
- **oneshot**：按引用计数回收，最后一个调用结束触发 `FinishCall`，语义与现在一致。
- **事件**：`kore.event` 正式接入 SSE。内核维护 256 条环形缓冲，SSE 支持 `Last-Event-ID` 补齐，缺口发 `resync`；订阅者缓冲满**丢事件不阻塞调用**。
- **性能目标**（目标值，不作一票否决）：IPC 往返 p95 ≤5 ms；单插件 ≥64 in-flight；API p95 ≤50 ms；lazy 冷启动 p95 ≤300 ms；新增内存 ≤1 MiB/插件连接。

### 2.4 协议演进（保持 v1 兼容）

- `kore.plugin.v1` 帧格式与 4 个必选方法（hello/ping/shutdown/reload）不变，现有插件零改动。
- **v1.1 增量**（hello 协商，ADR-0007 已预留）：`encoding=json|proto`；`chunk` 结果帧（`id/seq/final`）替代单帧塞大对象，默认单帧仍 8 MiB。
- **长任务原语**：调用可返回 `job_id` + 进度事件 + 取消方法，内核只做 job 注册、路由与事件扇出，不实现业务步骤。
- 是否引入 protobuf 作为第三方直接依赖，列为待决项（§6）；不引入时先用 stdlib JSON + 缓冲池，保持"单一路径"。

### 2.5 权限、生命周期与存储

- 能力三处校验保留；新增**方法级 grant**（`info.json` 声明方法清单，调用时校验），避免"插件有某能力即可调任意方法"。
- resident/lazy/oneshot、配额、退避、handover 保持；资源红线改为目标参考（正式改口径需 ADR 同步 VISION/V1-GOALS/RESOURCE-MODEL，本提案不改）。
- bbolt bucket 结构不变；审计写入改为"有界队列 + 满则同步"的单一路径，不引入新进程。
- 可观测：`runtime/metrics` + 每插件调用直方图（内存环形、拉取式），空载仍零 ticker。

## 3. 目标数据流

```
invoke:  HTTP → auth → csrf → route → permission(方法级) → supervisor.Ensure
         → bus.write(req{id,deadline}) → reader goroutine → pending[id] → reply
event:   plugin Event → reader → 事件扇出(256 ring) → SSE → 前端
lazy:    Ensure → 冷启动队列(上限) → hello(2s) → ready → 复用连接
```

## 4. 影响范围

| 面 | 内容 |
| --- | --- |
| 内核代码 | `bus` 重写（含事件/背压）；httpapi 迁出 11 个业务文件（合计约 7.1k 行）；`cmd/kored` 拆包 |
| HTTP 契约 | `/api/v1/site-import/*`、`/api/v1/site/*/rewrite`、`/api/v1/network/validate`、`/api/v1/firewall/ip/validate` 改为插件方法，经 `/api/v1/invoke/{plugin}/{method}` 调用 |
| 前端 | `web/` 中上述调用点改走 invoke；同一检查点内切换，**不保留双路径** |
| 插件 | `site`/`network`/`firewall` 增加对应方法；`info.json` 补方法清单；协议 v1 不变 |
| 文档 | ARCHITECTURE / CORE / PLUGIN-PROTOCOL / VISION / V1-GOALS 数字与边界同步；口径变更需 ADR |

## 5. 分阶段落地（每阶段自洽、可独立回退）

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| P0 | 本提案评审 → ADR（口径与边界）→ 文档同步 | ADR 合入，评审记录留痕 |
| P1 | bus 多路复用 + 请求级 deadline + 背压 + 事件扇出 | `-race`、并发压测、事件 Last-Event-ID 用例、现有插件零改动回归 |
| P2 | 业务迁出（site-import/rewrite、网络/防火墙校验器） | 同一输入迁移结果逐字段等价（golden）、前端无旧端点调用、G-01 grep 归零 |
| P3 | 流式/编码协商、长任务原语、`cmd/kored` 拆分 | 大结果分块用例、体积/资源趋势、daemon 与 CLI 测试面独立 |

回退方式：每阶段独立 commit，失败按 **revert 提交**回退；**不做运行时开关或双执行路径**（用户硬约束：代码只有一条正确路线）。

## 6. 待用户拍板

1. 业务迁出的归属：并入 `site` 插件，还是新建独立 `migrate` 插件？
2. 是否允许为此引入 protobuf（第三方直接依赖按目标 ≤3 评估，不作否决）？
3. `cmd/kored` 是否本轮拆分，还是只做设计、留待 P3？
4. 资源红线与依赖上限的"目标化"是否需要同期出 ADR 修订（本提案默认不改门禁文档）？

## 7. 风险

| 风险 | 处置 |
| --- | --- |
| bus 重写触碰超时/帧重同步语义 | 保留现有重同步判定与半帧弃连接规则；先补并发/超时单测再改 |
| 事件扇出拖慢调用 | 有界队列 + 满则丢事件；事件永不走同步路径 |
| 业务迁出改变前端可用性 | 内核、插件、前端同一变更集切换；发布前跑端到端主链 |
| 依赖/体积上涨 | 依赖与体积按目标跟踪（WARN + 趋势），不阻断，但需在 ADR 写明收益 |
| 与现有 ADR 冲突 | 逐条对照 0003/0007/0013/0015/0016/0018/0028/0071/0073，新增 ADR 说明替代关系 |

## 8. 实施记录（P2 / P3，2026-12-03）

### 8.1 P2 业务迁出（已落地）

以内核「特权只读宿主适配层」为前提：插件以 `kore-<id>` 低权运行，读不到
`/www/server/panel`、`/opt/1panel`；因此由内核负责探测目录、列文件、按上限读原文，
**解析、归一化、可迁移判定全部回插件**，内核只搬运字节并做跨插件编排。

| 面 | 内核保留（宿主适配 + 编排） | 迁入插件的方法 |
| --- | --- | --- |
| 站点扫描 | 面板目录探测、枚举 `.conf`、读原文、证书可读性探测 | `site.import.scan` / `site.import.finalize` |
| 伪静态迁移 | 目录探测、读原文、目标站点状态对照、写入与回滚 | `site.import.rewriteParse` |
| 计划任务迁移 | 任务库定位、读字节、WAL 提示、写 crontab 与回读 | `cron.import.parse` |
| 网络 / 防火墙校验 | 无（早前已下线） | `network.validate` / `firewall.ipValidate` |
| 站点伪静态 REST | 无（薄代理已删除） | 前端统一走 `/invoke` → `site.rewrite.*` |

唯一保留的业务例外：数据库迁移（`siteimport_db.go` + `handlers_migrate_db.go`）。
原因是源侧是**跨引擎面板元数据库**、目标侧要同时编排 `db-mysql` 与 `db-postgres`，
没有合适的插件独占这份知识；新增 migrate 插件只会把「格式解析」换个仓存放，
并引入新常驻插件与跨进程大对象传输，与该提案的资源目标相悖。边界已写进文件头注释。

### 8.2 P3 决策（本轮不实现）

- **流式 chunk / 编码协商 / protobuf**：当前没有实际消费方（大结果仍可走分页），
  引入会同时改内核与全部插件并扩大协议面，与「协议 v1 兼容、稳定优先」冲突。暂不实现。
- **长任务原语（job_id + 进度 + 取消）**：现有迁移/安装已用同步调用 + SSE 事件覆盖，
  无插件提出异步作业需求；先按需再加，避免空转的状态机。
- **`cmd/kored` 拆包**：`cmd/kored` 非测试代码约 8.4k 行且与 CLI 同包，拆成
  `internal/daemon` + `internal/cli` 属纯结构调整，无功能收益；本轮不做，
  待有独立的 daemon 测试面需求时再拆（可独立成任务与回退）。
