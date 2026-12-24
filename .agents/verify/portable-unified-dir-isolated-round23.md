# portable 统一目录隔离验证（round23）

- 执行者：`portable-dir-verify`（verifier / 隔离验证 + 只读代码核查）
- 时间：2026-12-12 10:16–10:21 +08:00（Asia/Shanghai）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`（内核仓 `kore/`）
- 写域：仅 `kore/.agents/verify/portable-unified-dir-isolated-round23.md` 与 `kore/.tmp/portable-unified/**`
- 纪律核对：未改任何主实例运行态（未碰 `.kore-local*` / `bin/kored` / `kore.service` / 8787）；未改任何源码；未 commit / push；未打印口令、口令哈希或会话凭据；未跑 `KORE_REAL_FAULT`；未创建任何一次性脚本文件（命令全部内联，运行完无脚本残留）。

## 0. 结论先行

| 判据 | 结果 |
| --- | --- |
| portable + `KORE_HOME=<隔离根>`、serve 不带 `--config`：配置/state/run/log 全在隔离根 | **成立**（config 目录为本次为设端口/哈希预建；data/run/logs 由内核自动建） |
| socket 落 `<隔离根>/run/kore.sock` | **成立** |
| `/-/healthz` = 200 | **成立** |
| `/api/v1/system/info` 的 `paths.*` 全部指向隔离根内 | **成立**（5/5 inside_install=True） |
| 停实例后 `rm -rf <隔离根>` 零残留（前后快照 diff） | **成立**（diff exit 0，diff 文件 0 行） |
| 站点根是否已支持 `<install>/sites`（默认或注入变量） | **否**——默认仍是 `/var/www/<domain>`；`KORE_PLUGIN_DATA` 只提示不改默认；v2 策略只放行 `/var/www/` |
| app-deploy 数据/卷能否落安装根内 | **能**（内核注入后落 `<install>/data/plugin-data/app-deploy/{apps,snapshots}`），但**不是** ADR-0023 §3.4 的 `<install>/data/apps` 精确路径 |
| 删 install 根 = 删干净（全量） | **部分成立**：内核 portable 状态链与 ssl/backup/app-deploy 成立；站点默认根、systemd unit / `kore-<id>` 用户（ADR §3.5 豁免）、index 系统路径兜底不成立/需改 |

---

## 1. 构建隔离二进制（当前源码）

命令（原文）：
```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
mkdir -p .tmp/portable-unified/gotmp .tmp/portable-unified/gocache
GOWORK=off GOCACHE=$PWD/.tmp/portable-unified/gocache GOTMPDIR=$PWD/.tmp/portable-unified/gotmp \
  go build -o $PWD/.tmp/portable-unified/kored ./cmd/kored
```

输出原文 / 退出码：
```text
EXIT=0
-rwxrwxr-x 1 pt pt 19526744 Dec 12 10:19 /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/kored
LS_EXIT=0
```

stderr 原文（非阻断，构建 exit 0）：
```text
go: writing stat cache: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/@v/v0.1.17.info639585939.tmp: read-only file system
```

## 2. 隔离 portable 启动验证

隔离根：`ABS/install`，其中 `ABS=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified`。独立端口 `18787`（**未使用 8787**）。

### 2.1 前置快照（改动前，只读）

`snap()` 采集 7 类：`/etc/systemd/system` 含 kore 项、`/var/www` 顶层、`/tmp` 顶层、`$HOME` 顶层、`getent passwd/group` 的 `kore-` 项、`pgrep -a -x kored`、`ss -lx | grep -i kore`。写入 `snap-before.txt`，`wc -l` = 81，`EXIT=0`。

基线中已存在的 kore 痕迹（**均非本轮新增**）：
```text
# /etc/systemd/system entries matching kore
kore.service
# kore- passwd entries
kore-site:x:994:969::/nonexistent:/usr/sbin/nologin
... （kore-terminal / kore-cron / kore-logs / kore-monitor / kore-discover / kore-ssl /
     kore-db-postgres / kore-runtime-node / kore-app-deploy / kore-runtime-php /
     kore-runtime-python / kore-firewall / kore-file / kore-backup / kore-container /
     kore-echo / kore-db-mysql，共 18 条）
# kore- group entries
（同名 18 条 group）
# kored processes
(none)
# kore unix sockets
u_str LISTEN 0 4096 /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-run/plugins/site.sock ...
u_str LISTEN 0 4096 /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-run/kore.sock ...
（共 5 条 .kore-local-run/* socket，均为既有）
```
> 注：基线 `pgrep` 无运行中 kored，但 `.kore-local-run` 下 socket 是既存文件；本轮未读写/清理它们。

### 2.2 配置与鉴权初始化

命令（原文，口令以 shell 变量承载并随管道送入，未打印）：
```bash
rm -rf "$ROOT"; mkdir -p "$ROOT/config"
printf 'server:\n  addr: "127.0.0.1:%s"\n' "$PORT" > "$ROOT/config/config.yaml"
PW=$(openssl rand -hex 16)
printf '%s\n' "$PW" | env -u KORE_CONFIG KORE_HOME="$ROOT" "$BIN" \
  admin-password --set --stdin --config "$ROOT/config/config.yaml"
```

退出码：`rm=0`、`mkdir=0`、`printf config=0`、`admin-password=0`。

config.yaml 原文（无凭据）：
```yaml
server:
  addr: "127.0.0.1:18787"
```

admin-password 输出原文（只有路径与提示，无明文/哈希）：
```text
已将口令哈希写入 /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/config/config.yaml（权限 0600）
提示：哈希写入后向运行中的 kored 发送 SIGHUP 即生效（自动同步新哈希与 must_change 并吊销旧会话，无需重启）；忘记口令可再执行 `kored admin-password --set` 重置。
```

写入后配置（哈希按 G-30 打码）：
```yaml
server:
  addr: "127.0.0.1:18787"

auth:
  admin_password_hash: <redacted>
  initialized: true
  must_change_password: true
```

### 2.3 serve 启动（不带 `--config`）

命令（原文）：
```bash
env -u KORE_CONFIG -u KORE_STATE_DIR -u KORE_PROFILE -u KORE_PLUGIN_DATA -u KORE_INSTALL_DIR \
  KORE_HOME="$ROOT" "$BIN" serve
```
PID=97。`-u` 清除可能的环境覆盖，确保只靠 `KORE_HOME` 走 portable 默认。

healthz（第 2 次轮询命中）：
```text
HEALTHZ_CODE=200 POLLS=2 OK=1
{"status":"ok","invoke_budget":"16 MiB","invoke_budget_source":"default(`无 cgroup 限额，16 MiB`)","memory_limit":"unknown","memory_advice":"未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 16 MiB 运行，无额外内存限制建议"}
```

### 2.4 目录 / socket 实测

```text
DIR <root>/config EXISTS
DIR <root>/data EXISTS
DIR <root>/run EXISTS
DIR <root>/logs EXISTS
DIR <root>/data/plugin-data MISSING
DIR <root>/data/index MISSING
srw------- 1 pt pt 0 Dec 12 10:20 <root>/run/kore.sock
SOCKET_LS_EXIT=0
```
install 根 `ls -la` 原文：
```text
total 24
drwxrwxr-x 6 pt pt 4096 Dec 12 10:20 .
drwxrwxr-x 5 pt pt 4096 Dec 12 10:20 ..
drwxrwxr-x 2 pt pt 4096 Dec 12 10:20 config
drwx------ 4 pt pt 4096 Dec 12 10:20 data
drwx------ 2 pt pt 4096 Dec 12 10:20 logs
drwx------ 3 pt pt 4096 Dec 12 10:20 run
```

口径说明：
- `config` 目录是本次为写入独立端口与口令哈希**预建**；内核设计上不生成默认 config.yaml（ADR-0023 §3.1；`internal/core/config/config.go:74-82` `DefaultConfigPath()=<install>/config/config.yaml`），不能声称"serve 自动建 config"。
- `data` / `run` / `logs` 在预建目录之外，全部由本次 serve 自动创建；socket 落在 `run`。
- `data/plugin-data` 未建：`cmd/kored/serve_runtime.go:119` 装配 `PluginDataRoot=<state>/plugin-data`，`internal/core/supervisor/start.go:151-174` 在插件首次启动时才 `MkdirAll(<root>/<id>)`；本次隔离实例未装插件。
- `data/index` 未建：`paths.index_dir` 只是归一化路径，索引文件未装入隔离根（ADR-0023 §3.1 配置只读，不生成文件）。

### 2.5 system/info 路径核验

登录：`LOGIN_CODE=200`（口令经 `--data-binary @-` 从 stdin 送入，不出 argv、不打印）；`system/info`：`INFO_CODE=200`。

路径原文（jq 输出）：
```json
{
  "version": "0.1.16",
  "paths": {
    "state_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data",
    "run_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/run",
    "log_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/logs",
    "index_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data/index",
    "plugin_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data/plugins"
  }
}
```

逐项 `realpath` 包含判定原文：
```text
paths.index_dir=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data/index inside_install=True
paths.log_dir=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/logs inside_install=True
paths.plugin_dir=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data/plugins inside_install=True
paths.run_dir=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/run inside_install=True
paths.state_dir=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install/data inside_install=True
```

### 2.6 失败项（记录原文，未重试）

辅助字段读取用的 jq 表达式被 shell 转义破坏，原文：
```text
LOGIN_BODY_CODE_FIELD=jq: error: syntax error, unexpected INVALID_CHARACTER at <top-level>, line 1, column 21:
    .code // .status // \"no-code\"
                        ^
jq: 1 compile error
```
按纪律**未重试**。该字段只用于看登录响应里的 code；`LOGIN_CODE=200` 与随后 `INFO_CODE=200` 已独立证明鉴权链路可用，不影响本轮结论。

## 3. 删目录判据（停实例 → rm -rf → 前后快照 diff）

命令与退出码原文：
```text
CMD: kill -TERM 97 ; EXIT=0
PROCESS_EXITED_CLEANLY
WAIT_EXIT=0
CMD: rm -rf /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-unified/install ; EXIT=0
ROOT_GONE
CMD: snap > snap-after.txt ; EXIT=0
CMD: diff -u snap-before.txt snap-after.txt ; EXIT=0
NO_DIFF_ZERO_RESIDUE
```
`snap.diff` 行数：`0 .tmp/portable-unified/snap.diff`。

结论：本隔离实例未用 systemd unit / 系统用户，跑完并删除 install 根后，`snap()` 覆盖的 `/etc/systemd/system`、`/var/www`、`/tmp` 顶层、`$HOME` 顶层、`getent passwd/group` 的 `kore-*`、`pgrep kored`、`ss -lx` 全部与操作前逐字节一致 = **零新增残留**。基线里既有的 `kore.service`、18 个 `kore-<id>` 用户/组、`.kore-local-run/*` socket 未被本轮新增或改动。

## 4. 站点根代码核查（只读）

| file:line | 事实 |
| --- | --- |
| `kore-plugin-site/sites.go:190-191` | `defaultRoot = "/var/www/%s"`（唯一默认模板） |
| `kore-plugin-site/roots.go:41-48` | `defaultSiteRoot()` 返回 `fmt.Sprintf(defaultRoot, domain), false`；第二返回值（"在数据根内"）**恒 false** |
| `kore-plugin-site/roots.go:42-46` | 检测到 `KORE_PLUGIN_DATA` 只执行 `pluginDataNoticeOnce` 打一条 WARN，**不改变默认根** |
| `kore-plugin-site/roots.go:53-55` | `defaultSiteRootBase()` = `filepath.Dir("/var/www/domain")` = `/var/www` |
| `kore-plugin-site/roots.go:63-79` | `siteRootOutsideInstall` / `outsideInstallHint` 只读标记与提示；后者明说"当前 nginx.vhost.v2 策略只允许 /var/www/…本版本不自动搬迁" |
| `kore-plugin-site/apply.go:95-106` | 显式 `p.Root` 优先；空才用 `defaultSiteRoot()`；`default_root` 与 `root` 都回报给前端 |
| `kore-plugin-site/clean_p1_test.go:53-56` | 断言 `default_root == "/var/www/off-saved.example.com"`；注释逐字："注入 KORE_PLUGIN_DATA 也不改默认根" |
| `kore-plugin-site/clean_p1_test.go:82-88` | 断言 `default_root_base == "/var/www"`（即使注入 `KORE_PLUGIN_DATA`） |
| `kore-plugin-site/roots_test.go:60-71` | 断言实际写入 vhost 含 `root /var/www/<domain>;` |
| `kore-plugin-site/roots_test.go:96-106` | 默认根过 v2 判据；**反例**：零侵入形态 `<tmp>/sites/<domain>` 被同一判据拒绝 |
| `kore/pkg/pluginapi/nginxconf.go:61-67` | `DefaultNginxPolicy().SiteRootPrefixes = []string{"/var/www/"}` |
| `kore/pkg/pluginapi/nginxconf.go:616-623` | `checkSiteRoot` 用 `checkPathInPrefixes(root, policy.SiteRootPrefixes)` 校验；安装目录内路径不在允许前缀内 |
| `kore/docs/DECISIONS/0069-site-default-root-var-www.md:9,31-36` | ADR-0069 accepted：默认根回归 `/var/www/<domain>`；`KORE_PLUGIN_DATA` 降级为提示；显式 root 优先；既有站点不迁移；内核策略一行不改 |

**明确结论**：截至当前源码，**站点默认根仍硬编码 `/var/www/<domain>`，没有 `<install>/sites` 默认，也不因 `KORE_PLUGIN_DATA` 注入而切换**。显式 `root` 在插件侧可原样保留（`roots_test.go:74-87`），但真内核受控写走 `nginx.vhost.v2`，`SiteRootPrefixes` 只有 `/var/www/`，安装目录下的站点根会被拒绝（ADR-0069 §1.1 F4、§6.1 复跑原文 `root=/tmp/plugin-data/site/sites/x.test -> REJECT`）。因此**站点当前不能进统一目录**；要进必须走 ADR-0069 §5 R1 的策略评审 + 新 ADR + 安全评审（属主/符号链接/暴露面/清单外写入），不是改个默认值就能落地。

另注：用户背景说"ADR-0023 §5 裁决站点根默认 `<install>/sites/<domain>`…"，实际该 C 方案写在 **ADR-0023 §3.4 C**（`docs/DECISIONS/0023-zero-intrusion.md:87`）；§5 是"被否决方案汇总"。该目标与 ADR-0069 已 accepted 的默认值冲突，现以 ADR-0069 为准。

## 5. app-deploy / 其它插件数据落点核查（只读）

| file:line | 事实 |
| --- | --- |
| `kore-plugin-app-deploy/config.go:68` | `cfg.root, cfg.stateDir, cfg.dataWarn = apop.ResolveDataDirs(os.Getenv)` |
| `kore-plugin-app-deploy/internal/apop/env.go:30-45` | 优先显式 `KORE_APP_DEPLOY_ROOT`；否则注入 `KORE_PLUGIN_DATA` 时 `root=<data>/apps`、`state=<data>/snapshots`；两者都无才回退 `/var/lib/kore/app-deploy` 并返回 WARN（:50-51） |
| `kore-plugin-app-deploy/internal/apop/types.go:21-23` | `DefaultRoot = "/var/lib/kore/app-deploy"`（仅兜底） |
| `kore/cmd/kored/serve_runtime.go:119` | `PluginDataRoot = filepath.Join(cfg.StateDir, "plugin-data")` → portable 下 `<install>/data/plugin-data` |
| `kore/internal/core/supervisor/start.go:151-174,192` | 首次启动创建 `<plugin-data>/<id>`（0700）并注入 `KORE_PLUGIN_DATA`；:194-195 注入 `KORE_INSTALL_DIR` |
| `kore-plugin-app-deploy/internal/apop/deploy.go:296-307` | bind 卷宿主路径 `filepath.Join(r.opts.StateDir, VolumesDir, deployment, subdir)` → `<plugin-data>/snapshots/volumes/...`，在安装根内 |
| `kore-plugin-app-deploy/internal/apop/artifact.go:523` | `artifactDir(name) = filepath.Join(r.opts.Root, name)` → `<plugin-data>/apps/<name>` |

结论：正常 portable serve（内核注入 `KORE_PLUGIN_DATA`）时，app-deploy 的数据/卷**可落安装根内**，删 install 根可一起删掉；但实际路径是 `<install>/data/plugin-data/app-deploy/apps` + `.../snapshots`，**不是** ADR-0023 §3.4 字面上的 `<install>/data/apps`。脱离内核单跑且未注入时仍会写 `/var/lib/kore/app-deploy`（有 WARN，不静默）。

附带核查：
- ssl 已合规：`kore-plugin-ssl/internal/certs/paths.go:13-25` 默认 `<KORE_INSTALL_DIR>/data/ssl`（旧 `/etc/kore/ssl` 需显式配置才用）。
- backup 已合规：`kore-plugin-backup/config.go:401-407` 默认 `<state>/backups`；但 :437-438 的 Help/Placeholder 文案仍举 `/var/lib/kore/backups` 例子（文档漂移，实际默认不在系统路径）。
- index 潜在系统路径兜底：`kore/cmd/kored/serve_boot.go:230-233` 在 `Paths.IndexDir == ""` 时兜底 `/var/lib/kore/index`。portable 默认 `index_dir=<install>/data/index`（`internal/core/config/profile.go:120-127`），本轮实测为隔离根内，故**未触发**；严格口径下这是残留的系统路径引用，若要"任何情况下不写系统路径"需改掉。

## 6. 对"删 install 根 = 删干净"的最终判定

**已成立**：
1. portable + `KORE_HOME` + 无 `--config` 时，状态/运行/日志/socket 全部在安装根内（data/run/logs 自动建，socket `run/kore.sock`）。
2. `system/info.paths.*` 5 项全部指向安装根内；healthz 200。
3. 停实例后 `rm -rf <install>` 对 `/etc/systemd/system`、`/var/www`、`/tmp`、`$HOME`、用户/组、进程/socket 的前后快照 **零差异**。
4. ssl / backup 默认在安装根内；app-deploy 在内核注入下在安装根内。

**不成立 / 需改**：
1. **站点默认根**：仍是 `/var/www/<domain>`；无 `<install>/sites` 默认，`KORE_PLUGIN_DATA` 不生效；v2 策略拒绝安装目录内站点根。需 ADR-0069 §5 R1 评审改写策略 + 安全评审 + 新 ADR（ADR-0023 §3.4 C 目标目前未实现）。
2. **ADR-0023 §3.5 豁免本身**：`kore.service`（基线已存在）、18 个 `kore-<id>` 用户/组不受 `rm -rf <install>` 影响；按 ADR 由 `kore uninstall` 清理，不属"删目录即删干净"的字面范围。本轮隔离实例未新增这些豁免项。
3. **index 兜底**：`serve_boot.go:232` 的 `/var/lib/kore/index` 是潜在系统路径，portable 默认下不触发但代码仍在。
4. **app-deploy 精确路径 / 兜底**：实际 `<install>/data/plugin-data/app-deploy/{apps,snapshots}` 与 ADR `<install>/data/apps` 不一致；无内核注入时兜底 `/var/lib/kore/app-deploy`。
5. **config 目录**：内核不生成 config.yaml，本轮为设端口/哈希预建；"自动建 config"这点不能宣称由 serve 完成。

**验收完成判据核对**：隔离 portable 启动 + 删目录零残留有证据（§2、§3）；站点根代码核查有 file:line 明确结论（§4）；报告已落盘（本文件）。

## 7. 产物与清理

- 报告：`kore/.agents/verify/portable-unified-dir-isolated-round23.md`（本文件）。
- 隔离目录：`kore/.tmp/portable-unified/`（含 `kored` 二进制、`gocache/`、`gotmp/`、`snap-before.txt`、`snap-after.txt`、`snap.diff`、`healthz.body`、`login.body`、`info.body`、`cookies.txt`、`admin-set.log`、`serve.log`）。`install/` 已按判据 `rm -rf` 删除。
- 未创建任何一次性脚本文件；`cookies.txt` / `login.body` 属隔离运行态，只在 `.tmp` 内，未被打印或写入 `.agents/verify/`。
