// 外观与语言分区：深浅色主题（web/src/store/theme.ts）+ 界面语言（web/src/i18n）。
// 主题写 <html data-kore-theme / data-kore-effective>，语言写 localStorage['kore_locale']；
// 两者都由共享 store 管理，本视图不直接读写 DOM 属性或存储。
import { For } from 'solid-js'
import { locale, setLocale, t, type Locale } from '../../i18n'
import { effectiveTheme, setTheme, theme, type ThemeMode } from '../../store/theme'
import { AppearanceIcon } from './icons'
import { InlineStatus, Segmented, SettingsRow, SettingsSection } from './shared'

const THEME_OPTIONS: { value: ThemeMode; label: string; hint: string }[] = [
  { value: 'auto', label: '跟随系统', hint: '按操作系统的浅色 / 深色偏好自动切换' },
  { value: 'light', label: '浅色', hint: '始终使用浅色主题' },
  { value: 'dark', label: '深色', hint: '始终使用深色主题' },
]

const LOCALES: { value: Locale; label: string }[] = [
  { value: 'zh-CN', label: '中文（简体）' },
  { value: 'en-US', label: 'English' },
]

export default function AppearanceSection() {
  const themeLabel = () => {
    const mode = theme()
    if (mode === 'auto') return `跟随系统（当前${effectiveTheme() === 'dark' ? '深色' : '浅色'}）`
    return mode === 'dark' ? '深色' : '浅色'
  }

  return (
    <SettingsSection
      id="settings-appearance"
      title="外观与语言"
      subtitle="主题跟随本机偏好保存；语言切换立即生效，未翻译的文案自动回退中文。"
      icon={<AppearanceIcon />}
    >
      <div class="settings-rows">
        <SettingsRow
          label="主题"
          help="深色适合长时间盯屏；浅色在强光环境下更清楚。选择会记在这台浏览器里。"
          value={themeLabel()}
        >
          <Segmented
            ariaLabel="主题模式"
            value={theme()}
            options={THEME_OPTIONS}
            onChange={(value) => setTheme(value)}
          />
        </SettingsRow>

        <SettingsRow
          label={t('settings.language.label', undefined, '界面语言')}
          help={t(
            'settings.language.hint',
            undefined,
            '中文是默认语言；英文可选，未翻译文案回退中文。切换后立即生效并记住。',
          )}
          value={locale() === 'zh-CN' ? '中文（简体）' : 'English'}
        >
          <label class="settings-select-wrap">
            <span class="kore-visually-hidden">界面语言</span>
            <select
              class="field-input settings-select"
              value={locale()}
              onChange={(event) => setLocale(event.currentTarget.value)}
            >
              <For each={LOCALES}>
                {(item) => <option value={item.value}>{item.label}</option>}
              </For>
            </select>
          </label>
        </SettingsRow>

        <InlineStatus tone="info">
          语言偏好只存在这台浏览器（localStorage）；换浏览器或清缓存后会回到默认中文。
        </InlineStatus>
      </div>
    </SettingsSection>
  )
}
