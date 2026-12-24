# 统一目录调查（round23）— kore 相关内容落盘现状

- 角色：verifier（只读调查）；工作区：`/home/pt/Work/GolandProjects/kore-pl`，内核仓 `kore/`
- 调查时间：2026-12-12（Asia/Shanghai）
- 纪律：只读；未改任何文件（本报告除外）、未碰 `.kore-local*` 运行态写入、未重启服务、未提交/推送；凭据只记路径与键名，值未读取未打印（详见 §6）。
- 证据口径：命令原文 + 退出码；`dsh-root` 用于读取 /etc 与 root 进程。

---

## 1. 结论先行

**代码与文档层面已有「统一目录」概念，但当前 8787 主实例并未使用它。**

- 已有概念：`KORE_HOME` / `install root` / portable profile 的 `<install>/{config,data,logs,run}`（`kore/internal/core/config/profile.go:13-14,111-127`、`kore/docs/CORE.md:40`、`kore/scripts/install.sh:14`）。`KORE_HOME` 在当前 systemd unit 中确实被注入为 `/home/pt/Work/GolandProjects/kore-pl/kore`。
- 但主实例的 `.kore-local.yaml` **显式覆盖了全部 4 个 paths 键**，把 state/run/log 掰回仓库根下的 `.kore-local-*` 平铺目录，把 index 指向兄弟仓 `kore-plugins/index`；因此 portable 的 `<install>/data` 统一布局并未生效。`kore/data/` 实际只放了 `changes.jsonl` 与一个 legacy 凭据文件，并非事实上的统一数据根。

**最散落的 5 处**（按「安装目录外 / 跨仓 / 与统一目录冲突」排序）：

| # | 位置 | 为什么散 |
| --- | --- | --- |
| 1 | `/etc/systemd/system/kore.service` | 安装目录外唯一 unit，ADR-0023 豁免 #1；systemd 加载路径决定它不能挪进 data 目录 |
| 2 | `/etc/nginx/conf.d/kore-site-*.conf` + `*.bak.*` | 安装目录外站点 vhost 真身，ADR-0023 豁免 #3（用户批准宿主变更，须 `changes.jsonl` 记账） |
| 3 | `/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index` | 兄弟仓库的商店索引；`RUNBOOK.md:12` 明令必须直接指向它，不能做 state 内快照 |
| 4 | `/var/www/<domain>` | site 插件默认站点根（`kore-plugin-site/README.md:40`、ADR-0069）；当前 `/var/www` 实测不存在，但 vhost 仍写着它 |
| 5 | `kore/bin/kored` + 同目录 20+ 个 `kored.bak*` / `kored.new` / `kored.deploy` / 跨平台产物 | 二进制与历史版本混在安装目录 `bin/`，G-29 视 `bin/kored` 为运行态资产；unit 用绝对路径引用它 |

并列第 6 提醒：仓库根 `kored.pid`（内容 1561356）与实际主进程 PID 1885 不一致，是遗留陈旧指针；`site` 插件目录内还有一条指向**无 `-pl`** 旧路径的符号链接 `.kore-local-run`。

---

## 2. 现状分布表

> 「随主实例运行态」= 被运行中 kored（PID 1885）持有或读写；这类资产受 `kore/AGENTS.md` G-29 约束，本轮只读未改。

