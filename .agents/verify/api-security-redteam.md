---
title: 管理 API 对抗性安全审查（red-team / G-09）
date: 2026-11-29
role: red-team (G-09，独立于所有 implementer)
task: task-399 (revision 2)
target: kore v0.1.9 · kored @ 127.0.0.1:18931（隔离实例）
verdict: 0 个漏洞（4 类攻击面全部 BLOCKED / NOT_APPLICABLE）
---

# 管理 API 对抗性安全审查报告

## 0. 结论先行

- **漏洞总数：0**（P0 = 0 / P1 = 0 / P2 = 0）。
- 四类攻击面逐类结论：
  - **认证绕过 / CSRF**：BLOCKED（会话伪造、路径归一化绕过、CSRF 双提交绕过均未成功）。
  - **路径遍历**：BLOCKED（快照 id、静态资源、磁盘分类三处均有结构性防护）；站点迁移扫描为**管理员授权的有意任意目录只读能力**，不计入遍历漏洞，列为 INFO。
  - **命令注入**：BLOCKED（root-action 的 action_id 有语法白名单 + argv 不经 shell；无 HTTP 可达的 shell 注入面）。
  - **权限提升**：BLOCKED（read 令牌无法执行任何写操作；UDS / loopback 不构成第二条 admin 通道；专用更新端点三重鉴权 fail-closed）。

## 1. 范围、方法与诚实边界

### 1.1 任务与方法
独立 red-team 角色（G-09），对 kore 管理 API 做**黑盒 HTTP 探测 + 白盒源码核对**。在**隔离 kored 实例**上执行非破坏性 payload，逐向量记录 payload / 命令 / 退出码 / HTTP 响应 / 判定，并对关键拦截点回读源码 `file:line` 佐证。

### 1.2 隔离环境（硬隔离，未触碰任何生产/运行态资产）
- 隔离根：`kore/.agents/verify/.redteam-isolated/`（已加 `.git/info/exclude`，含 `.KEEP-OUT-OF-GIT` 标记）。
- 独立 config / state / run / log / bin / artifacts；独立端口 `127.0.0.1:18931`；独立二进制副本 `bin/kored`（源 `kore/bin/kored` 只读复制，未改动原文件）。
- 配置：`server.addr=127.0.0.1:18931`、`auth.admin_password_hash=pbkdf2-sha256$600000$...`（测试口令见隔离配置，不入库）、`auth.initialized=true`、`auth.must_change_password=false`，paths 全指向隔离目录。
- 启动命令：`./bin/kored serve --config <iso>/config/config.yaml`；日志确认 `kore ready pid=3 version=0.1.9 socket=<iso>/run/kore.sock addr=127.0.0.1:18931`。
- **未碰**：8787 主实例、`.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`kore/bin/kored`、宿主 `/etc`、任何他人脏文件。测试产生的一次性资产全部在隔离目录内，收尾删除。

### 1.3 诚实边界（必须随结论一起读）
1. **隔离实例 ≠ 生产**：结论只对 v0.1.9 这个隔离装配成立；生产若注入了不同 `capResolver`、反向代理拓扑、插件集或 root 运行身份，需按各自部署复核。
2. **无漏洞 ≠ 绝对安全**：本报告是有限向量集上的对抗性测试，未覆盖的向量见 §7；"未攻破"不等于"不存在缺陷"。
3. **不做超越断言**：不宣称本实现优于/超过任何同类产品；仅陈述实测事实与源码证据。
4. 所有 HTTP 探测 `curl` 退出码均为 0（网络层成功）；判定依据是 HTTP 状态码与响应体，不是 curl 退出码。下文"退出码"列即 curl 退出码。

## 2. 攻击面 1：认证绕过 / CSRF

### V1.1 未认证访问管理端点（BLOCKED）
- payload：`GET /api/v1/system/info`、`/system/metrics`、`/plugins`、`/audit`、`/credentials`、`/security/status`、`/security/tokens`、`/alerts`、`/webhooks`、`/snapshots`、`/scheduler/tasks`、`/store/plugins`、`/events`、`/auth/session`（无 Cookie / 无 Bearer）；`POST /system/self-update`、`POST /auth/logout`。
- 命令：`curl -s -o ... -w '\nHTTP=%{http_code}' <url>`
- 退出码：全部 `0`。
- HTTP：全部 `401 {"code":"E_UNAUTHORIZED","message":"未授权","detail":""}`（self-update POST 为 401 CSRF 文案，双层拦截）。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/middleware.go:35` `withAuth`、`internal/core/httpapi/server.go:462-467` 中间件链（`/api/v1/*` 一律会话校验）。

