> 状态: 已完成 · 里程碑: M5 · 依据 v0.2.0 G-28 首访缺陷修复

# 0021 · 修 appdeploy 与 runtimes 首访 / 切 tab 未自动发 invoke 的时序缺陷

> 执行者：`fix-firstvisit`（implementer）· 采样时间：2026-12-26 02:06–02:20 +08:00
> 写域：`kore/web/src/views/appdeploy/**`、`kore/web/src/views/runtimes/**`、本报告与 `evidence/ubuntu-noble/kore-ffv1/`；**未改**其它视图 / 共享组件 / 契约 / 插件仓 / 运行态。
> 纪律：未 force / rebase / amend / reset，未 `git add .`，不 push；未装宿主包、未跑宿主构建或项目测试；凭据仅存 VM 内 0600 临时文件、用完即删；VM `kore-ffv1` 用完销毁。

## 1. 根因：Solid 2.0 暂存写入与同轮读取的时序错位

Solid 2.0（`@solidjs/signals@2.0.5`）的信号 / 存储 / memo 写入先暂存，待下一次 flush 才提交；`createMemo` 的派生值在同轮读取时仍是旧提交值，`onSettled` 是一次性 untrack 回调，不随后续依赖变化重跑。`createEffect(compute, effectFn)` 则分两拍：compute 阶段跟踪依赖，effect 阶段在队列 flush 提交后无跟踪执行。两处缺陷都是「写完立刻在同一轮读旧值」：

1. **appdeploy 首访停在「正在读取…」**：旧 `useAppDeploy.ts` 的 `init()` 在 `setPlugins(list)` 后同轮直接调 `apps.reload()` / `jobs.reload()` / `templates.reload()`；而三个分区（`useApps.ts:89`、`useJobs.ts:34`、`useTemplates.ts:66`）开头均以 `shared.availability() !== 'ready'` 为门控，读到的仍是尚未提交的 `availability()` memo 旧值 `'unknown'`，三个只读 invoke 全部 return、一个都不发。`index.tsx:33` 的 `onSettled` 只在首次 settle 后触发一次 `init()`，不会在 memo 落定后补发，必须手点「刷新」才就绪。
2. **runtimes 切 tab 首访不发 invoke**：旧 `index.tsx:23` 用 `c.loadPlugins().then(() => c.loadActive())`，而 `controller.ts` 的 `select()` 在 `setActive(id)` 后同轮调 `loadActive()`，读到的 `active()` 仍是旧 tab（`'node'`），于是对已加载的 Node 重复调用幂等 `loadInitial()`，PHP / Python 的 invoke 一个都不发，页面停在「正在探测 PHP/Python…」骨架。
3. **Node tab 点「重新探测」只清空不重发**：`refresh()` 先 `runtime.reload()`（各面板 `reset()` 的存储写入暂存），同轮紧接 `loadActive()` → `loadInitial()`；各面板 `load()` 的幂等门（`if (state.loading) return`、`if (!force && state.versions !== null) return`）读到 reset 之前的旧状态而直接跳过请求。flush 后 reset 生效，面板只剩清空后的探测态。

## 2. 修法：把加载挂到写入落定后的响应 effect 上

不引入定时器、轮询或硬编码延迟；以信号序号表达「重新加载」意图，由 `createEffect` 的 effect 阶段在写入提交后发起真实 invoke。

| 文件 | 改动 |
| --- | --- |
| `web/src/views/appdeploy/useAppDeploy.ts` | 新增 `probeSeq` 信号与 `createEffect(() => availability() === 'ready' ? probeSeq() : -1, trigger => { if (!alive() \|\| trigger < 0) return; void apps.reload(); void jobs.reload(); void templates.reload() })`；`init()` 只做 `setPlugins(list)` + `setProbeSeq(n => n + 1)`，不再同轮调分区 `reload()`；探测失败仍保持未知态并给可操作错误，不发 invoke；「刷新」递增序号即可重发。 |
| `web/src/views/runtimes/controller.ts` | 新增 `reloadSeq` 信号与 `createEffect(() => `${active()}:${availability[active()]}:${reloadSeq()}`, key => ...)`，仅在当前 tab 对应插件为 `ready` 时调 `runtimes[tab.id].loadInitial()`；`select()` 只 `setActive(id)`；`refresh()` 先 `runtime.reload()` 再 `setReloadSeq(n => n + 1)`，保证 effect 在 reset 提交后执行；移除已无需要的 `loadActive` 接口；`disposed` 保护卸载后不加载。 |
| `web/src/views/runtimes/index.tsx` | `onSettled` 只调用 `void c.loadPlugins()`，移除 `.then(() => c.loadActive())`，由控制器的响应 effect 接管首访与切 tab 加载。 |

