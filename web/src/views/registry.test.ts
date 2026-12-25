/// <reference types="node" />
// views/registry.tsx 单元测试：45 个视图 key 的唯一性、isViewKey 守卫与 viewFor 映射。
// registry.tsx 无 JSX，Node 24 内置 stripTypeScriptTypes 即可在测试进程内加载它（零新依赖）。
// 动态 import 仅被 lazy() 包裹不会执行；解析钩子同时补齐源码的无扩展名相对 import 约定。
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      try {
        return nextResolve(specifier, context)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw err
        for (const suffix of ['.ts', '.tsx', '/index.tsx']) {
          try {
            return nextResolve(`${specifier}${suffix}`, context)
          } catch {
            // 继续尝试下一种后缀
          }
        }
        throw err
      }
    }
    return nextResolve(specifier, context)
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.tsx')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), {
          mode: 'strip',
          sourceUrl: url,
        }),
      }
    }
    return nextLoad(url, context)
  },
})

const { VIEW_KEYS, VIEWS, isViewKey, viewFor } = await import('./registry.tsx')

describe('VIEW_KEYS 与 VIEWS 登记表', () => {
  it('45 个视图 key 全部唯一，且符合小写连字符命名约定', () => {
    assert.equal(VIEW_KEYS.length, 45)
    assert.equal(new Set(VIEW_KEYS).size, VIEW_KEYS.length)
    for (const key of VIEW_KEYS) assert.match(key, /^[a-z][a-z0-9-]*$/, `key=${key}`)
  })

  it('VIEWS 与 VIEW_KEYS 一一对应，每个条目都是 Solid lazy 组件函数', () => {
    assert.deepEqual([...Object.keys(VIEWS)].sort(), [...VIEW_KEYS].sort())
    for (const key of VIEW_KEYS) {
      assert.equal(typeof VIEWS[key], 'function', `视图 ${key} 应为组件函数`)
    }
  })

  it('每个 key 对应的 <key>/index.tsx 源文件真实存在', () => {
    const dir = new URL('.', import.meta.url)
    for (const key of VIEW_KEYS) {
      assert.ok(existsSync(new URL(`${key}/index.tsx`, dir)), `缺少视图文件 ${key}/index.tsx`)
    }
  })
})

describe('isViewKey 类型守卫', () => {
  it('45 个已登记 key 全部判为真', () => {
    for (const key of VIEW_KEYS) assert.equal(isViewKey(key), true, `key=${key}`)
  })

  it('未知 key、大小写变形、空串与原型属性名都判为假', () => {
    for (const key of ['', 'nope', 'DASHBOARD', 'dashboard/', 'dashboard?x=1', 'toString', '__proto__']) {
      assert.equal(isViewKey(key), false, `key=${key}`)
    }
  })
})

describe('viewFor 按路由 key 取组件', () => {
  it('对 45 个 key 均返回与 VIEWS 一致的组件', () => {
    for (const key of VIEW_KEYS) {
      const component = viewFor(key)
      assert.equal(typeof component, 'function', `viewFor(${key}) 应返回组件`)
      assert.equal(component, VIEWS[key], `viewFor(${key}) 应与登记表一致`)
    }
  })

  it('未知 key 返回 undefined，不猜测或回退到默认视图', () => {
    for (const key of ['', 'nope', 'DASHBOARD', 'sites/files', 'dashboard?x=1']) {
      assert.equal(viewFor(key), undefined, `key=${key}`)
    }
  })
})
