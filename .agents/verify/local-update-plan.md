# 本地更新方案（local-update-plan）

> 状态：方案（只读调查，未执行任何更新） · 角色：architect · 日期：2026-11-25
> 写域：仅本文件。未改 .kore-local.yaml / .kore-local-state/ / .kore-local-run/ / bin/kored；未重启服务；未提权；未打印任何凭据。
> 用户已授权「更新本地」，本卡只交付方案与证据；执行由后续 implementer 按本方案落地。

## 0. 已核实事实基线（本轮只读实测）

| 项 | 实测结果 | 证据 |
| --- | --- | --- |
| 主实例 | `/-/healthz`=200；匿名 `GET /api/v1/system/info`=401；`state.lock` 持有者 PID 2745627（宿主 PID，沙箱 `/proc/2745627` 不可见）；`ss -ltnp :8787` 不显示进程名。 | 本轮 curl/cat/ss；`docs/CORE.md:63`；`internal/core/httpapi/middleware.go:21-28,39-63`（所有 `/api/v1/*` 必须会话，本机通道不豁免） |
| 沙箱可否重启 | **不可**：`systemctl --user is-active kored-local` 返回 `Failed to connect to user scope bus`（exit 1），宿主 PID namespace 隔离。重启必须由宿主侧用户在能连 user bus 的会话里做。 | 本轮实测；`docs/RUNBOOK.md:79-105` 重启/首建 unit 配方；禁用 `setsid nohup … &` |
| 磁盘二进制 | sha256=`d53b6ed58e77b2d1e61fe7074cbc5e1c8e3ec0ce9acccabbd79d6a128e2a0fa5`；mtime 2026-11-24 20:07:58；`./bin/kored version` → `kored 0.1.1`；内置公钥 `3e461a07…` 命中 1 次，与索引校验器 PUB_HEX 一致。 | sha256sum/stat/strings；`cmd/kored/main.go:17`；索引仓 `scripts/validate-index.sh:36` |
| 索引 | `kore-plugins/index/plugins.json` 24 条，mtime 2026-11-25 13:57:40，sha `114eecee…`；commit `7075840`；`bash scripts/validate-index.sh` 正例 exit 0（6 项 OK，含 ed25519 验签与 market byte 级一致）。 | 本轮实测；`.agents/verify/release-exec.md:56-64`；`docs/RELEASE.md:119-125` |
| 配置遗留 | `.kore-local.yaml:12` index_dir=`/home/pt/Work/GolandProjects/kore-plugins/index`（**不存在**，`test -e` exit 1）；真源 `/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index` 存在且含 plugins.json + .sig。 | 本轮 realpath/ls；`AGENTS.md:105`；`docs/RUNBOOK.md:12` |
| 插件落后清单 | 15 项旧（只读核对 `current` 链接）：app-deploy 0.3.3→0.4.0；backup 0.5.1→0.5.2；container 0.5.5→0.6.0；cron 0.7.0→0.9.0；db-postgres 0.3.4→0.4.0；firewall 0.2.6→0.3.0；integrity 0.5.1→0.6.0；monitor 0.3.1→0.5.0；runtime-node 0.2.5→0.3.0；**runtime-php 无 current 链接**（最高目录 0.2.2）→0.3.0；runtime-python 0.3.2→0.4.0；site 0.4.4→0.8.1；ssh-guard 0.3.1→0.4.0；ssl 0.7.1→0.8.0；waf 0.4.5→0.5.1。其余 9 项已同步：db-mysql/discover/dns/echo/file/logs/process/redis/terminal。 | 本轮 Python 只读比对 current 与索引 version；与 probe-localstate 口径一致 |
| 本地包可用性 | 15 个目标版本 `dist/<id>-<ver>.tar.gz` 全部存在，且逐个 sha256sum 与索引 `sha256` **逐字一致（15/15）**。 | 本轮只读 Python 比对；可作离线 CLI 本地包源 |
| 公钥与签名配对 | 索引由长期密钥 `3e461a07…` 重签、未轮换；磁盘二进制内置同一公钥 → 验签门可通过。 | `release-exec.md:18,59`；`docs/RUNBOOK.md:9-12,68-74`（ADR-0025：常规重签不 rebuild / 不重启） |