既有错误降级、空态 / 加载态、44px 触摸目标、深浅色令牌与 G-33 A4 / A5 判据均未改动；新增文案为零，未引入禁用词「实例 / 生命周期 / capability / revision」。

## 3. 宿主静态门禁

| 命令 | 结果 | 退出码 |
| --- | --- | ---: |
| `bash scripts/usability-check.sh --no-run-tests` | `0 pass, 280 warn, 0 fail, 282 unverified`（A4 两视图零新增命中，280 条均属存量豁免） | 0 |
| `bash scripts/docs-check.sh` | `5 pass, 1 warn, 0 fail`（仅 docs/*.md 存量行数 WARN） | 0 |

## 4. VM 内构建与隔离起服（日志见 [vm-build-serve.log](evidence/ubuntu-noble/kore-ffv1/vm-build-serve.log)、[vm-serve.log](evidence/ubuntu-noble/kore-ffv1/vm-serve.log)）

- 自命名临时域 `kore-ffv1`：Ubuntu 24.04.5 LTS（kernel `6.8.0-147-generic`）、4 vCPU / 4096 MiB、libvirt default NAT `192.168.122.19`、qcow2 overlay `30G` 基于 `/mnt/data/vm/kore-evidence/noble.img`、cloud-init NoCloud seed + 一次性 ed25519 key。
- 工具链（[vm-toolchain.log](evidence/ubuntu-noble/kore-ffv1/vm-toolchain.log)）：Go `go1.26.8 linux/amd64`、Node `v24.21.0`、pnpm `12.26.0`、Playwright `1.65.1` + Chromium Headless Shell `159.0.8154.6`（build `1255`，`install-deps chromium` 已装系统库）。
- 快照（[03-snapshot.txt](evidence/ubuntu-noble/kore-ffv1/03-snapshot.txt)）：`796080748 B` / `10882` 成员 / sha256 `9e176b8b896396da269d51d3b2e8ecedb50118bbab2ae72766c8414c8309e635`；排除 `.verify-gocache*`、`.verify-gomodcache`、`.tmp`、`.screenshots`、`.agents/verify/screenshots`、`*/.git`、`*/node_modules`、`*/web/dist`、`*/dist-legacy`、`kore/data`、`kore/config`；**未排除 `*/config`**，VM 内 `kore/internal/core/config/config.go` 等 25 个内核配置文件实存。
- 四项前端门禁全 exit 0：`pnpm -C web install --frozen-lockfile`、`pnpm -C web test`（**135/135 pass**，31 suites）、`pnpm -C web run build`（`tsc -b && vite build`，521 modules）、`bash scripts/frontend-check.sh`（首屏 gzip `70261 B ≤ 307200 B`，无漂移告警）。随后 `make build` 产出 `bin/kored`（`kored 0.2.0 / 协议 kore.plugin.v1`），内含本次修复后的 `web/dist`，确保浏览器实访打到的是修复版前端。
- 隔离 kored：配置 `/tmp/kore-ffv1/config.yaml`（0600），`server.addr=127.0.0.1:18890`、`socket=/tmp/kore-ffv1/run/kore.sock`，state / log / run / index 全落 `/tmp/kore-ffv1/`；`GET /-/healthz` 200、`/api/v1/system/info` 回读 `version=0.2.0` 与隔离路径；管理员口令随机生成、明文仅存 VM 内 `/tmp/kore-ffv1/secret.env`（0600），用完随 VM 销毁。
- 离线 CLI 单包安装并启用四个插件（均 exit 0 / enable 200）：`app-deploy 0.4.4`、`runtime-node 0.4.3`、`runtime-php 0.4.1`、`runtime-python 0.5.2`。

## 5. Playwright 真实请求与帧证据

完整网络与断言记录见 [verify-log.json](evidence/ubuntu-noble/kore-ffv1/verify-log.json)，执行输出见 [vm-playwright.log](evidence/ubuntu-noble/kore-ffv1/vm-playwright.log)。全部实访 `0 pageerror`、`0 requestfailed`；7 张帧 `scrollWidth == innerWidth`（桌面 1440、手机 390，横向溢出 0），sha256 见 [08-image-sha256.txt](evidence/ubuntu-noble/kore-ffv1/08-image-sha256.txt)。

| 场景（均未手点「刷新 / 重新探测」，除末行外） | 自动发出的真实请求与状态 | 帧证据 |
| --- | --- | --- |
| appdeploy 桌面 / 手机首访（`#/sites/appdeploy?section=appdeploy`） | `/api/v1/plugins` 200 → `app-deploy.list` **501**（VM 无 Docker CLI 的正常业务返回）、`app-deploy.jobs` **200**、`app-deploy.templates` **200**；`hasLoadingStuck=false`，渲染 9 张模板卡、缺 Docker CLI 白话错误 + 重试、任务空态 | [桌面 1440×1665](evidence/ubuntu-noble/kore-ffv1/appdeploy-firstvisit-desktop.png)、[手机 390×3971](evidence/ubuntu-noble/kore-ffv1/appdeploy-firstvisit-mobile.png) |
| runtimes Node 首访（`#/sites/runtimes`） | `/api/v1/plugins` 200 → `runtime-node.versions` / `doctor` / `guard.list` / `ext.list` 全 **200** | — |
| 切 PHP tab 首访（未点「重新探测」） | `runtime-php.versions` / `doctor` / `guard.list` / `ext.list` 全 **200**；`notStuck=true`、`hasRealContent=true`（未检测到 PHP + 安装命令 + 健康检查 4 失败 1 警告） | [桌面 1440×2053](evidence/ubuntu-noble/kore-ffv1/runtimes-php-firstvisit-desktop.png)、[手机 390×2465](evidence/ubuntu-noble/kore-ffv1/runtimes-php-firstvisit-mobile.png) |
| 切 Python tab 首访（未点「重新探测」） | `runtime-python.versions` / `doctor` / `guard.list` / `venv.list` / `ext.list` 全 **200**；`notStuck=true`、`hasRealContent=true` | [桌面 1440×2765](evidence/ubuntu-noble/kore-ffv1/runtimes-python-firstvisit-desktop.png)、[手机 390×4092](evidence/ubuntu-noble/kore-ffv1/runtimes-python-firstvisit-mobile.png) |
| 切回 Node 后点「重新探测」 | `runtime-node.versions` 请求数 `1 → 2`，`doctor` / `guard.list` / `ext.list` 同步重发且全 **200**；面板有真实数据、`notStuck=true` | [桌面 1440×1983](evidence/ubuntu-noble/kore-ffv1/runtimes-node-redetect-desktop.png) |

