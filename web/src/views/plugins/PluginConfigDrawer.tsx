// 插件设置抽屉：按 docs/PLUGIN-CONFIG.md 的 schema 渲染表单。
// 契约：POST /api/v1/invoke/<id>/<id>.config.get → { schema, values, source }
//       POST /api/v1/invoke/<id>/<id>.config.set → { saved, applied, restart_required, warnings }
// 字段类型 string / int / bool / select / list；敏感字段不回显（"***" = 不修改）；
// 高级项默认折叠；字段 ≥6 个给搜索；关闭前有未保存改动会拦一次。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, Drawer, EmptyState, ErrorState, Field, Loading } from '../../components'
import type { FieldControl } from '../../components'
import type { JSX } from '@solidjs/web'
import { toApiError } from '../../api/client'
import type {
  ConfigField,
  ConfigValue,
  ErrorLike,
  PluginStatus,
} from './types'
import { formatValue, getPluginConfig, setPluginConfig, toErrorLike } from './data'

/** 归一化配置值：只接受契约里的标量与标量数组。 */
function asConfigValue(value: unknown): ConfigValue {
  if (Array.isArray(value)) {
    return value.filter(
      (item): item is string | number | boolean =>
        typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean',
    )
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return null
}


/** 插件未实现 config.get 的错误（契约缺失 → 友好空态，不算故障）。 */
function isNoContract(err: ErrorLike | null): boolean {
  if (!err) return false
  if (err.code === 'E_NOTFOUND') return true
  return /未知方法|unknown method|not implemented|方法不存在|暂无此能力/i.test(err.message)
}

/** 两个配置值是否相等（数组逐个比较）。 */
function sameValue(left: ConfigValue | undefined, right: ConfigValue | undefined): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false
    return left.every((item, index) => item === right[index])
  }
  return left === right
}

/** 列表字段的编辑器：同类型标量行 + 添加 / 删除。 */
function ConfigListControl(props: {
  field: ConfigField
  value: ConfigValue
  onChange: (value: ConfigValue) => void
}) {
  const itemType = () => props.field.item ?? 'string'
  const items = (): Array<string | number | boolean> =>
    Array.isArray(props.value) ? [...props.value] : []

  function replace(index: number, raw: string | number | boolean): void {
    const next = items()
    next[index] = raw
    props.onChange(next)
  }

  function parse(raw: string): string | number | boolean {
    if (itemType() === 'int') {
      const n = Number(raw)
      return Number.isFinite(n) ? Math.trunc(n) : Number.NaN
    }
    if (itemType() === 'bool') return raw === 'true'
    return raw
  }

  return (
    <div class="plugins-list">
      <For each={items()} keyed={false}>
        {(item, index) => (
          <div class="plugins-list-row">
            <Show
              when={itemType() === 'select'}
              fallback={
                <Show
                  when={itemType() === 'bool'}
                  fallback={
                    <input
                      class="field-input"
                      type={itemType() === 'int' ? 'number' : 'text'}
                      value={String(item())}
                      onInput={(event) => replace(index, parse(event.currentTarget.value))}
                    />
                  }
                >
                  <input
                    type="checkbox"
                    class="plugins-check"
                    checked={item() === true}
                    onChange={(event) => replace(index, event.currentTarget.checked)}
                  />
                </Show>
              }
            >
              <select
                class="field-input"
                value={String(item())}
                onChange={(event) => replace(index, event.currentTarget.value)}
              >
                <For each={props.field.options ?? []}>
                  {(option) => <option value={option}>{option}</option>}
                </For>
              </select>
            </Show>
            <button
              type="button"
              class="btn btn-ghost"
              aria-label={`删除「${props.field.label}」第 ${index + 1} 项`}
              onClick={() => props.onChange(items().filter((_, i) => i !== index))}
            >
              删除
            </button>
          </div>
        )}
      </For>
      <button
        type="button"
        class="btn btn-ghost plugins-list-add"
        onClick={() =>
          props.onChange([
            ...items(),
            itemType() === 'bool' ? false : itemType() === 'int' ? 0 : '',
          ])
        }
      >
        ＋ 添加一项
      </button>
    </div>
  )
}

