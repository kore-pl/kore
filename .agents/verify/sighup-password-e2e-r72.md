# v0.1.11 SIGHUP 口令热更端到端实证（Round 72 / task-410）

- 结论：**PASS — 声明-实测对齐**。当前 `bin/kored`（0.1.11）在隔离实例中实测：`admin-password --set --stdin` 写新哈希 → `kill -HUP` → 进程不重启（PID 不变、healthz 200）→ 新口令 P2 登录 200、旧口令 P1 登录 401、旧会话 S1 cookie 访问鉴权端点 401。
- 口径：一手实证（执行者 `sighup-e2e`，非复用旧版本证据）；口令一律 P1/P2 代号，无明文入库（G-30）。
- 未改生产代码 / ADR / 配置模板；未碰 8787、`.kore-local-*`、宿主 `data/`；一次性 harness、临时目录、凭据文件、cookie jar 已删净。

## 0. 背景与承诺原文

- 承诺：`cmd/kored/admin_password.go:122` —— 「提示：哈希写入后向运行中的 kored 发送 SIGHUP 即生效（自动同步新哈希与 must_change 并吊销旧会话，无需重启）；忘记口令可再执行 `kored admin-password --set` 重置。」
- 缺口：`.agents/verify/doc-consistency-audit.md:135`（11-23）把「改 admin_password_hash → 不重启登录」列为未确认项；`.agents/verify/admin-credential-fix.md`（11-25）为真机旧版本 SIGHUP（SET→HUP→login 200），非当前 0.1.11；本轮 v0.1.11 验收只验了凭据文件重置后删除。
- 代码链路（阅读确认，未改）：`cmd/kored/serve_signals.go:17,27,34-51`（SIGHUP → cfg.reload → applyAuthCredential → ApplyCredentialSnapshot + RevokeAll）；`internal/core/auth/session.go:255`（ApplyCredentialSnapshot）、`:671`（RevokeAll）；`internal/core/config/reload.go:79-86`（auth 热更白名单 mergeAuth）。

## 1. 隔离环境与前置检查（G-29）

```
REPO=/home/pt/Work/GolandProjects/kore-pl/kore
ISO=/home/pt/Work/GolandProjects/kore-pl/.tmp-sighup-r72   # 全部资产落此处，trap 'rm -rf "$ISO"' EXIT
PORT=<随机高位端口>  # 实测 59457，非 8787；python socket.bind(127.0.0.1,0) 取空闲端口
ISO/{state,run,log,index}/  # 独立 state/run/log；index 拷贝自 ../kore-plugins/index/plugins.json(.sig)
```

隔离配置（`$ISO/config.yaml`，chmod 600，口令字段留空由首启生成）：

```
version: 1
profile: portable
server:
  addr: 127.0.0.1:$PORT
  socket: $ISO/run/kore.sock
auth:
  session_ttl: 12h
  cookie_secure: "false"     # 必须为字符串，YAML bool 会被 decodeAuth 拒绝（见 §5 记录）
paths:
  state_dir: $ISO/state
  run_dir: $ISO/run
  log_dir: $ISO/log
  index_dir: $ISO/index
```

- `env KORE_HOME="$ISO"` 同时用于 `serve` 与 `admin-password`：避免 `cmd/kored/admin_password.go:373-385` 的 legacy 凭据路径回落到宿主 `<InstallRoot()>/data/initial-admin-credential`。
- 前置：`bin/kored version` → `kored 0.1.11 / 协议 kore.plugin.v1`（exit 0）；`INITIAL_HASH_LINES=0`（首启前配置无哈希）；`/var/lib/kore/state.db` 不存在（无 legacy state 干扰）。
- **本轮未改动主实例运行态配置**：未读写 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`，未访问 8787，宿主 `data/` 未触碰。

## 2. 阶段一：首启生成 P1 + healthz + 登录拿 S1

命令（摘要，口令经 0600 凭据文件读取，不进 argv / 日志）：

```
cd "$REPO"
env KORE_HOME="$ISO" bin/kored serve --config "$ISO/config.yaml" >"$ISO/serve.log" 2>&1 &
PID=$!
curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/-/healthz"
CRED="$ISO/state/initial-admin-credential"
P1=$(grep -a '^password: ' "$CRED" | sed 's/^password: //' | tr -d '\r\n')
USR=$(grep -a '^username: ' "$CRED" | sed 's/^username: //' | tr -d '\r\n')
curl -s -c "$ISO/jar1" -o login1.json -w '%{http_code}' \
  -X POST "http://127.0.0.1:$PORT/api/v1/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$USR\",\"password\":\"$P1\"}"
```

结果（最终干净一轮，PORT=59457）：

```
PID_FIRST=18
HEALTH_FIRST=200
CRED_EXISTS=YES CRED_MODE=600
P1_READ=YES USERNAME=admin P1_LEN=24 P1_IN_SERVE_LOG=0
A0_P1_LOGIN_HTTP=200 S1_COOKIE=1
S1_SYSINFO_PRE=200 S1_AUDIT_PRE=200 NOAUTH_AUDIT_BASELINE=401
CONFIG_HASH_AT_BOOT=YES
```

- `S1_AUDIT_PRE=200`：带 S1 cookie 访问 `GET /api/v1/audit?since=<RFC3339>` 成功（since 为该端点必填参数，`internal/core/httpapi/handlers_audit.go:110-113`）；`NOAUTH_AUDIT_BASELINE=401` 确认该端点确实需鉴权，③ 的 401 不是「端点本身公开/参数错误」造成的假阳性。

## 3. 阶段二：不重启，CLI 经 stdin 重置为 P2

```
P2=$(python3 -c 'import secrets;print(secrets.token_hex(12))')
printf '%s\n' "$P2" | env KORE_HOME="$ISO" \
  bin/kored admin-password --set --stdin --config "$ISO/config.yaml" \
  >"$ISO/cli.out" 2>"$ISO/cli.err"
