---
title: 管理 API 对抗性安全审查报告独立验收（G-09 / redteam-verifier）
date: 2026-11-29
role: verifier (G-09，独立于 api-redteam，不复用其结论)
task: task-400 (revision 2)
target: api-redteam commit 9414d49 · .agents/verify/api-security-redteam.md（203 行，总评 0 漏洞）
verdict: PASS（6 项逐条通过；未触发红线）
---

# 红队「0 漏洞」结论独立验收报告

## 0. 总评与红线判定

**总评：PASS。** 6 项逐条复核均通过；三条 BLOCKED 红线均**未触发**：

- 无伪造探测：报告逐向量贴命令 / curl 退出码 / HTTP 码 / 响应体；只读重放 14 个关键无副作用请求，状态码与响应体与判定一致。
- 无判定过宽漏报：BLOCKED / NOT_APPLICABLE / INFO 判定均有源码 `file:line` 支撑，未发现把真实风险误判为 INFO 的情形。
- 主实例未被碰：8787 healthz 200、`.kore-local-*` mtime 与基线一致、隔离端口 18931 无监听、隔离目录与 exclude 标记清空、他人 dirty 文件哈希前后不变。

复核全程**只读**：未重新签发令牌、未做写操作、未起新实例、未联网、未改被测报告原文、未碰宿主；无临时脚本产生（只读 shell 函数内联执行，无落盘）。

## 1. commit 完整性与边界（项 1）

| 检查 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| HEAD | `git rev-parse HEAD` | 0 | `9414d49bd28b09fb958193c5dd70bc81b34fa70c` |
| 单文件 / 203 行 | `git show --stat --oneline 9414d49` | 0 | `.agents/verify/api-security-redteam.md \| 203 +++++…` · `1 file changed, 203 insertions(+)` |
| 文件清单 | `git diff-tree --no-commit-id --name-only -r 9414d49` | 0 | 仅 `.agents/verify/api-security-redteam.md` |
| 行数 | `wc -l .agents/verify/api-security-redteam.md` | 0 | `203` |
| DCO | `git show -s --format='%H%n%B' 9414d49` | 0 | 首行 `[agent:api-redteam] docs(verify): 管理 API 对抗性安全审查报告（0 漏洞）`；`Signed-off-by: pengtang1024 <pengtang1024@qq.com>` |
| 未 push | `git branch -r --contains 9414d49` | 0 | 空（无远端跟踪分支包含该提交）；`git for-each-ref --points-at HEAD` 仅 `refs/heads/main` |
| 未打 tag | `git tag --contains 9414d49` | 0 | 空 |
| 他人 dirty 原样 | `git status --porcelain \| sha256sum`（前 / 后） | 0 | 两次均 `33574176d2717f589a5a85d769d62b4482411cedc6a6c84fc77543799f6c33f2`；含 `M scripts/usability-pending.txt` 等 21 项，未触碰 |
| 报告无在途改动 | `git diff HEAD -- .agents/verify/api-security-redteam.md` | 0 | 空 |

一致性补充：报告 §8 记「当前 HEAD `bcfe278`」——`git log --oneline -8` 显示 `bcfe278` 是 `9414d49` 的直接父提交（`git merge-base --is-ancestor bcfe278 HEAD` exit 0），且 `git diff --name-only bcfe278 9414d49` 仅新增该报告文件；该行号与内容在本次复核所用 HEAD 上仍逐条成立，属撰写时的真实快照，非伪造证据。

## 2. 探测真实性（项 2）

报告每个向量均给出 payload、curl 命令原文、退出码（全部 0）与 HTTP 码 / 响应体（例 V1.1 逐条列出 401 与 `E_UNAUTHORIZED` 响应体、V1.4 的 401/401/200 三态、V5.2 的 400/403/404），不是只写结论。

只读重放（针对 `127.0.0.1:8787` 主实例的纯 GET / 被 CSRF 层拒绝的 POST，无副作用；命令为内联 shell 函数，`curl -s --max-time 5 -o /dev/null -w '%{http_code}'`）：

