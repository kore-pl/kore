// kore i18n（ADR-0021）：中文为主（默认 zh-CN），英文为辅。
// 迁移自旧 web/i18n.js：不做浏览器语言猜测；缺项回退中文，绝不显示键名。
// 英文表按需加载（ADR-0080）：中文主表随入口加载，en-US 只在真正切到英文时
// 动态 import（Vite 拆成独立 chunk），不占首屏预算。
import { createSignal } from 'solid-js'
import zhCN from './zh-CN'

export type Locale = 'zh-CN' | 'en-US'
export type TranslateParams = Record<string, string | number>

export const DEFAULT_LOCALE: Locale = 'zh-CN'
export const SUPPORTED_LOCALES: readonly Locale[] = ['zh-CN', 'en-US']
export const LOCALE_STORAGE_KEY = 'kore_locale'

// 非默认语言的表在首次使用时填入；键存在但为空 = 尚未加载。
const TABLES: Record<Locale, Record<string, string>> = {
  'zh-CN': zhCN,
  'en-US': {},
}

// 表加载完成的版本号：t() 读取它以建立响应式依赖，懒加载完成后界面自动重渲染。
const [tableVersion, setTableVersion] = createSignal(0)

const loading: Partial<Record<Locale, Promise<void>>> = {}

/**
 * 确保某语言的文案表已就绪；默认语言同步返回。
 * 加载失败时保持空表（回退中文），不抛出、不显示键名。
 */
export function ensureLocaleTable(target: Locale): Promise<void> {
  if (Object.keys(TABLES[target]).length > 0) return Promise.resolve()
  if (loading[target]) return loading[target]!
  const p =
    target === 'en-US'
      ? import('./en-US').then((mod) => {
          TABLES['en-US'] = mod.default
          setTableVersion((v) => v + 1)
        })
      : Promise.resolve()
  loading[target] = p.catch(() => {
    delete loading[target] // 失败后允许下次重试
  })
  return loading[target]!
}

export function normalizeLocale(value: unknown): Locale {
  const v = String(value ?? '')
  return (SUPPORTED_LOCALES as readonly string[]).includes(v) ? (v as Locale) : DEFAULT_LOCALE
}

function readStoredLocale(): Locale {
  try {
    return normalizeLocale(typeof localStorage !== 'undefined' ? localStorage.getItem(LOCALE_STORAGE_KEY) : null)
  } catch {
    return DEFAULT_LOCALE // 隐私模式 / 禁用存储：按中文
  }
}

/** 当前界面语言（响应式；组件里调用 locale() 即可）。 */
export const [locale, setLocaleSignal] = createSignal<Locale>(readStoredLocale())

if (typeof document !== 'undefined') {
  document.documentElement.lang = locale()
}

/** 把 {name} 占位符替换为参数值；缺参数时保留占位符原样。 */
export function interpolate(text: string, params?: TranslateParams): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match,
  )
}

function lookup(target: Locale, key: string): string | undefined {
  const value = TABLES[target][key]
  return typeof value === 'string' && value ? value : undefined
}

/**
 * 翻译一个 key。
 * 回退顺序：当前语言 → 中文主表 → 调用方 fallback → 空串（绝不返回键名）。
 */
export function t(key: string, params?: TranslateParams, fallback?: string): string {
  if (!key) return fallback ?? ''
  void tableVersion() // 建立依赖：英文表懒加载完成后重渲染
  const text = lookup(locale(), key) ?? lookup(DEFAULT_LOCALE, key) ?? fallback
  return text ? interpolate(text, params) : ''
}

/** 切换语言：写 signal、持久化到 localStorage，并同步 <html lang>；英文表按需加载。 */
export function setLocale(next: unknown): Locale {
  const target = normalizeLocale(next)
  setLocaleSignal(target)
  void ensureLocaleTable(target)
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, target)
  } catch {
    // 存不进去也要让本次切换生效，只是刷新后不保留
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = target
  }
  return target
}

/** 某 key 是否在指定语言（默认当前语言）有译文。 */
export function hasTranslation(key: string, target: Locale = locale()): boolean {
  return lookup(target, key) !== undefined
}
