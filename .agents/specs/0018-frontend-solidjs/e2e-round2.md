> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> 归属: e2e-round2（独立 verifier，G-09；未参与实现）· 日期: 2026-12-23 · gate: G-07 / G-28 / G-29 · 结论: PASS

# 0018 主壳 SolidJS 重构 · 浏览器 E2E 第二轮（e2e-round2）

> Timeline：tree `tree-55511702ab6ffe3f`（收尾迭代轮）。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) §7–§9、[conventions](./conventions.md)、[e2e-browser](./e2e-browser.md)（上一轮）、[AGENTS](../../../AGENTS.md) G-07 / G-28 / G-29，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码 / 文档（本报告、证据目录与截图除外）；未 commit / push；未碰宿主运行态（未动 `.kore-local*`、8787、`bin/kored`）；未装宿主系统包；临时管理员口令只存在于 VM 的 `/tmp` 隔离实例，报告与证据一律 `***`。

## 0. 结论先行

**PASS（浏览器级 E2E）。** 在临时 Ubuntu 24.04 VM 的隔离 kore 实例（`127.0.0.1:18892`，独立 config/state/run/log）上，用真实 Chromium 161.0.8219.4 完成本轮任务：

- **45 个视图 × 双端全部渲染成功**（手机视口 390×844 45/45；桌面视口 1440×900、full-page 高 ≥900 45/45；均 `ready=true`），**零未捕获 JS 异常**（`pageerror` 全空），**零静态资源 404**；
- console error 仅来自「插件未安装」的 API 404（每端 32 条，23 个不同方法），无 401（本轮为已登录会话）、无 `requestfailed`；
- **深色主题**：顶栏切换与设置页分段控件都生效，`<html data-kore-theme="dark" data-kore-effective="dark">`、`localStorage['kore.theme']="dark"`、`color-scheme=dark`，概览/商店/设置三页截图完成；
- **英文态**：`kore_locale=en-US` 后 `<html lang="en-US">`，一级导航与页面标题为英文，导航/标题无裸键名（`bareKeys=[]`）；
- `make frontend` 在指定基线（259 / 77386 / 17001 = 94646 B）下输出 **`[OK] 首屏体积无漂移告警：94646 字节 ≤ 基线+5%（99378）`**。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（含未提交改动；不是 `git archive`） |
| 快照时间 | `2026-12-23T02:38:38+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot.tar.gz`（236,407,678 字节，4713 个成员） |
| sha256 | `cf1c5afa5a813d37ecd34cbb3884d4591837d2de091f10efad64f3663de1ed9d` |
| 传输校验 | VM 内 `sha256sum` 与宿主逐字一致；`tar -xzf` 到 `~/kore`，`EXTRACT_EXIT=0` |
| 排除 | 任务指定：`.git`、`web/node_modules`、`.verify-gocache*`、`web/dist`；另按 G-29 / 体积排除 `web/node_modules` 之外的根级运行态与 scratch：`.tmp*`、`.kore-local*`、`data`、`logs`、`run`、`bin`、`dist`、`.screenshots`（与上一轮同口径） |

> 快照是共享工作树的瞬时状态；02:38:38 之后其它并行 agent 的改动不在本次结论内。
> VM 内 `make build` / `make frontend` 重新生成 `web/dist`，未使用宿主产物。

## 2. 环境

### 2.1 VM

| 项 | 值 |
| --- | --- |
| VM | `kore-e2e2`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.100` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，`VIRT_INSTALL_EXIT=0` |

### 2.2 工具链（VM 内）

| 工具 | 版本 | 来源 / 校验 |
| --- | --- | --- |
| Node | `v24.21.0` | nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK` |
| npm | `11.19.0` | 随 Node |
| pnpm | `12.26.0` | `npm install -g pnpm@12.26.0` |
| Go | `go1.26.8 linux/amd64` | 宿主同版本 Debian 包只读拷贝（`go.mod` 要求 `go 1.26`）；Debian 把 `src`/`pkg/include` 做成符号链接，首次打包漏解引用，补齐后 `go build` 通过（`04a-go-toolchain-retries.log`） |
| make / gcc / git | 4.3 / 13.3.0 / 2.43.0 | Ubuntu 24.04 apt |

### 2.3 浏览器版本

