/// <reference types="node" />
// store/theme.ts 单元测试：默认 auto / 持久化 / html 双属性 / 系统配色跟随 / 非法 mode 归一。
// 浏览器对象全部用内存 stub，不碰真实 DOM；模块在 stub 安装后再动态导入。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { beforeEach, describe, it } from 'node:test'

// ==== 浏览器环境的最小内存替身 ====
const storage = new Map<string, string>()
let throwOnGet = false
let throwOnSet = false

Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem(key: string): string | null {
      if (throwOnGet) throw new Error('storage disabled')
      return storage.get(key) ?? null
    },
    setItem(key: string, value: string): void {
      if (throwOnSet) throw new Error('quota exceeded')
      storage.set(key, String(value))
    },
    removeItem(key: string): void {
      storage.delete(key)
    },
    clear(): void {
      storage.clear()
    },
  },
  configurable: true,
  writable: true,
})

let prefersLight = false
type MediaListener = () => void
const changeListeners = new Set<MediaListener>()
let legacyListeners = new Set<MediaListener>()
let supportAddEventListener = true

const modernMedia = {
  get matches() {
    return prefersLight
  },
  addEventListener(type: string, listener: MediaListener) {
    if (type === 'change') changeListeners.add(listener)
  },
  removeEventListener(type: string, listener: MediaListener) {
    if (type === 'change') changeListeners.delete(listener)
  },
}
const legacyMedia = {
  get matches() {
    return prefersLight
  },
  addListener(listener: MediaListener) {
    legacyListeners.add(listener)
  },
  removeListener(listener: MediaListener) {
    legacyListeners.delete(listener)
  },
}

function installWindow(): void {
  Object.defineProperty(globalThis, 'window', {
    value: {
      matchMedia: (query: string) =>
        query === '(prefers-color-scheme: light)'
          ? supportAddEventListener
            ? modernMedia
            : legacyMedia
          : null,
    },
    configurable: true,
    writable: true,
  })
}
installWindow()

const htmlAttributes = new Map<string, string>()
const htmlStyle: { colorScheme: string } = { colorScheme: '' }
Object.defineProperty(globalThis, 'document', {
  value: {
    documentElement: {
      setAttribute(name: string, value: string) {
        htmlAttributes.set(name, value)
      },
      getAttribute(name: string) {
        return htmlAttributes.get(name) ?? null
      },
      style: htmlStyle,
    },
  },
  configurable: true,
  writable: true,
})

const themeModule = await import('./theme.ts')
const {
  THEME_STORAGE_KEY,
  THEME_MODES,
  theme,
  effectiveTheme,
  normalizeThemeMode,
  resolveEffectiveTheme,
  applyTheme,
  setTheme,
  cycleTheme,
  toggleTheme,
  initTheme,
} = themeModule

const THEME_ATTR = 'data-kore-theme'
const EFFECTIVE_ATTR = 'data-kore-effective'

// 模块加载时的真实初值（空存储 + 系统深色），只捕获一次。
const INITIAL = {
  mode: theme(),
  effective: effectiveTheme(),
  themeAttr: htmlAttributes.get(THEME_ATTR),
  effectiveAttr: htmlAttributes.get(EFFECTIVE_ATTR),
  colorScheme: htmlStyle.colorScheme,
}

const cleanups: Array<() => void> = []

function resetEnv(light = false): void {
  while (cleanups.length > 0) cleanups.pop()?.()
  storage.clear()
  throwOnGet = false
  throwOnSet = false
  prefersLight = light
  supportAddEventListener = true
  installWindow()
  changeListeners.clear()
  legacyListeners = new Set()
  setTheme('auto')
  storage.clear()
  applyTheme()
  installWindow()
}

function fireSystemChange(): void {
  for (const listener of [...changeListeners, ...legacyListeners]) listener()
}

beforeEach(() => resetEnv(false))

