> 状态: draft · 归属: architect · 更新: 2026-12-26 · 里程碑: M2（v0.2.0 口径收敛；历史取证锚点保留不抹掉）

# FEATURE-PARITY — 对标宝塔 / 1Panel 专业版的能力矩阵

## 0. 文档定位

| 项 | 内容 |
| --- | --- |
| 读者 | 产品评审、lead 拆解、red-team 找缺口、scribe 对外说明 |
| 作用 | 用一张矩阵回答"v1 到底对标到什么程度"：每个能力域由哪个插件实现，或为什么不做 |
| 不作用 | 不写插件字段规格（见 [PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md)）、不写场景预设（见 [SCENARIOS.md](./SCENARIOS.md)）、不写内核模块（见 [CORE.md](./CORE.md)） |
| 口径 | **覆盖 25 项能力域：22 项由生产级插件承载 / 3 项由基础级插件承载；另 2 项（软件商店 / 场景预设）由内核内置承载；6 项明确不做。**（2026-12-01 新增「网络管理」域，由 `network` 插件承载——用户纠偏「重点是管理，服务器管理」，网卡/IP/路由/DNS 配置面此前全空白；**2026-12-18 按 §2 矩阵逐行重算**：旧口径「23 项：21 + 2」是「网络管理」「系统设置」两行加入前写死的数，漏计后一直没回写，现改为矩阵实数 25 = 22 + 3） "对标"指能力覆盖，不指界面逐像素一致。**插件仓 `depth_level` 口径：索引与仓库 `info.json` 均 28 production / 1 basic（29 仓，仅 `integrity`；截至 2026-11-30 / 12-18 快照为 26 production / 1 basic、27 仓），见 [PARITY-GAP.md](./PARITY-GAP.md) §0.1（其 §1.2 为 24 仓历史快照）与 `.agents/specs/0021-capability-advance/inventory.md` §1/§2。** |
| 证据等级 | **本矩阵能力覆盖行仍属【矩阵断言】**（draft、规划口径，每行无 URL / 摘录 / 日期）；但**资源与典型操作口径已由 round54–63 补齐一手同口径真机实测**，见 [parity-live-evidence-r67.md](../.agents/verify/parity-live-evidence-r67.md) 与 §12。**升级后的口径：有一手同口径实测，但架构不可比，仍不作全面超越断言。** 历史结论保留：round 27 一手核实见 [parity-evidence-r27.md](../.agents/verify/parity-evidence-r27.md)（功能全面对标=**中**、功能全面超越=**弱（不成立）**、资源全面超越=**弱**）；**round 37 订正（task-273 官方全文 / task-274 回写；monitor 一处已由 round 38/task-276 据代码实证反向订正）**将关键差距点由【片段】升级为【官方全文】，但同样**不推翻「全面超越不成立」**——API token IP 绑定已由 `3fb0754` 闭合；monitor 采**双概念口径**：数据层=60 点×60s 默认 / 720 点可配 `history.json` 环形缓冲、无按天长期留存，前端视图层=四档时间范围控件＋ts 分桶＋空态已交付（R37「无天/周视图」系只读插件 README 未读主仓 monitor.js 的误判，round 38 反向订正），真实剩余差距=按天长期留存 30 天（BT 默认 30 天≈43,200 点，量级差默认 60×/上限 1.5×）；DB 主从是 1Panel 付费 xpack 且显式否认「复制=自动切换」、BT「双向同步」=库列表/元数据同步；通知渠道维持不判落后。**证据分级纪律（全程适用）**：① 官方声明级数字（BT「2000 万装机」、1Panel「188→94MB」等）属【声明级】，**不与一手实测混排**；② RSS 一律**双口径分列**（面板主进程 `/proc VmRSS` vs 宿主 `docker stats` 整容器），不可只报一个数或跨口径相比；③ **架构不可比单列**——kore 薄壳＋独立插件（无内置 web server，裁决37）vs BT/1Panel 单体自带 nginx/MySQL/PHP，RSS 比的是「各自主进程」而非 kore 主壳 vs 竞品整包；④ 隔离容器/单一本机/非生产，写操作不同业务动作、不同日，**不作全面超越断言**；⑤ round54 实测的 kore fd=79 是**修复前快照**，已由 `024abf2` 修到 **9**（独立验收 `b077bcb` PASS）。凡本表"持平 / 有"不得读作"相对竞品领先" |

## 1. 对标原则

1. **能力对标、形态不对标**：宝塔把 40+ 功能塞进一个进程；kore 保持薄壳，能力全在插件仓库里。
2. **每行必须有归属**：要么给插件 id，要么写"不做 + 理由"。矩阵里不允许空单元格，也不允许"规划中"这种模糊状态——只有 M2/M3/M4/不做。
3. **不追专业版的商业件**：面板的"专业版"卖点里有一部分是**托管服务**（云端备份空间、远程扫描、多机管理），kore 只做本地能自证的部分。
4. **多用户明确不做**：单管理员 + 审计（`audit` bucket）。多用户/多租户是非目标，不是"以后再说"。
5. **深度分级必须外显**：插件分 **生产级（19）** 与 **基础级（3，`ssh-guard` / `integrity` / `sysconfig`）**（[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md) §6.1）；基础级只保证核心路径，边界用例与高级配置延到 v1.1。商店与对标矩阵都必须显示等级标签，不能拿基础级冒充生产级。

## 2. 对标矩阵

> **版本与写面口径（v0.2.0 收敛，2026-12-26）**：本节各行「当前 X 0.y.z」已按 `../kore-plugins/index/plugins.json` 与 `.agents/specs/0021-capability-advance/inventory.md` §2 更新为当前版本；带 commit / E2E 锚点的历史版本号为当时取证时刻的快照，保留原值不抹掉。写面口径按 0021 inventory §5.3 #11 同步（`sysconfig` 10 / `service` 6 / `network` 6 条 `root_actions`）。**截至 2026-11-30 快照，各仓当前版本全表见 0021 inventory §2。**

