# CLI 重置口令后一次性凭据文件残留 —— 隔离实证报告

- 任务：`task-406`（revision 2）｜执行 worker：`cred-reset-probe`
- 日期：2026-11-30
- 结论：**(a) 真缺口（中危 / 易用性 + 明文滞留）**，不撞 ADR，无需裁决。
- 口令一律代号化：首启凭据文件里的明文记为 **P1**；CLI/Web 重置后的新口令记为 **P2**。本报告与所有命令输出均**无真实明文**（G-30）。

---

## 1. 被测命题

在线改密 `internal/core/httpapi/handlers_password.go:142-144` 调 `credentialConsumedHook` 删除一次性明文凭据文件；但 CLI 重置 `runAdminPassword`（`cmd/kored/admin_password.go:92-120`）只写新哈希、不删 / 不重写凭据文件。若用户忘口令后用 `kored admin-password --generate/--set` 重置，`<state_dir>/initial-admin-credential` 可能残留旧明文 P1，与新哈希（P2）失配：用户照首屏提示读文件拿 P1 登不上，且明文滞留磁盘（疑似违 ADR-0055「消费后删」）。

---

## 2. 只读代码路径核对（命令 + 退出码 + 事实）

| 核对项 | 命令（工作目录 `kore`，git 根） | 退出码 | 事实 |
| --- | --- | --- | --- |
| CLI 重置主流程 | `sed -n '92,120p' cmd/kored/admin_password.go` | 0 | `runAdminPassword`：`resolveAdminPassword`→`adminPasswordConfigPath`→`writeAdminCredentialHash(path,hash,true)`（:110），仅把明文 P2 打到 stdout，之后 `return exitOK`。**全程无凭据删除 / 重写调用**。 |
| 写哈希函数体 | `sed -n '610,623p' cmd/kored/admin_password.go` | 0 | `writeAdminCredentialHash` 只做 `validate`→`readAdminConfigFile`→`upsertAdminHash`→`initialized=true`→`must_change=true`→`atomicWrite0600`。**不触碰凭据文件**。 |
| 消费调用点全集 | `grep -rn "consumeInitialAdminCredential\|ConsumeInitialAdminCredential" cmd/kored/` | 0 | 仅 `admin_password.go:403`（无参包装）、`:410`（实现）、`:595`（在线改密钩子注入）及测试。**CLI 重置路径零调用**。 |
| 在线改密钩子 | `grep -n "credentialConsumedHook\|SetCredentialConsumedHook" internal/core/httpapi/handlers_password.go` | 0 | `:17` 声明、`:20` 注入入口、`:142-143` 改密成功后 `if credentialConsumedHook != nil { credentialConsumedHook() }`。 |
| 钩子绑定 state_dir | `sed -n '580,610p' cmd/kored/admin_password.go` | 0 | `:595 httpapi.SetCredentialConsumedHook(func(){ consumeInitialAdminCredential(stateDir) })`，`stateDir` 取自 `cfg.snapshot.Paths.StateDir`——与生成侧落点同源。**在线改密会删，CLI 重置不会删，两者不对称**。 |
| 凭据落点解析 | `sed -n '365,386p' cmd/kored/admin_password.go` | 0 | `initialAdminCredentialPathFn`：`candidate=<state_dir>/initial-admin-credential`；`legacy=<InstallRoot()>/data/initial-admin-credential`；candidate 不存在而 legacy 存在时**回退到 legacy**（:378-380）。 |
| 消费实现 | `sed -n '402,415p' cmd/kored/admin_password.go` | 0 | `consumeInitialAdminCredential(stateDir)` 解析落点后 `os.Remove`（不存在幂等成功，失败仅告警不阻断）。 |
| 在线改密钩子顺序 | `sed -n '124,144p' internal/core/httpapi/handlers_password.go` | 0 | `RevokeAll`→`passwordWriter(hash)`→`ApplyCredentialSnapshot`→`credentialConsumedHook()`→审计。删凭据是改密成功路径的既有动作。 |
| ADR 口径 | `grep -n` on `docs/DECISIONS/0055-initial-admin-credential.md` / `0057-login-account-model.md` | 0 | 见 §3。 |

**代码层结论**：CLI 重置与在线改密走的是两条不同的写哈希路径，只有后者挂了消费钩子。命题的代码前提成立。

---

## 3. ADR 口径核对（CLI 重置是否属"应消费凭据的改密语义"）

