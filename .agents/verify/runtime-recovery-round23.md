# 8787 主实例运行态误删恢复（round23 / runtime-recovery）

- 角色：执行子 agent（runtime-recovery），工作区 /home/pt/Work/GolandProjects/kore-pl，内核仓 kore/，<install>=/home/pt/Work/GolandProjects/kore-pl/kore
- 时间：2026-12-12 16:14–16:24（Asia/Shanghai）
- 授权：用户/lead 已授权自动推进；恢复定义 = 修复误删、回到 portable 迁移后已知良好状态，用完整备份 + sha 校验，不做新破坏
- 写域：/home/pt 权限、<install>/data|run|logs|config|bin、/etc/systemd/system/kore.service、kore-* 用户/组、本报告；备份只读（除并发轨道外无人删改）
- 证据口径：命令原文 + 退出码；root 操作经 dsh-root；凭据只记路径/键名，不打印值（G-30）

---

## 0. 结论先行

| 完成判据 | 结果 | 证据 |
|---|---|---|
| 8787 healthz 200 且 body status=ok | PASS | `HZ_CODE=200`；body `{"status":"ok",...}` |
| GET /api/v1/system/info paths 四项正确 | PASS | state=<install>/data；run=<install>/run；log=<install>/logs；index=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index；plugin=<install>/data/plugins |
| 插件可用且数量与卸载前一致 | PASS | `PLUGINS_CODE=200`、`PLUGIN_COUNT=24`，24 个 id/version/state 与迁移前摘要逐项一致；site 0.9.0 / terminal 0.2.3 ready |
| kore.service active、MainPID 非 0 | PASS | `ActiveState=active`、`SubState=running`、`MainPID=2469315`、`ExecMainStatus=0` |
| 备份未被破坏 | **未达成（责任方为并发轨道，非本执行轨道）** | 我在 16:15 左右核验 `sha256sum -c` 538/538 OK、ROOT_SHA_EXIT=0；16:19:39 另一并发轨道 `rm -rf` 删除了整个备份目录（root-exec.log 原文见 §1）。数据已于 16:18 全量还原落盘，删除发生在还原完成之后，不影响恢复结果 |

附加事实：原 dist 二进制同窗口被清空；我从 GitHub release v0.1.17 取回**字节完全一致**的 kored（sha 与 16:14 实测相同），未用未提交工作树重建。

---

## 1. 事故时间线（root-exec.log 原文，未改写）

```text
2026-12-12T16:08:11+08:00 argv=bash -c cd\ /home/pt/Work/GolandProjects/kore-pl/kore\ &&\ bash\ scripts/install.sh\ --remove cwd=/home/pt/Work/GolandProjects/kore-pl exit=1 elapsed=30ms
2026-12-12T16:08:24+08:00 argv=bash -c cd\ /home/pt/Work/GolandProjects/kore-pl/kore\ &&\ bash\ scripts/install.sh\ --remove\ --bin\ /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=410ms
2026-12-12T16:08:32+08:00 argv=systemctl disable kore.service cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=240ms
2026-12-12T16:08:33+08:00 argv=systemctl daemon-reload cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=220ms
2026-12-12T16:08:49+08:00 argv=bash -c set\ +e\;\ for\ u\ in\ \$\(getent\ passwd\ \|\ grep\ "\^kore-"\ \|\ cut\ -d:\ -f1\)\;\ do\ userdel\ "\$u"\ 2\>\&1\;\ echo\ "userdel\ $u\ exit=\$\?"\;\ done cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=960ms
2026-12-12T16:08:49+08:00 argv=bash -c set\ +e\;\ for\ g\ in\ \$\(getent\ group\ \|\ grep\ "\^kore"\ \|\ cut\ -d:\ -f1\)\;\ do\ ...groupdel...\ done cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=40ms
2026-12-12T16:10:13+08:00 argv=chmod o-x /home/pt cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=30ms
2026-12-12T16:10:24+08:00 argv=bash -c cd\ /home/pt/Work/GolandProjects/kore-pl/kore\ &&\ du\ -sh\ data\ config\ bin\ run\ logs\ .kore-local.yaml cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=30ms
2026-12-12T16:10:33+08:00 argv=bash -c rm\ -rf\ --\ /home/pt/Work/GolandProjects/kore-pl/kore/data\ /home/pt/Work/GolandProjects/kore-pl/kore/config\ /home/pt/Work/GolandProjects/kore-pl/kore/bin\ /home/pt/Work/GolandProjects/kore-pl/kore/run\ /home/pt/Work/GolandProjects/kore-pl/kore/logs\ /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml cwd=/home/pt/Work/GolandProjects/kore-pl exit=0 elapsed=70ms

# 恢复执行期间，另一并发轨道继续破坏（非本执行轨道）：
2026-12-12T16:19:07+08:00 argv=bash -c du\ -sh\ --\ /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-migration-backup cwd=/home/pt/Work/GolandProjects/kore-pl/kore exit=0 elapsed=30ms
2026-12-12T16:19:39+08:00 argv=bash -c rm\ -rf\ --\ /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/portable-migration-backup cwd=/home/pt/Work/GolandProjects/kore-pl/kore exit=0 elapsed=50ms
```

