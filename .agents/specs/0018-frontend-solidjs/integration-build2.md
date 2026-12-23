> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> title: ADR-0080 阶段1 集成构建验证（第二轮）：tsc 272→0 全绿，Vite 卡在 integrity.css 缺失（1 条），5 条命令仅 install 绿
> date: 2026-12-22 · owner: integration-build2（独立 verifier，G-09；未参与实现） · gate: G-03 / G-07 / G-09
> status: REVISE（首轮）→ 复验 PASS（§8）→ 复验 2 PASS（§9）→ 全量门禁未全绿（§10）→ 删除后复验（§11）→ 面板改动后全量门禁仍未全绿（§12）→ 收尾后全量门禁：5 段全为 Go proxy 不可达（§13；3 段离线复跑 PASS）

# 0018 主壳 SolidJS 重构 · 集成构建验证（integration-build2）

> Timeline：tree `tree-55511702ab6ffe3f` · tasks `verify`。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[AGENTS](../../../AGENTS.md) G-03 / G-07 / G-09，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码/文档（本报告与证据目录除外）；未 commit / push；未碰运行态；未装宿主系统包。
> 结论先行：**类型检查全绿（0 条 TS 错误，上轮 272 条清零），但打包仍红**。`vite build` 在 `src/views/integrity/index.tsx:41` 报 `[UNRESOLVED_IMPORT] Could not resolve './integrity.css'`（该文件在快照中不存在）。`frontend-check.sh`、`go vet ./web/...`、`make build` 因 `web/dist` 未生成而级联失败。上轮点名的 integrity/ssl 9 条 TS 错误在本快照中**不复现**。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（**不是** `git archive`，含未提交改动；HEAD `5c8e3ae`） |
| 快照时间 | `2026-12-22T23:44:47+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot.tar.gz`（234,133,430 字节），VM 内 `sha256sum` 与宿主逐字一致 |
| sha256 | `f0d5e9e3f1d7d53c36e82e978a8785f2140d4f35969739d7dec6ec165e9b30a2` |
| 排除 | 任务指定：`.git`、`web/node_modules`、`.verify-gocache*`、`web/dist`；另按 G-29 / 可读性排除根级运行态与本轮 scratch：`.verify-int2`、`.tmp`、`data`、`logs`、`run`、`bin`、`.kore-local*` |
| 传输 | `cat \| ssh` → VM `~/_scratch/kore-snapshot.tar.gz`，`TRANSFER_EXIT=0`；VM 内 sha256 相同；`tar -xzf` 到 `~/kore`，`EXTRACT_EXIT=0` |

> 快照是共享工作树的瞬时状态；23:44:47 之后其它并行 agent 的改动不在本次结论内。
> 过程说明：第一次打包（23:40）用了未锚定的 `--exclude=logs`，误排除了 `web/src/views/logs/`，该次快照作废重打；本节与证据均为 23:44:47 的最终快照（见 `00-snapshot.txt`）。

## 2. VM 与工具链

| 项 | 值 |
| --- | --- |
| VM | `kore-int2`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.69` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，exit 0 |
| Node | `v24.21.0`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK`，解压到 `/usr/local`） |
| pnpm | `12.26.0`（GitHub release standalone tarball `pnpm-linux-x64.tar.gz` → `/usr/local/bin/pnpm`） |
| Go | `go1.26.8 linux/amd64`（go.dev 官方 tarball，sha256 `d0f743b3…` 校验 `OK`） |
| 其它 | make 4.3 · gcc 13.3.0 · git 2.43.0 · xz（Ubuntu 自带，解压 Node .tar.xz） |

> 下载坑（已排除）：go.dev / GitHub release 都返回 302，首轮 curl 未带 `-L`，落盘的是重定向页（go）或空文件（pnpm）；带 `-L` 重跑后 sha 校验通过（`02-node-pnpm-go.log` 首轮、`03-node-pnpm-go-retry.log` 重跑）。

## 3. 逐命令结果（VM 内，工作目录 `/home/kore/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | `Done in 7ms using pnpm v12.26.0`；45 包，lockfile 未变；`Packages awaiting approval` 为非失败提示 | `05-pnpm-install.log` |
| 2 | `pnpm -C web run build`（`tsc -b && vite build`） | **1** | `tsc -b` **exit 0（0 条 TS 错误）**；`vite build`：`505 modules transformed` 后 `[UNRESOLVED_IMPORT] Could not resolve './integrity.css'`；`web/dist` 未生成 | `06-pnpm-build.log`、`05b-tsc.log` |
| 3 | `bash scripts/frontend-check.sh` | **1** | `[FAIL] 产物目录不存在: web/dist（先跑 make web-build / make frontend）` | `07-frontend-check.log` |
| 4 | `go vet ./web/...` | **1** | `web/embed.go:34:42: pattern dist/index.css: no matching files found` | `08-go-vet-web.log` |
| 5 | `make build` | **2** | `make[1]: *** [Makefile:96: web-build] Error 1` → `make: *** [Makefile:110: web-dist] Error 2`（同一 Vite 错误） | `09-make-build.log` |

级联关系：第 2 条 `vite build` 失败 → `web/dist` 不存在 → 第 3 条首先断言 dist 存在、第 4 条 `//go:embed dist/*` 匹配不到文件、第 5 条卡在 `web-dist`。**第 3–5 条的红不是独立缺陷**；Go 侧代码与产物体积本轮仍未真正验证。

## 4. 剩余错误（按文件归类）

完整原文见 `10-remaining-errors.md`。

### 4.1 类型检查：0 条

- `pnpm -C web exec tsc -b` → `TSC_EXIT=0`（`05b-tsc.log`）。
- 上轮 272 条 TS 错误（48 文件）**全部清零**。
- **integrity/ssl 的 9 条 TS 错误在本快照中不复现**（另一张并行卡的修复已落在快照里）。未发现新的 TS 错误。
- 共享文件（`Shell.tsx` / `App.tsx` / `registry.tsx` / `components/**` / `i18n/**` / `api/client.ts` / `store/**` / `styles/**`）0 条。

### 4.2 Vite 打包：1 条（新错误，TS 阶段不可见）

| 文件 | 位置 | 错误 | 归类 |
| --- | --- | --- | --- |
| `web/src/views/integrity/index.tsx` | `:41`（Vite 报转换后 `24:8`） | `[UNRESOLVED_IMPORT] Could not resolve './integrity.css'` | **新错误**，不属于已知 integrity/ssl TS 条目——`*.css` 由 `vite/client` 声明兜底，`tsc` 不检查文件是否存在，只有 Vite 解析模块时才暴露；`web/src/views/integrity/integrity.css` 在快照中不存在 |

只读静态核对（未改代码）：对 `web/src/**` 的全部相对 CSS/资源 import 做存在性扫描，**全仓仅此 1 处缺失**，因此它很可能是 Vite 阶段最后一个阻断点；但未实证。

## 5. 未验证项

