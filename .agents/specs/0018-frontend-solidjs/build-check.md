---
title: "ADR-0080 阶段1 构建链独立验证：pnpm build 红（4 条 TS 错误全在 Shell.tsx），其余三条命令只在有 dist 时可绿"
date: 2026-12-22
owner: build-check（独立 verifier，G-09；未参与实现）
gate: G-03 / G-07 / G-09
status: PASS（复验 2026-12-22T20:13 四条命令全绿；首轮 REVISE 的分析保留在 §1–§6，见 §7 复验）
---
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

# 0018 主壳 SolidJS 重构 · 构建链独立验证（build-check）

> Timeline：tree `tree-55511702ab6ffe3f` · tasks `core-shell`。只验证，未改任何代码/文档（本报告与证据目录除外）。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](../conventions.md)、[AGENTS](../../../AGENTS.md) G-03 / G-07 / G-09。
> 结论先行：**构建链未全绿**。`pnpm install` 通过；`pnpm -C web run build`（`tsc -b && vite build`）在类型检查阶段失败，4 条错误全部位于 `web/src/Shell.tsx`；`frontend-check.sh` 与 `go vet ./web/...` 因 `web/dist` 未生成而级联失败。用 `vite build` 单独产出 dist 后，这两条门禁均通过（首屏 81,888 B ≤ 307,200 B，仅体积漂移 WARN）。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（**不是** `git archive`，含未提交改动） |
| 快照时间 | `2026-12-22T20:01:50+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot-20261222T200150.tar.gz`（223 MiB），VM 内 sha256 与宿主一致 |
| sha256 | `5c1923a5934a5b95fde7cd0ede5926b65020830951e33fba82aeab628f53f28d` |
| 排除 | 任务指定：`.git`、`node_modules`、`.verify-gocache*`、`web/dist`；另按 G-29 排除运行态/不可读目录：`.tmp`、`data`、`logs`、`run`、`bin`、`.kore-local*` |
| 传输 | `cat | ssh` → VM `~/_scratch/kore-snapshot.tar.gz`，`TRANSFER_EXIT=0`；VM 内 `sha256sum` 逐字相同 |
| VM | `kore-fe-bc1`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，`19G` 根分区，`192.168.122.27`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay，`virt-install --import`（`VIRT_EXIT=0`） |
| 工具链 | Node `v24.21.0`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK`，解压到 `/usr/local`）· pnpm `12.26.0`（`npm install -g`）· Go `1.26.8`（官方 tarball）· make 4.3 · gcc 13.3.0 · git 2.43.0 |

> 说明：快照是共享工作树的瞬时状态；其它并行 agent 在快照之后的改动不在本次结论内。

## 2. 逐命令结果（按任务顺序）

| # | 命令（VM 内，工作目录 `/home/kore/kore`） | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变；`Done in 43.1s using pnpm v12.26.0` | `evidence/ubuntu-noble/build-check/05-extract-and-pnpm-install.log` |
| 2 | `pnpm -C web run build`（`tsc -b && vite build`） | **1** | 4 条 TS 错误，全部 `web/src/Shell.tsx`；`[ELIFECYCLE] Command failed with exit code 1`；`web/dist` 未生成 | `06-pnpm-build.log` |
| 3 | `bash scripts/frontend-check.sh` | **1** | `[FAIL] 产物目录不存在: web/dist（先跑 make web-build / make frontend）` | `07-frontend-check.log` |
| 4 | `go vet ./web/...` | **1** | `web/embed.go:34:42: pattern dist/index.css: no matching files found` | `08-go-vet-web.log` |

第 1 条通过（`PNPM_INSTALL_EXIT=0`）。第 3、4 条是第 2 条的级联：`tsc -b` 失败后 `vite build` 没有执行，`web/dist` 不存在；`frontend-check.sh` 首先断言 dist 存在，`embed.go` 的 `//go:embed dist/*` 也匹配不到文件。

