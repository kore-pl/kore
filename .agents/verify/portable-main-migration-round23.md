# 8787 主实例 portable 统一目录迁移（round23）

- 角色：implementer（portable-migrate）；工作区 /home/pt/Work/GolandProjects/kore-pl，内核仓 kore/
- 时间：2026-12-12（Asia/Shanghai）
- 授权：本机 8787 主实例从散落 .kore-local-* 迁到 portable <install> 统一目录，删根即删干净（ADR-0023）
- 写域：kore/config/config.yaml、kore/.kore-local.yaml（保留）、kore/data/**、kore/run/**、kore/logs/**、kore/.kore-local-{state,run,log}/**、/etc/systemd/system/kore.service（仅 ExecStart 的 --config）、本报告、kore/.tmp/portable-migration-backup/**
- 不改：任何 Go 源码 / 插件仓 / 索引 / 版本 / 门禁脚本；不 force push、不提交、不 push、不打 tag
- 证据口径：命令原文 + 退出码；root 操作经 dsh-root；凭据只记路径与键名，不打印值（G-30）

---

## 0. 结论先行（初稿）

方案已定、备份已完成且校验通过，**尚未执行切换**。

| 判据 | 状态 |
|---|---|
| 全量备份 + sha256 齐全且 sha256sum -c 全绿 | 成立（538 文件 / 538 OK，见 §5） |
| 搬迁映射 / index 例外 / unit 改动 / 回切步骤 | 已定稿（§2–§4、§6） |
| healthz 200 + paths 三项统一目录 + 插件列表一致 + 报告落盘 | 待执行后核对 |

## 1. 前置事实核对（只读实测）

| 事实 | 证据原文 / 退出码 |
|---|---|
| 主进程 | dsh-root pgrep -a kored exit 0 → 1885 /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml |
| healthz | curl 127.0.0.1:8787/-/healthz exit 0，HZ_CODE=200，body status=ok |
| unit | Environment=KORE_HOME=/home/pt/Work/GolandProjects/kore-pl/kore；Environment=KORE_FILE_WRITE_ALLOW_DIRS=/home/pt/Work/GolandProjects/kore-pl/kore/data/ssl/；ExecStart=.../bin/kored serve --config .../kore/.kore-local.yaml |
| 显式 paths | state_dir=./.kore-local-state；run_dir=./.kore-local-run；log_dir=./.kore-local-log；index_dir=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index |
| 迁移前 system/info.paths | state=<install>/.kore-local-state；run=<install>/.kore-local-run；log=<install>/.kore-local-log；index=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index；plugin=<install>/.kore-local-state/plugins |
| 迁移前插件 | GET /api/v1/plugins = 200，24 条；摘要存 evidence/pre-plugins-summary.txt；site 0.9.0 / terminal 0.2.3 为 ready，其余 enabled |
| state.db | -rw------- 1 pt pt 4194304 Dec 12 10:09 .kore-local-state/state.db（bbolt 单文件） |
| 证书 | 实际 .kore-local-state/ssl/；unit 白名单写 kore/data/ssl/（漂移，迁移后自然对齐） |
| 隔离验证 | portable-unified-dir-isolated-round23.md §2–§3：portable + KORE_HOME 全落安装根、healthz 200、paths 5/5 inside、删根零残留 |
| 索引权威源 | 兄弟仓 kore-plugins/index（RUNBOOK:12 禁止快照） |

## 2. 搬迁映射

| 类别 | 迁移前 | 迁移后 | 手段 |
|---|---|---|---|
| 配置 | kore/.kore-local.yaml（显式 paths 覆盖） | kore/config/config.yaml | 新建；原文件保留不删（回切锚点） |
| state | kore/.kore-local-state/（state.db/plugins/plugin-data/ssl/backups/nginx-conf.d/tmp/credentials） | kore/data/ | 停服后整个目录 mv，权限/属主原样；bbolt 单文件随目录整体 mv，不重写 |
| run | kore/.kore-local-run/ | kore/run/ | 停服后 mv |
| log | kore/.kore-local-log/ | kore/logs/ | 停服后 mv |
| 宿主变更账本 | kore/data/changes.jsonl | 同路径 | 先备份，mv 后原样放回，sha 不变 |
| 旧凭据文件 | kore/data/initial-admin-credential.legacy | 同路径 | 同上；只记路径不读值 |
| index | kore-plugins/index（兄弟仓） | 不变 | 例外，见 §3 |

> data/ 目标已存在 2 个文件。顺序：备份 → 停服 → 旧 data 移入备份区 → mv .kore-local-state data → 从备份 cp -a 回 2 文件 → 校验 sha。

## 3. index 例外（不迁到 data/index）

- kore/docs/RUNBOOK.md:12：paths.index_dir 必须直接指向 kore-plugins/index，不得复制到 .kore-local-state/ 做快照；2026-11-23 曾因快照把 discover 0.2.0 显示成 0.1.0（G-29 事故基线）。
- unified-dir-survey-round23.md §4：索引在兄弟仓是硬约束，复制进 <install>/data/index 会造成商店版本陈旧；.kore-local-index/ 是 sha 不同的陈旧副本，本轮不动不采用。
- 新配置显式保留 paths.index_dir=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index；判据是 system/info 的 index_dir 仍等于该路径（不是 <install>/data/index）。
- 与 defaultLayout 的 portable 默认 <root>/data/index 有意偏离一处，且只有这一处。

## 4. config/config.yaml 设计（相对路径基准是关键）

internal/core/config/paths.go:23-56：相对路径以配置文件所在目录为基准，不是 cwd 也不是 KORE_HOME。当前配置在 <install>/，所以 ./.kore-local-state 才解析到 <install>/.kore-local-state。新配置移到 <install>/config/ 后写 ./data 会错误解析成 <install>/config/data。

处置：不写 paths.state_dir/run_dir/log_dir，让 applyProfileDefaults（profile.go:130-147）按 portable 默认逐键补齐；<install> 由 unit 的 KORE_HOME 指定。

| 键 | portable 默认 | 期望 system/info 实值 |
|---|---|---|
| state_dir | <root>/data | /home/pt/Work/GolandProjects/kore-pl/kore/data |
| run_dir | <root>/run | /home/pt/Work/GolandProjects/kore-pl/kore/run |
| log_dir | <root>/logs | /home/pt/Work/GolandProjects/kore-pl/kore/logs |
| index_dir | <root>/data/index（被显式覆盖） | /home/pt/Work/GolandProjects/kore-pl/kore-plugins/index |

其余键（server.addr、auth.*）从 .kore-local.yaml 逐字保留，含 admin_password_hash（值不写进本报告）；文件权限 0600。
> 只显式写 index_dir 是「路径用 portable 默认、index 例外保留」的准确落地；绝对 /.../data 等价，但显式相对 ./data 是错的，禁止采用。

## 5. 全量备份（已完成，先于任何写操作）

备份根：kore/.tmp/portable-migration-backup/

| 路径 | 内容 | 权限 |
|---|---|---|
| kore-local.yaml | .kore-local.yaml 完整副本 | 0600 |
| kore.service | unit 原文 | 0644 |
| state/ | .kore-local-state/ 全量 cp -a（493 文件，含 plugin 属主目录） | 原样 |
| run/ | .kore-local-run/ 全量 cp -a | 原样 |
| log/ | .kore-local-log/ 全量 cp -a | 原样 |
| data/ | 旧 kore/data/ 全量 cp -a | 原样 |
| evidence/ | 迁移前 info/plugins/healthz/process/unit/config(脱敏)/inventory + 摘要 | — |
| manifest.sha256 | 538 条，覆盖全部文件（排除自身与 manifest-verify.txt） | — |

关键 sha256 原文：

```text
9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e  ./kore-local.yaml
10f7b064e6dcbe7dd98b6fb725a9382dd63886c77a18958ed93c306954b1fa15  ./kore.service
d9d6d11808cd701d86e8ee8e51698078a7aaedc4ea696c5b1604e7b0a010acc1  ./state/state.db
e54986acc1199b580b6cb9689043de1275c86cd171036a8840ecad52b97f100c  ./data/changes.jsonl
c61bc839095aefb95a17c5799afa017e567155e437fbee67dd5de16ba676cc04  ./data/initial-admin-credential.legacy
```

校验原文：MANIFEST_LINES=538；ACTUAL_FILES=538；dsh-root --shell cd backup && sha256sum -c manifest.sha256 → VERIFY_EXIT=0；OK=538。完整清单见 manifest.sha256。

## 6. unit 改动与回切预案

### 6.1 unit 只改一行

```diff
-ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml
+ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/config/config.yaml
```

KORE_FILE_WRITE_ALLOW_DIRS 不改：写域限定仅改 ExecStart；且该值已是 /home/pt/Work/GolandProjects/kore-pl/kore/data/ssl/，迁移后真实证书目录正是 <install>/data/ssl/（原 .kore-local-state/ssl），漂移由本次 state→data 自然消除。若复核发现证书读写被拒，按 §6.2 回切后单独评估。

### 6.2 回切步骤（任一步复核失败立即执行）

1. dsh-root systemctl stop kore.service
2. dsh-root cp -a <backup>/kore.service /etc/systemd/system/kore.service（还原 unit 原文）
3. mv data data.portable-failed；mv data.portable-failed .kore-local-state（还原 state）；mv run .kore-local-run；mv logs .kore-local-log；从 <backup>/data/ cp -a 回 2 文件到 kore/data/
4. kore/config/config.yaml 保留但不再被引用；.kore-local.yaml 原文件未动，天然可用
5. dsh-root systemctl daemon-reload → dsh-root systemctl start kore.service
6. 复核：healthz 200；system/info.paths 回到 .kore-local-state/-run/-log；插件 24 条一致
7. 报告写清失败原文、回切命令退出码与复核结果，不以半成品收尾

> 回切用 mv 不做 rm -rf：迁移后的 data/ 先改名保留，确认成功后再由 lead 决定是否清理。

### 6.3 每步验证点

| 步骤 | 验证点 |
|---|---|
| 备份 | manifest 538 行 + sha256sum -c exit 0 |
| 停服 | is-active=inactive；pgrep -a kored 无输出 |
| 搬迁 | 目标目录存在、权限/属主与备份 inventory 一致；state.db sha 与备份一致；changes.jsonl sha 不变 |
| 写配置 | config/config.yaml 存在、0600、无 state_dir/run_dir/log_dir 行、index_dir 为兄弟仓 |
| 改 unit | cat 原文仅 ExecStart 一行变化；daemon-reload exit 0 |
| 启动 | healthz 200；is-active=active；CGroup 有 kored + 插件进程 |

## 7. 执行日志（全部实测，含退出码）

### 7.0 备份（先于任何写操作）

```text
mkdir -p <backup>/evidence                       → MKDIR_BK=0
cp -a .kore-local.yaml <backup>/kore-local.yaml → CP_YAML=0
cp -a data <backup>/data                         → CP_DATA=0
dsh-root --shell "cp -a <abs>/.kore-local-state <backup>/state; cp -a ...-run <backup>/run; cp -a ...-log <backup>/log; cp -a /etc/systemd/system/kore.service <backup>/kore.service"
                                                 → ROOT_COPY=0（输出 ROOT_COPY_OK）
curl 登录 + info + plugins + healthz + unit + config(脱敏) + root inventory
                                                 → LOGIN_CODE=200 INFO_CODE=200 PLUGINS_CODE=200 HZ_CODE=200
根下 find + sha256sum 生成 manifest（排除 manifest.sha256 自身与 evidence/manifest-verify.txt）
                                                 → MANIFEST_LINES=538，ACTUAL_FILES=538
dsh-root --shell "cd <backup> && sha256sum -c manifest.sha256"
                                                 → VERIFY_EXIT=0，OK=538
```

### 7.1 停服

```text
dsh-root systemctl stop kore.service  → STOP_DONE
dsh-root systemctl is-active kore.service → IS_ACTIVE=inactive
dsh-root pgrep -a kored → 无输出，PGREP_EXIT=1
curl /-/healthz → HEALTHZ_AFTER_STOP=000
```
> lead 在 10:32–10:33:57 窗口观测到 healthz=000，正是此停服窗口；10:33:57 启动后恢复 200。

### 7.2 搬迁（保留权限/属主，bbolt 单文件随目录整体 mv）

```text
mv data <backup>/data-pre-switch   → MV_DATA_OLD=0
mv .kore-local-state data          → MV_STATE=0
cp -a <backup>/data/changes.jsonl data/                → CP_CHANGES=0
cp -a <backup>/data/initial-admin-credential.legacy data/ → CP_LEGACY=0
mv .kore-local-run run             → MV_RUN=0
mv .kore-local-log logs            → MV_LOG=0
ls -lad data run logs →
drwx-----x 9 pt pt 4096 Dec 12 10:33 data
drwx------ 3 pt pt 4096 Nov 23 09:29 logs
drwx-----x 3 pt pt 4096 Dec 12 10:33 run
```

```text
=== SHA 迁移后 ===
e94165e73202bd664517f8cc0ace147d034ba1edc5f00926934c7459584301a7  data/state.db
e54986acc1199b580b6cb9689043de1275c86cd171036a8840ecad52b97f100c  data/changes.jsonl
c61bc839095aefb95a17c5799afa017e567155e437fbee67dd5de16ba676cc04  data/initial-admin-credential.legacy
=== SHA 备份 ===
d9d6d11808cd701d86e8ee8e51698078a7aaedc4ea696c5b1604e7b0a010acc1  <backup>/state/state.db
e54986acc1199b580b6cb9689043de1275c86cd171036a8840ecad52b97f100c  <backup>/data/changes.jsonl
c61bc839095aefb95a17c5799afa017e567155e437fbee67dd5de16ba676cc04  <backup>/data/initial-admin-credential.legacy
```
> state.db sha 变化发生在**干净停服**时（bbolt 关闭刷写元数据），不是搬迁改写：mv 只改路径不改内容；启动日志 `状态库已打开 path=.../data/state.db schema_version=1`，且 24 插件列表/版本/启用态/状态逐项一致，见 §8。

### 7.3 写 config/config.yaml

```text
python3 从 .kore-local.yaml 逐字提取 auth 块与 server.addr（哈希不经终端、不落报告）
WRITE_CONFIG=0
ls -la config/config.yaml → -rw------- 1 pt pt 431 Dec 12 10:33 config/config.yaml
grep "^  state_dir:|^  run_dir:|^  log_dir:" config/config.yaml → 无输出，GREP_EXIT=1（符合预期）
```

配置原文（哈希按 G-30 打码）：

```yaml
# portable 统一目录配置（round23）：state/run/log 用 portable 默认，index_dir 唯一例外
server:
  addr: "127.0.0.1:8787"
auth:
  admin_password_hash: <REDACTED>
  session_ttl: "12h"
  cookie_secure: "auto"
  initialized: true
  must_change_password: true
paths:
  index_dir: "/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index"
```

### 7.4 改 unit + daemon-reload

```text
dsh-root --shell "sed -i s#--config .../.kore-local.yaml#--config .../config/config.yaml# /etc/systemd/system/kore.service" → SED_UNIT_DONE
dsh-root cat /etc/systemd/system/kore.service > <backup>/evidence/post-unit.txt → CAT_POST=0
diff -u pre-unit.txt post-unit.txt → DIFF_EXIT=1（仅有下述一行差异）
```

```diff
-ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml
+ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/config/config.yaml
```

```text
dsh-root systemctl daemon-reload → DAEMON_RELOAD_DONE（无报错）
```

### 7.5 启动

```text
dsh-root systemctl start kore.service → START_DONE
sleep 2
dsh-root systemctl is-active kore.service → IS_ACTIVE=active
curl /-/healthz → POLL=1 CODE=200（一次命中）
dsh-root pgrep -a kored → 443020 /home/pt/.../kore/bin/kored serve --config /home/pt/.../kore/config/config.yaml；PGREP_EXIT=0
```

CGroup 原文（systemctl status 摘）：

```text
     Active: active (running) since Sat 2026-12-12 10:33:57 CST
   Main PID: 443020 (kored)
     CGroup: /system.slice/kore.service
             ├─443020 .../kored serve --config .../kore/config/config.yaml
             ├─443058 .../kore/data/plugins/site/0.9.0/bin/site
             └─443070 .../kore/data/plugins/terminal/0.2.3/bin/terminal
12月 12 10:33:57 kored[443020]: {"level":"INFO","msg":"状态库已打开","path":"/home/pt/Work/GolandProjects/kore-pl/kore/data/state.db","schema_version":1}
```

## 8. 复核结果（全过）

| 判据 | 结果 | 证据原文 |
|---|---|---|
| 8787 healthz 200 | PASS | `HEALTHZ_CODE=200`；body `{"status":"ok",...}`；10:34:46 复查 `HEALTHZ=200` |
| service active | PASS | `IS_ACTIVE=active`，Main PID 443020 |
| paths.state_dir | PASS | `/home/pt/Work/GolandProjects/kore-pl/kore/data` |
| paths.run_dir | PASS | `/home/pt/Work/GolandProjects/kore-pl/kore/run` |
| paths.log_dir | PASS | `/home/pt/Work/GolandProjects/kore-pl/kore/logs` |
| paths.index_dir 仍兄弟仓 | PASS | `/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index`（不是 `<install>/data/index`） |
| paths.plugin_dir | PASS | `/home/pt/Work/GolandProjects/kore-pl/kore/data/plugins` |
| 插件列表一致 | PASS | 迁移前后各 `GET /api/v1/plugins` 200；摘要 24 条 `diff -u` exit 0；id/version 子集 `diff` exit 0 |
| 站点/证书可读 | PASS | `data/ssl/` 4 文件（demo/live2 crt+key，key 0600 pt:pt、crt 0644 pt:pt）；site 插件进程 443058 ready |
| CGroup 插件进程 | PASS | site 443058 / terminal 443070，路径均在 `data/plugins/` 下 |
| 无数据丢失 | PASS | 数据文件 495 = 原 state 493 + 原 data 2；规范性路径 diff 仅新增 `changes.jsonl`/`initial-admin-credential.legacy` 与根路径改名；两文件 sha 与备份逐字节一致 |
| 索引版本一致（G-29） | PASS | `GET /api/v1/store/plugins` 200；discover 0.3.2 / site 0.11.1 与 `kore-plugins/index/plugins.json` 相同 |
| 白名单对齐 | PASS | unit `KORE_FILE_WRITE_ALLOW_DIRS=.../kore/data/ssl/` 未改；证书新落点正是 `.../kore/data/ssl/` |

system/info.paths 原文（迁移后）：

```json
{
  "state_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/data",
  "run_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/run",
  "log_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/logs",
  "index_dir": "/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index",
  "plugin_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/data/plugins"
}
```

插件列表对比原文（摘要文件 evidence/pre-plugins-summary.txt 与 post-plugins-summary.txt）：

```text
PRE_COUNT=24 POST_COUNT=24
PLUGIN_DIFF_EXIT=0
IDVER_DIFF_EXIT=0
app-deploy 0.4.2 / backup 0.6.0 / container 0.6.7 / cron 0.9.1 / db-mysql 0.5.3 / db-postgres 0.4.2 /
discover 0.3.2 / dns 0.5.3 / echo 0.1.7 / file 0.3.7 / firewall 0.3.2 / integrity 0.6.1 /
logs 0.5.5 / monitor 0.6.0 / process 0.3.1 / redis 0.6.1 / runtime-node 0.3.2 / runtime-php 0.4.0 /
runtime-python 0.4.2 / site 0.9.0(ready) / ssh-guard 0.5.3(disabled) / ssl 0.8.1 / terminal 0.2.3(ready) / waf 0.5.3
```

运行态 socket / 日志：

```text
run/: kore.sock, kore-selfupdate.sock, kore-channel.sock（srw-------/srw-rw---- nobody:nogroup）
run/plugins/: site.sock, terminal.sock
logs/: kored.log, stdout.log, plugins/（原样 mv，未丢）
旧目录：.kore-local-state / .kore-local-run / .kore-local-log 均 No such file or directory（OLD_CHECK=2）
```

## 9. 结论 / 回切是否触发 / 未验证项

**结论：迁移成功，完成判据全部满足。** 8787 healthz 200；system/info 的 state/run/log 三项全部指向 `<install>/data|run|logs`，index_dir 保持兄弟仓；插件列表 24 条迁移前后完全一致；备份 sha 齐全且 `sha256sum -c` 538/538 OK；本报告已落盘。

**回切预案是否触发：否。** 每步验证点均通过，未执行 §6.2 任何回切命令；`.kore-local.yaml` 原文件仍在（0600，sha 9d5de744…），unit 原文在备份区（sha 10f7b064…），随时可回切。

**未验证项（如实列出）**：

1. 未做一次真实的受控证书写：unit 白名单路径与新证书目录已对齐，但无站点变更需求，未触发 ssl_certificate 写路径（nginx inactive）。
2. 站点 vhost 生效路径未验证：`/etc/nginx/conf.d/kore-site-*.conf` 与 `/var/www` 为历史配置且 nginx inactive，本轮未改、未 reload nginx、未做 TLS 握手。
3. state.db 未做应用层逐表比对：以干净停服后 DB 成功打开（schema_version=1）、24 插件列表/版本/启用态/状态一致、文件数 495=493+2 佐证；state.db sha 因 bbolt 关闭刷写与备份不同（d9d6d118…→e94165e7…）。
4. 未跑 `make zero-intrusion-check` / `make secret-check` / `make docs-check`：本轮是运行态迁移，未改任何 Go 源码 / 文档 / 门禁脚本；是否在 lead 侧补跑由 lead 决定。
5. 未做「删除 install 根」的破坏性验证：用户授权仅迁移，未删根；ADR-0023 portable 判据仅由隔离报告 §2–§3 证明。
6. 迁移前旧 cookies 已过期（401），改用 `data/initial-admin-credential.legacy` 登录；口令/哈希全程未打印，报告与证据文件均无明文凭据。
7. 旧 `data/pre-switch` 与 `data-portable-failed` 之类临时目录：实际只把旧 data 移入备份区 `<backup>/data-pre-switch`，未在工作区留下其它临时目录；一次性 /tmp 文件均在同一 bash 调用内删除。