- **补上 `integrity.css`（或移除该 import）后 `vite build` 是否全绿**：未验证。当前 Vite 在首个错误即停止，后续错误可能被掩盖。
- **首屏 gzip 体积 / G-03 红线**：未验证。`frontend-check.sh` 只报了「dist 不存在」，没有真正计量。
- **Go 侧 `make build` 产物 / `bin/kored`**：未验证（卡在 `web-dist`）。
- **隔离实例 HTTP 验证（步骤 5：`/`、`/assets/index.js`、`/assets/index.css`、`/-/healthz`、未登录 `/api/v1/system/info` 401）**：未执行——构建未全绿，按任务卡条件不启动。
- **快照之后的工作树改动**：不在本次结论内（快照时间见 §1）。

## 6. 结论

**REVISE。** 类型检查已从 272 条降到 0 条，修复卡的效果已被独立复现；当前唯一实锤阻断是 `web/src/views/integrity/index.tsx` 引用了不存在的 `web/src/views/integrity/integrity.css`。由 integrity 视图 owner 补齐该文件或去掉 import 后，需重跑 `pnpm -C web run build` → `frontend-check.sh` → `go vet ./web/...` → `make build`，再做步骤 5 的隔离实例 HTTP 验证。

## 7. 证据索引

`evidence/ubuntu-noble/integration-build2/`：

- `00-snapshot.txt`（快照时间 / sha256 / 大小 / 排除项）、`00-vm-create.log`
- `01-vm-info.log`、`01-vm-apt.log`
- `02-node-pnpm-go.log`（首轮下载：重定向坑）、`03-node-pnpm-go-retry.log`（Node/pnpm/Go 校验）
- `04-transfer.log`（快照传输 + VM 内 sha 对照 + 解压 + 最终快照的 install）
- `05-pnpm-install.log`、`05b-tsc.log`、`06-pnpm-build.log`、`07-frontend-check.log`、`08-go-vet-web.log`、`09-make-build.log`
- `10-remaining-errors.md`（剩余错误原文与归类）
- `11-vm-cleanup.log`（VM 清理）

## 8. 复验（integrity.css 补齐后，第二轮 VM）

> 触发：lead 通知「唯一 Vite 阻断已修复：`web/src/views/integrity/integrity.css` 已补（885 行）」。本节是对**新快照**的完整复跑，不沿用首轮结论。

### 8.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-22T23:57:54+08:00`（Asia/Shanghai），宿主工作树，HEAD `5c8e3ae` + 未提交改动 |
| 快照包 | 234,147,629 字节；sha256 `bfae3acc86c89eb0ede9a8e9e78ba89d83db607dbcd49404a4146dfb4d2ddd8d`；VM 内校验一致 |
| 排除 | 同 §1（`.git`、`web/node_modules`、`.verify-gocache*`、`web/dist` + 根级运行态 / scratch） |
| VM | `kore-int3`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.23`；同 base `noble.img` + 30G overlay、cloud-init NoCloud seed、`virt-install --import` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0（校验方式同 §2） |

### 8.2 逐命令结果（VM 内，工作目录 `/home/kore/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变 | `16-transfer2.log` |
| 2 | `pnpm -C web run build`（`tsc -b && vite build`） | **0** | `tsc -b` 0 条错误；`✓ built in 427ms`；`dist/index.js` 233.20 kB（gzip 78.41 kB） | `17-pnpm-build2.log` |
| 3 | `bash scripts/frontend-check.sh` | **0** | `[OK] 首屏体积达标：94646 字节 ≤ 307200 字节`；`[WARN] 首屏体积漂移`（index.js +56699、index.css +3842，基线 34105）；`[OK] JavaScript 语法检查通过（64 个旧文件）` | `18-frontend-check2.log` |
| 4 | `go vet ./web/...` | **0** | 无输出 | `19-go-vet-web2.log` |
| 5 | `make build` | **0** | `[OK] Vite 构建完成: web/dist/index.html web/dist/index.js web/dist/index.css`；`[OK] 构建完成: ./bin/kored` | `20-make-build2.log` |

首轮 272 条 TS 错误与随后的 `integrity.css` 缺失均不再复现。

### 8.3 隔离实例 HTTP 验证

隔离方式（未碰主实例 / 任何运行态）：`./bin/kored serve --config /tmp/kore-int3/config.yaml`；`state/run/log/index` 全部落 `/tmp/kore-int3/`；端口 `127.0.0.1:18887`；PID 5868，日志 `kore ready`（socket `/tmp/kore-int3/run/kore.sock`，state.db schema v1）。启动日志见 `21-isolation-instance.log`，HTTP 结果见 `22-curl-verify.log`。

| URL | HTTP | Content-Type | 判定 |
| --- | ---: | --- | --- |
| `/` | **200** | `text/html; charset=utf-8` | PASS |
| `/assets/index.js` | **200** | `application/javascript; charset=utf-8` | PASS |
| `/assets/index.css` | **200** | `text/css; charset=utf-8` | PASS |
| `/-/healthz` | **200** | `application/json; charset=utf-8` | PASS |
| `/api/v1/system/info`（未登录） | **401** | `application/json; charset=utf-8` | PASS（`{"code":"E_UNAUTHORIZED","message":"未授权","detail":""}`） |

### 8.4 补充观察（不在本卡 5 项判据内）

- `index.js` 里引用了懒加载 chunk（实测 `index23.js` 出现 2 次），Vite 也确实产出了 `web/dist/index23.js`，但 `web/embed.go` 只 embed `dist/index.html` / `index.js` / `index.css` 三个文件 → `GET /assets/index23.js` 实测 **404**（`{"code":"E_NOTFOUND","message":"静态资源不存在","detail":"dist/index23.js"}`）。
- 这意味着懒加载视图在运行期可能取不到自己的 chunk。它与 ADR-0080 §4.4「embed.go 路径列表更新是阶段 1 的最后一步」一致，属**尚未完成的收尾项**，不是本轮 5 项检查的回归；本卡只读，未改代码。

### 8.5 复验结论

**PASS（本卡判据）。** 五条命令全部 exit 0，五条 HTTP 检查全部符合预期（状态码 + Content-Type）。唯一遗留是 §8.4 的懒加载 chunk 未被 embed 的收尾项，需另行处理后再做浏览器级 E2E。VM `kore-int3` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int3` 与本地 scratch 均已删除（`23-vm-cleanup2.log`）。

## 9. 复验 2（`//go:embed all:dist` 落地后，第三轮 VM）

> 触发：lead 单文件小改 `web/embed.go`——从逐个列三件改为 `//go:embed all:dist`，并更新注释（dist 为平铺产物；HTTP 层 `handleAsset` 只暴露单段、白名单后缀文件名，不暴露目录遍历面）。本节对**新快照**完整复跑，不沿用前两轮结论。

### 9.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-23T00:03:24+08:00`（Asia/Shanghai），宿主工作树，HEAD `5c8e3ae` + 未提交改动 |
| 快照包 | 234,156,735 字节；sha256 `0426521b44c0bb6806a080005d8d05a59c44e1e387fcd1c0ace5eefbfe62e4e9`；VM 内校验一致 |
| 排除 | 同 §1（`.git`、`web/node_modules`、`.verify-gocache*`、`web/dist` + 根级运行态 / scratch） |
| VM | `kore-int4`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.46`；同 base `noble.img` + 30G overlay、cloud-init NoCloud seed、`virt-install --import` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0（校验方式同 §2） |
| 快照内 `web/embed.go` | `//go:embed all:dist`（VM 内解压后逐字核对） |

