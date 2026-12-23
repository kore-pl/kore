> 状态: 已完成（G-28 证据齐备）· 里程碑: M5 · 依据 ADR-0081 S2/S3 · 结论以正文为准
> 归属: panel-web-g28（独立 verifier，G-09；未参与实现）· 日期: 2026-12-23 · gate: G-07 / G-28 / G-29
> Timeline: tree `tree-55511702ab6ffe3f` · tasks: verify

# 0018 · G-28 双端截图验收：Web 管理面板（`kore-plugin-panel-web`）

## 0. 结论先行

**PASS（G-28 证据齐备）。** 在临时 Ubuntu 24.04 VM 的隔离 `kored` 实例（`127.0.0.1:18893`）上，用真实 Chromium 完成 10 个指定页面 + 登录页的双端截图，共 **22 张**：

- **桌面 context 1440×900、手机 context 390×844，各自独立 `browser.newContext()`**，手机不是桌面图缩放：手机 22/22 张实测精确 `390×844`，桌面 11/11 张宽 `1440`、高 ≥900（full-page）。
- **零未捕获 JS 异常**（`pageerror` 全空）、**零静态资源 404**；console error 只来自未安装插件的 API 404（预期降级）与登录前的一次 401（预期）。
- 面板契约正常：`panel-web.manifest` 返回 `panel.ui.v1`，`system/info.panel.entry_url = /plugin-assets/panel-web@0.1.0/index.html`。
- 一个产品级发现：**面板入口未登录返回 401，首次登录页只能从主壳 `/` 进入**（§8.1）。任务卡写的「打开面板入口 → 登录页截图」在现状下不成立，本轮按可行路径取证并如实记录。
- VM `kore-pwg28` 已关机并清理覆盖盘 / seed / 临时 key，工作目录 `.g28-vm` 已删除（§10）。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/{kore,kore-plugin-panel-web}`（含未提交改动） |
| 快照时间 | `2026-12-23 17:22 +08:00`（Asia/Shanghai） |
| `kore` 快照 | `kore-snapshot.tar.gz`，sha256 `e36e096785475e3320e73866c93a1d3ee93208751201d40b88a279196ead05d1` |
| `panel-web` 快照 | `panel-web-snapshot.tar.gz`，sha256 `3410c10db5da47c5dc1a41979496697b395022070ad792bd4bda65213ddfc7d1` |
| 传输校验 | VM 内 `sha256sum` 与宿主逐字一致后解包（`RE_EXTRACT_OK`） |
| 排除 | 任务指定：`.git`、`node_modules`、`.verify-gocache*`、`dist`；另按 G-29 / 体积排除运行态与缓存：`web/node_modules`、`web/dist`、`.agents/verify`、`data`、`logs`、`run`、`bin`、`dist-legacy`、`.kore-local*`、`.tmp*`、`.screenshots`、`go.work*` |

> 过程透明：第一次打包用了未锚定的 `--exclude=logs`，把 `web/src/views/logs/` 也排除了，VM 内 `tsc` 因此报 `TS2307`。改用锚定到仓根的 `./logs` 等规则重新打包并重传，最终 sha256 为上表值；这不是源码问题。

## 2. 环境

### 2.1 VM

| 项 | 值 |
| --- | --- |
| VM | `kore-pwg28`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB |
| 虚拟化 | `/mnt/data/vm/kore-evidence/noble.img`（只读 backing）+ 30G qcow2 覆盖层；cloud-init NoCloud seed（用户 `kore` + sudo NOPASSWD + 一次性 ed25519 key）；`qemu-system-x86_64`，**QEMU TCG（宿主无 `/dev/kvm`）**，user 网络 `hostfwd 22222→22` |
| 说明 | 未用 libvirt，未触碰宿主上其它运行中的 VM；VM 文件全在宿主工作区临时目录，用后删除 |

### 2.2 工具链（VM 内）

| 工具 | 版本 |
| --- | --- |
| Node / npm / pnpm | `v24.21.0` / `11.19.0` / `12.26.0` |
| Go | `go1.26.8 linux/amd64` |
| make / gcc / git | GNU Make 4.3 / gcc 13.3.0 / git 2.43.0 |
| Playwright | `1.66.1` |
| Chromium | `chromium-1260` = **Google Chrome for Testing 161.0.8219.4**（headless） |

### 2.3 构建（VM 内，完整日志 [`03-vm-build.log`](evidence/ubuntu-noble/panel-web-g28/03-vm-build.log)）

| 产物 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 面板前端 | `pnpm -C web install --frozen-lockfile && pnpm -C web run build`（`tsc -b && vite build`） | 0 | `web-dist/` 产出 |
| 面板插件 | `make build` | 0 | `bin/panel-web` 3,580,066 B |
| 面板 dist | `make dist` | 0 | `dist/panel-web-0.1.0.tar.gz` 2,210,618 B，sha256 `0f889488dfaba1bee10f44fc06d05a6e33de9237b17a453f2ff2c9deee58edd1`（与 S2 报告一致，可复现） |
| kore | `make build` | 0 | `bin/kored` 13,840,546 B；`kored version` → `0.1.20` / `kore.plugin.v1` |

> 与 S2 同源的 VM 内临时手段：面板仓 `go.mod` 依赖的 `pkg/pluginapi v0.6.3` 尚未推到远端，VM 副本内执行 `go mod edit -replace github.com/pengtang1024/kore/pkg/pluginapi=../kore/pkg/pluginapi`；该 replace 只存在于 VM，未入库、未进 dist。

## 3. 隔离实例（G-29）

| 项 | 值 |
| --- | --- |
| 配置 | `/tmp/kore-pwg28/config/config.yaml`（`admin_password_hash: ***`） |
| state / run / log / index | `/tmp/kore-pwg28/{state,run,log,index}`（全在 VM 的 `/tmp`） |
| 端口 | `127.0.0.1:18893`（不碰宿主 8787） |
| 进程 | `kored` 以 root 由 systemd unit `kore-pwg28` 运行（插件降权到 `kore-panel-web` 需要 root）；`kore ready ... addr=127.0.0.1:18893` |
| 配置要点 | `panel.web_plugin_ids: [panel-web]`、`panel.default_entry: shell`、`resources.enforce: false` |
| 管理员口令 | 18 位随机，只写 VM `/tmp/kore-pwg28/admin.pw`（0600），报告与证据一律 `***` |
| 插件索引 | 宿主 `kore-plugins/index` 只读副本，商店实测 27 个插件 |
| panel-web | `0.1.0`，`state=ready`、`enabled=true`、`web.entry=web/index.js` |
| 入口 | `GET /api/v1/system/info` → `panel.entry_url=/plugin-assets/panel-web@0.1.0/index.html` |
| 资产鉴权 | 带会话 `200 text/html; charset=utf-8`；未登录 `401`（两轮一致） |

本轮**未改动主实例运行态配置**：宿主 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 均未触碰。

## 4. 逐页结果

判据：`#app-view .app-view` 有子节点且无残留 `aria-busy`，等待就绪后 500ms 截图；每页独立加载（`about:blank` → 目标 URL）。`pageerror` / console error / HTTP≥400 为每端各计。

