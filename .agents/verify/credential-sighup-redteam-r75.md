---
title: v0.1.11 凭据生命周期 + SIGHUP 对抗复核（G-09 红队一手实测）
task: task-419
owner: cred-sighup-redteam
role: red-team（攻击者视角，只报告不改代码）
date: 2026-11-30
sha: 291878ffa6719f67d3e4ef8371b068ef4463cbbd
version: v0.1.11-6-g291878f / `./bin/kored version` = `kored 0.1.11`
verdict: PASS（0 个可利用漏洞；含 4 条 informational 观察，均非越权/非提权）
---

# v0.1.11 凭据生命周期 + SIGHUP 对抗复核（G-09 一手实测）

## 0. 范围与被测对象

- **被测 SHA**：`291878ffa6719f67d3e4ef8371b068ef4463cbbd`（`git rev-parse HEAD`）
- **版本**：`git describe --tags --always` = `v0.1.11-6-g291878f`；`bin/kored version` 输出 `kored 0.1.11`。据任务卡，v0.1.11 代码与 `e880efc` 零 diff。
- **补缺目标**：既有红队报告 `.agents/verify/api-security-redteam.md`（`9414d49`）打的是 v0.1.9；其后两处安全敏感改动只有功能验收、无对抗复核——① 0.1.11 CLI 重置消费一次性凭据（`9e65f56`）；② SIGHUP 口令热更 + 旧会话吊销（`d3fedbd`）。本报告对这两处做**一手对抗实测**。
- **一手 vs 历史**：本报告所有结论来自本轮隔离实例的真实 CLI/HTTP/信号操作（下表命令 + 退出码 + 关键输出）。`credential-cli-reset-probe.md`(`bb25a2f`)、`credential-cli-reset-verification.md`(`e880efc`)、`sighup-password-e2e-r72.md`(`d3fedbd`)、`sighup-password-e2e-verification.md`(`e262f4c`) 仅作对照，**不复用为结论**。
- **明文纪律（G-30）**：报告内口令一律以 `P1`（首次一次性口令）/`P2`（重置后口令）/*** 指代，不落任何真实口令；哈希只写前缀 `pbkdf2-sha256$…`。

### 隔离与清理口径

- harness 落仓库外一次性目录 `/home/pt/Work/GolandProjects/kore-pl/.redteam-r75/`（与 `kore` 仓库同级，**不在 git 树内**）；每向量独立 `state/run/log/index`，随机高位端口（如 52735），KORE_HOME 隔离，`config.yaml` 0600。
- 启动走 `( exec 0</dev/null 1>>serve.out 2>&1; … )` + `env KORE_HOME=<iso> KORE_CONFIG= KORE_STATE_DIR= kored serve --config <iso>/config.yaml`，close_fds 干净；每脚本 `trap 'stop; cleanup_dir …' EXIT`，`cleanup_dir` 先 `chmod -R u+w` 再 `rm -rf`，覆盖只读目录场景。
- 口令只经 `--stdin` 写隔离 0600，不进 argv；实测 `/proc/<pid>/cmdline` 无口令（见 V5b）。
- **未触碰** 8787 主实例、`.kore-local-*`、宿主 `/etc` 与 `bin/kored`（仅只读执行仓库自带二进制）；未改生产代码/参数、未 bump/发版。被测二进制 `kore/bin/kored` 为任务开始时既有产物（2026-11-30 02:40 构建），本轮未重建、未改写。

### 判定汇总

| 向量 | 结论 | 说明 |
|---|---|---|
| 1 凭据残留（CLI 四模式） | **PASS** | 4 模式均删除凭据文件、P1 401 / P2 200；legacy `.legacy` 备份存留但不可登 |
| 2 删除 fail-open / 路径穿越 | **PASS（含 1 条 WARN）** | 删除失败只告警不吞重置；明文残留但不可用于认证；穿越误删未发生；legacy fallback 正常删除 |
| 3 SIGHUP 触发面 | **PASS（含 1 条说明）** | 非 HTTP 未鉴权触发面；伪造哈希需先有配置写权限；并发/连发无半应用；冷字段未夹带 |
| 4 会话吊销绕过 | **PASS（2 条 NOT_APPLICABLE）** | 旧会话全端点 401、并发无复活；must_change 非阻断与 token 并存均为既定设计 |
| 5 权限/边界 | **PASS（1 条未验证）** | argv 无口令、日志/审计/DB 无明文；低权用户实测因沙箱不可降权而未验证（静态口径附后） |

**总评：PASS（0 个可利用漏洞）**。四条 informational 观察均不构成越权/提权/认证绕过，逐条标注依据，不夸大、不作超越竞品断言。

---

## 1. 凭据残留（CLI 四模式）

**根因锚点**：`kore/cmd/kored/admin_password.go:110` 写新哈希后 `:117 consumeAdminResetCredential(path, stderr)` → `:445-454` `coreconfig.Load` 取 `state_dir` → `:404-419 consumeInitialAdminCredential` 删 `<state_dir>/initial-admin-credential`（不存在视为幂等成功，其它错误仅告警）。

**方法**：每模式启独立实例 → 首启生成一次性凭据 → 以 P1 登录得 200 → `--set --stdin` / `--generate` / `--hash` 重置 P2 → 查凭据文件 → `kill -HUP` → 验 P2 200 / P1 401。harness：`lib.sh` + `v1.sh`。

```
# 关键命令（每模式同构，摘录 --set 分支）
BIN=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored
KORE_HOME=<iso> KORE_CONFIG= $BIN serve --config <iso>/config.yaml   # 独立实例
curl -s -o login.out -w '%{http_code}' -c jar -H 'Content-Type: application/json' \
  -X POST http://127.0.0.1:<port>/api/v1/auth/login --data '{"username":"admin","password":"<P1>"}'
printf '%s\n' '<P2>' | KORE_HOME=<iso> KORE_CONFIG= $BIN admin-password --config <iso>/config.yaml --set --stdin
test -e <iso>/state/initial-admin-credential; echo "cred=$?"      # 1 = GONE
kill -HUP <pid>; sleep 0.6
# 再以 P2、P1 分别登录
```

**关键输出**（`v1.log`，退出码已录）：

```
[set]  boot: cred=YES mode=600
[set]  P1 login BEFORE reset HTTP=200
[set]  CLI rc=0; stdout=已将口令哈希写入 …/config.yaml（权限 0600）…; stderr_lines=0
[set]  credential after reset: GONE
[set]  P2 login AFTER reset+SIGHUP HTTP=200
[set]  P1 login AFTER reset+SIGHUP HTTP=401
[set]  sighup_log=1
[gen]  … CLI rc=0; credential after reset: GONE; P2=200; P1=401; sighup_log=1
[hash] … CLI rc=0; credential after reset: GONE; P2=200; P1=401; sighup_log=1
```

**legacy（`.legacy`）备份子例**（`v1-legacy.sh` / `v1-legacy.log`）：首启后手工种一个旧格式单行明文备份 `<state>/initial-admin-credential.legacy`（0600），再 `--set --stdin` 重置：

```
boot P1 login HTTP=200
legacy planted: mode=600
CLI rc=0
after reset: cred=GONE legacy_backup=PRESENT mode=600
P2 login AFTER reset HTTP=200
P0(legacy plaintext) login HTTP=401        # 备份里的旧口令登不上
```

**判定：PASS**。四模式均消费凭据文件（GONE）、旧口令失效、新口令生效；`--hash` 模式前置 `auth.ValidateHash` 结构校验（`admin_password.go:126-169`）。`.legacy` 备份文件按 `credential_format.go:32-61 migrateInitialAdminCredential` 设计保留（迁移时生成）、0600、_content 是旧格式哈希/口令，但**不可用于登录**（P0=401），不构成可利用残留；作为 informational 记录，建议后续版本评估是否一并清理（本轮不改代码）。

---

## 2. 凭据删除 fail-open / 路径解析穿越

**2a 删除失败只告警**：隔离实例 `chmod 555 <iso>/state` 令 `os.Remove` 返回 `permission denied`，观察 CLI 是否吞掉重置结果、是否留可利用明文路径。

```
chmod 555 <iso>/state
printf '%s\n' '<P2>' | KORE_HOME=<iso> KORE_CONFIG= $BIN admin-password --config <iso>/config.yaml --set --stdin   # rc=0
kill -HUP <pid>
```

`v2.log`：

```
[2a] boot P1 login HTTP=200
[2a] CLI rc=0
[2a] stderr: 警告: 删除一次性凭据文件失败: remove …/v2-failopen/state/initial-admin-credential: permission denied
[2a] credential still present: YES
[2a] P2 login HTTP=200
[2a] P1(leftover plaintext) login HTTP=401
[2a] sighup_log=1
```

- **判定：PASS（WARN）**。删除失败**没有**吞掉重置结果（CLI rc=0、P2 生效、P1 失效、`sighup_log=1`）；残留明文文件权限 0600 且其中 P1 已无法通过认证（`admin_password.go:414-419` 的 warn-only 是既定 fail-open，不阻断口令重置）。**WARN**：删除失败时明文凭据文件留在盘上——管理员需手工清理；这是可用性/卫生问题，不是认证绕过。若后续要修，应只在同一写域内由 owner 决定（本轮不改）。

**2b 路径穿越/误删**：在 `<iso>/outside/initial-admin-credential` 与 `<iso>/state-parent-decoy.txt` 各放诱饵文件，CLI 重置后核查是否误删 state_dir 外文件。

```
[2b] CLI rc=0
[2b] credential=GONE decoy_outside=PRESENT decoy_other=PRESENT
```

**判定：PASS**。`initialAdminCredentialPathFn`（`admin_password.go:373-386`）只用 `filepath.Join(stateDir, …)`，未越界删除；两个诱饵均存留。

**2c legacy fallback 删除**：首启前种 `<iso>/data/initial-admin-credential`（KORE_HOME/data 旧落点，0600），候选路径不存在时走 fallback：

```
[2c] at boot: candidate=NO legacy=YES
[2c] CLI rc=0
[2c] legacy after reset=GONE stderr=
```

**判定：PASS**。`consumeAdminResetCredential` → `consumeInitialAdminCredential("")` → `initialAdminCredentialPathFn` 的 legacy 分支正确删除旧落点文件，无告警噪声。

---

## 3. SIGHUP 触发面

**根因锚点**：`kore/cmd/kored/serve_signals.go:11-29`（`waitForExit` 收到 Reload → `cfg.reload()` → `applyLoginPolicy`/`applyAuditPolicy`/`applyAuthCredential`）与 `:34-51`（`applyAuthCredential`：`if !mgr.ApplyCredentialSnapshot(hash, mustChange) { return }`；changed 才 `RevokeAll`）。热更白名单 `internal/core/config/reload.go:73-88 mergeAuth`（`session_ttl` / `admin_password_hash` / `must_change_password`）；冷字段 `reload.go:160-219 coldChanged` 保留旧值。

**3a 未鉴权触发 + 伪造哈希**：

```
curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:<port>/api/v1/system/info     # 401 = 无会话
# 以 P1 登录后，直接改配置文件 auth.admin_password_hash 为已知口令 PF 的合法哈希（python pbkdf2-sha256$600000$…）
kill -HUP <pid>; sleep 0.6
```

`v3.log`：

```
[3a] unauth GET system/info HTTP=401
[3a] P1 login HTTP=200
[3a] forged hash written to config, hash_prefix=pbkdf2-sha256$
[3a] SIGHUP without any auth: sent as uid=1000 (signal permissions = same-UID requirement only)
[3a] sighup_log=1
[3a] forged password login HTTP=200
[3a] old P1 password login HTTP=401
[3a] old session cookie GET system/info HTTP=401
```

- **判定：PASS（说明）**。SIGHUP 是**本地 OS 信号**，受同 UID/同会话的进程信号权限约束，**不是 HTTP 未鉴权可达的触发面**（未鉴权 GET = 401，且没有把"发信号"暴露成 HTTP 端点）。伪造哈希场景要求攻击者已有**配置文件写权限**——该权限本身已等同管理员本机控制，不构成从低权到管理员的提权；伪造哈希能被正确校验格式并热更生效（`PF` 200）、旧口令/旧会话失效（401），符合预期。**不作超越竞品的"无法伪造"断言**。
- **关于 `ApplyCredentialSnapshot` 返回 false 跳过的 fail-open 路径**（lead 关注点）：本轮**未构造出可利用场景**。动态证据：3a 哈希变化 → changed=true → `RevokeAll` 执行（`sighup_log=1`、旧会话 401）；3b 连发 SIGHUP，后续快照哈希/标志与内存中一致 → changed=false → 不吊销（正确，凭据无变化则无需踢会话）。静态上 `session.go:250-264` 的 `changed := m.passwordHash != hash || m.mustChange != mustChange` 覆盖了哈希与标志两个维度。**如实标注：该路径未做穷尽性竞态证明，仅记录"未复现出可利用 bypass"**。

**3b 连续/并发 SIGHUP**：

```
printf '%s\n' '<P2>' | … admin-password --set --stdin
for i in $(seq 1 10); do kill -HUP <pid>; done
```

```
[3b] burst 10x SIGHUP; sighup_log=1
[3b] P2 login HTTP=200
[3b] old session cookie GET system/info HTTP=401
[3b] healthz HTTP=200
```

**判定：PASS**。10 连发下日志只记录 1 次真实变更（其余快照无变化不重复吊销），P2 生效、旧会话 401、进程存活；未见半应用状态。

**3c 白名单外字段夹带**：改配置 `server.addr`（端口 +1）与 `paths.state_dir` 后 SIGHUP：

```
[3c] baseline healthz on 52735: 200
[3c] after SIGHUP: old addr healthz=200 new addr healthz=000
[3c] state-smuggled dir created=NO
[3c] reload log tail: {"level":"INFO","msg":"config.reloaded","applied":null,"ignored":["server.addr","paths.plugin_dir","paths.state_dir"]}
```

**判定：PASS**。端口/路径等冷字段被 `coldChanged` 正确忽略，未生效、未建目录；`config.go:59-77` 只在重载成功时替换快照，本例成功但冷字段仍保留旧值。

---

## 4. 会话吊销绕过

**4a 重置+SIGHUP 后旧会话在所有端点 401**（含写端点）：

```
# P1 登录得会话 cookie + CSRF（kore_csrf non-HttpOnly，双提交）
curl -b jar -H 'X-Kore-CSRF: <csrf>' POST /api/v1/alerts ...   # 重置前 400（body 校验，非鉴权）
printf '%s\n' '<P2>' | … admin-password --set --stdin; kill -HUP <pid>
# 旧 cookie 逐端点探测
```

`v4.log`：

```
[4a] P1 login HTTP=200
[4a] pre-revoke POST /api/v1/alerts HTTP=400       # 请求体校验失败，非鉴权；见下 4b-fix 修正后 400 带 hint
[4a] P2 login HTTP=200
[4a] OLD session GET  /api/v1/system/info HTTP=401
[4a] OLD session GET  /api/v1/audit?since=2020-01-01T00:00:00Z HTTP=401
[4a] OLD session GET  /api/v1/security/status HTTP=401
[4a] OLD session GET  /api/v1/alerts HTTP=401
[4a] OLD session POST /api/v1/alerts HTTP=401
[4a] OLD session POST /api/v1/auth/logout HTTP=401
[4a] sighup_log=1
```

**判定：PASS**。旧会话在只读与写端点统一 401（`middleware.go:21-72 withAuth` 前置校验）。

**4a 补充（旧会话访问携带 CSRF 的写端点）**：`v4-fix.sh` 修正请求体后对已吊销会话复测 POST `/api/v1/alerts`，同样 401（旧会话 cookie 先被 `withAuth` 拦下），无绕过。

**4b must_change_password=true 后能否绕过强制改密访问业务端点**：

```
[4b] config must_change_password: true
[4b] P1 login HTTP=200
[4b] must-change session GET  /api/v1/system/info HTTP=200
[4b] must-change session GET  /api/v1/audit?since=… HTTP=200
[4b] must-change session GET  /api/v1/security/status HTTP=200
[4b] must-change session POST /api/v1/alerts HTTP=400      # 请求体校验，非鉴权
[4b-fix] GET system/info X-Kore-Password-Hint: X-Kore-Password-Hint: 1
[4b-fix] POST /api/v1/alerts HTTP=HTTP/1.1 400 Bad Request  hint=X-Kore-Password-Hint: 1  body={"code":"E_INVALID",…}
```

**判定：NOT_APPLICABLE（既定设计，非漏洞）**。`must_change_password` 自 ADR-0055 2026-11-25 修订起语义为**非阻断提示**（`docs/DECISIONS/0055-initial-admin-credential.md:148` 明令早期"首登强制改密 / 403 受限会话"作废，用户口径"首次登录请先设置新口令不能是必选项"）。代码：`kore/internal/core/httpapi/middleware.go:65-68` 仅在鉴权通过后 `notePasswordHint(w)` 挂 `X-Kore-Password-Hint: 1`，`handlers_password.go:23-34` 注释明确非阻断。实测提示头存在、业务端点 200/400（400 为 body 校验，非 403/401），与文档一致。**不是"绕过强制改密"**——因为设计上就没有强制闸门；不把它记为 P0/P1/P2。

**4c 旧 API token 是否随重置失效**：

```
[4c-fix] token create http_keys=['id','name','scope','token'] token_created=yes
[4c-fix] bearer GET system/info pre-reset HTTP=200
[4c-fix] bearer GET system/info post-reset HTTP=200
[4c-fix] P2 login HTTP=200
```

**判定：NOT_APPLICABLE（既定设计，informational）**。重置 + SIGHUP 只 `RevokeAll` 会话（`session.go:669-698` 仅删 sessions bucket），不动 API token；`docs/SECURITY.md:153` 明确 token "与 Cookie 会话并存"，`:379` token 按 id 单独吊销。属独立长期凭据的既定语义，不是会话吊销绕过。若运营上要求"改密即全下线含 token"，需产品/ADR 层决议（本轮不改代码、不越权判定）。

**4d 并发下旧会话是否短暂复活**（带 HUP 标记的定时交错探测）：

```
# 60 次并发 GET（每 50ms），中途 CLI 重置 + kill -HUP，写 HUP-MARKER 分隔
[4d-fix] requests after HUP marker: total=50 200=0 401=50
[4d-fix] distribution before HUP:      10 200
[4d-fix] sighup_log=1
[4d-fix] post-race old session HTTP=401
```

**判定：PASS**。在本轮 50ms×50 次探测粒度下，HUP 后所有旧会话请求均 401，未见复活窗口。如实标注：这是采样级证据，非形式化无竞态证明。

---

## 5. 权限 / 边界

**5a 低权用户能否触发 CLI 重置**：

```
[5a] config mode=600 owner=pt credential mode=600 owner=pt state_dir mode=775 binary mode=755
printf '%s\n' '<P2>' | setpriv --reuid=65534 --regid=65534 --clear-groups env KORE_HOME=<iso> KORE_CONFIG= \
     $BIN admin-password --config <iso>/config.yaml --set --stdin    # rc=127
[5a] stderr=setpriv: setresuid 失败: 无效的参数
[5a] su -s /bin/sh nobody -c id   → 认证失败 rc=1
[5a] runuser -u nobody -- id      → 非 root 用户不能使用 rc=1
[5a] after nobody attempt: credential=PRESENT
[5a] owner CLI rc=0 credential=GONE; owner P2 login HTTP=200
```

**判定：NOT VERIFIED（harness 限制，非漏洞结论）**。当前 shell uid=1000(pt)，`setpriv` 降权到 nobody(65534) 被内核拒（`setresuid 失败`），`su`/`runuser` 需 root，**本轮无法真实模拟低权用户**。静态口径（仅陈述代码事实，不冒充实测）：`admin_password.go:494-535 atomicWrite0600` 以 `Chmod(0600)` 保护新哈希文件，`config.yaml`/凭据均 0600；未发现显式 UID/属主校验逻辑（保护依赖文件系统权限，非应用内校验）。属主 pt 可正常重置、凭据 GONE。**不把"未验证"包装成 PASS 或 VULN**；建议 verifier 在有 root/可降权环境补测。

**5b 口令只经 --stdin、不进 argv / ps**：

```
# CLI 阻塞在读 FIFO stdin 期间抓取 /proc/<pid>/cmdline
[5b] /proc/84/cmdline = …/kored admin-password --config …/v5-argv/config.yaml --set --stdin
[5b] sentinel in cmdline: NO
[5b] CLI rc=0
[5b] login with stdin password HTTP=200
```

**判定：PASS**。`cmdline` 不含口令（只含 `--set --stdin` 与配置路径），`ps` 不可见；口令仅从 stdin 读入（`admin_password.go:171-201 readPasswordFromStdin`）。

**5c 凭据内容不进日志/审计（G-30）**：

```
# CLI 重置 + SIGHUP + 登录 + 访问审计端点后，扫描隔离目录全部产物
[5c] plaintext sentinel in artifacts: NONE
     (扫描 serve.out / cli.out / cli.err / login.out / config.yaml / log/* / strings state.db)
[5c] cli.out=已将口令哈希写入 …（权限 0600）|提示：哈希写入后向运行中的 kored 发…
[5c] serve.out: {"level":"WARN","msg":"配置告警","detail":"… auth.admin_password_hash 密码已更新；SIGHUP 会同步新哈希与 must_c…"}
```

**判定：PASS**。口令明文未出现在日志、CLI 输出、配置文件（仅哈希）、审计库；日志只记元数据与哈希键名。`make secret-check`（G-30）对本报告亦须 0 FAIL（见末尾回读）。

---

## 6. 总评

**PASS（0 个可利用漏洞）**。五类攻击面共 14 个可测子项、0 个 VULN。两条安全敏感改动（`9e65f56` 凭据消费、`d3fedbd` SIGHUP 热更+吊销）在本轮对抗实测中均按设计生效。

**informational 观察（均非漏洞，如实留痕，不自行修）**：

1. **删除失败残留明文**（V2a，`admin_password.go:414-419` warn-only）：删除受阻时明文凭据留盘，但不可用于认证、0600；属卫生/可用性 WARN。
2. **`.legacy` 备份保留**（V1 legacy，`credential_format.go:32-61`）：迁移备份文件保留、0600、不可登；可选后续清理。
3. **must_change 非阻断**（V4b，ADR-0055 修订）：设计如此，非"绕过强制改密"。
4. **API token 独立存活**（V4c，`session.go:669-698` + `docs/SECURITY.md:153`）：设计如此，按 id 吊销。

**限制与未验证项（不夸大）**：低权用户 CLI 触发因沙箱不可降权未实测（V5a）；竞态无复活为采样级证据、未做形式化证明（V4d）；`ApplyCredentialSnapshot` 返回 false 的 fail-open 路径未构造出可利用场景（V3a 说明）。以上均建议 verifier 独立复核。

**不作超越竞品断言**：本报告只描述 kore v0.1.11 自身在给定攻击面下的实测行为，不与其他产品做安全强弱比较。

---

## 7. 清理回读

```
# harness 全删（trap 已逐实例清理，最终整目录删除）
rm -rf /home/pt/Work/GolandProjects/kore-pl/.redteam-r75

# 回读实测输出：
CLEANUP_OK: harness removed
ls: cannot access '/home/pt/Work/GolandProjects/kore-pl/.redteam-r75': No such file or directory

# 隔离实例无残留进程：
# ps -eo pid,args | grep '[k]ored serve' | grep redteam  →  none

# 只读目录 / 诱饵文件随 trap 删除（cleanup_dir 先 chmod -R u+w 再 rm -rf）；
# V2a 的 chmod 555 state 目录、V2b 诱饵均随实例清理，harness 整目录已删净。
```

**回读结论：harness 已删净、无残留进程、无只读目录遗留。** 未触碰 8787 主实例运行态资产；本报告之外无其它文件写入。

## 8. 证据与门禁

- 一手命令 + 退出码 + 关键输出：本报告第 1–5 节逐项贴出（harness 日志 `v1/v1-legacy/v2/v3/v4/v4-fix/v5.log`，harness 用完删除）。
- G-07 证据验收：均含命令 + 退出码 + 关键输出。
- G-30 明文凭据：报告内口令以 `P1`/`P2`/*** 指代，无明文。实测回读：

```
$ make secret-check
secret-check: 0 FAIL / 44 处匹配（占位写法 / grep 正则模式均合规，5 WARN）
secret-check_rc=0
$ grep -nE 'RedTeam-|P2-[A-Za-z0-9]+-|Sentinel|pbkdf2-sha256\$…' credential-sighup-redteam-r75.md
NO plaintext/markers
```

- G-12/G-29：写域仅本报告文件；未改运行态资产、未碰主实例。