### 9.2 逐命令结果（VM 内，工作目录 `/home/kore/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变 | `29-pnpm-install3.log` |
| 2 | `pnpm -C web run build`（`tsc -b && vite build`） | **0** | `tsc -b` 0 条错误；`✓ built in 447ms`；`dist/index.js` 233.20 kB（gzip 78.41 kB） | `30-pnpm-build3.log` |
| 3 | `bash scripts/frontend-check.sh` | **0** | `[OK] 首屏体积达标：94646 字节 ≤ 307200 字节`；`[WARN] 首屏体积漂移`（index.js +56699、index.css +3842）；`[OK] JavaScript 语法检查通过（64 个旧文件）` | `31-frontend-check3.log` |
| 4 | `go vet ./web/...` | **0** | 无输出 | `32-go-vet-web3.log` |
| 5 | `make build` | **0** | `[OK] Vite 构建完成: web/dist/index.html web/dist/index.js web/dist/index.css`；`[OK] 构建完成: ./bin/kored` | `33-make-build3.log` |

### 9.3 隔离实例 HTTP 验证

隔离方式（未碰主实例 / 任何运行态）：`./bin/kored serve --config /tmp/kore-int4/config.yaml`；`state/run/log/index` 全部落 `/tmp/kore-int4/`；端口 `127.0.0.1:18888`；PID 5766，日志 `kore ready`（socket `/tmp/kore-int4/run/kore.sock`，state.db schema v1）。启动日志见 `34-isolation-instance3.log`，HTTP 结果见 `35-curl-verify3.log`。

懒加载 chunk 取 `index.js` 里实际引用的第一个 chunk（本轮为 `index12.js`，`grep -o 'index[0-9]\+\.js' web/dist/index.js | head -1`）。

| URL | HTTP | Content-Type | 判定 |
| --- | ---: | --- | --- |
| `/` | **200** | `text/html; charset=utf-8` | PASS |
| `/assets/index.js` | **200** | `application/javascript; charset=utf-8` | PASS |
| `/assets/index.css` | **200** | `text/css; charset=utf-8` | PASS |
| `/-/healthz` | **200** | `application/json; charset=utf-8` | PASS |
| `/api/v1/system/info`（未登录） | **401** | `application/json; charset=utf-8` | PASS（`E_UNAUTHORIZED`） |
| `/assets/index12.js`（index.js 实际引用的懒加载 chunk） | **200** | `application/javascript; charset=utf-8` | PASS（50,374 字节；§8.4 的 404 已消失） |
| `/assets/nope.js`（不存在） | **404** | `application/json; charset=utf-8` | PASS（`E_NOTFOUND`） |

### 9.4 复验 2 结论

**PASS。** 五条命令全部 exit 0；七项 HTTP 检查全部符合预期（状态码 + Content-Type），`//go:embed all:dist` 已让懒加载 chunk 可正常取到，且不存在的资源仍为 404。VM `kore-int4` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int4` 与本地 scratch 均已删除（`36-vm-cleanup3.log`）。

## 10. 全量门禁（make check 21 段）

> 触发：浏览器 E2E PASS 后，lead 要求对当前工作树做最终全量门禁。本节只跑门禁、只读源码，未改任何代码。

### 10.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-23T00:21:25+08:00`（Asia/Shanghai），宿主工作树，HEAD `5c8e3ae` + 未提交改动 |
| 快照包 | 541,098,953 字节；sha256 `c3cc7c61b96ed2ff4f72bcfcd8c05f9c516512272894922c548c1c18d5a5b8bc`；VM 内校验一致 |
| 排除 / 包含 | 排除 `web/node_modules`、`.verify-gocache*`、`web/dist` + 根级运行态 / scratch；**本轮包含 `.git`**（docs/oss/case/secret/wt 等门禁脚本需要 git 元数据） |
| VM | `kore-int5`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.24`；同 base `noble.img` + 30G overlay、cloud-init NoCloud seed、`virt-install --import` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 |
| 工作目录 | `/home/kore/kore`（`git rev-parse` = `5c8e3ae`；`git status --short` 174 项，含并行卡的未提交改动） |

### 10.2 总结果

`make check` **退出码 2**（`make: *** [Makefile:538: check] Error 1`），末行 `[FAIL] 门禁未通过 — 见上方明细`。完整输出见 `42-make-check.log`（420 行）。

| 段 | 门禁 | 结果 |
| ---: | --- | --- |
| 1 | docs-check | **FAIL**（3 处元信息缺失） |
| 2 | 依赖白名单 + 兼容基线 | PASS（第三方 2/3） |
| 3 | 薄壳边界 | PASS（4 pass / 0 fail） |
| 4 | repo-check | **FAIL**（源码中 5 处 `kore-plugin-` 引用） |
| 5 | canonical-check | **FAIL**（规则6 copy-consistency 因兄弟仓缺失 fail-closed） |
| 6 | log-check | PASS（WARN 级，8 pass） |
| 7 | wt-check | PASS（4 pass） |
| 8 | oss-check | PASS（8 pass） |
| 9 | case-check | PASS（1 WARN：2 个 URL owner 大写） |
| 10 | frontend 首屏体积 | PASS（94,646 B ≤ 307,200 B；体积漂移 WARN） |
| 11 | 零侵入门禁 | PASS（17 pass / 0 fail） |
| 12 | secret-check | PASS（5 WARN，均为 grep 正则片段） |
| 13 | 插件仓开源资产 | SKIP（无兄弟仓） |
| 14 | store-check | SKIP（无 `../kore-plugin-*`） |
| 15 | presets-check | SKIP（无索引文件） |
| 16 | 公钥单一真源 + market | SKIP（无 `../kore-plugins`） |
| 17 | 交叉编译五目标 | PASS（27,060ms） |
| 18 | race 门禁（boundary / 跨仓） | SKIP + N/A（本仓无 `tests/boundary`；无兄弟仓） |
| 19 | 全仓 `-race` | PASS（17 包 / 92s / 零 DATA RACE） |
| 20 | usability-check | WARN（`[FAIL] 未找到任何 ../kore-plugin-*/info.json`，WARN 级不阻断） |
| 21 | 嵌套 module `pkg/pluginapi` `-race` | PASS（2 包 / 3s / 零 DATA RACE） |

### 10.3 阻断失败逐条（门禁名 / 原文 / 涉及文件 / 归类）

**① 1/21 docs-check — FAIL**

```text
[FAIL] 元信息不合规 3 处（文件见上方明细）
       元信息缺失(里程碑): .agents/specs/0010-siteroot-d1-verification/spec.md
       元信息缺失(状态): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
       元信息缺失(里程碑): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
