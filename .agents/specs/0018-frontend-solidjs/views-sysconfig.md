# 系统设置主视图（sysconfig）· SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务要求不在本卡跑 VM / 构建，统一由 verifier 验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 角色：implementer（agent 名 `view-sysconfig2`）· Timeline：tree `tree-55511702ab6ffe3f` · tasks `views-batch4`
> 写域：`web/src/views/sysconfig/**`（本报告是任务要求的交付物）
> 依据文档：`kore/AGENTS.md`、根 `AGENTS.md`、ADR-0080、`conventions.md`、`inventory.md`、`docs/DESIGN-SYSTEM.md`、旧 `web/sysconfig.js`（457 行）、`kore-plugin-sysconfig` 的 `info.json` 与 `internal/sysconfig/**`

## 1. 结论

`web/src/views/sysconfig/index.tsx` 的占位空态已替换为完整视图：概览、主机名 / 时区、Swap、hosts、内核参数、磁盘挂载六个分区，逐项对照旧 `web/sysconfig.js` 与插件真实契约。

- 只读面全部真实可用：`overview` / `hostname.get` / `timezone.get` / `swap.get` / `hosts.get` / `sysctl.get` / `disk.list` / `capabilities`。
- 写面 8 个方法全部接线，但按钮可用性由**插件声明的 `available`** 与**只读结果自带的 `writable`/`blocked_reason`** 双真源取交集（fail-closed）判定；不可用时控件从一开始就禁用，并在控件旁常驻原因，不渲染成「点了才失败」，也不伪造成功。
- 插件未装 / 未启用（内核 bus 返回 `E_NOTFOUND`）时给可操作空态（去插件管理）。
- 未改 `registry.tsx`（`sysconfig` 已有登记）、未改任何共享文件、未新增依赖、未 commit / push。

## 2. 文件清单

全部位于 `web/src/views/sysconfig/`：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 125 | 默认导出 `SysconfigView`：页头、写能力摘要、分区 Tabs、插件缺失空态、刷新信号 |
| `types.ts` | 226 | 契约类型：逐项对照插件 `types.go` 的结果结构 + 写参数 + 分区共用 props |
| `api.ts` | 150 | `invoke` 封装、`sysApi` 方法表、插件缺失判定、写闸门合并、错误转人话、blocker 标签 |
| `useCall.ts` | 55 | 只读加载器（data / error / loading / reload，卸载 abort）+ 外部刷新信号 |
| `useWrite.ts` | 64 | 写操作状态机（busy / message / tone / run / note / reset） |
| `display.ts` | 54 | 展示换算：空值兜底、运行时长、主频、NTP 三态、swap 类型、挂载选项、百分比 |
| `ui.tsx` | 173 | 通用展示件：Panel / Callout / KvGrid / Chip / Stat / Meter / Mono / BlockedNote / Msg |
| `CapabilityStrip.tsx` | 76 | 写能力摘要条：只读可用、写操作 N/M、root 状态、版本、blocker 折叠明细 |
| `OverviewPanel.tsx` | 183 | 概览：主机身份、CPU、负载、内存 / Swap 仪表、磁盘用量表 |
| `HostPanel.tsx` | 247 | 主机名 + 时区两张卡：只读现状 + 写表单（含 NTP 状态） |
| `SwapPanel.tsx` | 210 | Swap 用量与清单 + 对已有交换文件的启用 / 停用（停用二次确认） |
| `HostsPanel.tsx` | 269 | /etc/hosts 只读视图（原文折叠）+ 受控块编辑（增删行、二次确认） |
| `SysctlPanel.tsx` | 238 | 内核参数表 + 单参数编辑（运行时应用 / 持久化，均二次确认） |
| `DiskPanel.tsx` | 193 | 当前挂载表（卸载 + 可选移除开机挂载）与候选设备列表 |
| `CandidateCard.tsx` | 179 | 候选设备卡片：挂载点、可选 fstab 持久化（fstype / 选项）、二次确认 |
| `sysconfig.css` | 399 | 本视图全部样式（类名 `sysconfig-` 前缀、令牌配色、390px 适配） |

