# V5a 低权降权补测独立验收报告 — credential-v5a-live-verification

- 验收者：`cred-v5a-verifier`（G-09 独立 verifier，≠ implementer，未复用 `cred-v5a-redteam` 结论）
- 日期：2026-11-30（Asia/Shanghai）
- 任务卡：`task-427`（只读复核）；被测 commit `5be18de`；被测报告 `.agents/verify/credential-v5a-live-r77.md`（194 行）
- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`
- 被测二进制：`bin/kored` sha256 `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（未重建）

> **运行态证据口径（诚实声明）**：被测 harness（`.v5a-r77/` 三隔离实例）及一次性脚本已由执行方删除，**本轮未伪造、也不重放运行态改密实测**。下列六维中，场景 A/B/C 的 rc / stderr / 哈希 / 登录码等**运行态数值采信原始报告证据 + 源码锚点 + 逻辑自洽核验**，本 verifier **未独立重放**。可安全补跑的无害只读探测（源码 grep、`make secret-check`、8787 healthz、运行态资产 sha/mtime、残留进程/端口、git 元数据）已由本 verifier 独立执行，命令 + 退出码 + 关键输出逐项贴于下。

## 总评：**PASS**

六维全部通过，无 BLOCKED 触发项（场景 A 拒绝链成立、场景 B 口径如实且未夸大未掩盖、无口令明文、git 无越界、清理无遗漏）。仅发现一处**非阻断、无害的时点漂移**：`make secret-check` 当前为 `0 FAIL / 46 处匹配 / 5 WARN`，报告记录的是当时 `0 FAIL / 44 处匹配 / 5 WARN`——差额 2 处来自报告提交后其它 verify 文档新增的合规占位匹配，FAIL/WARN 判定完全一致，不影响 G-30 结论。

---

## 维度 1 · 报告内部自洽 — PASS

逐字核对 `credential-v5a-live-r77.md`：

- §0 总评表 5 行与 §5 判定、§6 回读、文首一句话判定一致：
  - `PASS（默认防护下不能）→ VERIFIED`（§0 行14）≡ §5 第173行 `V5a：PASS（VERIFIED）` ≡ §0 第20行一句话判定 ≡ §5 第173行复述。
  - 「误配边界……**不判默认部署 VULN**」（§0 行16）≡ 场景 B 判定口径（行129）≡ §5 第175行。
  - `secret-check 0 FAIL`（§0 行17）≡ §6 第179行。`清理回读`（§0 行18）≡ §6 第180–193行。
- 五组命令/退出码/输出齐全：
  - 基线 `[1]`（§3 行49–73）：rc=0、`login_P2=200` / `login_P1=401`、`config re-opened mode=644`。
  - 场景 A（行75–97）：rc=2、stderr、哈希前后、登录断言齐全。
  - 场景 B（行99–129）：rc=0、哈希 `vQG→81t`、config `600 nobody:nogroup`、`P3B=200/P2B=401` 齐全。
  - 场景 C（行131–144）：rc=2、stderr、`hash_unchanged=YES`、`P3C=401` 齐全。
  - 复核 `[5]`（行146–160）：rc=0、`login_P4=200`、`login_P3_rejected=401` 齐全。
- 每组均含「命令代码块 + 退出码注释 + 关键输出块」，无缺组、无相互矛盾的数值。

## 维度 2 · 场景 A 拒绝链正确（重点）— PASS

报告记录（未独立重放，采信原始证据）：默认防护 `config 644 / 配置目录 755 pt 属主 / state 700` 下 nobody 执行 `--set --stdin` → rc=2；stderr `写入配置失败: 创建临时文件失败: open <iso>/a/.kored-admin-*.tmp: permission denied`；`hash_before`=`hash_after`=`pbkdf2-sha256$600000$gPu`（`hash_unchanged=YES`）；`login_P2_still=200`、`login_P3_new=401`。

源码锚点（本 verifier 独立 read，逐行核对）：