docs-check: 4 pass, 1 warn, 1 fail
```

- 涉及文件：上述 2 份 spec（均已被 `82263c9` 于 2026-12-12 提交，工作区无改动；0010 首 5 行只有 `> 状态:` 没有 `里程碑:`）。
- 归类：**既有问题（与本轮无关）**。不是 SolidJS 改动引入。

**② 4/21 repo-check — FAIL**

```text
[FAIL] 源码中出现 kore-plugin- 引用（内核不得 import 插件仓库）
```

- 涉及文件（5 处，均为字符串 / 注释，不是 import）：
  - `internal/core/filewrite/classsuffix_test.go:18`
  - `internal/core/httpapi/site_rewrite_inline_test.go:24`、`:31`
  - `pkg/pluginapi/nginxwafserver_test.go:15`
  - `pkg/pluginapi/nginxwafv2_test.go:15`
- 依据：这些文件最后一次提交是 2026-11-30（`c37f319`）/ 2026-12-01（`850b913`）/ 2026-12-03（`a147000`），工作区无改动；`scripts/repo-check.sh` 本轮也未改。
- 归类：**既有问题（与本轮无关）**。

**③ 5/21 canonical-check — FAIL（环境）**

```text
[FAIL] 真源解析失败：../kore-plugins/presets/ 不存在（/home/kore/kore-plugins/presets）（fail-closed，不使用硬编码兜底）
[FAIL] 真源解析失败：../kore-plugin-* 仓目录不存在或为空（/home/kore）（fail-closed，不使用硬编码兜底）
copy-consistency-check: 0 pass, 0 warn, 0 skip, 2 fail
[FAIL] 规则6 三处文案口径不一致（copy-consistency-check exit 1）
```

- 归类：**环境（兄弟仓缺失）**。VM 只检出 `kore`，脚本按设计 fail-closed；不代表文案真的不一致。宿主工作区有兄弟仓时需重跑。

### 10.4 WARN 与非阻断项

- 20/21 usability：`[FAIL] 未找到任何 ../kore-plugin-*/info.json` → 环境（兄弟仓缺失），WARN 不阻断。
- 9/21 case-check：`github.com/1Panel-dev/1Panel/...`、`github.com/Microsoft/...` 两个 URL owner 大写（既有文档）。
- 12/21 secret-check：5 处 WARN 均为 grep 正则模式片段，非明文凭据。
- 1/21 docs-check：15 份文档行数越界（WARN，不阻断）。
- 10/21 frontend：首屏 94,646 B（预算 307,200 B）达标，但相对旧基线漂移 +5%（SolidJS 重构增长，WARN）。

### 10.5 全量门禁结论

**`make check` 未全绿（exit 2），但没有任何一项失败可归因于本轮 SolidJS 改动。** 3 个阻断失败分别是：2 个既有问题（docs 元信息、Go 测试里的 `kore-plugin-` 字符串）+ 1 个兄弟仓缺失导致的环境失败；13–16、18 段与 20 段也因同一环境原因 SKIP / WARN。与本轮直接相关的门禁（第 10 段 frontend、第 17 段交叉编译、第 19 段全仓 race、第 21 段 pluginapi race）全部通过。要拿到真正 21/21 的结论，需在带全部兄弟仓的完整工作区重跑。

VM `kore-int5` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int5` 与本地 scratch 均已删除（`43-vm-cleanup4.log`）。

## 11. 删除后复验（68 个旧前端文件删除后）

> 触发：旧前端已删除（`web/*.js`、`web/i18n/*.js`、旧 `web/*.css` 共 68 个），并同步 `frontend-check.sh` / `copy-consistency-check.sh` / 29 条 Markdown 链接 / Makefile 注释 / `docs/FRONTEND.md` / ADR-0080 §9 / CHANGELOG。
> 纪律：只读源码，未改任何代码（本报告与证据目录除外）；未 commit / push；未碰运行态。