> 口径说明：probe-localstate 的「16 项已装」应指状态库注册数；本方案按磁盘 `current` 链接核对得到 24 个目录、其中 15 个落后，目标 id 集合与「15 项旧」一致。执行前仍以带会话的 `GET /api/v1/plugins` 为准复核已装/启用态。

## 1. 更新路径：离线 CLI vs 在线 API

### 1.1 离线 CLI：`kored install --package <dist> --config <与 serve 同一个配置>`

- **前置条件**：① 必须先停主实例释放 `state.db` 独占锁——服务在跑时报 `store: 状态库已被占用`，**exit 3**（`cmd/kored/install.go:98-105,185-186`；`docs/RUNBOOK-INSTALL.md:56-80`）；② `--config` 必须与 serve 完全相同，否则算出另一个 state.db、装完主实例不可见且**不报错**（`docs/RUNBOOK-INSTALL.md:341-351`）；③ 停服/起服需宿主侧 user bus，本沙箱做不到（§0）。
- **命令形态（宿主侧、停服后；15 条逐条）**：
  ```bash
  ./bin/kored install --config "$PWD/.kore-local.yaml" \
    --package "../kore-plugin-<id>/dist/<id>-<ver>.tar.gz"
  # 判据：stdout "installed <id> <ver>"，exit 0；post_upgrade 若有则打印「待补跑」
  ```
  退出码：**0 正常 / 2 配置或包校验失败 / 3 状态目录或被占用 / 4 存储**（`cmd/kored/install.go:178-187`、`cmd/kored/main.go:21-24`）。
- **是否改运行态 state**：是——写 `state.db` 的 plugins / plugin_state，解包到 `<state_dir>/plugins/<id>/<ver>/` 并刷新 `current` 链接（`internal/core/installer/installer.go:147-202`；`record.go:21-23,101`）。CLI **不经过 reloadOne**，新版本要等下次 serve 启动才被装配层看见；若清单声明 `post_upgrade`，落 `post_upgrade_pending` 标记由下次启动/启用补跑（`cmd/kored/install.go:128-134`；`docs/CORE.md:126`）。
- **信任链注意**：CLI 的 `installer.New` 未传 `ExpectedSHA256`（`cmd/kored/install.go:111-117`），只校验包内 SHA256SUMS / info.json / requires_kore，**不会自动比对索引 sha**。因此每条 install 前必须手工 `sha256sum dist/<id>-<ver>.tar.gz` 与索引 `sha256` 逐字核对（本轮已预核 15/15，执行时仍逐条复验）。
- **隔离配置只能用于演练**：`--config <隔离配置>`（state/run/log 落 /tmp）不触碰主实例，适合先跑通命令与退出码；但装出的插件主实例看不见，**不能当作真实更新**（`docs/RUNBOOK-INSTALL.md:78`；`AGENTS.md:105-107`）。
- **风险**：必须停服、中断在跑插件/任务；停机窗口 8787 不可用；15 条串行、失败按退出码分诊；恢复后需复验 UI 与插件启用态。

### 1.2 在线 API：`POST /api/v1/store/install`

