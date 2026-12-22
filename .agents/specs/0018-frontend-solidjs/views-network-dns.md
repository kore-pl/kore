# 0018 主壳 SolidJS 重构 · network / dns 视图迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务分工由 verifier 统一跑 `pnpm -C web run build` / `bash scripts/frontend-check.sh`）
> Timeline：tree `tree-55511702ab6ffe3f`（kore 主壳 SolidJS 重构 · ADR-0080 阶段1）· tasks `views-batch4`
> agent：`view-network`（implementer）· 日期：2026-12-22
> 写域：`kore/web/src/views/network/**`、`kore/web/src/views/dns/**`
> 未改：`registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components/**`、`i18n/**`、`api/client.ts`、`store/**`、`styles/**`、`Makefile`、`scripts/**`、旧 `web/*.js`。

## 1. 文件清单

### 1.1 network（旧 `web/network.js`，1046 行）

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `network/index.tsx` | 80 | 视图入口：页头、刷新令牌、6 个分区（连通性 / 网卡与地址 / 路由 / 系统 DNS / 监听端口 / 变更记录） |
| `network/types.ts` | 281 | `netop` 结果结构的 TS 投影（字段名与 JSON tag 一致） |
| `network/api.ts` | 156 | `invoke('network', …)` 封装、插件缺失判定、后端 / 状态 / 风险 / 方法等展示文案 |
| `network/ui.tsx` | 129 | 通用展示件：`Panel` / `Callout` / `KvGrid` / `Chip` / `UnavailableCard` / `PluginMissing` |
| `network/StatusPanel.tsx` | 159 | 连通性自检（`netStatus`） |
| `network/IfacesPanel.tsx` | 288 | 网卡卡片、启停（`ifaceUp` / `ifaceDown`）、停用二次确认 |
| `network/AddressDrawer.tsx` | 215 | 改地址抽屉（`validate` → `ifaceSet`），管理网卡风险勾选 |
| `network/RoutesPanel.tsx` | 330 | 路由表、添加 / 删除计划（`routeList` / `routeAdd` / `routeDelete`） |
| `network/DnsConfigPanel.tsx` | 245 | 系统 DNS 现状与修改计划（`dnsGet` / `dnsSet`） |
| `network/PortsPanel.tsx` | 161 | 监听端口、暴露面摘要、跳防火墙核对 |
| `network/ChangesPanel.tsx` | 173 | 变更账本（`changes`） |
| `network/PlanCard.tsx` | 174 | 执行计划渲染（风险、阻塞原因、步骤、回读证据、账本结果） |
| `network/network.css` | 339 | 本视图样式（`net-` 前缀，只用 `--kore-*` 令牌） |

### 1.2 dns（旧 `web/dns.js`，925 行）

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `dns/index.tsx` | 160 | 视图入口：`dns.status` 探测、插件缺失空态、6 个分区、刷新令牌 |
| `dns/types.ts` | 167 | `dnsop` 结果结构的 TS 投影 + 视图内 `WriteSeed` |
| `dns/api.ts` | 94 | `invoke('dns', …)` 封装、引擎名 / 自启状态 / 监听地址文案、类型预设 |
| `dns/ui.tsx` | 98 | 通用展示件：`Panel` / `Callout` / `KvGrid` / `Chip` / `CommandBlock` |
| `dns/StatusPanel.tsx` | 155 | 解析状态与引擎明细、无服务时的安装指引 |
| `dns/ServicePanel.tsx` | 232 | 服务选择、启动 / 停止 / 重启（确认）、升级计划 |
| `dns/QueryPanel.tsx` | 154 | 即时查询（`dns.query`） |
| `dns/ZonesPanel.tsx` | 290 | 区域列表 → 区域记录；可写记录的「改值 / 删除」预填 |
| `dns/WritePanel.tsx` | 274 | 记录增删改（`record.*`）+ 二次确认 + 回读结果 |
| `dns/ReloadPanel.tsx` | 71 | 手工改区域文件后的重载（`dns.reload`） |
| `dns/dns.css` | 216 | 本视图样式（`dns-` 前缀，只用 `--kore-*` 令牌） |

