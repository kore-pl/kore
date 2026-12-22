# 主壳前端基础层（SolidJS 共享组件 / i18n / 主题 / 格式化）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：已执行并通过 VM 门禁（2026-12-20）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) 阶段 1。
> 角色：implementer（agent 名 `ui-fix`，任务卡 `core-shell`）· 写域：`web/src/components/**`、`web/src/i18n/**`、`web/src/store/theme.ts`、`web/src/utils/format.ts`。
> 本轮只改 `web/src/components/**`（类型修复），未新增 npm 依赖、未改 API/视图/Shell/App/registry/Makefile/embed.go/旧 `web/*.js`，未提交。
> 技术栈事实：SolidJS 2.0；JSX 运行时与 JSX 类型均由 `@solidjs/web` 提供（`tsconfig.app.json` 的 `jsxImportSource=@solidjs/web`）；组件级生命周期用 `onSettled` 返回清理函数。

## 1. 组件清单与 props 契约

统一出口 `web/src/components/index.ts`（`import { Modal, ConfirmDialog, useToast } from '../components'`）。

| 文件 | 组件 / 导出 | props（必填加粗） |
| --- | --- | --- |
| `Modal.tsx` | `Modal`（默认导出） | **open**, title?, **children: JSX.Element**, footer?, onClose?, size? `'sm'\|'md'\|'lg'`（默认 md）, closeOnEsc?（默认 true）, closeOnMask?（默认 true）, showClose?, ariaLabel?, ariaDescribedBy?, class? |
| `ConfirmDialog.tsx` | `ConfirmDialog` | **open**, **title**, message? `string \| JSX.Element`, detail?, confirmText?, cancelText?, tone? `'default'\|'danger'`, busy?, **onConfirm**, **onCancel** |
| `Drawer.tsx` | `Drawer` | **open**, title?, **children**, footer?, onClose?, side? `'right'\|'left'\|'bottom'`（默认 right）, size? `'sm'\|'md'\|'lg'`, closeOnEsc?, closeOnMask?, ariaLabel?, class? |
| `EmptyState.tsx` | `EmptyState` | **title**, description?, actionText?, onAction?, href?, icon?: JSX.Element, compact? |
| `ErrorState.tsx` | `ErrorState` | title?, message?, hint?, code?, detail?, onRetry?, retryText?, docsHref?, docsText?, compact? |
| `Field.tsx` | `Field`、`createFieldA11y` | **label**, help?, error?, required?, id?, class?, **children: (control: FieldControl) => JSX.Element** |
| `FormRow.tsx` | `FormRow` | 继承 `FieldBaseProps` + class?, aside?: JSX.Element, **children: (control: FieldControl) => JSX.Element** |
| `Loading.tsx` | `Loading` | variant? `'spinner'\|'skeleton'`, label?, lines?（默认 3）, inline?, minHeight? |
| `StatusDot.tsx` | `StatusDot`、`statusToneFromState` | **tone: StatusTone**, **label**, detail?, class? |
| `Table.tsx` | `Table<T>` | **columns: TableColumn<T>[]**, **rows: T[]**, caption?, empty?: JSX.Element, class?, onRowClick? |
| `Tabs.tsx` | `Tabs` | **tabs: TabItem[]**, **active**, **onChange**, ariaLabel?, idPrefix?, class?, children?: JSX.Element |
| `Toast.tsx` | `ToastRegion`（无 props，App 根挂一次） | — |
| `useToast.ts` | `useToast`、`pushToast`、`dismissToast` | 见 §1.3 |
| `overlay.ts` | `installOverlay`、`focusableElements` | `installOverlay(panel: HTMLElement, options?: OverlayOptions): () => void` |

### 1.1 弹层（Modal / Drawer / ConfirmDialog）

