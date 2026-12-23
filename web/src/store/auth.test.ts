/// <reference types="node" />
// store/auth.ts 单元测试：会话探测三态、登录状态机（验证码 / 2FA / 限速 / 401）、登出与全局 401。
// 用内存 stub 替换 fetch / document.cookie / localStorage；不联网、不起服务、不改生产逻辑。
// Node ESM 不认无扩展名相对 import：注册一个只在测试进程内生效的解析钩子（同 i18n/index.test.ts 先例）。
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { beforeEach, describe, it } from 'node:test'

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context)
    } catch (err) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../')
      if (relative && context.parentURL?.includes('.ts')) {
        return nextResolve(`${specifier}.ts`, context)
      }
      throw err
    }
  },
})

// ==== 浏览器环境的最小内存替身 ====
// document.cookie：client.ts 读 CSRF 令牌用。
const docStub: { cookie: string } = { cookie: '' }
Object.defineProperty(globalThis, 'document', { value: docStub, configurable: true, writable: true })

// localStorage：auth.ts 当前不读它，但按测试隔离统一注入，避免将来间接依赖落到真实环境。
const storage = new Map<string, string>()
const localStorageStub = {
  getItem: (key: string): string | null => storage.get(key) ?? null,
  setItem: (key: string, value: string): void => {
    storage.set(key, String(value))
  },
  removeItem: (key: string): void => {
    storage.delete(key)
  },
  clear: (): void => storage.clear(),
  key: (index: number): string | null => [...storage.keys()][index] ?? null,
  get length(): number {
    return storage.size
  },
}
Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageStub,
  configurable: true,
  writable: true,
})

const auth = await import('./auth.ts')
const client = await import('../api/client.ts')

const {
  authed,
  systemInfo,
  initError,
  sessionReady,
  captcha,
  captchaError,
  needOtp,
  rateLimitedUntil,
  initSession,
  login,
  logout,
  loadCaptcha,
  clearSession,
  setSessionReady,
} = auth
const { apiGet, apiPost, onUnauthorized } = client

type FetchCall = { url: string; init: RequestInit }
type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>

let calls: FetchCall[] = []

function installFetch(handler: FetchHandler): FetchCall[] {
  calls = []
  const fake = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    calls.push({ url, init })
    return handler(url, init)
  }
  Object.defineProperty(globalThis, 'fetch', { value: fake, configurable: true, writable: true })
  return calls
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}

function headerOf(call: FetchCall, name: string): string | null {
  return new Headers(call.init.headers).get(name)
}

function bodyOf(call: FetchCall): Record<string, unknown> {
  assert.equal(typeof call.init.body, 'string', '请求应带 JSON body')
  return JSON.parse(call.init.body as string) as Record<string, unknown>
}

const INFO = {
  version: '0.1.0',
  paths: {
    install_dir: '/opt/kore',
    state_dir: '/var/lib/kore',
    run_dir: '/run/kore',
    index_dir: '/opt/kore/index',
    config_file: '/etc/kore/config.yaml',
  },
  plugins: [],
  supervisor: { resident: 0, resident_cap: 2, lazy_slots: 0, lazy_slots_cap: 4 },
}

beforeEach(() => {
  docStub.cookie = ''
  storage.clear()
  clearSession()
  setSessionReady(false)
  installFetch(() => jsonResponse({}))
})

