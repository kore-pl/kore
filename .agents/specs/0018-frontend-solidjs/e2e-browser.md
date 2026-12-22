---
title: "ADR-0080 阶段1 浏览器 E2E（G-28 双端截图）：登录→11 视图→退出登录全绿，零未捕获 JS 异常"
date: 2026-12-23
owner: e2e-browser（独立 verifier，G-09；未参与实现）
gate: G-07 / G-28 / G-29
status: PASS（浏览器级 E2E；插件功能未验证项见 §9）
---
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

# 0018 主壳 SolidJS 重构 · 浏览器 E2E 验证（e2e-browser）

> Timeline：tree `tree-55511702ab6ffe3f` · tasks `verify`。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) §7、[conventions](../conventions.md)、[AGENTS](../../../AGENTS.md) G-07 / G-28 / G-29，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码 / 文档（本报告与证据目录除外）；未 commit / push；未碰宿主运行态（未动 `.kore-local*`、8787、`bin/kored`）；未装宿主系统包；临时管理员口令只存在于 VM 的 `/tmp` 隔离实例，报告与证据一律 `***`。

## 0. 结论先行

**PASS。** 在临时 Ubuntu 24.04 VM 的隔离 kore 实例（`127.0.0.1:18890`，独立 config/state/run/log）上，用真实 Chromium 完成「打开 `/` → 登录页 → `admin` + 临时口令登录 → 概览 → 商店 → 插件管理 → 设置 → 网站 → 文件 → 数据库 → 监控 → 终端 → 安全 → 账户中心退出登录 → 回登录页」全路径：

- **11 个桌面场景 + 3 个手机场景全部渲染成功**（`ready=true`），无一白屏、无死循环；
- **零未捕获 JS 异常**（`pageerror` 全空）；console error 仅来自预期的 API 401/404（未登录探测、未安装插件的 `invoke`），**无任何静态资源 404**；
- 桌面截图均 1440 宽、高 ≥900（full-page）；手机截图精确 390×844（独立 context / viewport，非同图缩放）；
- 退出登录后**确实回到登录页**（`#kore-password` 出现）。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（含未提交改动；不是 `git archive`） |
| 快照时间 | `2026-12-23T00:11:17+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot.tar.gz`（234,167,253 字节） |
| sha256 | `e86b9326a285c6552f8eefd7fcac13d9ad8529f9aacb03c08c29ba467d80e7fa` |
| 传输校验 | VM 内 `sha256sum` 与宿主逐字一致；`tar -xzf` 到 `~/kore`，`EXTRACT_EXIT=0` |
| 排除 | 任务指定：`.git`、`web/node_modules`、`web/dist`、`.verify-gocache*`；另按 G-29 / 体积排除根级运行态与 scratch：`.tmp`（11 GiB 并行 scratch）、`.kore-local*`、`data`、`logs`、`run`、`bin` |

> 快照是共享工作树的瞬时状态；00:11:17 之后其它并行 agent 的改动不在本次结论内。
> 本轮 VM 内 `make build` 重新生成 `web/dist`，未使用宿主产物。

## 2. 环境

### 2.1 VM

| 项 | 值 |
| --- | --- |
| VM | `kore-e2e1`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.143` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，`VIRT_INSTALL_EXIT=0` |

### 2.2 工具链（VM 内）

| 工具 | 版本 | 来源 / 校验 |
| --- | --- | --- |
| Node | `v24.21.0` | nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK` |
| npm | `11.19.0` | 随 Node |
| pnpm | `12.26.0` | GitHub release standalone tarball |
| Go | `go1.26.8 linux/amd64` | go.dev 官方 tarball，sha256 `d0f743b3…` 校验 `OK` |
| make / gcc / git | 4.3 / 13.3.0 / 2.43.0 | Ubuntu 24.04 apt |
| Playwright | `1.66.1` | `npm install playwright@latest`（VM 内 scratch `/tmp/e2e`） |

### 2.3 浏览器版本

