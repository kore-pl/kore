---
title: "ADR-0080 阶段1 集成构建验证：整树首次构建 tsc 红（272 条 TS 错误 / 48 文件），5 条命令仅 pnpm install 绿"
date: 2026-12-22
owner: integration-build（独立 verifier，G-09；未参与实现）
gate: G-03 / G-07 / G-09
status: REVISE（构建未通过；完整错误清单已交付）
---
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

# 0018 主壳 SolidJS 重构 · 集成构建验证（integration-build）

> Timeline：tree `tree-55511702ab6ffe3f` · tasks `verify`。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[AGENTS](../../../AGENTS.md) G-03 / G-07 / G-09，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码/文档（本报告与证据目录除外）；未 commit / push；未碰运行态；未装宿主系统包。
> 结论先行：**集成构建红**。45 个视图整树首次一起构建，`pnpm install` 通过；`pnpm -C web run build`（`tsc -b && vite build`）在类型检查阶段报 **272 条 TS 错误，分布在 48 个文件、23 个视图目录**，共享文件 0 条；`frontend-check.sh`、`go vet ./web/...`、`make build` 因 `web/dist` 未生成而级联失败。错误最集中在 5 个文件（209 条 / 77%），根因见 §5。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（**不是** `git archive`，含未提交改动） |
| 快照时间 | `2026-12-22T23:09:23+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot.tar.gz`（234,085,438 字节 ≈ 224 MiB），VM 内 `sha256sum` 与宿主逐字一致 |
| sha256 | `1d36a66bf6b7a16207c6a42d7b9c52f66d4f53d57f545d657fb5b8fa458dce39` |
| 排除 | 任务指定：`.git`、`node_modules`、`.verify-gocache*`、`web/dist`；另按 G-29 / 可读性排除运行态与本轮 scratch：`.verify-int1`、`.tmp`、`data`、`logs`、`run`、`bin`、`.kore-local*` |
| 传输 | `cat | ssh` → VM `~/_scratch/kore-snapshot.tar.gz`，`TRANSFER_EXIT=0`；VM 内 sha256 相同；`tar -xzf` 到 `~/kore`，`EXTRACT_EXIT=0` |

> 快照是共享工作树的瞬时状态；23:09:23 之后其它并行 agent 的改动不在本次结论内。

## 2. VM 与工具链

| 项 | 值 |
| --- | --- |
| VM | `kore-int1`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.72` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay（`qemu-img create -F qcow2 -b`）；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，exit 0 |
| Node | `v24.21.0`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK`，解压到 `/usr/local`） |
| pnpm | `12.26.0`（GitHub release 官方 standalone tarball `pnpm-linux-x64.tar.gz` → `/usr/local/bin/pnpm`，`PNPM_TARBALL_EXIT=0`） |
| Go | `go1.26.8 linux/amd64`（go.dev 官方 tarball，sha256 `d0f743b3…` 校验 `OK`） |
| 其它 | make 4.3 · gcc 13.3.0 · git 2.43.0 · xz 5.4.5（VM 内 apt） |
| 资源 | 4 vCPU / 3915 MiB 内存 / `/dev/sda1` 29G（构建后 3.4G 已用） |

## 3. 逐命令结果（VM 内，工作目录 `/home/kore/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | `Done in 8.6s using pnpm v12.26.0`；lockfile 未变；有 `Packages awaiting approval` 提示（非失败） | `05-pnpm-install.log` |
| 2 | `pnpm -C web run build`（`tsc -b && vite build`） | **1** | **272 条 TS 错误 / 48 文件**；`[ELIFECYCLE] Command failed with exit code 1`；`vite build` 未执行，`web/dist` 未生成 | `06-pnpm-build.log` |
| 3 | `bash scripts/frontend-check.sh` | **1** | `[FAIL] 产物目录不存在: web/dist（先跑 make web-build / make frontend）` | `07-frontend-check.log` |
| 4 | `go vet ./web/...` | **1** | `web/embed.go:34:42: pattern dist/index.css: no matching files found` | `08-go-vet-web.log` |
| 5 | `make build` | **2** | `[RUN ] pnpm -C web run build（tsc -b && vite build）` → 同一批 272 条错误 → `make: *** [Makefile:110: web-dist] Error 2` | `09-make-build.log` |