| # | 页面 | 路由 | 桌面实测 | 手机实测 | pageerror | console error | HTTP≥400 | 判定 |
| ---: | --- | --- | --- | --- | ---: | ---: | --- | --- |
| 0 | 登录页 | 主壳 `/` | 1440×900 | 390×844 | 0 | 2 | 401 ×1（`system/info`，登录前预期）+ 404 ×1（`monitor.system`，插件未装） | 可用 |
| 1 | 概览 | `#/dashboard/dashboard` | 1440×1542 | 390×844 | 0 | 1 | 404 ×1（`monitor.system`） | 可用 |
| 2 | 商店 | `#/store/store` | 1440×1313 | 390×844 | 0 | 0 | — | 可用 |
| 3 | 插件管理 | `#/store/plugins` | 1440×1148 | 390×844 | 0 | 0 | —（SSE `/api/v1/events` 导航时 abort，预期） | 可用 |
| 4 | 设置 | `#/settings/settings?section=settings` | 1440×5712 | 390×844 | 0 | 0 | — | 可用 |
| 5 | 网站 | `#/sites/sites?section=sites` | 1440×900 | 390×844 | 0 | 0 | — | 占位（空态） |
| 6 | 文件 | `#/files/files` | 1440×900 | 390×844 | 0 | 2 | 404 ×2（`file.list` / `file.trash.list`） | 占位（空态） |
| 7 | 数据库 | `#/db/db?section=db` | 1440×900 | 390×844 | 0 | 0 | — | 占位（空态） |
| 8 | 监控 | `#/monitor/monitor?section=monitor` | 1440×900 | 390×844 | 0 | 2 | 404 ×2（`monitor.config.get` / `monitor.system`） | 占位（空态） |
| 9 | 终端 | `#/terminal/terminal` | 1440×900 | 390×844 | 0 | 0 | — | 占位（空态） |
| 10 | 安全（防火墙） | `#/security/network?section=firewall` | 1440×900 | 390×844 | 0 | 1 | 404 ×1（`firewall.status`） | 占位（空态） |

