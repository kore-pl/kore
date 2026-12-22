# ADR-0080 阶段1：前端构建链与门禁改动

> 状态: 已完成（文件改动已自查；构建与端到端验证待 VM 卡） · 里程碑: M5 · 归属: implementer（build-chain3）· 日期: 2026-12-20
> 任务: tree=tree-55511702ab6ffe3f · tasks=build-chain · 写域: Makefile、scripts/frontend-check.sh、web/embed.go（仅注释）、AGENTS.md（前端构建命令行）、docs/FRONTEND.md（构建链/首屏口径）、.gitignore（按需，本次未改）

## 1. 结论

主壳前端构建链已从「旧原生 JS 清单拷贝」切到「SolidJS + Vite + pnpm」，门禁脚本同步到新架构产物口径（`web/dist/index.html` + `index.js` + `index.css` 三件套，gzip -9 合计 ≤ 300 KiB）。Go 侧 `web/embed.go` 只改注释，`//go:embed` 行固定三件产物；`build` / `cross` / `cross-vet` / `vet` / `test` / `race-full` 都经 `web-dist` 前置，干净检出（无 `web/dist`）也能自动补齐。本卡只做文件改动与语法/展开自查，**未在 VM 内跑构建**。

## 2. 改动文件与理由

### 2.1 `Makefile`

- **新增 `web-build`**：`web/package.json` 缺失时 `[SKIP]`（兼容旧架构检出）；定位 pnpm，`node_modules` 缺失时先 `pnpm -C web install --frozen-lockfile`，再 `pnpm -C web run build`（`tsc -b && vite build`）；成功后写构建戳记。
- **`web-dist` 改为按需构建**：三件产物任一缺失、构建戳记缺失、或 `web/src`、`web/index.html`、`web/package.json`、`web/pnpm-lock.yaml`、`web/vite.config.ts`、`web/tsconfig*.json` 比戳记新时调用 `web-build`，否则只做几次 stat。戳记放 `web/node_modules/.kore-web-build.stamp`（已被忽略、不进 dist、不入库）。
- **依赖前置**：`build` / `cross` / `cross-vet` / `vet` / `test` / `race-full` 均依赖 `web-dist`，保证 `//go:embed` 在干净检出上不会因缺文件而 setup failed。
- **`frontend` 改为** `make web-build` + `bash scripts/frontend-check.sh`；不再 `rm -rf web/dist` 后拷贝旧文件。
- **删除 `WEB_SRC_FILES`** 旧 60+ 文件清单及其注释；旧 `web/*.js` / `web/i18n/*.js` 仍在仓库，但不再进 dist、不再被 embed。
- **保留** `clean` 的 `rm -rf bin web/dist`；`web/dist` 仍被 `.gitignore` 忽略。
- 顺带把 `race-full` 上方的注释从「只做本地文件拷贝」改为「按需跑 Vite 构建」。

### 2.2 `scripts/frontend-check.sh`

- 首屏文件集合改为三件套 `web/dist/index.html`、`index.js`、`index.css`，缺失即 FAIL。
- 保留 dist 禁止产物检查：`*.map` / `.vite` / `*.woff` / `*.woff2` / `*.ttf` / `*.otf`。
- 新增 `index.html` 引用自洽检查：提取全部 `/assets/<name>`，逐个断言 `web/dist/<name>` 存在；并单独断言入口固定为 `/assets/index.js` 与 `/assets/index.css`（embed 契约）。
- 三件套 `gzip -9` 合计 ≤ 307200 B（G-03 硬判）。
- 体积漂移 WARN 基线按新架构重定为本次三件产物实测值：`index.html 259 B`、`index.js 20687 B`、`index.css 13159 B`，合计 34105 B；注释写明来源（ADR-0080 阶段1，2026-12-20 实测）与「合法增长须同轮更新快照并写来源」。
- 旧 `web/*.js` / `web/i18n/*.js` 的 `node --check` 保留，注释标明「迁移过渡期」，旧文件删除后自然变成 0 个文件。
- 删除旧架构的 i18n 独立 3 KiB 预算段（SolidJS 单 bundle 把语言包编进 `index.js`，无独立文件可计量），并在末尾注释说明口径并入首屏总预算。

### 2.3 `web/embed.go`（仅注释）

- 删掉 71 个散文件的逐项说明与路径清单，改为三件产物说明：`dist/index.html`、`dist/index.js`（SolidJS 编译产物，含所有视图）、`dist/index.css`（全部样式）。
- 明确「产物名固定（`index.js` / `index.css`，无 hash）」，`//go:embed` 行无需随每次构建改动；补静态路由（`GET /` → index.html，`GET /assets/*` → dist/<name>）与 `base: '/assets/'` 的对应关系。
- 本次修正了残留的「JS + CSS 各一个 hash 文件」表述。

### 2.4 `AGENTS.md`

- 命令速查只改前端相关两行：新增 `make web-build` 行；`make frontend` 行改为「Vite 构建三件套 + gzip 核对首屏（G-03，ADR-0080）」；`make race-full` 行里「自动补 `web-dist`」的括注改为「Vite 构建，embed 依赖」。其余行未动。

