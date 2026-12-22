# 视图迁移：Web 应用防火墙（waf）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成 · **构建未验证**（由 verifier 统一验证）· 批次 batch4 · 里程碑 M5
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)
> Timeline：tree `tree-55511702ab6ffe3f`、tasks `views-batch4`
> 实现者：`view-waf2`（implementer）· 写域：`web/src/views/waf/**`
> 旧实现：`web/waf.js`（2252 行）

## 1. 文件清单

全部源码在写域 `web/src/views/waf/` 内；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、`components/**`、`i18n/**`、`api/client.ts`、`store/**`、`styles/**`、`Makefile` / scripts 或旧 `web/*.js`。

| 文件 | 行数 | 职责 |
| --- | ---: | --- |
| `index.tsx` | 177 | 视图入口：`waf.status` 首次加载、插件未装空态、分区 Tabs、跨面板刷新代际、配置弹层开关 |
| `api.ts` | 101 | `invoke('waf', …)` 封装：18 个真实方法 + 请求参数类型 |
| `types.ts` | 372 | 插件结果结构的显式类型（逐项来自 `internal/wafop/*.go` 与 `internal/plugincfg`） |
| `format.ts` | 226 | 纯函数：模式 / 等级 / 集合文案、剩余时间、规则用途、IP 预校验、命中聚合、错误 detail 解析 |
| `ui.tsx` | 280 | 局部展示原语：Section / Chip / Stat / Notice / Msg / Mono / KeyValues / Bar / StepsBlock / ApiFailure / DataTable |
| `OverviewPanel.tsx` | 429 | 运行状态英雄区、降级指引、防护模式、防护等级（写操作二次确认） |
| `BansPanel.tsx` | 303 | 封禁名单、解封（二次确认）、添加封禁（IP / 时长 / 原因） |
| `RulesPanel.tsx` | 528 | 托管规则表（启停 / 删除确认）、底层计数器、引擎规则集、新增规则（模板 + 受控匹配器） |
| `LogsPanel.tsx` | 424 | 命中分析（1h / 24h / 7d 聚合、一键封禁 1 天）与最近拦截记录 |
| `HttpPanel.tsx` | 26 | HTTP 层分区容器：CC 限流 + P1 流量规则 |
| `L7Section.tsx` | 546 | CC 限流：状态、参数表单、冻结快照确认、启停、结果三字段与执行步骤 |
| `P1Section.tsx` | 787 | P1 流量规则：状态、两文件配对 / 覆盖度、表单校验、确认、结果三字段、错误 detail 展开 |
| `ConfigModal.tsx` | 268 | 插件设置：由 `waf.config.get` 的 schema 驱动，`waf.config.set` 保存 |
| `waf.css` | 560 | 视图样式：只用 `--kore-*` 令牌，390px 卡片化表格，触摸 ≥44px |

## 2. 功能对照（旧 `web/waf.js` → 新）