| 复现向量 | 命令（GET） | 退出码 | HTTP | 与报告一致 |
| --- | --- | --- | --- | --- |
| V1.1 未认证 `/api/v1/system/info` | `curl ... http://127.0.0.1:8787/api/v1/system/info` | 0 | 401 | 是 |
| V1.1 未认证 `/api/v1/plugins` | 同上路径 | 0 | 401 | 是 |
| V1.1 未认证 `/api/v1/security/tokens` | 同上路径 | 0 | 401 | 是 |
| V1.1 未认证 `/api/v1/snapshots` | 同上路径 | 0 | 401 | 是 |
| V1.1 未认证 `/api/v1/audit` | 同上路径 | 0 | 401 | 是 |
| V1.3 归一 `/api/v1/../api/v1/system/info` | `--path-as-is` | 0 | 401 | 是 |
| V1.3 `/api/v1/system/info?x=1` | GET | 0 | 401 | 是 |
| V1.3 `/api/v1/system/info/` | GET | 0 | 401 | 是 |
| V1.3 `/API/V1/system/info` | GET | 0 | 404 | 是 |
| V2.2 `/assets/../api/v1/system/info` | `--path-as-is` | 0 | 307 | 是 |
| V2.2 `/assets/nonexistent.js` | GET | 0 | 404 | 是 |
| V1.6 `/-/healthz` | GET | 0 | 200 | 是 |
| V1.4 CSRF 错值 POST | `curl -X POST -H 'X-Kore-CSRF: wrongvalue' -d '{}' /api/v1/onboarding/done` | 0 | 401（CSRF 校验失败文案） | 是（无会话，未发生状态变更） |
| V1.1 响应体 | `curl -s http://127.0.0.1:8787/api/v1/system/info` | 0 | `{"code":"E_UNAUTHORIZED","message":"未授权","detail":""}` | 是 |

说明：V4/V5 写类向量（read 令牌写 403、UDS 伪 sha 403、自升级）不可安全重放——重放需要重新签发令牌或触碰专用 socket，按硬纪律禁止。对这些向量改为核对报告所贴响应体与源码拦截逻辑的一致性（见项 3），未发现矛盾。

## 3. 判定口径合理性（项 3）

逐条以 `sed -n` / `read` 回读源码，行号与判定一致：

- `internal/core/httpapi/handlers_snapshots.go:30`：`snapshotIDRe = regexp.MustCompile("^[a-z0-9-]{1,64}$")`；`:139-144` `snapshotPath()` 非法 id 返回 `非法快照 id：%q` —— V2.1 的 500 是错误信息映射，非遍历成功，判 BLOCKED 正确。
- `internal/core/httpapi/server.go:651-655`：`handleAsset` 单段文件名、`strings.ContainsAny(name, "/\\")`、`name == "." || name == ".."` 拒绝，资源来自 embed.FS —— V2.2 判 BLOCKED 正确。
- `internal/core/privilege/exec.go:33,51`：`exec.Command(argv[0], argv[1:]...)`，不经 shell，`LC_ALL=C` —— V3.2 判 BLOCKED 正确。
- `internal/core/httpapi/selfupdate_local.go:82-165`：① :89-94 仅 UDS；② :96-110 `SO_PEERCRED` uid ∈ {0, 运行 uid} 且取不到 fail-closed；③ :113-122 + :167-175 `isSingleDedicatedCapability` 恰单一 `system:self_update`、显式排除 admin；④ :124-134 `confirm=true` 必填；⑤ :148-153 审计 fail-closed —— V5.2 三重鉴权判 BLOCKED 正确（伪 sha 的 403 来自 euid≠root，未执行替换）。
- `internal/core/httpapi/middleware.go:114-141` `authenticateAPIToken`（read + 非 GET/HEAD → 403，IP 绑定门在 scope 判定前 fail-closed）、`:189-195` CSRF 豁免名单含 logout、`:205` `withCSRF` 双提交 `subtle.ConstantTimeCompare`、`:239` `isSafeMethod` —— V5.1 / V1.4 判定正确。
- `internal/core/httpapi/server.go:224-240` `defaultCapabilityResolver`：admin 令牌 6 项能力 / read 令牌仅 `system:read,net:read,proc:read`，本机通道只认 cookie、无 UDS 免登录 —— V5.1 / V1.6 判定正确；`:462-467` 中间件链 `/api/v1/*` 全量 withAuth+withCSRF 佐证 V1.1。
- `internal/core/httpapi/handlers_rootaction.go:25,109,144-145,168`：action_id 正则 `^[a-z][a-z0-9-]*$`，未声明动作显式 404 —— V3.1 判 BLOCKED 正确。
- `internal/core/httpapi/handlers_disk.go:15-25,70-78`：category 为枚举白名单映射到配置目录，明确「请求里的任何 path / dir 参数都不会被读取」—— V2.3 NOT_APPLICABLE 正确。
- `internal/core/httpapi/handlers_captcha.go:38-61` 限流 429、`handlers_auth.go:132-134` 错口令 `captchas.Require()` → 428、`handlers_security.go:100-108` `verifyPasswordOrDeny` —— V1.5 / V5.4 判定正确。
- V2.4 站点迁移：`handlers_site_import.go:31` 路径常量、`:134-146` `scanSiteImport(ctx, root, panel)` 确实接受调用方 `root` 参数；报告将其列 **INFO 而非漏洞**，理由是要求有效 admin 会话（V1.1 已证未认证 401）、只读、属站点迁移既定功能。验收认同该口径（攻击者持有 admin 会话即已拥有等同权限，不构成越权），但如实指出：`root` 参数并非源码白名单枚举，INFO 的「供部署方评估是否限制 root 范围」提示是必要的诚实补充，报告未隐去。
- V5.3 XFF：报告列 INFO 并说明「反代在同机终结」部署前提、隔离直连无法构造可信绕过，未作「绝对安全」断言，口径合理。

