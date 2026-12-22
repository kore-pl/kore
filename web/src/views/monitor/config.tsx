// 监控配置弹层：表单由 monitor.config.get 返回的 schema 驱动（不硬编码字段），
// 保存走 monitor.config.set；成功后通知父视图重读阈值并刷新。
//
// 契约（../kore-plugin-monitor/internal/plugincfg/plugincfg.go）：
//   config.get → { schema:{ title, fields:[{key,label,type,default,required,help,options?,min?,max?,sensitive?}] }, values, source }
//   config.set ← { values: { …局部更新… } } → { saved, applied, restart_required, warnings }
// 不新增定时器；打开才请求，关闭即作废在途结果。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import { invoke, toApiError } from '../../api/client'
import Field from '../../components/Field'
import Modal from '../../components/Modal'
import type { ConfigField, ConfigGetResult, ConfigSetResult } from './types'

export interface ConfigModalProps {
  open: boolean
  onClose: () => void
  /** 保存成功后调用：父视图重读阈值并刷新数据。 */
  onSaved: (warnings: string[]) => void
}

export default function ConfigModal(props: ConfigModalProps) {
  const [loading, setLoading] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal('')
  const [hint, setHint] = createSignal('')
  const [message, setMessage] = createSignal('')
  const [messageErr, setMessageErr] = createSignal(false)
  const [fields, setFields] = createSignal<ConfigField[]>([])
  const [title, setTitle] = createSignal('监控阈值设置')
  const [source, setSource] = createSignal('')
  const [values, setValues] = createSignal<Record<string, unknown>>({})

  let generation = 0
  let disposed = false

  async function load(): Promise<void> {
    const gen = ++generation
    setLoading(true)
    setError('')
    setHint('')
    setMessage('')
    try {
      const data = await invoke<ConfigGetResult>('monitor', 'config.get', {})
      if (disposed || gen !== generation) return
      setFields(data?.schema?.fields ?? [])
      setTitle(data?.schema?.title || '监控阈值设置')
      setSource(data?.source ?? '')
      setValues(data?.values ?? {})
    } catch (err) {
      if (disposed || gen !== generation) return
      const apiError = toApiError(err)
      setError(apiError.message)
      setHint(apiError.hint ?? '请确认监控插件已安装并启用，然后重试。')
    } finally {
      if (!disposed && gen === generation) setLoading(false)
    }
  }

  async function save(): Promise<void> {
    if (saving()) return
    setSaving(true)
    setMessage('')
    setMessageErr(false)
    try {
      const result = await invoke<ConfigSetResult>('monitor', 'config.set', { values: values() })
      const warnings = Array.isArray(result?.warnings) ? result.warnings : []
      props.onSaved(warnings)
      props.onClose()
    } catch (err) {
      const apiError = toApiError(err)
      setMessage(`保存失败：${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}`)
      setMessageErr(true)
    } finally {
      setSaving(false)
    }
  }

  function update(key: string, value: unknown): void {
    setValues((prev) => ({ ...prev, [key]: value }))
  }

  onSettled(() => {
    return () => {
      disposed = true
      generation++
    }
  })

  // 只在打开时请求；关闭后旧响应由 generation 守卫作废。
  createEffect(
    () => props.open,
    (open) => {
      if (open) void load()
      else generation++
    },
  )

  return (
    <Modal
      open={props.open}
      title={title()}
      size="md"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="btn btn-ghost" onClick={props.onClose} disabled={saving()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" onClick={() => void save()} disabled={loading() || saving() || !!error()}>
            {saving() ? '保存中…' : '保存'}
          </button>
        </>
      }
    >
      <Show when={source()}>
        <p class="kore-mon-config-source">
          当前配置来源：{source() === 'file' ? '配置文件' : source() === 'env' ? '环境变量' : '默认值'}
        </p>
      </Show>

      <Show when={loading()}>
        <p class="kore-mon-muted">正在读取配置…</p>
      </Show>

      <Show when={error()}>
        <div class="kore-mon-config-error" role="alert">
          <p>{error()}</p>
          <p class="kore-mon-muted">{hint()}</p>
          <button type="button" class="btn btn-ghost" onClick={() => void load()}>
            重试
          </button>
        </div>
      </Show>

      <Show when={!loading() && !error()}>
        <div class="kore-mon-config-form">
          <For each={fields()}>
            {(field) => {
              const value = () => values()[field.key]
              return (
                <Field label={field.label} help={field.help} required={field.required}>
                  {(control) => (
                    <Show
                      when={field.type === 'select' && field.options}
                      fallback={
                        <input
                          id={control.id}
                          class="field-input"
                          aria-describedby={control['aria-describedby']}
                          type={field.type === 'password' ? 'password' : field.type === 'int' || field.type === 'number' ? 'number' : 'text'}
                          min={field.min}
                          max={field.max}
                          placeholder={field.placeholder}
                          value={value() === undefined || value() === null ? '' : String(value())}
                          onChange={(event) => {
                            const raw = event.currentTarget.value
                            // 清空不静默变 0（0 对阈值是「关闭告警」）：保留空串交给后端校验并给可读错误。
                            update(field.key, (field.type === 'int' || field.type === 'number') && raw !== '' ? Number(raw) : raw)
                          }}
                        />
                      }
                    >
                      <select
                        id={control.id}
                        class="field-input"
                        aria-describedby={control['aria-describedby']}
                        value={value() === undefined || value() === null ? '' : String(value())}
                        onChange={(event) => update(field.key, event.currentTarget.value)}
                      >
                        <For each={field.options}>{(option) => <option value={option}>{option}</option>}</For>
                      </select>
                    </Show>
                  )}
                </Field>
              )
            }}
          </For>
        </div>
      </Show>

      <Show when={message()}>
        <p class={{ 'kore-mon-config-msg': true, 'is-error': messageErr() }} role="status">
          {message()}
        </p>
      </Show>
    </Modal>
  )
}
