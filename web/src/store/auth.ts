// 认证会话状态：sessionReady / authed / systemInfo / initError / passwordHint
// 替换 app.js 里散落各处的 state.authed / state.info / state.passwordHint。
//
// 契约（internal/core/httpapi，inventory §4）：
// - GET /api/v1/system/info 三态：200 已登录 / 401 未登录 / 其它错误 = 真错误（不把 401 当网络错误）
// - POST /api/v1/auth/login → 428 验证码 / 2FA、401 凭证或验证码、429 限速（Retry-After）
// - GET /api/v1/auth/captcha → { captcha_id, image, text_question, expires_in }
// - POST /api/v1/auth/logout、POST /api/v1/auth/password
import { createSignal } from 'solid-js'
import {
  LOGIN_TIMEOUT_MS,
  apiGet,
  apiPost,
  onPasswordHint,
  onUnauthorized,
  toApiError,
  type ApiError,
} from '../api/client'

export interface PluginInfo {
  id: string
  name: string
  version: string
  lifecycle: 'resident' | 'lazy' | 'oneshot'
  state: 'enabled' | 'disabled'
  supervisor_state: string
  methods: string[]
  entry: string
  size_bytes: number
  requires_kore?: string
  description?: string
}

export interface SystemInfo {
  version: string
  paths: {
    install_dir: string
    state_dir: string
    run_dir: string
    index_dir: string
    config_file: string
  }
  plugins: PluginInfo[]
  supervisor: {
    resident: number
    resident_cap: number
    lazy_slots: number
    lazy_slots_cap: number
  }
  demotion?: { enabled: boolean; reason: string }
  /** 面板入口投影（ADR-0081 S3）；旧内核没有该字段时按无入口处理。 */
  panel?: {
    /** panel.default_entry 的生效值：shell / panel。 */
    default_entry?: string
    /** 当前可用的面板入口 URL；空串 = 未安装 / 未启用 / 未允许。 */
    entry_url?: string
  }
  timestamp?: number
}

/** 会话探测的三态结果。 */
export type SessionState = 'authed' | 'unauthed' | 'error'

// ==== 全局状态 signal ====
export const [authed, setAuthed] = createSignal(false)
export const [systemInfo, setSystemInfo] = createSignal<SystemInfo | null>(null)
export const [initError, setInitError] = createSignal<string | null>(null)
export const [sessionReady, setSessionReady] = createSignal(false)
// 首登改密建议（X-Kore-Password-Hint 响应头）：非阻断，Shell / 设置页消费。
export const [passwordHint, setPasswordHint] = createSignal(false)

// ==== 登录挑战状态（登录视图消费）====
export interface CaptchaChallenge {
  id: string
  image: string
  textQuestion: string
  expiresIn: number
  /** 过期时刻（epoch ms）；后端没给 expires_in 时为 0（UI 不显示倒计时）。 */
  expiresAt: number
}

interface CaptchaBody {
  captcha_id?: string
  image?: string
  text_question?: string
  expires_in?: number
}

export const [captcha, setCaptcha] = createSignal<CaptchaChallenge | null>(null)
export const [captchaError, setCaptchaError] = createSignal<string | null>(null)
export const [needOtp, setNeedOtp] = createSignal(false)
/** 限速解除时刻（epoch ms）；0 表示未限速。 */
export const [rateLimitedUntil, setRateLimitedUntil] = createSignal(0)

export interface LoginOptions {
  otp?: string
  captchaId?: string
  captchaAnswer?: string
}

export type LoginErrorKind =
  | 'credentials'
  | 'captcha'
  | 'captcha-expired'
  | 'otp'
  | 'rate-limit'
  | 'network'
  | 'timeout'
  | 'denied'
  | 'server'
  | 'unknown'

export interface LoginResult {
  ok: boolean
  kind?: LoginErrorKind
  message?: string
  /** 429 时的 Retry-After 秒数。 */
  retryAfter?: number
}

interface ProbeResult {
  state: SessionState
  info: SystemInfo | null
  error: string | null
}

