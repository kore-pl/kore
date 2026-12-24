> 元信息: 2026-12-08T17:56–18:07+08:00 · 执行者 maturity-g28（lead 派发）· 门禁 G-28 双端证据 / G-29 运行态写边界 / G-30 明文凭据 · 对象 = app-deploy 0.4.3「应用部署」页（kore/web/appdeploy.js，壳路由 #/sites/appdeploy?section=appdeploy）与 discover 0.3.2「服务发现」页（kore/web/discover.js，壳路由 #/security/integrity?section=discover）· 隔离实例 127.0.0.1:18889 · kore/bin/kored 0.1.16（sha256 前 24 = b2365f42ff99a15b6608b21f，本轮未改二进制）· 四图与本报告均为本地证据，不提交。

# G-28 app-deploy / discover 成熟度双端取证报告

## 0. 结论

两个页面都在隔离实例的真机浏览器里渲染出**真实后端数据**，不是 mock、不是空壳：app-deploy 页读到 9 个内置模板、应用列表 0 条、任务 0 条；discover 页读到本机 22 项服务探测（9 个 found）、96 个去重在听端口、MariaDB 11.8.6-MariaDB / Docker 29.7.2 / systemd 259.9-0ubuntu0.1 等真实值。桌面 1440×900@DPR1、手机 390×844@DPR2 各自独立抓帧，四图均无横向溢出（scrollWidth == innerWidth）。

**L2 判定**：discover 页在「80% 日常动作」维度更扎实（3/3 业务方法 API 真跑并渲染，只读无副作用）；app-deploy 页 UI 接线覆盖 11/11 业务方法、空态与「怎么办」人话提示齐全，但本轮**刻意未点击任何写动作**，故只能判「页面与接线达到 L2 口径、写动作执行未验证」，不能宣称端到端全绿。详见 §6。

## 1. 隔离实例声明（G-29）

- 先探测：`ss -ltnp` 仅见 127.0.0.1:8787，18889 空闲；启动后 127.0.0.1:18889 由隔离 kored 独占。
- 独立配置：`<ws>/.tmp/kore-g28-mat/config.yaml`（0600），`server.addr=127.0.0.1:18889`；`state/run/log` 全落 `<ws>/.tmp/kore-g28-mat/{state,run,log}`；`index_dir` 指向 `<ws>/kore-plugins/index`（与主实例同一份索引）。
- 二进制：`kore/bin/kored` 0.1.16，本 agent 未改 `bin/kored` 本身；一次性口令哈希只写进隔离 config。
- **主实例 8787 零写入**：本轮未读写 `kore/.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`，未重启主实例；启动前后 `curl 127.0.0.1:8787/-/healthz` 均 200。
- 收尾：停隔离实例 → 18889 无监听 → 删除 0600 口令文件、登录载荷与一次性脚本 → 复核 8787 healthz 200；实测结果见 §6。

## 2. 登录与离线安装（不含明文口令）

- 登录方式：一次性随机管理员口令经 stdin 交给 `kored admin-password --set --stdin --config <隔离配置>`，只把哈希写进隔离 config（0600）；明文仅存 `<ws>/.tmp/kore-g28-mat/secret.env`（0600），用完删除，**本报告与 .agents/verify/ 不含任何明文口令**。
  `POST /api/v1/auth/login` → HTTP 200 `{"authenticated":true,"expires_at":"2026-12-08T22:01:43Z"}`，下发 `kore_session`（HttpOnly）与 `kore_csrf`（均 43 字符）；两枚 cookie 由浏览器 `context.addCookies` 注入隔离 context，未复用用户真实 Edge profile。首轮诊断发现 Netscape cookie jar 中会话行带 `#HttpOnly_` 前缀，初版解析把它当注释跳过，仅注入了 CSRF，页面停在登录门；修正解析后两枚 cookie 均注入成功——这是取证脚本 bug，不是产品缺陷。
