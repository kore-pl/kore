# 视图迁移：防火墙（firewall）与 SSH 防护（sshguard）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成 · **构建未验证**（由 verifier 统一验证）· 批次 batch4 · 里程碑 M5
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[inventory](./inventory.md)
> Timeline：tree `tree-55511702ab6ffe3f`、tasks `views-batch4`（任务板当前未列出具体 task id）
> 实现者：`view-firewall`（implementer）· 写域：`web/src/views/firewall/**`、`web/src/views/sshguard/**`
> 旧实现：`web/firewall.js`（1348 行）、`web/sshguard.js`（1418 行）

## 1. 文件清单

两个目录共 23 个文件（含本报告外的源码），全部在写域内；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、共享组件、i18n、api/client、store、styles 或构建脚本。

### 1.1 防火墙 `web/src/views/firewall/`

| 文件 | 职责 |
| --- | --- |
| `index.tsx` | 视图入口：状态加载、插件未装空态、分区 Tabs、跨面板刷新代际 |
| `api.ts` | `invoke('firewall', …)` 封装（只列真实方法名） |
| `types.ts` | 插件结果结构的显式类型（来自 `internal/fwop/*.go`） |
| `ui.tsx` | 局部展示原语：Section / Chip / Stat / Notice / CommandPreview / KeyValues / Mono |
| `StatusPanel.tsx` | 状态英雄区、只读降级提示、一键启停（dry_run 预览 + SSH 风险勾选） |
| `RulesPanel.tsx` | 规则表、新增规则（预览→确认）、删除规则（预览→确认） |
| `IpPanel.tsx` | IP 白/黑名单、预设、IPv4/IPv6、防爆破配置、删除预览 |
| `ForwardPanel.tsx` | 端口转发数据面、列表、新增（两级确认）、删除 |
| `RuleTestPanel.tsx` | 源 IP + 端口 → 判定摘要、命中链表格 |
| `TransferPanel.tsx` | 导出 JSON/文本、导入（校验/确认）、差异同步 |
| `firewall.css` | 视图样式（只用 `--kore-*` 令牌） |

### 1.2 SSH 防护 `web/src/views/sshguard/`

| 文件 | 职责 |
| --- | --- |
| `index.tsx` | 视图入口：状态、插件未装空态、分区 Tabs、统计窗口、封禁预填 |
| `api.ts` | `invoke('ssh-guard', …)` 与 confirm-token 封装 |
| `types.ts` | `types.go` / `banview.go` / `suggest.go` / `hardening.go` 的结果类型 |
| `ui.tsx` | 局部展示原语：Section / Chip / Stat / Notice / Msg / Bar / Mono |
| `StatusPanel.tsx` | 防护源检测、只读降级、统计网格、sshd 配置审计折叠区 |
| `AttemptsPanel.tsx` | 24h/7d 窗口、判读结论、失败类型分布、逐小时 SVG 柱图（含文字表）、Top IP |
| `WhitelistPanel.tsx` | 当前 IP / 候选、二次确认、自锁告警一键解封、条目表、手动添加 |
| `BansPanel.tsx` | 封禁/推断名单、来源标注、剩余时长、全选批量解封、逐条确认 |
| `BanPanel.tsx` | 批量手动封禁（逐 IP 申请令牌）、白名单前置拦截、进度与逐条结果 |
| `ConfigPanel.tsx` | 日志路径/来源、可疑阈值、尾部行数、bantime（分钟 ↔ `bantime_s`） |
| `HardeningPanel.tsx` | 生成建议、配置/差异/风险/命令与复制、一键应用/回滚（Modal + 勾选确认） |
| `sshguard.css` | 视图样式（只用 `--kore-*` 令牌） |

## 2. 功能对照

### 2.1 防火墙（旧 `web/firewall.js` → 新）

| 旧版功能 | 新版实现 | 说明 |
| --- | --- | --- |
| 状态检测、后端识别、只读降级 | `StatusPanel` + `index.tsx` | `available=false` 时保留只读信息，给出提权/安装提示；不伪造成功 |
| 一键启用/停用（先预览 argv） | `StatusPanel` | `enable/disable { dry_run:true }` 预览 → 确认后 `dry_run:false` |
| 启用前 SSH 放行强校验 | `StatusPanel` | 默认入站非 allow 且规则未覆盖 22/tcp 时必须勾选风险确认；规则读不到按高风险 |
| 规则表 | `RulesPanel` | 编号/动作/方向/协议/端口/来源/备注/操作；移动端表内横向滚动 |
| 删除规则（预览→确认） | `RulesPanel` | `deleteRule { index, dry_run }` |
| 添加放行/拒绝规则 | `RulesPanel` | `allowPort / denyPort { port, proto, from, comment?, dry_run }`；22 端口提示 |
| IP 白/黑名单 | `IpPanel` | `ipList`、`ipAllow`、`ipDeny`、`ipRemove`（全部先 dry_run） |
| IP 预设与 IPv4/IPv6 同权 | `IpPanel` | 4 个预设；`ipValidate` 裁决地址族与归一化值，v6 显示 IPv6 徽标 |
| 防爆破开关/阈值/时长 | `IpPanel` | `bruteSet { enabled, threshold, ban_min }`，保存后回读 |
| 端口转发列表/新增/删除 | `ForwardPanel` | `forwardList / forwardAdd / forwardDelete`；数据面未就绪时说明原因 |
| 转发目标校验与环检测提示 | `ForwardPanel` | 回环/未指定/主机名/带端口预检 + 本机地址提示；服务端仍为最终裁决者 |
| 规则测试 | `RuleTestPanel` | `ruleTest { source_ip, target_port, proto }`；展示判定、阶段、命中链、说明 |
| 导出/导入/差异同步 | `TransferPanel` | `rulesExport { format }`、`rulesImport { bundle, dry_run, confirm }`、`rulesSync` |
| 卸载清理 | 各面板 `onSettled` 返回清理函数 | in-flight 结果用 `disposed` + 序号守卫，不写回已卸载视图 |