### 2.1 第 2 条错误原文（`tsc -b`，`06-pnpm-build.log`；长行按原文截断处标 `…`）

```text
src/Shell.tsx(10,15): error TS2305: Module '"solid-js"' has no exported member 'JSX'.
src/Shell.tsx(527,18): error TS2322: Type '{ id: string; class: (string | { 'is-active': boolean; })[]; role: "option"; "aria-selected": boolean; onMouseEnter: () => number; onClick: () => void; children: Element[]; }' is not assignable to type 'LiHTMLAttributes<HTMLLIElement> & Properties<HTMLLIElement>'.
  Type '{ id: string; class: (string | { 'is-active': boolean; })[]; role: "option"; "aria-selected": boolean; onMouseEnter: () => number; onClick: () => void; children: Element[]; }' is not assignable to type 'LiHTMLAttributes<HTMLLIElement>'.
    Types of property '"aria-selected"' are incompatible.
      Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
src/Shell.tsx(764,12): error TS2322: Type '{ ref: (el: HTMLButtonElement) => HTMLButtonElement; type: "button"; class: string; "aria-label": string; "aria-expanded": boolean; "aria-controls": string; onClick: () => boolean; children: Element; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  Type '{ ref: (el: HTMLButtonElement) => HTMLButtonElement; type: "button"; class: string; "aria-label": string; "aria-expanded": boolean; "aria-controls": string; onClick: () => boolean; children: Element; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
    Types of property '"aria-expanded"' are incompatible.
      Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
src/Shell.tsx(779,14): error TS2322: Type '{ type: "button"; class: string; "aria-label": string; title: string; "aria-haspopup": "dialog"; "aria-expanded": boolean; onClick: () => true; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement> & Properties<HTMLButtonElement>'.
  Type '{ type: "button"; class: string; "aria-label": string; title: string; "aria-haspopup": "dialog"; "aria-expanded": boolean; onClick: () => true; children: Element[]; }' is not assignable to type 'ButtonHTMLAttributes<HTMLButtonElement>'.
    Types of property '"aria-expanded"' are incompatible.
      Type 'boolean' is not assignable to type 'EnumeratedPseudoBoolean | RemoveAttribute'.
```

> 行号口径：错误里的 `764/779` 是 `tsc` 对 `Shell.tsx` 的行号，对应源码中 hamburger 按钮与搜索按钮（`sed -n '758,785p'` 可见）。

### 2.2 隔离复跑（额外一轮，用于把根因和级联分开；不属于任务四条命令）

在同一个快照上跳过 `tsc`，只跑 `pnpm -C web exec vite build` 生成 dist，再原样复跑第 3、4 条：

| 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- |
| `pnpm -C web exec vite build` | **0** | `✓ 128 modules transformed`、`✓ built in 410ms`；`index.js 194.89 kB / gzip 65.32 kB`、`index.css 121.66 kB / gzip 17.13 kB` + 46 个懒加载小 chunk | `09-isolation-vite-build.log` |
| `bash scripts/frontend-check.sh` | **0** | `[OK] 首屏体积达标：81888 字节 ≤ 307200 字节`；`[WARN] 首屏体积漂移：81888 > 基线+5%（35810）`（index.js +43,941 B、index.css +3,842 B） | `10-isolation-frontend-check.log` |
| `go vet ./web/...` | **0** | 无输出 | `11-isolation-go-vet-web.log` |

结论：**Go 侧与首屏预算门禁本身没有独立缺陷**；唯一的红点是 `tsc -b` 的类型错误。体积漂移 WARN 不是 G-03 红线（红线只判 300 KiB），但 index.js 相对脚本内基线增长 78%，按脚本提示应由 owner 判断是「首屏必需功能 → 更新 BASE_FILES 快照并写来源」还是「本该懒加载 → 拆 chunk」。

## 3. 根因（静态核对，4 条全部在 `web/src/Shell.tsx`）

