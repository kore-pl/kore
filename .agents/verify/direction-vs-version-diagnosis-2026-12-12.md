# 功能方向 vs 版本诊断：8787 控制台"功能不对"抱怨

> 状态：只读诊断 · 日期：2026-12-12 · 触发：用户访问 8787 后反馈数据库/文件/网站功能定位错误、操作麻烦，问"是一直没改，还是版本一直是老版本？"
> 口径：只读。结论基于 git 历史、ADR、落盘审计、前端/插件代码逐行核对；未修改任何代码、未验证 UI 实机渲染。

## 0. 一句话结论

**主要是"功能方向一直如此、长期没做方向性重做"，不是"服务没加载新代码"。**

运行实例比仓库 HEAD 旧一个 patch（0.1.16 vs 0.1.17），但用户抱怨的数据库/文件/网站三个页面前端与当前源码逐字节一致；版本差异只落在容器页一处安装预览文案上，解释不了方向性抱怨。

## 1. 版本证据：不是这三个页面的问题

- 运行服务：`systemctl status kore` → `Main PID: 443020`，命令行 `/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config .../config/config.yaml`，启动于 2026-12-12 10:33:57。
- `./bin/kored version` → **kored 0.1.16**（bin/kored sha256 `b2365f42…`，mtime 12-08 17:53）；`./dist/kore-0.1.17/kored version` → **kored 0.1.17**（sha `4e4b341b…`，mtime 12-11 23:57，对应 HEAD 提交 `32a8086`）。
- `web/embed.go:1-5` 明确 `//go:embed dist/`，静态资源随二进制编入。逐文件比对 8787 实际返回 vs `web/dist/`：
  - `db.js` / `files.js` / `sites.js` / `shell.js` / `index.html`：**逐字节一致（IDENTICAL）**。
  - 唯一差异 `container.js`：服务端 77043 B vs 本地 77201 B；diff 只少提交 `53e34a5`（"安装预览读取后端 package_manager 键"）的 3 行（`mgr = pv.package_manager || st.manager`）。容器引擎安装功能本身两边都有。
- 结论：刷新到 0.1.17 只补容器页一处文案逻辑，**不改变数据库/文件/网站的功能定位**。

## 2. 设计之初的定位：连接/查询/受控文件操作/nginx vhost，不是"管理软件"

- `.agents/LOG/DECISIONS.md:54`（2026-11-22，用户亲自下的架构红线，裁决 37）：否决"site 强制捆绑 nginx 且唯一"，采纳"web 服务器完全跟随 site 插件、可选、多实现——对接宿主已安装的 nginx/caddy/httpd"；`AGENTS.md:13` 同款硬约束。
- `docs/VISION.md:72-73`：`internal/core/` 不允许出现"站点/备份/证书/数据库"业务语义；`:136`"建站是 site 插件能力，UI 是表格与表单，不是画布"；`:178/:183/:185` 七条契约锁定，推翻须 ADR + architect + 蓝军双评审。
- `docs/CORE.md:19`：内核只做插件生命周期编排，不实现任何具体运维功能。
- 首版提交本身就是这个定位：`e912ae5`（2026-11-22）"feat(web): 数据库管理页（**实例/库/SQL 控制台**）"；`15583e7`（2026-11-22）"文件管理/网站管理/计划任务三视图"。
- `docs/DECISIONS/0050-db-and-runtime-aggregation.md`（accepted，2026-11-24）：§1.1 方法面只有 `instances/databases/query/status/config`（连接与查询）；§2"按能力域聚合，显式化已有的 B"；§2.2"聚合页不得因为页面聚合就去重做插件侧规则"；§2.3"装解释器、切版本 v1 不做"。
- `docs/USABILITY.md:53/:62/:98`：把内部术语"实例"统一改成白话"数据库连接"——文案层确认产品语义就是连接管理。
- 当前代码：`web/db.js:1-15` 调 `db-mysql.instances/.databases/.query/.status` 与 `db-postgres.*`；L2 是建库/用户/授权/导入导出（`web/db-l2.js:1-6`），表数据在 `web/db-tables.js`。`web/files.js:1-12` 是 `file.list/read/write/mkdir/rename/…` + L2 上传/下载/压缩/解压/权限，受配置根目录约束。`web/sites.js:1-11` + `web/site-edit.js:1-9` 是 `site.list/get/create/bindSSL/setRewrite/setProxy/setPHP` nginx vhost 配置。全部走 `POST /api/v1/invoke/<plugin>/<method>`（`internal/core/httpapi/handlers_invoke.go:39-51`）。`internal/` 下无 db/file/site 业务模块。

## 3. 改过吗？——改的是易用性与局部能力，不是方向

- 2026-11-24 反馈后确有改动，但性质是修补而非重定位：
  - `c88809d` 一级导航 24→10 项，插件视图降为任务内 tab；
  - `9547814` 错误/空态统一、内部术语"实例"清零；`d970fa5` 实例→数据库连接；
  - `7b85228` 数据库/Redis 自动检测+一键连接；`5841873` 补交表数据管理界面；`9628a3e` SQL 控制台多标签/历史/导出；
  - `a64bf57 file-manager-rebuild` 经 `git show --stat` 核实**只提交了 2 张截图**，并非文件管理重做。
