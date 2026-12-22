// 第三步：预览影响清单。
// 危险操作在执行前给醒目警告；真正点执行时还会再经 ConfirmDialog 二次确认（不可逆用红色）。
import { For } from 'solid-js'
import { tt } from './copy'
import { targetName, targetNote } from './display'
import type { BatchOp, BatchScenario, BatchTarget } from './types'

interface PreviewPanelProps {
  scenario: BatchScenario
  op: BatchOp
  targets: BatchTarget[]
  onBack: () => void
  onExecute: () => void
}

/** 执行按钮语气：不可逆危险操作红色，可逆危险操作中性，普通操作主色。 */
function executeClass(op: BatchOp): string {
  if (op.dangerous && !op.reversible) return 'btn kore-btn-danger'
  if (op.dangerous) return 'btn'
  return 'btn btn-primary'
}

export default function PreviewPanel(props: PreviewPanelProps) {
  return (
    <section class="batch-panel" aria-labelledby="batch-preview">
      <header class="batch-panel-head">
        <div class="batch-panel-heading">
          <h2 class="batch-panel-title" id="batch-preview">
            {tt('previewTitle', '第三步 · 预览影响清单')}
          </h2>
          <p class="batch-panel-sub">{tt('previewDesc', '将按以下清单执行：')}</p>
        </div>
        <button type="button" class="btn btn-ghost" onClick={() => props.onBack()}>
          {tt('back', '上一步')}
        </button>
      </header>

      <div class="batch-preview-summary">
        <span class="batch-preview-figure">
          <span class="batch-preview-count">{props.targets.length}</span>
          <span class="batch-preview-unit">{tt('previewUnit', '个目标')}</span>
        </span>
        <span class="chip">{props.op.label()}</span>
        <span class="batch-meta">{props.scenario.title()}</span>
      </div>

      <ol class="batch-preview-list">
        <For each={props.targets}>
          {(target, index) => (
            <li class="batch-preview-item">
              <span class="batch-preview-index" aria-hidden="true">
                {index() + 1}
              </span>
              <span class="batch-preview-name">{targetName(target)}</span>
              <span class="batch-preview-note">{targetNote(target)}</span>
            </li>
          )}
        </For>
      </ol>

      {props.op.dangerous ? (
        <div class={['batch-warning', { 'is-warn': props.op.reversible }]} role="alert">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
            <path d="M10 3 18 17H2z" stroke-linejoin="round" />
            <path d="M10 8v4" stroke-linecap="round" />
            <circle cx="10" cy="14.6" r=".9" fill="currentColor" stroke="none" />
          </svg>
          <div>
            <p class="batch-warning-title">
              {tt('dangerWarn', '危险操作：将对上面 {n} 个目标执行「{op}」，执行后可能影响线上服务，且不会自动回滚。请逐个核对清单。', {
                n: props.targets.length,
                op: props.op.label(),
              })}
            </p>
            {props.op.reversible ? (
              <p class="batch-warning-sub">
                {tt('dangerReversible', '该操作可逆（之后可再启用），但执行期间会短暂影响访问。')}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div class="batch-actions">
        <button type="button" class="btn" onClick={() => props.onBack()}>
          {tt('back', '上一步')}
        </button>
        <button
          type="button"
          class={executeClass(props.op)}
          data-action="batch-execute"
          onClick={() => props.onExecute()}
        >
          {tt('execute', '确认执行 {n} 项', { n: props.targets.length })}
        </button>
      </div>
    </section>
  )
}