- `cmd/kored/admin_password.go:461-468` `func adminPasswordConfigPath(flagPath string) (string, error)`：`coreconfig.ResolvePath(flagPath)` → `filepath.Abs` → `filepath.Clean`，确为「解析 `--config`/`KORE_CONFIG` 并归一绝对路径」，写回目标是配置文件路径。
- `cmd/kored/admin_password.go:632-645` `func writeAdminCredentialHash(path, hash string, mustChange bool) error`：upsert hash/initialized/must_change_password 后 `return atomicWrite0600(path, doc)`。
- `cmd/kored/admin_password.go:494-535` `func atomicWrite0600(path, content string) error`：`dir := filepath.Dir(path)`（**即 config.yaml 所在目录，非 state_dir**）→ `os.MkdirAll(dir, 0o700)` → 行500 `os.CreateTemp(dir, ".kored-admin-*.tmp")`，行501-503 失败即返回 `fmt.Errorf("创建临时文件失败: %w", err)` → 行511 `f.Chmod(0o600)` → 行515 `WriteString` → 行519 `Sync` → 行526 `adminRenameFile(tmp, path)`。
- `cmd/kored/admin_password.go:40` `adminRenameFile = os.Rename`，报告 `os.Rename` 表述正确。

一致性判定：默认目录 755 且 pt 属主 → nobody 在行500 `CreateTemp` 即被目录写权限拒绝 → 返回文本「创建临时文件失败: ... permission denied」与报告逐字一致 → rc=2 与「哈希不变/新口令 401」逻辑闭合。拒绝链成立，报告未误判为 VULN。**PASS**。

## 维度 3 · 场景 B 误配口径无夸大 + 场景 C 对照（红线）— PASS

- 场景 B（行99–129，未独立重放，采信原始证据）：配置目录 777 + state 777，nobody `--set` rc=0、config 变 `600 nobody:nogroup`、哈希 `vQG→81t`、`P3B=200/P2B=401`。报告在行129 与 §5 行175 **明确、如实**记为「**配置错误前提下的行为**，配置父目录 world-writable 时可原子替换 config.yaml」，并**明确「不据此判默认部署 VULN」**，理由为默认 config 0600 + 父目录不可写（场景 A 已证）。**既未包装成默认部署漏洞，也未掩盖不记**——红线两端均未触碰。
- 默认 state_dir 属主 kored 且 0700 的前提在报告中与「state_dir 与改哈希无关」的机制澄清（行45）一致，未与场景 B 的 777 混淆。
- 场景 C（行131–144）：仅 state 777、配置目录仍 755 pt 属主 → rc=2、同一 `创建临时文件失败: ... permission denied`、`hash_unchanged=YES`、`P3C=401`，与 B（配置目录 777→rc=0）形成精确对照，坐实边界是**配置父目录写权限**而非 state_dir。B/C 口径一致。**PASS**。

## 维度 4 · 绕过成因诚实 + 口令脱敏 — PASS

- 报告行24、§1 明确 r75 `NOT VERIFIED` 成因为「属主 pt（uid=1000）直接 `setpriv --reuid=65534 ...` 被内核拒（`setpriv: setresuid 失败: 无效的参数`，rc=127），`su`/`runuser` 需 root，故当时无法构造低权进程——**这是 harness（测试工具链）限制，不是产品结论**」。独立核对 r75 报告第277行原文确为 `判定：NOT VERIFIED（harness 限制，非漏洞结论）` + `setresuid 失败`，成因转述逐字吻合。
- 本轮绕过方式如实记录（行26、行28–33）：`dsh-root` 先提权到 root（`dsh-root id` rc=0 → uid=0）再由 root `setpriv` 降 nobody（rc=0 → uid=65534），stdin 经 `dsh-root` 透传、`cat` 二进制可读等前置均贴命令+退出码。
- `dsh-root` 只读审计日志警告（行35–37）如实记录：`/home/pt/.local/state/dsh/root-exec.log: 只读文件系统` 与 `dsh-root: 警告: 无法写入审计日志`，并说明「不影响命令执行与退出码透传、stderr 引用已剔除该两行噪声」。独立核对 `/home/pt/.local/bin/dsh-root:65` 确有 `printf 'dsh-root: 警告: 无法写入审计日志 %s\n' ... >&2`，文字吻合、成因诚实。
- 口令脱敏：全文（grep `P1|P2|P3|P4|password|口令|secret|token|ADMIN_PASSWORD|MYSQL|REDIS`，35 命中）中口令一律 `P1`/`P2`/`P3`/`P4`/`P2B`/`P3B`/`P3C` 指代，哈希仅前缀 `pbkdf2-sha256$600000$gPu`/`$vQG`/`$81t`，无明文口令、无完整哈希。`make secret-check` 独立跑 0 FAIL（见维度 5）。**PASS**。

