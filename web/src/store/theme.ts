// 深浅色主题（迁移自旧 web/theme.js，ADR-0080 阶段1）：
// - localStorage 键 kore.theme 存用户偏好，mode ∈ auto | light | dark（旧值 system 视作 auto）；
// - <html data-kore-theme="<mode>" data-kore-effective="<light|dark>">，theme.css 据此覆盖令牌；
// - auto 跟随 prefers-color-scheme，并在系统主题变化时更新（useTheme 里 onSettled 返回清理函数）。
import { createSignal, onSettled } from 'solid-js'

export type ThemeMode = 'auto' | 'light' | 'dark'
export type EffectiveTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'kore.theme'
export const THEME_MODES: readonly ThemeMode[] = ['auto', 'light', 'dark']

const THEME_ATTR = 'data-kore-theme'
const EFFECTIVE_ATTR = 'data-kore-effective'

export function normalizeThemeMode(value: unknown): ThemeMode {
  const v = String(value ?? '')
  if (v === 'system') return 'auto' // 旧契约的存量值，向后兼容
  return (THEME_MODES as readonly string[]).includes(v) ? (v as ThemeMode) : 'auto'
}

function readStoredMode(): ThemeMode {
  try {
    return normalizeThemeMode(typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null)
  } catch {
    return 'auto' // 隐私模式 / 禁用存储：降级为跟随系统
  }
}

function systemPrefersLight(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false // 老浏览器：默认深色
  return window.matchMedia('(prefers-color-scheme: light)').matches
}

export function resolveEffectiveTheme(mode: ThemeMode): EffectiveTheme {
  if (mode === 'auto') return systemPrefersLight() ? 'light' : 'dark'
  return mode
}

export const [theme, setThemeSignal] = createSignal<ThemeMode>(readStoredMode())
export const [effectiveTheme, setEffectiveTheme] = createSignal<EffectiveTheme>(
  resolveEffectiveTheme(theme()),
)

/** 把当前偏好写到 <html> 属性并返回实际生效值（幂等，可在任意时机调用）。 */
export function applyTheme(mode: ThemeMode = theme()): EffectiveTheme {
  const effective = resolveEffectiveTheme(mode)
  setEffectiveTheme(effective)
  if (typeof document !== 'undefined') {
    const root = document.documentElement
    root.setAttribute(THEME_ATTR, mode)
    root.setAttribute(EFFECTIVE_ATTR, effective)
    root.style.colorScheme = effective
  }
  return effective
}

/** 设置偏好并持久化；返回归一化后的 mode。 */
export function setTheme(next: ThemeMode | string): ThemeMode {
  const mode = normalizeThemeMode(next)
  setThemeSignal(mode)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // 存不进去也要让本次切换生效，只是刷新后不保留
  }
  applyTheme(mode)
  return mode
}

/** 在 auto → light → dark 之间循环（设置项「主题」按钮用）。 */
export function cycleTheme(): ThemeMode {
  const index = THEME_MODES.indexOf(theme())
  return setTheme(THEME_MODES[(index + 1) % THEME_MODES.length])
}

/** 以当前实际生效值为准，在浅色 / 深色之间切换（顶栏快捷切换用）。 */
export function toggleTheme(): ThemeMode {
  return setTheme(effectiveTheme() === 'dark' ? 'light' : 'dark')
}

/**
 * 安装系统主题监听，返回清理函数。
 * 非组件上下文可直接调用；组件内用 useTheme() 以 onSettled 托管生命周期。
 */
export function initTheme(): () => void {
  applyTheme()
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const media = window.matchMedia('(prefers-color-scheme: light)')
  const onChange = () => {
    if (theme() === 'auto') applyTheme() // 只有跟随系统时才响应
  }
  if (media.addEventListener) {
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }
  media.addListener(onChange) // Safari < 14 等旧实现
  return () => media.removeListener(onChange)
}

/** 组件内使用：首次 settle 后安装监听，卸载时自动清理。 */
export function useTheme() {
  onSettled(() => initTheme())
  return { theme, effectiveTheme, setTheme, cycleTheme, toggleTheme }
}

// 模块加载即应用一次，避免首屏闪错主题（旧 theme.js 同样是「挂载即生效」）。
if (typeof document !== 'undefined') applyTheme()
