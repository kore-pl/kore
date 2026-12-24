# 服务器管理视角 · 24 模块功能正确性复审（2026-12-12）

> 状态：只读复审 · 归属：独立审查 agent · 日期：2026-12-12
> 触发：用户「面板的内容没有几个模块功能正确」，并把「服务器管理，不一定是面板」「面板只是其中一个插件」作为定位前提。
> 口径：未改文件、未跑构建 / 测试、未起隔离实例。"页面功能"来自 `web/*.js` 逐行读码 + `kore-plugin-*/info.json` 的 `method_capabilities`；"底层已有未接能力"为方法面 vs 页面调用面的差集（读码判定，未实跑可用性）。
> 判据：管**软件 / 服务实例本身**（安装 / 卸载 / 启停 / 版本 / 配置 / 状态 / 日志 / 备份）= 正确；管**连接 / 查询 / 数据浏览 / 代码探测** = 错误。

## 1. 主表（24 个插件模块）

| 模块 | 当前页面实际功能（证据） | 判定 | 错在哪 / 正确应是什么 | 底层已有、页面未接 |
| --- | --- | --- | --- | --- |
| **db-mysql** | 连接列表 + 一键连接（`web/db.js:1497-1500,1485-1521`）、库列表（`:626`）、只读 SQL 控制台（`:1184-1200`）、表结构（`:744-761`）、慢查询（`:956`）；L2 建库 / 用户授权 / 导入导出（`web/db-l2.js:290,311,328,349,407,450,471,516`）；页头自述"连接、库列表与只读 SQL 控制台"（`:1492-1494`） | **名不符实（错误）** | 全是开发者对数据与连接的操作，没有任何"MySQL 软件"对象；正确 = 按 ADR-0074 `docs/DECISIONS/0074-package-manager-root-surface.md:10` 管数据库软件与实例 | `server.start/stop/restart/reload/enable/disable/logs`、`package.plan/install/upgrade/uninstall`（`info.json`、`internal/mysqlop/call.go:28-33,108-110`）**一个都没接** |
| **db-postgres** | 同构：连接 / 库 / 只读 SQL / 表结构 / 慢查询，L2 写 + 备份（`web/db.js:3-5,626,744,956`、`web/db-l2.js:290,407,450,471,516,652-830`） | **名不符实（错误）** | 同上；旧审计"PG 只读无 L2"已过期（现有写 + 备份），但对象仍是库 / 数据 | `server.*`(7)、`package.*`(4)、`cluster.upgradePlan/upgrade`(2)（`internal/pgop/call.go:27-32,121-123`）全部未接 |
| **file** | 整机文件浏览（`web/files.js:4-5,634`）、上传 / 下载 / 在线编辑（`:178,562,538,610`）、改名 / 搜索 / 回收站（`:738,817,1026`）、L2 压缩 / chmod / 移动（`web/files-l2.js:360-368`）；缺省根是 `/`（`kore-plugin-file/internal/fileop/root.go:7-14`） | **部分正确** | 对象是服务器文件，方向对；但根在 UI 显示为 `"."`（`web/files.js:4-5,337`）、回收站落根下 `.trash`（`README.md:63`）、能显示 uid:gid 却只能 chmod 不能 chown（`:204-212` vs `files-l2.js:368`）、在线编辑器把服务器文件混成代码编辑；缺磁盘 / 挂载 / 配额视角 | 23 方法全接；缺的是 chown / 磁盘配额等新能力，不是未接存量 |
| **site** | nginx vhost 配置：建站向导（`web/sites.js:5`、`web/site-edit.js:215-271`）、启停 / 删除（`:217`）、SSL / 伪静态 / 反代 / PHP-FPM（`:34-36,1062-1078`）；nginx 模式 auto/host/docker/off（`:11-15,634,664`）；无 nginx 时三选一（`:426-497`）并明示"配置可保存但不会生效""浏览器一定打不开"（`:493-497,542-558`） | **名不符实（错误）** | 对象不是网站软件 / 服务，是往用户自装 nginx 写 vhost；默认根撞安全门（ADR-0069 `:19-25`）；无 nginx 主链路可报 `applied=true`（`DESIGN-CLEAN-SITE.md:33-36`）。正确 = 管 web 服务器软件本身并把站点作为下属对象 | site 方法面**没有 nginx 生命周期方法**；真正服务管理在 `kore-plugin-service`，但页面只读禁用（`web/service.js:5-13`），只挂监控子 tab（`web/app.js:2061`） |
| app-deploy | 模板 / 制品 / 部署 / 升级 / 日志 / 启停 / 删除（`web/appdeploy.js:578,762,807,811,871,469,526`） | **正确** | 管应用实例（含 start/stop/logs/upgrade） | 无（11/11） |
| backup | 创建 / 预设 / 来源探测 / 验证 / 恢复 / 保留 / 统计（`web/backups.js:201,896,1699,1337`） | **正确** | 备份是服务器运维对象；定时走内核 scheduler | `backup.schedule.get/set`（改用内核 API，非缺口） |
| container | 容器列表 / 日志 / 启停重启 / 镜像 / 限额 / 引擎装启停升级（`web/container.js:994,975,634,649,663,357,391,487,533-551,579`） | **正确** | 管容器与引擎软件本身，最贴近判据 | `backup/restore`、`config.get/set`、`diskUsage` |
| cron | 系统 crontab 增改删 / 启停 / 立即执行 / 记录 / 日志（`web/tasks.js:421,456,410,484,971,809`） | **正确** | 服务器级调度 | `cron.config.get/set` |
| discover | 本机服务 / 端口 / 版本 / 状态只读探测（`web/discover.js:861,863,865`） | **部分正确** | 对象对但只有探测没有管理；被 db/redis 当"一键连接"输入源（开发视角色彩） | 无（4/4）；缺 install/start/stop |
| dns | 记录增删改（`web/dns.js:638,720`）、引擎启停重启（`:401-402`）、升级计划（`:426`）、reload | **正确**（旧"只读"已过期） | 记录 = DNS 服务配置 + 引擎生命周期 | `dns.logs`、upstream 配置、旧别名 |
| firewall | 端口放行 / 删规则 / 启停 / 转发 / 测试 / 导入导出（`web/firewall.js:294,297,368,849,954`） | **正确** | 管防火墙服务规则与开关 | `config.get/set`、`ipAllow/ipDeny` |
| integrity | 建基线 / 校验 / 恢复 / 定时 / 单文件验签（`web/integrity.js:669,983,813,891,952`） | **正确** | 服务器文件完整性运维 | 无（8/8） |
| logs | 查看 / 搜索 / 跟随 / 切割 / 一键维护 / 保留策略（`web/logs.js:662,836,989,975`） | **正确** | 日志是运维对象；手动切割属行为质量非对象错 | 无（16/16） |
| monitor | 系统指标 / 采样 / 温度 / 阈值 / 告警规则（`web/monitor.js:220,491`、`web/alert-rules.js`） | **正确** | 系统状态监控 | `monitor.disks`（全仓 `web/**/*.js` 零命中） |
| process | 列表 / 树 / 详情 / 结束 / renice / 端口 / 趋势（`web/process.js:1158,825,810,878`） | **正确** | 服务器进程运维 | 无（9/9） |
| redis | 连接列表、DB0–15 键浏览 / 改值 / TTL / 批量删除（`web/redis.js:1402,1439`），运维 4 项（`:661,668`），白名单配置（`:1222,1368`） | **错误（边界样本）** | 主流程是键空间数据浏览 / 改值（开发视角），与 db 同类 | `server.*`(7)、`config.get/set/rewrite`、`dbSelect/expire/get/persist` |
| runtime-node | 版本 / 详情 / 项目 / doctor 探测（`web/runtimes.js:195,204,212,465`）、切已装版本（`:655`）、扩展装 / 卸（`:316,332,342`）、guard 守护（`:705,747,756,719`） | **部分正确** | 对象对（运行时软件），但只能切已装版本，不能装 / 卸解释器本体（ADR-0050 `docs/DECISIONS/0050-db-and-runtime-aggregation.md:27` 明写 v1 不做） | `paths`；guard 四项动态接入（`719`） |
| runtime-php | 同 Node（`web/runtimes.js:195,332,655,705,719`），扩展只装 `<state>/global/php_ext` | **部分正确** | 同上，不装宿主 PHP | `paths`；guard 动态接入 |
| runtime-python | 同上 + venv / pip（`web/runtimes.js:235,259,276,287`） | **部分正确** | 同上；venv/pip 方向对，装 Python 本体不做 | `paths`；guard 动态接入 |
| ssh-guard | 爆破记录 / 封禁 / 白名单 / bantime / 加固（`web/sshguard.js:1117,1127,769,793,439,842,917`） | **正确（限规则面）** | 管 fail2ban 规则 / 状态 | `bans`、`environment`；无 fail2ban 服务生命周期方法 |
| ssl | 列表 / 自签 / 导入 / 续期 / 验证 / ACME / 站点登记 / 强制 HTTPS（`web/ssl.js:893,880,795,439,651`） | **正确** | 证书是服务器资产；登记与生效已区分（`:14-15`） | `issue`、`acme.builtin.renew`、`deploy.retry`、`config.set` |
| terminal | Web shell 多标签 / 会话恢复 / ANSI（`web/terminal.js:843,1785,766,801`） | **正确（工具型，判据覆盖弱）** | 运维访问通道 | 无（9/9） |
| waf | 引擎 / 规则 / 拦截日志 / 封禁 / L7 P1 / 启停（`web/waf.js:1850,1712,873,455`） | **正确**（旧"规则只读"已过期） | 管 WAF 规则与封禁；宿主引擎只读有明确降级（`:14-17`） | `config.set` |
| echo | 协议自测 ping（验证件） | **不适用** | 非产品模块，不计 KPI | — |