- 结构：`role="dialog"` + `aria-modal="true"`；有 `title` 时 `aria-labelledby` 指向标题 id，否则 `aria-label`（缺省「对话框」/「抽屉」）；`aria-describedby` 仅在有正文说明 id 时设置。
- 行为统一由 `overlay.ts` 的 `installOverlay` 提供：初始焦点（`[data-autofocus]` → `[autofocus]` → 首个可聚焦元素 → 面板本身）、Tab 焦点陷阱、Esc 回调、关闭后焦点归还、`<body>` 滚动锁、`#app` 的 `aria-hidden` 后台隔离（嵌套弹层用计数避免提前解锁）。
- `Modal` / `Drawer` 用 `onSettled(() => installOverlay(...))` 安装，返回值即清理函数（Solid 2.0 组件级生命周期写法，不使用 onMount/onCleanup）。
- `ConfirmDialog` 基于 `Modal`（size=sm）：Esc / 遮罩等同取消；`busy` 时两个按钮禁用且不可关闭；默认焦点在「取消」；`tone='danger'` 用红色确认按钮。

### 1.2 表单 / 状态 / 数据展示

- `Field` / `FormRow` 共用 `createFieldA11y(props)`：返回 `{ id, helpId, errorId, describedBy, control }`；`control()` 产出 `{ id, 'aria-describedby'?, 'aria-invalid'?, 'aria-required'? }`，由调用方套到真实控件上。无 `id` 时用 `createUniqueId()` 生成 `kore-field-*`。
- `Table<T>`：列定义 `{ key, label, class?, align?, render? }`；无 `render` 时按 `row[key]` 取值；空行显示 `empty` 或 `t('common.empty')`；`onRowClick` 同时支持点击、Enter 与空格。
- `Tabs`：`role=tablist` + roving tabindex；←/→/↑/↓ 循环、Home/End 跳首尾；有 `children` 时渲染 `role=tabpanel` 并用 `aria-controls` / `aria-labelledby` 双向关联。
- `StatusDot`：颜色只上在圆点上，文本始终存在（颜色不单独表达状态）；`statusToneFromState` 把后端状态串归一为 `ok\|warn\|fail\|na\|info`，未知一律 `na`。
- `Loading`：spinner 或 skeleton，均带 `role=status` + `aria-busy`，不占全屏遮罩。
- `EmptyState`：图标 + 标题 + 一句解释 + 主操作（有 `href` 渲染为链接，否则按钮）。
- `ErrorState`：白话 message + hint + 折叠区（`code` / `detail`），不把内部术语或裸 JSON 放进主文案。

### 1.3 Toast

`pushToast(message, { tone?, duration? }) → id`；`dismissToast(id)` 同时清定时器与队列项。`useToast()` 返回 `{ toasts, push, dismiss, info, success, warning, error }`。默认 4s 消失，error 8s，`duration: 0` 不自动消失。队列是模块级 `createSignal`，`ToastRegion` 用 `aria-live="polite"` 播报。

## 2. i18n key 迁移映射

| 旧源（原生 JS） | 新源（TS） | 规模 |
| --- | --- | --- |
| `web/i18n.js`（91 行：语言探测 / 切换入口） | `web/src/i18n/index.ts`（81 行） | 运行时 API 重写为 signal |
| `web/i18n/zh-CN.js`（80 行 / 73 key） | `web/src/i18n/zh-CN.ts`（89 行 / 81 key） | 73 旧 key + 8 新 key |
| `web/i18n/en-US.js`（1500 行 / 1479 key） | `web/src/i18n/en-US.ts`（1486 行 / 1479 key） | 原样迁移 |

- **key 结构不变**（`区域.语义`，如 `nav.dashboard`、`store.uninstall.title`）。
- **新增 8 个共享组件 key**（只加在 zh-CN）：`common.required`、`common.processing`、`common.dismiss`、`common.error`、`common.errorHint`、`common.details`、`common.docs`、`common.moreActions`。组件同时用到既有 key：`common.close`、`common.cancel`、`common.confirm`、`common.retry`、`common.loading`、`common.empty`、`common.networkError`。
- 回退链：当前语言 → zh-CN → 调用方 `fallback` → 空串；**绝不返回 key 名**（`t()` 实现）。
- 占位符：`{name}`，`interpolate()` 缺参数时保留占位符原样。
- 持久化：`localStorage['kore_locale']`；切换时同步 `<html lang>`；不做浏览器语言猜测。
- **已知缺口（非本卡引入）**：en-US 未补上述 8 个新 key，英文界面下这些文案回退为中文；zh-CN 只有 81 key，其余 1398 个英文 key 在中文界面下回退为空串。两张表都属本卡写域，但补齐 1400+ 条翻译超出「修 tsc 错误」范围，留待 i18n 专项卡。