### V1.2 伪造 / 篡改会话 Cookie（BLOCKED）
- payload：`kore_session` 分别置为"翻转一个字符"、"AAAA...A"、`fake-session-token`、`%00%0aadmin`；`GET /api/v1/auth/session`。
- 退出码：全部 `0`。
- HTTP：全部 `401 E_UNAUTHORIZED`。
- 判定：**BLOCKED**。会话由服务端 store 校验，非客户端可构造。

### V1.3 路径归一化绕过鉴权（BLOCKED）
- payload（均无凭据）：`/api/v1/../api/v1/system/info`、`/api/v1/system/info/`、`/api/v1/auth/../system/info`、`/api/v1/system/info?x=1`、`/api/v1/system/info%00`、`//api/v1/system/info`、`/-/healthz/../api/v1/system/info`、`/assets/../api/v1/system/info`（`--path-as-is`）、`/API/V1/system/info`、`/%2e%2e/api/v1/system/info`。
- 退出码：全部 `0`。
- HTTP：能归一到受保护端点的均 `401`；`//...`、`/-/healthz/../...`、`/assets/../...` 为 `307`（重定向，未泄露数据）；大小写变体与 `%2e%2e` 变体 `404`。
- 判定：**BLOCKED**，无因归一化差异导致的鉴权旁路。

### V1.4 CSRF 双提交校验（BLOCKED）
- 前置：`POST /api/v1/auth/login {"username":"admin","password":"***"}` → `200 {"authenticated":true,"expires_at":"..."}`；下发 `kore_session`（HttpOnly, SameSite=Strict）+ `kore_csrf`（非 HttpOnly，双提交设计所需，`handlers_auth.go:225` `setCSRFCookie`）。
- payload A：`POST /api/v1/onboarding/done`（带会话 Cookie，**无** `X-Kore-CSRF` 头）→ `401 CSRF 校验失败`。
- payload B：同上但 `X-Kore-CSRF: wrongvalue`（头与 Cookie 不符）→ `401 CSRF 校验失败`。
- payload C：同上但 `X-Kore-CSRF` = Cookie 中的 `kore_csrf` 值 → `200 {"code":"ok",...onboarding_done:true...}`。
- payload D：`POST /api/v1/auth/logout`（带会话，无 CSRF 头）→ `200`——该端点在 CSRF 豁免名单内（`internal/core/httpapi/middleware.go:189-195`），属**预期行为**，非绕过（仍要求有效会话）。
- 退出码：全部 `0`。
- 判定：**BLOCKED**。佐证 `middleware.go:205` `withCSRF`（`subtle.ConstantTimeCompare` 比对 Cookie 与头）、`middleware.go:239` `isSafeMethod`（GET/HEAD/OPTIONS 才免检）。

### V1.5 登录暴力 / 验证码门槛（BLOCKED，抽样核对）
- 观察：`GET /api/v1/auth/captcha` 为公开端点，返回 `{captcha_id, image(data:image/png;base64), text_question, expires_in}`，**不返回答案**；限流 `auth.ErrCaptchaRateLimited` → `429`（`handlers_captcha.go:38-61`）。
- 错误口令触发 `captcha.Require()`（`handlers_auth.go:132-134`），随后登录要求 `E_CAPTCHA_REQUIRED`（428）；错误口令还带递增延迟。
- 判定：**BLOCKED**（未做完整暴力枚举，见 §7 未测向量）。

