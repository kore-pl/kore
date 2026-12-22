// 登录视图：账号 + 口令 + 按需验证码 / 两步验证 → POST /api/v1/auth/login
// 设计口径：现代精致（Apple / Linear / Vercel 气质），克制留白 + 单点层级；
// 颜色全部走 main.css 既有令牌（var(--kore-*)），深浅色随 data-kore-effective 自动切换；
// 中文文案，错误分类型显示。成功不跳转：父组件按 store 的 authed() 切到控制台。
import { Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import {
  captcha,
  captchaError,
  loadCaptcha,
  login,
  needOtp,
  rateLimitedUntil,
} from '../store/auth'
import type { LoginErrorKind } from '../store/auth'

interface Notice {
  kind: LoginErrorKind | 'field'
  text: string
}

// 这些类型用「提示」样式（黄），其余用「错误」样式（红）。
const WARNING_KINDS = new Set<string>(['captcha', 'captcha-expired', 'otp', 'rate-limit'])

function BrandMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect
        x="1.25"
        y="1.25"
        width="25.5"
        height="25.5"
        rx="7.5"
        stroke="currentColor"
        stroke-width="1.5"
        opacity=".45"
      />
      <path
        d="M9 8v12M9 14l7.5-6M9 14l7.5 6"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

export default function Login() {
  const [username, setUsername] = createSignal('admin')
  const [password, setPassword] = createSignal('')
  const [showPassword, setShowPassword] = createSignal(false)
  const [otp, setOtp] = createSignal('')
  const [captchaAnswer, setCaptchaAnswer] = createSignal('')
  const [submitting, setSubmitting] = createSignal(false)
  const [captchaLoading, setCaptchaLoading] = createSignal(false)
  const [notice, setNotice] = createSignal<Notice | null>(null)

  let passwordEl: HTMLInputElement | undefined
  let otpEl: HTMLInputElement | undefined
  let captchaInputEl: HTMLInputElement | undefined

  // 秒级时钟：只在有倒计时（验证码过期 / 限速）时跑，组件卸载时清掉。
  const [now, setNow] = createSignal(Date.now())
  createEffect(
    () => Boolean(captcha()) || rateLimitedUntil() > 0,
    (active) => {
      if (!active) return
      const id = window.setInterval(() => setNow(Date.now()), 1000)
      return () => window.clearInterval(id)
    },
  )

  const rateLimitLeft = createMemo(() => {
    const until = rateLimitedUntil()
    return until > 0 ? Math.max(0, Math.ceil((until - now()) / 1000)) : 0
  })

  const captchaLeft = createMemo(() => {
    const challenge = captcha()
    if (!challenge || !challenge.expiresAt) return 0
    return Math.max(0, Math.ceil((challenge.expiresAt - now()) / 1000))
  })

  const noticeTone = () => (WARNING_KINDS.has(notice()?.kind ?? '') ? 'login-captcha-notice' : 'login-error')

  // 首次渲染后聚焦口令框（账号已自动填好）。
  onSettled(() => {
    passwordEl?.focus()
  })

  // 服务端要求两步验证时，把焦点送到 OTP 框。
  createEffect(
    () => needOtp(),
    (required, prev) => {
      if (required && !prev) otpEl?.focus()
    },
  )

  // 验证码出现 / 换一张后聚焦输入框。
  createEffect(
    () => captcha()?.id ?? '',
    (id, prev) => {
      if (id && id !== prev) captchaInputEl?.focus()
    },
  )

  async function refreshCaptcha() {
    setCaptchaLoading(true)
    setCaptchaAnswer('')
    try {
      await loadCaptcha()
    } finally {
      setCaptchaLoading(false)
    }
  }

  async function submit() {
    if (submitting() || rateLimitLeft() > 0) return
    const account = username().trim()
    if (!account) {
      setNotice({ kind: 'field', text: '请输入账号' })
      return
    }
    if (!password()) {
      setNotice({ kind: 'field', text: '请输入口令' })
      passwordEl?.focus()
      return
    }
    if (captcha() && !captchaAnswer().trim()) {
      setNotice({ kind: 'captcha', text: '请输入图片验证码（看不清可点图片换一张）' })
      captchaInputEl?.focus()
      return
    }
    if (needOtp() && !otp().trim()) {
      setNotice({ kind: 'otp', text: '请输入认证器上的 6 位验证码，或备用恢复码' })
      otpEl?.focus()
      return
    }

    setSubmitting(true)
    setNotice(null)
    try {
      const result = await login(account, password(), {
        otp: needOtp() ? otp().trim() : '',
        captchaId: captcha()?.id ?? '',
        captchaAnswer: captcha() ? captchaAnswer().trim() : '',
      })
      if (result.ok) return // 父组件按 authed() 切到控制台
      setNotice({ kind: result.kind ?? 'unknown', text: result.message ?? '登录失败，请重试' })
      if (result.kind === 'credentials') setPassword('')
      if (result.kind === 'captcha' || result.kind === 'captcha-expired') setCaptchaAnswer('')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      class="login-wrap"
      style="background: radial-gradient(1100px 520px at 50% -12%, color-mix(in srgb, var(--kore-info) 13%, transparent), transparent 68%);"
    >
      <form class="login-card" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <div class="login-brand" style="display:flex;align-items:center;gap:var(--kore-space-3)">
          <span style="display:inline-flex;color:var(--kore-info)">
            <BrandMark />
          </span>
          <span>Kore</span>
        </div>
        <div class="login-sub">管理员登录 · 本机控制台</div>

        {/* 账号：默认 admin，可改；标「已自动检测」说明为什么已填好（USABILITY 原则②） */}
        <div class="login-field">
          <div class="login-field-head">
            <label class="field-label" for="kore-username">账号</label>
            <span class="login-auto-tag">已自动检测</span>
          </div>
          <p class="field-help" id="kore-username-help">本机管理员账号，已为你填好，一般不用改。</p>
          <input
            id="kore-username"
            class="field-input"
            type="text"
            name="username"
            autocomplete="username"
            autocapitalize="off"
            spellcheck={false}
            placeholder="请输入账号"
            value={username()}
            onInput={(e) => setUsername(e.currentTarget.value)}
            aria-describedby="kore-username-help"
          />
        </div>

        {/* 口令：显隐切换（可选），触摸目标 44px */}
        <div class="login-field">
          <div class="login-field-head">
            <label class="field-label" for="kore-password">口令</label>
          </div>
          <p class="field-help" id="kore-password-help">安装时生成的管理员口令，输入后点「登录」。</p>
          <div style="display:flex;gap:var(--kore-space-2)">
            <input
              ref={(el) => {
                passwordEl = el
              }}
              id="kore-password"
              class="field-input"
              style="flex:1 1 auto;min-width:0"
              type={showPassword() ? 'text' : 'password'}
              name="password"
              autocomplete="current-password"
              placeholder="请输入口令"
              value={password()}
              onInput={(e) => setPassword(e.currentTarget.value)}
              aria-describedby="kore-password-help"
            />
            <button
              type="button"
              class="btn btn-ghost"
              style="min-width:var(--kore-touch)"
              aria-label={showPassword() ? '隐藏口令' : '显示口令'}
              aria-pressed={showPassword() ? 'true' : 'false'}
              onClick={() => setShowPassword((v) => !v)}
            >
              {showPassword() ? '隐藏' : '显示'}
            </button>
          </div>
        </div>

        {/* 图形验证码：只在服务端挑战态出现（首次口令错误后） */}
        <Show when={captcha()}>
          <div class="login-field">
            <div class="login-field-head">
              <label class="field-label" for="kore-captcha">验证码</label>
              <Show when={(captcha()?.expiresAt ?? 0) > 0 && captchaLeft() > 0}>
                <span class="login-auto-tag">{captchaLeft()} 秒后过期</span>
              </Show>
            </div>
            <p class="field-help" id="kore-captcha-help">
              为确认是本人操作，请填写下图字符；看不清可点图片或「换一张」。
            </p>
            <div class="kore-captcha-row">
              <button
                type="button"
                class="kore-captcha-img"
                style="display:flex;align-items:center;justify-content:center"
                onClick={() => void refreshCaptcha()}
                disabled={captchaLoading()}
                aria-label="验证码图片，点击换一张"
                title="点击换一张"
              >
                <Show
                  when={captcha()?.image}
                  fallback={<span style="color:var(--kore-text-3);font-size:var(--kore-font-12)">点击换一张</span>}
                >
                  <img
                    src={captcha()?.image}
                    alt="验证码图片"
                    style="display:block;width:100%;height:100%;object-fit:contain"
                  />
                </Show>
              </button>
              <button
                type="button"
                class="btn btn-ghost kore-captcha-swap"
                onClick={() => void refreshCaptcha()}
                disabled={captchaLoading()}
              >
                {captchaLoading() ? '加载中…' : '换一张'}
              </button>
            </div>
            <Show when={captcha()?.textQuestion}>
              <p class="field-help">看不了图？直接算这道题：{captcha()?.textQuestion}</p>
            </Show>
            <Show when={(captcha()?.expiresAt ?? 0) > 0 && captchaLeft() === 0}>
              <p class="field-help" style="color:var(--kore-warning)">验证码已过期，请点「换一张」。</p>
            </Show>
            <input
              ref={(el) => {
                captchaInputEl = el
              }}
              id="kore-captcha"
              class="field-input"
              type="text"
              name="captcha_answer"
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              maxlength={10}
              placeholder="请输入图片里的字符"
              value={captchaAnswer()}
              onInput={(e) => setCaptchaAnswer(e.currentTarget.value)}
              aria-describedby="kore-captcha-help"
            />
          </div>
        </Show>

        {/* 两步验证：只在服务端要求时出现 */}
        <Show when={needOtp()}>
          <div class="login-field">
            <div class="login-field-head">
              <label class="field-label" for="kore-otp">两步验证码</label>
            </div>
            <p class="field-help" id="kore-otp-help">
              打开认证器 App，输入 6 位数字；也可以输入备用恢复码。
            </p>
            <input
              ref={(el) => {
                otpEl = el
              }}
              id="kore-otp"
              class="field-input"
              type="text"
              name="otp"
              autocomplete="one-time-code"
              placeholder="6 位验证码或恢复码"
              value={otp()}
              onInput={(e) => setOtp(e.currentTarget.value)}
              aria-describedby="kore-otp-help"
            />
          </div>
        </Show>

        {/* 错误分类型：账号口令 / 验证码 / 限速倒计时 / 网络超时 */}
        <Show when={notice()}>
          <div class={noticeTone()} role="alert" aria-live="assertive">
            {notice()?.text}
            <Show when={rateLimitLeft() > 0}>
              <span class="login-note" style="display:block;margin-top:var(--kore-space-2)">
                还需等待 {rateLimitLeft()} 秒（不会自动重试）。
              </span>
            </Show>
          </div>
        </Show>
        <Show when={captchaError()}>
          <div class="login-error" role="status">
            {captchaError()}
          </div>
        </Show>

        <button
          type="submit"
          class="btn btn-primary btn-block"
          disabled={submitting() || rateLimitLeft() > 0}
          aria-busy={submitting() ? 'true' : 'false'}
        >
          {submitting() ? '登录中…' : rateLimitLeft() > 0 ? `${rateLimitLeft()} 秒后可重试` : '登录'}
        </button>

        <p class="login-note" style="margin:0">
          口令只在本机校验，不会发送到云端。连续输错会要求验证码并逐步延长等待时间。
        </p>
      </form>
    </div>
  )
}
