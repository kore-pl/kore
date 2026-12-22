// 告警规则表单：新建 / 编辑同一条表单，字段校验就地给出「为什么 + 怎么改」。
// 监控项切换时自动带出该监控项的建议阈值、单位、范围与帮助文案（预设优先，用户可改）。
import { Show, createSignal } from 'solid-js'
import Field from '../../components/Field'
import { METRICS, METRIC_MAP, validateRule } from './types'
import type { AlertRule, MetricKey, RuleDraft } from './types'

export interface RuleFormProps {
  /** 正在编辑的规则；null 表示新建。 */
  editing: AlertRule | null
  busy: boolean
  onSave: (draft: RuleDraft) => void
  onCancel: () => void
}

export default function RuleForm(props: RuleFormProps) {
  const [name, setName] = createSignal(props.editing?.name ?? '')
  const [metric, setMetric] = createSignal<MetricKey>(props.editing?.metric ?? 'cpu')
  const [threshold, setThreshold] = createSignal(
    props.editing ? String(props.editing.threshold) : String(METRICS[0].def),
  )
  const [nameError, setNameError] = createSignal('')
  const [thresholdError, setThresholdError] = createSignal('')

  const metricDef = () => METRIC_MAP[metric()]

  function pickMetric(key: MetricKey): void {
    setMetric(key)
    setThreshold(String(METRIC_MAP[key].def))
    setThresholdError('')
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault()
    const problem = validateRule(name(), metric(), threshold())
    if (problem) {
      if (problem.includes('名称')) {
        setNameError(problem)
        setThresholdError('')
      } else {
        setThresholdError(problem)
        setNameError('')
      }
      return
    }
    setNameError('')
    setThresholdError('')
    props.onSave({ name: name().trim(), metric: metric(), threshold: Number(threshold()) })
  }

  return (
    <form class="ar-form" onSubmit={submit} novalidate>
      <div class="ar-form-grid">
        <Field
          label="规则名称"
          help="给这条规则起个看得懂的名字，方便以后辨认。"
          error={nameError()}
          required
        >
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              maxlength={40}
              placeholder="例如：CPU 持续偏高"
              value={name()}
              onInput={(event) => {
                setName(event.currentTarget.value)
                setNameError('')
              }}
            />
          )}
        </Field>

        <Field label="监控项" help="想盯哪项资源？选中后会给出建议阈值。">
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={metric()}
              onChange={(event) => pickMetric(event.currentTarget.value as MetricKey)}
            >
              {METRICS.map((item) => (
                <option value={item.key}>{item.label}</option>
              ))}
            </select>
          )}
        </Field>

        <Field
          label="阈值"
          help={`${metricDef().help}范围：${metricDef().min}–${metricDef().max}${metricDef().unit}。`}
          error={thresholdError()}
          required
        >
          {(control) => (
            <div class="ar-threshold">
              <input
                {...control}
                class="field-input"
                type="number"
                inputmode="decimal"
                min={metricDef().min}
                max={metricDef().max}
                step={metricDef().step}
                value={threshold()}
                onInput={(event) => {
                  setThreshold(event.currentTarget.value)
                  setThresholdError('')
                }}
              />
              <span class="ar-threshold-unit" aria-hidden="true">
                {metricDef().unit || '数值'}
              </span>
            </div>
          )}
        </Field>
      </div>

      <div class="ar-form-actions">
        <Show when={props.editing}>
          <button type="button" class="btn btn-ghost" onClick={() => props.onCancel()} disabled={props.busy}>
            取消编辑
          </button>
        </Show>
        <button type="submit" class="btn btn-primary" disabled={props.busy}>
          {props.busy ? '保存中…' : props.editing ? '保存修改' : '添加规则'}
        </button>
      </div>
    </form>
  )
}