- 版本口径（与任务卡描述的偏差如实记录）：`kore-plugins/index/plugins.json` 当前为 **app-deploy 0.4.3 / discover 0.3.2**（任务卡里的 0.4.2 / 0.3.1 是旧快照）；dist 实际在 `<ws>/kore-plugin-app-deploy/dist/` 与 `<ws>/kore-plugin-discover/dist/`（从 `<ws>` 根写 `../kore-plugin-*/dist` 不成立）。按索引当前版本执行。
- sha256 双端一致（离线、未联网）：

  | 插件 | 索引版本 / sha256 前16 | 本地包 sha256 前16 | 结果 |
  | --- | --- | --- | --- |
  | app-deploy | 0.4.3 / `2af00245bf2d57c6` | `2af00245bf2d57c6`（app-deploy-0.4.3.tar.gz，1709243 B） | 一致，允许安装 |
  | discover | 0.3.2 / `6a4614fe44492dcb` | `6a4614fe44492dcb`（discover-0.3.2.tar.gz，1533953 B） | 一致，允许安装 |

- `POST /api/v1/store/install` 两次均 HTTP 200：`state=succeeded`、`message=安装完成`、`reload=reloaded`；随后 `POST /api/v1/plugins/{app-deploy,discover}/enable` 均 HTTP 200、`enabled=true`（lazy 插件被调用前 `state=stopped` 属正常）。`GET /api/v1/plugins` 回读：app-deploy 0.4.3 / discover 0.3.2，均 `enabled=true`、`desired=enabled`。
- 能力实测（全部 HTTP 200）：`app-deploy.templates` count=9（Nginx 静态站点 / WordPress 站点 / Redis 缓存 / PostgreSQL 数据库 / Node.js 应用 / Python Web 应用 / PHP 站点（Apache）/ MySQL + phpMyAdmin / 站点监控（Uptime Kuma））；`app-deploy.list` `{"deployments":[],"count":0}`；`app-deploy.jobs` `{"jobs":[],"count":0}`；`discover.summary` `ready=true`、`db=mariadb`、`web_server=`（空）、7 条建议；`discover.services` 22 项探测 / 9 项 found；`discover.ports` 107 条 listener 行 / 96 个去重端口。

## 3. 四张截图（file / identify 实测）

| 文件（均在 kore/.agents/verify/screenshots/） | 实测宽高 | sha256 前 16 | 抓帧口径 / 画面 |
| --- | --- | --- | --- |
| appdeploy-maturity-desktop-01.png | **1440 × 1689**（full-page；视口 1440×900 / DPR1） | `f011b08e52e8d63e` | 网站→应用部署→应用部署：应用列表空态 + 运行日志 + 从模板部署（9 模板）+ 上传部署 + 升级 + 任务/历史 |
| appdeploy-maturity-mobile-01.png | **780 × 8320** 物理像素（视口 390×844 / DPR2，full-page） | `51fdcfb5baa6a76f` | 同内容手机排版：分区纵向堆叠、模板卡自适应、底栏固定；CSS 宽 390，无横向溢出 |
| discover-maturity-desktop-01.png | **1440 × 4024**（full-page；视口 1440×900 / DPR1） | `8cd72455cb0c3c1b` | 安全→完整性→服务发现：概览 + 与上次扫描对比 + 服务关系 + 服务目录 + 监听端口表 |
| discover-maturity-mobile-01.png | **780 × 19706** 物理像素（视口 390×844 / DPR2，full-page） | `10152d2897f78a90` | 同内容手机排版：状态格单列、目录表转卡片行、端口行字段纵向展开；CSS 宽 390，无横向溢出 |

