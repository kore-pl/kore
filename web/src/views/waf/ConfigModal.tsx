// 插件设置：由 waf.config.get 返回的 schema 驱动表单（字段清单不硬编码在 UI 里）。
// 契约：waf.config.get {} → { schema{title,fields[]}, values, source }；
//       waf.config.set { values } → { saved, applied, restart_required, warnings[] }。
// 保存后插件热更新运行期参数（restart_required=false），无需重启进程。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import Modal from '../../components/Modal'
import { wafApi } from './api'
import { configSourceText } from './format'
import type { ConfigField, ConfigGetResult, ConfigValue } from './types'
import { ApiFailure, Msg } from './ui'

interface ConfigModalProps {
  open: boolean
  onClose: () => void
  onSaved: () => void
}

/** 草稿值：列表字段在编辑期保留原始行（含空行），保存时才 trim / 去空。 */
type Draft = Record<string, ConfigValue>

function draftFrom(values: Record<string, ConfigValue>): Draft {
  return { ...values }
}

/** 按字段类型把草稿归一成提交值；空数字回退到 schema 默认值。 */
function submitValue(field: ConfigField, raw: ConfigValue | undefined): ConfigValue {
  if (field.type === 'list') {
    const list = Array.isArray(raw) ? raw : []
    return list.map((item) => String(item).trim()).filter(Boolean)
  }
  if (field.type === 'int') {
    const text = String(raw ?? '').trim()
    if (!text) return typeof field.default === 'number' ? field.default : 0
    return Number(text)
  }
  return String(raw ?? '')
}

function fieldInputId(field: ConfigField): string {
  return `waf-config-${field.key}`
}

export default function ConfigModal(props: ConfigModalProps) {
  let disposed = false
  const [data, setData] = createSignal<ConfigGetResult | null>(null)
  const [draft, setDraft] = createSignal<Draft>({})
  const [loading, setLoading] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')

  onSettled(() => () => {
    disposed = true
  })

  async function load() {
    setLoading(true)
    setError(null)
    setMsg('')
    try {
      const result = await wafApi.configGet()
      if (disposed) return
      setData(result)
      setDraft(draftFrom(result.values ?? {}))
    } catch (err) {
      if (disposed) return
      setError(err as ApiError)
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  // 打开时加载一次；关闭期间不保留旧错误（下次打开重新取一遍，避免看到过期状态）。
  createEffect(
    () => props.open,
    (open) => {
      if (open) void load()
      else {
        setError(null)
        setMsg('')
      }
    },
    { defer: true },
  )

  function setValue(key: string, value: ConfigValue) {
    setDraft((previous) => ({ ...previous, [key]: value }))
  }

  async function save() {
    const schema = data()?.schema
    if (!schema || saving()) return
    const values: Record<string, ConfigValue> = {}
    for (const field of schema.fields) {
      const value = submitValue(field, draft()[field.key])
      if (field.type === 'int') {
        const number = Number(value)
        const below = field.min !== undefined && number < field.min
        const above = field.max !== undefined && number > field.max
        if (!Number.isInteger(number) || below || above) {
          setMsg(
            `「${field.label}」要填 ${field.min ?? '最小值'}–${field.max ?? '最大值'} 之间的整数。`,
          )
          setTone('fail')
          return
        }
      }
      if (field.required && (value === '' || (Array.isArray(value) && value.length === 0))) {
        setMsg(`「${field.label}」是必填项。`)
        setTone('fail')
        return
      }
      values[field.key] = value
    }
    setSaving(true)
    setError(null)
    setMsg('')
    setTone('')
    try {
      const result = await wafApi.configSet(values)
      if (disposed) return
      if (result?.saved && result?.applied) {
        setMsg(
          `已保存并生效${result.restart_required ? '（需要重启插件后才完全生效）' : '（无需重启）'}${
            result.warnings?.length ? `；注意：${result.warnings.join('；')}` : ''
          }。`,
        )
        setTone('ok')
        props.onSaved()
      } else {
        setMsg(`已保存，但没有确认生效${result?.warnings?.length ? `：${result.warnings.join('；')}` : ''}`)
        setTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setError(err as ApiError)
    } finally {
      if (!disposed) setSaving(false)
    }
  }

  function renderControl(field: ConfigField) {
    const raw = () => draft()[field.key]
    return (
      <Field
        label={field.label}
        help={field.help || undefined}
        required={field.required}
        id={fieldInputId(field)}
      >
        {(control) => {
          if (field.type === 'select') {
            return (
              <select
                {...control}
                class="field-input"
                value={String(raw() ?? '')}
                disabled={saving()}
                onChange={(event) => setValue(field.key, event.currentTarget.value)}
              >
                <For each={field.options ?? []}>{(option) => <option value={option}>{option}</option>}</For>
              </select>
            )
          }
          if (field.type === 'list') {
            const listText = () => {
              const value = raw()
              return Array.isArray(value) ? value.join('\n') : ''
            }
            return (
              <textarea
                {...control}
                class="field-input waf-textarea"
                rows={3}
                autocomplete="off"
                spellcheck="false"
                placeholder={field.placeholder ?? '每行一个值'}
                value={listText()}
                disabled={saving()}
                onInput={(event) => setValue(field.key, event.currentTarget.value.split('\n'))}
              />
            )
          }
          if (field.type === 'int') {
            return (
              <input
                {...control}
                class="field-input"
                type="number"
                min={field.min}
                max={field.max}
                value={String(raw() ?? '')}
                disabled={saving()}
                onInput={(event) => setValue(field.key, event.currentTarget.value)}
              />
            )
          }
          return (
            <input
              {...control}
              class="field-input"
              type={field.sensitive ? 'password' : 'text'}
              autocomplete="off"
              placeholder={field.placeholder ?? ''}
              value={String(raw() ?? '')}
              disabled={saving()}
              onInput={(event) => setValue(field.key, event.currentTarget.value)}
            />
          )
        }}
      </Field>
    )
  }

  return (
    <Modal
      open={props.open}
      title={data()?.schema?.title || 'WAF 设置'}
      size="md"
      closeOnMask={!saving()}
      closeOnEsc={!saving()}
      onClose={() => {
        if (!saving()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={saving()} onClick={() => props.onClose()}>
            关闭
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={loading() || saving() || !data()}
            onClick={() => void save()}
          >
            {saving() ? '保存中…' : '保存设置'}
          </button>
        </>
      }
    >
      <Show when={loading() && !data()}>
        <Loading label="正在读取插件配置…" />
      </Show>
      <Show when={error()}>
        {(err) => <ApiFailure err={err()} verb="读取插件配置" onRetry={() => void load()} />}
      </Show>
      <Show when={data()}>
        {(value) => (
          <>
            <p class="waf-hint">
              配置来源：{configSourceText(value().source)}。保存后立即生效，不需要重启插件。
            </p>
            <div class="waf-form-grid waf-form-narrow">
              <For each={value().schema.fields}>{(field) => renderControl(field)}</For>
            </div>
            <Show when={msg()}>
              <Msg text={msg()} tone={tone()} />
            </Show>
          </>
        )}
      </Show>
    </Modal>
  )
}
