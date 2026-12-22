// 统一 fetch 封装：JSON 编解码 + 错误归一化 + AbortController 超时 + CSRF 双提交。
// 所有视图只走这里，不直接 fetch（本文件内部的 CSRF 引导探测除外）。
//
// 错误契约与 internal/core/httpapi 的 errorBody 对齐（handlers.go:58-69）：
//   { code, message, detail?, hint?, requires_restart? }
// 归一化后一律抛 ApiError：HTTP 状态与 code 永不丢（428 / 429 原样保留），
// Retry-After 解析成 retryAfter 秒数，供登录倒计时使用。

const CSRF_COOKIE = 'kore_csrf'
const CSRF_HEADER = 'X-Kore-CSRF'
const PASSWORD_HINT_HEADER = 'X-Kore-Password-Hint'

/** 默认请求超时（毫秒）。 */
export const DEFAULT_TIMEOUT_MS = 15_000
/** 登录 / 验证码请求的超时（毫秒）：口令校验是 PBKDF2 单飞，慢一点但不应无限等。 */
export const LOGIN_TIMEOUT_MS = 8_000

/** 错误体原样形状（Go errorBody 的 JSON 投影）。 */
export interface ApiErrorBody {
  code?: string
  message?: string
  detail?: unknown
  hint?: string
  requires_restart?: boolean
}

/** ApiError 的构造参数。 */
export interface ApiErrorInit {
  code: string
  message: string
  status?: number
  detail?: unknown
  hint?: string
  requiresRestart?: boolean
  retryAfter?: number | null
  cause?: unknown
}

/**
 * 归一化后的 API 错误。
 * - `code`：后端错误码（E_UNAUTHORIZED / E_RATELIMIT / E_CAPTCHA_REQUIRED …）；非 JSON 错误为 `HTTP_<status>`
 * - `status`：HTTP 状态码；0 表示请求没到达服务端（网络错误 / 超时 / 取消）
 * - `retryAfter`：Retry-After 解析出的秒数（无该响应头时为 null）
 */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly detail?: unknown
  readonly hint?: string
  readonly requiresRestart: boolean
  readonly retryAfter: number | null

  constructor(init: ApiErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause })
    this.name = 'ApiError'
    this.code = init.code
    this.status = init.status ?? 0
    this.detail = init.detail
    this.hint = init.hint
    this.requiresRestart = init.requiresRestart ?? false
    this.retryAfter = init.retryAfter ?? null
  }
}

/** apiFetch 的扩展请求参数：标准 RequestInit + 超时 / 跳过 401 全局通知。 */
export interface ApiRequestInit extends Omit<RequestInit, 'headers'> {
  headers?: HeadersInit
  /** 本次请求超时（毫秒）；apiFetch 第三参数优先。 */
  timeoutMs?: number
  /** true：401 不触发全局会话失效回调（调用方自己处理，如登录 / 会话探测）。 */
  skipAuthNotify?: boolean
}

type UnauthorizedListener = (error: ApiError) => void
type PasswordHintListener = (hint: boolean) => void

const unauthorizedListeners = new Set<UnauthorizedListener>()
const passwordHintListeners = new Set<PasswordHintListener>()

/**
 * 注册全局 401 回调（会话失效）：返回注销函数。
 * 登录 / 验证码等「认证尝试」路径不触发，避免把口令输错当成会话过期。
 */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener)
  return () => {
    unauthorizedListeners.delete(listener)
  }
}

/** 注册 X-Kore-Password-Hint 响应头回调（首登改密建议）；返回注销函数。 */
export function onPasswordHint(listener: PasswordHintListener): () => void {
  passwordHintListeners.add(listener)
  return () => {
    passwordHintListeners.delete(listener)
  }
}

function notifyUnauthorized(error: ApiError): void {
  for (const listener of [...unauthorizedListeners]) {
    try {
      listener(error)
    } catch (err) {
      // 单个订阅者出错不能中断请求链，也不能吞掉：记下来继续通知其它订阅者。
      console.error('401 回调执行失败', err)
    }
  }
}

function notifyPasswordHint(hint: boolean): void {
  for (const listener of [...passwordHintListeners]) {
    try {
      listener(hint)
    } catch (err) {
      console.error('密码提示回调执行失败', err)
    }
  }
}

/** 读 document.cookie 里的单键值；不存在返回空串。 */
function readCookie(name: string): string {
  for (const chunk of document.cookie.split(';')) {
    const kv = chunk.trim()
    if (!kv.startsWith(`${name}=`)) continue
    const raw = kv.slice(name.length + 1)
    try {
      return decodeURIComponent(raw)
    } catch {
      return raw
    }
  }
  return ''
}

// 服务端免 CSRF 的路径（middleware.go:isCSRFExempt）：登录 / 登出本身还没有或不再需要令牌。
const CSRF_EXEMPT_PATHS = new Set(['/api/v1/auth/login', '/api/v1/auth/logout', '/-/healthz'])