| 项 | 值 |
| --- | --- |
| 浏览器 | **Chromium 161.0.8219.4**（Chrome for Testing，Playwright `chromium v1260`，含 headless shell） |
| Playwright | `1.66.1` |
| 安装命令 | `npm install playwright@1.66.1` + `npx playwright install --with-deps chromium` |
| 运行方式 | headless；手机 / 桌面各自独立 `browser.newContext()`，`deviceScaleFactor=1`；手机 context `isMobile:true, hasTouch:true, viewport 390×844` |

## 3. 构建与隔离实例（G-29）

### 3.1 构建（VM 内 `~/kore`）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变（`Done in 3.1s using pnpm v12.26.0`） |
| 2 | `make build`（含 `pnpm -C web run build` + `go build`） | **0** | `[OK] 构建完成: ./bin/kored`；`bin/kored` 13,766,818 字节；`kored version` → `0.1.20` / `kore.plugin.v1` |

### 3.2 隔离实例

| 项 | 值 |
| --- | --- |
| 配置 | `/tmp/kore-e2e2/config.yaml`（0600，口令哈希 `***`） |
| state / run / log | `/tmp/kore-e2e2/state`、`/tmp/kore-e2e2/run`、`/tmp/kore-e2e2/log`（全在 VM 的 `/tmp`） |
| 端口 | `127.0.0.1:18892`（不碰宿主 8787） |
| 插件索引 | 宿主 `kore-plugins/index` 只读副本 → VM `~/kore-plugins/index`（商店显示 27 个插件，说明验签通过） |
| 管理员口令 | 18 位随机，仅写 VM `/tmp/kore-e2e2/admin.pw`（0600）；`kored admin-password --set --stdin` 写哈希（`***`） |
| 进程 | PID 11281，日志末行 `kore ready ... addr=127.0.0.1:18892` |

前置检查：`GET /-/healthz` → **200**；登录（`admin` + 临时口令）→ 主壳（Playwright 实测，见 §4）。

> 本轮**未改动主实例运行态配置**：`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `bin/kored` 均未触碰；所有写入都在 VM 的 `/tmp` 内。

## 4. 45 视图逐项结果

判据：`ready` = `#app-view .app-view` 有子节点且无残留 `aria-busy`；每视图独立页面加载（`page.goto('#/<route>')`），等待就绪后停 350ms 再截图。`console` / `API 404` 为手机+桌面两端合计；`空态/错误态` 为 `.kore-empty-state` / `.kore-error-state` 数量（手机 · 桌面）。