| 能力域 | 宝塔专业版 | 1Panel 专业版 | kore 方案（插件 id） | 深度等级 | 分期 | 差异说明 |
| --- | --- | --- | --- | --- | --- | --- |
| 网站/站点管理 | 有（+ 站点隔离、防跨站） | 有（应用 + 网站） | `site`（站点生命周期、目录/端口/日志归属） | 生产级 | M2 | 不做"拖拽建站"；站点是配置对象，不是画布。**一手实测锚点**：r59 隔离容器内 BT（`:lnmp`）建站 `ELAPSED=0.285871s` 成功、1Panel 应用商店装 OpenResty 后建站 `WALL=0.254226s` 成功（均 API + vhost/HTTP 回读，详见 §12 / [parity-live-evidence-r67.md](../.agents/verify/parity-live-evidence-r67.md)）；架构形态不同，耗时不横向比 |
| 域名与伪静态 | 有（模板库 + 自定义规则） | 有（自定义规则） | `site`（域名绑定 + 伪静态模板 + 自定义规则） | 生产级 | M2 | 8 个内置模板（WP/Laravel/ThinkPHP 等）+ **自定义规则已交付（site 0.11.1，task-190 收口）**：`site.rewrite.get/set/remove` 维护手写 `location/if/rewrite/return/try_files`，白名单与内核 allowlist 同口径（`include`/绝对路径/危险指令一律拒）。**规则唯一生效面是 vhost 内联受管块**（`# >>> kore-site:rewrite-custom >>>`，WAF include 之后、`root` 之前）；`.inc` + `include` 方案已删除——内核 `nginx.vhost.v2` 只允许唯一固定 WAF include，其余 include 一律拒。四道门（写 → `nginx -t` → `nginx -T` marker → reload）+ 失败整体回滚；kore 侧用 `pluginapi.ValidateNginxVHostV2Fragment` 对插件渲染出的 fixture 做正向回归（旧 include 方案与危险规则为反例），真 nginx E2E 断言 301 / rewrite 命中真实文件 / `remove` 后恢复 |
| 反向代理 | 有（可视化） | 有（OpenResty） | `site`（upstream + 路径规则） | 生产级 | M2 | 不内置 OpenResty 全家桶，复用宿主 nginx/caddy（插件探测） |
| SSL 证书与自动续期 | 有（ACME 自动） | 有（ACME 自动） | `ssl`（ACME 签发/续期 + 续期后部署编排，内核 `cert_renew` 事件触发） | 生产级 | M2 | 内核只发 `cert.renew_due` 事件；联网只在插件内、且由事件触发。**当前 `ssl` 0.9.1（production）**：签发/续期之后补**部署编排**（`deploy.apply/status/retry`），修掉「续期报成功、站点还用旧证书」的假成功——状态三分为 `issued`（已签发未部署）/ `deployed`（回读证明生效）/ `deploy_failed`（试过未生效），裁决**只认回读**（TLS 握手取对端叶子证书，serial + SHA-256 指纹与盘上叶子逐字节比对；因为 `site.bindSSL` 在 vhost 字节未变时短路，重绑一次不会让新证书生效）；失败按 1h/2h/4h/8h/16h 退避、上限 5 次，超限写告警并停止自动重试；插件进程不写 web server 配置、不 exec nginx，无权执行时产出受控通道步骤由管理会话执行。**诚实口径（不改本行「生产级」矩阵断言）**：本行属【矩阵断言】无一手 URL；§12 一手实测不含真实 CA 签发，ACME 签发能力的一手证据**仅限本地回环 mock CA 真签发**（`.agents/verify/ssl-acme-local-live.md`），**公网真实 CA 签发未验证**（只读探测裁决 b) 资源不全，详见 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) §2 C2） |
| PHP 运行时 | 有（多版本共存） | 有（容器化） | `runtime-php`（多版本 FPM 管理） | 生产级 | M2 | 不打包 PHP 二进制；管理宿主已装版本，缺失时给安装命令。**版本切换 + 进程守护已实现**（0.3.0 `880d00b`，主壳 `b614884`）：`guard.*` 七方法 + `use`，`setsid` + 状态落盘、无常驻 supervisor（上限 32 应用）；**扩展管理已落地**（0.4.0 `ext.install`/`ext.list`/`ext.remove`，隔离前缀 pecl、不碰宿主）；**dist / 索引已同步（当前 `runtime-php` 0.4.1）** |
| Node 运行时 | 有（PM2） | 有 | `runtime-node`（进程守护 + 端口分配） | 生产级 | M3 | 不内嵌 PM2；用插件自带的轻量守护（0.3.0 `6fc250b` 已实现：`guard.*` 七方法 + 默认版本切换 `use`；无常驻 supervisor、上限 32 应用）；**扩展管理已落地**（0.4.0 `ext.install`/`ext.list`/`ext.remove`，隔离前缀 npm、不碰宿主全局，前端已接）；**边界用例已补**（0.4.2 `9b44aa9`：22 Test / 243 RUN，四类齐备）；**dist / 索引已同步（当前 `runtime-node` 0.4.3，production）**，证据 `.agents/verify/rn-prod.md` |
| Python 运行时 | 部分（uwsgi） | 有 | `runtime-python`（venv + uwsgi/gunicorn 模板） | 生产级 | M3 | 只做模板生成与进程守护（0.4.0 `7e855ea` 已实现 `guard.*` 七方法 + 版本切换；无常驻 supervisor、上限 32 应用），不接管依赖解析；**dist / 索引已同步（当前 `runtime-python` 0.5.2，production）**；**边界用例已补**（0.5.1 `76ac4c1`：19 Test / 74 RUN，`.agents/verify/rp-prod.md`）；**扩展管理已落地**（0.5.0 `ext.install`/`ext.list`/`ext.remove`，`../kore-plugin-runtime-python/internal/pyop/call.go:75-79`；固定 argv `python3 -m pip install --target` 到 `<state>/global/py_ext`，remove 为隔离目录内受控删除，不碰宿主 site-packages，前端复用运行时扩展面板） |
| MySQL/MariaDB 管理 | 有（含备份/优化） | 有 | `db-mysql`（实例管理、慢查询、备份钩子） | 生产级 | M3 | 不内置数据库二进制；管理宿主实例，`mysqldump` 走备份插件。**dist / 索引已同步（当前 `db-mysql` 0.10.1，production）**：表数据（`tables`/`tableRows`/`insertRow`/`updateRow`/`deleteRow`）、表结构（`describeTable`）、索引（`indexes`/`createIndex`/`dropIndex`）与 `explain` 执行计划已交付（16→26 方法）；真机 `mysql:8.4.13` + `mariadb:11.8.10` 双服务端审计修复 8 处执行面缺陷（`959cbe5`，含 MariaDB 方言识别与 `IS NULL` 语义），证据 `.agents/verify/index-dbm-071.md`。**一手实测锚点**：r59 隔离容器内 BT（`:lnmp` 自带 MySQL）建库 `ELAPSED=0.112444s` 成功、1Panel 应用商店装 MySQL 8.0.46 后建库 `WALL=0.189857s` 成功（均 API + MySQL 直连回读，详见 §12 / [parity-live-evidence-r67.md](../.agents/verify/parity-live-evidence-r67.md)）；耗时不横向比 |
| PostgreSQL 管理 | 有（R37 全文：「双向同步」=库列表/元数据同步，非跨机数据复制/主从） | 有（R37 全文：主从部署属付费 xpack，有状态/复制信息展示、显式否认「复制=自动切换」、未提读写分离） | `db-postgres`（实例、连接、备份钩子） | 生产级 | M3 | 同上；逻辑备份走 `pg_dump`。R37 订正：DB 主从 round31「不做」与 G-11/VISION 契约维持、不派卡、可重开判据②未触发（详见 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) C16）。**当前 `db-postgres` 0.11.1（production）**：表数据（`tables`/`tableRows`/`insertRow`/`updateRow`/`deleteRow`）、表结构（`describeTable`）、索引（`indexes`/`createIndex`/`dropIndex`）与 `explain` 执行计划已交付（19→31 方法）；边界用例与 G-33 A1 回归已补（`.agents/verify/repo-prep.md`）。**0.7.1（`c5a240d`）修三处执行面缺陷**：① `createIndex`/`dropIndex` 返回空帧（成功时执行面返回类型化 nil `(*OpError)(nil)`，旧 `err != nil` 判成失败后交 classify 得到 `(nil,nil)`，改 `!isNilError(err)`，`../kore-plugin-db-postgres/internal/pgop/indexddl.go:46`）；② `indexes.primary` 恒 false（旧实现 `strings.Contains(indexdef,"PRIMARY KEY")` 永不命中，PG 主键 indexdef 写作 `CREATE UNIQUE INDEX …_pkey`，改 JOIN `pg_index`/`pg_class` 直取 `indisunique`/`indisprimary` 并由 `parsePgBool` 显式解析、解析失败报 `E_INTERNAL` 不静默当 false，`internal/pgop/tables.go:346-400`）；③ `instance` 两套语义统一（表操作面与 `exec` 曾强制必填、`backup`/`restore` 允许缺省，统一走 `resolveInstance`：显式名→`default`→唯一实例，多实例才要求显式；未知实例仍 `E_NOTFOUND`、多实例缺省仍 `E_INVALID`，语义不放松，`internal/pgop/tables.go:16-20`、`exec.go:35-37`） |
| Redis | 有（键浏览） | 有 | `redis`（实例、内存策略、键扫描） | 生产级 | M3 | 键扫描做限额（默认 1 万键），不做全量遍历。**dist / 索引已同步（当前 `redis` 0.8.1，production）**：逻辑库（`dbList`/`dbSelect`/`dbFlush`）与结构化 Key 编辑（`keyScan`/`keyValue`/`keySet`/`keyDelete`/`keyRename`/`keyTtl`）已交付（21→30 方法） |
| 文件管理 | 有（在线编辑/上传/压缩/权限） | 有（文件管理器） | `file`（浏览/编辑/上传/解压/权限） | 生产级 | M2 | 只允许在"站点根 + 白名单目录"内操作；越界即拒 |
| 系统设置（主机名/时区/Swap/hosts/内核参数/磁盘挂载） | 有（系统设置页：主机名、时区、Swap、hosts、内核参数、磁盘挂载） | 有（主机名/时区/hosts/swap/内核参数/磁盘） | `sysconfig`（只读概览 + 六类设置的读写面） | 基础级 | M3 | **只读面全部可用**：系统概览（主机名/OS/内核/架构/运行时长/CPU/内存/Swap/分区/负载）、hostname、时区与 NTP、Swap 用量、hosts 条目、内核参数（14 项白名单 + 只读观测项）、挂载清单与未挂载候选。**写面已接真实 root-action 通道**：`info.json` 声明 **10 条 `root_actions`**（ADR-0073 / ADR-0022 受控形状表，经内核代理执行并回读），仅受控通道缺失时如实回 `E_NEED_ROOT` / `E_UNSUPPORTED` + 可操作提示，不伪成功；`sysconfig.capabilities` 给出受控形状边界。**截至 2026-11-30 快照**写面全为 `E_UNSUPPORTED`，**当前 v0.2.0 实数见本行与 `0021-capability-advance/inventory.md` §5.3 #11**。产品分级仍基础级，升级须按 G-20 单独裁决 |
| 服务管理（systemd 单元） | 有（软件商店 + 服务管理 + 开机自启） | 有（服务管理/开机自启） | `service`（systemd 服务列表/详情/日志/配置/开机自启/保护名单） | 生产级 | M3 | **读面全部可用**：服务列表（状态色标/自启/PID/内存 + all/running/stopped/failed 四档过滤）、单服务详情（ActiveState/SubState/ExecMainPID/启动时间/重启次数/unit 文件/Requires/Wants）、日志尾部（limit ≤2000 + 时间窗白名单）、unit 配置只读（`systemctl cat` 含 drop-in 来源）、开机启动项总览（enabled + 是否 failed）、危险单元保护名单、环境探测。**写面已接真实 root-action 通道**：`start`/`stop`/`restart`/`reload`/`enable`/`disable` 由 `info.json` 声明 **6 条 `systemctl-*` root_actions**（ADR-0073 受控形状），经内核代理执行并回读 `ActiveState` / `UnitFileState`；受保护单元与受控通道缺失时仍如实回 `E_UNSUPPORTED` / `E_NEED_ROOT` + 可操作 hint 而非伪成功；`service.config.set` 按 ADR-0073 / ADR-0022 / ADR-0028 受控形状表保持 `E_UNSUPPORTED`。**截至 2026-11-30 快照**写面全为 `E_UNSUPPORTED`，**当前 v0.2.0 实数见本行与 `0021-capability-advance/inventory.md` §5.3 #11** |
| 计划任务 cron | 有（可视化 + 日志） | 有 | `cron`（任务定义 + 执行记录 + 日志） | 生产级 | M2 | 写系统 cron 或插件自有调度（二选一，按宿主探测）；任务输出落 `tasks/`。**一手实测锚点**：BT（`:latest`，r56）建计划任务 `SECONDS=0.141979` 成功并回读 crontab.db、1Panel（r56）两次 cronjob create `WALL=0.0051s` / `0.0081s` 成功并回读 total=2（详见 §12 / [parity-live-evidence-r67.md](../.agents/verify/parity-live-evidence-r67.md)）；业务动作与 kore 不同、耗时不横向比 |
| 系统监控与告警 | 有（CPU/内存/磁盘/告警；R37 全文：按分钟采集、默认保存 30 天≈43,200 点、昨天/今天/7 天/自定义切换） | 有（含告警渠道；R37 全文：可配保留天数/采集间隔，未给默认数字） | `monitor`（采样 + 告警规则 + 通知通道 + 事件历史 + 留存管理；当前 0.7.1：15 业务方法）+ 内核通知通道（Webhook / 邮件 / 企业微信 / 钉钉 / 飞书） | 生产级 | M3 | 只做本机指标；告警渠道支持 webhook/邮件/IM 机器人，不做短信/电话。**跨平台采集已实现**（0.5.0 `47cdc20`/`4395d1f`，主壳 `bc84e32`）：Linux 真机验证过，macOS / Windows 仅交叉编译 + fixture 单测、真机未验证。**R37 订正已被 round 38/task-276 据代码实证反向订正（双概念口径）**：**数据层**=60 点×60s 默认 / 上限 720 点可配 `history.json` 环形缓冲、无按天长期留存；**前端视图层**=`web/monitor.js` 已交付昨天/今天/7 天/自定义四档时间范围控件＋ts 分桶（≤720 桶取末值）＋空态（`web/monitor.js:44-55/395-449/861-902/905-935`，commit `0b924b4`，验收 `e5150c5` PASS，G-28 双端截图）。R37「无天/周视图 / 天周视图是错述」系只读插件 README 未读主仓 monitor.js 的误判；真实剩余差距=**按天长期留存 30 天**（量级差默认 60×/上限 1.5×），**round 39 已正式裁决不做并写四条可重开判据（task-279 代码实证 / G-23 留痕，见 FEATURE-GAP-BACKLOG §2 C9），不派卡**。通知渠道 BT7/1Panel6/我方5，缺短信/Bark/公众号属形态差异/有意不做，不判落后。**0.7.0 告警闭环已交付**（commit `15e811a`，验收 `.agents/verify/index-mon-070.md`）：`alertRuleList/Set/Delete`（指标 cpu/mem/disk/load + 比较符 + 阈值 + 持续时长 + 静默期，`pending`/`firing`/`acked` 状态机落盘）、`notifyChannelList/Set`·`notifyTest`（webhook/邮件/企业微信/钉钉/飞书 5 类；URL 只回 `scheme://host`、凭据只回布尔）、`alertEventList`·`alertAck`（事件历史 + 确认与静默）、`retentionGet/Set`（采样间隔 × 保留天数 + 容量估算与真实占用；超 720 点环形缓冲上限时钳到上限并给出「要真留 N 天，间隔至少 M 秒」建议，不静默许诺） |
| 防火墙/端口 | 有（可视化 iptables/firewalld） | 有（含端口放行） | `firewall`（规则管理 + 端口放行 + IPv4/IPv6 名单） | 生产级 | M3 | 不接管宿主全部规则；只管理带 `kore:` 注释的规则段，避免与运维手写规则打架。**IP 黑白名单 + 防爆破已实现**（0.3.0 `553d247`，主壳 `bcdf857`）：`ipList`/`ipAllow`/`ipDeny`/`ipRemove`/`bruteSet`。**IPv6 黑白名单已交付（firewall 0.4.0，`8746a7c`）**：`allow6`/`deny6` 集合 + `ip6 saddr` 两条链规则（白名单 accept → 黑名单/封禁 drop，与 v4 共用幂等/防爆破/审计语义），root_actions 13→19；真 nft 下发仍需 root 复验（`.agents/verify/fw-ipv6.md`）。**端口转发与规则测试已交付（当前 `firewall` 0.5.1，production；21 业务方法，0.5.0 快照为 15→22 方法）**：`forwardList`/`forwardAdd`/`forwardDelete` 端口转发 + `ruleTest` 规则命中测试 + `rulesExport`/`rulesImport`/`rulesSync` 规则集导出导入同步 |
| 网络管理 | 有（网卡/IP/网关/DNS/路由，可视化） | 有（网络配置：网卡/地址/路由/DNS） | `network`（网卡与地址、路由表、系统 DNS、监听端口、连通性自检） | 生产级 | M5 | **读面全真**：`ifaceList` 解析 `ip -j addr` 为显式结构（name/MAC/state/MTU/IPv4+IPv6 CIDR/loopback/流量/是否管理网卡）、`routeList`（IPv4+IPv6，默认路由置顶）、`dnsGet`（resolved stub 与静态 resolv.conf 分流，读每链路真实上游）、`portListen`（端口/协议/进程/地址/暴露面，低权下诚实标注进程列不完整）、`netStatus`（网关邻居表 + DNS 解析 + 外网 TCP）。**写面诚实**：`ifaceSet`/`ifaceUp`/`ifaceDown`/`routeAdd`/`routeDelete`/`dnsSet` 产出完整执行计划（原值→新值→**安装目录内**备份→应用→回读校验→回滚 + 可粘贴命令），`info.json` 已声明 **6 条 `root_actions`**（ADR-0073 / ADR-0022 受控形状）可按计划经内核受控通道执行；仅受控通道不可用时如实返回 `blocked:true` + 根因 + 打通路径（**不伪成功**）。**截至 2026-11-30 快照**写面不自动执行，**当前 v0.2.0 实数见本行与 `0021-capability-advance/inventory.md` §5.3 #11**。**断网保护**：`ifaceDown` 管理网卡 / `ifaceSet` 改管理网卡地址 / `routeDelete` 删默认路由三者强制 `confirm` 令牌，判不出管理网卡（容器/跳板/带外）时额外要求 `force=true`——"判不出来"不等于"不是管理口"，**不放宽**。三级判据：SSH_CONNECTION 服务端地址 → 最小 metric 默认路由 → `KORE_NETWORK_MANAGEMENT_IFACE` 显式指认。**零侵入（ADR-0023）**：备份落 `<KORE_STATE_DIR>/net-backups/`、变更账本 `network-changes.jsonl`（0600 + append-only + fsync），`host_paths` 显式列出会被改写的宿主路径。**后端探测**：netplan > NetworkManager > systemd-networkd > iproute2，按"谁是持久化真源"排序（Ubuntu 上 netplan 才是真源，nmcli 改的会被 `netplan apply` 覆盖）。**主壳配套**：`web/network.js`（8 分区：概览/连通性/网卡/配置表单/路由/DNS/监听端口/变更记录）+ 后端权威校验端点 `POST /api/v1/network/validate`（CIDR/网卡名/DNS/网关同网段）；G-28 双端截图 `network-{desktop,mobile}-01.png` |
| WAF | 有（专业版核心卖点） | 有 | `waf`（规则集 + 拦截日志 + L7 CC 限流 + UA / 目录扫描 / 防盗链） | 生产级 | M4 | 不做云端规则订阅；规则本地化、可 diff；先覆盖 OWASP Top10 常用 30 条。**L7 CC 已交付（2026-11-30，waf 0.7.2）**：`l7.enable/disable/status` 经受控写 `nginx.waf.conf.d` 落 `/etc/nginx/conf.d/kore-waf-cc.conf`，四道门（写 → `nginx -t` → `nginx -T` marker → reload）+ 失败回滚；真 nginx E2E（`92b6db1`）rate=2/burst=1 串行 2×200+8×503、并发 10×503、disable 恢复 200、两负例无残留；CC 前端面板已接（`58508b6`）。**P1 流量层已交付（2026-12-01，ADR-0068；当时 waf 0.9.0 + site 0.10.2，当前 v0.2.0 为 `waf` 0.9.1 + `site` 0.12.2）**：`nginx.waf.v2`（http 声明面受限 `map`）+ `nginx.waf.server.v1`（server 执行面 `valid_referers` + `if/return`）+ `nginx.vhost.v2` 固定 include（须早于任何 return/rewrite），site 升级重渲染全部 vhost、失败回退 v1；真机 E2E（`85ba5a9`）sqlmap / Nikto / evil referer 403、`/.git/` `/.svn/` 扫描 444、good / 无 Referer 200、四道门负例 `E_INVALID` / `E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 真返回零残留、disable 恢复 200。**剩余非阻断**：多 IP/TLS/生产负载未测、ModSecurity 不做；**产品分级已按 [ADR-0070](./DECISIONS/0070-waf-product-grade-18-2.md) 升生产级（2026-12-01，附 B1–B3 技术债）** |
| SSH 加固 | 部分（端口/密钥） | 部分 | `ssh-guard`（失败封禁 + 配置审计） | 基础级 | M3 | 不改 `sshd_config` 默认值，只审计并给建议；封禁走 firewall |
| 木马/文件完整性 | 有（专业版查杀） | 部分 | `integrity`（关键文件哈希基线 + 变更告警） | 基础级 | M3 | 不做病毒特征库（无云端、无二进制样本库）；做"文件被改"而不是"文件是病毒" |
| 备份（本地） | 有（含云存储 / 上传还原 / 跨面板迁移） | 有（含对象存储） | `backup`（本地备份 + 恢复还库 + 快照回滚 + 站点/数据库实体维度） | 生产级 | M2 | **本地备份已交付**（tar.gz 打包/恢复/校验 + 定时/保留/下载/进度/维度，前端已接：`../web/backups.js` 1398 行、`../web/app.js:2304/2489`、G-28 双端 `../.agents/verify/backup-redis-ui.md`）；**S3/对象存储按 G-11 明确不做**（`../kore-plugin-backup/README.md:6`）；索引 0.7.0 共 **17 个方法**、含 `backup.upload`（`../kore-plugin-backup/internal/backupop/call.go:47`、`upload.go:125`：4 MiB 分块导入 + 隐藏暂存 + create-only 落盘）但无 S3，异地走外部同步工具。**0.7.0 起补齐「备份了不能还原」的假闭环**（commit `f9b6689`+`93e69fc`，验收 `../.agents/verify/index-bk-070.md`）：**恢复还库**——`backup.restore` 新增 `database` 维度，`plan_only` 先识别备份内的库（`db/*.sql` / `db/*.pg.sql`），两级确认（短语 `RESTORE <id>` + 目标库已存在时 `acknowledge_overwrite=true`），**恢复前自动把当前库导出成快照（可回滚）**，恢复后回读表数 + 关键表 `COUNT(*)` 与备份元数据比对，MySQL 走 `mysql` 导入、PostgreSQL 走 `psql`（SQL 经 stdin，密码只走 `MYSQL_PWD`/`PGPASSWORD`，绝不进 argv）；**站点实体恢复**——`site` 维度解出站点目录后经内核受控通道（`POST /api/v1/plugins/site/root-action`）请求 site 侧重建/校验配置并回读状态与 HTTP 可用性，通道不可用时如实标 `config_synced=false`，插件进程不写 nginx 配置；**实体维度备份**——新增只读 `backup.targets` 聚合「站点」（读 site 插件 `kore-site-manifest.json` + vhost `root`）与「数据库」（读 db-mysql/db-postgres 配置再跑只读 SELECT 列库）实体，每项带 available/reason，`backup.create` 接受 `targets:[{kind,id}]`。真差距收敛为「跨面板迁移」，非写 UI 能补 |
| 日志查看分析 | 有（分类 + 检索） | 有（日志中心） | `logs`（按来源分流 + 关键字过滤） | 生产级 | M2 | 不做全文索引引擎；做"按文件 tail + 过滤 + 下载"，避免引入搜索服务 |
| 一键部署应用 | 有（应用商店） | 有（应用商店） | `app-deploy`（WordPress/Laravel/Next.js 模板） | 生产级 | M4 | 模板是"脚本 + 变量表单"，不是容器编排；失败可回滚。**dist / 索引已同步（当前 `app-deploy` 0.4.4，production）**：0.4.3 解压 ENOSPC 改 `E_INTERNAL` 并给可操作提示 |
| DNS | 有（自建 DNS） | 部分 | `dns`（区域/记录管理，转发到宿主 named 或 CoreDNS） | 生产级 | M4 | 不内置权威 DNS 服务；管理宿主已装实例。**当前 `dns` 0.6.2（production）**：边界用例 5 文件 / 19 用例 / 802 行已补（`.agents/verify/repo-prep.md`）；zone 增删 / DNSSEC 仍刻意不做（C5） |
| 容器管理 | 有（Docker 面板） | 有（容器为核心） | `container`（可选插件，Docker/Podman） | 生产级 | M4 | 可选、默认不装；与"不做容器化底座"不冲突——它是被管理对象，不是运行底座。**当前 `container` 0.6.8（production）**：边界用例 + G-33 A1 回归已补（`.agents/verify/repo-prep.md`）；0.6.3 补齐 docker 连接失败 5 类文案并收紧 fault 断言 |
| 多用户权限 | 有（角色/子账号） | 有（团队） | **不做**：单管理员 + `audit` 审计 | 不做 | 不做 | 多租户是非目标；子账号会引入权限矩阵与数据分区，破单实例模型 |
| 软件商店 | 有（官方 + 第三方） | 有（官方商店） | 内核内置 `market`（索引缓存 + 显式刷新） | 内核内置 | M2 | 无账号、无审核、无代管包；索引是静态 JSON，安装包来自插件仓库 release |
| 场景预设 | 无（逐个装） | 无（逐个装） | 内核 `installer`（8 个预设） | 内核内置 | M2 | 首装按场景一次装齐；见 [SCENARIOS.md](./SCENARIOS.md) |

## 3. 差异说明汇总

| 差异 | 原因 | 用户可见后果 |
| --- | --- | --- |
| 不做多用户/子账号 | 单管理员是鉴权与数据模型的前提（`/etc/kore/config.yaml` 单口令 + `audit`） | 团队协作只能共享一个管理员账号；操作可追溯但不可分权 |
| 不做云端扫描/规则订阅 | 红线④：无联网校验、无隐藏上报 | WAF/木马检测的规则是本地版本，需用户自己更新 |
| 不内置数据库/运行时二进制 | 单二进制 ≤ 25 MiB + 依赖白名单 3 个 | 装 kore 前需宿主已有 MySQL/PHP；插件负责探测与给安装命令 |
| 监控只做本机 | 不做集群与分布式（非目标） | 多机需每台各装一个，无聚合视图 |
| 备份不代管存储 | 无账号、不托管用户数据 | 本地备份已交付；异地/S3 按 G-11 不做，由外部同步工具搬运（backup 插件 README:6） |
| 信息密度不同 | 体验锚点：克制视觉、表格优先 | 首次使用会觉得"信息少"，熟练后操作路径更短 |

## 4. 覆盖统计

**25 项能力域**由 22 个产品插件承载（`site` 一个插件覆盖站点/域名/反代三项，故域数 > 插件数；「网络管理」域由网络能力插件 `network` 承载），另有 6 项明确不做（**截至 2026-11-30 快照**本节为「23 项 / 22 域 / 20 仓」旧口径，当前 v0.2.0 实数见 §0 与 `0021-capability-advance/inventory.md` §1/§2）：

| 分类 | 域数 | 插件数 | 能力域 |
| --- | --- | --- | --- |
| 生产级 | 22 | 19（另 `network` 承载「网络管理」域，不计入 19 产品插件评级） | 站点、域名、反代、SSL、PHP、Node、Python、MySQL、PostgreSQL、Redis、文件、服务、cron、监控、防火墙、网络管理、WAF、备份、日志、一键部署、DNS、容器 |
| 基础级 | 3 | 3 | 系统设置（`sysconfig`）、SSH 加固（`ssh-guard`）、完整性（`integrity`） |
| 合计覆盖 | **25** | **22**（另 1 个网络能力插件 `network`） | — |
| 明确不做 | 6 | — | 多用户 RBAC、集群/多机、模板市场、厂商云存储深度集成、拖拽建站、i18n 全量框架 |

数据能力口径（round 16 收口，不新增"不做"域）：**MySQL `db-mysql.exec` 受控写已交付**（两级确认 + 写白名单 + `system:admin` + 自动审计，commit `01a6729`+`0255f55`，G-28 双端证据 `.agents/verify/db-mysql-exec-ui.md`）；**PG exec 对称进行中**（task-176）；**可视化行编辑已裁决暂不做**（范围取舍，可重开判据见 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) C7，未列入上表 6 项明确不做）。本口径不改变 25 项能力域 / 19 生产级 + 3 基础级（[PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md) §6.1）/ 6 不做的计数。

## 5. 红队"对标失真"10 项处置

| 能力 | 状态 | 里程碑 | 用户如何得知 |
| --- | --- | --- | --- |
| 面板自升级 | **做** | M3 | 系统页「检查更新」+ 升级日志；不自动联网 |
| 迁移导入（宝塔/1Panel 站点与库） | **明确不做 / 已移除（2026-12-12 裁决）**：我们只是对标、不是为了替代；安装时保证服务器干净、由我们维护服务器。竞品迁入要读取竞品在宿主留下的存量配置，与该定位冲突，故站点/SSL/数据库/计划任务/伪静态迁入的 7 个端点与 4 个前端页全部移除。保留 kore 自有配置导出/导入（`/migrate/export|preview|apply`）与用户自定义伪静态（`/sites/{domain}/rewrite`），二者都不读竞品存量 | 不做 | 安装后只有 kore 自身维护的配置，不读、不改任何竞品存量；需要从零配置新环境，不提供「从宝塔/1Panel 导入」入口 |
| 审计报表（基础） | **做** | M4 | 审计页按时间/动作过滤 + CSV 导出 |
| DB Web 管理 | **由 `db-mysql` 提供**（生产级） | M3 | 插件页内嵌 SQL 控制台，标注"生产级"；**只读表结构浏览已落地**（C7，commit `335fa83`，走既有 `db-mysql.query`/`db-postgres.query` 通道，不改插件），**ER 关系图 round 14 裁决不做**（范围取舍，见 [FEATURE-GAP-BACKLOG.md](./FEATURE-GAP-BACKLOG.md) C7）；**MySQL 受控写已交付**（`db-mysql.exec`：两级确认 + 写白名单 + `system:admin` 自动审计，commit `01a6729`+`0255f55`，G-28 双端证据见 `.agents/verify/db-mysql-exec-ui.md`）；D7 剩余 **PG exec 对称**（task-176 进行中）与**可视化行编辑**（round 16 裁决暂不做，见 backlog C7）；D7 不在 ADR-0050 §5.3 明确不做清单，`:207`「先做 D2 再谈」是排序提示非禁令且 D2 已完成（按 G-06 / G-23 留痕） |
| 2FA / IP 白名单 | **已实现**（TOTP + 10 个恢复码；CIDR 白名单；默认关闭） | M3 | 安全页开关 + 登录流程二次验证：缺码 428 `E_2FA_REQUIRED`，白名单外 403 `E_IP_DENIED`（`0a66c10`，`auth/security.go`） |
| API token | **已实现**（Bearer，`read`/`admin` 两档 scope，可吊销；默认 90 天 / 上限 365 天；**R37 订正：IP/CIDR 来源绑定已由 commit `3fb0754` 闭合**——`allowed_cidrs` ≤16 条/≤64 字节/空不限制/每请求读库即时生效/只认 `r.RemoteAddr` 不读 XFF） | M4 | 设置页生成/吊销 token，展示 scope；明文只回显一次，`read` 档禁写（`0a66c10`）；IP 白名单 API 创建/回读/三态更新（`3fb0754`）。1Panel 全文另有时间戳签名防重放，属鉴权设计差异（TLS 保护）、不作缺上报；UA 绑定竞品全文亦无、非相对差距 |
| 监控历史报表 | **延后 v1.1**；M4 先做 24h 内存环形 + 落盘采样。**双概念口径（round 38/task-276 反向订正 R37「无天/周视图」误判）**：数据层=60 点×60s 默认 / 720 点可配环形缓冲、无按天长期留存（量级差默认 60×/上限 1.5×）；前端视图层=四档时间范围控件＋ts 分桶＋空态已交付（commit `0b924b4`/验收 `e5150c5` PASS/G-28 双端截图）；真实剩余差距=**按天长期留存 30 天**，**round 39 正式裁决不做并写四条可重开判据（task-279 代码实证 / G-23 留痕，见 FEATURE-GAP-BACKLOG §2 C9），不派卡** | M4 部分 / v1.1 完整 | 监控页标注"24h 环形，历史报表 v1.1" |
| 模板市场 | **不做** | — | 商店只有插件索引，无模板分区 |
| 厂商云存储深度集成 | **不做**（G-11：S3/对象存储均不内置，异地走外部同步工具） | — | 备份页只有本地备份入口，无 S3 配置项 |
| 多用户 | **不做** | — | 登录页只有单管理员；用户管理入口不存在 |

## 6. 不做清单与理由（6 项）

| # | 不做项 | 理由 |
| --- | --- | --- |
| 1 | 多用户 RBAC | 破单实例鉴权模型；要做先改数据分区与权限矩阵，等于重做产品 |
| 2 | 集群 / 多机 | 明确非目标；每台各装一个，无聚合视图 |
| 3 | 模板市场 | 需要审核与分发体系；插件索引已够，模板走 `app-deploy` 模板文件 |
| 4 | 厂商云存储深度集成 | 厂商 SDK 破依赖白名单且引入账号体系；S3/对象存储按 G-11 明确不做，异地走外部同步工具 |
| 5 | 拖拽建站 | 与"克制视觉 + 插件化"冲突，是另一个产品形态 |
| 6 | 多语言全量框架（i18n） | MVP 仅中文；「中文为主 + 英文可选」骨架已按 ADR-0021 落地，扩语言或引框架仍不做 |

## 7. 对标验收判据

"有"不是看界面有没有按钮，是看能不能跑出结果。每个能力域给出可执行判据：

| 能力域 | 验收方式（可执行） | 判定 |
| --- | --- | --- |
| 站点 | 建静态站点 → `curl` 200 → 删除后端口释放 | 三步全过 |
| 域名/伪静态 | 绑定域名 + 规则命中 301 | `curl -I` 断言 Location |
| 反向代理 | upstream 指向本地 8080 → 透传 `X-Forwarded-For` | 响应头存在且值正确 |
| SSL | 签发 → 证书链校验 → `cert.renew_due` 事件后自动续期 | 证书链 OK + 事件消费成功 |
| PHP | 部署 `index.php` → 页面输出版本号 | 200 + 版本匹配 |
| Node | 示例服务起 → 端口可访问 → `kill` 后自动重启 | 200 + 重启记录 +1 |
| Python | venv 模板 → gunicorn 起 → 访问 | 200 |
| MySQL/MariaDB | 建库、建用户、慢查询视图、备份钩子 | 四项全成功 |
| PostgreSQL | 建库、连接、`pg_dump` 钩子 | 三项全成功 |
| Redis | 键扫描上限 1 万 + 内存策略读取 | 上限生效、无全量遍历 |
| 文件 | 编辑保存、上传 10 MiB、解压、改 644 | 四项全成功 |
| cron | 每分钟任务 → 执行记录 2 条 + 输出落 `tasks/` | 记录数与输出文件匹配 |
| 监控 | 阈值触发 → webhook 收到 1 次 | 回调 payload 含指标值 |
| 防火墙 | 放行端口 → `ss -ltn` 可见；规则仅 `kore:` 段 | 断言两条 |
| WAF | 提交注入 payload → 403 + 拦截日志 | 403 + 日志命中 |
| SSH 加固 | 5 次失败登录 → 封禁 → 解封 | 规则存在/消失 |
| 完整性 | 改动基线文件副本 → 事件 + 告警 | 事件含文件路径与哈希 |
| 备份 | 本地备份一次 → 恢复并校验 sha256（S3 按 G-11 不做，不纳入判据） | 恢复成功且哈希一致；下载链路 G-28 时 0 份包未实机验证属证据缺口 |
| 日志 | 关键字过滤 + 下载 | 行数与内容匹配 |
| 一键部署 | WordPress 模板 → 前台可访问 → 回滚 | 成功 + 回滚后无残留 |
| DNS | 新增 A 记录 → `dig` 命中 | 解析结果正确 |
| 容器 | 列容器、起停各一次 | 状态变化可查 |
| 商店 | `store/refresh` → 装 → 升级 → 卸载 | 四步状态正确 |
| 场景预设 | `kored install --scenario web-pro --yes` | 插件齐备、常驻 ≤3 个、常驻合计 ≤19.2 MiB（红线 24） |

## 8. "专业版商业件"边界

宝塔/1Panel 专业版里有一部分卖点本质是**托管服务**，kore 明确不追：

| 商业件 | 依赖什么 | kore 的处理 |
| --- | --- | --- |
| 云端备份空间 | 厂商账号 + 存储计费 | 本地备份已交付；异地按 G-11 不做，由外部同步工具搬运 |
| 远程木马扫描/云查杀 | 联网特征库 | 只做本地文件完整性基线（`integrity`） |
| 多机管理/集群视图 | 中心端 + agent | 每台各装一个，无聚合视图（非目标） |
| 短信/电话告警 | 第三方通道凭据 | 只做 webhook/邮件/IM 机器人，短信与电话由用户自接（R37 全文：BT 短信需官网开通商业服务、公众号自承折叠延迟，1Panel 短信/Bark 等渠道；我方缺短信/Bark/公众号属形态差异/有意不做，不判落后） |
| 规则订阅/WAF 云规则 | 联网更新通道 | 本地规则集 + 可 diff 的规则文件 |

## 9. 节奏与覆盖目标

| 里程碑 | 新增能力域 | 累计覆盖 | 对标口径 |
| --- | --- | --- | --- |
| M2 | 站点、域名、反代、SSL、PHP、文件、cron、日志、备份、商店、预设 | 11 / 22 | 可建站、可备份、可运维日常 |
| M3 | Node、Python、MySQL、PG、Redis、监控、防火墙、SSH、完整性 | 20 / 22 | 数据与安全补齐，可替代日常面板 |
| M4 | WAF、一键部署、DNS、容器 | 22 / 22 | 专业版覆盖面收口（多用户除外） |

## 10. 对标口径的三个坑

| 坑 | 表现 | 本项目的处理 |
| --- | --- | --- |
| 把"装了"当"有" | 商店里挂着插件，但依赖没装、权限没给，点开就报错 | 每能力域有可执行验收（§6），装完必须跑通才算覆盖 |
| 把"专业版有"当"必须做" | 照抄商业件，背上账号、云服务、审核 | §7 明确五类商业件不追，写清替代路径 |
| 把"功能多"当"对标成功" | 功能数量对齐，但机器从 1 GB 吃到 4 GB | 常驻硬门禁 ≤3 个 / ≤24 MiB；能力再全也不许常驻堆叠 |
| 把"插件"当"免费扩展" | 每加一个能力就多一个常驻进程，最后回到"大而全" | 20 个插件里只有 3 个允许常驻；其余 lazy/oneshot |
| 把"面板"当"主机" | 面板自身占用比业务还高 | 主壳 ≤8 MiB、空闲 CPU ≤0.1%、空载出站 0 |

## 11. 与其他文档的关系

| 文档 | 关系 |
| --- | --- |
| [PLUGIN-CATALOG.md](./PLUGIN-CATALOG.md) | 本矩阵每一行的插件归属、能力、预算与里程碑的明细 |
| [SCENARIOS.md](./SCENARIOS.md) | 首次安装按场景选插件；预设是本矩阵的"组合装" |
| [VISION.md](./VISION.md) | 非目标与五锚点；本矩阵的"不做"必须与 VISION 非目标一致 |
| [CORE.md](./CORE.md) | `installer` / `market`（软件商店）两个内核模块的规格 |
| §13（当前版本守护证据） | 当前版本 v0.1.11 资源 / 性能 / 安全三对一手报告与独立验收的统一入口：[resource-guard-r73.md](../.agents/verify/resource-guard-r73.md) / [perf-guard-r74.md](../.agents/verify/perf-guard-r74.md) / [credential-sighup-redteam-r75.md](../.agents/verify/credential-sighup-redteam-r75.md) |

## 12. 一手同口径真机实测回填（round54–63）

> **口径升级**：§0「资源/默认参数仍【未验证】」已由本节的一手实测取代——现在**有一手同口径实测**；但**架构不可比**，**仍不作全面超越断言**。
> 完整数字、命令、退出码、commit 锚点、隔离边界与不可比项逐条见 [parity-live-evidence-r67.md](../.agents/verify/parity-live-evidence-r67.md)；本节只回填结论性锚点，**数字均逐字抄自一手报告，不四舍五入、不混口径**。

### 12.1 空载资源与首屏（RSS 双口径分列，互不混排）

| 口径 | 首屏 HTTP / 字节 / TTFB | 空载 VmRSS 中位数（面板主进程 `/proc`，或 kore `/proc`） | 宿主整容器 `docker stats` | CPU | fd | 线程 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 宝塔 `:latest` | 200 / 30569 B / 0.024618–0.058982 s（浏览器 UA，安全入口 `/btpanel`） | 81,292 KiB（≈79.39 MiB，20/20 一致） | 149.65 MiB（20×3s，min 149.1 / max 150.7，含 23–24 PID） | 2 ticks/60s（≈0.033%） | 7 | 1 | [competitor-bt-live.md](../.agents/verify/competitor-bt-live.md) `e3f5337` |
| 1Panel v1.10.34-lts | 200 / 3449 B / 0.001290–0.002718 s（安全入口 `mfy8eeeymt`，Vue SPA 壳） | 133,592 KiB（≈130.46 MiB，第二批；第一批 134,164 KiB） | 165.7–174.9 MiB（62 PIDs） | 25 ticks/60s（≈0.417%，含应用商店同步重试，非绝对静默） | 13–14 | 26 | [competitor-1panel-live.md](../.agents/verify/competitor-1panel-live.md) `6d0e5e3` |
| kore 主壳（隔离实例） | 200 / 1551 B / 0.000780–0.001526 s | 14,460 KiB（20/20 一致） | —（非容器口径） | 0 ticks/120s | 79※ | 14 | [competitor-bt-live.md](../.agents/verify/competitor-bt-live.md) `e3f5337` |
| kore 主壳 + resident 插件（terminal 0.2.2） | 200 / 1551 B / 0.000803–0.002264 s | 主壳 14,840 KiB + 插件 6,456 KiB | —（非容器口径） | 主壳 1 tick/120s | 82 + 76※ | 15 + 5 | [competitor-bt-live.md](../.agents/verify/competitor-bt-live.md) `e3f5337` |

> ※ **fd=79/82 是 round54 修复前快照，已修到 9**：commit `024abf2`（`fix(core): 启动关闭继承fd收敛G-03硬红线(79→9)`），独立验收 `b077bcb` PASS。VmRSS 主壳 14.4–14.8 MiB 在 ≤16 MiB 硬红线内，但未达 8 MiB 目标值。
> 面板主进程 `/proc VmRSS` 与宿主 `docker stats` 整容器**是两个口径**（后者含 systemd/journald/dockerd/面板子进程/缓存），严禁跨口径相比或只报其一。1Panel CPU 窗口含应用商店同步失败重试日志、BT 曾有一次 `check502Task` 冲到 242.5 MiB / 100% CPU 后回落 149 MiB / 0.03–0.1%，均如实保留、不 cherry-pick 低值。

### 12.2 典型写操作（业务动作不同、不同日，耗时不横向比）

| 动作 | 宝塔 | 1Panel | 证据 |
| --- | --- | --- | --- |
| 登录 | `bt 5` 官方重置（用户名为 `btpanel` 而非 `admin`），`status:true` | 修正 AES-256 密钥形态（32 hex 字符 UTF-8）+ 补 `EntranceCode` 头后 `CODE=200` | [competitor-bt-write.md](../.agents/verify/competitor-bt-write.md) `65571d4` / [competitor-1p-write.md](../.agents/verify/competitor-1p-write.md) `36f3b80` |
| 计划任务 | `POST /crontab` `SECONDS=0.141979` 成功 + crontab.db 回读 VERIFIED | 两次 cronjob create `WALL=0.0051s` / `0.0081s` 成功 + search 回读 total=2 VERIFIED | 同上 |
| 建站点 | r59 换 `:lnmp`（自带 nginx/php/mysql）`ELAPSED=0.285871s` 成功 + vhost/HTTP/SQLite 回读（早前 `:latest` 因无 Web 服务 BLOCKED） | r59 应用商店装 OpenResty 后 `WALL=0.254226s` 成功 + HTTP/search 回读（早前容器无 nginx 时 `CODE=500 record not found`） | [competitor-site-db-r59.md](../.agents/verify/competitor-site-db-r59.md) `1e228d5` |
| 建数据库 | r59 `:lnmp` `ELAPSED=0.112444s` 成功 + API/MySQL SHOW DATABASES 回读（早前 `:latest` 因无 MySQL BLOCKED） | r59 应用商店装 MySQL 8.0.46 后 `WALL=0.189857s` 成功 + MySQL 直连回读 | 同上 |

> 上述 BLOCKED 状态是「隔离镜像缺依赖 + 禁网口径下无法完成」的**过程记录，不是「BT/1Panel 不能建站建库」的功能结论**；r59 补齐依赖后已全部 VERIFIED。kore 侧建站亦已补齐一手同口径证据：round 68 在隔离真机用真实浏览器点「连接已检测容器」后 `site.create` 返回 `applied=true` / `status=applied`（**非** `saved_not_applied`），三重回读全绿（容器内 `nginx -T` 含 `server_name` + 带 Host 头 curl HTTP 200 + `site.list` `reloaded=true`），锚点 [site-connect-container-live.md](../.agents/verify/site-connect-container-live.md) `30467da`、独立验收终态 PASS `7b2e0c5`。kore 侧另采集到登录 0.084s / enable 插件 0.022s；业务动作不同，**该次实测未采集 kore 侧建站耗时，故不填耗时列、不与竞品耗时横向比较**。

### 12.3 架构不可比（单列，不拿主壳比整包）

kore 是**薄壳 + 独立插件**（无内置 web server，裁决37），BT/1Panel 是**单体自带 nginx/MySQL/PHP/容器运行时**。§12.1 的 RSS 比的是「各自主进程」——kore 主壳单进程 vs BT `BT-Panel` 主进程 / 1Panel `/usr/bin/1panel` 主进程；**不是** kore 主壳 vs 竞品整容器（后者含几十个进程与缓存，另列 `docker stats` 口径仅供参照）。安装耗时亦不可比：BT `:latest` pull 61.339 s / `:lnmp` pull 104.615510152 s、1Panel install.sh `3.638 s`（首次依赖准备装 Docker/compose ≈2 min 不计）——镜像体积、依赖预置与网络条件各异，**不作谁快谁慢的排名**。

### 12.4 诚实边界（不作全面超越断言）

1. 全部为**本机单机、单容器、非生产**的一手实测；只在隔离容器 + 高位端口运行，未碰 8787 主实例 / `.kore-local-*` / 宿主端口 / 宿主凭据。
2. 官方声明级数字（BT「2000 万装机」、1Panel「188→94MB」等）属【声明级】，**不与一手实测混排**，亦不作超越证据。
3. 写操作业务动作不同、同硬件不同日，**耗时不可横向比较**；观察窗口有限，不代表长期稳态或生产负载。
4. BT/1Panel 登录均走官方合法路径（`bt 5` 重置 / 修正协议字段），验证码经本地 vision 读取、未爆磅、未绕过鉴权；凭据全程 `[REDACTED]`。
5. **结论仅事实并列，不作"全面超越竞品"断言**——能力覆盖、资源、易用性的整体判断仍以 §0 的历史结论（功能全面超越=弱/不成立）与 §3 差异说明为准。
6. kore 建站 VERIFIED 属**本机隔离环境**（`nginx:alpine` 容器 + 隔离 kored 0.1.9），不代表所有发行版 / 容器形态。

> 对标不是"功能数量对齐"，是**每个能力都能说清由谁提供、什么时候有、差在哪**。矩阵里出现"后续支持"这类词，就等于没回答。

## 13. 当前版本 v0.1.11 守护证据（一手，非超越断言；2026-11-30 历史快照，当前内核 v0.2.0 见 `Makefile:29` 与 `0021-capability-advance/inventory.md` §1）

> 本节只把当前版本 v0.1.11（版本常量 `cmd/kored/main.go:17` = 0.1.11）已验收的三份一手守护证据建统一入口：资源（r73）/ 性能（r74）/ 安全对抗（r75），每份均含一手报告 + G-09 独立验收。数字逐字抄自一手报告，不四舍五入、不自算、不改口径；**这里只是当前版本自家守护证据，不构成对 §12 竞品实测的任何超越断言**，架构不可比与 §0 历史结论不变。§12 标题锁定 round54–63，历史数字一字未改。

### 13.1 资源守护（r73）

- 一手报告 [resource-guard-r73.md](../.agents/verify/resource-guard-r73.md)（commit `99b64ba`，118 行）；独立验收 [resource-guard-r73-verification.md](../.agents/verify/resource-guard-r73-verification.md)（commit `c6cea2e`，138 行，总评 PASS）。
- 隔离实例 `127.0.0.1:51989`（非 8787）、pid 13、60s 空闲窗口、`close_fds=True` 干净启动。
- 五项硬红线 PASS：fd T0/T1=9、goroutine=9、CPU Δ1 tick=10ms/60s、出站 0、ticker 去白名单 0 行（唯一 `internal/core/scheduler/loop.go:18`）；healthz 200。
- VmRSS 主采中位 **17352 KiB** 表面超 16 MiB，四组对照证为共享页假象：宿主 `bin/kored` 17352 / 同 sha 字节一致私有副本 14744（差 2608 KiB）/ 隔离重编译 14560 / v0.1.4 对照 14508；基线 [g19-idle-live.md](../.agents/verify/g19-idle-live.md) v0.1.4=14656 KiB。smaps 同一 `r-xp` 段：宿主 Rss 4872 / Pss 2436 / Shared_Clean 4872 / Private_Clean 0 vs 私有副本 Rss 4488 / Pss 4488 / Private_Clean 4488；RssAnon 四组 4944–5264 无版本性增长。**不构成资源回归**。
- 诚实标注：verifier 明确「运行态数值未独立重放」（harness / 隔离实例 / 对照二进制已删），采信一手证据 + 逻辑自洽复核；不调参、不回派优化卡（G-22）。

### 13.2 性能守护（r74）

- 一手报告 [perf-guard-r74.md](../.agents/verify/perf-guard-r74.md)（commit `7c502dc`，167 行）；独立验收 [perf-guard-r74-verification.md](../.agents/verify/perf-guard-r74-verification.md)（commit `291878f`，110 行，总评 PASS）。被测 `c6cea2e`（`e880efc` 后仅文档、代码零 diff）。
- 方法逐字对齐 [perf-regression-r48.md](../.agents/verify/perf-regression-r48.md) §1.1：Python `http.client` 每请求新建 TCP、`perf_counter` 包围 request→read、n=200 弃 30 预热、nearest-rank 第 190 位=p95；隔离端口 55331、A/B 55333。
- p95（v0.1.11）：healthz 0.5252 / system-info 401 0.5625 / auth/session 带会话 0.6757 / system-info 带会话 0.7280 ms；login×5 mean 71.14ms；未认证拒绝 0.6209ms；就绪 51.95ms≤1000ms；5xx=0。
- 吞吐 req/s（单/4/8/16）=2754.8 / 3942.1（峰值）/ 3445.4 / 2742.5，err=0；口径为客户端保守下界，非服务端极限。
- 受控 A/B（HEAD→BASE v0.1.4→HEAD）：healthz p95 H1=0.5473 / BASE=0.5410 / H2=0.5380 ms，统计等价。r48→r74 数字差异归机器负载（r48 loadavg 5.4–5.8 vs 本轮 2.9–3.8）+ GIL / 建连噪声，**非代码因果，不包装成性能提升**。p95≤50ms PASS（最慢 0.728ms 约 69× 余量）；不派优化卡（G-22）。

### 13.3 安全对抗（r75）

- 一手报告 [credential-sighup-redteam-r75.md](../.agents/verify/credential-sighup-redteam-r75.md)（commit `a4c4ff5`，355 行）；独立验收 [credential-sighup-redteam-verification.md](../.agents/verify/credential-sighup-redteam-verification.md)（commit `50b381d`，224 行，总评 PASS）。被测 SHA `291878f`（v0.1.11-6-g291878f，代码与 `e880efc` 零 diff）。
- 总评 PASS（0 可利用漏洞）；五类攻击面 14 可测子项、4 informational、3 未验证/限制。
- ① CLI 四模式重置（`--set` / `--generate` / `--hash`）凭据 GONE、P2 200 / P1 401；② 删除 fail-open 只告警不吞重置、state_dir 外诱饵无误删；③ SIGHUP 是 OS 信号非 HTTP 可达、10 连发只 1 次真实吊销、冷字段夹带 ignored；④ 旧 cookie 在 system/info / audit / security/status / alerts（含 POST）/ logout 全 401、50ms×50 交错无复活；⑤ `/proc` cmdline 无口令、日志 / 配置 / 审计库无明文。
- V4b must_change 非阻断（`X-Kore-Password-Hint:1`）与 V4c API token 独立存活属 ADR-0055 / [SECURITY.md](./SECURITY.md) 既定设计，判 NOT_APPLICABLE。
- V5a 补测（round77）：原 NOT VERIFIED 项已用 `dsh-root` 提权→降 nobody 补测为 PASS / VERIFIED，见 [credential-v5a-live-r77.md](../.agents/verify/credential-v5a-live-r77.md) `5be18de` + 验收 `026de5d`；误配边界不判默认部署 VULN。

### 13.4 诚实边界（必须原样保留，不得弱化）

1. 三份均为本机隔离实测，非生产、未碰 8787 / 宿主。
2. RSS 17352 是共享页假象、私有副本 14744 / 隔离重编译 14560 才是可比口径，不与 §12 竞品 docker stats 混排。
3. p95 亚毫秒级是本机低负载客户端口径，非服务端极限、非 SLA。
4. 吞吐单客户端 GIL 保守下界。
5. 安全红队 V5a 低权降权原判 **NOT VERIFIED**（成因是 harness 限制：pt 直接 setpriv 被内核拒，非产品结论），已由 round77 补测为 **PASS / VERIFIED**：用 `dsh-root` 提权→`setpriv` 降 nobody 实测，默认防护（config 644 / 配置目录 755 pt 属主 / state 700）下 nobody 执行 `admin-password --set --stdin` 在 `atomicWrite0600 → CreateTemp` 处被目录写权限拒绝（rc=2），哈希不变、旧口令 200 / 新口令 401，静态 0600 保护得到动态确证；误配 config 目录 777 时 nobody 能改哈希，如实记为「配置错误前提下的行为」且**不判默认部署 VULN**（场景 C 坐实边界是配置父目录写权限，非 state_dir）。锚点 [credential-v5a-live-r77.md](../.agents/verify/credential-v5a-live-r77.md) `5be18de` / 独立验收 [credential-v5a-live-verification.md](../.agents/verify/credential-v5a-live-verification.md) `026de5d`。V4d 竞态 50ms×50 采样级非形式化、ApplyCredentialSnapshot 返 false 未构造出可利用场景——这两项仍**不写成 PASS**。
6. 不作「全面超越竞品」断言——这里只是当前版本自家守护证据，架构不可比与 §0 历史结论不变。
