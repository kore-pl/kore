> 元信息: 2026-12-08T15:42–15:57+08:00（15:54–15:56 用新二进制重拍并覆盖四图）· 执行者 g28-capture（lead 派发）· 门禁 G-28 双端证据 / G-29 运行态写边界 · 对象 = round 2/3 新增的 DNS「DNS 服务管理」面板（kore/web/dns.js:815）与容器「引擎」页签（kore/web/container.js:842–843、309+）· 新二进制 kore/bin/kored sha256 eb3caf1854389daa…（HEAD 8ea3623，15:53:21 由 round7-deployer 换入）· 本报告与四张截图均为本地证据，不提交。

# G-28 DNS / 容器引擎页 双端取证报告

## 0. 结论

两个新入口都在真机浏览器里渲染出来，并且读到的是**本机真实数据**，不是 mock、不是空壳：
DNS 页看到 systemd-resolved 259.9-0ubuntu0.1 的真实服务状态（运行中 / 开机自启 / 服务单元 / 主用）与 4 个按钮；容器页点「引擎」页签后看到 Docker 29.7.2 的真实引擎状态（API 1.55 / overlayfs / cgroup 2 / 32 容器 251 镜像 / /etc/docker/daemon.json）与 4 个按钮。桌面 1440×900、手机 390×844@DPR2 各自独立抓帧，无横向溢出（scrollWidth == innerWidth）。

## 1. 隔离实例声明（G-29）

- 先探测：ss -ltnp 仅见 127.0.0.1:8787，18888 空闲；启动后 18888 由隔离 kored 独占（pid 2）。
- 独立配置：.tmp/kore-g28/config.yaml（0600），server.addr=127.0.0.1:18888；state/run/log 全落 .tmp/kore-g28/{state,run,log}；index_dir 指向 <ws>/kore-plugins/index（与主实例同一份已签索引）。
- 二进制：kore/bin/kored（0.1.16，含新 UI），sha256 = eb3caf1854389daabc3d86f41573179b576f3031269a30b2bf2f667dd1658c5a（HEAD 8ea3623 新构建，15:55 重拍轮实际运行的就是这一版）；本 agent 未改 bin/kored 本身。
- **主实例 8787 零写入**：本轮未读写 kore/.kore-local.yaml、.kore-local-state/、.kore-local-run/，未重启主实例，未改其监听、索引指向或运行态文件。
- 收尾：停隔离实例 → 18888 无监听 → 删除一次性口令文件与一次性脚本 → 复核 8787 /-/healthz = 200（收尾结果见 §6）。

## 2. 登录与插件安装

- 登录方式：一次性随机管理员口令经 stdin 交给 kored admin-password --set --stdin --config <隔离配置>，只把哈希写进隔离 config（0600）；明文仅存 .tmp/kore-g28/secret.env（0600），用完删除，**本报告与 .agents/verify/ 不含任何明文口令**。首拍与 15:55 重拍各重置一次随机口令。POST /api/v1/auth/login 两轮均 HTTP 200 {"authenticated":true,...}，下发 kore_session（HttpOnly）与 kore_csrf；两枚 cookie 由浏览器 context.addCookies 注入，未复用用户真实 Edge profile。
- 离线安装（未联网）：dns-0.6.1.tar.gz sha256 = eb3fc3219c56d408…，container-0.6.6.tar.gz sha256 = 063eb8a45bfbfed2…，均与 kore-plugins/index/plugins.json 同 id/版本条目一致。首拍 POST /api/v1/store/install 带 package_path 两次均 HTTP 200，state=succeeded、reload=reloaded；随后 POST /api/v1/plugins/{dns,container}/enable 均 HTTP 200 → enabled=true（lazy 插件在被调用前 state=stopped 属正常）。重拍轮复用同一隔离 state，GET /api/v1/plugins HTTP 200 回读 container 0.6.6 / dns 0.6.1 均 enabled=true，无需重装。
- 能力实测（全部 HTTP 200）：invoke/dns/dns.status → 主引擎 systemd-resolved 259.9-0ubuntu0.1、监听 127.0.0.53/54 的 tcp+udp、上游 fe80::1 / 119.29.29.29 / 198.18.0.2 / fdfe:dcba:9876::2、候选 4 引擎（dnsmasq 也 detected，bind9/coredns 未检测到）；invoke/dns/dns.zones → count=0，hint 说明 systemd-resolved 不存区域表；invoke/container/container.engine → available=true、CLI/引擎 29.7.2、API 1.55、os/arch linux/x86_64、storage overlayfs、cgroup 2、rootless false、unit docker、active/enabled true、containers/images 32/251、config_path /etc/docker/daemon.json。

## 3. 四张截图（file / identify 实测）