| # | 视图 | 路由 | 手机 | 手机尺寸 | 桌面 | 桌面尺寸 | pageerror | console | 资源 404 | API 404（插件未装） | 空态/错误态 |
| ---: | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| 1 | `dashboard` | `#/dashboard/dashboard` | ✅ | 390×844 | ✅ | 1440×1542 | 0 | 2 | 0 | 2 | 0/0 · 0/0 |
| 2 | `sites` | `#/sites/sites?section=sites` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 0/0 · 0/0 |
| 3 | `batch` | `#/sites/sites?section=batch` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 0/0 · 0/0 |
| 4 | `runtimes` | `#/sites/runtimes` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 5 | `appdeploy` | `#/sites/appdeploy?section=appdeploy` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 6 | `container` | `#/sites/appdeploy?section=container` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 7 | `db` | `#/db/db?section=db` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 8 | `db-tables` | `#/db/db?section=db-tables` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 9 | `slowquery` | `#/db/db?section=slowquery` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 4 | 0 | 4 | 1/0 · 1/0 |
| 10 | `redis` | `#/db/redis` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 11 | `files` | `#/files/files` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 4 | 0 | 4 | 1/0 · 1/0 |
| 12 | `backup` | `#/files/backup` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 13 | `store` | `#/store/store` | ✅ | 390×844 | ✅ | 1440×1223 | 0 | 0 | 0 | 0 | 0/0 · 0/0 |
| 14 | `plugins` | `#/store/plugins` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 15 | `monitor` | `#/monitor/monitor?section=monitor` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 4 | 0 | 4 | 1/0 · 1/0 |
| 16 | `health` | `#/monitor/monitor?section=health` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 17 | `report` | `#/monitor/monitor?section=report` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 18 | `topology` | `#/monitor/monitor?section=topology` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 6 | 0 | 6 | 1/0 · 1/0 |
| 19 | `disk-analysis` | `#/monitor/monitor?section=disk-analysis` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 20 | `logs` | `#/monitor/logs` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 21 | `process` | `#/monitor/process` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 22 | `service` | `#/monitor/service` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 23 | `alert-rules` | `#/monitor/alert?section=alert-rules` | ✅ | 390×844 | ✅ | 1440×994 | 0 | 0 | 0 | 0 | 2/0 · 2/0 |
| 24 | `fault-drill` | `#/monitor/alert?section=fault-drill` | ✅ | 390×844 | ✅ | 1440×1327 | 0 | 0 | 0 | 0 | 2/0 · 2/0 |
| 25 | `log-alerts` | `#/monitor/alert?section=log-alerts` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 26 | `tasks` | `#/tasks/tasks?section=tasks` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 27 | `calendar` | `#/tasks/tasks?section=calendar` | ✅ | 390×844 | ✅ | 1440×942 | 0 | 2 | 0 | 2 | 0/0 · 0/0 |
| 28 | `macros` | `#/tasks/tasks?section=macros` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 29 | `firewall` | `#/security/network?section=firewall` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 30 | `waf` | `#/security/network?section=waf` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 31 | `sshguard` | `#/security/network?section=sshguard` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 32 | `dns` | `#/security/network?section=dns` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 33 | `network` | `#/security/network?section=network` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 16 | 0 | 16 | 1/0 · 1/0 |
| 34 | `ssl` | `#/security/ssl?section=ssl` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 35 | `cert-lifecycle` | `#/security/ssl?section=cert-lifecycle` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 36 | `integrity` | `#/security/integrity?section=integrity` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 6 | 0 | 6 | 1/0 · 1/0 |
| 37 | `discover` | `#/security/integrity?section=discover` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 8 | 0 | 8 | 1/0 · 1/0 |
| 38 | `terminal` | `#/terminal/terminal` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 39 | `settings` | `#/settings/settings?section=settings` | ✅ | 390×844 | ✅ | 1440×4945 | 0 | 0 | 0 | 0 | 0/0 · 0/0 |
| 40 | `webhook` | `#/settings/settings?section=webhook` | ✅ | 390×844 | ✅ | 1440×2033 | 0 | 0 | 0 | 0 | 2/0 · 2/0 |
| 41 | `sysconfig` | `#/settings/sysconfig` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 2 | 0 | 2 | 1/0 · 1/0 |
| 42 | `user-center` | `#/settings/user-center` | ✅ | 390×844 | ✅ | 1440×2940 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 43 | `snapshot` | `#/settings/governance?section=snapshot` | ✅ | 390×844 | ✅ | 1440×907 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 44 | `migrate` | `#/settings/governance?section=migrate` | ✅ | 390×844 | ✅ | 1440×1019 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |
| 45 | `config-drift` | `#/settings/governance?section=config-drift` | ✅ | 390×844 | ✅ | 1440×900 | 0 | 0 | 0 | 0 | 1/0 · 1/0 |

**读表要点**：45 个视图全部 `ready`，`pageerror` 恒为 0，静态资源 404 恒为 0。API 404 只出现在依赖未安装插件的视图（dashboard/slowquery/files/monitor/topology/log-alerts/calendar/firewall/waf/sshguard/dns/network/integrity/discover/sysconfig），是隔离实例**未装任何插件**的预期降级，不是前端缺陷。

## 5. 截图清单与尺寸核对（G-28）

