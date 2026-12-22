# auth-slice · 认证前端切片（ADR-0080 阶段1）

> 状态: 已完成（本卡三文件类型检查通过；全量构建被其它卡在途文件阻断，见 §5）· 里程碑: M5 · 归属: implementer（auth-slice）· 日期: 2026-12-20
> 任务: tree=tree-55511702ab6ffe3f · tasks=core-shell（只做本卡范围，不改任务树）
> 写域: `web/src/api/client.ts`、`web/src/store/auth.ts`、`web/src/views/Login.tsx`（`web/src/utils/**` 本卡未需要）
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[inventory §4](./inventory.md)（认证契约，已逐项核对源码）

## 1. 结论

三个文件从骨架重写为可用的认证切片：统一 fetch 封装（含 CSRF 双提交、超时、错误归一化、401 全局通知、密码提示头、`invoke`、`Retry-After`）、认证状态与完整登录流程 store（验证码 / 2FA / 限流 / 改密 / 登出）、现代精致的登录界面（中文文案、深浅色走既有令牌、移动端不溢出、可访问性齐全）。

VM 内验证（两轮：第一版与最终代码各起一台临时 VM）：**本卡三文件 `tsc` 退出码 0**；`vite build` 退出码 0 且 `scripts/frontend-check.sh` 通过。**全量 `pnpm -C web run build` 未绿**，失败全部来自其它卡并行在途的 `web/src/components/*`，与写域无关（原文见 §5）。

## 2. 改动清单

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `web/src/api/client.ts` | 438 | `ApiError` 类（code/status/detail/hint/requiresRestart/retryAfter）；`apiFetch` + `apiGet/apiPost/apiPut/apiDelete`；`invoke(plugin, method, params)`；`parseRetryAfter`；`onUnauthorized` / `onPasswordHint` 订阅；`toApiError` |
| `web/src/store/auth.ts` | 336 | signal：`sessionReady` / `authed` / `systemInfo` / `initError` / `passwordHint` / `captcha` / `captchaError` / `needOtp` / `rateLimitedUntil`；`initSession`、`login`、`loadCaptcha`、`logout`、`changePassword`、`clearSession`；模块级 401 监听 |
| `web/src/views/Login.tsx` | 354 | 账号（默认 admin +「已自动检测」）、口令（显隐切换）、按需验证码（图片 / 文本题 / 换一张 / 过期提示）、按需 2FA、分类错误与限流倒计时、loading 禁用 |

未新建 `web/src/utils/**` 文件：CSRF / cookie / Retry-After 解析都只被 `client.ts` 使用，抽出去反而多一层。

## 3. 设计要点

- **超时**：`AbortController` + 可被调用方 `signal` 联动；默认 15s，登录/验证码 8s，`apiFetch` 第三参数或 `timeoutMs` 可覆盖。超时与取消区分成 `E_TIMEOUT` / `E_ABORTED`。
- **CSRF**：非 GET/HEAD/OPTIONS 从 `kore_csrf` cookie 读值放 `X-Kore-CSRF`；缺失时先 GET `/-/healthz` 再试 `/api/v1/auth/session` 引导，仍缺失抛 `E_CSRF_MISSING`（可操作文案，不静默）。登录/登出是服务端豁免路径（`middleware.go:189-193`），不做强制。
- **错误归一化**：统一 `{code,message,detail?,hint?,requiresRestart?}`；非 JSON 响应把状态码 + 截断文本变成可读 message；HTTP 状态与后端 code 原样保留（428/429 不丢）；`detail` 里的 JSON `hint` / `requires_restart` 也提升到顶层。
- **401 不吞**：`onUnauthorized` 可注册回调，store 注册后清会话回登录页；登录/验证码这类「认证尝试」的 401 不触发（避免把口令输错当会话过期），改密接口由调用方 `skipAuthNotify` 自行处理。
- **限速**：429 只记录 `Retry-After` 到 `rateLimitedUntil` 供 UI 倒计时，**不自动重试**。
- **SolidJS 2.0 写法**：JSX 由 `@solidjs/web` 提供；组件生命周期用 `onSettled`；定时器用两参数 `createEffect(compute, apply)` 并返回清理函数；不套 React / 1.x 写法。
- **登录界面**：复用 `main.css` 既有登录令牌类（`.login-wrap/.login-card/.login-field/.field-input/.login-error/.login-captcha-notice/.kore-captcha-img` 等），颜色全部 `var(--kore-*)`，随 `data-kore-effective` 覆盖；仅用径向渐变做一层克制的背景光晕。触摸目标靠既有 44px 令牌，390px 下卡片 `max-width:360px` + `width:100%` 不溢出。

