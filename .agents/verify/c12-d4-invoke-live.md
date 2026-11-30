---
title: "D4 真机复验：ssh-guard 0.5.3 回滚 target_prefix 规范化后经插件通道 invoke rollback-hardening 恢复 200"
date: 2026-11-30
owner: d4-fix
gate: G-07 / G-09 / G-29 / G-30
status: PASS（invoke 端点 200，D4 独立缺陷已解除；隔离容器证据，不外推宿主）
---

# D4 真机复验（task-457）

## 0. 结论先行（诚实边界）

- **D4 已修且真机证实**：ssh-guard 0.5.3 把回滚 `target_prefix` 改为
  `filepath.Clean(dropInDir())`（无尾斜杠），经插件通道
  `POST /api/v1/invoke/ssh-guard/ssh-guard.rollback-hardening` 调用返回 **STATUS=200**
  （`rolled_back=true`、`operation=ledger-rollback-execute/file.remove`），
  不再返回 0.5.2 的 `400 E_INVALID`。上一轮 `c12-ledger-live-r79.md` 记为 BLOCKED 的
  「invoke 端点」这一具体路径本轮转 PASS。
- **全链判据逐项通过**：drop-in 消失、主配置 sha/mode 逐字节不变、`sshd -t` exit 0、
  `passwordauthentication` 从 `no` 恢复 `yes`、reload 后密码登录恢复、密钥登录正常、
  旧密钥会话不中断、账本追加 apply+rollback 两条、零硬链接。
- **修法边界**：只改插件侧传参，内核 `validatePurgePath` 的 `filepath.Clean(path)==path`
  fail-closed 语义未动；`dropInDir()`（文件拼接用，仍带尾斜杠）未改。账本 `HasPrefix`
  收口范围不变。
- **诚实边界**：隔离容器真 sshd 非宿主生产，结论不外推宿主；`sshd -t` 仅语法预检、
  不是安全验证器（ADR-0052 §3.3），不写「安全达标」；不作超越竞品断言；D4 修复成功
  ≠ 整体 D2 已发版（发版另卡）；本轮只 commit 不 push/tag/Release。口令/令牌一律
  `***` / `$VAR` 占位，不入库。

## 1. ①修复内容（代码 + 单测，命令 + 退出码）

根因（读源码，非猜测）：`kore-plugin-ssh-guard/hardening.go` 曾传
`TargetPrefix: dropInDir()`，`dropInDir()` 返回 `/etc/ssh/sshd_config.d/`（带尾斜杠），
内核 `kore/pkg/pluginapi/rootaction.go` 的 `ValidatePurgePath` 要求
`filepath.Clean(path)==path`，尾斜杠被 Clean 去掉后 `cleaned != path` → 400 E_INVALID。

修法（commit `e809284`）：

- `hardening.go:165` `TargetPrefix: filepath.Clean(dropInDir())`；
  `dropInDir()` 本体未改（`:116`/`:192` 拼文件路径仍依赖尾斜杠）。
- `hardening_test.go`：新增 D4 断言——`target_prefix` 无尾斜杠、`filepath.Clean` 自等、
  等于 `filepath.Clean(dropInDir())`、仍是 drop-in 文件的前缀（`HasPrefix` 收口不变）；
  fake ledgerFunc 与 UDS 假内核两处都断言收到规范化值；保留 D2 全部既有断言
  （action_id / op / confirm / target_prefix 四项）。
- `info.json` / `manifest.json` 版本 0.5.2 → 0.5.3，`CHANGELOG.md` 记条目。

门禁（命令 + 退出码，见实现者证据）：

```bash
cd kore-plugin-ssh-guard && make check      # exit 0（gofmt → vet → test）
cd kore-plugin-ssh-guard && make build      # exit 0
cd kore-plugin-ssh-guard && make dist       # exit 0 → dist/ssh-guard-0.5.3.tar.gz
cd ../kore && KORE_INDEX_SKIP_SIG=1 make check   # exit 0（plugins 侧索引/schema 通过）
```

dist sha（宿主与容器内逐字节一致）：

```
068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4  kore-plugin-ssh-guard/dist/ssh-guard-0.5.3.tar.gz
```

索引同步（commit `b4741b3`）：`kore-plugins/index/plugins.json` 收录 0.5.3（sha 与 dist
一致）、`versions.lock.json` 追加、`presets/*` pin 同步、`market/plugins.js` 重生成，
`scripts/sign-index.sh` 重签。历史版本 0.5.2 条目保留（只追加不删历史，符合索引仓约定），
0.5.3 为新增独立版本条目、不替换旧 sha。kore 仓源码 / VERSION 未动（保持 0.1.13）。

## 2. ②前置基线（命令 + 退出码 + 关键输出）

