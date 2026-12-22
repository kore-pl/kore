// SSL 视图内的小型展示原语：状态 chip 与行内提示。
// 状态一律「图形 + 文本」双通道（DESIGN-SYSTEM C7），颜色只给圆点。
import type { JSX } from '@solidjs/web'

/** 语义语气：与 --kore-* 状态色一一对应。 */
export type Tone = 'ok' | 'warn' | 'fail' | 'na' | 'info'

/** 状态 chip：圆点表色、文本表义，title 承载详情。 */
export function Chip(props: { tone?: Tone; title?: string; children: JSX.Element }) {
  return (
    <span class={['sslv-chip', `is-${props.tone ?? 'na'}`]} title={props.title}>
      <span class="sslv-chip-dot" aria-hidden="true" />
      <span class="sslv-chip-text">{props.children}</span>
    </span>
  )
}

/** 行内提示：成功 / 失败 / 中性三种语气，role 随语气切换。 */
export function InlineNote(props: { tone: 'ok' | 'fail' | 'muted'; children: JSX.Element }) {
  return (
    <p class={['sslv-inline-note', `is-${props.tone}`]} role={props.tone === 'fail' ? 'alert' : 'status'}>
      {props.children}
    </p>
  )
}