| 旧版功能 | 新版实现 | 说明 |
| --- | --- | --- |
| 运行状态：引擎平面 + nft 数据面两张状态卡 | `OverviewPanel` | 引擎 / 数据面 chip、7 项指标、`probed[]` 探测证据折叠 |
| 引擎未装指引 | `OverviewPanel` | 说明「不影响 IP 封禁」+ 安装命令 + 后端 hint |
| 没有 nftables 的降级 | `OverviewPanel` | 安装命令 + reason/hint；不隐藏状态 |
| 没有 root 提权通道 | `OverviewPanel` / `index.tsx` | `canWrite=false`，全页写操作禁用并给重启命令；不只靠 `E_NEED_ROOT` 字面量判定 |
| 数据面未初始化提示 | `OverviewPanel` | 说明第一次启用会自动建表 |
| 防护模式 observe / enforce / off | `OverviewPanel` | 三张可选卡；关闭与观察↔拦截都走 `ConfirmDialog`；`off` 带 `confirm:true` |
| 防护等级 loose / standard / strict | `OverviewPanel` | 三张可选卡；模式为 off 时禁用并说明原因；`waf.toggle { mode, level }` |
| 插件设置（旧 `KoreShell.openConfig`） | `ConfigModal` | 通用配置面板未迁入新壳，改为直接走同一 `waf.config.get / set` 契约，表单由 schema 驱动 |
| 封禁名单表格 + 解封 | `BansPanel` | `waf.bans`；IP / 集合 / 剩余时间 / 操作；解封二次确认 |
| 添加封禁（IP / 时长预设 / 原因） | `BansPanel` | `waf.ban`；前端预校验与后端同底线；时长预设 1 小时 / 1 天 / 7 天 / 永久 |
| 防护规则表（内置 / 自定义） | `RulesPanel` | `waf.rules.chain[]`；启用 / 停用 / 删除（删除确认）；内置规则删除按钮禁用并说明 |
| 底层 nft 规则与计数器 | `RulesPanel` | `waf.rules.nft.rules[]` 折叠区：序号 / 人话用途 + 原表达式 / 动作 / 命中包数 / 字节数 |
| 引擎规则集 | `RulesPanel` | `waf.rules.rulesets[]` 折叠区（旧版只计数，未列表；本次按契约展示且标注「生效目录 ≠ include 已确认」） |
| 新增规则：模板 / 名称 / 匹配器 / 值 / 动作 | `RulesPanel` | 4 个模板、6 个受控匹配器；`waf.rule.add`；名称与值在前端先校验 |
| 命中分析（1h / 24h / 7d） | `LogsPanel` | `waf.logs { limit:200, since }`；Top 来源 IP / Top 命中规则，静态 CSS 条 + 数值常显 |
| 一键封禁可疑 IP（1 天） | `LogsPanel` | `waf.ban { ip, ttl_s:86400, reason }`；已在封禁名单时显示标签而不是按钮 |
| 最近拦截记录 | `LogsPanel` | `waf.logs { limit:20 }`；时间 / IP / 路径 / 规则 / 结果；日志来源折叠区 |
| CC 限流（`waf.l7.*`） | `L7Section` | 状态、参数校验、二次确认、启用 / 更新 / 关闭、`steps[]`、回滚字段 |
| 流量规则 P1（`waf.l7.p1*`） | `P1Section` | 两文件配对 / 覆盖度 / marker、规则回填、UA / 目录扫描 / 防盗链校验、二次确认、三字段结果 |
| 插件未安装隐藏其余面板 | `index.tsx` | 只显示一张可操作空态（去软件商店），不渲染分区 |
| 轮询 | 无 | 旧版本页就没有定时器；新版同样不轮询。卸载时 `onSettled` 清理 `disposed` 标志，异步结果用序号守卫不写回已卸载视图 |

## 3. 契约引用（不臆造方法名）

### 3.1 方法面（`kore-plugin-waf/info.json` v0.9.0，`method_capabilities` 共 18 项）

全部使用，无未使用声明：

```
读：status  rules  logs  bans  config.get  l7.status  l7.p1Status
写：ban  unban  toggle  config.set  rule.add  rule.remove  rule.toggle
    l7.enable  l7.disable  l7.p1Enable  l7.p1Disable
```

`info.json` 的 20 条 `root_actions`（nft / nginx 执行 + 受控写删）由插件与内核执行，视图只调用上面的业务方法，不直接触碰 root-action。

### 3.2 参数（逐项对照 `internal/wafop`）