### 2.5 `docs/FRONTEND.md`

- §7 预算表与预算自检命令改为三件套合计口径；i18n 独立预算注明是旧架构口径，SolidJS 下并入总预算。
- §8 只改「提交前本地门禁」一行：`pnpm -C web build`（含类型检查）+ `make frontend`；旧壳清单等其余段落保持原文（迁移期旧架构说明，不在本卡写域）。
- §9 构建与 embed 全节改写为 Vite 三件套链路（`pnpm -C web run build` → `web/dist` → `go:embed` → `net/http`），状态写明「ADR-0080 阶段1 进行中」，旧原生 JS 迁移期保留但不进 dist；embed 清单示例改为三件；静态路由与图表构建段落同步新口径。

### 2.6 `.gitignore`

无需改动：`web/node_modules/`、`web/dist/`、`web/.cache/` 已在忽略清单（第 12–15 行）。

## 3. pnpm 路径探测逻辑

```make
PNPM_NVM_CANDIDATE := $(HOME)/.nvm/versions/node/v24.21.0/bin/pnpm
PNPM ?= $(shell command -v pnpm 2>/dev/null || { [ -x "$(PNPM_NVM_CANDIDATE)" ] && echo "$(PNPM_NVM_CANDIDATE)"; })
```

- 顺序：**PATH 优先**（`command -v pnpm`）→ **固定候选**（本机 nvm node 24 的 bin）→ 空。
- 只用 `command -v` 与一条固定候选路径，不做通配、版本排序等额外推断。
- 两者都找不到时，`web-build` 打印 `[FAIL] 未找到 pnpm…` 并 exit 1，不静默跳过。
- 可覆盖：`make web-build PNPM=/path/to/pnpm`。
- 本机 `make -n frontend` 展开为 `/home/pt/.nvm/versions/node/v24.21.0/bin/pnpm`（当前 PATH 里 pnpm 已指向同一文件）。

## 4. 自查（本卡执行）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash -n scripts/frontend-check.sh` | 0 | 无语法错误 |
| `make -n frontend` | 0 | 先 `make web-build`，再 `bash scripts/frontend-check.sh`；`PNPM` 展开为 `/home/pt/.nvm/versions/node/v24.21.0/bin/pnpm` |
| `bash scripts/frontend-check.sh`（对已有 `web/dist`，未重新构建） | 0 | 三件套 259 + 20687 + 13159 = 34105 B ≤ 307200 B；`index.html` 引用 `/assets/index.css`、`/assets/index.js` 自洽；dist 无 map/.vite/字体；旧 JS 64 个文件语法通过 |
| `gzip -9 -c` 逐文件复测 | 0 | 与脚本基线和门禁输出一致（259 / 20687 / 13159） |
| `git status --short -- Makefile scripts/frontend-check.sh web/embed.go AGENTS.md docs/FRONTEND.md .gitignore .agents/specs/0018-frontend-solidjs` | 0 | 仅上述 5 个已跟踪文件 `M` + `.agents/specs/0018-frontend-solidjs/` 未跟踪；无写域外新改动 |

说明：`grep -rn WEB_SRC_FILES` 在 Makefile 已零命中；仅剩旧源文件注释 `web/terminal.js:183` 与冻结证据 `.agents/verify/*`（历史记录，按证据规范不改），随阶段1旧文件删除自然消失。

## 5. 未验证项（待 VM 卡）

1. 干净检出（无 `web/dist`、无 `web/node_modules`）下 `pnpm install --frozen-lockfile` + `pnpm -C web run build` 的实跑。
2. 无 dist 时 `make build` / `vet` / `test` / `race-full` / `cross-build` 经 `web-dist` 自动补齐的实跑。
3. pnpm 不在 PATH 时的固定候选回退分支（当前环境与 VM 里 pnpm 都在 PATH，该分支未触发）。
4. 重新构建后的三件套 gzip 实测（本次数值来自工作区已有的 `web/dist`，不是本卡重新构建的产物）。
5. `make check` 第 10 段（frontend）在完整门禁里的实跑。

补充：同 spec 目录已有 `evidence/ubuntu-noble/00–05` 的 VM 日志（非本卡产出）。其中 03/04 显示 `make frontend` 与「删 dist 后 `make build`」通过，05 显示 `VET_WEB_EXIT=0`、`docs-check` 失败（9 处元信息缺失于未跟踪的 spec 文件 + `docs/prototypes/README.md`，与本写域无关）。

## 6. 工作树并发说明

本卡开始时，上述文件的改动已存在于共享工作树（文件 mtime 22:38–22:41，来自前序 build-chain2）。本卡在其基础上逐项核对本卡要求，并做了两处最小修正：`PNPM` 探测改为固定候选路径；`web/embed.go` 残留的「hash 文件」表述改为「固定名文件（无 hash）」。未覆盖、未回退他人的其它改动。