## 3. 功能对照（旧 `web/sysconfig.js` → 新视图）

旧文件行号相对 `web/sysconfig.js`；「新实现」均指本目录文件。

### 3.1 分区与只读面

| 旧功能（行号） | 新实现 | 契约 / 数据源 | 状态 |
| --- | --- | --- | --- |
| 页头标题 / 副标题（`render` :98） | `index.tsx` hero（eyebrow + H1 + 一句定位） | `nav.sysconfig` i18n key + 中文兜底 | 对齐并重设计 |
| 六个页签：概览 / 主机名·时区 / Swap / hosts / 内核参数 / 磁盘（`TAB_DEFS` :108） | `index.tsx` `TABS` + 共享 `Tabs` 组件 | 无后端契约（视图内） | 对齐 |
| 概览：主机身份、CPU、负载、内存条、Swap 条、磁盘表（`paintOverview` :200、`loadOverview` :241） | `OverviewPanel.tsx` | `sysconfig.overview` → `Overview`（`types.go:9`） | 对齐（新增开机时间、负载仪表、采集时间） |
| 主机名：当前值 / FQDN + 修改 | `HostPanel.tsx` 左卡 | `hostname.get`（`HostnameResult`，`types.go:111`）/ `hostname.set` | 对齐 |
| 时区：当前值 / UTC 偏移 / NTP + 下拉修改 | `HostPanel.tsx` 右卡 | `timezone.get`（`TimezoneResult`，`types.go:123`）/ `timezone.set` | 对齐（NTP 服务名一并展示） |
| Swap：swappiness、总量、已用、单文件上限、数据目录、条目表（`paintSwap` :300） | `SwapPanel.tsx` | `swap.get`（`SwapResult`，`types.go:155`） | 对齐并新增启用 / 停用 |
| hosts：路径、条目数、受控块条目、条目表（`paintHosts` :331） | `HostsPanel.tsx` | `hosts.get`（`HostsResult`，`types.go:187`） | 对齐并新增原文折叠、受控块编辑 |
| 内核参数：持久化目录、白名单数、参数表（`paintSysctl` :356） | `SysctlPanel.tsx` | `sysctl.get`（`SysctlResult`，`types.go:220`） | 对齐并新增单参数编辑 |
| 磁盘：fstab 路径、挂载表、未挂载候选（`paintDisk` :379） | `DiskPanel.tsx` + `CandidateCard.tsx` | `disk.list`（`DiskListResult`，`types.go:233`） | 对齐并新增持久化挂载 |
| 写能力横幅（`banner` :245） | `CapabilityStrip.tsx` | `capabilities`（`Capabilities`，`types.go:256`） | 对齐（blocker 结构化展开） |
| 每页签错误 / 加载占位（`paintTab` :185 及各 `*Error`） | 各分区 `Show` 三态 + 共享 `ErrorState` / `Loading` | `ApiError` 原样保留 `code` / `message` / `hint` | 对齐 |
| 写控件不可用时禁用 + `title` 原因（`writeButton` :173、`writeReason` :142） | `BlockedNote` + 按钮 `disabled` / `title` | `capabilities.methods[].available/reason` 与结果 `writable/blocked_reason` | 对齐（原因常驻显示，不只 title） |
| capabilities 失败回退 `localStorage` 缓存（`LS_CAPS` :15、`loadCaps` :126） | 不回退缓存；显示错误条，写闸门回退到各只读结果的 `writable` | 同一契约的运行时投影 | 有意差异（见 §3.3） |

### 3.2 写操作