| 内容类别 | 实际路径 | 随主实例运行态 | 依据（命令 / file:line） |
| --- | --- | --- | --- |
| 配置 | `kore/.kore-local.yaml` | 是（`--config` 显式指定） | `dsh-root pgrep -a kored` → `1885 .../kored serve --config .../kore/.kore-local.yaml`；unit `ExecStart=` 同路径 |
| 配置（键口径） | `server.addr=127.0.0.1:8787`；`paths.state_dir=./.kore-local-state`；`run_dir=./.kore-local-run`；`log_dir=./.kore-local-log`；`index_dir=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index`；`auth` 段含 admin 口令哈希键（值 [REDACTED]） | 是 | `cat kore/.kore-local.yaml`（值已人工过滤，报告中不复制秘密值） |
| state | `kore/.kore-local-state/state.db`（4 MiB，Dec 12 10:09）、`state.lock` | 是 | `ls -la .kore-local-state`；`systemctl status` 显示 root 内核持有 state |
| state 子目录 | `credentials/`（空）、`ssl/`（demo/live2 的 crt+key）、`backups/`（含 `.kore-local.yaml.bak-*`、tar.gz + meta + sha256）、`nginx-conf.d/`、`plugin-data/`（25 个 kore-<id> 0700 目录）、`plugins/`（27 个插件版本目录）、`tmp/` | 部分是 | 同上 `ls -la .kore-local-state`；`dsh-root ls -la .../plugin-data/{app-deploy,site,ssl}` |
| run | `kore/.kore-local-run/{kore.sock,kore-selfupdate.sock,kore-channel.sock}` + `plugins/`（`app-deploy.sock` / `runtime-node.sock` 等） | 是 | `ls -la .kore-local-run`；`systemctl status kore.service` 日志行含 socket 绝对路径 |
| log | `kore/.kore-local-log/{kored.log,stdout.log,plugins/}`；另有 journald 收 unit stdout/stderr | 是 | `ls -la .kore-local-log`；`kore/docs/RUNBOOK.md:191` |
| index（配置指向） | `/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index/{plugins.json,plugins.json.sig,versions.lock.json}` | 是（每请求重读） | `kore/docs/RUNBOOK.md:12`；`kore/docs/ARCHITECTURE.md:322`；`ls -la ../kore-plugins/index` |
| index（陈旧副本） | `kore/.kore-local-index/{plugins.json,plugins.json.sig}` | 否（遗留） | `sha256sum` 两者不同：`.kore-local-index`=`a4f63df2…`，`kore-plugins/index`=`2c333506…`；RUNBOOK:12 禁止把索引做成 state 快照 |
| 二进制 | `kore/bin/kored`（Dec 8 17:53，运行态）+ `kored-linux-amd64` 等 5 平台产物 + `kored.bak*` / `kored.new` / `kored.deploy` / `kored-pre-r8wiring.bak` | 是（仅 `kored`） | `ls -la kore/bin`；unit `ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve …` |
| systemd unit | `/etc/systemd/system/kore.service`（root:root，1427 B） | 是（active since 2026-12-10 22:55:44，Main PID 1885） | `dsh-root cat /etc/systemd/system/kore.service`；`dsh-root systemctl status kore.service --no-pager -l` |
| unit 注入变量 | `KORE_HOME=/home/pt/Work/GolandProjects/kore-pl/kore`；`KORE_FILE_WRITE_ALLOW_DIRS=/home/pt/Work/GolandProjects/kore-pl/kore/data/ssl/` | 是 | unit 原文；PID 1885 `/proc/1885/environ` 过滤后同为这两项（无其它 KORE_ 变量） |
| 站点 vhost（state 内快照） | `kore/.kore-local-state/nginx-conf.d/kore-site-{demo,live,live2}.kore.test.conf` + `kore-site-manifest.json` + `.bak.*` | 否（陈旧） | `cat` 这些文件：`root /var/www/<domain>`，证书路径写的是**无 `-pl`** 的 `/home/pt/Work/GolandProjects/kore/.kore-local-state/ssl/…` |
| 站点 vhost（宿主真身） | `/etc/nginx/conf.d/kore-site-{demo,live,r8s2}.kore.test.conf` + `*.bak.*` + `kore-site-manifest.json` | 否（nginx 当前 inactive） | `dsh-root sh -c 'for f in /etc/nginx/conf.d/kore-site-*.conf; do cat "$f"; done'`；`dsh-root systemctl is-active nginx` → `inactive` |
| 站点根目录 | vhost `root /var/www/demo.kore.test` / `/var/www/live.kore.test` / `/var/www/r8s2.kore.test`；实测 `/var/www` **不存在** | 否（无内容落盘） | 上面的 vhost 原文；`dsh-root ls -la /var/www` → `No such file or directory` |
| 站点插件本体 | `kore/.kore-local-state/plugins/site/current -> 0.9.0`；内嵌 `.kore-local-state/plugins/`；符号链接 `.kore-local-run -> /home/pt/Work/GolandProjects/kore/.kore-local-run`（旧路径） | 是（site 插件进程 PID 2283） | `dsh-root ls -la .../plugins/site`；`systemctl status` CGroup |
| app-deploy 插件本体 | `kore/.kore-local-state/plugins/app-deploy/current -> 0.4.2` | lazy（日志显示按需启停） | `dsh-root ls -la .../plugins/app-deploy`；`cat .../app-deploy/0.4.2/info.json` |
| 上传/部署内容（app-deploy） | `kore/.kore-local-state/plugin-data/app-deploy/` **空**；`plugin-data/site/` **空**；`plugin-data/ssl/` **空** | 否（当前无已部署内容） | `dsh-root ls -la .../plugin-data/{app-deploy,site,ssl}`（需用绝对路径，`dsh-root` 的 cwd 与调用方不同） |
| 证书 / 备份 / 凭据 | 证书 `.kore-local-state/ssl/`；备份 `.kore-local-state/backups/`；凭据 `.kore-local-state/credentials/`（空）；另有 `kore/data/initial-admin-credential.legacy`、`kore/data/changes.jsonl` | 部分是 | `ls -la .kore-local-state/{ssl,backups,credentials} kore/data`；只记路径未读内容 |
| 宿主变更账本 | `kore/data/changes.jsonl`（445 B） | 是（受控写/删追加） | `kore/docs/DECISIONS/0023-zero-intrusion.md:110,112`；`kore/cmd/kored/changes.go:20`；`ls -la kore/data` |