| 项 | 值 |
| --- | --- |
| 浏览器 | **Chromium 161.0.8219.4**（Chrome for Testing，Playwright `chromium v1260`，含 headless shell） |
| 安装命令 | `./node_modules/.bin/playwright install --with-deps chromium`（另跑一次 `playwright install chromium`） |
| 运行方式 | headless，Chromium 由 Playwright 拉起；桌面 / 手机各自独立 `browser.newContext()`，`deviceScaleFactor=1` |

## 3. 构建与隔离实例（G-29）

### 3.1 构建（VM 内 `~/kore`）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变 |
| 2 | `make build`（含 `pnpm -C web run build` + `go build`） | **0** | `✓ built in 433ms`；`[OK] Vite 构建完成`；`[OK] 构建完成: ./bin/kored` |

`bin/kored` 13,766,818 字节；`kored version` → `kored 0.1.20` / `协议 kore.plugin.v1`。

### 3.2 隔离实例

| 项 | 值 |
| --- | --- |
| 配置 | `/tmp/kore-e2e/config.yaml`（0600） |
| state / run / log | `/tmp/kore-e2e/state`、`/tmp/kore-e2e/run`、`/tmp/kore-e2e/log`（全在 `/tmp`） |
| 端口 | `127.0.0.1:18890`（不碰宿主 8787） |
| 插件索引 | 宿主 `kore-plugins/index` 只读副本 → VM `~/kore-plugins/index`（商店显示 27 个插件，说明验签通过） |
| 管理员口令 | 随机生成 18 位，仅写入 VM `/tmp/kore-e2e/admin.pw`（0600）；`kored admin-password --set --stdin` 写哈希（`***`） |
| 进程 | PID 9479，日志末行 `kore ready ... addr=127.0.0.1:18890` |

HTTP 前置检查（全部符合预期）：

| URL | HTTP |
| --- | ---: |
| `/-/healthz` | **200** |
| `POST /api/v1/auth/login`（`admin` + 临时口令） | **200** `{"authenticated":true,...}` |
| `GET /api/v1/auth/session`（带会话） | **200** |
| `/` | **200** |
| `/assets/index.js` | **200** |
| `/assets/index.css` | **200** |

> 本轮**未改动主实例运行态配置**：`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `bin/kored` 均未触碰；所有写入都在 VM 的 `/tmp` 内。

## 4. 逐视图结果（桌面 1440×900 · full-page）

判据：`ready` = `.app-view` 有子节点且无残留 loading；`空态 / 错误态` 为 `.kore-empty-state` / `.kore-error-state` 计数；`JS` 为 pageerror 数（console 资源错误另列）。

| 视图 | 路由 | 渲染 | 空态 | 错误态 | JS 异常 | console/网络错误 | 截图 |
| --- | --- | --- | ---: | ---: | ---: | --- | --- |
| 登录页 | `/` | ✅ | – | – | 0 | 401 `GET /api/v1/system/info`（未登录探测，预期） | `login-desktop-20261223.png` |
| 概览 | `#/dashboard` | ✅ | 0 | 0 | 0 | 404 `POST /api/v1/invoke/monitor/monitor.system`（监控插件未装，已降级） | `dashboard-desktop-20261223.png` |
| 软件商店 | `#/store` | ✅ | 0 | 0 | 0 | 无 | `store-desktop-20261223.png` |
| 插件管理 | `#/store/plugins` | ✅ | 1 | 0 | 0 | `GET /api/v1/events` ERR_ABORTED（SSE 离开视图时中止，预期） | `plugins-desktop-20261223.png` |
| 设置 | `#/settings` | ✅ | 0 | 0 | 0 | 无 | `settings-desktop-20261223.png` |
| 网站 | `#/sites` | ✅ | 0（2 panels，内联引导空态） | 0 | 0 | 无 | `sites-desktop-20261223.png` |
| 文件 | `#/files` | ✅ | 1 | 0 | 0 | 404 `file.list` / `file.trash.list`（文件插件未装） | `files-desktop-20261223.png` |
| 数据库 | `#/db` | ✅ | 1 | 0 | 0 | 无 | `db-desktop-20261223.png` |
| 监控 | `#/monitor` | ✅ | 1 | 0 | 0 | 404 `monitor.config.get` / `monitor.system`（监控插件未装，已降级） | `monitor-desktop-20261223.png` |
| 终端 | `#/terminal` | ✅ | 1 | 0 | 0 | 无 | `terminal-desktop-20261223.png` |
| 安全（网络边界→防火墙） | `#/security/network` | ✅ | 1 | 0 | 0 | 404 `firewall.status`（防火墙插件未装） | `security-desktop-20261223.png` |
| 退出登录后 | `#/settings/user-center` → 登录页 | ✅ | – | – | 0 | 无 | `logout-desktop-20261223.png` |