/** 单个字段：label + 控件 + 一行帮助 + 默认值提示。 */
function ConfigFieldControl(props: {
  field: ConfigField
  value: ConfigValue | undefined
  onChange: (value: ConfigValue) => void
}) {
  const field = () => props.field
  // 掩码快照在第一次输入时取：已保存的敏感值开始编辑后，清空输入仍表示「不修改」，
  // 而不是把密钥清空。之后不再跟随 props.value（它已经被用户输入替换）。
  let maskedOnce: boolean | undefined
  const masked = () => props.value === '***'
  function wasMasked(): boolean {
    if (maskedOnce === undefined) maskedOnce = props.value === '***'
    return maskedOnce
  }
  const changed = () => !field().sensitive && !sameValue(props.value, field().default)
  const id = () => `plugins-cfg-${field().key}`

  /** 按类型渲染控件；Field 负责 label / help / aria 关联。 */
  function renderControl(a11y: FieldControl): JSX.Element {
    if (field().type === 'bool') {
      return (
        <input
          type="checkbox"
          class="plugins-check"
          id={a11y.id}
          aria-describedby={a11y['aria-describedby']}
          checked={props.value === true}
          onChange={(event) => props.onChange(event.currentTarget.checked)}
        />
      )
    }
    if (field().type === 'select') {
      return (
        <select
          class="field-input"
          id={a11y.id}
          aria-describedby={a11y['aria-describedby']}
          value={String(props.value ?? '')}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        >
          <For each={field().options ?? []}>{(option) => <option value={option}>{option}</option>}</For>
        </select>
      )
    }
    if (field().type === 'list') {
      return (
        <div id={a11y.id} aria-describedby={a11y['aria-describedby']}>
          <ConfigListControl
            field={field()}
            value={props.value ?? null}
            onChange={(value) => props.onChange(value)}
          />
        </div>
      )
    }
    return (
      <input
        class="field-input"
        id={a11y.id}
        aria-describedby={a11y['aria-describedby']}
        type={field().sensitive ? 'password' : field().type === 'int' ? 'number' : 'text'}
        min={field().type === 'int' ? field().min : undefined}
        max={field().type === 'int' ? field().max : undefined}
        placeholder={masked() ? '已保存（不回显）；留空表示不修改' : field().placeholder}
        value={masked() ? '' : String(props.value ?? '')}
        autocomplete="off"
        spellcheck={false}
        onInput={(event) => {
          const text = event.currentTarget.value
          if (field().type === 'int') {
            const n = Number(text)
            props.onChange(text.trim() === '' || !Number.isFinite(n) ? Number.NaN : Math.trunc(n))
            return
          }
          if (wasMasked() && text === '') {
            props.onChange('***')
            return
          }
          props.onChange(text)
        }}
      />
    )
  }

  return (
    <Field label={field().label || field().key} help={field().help} required={field().required} id={id()}>
      {(a11y) => (
        <>
          {renderControl(a11y)}
          <Show when={field().default !== undefined}>
            <p class={['plugins-default', { 'is-changed': changed() }]}>
              默认：{formatValue(field().default)}
              {changed() ? '（当前已改，保存后生效）' : '（当前使用默认值）'}
            </p>
          </Show>
        </>
      )}
    </Field>
  )
}