| # | 位置 | 错误 | 根因 |
| --- | --- | --- | --- |
| 1 | `Shell.tsx:10` | TS2305 `'solid-js'` 无导出成员 `JSX` | SolidJS 2.0 的 JSX 类型由 `@solidjs/web` 提供（`tsconfig.app.json` 的 `jsxImportSource` 也是 `@solidjs/web`）。全仓 `web/src` 其它 8 个组件（Modal / Drawer / Tabs / Table / Field / FormRow / ConfirmDialog / EmptyState）都写 `import type { JSX } from '@solidjs/web'`，只有 Shell.tsx 仍从 `solid-js` 导入。 |
| 2 | `Shell.tsx:531` | TS2322 `aria-selected` | 传了 boolean（`active() === index()`）。`@solidjs/web` 的 DOM 属性类型是 `EnumeratedPseudoBoolean \| RemoveAttribute`（字符串 `'true'` / `'false'` 或移除）。同文件 746 行的 `aria-current` 已用字符串写法，`Tabs.tsx:82` 与 `Login.tsx:220/343` 也都是字符串。 |
| 3 | `Shell.tsx:769` | TS2322 `aria-expanded` | 同上：`drawerOpen()` 返回 boolean。 |
| 4 | `Shell.tsx:785` | TS2322 `aria-expanded` | 同上：`searchOpen()` 返回 boolean。 |

## 4. 修复建议（按文件，未改代码）

`web/src/Shell.tsx`：

1. 第 10 行：`import type { JSX } from 'solid-js'` → `import type { JSX } from '@solidjs/web'`。
2. 第 531 行：`aria-selected={active() === index()}` → `aria-selected={active() === index() ? 'true' : 'false'}`（若希望非选中项不输出属性，可写 `? 'true' : undefined`；`role="option"` 语义上显式 `'false'` 也可）。
3. 第 769 行：`aria-expanded={drawerOpen()}` → `aria-expanded={drawerOpen() ? 'true' : 'false'}`。
4. 第 785 行：`aria-expanded={searchOpen()}` → `aria-expanded={searchOpen() ? 'true' : 'false'}`。

修完必须重跑 `pnpm -C web run build`：`tsc -b` 失败时会停在这 4 条，**修掉后是否还有其它错误本次无法验证**（未改代码，无法继续推进类型检查）。

## 5. 未验证项

- **修复后构建是否全绿**：未验证（只验证，不改代码）。当前只能确认失败点集中在 `Shell.tsx` 的 4 条。
- **完整 `make check` / `make frontend`**：未跑。`make frontend` 第一步就是 `pnpm -C web run build`，会被同一错误阻断；`make check` 远超出本卡范围。
- **docs-check**：不在本卡四条命令内，未跑（同批其它证据里有历史 FAIL，与本卡无关）。
- **浏览器端运行/E2E、G-28 截图**：不在本卡范围。
- **pnpm install 的 supply-chain 提示**：`Packages awaiting approval: @solidjs/web, solid-js` 只是 pnpm 的提示信息，退出码 0，不构成失败；未做 `pnpm approve`。

## 6. 证据索引

`evidence/ubuntu-noble/build-check/`：

- `00-snapshot.txt`（快照时间 / sha / 排除项 / 工具链）、`00-virt-install.log`、`00-vm-state.log`
- `01-vm-ssh.log`（OS / 用户 / sudo）、`02-transfer.log`（快照传输 + sha 对照）
- `03-vm-apt.log`（make/gcc/git）、`04-node-pnpm.log`（Node 官方 tarball 校验 + pnpm）
- `05-extract-and-pnpm-install.log`、`06-pnpm-build.log`（失败原文）、`07-frontend-check.log`、`08-go-vet-web.log`
- 隔离轮：`09-isolation-vite-build.log`、`10-isolation-frontend-check.log`、`11-isolation-go-vet-web.log`
- `12-vm-cleanup.log`（`virsh destroy` exit 0、`undefine --remove-all-storage` exit 0，卷已删除；`/mnt/data/vm/kore-evidence` 仅剩 `noble.img`）