## 2. 三个点名模块深审

- **数据库**：用户判断成立且证据直接——页面副标题自述"连接、库列表与只读 SQL 控制台"（`web/db.js:1492-1494`），首屏第一块是"连接"（`:1497-1500`），自动检测服务于"一键连接"（`:12-15`）。方向错但**能力不缺**：两仓 `info.json` + `internal/{mysqlop,pgop}/call.go` 已实现 `server.*`(7) 和 `package.*`(4，PG 另 `cluster.*`2)；ADR-0074 `docs/DECISIONS/0074-package-manager-root-surface.md:10` 明确写这两个插件"管理对象是数据库软件与实例（安装部署 / 版本 / 启停 / 配置调优 / 备份恢复 / 监控）"。**产品定义已经是"管软件"，只有 UI 停在"管连接 / 数据"。** 注意 package 写方法受闭集包名与 root-action 通道约束（ADR-0074 §2.1），"方法存在" ≠ "现场可用"，未实跑。
- **文件**：按判据方向**不算错**（整机根 `/` 的真实服务器文件，`root.go:7-14`；23 方法全接），但"纯粹瞎搞"有具体落点：根显示为 `"."`（`web/files.js:4-5,337`）、回收站落 `.trash`（`README.md:63`）、显示 uid:gid 却只能 chmod 不能 chown（`:204-212` vs `files-l2.js:368`）、在线编辑器把服务器文件混成代码编辑（`:538-610`）。这是判据抓不到的"功能对但语义乱"。
- **网站**：用户"混了多种 web 容器软件"**只部分坐实**——实际只有 nginx 一种 web server，但有 4 种连接模式 auto/host/docker/off（`kore-plugin-site/settings_validate.go:49`）、宿主 nginx 与 nginx 容器双通道（`web/sites.js:449,471`）、PHP-FPM 模板（`:34-36`）、container 通用引擎（`web/container.js:357-391`）；裁决 37 明令不捆绑 nginx/caddy/httpd。更像"一种服务器 + 多套接入方式 + PHP"的混乱。但"没法用"**实锤**：无 nginx 时页面自述"配置可保存但不会生效""浏览器一定打不开"（`web/sites.js:493-497,542-558`），默认根曾 100% 撞受控写（ADR-0069 `:19-25`），无 nginx 可报 `applied=true`（`DESIGN-CLEAN-SITE.md:33-36`）。site 无 nginx 生命周期方法，"底层已有未接能力"不存在；替代在 `kore-plugin-service`，页面只读（`web/service.js:5-13`）。

