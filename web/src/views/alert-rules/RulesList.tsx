// 告警规则列表：每条规则一行卡片（桌面左右布局，手机自动堆叠），
// 行内提供启用 / 停用、测试触发、编辑、删除；删除由父级用 ConfirmDialog 二次确认。
import { For, Show } from 'solid-js'
import { METRIC_MAP, fmtShort } from './types'
import type { AlertRule } from './types'

export interface RuleBusy {
  id: string
  kind: 'test'
}

export interface RulesListProps {
  rules: AlertRule[]
  busy: RuleBusy | null
  onToggle: (rule: AlertRule) => void
  onEdit: (rule: AlertRule) => void
  onTest: (rule: AlertRule) => void
  onDelete: (rule: AlertRule) => void
}

export default function RulesList(props: RulesListProps) {
  return (
    <ul class="ar-rules">
      <For each={props.rules}>
        {(rule) => {
          const metric = () => METRIC_MAP[rule.metric]
          const isBusy = () => props.busy?.id === rule.id
          const testing = () => isBusy() && props.busy?.kind === 'test'
          return (
            <li class="ar-rule">
              <div class="ar-rule-main">
                <div class="ar-rule-line">
                  <span class="ar-rule-name">{rule.name}</span>
                  <span class={['ar-badge', rule.enabled ? 'is-on' : 'is-off']}>
                    {rule.enabled ? '已启用' : '已停用'}
                  </span>
                </div>
                <p class="ar-rule-meta">
                  <span>{metric()?.label ?? rule.metric}</span>
                  <span class="ar-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    阈值{' '}
                    <strong class="ar-num">
                      {rule.threshold}
                      {metric()?.unit}
                    </strong>
                  </span>
                  <span class="ar-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>最近触发 {fmtShort(rule.lastTriggeredAt)}</span>
                  <Show when={rule.triggerCount > 0}>
                    <span class="ar-sep" aria-hidden="true">
                      ·
                    </span>
                    <span>累计 {rule.triggerCount} 次</span>
                  </Show>
                </p>
              </div>
              <div class="ar-rule-actions">
                <button
                  type="button"
                  class="btn btn-ghost"
                  aria-pressed={rule.enabled ? 'true' : 'false'}
                  onClick={() => props.onToggle(rule)}
                >
                  {rule.enabled ? '停用' : '启用'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost"
                  onClick={() => props.onTest(rule)}
                  disabled={isBusy()}
                >
                  {testing() ? '发送中…' : '测试触发'}
                </button>
                <button type="button" class="btn btn-ghost" onClick={() => props.onEdit(rule)}>
                  编辑
                </button>
                <button
                  type="button"
                  class="btn btn-ghost kore-btn-danger"
                  onClick={() => props.onDelete(rule)}
                  disabled={isBusy()}
                >
                  删除
                </button>
              </div>
            </li>
          )
        }}
      </For>
    </ul>
  )
}