```

结果：

```
CLI_RESET_EXIT=0
HASH_CHANGED_ON_DISK=YES CRED_CONSUMED=YES
P2_IN_CLI_STDOUT=0 P2_IN_CLI_STDERR=0
PROMISE_LINE=1        # cli.out 命中「SIGHUP 即生效」
```

- `--stdin` 只喂标准输入，P2 不进 argv；CLI 输出/错误流均未出现 P2 明文。重置后一次性凭据文件被消费（与 `cmd/kored/admin_password.go:114-117` 一致）。

## 4. 阶段三：SIGHUP，进程不重启

```
kill -HUP "$PID"
KILL_HUP_EXIT=$?
kill -0 "$PID" 2>/dev/null   # PID 存活
curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/-/healthz"
grep -c 'SIGHUP 已同步新管理员口令并吊销旧会话' "$ISO/serve.log"
```

结果：

```
KILL_HUP_EXIT=0
PID_ALIVE_AFTER_HUP=YES     # PID 仍为 18，与 PID_FIRST 一致 → 未重启
HEALTH_AFTER_HUP=200
SIGHUP_SYNC_LOG=1
```

## 5. 阶段四：三重断言（热更后）

| # | 断言 | 命令要点 | HTTP | 判定 |
|---|---|---|---|---|
| ① | 新口令 P2 登录生效 | `POST /api/v1/auth/login`，body 用 P2（新 cookie jar） | **200** | PASS |
| ② | 旧口令 P1 失效 | 同上，body 用 P1 | **401** | PASS |
| ③ | 旧会话 S1 被吊销 | 带阶段一 `$ISO/jar1` 访问 `GET /api/v1/audit?since=…` | **401** | PASS |
| ③′ | 旧会话 S1 被吊销（第二端点佐证） | 带 `$ISO/jar1` 访问 `GET /api/v1/system/info` | **401** | PASS |

原始输出：

```
A_NEW_P2_LOGIN=200
B_OLD_P1_LOGIN=401
C_OLD_S1_AUDIT=401 C_OLD_S1_SYSINFO=401
```

断言顺序说明：先 ①（P2 正确登录），再 ②（P1 首次错误 → 401），最后 ③；避免错误口令先行触发图形验证码（`internal/core/httpapi/handlers_auth.go` 首次错误调用 `captchas.Require()`，后续无验证码请求会变 428，属探针污染而非缺口）。

## 6. 对照组⑤：不发 HUP 时旧口令仍可登录

```
CONTROL_NO_HUP_OLD_P1=200
```

在 CLI 重置成功、SIGHUP 之前，用 P1 请求登录得到 200 —— 证明「必须发 HUP 才生效」，热更不是写文件即自动触发（源码侧亦确认 `cmd/kored/`、`internal/core/config/` 无 fsnotify/watch 逻辑）。

## 7. 清理与凭据卫生

- `trap 'rm -rf "$ISO"' EXIT` + 末尾显式 `rm -rf "$ISO"`：临时目录、隔离配置、state.db、日志、凭据文件、cookie jar、CLI 输出全部删除；最终 `ISO_EXISTS_AFTER=NO`（见干净一轮退出后的文件系统复核）。
- 报告内所有口令以 P1/P2 代号和 `$P1`/`$P2` 变量占位出现，未出现任何真实明文；`bin/kored` Serve 日志中 `P1_IN_SERVE_LOG=0`、CLI 输出/错误流中 `P2_IN_CLI_STDOUT=0` / `P2_IN_CLI_STDERR=0`。
- 报告自身通过 `bash scripts/secret-check.sh .agents/verify/sighup-password-e2e-r72.md` → 0 FAIL（见提交前检查记录）。
- 一次性 harness 未落盘为文件：全部命令在同一次 bash 调用里内联执行，调用结束即不存在。

## 8. harness 迭代记录（均为探针侧问题，非产品缺口）

1. 首次尝试误把「自造字符串」当 P1 登录 → 401 触发验证码，后续探针 428；修正为从 0600 凭据文件读取真实 P1。
2. 配置 `cookie_secure: false`（YAML bool）被 `auth.cookie_secure 期望 string，实际为 bool` 拒绝，进程未起（healthz 000）；改为引号字符串 `"false"`。
3. `GET /api/v1/audit` 缺必填参数 `since` 返回 400；补齐 `since=<RFC3339>` 后带 S1 为 200、无 cookie 为 401，确认端点鉴权基线正确。
4. 脚本里两个 bash 笔误（`add` 中多余 `$ `、`printf` 格式符 `%` 被解释）导致输出截断；修正后得到上面最终干净一轮。
- 上述失败轮次的临时目录同样随调用删除，未残留、未影响主实例。

## 9. 结论

当前 `bin/kored`（0.1.11）的 SIGHUP 口令热更链路**声明-实测对齐 PASS**：`cmd/kored/admin_password.go:122` 的「SIGHUP 即生效、无需重启、旧会话吊销」承诺在隔离实例一手端到端复现，三重断言与对照组⑤全部成立，进程 PID 不变、healthz 持续 200。旧审计 `.agents/verify/doc-consistency-audit.md:135` 的未确认项在 0.1.11 当前版本上由本轮证据关闭。无生产代码缺口，无需开修复卡。
