// 系统设置视图的通用展示件：面板、提示条、键值栅格、状态胶囊、比例条、指标卡、
// 等宽文本、写能力提示与内联消息。
// 类名统一 sysconfig- 前缀，只服务本视图；不复制 main.css 已有的按钮 / 表格 / 空态样式。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { WriteGate } from './api'

/** 面板：沿用 main.css 的 .panel / .panel-head / .panel-title 结构。 */
export function Panel(props: {
  title: string
  description?: string
  aside?: JSX.Element
  class?: string
  children: JSX.Element
}) {
  return (
    <section class={['panel', 'sysconfig-panel', props.class ?? '']}>
      <header class="panel-head sysconfig-panel-head">
        <div class="sysconfig-panel-heading">
          <h2 class="panel-title">{props.title}</h2>
          <Show when={props.description}>
            <p class="sysconfig-panel-desc">{props.description}</p>
          </Show>
        </div>
        <Show when={props.aside}>
          <div class="panel-meta sysconfig-panel-aside">{props.aside}</div>
        </Show>
      </header>
      <div class="sysconfig-panel-body">{props.children}</div>
    </section>
  )
}

/** 提示条：一句结论 + 怎么做；错误语气带 role=alert。 */
export function Callout(props: {
  tone?: 'info' | 'warn' | 'error' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  const tone = () => props.tone ?? 'info'
  return (
    <div class={['sysconfig-callout', `is-${tone()}`]} role={tone() === 'error' ? 'alert' : 'note'}>
      <Show when={props.title}>
        <p class="sysconfig-callout-title">{props.title}</p>
      </Show>
      <Show when={props.children}>
        <div class="sysconfig-callout-body">{props.children}</div>
      </Show>
    </div>
  )
}

/** 键值栅格的一行。 */
export interface KvRow {
  label: string
  value: JSX.Element | string
  mono?: boolean
}

/** 键值栅格（标签在上、值在下，手机上自动单列）。 */
export function KvGrid(props: { rows: KvRow[]; class?: string }) {
  return (
    <dl class={['sysconfig-kv', props.class ?? '']}>
      <For each={props.rows}>
        {(row) => (
          <>
            <dt>{row.label}</dt>
            <dd class={{ 'sysconfig-mono': !!row.mono }}>{row.value}</dd>
          </>
        )}
      </For>
    </dl>
  )
}

/** 状态胶囊：颜色只做辅助，文本始终可读（DESIGN-SYSTEM C7 双通道）。 */
export function Chip(props: {
  tone?: 'ok' | 'warn' | 'fail' | 'na' | 'info'
  title?: string
  children: JSX.Element
}) {
  return (
    <span class={['sysconfig-chip', `is-${props.tone ?? 'na'}`]} title={props.title}>
      {props.children}
    </span>
  )
}

/** 指标卡：标签在上、值在下（值比标签高一档），可带一行说明。 */
export function Stat(props: {
  label: string
  value: JSX.Element | string
  hint?: string
  display?: boolean
}) {
  return (
    <div class="sysconfig-stat">
      <span class="sysconfig-stat-label">{props.label}</span>
      <span class={['sysconfig-stat-value', { 'is-display': !!props.display }]}>{props.value}</span>
      <Show when={props.hint}>
        <span class="sysconfig-stat-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 比例条：百分比 + 文本常显（不靠 hover 才能读，G-32 口径）。 */
export function Meter(props: { percent: number | null | undefined; text: string; label?: string }) {
  const clamped = () => {
    const value = props.percent
    if (value === null || value === undefined || !Number.isFinite(value)) return 0
    return Math.max(0, Math.min(100, value))
  }
  const tone = () => {
    const value = clamped()
    if (value >= 92) return 'is-high'
    if (value >= 80) return 'is-warn'
    return ''
  }
  return (
    <div class="sysconfig-meter">
      <div
        class="sysconfig-meter-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped())}
        aria-label={props.label ?? props.text}
      >
        <div class={['sysconfig-meter-fill', tone()]} style={{ width: `${clamped()}%` }} />
      </div>
      <span class="sysconfig-meter-text">{props.text}</span>
    </div>
  )
}

/** 等宽文本（路径 / IP / 命令 / 参数名）。 */
export function Mono(props: { children: JSX.Element | string; class?: string }) {
  return <span class={['sysconfig-mono', props.class ?? '']}>{props.children}</span>
}

/** 写能力不可用时的常驻说明（按钮禁用之外再给一行原因，不只靠 title）。 */
export function BlockedNote(props: { gate: WriteGate; action?: string }) {
  return (
    <Show when={!props.gate.available}>
      <p class="sysconfig-blocked" role="note">
        <strong>{props.action ? `${props.action}暂不可用` : '写操作暂不可用'}</strong>
        <span>{props.gate.reason || '宿主尚未开放这项写操作所需的受控通道。'}</span>
      </p>
    </Show>
  )
}

/** 内联结果消息（写操作反馈）：aria-live 播报，颜色只是辅助。 */
export function Msg(props: { text: string; tone?: '' | 'ok' | 'warn' | 'fail' }) {
  return (
    <Show when={props.text}>
      <p
        class={[
          'sysconfig-msg',
          {
            'is-ok': props.tone === 'ok',
            'is-warn': props.tone === 'warn',
            'is-fail': props.tone === 'fail',
          },
        ]}
        aria-live="polite"
      >
        {props.text}
      </p>
    </Show>
  )
}