- 所有页面均渲染出真实 UI（标题、导航、空态/数据卡片），无白屏、无黑图；抽查了登录页、概览桌面、概览手机、商店桌面、插件管理桌面、终端手机共 6 张，内容与声明一致。
- 桌面高度是 full-page 文档高度（概览 1542、商店 1313、插件 1148、设置 5712）；手机均为 390×844 视口截图，页面内部可滚动（文档高 844–13611）。
- 手机端布局是独立响应式渲染：例如概览为单列堆叠 + 汉堡导航，不是桌面图缩放。

## 5. console / 网络错误判定

完整明细 [`07-console-network.json`](evidence/ubuntu-noble/panel-web-g28/07-console-network.json)。

| 类别 | 数量 | 判定 |
| --- | ---: | --- |
| `pageerror`（未捕获 JS 异常） | **0** | PASS |
| 静态资源 404（`index*.js` / `*.css`） | **0** | PASS（两轮重拍后；第一轮的 `ERR_ABORTED` 是 `goto`+`reload` 双导航造成的采样伪影，已改为独立加载） |
| API 404：插件未安装 | 每端 6 条（`monitor.system`、`monitor.config.get`、`file.list`、`file.trash.list`、`firewall.status`） | 预期降级：隔离实例只装了 panel-web；视图显示空态与「去软件商店」 |
| 401：登录前 `system/info` | 每端 1 条 | 预期：登录页本身在未认证态渲染 |
| 502：商店无索引 | 0（修复前 2） | 拷贝 `kore-plugins/index` 后消失，见 §8.2 |
| `requestfailed` | 每端 1 条 `/api/v1/events` `net::ERR_ABORTED` | 预期：SSE 长连接在页面导航时被浏览器中止 |

## 6. 截图清单与实测尺寸

命名按任务卡：`panel-web-<page>-desktop-20261223.png` / `panel-web-<page>-mobile-20261223.png`，存放于 `kore/.agents/verify/screenshots/`（22 张）。实测尺寸用 `file` 读取 PNG 头，清单与 sha256 见 [`11-screenshot-manifest.txt`](evidence/ubuntu-noble/panel-web-g28/11-screenshot-manifest.txt)：

