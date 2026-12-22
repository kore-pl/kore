// 备份设置抽屉（旧 web/backups.js 的「⚙ 设置」→ 通用配置面板）。
// 契约（kore-plugin-backup/internal/plugincfg + config.go）：
//   backup.config.get {} → { schema:{ title, fields:[{ key,label,type,item?,default,
//     required,help?,options?,min?,max?,placeholder?,sensitive? }] }, values, source }
//   backup.config.set { values } → { saved, applied, restart_required, warnings[] }
// 敏感字段在 get 里是占位「***」；未改动的敏感字段原样回传占位，表示不修改。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Drawer, ErrorState, Loading } from '../../components'
import { invokeBackup, CONFIG_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import { Note } from './shared'
import { errorText } from './helpers'
import { tt } from './copy'
import type { ConfigField, ConfigGetResult, ConfigSetResult } from './types'

/** 敏感字段占位（后端口径，不要自行发明别的值）。 */
const SENSITIVE_PLACEHOLDER = '***'

/** 配置来源 → 人话。 */
function sourceText(source?: string): string {
  if (source === 'file') return '来自插件配置文件'
  if (source === 'env') return '来自环境变量'
  return '使用默认值'
}

export interface ConfigDrawerProps {
  data: BackupData
  onClose: () => void
}

/** 备份设置：按 schema 渲染表单，保存后回到列表 / 预设 / 探测重新读取。 */
export default function ConfigDrawer(props: ConfigDrawerProps) {
  let disposed = false
  const abort = new AbortController()

  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<unknown>(null)
  const [config, setConfig] = createSignal<ConfigGetResult | null>(null)
  const [draft, setDraft] = createSignal<Record<string, unknown>>({})
  const [touchedSensitive, setTouchedSensitive] = createSignal<Record<string, boolean>>({})
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal<{ text: string; tone: 'info' | 'ok' | 'fail' }>({
    text: '',
    tone: 'info',
  })
  const [saveResult, setSaveResult] = createSignal<ConfigSetResult | null>(null)

  const fields = () => config()?.schema.fields ?? []

  function setField(key: string, value: unknown): void {
    setDraft((prev) => ({ ...prev, [key]: value }))
  }

  function stringValue(key: string): string {
    const value = draft()[key]
    if (value === null || value === undefined) return ''
    return typeof value === 'string' ? value : String(value)
  }

  function listValue(key: string): string {
    const value = draft()[key]
    if (Array.isArray(value)) return value.map((item) => String(item)).join('\n')
    return stringValue(key)
  }

  async function load(): Promise<void> {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await invokeBackup<ConfigGetResult>('config.get', {}, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (disposed) return
      setConfig(data)
      setDraft({ ...(data.values ?? {}) })
    } catch (err) {
      if (!disposed) setLoadError(err)
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  /** 把所有字段恢复成 schema 声明的默认值（保存后才生效）。 */
  function resetDefaults(): void {
    const next: Record<string, unknown> = {}
    for (const field of fields()) {
      next[field.key] = field.default
    }
    setDraft(next)
    setTouchedSensitive({})
    setMessage({ text: '已恢复为默认值；点「保存设置」后生效。', tone: 'info' })
  }

  async function save(): Promise<void> {
    if (busy()) return
    const schema = fields()
    const values: Record<string, unknown> = {}
    for (const field of schema) {
      const raw = draft()[field.key]
      if (field.sensitive && !touchedSensitive()[field.key]) {
        // 没动过的敏感字段：回传占位，后端据此保留原值。
        values[field.key] = SENSITIVE_PLACEHOLDER
        continue
      }
      if (field.type === 'int') {
        const parsed = Number.parseInt(String(raw ?? ''), 10)
        values[field.key] = Number.isNaN(parsed) ? 0 : parsed
      } else if (field.type === 'bool') {
        values[field.key] = raw === true
      } else if (field.type === 'list') {
        values[field.key] = Array.isArray(raw)
          ? raw
          : String(raw ?? '')
              .split('\n')
              .map((item) => item.trim())
              .filter(Boolean)
      } else {
        values[field.key] = raw ?? ''
      }
    }
    setBusy(true)
    setMessage({ text: '正在保存备份设置…', tone: 'info' })
    setSaveResult(null)
    try {
      const result = await invokeBackup<ConfigSetResult>('config.set', { values }, {
        timeoutMs: CONFIG_TIMEOUT_MS,
        signal: abort.signal,
      })
      if (disposed) return
      setSaveResult(result)
      setMessage({
        text: result.restart_required
          ? '已保存。部分设置需要重启备份插件后生效。'
          : '已保存并生效；列表 / 预设 / 探测会按新设置重新读取。',
        tone: 'ok',
      })
      props.data.setStatus('备份设置已保存', 'ok')
      // 备份目录 / 白名单可能变了：重新读取列表、预设与探测结果。
      void props.data.loadList(true)
      void props.data.loadPresets()
      void props.data.loadDetect(true)
      void props.data.loadEntities(true)
    } catch (err) {
      if (disposed) return
      setMessage({ text: `保存失败：${errorText(err)}`, tone: 'fail' })
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      abort.abort()
    }
  })

  return (
    <Drawer
      open
      title="备份设置"
      size="lg"
      closeOnMask={!busy()}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.close', '关闭')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={busy() || loading() || !!loadError()}
            onClick={() => resetDefaults()}
          >
            恢复默认
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={busy() || loading() || !!loadError()}
            onClick={() => void save()}
          >
            {busy() ? '正在保存…' : '保存设置'}
          </button>
        </>
      }
    >
      <Show when={loading()}>
        <Loading label="正在读取备份设置" />
      </Show>

      <Show when={loadError()}>
        <ErrorState
          title="备份设置没读出来"
          message={errorText(loadError())}
          hint="请确认备份插件正在运行，然后重试；一直失败可检查插件是否已启用。"
          onRetry={() => void load()}
        />
      </Show>

      <Show when={config()}>
        {(value) => (
          <div class="bkv-config">
            <p class="bkv-muted">
              {value().schema.title || '备份设置'} · {sourceText(value().source)}
            </p>

            <For each={fields()}>
              {(field) => (
                <ConfigFieldRow
                  field={field}
                  value={draft()[field.key]}
                  stringValue={stringValue(field.key)}
                  listValue={listValue(field.key)}
                  sensitiveTouched={!!touchedSensitive()[field.key]}
                  onValue={(next) => setField(field.key, next)}
                  onSensitiveTouched={() =>
                    setTouchedSensitive((prev) => ({ ...prev, [field.key]: true }))
                  }
                />
              )}
            </For>

            <Show when={message().text}>
              <Note tone={message().tone}>{message().text}</Note>
            </Show>

            <Show when={saveResult()?.warnings?.length}>
              <Note tone="info">警告：{(saveResult()?.warnings ?? []).join('、')}</Note>
            </Show>

            <p class="field-hint">
              备份目录与允许的根路径保存后立即用于下一次备份；数据库连接信息只在勾选数据库维度时使用。
              敏感字段留空表示不修改。
            </p>
          </div>
        )}
      </Show>
    </Drawer>
  )
}

/** 单个配置字段：按 type 渲染正确的控件，并保留 label / help / 范围。 */
function ConfigFieldRow(props: {
  field: ConfigField
  value: unknown
  stringValue: string
  listValue: string
  sensitiveTouched: boolean
  onValue: (value: unknown) => void
  onSensitiveTouched: () => void
}) {
  const field = () => props.field
  const isSensitive = () => !!field().sensitive
  const controlId = () => `bkv-config-${field().key}`
  const helpId = () => `${controlId()}-help`

  return (
    <div class="bkv-config-row">
      <label class="field-label" for={controlId()}>
        {field().label || field().key}
        <Show when={field().required}>
          <span aria-hidden="true"> *</span>
        </Show>
      </label>

      <Show when={field().type === 'bool'}>
        <input
          id={controlId()}
          type="checkbox"
          checked={props.value === true}
          aria-describedby={field().help ? helpId() : undefined}
          onChange={(event) => props.onValue(event.currentTarget.checked)}
        />
      </Show>

      <Show when={field().type === 'select'}>
        <select
          id={controlId()}
          class="field-input"
          value={props.stringValue}
          aria-describedby={field().help ? helpId() : undefined}
          onChange={(event) => props.onValue(event.currentTarget.value)}
        >
          <For each={field().options ?? []}>{(option) => <option value={option}>{option}</option>}</For>
        </select>
      </Show>

      <Show when={field().type === 'list'}>
        <textarea
          id={controlId()}
          class="field-input bkv-textarea"
          rows={3}
          placeholder={field().placeholder}
          value={props.listValue}
          aria-describedby={field().help ? helpId() : undefined}
          onInput={(event) =>
            props.onValue(
              event.currentTarget.value
                .split('\n')
                .map((item) => item.trim())
                .filter(Boolean),
            )
          }
        />
      </Show>

      <Show when={field().type === 'int'}>
        <input
          id={controlId()}
          class="field-input"
          type="number"
          min={field().min}
          max={field().max}
          placeholder={field().placeholder}
          value={props.stringValue}
          aria-describedby={field().help ? helpId() : undefined}
          onInput={(event) => props.onValue(event.currentTarget.value)}
        />
      </Show>

      <Show
        when={
          field().type !== 'bool' &&
          field().type !== 'select' &&
          field().type !== 'list' &&
          field().type !== 'int'
        }
      >
        <input
          id={controlId()}
          class="field-input"
          type={isSensitive() ? 'password' : 'text'}
          autocomplete="off"
          spellcheck={false}
          placeholder={isSensitive() ? '已设置；留空表示不修改' : field().placeholder}
          value={isSensitive() && !props.sensitiveTouched ? '' : props.stringValue}
          aria-describedby={field().help ? helpId() : undefined}
          onInput={(event) => {
            if (isSensitive()) props.onSensitiveTouched()
            props.onValue(event.currentTarget.value)
          }}
        />
      </Show>

      <Show when={field().help}>
        <p class="field-help" id={helpId()}>
          {field().help}
        </p>
      </Show>
    </div>
  )
}
