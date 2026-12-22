// 日志告警规则面板：加载 / 错误 / 空三态 + 规则行（启停开关、编辑、删除）。
// 删除不在这里直接执行：父级统一用 ConfirmDialog 二次确认。
import { For, Show } from 'solid-js'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { fmtTime, severityLabel, sourceLabel } from './api'
import type { LogAlertRule } from './api'
import type { ApiError } from '../../api/client'

export interface RulesPanelProps {
  rules: LogAlertRule[]
  loading: boolean
  error: ApiError | null
  /** 正在请求的行 id（启停 / 删除期间禁用该行按钮）。 */
  busyId: string
  /** 服务端返回的说明（规则保存在进程内存、片段已脱敏）。 */
  note: string
  onRetry: () => void
  onCreate: () => void
  onEdit: (rule: LogAlertRule) => void
  onToggle: (rule: LogAlertRule) => void
  onDelete: (rule: LogAlertRule) => void
}

export default function RulesPanel(props: RulesPanelProps) {
  return (
    <section class="panel la-panel" aria-label="日志告警规则">
      <div class="panel-head">
        <span class="panel-title">
          告警规则 <span class="la-count">{props.rules.length}</span>
        </span>
        <div class="panel-meta actions">
          <button type="button" class="btn btn-primary" onClick={() => props.onCreate()}>
            新增规则
          </button>
        </div>
      </div>
      <div class="la-panel-body">
        <Show when={!props.loading} fallback={<Loading label="正在读取规则" inline />}>
          <Show
            when={!props.error}
            fallback={
              <Show
                when={props.error?.status !== 501}
                fallback={
                  <p class="la-note">
                    日志告警后端未装配（HTTP 501）：当前环境无法保存规则或扫描，请使用完整安装版本。
                  </p>
                }
              >
                <ErrorState
                  compact
                  title="规则读取失败"
                  message={props.error?.message}
                  hint="请确认 Kore 服务正在运行后重试；权限不足时请用管理员账号登录。"
                  code={props.error?.code}
                  onRetry={() => props.onRetry()}
                />
              </Show>
            }
          >
            <Show
              when={props.rules.length > 0}
              fallback={
                <EmptyState
                  title="还没有日志告警规则"
                  description="配置一条规则后，在日志页读到含关键字的行、点本页「立即扫描」就能收到站内告警。"
                  actionText="新增第一条规则"
                  onAction={() => props.onCreate()}
                />
              }
            >
              <ul class="la-rules">
                <For each={props.rules}>
                  {(rule) => {
                    const busy = () => props.busyId === rule.id
                    return (
                      <li class="la-rule">
                        <div class="la-rule-main">
                          <div class="la-rule-line">
                            <code class="la-keyword">{rule.keyword}</code>
                            <span class={['la-sev', `is-${rule.severity}`]}>
                              {severityLabel(rule.severity)}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={rule.enabled ? 'true' : 'false'}
                              class={['la-switch', rule.enabled ? 'is-on' : '']}
                              disabled={busy()}
                              onClick={() => props.onToggle(rule)}
                            >
                              <span class="la-switch-track" aria-hidden="true">
                                <span class="la-switch-thumb" />
                              </span>
                              <span>{rule.enabled ? '已启用' : '已停用'}</span>
                            </button>
                          </div>
                          <p class="la-rule-meta">
                            来源：{sourceLabel(rule.source)}
                            <span class="la-sep" aria-hidden="true">
                              ·
                            </span>
                            命中 {rule.hit_count} 次
                            <span class="la-sep" aria-hidden="true">
                              ·
                            </span>
                            创建于 {fmtTime(rule.created_at)}
                          </p>
                        </div>
                        <div class="la-rule-actions">
                          <button
                            type="button"
                            class="btn btn-ghost"
                            disabled={busy()}
                            onClick={() => props.onEdit(rule)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost kore-btn-danger"
                            disabled={busy()}
                            onClick={() => props.onDelete(rule)}
                          >
                            删除
                          </button>
                        </div>
                      </li>
                    )
                  }}
                </For>
              </ul>
            </Show>
          </Show>
        </Show>
        <Show when={props.note}>
          <p class="la-note la-note-foot">{props.note}</p>
        </Show>
      </div>
    </section>
  )
}
