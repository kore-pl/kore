# deploy-d2 — 本地部署 D2/D4 到 8787（验证报告）

- 执行 worker：`deploy-d2`（team task `task-460`）
- 时间：2026-11-30 14:14 ~ 14:17 CST（Asia/Shanghai）
- 目标：让 D2/D4 链在本地 8787 可见——kored 0.1.13（通用账本回滚 API + 回滚确认前端）+ ssh-guard 0.5.3（回滚走内核账本）
- 结论：**部署成功，关键判据全部通过，未回滚**。仅落本证据文件，**未做任何 git 操作**（HEAD 仍 `dcc61319ee63604da1ed823d9a41f7947cf134f8`，未 add/commit/push/tag/Release）。

## 0. 前置回读（全部满足）

| 项 | 命令 | 结果 / 退出码 |
|---|---|---|
| cwd | `pwd` | `/home/pt/Work/GolandProjects/kore-pl/kore`，exit 0 |
| HEAD | `git rev-parse HEAD` | `dcc61319ee63604da1ed823d9a41f7947cf134f8`，exit 0 |
| tag v0.1.13 peeled | `git rev-list -n1 v0.1.13` | 同上 `dcc6131…`，exit 0 |
| tag v0.5.3 peeled（插件仓） | `git -C ../kore-plugin-ssh-guard rev-list -n1 v0.5.3` | `e809284fda525fc68fb94de461d90f3298b09802`，exit 0（=插件仓 HEAD） |
| kore dist sha | `sha256sum dist/kore-0.1.13.tar.gz` | `929b2bd19286df6aecb0a7961ab8b0501dccad77c44c7823fd88b4ace57f1eac`，exit 0（与卡一致） |
| ssh-guard dist sha | `sha256sum ../kore-plugin-ssh-guard/dist/ssh-guard-0.5.3.tar.gz` | `068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4`，exit 0（与卡一致） |
| ahead/behind 三端 | `git rev-list --left-right --count <remote>/HEAD...HEAD` | origin/github/gitee 均 `0 0`，exit 0（gitea 别名远端 `0 275` 为其默认分支指针滞后，非本仓 tag 问题） |
| 插件仓 ahead/behind | 同上（插件仓） | origin/github/gitee 均 `0 0`，exit 0 |

## 1. 部署前基线（只读，与 lead 采集一致）