## 维度 5 · 门禁与清理 — PASS

本 verifier 独立执行（只读/无害探测）：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `make secret-check` | 0 | `secret-check: 0 FAIL / 46 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`；5 条 WARN 均为既有 verify 文档的 grep 正则片段（非凭据）。注：报告记 44 处，差额 2 为报告提交后其它 verify 文档新增的合规占位，FAIL/WARN 判定不变 |
| `curl -s -o /dev/null -w '%{http_code}\n' --max-time 5 http://127.0.0.1:8787/-/healthz` | 0 | `200` |
| `stat -c '%y \| %s \| %a' .kore-local.yaml` | 0 | `2026-11-25 20:15:44.752489766 +0800 \| 1734 \| 600`（与报告 `LOCAL_YAML_BEFORE/AFTER` 逐字一致） |
| `sha256sum .kore-local.yaml` | 0 | `9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e`（与报告 BEFORE/AFTER 一致） |
| `sha256sum bin/kored` | 0 | `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（未变） |
| `[ -e .../kore-pl/.v5a-r77 ]` | — | `GONE` |
| `[ -e .../kore-pl/.v5a-r77-run.sh ]` | — | `GONE` |
| `ps -eo pid,user,args \| grep -E '5347[789]\|v5a-r77' \| grep -v grep` | 0 | `NONE`（无残留隔离服务进程；`kored` 主进程未列入，见下） |
| `ss -ltnp \| grep -E ':5347[789]\b'` | 0 | `NONE`（隔离端口 53477/53478/53479 均未监听） |

运行态资产 mtime / sha / healthz / harness 清理回读全部与报告 §6 一致；本轮未触碰主实例运行态配置。**PASS**。

## 维度 6 · git 合规 — PASS

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `git show --stat --format=fuller 5be18de` | 0 | 单文件 `.agents/verify/credential-v5a-live-r77.md \| 194 +++++…`，`1 file changed, 194 insertions(+)`；首行 `[agent:cred-v5a-redteam] docs(verify): V5a 低权降权补测实测（dsh-root 提权→降权）`；`Signed-off-by: pengtang1024 <pengtang1024@qq.com>` |
| `git rev-parse 5be18de^` | 0 | `491679ec3e37dd05135c748768e3333141d29964`（= `491679e`，链正确） |
| `git status -sb` | 0 | `## main...origin/main [领先 1]`（ahead 1，本地未 push） |
| `git branch -r --contains 5be18de` | 0 | 空（未 push 到任何远端分支） |
| `git tag --points-at 5be18de` | 0 | 空（未打 tag） |
| `git worktree list` | 0 | 仅主工作树 1 行 `/home/pt/.../kore 5be18de [main]` |
| `git branch --list 'wt-*' 'tmp-*'` | 0 | 空（无临时分支） |
| `git status --short`（验收前） | 0 | ` M scripts/usability-pending.txt` + 多个 `??`（他人 dirty 原样保留，被测报告文件本身已随 5be18de 提交，未混入本次验收提交） |

DCO / `[agent:cred-v5a-redteam]` 前缀 / 194 insertions / 父提交 / 未 push 未 tag / 他人 dirty 原样 / 无 worktree 与临时分支残留——全部合规。**PASS**。

---

## 验收结论

**PASS**。六维逐项通过，无 BLOCKED 触发条件。被测报告对场景 A 拒绝链的判定成立且源码锚点支撑充分；场景 B 误配口径如实、未夸大亦未掩盖；绕过成因与口令脱敏诚实；门禁/清理回读一致；git 全绿无越界。

- 运行态数值未独立重放，采信原始证据 + 源码锚点 + 逻辑自洽；已贴本 verifier 独立执行的可信只读探测作为旁证。
- 唯一非阻断观察：`make secret-check` 匹配数由报告时点 44 → 当前 46（新增 2 处合规占位），`0 FAIL / 5 WARN` 判定不变。
- 本产物仅新增本报告文件，精确 `git add` + `git commit -s -m ... -- <精确路径>`，不 push / 不 tag；未改他人 dirty，未触碰任何运行态资产。
