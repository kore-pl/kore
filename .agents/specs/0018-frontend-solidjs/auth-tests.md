# auth-tests · auth store 登录状态机单元测试（ADR-0080 阶段1）

> 状态: 已完成 · 里程碑: M5 · 归属: implementer（auth-tests）· 日期: 2026-12-23 · 基线: 当前共享工作树（未 commit）
> 任务: tree=tree-55511702ab6ffe3f · 只做本卡范围，不改任务树
> 写域: `web/src/store/auth.test.ts`、`web/package.json`（仅当 glob 需要调整）、本报告；`web/package.json` **未改**（`src/**/*.test.ts` 已覆盖新文件）
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) 阶段 1、`web/src/store/auth.ts`、`web/src/api/client.ts`、`internal/core/httpapi/handlers_auth.go` / `handlers_captcha.go` / `handlers_security.go`（真实契约）、[web-tests](./web-tests.md)（测试风格先例）

## 1. 结论

- 新增 `web/src/store/auth.test.ts`，**21 个用例 / 4 个 suite**，覆盖 `auth.ts` 的会话探测三态、登录状态机（成功 / 验证码 / 2FA / 限速 / 401 分类）、验证码加载、登出与全局 401。
- VM 内 `pnpm -C web test` **exit 0**：`tests 82 / suites 17 / pass 82 / fail 0 / skipped 0`（既有 61 例 + 新增 21 例）。
- VM 内 `pnpm -C web run build`（`tsc -b && vite build`）**exit 0**：517 modules，`built in 438ms`。
- 未改任何生产逻辑；未 commit / push；未新增依赖。

## 2. 方案

与既有测试同一方案：Node 24 内置 `node:test` + 原生 TypeScript 类型剥离，零新增依赖。

- 内存 stub 替换 `fetch`、`document.cookie`、`localStorage`；超时用例把 `setTimeout` 临时换成同步触发，`abort` 仍由真实 `AbortController` / `AbortSignal` 驱动（不是伪造 `ApiError`）。
- `auth.ts` 按源码风格写无扩展名相对 import，Node ESM 不认；测试进程内注册解析钩子补 `.ts`（同 `i18n/index.test.ts` 先例，不改业务源码）。
- 每个用例前 `clearSession()` + `setSessionReady(false)` + 重置 fetch，避免 Solid signal 的模块级状态串场。
- 断言真实语义：请求 URL / method / headers / JSON body、signal 状态变化、错误 kind 与可读文案，不做覆盖率凑数。

## 3. 用例清单（21 例）

| suite | 用例数 | 覆盖的真实分支 |
| --- | --- | --- |
| `initSession 会话探测` | **5** | ① 200 → `authed=true` + `systemInfo` + `sessionReady`，请求 `GET /api/v1/system/info`、`Accept: application/json`、`credentials: same-origin`、`cache: no-store`；② 401 → `unauthed`、`authed=false`、`systemInfo=null`、`initError=null`（不把 401 当网络错误），且不触发全局 401 回调（`skipAuthNotify`）；③ 网络错误 → `initError='无法连接到 Kore 服务，请确认服务正在运行'`；④ 超时 abort → `E_TIMEOUT` → 同一可读文案（真实 AbortSignal）；⑤ 并发探测复用同一次 fetch |
| `login 登录状态机` | **10** | ① 成功：`POST /api/v1/auth/login`，body 恰为 `username/password/otp/captcha_id/captcha_answer` 五字段、`Content-Type: application/json`、登录免 CSRF，成功后自动 `initSession(true)` 刷新系统信息；② 428 `E_CAPTCHA_REQUIRED` → `GET /api/v1/auth/captcha` 并暴露 `captcha`（id/image/textQuestion/expiresIn/expiresAt），带 `captchaId/captchaAnswer` 重试成功且清挑战态；③ 401 `E_CAPTCHA_INVALID` + `detail=captcha_expired` → 刷新验证码、kind=`captcha-expired`、文案「验证码已过期，已为你换了一张新的」；④ 非过期 `E_CAPTCHA_INVALID` → kind=`captcha`、保留后端文案、刷新；⑤ 401 `E_UNAUTHORIZED` → kind=`credentials`、文案「账号或口令错误」；⑥ 401 文案含「验证码」→ 展开验证码而不是误报账号错误；⑦ 429 + `Retry-After: 7` → `rateLimitedUntil = now+7s`、kind=`rate-limit`、`retryAfter=7`、只发一次请求（不自动重试）；⑧ 429 无 `Retry-After` → 只给文案、`rateLimitedUntil=0`；⑨ 428 `E_2FA_REQUIRED` → `needOtp=true`，带 `otp` 重试成功并复位；⑩ 401 `E_2FA_INVALID` → 保持 `needOtp` 并给可读文案 |
| `loadCaptcha 验证码加载` | **2** | ① 成功：字段映射 + `expiresAt` 计算 + `captchaError=null`；② 429 + `Retry-After: 60` → 返回 null、`captchaError` 可读、记录限速截止、不自动重试 |
| `logout 与全局 401` | **4** | ① `logout` 调 `POST /api/v1/auth/logout` 并清空 `authed/systemInfo`、`sessionReady=true`；② 登出请求失败也清本地状态（幂等终止）；③ 全局 401 回调（非认证尝试路径）把状态切回未登录并清空系统信息；④ 认证尝试路径的 401 不触发全局登出（登录失败不踢掉已登录会话） |

