/// <reference types="node" />
// api/client.ts 单元测试：CSRF 双提交、错误归一化、401 回调、超时、Retry-After、invoke 路径。
// 用内存 stub 替换 fetch / document，不联网、不启动服务。
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  ApiError,
  apiDelete,
  apiFetch,
  apiGet,
  apiPost,
  invoke,
  onUnauthorized,
  parseRetryAfter,
} from './client.ts'

type FetchCall = { url: string; init: RequestInit }
type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>

// jsdom/happy-dom 都不要：只需要 document.cookie 一个字段。
const docStub: { cookie: string } = { cookie: '' }
Object.defineProperty(globalThis, 'document', { value: docStub, configurable: true, writable: true })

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

function textResponse(body: string, status: number, contentType = 'text/html'): Response {
  return new Response(body, { status, headers: { 'Content-Type': contentType } })
}

async function expectApiError(promise: Promise<unknown>, check: (err: ApiError) => void): Promise<void> {
  await assert.rejects(promise, (err: unknown) => {
    if (!(err instanceof ApiError)) {
      assert.fail(`期望 ApiError，实际 ${String(err)}`)
    }
    check(err)
    return true
  })
}

function headerOf(call: FetchCall, name: string): string | null {
  return new Headers(call.init.headers).get(name)
}

beforeEach(() => {
  docStub.cookie = ''
})

describe('CSRF 双提交', () => {
  it('GET 不带 X-Kore-CSRF，即使 cookie 存在', async () => {
    docStub.cookie = 'kore_csrf=get-token'
    const seen = installFetch(() => jsonResponse({ ok: true }))
    await apiGet('/api/v1/system/info')
    assert.equal(seen.length, 1)
    assert.equal(headerOf(seen[0], 'X-Kore-CSRF'), null)
    assert.equal(seen[0].init.method, 'GET')
  })

  it('写方法（POST / DELETE）带 cookie 里的令牌', async () => {
    docStub.cookie = 'other=1; kore_csrf=write-token'
    const seen = installFetch(() => jsonResponse({ ok: true }))
    await apiPost('/api/v1/plugins', { a: 1 })
    await apiDelete('/api/v1/plugins/echo')
    assert.equal(seen.length, 2)
    assert.equal(headerOf(seen[0], 'X-Kore-CSRF'), 'write-token')
    assert.equal(seen[0].init.method, 'POST')
    assert.equal(headerOf(seen[1], 'X-Kore-CSRF'), 'write-token')
    assert.equal(seen[1].init.method, 'DELETE')
  })

  it('cookie 缺失时先 GET /-/healthz 引导，再用新下发的令牌', async () => {
    const seen = installFetch((url) => {
      if (url === '/-/healthz') docStub.cookie = 'kore_csrf=boot-token'
      return jsonResponse({ ok: true })
    })
    await apiPost('/api/v1/plugins', {})
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/-/healthz', '/api/v1/plugins'],
    )
    assert.equal(headerOf(seen[1], 'X-Kore-CSRF'), 'boot-token')
  })

  it('登录 / 登出 / healthz 免 CSRF：缺 cookie 也不引导、不报错', async () => {
    const seen = installFetch(() => jsonResponse({ authenticated: true }))
    await apiPost('/api/v1/auth/login', { username: 'admin' })
    await apiPost('/api/v1/auth/logout')
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/api/v1/auth/login', '/api/v1/auth/logout'],
    )
    assert.equal(headerOf(seen[0], 'X-Kore-CSRF'), null)
    assert.equal(headerOf(seen[1], 'X-Kore-CSRF'), null)
  })

  it('引导后仍无令牌 → E_CSRF_MISSING，且不发主请求', async () => {
    const seen = installFetch(() => jsonResponse({}))
    await expectApiError(apiPost('/api/v1/plugins', {}), (err) => {
      assert.equal(err.code, 'E_CSRF_MISSING')
      assert.equal(err.status, 0)
      assert.match(err.message, /CSRF/)
    })
    assert.deepEqual(
      seen.map((c) => c.url),
      ['/-/healthz', '/api/v1/auth/session'],
    )
  })
})