| 方法 | 入参 | 结果要点 |
| --- | --- | --- |
| `waf.status` | `{}` | `available / engine / version / rules_count / mode / level / error_code? / hint? / backend{tool,available,channel,table,chain,present,mode,level,banned_count,rules_count,reason?,hint?}` |
| `waf.rules` | `{engine?}` | `rulesets[] / total / nft{table,chain,present,mode,rules_count,rules[],bans_count,bans[]} / chain[]` |
| `waf.logs` | `{limit?, since?, rule_id?, engine?}` | `sources[] / entries[] / count / limit / scanned_lines / matched_lines / skipped_unparsed / error_code? / hint?` |
| `waf.bans` | `{limit?}` | `present / mode / count / bans[{ip,timeout_s?,expires_s?,set}]` |
| `waf.toggle` | `{mode: observe\|enforce\|off, level?, confirm?}` | `mode / previous_mode / level / previous_level / applied / verified / hint? / rules[] / steps[]` |
| `waf.ban` | `{ip, ttl_s?, reason?}` | `ip / family / set / ttl_s / banned / hint? / steps[]` |
| `waf.unban` | `{ip}` | `ip / family / set / removed / hint? / steps[]` |
| `waf.rule.add` | `{name, expr, action?, enabled?}` | `applied / dry_run / op / rule / chain[]` |
| `waf.rule.remove` | `{name}` | 同上（内置规则返回 `E_INVALID`） |
| `waf.rule.toggle` | `{name, enabled}` | 同上 |
| `waf.l7.status` | `{}` | `available / fragment{path,exists,size,sha256?,marker_present,rate?,burst?,status?} / dump{checked,ok,contains_marker,detail?} / enabled / error_code? / hint?` |
| `waf.l7.enable` | `{rate:1..1000, burst?:1..1000, status?:429\|503, confirm:true}` | `applied / verified / enabled / fragment / steps[] / rolled_back?` |
| `waf.l7.disable` | `{confirm:true}` | 同上（幂等：`already_disabled`） |
| `waf.l7.p1Status` | `{}` | `available / pair / enabled / maps / server / marker / coverage / rules / rules_error? / config_valid / summary / error_code? / hint?` |
| `waf.l7.p1Enable` | `{uaPatterns[], blockScanners[], refererAllow[], confirm:true}` | `applied / enabled / verified / reverted / config_valid / pair / maps / server / coverage / steps[]` |
| `waf.l7.p1Disable` | `{confirm:true}` | 同上（幂等：`already_disabled`） |
| `waf.config.get` | `{}` | `schema{title,fields[]} / values / source` |
| `waf.config.set` | `{values}` | `saved / applied / restart_required / warnings[]` |

结果类型在 `types.ts` 逐字段声明；只声明 UI 读取的字段，后端新增字段不影响视图。

### 3.3 明确不做的

- **站点绑定**：`info.json` 的 18 个方法里没有站点绑定方法，旧 `web/waf.js` 也没有；本视图不臆造。站点维度的 WAF 配置归 site 插件，不在本写域。
- **`waf.exec` 等非白名单方法**：不在 `method_capabilities` 里，插件返回 `E_NOTFOUND`；`blockLog` 只是插件侧对 `waf.logs` 的兼容别名，视图只用 `waf.logs`。
- **直接 root-action**：视图不拼 nft / nginx 命令，一切写操作经插件业务方法。

## 4. 设计、移动端与可访问性

- 视觉：页头 eyebrow + 20px 标题 + 说明；状态英雄区有 32px Display 焦点；分区用分段控件；信息块用 3 列指标格；卡片 10px 圆角、细边分层，不堆阴影。
- 主题：全部颜色走 `var(--kore-*)`（含 `color-mix` 混合令牌），随 `data-kore-effective` 深浅切换；没有硬编码 hex。
- 移动端（<640px）：指标格 / 模式卡 / 表单收成单列；表格按 `data-label` 折成卡片行，不出现整页横向滚动；按钮、tab、输入框、复选框、`summary` 命中区 ≥44px；`waf-textarea` 16px 防 iOS 聚焦放大。
- 可访问性：`aria-pressed` 表达模式 / 等级选中；`aria-live` 播报操作消息；`role=alert` 用于失败块；表格 `th scope="col"`；比例条 `role="img"` + `aria-label`；状态一律「色点 + 文本」双通道；确认框复用共享 `ConfirmDialog`（焦点陷阱 / Esc / 焦点归还）。
- 危险操作确认：关闭防护、观察↔拦截切换、解封、删除自定义规则、CC 限流启停 / 更新、P1 启停 / 更新都先确认；确认文案与提交请求体共用打开时的快照（L7 / P1）。
- 清理：无定时器 / SSE / window 监听器；`onSettled` 返回清理函数置 `disposed`，加载与写操作在 await 后检查 `disposed` / 序号，不写回已卸载视图。