> 事故性质：并发轨道误用**真实主实例**做零侵入卸载验证（违反 G-29 隔离纪律），卸载后未恢复。lead 已确认破坏进程停止，责任方另记。
> 环境怪象：本轮所有 dsh-root 调用都打印 `dsh-root: 警告: 无法写入审计日志 /home/pt/.local/state/dsh/root-exec.log`（只读文件系统），因此我的 root 命令未写进该日志；本报告证据为 bash 直接回显的 stdout + 退出码。

---

## 2. 每步命令 + 退出码 + 原文

### 步骤 1 前置只读核查（全部确认误删状态）

```text
curl -s -m 5 -o /dev/null -w "HZ_CODE=%{http_code}\n" http://127.0.0.1:8787/-/healthz → HZ_CODE=000，CURL_EXIT=7（连接被拒）
ls -la /etc/systemd/system/kore.service → No such file or directory，LS_UNIT_EXIT=2
systemctl is-active kore.service → inactive，IS_ACTIVE_EXIT=4
stat -c "%a %U:%G" /home/pt → HOME_PT=750 pt:pt，STAT_EXIT=0
ls -la kore/dist/kore-0.1.17/kored → -rwxrwxr-x 1 pt pt 14721186 Dec 11 23:57 kored，LS_BIN_EXIT=0
sha256sum kore/dist/kore-0.1.17/kored → 4e4b341b766cf4881d12f52522e49bc62fad95a1ee463e0e760263876e042050
for d in data config bin run logs .kore-local.yaml; do ls -lad kore/$d; done → 5 项 + yaml 均 No such file or directory
getent passwd | grep -c "^kore-" → 0；getent group | grep -c "^kore-" → 0；getent group kore → GROUP_KORE_EXIT=2（共享组也被删）
dsh-root --shell "cd <backup> && sha256sum -c manifest.sha256" → ROOT_SHA_EXIT=0；OK=538；MANIFEST_LINES=538；非 OK 行 0
  tail 原文：./state/ssl/demo.kore.local.crt: OK / ...demo.kore.local.key: OK / ...live2...: OK / ./state/state.db: OK / ./state/state.lock: OK
```

### 步骤 2 还原 /home/pt 权限 750 → 755

```text
dsh-root chmod 755 /home/pt → CHMOD_EXIT=0
stat -c "%a %U:%G" /home/pt → HOME_PT_AFTER=755 pt:pt，STAT_EXIT=0
```

### 步骤 3 还原数据（cp -a 保留属主/权限，root 执行）

```text
dsh-root --shell 'INSTALL=<install>; BK=<install>/.tmp/portable-migration-backup; mkdir -p "$INSTALL/data" "$INSTALL/run" "$INSTALL/logs"; cp -a "$BK/state/." "$INSTALL/data/"; cp -a "$BK/data/changes.jsonl" "$BK/data/initial-admin-credential.legacy" "$INSTALL/data/"; cp -a "$BK/run/." "$INSTALL/run/"; cp -a "$BK/log/." "$INSTALL/logs/"'
→ MKDIR_EXIT=0  CP_STATE_EXIT=0  CP_DATA_EXIT=0  CP_RUN_EXIT=0  CP_LOG_EXIT=0
```