**环境变量实读结果（脱敏口径）**：PID 1885 的 `/proc/1885/environ` 只过滤到 `KORE_HOME`、`KORE_FILE_WRITE_ALLOW_DIRS` 两项；`KORE_APP_DEPLOY_ROOT` / `KORE_APP_DEPLOY_STATE` **未设置**，因此没有「实际值」可记录。按 `kore-plugin-app-deploy/internal/apop/env.go:24-52` 的优先级，未显式注入时会落到 `KORE_PLUGIN_DATA=<state>/plugin-data/<id>` 的 `apps/` + `snapshots/`（目录当前为空），再退才回 `/var/lib/kore/app-deploy` 并打 WARN。`KORE_FILE_WRITE_ALLOW_DIRS` 实际值为 `.../kore/data/ssl/`，但证书物理落点是 `.../kore/.kore-local-state/ssl/`——两者**不一致**（配置注释也要求「值必须与 ssl 插件实际证书目录一致」）。

---

## 3. 既有约定摘录

### 3.1 ADR-0023 §3.5 豁免清单原文（`kore/docs/DECISIONS/0023-zero-intrusion.md:104-112`）

原有 4 项，逐字摘录：

| # | 侵入 | 位置 | 清理 | 边界 |
| --- | --- | --- | --- | --- |
| 1 | systemd unit + enable 软链 | `/etc/systemd/system/kore.service`、`multi-user.target.wants/kore.service` | `kore uninstall`（停服务 + 删文件 + `daemon-reload`） | 只此一个 unit；不装自启动则为零 |
| 2 | 插件系统用户 | `/etc/passwd`、`/etc/group` 的 `kore-<id>`；共享通道组 `kore`（`/etc/group` 一条，无同名用户） | `kore uninstall` 按前缀 `userdel`（共享组 `kore` 在目录为空时由运维/后续版本清理） | 仅 root 内核 + 首次启用/启用通道时创建；非 root portable 实例不创建 |
| 3 | 用户批准的宿主变更 | nginx conf.d、ufw/nft 规则、crontab、fail2ban、docker 资源、DB/Redis 数据 | `uninstall` 按 `changes.jsonl` 提示回滚 | 必须有清单条目；默认不自动回滚 |
| 4 | 显式安装的二进制（可选） | `/usr/local/bin/kored` | `make uninstall` / 用户自行删除 | 默认"解压即用"，不写系统目录 |

