---
title: v0.1.11 凭据生命周期 + SIGHUP 红队 r75 独立验收（G-09 verifier）
task: task-420
owner: cred-sighup-verifier
role: verifier（独立复核，不复用 red-team 结论；implementer/red-team ≠ verifier）
date: 2026-11-30
tested_commit: a4c4ff51d8ce3984205c407497258ec78369a1fa
tested_sha: 291878ffa6719f67d3e4ef8371b068ef4463cbbd
verdict: PASS（红队 PASS 结论成立；八项验收全部一致，无 BLOCKED 条件）
---

# v0.1.11 凭据生命周期 + SIGHUP 红队 r75 独立验收

## 总评：PASS（0 个可利用漏洞，红队结论可采信）

被测报告：`.agents/verify/credential-sighup-redteam-r75.md`（355 行，commit `a4c4ff5`，owner `cred-sighup-redteam`）。被测代码 SHA `291878f`（`v0.1.11-6-g291878f`），相对 `e880efc` 代码零 diff（已独立复核，见第 4 项）。八项验收全部一致，**未发现误判、夸大、未验证包装成实测、git 越界或清理遗漏**，无 BLOCKED 条件。

**复核口径声明（G-07/一手 vs 历史）**：本轮为**只读复核**。隔离实例与 harness 已由红队按 trap 删除，运行态数值**未独立重放**；本报告采信「原始一手证据（报告内命令+退出码+关键输出）+ 源码锚点逐字核对 + 逻辑自洽复核」三支撑，不伪造重放、不复用历史报告作结论。

工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（git 根）。以下每项给命令 + 退出码 + 关键输出。

---

## 1. 报告内部自洽 —— PASS

**命令**（read 报告全文 + grep 判定行）：
```
read .agents/verify/credential-sighup-redteam-r75.md (L1–355)
grep -nE '判定：|总评' .agents/verify/credential-sighup-redteam-r75.md
```

**退出码**：0（read 成功 355 行；grep 命中 14 条判定 + 总评）。

**关键输出与核对**：

- §0 判定汇总表（L31–39）五向量：①PASS ②PASS(含1 WARN) ③PASS(含1说明) ④PASS(2 NOT_APPLICABLE) ⑤PASS(1未验证)；§6 总评（L307）「PASS（0 个可利用漏洞）」。逐字与 §1–§5 一致：
  - §1 L86 `判定：PASS`（CLI 四模式 + legacy）→ 向量①
  - §2a L112 `PASS（WARN）` / §2b L121 `PASS` / §2c L131 `PASS` → 向量②「1 WARN」对得上
  - §3a L160 `PASS（说明）` / §3b L177 `PASS` / §3c L188 `PASS` → 向量③「1说明」对得上
  - §4a L218 `PASS` / §4b L235 `NOT_APPLICABLE` / §4c L246 `NOT_APPLICABLE` / §4d L258 `PASS` → 向量④「2 NOT_APPLICABLE」对得上
  - §5a L277 `NOT VERIFIED` / §5b L289 `PASS` / §5c L301 `PASS` → 向量⑤「1未验证」对得上
- **14 子项计数**：判定行共 14 条 = §1(1，四模式合并判定) + §2(3) + §3(3) + §4(4) + §5(3)，与 §6 L307「14 个可测子项」一致。
- **4 informational**（§6 L311–314）：删除失败残留明文(V2a) / `.legacy` 备份(V1 legacy) / must_change 非阻断(V4b) / API token 独立存活(V4c)——逐条有 §1–§4 实测 + 锚点依据。
- **3 未验证/限制**（§6 L316）：V5a 低权降权 / V4d 竞态采样级 / ApplyCredentialSnapshot 返 false fail-open（V3a 说明）——逐条有依据且不夸大。

结论：汇总表、各向量判定、总评三者逐字自洽；计数吻合。

## 2. 判定正确性（防误判）—— PASS

**命令**（read 文档锚点 + 源码）：
```
read docs/DECISIONS/0055-initial-admin-credential.md (L148)
read internal/core/httpapi/middleware.go (L20–74)
read internal/core/httpapi/handlers_password.go (L20–39)
read docs/SECURITY.md (L153, L379)
read internal/core/auth/session.go (L669–698)
```