describe('错误归一化', () => {
  it('JSON 错误体：code / message / detail / hint 原样保留，Retry-After 解析', async () => {
    installFetch(() =>
      jsonResponse(
        { code: 'E_RATELIMIT', message: '太频繁', detail: { retry: 3 }, hint: '稍后再试' },
        429,
        { 'Retry-After': '7' },
      ),
    )
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'E_RATELIMIT')
      assert.equal(err.status, 429)
      assert.equal(err.message, '太频繁')
      assert.deepEqual(err.detail, { retry: 3 })
      assert.equal(err.hint, '稍后再试')
      assert.equal(err.retryAfter, 7)
    })
  })

  it('detail 为 JSON 字符串时提取 hint 与 requires_restart', async () => {
    installFetch(() =>
      jsonResponse(
        { code: 'E_NEEDS_RESTART', detail: JSON.stringify({ hint: '请重启服务', requires_restart: true }) },
        409,
      ),
    )
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'E_NEEDS_RESTART')
      assert.equal(err.hint, '请重启服务')
      assert.equal(err.requiresRestart, true)
    })
  })

  it('非 JSON 错误体：code=HTTP_<status>，消息含可读片段', async () => {
    installFetch(() => textResponse('<html><body>boom <b>500</b></body></html>', 500))
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'HTTP_500')
      assert.equal(err.status, 500)
      assert.match(err.message, /boom/)
      assert.match(err.message, /HTTP 500/)
      assert.equal(err.retryAfter, null)
    })
  })

  it('空错误体：按状态码给「怎么办」兜底文案', async () => {
    installFetch(() => new Response('', { status: 404 }))
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'HTTP_404')
      assert.equal(err.message, '接口不存在或资源已删除')
    })
  })

  it('JSON 错误体缺 code/message 时仍有兜底', async () => {
    installFetch(() => jsonResponse({ detail: 'x' }, 503))
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'HTTP_503')
      assert.equal(err.message, '服务暂时不可用，请稍后重试')
    })
  })
})

describe('401 全局回调', () => {
  it('401 触发 onUnauthorized，并带归一化 ApiError', async () => {
    const seen: ApiError[] = []
    const off = onUnauthorized((err) => seen.push(err))
    try {
      installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED', message: '未登录' }, 401))
      await expectApiError(apiGet('/api/v1/plugins'), (err) => {
        assert.equal(err.status, 401)
        assert.equal(err.code, 'E_UNAUTHORIZED')
      })
      assert.equal(seen.length, 1)
      assert.equal(seen[0].code, 'E_UNAUTHORIZED')
      assert.equal(seen[0].status, 401)
      assert.equal(seen[0].message, '未登录')
    } finally {
      off()
    }
  })

  it('skipAuthNotify 与认证尝试路径不触发回调', async () => {
    const seen: ApiError[] = []
    const off = onUnauthorized((err) => seen.push(err))
    try {
      installFetch(() => jsonResponse({ code: 'E_UNAUTHORIZED' }, 401))
      await expectApiError(apiGet('/api/v1/system/info', { skipAuthNotify: true }), (err) => {
        assert.equal(err.status, 401)
      })
      await expectApiError(apiPost('/api/v1/auth/login', {}), (err) => {
        assert.equal(err.status, 401)
      })
      assert.equal(seen.length, 0)
    } finally {
      off()
    }
  })

  it('注销后不再收到回调', async () => {
    let count = 0
    const off = onUnauthorized(() => {
      count += 1
    })
    off()
    installFetch(() => jsonResponse({}, 401))
    await expectApiError(apiGet('/api/v1/x'), () => {})
    assert.equal(count, 0)
  })
})