预期降级（非缺陷）：登录前 `/api/v1/system/info` 401、未装 `monitor` 插件的顶栏探针 `monitor.system` 404、缺 Docker CLI 的 `app-deploy.list` 501，前端均渲染可操作错误态。

## 6. 未验证项与边界声明

- **写动作全部未点**：应用部署 / 上传 / 升级 / 启停、Node / PHP / Python 的扩展安装、守护增删、venv 创建等写链路未执行；本轮只验证只读首访 / 切 tab / 重新探测的时序修复。
- **环境依赖未装**：VM 未装 Docker CLI 与 php-cli，`app-deploy.list` 为 501 错误态、PHP 为「未检测到 PHP」引导态；有真实 Docker / PHP 时的列表与版本内容未验证。
- **手机触摸目标 ≥44px**：本轮核对独立 `390×844` context 与无横向溢出，未逐个 DOM 量测触摸目标尺寸；44px 样式令牌未改。
- **G-29 运行态写边界**：未改动宿主 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`、未重启宿主 8787 主实例；所有构建、起服、安装与抓帧均在 VM `kore-ffv1` 隔离实例内完成。
- **G-30 明文凭据**：口令只存 VM 0600 临时文件，报告与证据中一律不出现明文。
- **清理**：VM `kore-ffv1` 已 `virsh destroy` + `virsh undefine --remove-all-storage` 销毁；宿主 `.tmp/kore-ffv1/`（overlay / seed / 一次性 key / 快照 / 临时脚本 / 日志）已删除，`virsh list --all` 仅余原有 `tiny10-live` / `win11-live` 两个关闭域；工作区不留一次性脚本。