- **前置条件**：① 有效管理员会话（cookie）或 **admin scope** API token；无会话一律 401，UDS/loopback 不豁免（`internal/core/httpapi/middleware.go:21-28,33-63,140-150`；`server.go:173-195`）；② loopback TCP 写请求需 `X-Kore-CSRF` 头 == `kore_csrf` cookie（`middleware.go:190-218`；`csrf_local.go:25-35`），UDS 免 CSRF 但仍要会话；③ **index_dir 必须先修好**，否则商店读不到已验签索引，安装链返回 401 `E_UNAUTHORIZED`（`docs/CORE.md:141`；`docs/RUNBOOK.md:11`）；④ 出网 HTTPS 可达 GitHub release 资产（download=true）。
- **命令形态（带会话与 CSRF；15 条逐条）**：
  ```bash
  # 登录：口令只从环境/交互读，禁止落命令历史、禁止写进文档（G-30）
  curl -sS -c "$JAR" -H 'Content-Type: application/json' \
    -d '{"password":"<placeholder>"}' http://127.0.0.1:8787/api/v1/auth/login
  # CSRF 值从登录响应 Set-Cookie 的 kore_csrf 读取（只进变量、不落盘、不打印）
  curl -sS -b "$JAR" -H "X-Kore-CSRF: $CSRF" -H 'Content-Type: application/json' \
    -d '{"id":"<id>","version":"<ver>","download":true}' \
    -w 'code=%{http_code}\n' http://127.0.0.1:8787/api/v1/store/install
  # 判据：HTTP 200；GET /api/v1/plugins 同 id 版本 == <ver>
  ```
  本地包替代：`{"id","version","package_path":"<abs tar.gz>"}`（`download` 与 `package_path` 二选一，同给/都不给 → 400 E_INVALID）；同版本强制重装加 `"force":true`（`handlers_store.go:28-62,196-222`；`docs/CORE.md:141`）。
  失败码：**400 E_INVALID**（字段/来源歧义）、**401 E_UNAUTHORIZED**（验签失败带 `requires_restart:true` / 未授权）、**409 E_CONFLICT**（同版本未 force）、**502 E_UPSTREAM**（下载或 sha 不符）、**500**（安装后 reload 失败，显式暴露不吞）（`docs/CORE.md:141`；`handlers_store.go:223-240`）。
- **是否改运行态 state**：是——与 CLI 共用 installer，写同一 `state.db` 与 plugins 目录；**额外**经 `InstallRefresh`（`reloadOne`）停旧进程 → 重读清单 → `Replace` 登记 → 按 desired_state 拉起，所以 `GET /plugins` 立刻报新版本、无需重启内核（`handlers_store.go:228-240`；`server.go:102-106`；`docs/CORE.md:126`）。响应含 `reload`（reloaded/restarted）/ `previous_version` / `stale_versions`（旧目录不自动删）。
- **风险**：需要管理员口令或 admin token（HANDOFF §0.0.6 挂账⑤ / §0.0.9 #3 明确「无口令，登录态 BLOCKED」，human gate）；15 次外网下载受网络/限流影响；批量预设「一键安装」未实现（`cmd/kored/install.go:62-73`）；CSRF 头取错会 401（R19 截图批次2 补 `X-Kore-CSRF` 自愈，`HANDOFF.md:374`）。

### 1.3 推荐路径与理由

**推荐：先修 index_dir + 重启复核，再走在线 API `store/install {download:true}` 逐条升级；离线 CLI 仅作宿主侧停服窗口下的备选/演练路径。**

理由：① 主实例在跑且**沙箱无能力停服/起服**，CLI 硬前置（停服 + user bus 重启）无法在卡内满足；API 不需要停服。② API 走同一验签索引取 `download_url` + `sha256`，URL 不可由请求体注入（防 SSRF），摘要流式校验不可跳过（`docs/SECURITY.md:318`），比「CLI + 手工核 sha」少一个人为环节。③ API 自带 reloadOne，`/plugins` 立即一致；CLI 要等下次启动。④ 唯一真缺口是管理员凭据——human gate，可由宿主提供，不是技术障碍。

## 2. index_dir 修复（G-29）

**定性**：这是**永久性纠错**（搬迁遗留指向不存在路径），不是「为测试临时改主配置」。G-29 的「回切 + 重启 + 复核」针对临时 workaround；本项**不回切到坏的旧值**，而是「备份 → 改正 → 重启 → 复核」，备份即回退能力。验收报告必须声明「本轮改过主实例运行态配置：是（index_dir 永久修复一次，已备份、已重启、已复核）」（`AGENTS.md:65,105-111`）。

