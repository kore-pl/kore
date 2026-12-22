> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> title: ADR-0080 阶段1 插件承载视图真实功能 E2E（G-28 双端截图）：6 个插件域全部真实成功
> date: 2026-12-23 · owner: e2e-functional（独立 verifier，G-09；未参与实现） · gate: G-07 / G-28 / G-29
> status: PASS（6 个插件域真实功能；未测项见 §8）

# 0018 主壳 SolidJS 重构 · 插件承载视图真实功能 E2E（e2e-functional）

> Timeline：tree `tree-55511702ab6ffe3f`（收尾迭代轮）。任务板 id 未在本卡给出，按 lead 消息里的 G-09 执行。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[AGENTS](../../../AGENTS.md) G-07 / G-28 / G-29、[RUNBOOK](../../../docs/RUNBOOK.md)、[QUICKSTART](../../../QUICKSTART.md)、[e2e-browser](e2e-browser.md)、[e2e-round2](e2e-round2.md)、[final-gate](final-gate.md)，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码 / 文档（本报告、证据目录与截图除外）；未 commit / push；未碰宿主运行态（`.kore-local*`、8787、`data`、`config`、`bin/kored` 均未触碰）；未装宿主系统包；临时管理员口令与数据库口令只存在于 VM 的 `/tmp` 隔离实例，报告与证据一律 `***`。

## 0. 结论先行

**PASS（插件承载视图的真实功能）。** 在临时 Ubuntu 24.04 VM 的隔离 kore 实例（`127.0.0.1:18893`，独立 config/state/run/log，管理员临时凭据）上安装 8 个真实插件并启用，用真实 Chromium 逐项操作：

- **6 个插件域、23/23 步断言全部通过**：`site`（建站 / 启停 / 删除 / nginx 真实生效）、`file`（浏览 / 新建目录与文件 / 在线编辑保存 / 删除进回收站）、`backup`（创建并执行备份 / 列表 / 删除）、`db-mysql`（连接 MariaDB / 库 / 表 / 只读 SQL 查询）、`monitor`（系统监控真实数据 + 进程列表与详情）、`logs`（配置来源 / 读取 / 关键字搜索）。
- 每个功能都是**真实成功**：不是空态、不是假按钮。例：站点 `HTTP=200` 由 nginx 响应；备份 618 B / 2 条目真实落盘并删除；SQL 返回种子表的两行（alpha / beta）。
- **零未捕获 JS 异常**（`pageerror` 全空），零静态资源 404；console/网络错误只有预期的登录前 401 与「discover 插件未装」的 404（§6）。
- 双端截图 12 张（6 个场景 × 桌面 1440×900 full-page / 手机 390×844），实测宽高见 §5 与 `09-screenshot-manifest.txt`。
- 未验证项（恢复向导、定时备份、file 回收站恢复、service 启停、db-postgres 等）见 §8，均如实标注。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主共享工作树 `/home/pt/Work/GolandProjects/kore-pl`（含未提交改动，不是 `git archive`） |
| 快照时间 | `2026-12-23T03:32:08+08:00`（Asia/Shanghai） |
| 快照包 | `kore-pl-snapshot.tar`（534,835,200 字节，6342 个成员） |
| sha256 | `3fd6965f1fb07901ae64edb875ae2c56eb89d7815214320eacf40835d5f98387` |
| 传输校验 | VM 内 `sha256sum` 与宿主逐字一致；`tar -xf` 到 `~/kore-pl`，`EXTRACT_EXIT=0` |
| 包含仓库 | `kore`（HEAD `40582a5`，108 项脏改动）、`kore-plugins`（`a59e76c`）、`site`（`489aa79`）、`file`（`c55e491`）、`backup`（`e7755a8`）、`db-mysql`（`c7818fd`）、`db-postgres`（`12edbc5`）、`logs`（`e2cc3d4`）、`process`（`1907e91`）、`service`（`24a3009`）、`monitor`（`db44dce`） |
| 排除 | 任务指定：`.verify-gocache*`、`node_modules`、`.pnpm-store`、`web/dist`；另按 G-29 / 体积排除 `.git`、`.tmp*`、`.kore-local*`、`.screenshots`、`kore/{data,logs,run,bin,dist-legacy}` |