async function probeSession(): Promise<ProbeResult> {
  try {
    // 401 由本函数显式分流，不再触发全局「会话失效」通知。
    const info = await apiGet<SystemInfo>('/api/v1/system/info', { skipAuthNotify: true })
    return { state: 'authed', info, error: null }
  } catch (err) {
    const error = toApiError(err)
    // 401 = 未登录（正常态，渲染登录页），不是网络错误。
    if (error.status === 401) return { state: 'unauthed', info: null, error: null }
    const message =
      error.code === 'E_TIMEOUT' || error.code === 'E_NETWORK'
        ? '无法连接到 Kore 服务，请确认服务正在运行'
        : error.message || '无法连接到后端'
    return { state: 'error', info: null, error: message }
  }
}

function applyProbe(result: ProbeResult): void {
  setAuthed(result.state === 'authed')
  setSystemInfo(result.info)
  setInitError(result.error)
  setSessionReady(true)
}

let probeInFlight: Promise<ProbeResult> | null = null

/**
 * 探测会话：GET /api/v1/system/info。
 * 并发调用复用同一次探测；`force` 强制重新探测（登录成功后刷新系统信息用）。
 */
export function initSession(force = false): Promise<SessionState> {
  if (!force && probeInFlight) return probeInFlight.then((result) => result.state)
  const probe = probeSession()
  probeInFlight = probe
  void probe.finally(() => {
    if (probeInFlight === probe) probeInFlight = null
  })
  return probe.then((result) => {
    applyProbe(result)
    return result.state
  })
}

/** 清空会话与登录挑战状态（登出、401、改密成功后共用）。 */
export function clearSession(): void {
  setAuthed(false)
  setSystemInfo(null)
  setInitError(null)
  setPasswordHint(false)
  setCaptcha(null)
  setCaptchaError(null)
  setNeedOtp(false)
  setRateLimitedUntil(0)
}

// 全局 401：会话失效统一回登录页（App 按 authed 切换），不吞。
onUnauthorized(() => {
  clearSession()
  setSessionReady(true)
})

onPasswordHint((hint) => setPasswordHint(hint))

function markRateLimited(error: { retryAfter: number | null }): number {
  const seconds = error.retryAfter ?? 0
  if (seconds > 0) setRateLimitedUntil(Date.now() + seconds * 1000)
  return seconds
}

/** 拉取（或刷新）图形验证码；失败时把可读原因写进 captchaError 并返回 null。 */
export async function loadCaptcha(): Promise<CaptchaChallenge | null> {
  setCaptchaError(null)
  try {
    const body = await apiGet<CaptchaBody>('/api/v1/auth/captcha', { timeoutMs: LOGIN_TIMEOUT_MS })
    const expiresIn = typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 0
    const challenge: CaptchaChallenge = {
      id: body.captcha_id ?? '',
      image: body.image ?? '',
      textQuestion: body.text_question ?? '',
      expiresIn,
      expiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0,
    }
    setCaptcha(challenge)
    return challenge
  } catch (err) {
    const error = toApiError(err)
    if (error.status === 429) markRateLimited(error)
    setCaptchaError(error.message || '验证码加载失败，请重试')
    return null
  }
}

