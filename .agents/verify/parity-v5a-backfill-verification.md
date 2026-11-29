# §13.4 V5a 口径回填独立验收报告 — parity-v5a-backfill-verification

- 验收者：`parity-v5a-verifier`（G-09 独立 verifier，≠ implementer `parity-v5a-backfill`，未复用其结论）
- 日期：2026-11-30（Asia/Shanghai）
- 任务卡：`task-429`（只读复核）；对照任务卡 `task-428`；被测 commit `35e6409`（单文件 `docs/FEATURE-PARITY.md`，2 insertions / 1 deletion）
- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`
- 锚点报告：`credential-v5a-live-r77.md`（194 行，`5be18de`）+ `credential-v5a-live-verification.md`（100 行，`026de5d`）

> **运行态证据口径（诚实声明）**：本轮为文档口径回填的只读复核，运行态改密实测（场景 A/B/C 的 rc / stderr / 哈希 / 登录码）由前序 `5be18de` 原始报告及其独立验收 `026de5d` 坐实，本 verifier **未重放**运行态测试；本轮独立复跑的是文档逐字一致性、历史段零改动、锚点口径吻合、门禁、git 合规与隔离的可信只读探测，命令 + 退出码 + 关键输出逐项贴于下。

## 总评：**PASS**

五维逐项通过，无 BLOCKED 触发项（口径逐字一致无弱化、历史段零改动、锚点吻合、门禁全绿、git 合规隔离无越界）。

---

## 维度 1 · 口径逐字一致且无弱化 — PASS

对照 `task-428`「改为」原文，用 Python 逐字比对工作区第 251 行（§13.4 第 5 条）与 §13.3 新增锚点行（第 243 行）：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `python3` 逐字比对 L251 / L243 与 task-428「改为」原文 | 0 | `L251: exact_match=True actual_len=704 expected_len=704`，双端 sha256 `0c3d9457c8d248dff23f3e7bb7639522d997ea4b8bd744a031e2d16e68560d23`；`L243: exact_match=True actual_len=198 expected_len=198`，双端 sha256 `cb3ac54a2d977130ef23c1ba50d5a96d92b3086b860c7b8cad077b1ef5b9c428` |

九项必含要素逐一核对（均在 L251 原文中原样命中）：

- [OK] 原判 **NOT VERIFIED**（成因是 harness 限制：pt 直接 setpriv 被内核拒，非产品结论）
- [OK] 已由 round77 补测为 **PASS / VERIFIED**
- [OK] `dsh-root` 提权→`setpriv` 降 nobody 实测
- [OK] 默认防护（config 644 / 配置目录 755 pt 属主 / state 700）
- [OK] `atomicWrite0600 → CreateTemp` 处被目录写权限拒绝（rc=2）
- [OK] 哈希不变、旧口令 200 / 新口令 401，静态 0600 保护得到动态确证
- [OK] 误配 config 目录 777 时 nobody 能改哈希，如实记为「配置错误前提下的行为」且 **不判默认部署 VULN**
- [OK] 场景 C 坐实边界是配置父目录写权限，非 state_dir
- [OK] V4d 竞态 50ms×50 采样级非形式化 + ApplyCredentialSnapshot 返 false 两项仍 **不写成 PASS**

无删除 / 弱化 / 改写，诚实边界完整保留。**PASS**。

## 维度 2 · 历史段零改动 + 链接可达 — PASS

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `git diff -U0 35e6409^ 35e6409 -- docs/FEATURE-PARITY.md` | 0 | 仅两处：`@@ -242,0 +243` 插 1 行（§13.3 锚点）、`@@ -250 +251` 1 换 1（§13.4 第 5 条） |
| `python3` difflib 全行比对 parent vs 当前文件 | 0 | `parent_lines=252 current_lines=253 delta=1`；`non_equal_hunks=2`（1 insert + 1 replace，无第三处差异） |

§0（L5）、§6（L92）、§12（L174）、§13.1（L221）、§13.2（L229）、§13.4 第 1/2/3/4/6 条（L247–250、L252）逐字未动（difflib 仅报上述两处 hunk）。

两条相对链接存在可达：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `[ -f docs/../.agents/verify/credential-v5a-live-r77.md ]` 等 | 0 | `REACHABLE ...r77.md (194 lines)`；`REACHABLE ...verification.md (100 lines)` |

**PASS**。

## 维度 3 · 口径与锚点报告一致 — PASS

独立 read 两份锚点报告（194 行 / 100 行）逐条核对：

- commit 归属：`git log -1 5be18de` → `[agent:cred-v5a-redteam] docs(verify): V5a 低权降权补测实测（dsh-root 提权→降权）`；`git log -1 026de5d` → `[agent:cred-v5a-verifier] docs(verify): V5a 低权降权补测独立验收 PASS`，与卡内 5be18de / 026de5d 归属一致。
- 场景 A（r77 行 75–97）：默认防护 config 644 / 配置目录 755 pt 属主 / state 700 → nobody `--set --stdin` rc=2、`atomicWrite0600 → CreateTemp` permission denied、哈希不变、旧口令 200 / 新口令 401，判 V5a PASS/VERIFIED —— 与 §13.4 第 5 条逐字吻合。
- 场景 B（r77 行 99–129）：配置目录 777 world-writable → nobody 能改哈希，报告行 129 / 175 明确「配置错误前提下的行为」且**不据此判默认部署 VULN** —— 与 L251「误配 config 目录 777 ... 不判默认部署 VULN」吻合，**未把误配写成默认漏洞**。
- 场景 C（r77 行 131–144）：仅 state_dir 777、配置目录仍 755 pt 属主 → rc=2、哈希不变，**坐实边界是配置父目录写权限而非 state_dir** —— 与 L251「场景 C 坐实边界是配置父目录写权限，非 state_dir」吻合。
- 验收报告 `026de5d` 六维全 PASS、场景 B 红线两端未触碰、口令全文 `P1/P2/P3/P4` 指代无明文 —— 与 L251 口径一致。

**PASS**。

## 维度 4 · 门禁 — PASS

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；1414 条相对链接全可达；行数越界 WARN 存量 **11 份**不变（CORE/DATA-MODEL/DESIGN-REDUCTION/SECURITY + 7×DETAIL），`FEATURE-PARITY.md` **不在名单** |
| `bash scripts/secret-check.sh docs/FEATURE-PARITY.md` | 0 | `secret-check: 0 FAIL / 0 处匹配（占位写法 / grep 正则模式均合规，0 WARN）` —— 无明文口令 |
| `git diff --check` | 0 | 无输出 |
| `git diff --check --cached` | 0 | 无输出 |

**PASS**。

## 维度 5 · git 合规与隔离 — PASS

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `git show --stat --format='%H%n%P%n%an <%ae>%n%s%n%b' 35e6409` | 0 | `35e64094f...`；父 `026de5d4cb...`；single file `docs/FEATURE-PARITY.md \| 3 ++-`、`1 file changed, 2 insertions(+), 1 deletion(-)`；首行 `[agent:parity-v5a-backfill] docs(parity): §13.4 V5a 口径回填为 r77 补测 VERIFIED`；`Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO 齐） |
| `git rev-parse 35e6409^` | 0 | `026de5d4cb12819e76ce9fd48cffe17faccf1a83`（链正确） |
| `git branch -r --contains 35e6409` | 0 | 空（未 push 到任何远端分支） |
| `git tag --points-at 35e6409` | 0 | 空（未打 tag） |
| `git status -sb` / `git status --short` | 0 | `## main...origin/main [领先 3]`；` M scripts/usability-pending.txt` + 多个 `??`（他人 dirty 原样保留，未混入本验收提交） |
| `curl -s -o /dev/null -w '%{http_code}\n' --max-time 5 http://127.0.0.1:8787/-/healthz` | 0 | `200` |
| `stat -c '%y \| %s \| %a' .kore-local.yaml` + `sha256sum .kore-local.yaml` | 0 | `2026-11-25 20:15:44.752489766 +0800 \| 1734 \| 600`；`9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e` —— 与 `5be18de` 报告 BEFORE/AFTER 逐字一致，**未变** |
| `sha256sum bin/kored` | 0 | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（未变） |
| `[ -e .../.v5a-r77 ]` / `[ -e .../.v5a-r77-run.sh ]` | 0 | `GONE` / `GONE`（harness 与一次性脚本均无残留） |
| `ps ... \| grep -E '5347[789]\|v5a-r77'` / `ss -ltnp \| grep ':5347[789]'` | 0 | `NONE` / `NONE`（无残留隔离进程与端口） |
| `git worktree list` / `git branch --list 'wt-*' 'tmp-*'` | 0 | 仅主工作树 1 行；空（无临时 worktree / 分支） |

DCO / `[agent:parity-v5a-backfill]` 前缀 / 单文件 2+/1- / 父提交 / 未 push 未 tag / 他人 dirty 原样 / healthz 200 / 运行态 mtime+sha 未变 / harness 无残留 —— 全部合规。**PASS**。

---

## 验收结论

**PASS**。五维逐项通过，无 BLOCKED 触发项：口径与 `task-428`「改为」逐字一致（sha 双端相同、9 要素齐全），历史段零改动（仅 2 hunks），锚点 `5be18de`/`026de5d` 与场景 A/B/C、误配不判 VULN 完全吻合，门禁 0 fail，git 合规隔离无越界。

- 本产物仅新增本报告文件，精确 `git add` + `git commit -s -m ... -- .agents/verify/parity-v5a-backfill-verification.md`，不 push / 不 tag；未改他人 dirty，未触碰任何运行态资产。
- 署名：`parity-v5a-verifier`（G-09 独立 verifier，≠ implementer `parity-v5a-backfill`）。