## 3. 主题契约

`web/src/store/theme.ts`（迁移自旧 `web/theme.js`）：

- 偏好：`ThemeMode = 'auto' | 'light' | 'dark'`；旧值 `system` 归一为 `auto`（`normalizeThemeMode`）。
- 持久化：`localStorage['kore.theme']`。
- DOM 契约：`<html data-kore-theme="<mode>" data-kore-effective="<light|dark>" style.colorScheme="<light|dark>">`；`theme.css` 按这两个属性覆盖设计令牌。
- 解析：`auto` 跟随 `prefers-color-scheme: light`；无 `matchMedia` 时默认深色（`resolveEffectiveTheme`）。
- API：`theme()` / `effectiveTheme()` signal、`applyTheme(mode?)`（幂等）、`setTheme(next)`（持久化并应用）、`cycleTheme()`（auto→light→dark）、`toggleTheme()`（按实际生效值切）、`initTheme()`（安装系统主题监听并返回清理函数）。
- 生命周期：`useTheme()` 内 `onSettled(() => initTheme())`，组件销毁时自动清理监听；模块加载即 `applyTheme()` 一次，避免首屏闪错主题。

`web/src/utils/format.ts` 契约：空值（null/undefined/NaN/空串/非法日期）一律 `'—'`，不显示 0 冒充数据。`formatBytes`（1024 进制 B→PiB）、`formatPercent`、`formatTime`（数字 <1e12 视为秒，否则毫秒；支持 RFC3339 字符串与 Date；`dateOnly` / `timeOnly` / `seconds`）、`formatDuration`（毫秒 → 毫秒/秒/分/小时/天）。

## 4. 修复的错误原文 → 修法

基线：VM 内 `pnpm -C web exec tsc -b --pretty false`，**exit 1，13 条错误**（`02-tsc-baseline.log`）。修复后同一命令 **exit 0**（`03-tsc-after-fix1.log`）。

| # | 错误原文（节选） | 位置 | 修法 |
| --- | --- | --- | --- |
| 1–8 | `error TS2305: Module '"solid-js"' has no exported member 'JSX'.` | `ConfirmDialog/Drawer/EmptyState/Field/FormRow/Modal/Table/Tabs.tsx` 的 `import type { JSX } from 'solid-js'` | 改为 `import type { JSX } from '@solidjs/web'`。Solid 2.0 起 `solid-js` 不再提供 JSX 类型，渲染器包是 JSX 类型的唯一所有者（CHEATSHEET「Web projects should configure ... jsxImportSource: @solidjs/web」） |
| 9–10 | `error TS2745: This JSX tag's 'children' prop expects type 'never' which requires multiple children, but only a single child was provided.` + `error TS2769: No overload matches this call.` | `Drawer.tsx(82,8)`、`Modal.tsx(90,8)`：`<Show when={props.open}>{() => <DrawerPanel .../>}</Show>` | `Show` 的函数子节点重载只接受 `NonZeroParams<F>`；零参数回调被推导为 `never`。改为普通 JSX 子节点 `<Show when={props.open}><DrawerPanel .../></Show>`（`Show` 本就惰性求值，语义不变，未删功能） |
| 11 | `error TS2322: Type '{ ... "aria-selected": boolean ... }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> ...'`；`Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean \| RemoveAttribute'` | `Tabs.tsx(75,14)`（`aria-selected` 属性在 82 行） | `aria-selected={props.active === tab.id}` → `aria-selected={props.active === tab.id ? 'true' : 'false'}`；ARIA 枚举属性是字符串 `"true" \| "false"`，`@solidjs/web` 的 JSX 类型按规范建模 |