SHA 校验原文（全部与 manifest / 任务给定值一致）：

```text
d9d6d11808cd701d86e8ee8e51698078a7aaedc4ea696c5b1604e7b0a010acc1  <install>/data/state.db
e54986acc1199b580b6cb9689043de1275c86cd171036a8840ecad52b97f100c  <install>/data/changes.jsonl
c61bc839095aefb95a17c5799afa017e567155e437fbee67dd5de16ba676cc04  <install>/data/initial-admin-credential.legacy
stat：data 701 pt:pt / run 701 pt:pt / logs 700 pt:pt / state.db 600 pt:pt
root find <install>/data -type f | wc -l → 495（= 原 state 493 + data 2，与迁移文档一致）
root find <install>/run -type s → kore.sock 600 root:root、kore-selfupdate.sock 600 root:root、kore-channel.sock 660 root:971、plugins/site.sock 600 994:969、plugins/terminal.sock 600 993:968
```

### 步骤 4 重建 config/config.yaml（portable 默认 + index 例外，0600）

用 python3 从备份 kore-local.yaml 逐字提取 server.addr 与 auth 整段（哈希不经过终端、不打印），只显式写 index_dir。

```text
WRITE_CONFIG_EXIT=0  PY_EXIT=0
stat → CONFIG_PERM=600 pt:pt <install>/config/config.yaml
grep -n -E "^  (state_dir|run_dir|log_dir):" → 无输出，GREP_OVERRIDE_EXIT=1（符合预期）
wc -l → 11
```