## 7. 复验（Shell.tsx 4 条 TS 错误修复后）

> 触发：lead 单文件小改 `web/src/Shell.tsx`（:10 改从 `@solidjs/web` 导入 `JSX`；:531 `aria-selected`、:769/:785 `aria-expanded` 改为字符串 `'true'/'false'`）。
> 流程与首轮相同：新快照 → 新建临时 VM → 装工具链 → 四条命令原样复跑 → 清理。**未改任何代码。**

### 7.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-22T20:10:33+08:00`（Asia/Shanghai），工作树含并行在途改动 |
| sha256 | `b61b1a64e6277100ef8c9a2ab581bc1d656ce951ae1304c25a781840fa375c48`（VM 内校验一致） |
| 排除 | 同首轮：`.git`、`node_modules`、`.verify-gocache*`、`web/dist` + 运行态 `.tmp`/`data`/`logs`/`run`/`bin`/`.kore-local*` |
| VM | `kore-fe-bc2`，Ubuntu 24.04.5 LTS，`192.168.122.240`，4 vCPU / 4 GiB；`virt-install --import` `VIRT_EXIT=0` |
| 工具链 | Node `v24.21.0` 官方 tarball（`SHASUMS256` 校验 `OK`）· pnpm `12.26.0` · Go `1.26.8` · make 4.3 · gcc 13.3.0 · git 2.43.0 |

> 环境插曲（非项目缺陷）：本轮 VM 首次联网下载 Node/Go 时 `curl: (6) Could not resolve host`；诊断显示解析只返回 AAAA 记录、随后对 nodejs.org 的请求返回 HTTP 200，故改用 `curl --retry 5 --retry-all-errors` 重试成功（见 `16-toolchain-reverify.log`、`16b-network-diagnose.log`、`16c-toolchain-retry.log`）。首轮同流程无此问题，判定为瞬时 DNS 抖动。

### 7.2 四条命令（VM 内 `/home/kore/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变，`Done in 23.1s using pnpm v12.26.0` | `17-extract-pnpm-install-reverify.log` |
| 2 | `pnpm -C web run build` | **0** | `tsc -b` 无错误；`vite v8.4.4` `✓ 128 modules transformed`、`✓ built in 161ms`；`index.js 194.93 kB / gzip 65.32 kB`、`index.css 121.66 kB / gzip 17.13 kB`；`web/dist` 已生成 | `18-pnpm-build-reverify.log` |
| 3 | `bash scripts/frontend-check.sh` | **0** | `[OK] 首屏体积达标：81888 字节 ≤ 307200 字节`；`[WARN] 首屏体积漂移：81888 > 基线+5%（35810）` | `19-frontend-check-reverify.log` |
| 4 | `go vet ./web/...` | **0** | 无输出 | `20-go-vet-web-reverify.log` |

### 7.3 结论

- **首轮唯一红点已消除**：`Shell.tsx` 的 4 条 TS 错误不再出现，`tsc -b` 通过；`frontend-check.sh` 与 `go vet ./web/...` 也不再因缺 dist 级联失败。四条命令全部 exit 0，**无新增错误**，无需按文件归类的新错误清单。
- 遗留的非阻断项与首轮相同：首屏体积相对脚本内基线增长 78%（index.js +43,941 B / index.css +3,842 B），只是 WARN 不是 G-03 红线；按脚本提示由 owner 决定「更新 BASE_FILES 快照并写来源」或「把本该懒加载的内容拆 chunk」。
- 清理：`virsh destroy` exit 0、`virsh undefine --remove-all-storage` exit 0（`hda`/`hdb` 卷已删除）；`/mnt/data/vm/kore-evidence` 仅剩 `noble.img`；宿主临时目录已删除（`21-vm-cleanup-reverify.log`）。