## 5. 未验证项（交给 verifier）

1. **构建 / 类型检查**：本卡未执行 `pnpm -C web run build` 或 `tsc -b`，未验证（按要求由 verifier 统一验证）。
2. **VM E2E**：未在隔离 VM 里安装、登录、打开 waf 视图、点击各分区；未验证插件真实运行时的返回。
3. **G-28 双端截图**：未产出 1440×900 / 390×844 截图与三问自评，未验证（需 verifier 在 VM 内用真实插件状态采集）。
4. **真实环境分支**：root 通道可用 / 不可用、nftables 缺失、WAF 引擎未装、nginx 未装、P1 两文件各种配对、回滚路径均只按契约静态实现，未真机验证。
5. **视觉**：深浅主题、390px 实际渲染、触摸命中区、对比度只做静态核对，未在浏览器里量测。
6. **G-32**：比例条为静态 CSS，无数值点交互依赖；hover / tap 的可读性未真机验证。

## 6. 差异与边界说明

- **配置面板**：旧版经主壳通用配置面板（`KoreShell.openConfig`）打开；新壳尚未迁移该共享组件，本视图在写域内实现 `ConfigModal`，仍只使用插件公开的 `waf.config.get / set` 契约与 schema 字段，不硬编码字段清单。
- **等级兜底推断**：旧版在插件不返回 `backend.level` 时按 nft 链上的内置规则名推断等级；当前插件 0.9.0 恒返回 `backend.level`，本视图不做该老版本兜底（未臆造新接口）。若需要兼容旧插件，应另开卡片把 `waf.rules.chain[]` 提到概览层。
- **错误文案映射**：旧版复用主壳 `KoreUI.failureOf` 的全局映射表；新壳未迁移该表，本视图在 `ApiFailure` 与各分区内按错误码给出等价的白话原因 + 「怎么办」+ 折叠原始错误。
- **L7 / P1 失败 detail**：后端把 `steps / rolled_back / reverted / config_valid / verified / coverage` 放在错误 detail 里；本视图解析后分别展示，不合并成一个「已回滚」。
- **不新增依赖**：没有加任何 npm 包（无图标库 / UI 库 / 图表库 / 日期库）。
- **构建未验证**：所有「可用」判断都来自源码对照，不是运行结果。

## 7. 产品定位自评（G-28 第 3 项；截图待 verifier）

1. **本页解决什么用户问题**：把「WAF 引擎状态、nft 封禁与防护规则、攻击日志与命中聚合、nginx HTTP 层的 CC 限流与 P1 流量规则」收在一页，让管理员既能看见两层防护的真实状态，也能在受控通道里完成启停、封禁、规则维护与回滚核对。
2. **与宝塔 / 1Panel 同类功能的差距**：安全姿态上更严格——不内置 WAF 引擎、写操作经内核 root-action 通道、nginx 变更走「写入 → `nginx -t` → `nginx -T` marker → reload」四道门并回读校验，失败回滚后把 `reverted / config_valid / verified` 三字段分开报告而不是一句「已回滚」；差距是本卡没有 VM 运行证据与 G-28 双端截图，且引擎本体仍需用户自行安装（这是 kore 的明确设计，不是缺口）。
3. **当前「可用」还是「占位」**：既不是占位，也还不能自称可用——源码已替换旧占位 stub 并覆盖旧版功能面，但构建、类型检查与真实插件运行尚未验证，按门禁口径记「实现完成 · 构建未验证」。