```bash
docker version --format '{{.Server.Version}}'      # exit 0 → 29.7.2
docker image inspect jrei/systemd-ubuntu:24.04     # exit 0 → Id=sha256:9018448b37c6…
for p in 18942 18943 18944 18945; do ss -ltn | grep -q ":$p " && echo BUSY || echo FREE; done
                                                    # exit 0 → 四个端口全 FREE（避开 18940-18943/8787）
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz   # exit 0 → 200
```

宿主写前基线 sha（清理后逐项复核，见 §6）：

| 资产 | sha256 | mode / owner / size |
| --- | --- | --- |
| `/etc/ssh/sshd_config` | `f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999` | 0644 nobody:nogroup 4307 |
| `kore/.kore-local.yaml` | `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e` | 0600 pt:pt 1734 |
| `kore/bin/kored` | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9c9f4767a860a79e4e4ea9c` | 0755 13496482 |

容器启动（复用 task-456 隔离路径，新名 `kore-d4-invoke`、ssh 端口 18944:22）：

```bash
docker run -d --privileged --name kore-d4-invoke --hostname kore-d4-invoke \
  --cgroupns=host --tmpfs /run --tmpfs /run/lock \
  -v /sys/fs/cgroup:/sys/fs/cgroup:rw -p 18944:22 \
  jrei/systemd-ubuntu:24.04 /lib/systemd/systemd
