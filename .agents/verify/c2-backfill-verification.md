> 状态: 冻结证据 · G-09 独立验收（verifier=c2-verifier，独立于 c2-backfill）
> 里程碑: M0–M5 / R0
> 被测: commit `5468a61`（c2-backfill 对 `docs/FEATURE-GAP-BACKLOG.md` 的 C2 口径订正）
> 任务: team task `task-397`（revision 1 → claim 后 revision 2）
> 结论: **总评 PASS**（6 项逐条通过；1 条非阻断观察见 §7）

# C2 回填独立验收报告（G-09）

## 1. 目的与独立性

按 task-397 要求，以独立 verifier 身份（非 c2-backfill、不复用其结论）对 commit `5468a61` 的 backlog C2 口径订正做**只读复核**。核心三件事：① 回填数字与一手证据**逐字一致**；② **严格不夸大**——任何把「本地 mock CA 真签发」写成「生产 CA 真签发完成 / 真机签发完成 / C2 完全闭环」的表述一律 BLOCKED；③ 门禁与 git 归属达标。

全程只读复核被测文件（backlog 原文、两份一手报告、两份 commit 元数据），唯一写域为本报告 `.agents/verify/c2-backfill-verification.md`；未碰 8787 / `.kore-local-*` / 宿主；未联网；未打印任何密钥；临时目录（`git archive HEAD` 干净树）同一次调用内删净。