## 4. VM 证据（必须项）

- **VM**：自建临时 `kore-at1`，Ubuntu 24.04.5 LTS（kernel `6.8.0-147-generic`），4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.82`；`noble.img` 的 30G qcow2 overlay + cloud-init NoCloud seed + `virt-install --import`；宿主无 `/dev/kvm`，QEMU TCG 运行。验证完已销毁，未碰其它域（清理后 `virsh list --all` 仍只有原有的 `tiny10-live` / `win11-live` 两个关闭域）。
- **工具链**：VM 内安装 Node `v24.21.0`（官方 tarball）、pnpm `12.26.0`（`npm install -g`）、npm `11.19.0`。
- **工作树传输**：tar over ssh，排除 `.git`、`.verify-gocache*`、`web/dist`、`web/node_modules`、`web/.cache`、`.tmp`、`data`、`bin`、`logs`、`dist-legacy`；`node_modules` 由 VM 内 `pnpm install --frozen-lockfile` 重建。
- **命令与退出码**：

| 命令（VM 内） | 退出码 | 关键输出 |
| --- | --- | --- |
| `pnpm -C web install --frozen-lockfile` | **0** | 45 packages；lockfile 未变；`Done in 1m 10.3s` |
| `pnpm -C web test` | **0** | `tests 82 / suites 17 / pass 82 / fail 0 / skipped 0`，185 ms |
| `pnpm -C web run build` | **0** | `tsc -b && vite build`；517 modules；`built in 438ms`；`index.js` 150.59 kB / gzip 53.74 kB |

- **一次失败留痕**：首次 `pnpm -C web run build` exit 1，`src/views/registry.tsx(85,27): error TS2307: Cannot find module './logs/index'`。原因不是代码缺陷，而是本卡传输时 `tar --exclude=logs` 把 `web/src/views/logs/` 一并排除了；补传该目录后重跑 exit 0。失败日志保留为 `03a-pnpm-build-attempt1-missing-logs-dir.log`，成功日志为 `03-pnpm-build.log`。
- **证据文件**：`.agents/specs/0018-frontend-solidjs/evidence/ubuntu-noble/auth-tests/`（`00-vm-env.log` / `01-pnpm-install.log` / `02-pnpm-test.log` / `03a-pnpm-build-attempt1-missing-logs-dir.log` / `03-pnpm-build.log` / `04-vm-cleanup.log`）。

## 5. 未验证项

- **真实浏览器 / 真实网络层**未测：本卡是纯逻辑 + 内存 stub，不是 E2E；登录页交互、验证码图片显示、2FA 输入框聚焦、429 倒计时 UI 仍需 E2E 卡在真实实例上验证。
- **Solid 响应式副作用**未覆盖：测试只读写 signal，不验证组件在 `createEffect` / `onSettled` 下的渲染行为。
- **localStorage 路径**：`auth.ts` 当前不读 localStorage，测试里只注入了内存 stub 做隔离，没有可断言的行为。
- **超时用例**用同步触发的 `setTimeout` stub 驱动真实 abort；真实 15s / 8s 计时的墙钟行为未在本卡验证（`client.test.ts` 已覆盖 20ms 超时路径）。
- **未 commit / push**（按任务纪律，由 lead 决定入库）。