function isCsrfExempt(path: string): boolean {
  return CSRF_EXEMPT_PATHS.has(path)
}

// 认证尝试路径：其 401 是「凭证不对」，不是「会话失效」，不触发全局登出。
function isAuthAttemptPath(path: string): boolean {
  return path === '/api/v1/auth/login' || path === '/api/v1/auth/captcha'
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

// CSRF 缺失时的引导探测：先打公开探针，再试会话端点（有的部署在会话响应里补发 cookie）。
const CSRF_BOOTSTRAP_PATHS = ['/-/healthz', '/api/v1/auth/session']

/**
 * 取 CSRF token：cookie 已有就直接用；缺失时先发一次 GET 引导下发。
 * 仍取不到返回空串，由调用方转成可操作错误（不静默失败）。
 */
async function ensureCsrfToken(signal: AbortSignal): Promise<string> {
  const existing = readCookie(CSRF_COOKIE)
  if (existing) return existing
  let lastError: unknown
  for (const path of CSRF_BOOTSTRAP_PATHS) {
    try {
      await fetch(path, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal,
      })
    } catch (err) {
      if (signal.aborted) throw err
      lastError = err
      continue
    }
    const token = readCookie(CSRF_COOKIE)
    if (token) return token
  }
  if (lastError !== undefined) throw lastError
  return ''
}

/**
 * 解析 Retry-After 响应头为秒数：支持 delta-seconds 与 HTTP-date（RFC 9110 §10.2.3）。
 * 缺失或无法解析返回 null；HTTP-date 按当前时间折算、向上取整且不小于 0。
 */
export function parseRetryAfter(value: string | null | undefined): number | null {
  if (!value) return null
  const raw = value.trim()
  if (!raw) return null
  if (/^\d+$/.test(raw)) return Number(raw)
  const at = Date.parse(raw)
  if (Number.isNaN(at)) return null
  return Math.max(0, Math.ceil((at - Date.now()) / 1000))
}

function isAbortError(err: unknown): boolean {
  return err !== null && typeof err === 'object' && (err as { name?: string }).name === 'AbortError'
}