紧随其后（:114-116）的约束原文：

> **清单外一切写入 = 违规**：包括但不限于 `/etc/kore`、`/var/lib/kore`、`/var/log/kore`、`/run/kore`（portable 默认下）、`/etc/nginx/nginx.conf`、`/etc/resolv.conf`、`/etc/hosts`、`/etc/cron.d`、`/etc/sudoers*`、`/usr/lib/systemd/*`。

**重要更正/增量**：该文件 :112 已存在**第 5 项**（U3 有限放宽裁决追加，:114 注明「§3.5 原有 4 项豁免…原文保持不动，仅追加下列口径」）：`本地更新状态文件` = `<install>/data/update-state.json`（或用户显式配置的安装目录外单文件路径），0600、原子写、只写状态元数据不写凭据，且**不新增 unit / 用户 / 常驻任务落盘**。因此用户所说「4 项豁免」在现行版本已是 4+1，统一目录方案要按 5 项对照。

### 3.2 `scripts/install.sh` 的安装目录定义

- `:14`：`--install-root DIR     KORE_HOME（默认 /opt/kore；从 --bin 推导）`
- `:112-113`：`if [ -z "$INSTALL_ROOT" ]; then INSTALL_ROOT="$(cd "$(dirname "$BIN")/.." 2>/dev/null && pwd || echo /opt/kore)"` —— 即 **<install> = bin/ 的父目录**，与 `profile.go:70-72` 的推导一致。
- `:150`：`Environment=KORE_HOME=$INSTALL_ROOT`
- `:172`：`resolve_allow_dirs "$INSTALL_ROOT"`（证书白名单由 `<install>/data/ssl/` 派生）
- `:197`：`状态/日志 : 全部在 $INSTALL_ROOT 内（不新增零侵入豁免）`
- `:48-50`：只写豁免 #1 的 unit + enable 软链，不写 `/run/kore`、`/var/lib/kore`、`/etc/kore`。

### 3.3 config paths 口径（文档与代码）

- `kore/docs/CORE.md:40`：`portable`（默认）下四类目录与 socket 全在安装目录内 —— `<install>/config/config.yaml`、`<install>/data`（state/plugins/index）、`<install>/run/kore.sock`、`<install>/logs`；`fhs` 为 `/etc/kore` + `/var/lib/kore` + `/run/kore` + `/var/log/kore`（非零侵入，启动打 WARN）。`KORE_HOME` 是 5 个配置覆盖变量之一。
- `kore/internal/core/config/profile.go:111-127`：`defaultLayout` 的 portable 实值 = `StateDir=<root>/data`、`LogDir=<root>/logs`、`RunDir=<root>/run`、`IndexDir=<root>/data/index`；fhs 实值 = `/var/lib/kore` / `/var/log/kore` / `/run/kore` / `/var/lib/kore/index`。
- `kore/internal/core/config/profile.go:130-147`：`applyProfileDefaults` **只补配置文件未显式写的键**；当前配置 4 个键全显式，所以 portable 默认值被完全旁路。
- `kore/docs/ARCHITECTURE.md:324`：仍写 M0 的 FHS 运行时落点（`/etc/kore/config.yaml`、`/var/lib/kore`、`/run/kore`、`/var/log/kore`）——与现行 ADR-0023/CORE.md 冲突，属**旧文档快照**，本轮未实景核对这些路径是否曾存在。
- `kore/docs/RUNBOOK.md:12`：`paths.index_dir` 必须直接指向 `kore-plugins/index`，不得复制到 `.kore-local-state/` 做快照（2026-11-23 曾因快照把 discover 0.2.0 显示成 0.1.0）。
- 配置模板：**未找到**。`kore/config/` 目录为空；全仓 `find` 无 `.kore-local.yaml.example` / `*.example.yaml`。路径口径只能取自实际配置 + CORE.md + profile.go，不存在可引用的模板文件。

---

## 4. 冲突分析：「所有内容进一个统一目录」逐条对照