### 11.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-23T10:19:10+08:00`（Asia/Shanghai），宿主工作树，HEAD `105e493` + 未提交改动 |
| 快照包 | 903,633,991 字节；sha256 `4903a043dfe5a41a1e46af07520d82d4c08dff3306476eda56459c790c7fb98a`；VM 内校验一致 |
| 范围 | 整个 `/home/pt/Work/GolandProjects/kore-pl`（`kore` + `kore-plugins` + 27 个 `kore-plugin-*` 兄弟仓，按 lead 允许带上以让相关门禁可判） |
| 排除 | `.git`、`node_modules`、`.verify-gocache*`、`.verify-gomodcache*`、`.verify-modcache*`、`.gomodcache*`、`.tmp*`、`kore/web/dist`、`kore/data`、`kore/logs`、`kore/run`、`kore/bin`、`kore/.kore-local*` |
| VM | `kore-int6`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.58`；同 base `noble.img` + 30G overlay、cloud-init NoCloud seed、`virt-install --import` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 |
| 注意 | 按 lead 指令未带 `.git`：`docs-check` 因此回退全量 find，未跟踪草稿也进入校验面（见 §11.5①）。 |

### 11.2 逐命令结果（VM 内，工作目录 `/home/kore/kore-pl/kore`）

| # | 命令 | 退出码 | 关键输出 | 证据 |
| --- | --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变 | `48-transfer5.log` |
| 2 | `pnpm -C web run build` | **0** | `tsc -b` 0 错误；`✓ built in 462ms`；`dist/index.js` 148.91 kB（gzip 53.13 kB，删除旧文件前为 233.20 kB） | `49-pnpm-build5.log` |
| 3 | `bash scripts/frontend-check.sh` | **0** | 首屏 gzip 69,540 B ≤ 307,200 B；**无漂移告警**（≤ 基线+5%）；dist 无 map/.vite/字体；index.html 引用自洽 | `50-frontend-check5.log` |
| 4 | `bash scripts/copy-consistency-check.sh --self-test` | **1** | 20 pass / 1 fail ×4：`drift-repo-range`、`drift-agents-repos`、`drift-detail-lang`、`drift-resource-model` 均「exit=1（期望非 0）；未命中断言 ['24']」 | `51-copy-consistency-selftest.log` |
| 5 | `bash scripts/usability-check.sh --no-run-tests` | **0** | 0 pass / 280 warn / **0 fail** / 274 unverified；10 一级菜单、24 tab | `52-usability-norun.log` |
| 6 | `go vet ./web/...` | **0** | 无输出 | `53-go-vet-web5.log` |
| 7 | `make build` | **0** | `[OK] Vite 构建完成…`；`[OK] 构建完成: ./bin/kored` | `54-make-build5.log` |
| 8 | 隔离实例 + curl（`/tmp/kore-int7`，端口 18891） | **0** | 见下表 | `55-isolation-instance5.log`、`56-curl-verify5.log` |

隔离实例：独立 `--config /tmp/kore-int7/config.yaml`，state/run/log 全落 `/tmp/kore-int7/`，未碰主实例。`kore ready`（PID 5788，socket `/tmp/kore-int7/run/kore.sock`）。

| URL | HTTP | Content-Type |
| --- | ---: | --- |
| `/` | 200 | `text/html; charset=utf-8` |
| `/assets/index.js` | 200 | `application/javascript; charset=utf-8`（148,918 B） |
| `/assets/index.css` | 200 | `text/css; charset=utf-8`（121,668 B） |
| `/-/healthz` | 200 | `application/json; charset=utf-8` |
| `/api/v1/system/info`（未登录） | 401 | `application/json; charset=utf-8` |

### 11.3 重点判据：旧文件残留

| 判据 | 结果 |
| --- | --- |
| `web/*.js` 旧原生文件 | **0**（VM 内实测；`web/i18n/` 已不存在；`web/*.css` 0；`web/src/**/*.js` 0） |
| docs-check 相对链接可达性 | **PASS**：2,119 条链接全部可达，0 条因旧文件删除而 FAIL（§11.5① 的失败仅为元信息） |
| copy-consistency 对真实文档的检查（`make check` 第 5 段内） | **PASS**：`copy-consistency-check: 20 pass, 0 warn, 0 skip, 0 fail`；`[OK] 规则6 三处文案口径一致` |
| `make check` 全日志出现旧前端文件名（`web/app.js` / `shell.js` / `store.js` / `i18n.js` / `style.css` 等） | **0 次命中** |

### 11.4 `make check` 21 段逐段归因

`make check` **退出码 2**（`make: *** [Makefile:538: check] Error 1`）。完整输出 1,360 行：`57-make-check5.log`。

| 段 | 门禁 | 结果 | 归因 |
| ---: | --- | --- | --- |
| 1 | docs-check | **FAIL**（6 处元信息） | 既有草稿（与本轮无关） |
| 2 | 依赖白名单 + 兼容基线 | PASS | — |
| 3 | 薄壳边界 | PASS | — |
| 4 | repo-check | **FAIL**（6 处旧 `kore-plugin-` 字符串） | 既有问题 |
| 5 | canonical-check | PASS（15 pass，含 copy-consistency 0 fail） | — |
| 6 | log-check | PASS（8 pass） | — |
| 7 | wt-check | PASS（4 pass） | — |
| 8 | oss-check | PASS | — |
| 9 | case-check | PASS（3 个 URL owner 大写 WARN） | 既有文档 |
| 10 | frontend 首屏体积 | PASS（69,540 B ≤ 307,200 B，无漂移） | — |
| 11 | 零侵入门禁 | PASS（17 pass / 0 fail） | — |
| 12 | secret-check | PASS（0 FAIL，5 WARN 正则片段） | — |
| 13 | 插件仓开源资产 | PASS（28 pass / 0 fail） | — |
| 14 | store-check | PASS-WARN（27 pass / 0 fail / 32 warn，DOC_VERSION_DRIFT） | 兄弟仓文档版本滞后 |
| 15 | presets-check | **FAIL**（3 pass / 21 warn / 8 fail） | 兄弟仓状态 |
| 16 | 公钥单一真源 + market | PASS（公钥一致；market 27 插件逐字节一致） | — |
| 17 | 交叉编译五目标 | PASS（39,595ms） | — |
| 18 | race 门禁（跨仓） | **FAIL**（firewall / site / ssh-guard `make race`） | 兄弟仓状态 |
| 19 | 全仓 `-race` | **FAIL**（103s；`internal/core/supervisor` `TestOneShotTimeoutReclaimsProcess`） | 时序抖动（单测复跑 PASS） |
| 20 | usability-check | WARN（2 fail：A1 site / waf） | 兄弟仓依赖（WARN 不阻断） |
| 21 | `pkg/pluginapi` `-race` | PASS（2 包 / 2s / 零 DATA RACE） | — |

### 11.5 阻断失败原文与归因

**① 1/21 docs-check（既有草稿）**

```text
[FAIL] 元信息不合规 6 处（文件见上方明细）
       元信息缺失(状态): .agents/specs/0016-r5-siteroot-e2e/spec.md
       元信息缺失(里程碑): .agents/specs/0016-r5-siteroot-e2e/spec.md
       元信息缺失(状态): .agents/specs/0017-r5-fix-reverify/spec.md
       元信息缺失(里程碑): .agents/specs/0017-r5-fix-reverify/spec.md
       元信息缺失(状态): docs/prototypes/README.md
       元信息缺失(里程碑): docs/prototypes/README.md
```

- 涉及文件：上述 3 份；宿主 `git status` 均为 `??`（未跟踪草稿）。因本轮按指令未带 `.git`，docs-check 回退全量 find，它们才进入校验面。
- 归类：**既有问题（与本轮无关）**；无一条与删除的旧前端文件有关。

**② 4/21 repo-check（既有问题）**

```text
[FAIL] ./internal/core/filewrite/classsuffix_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./internal/core/httpapi/site_rewrite_inline_test.go: 2 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwaf_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwafserver_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwafv2_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] 源码中出现清单外的 kore-plugin- 引用（内核不得 import 插件仓库）
```

- 均为 Go 测试里的字符串 / 注释，最后一次提交在 2026-11-30～12-03；与本轮前端删除无关。

**③ 15/21 presets-check（兄弟仓状态）**

```text
[FAIL] db-only.json: id=backup 区间 '0.7.0' 不被索引实际版本 0.7.1 满足
[FAIL] full.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] full.json: id=backup 区间 '0.7.0' 不被索引实际版本 0.7.1 满足
[FAIL] gateway.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] web-lite.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] web-pro.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: firewall: go test ./tests/boundary/ 未通过：--- FAIL: TestResourceExhaustion
[FAIL] production 判据②不满足（硬判据，清单不豁免）: site: go test ./tests/fault/... 未通过：reading github.com/pengtang1024/kore/pkg/pluginapi/go.mod at revision pkg/pluginapi/v0.6.3: unknown revision
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: site: go test ./tests/boundary/ 未通过：同上 unknown revision
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: ssh-guard: go test ./tests/boundary/ 未通过：--- FAIL: TestEnvironmentRealHostProcess
```

- 归类：**兄弟仓状态 / 环境**（预设版本区间落后于已发版插件；插件仓内部测试或依赖 tag 不可解析）。与 kore 前端删除无关。

**④ 18/21 race 门禁（兄弟仓状态）**

```text
[FAIL] kore-plugin-firewall: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
[FAIL] kore-plugin-site: make race 未通过（…）
[FAIL] kore-plugin-ssh-guard: make race 未通过（…）
[FAIL] race 门禁未通过
```

- firewall：`TestResourceExhaustion` 失败；site：`unknown revision pkg/pluginapi/v0.6.3`；ssh-guard：`TestEnvironmentRealHostProcess` 失败。均为兄弟仓自身状态。

**⑤ 19/21 全仓 `-race`（时序抖动，与前端无关）**

```text
--- FAIL: TestOneShotTimeoutReclaimsProcess (6.82s)
    oneshot_timeout_test.go:58: 第 2 轮超时后 4.0s 内未完成回收：state=failed view.pid=0