工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`。

## 2. 逐项复核结论（命令 + 退出码 + 关键输出）

### 项 1 — commit 精确单文件 / DCO / 未 push-tag / HEAD / 他人 dirty 原样 — PASS

命令与退出码：

- `git rev-parse HEAD` → `5468a61ebc6efffec89a53eb2df96f74150368fb`，exit 0 → HEAD 精确等于被测 commit。
- `git show --stat --oneline 5468a61` → `1 file changed, 9 insertions(+), 8 deletions(-)`，exit 0。
- `git diff-tree --no-commit-id --name-only -r 5468a61` → 仅 `docs/FEATURE-GAP-BACKLOG.md`，exit 0。
- `git diff-tree --no-commit-id --numstat -r 5468a61` → `9	8	docs/FEATURE-GAP-BACKLOG.md`，exit 0（9+/8- 与任务卡一致）。
- `git log -1 --format='%B' 5468a61 | grep -i '^Signed-off-by:'` → `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`，grep exit 0 → DCO 齐全；author 与 committer 均为 `pengtang1024 <pengtang1024@qq.com>`。
- `git tag --contains 5468a61` / `git tag --points-at HEAD` → 空，exit 0 → 未打 tag。
- `git merge-base --is-ancestor 5468a61 origin/main` → exit 1（**不在** origin/main 祖先链）；`git log --oneline origin/main..HEAD` 显示 `5468a61`、`7a8d8b6`、`c4c7f30` 三个本地提交领先 origin/main → 未 push。
- 他人 dirty 原样：`git status --short` 显示 ` M scripts/usability-pending.txt` 及一批 `?? .agents/verify/*`、`.gocache-kore-01{4,5,6,7}/`、`data/`、`dist/` 等；`git diff-tree --name-only 5468a61 | grep -E 'scripts/usability-pending.txt|\.agents/|\.gocache|data/|dist/'` → grep exit 1（被测 commit 未触碰任何 dirty 路径）。`sha256sum scripts/usability-pending.txt` = `2eb88750dec92735ee53b9f437678575a1eb23cf1f4ff217a84524832904bc28`（仅留痕比对，未改动）。

### 项 2 — 一手证据锚点逐字核对 — PASS

锚点提交存在性：`git cat-file -e c4c7f30^{commit}` exit 0；`git cat-file -e 7a8d8b6^{commit}` exit 0；`git rev-parse --short` 分别得 `c4c7f30` / `7a8d8b6`，与回填文档引用一致。

一手报告原文（`grep -nE` 逐行取证）：

- `.agents/verify/ssl-acme-local-live.md`（commit `c4c7f30`，`wc -l` = **175** 行）：L27 `SAN=acme.test` / `now+90d`；L83 `http://127.0.0.1:38987/directory`（仅回环）；L96 `ssl.acme.builtin.issue` 真协议帧；L101-104 返回 JSON `days_left:90` / `chain_length:2`；L114-119 `confirm=false` → `err=&{E_INVALID ...}` + `find ... → 0 个`；L125-130 六项 PASS 原文，含 `SAN=DNS:acme.test` / `issuer=CN=Kore Test Intermediate CA` / `ecdsa-with-SHA256` / `openssl verify -partial_chain ... : OK`（exit 0）/ `ssl.list` 的 `source=acme` / `chain_length=2` / `days_left=90` / `self_signed=false`；L132 `serial=33630FEAF3D28A8B`，指纹与 `ssl.list` **逐字节一致**。
- `.agents/verify/ssl-acme-local-verification.md`（commit `7a8d8b6`，`wc -l` = **204** 行）：L7 总评 **PASS（7/7 项通过）**；L80 `days_left=90` / `chain_length=2` 原样；L95 微小观察 **42 B**（任务卡 9,291,422 B vs 报告 9,291,380 B，非阻断 build ID 浮动）；L103 `serial=33630FEAF3D28A8B` 与 `ssl.list` 逐字节一致；L104 `ecdsa-with-SHA256`；L105 `issuer=CN=Kore Test Intermediate CA`；L106 90 天算术；L107 `SAN=DNS:acme.test`；L109 `openssl verify -partial_chain ... OK`；L127 `source=acme`/`chain_length=2`/`days_left=90`/`self_signed=false`；L130 六项 PASS；L142 `confirm=false`→`E_INVALID`+0 文件；L204 总评 PASS。

回填文档 `docs/FEATURE-GAP-BACKLOG.md` 逐字符串计数（`grep -cF`，均 ≥1）：`acme.test`=3、`链长 2`=2、`90 天`=3、`33630FEAF3D28A8B`=3、`ecdsa-with-SHA256`=3、`DNS:acme.test`=3、`CN=Kore Test Intermediate CA`=1、`openssl verify -partial_chain`=3、`source=acme`=1、`self_signed=false`=1、`chain_length=2`=1、`days_left=90`=1、`fingerprint`=4、`confirm=false`=3、`E_INVALID`=4、`PASS 7/7`=4、`42 B build ID 浮动`=2。所有数字与一手报告**逐字一致**，无四舍五入、无改写、`serial` 大小写与报告原文一致（大写 16 进制）。

### 项 3 — 【红线】无夸大达成式表述 — PASS

命令：对 `docs/FEATURE-GAP-BACKLOG.md` 全文 `grep -c` 四个禁用短语：

- `生产 CA 真签发完成` = 0；
- `真机签发完成` = 1，唯一命中在 L52 `…不得据此写成生产 CA 真机签发完成。`（**否定语境**，明确禁止这样写）；
- `C2 完全闭环` = 1，唯一命中在 L280 `…不得写成「C2 完全闭环」；`（**否定语境**）；
- `真签发已达成` = 1，唯一命中在 L280 `本地回环独立 mock CA 真签发已达成（一手）`（**正确限定为本地 mock CA**，且紧跟生产 CA 未达成的边界）。

否定/边界标记计数（均 >0）：`仍挂起`=5、`均未做`=2、`不得写成`=1、`不得据此写成`=1、`生产 CA 真机`=7、`不等于生产`=1、`EAB`=4。L52 `未证边界` 明列生产 CA（Let's Encrypt）签发、可信链、CA 风控/限流、DNS 解析/防火墙、公网域名 HTTP-01、EAB、8787/UI 截图**仍未做**；L280 §5 第 3 条同口径并写「不得写成 C2 完全闭环」。

状态口径四处一致（§2 标题 L47、§2 状态 L53、§4 三处 L275/L278/L280、§5 第 3 条 L311）均为「离线 mock + 本地回环独立 CA 真签发均 PASS（一手），生产 CA 真机仍挂起」。§2 C2 标题原文：`### C2 — ACME 真机签发未验证 【硬证据 · 离线 mock + 本地回环独立 mock CA 真签发均已验（一手），生产 CA 真机仍挂起】`。判定：**未触发红线，不 BLOCKED**。

### 项 4 — 改动范围（逐 hunk） — PASS

`git show 5468a61 -- docs/FEATURE-GAP-BACKLOG.md | grep '^@@'` → 4 个 hunk：`@@ -44,12 +44,13 @@`、`@@ -271,12 +272,12 @@`、`@@ -307,7 +308,7 @@`、`@@ -335,4 +336,4 @@`，分别对应 §2 C2 标题/正文、§4 第 1 期三处、§5 第 3 条、§5 门禁记录——正是任务卡允许的 C2 相关 + 门禁记录。逐 hunk 增减：`+4/-1`、`+3/-2`、`+1/-1`、`+1/-1`，合计 9+/8-。

C1/C12/C15 结论字节未变：对 `git show 5468a61^:...` 与 `git show 5468a61:...` 逐字符串比对，`C1 本机真机数据面闭环 PASS（task-126，waf-ruleadd-live.md）`、`C15 本机复跑 21 段全绿 PASS（task-124，selfupdate-final-gate.md）`、`C12 能力已交付 + 隔离验收 PASS（…c12-prod-vm-verification.md 总评 PASS 且宿主零写入成立）`、`C1：**已达成（数据面）**`、`C15：**已达成** —— 4 段 FAIL 全修复` 六项 old=True/new=True 全部 OK。§6/G-11 未碰：`## 6` old_count=0/new_count=0，`VISION` 6→6，`G-11` 39→39。PLUGIN-MATURITY.md 未改：`git diff-tree --name-only 5468a61 | grep -c 'PLUGIN-MATURITY'` = 0（grep exit 1 表示不在改动文件里）；diff 中出现的 6 处 `PLUGIN-MATURITY`/`VISION`/`G-11` 提及均为 C2 行内「PM 原文不在本文件写域、未改，仅在此同步口径」说明，非对该文件的编辑。

### 项 5 — 门禁复跑 — PASS

- `bash scripts/docs-check.sh` → exit 0，输出 `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`。WARN 为 11 份**行数越界**既有文档（`docs/CORE.md:449`、`DATA-MODEL.md:440`、`DESIGN-REDUCTION.md:461`、`DETAIL.{md,de,en,es,fr,pt,ru}.md:58`、`SECURITY.md:550`），**不含** `docs/FEATURE-GAP-BACKLOG.md`；另有 2 份逐条登记豁免（PLUGIN-PROTOCOL.md、SIGNING-KEY-SOP.md）。
- 干净树对照：`git archive HEAD | tar -x` 到 `mktemp -d /tmp/kore-clean-XXXXXX`，在该树跑同一 `docs-check.sh` → 同样 `5 pass, 1 warn, 0 fail` / `行数越界 11 份`；两树 `行数越界:` 文件集合 `diff` 为空（exit 0）→ WARN **非本次引入**。临时目录同一次调用内 `rm -rf`，`test ! -d` exit 0，无残留。
- `bash scripts/secret-check.sh docs/FEATURE-GAP-BACKLOG.md` → `secret-check: 0 FAIL / 0 处匹配（占位写法 / grep 正则模式均合规，0 WARN）`，exit 0。
- `git diff --check` → 无输出，exit 0。

### 项 6 — 报告行数与行数 WARN — PASS（附非阻断观察）

`wc -l docs/FEATURE-GAP-BACKLOG.md` → **339**，落在 docs 期望的 **100–400** 区间内；实测 11 份越界 WARN 不含本文件 → **未新增行数 WARN**。一致性细节见 §7 观察。

## 3. 关键证据汇总

| 项 | 结论 | 核心证据 |
|---|---|---|
| 1 | PASS | HEAD=5468a61；单文件 9+/8-；DCO 齐全；未 push/tag；他人 dirty 未触碰 |
| 2 | PASS | c4c7f30/7a8d8b6 cat-file 存在；两份报告 175/204 行；17 类锚点逐字一致 |
| 3 | PASS | 禁用短语均在否定语境或本地限定；四处状态口径一致；生产 CA 全标挂起 |
| 4 | PASS | 4 hunk 全 C2+门禁；C1/C12/C15 字节不变；PLUGIN-MATURITY/VISION/G-11/§6 未碰 |
| 5 | PASS | docs-check 5p/1w/0f exit0；干净树 WARN 集合相同；secret-check 0 FAIL；diff --check 静默 |
| 6 | PASS | 339 行 ∈ [100,400]；无新增行数 WARN |

## 4. 红线判定

未发现任何把「本地 mock CA 真签发」升级为「生产 CA 真签发完成 / 真机签发完成 / C2 完全闭环 / Let's Encrypt 真签发已达成」的**达成式**表述；三处字面命中均为明确否定或本地限定语境。**不触发 BLOCKED**。

## 5. Git 归属（本报告）

本唯一写域新文件 `.agents/verify/c2-backfill-verification.md`，精确 `git add .agents/verify/c2-backfill-verification.md` + `git commit -s`，提交信息前缀 `[agent:c2-verifier] docs(verify):`；不 push、不 tag。被测文件未改动。

## 6. 复现命令清单（集中）

```
git rev-parse HEAD
git show --stat --oneline 5468a61
git diff-tree --no-commit-id --name-only -r 5468a61
git diff-tree --no-commit-id --numstat -r 5468a61
git log -1 --format='%B' 5468a61 | grep -i '^Signed-off-by:'
git tag --contains 5468a61 ; git tag --points-at HEAD
git merge-base --is-ancestor 5468a61 origin/main ; git log --oneline origin/main..HEAD
git cat-file -e c4c7f30^{commit} ; git cat-file -e 7a8d8b6^{commit}
grep -nE '<锚点正则>' .agents/verify/ssl-acme-local-live.md .agents/verify/ssl-acme-local-verification.md
grep -cF '<锚点>' docs/FEATURE-GAP-BACKLOG.md
grep -c '生产 CA 真签发完成|真机签发完成|C2 完全闭环|真签发已达成' docs/FEATURE-GAP-BACKLOG.md
git show 5468a61 -- docs/FEATURE-GAP-BACKLOG.md | grep '^@@'
bash scripts/docs-check.sh
bash scripts/secret-check.sh docs/FEATURE-GAP-BACKLOG.md
git diff --check
git archive HEAD | tar -x -C "$TMP"   # 干净树 WARN 对照，用完 rm -rf
wc -l docs/FEATURE-GAP-BACKLOG.md
```

## 7. 非阻断观察

- **自报行数滞后 1 行**：`docs/FEATURE-GAP-BACKLOG.md` 门禁记录行自述「本文件 338 行」，实测 **339 行**（parent 版 338 行自报=实测 338；本次 9+/8- 净 +1 行后实际 339，但自报文字仍留 338）。该文本行本身在本次 diff 中未改（old/new 均为「本文件 338 行」），属**订正时未同步自报数字的滞后**，非数字夸大/红线问题、不影响 100–400 区间判定与门禁（本文件不在 WARN 名单）。如实记录，供 c2-backfill 或后续维护者按需订正；本 verifier 不改被测文件。
- 42 B build ID 浮动已在 task-395 独立验收报告（L95）逐字记录为非阻断观察，本次复核一致。

---

总评：**PASS**。6 项逐条通过；红线未触发；唯一非阻断观察为自报行数滞后 1 行（338→实际 339）。
