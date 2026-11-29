# v0.1.11 SIGHUP 口令热更实证独立验收（Round 72 / task-411）

- 角色：**独立 verifier `sighup-verify`**（G-09，implementer≠verifier，不复用 `sighup-e2e` 的结论）。
- 受验对象：commit `d3fedbd`（`.agents/verify/sighup-password-e2e-r72.md`，158 行）。
- 结论：**六维全部 PASS（证据自洽 / 代码承诺 / 声明-实测对齐 / G-30 明文 / 清理隔离 / git 合规），无 BLOCKED**。
- 口径：**只读复核**——报告是一手实证，verifier 核「报告原始输出 ↔ 源码承诺 ↔ 文件系统/git 现状」三者一致，未重跑实机、未起实例、未碰运行态资产（G-29）。
- 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`（git 根），HEAD=`d3fedbdaa25e61d409cb4e34129f8ec541602e60`。

---

## 维度 1 · 证据自洽 —— PASS

报告 §5「原始输出」块逐行核对，三重断言与对照组、PID/healthz/SIGHUP 日志断言全部有原文支撑（`grep -c` 均 =1，除日志卫生三项 =2 因正文+原始输出各出现一次）：

| 断言 | 报告原文（行号） | grep -c | 结论 |
|---|---|---|---|
| ① 新口令 P2 登录 200 | `A_NEW_P2_LOGIN=200`（报告:126） | 1 | PASS |
| ② 旧口令 P1 登录 401 | `B_OLD_P1_LOGIN=401`（报告:127） | 1 | PASS |
| ③ 旧会话 S1 审计端点 401 | `C_OLD_S1_AUDIT=401`（报告:128） | 1 | PASS |
| ③′ 旧会话 S1 system/info 401 | `C_OLD_S1_SYSINFO=401`（报告:128） | 1 | PASS |
| 对照组⑤ 不发 HUP 旧口令仍 200 | `CONTROL_NO_HUP_OLD_P1=200`（报告:136） | 1 | PASS，与「必须 HUP 才生效」一致 |
| 未重启 | `PID_FIRST=18`（:64）/ `PID_ALIVE_AFTER_HUP=YES`（:109，注明仍 18）/ `HEALTH_FIRST=200`（:65）/ `HEALTH_AFTER_HUP=200`（:110） | 各 1 | PASS |
| SIGHUP 同步日志 | `SIGHUP_SYNC_LOG=1`（报告:111） | 1 | PASS |

- ③ 非假阳性佐证：报告:69 `S1_AUDIT_PRE=200` + `NOAUTH_AUDIT_BASELINE=401`，证明端点需鉴权、SIGHUP 前带 S1 可访问；verifier 复核 `internal/core/httpapi/handlers_audit.go:110-113` 确有 `since` 必填校验（`values.Get("since")`→空则返回「缺少必填参数 since」），口径一致。
- 断言顺序（先 P2 正确登录再 P1 错口令）与源码一致：`internal/core/httpapi/handlers_auth.go:133` 首次口令错误调用 `s.captchas.Require()`，之后缺验证码走 428（`handlers_captcha.go:65` `writeError(..., http.StatusPreconditionRequired, ...)`），报告:131 把它记为「探针污染而非缺口」属实。
- 命令：`for k in A_NEW_P2_LOGIN=200 B_OLD_P1_LOGIN=401 C_OLD_S1_AUDIT=401 C_OLD_S1_SYSINFO=401 CONTROL_NO_HUP_OLD_P1=200 PID_ALIVE_AFTER_HUP=YES HEALTH_AFTER_HUP=200 SIGHUP_SYNC_LOG=1 PID_FIRST=18 HEALTH_FIRST=200 …; do grep -c "$k" …; done` → exit 0，计数见上表。

## 维度 2 · 只读复核代码承诺原文 —— PASS

逐行 `awk 'NR>=a && NR<=b {print NR": "$0}'` 回读，承诺原文与链路行号属实：

| 报告引用 | 回读结果 | 结论 |
|---|---|---|
| `cmd/kored/admin_password.go:122`「SIGHUP 即生效」 | 原文含「提示：哈希写入后向运行中的 kored 发送 SIGHUP 即生效（自动同步新哈希与 must_change 并吊销旧会话，无需重启）」；`grep -n 'SIGHUP 即生效'` → 仅 122 行 | PASS |
| `serve_signals.go:17` | `case <-signals.Reload():` | PASS |
| `serve_signals.go:27` | `applyAuthCredential(server, cfg)` | PASS |
| `serve_signals.go:34-51` | `func applyAuthCredential(...)`，`mgr.ApplyCredentialSnapshot(...)`(:43)、`mgr.RevokeAll()`(:46)、`slog.Info("SIGHUP 已同步新管理员口令并吊销旧会话", …)`(:49) | PASS |
| `internal/core/auth/session.go:255` | `func (m *Manager) ApplyCredentialSnapshot(hash string, mustChange bool) bool {` | PASS |
| `internal/core/auth/session.go:671` | `func (m *Manager) RevokeAll() (int, error) {` | PASS |
| `internal/core/config/reload.go:79-86` | `mergeAuth` 内 `AdminPasswordHash`(:79-82) / `MustChangePassword`(:83-86) 热更白名单 merge | PASS |

补充一致性：报告:93 引 `admin_password.go:114-117`「CLI 重置后消费一次性凭据」——回读 `consumeAdminResetCredential(path, stderr)` 在 :117、注释 :114-116，属实；报告:32 `cookie_secure` 必为字符串——`internal/core/config/parse.go:143-144` 用 `p.str(v, "auth.cookie_secure")` 解析、`validate.go:81` 校验，bool 会被拒，属实。
- 命令：`grep -n 'SIGHUP 即生效' cmd/kored/admin_password.go`、`awk` 各段、`grep -n 'func .*ApplyCredentialSnapshot\|func .*RevokeAll' internal/core/auth/session.go` → 全部 exit 0，命中如上。
- 未改生产代码 / ADR：本 verifier 未改任何源码（写域仅本报告），`git show --stat d3fedbd` 仅报告一个文件（见维度 6）。

## 维度 3 · 声明-实测对齐判定 —— PASS

- 旧审计未确认项关闭成立：`.agents/verify/doc-consistency-audit.md:135` 原文「**「热更即生效」是否真的成立**：目前只有代码注释证据……未做「起实例 → 改 `admin_password_hash` → **不重启**登录」实测。缺证据：一次隔离实例的 SIGHUP/热更前后登录对照（200/401）」——本轮报告 §5/§6 正好给出 200/401 对照 + 对照组 200 + PID 不变，缺口内容逐项被覆盖，报告:158「由本轮证据关闭」判定成立。
- harness 3 轮失败如实记为探针侧：报告 §8 四条迭代（自造字符串当 P1→验证码污染、`cookie_secure: false` YAML bool 被拒、`audit` 缺 `since` 400、两处 bash 笔误）均明写「均为探针侧问题，非产品缺口」，未隐藏；与本 verifier 源码核对一致（见维度 1/2）。
- 未 overclaim 超越竞品：报告全文 `grep -niE '宝塔|1panel|竞品|超越|领先|最强|唯一|行业第一|碾压'` → NO_COMPETITOR_CLAIM；结论严格限定在「当前 0.1.11 的 SIGHUP 链路声明-实测对齐 PASS」，无对外比较。

## 维度 4 · G-30 明文凭据 —— PASS

- 命令：`bash scripts/secret-check.sh .agents/verify/sighup-password-e2e-r72.md` → **`secret-check: 0 FAIL / 0 处匹配（占位写法 / grep 正则模式均合规，0 WARN）`**，exit **0**。
- 报告全文只有 P1/P2 代号与 `$P1`/`$P2` 变量占位；`grep -nE '[0-9a-f]{32,}'` → NO_LONG_HEX；`grep -nE 'MYSQL_|REDIS_|ADMIN_PASSWORD=|"password"|"secret"|"token"|P1=|P2='` 仅命中脚本片段（`password:` 提取行、`token_hex(12)` 生成行、`CONTROL_...=200`），无真实明文值。
- 日志卫生断言有据：报告:67 `P1_IN_SERVE_LOG=0`、:89 `P2_IN_CLI_STDOUT=0` `P2_IN_CLI_STDERR=0`（各在正文+原始输出出现 2 次）。
- `--stdin` 喂口令不进 argv：命令形态 `printf '%s\n' "$P2" | … admin-password --set --stdin`（报告:79-81），与源码 `--stdin` 路径一致，口径自洽。

## 维度 5 · 清理与隔离边界 —— PASS

- 临时目录：命令 `ls -ld /home/pt/Work/GolandProjects/kore-pl/.tmp-sighup-r72` → `No such file or directory`，exit **2**（即不存在）；与报告:143 `ISO_EXISTS_AFTER=NO` 一致。
- 主实例运行态未碰：`stat` `.kore-local.yaml` mtime=2026-11-25 20:15:44、`.kore-local-state/` mtime=2026-11-23 20:08:29 — 均远早于本轮（commit 时间 11-30 03:00）；`.kore-local-run/` mtime=2026-11-30 02:40:52 也早于本轮 harness（报告 PORT=59457 实测轮），本 verifier 只读、未访问 8787、未改宿主 `data/`。报告:42 声明「未读写 `.kore-local.yaml`/`.kore-local-state/`/`.kore-local-run/`、未访问 8787」与本轮无新增写痕一致。
- 未改生产代码 / ADR：`git show --stat d3fedbd` 仅 1 文件（见维度 6）。
- 未起任何隔离实例、未联网、未碰宿主：本 verifier 全部命令为只读 `awk/grep/ls/stat/git/bin/kored version`，无副作用。

## 维度 6 · git 合规 —— PASS

| 检查 | 命令 | 输出/退出码 | 结论 |
|---|---|---|---|
| 精确 1 文件 158 行 | `git show --stat d3fedbd` / `git show --numstat --format= d3fedbd` | `.agents/verify/sighup-password-e2e-r72.md \| 158 +++++…`；numstat `158 0 …`，exit 0 | PASS |
| DCO | `git show --stat --format=fuller d3fedbd` | `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` | PASS |
| agent 前缀 | 同上 subject | `[agent:sighup-e2e] docs(verify): 补 v0.1.11 SIGHUP 口令热更端到端一手实证（三重断言 PASS）` | PASS（实现者为 sighup-e2e，符合 G-09 与 implementer≠verifier） |
| 未 push（HEAD 最新） | `git rev-parse HEAD` / `git log -5 --oneline` / `git reflog -5 --oneline` | HEAD=d3fedbd…；reflog HEAD@{0}=d3fedbd commit，之后无新 commit | PASS |
| 未 push（远端引用） | `git for-each-ref … refs/remotes/` + `git merge-base --is-ancestor d3fedbd <ref>` 逐扫 | 所有 remote-tracking ref（origin/gitea/gitee/github 的 main/develop）均不含 d3fedbd（无 `PUSHED_IN` 输出） | PASS |
| 他人 dirty 原样 | `git status --short` | `M scripts/usability-pending.txt` + 多条他人 untracked（deploy-r67.md、dist/*.tar.gz、data/ 等）— 均非本 verifier 所改，保持原样 | PASS |
| tag 仍 v0.1.11 | `git describe --tags --always` / `git tag --list 'v0.1.1*'` / `git show -s v0.1.11` | `v0.1.11-1-gd3fedbd`（v0.1.11 指向父提交 e880efc，d3fedbd 为其后 1 提交）；tag 列表最新 v0.1.11，未新增/改写 tag（本次未打 tag） | PASS |

---

## 结论与写域

- 六维全 PASS，`d3fedbd` 的证据、代码承诺、声明-实测对齐、明文卫生、清理隔离与 git 合规均自洽，**无 BLOCKED 项、无 overclaim、无明文、无隔离破坏**。
- 本 verifier 唯一写产物为本文件；精确 `git add .agents/verify/sighup-password-e2e-verification.md` + `git commit -s '[agent:sighup-verifier] docs(verify): ...'`，不 push、不改生产代码/ADR、不联网业务、不碰 8787/`.kore-local-*`/宿主。