级联关系：第 2 条 `tsc -b` 失败后 `vite build` 不执行 → `web/dist` 不存在 → 第 3 条首先断言 dist 存在、第 4 条 `//go:embed dist/*` 匹配不到文件、第 5 条卡在 `web-dist`。**因此第 3–5 条的红不是独立缺陷**；Go 侧代码与产物体积本轮均未真正验证（见 §6）。

## 4. 错误分组统计

### 4.1 按错误码（合计 272）

| 错误码 | 条数 | 含义 |
| --- | ---: | --- |
| TS7006 | 110 | 参数隐式 `any` |
| TS2554 | 86 | 实参个数不匹配（`Expected 1 arguments, but got 2.`） |
| TS2322 | 28 | 类型不可赋值（多为 ARIA 属性传了 boolean） |
| TS2304 | 11 | 找不到名字（`formatSize` ×10、`setFinished` ×1） |
| TS2305 | 7 | 模块无导出成员（`RuntimeTab`） |
| TS2769 | 5 | 无匹配重载 |
| TS2345 | 5 | 实参类型不匹配 |
| TS2551 | 4 | 属性不存在（`DeployRecord.steps`，建议 `sites`） |
| TS2307 | 3 | 找不到模块 `solid-js/store` |
| TS2531 | 3 | 对象可能为 `null` |
| TS2339 | 3 | 属性不存在 |
| TS2745 | 2 | JSX children 类型 `never` |
| TS17001 | 2 | 同一 JSX 元素重复属性 |
| TS2367 | 2 | 比较无重叠类型 |
| TS2532 | 1 | 对象可能为 `undefined` |

### 4.2 按「共享文件 / views 目录」

- **共享文件（`Shell.tsx` / `App.tsx` / `registry.tsx` / `components/**` / `i18n/**` / `api/client.ts` / `store/**` / `styles/**`）：0 条。**
- `web/src/views/**`：**272 条**，分布在 **23 个视图目录、48 个文件**。

| 目录 | 条数 | 文件数 |
| --- | ---: | ---: |
| src/views/redis | 86 | 1 |
| src/views/db-tables | 53 | 2 |
| src/views/db | 49 | 9 |
| src/views/slowquery | 23 | 1 |
| src/views/files | 11 | 2 |
| src/views/runtimes | 8 | 8 |
| src/views/integrity | 5 | 2 |
| src/views/ssl | 4 | 1 |
| src/views/alert-rules | 3 | 1 |
| src/views/container | 3 | 2 |
| src/views/discover | 3 | 1 |
| src/views/log-alerts | 3 | 1 |
| src/views/sites | 3 | 2 |
| src/views/store | 3 | 2 |
| src/views/appdeploy | 2 | 2 |
| src/views/batch | 2 | 2 |
| src/views/fault-drill | 2 | 1 |
| src/views/logs | 2 | 2 |
| src/views/monitor | 2 | 2 |
| src/views/terminal | 2 | 1 |
| src/views/disk-analysis | 1 | 1 |
| src/views/migrate | 1 | 1 |
| src/views/process | 1 | 1 |

### 4.3 按文件（错误数前 20；全部 48 个文件的行号 / 错误码 / 消息 / 涉及符号见 `10-tsc-errors-by-file.md`）