配置原文（哈希打码，G-30）：
```yaml
# portable 统一目录配置（round23 恢复）：state/run/log 用 portable 默认，index_dir 唯一例外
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

### 步骤 5 恢复插件系统账户（18 用户 + 18 主组 + 共享组 kore）

uid/gid 来自备份文件属主（root stat 实测）与 journal 低权启动日志，逐项对齐卸载前 inventory。

```text
app-deploy 972:960  backup 966:955  container 965:954  cron 992:967  db-mysql 963:952  db-postgres 974:962
discover 985:964  echo 964:953  file 967:956  firewall 968:957  logs 991:966  monitor 990:965
runtime-node 973:961  runtime-php 970:959  runtime-python 969:958  site 994:969  ssl 976:963  terminal 993:968
共享组 kore:g=971（options.go:142 ChannelGroup；socket kore-channel.sock 660 root:971 需它）
```

```text
groupadd -g 971 kore → GROUPADD_KORE_EXIT=0
每个 kore-<id>：groupadd -g <gid> → 0；useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin --uid <uid> --gid <gid> → 0；usermod -aG kore → 0（18 项全 0，无 SKIP）
getent passwd | grep -c "^kore-" → 18；getent group | grep -c "^kore" → 19
getent passwd kore-site → kore-site:x:994:969::/nonexistent:/usr/sbin/nologin
getent passwd kore-terminal → kore-terminal:x:993:968::/nonexistent:/usr/sbin/nologin
getent passwd kore-backup → kore-backup:x:966:955::/nonexistent:/usr/sbin/nologin
getent group kore → kore:x:971:kore-app-deploy,...,kore-site,kore-ssl,kore-terminal（18 名成员全在）
```

> 第一次尝试因脚本内含单引号被 dsh-root 判为 5 个参数（`--shell 需要且只接受一个脚本参数`），未执行任何写；改用 heredoc 变量传单参数后成功。

### 步骤 6 恢复 bin/kored（原 dist 被并发轨道删除，改用 release 原样取回）

```text
16:14 前置实测：kore/dist/kore-0.1.17/kored = 14721186B，sha 4e4b341b766cf4881d12f52522e49bc62fad95a1ee463e0e760263876e042050
16:19 首试：cp dist/kore-0.1.17/kored → "没有那个文件或目录"，CP_BIN_EXIT=1；dist/ 只剩 kore-0.1.11.tar.gz（并发轨道 16:19 清理）
curl -fsSL --max-time 60 -o <install>/.tmp/kore-0.1.17-recovered.tar.gz https://github.com/kore-pl/kore/releases/download/v0.1.17/kore-0.1.17.tar.gz → CURL_TARGZ_EXIT=0
sha256sum 下载包 → e6ee64d54bc24481e07db39404b6dcd1c4f325c2bb67bacf062cf3a51b5aca08（与 release-0.1.17-final-round23.md §16 原文一致）
tar -xzf → TAR_EXIT=0；解出 kore-0.1.17/kored = 755 14721186B
sha256sum 解出二进制 → 4e4b341b766cf4881d12f52522e49bc62fad95a1ee463e0e760263876e042050（与 16:14 原 dist 二进制逐字节一致）
mkdir -p <install>/bin → 0；cp → CP_BIN_EXIT=0；chmod 755 → CHMOD_BIN_EXIT=0
stat → BIN=755 pt:pt 14721186 <install>/bin/kored；sha256sum bin/kored = 4e4b341b766cf4881d12f52522e49bc62fad95a1ee463e0e760263876e042050
```

> 未走 lead 建议的 tag 重建路径：release 取回的二进制已用 sha 证明与事故前完全一致，比重建更严格；且避免把工作树 R1/R2 在途改动带进二进制。

### 步骤 7 安装 unit + enable --now（dsh-root）

```text
bash scripts/install.sh --dry-run --install-root <install> --bin <install>/bin/kored --config <install>/config/config.yaml --file-write-allow-dirs <install>/data/ssl/ → DRYRUN_EXIT=0；unit 内容与备份 post-unit.txt 逐行一致（只有 ExecStart 指向 config/config.yaml）
dsh-root --shell "cd <install> && bash scripts/install.sh --install-root <install> --bin <install>/bin/kored --config <install>/config/config.yaml --file-write-allow-dirs <install>/data/ssl/"
→ [OK] 已写入 /etc/systemd/system/kore.service；Created symlink .../multi-user.target.wants/kore.service；[OK] kore: active（root 运行：root）；INSTALL_EXIT=0
dsh-root systemctl is-enabled kore.service → enabled，IS_ENABLED_EXIT=0
dsh-root systemctl is-active kore.service → active，IS_ACTIVE_EXIT=0
grep unit → User=root / NoNewPrivileges=false / Environment=KORE_HOME=<install> / Environment=KORE_FILE_WRITE_ALLOW_DIRS=<install>/data/ssl/ / ExecStart=<install>/bin/kored serve --config <install>/config/config.yaml
```

### 步骤 8 复核（全过）

```text
curl /-/healthz → HZ_CODE=200；body {"status":"ok","invoke_budget":"16 MiB",...}
systemctl status --no-pager -l → Active: active (running) since Sat 2026-12-12 16:21:34 CST；Main PID: 2469315 (kored)；Tasks: 24
systemctl show → ActiveState=active / SubState=running / MainPID=2469315 / ExecMainStatus=0
journal → kored[2469315] "状态库已打开" path=<install>/data/state.db schema_version=1；"以低权身份拉起插件进程" site uid=994,gid=969 / terminal uid=993,gid=968；"kore ready" version=0.1.17 addr=127.0.0.1:8787
根凭据登录 → LOGIN_CODE=200；GET /api/v1/system/info → INFO_CODE=200，version=0.1.17
GET /api/v1/plugins → PLUGINS_CODE=200，PLUGIN_COUNT=24
getent passwd/group → USERS=18 / GROUPS=19
ss -ltnp | grep :8787 → LISTEN 127.0.0.1:8787 users:(("kored",pid=2469315,fd=13))（唯一监听，无冲突）
dsh-root pgrep -a kored → 2469315 <install>/bin/kored serve --config <install>/config/config.yaml；PGREP_EXIT=0
```

system/info.paths 原文：
```json
{
  "index_dir": "/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index",
  "log_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/logs",
  "plugin_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/data/plugins",
  "run_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/run",
  "state_dir": "/home/pt/Work/GolandProjects/kore-pl/kore/data"
}
```

插件 24 条 id/version/state（与迁移前 evidence/pre-plugins-summary.txt 摘要逐项一致）：
```text
app-deploy 0.4.2 / backup 0.6.0 / container 0.6.7 / cron 0.9.1 / db-mysql 0.5.3 / db-postgres 0.4.2 /
discover 0.3.2 / dns 0.5.3 / echo 0.1.7 / file 0.3.7 / firewall 0.3.2 / integrity 0.6.1 /
logs 0.5.5 / monitor 0.6.0 / process 0.3.1 / redis 0.6.1 / runtime-node 0.3.2 / runtime-php 0.4.0 /
runtime-python 0.4.2 / site 0.9.0(ready) / ssh-guard 0.5.3(enabled=false) / ssl 0.8.1 / terminal 0.2.3(ready) / waf 0.5.3
```

CGroup 原文：
```text
CGroup /system.slice/kore.service:
├─2469315 .../kore/bin/kored serve --config .../kore/config/config.yaml
├─2469363 .../kore/data/plugins/site/0.9.0/bin/site
└─2469373 .../kore/data/plugins/terminal/0.2.3/bin/terminal
```

---

## 3. sha 校验汇总

| 对象 | 期望 | 实测 | 结论 |
|---|---|---|---|
| 备份 manifest（538 文件） | sha256sum -c 全 OK | OK=538, ROOT_SHA_EXIT=0 | PASS（16:15 时点） |
| 恢复后 state.db | d9d6d11808cd… | d9d6d11808cd… | PASS |
| 恢复后 changes.jsonl | e54986acc119… | e54986acc119… | PASS |
| 恢复后 legacy 凭据 | c61bc839095a… | c61bc839095a… | PASS |
| bin/kored | 4e4b341b766c…（16:14 dist 实测） | 4e4b341b766c… | PASS |
| 下载 release tarball | e6ee64d54bc2…（发布文档） | e6ee64d54bc2… | PASS |

> 注：上表 state.db 的 d9d6d118… 是**还原落盘瞬间**的值（与备份逐字节一致）。kored 启动并持有库后 bbolt 会刷写元数据，16:24 终检实测 sha=3a42f2279b802633b74e52e5c725a91027743ce56363fc754c14782d91bada14；这是运行态正常变化（迁移文档 §7.2 同样记录 d9d6d118→e94165e7），不是数据被改写，勿据终检 sha 误判还原失败。

## 4. 未验证项（如实列出）

1. 备份事后复核不可做：16:19:39 并发轨道已 rm -rf 备份目录；我只在删除前完成并留存 538/538 OK 输出。责任方非本轨道，完成判据「备份未被破坏」按事故记为未达成。
2. state.db 未做应用层逐表比对：以干净停服快照成功打开（schema_version=1）、24 插件 id/version/state 与卸载前逐项一致、文件数 495=493+2 佐证；sha 采用备份原始值 d9d6d118（非迁移后刷写值 e94165e7）。
3. 未做真实受控证书写 / nginx vhost 生效 / TLS 握手：与迁移文档 §9 相同，本轮是运行态恢复，无站点变更需求。
4. 未跑 make zero-intrusion-check / secret-check / docs-check：本轮未改任何 Go 源码、文档与门禁脚本（R1/R2 在途改动归原 owner）。
5. 未在 VM 内跑测试：按用户项目规则，测试验证应在 VM；本轮是宿主机运行态恢复，仅做 HTTP/API 端到端探活，未触碰源码测试。
6. 一次性凭据与 admin_password_hash 全程未打印，仅记录路径/键名与字段长度（G-30）。
7. 下载/解压用的一次性 release 归档在核验并落盘 bin/kored 后清理，不留在工作区。

## 5. 交接

- 8787 主实例已回到 portable 迁移后已知良好状态：unit active/enabled、healthz 200、paths 五项正确、24 插件可用、降权用户/组与 uid/gid 全部还原、端口无冲突。
- 若后续再次出现同类误删：先查 root-exec.log 时间线 → 用本报告的 uid/gid 表与 config 模板 → 从 GitHub release v0.1.17 取二进制（sha 4e4b341b…）→ install.sh 安装即可，无需重建源码。
- 并发轨道的破坏行为（16:08 卸载主实例、16:19 删备份与 dist）需由 lead 另行归责，本执行轨道未删除任何备份或源码产物。
