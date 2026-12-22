// 此 key 对应旧模块 web/settings.js。
// 设置主视图（settings hub 第一个 tab）：账户与安全、外观与语言、系统信息、内核升级、
// 操作审计、相关入口与关于。旧 settings.js 的「安全 / 凭据」子 tab 未迁移，
// 在「相关入口」里给出归属说明；sysconfig / user-center / governance 由其它卡片负责。
import { For } from 'solid-js'
import { locale } from '../../i18n'
import { systemInfo } from '../../store/auth'
import { effectiveTheme } from '../../store/theme'
import AboutSection from './about'
import AccountSection from './account'
import AppearanceSection from './appearance'
import AuditSection from './audit'
import EntriesSection from './entries'
import SystemSection from './system'
import UpgradeSection from './upgrade'
import { jumpTo } from './shared'
import './settings.css'

const SECTIONS: { id: string; label: string; hint: string }[] = [
  { id: 'settings-account', label: '账户与安全', hint: '会话 · 口令 · 退出' },
  { id: 'settings-appearance', label: '外观与语言', hint: '主题 · 语言' },
  { id: 'settings-system', label: '系统与网络', hint: '版本 · 环境 · 目录' },
  { id: 'settings-upgrade', label: '内核升级', hint: '升级 · 进度 · 回滚' },
  { id: 'settings-audit', label: '操作审计', hint: '谁改了什么' },
  { id: 'settings-entries', label: '相关入口', hint: '去别的页改' },
  { id: 'settings-about', label: '关于', hint: '版本 · 协议 · 许可' },
]

export default function SettingsView() {
  const version = () => (systemInfo() as { version?: string } | null)?.version || '—'
  const themeText = () => (effectiveTheme() === 'dark' ? '深色' : '浅色')
  const localeText = () => (locale() === 'zh-CN' ? '中文' : 'English')

  return (
    <div class="settings-view">
      <header class="settings-hero">
        <div class="settings-hero-copy">
          <p class="settings-eyebrow">Kore 控制台 · 偏好</p>
          <h1 class="settings-title">设置</h1>
          <p class="settings-lede">
            账户、外观、系统与升级都在这里。插件自己的设置在各插件页右上角的「设置」里，保存后立即生效。
          </p>
        </div>
        <div class="settings-pulse" aria-label="当前状态摘要">
          <span class="settings-pulse-item">
            <span class="settings-pulse-dot is-info" aria-hidden="true" />
            内核 <strong>{version()}</strong>
          </span>
          <span class="settings-pulse-item">
            <span class="settings-pulse-dot is-ok" aria-hidden="true" />
            主题 <strong>{themeText()}</strong>
          </span>
          <span class="settings-pulse-item">
            <span class="settings-pulse-dot is-neutral" aria-hidden="true" />
            语言 <strong>{localeText()}</strong>
          </span>
        </div>
      </header>

      <nav class="settings-index" aria-label="设置分区">
        <For each={SECTIONS}>
          {(section) => (
            <button type="button" class="settings-index-btn" onClick={() => jumpTo(section.id)}>
              <span class="settings-index-label">{section.label}</span>
              <span class="settings-index-hint">{section.hint}</span>
            </button>
          )}
        </For>
      </nav>

      <div class="settings-stack">
        <AccountSection />
        <AppearanceSection />
        <SystemSection />
        <UpgradeSection />
        <AuditSection />
        <EntriesSection />
        <AboutSection />
      </div>

      <p class="settings-foot-note">
        本页只放内核自己的设置；改完即生效的项会就地给出结果。未迁移的能力在「相关入口」里写明归属，不假装可用。
      </p>
    </div>
  )
}