# exit 0 → c693fafc1c53…
```

- `systemctl is-system-running` → `running`，PID1=systemd（exit 0）。
- `apt-get update`（exit 0）+ `apt-get -s install openssh-server sshpass` 只列 Inst、无 Remv/错误 →
  真装 exit 0（openssh `1:9.6p1-3ubuntu13.20`）。
- sshd：`mkdir -p /run/sshd` + `systemctl enable ssh.service` + `systemctl start sshd.service`
  → is-active=active。主配置含 `Include /etc/ssh/sshd_config.d/*.conf`；容器内主配置写前基线
  sha=`64325541513d33ea1d2ccd19c77750d458e67e7967fd2e7ef81d92f0aa2ffe21`、0644 root:root、
  size=3517；`sshd -t` exit 0，`passwordauthentication yes`。

## 3. ③注入隔离二进制 + 插件包（不碰宿主运行态）

- **kore 0.1.13 二进制**：取自 `kore/dist/kore-0.1.13.tar.gz`（checksums.txt 校验 OK），
  sha=`751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8`，
  `kored version` → `kored 0.1.13 / 协议 kore.plugin.v1`；`docker cp` 入容器
  `/usr/local/bin/kored-build`（0755）。未覆盖宿主 `bin/kored`。
- **ssh-guard 0.5.3 包**：`docker cp` 入容器 `/root/ssh-guard-0.5.3.tar.gz`，sha 宿主/容器
  一致 = `068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4`。
- **admin 口令哈希注入**（G-30）：`secrets.token_urlsafe(24)` 明文只写容器
  `/root/d4-secret`（0600），pbkdf2-sha256$600000 哈希经
  `kored-build admin-password --hash '$HASH' --config /etc/kore-d4.yaml` 写入（exit 0）；
  `--hash` 重置的 `must_change_password` 已 sed 回 false。明文不进 argv / 日志 / 本报告。
- 隔离配置 `/etc/kore-d4.yaml`（0600）：`profile: portable`（合法值 portable/fhs）、
  addr=127.0.0.1:18945、state=/var/lib/kore-d4/state、run/log/index/plugin 全独立、
  `auth.initialized=true`、`plugins.allow_unsigned=true`；`/var/lib/kore-d4` 与 `/state`
  chmod 0755（降权插件用户 fork/exec 穿越所需）。
- `kored-build install --package … --config … --state-dir …` → exit 0
  「installed ssh-guard 0.5.3」；`POST /api/v1/plugins/ssh-guard/enable` → 200
  `enabled=true version=0.5.3 granted_capabilities=["system:admin"]`。
- `kored-build serve --config … --state-dir …` → 日志 `kore ready version=0.1.13`，
  channel sock 存在；healthz 200（容器内 python 验，容器无 curl）。

管理员会话 helper `/root/d4-api.py`（0600，python urllib cookiejar 自动带
`kore_session`/`kore_csrf` 双提交头 `X-Kore-CSRF`；登录 body 从 0600 文件读口令，报告内 `***`），
随容器删除、不落工作区。

测试用户 `d4test` + ed25519 密钥 `/root/d4keys/id_ed25519`（0600）；密码经 0600 文件
`chpasswd` 注入。写前密钥登录 rc=0、密码登录 rc=0。

## 4. ④apply-hardening（全链 PASS）

confirm 令牌链路（读源码确定的确切端点，未猜）：`kore/internal/core/httpapi/handlers.go:89`
`GET /api/v1/plugins/{id}/root-action/{action_id}/confirm-token`；
`handlers_rootaction.go:118-156 handleConfirmToken` 禁插件 bearer 自签、需 system:admin、
5 分钟一次性；apply action_id=`sshd-dropin-write`，rollback action_id=
`ledger-rollback-execute`（`kore/web/sshguard.js:1069/1091`）；invoke 前缀
`/api/v1/invoke/ssh-guard/ssh-guard.`（`:100`）。

```bash
docker exec <c> python3 /root/d4-api.py apply
# CONFIRM_APPLY STATUS=200
# APPLY_INVOKE STATUS=200
#   {"applied":true,"file":"/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf",
#    "action":"sshd-dropin-write","size":476,"reload_hint":"应用只写入配置片段不重载…"}
```

| 判据 | 命令 | 结果 / 退出码 |
| --- | --- | --- |
| drop-in 合规落盘 | `stat`/`sha256sum` | exists，0644 root:root size=476，sha=`7e8672d212a5f805ee1e8fb95f3ab6dd87c5848c0002090a9c362af7c9b172b5`，内容仅注释 + `PasswordAuthentication no` |
| 语法预检 | `sshd -t` | exit 0（**仅语法预检，非安全验证器**） |
| 生效值 | `sshd -T \| grep ^passwordauthentication` | `passwordauthentication no` |
| 主配置未变 | `sha256sum /etc/ssh/sshd_config` | `64325541…e21`，0644 root:root（与写前一致） |
| 账本新增 apply | `wc -l <state/changes.jsonl` | 1 行 |
| 旧密钥会话就绪 | 持久 `ssh … heartbeat` | PID 1332/1345，heartbeat-1… 持续 |

reload 后（apply≠reload 边界）：新会话密码登录 `Permission denied (publickey).` rc=255；
密钥登录 rc=0；证实「应用只写片段、reload 才生效」。

## 5. ⑤rollback-hardening 经插件通道 invoke（D4 核心判据，PASS）

**鉴权负例（令牌不可插件自签）：** `python3 /root/d4-api.py noauth` →
`NOAUTH_CONFIRM STATUS=401 {"code":"E_UNAUTHORIZED","message":"未授权"}`。

**插件通道 invoke 端点（本轮核心判据）：**

```bash
docker exec <c> python3 /root/d4-api.py rollback
# 管理员会话 GET confirm-token(ledger-rollback-execute) → 令牌内存流转（TOKEN=***）
# CONFIRM_ROLLBACK STATUS=200
# ROLLBACK_INVOKE STATUS=200
#   {"rolled_back":true,"file":"/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf",
#    "operation":"ledger-rollback-execute/file.remove","ledger_purge_op":"file.remove",
#    "hint":"回滚已完成。…下次 sshd 重载/重启才读回旧配置。"}
```

**与 0.5.2 对比（evidence）**：上一轮同端点返回
`400 E_INVALID … target_prefix 非法: /etc/ssh/sshd_config.d/`；本轮 0.5.3 同端点返回
**200**，D4 修法得到真机证实。

回滚前后与行为验证：

| 判据 | 命令 | 结果 / 退出码 |
| --- | --- | --- |
| drop-in 删除 | `[ ! -f …dropin.conf ]` | DROPIN_GONE=YES |
| 主配置逐字节一致 | `sha256sum`/`stat` | `64325541…e21`，0644 root:root（与写前一致） |
| 语法预检 | `sshd -t` | exit 0（仅语法预检） |
| 生效值恢复 | `sshd -T \| grep ^passwordauthentication` | `passwordauthentication yes`（回滚后无需 reload 即读回，因 drop-in 删除后当前生效值恢复） |
| reload + 密码恢复 | `systemctl reload sshd` + 密码登录 | reload exit 0；`PASSWORD_LOGIN_RESTORED` rc=0 |
| 密钥登录 | 密钥会话 | `KEY_LOGIN_OK` rc=0 |
| 旧会话不中断 | `ps` 命中 heartbeat 进程 + 两次取样 | PID 1332/1345 存活；heartbeat-14→17 持续推进 |
| 零硬链接 | `find <state> -samefile changes.jsonl \| wc -l` | 1（无新增硬链接） |

## 6. ⑥账本自洽（PASS）

```bash
L=/var/lib/kore-d4/state/changes.jsonl
wc -l < "$L"        # 2（apply + rollback 两条）
stat -c '%i %a %U:%G %s' "$L"   # 11798223 600 root:root 970（inode 未变，追加写）
[ -f /var/lib/kore-d4/state/plugins/ssh-guard/changes.jsonl ] && echo YES || echo NO
                    # NO（plugindir 账本全程不存在）
find /var/lib/kore-d4 -samefile "$L" | wc -l   # 1（无硬链接）
```

账本回读（无明文凭据，逐字复制）：

```json
{"ts":"2026-11-30T05:53:34Z","summary":"经受控写把 ssh-guard 加固片段写入 sshd_config.d drop-in（文件名 kore-ssh-guard-*.conf、root:root 0644；内容由 sshd.dropin.v1 allowlist 校验，备份/审计/账本 purge_op 由内核运行时生成）。应用不等于重载：下次 sshd 重载/重启才生效","plugin":"ssh-guard","action":"sshd-dropin-write","target":"/etc/ssh/sshd_config.d/","reversible":true,"purge_op":{"kind":"file.remove","args":["/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf"]}}
{"ts":"2026-11-30T05:54:09Z","summary":"回滚：经受控写把 ssh-guard 加固片段写入 sshd_config.d drop-in（文件名 kore-ssh-guard-*.conf、root:root 0644；内容由 sshd.dropin.v1 allowlist 校验，备份/审计/账本 purge_op 由内核运行时生成）。应用不等于重载：下次 sshd 重载/重启才生效","plugin":"ssh-guard","action":"ledger-rollback-execute","target":"/etc/ssh/sshd_config.d/","reversible":false}
```

- 追加两条：`sshd-dropin-write`（apply）+ `ledger-rollback-execute`（rollback，内核通用账本
  动作，purge_op 在 apply 条目内为 `file.remove`，内核据此删除 drop-in）。
- `<plugindir>/changes.jsonl` 全程不存在也照样回滚成功——D2 硬链接 workaround 仍不需要。

## 7. ⑦清理回读（PASS）

```bash
# 容器内停心跳/kored → 删容器
docker rm -f kore-d4-invoke   # exit 0 → kore-d4-invoke
docker ps -a --filter name=d4-invoke --format '{{.Names}}'   # 空 → CONTAINER_GONE=YES
for p in 18944 18945; do ss -ltn | grep -q ":$p " && echo BUSY || echo FREE; done  # 全 FREE
```

宿主基线复核（与 §2 写前基线逐项一致）：

| 资产 | 清理后 sha | 与基线 |
| --- | --- | --- |
| `/etc/ssh/sshd_config` | `f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999` | 一致 |
| `kore/.kore-local.yaml` | `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e` | 一致 |
| `kore/bin/kored` | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c` | 一致 |

- 宿主 8787 `healthz` → 200；宿主 sshd is-active=active；未碰 8787 / `.kore-local-*` /
  宿主 `/etc/ssh` / 运行 `bin/kored`。
- 一次性脚本全部在容器内（`/root/d4-api.py`、`/root/d4-secret`、`/root/d4keys`），随容器删除；
  工作区临时目录 `kore/.tmp-d4-iso`（dist 解包）已删除，未留痕。
- `make secret-check`（G-30，扫描本报告）：0 FAIL（口令/令牌一律 `***` / `$VAR` 占位）。
- 他人 dirty（`kore-plugin-ssh-guard/zeroparam_test.go`、`kore-plugins/.tmp-validate-out.txt`、
  `kore-plugins/dist/`）原样未碰；未改旧报告 `c12-ledger-live-r79.md`；未 push/tag/Release。
- 纯 Go 后端修复，不改 web，不触发 G-28。

## 8. 提交 / 变更集（G-07 / G-12 / G-15，只 commit 不 push）

- `kore-plugin-ssh-guard` commit `e809284`：
  `[agent:d4-fix] fix(hardening): D4 回滚 target_prefix 规范化，发布 0.5.3`
  （CHANGELOG.md / hardening.go / hardening_test.go / info.json / manifest.json）。
- `kore-plugins` commit `b4741b3`：
  `[agent:d4-fix] chore(index): 收录 ssh-guard 0.5.3 并重签索引`
  （index/plugins.json / versions.lock.json / presets / market / index sig）。
- `kore` 仓：本轮新增本报告 `kore/.agents/verify/c12-d4-invoke-live.md`（单独 commit）。
- kore 源码 / VERSION 不动（保持 0.1.13）。

## 9. 交接 / 后续

- **D4 结论**：插件侧 `filepath.Clean(dropInDir())` 修复得到隔离容器真机证实，经插件通道
  `invoke rollback-hardening` 返回 200，零硬链接下 apply→rollback 全链通过。
- **verifier 另派（G-09）**：implementer ≠ verifier，独立复跑门禁与真机端点。
- **发版另卡**：D4 修复成功 ≠ 整体 D2 已发版。
