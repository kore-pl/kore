// 插件设置弹窗：按 ssl.config.get 返回的 schema 渲染表单，保存走 ssl.config.set。
// 主壳 SolidJS 版尚无通用配置面板，所以在本视图内实现（旧版由 KoreShell.openConfig 提供）。
// 敏感字段在 config.get 里已掩码为 ***：保持不动表示不修改，清空则清除。
import { For, Show, createEffect, createSignal } from 'solid-js'
import { Modal } from '../../components'
import type { PluginConfigField } from './types'
import type { SslController } from './useSsl'

/** 配置值的本地草稿：key → 原始值（int 在保存时转数字）。 */
type Draft = Record<string, unknown>

function draftValue(field: PluginConfigField, draft: Draft): string {
  const value = draft[field.key]
  if (value === null || value === undefined) return ''
  return String(value)
}

function draftBool(field: PluginConfigField, draft: Draft): boolean {
  return draft[field.key] === true
}

export default function ConfigModal(props: { c: SslController; open: boolean; onClose: () => void }) {
  const [draft, setDraft] = createSignal<Draft>({})

  // 每次 config.get 返回新值时重建草稿（打开弹窗前父组件已发起 loadConfig）。
  createEffect(
    () => props.c.config(),
    (config) => {
      if (!config) return
      const next: Draft = {}
      for (const field of config.schema.fields) {
        next[field.key] = config.values[field.key] ?? field.default
      }
      setDraft(next)
    },
  )

  const schema = () => props.c.config()?.schema

  function patch(key: string, value: unknown): void {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  function collect(): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    for (const field of schema()?.fields ?? []) {
      const value = draft()[field.key]
      if (field.type === 'int') {
        const parsed = Number(value)
        out[field.key] = Number.isFinite(parsed) ? parsed : 0
      } else if (field.type === 'bool') {
        out[field.key] = value === true
      } else {
        out[field.key] = value === null || value === undefined ? '' : String(value)
      }
    }
    return out
  }

  async function save(): Promise<void> {
    const ok = await props.c.saveConfig(collect())
    if (ok) props.onClose()
  }

  return (
    <Modal
      open={props.open}
      title={schema()?.title ?? 'SSL 与 ACME 设置'}
      size="lg"
      onClose={props.onClose}
      footer={
        <>
          <button type="button" class="btn" onClick={props.onClose}>
            取消
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!schema() || props.c.isBusy('config:save')}
            onClick={() => void save()}
          >
            {props.c.isBusy('config:save') ? '保存中…' : '保存配置'}
          </button>
        </>
      }
    >
      <Show
        when={schema()}
        fallback={
          <Show
            when={props.c.configError()}
            fallback={<p class="sslv-muted">正在读取插件配置…</p>}
          >
            {(text) => <p class="sslv-form-error">{text()}</p>}
          </Show>
        }
      >
        {(form) => (
          <form
            class="sslv-form sslv-config-form"
            onSubmit={(event) => {
              event.preventDefault()
              void save()
            }}
          >
            <Show when={props.c.config()?.source}>
              <p class="sslv-footnote sslv-span2">配置来源：{props.c.config()?.source}</p>
            </Show>
            <For each={form().fields}>
              {(field) => (
                <div class={field.type === 'bool' ? 'sslv-check sslv-span2' : 'sslv-field sslv-span2'}>
                  <Show
                    when={field.type !== 'bool'}
                    fallback={
                      <>
                        <input
                          id={`sslv-cfg-${field.key}`}
                          type="checkbox"
                          checked={draftBool(field, draft())}
                          onChange={(event) => patch(field.key, event.currentTarget.checked)}
                        />
                        <label for={`sslv-cfg-${field.key}`}>
                          <span class="sslv-label">{field.label}</span>
                          <span class="sslv-help">{field.help}</span>
                        </label>
                      </>
                    }
                  >
                    <label class="sslv-label" for={`sslv-cfg-${field.key}`}>
                      {field.label}
                      <Show when={field.required}>
                        <span class="sslv-required"> *</span>
                      </Show>
                    </label>
                    <Show
                      when={field.type === 'select'}
                      fallback={
                        <input
                          id={`sslv-cfg-${field.key}`}
                          class="field-input"
                          type={field.type === 'int' ? 'number' : field.sensitive ? 'password' : 'text'}
                          min={field.min}
                          max={field.max}
                          placeholder={field.placeholder}
                          autocomplete={field.sensitive ? 'new-password' : 'off'}
                          value={draftValue(field, draft())}
                          onInput={(event) => patch(field.key, event.currentTarget.value)}
                        />
                      }
                    >
                      <select
                        id={`sslv-cfg-${field.key}`}
                        class="field-input"
                        value={draftValue(field, draft())}
                        onChange={(event) => patch(field.key, event.currentTarget.value)}
                      >
                        <For each={field.options ?? []}>{(option) => <option value={option}>{option}</option>}</For>
                      </select>
                    </Show>
                    <span class="sslv-help">{field.help}</span>
                  </Show>
                </div>
              )}
            </For>
            <Show when={props.c.configSaved()}>
              {(saved) => (
                <div class="sslv-span2">
                  <p class="sslv-inline-note is-ok">
                    已保存{saved().restart_required ? '；证书目录变更需重启 kored 生效' : ''}
                  </p>
                  <For each={saved().warnings}>{(warning) => <p class="sslv-footnote">{warning}</p>}</For>
                </div>
              )}
            </Show>
            <Show when={props.c.configError()}>
              <p class="sslv-form-error sslv-span2">{props.c.configError()}</p>
            </Show>
          </form>
        )}
      </Show>
    </Modal>
  )
}