| 页面 | desktop | mobile |
| --- | --- | --- |
| login | 1440×900 | 390×844 |
| dashboard | 1440×1542 | 390×844 |
| store | 1440×1313 | 390×844 |
| plugins | 1440×1148 | 390×844 |
| settings | 1440×5712 | 390×844 |
| sites | 1440×900 | 390×844 |
| files | 1440×900 | 390×844 |
| db | 1440×900 | 390×844 |
| monitor | 1440×900 | 390×844 |
| terminal | 1440×900 | 390×844 |
| security | 1440×900 | 390×844 |

- 桌面 11/11 宽 1440（G-28 要求 1440×900 或 1280×800，full-page 高度随内容）；手机 11/11 精确 390×844。
- 两端来自独立 context / viewport，**不是同图缩放**。

## 7. G-28 三问自评

| 页面 | ① 本页解决什么用户问题 | ② 与宝塔 / 1Panel 同类功能的差距 | ③ 当前 |
| --- | --- | --- | --- |
| 登录页 | 用账号 + 口令（按需验证码 / TOTP）进入控制台；错误按类型给「怎么办」 | 宝塔/1Panel 也有验证码与 2FA；这里多了「已自动检测」等易用性标注。差距：面板入口本身不带登录页（§8.1） | 可用 |
| 概览 | 一屏看清主机健康、插件与告警，先知道「现在怎么样」 | 宝塔/1Panel 首屏有实时 CPU/内存/磁盘/网络曲线与软件推荐；这里监控插件未装时内存、负载、历史曲线为「未采集」，只有内核采样（CPU、磁盘、负载）与健康分。健康分 + 待办 + 插件摘要是有价值的结构 | 可用（指标依赖 monitor 插件） |
| 商店 | 浏览 27 个插件、分类筛选、安装 / 离线安装、看已装与可升级 | 宝塔应用商店有详情页、评分、依赖与一键部署；这里以卡片列表 + 筛选 + 安装为主，场景预设显示「未装配」 | 可用 |
| 插件管理 | 看已装插件版本、深度、运行方式、状态，启停 / 详情 / 卸载 UI | 宝塔/1Panel 有逐插件配置项与依赖管理；这里有启停、详情与「独立沙箱」UI 预览，字段齐全，但本环境只有 panel-web 一个可管理对象 | 可用 |
| 设置 | 聚合账户安全、会话、外观、语言、Webhook、系统配置、用户中心等入口 | 宝塔设置含面板 SSL、端口、备份等；这里分组更长（桌面 full-page 5712px），具体条目本轮未逐项交互 | 可用 |
| 网站 | 站点、域名、运行环境、批量操作、应用部署的总入口 | 宝塔/1Panel 有站点列表、建站向导、SSL、伪静态；这里 site 插件未装，只验证到空态与商店引导 | 占位（空态） |
| 文件 | 文件浏览、上传、编辑 | 宝塔有完整文件管理器；这里 file 插件未装，API 404 后显示空态 | 占位（空态） |
| 数据库 | 数据库 / 库表 / 慢查询 / Redis 的统一入口 | 宝塔/1Panel 有一键装库与库表管理；这里 db 插件未装，只渲染空态 | 占位（空态） |
| 监控 | 指标、健康、报表、拓扑、磁盘分析、日志、进程、服务 | 宝塔有实时监控图表；这里 monitor 插件未装，指标区 404 后降级 | 占位（空态） |
| 终端 | Web 命令行 | 宝塔/1Panel 有 WebSSH；这里 terminal 插件未装，空态提供「去软件商店」 | 占位（空态） |
| 安全（防火墙） | 防火墙、WAF、SSH Guard、DNS、网络、SSL、完整性等安全面 | 宝塔安全页有端口规则、SSH 端口、fail2ban；这里 firewall 插件未装，只渲染空态 | 占位（空态） |

## 8. 失败与回派建议

### 8.1 面板入口未登录 401，登录页只能从主壳进入（产品级发现）