> 截图方法：Edge ELF `/opt/microsoft/msedge/msedge`（未用 /usr/bin wrapper），headless，`playwright-core` 位于 `<ws>/.tmp/pw/node_modules/playwright-core`；`HOME` / `XDG_CONFIG_HOME` / `XDG_DATA_HOME` / `XDG_CACHE_HOME` 全指 `<ws>/.tmp/edge-home/...`；args 含 `--no-sandbox --disable-dev-shm-usage --disable-gpu --disable-crash-reporter --disable-breakpad --no-first-run --no-default-browser-check --force-device-scale-factor=1`。桌面与手机分别用 `launchPersistentContext` + 独立 profile 目录（`<ws>/.tmp/kore-g28-mat/edge-{desktop,mobile}`）两次独立抓帧，不是同图缩放；手机 PNG 物理宽 780 = 390 CSS px × DPR2。首轮抓帧被隔离实例首次运行的「欢迎使用 Kore」引导遮罩与「建议修改初始口令」横幅盖住部分内容，已点「以后再看 / 知道了 / 以后再说」关闭后重拍；上表四图为重拍最终版（mtime 18:04:59–18:05:07）。手机长图里底部 tab 条出现在页面中段，是固定底栏在 full-page 截图中的正常位置。

## 4. 页面可见内容（本机真实数据，非 mock）

### app-deploy 页（「应用部署」tab，与「容器」tab 并列）

- 导航：左侧「网站」高亮，二级「网站 / 运行环境 / 应用部署」，三级 tab「应用部署（激活）/ 容器」。
- 「应用列表」：空态原文「还没有应用：选上面的模板一键部署，或上传自己的 tar.gz/zip 制品。」+ 下一步按钮「从模板部署第一个应用」+「刷新列表」；与 API `count=0` 一致。
- 「运行日志」：应用下拉「（暂无应用）」、行数 200 行、提示「（先部署一个应用）」，不编造日志。
- 「从模板部署」：9 张模板卡（桌面一屏 5+4、手机单列），每张给出内存估算与默认端口，如「Nginx 静态站点 · 内存约 24 MiB · HTTP 18090（推荐，可改）」；应用名自动填 `kore-app-nginx-static`，端口框提示「已自动检测：端口 18090 可用（留空即用它）」；按钮「从模板一键部署」「刷新模板」；页脚白话说明「部署会启动真实容器；镜像由内置模板固定，不接受自定义镜像」。
- 「上传部署」：制品文件选择 + 应用名 `my-app` +「上传并部署」，说明「上传是真实传输：包会解压到插件数据目录，成功后自动登记部署（不启容器、不写 nginx）」。
- 「升级」：选择应用下拉（暂无应用）、新版制品选择、「上传新版本并升级」，meta「同名新版本：先自动快照，异常可回滚」。
- 「任务 / 历史」：空态「还没有部署任务」+「刷新任务记录」，与 API `count=0` 一致。
- 视觉之外：代码侧 `web/appdeploy.js` 实际接线 `templates / deploy / deployFromArtifact / list / remove / upload / upgrade / jobs / logs / start / stop` 共 11 个方法；`怎么办` 人话提示 12 处；旧版本降级提示写明「当前插件版本较低……请到软件商店升级应用部署插件」。

### discover 页（「服务发现」分区，与「完整性」分区并列）