| 方法 | 旧界面 | 新界面 | 二次确认 |
| --- | --- | --- | --- |
| `hostname.set` | 输入 + 修改按钮 | `HostPanel` 输入 + 修改 | 否（可逆、低风险） |
| `timezone.set` | 下拉 + 修改按钮 | `HostPanel` 下拉 + 修改 | 否 |
| `swap.set` | 无表单，仅不可用提示 | `SwapPanel` 路径 + 启用 / 停用（只开放插件实际支持的 enable / disable） | 停用时确认 |
| `hosts.set` | 无表单，仅不可用提示 | `HostsPanel` 逐行编辑受控块 + 写入 | 是 |
| `sysctl.set` | 无表单，仅不可用提示 | `SysctlPanel` 选中参数 → 新值 → 应用 | 是 |
| `sysctl.persist` | 无表单 | `SysctlPanel` 选中参数 → 持久化 | 是 |
| `disk.mount` | 候选行输入挂载点 + 挂载 | `CandidateCard` 挂载点 + 可选 fstab 持久化 | 持久化时确认 |
| `disk.umount` | 行内卸载（`window.confirm`） | `DiskPanel` 行内卸载 + 共享 `ConfirmDialog` + 可选移除 fstab | 是（危险色） |

### 3.3 有意差异

1. **不缓存 capabilities 到 localStorage**：缓存会让「内核 / 插件升级后闸门已变」的旧结论继续生效，比多一次只读请求更危险。现在失败时显示错误条，写闸门回退到各只读结果的 `writable`（同一闸门的运行时投影）。
2. **写面扩展**：旧页只有主机名 / 时区 / 卸载 / 挂载四个写入口；新页把插件已声明的 `swap.set`（enable/disable）、`hosts.set`、`sysctl.set`、`sysctl.persist`、`disk.mount`（持久化）也做成受闸门控制的表单。create / remove swap 在插件侧本身就返回 `E_UNSUPPORTED`，本页不提供，并说明去宿主终端完成。
3. **原文视图**：hosts 页新增只读原文折叠（`raw` / `truncated`），便于对照受控块。
4. **状态展示**：旧页用纯文本百分比；新页用「比例条 + 数字 + 单位」，并保留「不可读」与 0% 的区分。

## 4. 契约引用（Go 真源 → 前端）

前端调用统一走 `web/src/api/client.ts` 的 `invoke`：`POST /api/v1/invoke/sysconfig/sysconfig.<method>`（`internal/core/httpapi/handlers_invoke.go:37`；未安装插件由 bus 返回 `E_NOTFOUND`，见 `internal/core/bus/bus.go:40`）。

### 4.1 只读结果（`kore-plugin-sysconfig/internal/sysconfig/`）

| 方法 | 结果类型（`types.go`） | 实现（`methods_read.go`） | 前端使用 |
| --- | --- | --- | --- |
| `overview` | `Overview` :9 | :12 | `OverviewPanel.tsx` |
| `hostname.get` | `HostnameResult` :111 | :40 | `HostPanel.tsx` |
| `timezone.get` | `TimezoneResult` :123 | :65 | `HostPanel.tsx` |
| `swap.get` | `SwapResult` :155 | :76 | `SwapPanel.tsx` |
| `hosts.get` | `HostsResult` :187 | :95 | `HostsPanel.tsx` |
| `sysctl.get` | `SysctlResult` :220 | :124 | `SysctlPanel.tsx` |
| `disk.list` | `DiskListResult` :233 | :135 | `DiskPanel.tsx` |
| `capabilities` | `Capabilities` :256（`MethodCapability` :269、`Blocker` :281） | :156 | `CapabilityStrip.tsx` + 各分区闸门 |

### 4.2 写方法参数与闸门

方法清单来自 `kore-plugin-sysconfig/info.json:14`（`method_capabilities`，16 个方法 = 8 只读 + 8 写）；`requires_root: true`（:45），`root_actions` 10 项（:46）。