- **事实**：`GET /plugin-assets/panel-web@0.1.0/index.html` 未登录两轮均 **401**（`preLoginEntry.status=401`）；`internal/core/httpapi/middleware.go` 明确要求 `/plugin-assets/*` 有会话，且该行为在 ADR-0081 S1 判据里是刻意的。面板自己的 `Login` 视图只有在已加载面板后会话失效时才可达。
- **影响**：任务卡设想的「打开面板入口 → 登录页 → 登录」路径不成立；首次使用者必须先访问主壳 `/` 登录。面板作为「第二种 UI」的入口体验多一步，且面板登录页在首次路径上是死路。
- **建议**：回派 S1/S3 owner 或 lead 决定——(a) 未登录访问面板 HTML 入口时 302 到主壳登录页（保持 API 401）；或 (b) 只对 `index.html` 放行、其余资产与 API 仍 401；或 (c) 维持现状但在 ADR / 文档写明首次登录必须走主壳。本轮不擅自改代码。

### 8.2 商店无索引时 502（已在本轮消除，建议补错误态）

- 隔离实例 `index_dir` 为空时，`/api/v1/store/presets` 与 `/store/plugins` 返回 **502**，商店页只在 console 里报错。拷入 `kore-plugins/index` 后商店正常显示 27 个插件。
- 建议商店视图对 `E_UPSTREAM` 给可操作提示（「索引不可用，检查 paths.index_dir」），而不是依赖 console。回派商店视图 owner。

### 8.3 其余 404 是预期降级，不记缺陷

未安装插件的 API 404 已在各页以空态 / 提示呈现；如果要让这些页面「有数据」，需要另装对应插件，属于后续功能验证而不是 UI 缺陷。

## 9. 未验证项

1. **插件承载的真实功能**：隔离实例只装了 panel-web；site / file / db / monitor / terminal / firewall 等只验证了空态，没有验证列表、表单、读写。
2. **写操作**：没有点「安装」、没有改设置、没有上传文件或开终端（会改变隔离实例状态）。
3. **手机可用性度量**：触摸目标 ≥44px、横向溢出、字号对比度未逐元素量测，只验证了布局渲染与尺寸。
4. **深色主题 / 英文文案**：未在本轮面板里覆盖。
5. **浏览器矩阵**：仅 Chromium 161；Firefox / WebKit 未验。
6. **面板自己的 Login 视图**：只在会话失效时出现，本轮没有刻意制造过期会话，未单独截图。
7. **长时运行**：SSE、长任务、多 tab 并发未做长时观察。
8. **面板仓首屏预算**：`make frontend` 是 kore 仓门禁，面板仓未复制该脚本，未复跑。
9. **TCG 计时不代表宿主性能**：VM 无 KVM，构建/截图耗时含 QEMU 仿真开销；功能结论不受影响。

## 10. 证据索引与 VM 清理

- 证据目录：[`evidence/ubuntu-noble/panel-web-g28/`](evidence/ubuntu-noble/panel-web-g28/)
  - `00-vm-create.log`（qemu 参数）、`01-toolchain-install.log`、`02-source-snapshot-sha256.txt`
  - `03-vm-build.log`、`04-vm-instance.log`、`05-playwright-install.log`、`06-playwright-run.log`
  - `07-console-network.json`、`08-vm-facts.log`、`09-vm-api.log`、`10-kored.log`
  - `11-screenshot-manifest.txt`、`12-vm-cleanup.log`
  - 可复现脚本：`vm-build.sh`、`vm-instance.sh`、`panel-g28.mjs`
- 截图：[`kore/.agents/verify/screenshots/`](../../verify/screenshots/) 中 22 张 `panel-web-*-20261223.png`。
- 清理：kored unit `kore-pwg28` 停止 → guest poweroff → qemu 后台任务结束 → 删除工作区临时目录 `.g28-vm`（覆盖盘、seed、SSH key、快照与中间日志）。宿主只保留证据与截图。
