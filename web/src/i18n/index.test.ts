/// <reference types="node" />
// i18n/index.ts 单元测试：插值、缺项回退（绝不返回键名）、locale 切换与持久化。
// 用内存 stub 代替 localStorage / document；Node ESM 不认无扩展名相对 import，
// 这里注册一个只在测试进程内生效的解析钩子（不改业务源码、不引依赖）。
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

const storage = new Map<string, string>()
let failWrites = false

const localStorageStub = {
  getItem: (key: string): string | null => storage.get(key) ?? null,
  setItem: (key: string, value: string): void => {
    if (failWrites) throw new Error('QuotaExceededError')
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

const docStub = { documentElement: { lang: '' } }
Object.defineProperty(globalThis, 'localStorage', { value: localStorageStub, configurable: true, writable: true })
Object.defineProperty(globalThis, 'document', { value: docStub, configurable: true, writable: true })

const i18n = await import('./index.ts')

beforeEach(() => {
  failWrites = false
  i18n.setLocale('zh-CN')
})

describe('interpolate', () => {
  it('替换 {name} 占位符', () => {
    assert.equal(i18n.interpolate('{name} 有 {count} 项', { name: '站点', count: 3 }), '站点 有 3 项')
  })

  it('缺参数时保留占位符原样', () => {
    assert.equal(i18n.interpolate('{name} 失败：{error}', { name: '插件' }), '插件 失败：{error}')
    assert.equal(i18n.interpolate('{name}', {}), '{name}')
  })

  it('不传参数时原样返回', () => {
    assert.equal(i18n.interpolate('{name} 失败'), '{name} 失败')
    assert.equal(i18n.interpolate('纯文本'), '纯文本')
  })

  it('参数值不会被二次当模板展开', () => {
    assert.equal(i18n.interpolate('{a}', { a: '{b}' }), '{b}')
  })

  it('同名占位符全部替换', () => {
    assert.equal(i18n.interpolate('{x}-{x}', { x: 'v' }), 'v-v')
  })
})

describe('t', () => {
  it('默认中文并命中主表', () => {
    assert.equal(i18n.locale(), 'zh-CN')
    assert.equal(i18n.t('nav.dashboard'), '概览')
  })

  it('未知 key 返回空串，绝不返回键名', () => {
    const out = i18n.t('definitely.not.a.key')
    assert.equal(out, '')
    assert.ok(!out.includes('definitely'))
  })

  it('空 key 返回空串或调用方 fallback', () => {
    assert.equal(i18n.t(''), '')
    assert.equal(i18n.t('', undefined, '兜底'), '兜底')
  })

  it('未知 key 用调用方 fallback', () => {
    assert.equal(i18n.t('nope.nope', undefined, '备用文案'), '备用文案')
  })

  it('对译文做 {name} 插值', () => {
    assert.equal(i18n.t('common.loadingNamed', { name: '插件' }), '正在加载插件…')
  })

  it('缺参数时保留占位符', () => {
    assert.equal(i18n.t('common.loadingNamed'), '正在加载{name}…')
  })

  it('英文表尚未加载时同步回退中文', () => {
    i18n.setLocale('en-US')
    // ensureLocaleTable 的动态 import 至少要到微任务之后才完成，此处仍是中文回退。
    assert.equal(i18n.locale(), 'en-US')
    assert.equal(i18n.t('nav.dashboard'), '概览')
  })

  it('英文表加载后英文生效，英文缺项仍回退中文', async () => {
    i18n.setLocale('en-US')
    await i18n.ensureLocaleTable('en-US')
    assert.equal(i18n.t('nav.dashboard'), 'Overview')
    // common.required 只在中文表里存在 → 回退中文主表，而不是显示 key。
    assert.equal(i18n.t('common.required'), '必填')
    assert.equal(i18n.hasTranslation('common.required', 'en-US'), false)
    assert.equal(i18n.hasTranslation('common.required', 'zh-CN'), true)
  })
})

describe('locale 切换与持久化', () => {
  it('setLocale 写 signal / localStorage / <html lang>', async () => {
    const target = i18n.setLocale('en-US')
    assert.equal(target, 'en-US')
    assert.equal(i18n.locale(), 'en-US')
    assert.equal(storage.get('kore_locale'), 'en-US')
    assert.equal(docStub.documentElement.lang, 'en-US')
    await i18n.ensureLocaleTable('en-US')
  })

  it('非法值归一化为默认中文', () => {
    assert.equal(i18n.setLocale('fr-FR'), 'zh-CN')
    assert.equal(i18n.locale(), 'zh-CN')
    assert.equal(storage.get('kore_locale'), 'zh-CN')
    assert.equal(docStub.documentElement.lang, 'zh-CN')
  })

  it('normalizeLocale 覆盖 null / undefined / 大小写', () => {
    assert.equal(i18n.normalizeLocale('en-US'), 'en-US')
    assert.equal(i18n.normalizeLocale('en'), 'zh-CN')
    assert.equal(i18n.normalizeLocale('EN-US'), 'zh-CN')
    assert.equal(i18n.normalizeLocale(null), 'zh-CN')
    assert.equal(i18n.normalizeLocale(undefined), 'zh-CN')
  })

  it('localStorage 写入失败时本次切换仍生效', () => {
    failWrites = true
    assert.equal(i18n.setLocale('en-US'), 'en-US')
    assert.equal(i18n.locale(), 'en-US')
    // 写入被吞掉：存储里仍是 beforeEach 写入的值
    assert.equal(storage.get('kore_locale'), 'zh-CN')
  })
})