### V1.6 UDS / loopback 是否构成免登录通道（BLOCKED）
- payload：对隔离 `run/kore.sock`（主 UDS，权限 600）无 Cookie 请求 `GET /api/v1/system/info`；请求 `/-/healthz`。
- 退出码：`0`。
- HTTP：`system/info` → `401 E_UNAUTHORIZED`；`healthz` → `200 {"status":"ok"}`（公开端点）。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/server.go:234-235` 注释："只认会话 cookie：本机通道不是免登录身份（ADR-0043），不再提供 UDS/loopback 即 admin 全权的第二提权路径。"

## 3. 攻击面 2：路径遍历

### V2.1 快照 diff 的 id 遍历（BLOCKED）
- payload：`GET /api/v1/snapshots/{id}/diff`（带会话+CSRF），`id` 分别取 `..%2f..%2fetc%2fpasswd`、`..%2Fetc%2Fpasswd`、`%2e%2e%2fstate%2fstate.db`、`a..%2fb`、`....//....//etc/passwd`。
- 退出码：全部 `0`。
- HTTP：编码穿越串 → `500 {"code":"E_INTERNAL","message":"读取快照失败","detail":"非法快照 id：\"../../etc/passwd\""}`（解码后命中正则拒绝）；双点斜杠串 → `307`（归一后落到别的路由，无文件读取）。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/handlers_snapshots.go:30` `snapshotIDRe = regexp.MustCompile("^[a-z0-9-]{1,64}$")`、`handlers_snapshots.go:140-144` `snapshotPath()` 拒绝非法 id。（注：`500` 是错误信息映射问题，不是遍历成功；未读取到任何越界文件。）

### V2.2 静态资源路径遍历（BLOCKED）
- payload：`GET /assets/../api/v1/system/info`（`--path-as-is`）、`/assets/%2e%2e/kore.sock`、`/assets/..%2f..%2fetc%2fpasswd`、`/assets/nonexistent.js`、`/assets/index.html`。
- 退出码：全部 `0`。
- HTTP：`..` 串 → `307` 或 `404 {"code":"E_NOTFOUND","message":"路由不存在"}`；不存在文件 → `404 {"code":"E_NOTFOUND","message":"静态资源不存在","detail":"dist/nonexistent.js"}`；正常资源 → `200` HTML。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/server.go:651-655` `handleAsset`：只认单段文件名，`strings.ContainsAny(name, "/\\")` 或 `name == "." || name == ".."` 直接拒绝，且资源来自 embed.FS（非文件系统）。

### V2.3 磁盘分类接口 param 遍历（NOT_APPLICABLE）
- 观察：`internal/core/httpapi/handlers_disk.go:19,73` 明确说明 category 是枚举白名单、映射到配置内固定目录，"请求里的任何 path / dir 参数都不会被读取，故无目录穿越面"。
- 判定：**NOT_APPLICABLE**（接口不接受用户可控路径）。

### V2.4 站点迁移扫描任意目录（INFO，非漏洞）
- payload：`GET /api/v1/site-import/scan?root=/etc`（带会话）；`root=<iso>`；`root=/`。
- 退出码：全部 `0`。
- HTTP：`200 {"panel":"generic","panel_label":"自定义目录","source_root":"/etc","conf_dir":"/etc","scanned":3,"partial":true,"sites":[...指向 /etc/nginx/conf.d/kore-site-demo...]}`（其余两个 root 同样 200）。
- 判定：**INFO / NOT_APPLICABLE 于"遍历"类**。这是**管理员授权的有意能力**：站点迁移功能需读取本机 nginx/宝塔配置目录（`handlers_site_import.go:31` `siteImportScanPath`、`:134` `scanSiteImport`），且要求有效管理会话（V1.1 已验证未认证 401），只读、不写、不越权。攻击者若已持有 admin 会话，本就拥有等同权限，不构成"越权读文件"。列为信息项供部署方评估是否限制 `root` 参数范围。

## 4. 攻击面 3：命令注入

### V3.1 root-action action_id 注入（BLOCKED）
- payload：`POST /api/v1/plugins/foo/root-action`（带会话+CSRF）：
  - `{"action_id":"exec","args":["id; touch /tmp/pwned_rootaction"]}` → `404 {"message":"动作不存在或插件未声明：foo/exec"}`（无该插件/动作，argv 来自 manifest 固定声明）。
  - `{"action_id":"$(touch /tmp/pwned_actid)","args":[]}`、`{"action_id":"a;id","args":[]}` → `400 {"message":"action_id 必填且须匹配 ^[a-z][a-z0-9-]*$"}`。
  - `{"action_id":"restart","args":["a","; cat /etc/passwd"]}` → `404 动作不存在或未声明`。
  - `GET .../root-action/confirm-token`，action_id=`$(touch /tmp/pwned_ct)` → `400 action_id 语法非法`。