约束核对：未新增依赖，未使用 `any` 逃逸，未删除任何组件或 props，未放宽 tsconfig；三类修改均为类型层面的等价改写。

## 5. VM 证据

- VM：`kore-fe-uifix`（自命名，未碰其它域），Ubuntu 24.04.5 LTS / kernel 6.8.0-147 / 4 vCPU / 4 GiB / 20G overlay，后备镜像 `/mnt/data/vm/kore-evidence/noble.img`；libvirt default NAT `192.168.122.172`；cloud-init NoCloud seed + 一次性 ed25519 key。Node v24.21.0 + pnpm 12.26.0（corepack）、Go 1.26.8（官方 tarball，仅在 guest 内解压）。
- 工作树以 `rsync -a` 传入 `kore/`，排除 `.git`、`node_modules`、`.verify-gocache*`、`.tmp*` 及运行态目录 `data/ bin/ logs/ run/ .kore-local*`（G-29 资产，宿主也不可读）。
- 证据目录：`evidence/ubuntu-noble/ui-fix/`（日志由 ssh 会话原样 tee 落盘，含 `set -x` 命令原文）。

| # | 命令（VM 内） | 退出码 | 日志 |
| --- | --- | --- | --- |
| 01 | `pnpm -C web install --frozen-lockfile` | **0** | `01-pnpm-install.log` |
| 02 | `pnpm -C web exec tsc -b --pretty false`（基线） | **1**（13 errors） | `02-tsc-baseline.log` |
| 03 | `pnpm -C web exec tsc -b --pretty false`（修复后） | **0** | `03-tsc-after-fix1.log` |
| 04 | `pnpm -C web run build` + `bash scripts/frontend-check.sh` | **0 / 0** | `04-full-build-and-frontend-check.log` |
| 05 | `go vet ./web/...` | **0** | `05-go-vet-web.log` |
| 06 | 清 tsbuildinfo 后 `tsc -b --force` → `pnpm -C web run build` → `frontend-check.sh` → `go vet ./web/...` | **0 / 0 / 0 / 0** | `06-final-all-gates.log` |
| 07 | `virsh destroy` + `virsh undefine --remove-all-storage` | — | `07-vm-cleanup.log` |

关键输出（06）：`TSC_FORCE_EXIT=0`、`BUILD_EXIT=0`、`[OK] 首屏体积达标：41095 字节 ≤ 307200 字节，余量 266105 字节`、`FRONTEND_CHECK_EXIT=0`、`GOVET_EXIT=0`。

环境证据：`00-vm-env.log`。清理后 `virsh list --all` 仅剩既有 `tiny10-live` / `win11-live`（均为关闭），overlay 磁盘目录已删除，宿主临时脚本目录已删除。

## 6. 未验证项

- **未跑 `make check` 全量 21 段**：本卡只跑了与前端/Go 编译相关的 `pnpm -C web run build`、`scripts/frontend-check.sh`、`go vet ./web/...`；race / 插件 / 预设等段未涉及本卡改动，未复跑。
- **未做浏览器 E2E 与截图（G-28）**：组件只有类型与构建保证，焦点陷阱、Esc、Toast 自动消失等交互行为未在真实浏览器中验证；双端截图与产品定位自评应在 Shell / 视图接线后由 UI 验收卡补齐。
- **首屏体积漂移 WARN（非阻断）**：当前 41095 B > 基线+5%（35810 B），基线为 34105 B；`scripts/frontend-check.sh` 不在本卡写域，未更新其 `BASE_FILES` 快照。处理口径（更新快照并写来源，或拆懒加载）留给该文件 owner。
- **只在 Ubuntu 24.04 / Node 24 / SolidJS 2.0.5 组合下验证**；其它 Node 版本、Safari 旧版 `matchMedia.addListener` 分支未验证。
- `pnpm install` 打印 `Packages awaiting approval: @solidjs/web skills, solid-js skills`（pnpm 的依赖构建脚本审批提示），不影响本次安装与构建。