async function handleLoginError(error: ApiError): Promise<LoginResult> {
  // 429 先判：服务端已给 Retry-After，只显示倒计时，绝不自动重试。
  if (error.status === 429) {
    const retryAfter = markRateLimited(error)
    return {
      ok: false,
      kind: 'rate-limit',
      message: error.message || '尝试太频繁，请稍后再试',
      retryAfter: retryAfter || undefined,
    }
  }
  // 两步验证：口令已对，只差 OTP / 恢复码。
  if (error.code === 'E_2FA_REQUIRED' || error.code === 'E_2FA_INVALID') {
    setNeedOtp(true)
    return { ok: false, kind: 'otp', message: error.message || '请输入认证器上的验证码' }
  }
  // 验证码挑战：拉一张新图并显示「为什么多一步」。
  if (error.code === 'E_CAPTCHA_REQUIRED') {
    await loadCaptcha()
    return {
      ok: false,
      kind: 'captcha',
      message: error.message || '密码错误次数过多，请填写验证码后再试',
    }
  }
  if (error.code === 'E_CAPTCHA_INVALID') {
    const expired = typeof error.detail === 'string' && error.detail.includes('captcha_expired')
    await loadCaptcha()
    return {
      ok: false,
      kind: expired ? 'captcha-expired' : 'captcha',
      message: expired ? '验证码已过期，已为你换了一张新的' : error.message || '验证码不正确，请重新输入',
    }
  }
  if (error.status === 401) {
    // 首次口令错时后端文案是「密码错误，请输入右侧验证码」：此时应展开验证码而不是说账号错。
    if (error.message.includes('验证码')) {
      await loadCaptcha()
      return { ok: false, kind: 'captcha', message: error.message }
    }
    return { ok: false, kind: 'credentials', message: '账号或口令错误' }
  }
  if (error.code === 'E_IP_DENIED' || error.status === 403) {
    return { ok: false, kind: 'denied', message: error.message || '当前网络地址不在允许登录的范围内' }
  }
  if (error.code === 'E_TIMEOUT') {
    return { ok: false, kind: 'timeout', message: '登录请求超时，请检查网络后重试' }
  }
  if (error.code === 'E_NETWORK') {
    return { ok: false, kind: 'network', message: '无法连接到后端，请确认 Kore 服务正在运行' }
  }
  return { ok: false, kind: 'server', message: error.message || '登录失败，请稍后重试' }
}

/**
 * 完整登录流程：POST /api/v1/auth/login → 成功则刷新系统信息。
 * 不自动重试；429 只回报 Retry-After 让 UI 倒计时。
 */
export async function login(
  username: string,
  password: string,
  opts: LoginOptions = {},
): Promise<LoginResult> {
  try {
    await apiPost<{ authenticated?: boolean; expires_at?: string }>(
      '/api/v1/auth/login',
      {
        username,
        password,
        otp: opts.otp ?? '',
        captcha_id: opts.captchaId ?? '',
        captcha_answer: opts.captchaAnswer ?? '',
      },
      { timeoutMs: LOGIN_TIMEOUT_MS, skipAuthNotify: true },
    )
  } catch (err) {
    return handleLoginError(toApiError(err))
  }
  // 成功：清挑战态，刷新系统信息；父组件按 authed() 切到控制台。
  setNeedOtp(false)
  setCaptcha(null)
  setRateLimitedUntil(0)
  const state = await initSession(true)
  if (state === 'authed') return { ok: true }
  if (state === 'unauthed') {
    return { ok: false, kind: 'credentials', message: '登录成功但会话未生效，请重试' }
  }
  return { ok: false, kind: 'server', message: '登录成功，但读取系统信息失败，请刷新页面重试' }
}

/** 登出：POST /api/v1/auth/logout，无论成败都清本地状态（幂等的会话终止）。 */
export async function logout(): Promise<void> {
  try {
    await apiPost('/api/v1/auth/logout')
  } catch {
    // 后端不可达 / 会话已失效时也要清本地态，否则 UI 停在已登录假象。
  } finally {
    clearSession()
    setSessionReady(true)
  }
}

/**
 * 改口令：POST /api/v1/auth/password { username, current_password, new_password }。
 * 服务端成功后吊销全部会话（含本会话），因此本地同步清空并要求重新登录。
 */
export async function changePassword(
  username: string,
  currentPassword: string,
  newPassword: string,
): Promise<{ ok: boolean; message?: string }> {
  try {
    // 401 = 当前口令不对，属于本调用自己的错误，不触发全局登出。
    await apiPost(
      '/api/v1/auth/password',
      { username, current_password: currentPassword, new_password: newPassword },
      { skipAuthNotify: true },
    )
  } catch (err) {
    return { ok: false, message: toApiError(err).message || '口令修改失败' }
  }
  clearSession()
  setSessionReady(true)
  return { ok: true }
}