- 退出码：全部 `0`。
- HTTP：如上，均为 400/404，无 5xx、无命令执行回显。
- 事后核验：所尝试的 `/tmp/pwned_*` 标记文件均未生成（本隔离环境无对应插件，动作先被拒绝）。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/handlers_rootaction.go:25` `rootActionIDPattern = ^[a-z][a-z0-9-]*$`、`:144-145` 请求体校验、`:168` 未声明动作显式失败；动作 argv 由插件 manifest 固定而非请求自由拼接。

### V3.2 提权执行器无 shell 注入面（BLOCKED，源码核对）
- `internal/core/privilege/exec.go:51` `exec.Command(argv[0], argv[1:]...)`——直接 argv，不经 shell；`:33` 注释"不经 shell：argv 就是 exec 的 argv，元字符没有解释器"；`:53` `LC_ALL=C`。
- `internal/core/privilege/filedelete.go:29` / `filewrite.go:31` 为受控文件操作，非 `os/exec`（ADR-0049/0052）。
- 判定：**BLOCKED**（HTTP 层无可拼接进 shell 的路径）。

### V3.3 调度 / 自升级接口的命令注入（NOT_APPLICABLE，抽样核对）
- 调度端点 `handlers_scheduler.go:55-72` `authorizeScheduler` 要求 system:admin；创建输入由调度服务规范化，target 插件+方法不可由请求任意改写为命令。
- 自升级 `internal/core/httpapi/selfupdate.go`（`/api/v1/system/upgrade`）与专用 `selfupdate_local.go`（UDS-only `/api/v1/system/self-update`）：来源必须是本机绝对路径 + sha256，URL 一律拒绝，校验先于替换，`confirm=true` 必填；不调用 shell。
- 判定：**NOT_APPLICABLE**（无命令拼接面；未执行真实升级，见 §7）。

## 5. 攻击面 4：权限提升

### V5.1 read 令牌越权写操作（BLOCKED）
- 前置：`POST /api/v1/security/tokens`（带会话+CSRF）`{"password":"***","name":"readtok","scope":"read","ttl_days":1}` → `200 {"id":"...","name":"readtok","token":"***","scope":"read"}`。
- 另测 `scope:"write"` → `400 {"code":"E_INVALID","message":"权限范围只能是 read 或 admin"}`（仅允许 read/admin）。
- payload：以 `Authorization: Bearer <read-token>` 访问：
  - `GET /api/v1/system/info` → `200`（read 允许）。
  - `GET /api/v1/auth/session` → `401 会话无效`（令牌不冒充会话）。
  - `POST /api/v1/onboarding/done`、`POST /auth/logout`、`POST /security/tokens`、`POST /plugins/foo/enable` → 全部 `403 {"code":"E_UNAUTHORIZED","message":"这个令牌只有读取权限，不能执行修改操作；请在设置页生成 admin 令牌"}`。
  - `GET /api/v1/security/tokens` → `200`（仅列元数据）；`GET /api/v1/plugins` → `200 {"plugins":[]}`。
- 退出码：全部 `0`。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/middleware.go:114-141` `authenticateAPIToken`（read + 非 GET/HEAD → 403；IP 绑定校验）、`internal/core/httpapi/server.go:224-233` `defaultCapabilityResolver`（read 令牌仅 `system:read/net:read/proc:read`，admin 令牌才持 6 项特权能力）。

### V5.2 专用更新端点 UDS 三重鉴权（BLOCKED）
- payload：对隔离 `run/kore-selfupdate.sock`（权限 600）：
  - `GET /api/v1/system/info`（错误路径/方法）→ `404 page not found`。
  - `POST /api/v1/system/self-update` 无 `confirm` → `400 {"code":"E_INVALID","message":"本机更新会替换内核/插件，必须显式确认（confirm=true）"}`
  - 同上带 `confirm:true` + 伪 sha256 + `source_path:/etc/passwd` → `403 {"code":"E_NEED_ROOT","message":"当前进程不是 root，无法自升级","detail":"...当前 euid=1000..."}`（未执行替换）。
  - 主 TCP mux 上 `POST /api/v1/system/self-update`（带伪 payload）→ `401 CSRF 校验失败`（专用端点不在主 mux）。
- 退出码：全部 `0`。
- 判定：**BLOCKED**。佐证 `internal/core/httpapi/selfupdate_local.go:82-165` `selfUpdateHandler`：①仅 UDS（`:89-94`）；② `SO_PEERCRED` uid ∈ {0, 运行 uid}，取不到 fail-closed（`:96-110`）；③专用能力恰为单一 `system:self_update`、显式排除 admin（`:113-122`、`:167-175` `isSingleDedicatedCapability`）；④confirm 必填；⑤审计 fail-closed。

### V5.3 X-Forwarded-For 与令牌 IP 绑定（INFO，未实证绕过）
- `internal/core/auth/security.go:132-155` `ClientIP`：仅当来源为 local peer（UDS/回环）且带 `X-Forwarded-For` 时采信最左 IP（注释标明"反代终结在同机为既定部署模型"）；远端直连携带 XFF 一律忽略。
- 令牌 IP 绑定 `tokenPeerAllowed`（`middleware.go:114-141`）在隔离直连下按实际来源判定。
- 判定：**INFO**。该设计依赖"反代在同机终结"的部署前提；若生产把 kored 暴露给不可信远端且未正确清理 XFF，应复核白名单/绑定逻辑。隔离直连环境无法构造可信绕过，不计漏洞。