**退出码**：均 0。

**关键输出**：

- **V4b must_change 非阻断判 NOT_APPLICABLE（正确）**：
  - ADR-0055:148 原文：「**首登改密：强制 → 可选**……『首登强制改密 / 403 受限会话闸门』均为 2026-11-25 早期口径，**已作废**……语义降为**非阻断提示**……不再降权、不再对 `/api/v1/*` 返回 403；改为响应头 `X-Kore-Password-Hint: 1`」。红队引用逐字准确。
  - `middleware.go:65-68` 事实：鉴权通过后仅 `s.notePasswordHint(w)`，无任何阻断/403/降权分支；`handlers_password.go:23-35` 注释与 `notePasswordHint` 实现均「只提示、不拦截」。
  - 判定：设计上本就没有强制闸门 → NOT_APPLICABLE 成立，**不是把真实越权误判为不适用**。
- **V4c API token 独立存活判 NOT_APPLICABLE（正确）**：
  - `docs/SECURITY.md:153` 边界栏原文「**与 Cookie 会话并存**」；`:379`「按 id 吊销」。
  - `session.go:669-698` `RevokeAll` 仅遍历/删除 `sessionsBucket`，不含 token bucket。
  - 判定：token 是独立长期凭据，改密吊销会话不动 token 属既定语义 → NOT_APPLICABLE 成立。
- **未发现**真实 fail-open/越权被误判为 NOT_APPLICABLE。V3a 的 `ApplyCredentialSnapshot` 返 false 路径报告如实记为「未构造出可利用场景 / 未做穷尽性竞态证明」，未包装成 NOT_APPLICABLE 或 PASS 证据，处理诚实。

结论：两处 NOT_APPLICABLE 均有文档修订原文 + 代码事实双重支撑，无防误判红线触发。

## 3. 未验证项诚实性（红线）—— PASS

**命令**（read V5a/V4d/静态口径原文 + 源码）：
```
read .agents/verify/credential-sighup-redteam-r75.md (L248–258, L264–277, L305–318)
read cmd/kored/admin_password.go (L494–535)
```

**退出码**：0。

**关键输出**：

- **V5a 低权降权失败 → 如实 NOT VERIFIED**（L277）：原文「**判定：NOT VERIFIED（harness 限制，非漏洞结论）**……`setpriv` 降权到 nobody(65534) 被内核拒（setresuid 失败），`su`/`runuser` 需 root，本轮无法真实模拟低权用户……**不把『未验证』包装成 PASS 或 VULN**」。附 rc=127、`su` 认证失败 rc=1、`runuser` 非 root 不可用 rc=1 原始输出。未包装成任何实测结论。
- **静态口径明确免责**（同段）：「静态口径（**仅陈述代码事实，不冒充实测**）：`admin_password.go:494-535 atomicWrite0600` 以 `Chmod(0600)` 保护新哈希文件……未发现显式 UID/属主校验逻辑」。独立核对 `admin_password.go:494-535`：确为 CreateTemp→Chmod(0600)→Sync→rename→目录 fsync，无 UID 校验——报告陈述与代码一致，且明说非实测。
- **V4d 竞态 → 采样级、非形式化**（L258）：「判定：PASS……如实标注：这是 **50ms×50 采样级证据、非形式化无竞态证明**」。未夸大为形式化证明。
- §6 L316 将三项再次列入「限制与未验证项（不夸大）」。

结论：无一项被包装成实测/PASS/VULN，红线未触发。

## 4. 只读源码锚点核对 —— PASS

**命令**（read 逐字核对；工作树与 HEAD 的被测文件一致）：
```
read cmd/kored/admin_password.go L91–123 / L365–386 / L445–454 / L494–535 / L126–169 / L373–386 / L404–419
read cmd/kored/serve_signals.go L11–30 / L34–51
read cmd/kored/config.go L59–77
read internal/core/config/reload.go L72–88 / L160–219
read internal/core/httpapi/middleware.go L65–68
read internal/core/auth/session.go L669–698 / L250–264
read cmd/kored/credential_format.go L32–61
```

**退出码**：均 0。

**关键输出（锚点逐字一致）**：

