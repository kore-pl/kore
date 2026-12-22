// Redis 连接设置弹窗：按插件自描述的 config schema 渲染表单（docs/PLUGIN-CONFIG.md）。
// 契约：POST /api/v1/invoke/redis/redis.config.get → { schema, values, source }
//       POST /api/v1/invoke/redis/redis.config.set → { saved, applied, restart_required, warnings }
// 敏感字段（密码）由后端只回 "***"：留 "***" 或留空表示不修改，只在新明文时覆盖。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field, Loading, Modal } from '../../components'
import { errText, hintFor, invokeRedis } from './api'
import type { ConfigField, ConfigGetResult, ConfigSetResult } from './types'
import type { RedisController } from './useRedis'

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

/** 配置值来源的人话说明。 */
function sourceText(source: string): string {
  if (source === 'file') return '当前值来自插件配置文件；保存后立即生效。'
  if (source === 'env') return '当前值来自环境变量；保存后写入配置文件并立即生效。'
  return '当前值为默认值；保存后写入配置文件并立即生效。'
}

export default function ConnectionConfig(props: { c: RedisController }) {
  const [schema, setSchema] = createSignal<ConfigGetResult['schema'] | null>(null)
  const [source, setSource] = createSignal('default')
  const [draft, setDraft] = createSignal<Draft>({})
  const [loadError, setLoadError] = createSignal<unknown>(null)
  const [fieldErrors, setFieldErrors] = createSignal<Record<string, string>>({})
  const [saveError, setSaveError] = createSignal<unknown>(null)
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<ConfigSetResult | null>(null)
  let disposed = false

  function load(): void {
    setLoadError(null)
    invokeRedis<ConfigGetResult>('config.get', {}).then(
      (data) => {
        if (disposed) return
        setSchema(data.schema)
        setSource(data.source ?? 'default')
        const prefill = props.c.state.connPrefill
        const next: Draft = {}
        for (const field of data.schema?.fields ?? []) {
          next[field.key] = toDraft(field, data.values?.[field.key], prefill?.[field.key])
        }
        setDraft(next)
      },
      (err: unknown) => {
        if (!disposed) setLoadError(err)
      },
    )
  }

  onSettled(() => {
    load()
    return () => {
      disposed = true
    }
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
        errors[field.key] = `请填写「${field.label}」`
        continue
      }
      if (field.type === 'int' && raw !== null && raw !== '') {
        const number = Number(raw)
        if (!Number.isFinite(number)) {
          errors[field.key] = '请填写整数'
          continue
        }
        if (field.min !== undefined && number < field.min) {
          errors[field.key] = `不能小于 ${field.min}`
          continue
        }
        if (field.max !== undefined && number > field.max) {
          errors[field.key] = `不能大于 ${field.max}`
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
    invokeRedis<ConfigSetResult>('config.set', { values }).then(
      (data) => {
        setBusy(false)
        setResult(data)
        if (data.saved) {
          void props.c.configSaved()
          if (data.applied && !data.restart_required) props.c.closeConfig()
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
      open={props.c.state.connOpen}
      title={schema()?.title ?? 'Redis 连接'}
      size="md"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={() => {
        if (!busy()) props.c.closeConfig()
      }}
      footer={
        <>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.c.closeConfig()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" disabled={busy() || !schema()} onClick={save}>
            {busy() ? '保存中…' : '保存并连接'}
          </button>
        </>
      }
    >
      <Show when={loadError()}>
        <div class="redis-inline-error" role="alert">
          <strong>读取连接设置失败</strong>
          <p>{errText(loadError())}</p>
          <p class="redis-hint">怎么办：{hintFor(errText(loadError()))}</p>
          <button type="button" class="btn" onClick={load}>
            重新读取
          </button>
        </div>
      </Show>
      <Show when={!loadError() && !schema()}>
        <Loading label="正在读取连接设置" />
      </Show>
      <Show when={schema()}>
        {(form) => (
          <div class="redis-config-form">
            <p class="redis-config-source">{sourceText(source())}</p>
            <For each={form().fields}>
              {(field) => (
                <Field label={field.label} help={field.help} required={field.required} error={fieldErrors()[field.key]}>
                  {(control) => (
                    <div class="redis-config-control">
                      <Show
                        when={field.type !== 'bool'}
                        fallback={
                          <label class="field field-check redis-check-field">
                            <input
                              id={control.id}
                              aria-describedby={control['aria-describedby']}
                              aria-invalid={control['aria-invalid']}
                              type="checkbox"
                              checked={draft()[field.key] === true}
                              onChange={(event) => patch(field.key, event.currentTarget.checked)}
                            />
                            <span>启用</span>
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
                                  aria-describedby={control['aria-describedby']}
                                  aria-invalid={control['aria-invalid']}
                                  ref={(el) => {
                                    if (!field.sensitive) return
                                    if (props.c.state.connAutoFocus) queueMicrotask(() => el.focus())
                                  }}
                                  class="field-input"
                                  type={field.sensitive ? 'password' : field.type === 'int' ? 'number' : 'text'}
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
                                aria-describedby={control['aria-describedby']}
                                aria-invalid={control['aria-invalid']}
                                class="field-input redis-config-textarea"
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
                            aria-describedby={control['aria-describedby']}
                            aria-invalid={control['aria-invalid']}
                            class="field-input"
                            value={String(draft()[field.key] ?? '')}
                            onChange={(event) => patch(field.key, event.currentTarget.value)}
                          >
                            <For each={field.options ?? []}>{(option) => <option value={option}>{option}</option>}</For>
                          </select>
                        </Show>
                      </Show>
                      <Show when={props.c.state.connAutoKeys?.[field.key]}>
                        <span class="redis-auto-tag">已自动填入</span>
                      </Show>
                    </div>
                  )}
                </Field>
              )}
            </For>
            <Show when={saveError()}>
              <div class="redis-inline-error" role="alert">
                <strong>保存失败</strong>
                <p>{errText(saveError())}</p>
                <p class="redis-hint">怎么办：{hintFor(errText(saveError()))}</p>
              </div>
            </Show>
            <Show when={result()}>
              {(data) => (
                <p class={['redis-config-result', { 'is-warn': !data().applied || data().restart_required }]}>
                  {data().restart_required ? '已保存，但需要重启 kore 服务后才生效。' : '已保存并生效。'}
                  <Show when={(data().warnings ?? []).length > 0}> {(data().warnings ?? []).join('；')}</Show>
                </p>
              )}
            </Show>
          </div>
        )}
      </Show>
    </Modal>
  )
}