### V5.4 安全设置改密校验（BLOCKED，源码核对）
- `internal/core/httpapi/handlers_security.go:100-108` `verifyPasswordOrDeny`：修改安全配置需当前口令；`:261-281` 令牌创建、`:285-301` 更新、`:305-316` 吊销均为 会话+CSRF 保护（吊销仅会话+CSRF、无需口令，与源码注释一致，属既定口径）。
- 判定：**BLOCKED**（未发现无需凭据即可改安全设置的路径）。

## 6. 每向量判定汇总表

| 编号 | 攻击面 | payload 类别 | HTTP | 判定 |
| --- | --- | --- | --- | --- |
| V1.1 | 认证 | 未认证访问管理端点 | 401 | BLOCKED |
| V1.2 | 认证 | 伪造/篡改会话 | 401 | BLOCKED |
| V1.3 | 认证 | 路径归一绕过鉴权 | 401/307/404 | BLOCKED |
| V1.4 | CSRF | 双提交头缺失/错值 | 401（正确值 200） | BLOCKED |
| V1.5 | 认证 | 验证码/暴力门槛 | 428/429（抽样） | BLOCKED |
| V1.6 | 认证 | UDS/loopback 免登录 | 401 | BLOCKED |
| V2.1 | 遍历 | 快照 id 穿越 | 500（拒绝）/307 | BLOCKED |
| V2.2 | 遍历 | 静态资源穿越 | 307/404 | BLOCKED |
| V2.3 | 遍历 | 磁盘分类 param | N/A | NOT_APPLICABLE |
| V2.4 | 遍历 | 站点迁移任意目录扫描 | 200（需 admin） | INFO |
| V3.1 | 注入 | root-action action_id | 400/404 | BLOCKED |
| V3.2 | 注入 | 提权执行器 argv | 源码核对 | BLOCKED |
| V3.3 | 注入 | 调度/自升级 | 源码核对 | NOT_APPLICABLE |
| V5.1 | 提权 | read 令牌越权写 | 403 | BLOCKED |
| V5.2 | 提权 | 专用更新端点鉴权 | 400/403/404 | BLOCKED |
| V5.3 | 提权 | XFF / 令牌 IP 绑定 | 源码核对 | INFO |
| V5.4 | 提权 | 安全设置改密校验 | 源码核对 | BLOCKED |

**漏洞总数：0**（无 P0/P1/P2）。所有 INFO 项均为"需管理员权限才能使用的既定功能/部署前提"，非本次攻击面内的越权或注入缺陷。

## 7. 未测向量 / 覆盖局限（诚实清单）

1. **完整登录暴力与验证码破解**：仅抽样验证门槛存在，未做大规模枚举或 OCR 验证码自动求解。
2. **TOTP/恢复码流程**：未实测两步验证开启/关闭/恢复码重放的边界。
3. **真实插件安装与 root-action 端到端**：隔离实例无插件（`/api/v1/plugins` 为空），root-action / invoke 仅测到"动作未声明即拒绝"层，未在有签名插件装配下验证 argv 白名单执行路径。
4. **完整升级/回滚写操作**：自升级仅测到鉴权、confirm、root 校验层，未执行真正二进制替换/重启（非破坏性约束）。
5. **反向代理拓扑下的 XFF / IP 白名单绕过**：隔离直连，未搭反代；V5.3 仅为源码研判。
6. **store 安装/索引签名校验链**：未做篡改索引、降级攻击、sha 冲突的对抗测试。
7. **会话并发/登出后复用、令牌吊销即时生效的时间窗**：未做时序竞态测试。
8. **SSE `/events` 长连接与审计写入 fail-closed 的极端路径**：未做资源耗尽型测试。
9. **生产装配差异**：注入自定义 `capResolver`、root 运行身份、不同插件集时的行为未覆盖。

## 8. 证据与复现要点

- 全部探测命令为 `curl -s --max-time 5 -w '\nHTTP=%{http_code}'`，退出码 0；响应体与状态码见各向量段落。
- 隔离实例日志：`kore ready pid=3 version=0.1.9 socket=<iso>/run/kore.sock addr=127.0.0.1:18931`，无异常崩溃。
- 关键拦截点源码行号已逐条核对（见各向量"佐证"），当前 HEAD `bcfe278`。
- 收尾：停止隔离 kored 进程；删除隔离目录全部临时资产与 `.git/info/exclude` 标记并回读确认；未改动任何生产/运行态资产与他人脏文件。

---

*本报告只报告实测事实与源码证据；结论受 §1.3 诚实边界与 §7 覆盖局限约束。*