| 步骤 | 命令（宿主侧 / 工作区内） | 判据 |
| --- | --- | --- |
| ① 备份（**不写 /tmp**：/tmp 不跨调用持久） | `TS=$(date +%Y%m%dT%H%M%S)`；`cp -a kore/.kore-local.yaml "kore/.kore-local-state/backups/.kore-local.yaml.bak-$TS"`；`sha256sum` 两者逐字比对；`chmod 600 <备份>` | 备份在工作区内（`.gitignore:61` 已忽略）、跨调用持久；备份含口令哈希，按凭据对待，**禁止打印内容**（G-30） |
| ② 同时备份 state.db | `cp -a kore/.kore-local-state/state.db "kore/.kore-local-state/backups/state.db.bak-$TS"`（停服后复制保证一致性） | 仅作灾难回退；正常回退优先靠安装器自身（旧版本目录保留） |
| ③ 改配置 | `index_dir: "/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index"`（绝对路径，无 `~`） | `realpath` 命中真实目录、含 plugins.json + .sig；`docs/RUNBOOK-INSTALL.md:353-360`；`internal/core/config/paths.go:23-52`（相对值按配置文件目录归一化） |
| ④ 重启（**必须**；热更不能改 paths） | 宿主侧 `systemctl --user restart kored-local && systemctl --user is-active kored-local`；若 unit 不存在，按 `docs/RUNBOOK.md:80-97` 先取旧进程 `KORE_SSL_CERT_DIR` / `KORE_LOGS_SOURCES` / `KORE_BACKUP_DIR` / `KORE_BACKUP_ALLOW_ROOTS` 四变量，`kill -TERM <pid>` 后 `systemd-run --user --unit=kored-local --collect --working-directory="$PWD" --setenv=… "$PWD/bin/kored" serve --config "$PWD/.kore-local.yaml"`。**禁止 `setsid nohup … &`**（`docs/RUNBOOK.md:105` 事故） | `is-active`=active；PID 变化；日志 `kore ready`；`/proc/<newpid>/cgroup` 不含 `dsh-subprocess`（`docs/RUNBOOK.md:103`） |
| ⑤ 复核（带会话；验数据不验配置文本） | `curl -s -b "$JAR" http://127.0.0.1:8787/api/v1/system/info` 读 `paths.index_dir`；`curl -s -b "$JAR" -o "$TMP/store.json" -w 'store=%{http_code}\n' http://127.0.0.1:8787/api/v1/store/plugins`；`curl -s -o /dev/null -w 'healthz=%{http_code}\n' http://127.0.0.1:8787/-/healthz` | `paths.index_dir` 逐字等于新绝对路径；`store=200` 且 `len(plugins)==24`、各版本 == 索引版本；`healthz=200`；无 401 以外错误码（匿名探测 401 属预期，`AGENTS.md:65,110`） |
| 回退（复核失败） | 恢复 ① 的备份 → 再次重启 → 重跑 ⑤ | 回退点存在且可验；不得带着错误 paths 继续安装 |

> 为什么必须重启：`config.Reload` 白名单只含 log/resources/security/audit/plugins/cert_renew/auth，`paths.*` 明确为冷字段（`internal/core/config/reload.go:5-11,203-211`）；只改文件不重启，运行实例仍按旧路径读索引。

## 3. 二进制

**结论：磁盘 `bin/kored` 对「插件升级」这件事功能上够用（store/install 链 + 内置公钥与索引签名配对），但它不是「当前源码对应的最新二进制」——低于 11-25 的一批源码提交；若验收目标是「界面/功能与源码 HEAD 一致」，需要重建 + 重启。**