> 快照是共享工作树的瞬时状态；03:32:08 之后其它并行 agent 的改动不在本次结论内。VM 内 `make build` 重新生成 `web/dist`，未使用宿主产物。

## 2. 环境

### 2.1 VM

| 项 | 值 |
| --- | --- |
| VM | `kore-e2ef`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.43` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，`VIRT_INSTALL_EXIT=0` |
| 服务进程 | 隔离实例以 `sudo systemd-run --unit=kore-e2e --setenv=KORE_HOME=/tmp/kore-e2e ... kored serve --config /tmp/kore-e2e/config.yaml` 运行（root，独立 unit cgroup） |

### 2.2 工具链（VM 内）

| 工具 | 版本 | 来源 / 校验 |
| --- | --- | --- |
| Node | `v24.21.0` | 宿主同版本 nvm 目录经 ssh tar 流式拷贝 |
| pnpm | `12.30.1` | 随 Node 前缀 |
| Go | `go1.26.8 linux/amd64` | 宿主 `/usr/lib/go`（Debian 包）`tar -h` 解引用符号链接后拷贝 |
| make / gcc / git | 4.3 / 13.3.0 / 2.43.0 | Ubuntu 24.04 apt |
| nginx | `1.24.0` | Ubuntu 24.04 apt（site 域需要） |
| MariaDB | `10.11.14` | Ubuntu 24.04 apt（db-mysql 域需要） |
| Playwright | `1.66.1` | `npm install playwright@1.66.1` |
| Chromium | `161.0.8219.4`（Playwright `chromium-1260` / headless shell） | `npx playwright install --with-deps chromium` |

## 3. 构建与隔离实例（G-29）

### 3.1 构建（VM 内 `~/kore-pl/kore`）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | `Done in 4.3s using pnpm v12.30.1` |
| 2 | `make build`（含 `pnpm -C web run build` + `go build`） | **0** | `✓ built in 436ms`；`[OK] Vite 构建完成: web/dist/index.html web/dist/index.js web/dist/index.css`；`[OK] 构建完成: ./bin/kored` |

`bin/kored` 13,770,914 字节；`kored version` → `kored 0.1.20` / `协议 kore.plugin.v1`。

### 3.2 隔离实例

| 项 | 值 |
| --- | --- |
| 配置 | `/tmp/kore-e2e/config.yaml`（0600，口令哈希 `***`） |
| state / run / log | `/tmp/kore-e2e/state`、`/tmp/kore-e2e/run`、`/tmp/kore-e2e/log`（全在 VM 的 `/tmp`） |
| 端口 | `127.0.0.1:18893`（不碰宿主 8787） |
| 插件索引 | 快照内 `kore-plugins/index`（`paths.index_dir`，只读引用） |
| KORE_HOME | `/tmp/kore-e2e`（站点默认根落在 `/tmp/kore-e2e/sites/<域名>`，隔离） |
| 管理员口令 | 18 位随机，仅写 VM `/tmp/kore-e2e/admin.pw`（0600）；`kored admin-password --set --stdin` 写哈希（`***`） |
| 进程 | `kore-e2e.service`，日志末行 `kore ready ... addr=127.0.0.1:18893`；`/-/healthz` → **200** |

> 本轮**未改动主实例运行态配置**：`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `bin/kored` 均未触碰；所有写入都在 VM 的 `/tmp` 内。

## 4. 插件安装（8 个真实插件）

`kored install --package <dist/*.tar.gz> --sha256 <sha256sum> --config ... --index-dir ...`（服务未启动时，离线本地包）逐条安装，全部来自快照内 dist：

