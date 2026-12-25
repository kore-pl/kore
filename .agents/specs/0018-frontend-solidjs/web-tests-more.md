# 0018 主壳 SolidJS 重构 · 第二批前端纯逻辑单元测试

> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 前端测试扩展
> agent: web-tests-more（implementer）· 日期: 2026-12-25
> 写域: 仅新增 `web/src/store/theme.test.ts`、`web/src/components/useToast.test.ts`、`web/src/utils/format-more.test.ts`、`web/src/views/registry.test.ts` 与本报告；零业务源码改动、零新依赖

## 1. 结论

- 新增 **35 个用例 / 12 个 suite**，沿用 `node:test` + Node 24 原生 TypeScript 类型剥离，零新依赖。
- VM 内 `pnpm -C web test` **exit 0**：`tests 135 / suites 31 / pass 135 / fail 0 / skipped 0 / duration_ms 8852`（基线 100 例 + 本批 35 例，> 100）。
- VM 内 `pnpm -C web run build`（`tsc -b && vite build`）**exit 0**：`✓ built in 8.89s`，主 chunk `index.js 150.61 kB / gzip 53.79 kB`；`dist` 内 `*.test.*` 0 个、测试专属断言串 0 命中，确认测试文件不进 bundle。
- VM 内 `pnpm -C web install --frozen-lockfile` **exit 0**：45 包，lockfile 未变。
- 本地精确 pathspec 提交（不 push）；未 force / rebase / amend / reset / `git add .`；未碰运行态；未装宿主包、未跑宿主构建。

## 2. 四个新增文件与用例清单

| 文件 | 被测模块 | 用例数 | 真实语义覆盖 |
| --- | --- | --- | --- |
| `web/src/store/theme.test.ts` | `store/theme.ts` | **15** | 模块初始化默认 `auto` 与系统深色 → `dark`、html 双属性与 `colorScheme`；`normalizeThemeMode`（合法三值、`system` 存量归一、非法归一）；`resolveEffectiveTheme`（auto 跟随系统、显式模式固定）；`setTheme` 写 `kore.theme` + `data-kore-theme` / `data-kore-effective` + `colorScheme`（显式 light/dark/auto、非法 mode、localStorage 写入异常仍生效）；子进程新模块实例验证「重载读回 `kore.theme`」；`applyTheme` 幂等重算；`cycleTheme` 三态循环；`toggleTheme` 以实际生效值为准；`initTheme` 监听系统配色变化（auto 响应 / 显式不响应 / 清理后不响应 / 旧版 `addListener` 回退 / 无 matchMedia 默认深色） |
| `web/src/components/useToast.test.ts` | `components/useToast.ts` | **7** | 队列按顺序保存、id 严格递增；源码无容量上限故断言连续 12 条全部保留且各有一个定时器；`dismissToast` 只移除目标并取消其定时器、重复/不存在 id 无操作；tone 与默认时长（`info/success/warning` 4000ms、`error` 8000ms、自定义 duration、duration=0 常驻）；可控虚拟时钟按到期顺序自动移除；`useToast()` 快捷方法与模块级 API 共享队列 |
| `web/src/utils/format-more.test.ts` | `utils/format.ts` | **6** | 仅补既有 20 例未覆盖的边界特例：`formatPercent` / `formatDuration` 对 ±Infinity 返回「—」；`formatBytes(-0)` 为 `0 B`、负数极值在 PiB 封顶；`formatTime` 以 `1e12` 分秒/毫秒；`dateOnly` 优先级高于 `timeOnly`、`seconds:false` 不影响 `dateOnly`；负数数值按秒解释而 `Date` 按毫秒；`formatDuration` 四舍五入跨档（999.6ms → 1 秒、59999.6ms → 1 分） |
| `web/src/views/registry.test.ts` | `views/registry.tsx` | **7** | `VIEW_KEYS` 45 项唯一且符合小写连字符命名；`VIEWS` 与 `VIEW_KEYS` 一一对应且均为组件函数；45 个 `<key>/index.tsx` 源文件存在；`isViewKey` 45 个正例 + 空串/未知/大小写/原型属性名反例；`viewFor` 对 45 个 key 返回 `VIEWS[key]` 同一组件，未知 key 返回 `undefined` |

补充口径：`useToast.ts` 源码并未实现队列容量上限，因此测试如实断言「不设硬上限、连续推入全部保留」，不为凑覆盖率虚构上限。`viewFor` 通过 `lazy(() => import('./<key>/index'))` 取组件，不会触发内部动态 import；测试进程内注册解析钩子补齐源码的无扩展名相对 import 约定，并用 Node 24 内置 `module.stripTypeScriptTypes` 加载无 JSX 的 `registry.tsx`（`node:test` 输出一条 `ExperimentalWarning: stripTypeScriptTypes is an experimental feature`，不影响结果）。