### 2.2 SSH 防护（旧 `web/sshguard.js` → 新）

| 旧版功能 | 新版实现 | 说明 |
| --- | --- | --- |
| 防护状态、引擎、fail2ban、日志来源 | `StatusPanel` | `status` 的 `protection` 字段；`applied` 恒 false（只读） |
| 只读模式与缺失项指引 | `StatusPanel` | 给出缺 fail2ban / 未运行 / 提权通道三类的命令 |
| sshd 配置审计 | `StatusPanel` | 折叠区展示 `checks[]`（旧版读了但没展示；数据仍来自同一 `status` 结果） |
| 暴力破解统计 24h/7d | `AttemptsPanel` | `attempts { since }`（RFC3339 秒级，最早 7 天前） |
| 判读结论、失败类型、逐小时趋势 | `AttemptsPanel` | 类型分布用数值常显横条；SVG 柱图可点按/键盘读数，并附文字表 |
| Top IP 一键封禁 | `AttemptsPanel` → `BanPanel` | 预填 IP 并切到「手动封禁」；不可回滚动作需用户再确认（见 §6） |
| 白名单现状/候选/自锁告警 | `WhitelistPanel` | `whitelist`；当前 IP 来自成功登录日志并明确标注口径 |
| 白名单增删（明确提示 + 二次确认） | `WhitelistPanel` | `whitelist.add / whitelist.remove { ip, note? }` |
| 白名单仍被封 → 一键解封 | `WhitelistPanel` | 逐条 `ban.remove`，失败逐条列出 |
| 封禁名单（真封 vs 日志推断） | `BansPanel` | `ban.list { limit:100 }`；逐条 `source`、`banned_at_source`、`remaining_s` |
| 批量解封 / 逐条确认 | `BansPanel` | 全选、已选计数、串行 `ban.remove`、结果汇总 |
| 手动封禁（批量） | `BanPanel` | `ban.add { ip, confirm }`：每 IP 先取一次性令牌；白名单 IP 先本地拦截 |
| 封禁时长 | `ConfigPanel` | `config.get / config.set { bantime_s }`，另含日志路径/来源/阈值/尾部行数 |
| 加固建议生成 | `HardeningPanel` | `suggest { … }`：配置文本、差异、风险（含回滚）、落地/验证命令 |
| 一键应用 / 回滚 | `HardeningPanel` | `apply-hardening` / `rollback-hardening`，令牌来自内核 confirm-token 端点 |

## 3. 契约引用（不臆造方法名）

### 3.1 防火墙（`kore-plugin-firewall/info.json` v0.5.0）

使用的方法（全部在 `method_capabilities` 中声明）：

```
status  rules  allowPort  denyPort  deleteRule  enable  disable
ipList  ipAllow  ipDeny  ipRemove  ipValidate  bruteSet
forwardList  forwardAdd  forwardDelete  ruleTest
rulesExport  rulesImport  rulesSync
```

未迁移的方法及原因：

- `firewall.recordFail`：旧视图没有调用；它是给管理员会话/未来 hook 记录失败用的。
- `firewall.config.get / config.set`：旧视图没有配置面板入口；本卡未新增 UI。

参数与结果逐项对照 `internal/fwop/{call,runtime,switch,iplist,forward,transfer,testing}.go` 与 `ipvalidate.go`：

- `status` → `StatusResult { backend, available, enabled, default_in, rules_count, error, error_code?, hint? }`
- `rules` → `RulesResult { backend, rules[], count }`，`Rule.port` 为数字或字符串（区间/多端口）
- 写操作 → `WriteResult / IPWriteResult / ForwardWriteResult`（`applied / dry_run / command[] / rule / note?`）
- `ipList` → `{ rules[], count, brute{enabled,threshold,ban_min}, backend, error? }`
- `ipValidate` → `{ valid, family, normalized, cidr }`
- `forwardList` → `{ rules[], count, data_plane{ready,backend,reason?}, local_addrs[] }`
- `ruleTest` → `{ decision, stage, matched_rule?, default_in?, chain[], evaluated, notes[], simulated }`
- `rulesExport` → `{ format, json, text, stats, notes[] }`
- `rulesImport` → `{ dry_run, applied, imported, skipped, conflicts[], notes[] }`
- `rulesSync` → `{ backend, read_only, consistent, diffs[], counts{missing,orphan,drift}, notes[] }`