一级导航在全部视图中恒为 **10 项**（G-33 A6 的「一级菜单 ≤10」不被破坏）。

## 5. 手机端结果（独立 context，390×844，非 full-page）

| 视图 | 渲染 | 截图 | 实测 |
| --- | --- | --- | --- |
| 登录页 | ✅ | `login-mobile-20261223.png` | 390×844 |
| 概览 | ✅ | `dashboard-mobile-20261223.png` | 390×844 |
| 软件商店 | ✅ | `store-mobile-20261223.png` | 390×844 |

手机端由独立 `browser.newContext({viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:1})` 渲染，**不是**桌面图缩放。

## 6. console / 网络错误明细与判定

完整原始记录见 [10-console-network-errors.md](evidence/ubuntu-noble/e2e-browser/10-console-network-errors.md)。

| 类别 | 数量 | 判定 |
| --- | ---: | --- |
| `pageerror`（未捕获 JS 异常） | **0** | PASS |
| console error | 9（桌面：登录 401 ×1、概览 404 ×1、文件 404 ×2、监控 404 ×2、安全 404 ×1；手机：登录 401 ×1、概览 404 ×1） | 全部是浏览器对**预期 API 响应**的资源加载提示，非应用抛错 |
| HTTP ≥400 | 9 条（即上述 9 条 console 对应的 401/404 响应） | 均由「未登录探测」或「插件未安装」导致，页面已降级为空态/提示，不是白屏 |
| 静态资源 404 | **0** | `index.js` / `index.css` / 懒加载 chunk 全部可取 |
| `requestfailed` | 1（`/api/v1/events` ERR_ABORTED） | 插件管理页 SSE 在离开视图时被主动中止，预期行为 |

> 判定口径：这些 console 行不是「JS error」——它们是 Chromium 对 401/404 响应的统一日志。真正能判前端缺陷的是 `pageerror`（全空）与静态资源 404（全无）。

## 7. 截图清单与实测尺寸（G-28）

`file` 实测（完整清单见 [09-screenshot-manifest.txt](evidence/ubuntu-noble/e2e-browser/09-screenshot-manifest.txt)）：

| 场景 | 桌面 | 手机 |
| --- | --- | --- |
| login | 1440×900 | 390×844 |
| dashboard | 1440×1493（full-page） | 390×844 |
| store | 1440×1174（full-page） | 390×844 |
| plugins | 1440×900 | –（本轮未要求） |
| settings | 1440×4896（full-page） | – |
| sites | 1440×900 | – |
| files | 1440×900 | – |
| db | 1440×900 | – |
| monitor | 1440×900 | – |
| terminal | 1440×900 | – |
| security | 1440×900 | – |
| logout（回到登录页） | 1440×900 | – |

存放目录 `.agents/verify/screenshots/`，命名 `<场景>-desktop-20261223.png` / `<场景>-mobile-20261223.png`。桌面宽必须 1440、高 ≥900；手机必须精确 390×844——两者均满足。已用 `read_image` 逐张目视抽查 login / dashboard / store / terminal / security 的桌面版与 login / dashboard / store 的手机版，内容与截图声明一致，不是黑图或登录页占位。

## 8. G-28 产品定位自评（三问）

> 口径：本轮隔离实例**未安装任何插件**，因此插件承载页只能验证「主壳视图 + 空态 + 出口」。评价「可用 / 占位」时区分「壳」与「插件功能」。

### 8.1 登录页（`login`）