| 约束 | 原文/事实 | 能否收敛进统一目录 | 说明 |
| --- | --- | --- | --- |
| ADR-0023 零侵入 + 4(+1) 项豁免 | §3.5「清单外一切写入 = 违规」；unit / 插件用户 / 用户批准宿主变更 / 显式二进制 / update-state.json 共 5 项 | **不能全收敛** | 这 5 项的定义就是「安装目录外」或「安装目录内单文件」。要"全部进一个目录"必须改 ADR（G-31 明确要求新增路径先改 ADR），改完还要过 `make zero-intrusion-check` |
| systemd unit 必须在 `/etc/systemd/system` | `kore.service:1`「由 scripts/install.sh 生成」；`systemctl status` 显示 `loaded (/etc/systemd/system/kore.service; enabled)` | **硬约束，不能进 data** | 系统级 unit 的加载路径固定；除非改用 `systemd --user` unit（那是另一种安装形态，ADR-0042 方案 B 明确选系统级 root 服务） |
| 二进制在 PATH / `<install>/bin` | `install.sh:112-113` 从 `<install>/bin/kored` 反推 install root；unit `ExecStart` 用绝对路径 | **部分可收敛** | 二进制已在安装目录内；但 20+ 个 `.bak` 变体不属于"必须"，可清理（本轮未动）。若把二进制挪进 `data/`，反推逻辑与 unit 都要改 |
| 索引在兄弟仓 `kore-plugins/index` | `RUNBOOK.md:12` 必须直接指向；`ARCHITECTURE.md:322` 插件/索引不进 kore 仓 | **硬约束，不能进 data** | 强行复制进 `<install>/data/index` 会造成商店版本陈旧（已有事故基线）；要做成"统一目录"只能引入同步/重签机制，属于新增常驻或新任务，触碰 ADR §3.5 #5 的边界 |
| 站点 vhost 在 `/etc/nginx/conf.d` | `site/README.md:10-11,135,160`；ADR-0052/0053 受控写白名单类别 `nginx.conf.d` | **硬约束，不能进 data** | nginx 只 include 固定 conf.d 目录；ADR-0023 #3 明确允许但要求 `changes.jsonl` 记账可回滚。统一目录方案最多能收"vhost 备份/清单副本"，收不了生效文件 |
| 站点根 `/var/www/<domain>` | `site/README.md:40`：未显式传 `root` 时用 `/var/www/<domain>`（ADR-0069）；`status/list` 对安装目录外根返回 `outside_install`，不自动搬迁 | **可收敛（需改默认 + 迁移）** | 这是目前最该收的一类：改成 `<install>/data/sites/<domain>` 属于安装目录内，不新增豁免；代价是改 site 默认根 + ADR-0069 口径 + 现有 vhost 的 `root` 指令逐个改 + 内容搬迁 |
| 证书目录白名单 fail-closed | unit `KORE_FILE_WRITE_ALLOW_DIRS=.../kore/data/ssl/`；证书实际在 `.kore-local-state/ssl/` | **可收敛但已有漂移** | 二者当前就不一致；统一目录若选 `<install>/data/ssl` 反而更贴合文档语义，但必须先让实际证书路径与白名单对齐，否则带证书的 vhost 全被拒 |
| 插件数据 0700 / `kore-<id>` 属主 | `internal/core/supervisor/start.go:144-178`：`preparePluginData` 建 `<state>/plugin-data/<id>` 并整棵移交属主；`pluginEnv` 注入 `KORE_PLUGIN_DATA` / `KORE_INSTALL_DIR` | **可收敛（保属主）** | 目录可以整体挪进 `<install>/data/plugin-data`，但必须保留 0700 + `kore-<id>` 属主 + 父目录 o+x 穿越，否则插件写不进自己的数据根（代码注释标明这是 P0） |
| 插件系统用户 `kore-<id>` | ADR-0023 #2；`getent passwd` 可见 | **硬约束，不能进 data** | 用户账户天然在 `/etc/passwd`/`/etc/group`，不是目录 |
| 陈旧指针与副本 | `kored.pid=1561356` vs 实际 PID 1885；`site/.kore-local-run` 指向无 `-pl` 旧路径；`.kore-local-index` 与 `kore-plugins/index` sha 不同；`nginx-conf.d` 与 `/etc/nginx/conf.d` 两套 vhost 且 nginx inactive | **可收敛（清理类）** | 这些不是"必须落盘内容"，是历史残留；本轮只记录不清理 |