- 共 **95 张**：手机 45（`mobile-<key>-20261223.png`，按本轮任务指定命名）、桌面 45（`<key>-desktop-20261223.png`，G-28 命名）、深色 3（`<场景>-dark-desktop-20261223.png`）、英文 2（`<场景>-en-desktop-20261223.png`）。
- `identify` 实测（完整清单见 [09-screenshot-manifest.txt](evidence/ubuntu-noble/e2e-round2/09-screenshot-manifest.txt)）：**手机 45/45 精确 390×844**；**桌面 45/45 宽 1440、高 ≥900**（full-page，最高 settings 4945）。深色/英文 5 张均 1440 宽（1542 / 1223 / 5050 / 1542 / 5174）。
- 手机与桌面来自独立 context / viewport，**不是同图缩放**。
- 已用 `read_image` 目视抽查：`mobile-dashboard`、`mobile-network`、`dashboard-desktop`、`dashboard-dark-desktop`、`store-dark-desktop`、`dashboard-en-desktop`、`settings-en-desktop`，内容与声明一致，不是黑图或登录页占位。
- 命名说明：G-28 原文是 `<场景>-mobile-*.png`；本轮任务指定手机图为 `mobile-<key>-20261223.png`，按任务执行，桌面仍用 `<场景>-desktop-*`。
- **注意（过程透明）**：本轮重拍覆盖了上一轮同名的 11 张桌面/手机截图（`dashboard`/`store`/`settings`/`plugins`/`sites`/`files`/`db`/`monitor`/`terminal`-desktop、`dashboard`/`store`-mobile）。新图同样是真实浏览器渲染且覆盖同一场景，但上一轮 `e2e-browser.md` §7 里这些文件的尺寸数字已被本轮清单取代。

## 6. 深色主题结论

按 `web/src/store/theme.ts` 的契约实测（证据 [11-theme-locale-probe1.json](evidence/ubuntu-noble/e2e-round2/11-theme-locale-probe1.json)）：

| 场景 | 控件 | 实测 |
| --- | --- | --- |
| 概览 | 顶栏「切换到深色主题」按钮（`toggleTheme`） | 切换前 `theme=auto, effective=light, stored=null` → 切换后 **`theme=dark, effective=dark, stored=dark, color-scheme=dark`**，`<html data-kore-effective="dark">` 断言通过 |
| 商店 | 沿用上一步偏好 | `effective=dark`，截图 `store-dark-desktop-20261223.png` |
| 设置 | 「外观与语言」分段控件（`setTheme('dark')`） | `effective=dark, theme=dark, stored=dark`，截图 `settings-dark-desktop-20261223.png` |

结论：深色主题在三个页面都真实生效（DOM 属性 + localStorage + 渲染截图三通道一致），不是只改了按钮图标。

## 7. 英文态结论

按 `web/src/i18n` 的契约实测（证据 [11-theme-locale-probe2.json](evidence/ubuntu-noble/e2e-round2/11-theme-locale-probe2.json)）：

- 写入 `localStorage['kore_locale']='en-US'` 并整页重载后：`<html lang="en-US">`、`storedLocale=en-US`。
- 概览一级导航实测：`Overview / Websites / Databases / Files / App Store / Monitoring / Scheduled Tasks / Security / Terminal / Settings`，页面标题 `Overview`；设置页 `Settings / Language / Appearance` 均为英文。
- **裸键名检查**：导航与标题中的 key 形态字符串 `bareKeys=[]`；设置页全文的 key 形态候选只有 `login.success`（后端审计动作名，真实审计记录）、`security.js` / `credentials.js` / `audit.js`（旧模块文件名）、`kore.plugin.v1`（协议串）、`github.com`（URL），**没有未翻译的 i18n 键**。
- 正文仍有中文：这是 ADR-0021 的设计（中文为主、英文可选、缺项回退中文），不是缺陷；本轮只要求「关键导航文案为英文且无裸键名」，已满足。

## 8. `make frontend` 数值

VM 内 `make frontend` 退出码 **0**（完整输出 [12-frontend-check.log](evidence/ubuntu-noble/e2e-round2/12-frontend-check.log)）：

| 文件 | gzip -9 |
| --- | ---: |
| `index.html` | 259 B |
| `index.js` | 77,386 B |
| `index.css` | 17,001 B |
| **合计** | **94,646 B** / 预算 307,200 B（余量 212,554 B） |

- `[OK] 首屏体积达标：94646 字节 ≤ 307200 字节`
- **[OK] 首屏体积无漂移告警：94646 字节 ≤ 基线+5%（99378）** ← 与任务给定的新基线（259 / 77386 / 17001）逐文件一致，未出现 `[WARN] 首屏体积漂移`。
- `[OK] dist 无 source map / .vite / 全量字体`；`[OK] JavaScript 语法检查通过（64 个旧文件，过渡期）`。

## 9. console / 网络错误判定