### 3.2 SSH 防护（`kore-plugin-ssh-guard/info.json` v0.7.0）

使用的方法（`method_capabilities` 中声明的）：`status`、`attempts`、`ban.list`、`whitelist`、`ban.add`、`ban.remove`、`whitelist.add`、`whitelist.remove`、`config.get`、`config.set`、`suggest`；另有 dispatch 中真实存在、但未列入 `method_capabilities` 的 `apply-hardening` / `rollback-hardening`（旧视图同样使用）。

一次性确认令牌（内核端点，非插件方法）：

```
GET /api/v1/plugins/ssh-guard/root-action/<action_id>/confirm-token
action_id: fail2ban-banip | sshd-dropin-write | ledger-rollback-execute
```

响应 `{ token, plugin_id, action_id, expires_at }`（5 分钟、一次即废，只能由管理员会话签发）。

未迁移的方法及原因：

- `ssh-guard.bans`：旧视图未使用；封禁清单走信息更全的 `ban.list`。
- `ssh-guard.environment`：旧视图未使用（只读 sshd 环境盘点）；可作为后续增强另开卡。

参数与结果逐项对照 `types.go`、`methods.go`、`banview.go`、`suggest.go`、`hardening.go`。

## 4. 权限、降级与不伪造成功

1. **插件未安装**：`invoke` 返回 `E_NOTFOUND` / HTTP 404 时，两个视图都显示 `EmptyState`（说明能力归属 + 「去软件商店安装」`#/store`）。
2. **需要 root**：`status.available=false` 时防火墙视图只读；写按钮禁用并给出 `hint` / 安装命令，不用「点了才报错」的方式。
3. **SSH 只读**：`protection.available && engine=fail2ban && fail2ban_active` 才允许封禁/解封；否则按钮禁用并说明缺什么。
4. **root 动作失败**：保留 `ApiError` 的 `code / status / message / detail / hint`，原样展示可操作提示；不把失败渲染成成功。
5. **不可回滚动作**：封禁、加固应用、回滚均先取一次性令牌，并在 UI 上二次确认（加固为 Modal + 勾选）。

## 5. 设计与可访问性

- 视觉：Apple/Linear/Vercel 取向的分段导航、细边卡片、留白分层；英雄区 32px Display（移动端 20px），统计数字 `tabular-nums`，IP/命令等宽。
- 深浅主题：全部颜色走 `--kore-*` 令牌（`bg/text/border/success/warning/danger/info/term-cyan`），零硬编码 hex。
- 移动端 390px：双列网格收成单列，表格在容器内横向滚动，按钮/复选/输入触达 ≥44px，输入框 16px 防 iOS 放大。
- 可访问性：分区使用共享 `Tabs`（role=tablist + roving tabindex）；状态「点 + 文本」双通道；SVG 柱可键盘聚焦并有 `aria-label`；确认区 `role=alertdialog`；消息 `aria-live=polite`。
- 资源清理：每个异步面板在 `onSettled` 返回清理函数，`disposed` + 序号守卫丢弃过期响应；无定时器、无轮询。

## 6. 未验证项与已知边界

1. **构建未验证**：未运行 `pnpm -C web run build`、`make frontend`、`scripts/frontend-check.sh` 或 VM 内验证（按任务约定由 verifier 执行）。
2. **自检证据**：仅对写域文件用限定 `tsconfig`（`files` 只含两个视图入口）跑过一次 `tsc --noEmit`，exit 0；这不是项目构建，也未覆盖其它视图/共享文件。
3. **G-28 双端截图未产出**：需要真实构建与浏览器；待 verifier 或后续验收补 `.agents/verify/screenshots/`。
4. **真实数据端到端未验证**：本机是否装插件、是否 root、fail2ban 是否运行都会改变页面结果；页面按 `available` 降级。
5. **i18n**：复用了已有 `nav.firewall` / `nav.sshguard`；其余视图专属文案暂无 key，按约定由 i18n 负责人加表（视图卡不改 `web/src/i18n/**`）。
6. **行为差异（有意）**：旧版在统计页点「封禁此 IP」会立即执行封禁；新版预填到「手动封禁」，需用户再点一次确认。原因是封禁不可回滚，且 `ban.add` 需要一次性令牌；流程仍 ≤ 3 点击。
7. **文件行数**：部分面板文件 > 200 行（最大 `HardeningPanel.tsx` 约 500 行），是按「一个业务面板一个文件」切分的；旧模块为 1300–1400 行。
8. **未改动运行态**：本轮只写 `web/src/views/{firewall,sshguard}/**` 与本报告，未改 `.kore-local*`、未启停服务、未提交。