describe('initSession 会话探测', () => {
  it('200：标记已登录并写入系统信息', async () => {
    const seen = installFetch(() => jsonResponse(INFO))
    const state = await initSession()
    assert.equal(state, 'authed')
    assert.equal(authed(), true)
    assert.deepEqual(systemInfo(), INFO)
    assert.equal(initError(), null)
    assert.equal(sessionReady(), true)
    assert.equal(seen.length, 1)
    assert.equal(seen[0].url, '/api/v1/system/info')
    assert.equal(seen[0].init.method, 'GET')
    assert.equal(headerOf(seen[0], 'Accept'), 'application/json')
    assert.equal(seen[0].init.credentials, 'same-origin')
    assert.equal(seen[0].init.cache, 'no-store')
  })

  it('401：视为未登录而不是网络错误，不触发全局 401 回调', async () => {
    const notified: unknown[] = []
    const off = onUnauthorized((err) => notified.push(err))
    try {
      installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED', message: '未登录' }, 401))
      const state = await initSession()
      assert.equal(state, 'unauthed')
      assert.equal(authed(), false)
      assert.equal(systemInfo(), null)
      assert.equal(initError(), null)
      assert.equal(sessionReady(), true)
      assert.equal(notified.length, 0)
    } finally {
      off()
    }
  })

  it('网络错误：initError 给可读文案', async () => {
    installFetch(() => {
      throw new TypeError('fetch failed')
    })
    const state = await initSession()
    assert.equal(state, 'error')
    assert.equal(authed(), false)
    assert.equal(initError(), '无法连接到 Kore 服务，请确认服务正在运行')
    assert.equal(sessionReady(), true)
  })

  it('超时：abort 触发 E_TIMEOUT，initError 给可读文案', async () => {
    installFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init.signal
          assert.ok(signal)
          const onAbort = () => reject(new DOMException('aborted', 'AbortError'))
          if (signal.aborted) onAbort()
          else signal.addEventListener('abort', onAbort, { once: true })
        }),
    )
    const realSetTimeout = globalThis.setTimeout
    // 把客户端超时计时器变成同步触发：abort 仍由真实 AbortController / AbortSignal 驱动。
    globalThis.setTimeout = (() => {
      return ((fn: () => void) => {
        fn()
        return 0
      }) as unknown as typeof setTimeout
    })()
    try {
      const state = await initSession()
      assert.equal(state, 'error')
      assert.equal(authed(), false)
      assert.equal(initError(), '无法连接到 Kore 服务，请确认服务正在运行')
    } finally {
      globalThis.setTimeout = realSetTimeout
    }
  })

  it('并发探测复用同一次请求', async () => {
    let release!: (res: Response) => void
    const gate = new Promise<Response>((resolve) => {
      release = resolve
    })
    const seen = installFetch(() => gate)
    const first = initSession()
    const second = initSession()
    release(jsonResponse(INFO))
    const states = await Promise.all([first, second])
    assert.deepEqual(states, ['authed', 'authed'])
    assert.equal(seen.length, 1)
  })
})