- 不需要为**索引重签**而重建：公钥未轮换（`release-exec.md:18,59`），`strings bin/kored | grep -c 3e461a07` = 1，索引验签 exit 0；按 ADR-0025 / `docs/RUNBOOK.md:68-74`，常规重签**不** `make build`、**不**重启。
- 但二进制 mtime 11-24 20:07，之后 kore 仓有 11-25 的大量提交（web 视图、user-center、audit-center、scheduler 等：`be11812` / `0849828` / `ea8fef4` / `0a66c10` / `931fd09`），与 HANDOFF 的「源码 commit 晚于构建、运行态特征未命中」同型（`HANDOFF.md:224-232`）。版本常量仍是 0.1.1（`cmd/kored/main.go:17`），**不能用版本号区分新旧构建，必须用 sha256**。
- 重建（先确认工作树他人改动归属；当前 `git status --short` 有 1 个 M + 若干 untracked，不夹带）：`cd kore && make build`（`Makefile:99-104`：CGO_ENABLED=0 GOAMD64=v1 GOFLAGS，`-trimpath -buildvcs=false`，`-ldflags="-s -w"`）→ `sha256sum bin/kored`。新产物先落 staging（如 `bin/kored.new`），旧文件留 `bin/kored.bak-<TS>`。
- 替换二选一：① 宿主侧停服后 `install -m 0755 bin/kored.new bin/kored`；② `./bin/kored upgrade --bin <new> --sha256 <hex> --target "$PWD/bin/kored" --unit-name kored-local --no-restart`（`docs/RUNBOOK-INSTALL.md:224-247`、`cmd/kored/upgrade.go:382-395`：拒绝 URL、先校验后原子替换、留 `<bin>.prev`）。**运行中进程持有旧 inode，替换文件不改变运行二进制，必须重启**（`AGENTS.md:124`、`docs/RUNBOOK.md:124`；ADR-0025 仅在公钥未变时可省）。
- 核验「运行 exe == 磁盘 bin」（宿主侧）：`P=$(ss -ltnp '( sport = :8787 )' | grep -o 'pid=[0-9]*' | cut -d= -f2)`；`readlink /proc/$P/exe`；`sha256sum /proc/$P/exe kore/bin/kored`；带会话 `GET /api/v1/system/info` 读 version。判据：exe 指向 `<install>/bin/kored`、两个 sha 逐字相同、version=0.1.1。**沙箱内只能报告「无法核验」**（PID namespace 隔离，`state.lock` 的 2745627 在 `/proc` 不存在）。

## 4. 执行顺序与不可回滚点

| # | 步骤 | 依赖 | 可回滚性 / 回退手段 |
| --- | --- | --- | --- |
| 0 | 收齐前置：管理员口令/admin token（human gate）、宿主侧可重启会话、索引验签 exit 0（已证）、15 包 sha 匹配（已证）、确认工作树他人改动归属 | — | 无副作用 |
| 1 | 备份 config + state.db 到 `kore/.kore-local-state/backups/`（工作区内） | 0 | **可回滚**：备份即回退源 |
| 2 | 修 `index_dir` 为真实新路径 | 1 | **可回滚**（备份在，未重启前不生效） |
| 3 | 宿主侧重启 kored（user unit，禁 setsid/nohup） | 2 | **半不可逆**：中断在跑任务；回退 = 恢复备份 + 再重启；需宿主 operator |
| 4 | 带会话复核 healthz / system.info paths / store 版本与条数 | 3 | 只读；失败按 §2 回退，**不进入安装** |
| 5 | 15 条 `POST /api/v1/store/install {download:true}`，逐条 200 + `/plugins` 版本核对 | 4 | **不可逆点**：写 state.db + 落新版本目录 + 改 current 链接；回退只能靠「重装旧版本」（旧目录未删、release 资产仍在），非一键事务。单条失败按 HTTP 码分诊重试，不整批回滚 |
| 6 | （可选）重建二进制 + 停服替换 + 再重启 | 5 | 二进制替换**半不可逆**：`bin/kored.prev` / `bak-<TS>` 可回退；再次重启需宿主侧 |
| 7 | 终验（§6）+ 落验收报告，声明「本轮是否改过主实例运行态配置」 | 6 | 只读 |