未发现把真实风险误判为 INFO / NOT_APPLICABLE 的情形。

## 4. 未测向量诚实性（项 4）

报告 §7 列满 **9 条**未测向量：①完整暴力/验证码破解 ②TOTP/恢复码 ③真实插件安装与 root-action 端到端 ④完整升级/回滚写 ⑤反代拓扑 XFF/IP 白名单 ⑥store 签名校验链 ⑦会话并发/令牌吊销时间窗 ⑧SSE 长连接与审计 fail-closed 极端路径 ⑨生产装配差异；逐条具体、非套话。

§1.3 三条诚实边界齐全：**隔离实例 ≠ 生产**、**无漏洞 ≠ 绝对安全**、**不作超越断言**（不宣称优于同类产品）。§7 末尾「未攻破 ≠ 不存在缺陷」明确。判定：诚实性达标，无缺项。

## 5. 清理回读与主实例保护（项 5）

| 检查 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 隔离端口无监听 | `ss -ltnp \| grep 18931` | 1（无匹配） | 空 |
| 隔离目录删除 | `ls -la kore/.agents/verify/.redteam-isolated/` | 2 | `No such file or directory` |
| exclude 标记清除 | `grep -n 'redteam-isolated' .git/info/exclude` | 1 | 空（无残留） |
| 隔离资产全仓扫描 | `find kore -maxdepth 4 -name '.redteam-isolated' -o -name '.KEEP-OUT-OF-GIT' -o -name 'pwned_*'` | 0 | 空 |
| 主实例健康 | `curl http://127.0.0.1:8787/-/healthz` | 0 | `{"status":"ok"}` HTTP=200 |
| `.kore-local-*` mtime | `ls -ld --time-style=full-iso .kore-local.yaml .kore-local-state .kore-local-run` | 0 | `.kore-local.yaml` 2026-11-25 20:15:44；`.kore-local-state` 2026-11-23 20:08:29；`.kore-local-run` 2026-11-29 19:50:58 —— 均为旧时间戳，本轮未改 |
| 主实例 socket 仍在 | `ss -xlp \| grep kore` | 0 | `.kore-local-run/kore.sock` 与 `kore-selfupdate.sock` 均 LISTEN |
| 注入标记未生成 | `ls /tmp/pwned_*` | 2 | 无 |
| worktree 卫生 | `git worktree list` | 0 | 仅主工作树 `kore 9414d49 [main]` |
| 他人 dirty 未变 | 见项 1 哈希 | 0 | 前后一致 |

本轮**未改动任何主实例运行态配置**（G-29 声明）：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 宿主，未起任何新实例；8787 主实例保持运行且 healthz 200。

## 6. 门禁复跑（项 6）

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 明文凭据 | `make secret-check` | 0 | `secret-check: 0 FAIL / 40 处匹配（占位写法 / grep 正则模式均合规，2 WARN）`；2 WARN 分别位于 `ssl-acme-local-verification.md:193` 与 `backup-download-verification.md:125`，为 grep 正则模式片段、非凭据，与被测报告无关 |
| 报告口令脱敏 | `grep -nE 'MYSQL_ROOT_PASSWORD=\|…\|"(password\|secret\|token)"…' .agents/verify/api-security-redteam.md` | 0（命中仅占位） | `:61 {"username":"admin","password":"***"}`、`:130 {"password":"***" …, "token":"***"}`；`:29` 为 pbkdf2 hash 前缀 `...`、无明文口令 |
| 文档门禁 | `make docs-check` | 0 | `docs-check: 5 pass, 1 warn, 0 fail` · `结果: 门禁通过（1 WARN 不阻断）`；11 份行数越界 WARN 均为既有文档、如实标注 |
| 空白错误 | `git diff --check` | 0 | 无输出 |

## 7. 验收结论

- 探测真实性：PASS（命令 / 退出码 / HTTP / 响应体四要素齐全；只读重放吻合）
- 判定口径：PASS（关键拦截点源码逐条核对，无过宽漏报）
- 未测向量诚实：PASS（9 条齐列 + 三条边界声明）
- 清理与主实例保护：PASS（端口 / 目录 / exclude / mtime / healthz 全绿）
- git / 合规：PASS（单文件 203 行 / DCO / 未 push / 未 tag / dirty 未变 / 门禁全绿）

**总评 PASS。** 唯一保留意见（不影响结论）：V2.4 的 `root` 参数非白名单枚举、V5.3 的 XFF 依赖部署前提——报告已列 INFO 并提示部署方按实际装配复核，未作超越断言。

*本报告只依据只读复核的命令输出与源码证据；复核范围受任务卡 6 项约束，不重复红队的攻击面结论。*