FAIL	github.com/pengtang1024/kore/internal/core/supervisor	15.844s
[FAIL] 全仓 -race 未通过（exit=1，103s）
```

- 单独复跑：`go test -race -count=1 -run TestOneShotTimeoutReclaimsProcess ./internal/core/supervisor` → **PASS**（2.644s，`58-supervisor-retest.log`）。归类：**4 vCPU VM 上全量 race 并发负载下的时序抖动**，非确定性回归，更不是前端改动。

**⑥ 20/21 usability（WARN 不阻断）**：A1 `site` / `waf` 真跑失败，原因是 `pkg/pluginapi/v0.6.3` 不可解析与 waf e2e 失败，同属兄弟仓依赖状态。

### 11.6 删除后复验结论

**删除本身干净：没有任何 FAIL 由旧文件残留导致。** 8 条指定命令中 7 条全绿（install / build / frontend-check / usability --no-run-tests / go vet / make build / 隔离实例冒烟）；唯一红的是 `copy-consistency-check.sh --self-test`，其 4 个失败用例全部是自测里硬编码的旧仓库数 `24` 与当前真源 `27 个 kore-plugin-* 目录`不一致（`parse_repos` 返回 27，断言未同步），属既有自测断言过时，与本次删除的三份旧 web 目标无关（真实文档检查在同一 `make check` 里 0 fail）。

`make check` 未全绿（exit 2），5 个阻断段分别归因：docs 元信息（既有草稿）、repo-check（既有 Go 测试字符串）、presets/race（兄弟仓状态）、全仓 race（时序抖动，单测复跑通过）。没有一段可归因于本轮 SolidJS 删除改动。

VM `kore-int6` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int6` 与本地 scratch 均已删除（`60-vm-cleanup5.log`）。

## 12. 面板内核改动后全量门禁

> 触发：又一批内核改动（面板 `--no-web`、`/plugin-assets/` 托管、`panel.default_entry` 入口、`main.go` 版本默认值对齐 0.1.20），lead 要求带兄弟仓做全量回归。本节只读源码、只跑门禁，未改任何代码。

### 12.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-23T18:49:15+08:00`（Asia/Shanghai），宿主工作树，HEAD `ea8583b` + 未提交改动（108 项） |
| 快照包 | 923,112,689 字节；sha256 `d33477b94bcd9733eaee76c52bb28955782ada94cea97c36f735fc4eba87a3ed`；VM 内校验一致 |
| 范围 | 整个 `/home/pt/Work/GolandProjects/kore-pl`：`kore` + `kore-plugins` + **29** 个 `kore-plugin-*` 兄弟仓（比上轮多 `kore-plugin-panel-web`、`kore-plugin-panel-desktop`） |
| 排除 | `.git`、`node_modules`、`.verify-gocache*`、`.verify-gomodcache*`、`.verify-modcache*`、`.gomodcache*`、`.tmp*`、`kore/web/dist`、`kore/data`、`kore/logs`、`kore/run`、`kore/bin`、`kore/.kore-local*` |
| VM | `kore-int7`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.77` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 |

### 12.2 总结果

`make check` **退出码 2**（`make: *** [Makefile:538: check] Error 1`）。完整输出 1,015 行：`66-make-check6.log`。

| 段 | 门禁 | 结果 | 归因 |
| ---: | --- | --- | --- |
| 1 | docs-check | **FAIL**（6 处元信息） | 既有问题（未跟踪草稿） |
| 2 | 依赖白名单 + 兼容基线 | PASS | — |
| 3 | 薄壳边界 | PASS | — |
| 4 | repo-check | **FAIL**（6 处旧 `kore-plugin-` 字符串） | 既有问题 |
| 5 | canonical-check | **FAIL**（13 处 27≠29） | **本轮面板改动引入**（口径未同步） |
| 6 | log-check | PASS | — |
| 7 | wt-check | PASS | — |
| 8 | oss-check | PASS | — |
| 9 | case-check | PASS（1 WARN：3 个 URL owner 大写） | 既有文档 |
| 10 | frontend 首屏体积 | **PASS**（70,208 B ≤ 307,200 B，无漂移） | — |
| 11 | 零侵入门禁 | PASS（17 pass / 0 fail） | — |
| 12 | secret-check | PASS（0 FAIL，5 WARN 正则片段） | — |
| 13 | 插件仓开源资产 | PASS（30 pass / 0 fail） | — |
| 14 | store-check | PASS-WARN（29 pass / 0 fail / 32 warn） | 兄弟仓文档版本滞后 |
| 15 | presets-check | **FAIL**（3 pass / 21 warn / 8 fail） | 环境/兄弟仓状态 |
| 16 | 公钥单一真源 + market | PASS（market 27 插件逐字节一致） | — |
| 17 | 交叉编译五目标 | **PASS**（26,884ms） | — |
| 18 | race 门禁（跨仓） | **FAIL**（firewall / site / ssh-guard） | 环境/兄弟仓状态 |
| 19 | 全仓 `-race` | **PASS**（17 包 / 90s / 零 DATA RACE） | — |
| 20 | usability-check | WARN（15 fail：panel×10 + site/waf） | 面板新仓 + 兄弟仓依赖（WARN 不阻断） |
| 21 | `pkg/pluginapi` `-race` | **PASS**（2 包 / 2s / 零 DATA RACE） | — |

### 12.3 FAIL 原文与归因

**① 1/21 docs-check（既有问题）**

```text
[FAIL] 元信息不合规 6 处（文件见上方明细）
       元信息缺失(状态): .agents/specs/0016-r5-siteroot-e2e/spec.md
       元信息缺失(里程碑): .agents/specs/0016-r5-siteroot-e2e/spec.md
       元信息缺失(状态): .agents/specs/0017-r5-fix-reverify/spec.md
       元信息缺失(里程碑): .agents/specs/0017-r5-fix-reverify/spec.md
       元信息缺失(状态): docs/prototypes/README.md
       元信息缺失(里程碑): docs/prototypes/README.md
