// 日志告警规则表单（新增 / 编辑同一条）：关键字 + 常用预设 + 来源 + 级别 + 启用态。
// 包在自己的 Modal 里：父级用 <Show when={formOpen()}> 挂载，关闭即卸载，状态自然重置。
import { For, Show, createSignal } from 'solid-js'
import Field from '../../components/Field'
import Modal from '../../components/Modal'
import { ALL_SOURCES, KEYWORD_PRESETS, SEVERITIES, sourceLabel } from './api'
import type { LogAlertRule, RuleInput, Severity } from './api'

export interface RuleFormProps {
  /** 正在编辑的规则；null 表示新增。 */
  rule: LogAlertRule | null
  /** 可用日志来源名（读不到时为空数组，仍可选「所有来源」）。 */
  sources: string[]
  busy: boolean
  /** 服务端返回的错误（父级转好文案后传进来）。 */
  error: string
  onSubmit: (input: RuleInput) => void
  onCancel: () => void
}

export default function RuleForm(props: RuleFormProps) {
  const initialSeverity = (): Severity => {
    const value = props.rule?.severity
    return value === 'critical' || value === 'warning' || value === 'info' ? value : 'warning'
  }
  const [keyword, setKeyword] = createSignal(props.rule?.keyword ?? '')
  const [source, setSource] = createSignal(props.rule?.source ?? ALL_SOURCES)
  const [severity, setSeverity] = createSignal<Severity>(initialSeverity())
  const [enabled, setEnabled] = createSignal(props.rule?.enabled ?? true)
  const [keywordError, setKeywordError] = createSignal('')

  // 编辑老规则时，它记录的来源可能已从日志页删掉：保留为可选项，避免静默改值。
  const sourceOptions = () => {
    const extra = props.rule && props.rule.source !== ALL_SOURCES ? [props.rule.source] : []
    return [ALL_SOURCES, ...Array.from(new Set([...props.sources, ...extra]))]
  }

  function submit(): void {
    const trimmed = keyword().trim()
    if (!trimmed) {
      setKeywordError('请先填写关键字，例如 ERROR；输入日志里真实出现过的文本。')
      return
    }
    if ([...trimmed].length > 128) {
      setKeywordError('关键字最多 128 个字符，请缩短后再保存。')
      return
    }
    setKeywordError('')
    props.onSubmit({ keyword: trimmed, source: source(), severity: severity(), enabled: enabled() })
  }

  return (
    <Modal
      open={true}
      title={props.rule ? '编辑日志告警规则' : '新增日志告警规则'}
      size="md"
      closeOnMask={!props.busy}
      closeOnEsc={!props.busy}
      onClose={() => {
        if (!props.busy) props.onCancel()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={props.busy} onClick={() => props.onCancel()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" disabled={props.busy} onClick={submit}>
            {props.busy ? '保存中…' : '保存规则'}
          </button>
        </>
      }
    >
      <Field
        label="匹配关键字"
        help="日志行包含这个词就命中；不区分大小写。"
        error={keywordError()}
        required
      >
        {(control) => (
          <>
            <input
              {...control}
              class="field-input"
              type="text"
              maxlength={128}
              placeholder="例如 ERROR、panic、timeout"
              value={keyword()}
              data-autofocus
              onInput={(event) => {
                setKeyword(event.currentTarget.value)
                setKeywordError('')
              }}
            />
            <div class="la-presets" aria-label="常用关键字">
              <span class="la-presets-label">常用：</span>
              <For each={KEYWORD_PRESETS}>
                {(word) => (
                  <button
                    type="button"
                    class="la-preset"
                    onClick={() => {
                      setKeyword(word)
                      setKeywordError('')
                    }}
                  >
                    {word}
                  </button>
                )}
              </For>
            </div>
          </>
        )}
      </Field>

      <Field
        label="日志来源"
        help="只检查这个来源；来源列表来自日志页，读不到时可选「所有来源」。"
      >
        {(control) => (
          <select
            {...control}
            class="field-input"
            value={source()}
            onChange={(event) => setSource(event.currentTarget.value)}
          >
            <For each={sourceOptions()}>
              {(name) => <option value={name}>{sourceLabel(name)}</option>}
            </For>
          </select>
        )}
      </Field>

      <Field label="严重级别" help="命中后告警中心显示的颜色等级；严重会推送通知通道。">
        {(control) => (
          <select
            {...control}
            class="field-input"
            value={severity()}
            onChange={(event) => setSeverity(event.currentTarget.value as Severity)}
          >
            <For each={SEVERITIES}>
              {(item) => (
                <option value={item.key}>
                  {item.label}（{item.key}）
                </option>
              )}
            </For>
          </select>
        )}
      </Field>

      <label class="la-check">
        <input
          type="checkbox"
          checked={enabled()}
          onChange={(event) => setEnabled(event.currentTarget.checked)}
        />
        <span>启用这条规则</span>
        <small>停用后不参与扫描，历史命中次数保留。</small>
      </label>

      <Show when={props.error}>
        <p class="la-form-error" role="alert">
          {props.error}
        </p>
      </Show>
    </Modal>
  )
}