## 4. 与 Go 契约逐条对账

行号相对 `kore` 仓根；前端实现列给出文件与行为。

| # | 契约 | Go 真源 | 前端实现 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | 登录请求体 5 字段 `username/password/otp/captcha_id/captcha_answer` | `internal/core/httpapi/handlers_auth.go:20-31` | `store/auth.ts` `login()` 始终发送 5 字段（未用时为空串） | 对齐 |
| 2 | 账号空 400 `E_INVALID`「请输入账号」 | `handlers_auth.go:61-64` | 前端先本地校验；服务端文案原样展示 | 对齐 |
| 3 | 账号错 401 `E_UNAUTHORIZED`「账号或口令错误」 | `handlers_auth.go:65-69` | 401 分支 → `kind='credentials'`，显示「账号或口令错误」 | 对齐 |
| 4 | IP 白名单拒绝 403 `E_IP_DENIED` | `handlers_auth.go:72-84`、`handlers_security.go:319-322` | 403 / `E_IP_DENIED` → `kind='denied'` | 对齐 |
| 5 | 需验证码 428 `E_CAPTCHA_REQUIRED` | `handlers_auth.go:87-93`、`handlers_captcha.go:64-67` | `loadCaptcha()` + 展开验证码 + `kind='captcha'` | 对齐 |
| 6 | 验证码错/过期 401 `E_CAPTCHA_INVALID`（detail 带 reason） | `handlers_auth.go:94-101`、`handlers_captcha.go:71-74,77-86` | 刷新验证码；detail 含 `captcha_expired` 时 `kind='captcha-expired'` | 对齐 |
| 7 | 首次口令错 401「密码错误，请输入右侧验证码」并置挑战态 | `handlers_auth.go:121-155`（`:133` `Require()`） | 401 且 message 含「验证码」→ 拉验证码，不当成账号错 | 对齐 |
| 8 | 限速 429 `E_RATELIMIT` + `Retry-After` | `handlers_auth.go:139-150`、`handlers_captcha.go:89-94` | `ApiError.retryAfter` → 倒计时 + 禁用提交，不自动重试 | 对齐 |
| 9 | 两步验证 428 `E_2FA_REQUIRED` | `handlers_auth.go:163-170`、`handlers_security.go:325-329` | `needOtp=true`，展开 OTP 框并聚焦 | 对齐 |
| 10 | 两步码错 401 `E_2FA_INVALID` | `handlers_auth.go:171-180`、`handlers_security.go:331-334` | `needOtp=true` + 错误文案 | 对齐 |
| 11 | 校验繁忙 429「登录校验繁忙」 | `handlers_auth.go:110-117` | 同 429 分支（无 Retry-After 时只显示文案） | 对齐 |
| 12 | 成功 200 `{authenticated,expires_at}` + `kore_session`/`kore_csrf` | `handlers_auth.go:184-210` | 成功后 `initSession(true)` 刷新系统信息；父组件按 `authed()` 切换 | 对齐 |
| 13 | 验证码 `GET /api/v1/auth/captcha` → `captcha_id/image/text_question/expires_in` | `handlers_captcha.go:24-61` | `loadCaptcha()` 映射为 `CaptchaChallenge`（含 `expiresAt`） | 对齐 |
| 14 | 会话 `GET /api/v1/auth/session` | `handlers_auth.go:269-276` | 仅用于 CSRF 引导探测（会话探测按任务要求走 `system/info`） | 部分使用 |
| 15 | 登出 `POST /api/v1/auth/logout` 幂等 | `handlers_auth.go:257-266` | `logout()`：无论成败清本地状态 | 对齐 |
| 16 | 改密 `POST /api/v1/auth/password`（三字段） | `handlers_password.go:40-48,61+` | `changePassword()`；成功后服务端吊销全部会话，本地同步清空 | 对齐 |
| 17 | `GET /api/v1/system/info` 三态探测 | `handlers.go:189-204`、`middleware.go:161-166` | `initSession()`：200 authed / 401 unauthed / 其它 error | 对齐 |
| 18 | CSRF cookie `kore_csrf` + 头 `X-Kore-CSRF` | `middleware.go:169-170,189-237` | `client.ts` 读 cookie、写头、缺失引导 | 对齐 |
| 19 | 统一错误体 `{code,message,detail,requires_restart?,hint?}` | `handlers.go:58-69,229-231` | `ApiError` 归一化 | 对齐 |
| 20 | 首登改密提示头 `X-Kore-Password-Hint: 1` | `handlers_password.go:27-34`、`middleware.go:68` | `onPasswordHint` → `passwordHint` signal | 对齐 |