| 文件 | 条数 | 主要错误码 |
| --- | ---: | --- |
| `src/views/redis/useRedis.ts` | 86 | TS2554 ×86 |
| `src/views/db-tables/useTables.ts` | 51 | TS7006 ×50、TS2307 ×1 |
| `src/views/db/useDb.ts` | 39 | TS7006 ×38、TS2307 ×1 |
| `src/views/slowquery/useSlowQuery.ts` | 23 | TS7006 ×22、TS2307 ×1 |
| `src/views/files/useFiles.ts` | 10 | TS2304 ×10 |
| `src/views/integrity/OverviewPanel.tsx` | 4 | TS2322 等 |
| `src/views/ssl/DeployPanel.tsx` | 4 | TS2551 ×4 |
| `src/views/alert-rules/index.tsx` | 3 | TS2745、TS2769 |
| `src/views/discover/CatalogPanel.tsx` | 3 | TS2531 等 |
| `src/views/log-alerts/index.tsx` | 3 | TS2322 等 |
| `src/views/container/EngineTab.tsx` | 2 | TS2345 ×2 |
| `src/views/db-tables/index.tsx` | 2 | TS2322 ×2 |
| `src/views/db/AutoBanner.tsx` | 2 | TS2345 等 |
| `src/views/db/index.tsx` | 2 | TS2322 等 |
| `src/views/fault-drill/index.tsx` | 2 | TS2322 ×2 |
| `src/views/sites/index.tsx` | 2 | TS2322 等 |
| `src/views/store/index.tsx` | 2 | TS2322 等 |
| `src/views/terminal/index.tsx` | 2 | TS2322 等 |
| `src/views/appdeploy/ProgressBar.tsx` | 1 | TS2322（`aria-busy`） |
| `src/views/appdeploy/TemplatesPanel.tsx` | 1 | TS2322（`aria-pressed`） |

## 5. Top 20 高频错误模式

| # | 模式 | 条数 | 典型位置 |
| ---: | --- | ---: | --- |
| 1 | TS7006 参数 `s` 隐式 any | 97 | `db-tables/useTables.ts:205` |
| 2 | TS2554 `Expected 1 arguments, but got 2.` | 86 | `redis/useRedis.ts:394` |
| 3 | TS2322 属性 `aria-pressed` 类型不兼容 | 13 | `appdeploy/TemplatesPanel.tsx:55` |
| 4 | TS2304 `Cannot find name 'formatSize'` | 10 | `files/useFiles.ts:469` |
| 5 | TS2305 `"./types"` 无导出成员 `RuntimeTab` | 7 | `runtimes/controller.ts:16` |
| 6 | TS2769 `No overload matches this call` | 5 | `alert-rules/index.tsx:229` |
| 7 | TS2322 属性 `aria-expanded` 类型不兼容 | 5 | `db/ExecPanel.tsx:157` |
| 8 | TS2322 属性 `aria-busy` 类型不兼容 | 4 | `appdeploy/ProgressBar.tsx:8` |
| 9 | TS2551 `DeployRecord` 无 `steps`（建议 `sites`） | 4 | `ssl/DeployPanel.tsx:49` |
| 10 | TS2307 `Cannot find module 'solid-js/store'` | 3 | `db-tables/useTables.ts:4` |
| 11 | TS7006 参数 `item` 隐式 any | 3 | `db-tables/useTables.ts:547` |
| 12 | TS2531 `Object is possibly 'null'` | 3 | `discover/CatalogPanel.tsx:222` |
| 13 | TS2745 JSX children 需要多个子节点 | 2 | `alert-rules/index.tsx:229` |
| 14 | TS2345 `string \| boolean` 不能赋给 `string` | 2 | `container/EngineTab.tsx:147` |
| 15 | TS7006 参数 `filter` 隐式 any | 2 | `db-tables/useTables.ts:471` |
| 16 | TS7006 参数 `i` 隐式 any | 2 | `db-tables/useTables.ts:547` |
| 17 | TS2345 `string \| undefined` 不能赋给 `string` | 2 | `db/AutoBanner.tsx:104` |
| 18 | TS17001 JSX 元素重复同名属性 | 2 | `disk-analysis/DiskRing.tsx:99` |
| 19 | TS2322 属性 `string \| undefined` 类型不兼容 | 2 | `fault-drill/index.tsx:106` |
| 20 | TS2367 比较两侧类型无重叠（`2 \| 3 \| 4` vs `1`） | 2 | `monitor/history.tsx:455` |