## 2. 功能对照（旧版 → 新版）

### 2.1 network

| 旧功能（`web/network.js`） | 旧实现位置 | 新实现 |
| --- | --- | --- |
| 概览条：网络后端 + 管理网卡 + 刷新 | `:798-815`、`:608-612` | `IfacesPanel` 面板 meta + 页头「刷新全部」 |
| 连通性自检（网关 / DNS / 外网、方法、耗时、降级） | `:336-367`、`:695-711` | `StatusPanel`（`netStatus`） |
| 网卡卡片（状态、MAC、MTU、IPv4/IPv6、网关、流量、错误包） | `:178-233` | `IfacesPanel`（`ifaceList`） |
| 配置网卡地址（后端权威校验 CIDR / 网关同网段 / DNS） | `:474-504`、`:84-101` | `AddressDrawer`（`validate` → `ifaceSet`） |
| 断网保护：管理网卡 / 判不出管理网卡的风险确认 | `:576-584`、`:775-795` | `AddressDrawer` 风险区 + `ConfirmDialog`（停用） |
| 网卡启用 / 停用 | `:506-527` | `IfacesPanel`（`ifaceUp` / `ifaceDown`，停用先确认） |
| 路由表（默认路由强调、截断、metric、来源、类型） | `:236-266`、`:627-645` | `RoutesPanel`（`routeList`） |
| 添加 / 删除路由（默认路由强确认） | `:529-561` | `RoutesPanel`（`routeAdd` / `routeDelete`） |
| 系统 DNS 现状（来源、路径、nameserver、search、options、真实上游、告警） | `:269-296`、`:646-675` | `DnsConfigPanel`（`dnsGet`） |
| 修改系统 DNS（预填现状、校验、计划） | `:563-574`、`:912-934` | `DnsConfigPanel`（`dnsSet`） |
| 监听端口（总数、对外暴露、进程归属不完整提示、归属网卡） | `:299-334`、`:676-694` | `PortsPanel`（`portListen`） |
| 「核对放行」跳防火墙 | `:586-591` | `PortsPanel` 跳 `#/security/network?section=firewall&port=<port>` |
| 变更账本（时间、摘要、对象、原值、新值、状态、回滚命令、账本路径） | `:712-752` | `ChangesPanel`（`changes`） |
| 执行计划（风险、断网提示、阻塞原因、原值/新值、备份、宿主路径、步骤、回滚） | `:369-421`、`:423-458` | `PlanCard`（只渲染真实字段） |
| 错误文案 / 降级 / 超时 | `:134-157`、`:59-82` | `ui.tsx` 的 `Callout` / `UnavailableCard` / `PluginMissing`；`api/client.ts` 的 `ApiError` |
| 不轮询、切走 destroy | `:14`、`:949` | 无定时器；`onSettled` 清理 `AbortController`，请求级中止 |

### 2.2 dns