## 5. VM 证据

证据目录：`.agents/specs/0018-frontend-solidjs/evidence/ubuntu-noble/auth-slice/`（`00-summary.md` + 9 份原始日志；01–05 第一版，06–09 最终代码）。

- VM：独立 `kore-fe-auth`，Ubuntu 24.04.5 LTS，由 `noble.img` overlay 创建（第一轮 `192.168.122.176`，第二轮 `192.168.122.235`）；未碰在跑的 `kore-fe-build`。
- `pnpm -C web install --frozen-lockfile` → **exit 0**（两轮均 0；node v24.21.0 / pnpm 12.26.0，从宿主机拷贝同版本）。
- 仅本卡三文件的 `tsc -p` → **exit 0**（两轮均 `TSC_AUTH_SLICE_EXIT=0`，最终代码见 `07-tsc-auth-slice-final.log`）。
- `pnpm -C web run build` → **exit 1**（两轮均 1）：错误全部在其它卡的文件（最终快照：`src/components/{ConfirmDialog,Drawer,EmptyState,Field,FormRow,Modal,Table,Tabs}.tsx` 的 `import { JSX } from 'solid-js'` 在 2.0 应为 `@solidjs/web`，另有 `Modal/Drawer` children 重载与 `Tabs` 的 `aria-selected` boolean 类型错误）；本卡三文件零错误。
- `pnpm -C web exec vite build` → **exit 0**（59 modules；最终 `index.js` 69.45 kB / gzip 26.53 kB）；`bash scripts/frontend-check.sh` → **exit 0**（最终首屏 gzip -9 合计 41095 B ≤ 307200 B；相对旧基线有体积漂移 WARN，来自并行新增内容，未放宽门禁）。
- `make frontend` 未单独跑：它先执行 `pnpm -C web run build`，被上述他人类型错误阻断；其后的体积门禁已由 `frontend-check.sh` 覆盖。

## 6. 未验证项与风险

1. **浏览器端到端未验证**：VM 内没有浏览器 / Playwright，登录成功、验证码、2FA、429 倒计时的真实交互只做了静态类型与打包验证；需后续 E2E 卡在真实实例上点一遍。
2. **全量构建未绿**：受其它卡在途文件影响，最终集成时需重跑 `pnpm -C web run build` / `make frontend`。
3. **深浅色实机未验证**：`Login.tsx` 全部走 `var(--kore-*)`，但当前 `main.tsx` 未引入 `styles/theme.css`、`index.html` 也没有 `data-kore-effective` 启动脚本（均不在本卡写域）；浅色实际观感需接线卡验证。
4. **`data-kore-effective` 主题接线**与 `web/src/store/theme.ts` 属其它卡写域，本卡未碰。
5. 登录页的移动端 390px 只按 CSS 约束静态核对（卡片 360px 上限 + `width:100%` + 既有 44px 触摸令牌），未做真实 390×844 截图。

## 7. 共享工作树并发说明

本卡只在写域内改三个文件；VM 快照里的 `web/src/components/*`、`store/theme.ts` 等是其它卡并行在途的内容，本卡未改、未回退、未提交。全仓 `git status` 中的其它改动与暂存内容与本卡无关。