| 项 | 值 |
|---|---|
| healthz `/-/healthz` | HTTP 200 `{"status":"ok"}`（`/healthz` 是 404；注意正确路径） |
| 登录页 `/` | HTTP 200 |
| systemd 服务 | **系统**服务 `kore.service`（非 `--user`），ActiveState=active, MainPID=1100765, Start=2026-11-30 02:40:52 CST |
| 旧 kored version | `kored 0.1.11`（`./bin/kored version`） |
| 旧二进制 sha/size/mtime | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`，13496482 B，2026-11-30 09:37:18 |
| live sshguard.js sha/size | `0eef06208c7f1d28d5c9abba348bb1b94021fc55967b858222e74ec5c00dcbc2`，94761 B |
| web/dist sshguard.js sha/size | `f0fc53cddef96d633b695685fd2ce0539b85446b4449100e2a8537f5f7ee55bb`，95265 B |
| **关键判据**（`grep -c ledger-rollback-execute`） | live=0（grep exit 1），dist=1（grep exit 0） |
| .kore-local.yaml mtime | `2026-11-25 20:15:44.752489766 +0800`，size 1734 |

说明：任务卡里若写 `systemctl --user`，与实况不符——8787 由**系统**服务 `/etc/systemd/system/kore.service` 提供（ExecStart=`kore/bin/kored serve --config kore/.kore-local.yaml`），故按实际服务名用 `systemctl`（经 dsh-root）。与 r67 部署先例一致。

## 2. 部署步骤（命令 + 退出码 + 关键输出）

### 2.0 回滚点（先备份再动手）

- `mkdir -p .tmp/dsh-d2-backup` → exit 0（`.tmp/` 为 gitignore 路径）
- `cp -p bin/kored .tmp/dsh-d2-backup/kored-pre-d2.bin` → exit 0；sha `21c0a5f5…`（旧 0.1.11 二进制）
- `cp -a .kore-local-state/plugins/ssh-guard .tmp/dsh-d2-backup/ssh-guard-pre-d2` → exit 0；内含 0.2.3 / 0.3.1 / 0.4.0 / 0.4.1（旧 current -> 0.4.1）

### 2.1 隔离缓存构建 + 核验

- 命令（exit 0）：
  ```
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.gocache-d2 \
  GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.gomodcache-pyext \
  GOPROXY=off make build BIN=./bin/kored.d2-new
  ```
  输出 `[OK] 构建完成: ./bin/kored.d2-new`；BUILD_EXIT=0。（GOMODCACHE 用工作区既有隔离目录，未用默认只读 `/home/pt/go/pkg/mod`；缓存放仓外，oss-check 不误判；GOPROXY=off 未联网。）
- `./bin/kored.d2-new version` → `kored 0.1.13` / `协议 kore.plugin.v1`，exit 0。
- 新二进制 sha `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`，size 13521058，mtime 2026-11-30 14:16:06。
- 符号核验：`grep -a -c 'ledger-rollback' bin/kored.d2-new` = **4**（exit 0）；旧二进制同符号 = 0（exit 1）；`grep -c 'ledger-rollback-execute' web/dist/sshguard.js` = 1（exit 0）。
- dist 比对：`tar xzf dist/kore-0.1.13.tar.gz` 内 `kored` sha `751207ada…` = 本地构建 sha；`cmp -s` exit 0（**字节完全一致**），dist 内二进制 version 也为 `kored 0.1.13`。
- go.mod/go.sum 未变：构建前后均 `904ca148d0c59cc45f82704a2dfff94492bb9f2e96a1ae9fe57f676cf1ae67ee` / `2d0af33f92ff6297f0e187827e5b85e032c60bee4c13a4e2197bb576713ffebe`。

### 2.2 停服 + 装插件 + 换二进制 + 重启

- `dsh-root --dry-run systemctl restart kore` → exit 0，展开为 `systemd-run --user --unit=... --wait --pipe --collect -q sudo -n -- systemctl restart kore`（审计日志只读告警为已知，未影响执行）。
- `dsh-root systemctl stop kore` → STOP_EXIT=0；`systemctl is-active kore` = inactive（exit 3）；healthz HTTP=000（exit 7）。
- 装插件（先装二进制版以满足 requires_kore >=0.1.12；旧 kored 0.1.11 不满足）：
  ```
  dsh-root --shell "cd /home/pt/Work/GolandProjects/kore-pl/kore && \
    ./bin/kored.d2-new install \
      --package /home/pt/Work/GolandProjects/kore-pl/kore-plugin-ssh-guard/dist/ssh-guard-0.5.3.tar.gz \
      --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml"
  ```
  → `installed ssh-guard 0.5.3`，INSTALL_EXIT=0。信息：`info.json` id=ssh-guard version=0.5.3 requires_kore `>=0.1.12 <0.2.0` requires_root=true（0.1.13 满足）。配置路径归一化 WARN 属正常。装后 `current -> 0.5.3`，`current/info.json` version=0.5.3；0.2.3/0.3.1/0.4.0/0.4.1 全部保留可回滚。
- `install -m 755 bin/kored.d2-new bin/kored` → INSTALL_BIN_EXIT=0；`./bin/kored version` = `kored 0.1.13`，sha `751207ada…`，size 13521058，mode 755，mtime 2026-11-30 14:16:46。
- `dsh-root systemctl restart kore` → RESTART_EXIT=0；`systemctl is-active kore` = active（exit 0）；ActiveState=active / SubState=running / MainPID=3739451 / Start=2026-11-30 14:16:46 CST（旧 PID 1100765 → 新 3739451）。
- healthz 轮询：第 1 次 HTTP=200 `{"status":"ok"}`。

## 3. 可见性 before→after（只读）

| 检查项 | 部署前 | 部署后 | 结果 |
|---|---|---|---|
| healthz `/-/healthz` | 200 | 200 `{"status":"ok"}` | ✅ |
| 登录页 `/` | 200 | 200（同上实例） | ✅ |
| kored version | 0.1.11 | **0.1.13** | ✅ |
| journalctl `kore ready` version | — | `"kore ready" ... "version":"0.1.13"`（14:16:46 启动日志） | ✅ |
| systemd MainPID | 1100765 | 3739451（新实例） | ✅ |
| ssh-guard 插件 current | 0.4.1 | **0.5.3** | ✅ |
| **关键判据 live `grep -c ledger-rollback-execute`** | **0** | **1** | ✅ 0→≥1 |
| live sshguard.js sha | `0eef0620…` | `f0fc53cd…`（= web/dist） | ✅ 由异变同 |
| live/dist sshguard.js sha 比较 | DIFF | `cmp -s` exit 0（MATCH） | ✅ |
| admin API `system/info` | — | HTTP 401 `E_UNAUTHORIZED`（未授权，不喂口令，不强求） | 记录 |

### 回归项计数（live JS 关键字，before → after，全部稳定）

| 资产 | 关键字 | before | after | 判据 ≥1 |
|---|---|---|---|---|
| monitor.js | bridgeAlerts | 2 | 2 | ✅ |
| backups.js | bak-upload-btn | 2 | 2 | ✅ |
| runtimes.js | EXT_CFG | 8 | 8 | ✅ |
| app.js | LEGACY_SUB | 5 | 5 | ✅ |
| db.js | table_catalog | 4 | 4 | ✅ |
| sites.js | copy-hosts | 0 | 0 | ⚠️ 前后皆 0（预存缺口，非本次回归；任务卡列此为 P2-7 期望 ≥1，但部署前 live 就是 0，本轮仅部署运行态不改代码，故如实记录为未满足、非退化） |

六个回归资产的 live sha 与各自 web/dist 均 MATCH（monitor `bea86e77…`/backups `c65e0c1d…`/runtimes `74dafb14…`/app `bdc083ab…`/db `e946494c…`/sites `db36afa7…`）。

## 4. 临时资产收尾 / 边界

- 构建缓存 `/home/pt/Work/GolandProjects/kore-pl/.gocache-d2`（126M）：`chmod -R u+w` 后 `rm -rf`，exit 0，已确认不存在。
- staging 二进制 `bin/kored.d2-new` 已删除（与部署的 `bin/kored` 字节一致）。复用工作区既有 `.gomodcache-pyext`，未新建、未清理。
- 回滚点保留：`.tmp/dsh-d2-backup/kored-pre-d2.bin`（旧 0.1.11）、`.tmp/dsh-d2-backup/ssh-guard-pre-d2/`（旧插件目录含 0.4.1 等）。
- G-29：未改 `.kore-local.yaml`，mtime 前后均 `2026-11-25 20:15:44.752489766 +0800`（size 1734 未变）；未连宿主 DB / 真实 sshd / 外网；未碰宿主 `/etc/ssh`；无口令输入。
- git：HEAD 仍 `dcc6131…` 未动；未 add/commit/push/tag/Release；仅本证据文件 untracked（与 r67 先例一致，避免 HEAD 越过 tag peeled）。
- dsh-root 审计日志只读告警（`/home/pt/.local/state/dsh/root-exec.log: 只读文件系统`）为已知沙箱现象，所有 dsh-root 命令退出码均为 0，未伪装失败。

## 5. 回滚指引（如需）

1. `install -m 755 kore/.tmp/dsh-d2-backup/kored-pre-d2.bin kore/bin/kored`
2. 停服后把 `kore/.kore-local-state/plugins/ssh-guard/current` 软链回 `0.4.1`（或用备份目录恢复整个 ssh-guard 插件目录）
3. `dsh-root systemctl restart kore`，确认 `/-/healthz` 200。