describe('超时与取消', () => {
  it('超时 abort → E_TIMEOUT（status 0）', async () => {
    installFetch(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init.signal
          assert.ok(signal)
          signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    await expectApiError(apiGet('/api/v1/x', { timeoutMs: 20 }), (err) => {
      assert.equal(err.code, 'E_TIMEOUT')
      assert.equal(err.status, 0)
      assert.match(err.message, /请求超时/)
    })
  })

  it('调用方已取消 → E_ABORTED', async () => {
    const controller = new AbortController()
    controller.abort()
    installFetch((_url, init) =>
      init.signal?.aborted
        ? Promise.reject(new DOMException('aborted', 'AbortError'))
        : Promise.resolve(jsonResponse({})),
    )
    await expectApiError(apiGet('/api/v1/x', { signal: controller.signal }), (err) => {
      assert.equal(err.code, 'E_ABORTED')
      assert.equal(err.status, 0)
    })
  })

  it('网络错误 → E_NETWORK', async () => {
    installFetch(() => {
      throw new TypeError('fetch failed')
    })
    await expectApiError(apiGet('/api/v1/x'), (err) => {
      assert.equal(err.code, 'E_NETWORK')
      assert.equal(err.status, 0)
      assert.match(err.message, /无法连接到 Kore 服务/)
    })
  })
})

describe('parseRetryAfter', () => {
  it('缺失 / 空 / 非法 → null', () => {
    assert.equal(parseRetryAfter(null), null)
    assert.equal(parseRetryAfter(undefined), null)
    assert.equal(parseRetryAfter(''), null)
    assert.equal(parseRetryAfter('   '), null)
    assert.equal(parseRetryAfter('abc'), null)
  })

  it('delta-seconds 原样转数字', () => {
    assert.equal(parseRetryAfter('0'), 0)
    assert.equal(parseRetryAfter('7'), 7)
    assert.equal(parseRetryAfter(' 120 '), 120)
  })

  it('HTTP-date 折算成秒：未来向上取整，过去夹到 0', () => {
    const future = parseRetryAfter(new Date(Date.now() + 90_000).toUTCString())
    assert.ok(future !== null && future >= 88 && future <= 90, `future=${String(future)}`)
    assert.equal(parseRetryAfter(new Date(Date.now() - 60_000).toUTCString()), 0)
  })
})

describe('请求封装', () => {
  it('invoke 拼接 /api/v1/invoke/{plugin}/{plugin}.{method}', async () => {
    docStub.cookie = 'kore_csrf=t'
    const seen = installFetch(() => jsonResponse({ ok: true }))
    await invoke('cron', 'list', { page: 1 })
    assert.equal(seen.length, 1)
    assert.equal(seen[0].url, '/api/v1/invoke/cron/cron.list')
    assert.equal(seen[0].init.method, 'POST')
    assert.equal(seen[0].init.body, JSON.stringify({ page: 1 }))
    assert.equal(headerOf(seen[0], 'Content-Type'), 'application/json')
  })

  it('invoke 对 plugin / method 做 URL 编码', async () => {
    docStub.cookie = 'kore_csrf=t'
    const seen = installFetch(() => jsonResponse({}))
    await invoke('my plugin', 'do/thing')
    assert.equal(seen[0].url, '/api/v1/invoke/my%20plugin/my%20plugin.do%2Fthing')
  })

  it('默认带 Accept: application/json，调用方可覆盖', async () => {
    const seen = installFetch(() => jsonResponse({}))
    await apiGet('/api/v1/x')
    await apiGet('/api/v1/x', { headers: { Accept: 'text/plain' } })
    assert.equal(headerOf(seen[0], 'Accept'), 'application/json')
    assert.equal(headerOf(seen[1], 'Accept'), 'text/plain')
  })

  it('无 body 的 POST 不带 Content-Type / body', async () => {
    docStub.cookie = 'kore_csrf=t'
    const seen = installFetch(() => jsonResponse({}))
    await apiPost('/api/v1/x')
    assert.equal(seen[0].init.body, undefined)
    assert.equal(headerOf(seen[0], 'Content-Type'), null)
  })

  it('204 空响应返回 undefined 而不是抛错', async () => {
    installFetch(() => new Response(null, { status: 204 }))
    const data = await apiFetch('/api/v1/x')
    assert.equal(data, undefined)
  })
})
