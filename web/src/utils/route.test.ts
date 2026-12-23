/// <reference types="node" />
// utils/route.ts 单元测试：hash 解析 / 生成 / 归一（旧书签重定向）与往返幂等。
// 运行：pnpm -C web test（node --test + 原生类型剥离，零新增依赖）。
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_HUB, LEGACY_SUB, hashFor, normalizeRoute, parseHash } from './route.ts'
import type { RouteState } from './route.ts'

function route(partial: Partial<RouteState> = {}): RouteState {
  return { hub: '', tab: '', section: '', extra: '', ...partial }
}

describe('parseHash', () => {
  it('空串与「#」都解析成空路由', () => {
    assert.deepEqual(parseHash(''), route())
    assert.deepEqual(parseHash('#'), route())
  })

  it('hub / tab 逐段解析', () => {
    assert.deepEqual(parseHash('#/dashboard'), route({ hub: 'dashboard' }))
    assert.deepEqual(parseHash('#/sites/files'), route({ hub: 'sites', tab: 'files' }))
    assert.deepEqual(parseHash('#/db/db?section=slowquery'), route({ hub: 'db', tab: 'db', section: 'slowquery' }))
  })

  it('多斜杠与空段归一（只取前两段）', () => {
    assert.deepEqual(parseHash('#//sites///files//'), route({ hub: 'sites', tab: 'files' }))
    assert.deepEqual(parseHash('#/sites/files/extra/segments'), route({ hub: 'sites', tab: 'files' }))
    assert.deepEqual(parseHash('#///'), route())
  })

  it('section 被单独取出并从 extra 删除', () => {
    assert.deepEqual(parseHash('#/sites?section=batch'), route({ hub: 'sites', section: 'batch' }))
    assert.deepEqual(
      parseHash('#/sites?section=batch&domain=a.com'),
      route({ hub: 'sites', section: 'batch', extra: 'domain=a.com' }),
    )
    // 重复的 section 取第一个，且全部从 extra 移除。
    assert.deepEqual(parseHash('#/sites?section=a&section=b'), route({ hub: 'sites', section: 'a' }))
    // 空值 section 也取出为 ''，不留在 extra。
    assert.deepEqual(parseHash('#/sites?section='), route({ hub: 'sites' }))
  })

  it('其它 query 原样保留在 extra（顺序与编码不变）', () => {
    assert.deepEqual(parseHash('#/sites?domain=a.com'), route({ hub: 'sites', extra: 'domain=a.com' }))
    assert.deepEqual(parseHash('#/sites?b=2&a=1'), route({ hub: 'sites', extra: 'b=2&a=1' }))
    assert.deepEqual(parseHash('#/sites?q=a%20b'), route({ hub: 'sites', extra: 'q=a+b' }))
    assert.deepEqual(parseHash('#/sites?empty=&x=1'), route({ hub: 'sites', extra: 'empty=&x=1' }))
  })

  it('只有 query 没有路径时 hub / tab 为空', () => {
    assert.deepEqual(parseHash('?x=1'), route({ extra: 'x=1' }))
    assert.deepEqual(parseHash('#?x=1'), route({ extra: 'x=1' }))
  })
})

describe('hashFor', () => {
  it('hub 缺省补概览（DEFAULT_HUB）', () => {
    assert.equal(DEFAULT_HUB, 'dashboard')
    assert.equal(hashFor(route()), '#/dashboard')
  })

  it('tab 拼在 hub 之后', () => {
    assert.equal(hashFor(route({ hub: 'sites', tab: 'files' })), '#/sites/files')
  })

  it('section 进 query', () => {
    assert.equal(hashFor(route({ hub: 'sites', tab: 'sites', section: 'batch' })), '#/sites/sites?section=batch')
    assert.equal(hashFor(route({ hub: 'dashboard', section: 'x' })), '#/dashboard?section=x')
  })

  it('extra 原样合并', () => {
    assert.equal(hashFor(route({ hub: 'sites', extra: 'domain=a.com&page=2' })), '#/sites?domain=a.com&page=2')
    assert.equal(hashFor(route({ hub: 'sites', extra: 'q=a b' })), '#/sites?q=a+b')
  })

  it('section 与 extra 同时存在时顺序稳定', () => {
    const both = route({ hub: 'sites', tab: 'sites', section: 'batch', extra: 'domain=a.com' })
    // extra 在前，section 追加在末尾；重复调用结果不变。
    assert.equal(hashFor(both), '#/sites/sites?domain=a.com&section=batch')
    assert.equal(hashFor(both), hashFor(both))
    // extra 里已有 section 时原位替换，不产生重复键。
    assert.equal(hashFor(route({ hub: 'sites', section: 'new', extra: 'section=old&x=1' })), '#/sites?section=new&x=1')
    // 再解析一次不累积参数。
    assert.equal(hashFor(parseHash(hashFor(both))), hashFor(both))
  })
})