```

- 三份文件均为未跟踪草稿；本轮快照未带 `.git`，docs-check 回退全量 find 才使它们进入校验面。相对链接检查本身 PASS（2,196 条全部可达）。与本轮面板改动无关。

**② 4/21 repo-check（既有问题）**

```text
[FAIL] ./internal/core/filewrite/classsuffix_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./internal/core/httpapi/site_rewrite_inline_test.go: 2 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwaf_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwafserver_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] ./pkg/pluginapi/nginxwafv2_test.go: 1 处 kore-plugin- 引用，允许清单上限 0
[FAIL] 源码中出现清单外的 kore-plugin- 引用（内核不得 import 插件仓库）
```

- 与 §11.5② 同一批旧 Go 测试文件，最后一次提交在 2026-11-30～12-03；非本轮引入。

**③ 5/21 canonical-check（本轮面板改动引入：口径未同步）**

```text
[OK] 真源插件仓：29 个 kore-plugin-* 目录
[FAIL] 常量交叉断言失败：插件仓库 真源 29 != 断言常量 27（口径已变更，须同步本脚本 EXPECT 与文案）
[FAIL] README.md:58 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] README.md:62 「27 个插件仓库」= 27 != 真源 29（插件仓库）
[FAIL] README.md:223 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] README.md:225 「27 个插件仓」= 27 != 真源 29（插件仓库）
[FAIL] AGENTS.md:4 「27 个插件仓库」= 27 != 真源 29（插件仓库）
[FAIL] docs/RESOURCE-MODEL.md:92 「27 个插件里」= 27 != 真源 29（插件仓库）
[FAIL] docs/DETAIL*.md:5（六语种）= 27 != 真源 29
copy-consistency-check: 19 pass, 0 warn, 0 skip, 13 fail
[FAIL] 规则6 三处文案口径不一致（copy-consistency-check exit 1）
```

- 直接原因：本轮新增 `kore-plugin-panel-web`、`kore-plugin-panel-desktop` 两个兄弟仓，真源变为 **29**；README / AGENTS / RESOURCE-MODEL / DETAIL 六语种文案与脚本 `EXPECT` 常量仍是 **27**。
- 归类：**本轮面板改动引入**（文档计数与门禁常量未随新仓同步；属口径漂移，不是代码缺陷）。需要同步上述文案与 `scripts/copy-consistency-check.sh` 的 EXPECT。

**④ 15/21 presets-check（环境/兄弟仓状态）**

```text
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: firewall: go test ./tests/boundary/ 未通过：--- FAIL: TestResourceExhaustion
[FAIL] production 判据②不满足（硬判据，清单不豁免）: site: go test ./tests/fault/... 未通过：reading github.com/pengtang1024/kore/pkg/pluginapi/go.mod at revision pkg/pluginapi/v0.6.3: unknown revision
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: site: go test ./tests/boundary/ 未通过：同上 unknown revision
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: ssh-guard: go test ./tests/boundary/ 未通过：--- FAIL: TestEnvironmentRealHostProcess
[FAIL] db-only.json: id=backup 区间 '0.7.0' 不被索引实际版本 0.7.1 满足
[FAIL] full.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] full.json: id=backup 区间 '0.7.0' 不被索引实际版本 0.7.1 满足
[FAIL] gateway.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] web-lite.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
[FAIL] web-pro.json: id=site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足
presets-check: 3 pass, 21 warn, 8 fail
```

- 与 §11.4 同一批兄弟仓问题（预设版本区间落后、插件仓内部测试/依赖 tag 不可解析），非 kore 本轮面板改动引入。

**⑤ 18/21 race 门禁（环境/兄弟仓状态）**

```text
[FAIL] kore-plugin-firewall: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
[FAIL] kore-plugin-site: make race 未通过（…）
[FAIL] kore-plugin-ssh-guard: make race 未通过（…）
[FAIL] race 门禁未通过
```

- 与 §11.4 相同的三个兄弟仓（firewall `TestResourceExhaustion`、site `unknown revision pkg/pluginapi/v0.6.3`、ssh-guard `TestEnvironmentRealHostProcess`）。

**⑥ 20/21 usability（WARN 不阻断）**：`usability-check: 0 pass, 280 warn, 15 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）`。其中 **13 条来自本轮新增的 panel 仓**（panel-desktop / panel-web 的 A1 零参数用例缺失 ×2、A2 `info.json` 缺 presets ×2、A3 文案不合格 ×9），2 条来自 site/waf 兄弟仓依赖，其余为存量 WARN。

### 12.4 面板改动后全量门禁结论

`make check` **未全绿（exit 2）**，5 个阻断段：① docs-check、② repo-check 为既有问题；④ presets-check、⑤ race 门禁为兄弟仓环境；③ canonical-check 属**本轮面板改动引入的口径漂移**（新增两个 panel 仓后真源 29，README/AGENTS/RESOURCE-MODEL/DETAIL 六语种与 EXPECT 常量仍是 27）。

本轮改动直接相关的门禁全部通过：**frontend**（70,208 B ≤ 307,200 B）、**交叉编译**（26,884ms）、**全仓 -race**（17 包 / 90s / 零 DATA RACE，上轮 supervisor 抖动未复现）、**pluginapi -race**（2 包 / 2s）。没有发现由面板内核改动导致的编译、测试或竞态回归；需补的是 29 这个新口径的文档与门禁常量同步。

VM `kore-int7` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int7` 与本地 scratch 均已删除（`67-vm-cleanup6.log`）。

## 13. 收尾后全量门禁

> 触发：lead 对最近的收尾提交（presets 版本同步、repo-check 修复、canonical 计数、docs 元信息、embed all:dist、版本默认值、前端测试）做最终全量回归。本节只读源码、只跑门禁，未改任何代码。