/** 抽屉内容：只有打开时才创建，关闭即整体销毁（请求 / 定时器随 owner 清理）。 */
function ConfigBody(props: {
  plugin: PluginStatus
  onClose: () => void
  onSaved: () => void
}) {
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ErrorLike | null>(null)
  const [fields, setFields] = createSignal<ConfigField[]>([])
  const [title, setTitle] = createSignal('')
  const [source, setSource] = createSignal('')
  const [draft, setDraft] = createSignal<Record<string, ConfigValue>>({})
  const [saving, setSaving] = createSignal(false)
  const [saveStatus, setSaveStatus] = createSignal<{ tone: 'ok' | 'warn' | 'fail'; text: string } | null>(
    null,
  )
  const [discardOpen, setDiscardOpen] = createSignal(false)
  const [search, setSearch] = createSignal('')
  // 初值与空 draft 一致：加载完成前关闭抽屉不会被误判成「有未保存改动」。
  let baseline = JSON.stringify({})
  let disposed = false

  const name = () => props.plugin.name || props.plugin.id

  const matchedFields = createMemo(() => {
    const q = search().trim().toLowerCase()
    if (!q) return fields()
    return fields().filter((field) =>
      `${field.label || ''} ${field.help || ''} ${field.key}`.toLowerCase().includes(q),
    )
  })
  const normalFields = createMemo(() => matchedFields().filter((field) => field.advanced !== true))
  const advancedFields = createMemo(() => matchedFields().filter((field) => field.advanced === true))
  const dirty = () => JSON.stringify(draft()) !== baseline

  async function load(): Promise<void> {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await getPluginConfig(props.plugin.id)
      if (disposed) return
      const nextFields = Array.isArray(data.schema?.fields) ? data.schema.fields : []
      const initial: Record<string, ConfigValue> = {}
      for (const field of nextFields) {
        const raw = data.values?.[field.key]
        initial[field.key] = asConfigValue(raw === undefined ? field.default : raw)
      }
      setFields(nextFields)
      setTitle(data.schema?.title ?? '')
      setSource(data.source ?? '')
      setDraft(initial)
      baseline = JSON.stringify(initial)
    } catch (err) {
      if (!disposed) setLoadError(toErrorLike(err))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  function fieldValue(key: string): ConfigValue | undefined {
    return draft()[key]
  }

  function setFieldValue(key: string, value: ConfigValue): void {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  /** 提交前校验：必填 / 整数范围（与后端同一口径，就地提示不等后端报错）。 */
  function validate(): string {
    for (const field of fields()) {
      const value = draft()[field.key]
      const label = field.label || field.key
      if (field.required) {
        const empty =
          value === '' ||
          value === null ||
          value === undefined ||
          (Array.isArray(value) && value.length === 0)
        if (empty) return `请填写「${label}」`
      }
      if (field.type === 'int') {
        const n = Number(value)
        if (!Number.isFinite(n)) return `「${label}」需要填写整数`
        if (field.min != null && n < field.min) return `「${label}」不能小于 ${field.min}`
        if (field.max != null && n > field.max) return `「${label}」不能大于 ${field.max}`
      }
    }
    return ''
  }

  async function save(): Promise<void> {
    if (saving()) return
    const problem = validate()
    if (problem) {
      setSaveStatus({ tone: 'fail', text: problem })
      return
    }
    let before: Record<string, ConfigValue> = {}
    try {
      before = JSON.parse(baseline) as Record<string, ConfigValue>
    } catch {
      before = {}
    }
    const after = draft()
    const changed = Object.keys(after).filter(
      (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
    ).length

    setSaving(true)
    setSaveStatus(null)
    try {
      const result = await setPluginConfig(props.plugin.id, after)
      if (disposed) return
      const warnings = result.warnings?.length ? `（${result.warnings.join('；')}）` : ''
      const scope = changed ? `，本次修改 ${changed} 项` : '（内容未变）'
      baseline = JSON.stringify(after)
      if (result.restart_required) {
        setSaveStatus({
          tone: 'warn',
          text: `已保存${scope}，需重启 kored 生效${warnings}`,
        })
      } else {
        setSaveStatus({ tone: 'ok', text: `已保存${scope}，立即生效${warnings}` })
        props.onSaved()
      }
    } catch (err) {
      if (!disposed) {
        setSaveStatus({ tone: 'fail', text: `保存失败：${toApiError(err).message}` })
      }
    } finally {
      if (!disposed) setSaving(false)
    }
  }

  function resetDefaults(): void {
    const next: Record<string, ConfigValue> = { ...draft() }
    for (const field of fields()) next[field.key] = asConfigValue(field.default)
    setDraft(next)
    setSaveStatus({ tone: 'warn', text: '已回填为默认值（尚未保存）；确认无误后点「保存」才会生效' })
  }

  /** 关闭：有未保存改动先确认，不静默丢改动。 */
  function requestClose(): void {
    if (saving()) return
    // 未保存确认框开着时，Esc / 遮罩先交给它，不再叠一层。
    if (discardOpen()) return
    if (dirty()) {
      setDiscardOpen(true)
      return
    }
    props.onClose()
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  return (
    <>
      <Drawer
        open={true}
        title={`设置 · ${name()}`}
        size="lg"
        onClose={requestClose}
        footer={
          <Show when={!loading() && !loadError() && fields().length > 0}>
            <button
              type="button"
              class="btn btn-ghost"
              disabled={saving()}
              onClick={resetDefaults}
            >
              恢复默认值
            </button>
            <button type="button" class="btn" disabled={saving()} onClick={requestClose}>
              关闭
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={saving()}
              onClick={() => void save()}
            >
              {saving() ? '保存中…' : '保存'}
            </button>
          </Show>
        }
      >
        <Show
          when={!loading()}
          fallback={<Loading inline label={`正在读取 ${name()} 的配置`} />}
        >
          <Show when={loadError()}>
            {(err) => (
              <Show
                when={!isNoContract(err())}
                fallback={
                  <EmptyState
                    title="该插件暂无可配置项"
                    description="这是新版配置能力，插件作者尚未接入设置项；如需调整，可到软件商店查看该插件是否有新版本。"
                    actionText="关闭"
                    onAction={props.onClose}
                  />
                }
              >
                <ErrorState
                  title="设置暂时读不出来"
                  message={err().message}
                  hint="可能是插件还没启动好，或网络临时中断；请点「重试」再试一次。"
                  code={err().code || undefined}
                  detail={
                    err().detail === undefined
                      ? undefined
                      : typeof err().detail === 'string'
                        ? String(err().detail)
                        : JSON.stringify(err().detail)
                  }
                  onRetry={() => void load()}
                />
              </Show>
            )}
          </Show>

          <Show when={!loadError() && fields().length === 0}>
            <EmptyState
              title="该插件暂无可配置项"
              description="插件没有提供设置项；您可以先关闭本窗口继续使用。"
              actionText="关闭"
              onAction={props.onClose}
            />
          </Show>

          <Show when={!loadError() && fields().length > 0}>
            <div class="plugins-config-head">
              <Show when={title()}>
                <h3 class="plugins-config-title">{title()}</h3>
              </Show>
              <p class="plugins-config-meta">
                {source() ? `当前值来源：${source() === 'file' ? '配置文件' : source() === 'env' ? '环境变量' : '默认值'} · ` : ''}
                保存后立即生效，无需重启
              </p>
            </div>

            <Show when={fields().length >= 6}>
              <div class="plugins-config-search">
                <input
                  class="field-input"
                  type="search"
                  placeholder="搜索设置项（例：端口 / 路径 / 超时）"
                  aria-label="搜索设置项"
                  autocomplete="off"
                  value={search()}
                  onInput={(event) => setSearch(event.currentTarget.value)}
                />
                <span class="plugins-config-search-count">
                  {search().trim()
                    ? matchedFields().length
                      ? `匹配到 ${matchedFields().length} 项`
                      : '没有匹配的设置项'
                    : `共 ${fields().length} 项`}
                </span>
              </div>
            </Show>

            <Show when={normalFields().length > 0}>
              <div class="plugins-config-fields">
                <For each={normalFields()}>
                  {(field) => (
                    <ConfigFieldControl
                      field={field}
                      value={fieldValue(field.key)}
                      onChange={(value) => setFieldValue(field.key, value)}
                    />
                  )}
                </For>
              </div>
            </Show>

            <Show when={advancedFields().length > 0}>
              <details class="plugins-config-advanced">
                <summary>高级设置（{advancedFields().length} 项，点开查看）</summary>
                <div class="plugins-config-fields">
                  <For each={advancedFields()}>
                    {(field) => (
                      <ConfigFieldControl
                        field={field}
                        value={fieldValue(field.key)}
                        onChange={(value) => setFieldValue(field.key, value)}
                      />
                    )}
                  </For>
                </div>
              </details>
            </Show>

            <Show when={search().trim() && matchedFields().length === 0}>
              <p class="plugins-config-empty">
                没有匹配的设置项；换个关键词试试，或清空搜索看全部。
              </p>
            </Show>

            <Show when={saveStatus()}>
              {(status) => (
                <p
                  class={[
                    'plugins-config-status',
                    {
                      'is-ok': status().tone === 'ok',
                      'is-warn': status().tone === 'warn',
                      'is-fail': status().tone === 'fail',
                    },
                  ]}
                  role="status"
                >
                  {status().text}
                </p>
              )}
            </Show>
          </Show>
        </Show>
      </Drawer>

      <ConfirmDialog
        open={discardOpen()}
        title="这些修改还没保存"
        message="关闭后本次改动会丢失；想保留请先点「保存」。"
        confirmText="放弃修改并关闭"
        cancelText="继续编辑"
        onConfirm={() => {
          setDiscardOpen(false)
          props.onClose()
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </>
  )
}

/** 对外入口：只在打开且选中插件时创建抽屉内容。 */
export default function PluginConfigDrawer(props: {
  plugin: PluginStatus | null
  open: boolean
  onClose: () => void
  onSaved: () => void
}) {
  return (
    <Show when={props.open ? props.plugin : null} keyed>
      {(plugin) => <ConfigBody plugin={plugin} onClose={props.onClose} onSaved={props.onSaved} />}
    </Show>
  )
}