| 插件 | 版本 | 安装退出码 | 结果 |
| --- | --- | ---: | --- |
| site | 0.12.1 | 0 | `installed site 0.12.1` |
| file | 0.3.7 | 0 | `installed file 0.3.7` |
| backup | 0.7.1 | 0 | `installed backup 0.7.1` |
| db-mysql | 0.10.0 | 0 | `installed db-mysql 0.10.0` |
| db-postgres | 0.11.0 | **2** | `安装失败: installer: 插件版本冲突: 插件 db-postgres 与已装的 db-mysql 冲突（db-postgres 的 conflicts 声明了 db-mysql），请先卸载 db-mysql 再安装` |
| logs | 0.5.5 | 0 | `installed logs 0.5.5` |
| process | 0.3.1 | 0 | `installed process 0.3.1` |
| service | 0.2.2 | 0 | `installed service 0.2.2` |
| monitor | 0.7.0 | 0 | `installed monitor 0.7.0` |

安装后经 `POST /api/v1/plugins/{id}/enable` 启用（8/8 HTTP 200）。运行态（`05-installed-plugins.txt`）：`site resident ready`，其余 `lazy`（首次调用冷启，`state=ready/stopped` 属正常），`depth_level` 均为 `production`。`db-postgres` 与 `db-mysql` 声明互斥，同一实例只能装一个，本轮选 `db-mysql`。

## 5. 逐功能结果

判据：每项都要么真实成功（DOM 文本 / 表格行 / 成功提示 + 后端状态），要么明确失败并贴后端错误原文。下表「实际」均摘自 `07-e2e-results.json` 与当轮页面文本。

