# integrity-css：integrity 视图样式表
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 批次：ADR-0080 阶段1 · M5 主壳 SolidJS 迁移｜Timeline tree：`tree-55511702ab6ffe3f`｜任务：verify
> 写域：`web/src/views/integrity/integrity.css`（新建；本报告除外）
> 依据：`conventions.md`（样式分层 / 主题 / 移动端）、根 `AGENTS.md`、`kore/AGENTS.md`、`web/src/styles/main.css` 的令牌与既有类
> **构建未验证**：按任务要求未跑 VM / `pnpm -C web run build` / Vite / `tsc`，由 verifier 统一验证；本文只做静态检查（postcss 解析、括号配平、类名集合差集）与人工核对。

## 1. 结论

新建 `web/src/views/integrity/integrity.css`（885 行；postcss 解析出 195 条规则 / 568 条声明 / 3 个 `@media`），为 integrity 视图（`index.tsx`、`OverviewPanel`、`ChangesPanel`、`BaselinesPanel`、`SchedulePanel`、`VerifyPanel`、`HistoryPanel`、`Dialogs`、`ui.tsx`）引用的**全部 95 个 `int-*` 类**提供样式：

- `.tsx` 全量集合与 CSS 定义集合的**差集为空**（95 = 95，见 §4）。
- 颜色**只用 `var(--kore-*)` 令牌**，无 hex / `rgba()`；半透明色一律 `color-mix(in srgb, …)` 现算，深浅主题由 `html[data-kore-effective]`（`theme.css`）自动适配，视图内不读写主题属性。
- 不定义 `.btn` / `.panel` / `.kore-tab` 等全局类，不覆盖其它视图；所有选择器都含 `int-` 类，零 `!important`。
- 手机（<640px）三张表统一**转卡片**（列名由 `td[data-label]` 复原），可点元素命中区 ≥44px，表单控件 16px 防 iOS 聚焦放大。
- 未改共享文件、未新增依赖、未动运行态。

## 2. 覆盖清单（95 类，按样式表分区）

| 分区 | 数量 | 类名 |
| --- | ---: | --- |
| 页面骨架与页头 | 7 | `int-view` `int-hero` `int-hero-text` `int-hero-actions` `int-eyebrow` `int-title` `int-lede` |
| 分区 Tabs | 1 | `int-tabs` |
| 面板 | 6 | `int-panel` `int-panel-head` `int-panel-heading` `int-panel-desc` `int-panel-aside` `int-panel-body` |
| 页级通知 | 4 | `int-notice-host` `int-notice` `int-notice-title` `int-notice-text` |
| 概览与计数 | 14 | `int-overview` `int-overview-top` `int-overview-summary` `int-note-text` `int-stats` `int-stat` `int-stat-label` `int-stat-value` `int-stat-hint` `int-counts` `int-counts-flat` `int-count` `int-count-num` `int-count-label` |
| 扫描范围 | 6 | `int-scope` `int-scope-label` `int-scope-count` `int-scope-chips` `int-scope-path` `int-scope-inline` |
| 动作与文字原语 | 7 | `int-ops` `int-mini` `int-hint` `int-muted` `int-mono` `int-num` `int-note-inline` |
| 筛选条 | 7 | `int-filters` `int-filter` `int-filter-q` `int-filter-flags` `int-label` `int-input` `int-check` |
| 结论横幅 | 4 | `int-verdict` `int-verdict-dot` `int-verdict-text` `int-verdict-meta` |
| 空态块 | 3 | `int-changes-empty` `int-history-empty` `int-empty-title` |
| 锁定某次扫描 | 1 | `int-pin-row` |
| 表格 | 17 | `int-table-wrap` `int-table` `int-row` `int-row-high` `int-row-acked` `int-row-current` `int-row-pin` `int-path` `int-path-code` `int-chg-cell` `int-chg-text` `int-time` `int-actions` `int-changes-table` `int-baselines-table` `int-schedules-table` `int-history-table` |
| 表单与输出 | 7 | `int-sched-form` `int-field` `int-field-hint` `int-form-msg` `int-verify-form` `int-verify-out` `int-pre` |
| 弹层内容 | 11 | `int-dialog-hint` `int-presets` `int-preset` `int-preset-name` `int-preset-path` `int-preset-note` `int-kv` `int-kv-row` `int-kv-key` `int-kv-val` `int-steps` |

合计 95。

## 3. 设计要点

### 3.1 令牌与主题

- 颜色只写 `var(--kore-*)`（`bg-0/1/2`、`text-1/2/3`、`success`、`warning`、`danger`、`info`、`border-1/2`、`radius-*`、`space-*`、`font-*`、`touch`）。
- 需要淡色底 / 光晕时用 `color-mix(in srgb, var(--kore-*) N%, var(--kore-bg-*) | transparent)`，例如高危行 `danger 8%`、当前基线行 `info 8%`、输入聚焦环 `info 24%`、预设选中态 `info 10%`。
- 浅色主题的令牌覆盖由 `styles/theme.css` 的 `html[data-kore-effective='light']` 负责；本文件不出现任何主题分支或 hex。

