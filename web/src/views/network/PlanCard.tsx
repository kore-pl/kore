// 写操作结果：执行计划卡（原值 → 新值 → 备份 → 应用 → 回读 → 回滚）。
// 事实口径（kore-plugin-network netop.ChangePlan）：当前版本写动作只产出计划，
// 不会自动改网络；本卡必须把「未执行」说清楚，绝不把计划渲染成已生效。
import { For, Show } from 'solid-js'
import { actionLabel, riskLabel, riskTone } from './api'
import type { WriteResult } from './types'
import { Callout, Chip, KvGrid } from './ui'
import type { KvRow } from './ui'

function phaseLabel(phase: string): string {
  switch (phase) {
    case 'backup':
      return '备份'
    case 'apply':
      return '应用'
    case 'verify':
      return '回读校验'
    case 'rollback':
      return '回滚'
    default:
      return phase
  }
}

function shapeTone(shape: { shape_exists: boolean; shape_accepts_values: boolean }): 'ok' | 'warn' | 'fail' {
  if (shape.shape_exists && shape.shape_accepts_values) return 'ok'
  if (shape.shape_exists) return 'warn'
  return 'fail'
}

export default function PlanCard(props: { result: WriteResult; onDismiss?: () => void }) {
  const plan = () => props.result.plan
  const rows = (): KvRow[] => {
    const p = plan()
    const list: KvRow[] = [
      { label: '对象', value: p.target || '—', mono: true },
      { label: '原值', value: p.before || '—', mono: true },
      { label: '新值', value: p.after || '—', mono: true },
    ]
    if (p.backup_path) list.push({ label: '备份到', value: p.backup_path, mono: true })
    if (p.host_paths?.length) list.push({ label: '会改写的宿主路径', value: p.host_paths.join('\n'), mono: true })
    if (p.risk_reason) list.push({ label: '风险说明', value: p.risk_reason })
    list.push({ label: '回滚命令', value: p.rollback_command || '—', mono: true })
    return list
  }

  return (
    <section class="net-plan" aria-label="执行计划">
      <header class="net-plan-head">
        <h3 class="net-plan-title">执行计划 · {actionLabel(plan().action)}</h3>
        <div class="net-plan-chips">
          <Chip tone={riskTone(plan().risk) === 'high' ? 'fail' : riskTone(plan().risk) === 'med' ? 'warn' : 'na'}>
            {riskLabel(plan().risk)}
          </Chip>
          <Chip tone={plan().mode === 'apply' ? 'ok' : 'info'}>
            {plan().mode === 'apply' ? '执行模式' : '仅计划'}
          </Chip>
          <Show when={plan().blocked}>
            <Chip tone="warn">不会自动执行</Chip>
          </Show>
          <Show when={plan().breaks_management}>
            <Chip tone="warn">可能切断当前管理连接</Chip>
          </Show>
        </div>
        <Show when={props.onDismiss}>
          <button type="button" class="btn btn-ghost net-plan-dismiss" onClick={() => props.onDismiss?.()}>
            收起
          </button>
        </Show>
      </header>

      <Show when={plan().blocked}>
        <Callout tone="warn" title="这一步不会由面板自动执行">
          <p>原因：{plan().blocked_reason || '内核提权通道缺少对应命令'}</p>
          <Show when={plan().unblock_hint}>
            <p>怎么才能打通：{plan().unblock_hint}</p>
          </Show>
          <p>下面的每一步都可以复制到宿主机终端执行（需要 root），完成后请按「回读校验」确认真的生效。</p>
        </Callout>
      </Show>
      <Show when={!plan().blocked && !plan().execution?.attempted}>
        <Callout tone="info" title="计划已生成，未自动执行">
          <p>本页只生成可复核的计划（含备份、回读校验与回滚），不会改动你的网络配置。</p>
        </Callout>
      </Show>
      <Show when={plan().execution?.attempted}>
        <Callout
          tone={plan().execution.applied ? 'ok' : 'error'}
          title={plan().execution.applied ? '已执行并回读确认生效' : '已执行，但未确认生效'}
        >
          <p>
            {plan().execution.applied
              ? '命令退出成功且回读校验通过。'
              : plan().execution.error || '命令执行失败或回读校验未通过，请按回滚命令恢复。'}
          </p>
          <Show when={plan().execution.hint}>
            <p>怎么办：{plan().execution.hint}</p>
          </Show>
        </Callout>
      </Show>

      <KvGrid rows={rows()} />

      <Show when={plan().kernel_shape && (plan().kernel_shape.command || plan().kernel_shape.conclusion)}>
        <div class="net-shape">
          <Chip tone={shapeTone(plan().kernel_shape)}>内核形状</Chip>
          <span class="net-shape-text">
            {plan().kernel_shape.command ? `${plan().kernel_shape.command} ` : ''}
            {plan().kernel_shape.statement ? `${plan().kernel_shape.statement} · ` : ''}
            {plan().kernel_shape.conclusion || '未评估'}
          </span>
        </div>
      </Show>

      <Show when={plan().steps?.length}>
        <ol class="net-steps">
          <For each={plan().steps}>
            {(step) => (
              <li class={['net-step', `is-${step.phase}`]}>
                <div class="net-step-head">
                  <span class="net-step-phase">{phaseLabel(step.phase)}</span>
                  <Show when={step.needs_root}>
                    <Chip tone="na">需 root</Chip>
                  </Show>
                  <Show when={step.root_action_id}>
                    <Chip tone="info">{step.root_action_id}</Chip>
                  </Show>
                </div>
                <code class="net-step-cmd" tabindex="0" aria-label={`${phaseLabel(step.phase)}命令`}>
                  {step.command}
                </code>
                <Show when={step.note}>
                  <p class="net-step-note">{step.note}</p>
                </Show>
              </li>
            )}
          </For>
        </ol>
      </Show>

      <Show when={plan().execution?.steps?.length}>
        <details class="net-details">
          <summary>查看每步执行证据（{plan().execution.steps.length} 步）</summary>
          <For each={plan().execution.steps}>
            {(step) => (
              <div class="net-exec-row">
                <Chip tone={step.exit_code === 0 ? 'ok' : 'fail'}>
                  {phaseLabel(step.phase)} · 退出码 {step.exit_code}
                </Chip>
                <code class="net-code">{step.argv.join(' ')}</code>
                <Show when={step.stderr}>
                  <pre class="net-pre">{step.stderr}</pre>
                </Show>
              </div>
            )}
          </For>
          <Show when={plan().execution.read_back}>
            <pre class="net-pre">{plan().execution.read_back}</pre>
          </Show>
        </details>
      </Show>

      <div class="net-plan-foot">
        <Show when={props.result.journal_recorded}>
          <span class="net-foot-ok">已记入变更账本</span>
        </Show>
        <Show when={props.result.journal_error}>
          <span class="net-foot-fail">账本写入失败：{props.result.journal_error}</span>
        </Show>
        <For each={props.result.warnings ?? []}>{(warning) => <span class="net-foot-warn">提示：{warning}</span>}</For>
      </div>
    </section>
  )
}