describe('login 登录状态机', () => {
  it('成功：POST /api/v1/auth/login 带五个字段，随后刷新会话', async () => {
    const seen = installFetch((url) => {
      if (url === '/api/v1/auth/login') return jsonResponse({ authenticated: true })
      if (url === '/api/v1/system/info') return jsonResponse(INFO)
      return jsonResponse({}, 404)
    })
    const result = await login('admin', 's3cret')
    assert.deepEqual(result, { ok: true })
    assert.equal(seen.length, 2)
    assert.equal(seen[0].url, '/api/v1/auth/login')
    assert.equal(seen[0].init.method, 'POST')
    assert.equal(headerOf(seen[0], 'Content-Type'), 'application/json')
    // 登录是服务端 CSRF 豁免路径：即使 cookie 为空也不引导、不带 X-Kore-CSRF。
    assert.equal(headerOf(seen[0], 'X-Kore-CSRF'), null)
    assert.deepEqual(bodyOf(seen[0]), {
      username: 'admin',
      password: 's3cret',
      otp: '',
      captcha_id: '',
      captcha_answer: '',
    })
    assert.equal(seen[1].url, '/api/v1/system/info')
    assert.equal(authed(), true)
    assert.deepEqual(systemInfo(), INFO)
  })

  it('428 E_CAPTCHA_REQUIRED：拉验证码并暴露挑战；带 captcha_id / captcha_answer 重试成功', async () => {
    let loginAttempts = 0
    const seen = installFetch((url) => {
      if (url === '/api/v1/auth/login') {
        loginAttempts += 1
        if (loginAttempts === 1) {
          return jsonResponse(
            { code: 'E_CAPTCHA_REQUIRED', message: '密码错误次数过多，请填写验证码后再试' },
            428,
          )
        }
        return jsonResponse({ authenticated: true })
      }
      if (url === '/api/v1/auth/captcha') {
        return jsonResponse({
          captcha_id: 'cap-1',
          image: 'data:image/png;base64,xx',
          text_question: '3 + 4 = ?',
          expires_in: 120,
        })
      }
      if (url === '/api/v1/system/info') return jsonResponse(INFO)
      return jsonResponse({}, 404)
    })

    const first = await login('admin', 'bad')
    assert.equal(first.ok, false)
    assert.equal(first.kind, 'captcha')
    assert.equal(first.message, '密码错误次数过多，请填写验证码后再试')
    assert.equal(captcha()?.id, 'cap-1')
    assert.equal(captcha()?.image, 'data:image/png;base64,xx')
    assert.equal(captcha()?.textQuestion, '3 + 4 = ?')
    assert.equal(captcha()?.expiresIn, 120)
    assert.ok((captcha()?.expiresAt ?? 0) > Date.now())
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/api/v1/auth/login', '/api/v1/auth/captcha'],
    )
    assert.equal(seen[1].init.method, 'GET')

    const second = await login('admin', 'good', { captchaId: 'cap-1', captchaAnswer: '7' })
    assert.deepEqual(second, { ok: true })
    assert.deepEqual(bodyOf(seen[2]), {
      username: 'admin',
      password: 'good',
      otp: '',
      captcha_id: 'cap-1',
      captcha_answer: '7',
    })
    // 登录成功后清挑战态。
    assert.equal(captcha(), null)
    assert.equal(authed(), true)
  })

  it('401 E_CAPTCHA_INVALID：刷新验证码并保留可读错误（过期换新图）', async () => {
    const seen = installFetch((url) => {
      if (url === '/api/v1/auth/login') {
        return jsonResponse(
          {
            code: 'E_CAPTCHA_INVALID',
            message: '验证码不对或已过期，请点『换一张』后再输入一次',
            detail: 'captcha_expired',
          },
          401,
        )
      }
      if (url === '/api/v1/auth/captcha') return jsonResponse({ captcha_id: 'cap-new', expires_in: 60 })
      return jsonResponse({}, 404)
    })
    const result = await login('admin', 'pw', { captchaId: 'cap-old', captchaAnswer: 'x' })
    assert.equal(result.ok, false)
    assert.equal(result.kind, 'captcha-expired')
    assert.equal(result.message, '验证码已过期，已为你换了一张新的')
    assert.equal(captcha()?.id, 'cap-new')
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/api/v1/auth/login', '/api/v1/auth/captcha'],
    )
  })

  it('401 E_CAPTCHA_INVALID（非过期）：保留后端文案并刷新', async () => {
    installFetch((url) => {
      if (url === '/api/v1/auth/login') {
        return jsonResponse(
          { code: 'E_CAPTCHA_INVALID', message: '验证码不对', detail: 'captcha_invalid' },
          401,
        )
      }
      if (url === '/api/v1/auth/captcha') return jsonResponse({ captcha_id: 'cap-2' })
      return jsonResponse({}, 404)
    })
    const result = await login('admin', 'pw', { captchaId: 'cap-old', captchaAnswer: 'x' })
    assert.equal(result.kind, 'captcha')
    assert.equal(result.message, '验证码不对')
    assert.equal(captcha()?.id, 'cap-2')
    // 后端没给 expires_in：expiresIn / expiresAt 归零，UI 不显示倒计时。
    assert.equal(captcha()?.expiresIn, 0)
    assert.equal(captcha()?.expiresAt, 0)
  })

  it('401 E_UNAUTHORIZED：给「账号或口令错误」可读文案', async () => {
    installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED', message: '账号或口令错误' }, 401))
    const result = await login('admin', 'wrong')
    assert.equal(result.ok, false)
    assert.equal(result.kind, 'credentials')
    assert.equal(result.message, '账号或口令错误')
    assert.equal(needOtp(), false)
    assert.equal(captcha(), null)
  })

  it('401 文案提到验证码：展开验证码而不是误报账号错误', async () => {
    const seen = installFetch((url) => {
      if (url === '/api/v1/auth/login') {
        return jsonResponse({ code: 'E_UNAUTHORIZED', message: '密码错误，请输入右侧验证码' }, 401)
      }
      if (url === '/api/v1/auth/captcha') return jsonResponse({ captcha_id: 'cap-x' })
      return jsonResponse({}, 404)
    })
    const result = await login('admin', 'wrong')
    assert.equal(result.kind, 'captcha')
    assert.equal(result.message, '密码错误，请输入右侧验证码')
    assert.equal(captcha()?.id, 'cap-x')
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/api/v1/auth/login', '/api/v1/auth/captcha'],
    )
  })

  it('429：记录 Retry-After 截止时刻，且不自动重试', async () => {
    const seen = installFetch(() =>
      jsonResponse(
        { code: 'E_RATELIMIT', message: '尝试太频繁，请 7 秒后再试' },
        429,
        { 'Retry-After': '7' },
      ),
    )
    const before = Date.now()
    const result = await login('admin', 'wrong')
    const after = Date.now()
    assert.equal(result.ok, false)
    assert.equal(result.kind, 'rate-limit')
    assert.equal(result.retryAfter, 7)
    assert.equal(result.message, '尝试太频繁，请 7 秒后再试')
    assert.ok(rateLimitedUntil() >= before + 7000, `rateLimitedUntil=${rateLimitedUntil()}`)
    assert.ok(rateLimitedUntil() <= after + 7000, `rateLimitedUntil=${rateLimitedUntil()}`)
    // 只发了一次登录请求：429 只回报倒计时，不自动重试。
    assert.equal(seen.length, 1)
  })

  it('429 无 Retry-After：只显示文案，不设倒计时', async () => {
    installFetch(() => jsonResponse({ code: 'E_RATELIMIT', message: '登录校验繁忙，请稍后重试' }, 429))
    const result = await login('admin', 'pw')
    assert.equal(result.kind, 'rate-limit')
    assert.equal(result.retryAfter, undefined)
    assert.equal(result.message, '登录校验繁忙，请稍后重试')
    assert.equal(rateLimitedUntil(), 0)
  })

  it('2FA：428 E_2FA_REQUIRED 设置 needOtp，带 otp 重试成功', async () => {
    let attempts = 0
    const seen = installFetch((url) => {
      if (url === '/api/v1/auth/login') {
        attempts += 1
        if (attempts === 1) {
          return jsonResponse(
            { code: 'E_2FA_REQUIRED', message: '请输入认证器上的 6 位验证码，或使用备用恢复码' },
            428,
          )
        }
        return jsonResponse({ authenticated: true })
      }
      if (url === '/api/v1/system/info') return jsonResponse(INFO)
      return jsonResponse({}, 404)
    })
    const first = await login('admin', 'pw')
    assert.equal(first.ok, false)
    assert.equal(first.kind, 'otp')
    assert.equal(first.message, '请输入认证器上的 6 位验证码，或使用备用恢复码')
    assert.equal(needOtp(), true)

    const second = await login('admin', 'pw', { otp: '123456' })
    assert.deepEqual(second, { ok: true })
    assert.equal(bodyOf(seen[1]).otp, '123456')
    assert.equal(needOtp(), false)
    assert.equal(authed(), true)
  })

  it('2FA 码错：401 E_2FA_INVALID 仍保持 needOtp 并给可读文案', async () => {
    installFetch(() =>
      jsonResponse(
        { code: 'E_2FA_INVALID', message: '验证码或恢复码不正确，请重新输入（每 30 秒会更新一次）' },
        401,
      ),
    )
    const result = await login('admin', 'pw', { otp: '000000' })
    assert.equal(result.ok, false)
    assert.equal(result.kind, 'otp')
    assert.equal(result.message, '验证码或恢复码不正确，请重新输入（每 30 秒会更新一次）')
    assert.equal(needOtp(), true)
  })
})