**一句话**：能收敛的是 state / log / run / 插件数据 / 站点根 / 证书 / 备份 / 内容上传这类**数据**；不能收敛的是 **unit、系统用户、nginx conf.d 生效片段、兄弟仓索引、二进制反推链**这 5 类系统接口——它们是「统一目录」需求与 ADR-0023 零侵入正面冲突的地方。

---

## 5. 可行方案选项（只列不执行）

> 以下均为候选口径，本轮**未实施任何一项**；每项都需要独立 ADR + 任务卡 + 隔离实例验证，且受 G-29（运行态写边界）约束。

### 方案 A：统一 install 根 + data 子目录（portable profile 完整落地）
- 做法：去掉 `.kore-local.yaml` 的 4 个显式 paths 覆盖，让 `KORE_HOME=<install>` 接管；state/log/run/index 分别落 `<install>/data`、`<install>/logs`、`<install>/run`，插件数据落 `<install>/data/plugin-data`，证书 `<install>/data/ssl`，站点 `<install>/data/sites`。
- 代价：① 必须重新引入 config 模板（当前没有）；② `index_dir` 仍要显式覆盖回兄弟仓，否则违反 RUNBOOK:12，"所有内容一个目录"打折扣；③ 需要迁移 state.db / 插件目录 / 证书，且改 unit 的 `KORE_FILE_WRITE_ALLOW_DIRS`；④ 服务重启 + G-29 回切复核；⑤ 站点根与 vhost `root` 全量改写；⑥ 需 ADR 记录（配置路径变更属 G-06）。
- 收益：概念最干净，与 `profile.go` / CORE.md:40 既有口径一致，不新增 ADR 豁免项（site 根进安装目录内）。

### 方案 B：保留 unit / 二进制 / 索引豁免，其余全进 `<install>/data`（含站点）
- 做法：承认 5 项豁免 + 兄弟仓索引为硬约束；把 state / log / run / 插件数据 / ssl / backups / vhost 快照 / 站点内容统一到 `<install>/data/{state,log,run,plugin-data,ssl,backups,sites,...}`；nginx 生效片段仍留 `/etc/nginx/conf.d`（#3 记账），site 根改到 `<install>/data/sites/<domain>`。
- 代价：① 要明确"vhost 生效文件仍是唯一例外"，不能对外宣称 100% 单目录；② ADR-0023 #3 的 `changes.jsonl` 记账继续保留；③ site 默认根改动要同步 ADR-0069 与 `site/README.md:40`；④ `/var/www` 当前不存在，迁移面比想象小，但既有 4 个 vhost 要逐个改 `root`；⑤ nginx 当前 inactive，改完仍需 `nginx -t` + reload 验证（本轮不做）。
- 收益：承认硬约束、改动边界最清晰，不需要重写 install.sh 的反推逻辑。

### 方案 C：最小收敛 —— 仅 state / log / run / 站点内容进统一 data
- 做法：只改 `.kore-local.yaml` 的 state/run/log 三键指向 `<install>/data/{state,run,log}`；app-deploy 用 `KORE_APP_DEPLOY_ROOT=<install>/data/appdeploy` 显式注入（写入 unit），site 建站时显式传 `root=<install>/data/sites/<domain>`；index / unit / 二进制 / nginx conf.d 全部不动。
- 代价：① 仍不是"所有内容"；② 改环境变量要动 unit（ADR #1 范围内修改，不算新增豁免）；③ 需要为 app-deploy 新建目录并保证 `kore-app-deploy` 属主与 0700；④ 服务重启 + G-29 复核；⑤ 老站点（demo/live/live2/r8s2）不会自动迁移，新旧两套要并存一段时间。
- 收益：风险最小，能立刻把"最易漂移的运行数据"收口，可作为 A/B 的前置检查点。