### 13.1 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-24T00:11:21+08:00`（Asia/Shanghai），宿主工作树，HEAD `2fa8c20` + 未提交改动 |
| 快照包 | 1,301,445,466 字节；sha256 `f87196452c1e92754c9ae429cdb65950cde3a35a0890601f8da5b2956ff98d0b`；VM 内校验一致 |
| 范围 | 整个 `/home/pt/Work/GolandProjects/kore-pl`：`kore` + `kore-plugins` + 29 个 `kore-plugin-*` 兄弟仓，**含 .git**（437 MiB） |
| 排除 | `node_modules`、`.verify-gocache*`、`.verify-gomodcache*`、`.verify-modcache*`、`.gomodcache*`、`.tmp*`、`kore/web/dist`、`kore/data`、`kore/logs`、`kore/run`、`kore/bin`、`kore/.kore-local*` |
| VM | `kore-int8`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.142` |
| 工具链 | Node v24.21.0 · pnpm 12.26.0 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 |

### 13.2 前端测试（第 1 项）

`pnpm -C web install --frozen-lockfile && pnpm -C web test` → **exit 0**（`73-web-test.log`）：

```text
ℹ tests 100
ℹ suites 21
ℹ pass 100
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 225.505438
WEB_TEST_EXIT=0
```

### 13.3 `make check` 21 段（第 2 项）

`make check` → **exit 2**（`make: *** [Makefile:546: check] Error 1`），完整输出 1,190 行：`74-make-check7.log`。

| 段 | 门禁 | 结果 | 归因 |
| ---: | --- | --- | --- |
| 1 | docs-check | **PASS**（5 pass / 1 warn / 0 fail；245 份文档元信息合规、2,155 条链接可达） | — |
| 2 | 依赖白名单 + 兼容基线 | PASS（2/0） | — |
| 3 | 薄壳边界 | PASS（4/0） | — |
| 4 | repo-check | **PASS**（5 pass / 0 fail；6 处引用均在允许清单内） | — |
| 5 | canonical-check | **PASS**（15 pass / 0 fail） | — |
| 6 | log-check | PASS（8/0） | — |
| 7 | wt-check | PASS（4/0） | — |
| 8 | oss-check | PASS（8/0/0） | — |
| 9 | case-check | PASS（32 pass / 1 warn / 0 fail） | 既有文档 URL WARN |
| 10 | frontend 首屏体积 | **PASS**（70,261 B ≤ 307,200 B，无漂移；index.js gzip 52,955 / index.css 17,047） | — |
| 11 | 零侵入门禁 | **FAIL**（构建 kored 失败） | **环境不成立**（Go proxy 不可达）；离线复跑 PASS |
| 12 | secret-check | PASS（0 FAIL，5 WARN 正则片段） | — |
| 13 | 插件仓开源资产 | PASS（30 pass / 0 fail） | — |
| 14 | store-check | PASS-WARN（29 pass / 0 fail / 32 warn） | 兄弟仓文档版本滞后 |
| 15 | presets-check | **FAIL**（8 pass / 21 warn / 24 fail） | **环境不成立**（模块下载超时；版本区间类失败已消失） |
| 16 | 公钥单一真源 + market | PASS（公钥一致；market 27 插件逐字节一致） | — |
| 17 | 交叉编译五目标 | **FAIL**（exit 2，60,065ms） | **环境不成立**（模块下载超时）；离线复跑 PASS |
| 18 | race 门禁（跨仓） | **FAIL**（插件仓 `make race`） | **环境不成立**（模块下载超时） |
| 19 | 全仓 `-race` | **FAIL**（exit 1，77s） | **环境不成立**（`cmd/kored` setup failed：模块下载超时）；离线复跑 PASS |
| 20 | usability-check | WARN（0 pass / 280 warn / **29 fail** / 282 unverified） | **环境不成立**（29 条全是 A1 真跑模块下载超时） |
| 21 | `pkg/pluginapi` `-race` | **PASS**（2 包 / 2s / 零 DATA RACE） | — |

### 13.4 阻断 FAIL 原文与归因

**共同根因（环境不成立）**：本次运行期间 `proxy.golang.org` 的 TCP 连接超时（域名可解析到 `142.250.73.81` / `142.251.34.209` / `142.250.73.145`，但 443 端口无响应；VM 内 `curl --max-time 12` 两次均为 `000` / exit 28）。所有阻断 FAIL 都是 `Get "https://proxy.golang.org/.../@v/....zip": dial tcp ...: i/o timeout`，没有一条是编译错误、测试断言或数据竞争。

**① 11/21 零侵入**：`[FAIL] 构建 kored 失败（见 .../.zero-intrusion-tmp.3GL6Ow/build.log）`。

**② 15/21 presets-check**（24 条全部是模块下载超时，节选）：

```text
[FAIL] production 判据②不满足（硬判据，清单不豁免）: app-deploy: go test ./tests/fault/... 未通过（60.0s）：internal/apop/artifact.go:24:2: github.com/pengtang1024/kore/pkg/pluginapi@v0.1.3: Get "https://proxy.golang.org/...": dial tcp 142.250.73.81:443: i/o timeout
[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: app-deploy: go test ./tests/boundary/ 未通过（60.1s）：同上
...（backup / container / db-mysql / db-postgres / discover / dns / echo / file / firewall / logs / monitor / network / process / redis / runtime-node / runtime-php / runtime-python / site / ssh-guard / ssl / sysconfig / terminal / waf 同形）
presets-check: 8 pass, 21 warn, 24 fail
```

> 上一轮点名的预设版本失败（`backup 0.7.0 vs 0.7.1`、`site 0.11.1 vs 0.12.1`）本轮**已不再出现**。

**③ 17/21 交叉编译**：

```text
go: downloading gopkg.in/yaml.v3 v3.0.1
go: downloading go.etcd.io/bbolt v1.5.0
internal/core/store/alerts.go:9:2: go.etcd.io/bbolt@v1.5.0: Get "https://proxy.golang.org/go.etcd.io/bbolt/@v/v1.5.0.zip": dial tcp 142.251.34.209:443: i/o timeout
internal/core/config/parse.go:6:2: gopkg.in/yaml.v3@v3.0.1: Get "https://proxy.golang.org/gopkg.in/yaml.v3/@v/v3.0.1.zip": dial tcp 142.251.34.209:443: i/o timeout
[FAIL] 交叉编译失败（exit 2，耗时 60065ms）：平台专有符号必须收进 internal/platform 或按 build tag 收口
```

**④ 18/21 race 门禁**：多个插件仓 `make race` 因模块下载超时失败（app-deploy / backup / container / db-mysql / db-postgres / discover / …），末行 `[FAIL] race 门禁未通过`。

**⑤ 19/21 全仓 `-race`**：

```text
# github.com/pengtang1024/kore/cmd/kored
internal/core/store/alerts.go:9:2: go.etcd.io/bbolt@v1.5.0: Get "https://proxy.golang.org/go.etcd.io/bbolt/@v/v1.5.0.zip": dial tcp 142.250.73.81:443: i/o timeout
FAIL	github.com/pengtang1024/kore/cmd/kored [setup failed]
[FAIL] 全仓 -race 未通过（exit=1，77s）—— 数据竞争 / 测试失败 / 编译失败均阻断
```

### 13.5 网络不可达时的离线复跑（补充证据）

为区分「网络」与「代码」，把宿主 Go 模块缓存中的 kore 三个依赖（`yaml.v3@v3.0.1`、`bbolt@v1.5.0`、`x/sys@v0.45.0`）注入 VM，以 `GOMODCACHE=/home/kore/gomodcache GOPROXY=off GOSUMDB=off GOFLAGS=-mod=readonly` 复跑三个受影响的本仓门禁：

| 门禁 | 结果 | 证据 |
| --- | --- | --- |
| `make cross-build`（第 17 段判据本体） | **PASS**（exit 0，33,328ms，五目标全过） | `75-cross-build-offline.log` |
| `make zero-intrusion-check`（第 11 段判据本体） | **PASS**（17 pass / 1 info / 0 fail） | `76-zero-intrusion-offline.log` |
| `make race-full`（第 19 段判据本体） | **PASS**（17 包 / 87s / 零 DATA RACE） | `77-race-full-offline.log` |

第 15 / 18 段依赖各插件仓自己的模块（不在最小缓存内），未做离线复跑，仍按环境不成立记录。

### 13.6 特别关注的 5 段

| 段 | 本轮结果 |
| --- | --- |
| 1 docs-check | **PASS**（元信息与链接全绿） |
| 4 repo-check | **PASS**（允许清单已生效） |
| 5 canonical-check | **PASS**（29 口径已同步） |
| 15 presets-check | **FAIL 仅因网络**；预设版本类失败已消失 |
| 18 race 门禁 | **FAIL 仅因网络**（插件仓模块下载超时） |

### 13.7 结论

**本轮没有发现可归因于收尾改动的 FAIL。** `make check` 本次 exit 2，5 个阻断段（11 / 15 / 17 / 18 / 19）全部是 Go 模块代理不可达造成的环境失败；其中 11 / 17 / 19 在注入离线模块缓存后复跑全部 PASS，说明这几段的判据本体是绿的。15 / 18 仍需要能访问 Go proxy 的网络才能判定。第 1 / 4 / 5 段（本轮重点修复项）全部 PASS；第 20 段 usability 的 29 条 fail 也全部是 A1 模块下载超时（WARN 级）。

VM `kore-int8` 已 `virsh destroy` + `undefine --remove-all-storage`，`/mnt/data/vm/kore-int8` 与本地 scratch 均已删除（`78-vm-cleanup7.log`）。