| 旧功能（`web/dns.js`） | 旧实现位置 | 新实现 |
| --- | --- | --- |
| 解析状态（服务、版本、监听、上游、系统解析器、探测时间、候选引擎） | `:186-243`、`:694-703` | `StatusPanel`（`dns.status`） |
| 无 DNS 服务时的安装指引（不阻断外部查询） | `:224-231` | `StatusPanel` 的 `Callout` + 命令块 |
| 插件未安装：隐藏面板 + 去商店 | `:190-203`、`:244-247` | `index.tsx` 整页 `EmptyState`（去插件管理） |
| 服务管理（选服务、启动 / 停止 / 重启、升级计划） | `:249-437` | `ServicePanel`（`engine.start` / `stop` / `restart` / `upgrade`） |
| 停止 / 重启的二次确认条 | `:353-382` | `ConfirmDialog`（说明中断影响后才带 `confirm:true`） |
| 即时查询（类型预设、响应码、耗时、查询器、应答表、NXDOMAIN 说明） | `:439-492`、`:819-841` | `QueryPanel`（`dns.query`） |
| 区域列表（引擎、记录数、可读性、告警、空态） | `:494-538`、`:704-716` | `ZonesPanel`（`dns.zones`） |
| 区域记录（截断提示、引擎、区域文件、空态） | `:540-583`、`:717-730` | `ZonesPanel`（`dns.records`） |
| 记录增删改（本地形状校验、确认条、幂等 / 回读 / 回滚结果） | `:585-662`、`:854-905` | `WritePanel`（`record.add` / `update` / `delete`）+ `ConfirmDialog` |
| 记录行「改值 / 删除」预填表单 | `:571-582`、`:601-611` | `ZonesPanel` 记录表格的操作列 → `WriteSeed` → `WritePanel` |
| 重新加载（可选 zone、需要外部重载时给命令） | `:663-691`、`:907-917` | `ReloadPanel`（`dns.reload`） |
| 打开「DNS 设置」配置面板 | `:177-183` | 链接到 `#/store/plugins`（插件设置归插件管理） |
| 错误文案 / E_NEED_ROOT / E_NO_ENGINE 降级 | `:93-142` | `ErrorState` / `Callout`；真实 hint 优先 |
| 不轮询、切走 destroy | `:11`、`:922` | 无定时器；`onSettled` 清理 `AbortController` |

## 3. 契约引用（逐项核对，未臆造）

### 3.1 network（插件 id `network`）

方法清单与能力声明：`kore-plugin-network/info.json` 的 `method_capabilities`（13 个方法）；业务动词表 `internal/netop/call.go` 的 `businessVerbs`。

| 方法 | 能力 | 入参（源码） | 结果（源码） |
| --- | --- | --- | --- |
| `network.ifaceList` | `net:read` | 无 | `IfaceListResult` `netop/types.go:184` |
| `network.ifaceSet` | `net:write` | `ifaceSetRequest` `netop/write.go:13` | `ifaceSetResult` `netop/write.go:35` |
| `network.ifaceUp` / `ifaceDown` | `net:write` | `ifaceSwitchRequest` `netop/write.go:230` | 同上 |
| `network.routeList` | `net:read` | 无 | `RouteListResult` `netop/types.go:233` |
| `network.routeAdd` / `routeDelete` | `net:write` | `routeWriteRequest` `netop/write.go:363` | 同上 |
| `network.dnsGet` | `net:read` | 无 | `DNSGetResult` `netop/types.go:278` |
| `network.dnsSet` | `net:write` | `dnsSetRequest` `netop/write.go:623` | 同上 |
| `network.portListen` | `net:read` | 无 | `PortListenResult` `netop/types.go:307` |
| `network.netStatus` | `net:read` | 无 | `NetStatusResult` `netop/types.go:341` |
| `network.validate` | `net:read` | `networkValidateRequest` `netop/validate.go` | `networkValidateResult`（`valid`/`normalized`/`same_subnet`…） |
| `network.changes` | `system:read` | `{limit?}` | `changesResult` `netop/call.go`（`entries`/`journal_path`/`available`/`note`） |

写动作结果统一是 `{plan, journal_recorded, journal_error?, warnings}`；`plan.blocked` / `plan.execution.attempted` 为真源，本视图**从不**传 `apply:true`，因此只显示计划、不声称已生效。

### 3.2 dns（插件 id `dns`）

方法清单：`kore-plugin-dns/info.json` 的 `method_capabilities`；业务方法表 `internal/dnsop/call.go:15` 的 `Methods()`。本视图只用旧版用到的子集：

| 方法 | 入参 | 结果 |
| --- | --- | --- |
| `dns.status` | `{engine?}` | `StatusResult` `dnsop/types.go:126` |
| `dns.zones` | `{engine?}` | `ZonesResult` `dnsop/types.go:166` |
| `dns.records` | `{zone}` | `RecordsResult` `dnsop/types.go:196` |
| `dns.query` | `{name, type}` | `QueryResult` `dnsop/types.go:226` |
| `dns.record.add/update/delete` | `{zone, name, type, value?, old_value?, ttl?}` | `RecordWriteResult` `dnsop/types.go:305` |
| `dns.reload` | `{zone?}` | `ReloadResult` `dnsop/write_engine.go:24` |
| `dns.engine.start` | `{engine}` | `EngineControlResult` `dnsop/engine_control.go:25` |
| `dns.engine.stop/restart` | `{engine, confirm:true}` | 同上 |
| `dns.engine.upgrade` | `{engine}` | `EngineUpgradeResult` `dnsop/engine_control.go:61`（`executed` 恒 false） |