1. **解决什么用户问题**：单管理员本地面板的一次性登录。账号预填并标「已自动检测」，口令框自动聚焦，验证码按需出现，错误分类显示，小白按顺序填即可。
2. **与宝塔 / 1Panel 差距**：宝塔 / 1Panel 有多用户、找回流程、第三方 CAPTCHA、2FA；Kore 是单管理员（G-11 非目标），只做本地图片验证码。当前「清晰分组 + 双端适配」与同类面板基本持平，能力面差距是明确的非目标。
3. **可用还是占位**：**可用**。桌面与手机均真实渲染，登录成功并进入主壳，退出后返回本页。

### 8.2 概览（`dashboard`）

1. **解决什么用户问题**：一眼看清机器健康、插件/告警状态和下一步动作（重新检测、去商店、新建网站、看日志、开终端）。
2. **与宝塔 / 1Panel 差距**：同类首页都给完整系统指标与快捷入口；Kore 在监控插件缺失时只能显示内核基础采样（CPU 总使用率、负载、根分区、主壳内存），内存明细、网络收发、历史曲线均缺失，但页面**如实标注降级原因**并给安装出口。
3. **可用还是占位**：**可用**（健康焦点、降级提示、待办、详情折叠都真实渲染）；指标完整性依赖监控插件，属插件能力而非壳缺陷。

### 8.3 软件商店（`store`）

1. **解决什么用户问题**：发现、搜索、分类浏览并安装插件/预设，是「薄壳 + 插件」产品的核心入口。
2. **与宝塔 / 1Panel 差距**：同类商店有评分、评论、在线更新与一键部署模板；Kore 本轮 27 个插件、分类筛选、分页、生产级/基础级徽标都正常，但「场景预设」显示「预设未装配」（隔离实例未配置预设目录），安装动作本轮未点。
3. **可用还是占位**：**可用**（列表/筛选/分页/徽标真实数据）；安装与预设装配未验证。

### 8.4 插件管理（`#/store/plugins`）

1. **解决什么用户问题**：管理已装插件的启停、升级、设置、ping、卸载。
2. **与宝塔 / 1Panel 差距**：同类有已装列表 + 依赖关系 + 批量升级；本轮是全新实例，只看到「还没有安装任何插件」空态与「去软件商店」出口。
3. **可用还是占位**：**空态可用**；有插件时的管理动作未验证。

### 8.5 设置（`settings`）

1. **解决什么用户问题**：账户与安全、外观语言、系统与网络、内核升级、操作审计、关于信息的统一入口。
2. **与宝塔 / 1Panel 差距**：能力面相近；Kore 是单页长滚动（full-page 4896px），同类多为左侧分组。信息层级清楚，但页面偏长。
3. **可用还是占位**：**可用**（全部区块真实渲染，会话状态显示「会话有效」）。

### 8.6 网站（`sites`）

1. **解决什么用户问题**：填域名一次提交建站，或管理已有站点；高级项收在 SSL / 伪静态。
2. **与宝塔 / 1Panel 差距**：同类站点管理已含建站、SSL、反代、FTP、数据库一键绑定；Kore 依赖「站点」插件，本轮未装，只能看到连接配置、刷新与「还差一步」引导（含一键安装站点插件）。
3. **可用还是占位**：**壳与引导可用**；建站全流程未验证。

### 8.7 文件（`files`）

1. **解决什么用户问题**：浏览、上传、下载、压缩、解压、改权限、移动文件。
2. **与宝塔 / 1Panel 差距**：同类文件管理器功能完整；Kore 依赖文件管理插件，本轮为空态 + 去商店安装 + 重新检查。
3. **可用还是占位**：**空态可用**；真实文件操作未验证。

### 8.8 数据库（`db`）

1. **解决什么用户问题**：MySQL/MariaDB 与 PostgreSQL 的连接、库表浏览、只读 SQL、表结构与慢查询。
2. **与宝塔 / 1Panel 差距**：同类有 phpMyAdmin/Adminer 式管理；Kore 依赖数据库连接插件，本轮为空态。
3. **可用还是占位**：**空态可用**；连接与查询未验证。

### 8.9 监控（`monitor`）