- **ADR-0055 §5**（:46）：「hash 已存在但口令遗忘：不可找回；CLI `kored admin-password --generate/--set [--stdin]` **或**登录后 Web 改密 → 原子写新哈希 + `must_change=true` + 吊销会话。」——CLI 重置与 Web 改密被并列为同一种"改密"动作，语义等价。
- **ADR-0055 §6**（:49）：凭据文件 0600、gitignore、**消费后删除**。
- **ADR-0055 §8.7**（:148-152）：改密成功仍清标志 / 吊销旧会话 / **删一次性凭据文件** / 写审计；两行格式、0600、gitignore、消费后删**全部不变**；老文件不一致先备份 `.legacy`、**不删数据不猜口令不重新初始化**；更新安装绝不覆盖。
- **ADR-0057**（:50、:64-65、:123）：凭据两行、0600、gitignore、改密成功后由 `ConsumeInitialAdminCredential` 消费删除；老单行幂等包装；不一致备份 `.legacy`、提示 CLI 重置、不删数据；0600 / gitignore / **消费后删不变**。

**判定**：CLI 重置在 ADR 里与在线改密同属"改密"语义，理应同样消费凭据。缺口**不撞 ADR**，属"实现未覆盖全部改密入口"，无需 ADR 裁决（排除 (c)）。

---

## 4. 隔离实例实证（场景 A / B / C + legacy 边界 D）

### 4.1 隔离与取证方法（G-29 / 硬纪律）

- 一次性 harness：`cmd/kored/zz_cred_probe_test.go`（**测完即删**，见 §6）。
- 每个子场景 `t.TempDir()` 建独立安装根与 `config.yaml` / `state/`，`KORE_HOME` 指向临时安装根，`KORE_CONFIG=""`、`KORE_STATE_DIR=""` 让 `--config` 生效。**全部落点在临时目录**，绝不触碰 `.kore-local-*` / 8787 / 宿主 `data/` / `bin/kored`。
- 口令只在测试进程内以 P1/P2 代号比较，`t.Logf` 与 stdout 检查均不打印真实明文。
- 环境坑（如实记录）：默认 `GOCACHE=/home/pt/.cache/go-build` 与 `GOMODCACHE=/home/pt/go/pkg/mod` 为只读盘，直接跑报 `open ...: read-only file system`（场景首跑 exit 1）；解法为**单次 bash 调用内** `mktemp -d` 建可写 `GOCACHE`/`GOTMPDIR`/`GOMODCACHE`（缺失依赖 bbolt v1.5.0 / x/sys v0.45.0 / yaml v3.0.1 自动下载到可写缓存），测完 `rm -rf`。未改动任何宿主 Go 缓存。

**测试命令（唯一执行类命令，退出码 0）**：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
CACHE=$(mktemp -d) && TMPD=$(mktemp -d) && MODC=$(mktemp -d)
GOWORK=off GOCACHE="$CACHE" GOTMPDIR="$TMPD" GOMODCACHE="$MODC" \
  go test ./cmd/kored/ -run '^TestCredProbe$' -v -count=1 -timeout 200s
