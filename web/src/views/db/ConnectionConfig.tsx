// 连接设置弹窗：按插件自描述的 config schema 渲染表单（docs/PLUGIN-CONFIG.md）。
// 契约：POST /api/v1/invoke/<id>/<id>.config.get → { schema, values, source }
//       POST /api/v1/invoke/<id>/<id>.config.set → { saved, applied, restart_required, warnings }
// 敏感字段（密码）由后端只回 "***"：留 "***" 或留空表示不修改，只在新明文时覆盖。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { ErrorState, Field, Loading, Modal } from '../../components'
import { dbHint, errText, invokeDb, tt } from './api'
import { configSourceText } from './useDb'
import type { ConfigField, ConfigGetResult, ConfigSetResult, DbType } from './types'

export interface ConnectionConfigProps {
  type: DbType
  /** 自动检测得到的预填值（host / port / user…）。 */
  prefill: Record<string, string> | null
  /** 需要标「已自动填入」的字段。 */
  autoKeys: Record<string, boolean> | null
  onClose: () => void
  /** 保存成功（含需重启的情况）后由父组件重新读取连接。 */
  onSaved: () => void
}

type Draft = Record<string, string | boolean>

/** 字段当前值 → 表单草稿（string / int / select 统一存文本，bool 存布尔，list 存换行文本）。 */
function toDraft(field: ConfigField, value: unknown, prefill: string | undefined): string | boolean {
  if (prefill !== undefined && prefill !== null) return prefill
  if (field.type === 'bool') return value === true
  if (field.type === 'list') return Array.isArray(value) ? value.join('\n') : ''
  if (value === null || value === undefined) return ''
  return String(value)
}

/** 草稿 → 提交值；int 解析失败返回 NaN 由上层报错。 */
function fromDraft(field: ConfigField, draft: string | boolean): unknown {
  if (field.type === 'bool') return draft === true
  const text = String(draft ?? '')
  if (field.type === 'int') return text.trim() === '' ? null : Number(text)
  if (field.type === 'list') {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
  }
  return text
}