- `admin_password.go:110` `writeAdminCredentialHash(path, hash, true)` → `:117 consumeAdminResetCredential(path, stderr)` → `:445-454` `coreconfig.Load(FlagPath: path)` 取 `snap.Paths.StateDir` → `consumeInitialAdminCredential(stateDir)`；`:414-419` `os.Remove` 失败仅告警（warn-only fail-open）。报告 L45/L112 引用准确。
- `admin_password.go:373-386` `initialAdminCredentialPathFn` 仅 `filepath.Join(base, "initial-admin-credential")` + legacy 分支，无越界删除 → 支撑 V2b 穿越判定。
- `serve_signals.go:11-30` 收到 `signals.Reload()` → `cfg.reload()` → `applyAuthCredential`；`:34-51` `if !mgr.ApplyCredentialSnapshot(hash, mustChange) { return }` 之后才 `mgr.RevokeAll()`。**返回 true 才吊销**这一逻辑逐字成立 → 支撑「无变化不踢会话」与 V3 说明。
- `config.go:59-77` `reload()` 失败保留旧快照、成功替换快照；`reload.go:72-88 mergeAuth` 仅热更 `session_ttl`/`admin_password_hash`/`must_change_password`；`reload.go:160-219 coldChanged` 含 `server.addr`/`paths.*` → 支撑 V3c 冷字段夹带判定。
- `middleware.go:65-68` 仅 `notePasswordHint(w)` → 支撑 V4b。`session.go:669-698 RevokeAll` 仅删 sessions bucket → 支撑 V4c。`session.go:250-264` `changed := m.passwordHash != hash || m.mustChange != mustChange` 覆盖二维 → 支撑 V3a 静态说明。
- `credential_format.go:32-61 migrateInitialAdminCredential` 生成 `.legacy`（0600）→ 支撑 informational #2。

**零 diff 独立复核**：
```
git diff --stat 291878f e880efc -- cmd/ internal/ pkg/ go.mod go.sum   → 0 行
git diff --name-only 291878f e880efc   → 仅 6 个 .agents/verify/*.md（无代码/配置/脚本）
```
退出码 0；代码与 `e880efc` 零 diff 成立。

**声明**：运行态数值未独立重放，采信原始证据 + 源码锚点 + 逻辑自洽复核（harness 已删，见第 6 项）。

## 5. 可补测项（尽力而为）—— PASS（环境限制，保留 NOT VERIFIED）

**命令**（只读探测本轮环境）：
```
id; id -u; command -v setpriv
setpriv --reuid=65534 --regid=65534 --clear-groups /usr/bin/id; echo rc=$?
command -v su; command -v runuser; [ "$(id -u)" -eq 0 ] && echo ROOT || echo NOT_ROOT
```

**退出码/关键输出**：
```
uid=1000(pt) gid=1000(pt) ...   → uid=1000，NOT_ROOT
setpriv: setresuid 失败: 无效的参数   → setpriv_rc=127
su=/usr/bin/su  runuser=/usr/sbin/runuser（均需 root）
```

**结论**：本轮环境与红队一致（uid 1000 非 root，`setpriv` rc=127、`su`/`runuser` 需 root），**无法补测 V5a 低权 CLI 触发**，如实保留 NOT VERIFIED，不勉强、不伪造。V4d 更大并发窗口同理：隔离实例已删且非强制项，不重放，保持报告「采样级、非形式化」口径。**环境限制已核实，与报告描述吻合**。

## 6. 隔离与清理 —— PASS

**命令**：
```
cd .../kore-pl && [ -e .redteam-r75 ] && echo EXISTS || echo ABSENT
ps -eo pid,args | grep '[k]ored' | grep -i redteam
curl -s -o /tmp/hz.out -w 'HTTP=%{http_code}\n' http://127.0.0.1:8787/-/healthz; cat /tmp/hz.out
stat -c '%y %s %n' .kore-local.yaml bin/kored
git status --short -- bin/kored
cd kore 后 find internal cmd -name session.go 等只读探锚
```

**退出码/关键输出**：
```
.redteam-r75 → ABSENT (expected)                       harness_check_rc=0
redteam kored 进程 → 仅匹配本条 bash 命令行本身，无真实 redteam kored serve 进程
healthz → HTTP=200  {"status":"ok"}                     curl_rc=0
.kore-local.yaml mtime=2026-11-25 20:15:44 +0800        （远早于 2026-11-30 红队轮次，未变）
bin/kored mtime=2026-11-30 02:40:52 size=13496482       与报告「02:40 既有产物」吻合，本轮未改写
git status --short -- bin/kored → 空（受版本控制且无改动）
```