describe('模块初始化与归一化', () => {
  it('无存储时默认 auto，系统深色则生效 dark，并同步 html 双属性与 colorScheme', () => {
    assert.equal(THEME_STORAGE_KEY, 'kore.theme')
    assert.deepEqual(THEME_MODES, ['auto', 'light', 'dark'])
    assert.equal(INITIAL.mode, 'auto')
    assert.equal(INITIAL.effective, 'dark')
    assert.equal(INITIAL.themeAttr, 'auto')
    assert.equal(INITIAL.effectiveAttr, 'dark')
    assert.equal(INITIAL.colorScheme, 'dark')
  })

  it('normalizeThemeMode 保留三种合法值，旧值 system 与未知值都归一为 auto', () => {
    assert.equal(normalizeThemeMode('auto'), 'auto')
    assert.equal(normalizeThemeMode('light'), 'light')
    assert.equal(normalizeThemeMode('dark'), 'dark')
    assert.equal(normalizeThemeMode('system'), 'auto')
    assert.equal(normalizeThemeMode('LIGHT'), 'auto')
    assert.equal(normalizeThemeMode(''), 'auto')
    assert.equal(normalizeThemeMode(null), 'auto')
    assert.equal(normalizeThemeMode(undefined), 'auto')
    assert.equal(normalizeThemeMode(42), 'auto')
  })

  it('resolveEffectiveTheme：auto 跟随系统偏好，显式 light / dark 不受系统影响', () => {
    prefersLight = true
    assert.equal(resolveEffectiveTheme('auto'), 'light')
    prefersLight = false
    assert.equal(resolveEffectiveTheme('auto'), 'dark')
    prefersLight = true
    assert.equal(resolveEffectiveTheme('light'), 'light')
    assert.equal(resolveEffectiveTheme('dark'), 'dark')
  })
})

describe('setTheme 持久化与 html 双属性', () => {
  it('显式 light / dark 写入 kore.theme，并同步 data-kore-theme / data-kore-effective / colorScheme', () => {
    assert.equal(setTheme('light'), 'light')
    assert.equal(theme(), 'light')
    assert.equal(effectiveTheme(), 'light')
    assert.equal(storage.get('kore.theme'), 'light')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'light')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'light')
    assert.equal(htmlStyle.colorScheme, 'light')

    assert.equal(setTheme('dark'), 'dark')
    assert.equal(theme(), 'dark')
    assert.equal(effectiveTheme(), 'dark')
    assert.equal(storage.get('kore.theme'), 'dark')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'dark')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'dark')
    assert.equal(htmlStyle.colorScheme, 'dark')
  })

  it('auto 生效值跟随当前系统偏好，data-kore-theme 仍是 auto', () => {
    prefersLight = true
    assert.equal(setTheme('auto'), 'auto')
    assert.equal(theme(), 'auto')
    assert.equal(effectiveTheme(), 'light')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'auto')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'light')
    assert.equal(storage.get('kore.theme'), 'auto')
  })

  it('非法 mode 归一后写入信号、localStorage 与 html 属性', () => {
    assert.equal(setTheme('system'), 'auto')
    assert.equal(theme(), 'auto')
    assert.equal(storage.get('kore.theme'), 'auto')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'auto')

    assert.equal(setTheme('LIGHT'), 'auto')
    assert.equal(theme(), 'auto')
    assert.equal(storage.get('kore.theme'), 'auto')

    assert.equal(setTheme('nonsense'), 'auto')
    assert.equal(theme(), 'auto')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'auto')
  })

  it('localStorage 写入失败时本次切换仍生效，只是不持久化', () => {
    throwOnSet = true
    assert.equal(setTheme('light'), 'light')
    assert.equal(theme(), 'light')
    assert.equal(effectiveTheme(), 'light')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'light')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'light')
    assert.equal(storage.get('kore.theme'), undefined)
  })

  it('重载后从 kore.theme 读回已保存的偏好（子进程重新加载模块）', () => {
    const themeUrl = new URL('./theme.ts', import.meta.url).href
    const script = `
      const storage = new Map([['kore.theme', 'dark']]);
      Object.defineProperty(globalThis, 'localStorage', {
        value: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
        configurable: true,
      });
      const m = await import(${JSON.stringify(themeUrl)});
      process.stdout.write(JSON.stringify({ mode: m.theme(), effective: m.effectiveTheme() }));
    `
    const out = execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
      encoding: 'utf8',
    })
    assert.deepEqual(JSON.parse(out), { mode: 'dark', effective: 'dark' })
  })
})