function decodeBody(raw: string, contentType: string | null): unknown {
  if (!raw) return undefined
  const trimmed = raw.trim()
  const jsonType = (contentType ?? '').toLowerCase().includes('json')
  if (!jsonType && !trimmed.startsWith('{') && !trimmed.startsWith('[')) return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function parseDetailObject(detail: unknown): Record<string, unknown> | null {
  if (detail === null || detail === undefined) return null
  if (typeof detail === 'object') return detail as Record<string, unknown>
  if (typeof detail !== 'string' || !detail.trim().startsWith('{')) return null
  try {
    const parsed: unknown = JSON.parse(detail)
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function hintFromDetail(detail: unknown): string | undefined {
  const parsed = parseDetailObject(detail)
  return typeof parsed?.hint === 'string' ? parsed.hint : undefined
}

function requiresRestartFromDetail(detail: unknown): boolean {
  return parseDetailObject(detail)?.requires_restart === true
}

/** 非 JSON / 空消息时的可读兜底文案（按状态码给出「怎么办」）。 */
function fallbackMessage(status: number, raw: string): string {
  const snippet = raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
  if (snippet && !snippet.startsWith('{') && !snippet.startsWith('[')) {
    return `请求失败（HTTP ${status}）：${snippet}`
  }
  switch (status) {
    case 400:
      return '请求参数不正确，请检查后重试'
    case 401:
      return '未登录或会话已过期，请重新登录'
    case 403:
      return '没有权限执行该操作'
    case 404:
      return '接口不存在或资源已删除'
    case 408:
      return '请求超时，请稍后重试'
    case 413:
      return '请求内容过大'
    case 428:
      return '需要先完成额外验证（如验证码或两步验证）'
    case 429:
      return '操作太频繁，请稍后再试'
    case 501:
      return '当前实例不支持该功能'
    case 502:
    case 503:
    case 504:
      return '服务暂时不可用，请稍后重试'
    default:
      return status >= 500 ? '服务内部错误，请稍后重试' : `请求失败（HTTP ${status}）`
  }
}

function normalizeError(status: number, data: unknown, raw: string, retryAfter: number | null): ApiError {
  const body: ApiErrorBody = data !== null && typeof data === 'object' ? (data as ApiErrorBody) : {}
  const code = typeof body.code === 'string' && body.code ? body.code : `HTTP_${status}`
  const message =
    typeof body.message === 'string' && body.message.trim() ? body.message : fallbackMessage(status, raw)
  const detail = body.detail
  return new ApiError({
    code,
    message,
    status,
    detail,
    hint: body.hint ?? hintFromDetail(detail),
    requiresRestart: body.requires_restart === true || requiresRestartFromDetail(detail),
    retryAfter,
  })
}

/**
 * 统一请求入口：JSON 编解码、错误归一化、超时、CSRF 双提交、401 通知、密码提示头解析。
 * - 非 GET/HEAD/OPTIONS 自动带 `X-Kore-CSRF`（缺 cookie 先引导一次，仍缺则报 E_CSRF_MISSING）
 * - 错误一律抛 ApiError（含 428 / 429 的原始 code 与 Retry-After）
 * - `timeoutOverride` 覆盖 `init.timeoutMs` 与默认 15s（登录传 LOGIN_TIMEOUT_MS）
 */
export async function apiFetch<T>(
  path: string,
  init: ApiRequestInit = {},
  timeoutOverride?: number,
): Promise<T> {
  const {
    timeoutMs: initTimeout,
    skipAuthNotify = false,
    signal: callerSignal,
    headers: rawHeaders,
    ...rest
  } = init
  const timeoutMs = timeoutOverride ?? initTimeout ?? DEFAULT_TIMEOUT_MS

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onCallerAbort = () => controller.abort()
  if (callerSignal) {
    if (callerSignal.aborted) controller.abort()
    else callerSignal.addEventListener('abort', onCallerAbort, { once: true })
  }

  try {
    const method = (rest.method ?? 'GET').toUpperCase()
    const headers = new Headers(rawHeaders)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')

    if (!SAFE_METHODS.has(method)) {
      const csrf = isCsrfExempt(path)
        ? readCookie(CSRF_COOKIE)
        : await ensureCsrfToken(controller.signal)
      if (csrf) headers.set(CSRF_HEADER, csrf)
      else if (!isCsrfExempt(path)) {
        throw new ApiError({
          code: 'E_CSRF_MISSING',
          message: '缺少 CSRF 令牌：请刷新页面后重试；如果仍然失败，请重新登录。',
        })
      }
    }

    const res = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...rest,
      method,
      headers,
      signal: controller.signal,
    })

    const retryAfter = parseRetryAfter(res.headers.get('Retry-After'))
    if (res.headers.get(PASSWORD_HINT_HEADER) === '1') notifyPasswordHint(true)

    const raw = await res.text()
    const data = decodeBody(raw, res.headers.get('Content-Type'))

    if (!res.ok) {
      const error = normalizeError(res.status, data, raw, retryAfter)
      if (res.status === 401 && !skipAuthNotify && !isAuthAttemptPath(path)) {
        notifyUnauthorized(error)
      }
      throw error
    }
    return data as T
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (timedOut) {
      throw new ApiError({
        code: 'E_TIMEOUT',
        message: `请求超时（${Math.round(timeoutMs / 1000)} 秒），请稍后重试`,
        cause: err,
      })
    }
    if (isAbortError(err)) {
      throw new ApiError({ code: 'E_ABORTED', message: '请求已取消', cause: err })
    }
    throw new ApiError({
      code: 'E_NETWORK',
      message: '无法连接到 Kore 服务，请确认服务已启动后重试',
      cause: err,
    })
  } finally {
    clearTimeout(timer)
    callerSignal?.removeEventListener('abort', onCallerAbort)
  }
}

function jsonRequest(method: string, body: unknown, init?: ApiRequestInit): ApiRequestInit {
  const headers = new Headers(init?.headers)
  if (body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  return {
    ...init,
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }
}

/** GET 请求。 */
export function apiGet<T>(path: string, init: ApiRequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...init, method: 'GET' })
}

/** POST JSON 请求。 */
export function apiPost<T>(path: string, body?: unknown, init?: ApiRequestInit): Promise<T> {
  return apiFetch<T>(path, jsonRequest('POST', body, init))
}

/** PUT JSON 请求。 */
export function apiPut<T>(path: string, body?: unknown, init?: ApiRequestInit): Promise<T> {
  return apiFetch<T>(path, jsonRequest('PUT', body, init))
}

/** DELETE 请求。 */
export function apiDelete<T>(path: string, init: ApiRequestInit = {}): Promise<T> {
  return apiFetch<T>(path, { ...init, method: 'DELETE' })
}

/**
 * 调插件方法：`POST /api/v1/invoke/{plugin}/{plugin}.{method}`。
 * `method` 传不带插件前缀的方法名：`invoke('cron', 'list')` → `/api/v1/invoke/cron/cron.list`。
 */
export function invoke<T = unknown>(
  plugin: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const id = encodeURIComponent(plugin)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params)
}

/** 把 catch 到的任意值归一成 ApiError（已是 ApiError 时原样返回）。 */
export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err
  if (err instanceof Error) {
    return new ApiError({ code: 'E_UNKNOWN', message: err.message || '未知错误', cause: err })
  }
  return new ApiError({
    code: 'E_UNKNOWN',
    message: typeof err === 'string' && err ? err : '未知错误',
    cause: err,
  })
}