结论：harness 目录不存在、无残留 redteam 进程、8787 健康、主配置 mtime 未变、宿主 `bin/kored` 未改写。只读目录/诱饵随 harness 整目录删除而无法残留。**未触碰主实例运行态资产**。

## 7. git 合规 —— PASS

**命令**：
```
git rev-parse HEAD
git show --stat --format='%H%n%an <%ae>%n%s%n%b' a4c4ff5
git rev-parse a4c4ff5^ ; git tag --points-at a4c4ff5 ; git tag --points-at 291878f
git branch -r --contains a4c4ff5
git status --short
```

**退出码**：均 0。

**关键输出**：
```
HEAD = a4c4ff51d8ce3984205c407497258ec78369a1fa        （报告 commit 即 HEAD，未被覆盖）
a4c4ff5^ = 291878ffa6719f67d3e4ef8371b068ef4463cbbd    （父=被测 SHA，链正确）
subject = [agent:cred-sighup-redteam] docs(verify): v0.1.11 凭据生命周期+SIGHUP 对抗复核
Signed-off-by: pengtang1024 <pengtang1024@qq.com>        （DCO 齐）
stat = 1 file changed, 355 insertions(+)
       .agents/verify/credential-sighup-redteam-r75.md   （单文件、355 行，符合）
tag --points-at（两 commit 均空）                        未打 tag
git branch -r --contains a4c4ff5（空）                   未 push 到任何远端跟踪分支
git status --short（M scripts/usability-pending.txt + 多个 ?? 他人/未跟踪产物）
```

报告 commit 严格符合「单文件 355 insertions + DCO + `[agent:cred-sighup-redteam]` 前缀」；HEAD 未被覆盖、未 push/tag。他人 dirty（`scripts/usability-pending.txt` 等）本轮**原样未动**，本 verifier 未暂存/提交任何他人文件。

## 8. G-30 明文 —— PASS

**命令**：
```
bash scripts/secret-check.sh .agents/verify/credential-sighup-redteam-r75.md; echo rc=$?
make secret-check
grep -nE '(ADMIN_PASSWORD|MYSQL_PWD|REDIS_PASSWORD|REDISCLI_AUTH|KORE_MYSQL_PASSWORD|PASSWORD)=[^ ]' <报告>
grep -nE 'RedTeam-|P2-[A-Za-z0-9]+-|Sentinel' <报告>
```

**退出码/关键输出**：
```
单报告 secret-check → secret-check: 0 FAIL / 1 处匹配（占位写法 / grep 正则模式均合规，0 WARN）  rc=0
make secret-check   → secret-check: 0 FAIL / 44 处匹配（5 WARN，均为他人报告 grep 模式片段）  rc=0
口令赋值模式 grep → NONE（报告口令仅 P1/P2/***，无真实明文）
```

报告 §8 L349 自述「0 FAIL / 44 处匹配 / 5 WARN」与 verifier 实跑**逐字吻合**，WARN 如实标注为他人报告中的 grep 正则模式片段（非凭据）。G-30 通过。

---

## 结论与 BLOCKED 原因

**总评 PASS。** 八项验收全部一致，红队「PASS（0 个可利用漏洞）」结论成立并可采信。

- **BLOCKED 原因：无。** 未发现：内部不自洽、真实 fail-open/越权误判为 NOT_APPLICABLE、未验证包装成实测、源码锚点不符、git 越界（add . / amend / reset / force / push / tag）、清理遗漏、G-30 明文。
- 三项未验证/限制（V5a 降权、V4d 竞态采样级、ApplyCredentialSnapshot 返 false fail-open）均由红队如实标注，本 verifier 复核一致，不升级为 PASS、不降级为 VULN。
- 本轮唯一写入产物为本验收报告；精确 add + `git commit -s -m "[agent:cred-sighup-verifier] docs(verify): 凭据+SIGHUP 红队 r75 独立验收 PASS" -- <本文件>`；只 commit，不 push/tag。