| 方法 | 参数校验（`methods_write.go`） | 闸门要求（`gate.go` `writeRequirements`） |
| --- | --- | --- |
| `hostname.set` | `{hostname}` :68 | 命令形状 hostnamectl + 受控 Tail :74 |
| `timezone.set` | `{timezone}` :99 | 命令形状 timedatectl + 受控 Tail :82 |
| `swap.set` | `{action, size_mb?, path?, persist?}` :129 | 命令形状 swapon + fstab 块写 :105 |
| `hosts.set` | `{entries:[{ip, hostnames, comment?}]}` :222（≤32 条、无行内注释） | 受控块类别 hosts :90 |
| `sysctl.set` | `{key, value}` :299（白名单 + 形状） | 命令形状 sysctl + 目录类别 `sysctl.conf.d` :97 |
| `sysctl.persist` | `{items:[{key, value}]}` :333（≤64 项、不重复） | 目录类别 `sysctl.conf.d` :132 |
| `disk.mount` | `{device, mount_point, persist?, fstype?, options?}` :394 | 命令形状 mount + fstab 块写 :114 |
| `disk.umount` | `{mount_point, persist?}` :464（关键挂载点拒绝） | 命令形状 umount + fstab 块写 :123 |

- 闸门唯一出口：`Writable`（`gate.go:330`）、运行时写闸门 `writeBlocked`（:294）、只读页展示 `writeAvailable`（:319）、能力矩阵 `capabilitiesReport`（:369）。
- 参数形状约束：`validate.go`（主机名 / 时区 / 设备 / 挂载点 / 交换文件 / 关键挂载点），前端只做轻量形状提示，最终判定全部交给插件。
- 成功回执：`writeReceipt{method, applied, observed, output?}`（`write_exec.go:27`）；失败保留 `E_INVALID` / `E_UNSUPPORTED` / `E_NEED_ROOT` / `E_UPSTREAM` 原文与 `hint`，前端不吞不改写。

## 5. 设计与可用性

- **视觉**：eyebrow + 20px 标题 + 一句定位的页头；写能力摘要条；指标卡（标签 12px / 值 20px，每页 1 个 32px Display）；比例条；统一 `Panel` 结构。颜色全部 `var(--kore-*)`，深浅主题由 `theme.css` 的 `data-kore-effective` 自动切换。
- **移动端 390px**：单列栅格、表格在 `.kore-table-wrap` 内横向滚动（不出现整页横向滚动）、按钮与复选框行 `min-height: var(--kore-touch)`、表单控件 16px 防 iOS 聚焦放大、`<details>` 摘要也撑到 44px。
- **可访问性**：分区用共享 `Tabs`（`role=tablist` + roving tabindex + 方向键）；比例条 `role=progressbar` + `aria-valuenow`；写结果 `aria-live="polite"`；危险操作走共享 `ConfirmDialog`（焦点陷阱 / Esc / 焦点归还）；所有输入有 `<label>` 或 `Field` 的 `aria-describedby`；颜色永不单独表达状态（胶囊与文本并存）。
- **三态**：每个分区都有加载 / 错误（白话 + 怎么办 + 重试 + 折叠错误码）/ 内容；hosts、磁盘候选、Swap 清单、参数表都有各自的空态文案。
- **i18n**：只复用现有 `t()` key（`nav.sysconfig`），其余为新中文文案；按 ADR-0021 英文缺项回退中文。未私改 `web/src/i18n/**`，新增 key 需 i18n 负责人加表。

## 6. 未验证项

1. **构建未验证**：按任务要求未运行 `pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh`，由 verifier 在 VM 内执行。
2. **运行期未验证**：未在真实 `kored` + `kore-plugin-sysconfig` 实例上点过任何只读 / 写操作；写闸门在真实宿主的取值（尤其 root-action 通道是否就绪）以运行实例为准。
3. **G-28 双端截图未产出**：本卡无运行中的界面，PC 1440×900 / 手机 390×844 截图与三问自评需 verifier 在可运行实例上补齐。
4. **英文文案未翻译**：新中文串在 `en-US` 缺项时按设计回退中文。
5. **插件未装空态**：按 `E_NOTFOUND` 判定（与 `bus.go` 契约一致），未在真实缺失插件的实例上复核。

## 7. 纪律声明

本轮只在本目录内建文件并写本报告；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components`、`i18n`、`api/client.ts`、`store/**`、`styles/**`、`Makefile`/`scripts`、旧 `web/*.js`；未新增 npm 依赖；未 commit / push / amend / reset；未触碰运行态。