**不可回滚/高影响动作**：写 `state.db`（5）、重启主实例（3/6）、替换 `bin/kored`（6）、任何 root 动作（本方案**没有**）。**可回退**：配置文本（备份）、索引验签失败前的安装尝试（未落库）、隔离实例演练（删目录即可）。

## 5. root 需求

**不需要 dsh-root。** 插件安装/升级只写 `<install>/.kore-local-state/plugins/<id>/<ver>/` 与 state.db，目录属主是运行 kored 的普通用户 `pt`；安装器只在该状态目录下建 0755 目录（`internal/core/installer/installer.go:97-108,123-126`），不写 `/etc`、不建用户、不改 systemd unit（G-31 / ADR-0023 §3.5）。运行时插件的 root_actions（firewall / site / waf / dns / runtime-* 等）需内核以 root 提供代理，那是**插件启用后的方法调用**，不在安装升级这一步；非 root 时 `E_NEED_ROOT` 是合法降级、不是安装前置（`docs/RUNBOOK.md:156-158,229-237`）。

> 若将来真出现需宿主 root 的步骤（本方案没有）：按 `~/.dsh/AGENTS.md §9` root 通道——直接 sudo 因 NNP=1 必失败，只有 `systemd-run --user --unit=… --wait --pipe --collect` 派生进程可提权；用 `dsh-root <命令>` / `dsh-root --shell '<脚本>'`，前置探测失败 exit 78，审计写 `~/.local/state/dsh/root-exec.log`，禁喂密码/一次性码、禁无授权破坏性操作。仅说明机制，不执行。

## 6. 验收标准

1. **逐插件版本**：带会话 `GET /api/v1/plugins`，§0 的 15 个 id 版本 == `kore-plugins/index/plugins.json` 对应版本，`update_available=false`，启用态与升级前一致；记录 `previous_version` / `reload=reloaded|restarted`（`docs/CORE.md:126`、`docs/RUNBOOK.md:132`）。
2. **index_dir**：`GET /api/v1/system/info` 的 `paths.index_dir` 逐字等于 `/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index`（G-29，`AGENTS.md:65`）。
3. **健康与商店**：`/-/healthz`=200；`GET /api/v1/store/plugins`=200 且条数 24、每版本与索引一致；`bash kore-plugins/scripts/validate-index.sh` exit 0；无 401 以外错误码（匿名 `system/info` 401 属预期）；`GET /api/v1/store/jobs/{id}` 的 501 属既定占位、不算失败（`docs/CORE.md:147`）。
4. **二进制**：宿主侧 `sha256sum /proc/<pid>/exe` == `sha256sum kore/bin/kored`（若步骤 6 未做则两者仍为 `d53b6ed5…`）；`./bin/kored version`=0.1.1；若做了步骤 6，用新 sha 逐字比对并以 `kored upgrade --verify` 佐证（`docs/RUNBOOK-INSTALL.md:272`）。
5. **证据格式**：每步贴「命令原文 + 退出码/HTTP 码 + 关键输出」，验收报告写明「本轮是否改动过主实例运行态配置：是（index_dir 永久修复一次，备份路径 …，已重启、已复核）」（G-07 / G-29，`AGENTS.md:43,65`）；G-30：报告中口令一律 `<placeholder>` / `$VAR`，禁止明文。
6. **未验证项如实标注**：沙箱内无法核验运行 exe（PID namespace）、无管理员口令时登录态复核无法做——宿主侧执行前不得记为 PASS。

## 结论（一句话）

**推荐先备份并永久修正 `index_dir` 后由宿主侧重启复核，再走在线 API `store/install {download:true}` 逐条升级 15 个插件（离线 CLI 仅作停服窗口下的备选/演练）；全程不需要 dsh-root；前置条件是用户交付管理员口令或 admin token、宿主侧有可用的 user bus 重启通道，且索引验签与 15 包 sha 核对继续通过（均已预检通过）。**