- 导航：左侧「安全」高亮，二级 tab「网络边界 / SSL / 完整性（激活）」，三级分区条「完整性 / 服务发现（激活）」。
- 「概览」：「本机已就绪」徽标 + 结论原文「本机已就绪：检测到 MariaDB，可先安装数据库插件；未检测到 Web 服务器。」；指标格：已检测服务 **9 个 / 共探测 22 项**、在听端口 **96 个**、Web 服务器「未检测到（可装 nginx / caddy）」、数据库 `mariadb`、容器运行时「已检测到 Docker · 运行中」、已识别归属 **1 / 96 个端口**；7 条建议（db-mysql / container / runtime-php / runtime-node / runtime-python / cron / firewall），每条给理由，末尾「去软件商店」；白话权限说明「其余端口需要管理员权限（root）才能读取进程，这是系统权限的限制」。
- 「与上次扫描对比」：本机浏览器基线，记录「与上次扫描（12月8日 18:04）相比没有变化：在听 96 个端口、已检测 9 个服务」，并注明不上报。
- 「服务关系」：按类型分组——数据库（MariaDB 11.8.6-MariaDB，`:3306`，运行中）、语言运行时（PHP 8.5.4 / Node.js 24.21.0 / Python 3.14.4，未监听）、容器引擎（Docker 29.7.2）、系统工具（systemd 259.9-0ubuntu0.1 运行中、Cron / UFW 0.36.2 / iptables 1.8.11 未监听）、「其他监听端口」95 个未匹配服务；提示「没装进程 / 容器插件，所以对应列显示为「—」；装上之后本页自动补全，不需要重新配置」。
- 「服务目录」：按类型分组表格，MariaDB 端口 3306 运行中并有「打开数据库」跳转；其余行端口/进程/PID 为空态且给原因。
- 「监听端口」：前端过滤框 +「只看新增端口」+「显示更多（还有 76 个）」；默认 20 行，表头「端口 / 协议 / 归属 / 进程 PID / 容器 / 监听地址」，行值如 `22 / IPv4 / 未识别 / — / — / 0.0.0.0`、`3306 / IPv4 / MariaDB / — / — / 0.0.0.0`；过滤无结果时给「清空过滤」按钮。
- 错误文案：`web/discover.js` 对「没装插件 / 权限不足 / 未知方法 / 版本过旧」分别给白话标题与下一步（「去软件商店安装」「重新探测」「看全部端口」「去进程页看全部端口」），不是把内部术语直接甩给用户。

## 5. G-28 三问产品定位自评（原文）

**① 本页解决什么用户问题**：过去想「在这台机器上部署一个应用」，要么 SSH 上去写 docker run / compose、配端口和卷，要么在几个面板之间来回切——应用列表在哪、日志怎么看、升级会不会丢数据，全靠人记。app-deploy 把这件事收进一屏：从 9 个内置模板里选一个（内存、端口、必填配置已经预填并标注「已自动检测」）、填个名字就能一键起容器；自己有 tar.gz/zip 就走「上传部署」，同名新包走「升级」并先快照可回滚；所有步骤在「任务 / 历史」留时间线。它明确划了边界：数据库建库与写 vhost/reload 按 G-13 刻意不做，只回提示，不替用户改别的插件的地盘。过去想知道「这台机器上装了什么、谁在监听哪个端口、属于哪个服务或容器」，得敲 ss -ltnp、systemctl status、docker ps 再手工对齐；discover 把答案收进同一壳的第五屏：探测结论、端口计数、服务→端口→进程/容器的关系、可装插件建议，以及和上次扫描的差异；非 root 看不到的 PID 不装作知道，直接说明是权限限制。两页共同取舍是：只读探测和日常部署进 UI，一次性系统变更和风险动作留给用户确认。

**② 与宝塔 / 1Panel 同类功能的差距**：差距在「托管深度」而不是「可见性」。宝塔/1Panel 是带常驻 Web 服务与特权后台的整套控制面板：软件商店能装能升级、站点带 Nginx/Apache 配置生成器、数据库有可视化管理与备份、容器有 compose 编排、镜像仓库、网络/卷、日志中心和监控告警一应俱全。本项目 app-deploy 只有「模板 + 上传 + 升级 + 作业 + 列表/日志/启停」，模板是插件代码里的固定镜像清单（不接受自定义镜像），建库和 vhost 明确不做；discover 是「只读探测 + 关系视图 + 端口表 + 安装建议」，端口到进程的归属还依赖另外两个插件，非 root 下大面积显示「—」。对齐的部分是：真实后端（非 mock）、预设优先与自动检测（模板默认端口/应用名已填好）、小白能懂的中文标签与「怎么办」提示、空态给下一步按钮、桌面与手机双端适配、危险动作二次确认；而且内核仍是薄壳 + 懒加载插件，没把运维能力堆进主进程，资源预算不被面板本身吃掉。