| 域 | 操作 | 期望 | 实际 | 证据 | 截图 |
| --- | --- | --- | --- | --- | --- |
| site | 填域名 `e2e2.kore.test` →「一键创建站点」 | 目录 + index.html + vhost 创建并 reload | **成功**：`已建好 e2e2.kore.test（2 步全部完成）`；`创建站点目录 成功 · 目录已创建并写入默认首页 index.html（新建）`；`创建站点 成功 · /etc/nginx/conf.d/kore-site-e2e2.kore.test.conf；已生效；nginx -t 通过；reload 已重载` | `04-instance.log`：vhost 原文 + `curl -H 'Host: e2e2.kore.test'` → `HTTP=200`，`nginx -t` successful | `site-functional-{desktop,mobile}-20261223.png` |
| site | 对 `e2e-del.kore.test` 点「停用」/「启用」 | 状态切换且 nginx 真实摘除/写回 | **成功**：`已停用 …（applied=true，reloaded=true）`、`启用状态 已停用`、`未加载`；再启用 `已启用 …（applied=true，reloaded=true）`、`已启用` | 结果卡「插件返回」字段（域名 / vhost 路径 / nginx -t 通过 / 已 reload / 整体生效） | 同上 |
| site | 行内「删除」→ 确认弹层「确认删除」 | 站点从列表消失 | **成功**：弹层按钮 `× / 取消 / 确认删除`；`已处理删除：e2e-del.kore.test`、`已删除 是`；列表不再有该行 | 结果卡「删除结果」 | 同上 |
| file | 进入 `/tmp/e2e-files`，新建目录 `demo-dir`、文件 `note.txt` | 列表出现真实条目 | **成功**：表格出现 `demo-dir/`（0755）与 `note.txt`（0 B） | 文件列表表格行 | `file-functional-{desktop,mobile}-20261223.png` |
| file | 点选 `note.txt` →「编辑」→ 写入文本 →「保存」 | 保存成功、编辑器关闭、磁盘内容更新 | **成功**：编辑器关闭（`.files-editor-pane` 0）；VM 内 `note.txt` 28 B，内容 `kore e2e functional 20261223` | `debugEdit`: `editorPane=1, saveOps=["保存","取消"], taAria=编辑文件：note.txt`；保存后 `editorPaneAfter=0` | 同上 |
| file | 行菜单「删除（进回收站）」→「移入回收站」 | 行消失、回收站 +1 | **成功**：确认弹层按钮 `× / 取消 / 移入回收站`；行消失；`回收站（1）`；回收站表列出 `/tmp/e2e-files/note.txt 文件 28 B` | 回收站表格 | 同上 |
| backup | 名称 `e2e-backup`、源 `/var/www/html` →「创建备份」 | 作业执行成功、列表出现 | **成功**：`备份已创建：e2e-backup-20261222T194509Z · 618 B · 2 条目 · sha cbe7a951ecec · 4ms`；`备份完成 · 618 B · 2 条目 成功`；列表 1 行（正常）+ 最近作业「成功」 | 创建结果卡（大小 / 条目 / sha256 / 耗时） | `backup-functional-{desktop,mobile}-20261223.png` |
| backup | 列表行「删除」→「确认删除」 | 备份与 sidecar 删除 | **成功**：`已删除备份 e2e-backup-20261222T194509Z`；`备份份数 0`、`占用空间 0 B` | 状态提示 + 统计卡 | 同上 |
| db-mysql | 「配置连接」填 `127.0.0.1:3306`、用户 `kore`、口令 `***` →「保存并连接」 | 连接成功、显示版本与库 | **成功**：`已连接 MariaDB 10.11.14（127.0.0.1:3306）`；连接卡 `可达 / 10.11.14 / 连接线程 1 / 最大连接 151`；库列表 `kore_e2e` | 连接卡与库列表 | `db-functional-{desktop,mobile}-20261223.png` |
| db-mysql | 点库 `kore_e2e` | 表结构出现 | **成功**：`kore_e2e · 1 张表` → `demo` | 表结构面板 | 同上 |
| db-mysql | SQL 控制台 `SELECT * FROM kore_e2e.demo LIMIT 20` →「执行」 | 返回真实数据行 | **成功**：结果含 `alpha` / `beta`（种子两行）。（首轮写 `SELECT * FROM demo` 时后端原文 `ERROR 1046 (3D000): No database selected`，是 SQL 本身未选库，不是插件缺陷） | 结果表 | 同上 |
| monitor | 打开监控页 | 真实系统数据（非空态） | **成功**：`数据来源：monitor 插件 · Linux 系统文件`；CPU `1.3 %`、内存 `775.2 MiB / 3.8 GiB (19.8%)`、负载、运行时长、磁盘容量、网络累计、进程 Top10、163 个进程 | 页面文本 | `monitor-functional-{desktop,mobile}-20261223.png` |
| process | 打开进程页 | 真实 `/proc` 进程表 | **成功**：`已显示 20 / 共 163 个进程`；表格 7 列（PID / 名称 / 用户 / 状态 / RSS / CPU% / 命令），首行含 `kore-process`、`kore-logs`、`chrome-headless` | 表格行 | 同上 |
| process | 点进程行 | 详情可读 | **成功**：行详情显示 PID / RSS / 命令等字段 | 详情文本 | 同上 |
| logs | 「添加来源」填 `app=/tmp/e2e-log/app.log` →「保存并生效」 | 来源出现且可读 | **成功**：`1 个来源`、`app 可读 app.log 183 B` | 来源栏 | `logs-functional-{desktop,mobile}-20261223.png` |
| logs | 选来源 →「刷新」 | 显示真实日志行 | **成功**：显示 `INFO … line one` 等 3 行，`扫描 183 B` | 日志流 | 同上 |
| logs | 搜索关键字 `warning` | 只留命中行 | **成功**：`WARN kore e2e functional warning line two`，`命中 1 行 / 共 ≥183 行 · 扫描 183 B` | 日志流 + 统计 | 同上 |

汇总：`07-e2e-results.json` 中 6 个场景 `status=ok`，23 个断言步骤全部 `ok=true`。

## 6. 错误清单与判定

原始记录：`07-e2e-results.json` 的 `errors` / `httpErrors`，明细整理见 `08-console-network-errors.md`。

