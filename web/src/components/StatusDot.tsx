// 状态点 + 文本双通道（FRONTEND §6 红线 9 / DESIGN-SYSTEM C7）：颜色永不单独表达状态。
// 颜色只上在 8px 圆点上，文本始终存在；detail 进 tooltip 与屏幕阅读器文本。
import { Show } from 'solid-js'

export type StatusTone = 'ok' | 'warn' | 'fail' | 'na' | 'info'

export interface StatusDotProps {
  tone: StatusTone
  /** 极简标签：运行中 / 异常 / 空闲… */
  label: string
  /** 详情：错误原因、版本、时间等（进 title 与无障碍文本）。 */
  detail?: string
  class?: string
}

const STATE_TONES: Record<string, StatusTone> = {
  ok: 'ok',
  enabled: 'ok',
  running: 'ok',
  ready: 'ok',
  active: 'ok',
  healthy: 'ok',
  online: 'ok',
  success: 'ok',
  installed: 'ok',
  warn: 'warn',
  warning: 'warn',
  degraded: 'warn',
  pending: 'warn',
  starting: 'warn',
  restarting: 'warn',
  upgrading: 'warn',
  timeout: 'warn',
  fail: 'fail',
  error: 'fail',
  failed: 'fail',
  crash: 'fail',
  crashed: 'fail',
  offline: 'fail',
  unhealthy: 'fail',
  denied: 'fail',
  rejected: 'fail',
  na: 'na',
  unknown: 'na',
  disabled: 'na',
  stopped: 'na',
  idle: 'na',
}

/** 把后端 / 插件给的原始状态串归一到四种语义色（未知一律中性灰，不猜）。 */
export function statusToneFromState(state: string): StatusTone {
  const key = String(state ?? '').toLowerCase()
  if (STATE_TONES[key]) return STATE_TONES[key]
  if (key.includes('fail') || key.includes('error') || key.includes('crash')) return 'fail'
  if (key.includes('warn') || key.includes('degrad') || key.includes('start') || key.includes('pending')) return 'warn'
  if (key.includes('run') || key.includes('enable') || key.includes('ready')) return 'ok'
  return 'na'
}

export default function StatusDot(props: StatusDotProps) {
  return (
    <span class={['kore-status', `is-${props.tone}`, props.class ?? '']} title={props.detail}>
      <span class="kore-status-dot" aria-hidden="true" />
      <span class="kore-status-label">{props.label}</span>
      <Show when={props.detail}>
        <span class="kore-visually-hidden">：{props.detail}</span>
      </Show>
    </span>
  )
}
