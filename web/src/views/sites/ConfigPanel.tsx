// 连接配置面板：site.config.get 的动态表单 + site.config.set 保存。
// schema / values / source 全部来自插件；字段类型只认后端声明的 string / int / bool / select。
import { For, Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { Field, Loading } from '../../components'
import { site } from './api'
import { tt } from './copy'
import { ActionNote, InlineError, Panel, createActionStatus } from './shared'
import type { ConfigGetResult, ConfigSetResult } from './types'

export interface ConfigPanelProps {
  /** 保存后让父视图重新探测 nginx 状态。 */
  onSaved: () => void
}

/** nginx 连接配置。 */
export default function ConfigPanel(props: ConfigPanelProps) {
  const [data, setData] = createSignal<ConfigGetResult | null>(null)
  const [values, setValues] = createSignal<Record<string, unknown>>({})
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)
  const status = createActionStatus()
  // 卸载后到达的响应一律丢弃（invoke 不支持 AbortSignal，用标志让结果失效）。
  let disposed = false

  const sourceText = () => {
    const source = data()?.source ?? ''
    return ({ file: '配置文件', env: '环境变量', default: '默认值' } as Record<string, string>)[source] ?? source
  }

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const result = await site<ConfigGetResult>('config.get')
      if (disposed) return
      setData(result)
      setValues({ ...(result.values ?? {}) })
    } catch (err) {
      if (!disposed) setError(toApiError(err))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  function currentValue(fieldKey: string, fallback: unknown): unknown {
    const value = values()[fieldKey]
    return value === undefined || value === null ? fallback : value
  }

  function patch(fieldKey: string, value: unknown) {
    setValues((prev) => ({ ...prev, [fieldKey]: value }))
  }

  async function save() {
    const schema = data()?.schema
    if (!schema) return
    const out: Record<string, unknown> = {}
    for (const field of schema.fields) {
      const value = values()[field.key]
      if (field.type === 'bool') out[field.key] = !!value
      else if (field.type === 'int') {
        const n = Number.parseInt(String(value ?? ''), 10)
        out[field.key] = Number.isNaN(n) ? 0 : n
      } else out[field.key] = String(value ?? '').trim()
    }
    const result = await status.run('保存连接配置', () => site<ConfigSetResult>('config.set', { values: out }), (r) => {
      const warn = Array.isArray(r.warnings) && r.warnings.length ? `；提示：${r.warnings.join('；')}` : ''
      return `已保存并生效（applied=${String(r.applied)}，需要重启=${String(r.restart_required)}）${warn}`
    })
    if (result) props.onSaved()
  }

  return (
    <Panel
      title={tt('config.title', '连接配置')}
      meta={
        <Show when={sourceText()}>
          <span>{tt('config.source', '当前来源：{source}', { source: sourceText() })}</span>
        </Show>
      }
      actions={
        <button type="button" class="btn btn-ghost is-sm" disabled={loading()} onClick={() => void load()}>
          {tt('config.reload', '重新读取')}
        </button>
      }
      class="sites-config"
    >
      <Show when={!loading()} fallback={<Loading inline label={tt('config.loading', '正在读取连接配置')} />}>
        <InlineError
          error={error()}
          title={tt('config.errorTitle', '连接配置读取失败')}
          hint={tt(
            'config.errorHint',
            '插件未启用或版本过旧时会出现：先到「软件商店 → 插件管理」确认站点插件已启用，再重试。',
          )}
          onRetry={() => void load()}
        />
        <Show when={data()}>
          {(result) => (
            <form
              class="sites-form"
              onSubmit={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              <p class="field-hint">
                {tt(
                  'config.intro',
                  '决定插件去哪里读写 nginx 片段、以及用哪套命令校验 / reload。保存后立即生效；不确定就用默认值。',
                )}
              </p>
              <div class="sites-form-grid">
                <For each={result().schema.fields}>
                  {(field) => (
                    <Field
                      label={`${field.label}${field.required ? '' : tt('config.optional', '（可选）')}`}
                      help={field.help}
                      required={field.required}
                    >
                      {(control) => (
                        <Show
                          when={field.type === 'select' && Array.isArray(field.options)}
                          fallback={
                            <Show
                              when={field.type === 'bool'}
                              fallback={
                                <input
                                  {...control}
                                  class="field-input"
                                  type={field.type === 'int' ? 'number' : 'text'}
                                  placeholder={field.placeholder}
                                  autocomplete="off"
                                  value={String(currentValue(field.key, field.default) ?? '')}
                                  onInput={(event) => patch(field.key, event.currentTarget.value)}
                                />
                              }
                            >
                              <label class="field-check">
                                <input
                                  {...control}
                                  class="files-checkbox"
                                  type="checkbox"
                                  checked={!!currentValue(field.key, field.default)}
                                  onChange={(event) => patch(field.key, event.currentTarget.checked)}
                                />
                                <span>{tt('config.boolOn', '启用')}</span>
                              </label>
                            </Show>
                          }
                        >
                          <select
                            {...control}
                            class="field-input"
                            value={String(currentValue(field.key, field.default) ?? '')}
                            onChange={(event) => patch(field.key, event.currentTarget.value)}
                          >
                            <For each={field.options ?? []}>
                              {(option) => <option value={option}>{option}</option>}
                            </For>
                          </select>
                        </Show>
                      )}
                    </Field>
                  )}
                </For>
              </div>
              <div class="sites-ops">
                <button type="submit" class="btn btn-primary" disabled={status.busy()}>
                  {tt('config.save', '保存连接配置')}
                </button>
              </div>
              <ActionNote status={status} />
            </form>
          )}
        </Show>
      </Show>
    </Panel>
  )
}