export default function ConnectionConfig(props: ConnectionConfigProps) {
  const [schema, setSchema] = createSignal<ConfigGetResult['schema'] | null>(null)
  const [source, setSource] = createSignal('default')
  const [draft, setDraft] = createSignal<Draft>({})
  const [loadError, setLoadError] = createSignal<unknown>(null)
  const [fieldErrors, setFieldErrors] = createSignal<Record<string, string>>({})
  const [saveError, setSaveError] = createSignal<unknown>(null)
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<ConfigSetResult | null>(null)

  function load(): void {
    invokeDb<ConfigGetResult>(props.type, 'config.get', {}).then(
      (data) => {
        setSchema(data.schema)
        setSource(data.source)
        const next: Draft = {}
        for (const field of data.schema?.fields ?? []) {
          next[field.key] = toDraft(field, data.values?.[field.key], props.prefill?.[field.key])
        }
        setDraft(next)
      },
      (err: unknown) => setLoadError(err),
    )
  }

  onSettled(() => {
    // 只在挂载后发起读取：不在组件体内同步写状态。
    load()
  })

  function patch(key: string, value: string | boolean): void {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  function save(): void {
    const form = schema()
    if (!form || busy()) return
    const errors: Record<string, string> = {}
    const values: Record<string, unknown> = {}
    for (const field of form.fields) {
      const raw = fromDraft(field, draft()[field.key] ?? '')
      if (field.required && (raw === '' || raw === null || (Array.isArray(raw) && raw.length === 0))) {
        errors[field.key] = tt('config.required', '请填写「{label}」', { label: field.label })
        continue
      }
      if (field.type === 'int' && raw !== null && raw !== '') {
        const number = Number(raw)
        if (!Number.isFinite(number)) {
          errors[field.key] = tt('config.intInvalid', '请填写整数')
          continue
        }
        if (field.min !== undefined && number < field.min) {
          errors[field.key] = tt('config.min', '不能小于 {min}', { min: field.min })
          continue
        }
        if (field.max !== undefined && number > field.max) {
          errors[field.key] = tt('config.max', '不能大于 {max}', { max: field.max })
          continue
        }
      }
      // 敏感字段的空值与 "***" 都表示「不修改」：不提交该键，后端保留原值。
      if (field.sensitive && (raw === '' || raw === '***')) continue
      values[field.key] = raw
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) return
    setBusy(true)
    setSaveError(null)
    invokeDb<ConfigSetResult>(props.type, 'config.set', { values }).then(
      (data) => {
        setBusy(false)
        setResult(data)
        if (data.saved) {
          props.onSaved()
          if (data.applied && !data.restart_required) props.onClose()
        }
      },
      (err: unknown) => {
        setBusy(false)
        setSaveError(err)
      },
    )
  }

  return (
    <Modal
      open
      title={schema()?.title ?? tt('config.title', '连接设置')}
      size="md"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.onClose()}>
            {tt('config.cancel', '取消')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy() || !schema()} onClick={save}>
            {busy() ? tt('config.saving', '保存中…') : tt('config.save', '保存并连接')}
          </button>
        </>
      }
    >
      <Show when={loadError()}>
        <ErrorState
          compact
          title={tt('config.loadFailed', '读取连接设置失败')}
          message={errText(loadError())}
          hint={dbHint(loadError(), props.type)}
          onRetry={() => {
            setLoadError(null)
            load()
          }}
        />
      </Show>
      <Show when={!loadError() && !schema()}>
        <Loading label={tt('config.loading', '正在读取连接设置')} />
      </Show>
      <Show when={schema()}>
        {(form) => (
          <div class="dbv-config">
            <p class="dbv-config-source">{configSourceText(source())}</p>
            <For each={form().fields}>
              {(field) => (
                <Field
                  label={field.label}
                  help={field.help}
                  required={field.required}
                  error={fieldErrors()[field.key]}
                >
                  {(control) => (
                    <div class="dbv-config-control">
                      <Show
                        when={field.type !== 'bool'}
                        fallback={
                          <label class="field field-check dbv-check">
                            <input
                              id={control.id}
                              type="checkbox"
                              checked={draft()[field.key] === true}
                              onChange={(event) => patch(field.key, event.currentTarget.checked)}
                            />
                            <span>{tt('config.enabled', '启用')}</span>
                          </label>
                        }
                      >
                        <Show
                          when={field.type === 'select'}
                          fallback={
                            <Show
                              when={field.type === 'list'}
                              fallback={
                                <input
                                  id={control.id}
                                  class="field-input"
                                  type={
                                    field.sensitive
                                      ? 'password'
                                      : field.type === 'int'
                                        ? 'number'
                                        : 'text'
                                  }
                                  min={field.min}
                                  max={field.max}
                                  autocomplete={field.sensitive ? 'new-password' : 'off'}
                                  placeholder={field.placeholder}
                                  value={String(draft()[field.key] ?? '')}
                                  onInput={(event) => patch(field.key, event.currentTarget.value)}
                                />
                              }
                            >
                              <textarea
                                id={control.id}
                                class="field-input dbv-textarea"
                                rows={3}
                                placeholder={field.placeholder}
                                value={String(draft()[field.key] ?? '')}
                                onInput={(event) => patch(field.key, event.currentTarget.value)}
                              />
                            </Show>
                          }
                        >
                          <select
                            id={control.id}
                            class="field-input"
                            value={String(draft()[field.key] ?? '')}
                            onChange={(event) => patch(field.key, event.currentTarget.value)}
                          >
                            <For each={field.options ?? []}>
                              {(option) => <option value={option}>{option}</option>}
                            </For>
                          </select>
                        </Show>
                      </Show>
                      <Show when={props.autoKeys?.[field.key]}>
                        <span class="dbv-auto-tag">{tt('config.autoFilled', '已自动填入')}</span>
                      </Show>
                    </div>
                  )}
                </Field>
              )}
            </For>
            <Show when={saveError()}>
              <ErrorState
                compact
                title={tt('config.saveFailed', '保存失败')}
                message={errText(saveError())}
                hint={dbHint(saveError(), props.type)}
              />
            </Show>
            <Show when={result()}>
              {(data) => (
                <p class={['dbv-config-result', { 'is-warn': !data().applied || data().restart_required }]}>
                  {data().restart_required
                    ? tt('config.restartRequired', '已保存，但需要重启 kore 服务后才生效。')
                    : tt('config.savedApplied', '已保存并生效。')}
                  <Show when={(data().warnings ?? []).length > 0}>
                    {' '}
                    {(data().warnings ?? []).join('；')}
                  </Show>
                </p>
              )}
            </Show>
          </div>
        )}
      </Show>
    </Modal>
  )
}