1. **解决什么用户问题**：实时看 CPU、负载、运行时长、磁盘与主壳自身资源，异常时能进一步体检 / 看报告 / 拓扑。
2. **与宝塔 / 1Panel 差距**：同类有历史曲线、网络/温度/进程明细；Kore 无监控插件时只有内核采样与逐项「需监控插件」标注，页面主体仍然完整可读。
3. **可用还是占位**：**可用（基础级）**；详尽指标依赖监控插件。

### 8.10 终端（`terminal`）

1. **解决什么用户问题**：在浏览器里直接打开服务器命令行。
2. **与宝塔 / 1Panel 差距**：同类内置 Web 终端；Kore 由「终端」插件提供，本轮未装，显示「终端插件未安装 + 去软件商店」。
3. **可用还是占位**：**空态可用**；真实终端会话未验证。

### 8.11 安全（`security` → 网络边界 → 防火墙）

1. **解决什么用户问题**：集中管理防火墙、WAF、SSH 防护、DNS、网络、证书、完整性。
2. **与宝塔 / 1Panel 差距**：同类安全页多为防火墙 + 证书 + SSH 三项；Kore 的分区结构更细（3 个 tab、5+ 分区），但本轮防火墙插件未装，只验证了分区切换与空态。
3. **可用还是占位**：**壳与空态可用**；策略读写与执行未验证。

## 9. 未验证项

- **插件承载视图的真实功能**：本实例未安装任何插件，网站 / 文件 / 数据库 / 终端 / 安全（防火墙）/ 监控增强 / 插件管理的有数据态均未验证；只验证了主壳渲染、空态与出口。
- **商店安装动作**：未点击「安装」（会在隔离实例产生状态变更），安装 / 升级 / 卸载 / 预设装配未验证。
- **移动端覆盖**：按任务要求只拍 login / dashboard / store 三景；plugins / settings / sites / files / db / monitor / terminal / security 的手机端未验证。
- **主题与语言**：只测默认浅色 + 中文；深色主题、英文 locale 未验证。
- **登录失败态**：未触发验证码 / 限速 / 错误口令（只用正确口令登录一次）；相关 UI 见既有 `account-t5-ui.md`。
- **首登改密**：用 CLI 设定已知口令，`must_change_password=true` 只表现为可关闭横幅（非阻断），改密流程本身未执行。
- **浏览器矩阵**：仅 Chromium 161；Firefox / WebKit 未验证。
- **长时运行**：SSE、长任务、多 tab 并发未做长时观察。
- **`make check` 全门禁**：本轮只做浏览器 E2E；21 段聚合门禁由其它验证卡负责，未在本轮复跑。

## 10. 证据索引

`evidence/ubuntu-noble/e2e-browser/`：

- `00-snapshot.txt`（快照时间 / sha256 / 大小）、`00-vm-create.log`（virt-install）
- `01-vm-info.log`（VM 与 guest 工具链）、`01-vm-toolchain.log`（Node/pnpm/Go 安装与校验）
- `02-transfer.log`（快照传输 + VM 内 sha 对照 + 解压）
- `03-pnpm-install.log`、`04-make-build.log`
- `05-isolated-instance.log`（配置 / 口令 `***` / healthz / login / assets）
- `06-browser-install.log`（Playwright 1.66.1 + Chromium 161.0.8219.4 及系统依赖）
- `07-e2e-run.log`（逐视图汇总）、`07a-kored-during-e2e.log`（实例日志，0 条 ERROR）
- `08-e2e-results.json`（逐视图原始结果：ready / 空态 / 错误态 / console / pageerror / HTTP / requestfailed）
- `09-screenshot-manifest.txt`（`file` 实测宽高）
- `10-console-network-errors.md`（console / 网络错误明细）
- `11-vm-cleanup.log`（VM 销毁与磁盘删除）

截图：`.agents/verify/screenshots/*-20261223.png`（15 张）。

## 11. 清理

VM `kore-e2e1` 在本报告完成后 `virsh destroy` + `virsh undefine --remove-all-storage`，`/mnt/data/vm/kore-e2e1.qcow2` 与本地 scratch（快照、seed、密钥、E2E 脚本）一并删除，日志见 `11-vm-cleanup.log`。隔离实例随 VM 销毁，不留后台进程。