describe('loadCaptcha 验证码加载', () => {
  it('成功：映射字段并计算过期时刻', async () => {
    installFetch(() =>
      jsonResponse({
        captcha_id: 'c1',
        image: 'data:image/png;base64,yy',
        text_question: '1 + 2 = ?',
        expires_in: 30,
      }),
    )
    const challenge = await loadCaptcha()
    assert.equal(challenge?.id, 'c1')
    assert.equal(challenge?.image, 'data:image/png;base64,yy')
    assert.equal(challenge?.textQuestion, '1 + 2 = ?')
    assert.equal(challenge?.expiresIn, 30)
    assert.ok((challenge?.expiresAt ?? 0) > Date.now())
    assert.equal(captcha(), challenge)
    assert.equal(captchaError(), null)
  })

  it('429：记录限速截止并给出 captchaError，不自动重试', async () => {
    const seen = installFetch(() =>
      jsonResponse(
        { code: 'E_RATELIMIT', message: '换得太快了，请 60 秒后再试' },
        429,
        { 'Retry-After': '60' },
      ),
    )
    const before = Date.now()
    const challenge = await loadCaptcha()
    assert.equal(challenge, null)
    assert.equal(captcha(), null)
    assert.equal(captchaError(), '换得太快了，请 60 秒后再试')
    assert.ok(rateLimitedUntil() >= before + 60_000, `rateLimitedUntil=${rateLimitedUntil()}`)
    assert.equal(seen.length, 1)
  })
})