### 3.2 观感（Apple / Linear / Vercel 取向，克制不堆砌）

- 排版层次：eyebrow 12px 大写 + `.12em` 字距；标题 32px / 600 / `-.03em`；lede 13px / 1.7；表格表头 12px 中性灰；数值统一 `tabular-nums`。
- 留白节奏：页面纵向 24，面板体 16，表格行 8/12，弹层字段 12；面板头最小 48px。
- 发丝分隔：行与行、字段组之间统一 `--kore-border-2`，外框 `--kore-border-1`；不使用阴影堆叠（只有 `--kore-shadow` 之外不新增阴影）。
- 状态：`int-row-high` 极淡危险色底 + 首列 inset 强调线；`int-row-acked` 整体降噪、悬停/聚焦恢复；`int-row-current` / `int-row-pin` 信息色底；`int-verdict` 圆点 + 文本双通道（不靠颜色单独表达）；`int-count` 只给数字上语义色。
- 交互：行、预设卡在 `120ms ease` 内过渡背景/边框，`prefers-reduced-motion: reduce` 下关闭。

### 3.3 结构与作用域

- 布局骨架在 `.int-view`（flex 纵向），各面板由 `int-panel-body` 收敛内容间距。
- **弹层类不挂在 `.int-view` 下**：`Modal` 用 `Portal` 渲染到 body，所以 `int-preset` / `int-kv` / `int-steps` 等按全局 `int-` 前缀定义；只有弹层内字段节奏用 `.kore-modal-body .int-field` 限定。
- 不复制 `.btn` / `.panel` / `.kore-tabs` / `.kore-status` 的共享样式，只在其外围做间距、宽度和状态色补充。

### 3.4 手机（<640px）

- 三张表（changes / baselines / schedules / history）转卡片：`thead` 视觉隐藏，`table/tbody/tr/td` 块级化，`td::before` 用 `attr(data-label)` 显示列名，行状态改用 `border-left` 表达。
- 所有按钮（含表格内 `int-mini`）与复选框命中区 ≥ `--kore-touch`（44px）；`int-input` 16px 字号防 iOS 聚焦放大。
- 筛选条、表单、预设、键值行改单列；计数条允许换行；路径与备注取消截断。

## 4. 自查（静态）

在 `kore/web/src/views/integrity/` 下执行：

```bash
TSX=$(grep -ohE 'int-[a-z0-9-]+' *.tsx | LC_ALL=C sort -u)
CSS=$(grep -ohE 'int-[a-z0-9-]+' integrity.css | LC_ALL=C sort -u)
comm -23 <(printf '%s\n' "$TSX") <(printf '%s\n' "$CSS") | wc -l
printf 'tsx=%s css=%s\n' "$(printf '%s\n' "$TSX" | wc -l)" "$(printf '%s\n' "$CSS" | wc -l)"
```

| 检查项 | 命令 / 方法 | 结果 |
| --- | --- | --- |
| 类名差集（tsx − css） | `comm -23 …`（上） | **空，0 行** |
| 集合大小 | `tsx=95 css=95` | 95 = 95，无遗漏 |
| CSS 多出的类（css − tsx） | `comm -13 …` | 空 |
| 括号配平 | `awk` 统计 `{` / `}` | `open=198 close=198 BALANCED` |
| hex / `rgba()` | `grep -nE '#[0-9a-fA-F]{3,8}\b\|rgba?\('` | 无命中 |
| 语法解析 | postcss 8.5.35（`web/node_modules/.pnpm` 内已有，未安装） | 解析通过：195 规则 / 568 声明 / 3 个 `@media` |
| 选择器作用域 | postcss 遍历全部选择器 | 全部含 `int-`，无全局类 |
| `!important` | postcss 遍历声明 | 0 条 |

## 5. 未验证项与剩余风险

1. **构建未验证**：未跑 `pnpm -C web run build`、Vite、`tsc`，也未进 VM；CSS 是否能被 Vite 正常打包、与 `index.tsx` 的 `import './integrity.css'` 接线是否通过，以 verifier 的构建结果为准。
2. **视觉未验证**：没有起 dev server，未出 1440×900 / 390×844 截图（G-28 双端证据由集成/verifier 阶段补）；实际渲染效果、对比度与 390px 下的卡片换行未在浏览器里量测。
3. **移动端表格卡片化**依赖各 `td` 的 `data-label`：当前 changes / baselines / schedules / history 四张表的每个 `td` 都有该属性；若后续新增列忘了写 `data-label`，该格不会显示列名（已用 `td:not([data-label])::before { content: none; }` 避免出现空标签）。
4. **未新增依赖、未改共享文件、未动运行态配置**；本轮只写了 `integrity.css` 与本报告。