# 结果：--- PASS: TestCredProbe (0.89s) / PASS / ok github.com/pengtang1024/kore/cmd/kored 0.890s
# 随后 rm -rf "$CACHE" "$TMPD" "$MODC"；EXIT=0
```

### 4.2 关键回读（原文日志，仅代号）

| 场景 | 关键回读（harness `t.Logf` 原文） | 判读 |
| --- | --- | --- |
| **A**：首启生成 P1 → CLI `--generate` 重置得 P2 | `A: before mode=0600; after: exists=true mode=0600`<br>`A: 凭据文件==P1: true; ==P2: false`<br>`A: 新哈希验 P1: false; 验 P2: true` | **缺口坐实**：凭据文件仍以 0600 残留旧明文 P1；新哈希只认 P2、不认 P1。用户读文件拿 P1 登不上，P1 明文滞留磁盘。 |
| **B**（对照）：先在线消费删凭据 → CLI `--generate` | `B: 消费后残留=false; 新哈希验 P1=false 验 P2=true` | 对照组无残留、P2 有效——证明缺口专属于"未消费就 CLI 重置"这一分支。 |
| **C**：`--hash` 模式（外部哈希，CLI 无明文） | `C: 凭据残留=true 内容==P1: true; 新哈希验 P1=false 验外部P2=true; stdout 含明文=false` | `--hash` 同样残留失效 P1；外部 P2 无明文可供重写文件，故"重写凭据"方案对本模式不可行。 |
| **D1**：legacy fallback（lead 补充） | `D1: 本实例凭据生成=false; legacy 仍存在=true; legacy 被就地改两行=true; 配置哈希为空=true` | state_dir 无 candidate 而 legacy 存在时，`credentialInitialized` 判"已初始化"而跳过生成，但会 migrate 就地改两行；配置哈希为空。 |
| **D2**：消费钩子遇 legacy | `D2: legacy 被删=true; .legacy 备份仍存在=true` | `consume(stateDir)` 在 candidate 缺失时经 fallback 删 legacy；`.legacy` 备份**不误删**。 |
| **D3**：当前 CLI 重置对 legacy | `D3: 当前 CLI 重置后 legacy 仍存在=true; 本实例 state_dir 凭据存在=false` | 当前 CLI 重置不碰 legacy（既有行为基线；修复方案①若调消费会删 legacy，属"消费"语义可接受，但需提示）。 |

全部 4 个子测试 `--- PASS`，总耗时 0.890s，`EXIT=0`。

---

## 5. 根因与结论

**三选一结论：(a) 真缺口。**

- **根因** `cmd/kored/admin_password.go:110-119`：`runAdminPassword` 写完新哈希（`:110 writeAdminCredentialHash`）后直接成功返回，未像在线改密（`internal/core/httpapi/handlers_password.go:142-143`）那样调用凭据消费；而 `writeAdminCredentialHash`（`:611-623`）本身不处理凭据文件。CLI 重置与在线改密的写哈希路径分叉，只有后者挂了消费钩子（`cmd/kored/admin_password.go:595`）。
- **影响**：①易用性——用户忘口令后 CLI 重置，照首屏提示读 `<state_dir>/initial-admin-credential` 拿到的 P1 已失效（P1/P2 失配），直接登不上；②安全——旧明文 P1 以 0600 滞留磁盘，违背 ADR-0055 §6 / §8.7「消费后删」。`--hash` 模式同样残留（场景 C）。
- **严重度建议**：中危。触发条件明确（未消费凭据就 CLI 重置），但不影响哈希正确性与 P2 登录，属"提示误导 + 明文滞留"。

### 修复两方案权衡

| 方案 | 做法 | 优点 | 缺点 / 边界 | 与 ADR |
| --- | --- | --- | --- | --- |
| **① 删凭据（推荐）** | CLI 写哈希成功后按**与本实例同源的 state_dir** 调 `consumeInitialAdminCredential(stateDir)` 删除凭据文件 | 符合 ADR-0055 §6/§8.7「消费后删」；覆盖 `--generate`/`--set`/`--hash` 全模式（无需明文）；与在线改密行为对称 | `state_dir` 必须按 `config.Load`（如 `cfg.snapshot.Paths.StateDir` / `opts` 解析）取真实值，**不能**用空串 `ConsumeInitialAdminCredential()`——空串会解析到 `InstallRoot()` 漏删 state_dir 文件（生成侧已有同款教训，见 `admin_password_test.go:396-428`）；遇 legacy（场景 D）会删 `data/` 旧文件，属消费语义可接受但应提示 | 一致 |
| **② 重写为 P2** | `--generate`/`--set` 拿到 P2 后原子 0600 重写凭据文件 | 保持"文件即权威"，用户读文件即可登录 | `--hash` 模式无明文，**无法重写**（场景 C）；与"消费后删"口径相悖；新增一份明文副本、扩大 G-30 面 | 偏离 ADR |

**推荐方案①**（删），并在任务卡中要求实现者：从 `--config` 经 `config.Load(Options{...})` 解析出 `Paths.StateDir` 再调 `consumeInitialAdminCredential(stateDir)`；补 CLI 重置后凭据删除的回归测试（覆盖 `--generate` / `--set --stdin` / `--hash` 三模式）。

---

## 6. 收尾核对（硬纪律）

- **唯一写产物**：本文件 `.agents/verify/credential-cli-reset-probe.md`。未改生产代码、未改 ADR、未联网业务。
- **一次性 harness 已删**：`rm -f cmd/kored/zz_cred_probe_test.go`（`EXIT_RM=0`），删除后 `ls` 报 `No such file or directory`；`git status --short` 仅见他人 dirty（`M scripts/usability-pending.txt` 及多条 `??`），无我的残留。
- **运行态未触碰**：未访问 8787 / `.kore-local-*` / 宿主 `data/` / `bin/kored`；所有实证在临时目录隔离实例完成。
- **G-30**：全文口令仅 P1/P2 代号与 `<placeholder>`，无真实明文。
- **提交（精确 add + 签名）**：

```bash
git add -- .agents/verify/credential-cli-reset-probe.md
git commit -s -m "[agent:cred-probe] docs(verify): 实证 CLI 重置口令后凭据文件残留缺口" -- .agents/verify/credential-cli-reset-probe.md
# 不 push；提交后 git show --stat --format='%h %s' 核对仅含本文件
```