| 文件（均在 kore/.agents/verify/screenshots/） | 实测宽高 | sha256 前 16 | 画面 |
| --- | --- | --- | --- |
| dns-engine-ui-desktop-01.png | 1440 x 2224（full-page，视口 1440x900 / DPR1） | c953d5faf9b9305 | 安全→网络边界→DNS 解析；「DNS 服务管理」面板完整可见，真实状态卡 + 服务详情 + 4 按钮 |
| dns-engine-ui-mobile-01.png | 780 x 7068 物理像素（视口 390x844 / DPR2，full-page） | d2616991277877d | 同上内容的手机排版：面板标题可换行、状态格纵向堆叠、4 按钮整行、无横向溢出 |
| container-engine-ui-desktop-01.png | 1440 x 1119（full-page，视口 1440x900 / DPR1） | dac91102207ffde2 | 网站→应用部署→容器，「引擎」页签被选中；「容器引擎」面板真实 Docker 数据 + 4 按钮 |
| container-engine-ui-mobile-01.png | 780 x 2462 物理像素（视口 390x844 / DPR2，full-page） | 910ae491a5432fe3 | 同上内容的手机排版：三段 tab 横向排开、引擎页签高亮、详情页纵向展开、4 按钮整行 |

> 截图方法：Edge ELF /opt/microsoft/msedge/msedge，headless，playwright-core（.tmp/pw/node_modules），HOME/XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_CACHE_HOME 全指 .tmp/edge-home/...，args 含 --no-sandbox --disable-dev-shm-usage --disable-gpu --disable-crash-reporter --disable-breakpad --no-first-run --no-default-browser-check --force-device-scale-factor=1；profile 首拍走 .tmp/g28-edge-{desktop,mobile}、重拍走全新 .tmp/g28b-edge-{desktop,mobile} 隔离目录（避免新二进制资源命中旧缓存；Playwright 的 launch 不接受 --user-data-dir 参数，改用 launchPersistentContext 传同一目录，隔离效果等同）。四张图均已被 15:55 重拍覆盖，mtime 15:55:37–15:55:41。桌面与手机是两次独立抓帧，不是同图缩放；手机 PNG 物理宽 780 = 390 CSS px × DPR2。手机 full-page 图里底部 tab 条出现在页面中段，是固定底栏在长截图中的正常位置。

## 4. 页面实际可见内容

### DNS 页（新面板出现：是）
- 左栏「安全」高亮；二级 tab「网络边界」激活；三级分区条「防火墙 / Web 防火墙 / SSH 防护 / DNS 解析（激活） / 网络管理」。
- 面板 1「解析状态 · 只读探测」：已检测到 DNS 服务、主引擎 systemd-resolved、主引擎/监听地址/上游 DNS/系统解析器 127.0.0.53/探测时间/候选项 4 个引擎，全部真实值，另有「查看探测明细（4 个引擎）」折叠。
- 面板 2「DNS 服务管理 · 启动 / 停止 / 重启 / 检查升级」：**本轮新增，桌面与手机都出现**。下拉列出 systemd-resolved（当前主用）与 dnsmasq；详情格显示 DNS 服务=systemd-resolved、版本=259.9-0ubuntu0.1、运行状态=运行中、开机自启=已开启、服务单元=systemd-resolved、主用=当前主用；动作按钮「启动 / 停止 / 重启 / 检查升级」4 个均可见。代码侧接 dns.engine.start/stop/restart/upgrade，停止与重启先出面板内二次确认（dns.js:353–437），本轮未点击执行。
- 其余面板：即时查询（表单，未提交）、区域列表（0 个区域 + 空态 hint + 打开 DNS 设置）、区域记录（空态）、增删记录（BIND9 动态更新表单 + TSIG 前置说明）、重新加载 DNS 服务。

### 容器页（新页签出现：是）
- 导航 网站→应用部署→容器，页签「容器 / 镜像 / 引擎」，**「引擎」页签已点击并高亮**（aria-selected=true）。
- 面板「容器引擎 · 引擎状态与启停；升级只给命令」：可用状态=可用、CLI 版本=29.7.2、引擎版本=29.7.2、API 版本=1.55、平台=linux/x86_64、存储驱动=overlayfs、cgroup 版本=2、Rootless=否、服务单元=docker、运行状态=是、开机自启=是、容器/镜像=32/251、配置路径=/etc/docker/daemon.json；按钮「启动 / 停止 / 重启 / 检查升级」4 个均可见（container.js:361–368 接线，停止/重启面板内二次确认）。页说明同样改成「切到「引擎」页可查看引擎状态与启停」。
- **旧文案计数证据（重拍轮 DOM + 资源）**：桌面与手机两个 context 在「引擎」页执行 page.evaluate 计数，结果均为 {"dom_lifecycle":0,"dom_new":2,"asset_container_lifecycle":0,"asset_container_new":2,"asset_backups_old":0,"asset_backups_new":1}；即 DOM 可见文本与 /assets/container.js 中旧文案「生命周期」均为 **0**，新文案「引擎状态与启停」均为 **2**；/assets/backups.js 中「连上实例」=0、「连上数据库」=1。主实例 8787 同样口径 curl 读资源计数：container.js 只有 2 条「引擎状态与启停」，backups.js 只有 1 条「连上数据库」，旧文案均无。