describe('logout 与全局 401', () => {
  it('logout：POST /api/v1/auth/logout 并清空 authed / systemInfo', async () => {
    installFetch(() => jsonResponse(INFO))
    await initSession()
    assert.equal(authed(), true)

    const seen = installFetch(() => jsonResponse({ authenticated: false }))
    setSessionReady(false)
    await logout()
    assert.equal(seen.length, 1)
    assert.equal(seen[0].url, '/api/v1/auth/logout')
    assert.equal(seen[0].init.method, 'POST')
    assert.equal(authed(), false)
    assert.equal(systemInfo(), null)
    assert.equal(sessionReady(), true)
  })

  it('logout 请求失败也清本地状态（幂等的会话终止）', async () => {
    installFetch(() => jsonResponse(INFO))
    await initSession()
    installFetch(() => {
      throw new TypeError('fetch failed')
    })
    await logout()
    assert.equal(authed(), false)
    assert.equal(systemInfo(), null)
    assert.equal(sessionReady(), true)
  })

  it('全局 401 回调：把状态切回未登录并清空系统信息', async () => {
    installFetch(() => jsonResponse(INFO))
    await initSession()
    assert.equal(authed(), true)

    installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED', message: '会话已过期' }, 401))
    await assert.rejects(apiGet('/api/v1/plugins'), (err: unknown) => {
      assert.ok(err instanceof client.ApiError)
      assert.equal(err.status, 401)
      return true
    })
    assert.equal(authed(), false)
    assert.equal(systemInfo(), null)
    assert.equal(sessionReady(), true)
  })

  it('认证尝试路径的 401 不触发全局登出（登录失败不踢掉已登录会话）', async () => {
    installFetch(() => jsonResponse(INFO))
    await initSession()
    assert.equal(authed(), true)

    installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED', message: '口令错误' }, 401))
    await assert.rejects(apiPost('/api/v1/auth/login', { username: 'admin', password: 'bad' }))
    assert.equal(authed(), true)
    assert.deepEqual(systemInfo(), INFO)
  })
})