describe('normalizeRoute', () => {
  it('空 hub 归位概览，并丢弃 tab / section', () => {
    assert.deepEqual(normalizeRoute(route()), route({ hub: 'dashboard' }))
    assert.deepEqual(normalizeRoute(route({ tab: 'files', section: 'x' })), route({ hub: 'dashboard' }))
    // 空 hub 优先于旧书签表：只有 tab 没有 hub 时不重定向。
    assert.deepEqual(normalizeRoute(route({ tab: 'batch' })), route({ hub: 'dashboard' }))
  })

  it('空 hub 归位时保留 extra', () => {
    assert.deepEqual(normalizeRoute(route({ extra: 'domain=a.com' })), route({ hub: 'dashboard', extra: 'domain=a.com' }))
  })

  it('LEGACY_SUB 每条旧 sub 都换到新 hub / tab，并把旧 sub 放进 section', () => {
    const entries = Object.entries(LEGACY_SUB)
    assert.ok(entries.length > 0)
    for (const [sub, [hub, tab]] of entries) {
      const normalized = normalizeRoute(route({ hub: 'monitor', tab: sub }))
      assert.deepEqual(normalized, { hub, tab, section: sub, extra: '' }, `旧书签 ${sub}`)
      // 重定向后的地址再解析一次仍是同一路由（不来回弹）。
      assert.deepEqual(normalizeRoute(parseHash(hashFor(normalized))), normalized, `旧书签往返 ${sub}`)
    }
  })

  it('抽样三条：batch / container / webhook', () => {
    assert.deepEqual(normalizeRoute(route({ hub: 'sites', tab: 'batch' })), {
      hub: 'sites',
      tab: 'sites',
      section: 'batch',
      extra: '',
    })
    assert.deepEqual(normalizeRoute(route({ hub: 'sites', tab: 'container' })), {
      hub: 'sites',
      tab: 'appdeploy',
      section: 'container',
      extra: '',
    })
    assert.deepEqual(normalizeRoute(route({ hub: 'settings', tab: 'webhook' })), {
      hub: 'settings',
      tab: 'settings',
      section: 'webhook',
      extra: '',
    })
  })

  it('未知 sub 原样返回', () => {
    const unknown = route({ hub: 'sites', tab: 'nope', section: 'x', extra: 'a=1' })
    assert.deepEqual(normalizeRoute(unknown), unknown)
    // tab 为空时不查表。
    const noTab = route({ hub: 'sites', extra: 'a=1' })
    assert.deepEqual(normalizeRoute(noTab), noTab)
  })

  it('重定向保留 extra，且旧 sub 覆盖已有 section', () => {
    assert.deepEqual(normalizeRoute(route({ hub: 'monitor', tab: 'health', extra: 'domain=a.com' })), {
      hub: 'monitor',
      tab: 'monitor',
      section: 'health',
      extra: 'domain=a.com',
    })
    assert.deepEqual(normalizeRoute(route({ hub: 'monitor', tab: 'health', section: 'zzz', extra: 'a=1' })), {
      hub: 'monitor',
      tab: 'monitor',
      section: 'health',
      extra: 'a=1',
    })
  })
})

describe('往返性质：normalizeRoute(parseHash(h)) 再 hashFor 幂等', () => {
  const HASHES = [
    '',
    '#',
    '#/dashboard',
    '#/sites',
    '#/sites/files',
    '#/sites?section=batch',
    '#/sites?domain=a.com',
    '#/sites?x=1&section=batch',
    '#/sites?section=',
    '#/sites/batch',
    '#/monitor/health?domain=a.com',
    '#//sites///files//',
    '#/db/db?section=slowquery&x=1',
    '#/settings/webhook',
    '#/settings?section=snapshot&x=1&y=2',
    '#/sites?q=%E4%B8%AD',
  ]

  it('二次解析等于首次结果，再生成 hash 不变', () => {
    for (const hash of HASHES) {
      const first = normalizeRoute(parseHash(hash))
      const canonical = hashFor(first)
      const second = normalizeRoute(parseHash(canonical))
      assert.deepEqual(second, first, `二次解析应等于首次：${JSON.stringify(hash)}`)
      assert.equal(hashFor(second), canonical, `再生成应稳定：${JSON.stringify(hash)}`)
    }
  })
})