未使用 `dns.addRecord/updateRecord/deleteRecord`（旧版用 `record.*`）、`dns.upstream.*`、`dns.logs`：旧视图不涉及，本卡保持功能对齐不扩面。

## 4. 实现要点

- **Solid 2.0 写法**：JSX 来自 `@solidjs/web`；`Show` / `Switch` / `For` 用非 keyed 函数子节点时在 JSX 内读访问器；`createEffect(compute, apply, {defer:true})` 两参数形式；组件生命周期用 `onSettled` 返回清理函数；不直接解构 props。
- **状态与降级**：每个数据源独立 `data / error / loading`，局部失败不拖垮整页；`available:false` 渲染成「不可用 + 原因 + 怎么办 + 重试」，不显示成「0 条数据」；`E_NOTFOUND` 渲染插件缺失空态（指向插件管理）；`E_NEED_ROOT` 显示真实权限说明，不伪造成功。
- **写操作诚实性**：所有写调用都不带 `apply:true`；`PlanCard` 明确写「计划已生成，未自动执行」，并展示 `blocked_reason` / `unblock_hint` / 内核形状结论；删除默认路由、停用网卡、改管理网卡地址都有二次确认或风险勾选。
- **共享件**：只从 `web/src/components` 引 `Tabs` / `Field` / `Table` / `Loading` / `EmptyState` / `ErrorState` / `ConfirmDialog` / `Drawer`；API 只走 `web/src/api/client.ts` 的 `invoke` / `apiPost` / `toApiError`，视图内零直接 `fetch`。
- **视觉与适配**：只复用 `--kore-*` 令牌与 main.css 的 `.panel` / `.field-input` / `.btn` / `.kore-data-table` 等类；类名 `net-` / `dns-` 前缀；断点 640 / 1024，390px 单列、表格横向滚动、表单 16px 防聚焦放大、按钮在手机 ≥44px；状态双通道（颜色 + 文本），`aria-label` / `aria-live` / `role=alert` 齐备。
- **生命周期**：无 `setInterval` / `setTimeout` / 全局监听器；所有在途请求由 `AbortController` 在视图或分区卸载时中止，异步回调先检查 `disposed` / `aborted` 再写状态。

## 5. 未验证项（留给 verifier）

1. **构建未验证**：未跑 `pnpm -C web run build`（`tsc -b && vite build`）与 `bash scripts/frontend-check.sh`；类型仅做静态核对，未跑编译器。
2. **G-28 双端证据未产出**：1440×900 / 1280×800 与 390×844 截图、三问自评均需 verifier 在可运行实例上补；`.agents/verify/screenshots/` 无本次截图。
3. **VM E2E 未跑**：未在 VM 里装插件、点真实按钮；与 `kore-plugin-network` / `kore-plugin-dns` 的真实运行态交互只做了源码契约核对。
4. **运行态字段未实测**：`available:false`、`E_NEED_ROOT`、`E_NO_ENGINE`、`blocked` 计划等分支按 Go 源码构造，未用真实响应回放。
5. **插件未安装 / 未启用**的 `E_NOTFOUND` 文案由 `isPluginMissing` 静态度量，未在实例上验证。

## 6. 结论

network / dns 两个视图已从旧原生 JS 模块迁到 `web/src/views/<key>/index.tsx` 默认导出的 SolidJS 组件，功能面按旧源码逐项对照，契约字段按插件 `info.json` 与 `netop` / `dnsop` 源码核对，未改共享文件、未加依赖、未跑构建。是否可合入以 verifier 的构建、双端截图与 VM E2E 结果为准。