## 3. 汇总

| 分类 | 数量 | 模块 |
| --- | --- | --- |
| 功能正确 | 14 | app-deploy、backup、container、cron、dns、firewall、integrity、logs、monitor、process、ssh-guard、ssl、terminal、waf |
| 部分正确 | 5 | discover、file、runtime-node、runtime-php、runtime-python |
| 错误 | 1 | redis |
| 名不符实 | 3 | db-mysql、db-postgres、site |
| 不适用 | 1 | echo |

严格正确 14/24；错误类（错误 + 名不符实）4/24；若"部分正确"算方向对，则 19/24 对象方向对。与旧审计（合格 10/勉强 9/不合格 5）**不对应**：旧审计判"好不好用"，本审判"对象对不对"；典型反转 db-mysql 旧判合格 → 本审名不符实，dns/logs/waf/runtimes 旧判不合格/勉强 → 本审正确或部分正确（且旧证据已过期）。

## 4. 判据偏差（需用户校准）

1. **"配置 / 规则 / 状态"是否算"管软件实例"**：本审把 firewall/ssh-guard/waf/ssl/dns/monitor/logs 算正确。若用户坚持"必须能装 / 卸 / 启停 / 看版本 / 备份"才算，这 7 个降级，正确数 14→7。
2. **file 的容忍度**：按"对象对"给部分正确；用户"纯粹瞎搞"可能是语义 / 交互层一票否决，判据无法表达。
3. **"多种 web 容器软件"具体所指**：代码事实是"nginx + 4 模式 + PHP-FPM + container 引擎"，非多 web server 并存。需确认。
4. **"面板只是插件之一"对清单的冲击**：真正管软件的 `service` 插件存在但不在 24 清单内，页面只读禁用，只挂监控子 tab。
5. **主壳另外 4 页未计入**：概览、软件商店、已装插件、设置——管面板自身 / 插件分发，非服务器软件。
6. **方法面存在 ≠ 现场可用**：db `package.*` 受 ADR-0074 闭集与 root 通道限制，`ssl.acme.*` 需联网，`service.*` 因提权形状未开而禁用。本轮只读，只判"页面没接出"，不判"接上就能用"。