### 5.1 根因提示（静态核对，**未改代码**）

1. **110 条 TS7006 全部集中在 3 个文件**（`useTables.ts` 50 / `useDb.ts` 38 / `useSlowQuery.ts` 22）。这 3 个文件都 `import { createStore } from 'solid-js/store'`，而 `solid-js@2.0.5` 的 `exports` 没有 `./store` 子路径（同文件报 TS2307）→ `createStore` 解析失败为 any → `setS((s) => …)` 的 `s` 失去上下文类型。三者合计恰好 110 条。
2. **86 条 TS2554 全部在 `useRedis.ts`**：该文件从 `'solid-js'` 正确导入 `createStore`，但沿用了旧式路径 setter 写法 `setState('plugin', 'checking')`。Solid 2.0 的 `StoreSetter<T>` 是单参 `(fn: (state: T) => T | void) => void`（`@solidjs/signals@2.0.5` `store/types.d.ts:24`），不接受「路径 + 值」两个实参。
3. **ARIA 布尔属性（23 条 TS2322）**：`aria-pressed` 13、`aria-expanded` 5、`aria-busy` 4、`aria-selected` 1。`@solidjs/web` 的 DOM 属性类型是 `EnumeratedPseudoBoolean | RemoveAttribute`（字符串 `'true'/'false'` 或移除），不接受 boolean。
4. **`formatSize`（10 条）与 `setFinished`（1 条）**：`useFiles.ts` / `files/Dialogs.tsx` 引用了未定义或未导入的符号。
5. **`RuntimeTab`（7 条）**：`runtimes` 视图的 `./types` 未导出 `RuntimeTab`，8 个文件各报 1 条。
6. 其余为单点问题：`DeployRecord.steps` 字段名（4）、`Object is possibly null`（3）、JSX 重复属性（2）、比较类型无重叠（2）、`Uint8Array` 不能作 `BlobPart` 等。

## 6. 未验证项

- **`vite build` / 打包产物 / 首屏体积**：未验证。`tsc -b` 先失败，`vite build` 未执行；`frontend-check.sh` 只报了「dist 不存在」，**没有真正计量 gzip 体积**（G-03 红线本轮未判定）。
- **Go 侧**：`go vet ./web/...` 只失败在 embed 缺文件；其它 Go 包的 vet 未在本轮范围内；`make build` 没走到 `go build`，`bin/kored` 未产出。
- **修复后是否全绿**：未验证。本次一次性输出了当前全部 272 条，但错误之间可能互相掩盖，修掉一批后可能暴露新错误，必须重跑 `pnpm -C web run build` 直到全绿。
- **运行期 HTTP / 登录 E2E、G-28 截图、G-33 可用性**：不在本卡范围；且构建未全绿，未起隔离实例。
- **快照之后的工作树改动**：不在本次结论内（快照时间见 §1）。

## 7. 证据索引

`evidence/ubuntu-noble/integration-build/`：

- `00-snapshot.txt`（快照时间 / sha256 / 大小 / 排除项）、`00-vm-create.log`、`01-vm-info.log`、`01-vm-ssh.log`
- `02-transfer.log`（快照传输 + VM 内 sha 对照 + 解压）
- `03-vm-apt.log`（make/gcc/git/curl/xz）、`04-node-pnpm-go.log`（Node / pnpm / Go 官方 tarball 校验）
- `05-pnpm-install.log`、`06-pnpm-build.log`（272 条错误原文）、`07-frontend-check.log`、`08-go-vet-web.log`、`09-make-build.log`
- `10-tsc-errors-by-file.md`（逐文件完整清单：行号 / 错误码 / 消息 / 详情 / 源码行 / 涉及符号）
- `11-error-stats.md`（按错误码、按目录、Top 20 模式）
- `12-vm-cleanup.log`（`virsh destroy` exit 0、`undefine --remove-all-storage` exit 0，`hda`/`hdb` 卷已删除；`/mnt/data/vm/kore-evidence` 仅剩 `noble.img`；宿主 scratch 已删除）