## 5. G-28 三问产品定位自评（原文）

**① 本页解决什么用户问题**：过去想知道「这台机器到底谁在应答 DNS、服务是不是活着、开机会不会自启、要不要重启、包能升到哪一版」，得 SSH 上去敲 systemctl status、resolvectl、apt list --upgradable；想知道「容器能跑，但引擎本身健康吗、升级会不会打断服务」，得另开终端敲 docker version、systemctl is-active、docker info。DNS「DNS 服务管理」把前一个问题的答案收进一屏：从已检测到的服务里选一个（systemd-resolved / dnsmasq），直接看版本、运行状态、开机自启、服务单元、是否主用，再决定启动 / 停止 / 重启 / 检查升级，停止和重启还带一段「会中断本机解析」的白话二次确认。容器「引擎」页把后一个问题收进同一壳的第三个页签：版本、API、存储驱动、cgroup、rootless、systemd 单元、容器/镜像计数、配置路径一次看完，启停重启同样有后果说明，升级只给命令不代执行。取舍很明确：看状态和引擎启停属于日常运维，改 DNS zone 配置和升级包属于一次性系统变更，面板不替用户拍板。

**② 与宝塔 / 1Panel 同类功能的差距**：差距在「托管深度」不在「可见性」。它们的 DNS 是可编辑的权威管理台——区域增删、A/CNAME/MX/TXT/SRV 记录 CRUD、zone 文件批量导入、解析生效检测、部分带 DNSSEC 与解析日志；容器侧是引擎加编排一体的产品——compose、镜像仓库与拉取策略、网络/卷管理、资源监控、日志中心。本项目的 DNS 页仍是「只读探测 + 服务生命周期 + 升级计划 + 记录表单（需 TSIG 前置）」，不做 zone 创建（要改 named 配置文件，属系统一次性配置），区域/记录在本机是空态；容器「引擎」页只做状态与引擎启停，不做编排、仓库、网络卷。对齐的部分是：真实后端（非 mock）、引擎无关（systemd-resolved/dnsmasq/bind9/coredns 同一形状）、空态给下一步按钮、危险动作二次确认、桌面与手机双端适配，而且内核仍是薄壳 + 懒加载插件，没有把运维能力堆进主进程。

**③ 当前是「可用」还是「占位」**：不是占位。新增的「DNS 服务管理」面板和「引擎」页签在双端都真实出现，且显示的是本机实测的 systemd-resolved 与 Docker 状态，不是示例数据；「查看状态」与「检查升级计划」这两条路径可用。边界必须一起读：4 个启停/重启按钮在 UI 上真实存在且代码接到了插件方法，但本轮**没有执行**（会中断本机 DNS 解析或全部容器），因此只能算「接线已确认、动作未验证」；DNS 区域列表与记录在本机是空态，因为没装 bind9/named 且 systemd-resolved 不存 zone，不能算托管功能可用。容器引擎页在当前这台有 Docker 的机器上是完整可用的状态页。

## 6. 失败 / 未验证项与收尾

- 未验证：dns.engine.start/stop/restart/upgrade 与 container.engine.start/stop/restart/upgrade 的实际执行（刻意不点，避免中断本机解析与 32 个容器）；upgrade 按设计只生成命令清单，面板不代执行。
- 未验证：bind9 区域的真实记录读写与 TSIG 动态更新通道（本机 named 未安装，dns.zones count=0）；即时查询本轮未提交（dns-view.md 已有真实查询证据）。
- 轻微：浏览器 console 有一条 404，实测为 /favicon.ico（curl 返回 404），与面板功能无关。
- 收尾实测（两轮均如此）：job_kill 停隔离实例（首拍 job bash-9f45eaf3d12a4c03、重拍 job bash-2e317e9b88814e98，outcome 均为 cancellation-requested）→ ss -ltnp | grep 18888 输出 NO_18888_LISTENER → secret.env 与 .tmp/g28-shot.js / .tmp/g28-reshoot.js 均输出 DELETED（ls .tmp/g28*.js = NO_G28_SCRIPTS）→ curl 8787 /-/healthz = **200**。重拍收尾命令退出码 0。另 make secret-check 退出码 0（0 FAIL，5 处既有 WARN 与本轮无关）。
- 未验证：8787 /api/v1/system/info 未登录直取返回 401（本轮不使用主实例凭据），因此 G-29 的 index_dir 复核只做到「隔离实例 index_dir 指向 kore-plugins/index」与「主实例配置/状态文件未写入、healthz 200」，未以主实例会话读回 index_dir。