**③ 当前是「可用」还是「占位」**：都不是占位，但两页的「可用」边界不同。discover 是可用的状态页：3 个业务方法在隔离实例上真跑成功，看到的是本机 22 项探测 / 96 个在听端口 / MariaDB 与 Docker 的真实版本，关系视图、目录、端口表、过滤都能用；「去软件商店」「重新探测」「清空过滤」这些下一步按钮都接到真实入口。app-deploy 的展示与表单是真实可用的：9 个模板来自后端 `templates`，端口自动检测有实值，上传/升级/任务/日志的表单和空态都在，11 个业务方法在前端都有接线；但本轮**没有点击**部署、上传、升级、启停、删除任何一个写动作（会在本机起真实容器或改数据），因此「写动作真跑成功」不能算已验证，只能算「接线已确认、动作未验证」。任务列表与应用列表在本机为空，是因为隔离实例是全新 state，不是功能缺失——空态已如实给出下一步按钮。

## 6. L2 客观证据与未验证项

| 维度 | 客观证据 | 判定 |
| --- | --- | --- |
| 80% 日常动作 | app-deploy：`web/appdeploy.js` 接线 11/11 业务方法（templates/deploy/deployFromArtifact/list/remove/upload/upgrade/jobs/logs/start/stop），9 模板由后端真返回，端口与应用名自动填；discover：3/3 方法 API 真跑并渲染（summary/services/ports） | **UI 覆盖达标**；app-deploy 的写动作**执行未验证**，故不宣称端到端 80% 真跑 |
| 双端页面 | 四图 `file` / `identify` 实测见 §3；桌面 1440×900@DPR1、手机 390×844@DPR2 两次独立抓帧；四个页面 `scrollWidth == innerWidth`（overflow=0）；两张手机图物理宽 780 | **达标** |
| 人话错误 | app-deploy 代码 `怎么办` 12 处 + 空态按钮「从模板部署第一个应用」「刷新模板」「刷新任务记录」；discover 未装/权限/版本过旧分型提示 +「去软件商店安装」「重新探测」「清空过滤」；截图目视确认无内部术语填空态 | **达标（文案与接线层）**；未逐一触发每一种错误分支 |
| 数据真实性 | 两个插件 sha256 与索引一致后离线安装；API 返回与页面文本逐项对上（9 模板 / 0 部署 / 0 任务，9 found / 96 端口 / 7 建议） | **达标** |

- 未验证（刻意不做，避免在本机起真实容器或改数据）：`app-deploy.deploy` / `deployFromArtifact` / `upload` / `upgrade` / `start` / `stop` / `remove` 的实际点击执行与回滚路径；只确认了前端接线、表单可用和后端方法返回。
- 未验证：discover 的端口→进程 PID / 容器归属补全（隔离实例未安装 `process` / `container` 插件，且非 root 读不到别的 uid 的 socket，页面显示 1/96 并给出原因）；`重新探测` 按钮点击后的刷新链路；浏览器端触摸手势（仅核对了 isMobile/hasTouch 与手机排版）。
- 轻微：浏览器 console 有 404，实测为 `/favicon.ico`（`curl 127.0.0.1:18889/favicon.ico` = 404），与两个面板功能无关。
- 未验证：以主实例 8787 的已登录会话回读 `paths.index_dir`（本轮不使用主实例凭据，只对主实例做了 healthz 200 与文件零写入核对）。
- 收尾实测：`job_kill` 停隔离实例（job bash-c1c4dc7019834399，outcome=cancellation-requested）→ `ss -ltn | grep :18889` = PORT_18889_NO_LISTENER → `secret.env` / `login.json` / `cookies.txt` / 两份 install 载荷均输出 DELETED、`NO_ONEOFF_SCRIPTS` → `curl 127.0.0.1:8787/-/healthz` = **200** → `make secret-check` 退出码 0，**0 FAIL / 5 处既有 WARN**（与本轮无关）。收尾命令退出码 0。