## 3. 实现手段（零新依赖）

- 浏览器对象全用内存 stub，且在 `await import(...)` 之前安装，保证 `theme.ts` 模块顶层的 `readStoredMode()` / `applyTheme()` 作用于 stub：内存 `localStorage`（可控读写异常）、`window.matchMedia`（可控 `prefers-light` 与监听集合、现代 / 旧版两种 media 形态）、`document.documentElement`（属性 Map + `style.colorScheme`）。
- `useToast.test.ts` 用虚拟时钟替换全局 `setTimeout` / `clearTimeout`，记录每次调度的 delay 与到期时刻，`advance(ms)` 按到期顺序触发未取消回调，完全不依赖真实等待。
- `theme.test.ts` 的「重载读回」用例用 `node:child_process.execFileSync` 启动独立 Node 子进程，先向内存 `localStorage` 预置 `kore.theme=dark` 再动态导入 `theme.ts`，验证真实模块初始化读回路径（同一 ESM 进程只有一个模块实例，单进程无法覆盖）。
- 每个测试文件首行 `/// <reference types="node" />`，不动共享 `tsconfig*.json`；测试全程不修改既有业务源码与 `format.test.ts` 已有 20 例。

## 4. VM 证据（必须项）

- **VM**：自建临时 `kore-wtm2`，Ubuntu 24.04.5 LTS（kernel `6.8.0-147-generic`），4 vCPU / 3.8 GiB，IP `192.168.122.187`；`noble.img` 的 30G qcow2 overlay + cloud-init NoCloud seed + `virt-install --import --virt-type qemu`（宿主无 `/dev/kvm`，QEMU TCG）。全程未触碰既有域 `kore-wafa1` / `tiny10-live` / `win11-live`。
- **工具链**：VM 内安装 Node `v24.24.0`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK`）、pnpm `12.26.0`、npm `11.21.3`。
- **工作树传输**：tar over ssh，排除 `.git` / `.tmp` / `data` / `bin` / `logs` / `dist-legacy` / `web/dist` / `web/node_modules` / `web/.cache` / `web/.vite` / `web/.vite-temp` / `.kore-local*` / `.verify-gocache*`；已核对 `internal/core/config` 在 VM 内存在（排除规则未误伤）；四个测试文件宿主与 VM `sha256sum` 逐字一致。

| 命令（VM 内 `~/kore`） | 退出码 | 关键输出 |
| --- | --- | --- |
| `pnpm -C web install --frozen-lockfile` | **0** | `Packages: +45`、`Lockfile is up to date`、`Done in 16.7s using pnpm v12.26.0` |
| `pnpm -C web test` | **0** | `tests 135 / suites 31 / pass 135 / fail 0 / skipped 0 / duration_ms 8852.081199` |
| `pnpm -C web run build` | **0** | `tsc -b && vite build`；`✓ built in 8.89s`；主 chunk `150.61 kB / gzip 53.79 kB` |

- **一次失败留痕**：首轮 `pnpm -C web test` exit 1（`format-more.test.ts` 一条断言把负数数值时间戳当成毫秒，而源码对 `< 1e12` 的数值一律按秒解释，实测 `1967-04-07` vs `1969-12-31`）；修正断言为真实语义后重跑 exit 0。首轮失败日志已被覆盖为最终成功日志，结论如实记录于此。
- **bundle 核对**：`dist` 下 `*.test.*` 0 个；针对新测试用例中文串的 grep 命中 0（`04-bundle-check.log`）。
- **证据文件**：`.agents/specs/0018-frontend-solidjs/evidence/ubuntu-noble/web-tests-more/`（`00-vm-env.log` / `01-pnpm-install.log` / `02-pnpm-test.log` / `03-pnpm-build.log` / `04-bundle-check.log` / `05-vm-cleanup.log`）。
- **VM 清理**：`virsh destroy` → `undefine` → 删除 overlay / seed / scratch 目录，四个退出码均 0；清理后 `virsh list --all` 仅剩原有 `kore-wafa1`（运行）、`tiny10-live`、`win11-live`（均关闭）。

## 5. 未验证项

- 真实浏览器渲染 / 组件 DOM 行为未测：本批是纯逻辑 + 内存 stub 单元测试，不是 E2E；ToastRegion 样式与主题 CSS 令牌切换需 G-28 浏览器卡覆盖。
- `registry.tsx` 各视图 `lazy(() => import(...))` 内部组件未实际加载执行：Node 原生类型剥离不支持 JSX，本卡只测注册表导出与 `viewFor` 返回的 lazy 组件函数；视图自身渲染由构建与浏览器 E2E 覆盖。
- `theme.ts` 的 `useTheme()`（依赖 Solid `onSettled` 组件生命周期）未测，已直接测其底层 `initTheme()` 与清理函数。