describe('applyTheme 与切换辅助', () => {
  it('applyTheme 按当前 theme 重算生效值，可重复调用且结果一致', () => {
    setTheme('auto')
    prefersLight = true
    assert.equal(applyTheme(), 'light')
    assert.equal(effectiveTheme(), 'light')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'light')
    assert.equal(htmlStyle.colorScheme, 'light')
    assert.equal(applyTheme(), 'light')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'auto')
  })

  it('cycleTheme 按 auto → light → dark → auto 循环并逐次持久化', () => {
    setTheme('auto')
    assert.equal(cycleTheme(), 'light')
    assert.equal(storage.get('kore.theme'), 'light')
    assert.equal(cycleTheme(), 'dark')
    assert.equal(storage.get('kore.theme'), 'dark')
    assert.equal(cycleTheme(), 'auto')
    assert.equal(storage.get('kore.theme'), 'auto')
  })

  it('toggleTheme 以当前实际生效值为准切到相反主题', () => {
    setTheme('auto')
    // 系统深色 → 切到 light（而不是 dark）。
    assert.equal(toggleTheme(), 'light')
    assert.equal(theme(), 'light')
    assert.equal(effectiveTheme(), 'light')

    // 系统浅色 + auto → 切到 dark。
    setTheme('auto')
    prefersLight = true
    applyTheme()
    assert.equal(toggleTheme(), 'dark')
    assert.equal(theme(), 'dark')

    assert.equal(toggleTheme(), 'light')
    assert.equal(theme(), 'light')
  })
})

describe('initTheme 系统主题跟随', () => {
  it('auto 模式下安装监听，系统配色变化即更新生效值与 html，清理后不再响应', () => {
    setTheme('auto')
    assert.equal(changeListeners.size, 0)
    const cleanup = initTheme()
    cleanups.push(cleanup)
    assert.equal(changeListeners.size, 1)

    prefersLight = true
    fireSystemChange()
    assert.equal(effectiveTheme(), 'light')
    assert.equal(htmlAttributes.get(THEME_ATTR), 'auto')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'light')

    prefersLight = false
    fireSystemChange()
    assert.equal(effectiveTheme(), 'dark')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'dark')

    cleanup()
    assert.equal(changeListeners.size, 0)
    prefersLight = true
    fireSystemChange()
    assert.equal(effectiveTheme(), 'dark')
  })

  it('显式 light / dark 模式下忽略系统配色变化', () => {
    setTheme('dark')
    const cleanup = initTheme()
    cleanups.push(cleanup)
    prefersLight = true
    fireSystemChange()
    assert.equal(theme(), 'dark')
    assert.equal(effectiveTheme(), 'dark')
    assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'dark')
  })

  it('老浏览器无 addEventListener 时走 addListener / removeListener 回退', () => {
    supportAddEventListener = false
    setTheme('auto')
    const cleanup = initTheme()
    cleanups.push(cleanup)
    assert.equal(legacyListeners.size, 1)
    prefersLight = true
    fireSystemChange()
    assert.equal(effectiveTheme(), 'light')
    cleanup()
    assert.equal(legacyListeners.size, 0)
  })

  it('无 matchMedia 时默认深色且返回空清理函数', () => {
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true, writable: true })
    try {
      assert.equal(resolveEffectiveTheme('auto'), 'dark')
      assert.equal(initTheme()(), undefined)
      assert.equal(htmlAttributes.get(EFFECTIVE_ATTR), 'dark')
    } finally {
      installWindow()
    }
  })
})