| 类别 | 数量 | 判定 |
| --- | ---: | --- |
| `pageerror`（未捕获 JS 异常） | **0** | PASS |
| console error | 14（每 context ≤2） | 全部是 Chromium 对预期 API 响应的统一日志，非应用抛错 |
| HTTP 401 `GET /api/v1/system/info` | 12 | 登录页未登录时的系统信息探测，预期（与 e2e-browser 同） |
| HTTP 404 `POST /api/v1/invoke/discover/discover.services` | 2 | `discover` 插件未装：数据库页自动检测降级为「自动检测不可用 · 原因：插件 discover 未安装」，并给手动配置入口 |
| 静态资源 404 | **0** | index.js / index.css / 懒加载 chunk 全部可取 |
| `requestfailed` | 0 | 无中止/失败请求 |

kored 实例日志（`10-kored-journal.txt`，189 行）：**ERROR 0 条**；WARN 仅环境降级（cgroup 委派不可写、SELinux disabled、明文 HTTP cookie）与单管理员 capability 提示。

过程问题（环境，非产品缺陷）：
1. **首次建站目录创建被拒**：`权限不足（permission denied）`，因隔离目录 `/tmp/kore-e2e` 属 `root:root 755`，插件以 `kore-site` / `kore-file` 运行。按安装目录规范把 `/tmp/kore-e2e`、`/tmp/kore-e2e/sites` 改为 group `kore` + 775 后复测成功。console 里对应一条 500。
2. **db-postgres 未装**：与 db-mysql 互斥（后端原文见 §4），不是失败。

## 7. G-28 产品定位自评（三问，逐域）

### 7.1 网站（site）
1. **解决什么用户问题**：填一个域名就把站点目录、默认首页、nginx vhost、语法检查与 reload 一次做完，并能停用/启用/删除。
2. **与宝塔 / 1Panel 差距**：同类站点管理常带 SSL、FTP、数据库一键绑定与伪静态模板；本轮验证了建站/启停/删除的真实闭环，SSL 与 PHP/伪静态未测。
3. **可用还是占位**：**可用**（真实建站 + 真实 nginx 生效 + 真实删除）。

### 7.2 文件管理（file）
1. **解决什么用户问题**：在浏览器里浏览任意目录、新建目录/文件、在线编辑保存、删除进回收站可恢复。
2. **与宝塔 / 1Panel 差距**：同类有上传下载、压缩解压、批量移动、权限编辑；本轮只验证了主干（浏览/新建/读写/回收站），其余有按钮未逐项点。
3. **可用还是占位**：**可用**（真实读写与回收站）。

### 7.3 备份（backup）
1. **解决什么用户问题**：把目录打成带 sha256 sidecar 的备份包，能列出、能删除，后续可恢复。
2. **与宝塔 / 1Panel 差距**：同类有云存储、定时任务与一键恢复；本轮验证了创建/执行/列表/删除，恢复向导与定时任务未测。
3. **可用还是占位**：**可用**（真实打包与删除）。

### 7.4 数据库（db-mysql）
1. **解决什么用户问题**：连上本机/远程 MySQL，浏览库表、跑只读 SQL、看慢查询。
2. **与宝塔 / 1Panel 差距**：同类用 phpMyAdmin/Adminer 做全功能管理；Kore 提供连接/库表/只读查询，自动检测依赖 `discover` 插件，缺装时只给手动配置。
3. **可用还是占位**：**可用**（真实连接、真实查询结果）。

### 7.5 监控 / 进程（monitor + process）
1. **解决什么用户问题**：一屏看到 CPU/内存/负载/磁盘/网络与进程 Top，进程页能查详情。
2. **与宝塔 / 1Panel 差距**：同类有历史曲线、告警、进程树与信号投递；本轮验证了真实数据与进程详情，历史曲线数据点少（新实例）。
3. **可用还是占位**：**可用**（数据来自真实 `/proc` 与系统文件）。

### 7.6 日志（logs）
1. **解决什么用户问题**：配置日志文件来源，按来源查看尾部日志并按关键字搜索。
2. **与宝塔 / 1Panel 差距**：同类有实时跟随、级别筛选、下载与切割；本轮验证了来源配置、读取与搜索，跟随/下载/切割未测。
3. **可用还是占位**：**可用**（真实文件读取与命中统计）。