- 三模块最后代码改动：`web/db.js` → `9628a3e`（12-01）、`web/files.js` → `c3b1104`（11-30）、`web/sites.js` → `7be2508`（12-01）。之后无方向性重做。
- 近期两点向"软件管理"靠拢但很窄：`docs/DECISIONS/0074-package-manager-root-surface.md` §0/§2（12-02/04）只开放 apt/dnf 闭集内数据库软件包的**安装/升级/卸载**；`docs/DECISIONS/0075-container-engine-package-surface.md` §0/§2（12-08）只扩容器引擎包闭集。`CHANGELOG.md:20`（0.1.17）记录容器引擎页签落地。均未把三页变成"管理数据库软件/web 服务器软件"的运维面板。
- "没法用"有独立设计记录：`docs/DECISIONS/0069-site-default-root-var-www.md` §1.1 F3/F4 实锤默认站点根 100% 撞受控写（400 E_INVALID）；`docs/DESIGN-CLEAN-SITE.md` §1.2 A–E 列"无 nginx 时配置写进去、site.create 仍报 applied=true 但没人服务"等五条坏路径；`web/site-edit.js:20,73` 写死 `/var/www/<域名>`。属产品取舍与实现闭环问题，非旧版本问题。

## 4. 用户"很早就说过"属实，但当前精确原话无落盘

- `.agents/verify/usability-audit-2026-11-24.md` 文件头："用户 2026-11-24 连续 8 条反馈 + 追加 2 条"；`:1.1`"怎么还有个已装插件的菜单啊"；`:69` 文件管理用户原话"**什么垃圾玩意**"。
- `.agents/verify/page-audit-2026-11-24.md` 文件头："用户连续 13 次反馈『简陋』，最后一条『每个页面都排查吧，全是简陋的问题』"；`:168`"更扯淡"；`:253`"用户点名的 13 条……真正该重做的是 SSL、容器、备份路径、商店-插件合并 4 处"。
- `.agents/LOG/DECISIONS.md:141`（G-33 动机"用户连续 13 次反馈产品简陋"）、`:145`（裁决：不按 13 条原话线性返工，只改 3 件杠杆事）——当时明确评估过并选择"不做方向性返工"。
- `.agents/verify/db-tables-ui.md:5`（12-01）用户原话"**数据库对数据库的管理基本为 0**"，结论"能力已交付、入口没闭环"。
- 全仓搜索：本轮原话"管理数据库软件/开发的事情不是服务器管理的事情/多种不用的 web 容器软件/操作太麻烦"**零命中**。准确说法：同类方向/易用性抱怨至少从 2026-11-24 起有连续落盘记录，本轮更尖锐表述首次出现（或仅口头）。

## 5. 底层有能力但没接到页面

- `kore-plugin-db-mysql/info.json` 的 `method_capabilities` 列有 `db-mysql.package.plan/install/upgrade/uninstall` 与 `db-mysql.server.start/stop/restart/reload/enable/disable/logs`（另有 `tables/tableRows/describeTable/indexes/explain/insertRow/updateRow/deleteRow/createIndex/dropIndex`）。
- 但 `web/dist/db.js` 从头到尾是"连接/一键连接/库列表/只读 SQL 控制台"，**一个软件管理入口都没接**。用户"数据库管理是管理数据库软件，现在是管理数据库连接"的判断属实，根因是能力未呈现，不是没做。

## 6. 用户澄清的产品定位（2026-12-12 口述，待 ADR 固化）

> 用户原话两句：「服务器管理，不一定是面板」「面板只是其中一个插件」。

- **本体 = 服务器管理系统**：CLI + API + 插件能力面才是产品；Web 面板只是众多插件/前端之一，不是产品本身。
- 这与项目既有架构原则一致（`AGENTS.md` 读前必知第 1 条：薄壳不内置运维功能、一切能力由插件提供；`docs/CORE.md:19`）。
- **当前现实差距**：
  1. 面板**尚未插件化**——`web.Dist` 经 `//go:embed dist/` 编入 kored（`internal/core/httpapi/server.go:32-40,650-695`），`serve` 仅 `--config`/`--state-dir`（`cmd/kored/flags.go`），无 `--no-web`，面板与内核焊死；无 panel/web 类插件仓。
  2. 服务器管理能力已存在于 CLI（`kored` 12 个子命令：install / verify-package / uninstall / audit / status / upgrade / restart / admin-password 等，`cmd/kored/main.go:50-71`）与插件方法面（db 的 `package.*` / `server.*`），但被内嵌面板当作呈现层包裹。
- **含义**：用户抱怨的三页"功能不对"，根因不是老版本也不是没改，而是"能力在 CLI/插件层、面板做成内嵌大杂烩前端"与"面板只是插件之一"这一定位的结构性冲突。

## 7. 待用户裁决的下一步

按上述定位，方向不再是"把面板改成运维面板"，而是两种产品级变更之一（均需 ADR + architect + 蓝军双评审，见 `docs/VISION.md:178`）：
1. **面板插件化**：把内嵌 Web 面板抽成独立插件（或至少可关闭/可替换），内核回归纯 CLI + API + 插件调度；
2. **能力一等公民化**：把 `package.*` / `server.*` 从插件内部方法提升为一等 CLI 子命令 / API，面板仅作可选视图。

本文档只做诊断与定位记录，不含方案与实现；具体走哪条由用户裁决后另起 ADR。

**后续（2026-12-12 同日）**：用户追加第三句「面板本身也不对，面板的内容没有几个模块功能正确」，把问题从定位层级推进到**功能正确性**。方向裁决已起草为 [ADR-0078](../../docs/DECISIONS/0078-server-management-panel-is-a-plugin.md)（proposed，待双评审）：服务器管理为本、面板是插件之一，并登记"易用性口径掩盖功能定位错误"这一结构性缺口。24 模块的逐模块功能正确性重审（按"管软件/服务实例本身，不是管连接/查询/数据"判据）由独立审查卡产出，结论未回前不预断。
