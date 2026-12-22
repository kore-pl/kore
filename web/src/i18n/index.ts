// kore i18n（ADR-0021）：中文为主（默认 zh-CN），英文为辅。
// 迁移自旧 web/i18n.js：不做浏览器语言猜测；缺项回退中文，绝不显示键名。
// 英文表与中文表同包（单 bundle 构建，见 ADR-0080；体积并入首屏总预算）。
import { createSignal } from 'solid-js'
import zhCN from './zh-CN'
import enUS from './en-US'

export type Locale = 'zh-CN' | 'en-US'
export type TranslateParams = Record<string, string | number>

export const DEFAULT_LOCALE: Locale = 'zh-CN'
export const SUPPORTED_LOCALES: readonly Locale[] = ['zh-CN', 'en-US']
export const LOCALE_STORAGE_KEY = 'kore_locale'

const TABLES: Record<Locale, Record<string, string>> = {
  'zh-CN': zhCN,
  'en-US': enUS,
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
  const text = lookup(locale(), key) ?? lookup(DEFAULT_LOCALE, key) ?? fallback
  return text ? interpolate(text, params) : ''
}

/** 切换语言：写 signal、持久化到 localStorage，并同步 <html lang>。 */
export function setLocale(next: unknown): Locale {
  const target = normalizeLocale(next)
  setLocaleSignal(target)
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