**推荐讨论顺序**：C → B → A（先用最小收敛验证数据迁移与属主模型，再决定是否动默认根与 profile）。最终选择需用户/lead 裁决，本 verifier 不替决策。

---

## 6. 诚实边界（未核实 / 未读到 / 失败项）

1. **文档 ≠ 实景**：`ARCHITECTURE.md:324` 的 FHS 路径（`/etc/kore`、`/var/lib/kore`、`/run/kore`、`/var/log/kore`）是 M0 快照，本轮**未核对这些路径是否存在**，不能据此断言现行实例用过它们。`docs/CORE.md:40` / `RUNBOOK.md` 的 portable 口径是**文档声明**，实景是 `.kore-local-*` 覆盖。
2. **配置模板不存在**：未找到 `.kore-local.yaml.example` 或等价模板，`kore/config/` 为空；"配置路径口径"只能从实际配置 + CORE.md + profile.go 三方拼出。
3. **环境变量未能读到实际值**：`KORE_APP_DEPLOY_ROOT`、`KORE_APP_DEPLOY_STATE` 在 PID 1885 环境中**不存在**（不是脱敏，是确实没设置）；`KORE_PLUGIN_DATA` / `KORE_INSTALL_DIR` 是 supervisor 注入**插件进程**的变量，父进程环境里也没有，本轮未逐个读取插件进程环境。因此 app-deploy 的实际部署根/状态目录只能按 `env.go:24-52` 推导为 `<state>/plugin-data/app-deploy/{apps,snapshots}`，且目录实测为空 —— **没有可报告的"实际站点上传路径"**。
4. **凭据边界**：`auth.admin_password_hash` 只记录键名，值未复制进报告；`kore/data/initial-admin-credential.legacy`、`kore/.kore-local-state/credentials/`、`ssl/*.key`、`backups/*.tar.gz` 均**只列路径/文件名，未读取内容**。`cookies.txt` 在工作区根存在但未打开。
5. **nginx 不活跃**：`dsh-root systemctl is-active nginx` → `inactive`；`/var/www` 不存在。所以两套 `kore-site-*.conf` 都是**历史配置**，不能说"站点正在被 nginx 服务"；`site.status` 的 `outside_install` 也只按文档口径引用，未调插件方法实测。
6. **dsh-root 审计日志警告（原文，未重试）**：`/home/pt/.local/bin/dsh-root: 行 62: /home/pt/.local/state/dsh/root-exec.log: 只读文件系统` + `dsh-root: 警告: 无法写入审计日志 …`。不影响读取结果，但本轮 root 读取没有审计落盘。
7. **失败项（原文，未重试）**：`ls: cannot access '/proc/1561356': No such file or directory`；`sh: 1: cannot open /proc/1561356/environ: No such file`（`kored.pid` 陈旧）。非 root 列 `plugin-data/app-deploy` / `plugin-data/site` 返回 `Permission denied`，改用 `dsh-root` + **绝对路径**后成功；首轮用相对路径的 `dsh-root ls` 返回 `No such file or directory`（`dsh-root` cwd 与调用方不同），已如实记录。
8. **未做的验证**：未跑 `make zero-intrusion-check` / `make secret-check` / `make docs-check`（本轮是只读调查，不是代码改动验收；且这些门禁会启动隔离实例/写临时目录，超出只读边界）。
9. **时间口径**：调查取样时间 2026-12-12 10:13–10:20 CST；主实例自 2026-12-10 22:55:44 起连续运行，期间 `state.db` 的 mtime 会变化，本报告记录的是取样瞬时值。

---

## 7. 交付边界声明

本报告是本轮唯一写入文件：`kore/.agents/verify/unified-dir-survey-round23.md`。未提交、未 push、未重启服务、未修改 `.kore-local*` 运行态资产、未清理任何历史残留、未读取或打印任何凭据值。

