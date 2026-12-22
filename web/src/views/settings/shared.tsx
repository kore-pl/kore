// 设置视图的共享展示件：分区卡片 / 配置行 / 高级折叠 / 行内状态 / 分段控件 / 徽标。
// 只做展示与可访问性，不发请求；样式全部在 settings.css，颜色只走 var(--kore-*)。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'

/** 行内状态语气：info 中性、ok 成功、warn 需注意、err 失败。 */
export type SettingsTone = 'info' | 'ok' | 'warn' | 'err'

export interface SettingsSectionProps {
  /** 分区锚点 id（页内跳转用）。 */
  id: string
  title: string
  subtitle?: string
  icon?: JSX.Element
  /** 标题右侧的轻量信息或按钮。 */
  actions?: JSX.Element
  children: JSX.Element
}

/** 一张设置卡：标题栏（图标 + 标题 + 说明 + 右侧动作）+ 主体。 */
export function SettingsSection(props: SettingsSectionProps) {
  return (
    <section class="settings-card" id={props.id} tabindex="-1" aria-labelledby={`${props.id}-title`}>
      <header class="settings-card-head">
        <Show when={props.icon}>
          <span class="settings-card-icon" aria-hidden="true">
            {props.icon}
          </span>
        </Show>
        <div class="settings-card-heading">
          <h2 class="settings-card-title" id={`${props.id}-title`}>
            {props.title}
          </h2>
          <Show when={props.subtitle}>
            <p class="settings-card-sub">{props.subtitle}</p>
          </Show>
        </div>
        <Show when={props.actions}>
          <div class="settings-card-actions">{props.actions}</div>
        </Show>
      </header>
      <div class="settings-card-body">{props.children}</div>
    </section>
  )
}

export interface SettingsRowProps {
  label: string
  /** 一行帮助：说明来源 / 影响 / 什么时候需要改。 */
  help?: string
  /** 只读值（版本号、路径、时间…）。 */
  value?: JSX.Element
  /** 标签旁的徽标文案。 */
  badge?: string
  /** 控件区（表单、按钮组）。 */
  children?: JSX.Element
}

/** 一行设置：标签 + 可选只读值 + 帮助 + 控件。 */
export function SettingsRow(props: SettingsRowProps) {
  return (
    <div class="settings-row">
      <div class="settings-row-main">
        <div class="settings-row-label">
          <span>{props.label}</span>
          <Show when={props.badge}>
            <span class="settings-badge">{props.badge}</span>
          </Show>
        </div>
        <Show when={props.help}>
          <p class="settings-row-help">{props.help}</p>
        </Show>
      </div>
      <Show when={props.value}>
        <div class="settings-row-value">{props.value}</div>
      </Show>
      <Show when={props.children}>
        <div class="settings-row-control">{props.children}</div>
      </Show>
    </div>
  )
}

export interface AdvancedDetailsProps {
  count: number
  children: JSX.Element
  open?: boolean
}

/** 高级信息折叠：默认收起，减少首屏噪音；排障时点开。 */
export function AdvancedDetails(props: AdvancedDetailsProps) {
  return (
    <details class="settings-adv" open={props.open ? true : undefined}>
      <summary>高级信息（{props.count} 项，点开查看）</summary>
      <div class="settings-adv-body">{props.children}</div>
    </details>
  )
}

export interface InlineStatusProps {
  tone?: SettingsTone
  children: JSX.Element
}

/** 行内状态句：成功说「已生效」，失败说「怎么办」，不静默。 */
export function InlineStatus(props: InlineStatusProps) {
  const tone = () => props.tone ?? 'info'
  return (
    <p class={['settings-inline', `is-${tone()}`]} role={tone() === 'err' ? 'alert' : 'status'}>
      {props.children}
    </p>
  )
}

export interface SegmentOption {
  value: string
  label: string
  /** 悬停说明：这一档具体做什么。 */
  hint?: string
}

export interface SegmentedProps {
  options: SegmentOption[]
  value: string
  onChange: (value: string) => void
  ariaLabel: string
}

/** 分段控件：一组互斥选项，aria-pressed 双通道表达选中。 */
export function Segmented(props: SegmentedProps) {
  return (
    <div class="settings-seg" role="group" aria-label={props.ariaLabel}>
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            class={['settings-seg-btn', { 'is-active': props.value === option.value }]}
            aria-pressed={props.value === option.value ? 'true' : 'false'}
            title={option.hint}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </div>
  )
}

export interface BadgeProps {
  tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info'
  children: JSX.Element
}

/** 小徽标：状态 / 来源 / 计数，颜色 + 文本双通道。 */
export function Badge(props: BadgeProps) {
  return <span class={['settings-badge', `is-${props.tone ?? 'neutral'}`]}>{props.children}</span>
}

/** 等宽只读值（版本、sha、路径）。 */
export function Mono(props: { children: JSX.Element; title?: string }) {
  return (
    <span class="settings-mono" title={props.title}>
      {props.children}
    </span>
  )
}

/** 页内定位到某个分区（不改 hash，避免触发主壳路由）。 */
export function jumpTo(id: string): void {
  const target = document.getElementById(id)
  if (!target) return
  target.scrollIntoView({ block: 'start', behavior: 'smooth' })
  target.focus({ preventScroll: true })
}

/** 空值统一显示「—」，不拿 0 或空串冒充数据。 */
export function dash(value: string | number | undefined | null): string {
  if (value === undefined || value === null || value === '') return '—'
  return String(value)
}