完整明细见 [10-console-network-errors.md](evidence/ubuntu-noble/e2e-round2/10-console-network-errors.md)。

| 类别 | 数量（每端） | 判定 |
| --- | ---: | --- |
| `pageerror`（未捕获 JS 异常） | **0** | PASS |
| console error | 32 | 全部是 Chromium 对预期 API 404 的统一日志 |
| HTTP ≥400 | 32（全部 API 404） | 「插件未安装」，视图已降级为空态/提示 |
| 静态资源 404 | **0** | `index.js` / `index.css` / 全部懒加载 chunk 均可取 |
| `requestfailed` | **0** | 无中止/失败请求 |

> 本轮为已登录会话，未出现上一轮的未登录 401 探测。

## 10. 失败清单与回派建议

**无代码级失败。** 45×2 视图全部 ready、零 pageerror、零资源 404。可回派的只有文档/流程事项：

| 事项 | 说明 | 建议 |
| --- | --- | --- |
| 上一轮同名截图被覆盖 | 见 §5 最后一条 | 由 lead 决定是否在上一轮报告中注明「尺寸清单以本轮为准」；本轮已在此留痕 |
| 英文截图首拍出现全页拼接偏移 | 首拍在同一文档内 hash 跳转后截图，页面保留前一页滚动位置，fullPage 截图把 sticky 顶栏/侧栏画在滚动偏移处，画面看起来重复；不是应用缺陷 | 已在同一 VM 重拍：每次截图前 `scrollTo(0,0)`，英文态改为写 `kore_locale` 后整页重载；最终 5 张已替换为干净版本（probe2）。若后续 E2E 复用脚本，应保留这两条约束 |

## 11. 未验证项

- **插件承载视图的真实功能**：隔离实例未安装任何插件，所有依赖插件的数据态（列表、表单、读写）未验证；只验证了主壳渲染、降级空态与出口。
- **商店安装动作**：未点击「安装」（会在隔离实例产生状态变更），安装 / 升级 / 卸载 / 预设装配未验证。
- **手机端的深色 / 英文态**：按任务只做桌面三页深色与两页英文；手机端只验证默认浅色中文。
- **触摸目标、横向溢出、字体大小等手机可用性度量**：只拍了截图，未逐元素量测 44px / 横向滚动条。
- **登录失败态**：未触发验证码 / 限速 / 错误口令（只用正确口令登录一次）。
- **浏览器矩阵**：仅 Chromium 161；Firefox / WebKit 未验证。
- **长时运行**：SSE、长任务、多 tab 并发未做长时观察。
- **`make check` 全门禁**：本轮只做浏览器 E2E 与 `make frontend`；21 段聚合门禁由其它验证卡负责，未复跑。

## 12. 证据索引

`evidence/ubuntu-noble/e2e-round2/`：

- `00-snapshot.txt`（快照时间 / sha256 / 大小 / 排除）、`00-vm-create.log`（virt-install）
- `01-vm-info.log`（VM 与 guest 工具链）、`01a-toolchain.log`（版本汇总）
- `02-transfer.log`（快照传输 + VM 内 sha 对照 + 解压）
- `03-pnpm-install.log`、`04-make-build.log`、`04a-go-toolchain-retries.log`
- `05-isolated-instance.log`（配置 `***` / healthz / ready）
- `06-browser-install.log`（Playwright 1.66.1 + Chromium 161.0.8219.4）
- `07-e2e-run.log`（汇总）、`07a-kored-during-e2e.log`（实例日志，0 条 ERROR）、`08-e2e-results.json`（逐视图原始结果）
- `09-screenshot-manifest.txt`（`identify` 实测宽高）、`10-console-network-errors.md`
- `11-theme-locale-probe1.json` / `11-theme-locale-probe2.json`（深色 / 英文态断言）
- `12-frontend-check.log`

截图：`.agents/verify/screenshots/`（本轮 95 张，文件名带 `20261223`）。

## 13. 清理

VM `kore-e2e2` 在本报告完成后 `virsh destroy` + `virsh undefine --remove-all-storage`，`/mnt/data/vm/kore-e2e2.qcow2` 与本地 scratch（快照、seed、密钥、日志、E2E 脚本）一并删除；隔离实例随 VM 销毁，不留后台进程。日志见 `13-vm-cleanup.log`。