## 8. 未验证项

- **db-postgres**：与 db-mysql 互斥，同一实例不能并存；本轮未卸载 db-mysql 再测，未验证。
- **backup**：恢复向导（plan_only → 两级确认 → 执行）、定时备份执行、导入备份、保留策略清理。
- **file**：回收站「恢复 / 彻底删除 / 清空」、上传/下载、压缩/解压、改名、移动、权限修改。
- **site**：SSL 证书、伪静态、PHP、端口、批量操作、编辑器的反向代理等。
- **service**：服务启停（只看了列表 170 个服务，未点启动/停止，避免影响实例）。
- **logs**：跟随、下载、切割、维护。
- **插件管理页**（`#/store/plugins`）：已装插件的启停/升级/设置/卸载 UI 未逐项点（启停是经 API 完成）。
- **商店安装动作**：未在 UI 点「安装」（插件用 CLI 离线安装）。
- **手机端**：只拍 12 张截图核对布局，未逐元素量测 44px 触摸目标与横向溢出。
- **深色主题 / 英文 locale**：本卡未要求，未测。
- **浏览器矩阵**：仅 Chromium 161；Firefox / WebKit 未验证。
- **长时运行**：SSE、长任务、多 tab 并发未做长时观察。
- **cgroup 限额 / root-action 全链路**：VM 内 cgroup 委派不可写（WARN），限额显示降级；root 通道在本实例可用（site/file 写入成功）。

## 9. 观察与回派建议（不改代码）

| 观察 | 证据 | 建议 |
| --- | --- | --- |
| 删除站点后其文档根目录仍保留（`/tmp/kore-e2e/sites/e2e-del.kore.test` 仍在） | VM 内 `ls /tmp/kore-e2e/sites/` | 若是「删配置不删数据」的刻意设计，建议在删除确认弹层写明「站点目录不会删除」；否则回派 site 插件 owner |
| 备份页「按站点 / 数据库选择」显示 `站点 0 个（未配置）`，而 site 插件已有站点 | `06-e2e-run.log` 备份场景文本 | 回派 backup 插件 owner 核对站点/数据库发现是否依赖额外配置 |
| 数据库自动检测依赖 `discover` 插件，未装时 404 + 提示 | `08-console-network-errors.md` | 属预期降级；若希望开箱可用，可在预设里带上 discover |
| 删除站点、删除文件、删除备份都需要弹层二次确认 | 各结果卡 | 符合危险操作二次确认的产品口径 |

## 10. 证据索引

`evidence/ubuntu-noble/e2e-functional/`：

- `00-snapshot.txt`（快照时间 / sha256 / 大小 / 排除 / 仓库 HEAD）
- `01-vm-info.log`（VM 与 guest 工具链）
- `02-transfer.log`（VM 内 sha 对照 + 解压）
- `03a-pnpm-install.log`、`03b-make-build.log`
- `04-instance.log`（配置 `***`、healthz、nginx vhost、站点 `HTTP=200`、`nginx -t`）
- `05-installed-plugins.txt`、`05a-plugin-install-summary.md`（插件与版本、安装退出码）
- `06-e2e-run.log`（整轮输出）、`07-e2e-results.json`（逐步原始结果）
- `08-console-network-errors.md`（console / 网络错误明细）
- `09-screenshot-manifest.txt`（`file` 实测宽高）
- `10-kored-journal.txt`（实例日志，0 条 ERROR）

截图：`.agents/verify/screenshots/` 12 张（`site|file|backup|db|monitor|logs-functional-{desktop,mobile}-20261223.png`）。实测：桌面 1440×900～2487（full-page），手机全部精确 390×844。

## 11. 清理

VM `kore-e2ef` 在本报告完成后 `virsh destroy` + `virsh undefine --remove-all-storage`，`/mnt/data/vm/kore-e2ef.qcow2`、seed ISO 与宿主 scratch 一并删除；隔离实例随 VM 销毁，不留后台进程。日志见 `11-vm-cleanup.log`。
