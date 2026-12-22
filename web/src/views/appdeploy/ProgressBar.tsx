// 长任务进度条：进行中 / 成功 / 需注意 / 失败四态，aria-live 让读屏跟上阶段文案。
import { Show } from 'solid-js'
import type { ProgressState } from './types'

export default function ProgressBar(props: { state: ProgressState }) {
  return (
    <Show when={props.state.tone !== 'idle'}>
      {/* aria-busy 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
      <div
        class={['adp-progress', `is-${props.state.tone}`]}
        role="status"
        aria-live="polite"
        aria-busy={props.state.tone === 'busy' ? 'true' : 'false'}
      >
        <span class="adp-progress-dot" aria-hidden="true" />
        <span class="adp-progress-phase">{props.state.phase}</span>
        <span class="adp-progress-track" aria-hidden="true">
          <span class="adp-progress-fill" />
        </span>
        <Show when={props.state.hint}>
          <span class="adp-progress-hint">{props.state.hint}</span>
        </Show>
      </div>
    </Show>
  )
}
