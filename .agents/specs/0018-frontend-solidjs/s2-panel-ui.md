> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S2（前端侧）· 结论以正文为准
> 归属: s2-panel-ui（implementer）· 日期: 2026-12-23 · gate: G-03 / G-07 / G-12 / G-16 / G-17 / G-29
> 结论: PASS（VM 内前端构建 / Go 构建 / dist 复现 / 隔离实例契约与资产 E2E 全绿；G-28 截图未做，见 §8）

# 0018 · S2：把主壳 SolidJS UI 迁为 `kore-plugin-panel-web` 的前端资产

> 写域：`kore-plugin-panel-web/**`（`web/` 源码工程、Makefile、`info.json`、`info_test.go`、README / CHANGELOG、lock 文件）；`kore` 内只写本报告与证据目录。
> 纪律：面板仓只做一次**本地** commit（`a633ac1`，`[agent:s2-panel-ui]` 前缀），未推远端、未建 tag；未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored` 均未触碰）；未装宿主包、未跑宿主构建；全部构建与验证在临时 Ubuntu 24.04 VM `kore-s2pui` 内完成，用后已关机、解除定义并删除覆盖盘 / seed / 临时 key。

## 0. 结论先行

**PASS。** `kore-plugin-panel-web/web/` 现在是独立的 Vite + SolidJS + TypeScript 工程：`kore/web/src` 的 493 个源文件整体迁入（45 个视图目录、464 个视图文件、共 495 个文件），只有入口与契约接入 4 处改动（`App.tsx`、`i18n/index.ts` 修改，`api/panel.ts`、`store/panel.ts` 新增），其余逐字节一致。

- 构建：VM 内 `pnpm install --frozen-lockfile` → `pnpm run build`（`tsc -b && vite build`）**exit 0**，产出 `web-dist/` 96 个文件 / 3.0 MiB；首屏 gzip **71,591 字节**（`index.js` + `index.css`，远低于 G-03 的 300 KiB）。
- 打包：`make build` exit 0；`make dist` 连跑两次 exit 0 / 0，两次 sha256 **完全相同** `0f889488dfaba1bee10f44fc06d05a6e33de9237b17a453f2ff2c9deee58edd1`，包内 `web/` 条目 **97**（96 个产物 + 目录）。
- 契约：隔离 `kored` 实例（`127.0.0.1:18895`）安装该 dist 并启用后，`panel-web.manifest` **200**：`ui_contract=panel.ui.v1`、`min_client_version=0.1.0`、`pages=45`、`unsupported=0`；`tokens` / `messages` 均 **200**。
- 资产：`GET /plugin-assets/panel-web@0.1.0/index.html` **200** `text/html`；`index.js` / `index.css` / 懒加载 `index2.js` 均 **200**；未登录 **401**；未知文件 **404**。
- Go 门禁：VM 内 `make check`（gofmt → vet → test → race SKIP）**exit 0**。

## 1. 迁移范围与文件数

| 项 | 数量 | 说明 |
| --- | --- | --- |
| 迁移源文件 | 493 | `kore/web/src/**` 全部文件（49 个 css、148 个 ts、296 个 tsx） |
| 视图目录 | 45 | `web/src/views/<key>/`，与 `registry.tsx` 的 `VIEW_KEYS` 一一对应 |
| 视图文件 | 464 | 45 个视图目录内全部文件 |
| 迁移后源码总数 | 495 | 493 + 新增 `api/panel.ts`、`store/panel.ts` |
| 与主壳不同的文件 | 4 | `App.tsx`、`i18n/index.ts`（改）；`api/panel.ts`、`store/panel.ts`（增） |
| 逐字节一致 | 491 | `diff -rq kore/web/src .../web/src` 只报上述 4 项 |

- 视图业务逻辑**零改动**：没有改任何 `views/**` 文件；所有 import 本来就是 `src` 内相对路径（`../../api/client`、`../../components` …），不存在指向 `kore` 仓内部文件的 import，因此搬迁不需要改 import 路径。
- 少数源码注释仍提到 `web/src/...`、`kore/internal/...`（文档性引用，不是可解析路径）；按「纯搬迁」要求保留原文，不在本卡改注释。

## 2. 构建配置

| 文件 | 内容 |
| --- | --- |
| `web/package.json` | 包名 `kore-panel-web`；依赖与主壳完全相同（`solid-js` / `@solidjs/web` / `@solidjs/router`）；脚本 `dev` / `build`（`tsc -b && vite build`）/ `preview` |
| `web/pnpm-lock.yaml` | 从 `kore/web/pnpm-lock.yaml` 复制并**入库**；VM 内 `pnpm install --frozen-lockfile` exit 0 |
| `web/vite.config.ts` | `base: './'`（适配 `/plugin-assets/panel-web@<ver>/` 前缀，不写死 `/assets/`）；`build.outDir: '../web-dist'`；`assetsDir: ''`；固定产物名 `index.js` / `index.css` / `indexN.js` |
| `web/tsconfig*.json` | 与主壳相同（`tsc -b` 项目引用，`jsxImportSource: @solidjs/web`） |
| `web/index.html` | 标题「kore · Web 管理面板」，`<div id="app">` + `/src/main.tsx` 入口 |
| `Makefile` | 新增 `web-build`（缺 `node_modules` 时 `pnpm install --frozen-lockfile`，再 `pnpm run build`）；`dist` 依赖 `build web-build`，把 `web-dist/` 打成包内 `web/`；`clean` 删除 `web-dist/` |
| `.gitignore` | 新增 `web-dist/`、`web/node_modules/` |

- `info.json` 的 `web.entry` 仍是包内路径 `web/index.js`，与内核托管路径 `/plugin-assets/panel-web@<ver>/web/index.js` 的目录结构一致。
- `info.json.size_bytes` 由 VM 内 `make dist` 重新收敛为 `2210619`（实际包体 2,210,618 字节，偏差 1，符合 ≤2 口径）。

## 3. 契约接入

| 环节 | 实现 |
| --- | --- |
| 调用方式 | `api/panel.ts` 经共享 `api/client.ts` 的 `invoke('panel-web', '<method>')`，即 `POST /api/v1/invoke/panel-web/panel-web.<method>`；CSRF、超时、错误归一化沿用主壳语义 |
| 引导时机 | `App.tsx` 在会话认证成功后 `bootstrapPanel()`（invoke 需要登录会话；登出不清除已加载契约） |
| manifest 校验 | `store/panel.ts::validateManifest`：`ui_contract` 必须等于 `panel.ui.v1`；客户端版本（`0.1.0`）必须 ≥ `min_client_version`（语义化比较，预发布版本更低） |
| 不匹配 | 渲染 `ErrorState` 可操作错误页（标题 / 白话原因 / 「怎么办」/ 折叠区错误码与详情 + 重试），不白屏 |
| 失败分类 | 401 → 会话失效；404 → 插件未安装或未启用；`E_NETWORK` / `E_TIMEOUT` → 服务不可达；其它 → 原始 `ApiError.message` |
| tokens | `panel-web.tokens` 成功后注入 `<style id="kore-panel-tokens">`：深色基线 + `html[data-kore-effective="light"]` 覆盖，与 `theme.css` 同选择器口径；只接受 `--kebab-case` 变量名 |
| messages | `panel-web.messages` 的条目装入 `i18n` 的契约表；同 locale 下**契约优先、本地表兜底**（缺项不会显示键名） |
| 降级 | tokens / messages 失败只 `console.warn` 并保留本地 CSS / i18n，不阻断 UI |

## 4. VM 证据

| 项 | 值 |
| --- | --- |
| VM | `kore-s2pui`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.122` |
| 虚拟化 | `/mnt/data/vm/kore-evidence/noble.img`（只读 backing file）+ 30G qcow2 覆盖层；cloud-init NoCloud seed（用户 `kore` + sudo NOPASSWD + 一次性 ed25519 key）；`virt-install --import`，`VIRT_INSTALL_EXIT=0`；**QEMU TCG**（本 subagent 沙箱无 `/dev/kvm`） |
| 工具链 | Node `v24.21.0`、pnpm `12.26.0`（官方 Node tarball + npm 安装）、Go `go1.26.8 linux/amd64`（宿主 `/usr/lib/go-1.26` 拷入）、gcc `13.3.0`、GNU Make `4.3` |
| 源码传入 | `kore` + `kore-plugin-panel-web` tar 流；排除 `.git`、`node_modules`、`.verify-gocache*`、`dist`，另排除运行态 / 构建产物（`data`、`logs`、`bin`、`run`、`dist-legacy`、`.kore-local*`、`.tmp*`、`.screenshots`、`.verify-gomodcache`、`.gomodcache-pyext`、`go.work*`）与 261 MiB 的 `.agents/verify` |
| 隔离实例 | 独立 `--config /tmp/kore-s2pui/config.yaml`，state / run / log / plugin_dir 全部在 `/tmp/kore-s2pui/`，端口 `127.0.0.1:18895`，`panel.web_plugin_ids: ["panel-web"]`；`kored` 以 root 由 `systemd-run --unit=kore-s2pui` 启动 |
| 清理 | 停 unit → 删 `/tmp/kore-s2pui` → `poweroff` → `virsh undefine kore-s2pui --remove-all-storage`；宿主只保留原 `tiny10-live` / `win11-live`（全程 shut off），临时目录已删 |

VM 内关键输出（原文摘录，完整日志见 [`vm-build-dist-check.log`](evidence/ubuntu-noble/s2-panel-ui/vm-build-dist-check.log) 与 [`e2e-isolated-instance.log`](evidence/ubuntu-noble/s2-panel-ui/e2e-isolated-instance.log)）：

```text
PNPM_INSTALL_EXIT=0
PNPM_BUILD_EXIT=0
WEB_DIST_FILES=96 WEB_DIST_SIZE=3.0M
FIRST_SCREEN_GZIP_BYTES=71591
MAKE_BUILD_EXIT=0
DIST1_EXIT=0  DIST1_SHA=0f889488dfaba1bee10f44fc06d05a6e33de9237b17a453f2ff2c9deee58edd1
DIST2_EXIT=0  DIST2_SHA=0f889488dfaba1bee10f44fc06d05a6e33de9237b17a453f2ff2c9deee58edd1
DIST_SHA_IDENTICAL=yes
DIST_WEB_FILES=97
MAKE_CHECK_EXIT=0

INSTALL_EXIT=0
HEALTHZ_READY=1 HTTP=200
LOGIN_HTTP=200
ENABLE_HTTP=200
MANIFEST_HTTP=200
UI_CONTRACT=panel.ui.v1  API_CONTRACT=kore.http.v1  MIN_CLIENT_VERSION=0.1.0  PAGES=45  UNSUPPORTED=0
TOKENS_HTTP=200  MESSAGES_HTTP=200
ASSET index.html HTTP=200 TYPE=text/html; charset=utf-8 SIZE=408
ASSET index.js   HTTP=200 TYPE=application/javascript; charset=utf-8 SIZE=155046
ASSET index.css  HTTP=200 TYPE=text/css; charset=utf-8 SIZE=121668
ASSET index2.js  HTTP=200 TYPE=application/javascript; charset=utf-8 SIZE=1274
UNAUTH_ASSET_HTTP=401
UNKNOWN_ASSET_HTTP=404
```

- `manifest` / `tokens` / `messages` 原文落盘：[`manifest.json`](evidence/ubuntu-noble/s2-panel-ui/manifest.json)、[`tokens.json`](evidence/ubuntu-noble/s2-panel-ui/tokens.json)、[`messages.json`](evidence/ubuntu-noble/s2-panel-ui/messages.json)；隔离实例日志 [`kored-journal.log`](evidence/ubuntu-noble/s2-panel-ui/kored-journal.log)。
- 资产入口是 `index.html`（`web.entry` 指 `web/index.js`，浏览器先打开 HTML）。

## 5. Go 依赖解析说明（VM 内临时手段，未入库）

`go.mod` 依赖 `github.com/pengtang1024/kore/pkg/pluginapi v0.6.3`，但该 tag 尚未推到远端，`proxy.golang.org` 返回 `unknown revision pkg/pluginapi/v0.6.3`（与其它插件仓的既有问题同源）。VM 内为跑通 `make build` / `make dist`，在**VM 副本**执行了：

```bash
go mod edit -replace github.com/pengtang1024/kore/pkg/pluginapi=../kore/pkg/pluginapi
```

该 replace **只存在于 VM 的临时副本**，没有进入仓库、没有进入 dist（dist 只含 `info.json` / `manifest.json` / `bin/panel-web` / `web/` / `SHA256SUMS`）。宿主仓库的 `go.mod` 未改，G-17 口径不变。

## 6. 面板仓提交

- `a633ac1 [agent:s2-panel-ui] feat(web): 迁移主壳 SolidJS UI 为面板前端资产`（`git commit -s`，DCO）。
- 510 个文件变更（+133,359 / −103），只含本卡写域；提交后工作树干净。
- 未推远端、未建 tag；由 lead 决定后续检查点 / 变更集登记。

## 7. 与任务要求的对照

| 要求 | 结果 |
| --- | --- |
| 1. 独立 Vite + SolidJS + TS 工程，复制 45 视图并改路径 / 入口 | 完成（§1 / §2；import 本就是相对路径，无需改） |
| 2. manifest 契约校验 + tokens / messages 优先 + 不匹配错误页 | 完成（§3） |
| 3. 登录 / 会话 / CSRF / 错误处理沿用 `api/client.ts` 与 `store/auth.ts` | 完成（两个文件未改；新代码只调用其导出） |
| 4. 产物进 `web-dist/`、dist 包含 `web/`、Makefile `web-build`、lock 入库 | 完成（§2） |
| 5. 不改 45 视图业务逻辑，只改入口 / 构建 / 契约 | 完成（§1，491 个文件逐字节一致） |
| 6. VM 内前端构建 + Go build + dist 双打一致 + 隔离实例 manifest / 资产 200 | 完成（§4） |
| 7. 报告 | 本文件 |

## 8. 未验证项与限制

1. **G-28 双端截图未做**：本卡 VM 验证只覆盖构建、打包、托管与契约接口；没有在真实浏览器里渲染 45 个视图，也没有 PC 1440×900 / 手机 390×844 截图与产品定位自评。按任务口径列为未验证，**不得据此声明 UI 完成**。
2. **真实浏览器运行期未验证**：没有 Chromium / Playwright，未检查页面运行时异常、登录页到 Shell 的真实跳转、tokens 注入后的视觉结果。
3. **英文文案未经契约表验证**：插件 `messages` 只返回 `zh-CN`（101 条）；切换到 `en-US` 时仍用本地懒加载表，未验证契约英文表（当前契约不提供）。
4. **首屏预算只测量、未跑门禁**：实测 71,591 字节 gzip；`make frontend` / `scripts/frontend-check.sh` 是 kore 仓的门禁，本仓未复制该脚本。
5. **`make check` 的 race 段 SKIP**：本仓没有 `tests/boundary/`，不是失败也不是通过。
6. **Go 依赖用 VM 内临时 replace**（§5）；未验证在官方 proxy 可解析 `pkg/pluginapi v0.6.3` 后的原样构建。
7. **未跑宿主构建**：按项目规则，宿主机只读代码与回读证据。
8. **未验证面板入口链接 / `panel.default_entry`**：属 ADR-0081 S3（kore 主壳并存入口），不在本卡写域。
9. **TCG 计时不代表宿主性能基线**：本 subagent 沙箱无 `/dev/kvm`，构建耗时含 QEMU 仿真开销；功能结论不受影响。
