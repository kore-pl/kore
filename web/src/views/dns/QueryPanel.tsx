// 即时查询：不需要先配区域，直接问任意域名（dns.query，只读）。
import { For, Show, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import { Field, Table } from '../../components'
import type { TableColumn } from '../../components'
import { QUERY_TYPES, TYPE_HINT, call } from './api'
import type { Answer, QueryResult } from './types'
import { Callout, Chip, Panel } from './ui'

const NAME_RE = /^[0-9A-Za-z._*-]{1,253}$/

export default function QueryPanel() {
  const [name, setName] = createSignal('')
  const [type, setType] = createSignal('A')
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<QueryResult | null>(null)
  const [error, setError] = createSignal<{ message: string; hint?: string } | null>(null)
  const [message, setMessage] = createSignal('')

  async function submit(): Promise<void> {
    if (busy()) return
    const target = name().trim()
    if (!target) {
      setError({ message: '请先填要查询的域名（例如 example.com）。' })
      setResult(null)
      return
    }
    if (!NAME_RE.test(target)) {
      setError({ message: '域名格式看起来不对：只允许字母、数字、点、连字符、下划线、星号。' })
      setResult(null)
      return
    }
    setBusy(true)
    setError(null)
    setMessage('正在查询…')
    try {
      const data = await call<QueryResult>('query', { name: target, type: type() })
      setResult(data)
      setMessage('')
    } catch (err) {
      const apiError = toApiError(err)
      setResult(null)
      setError({ message: apiError.message, hint: apiError.hint })
      setMessage('')
    } finally {
      setBusy(false)
    }
  }

  const columns = (): TableColumn<Answer>[] => [
    { key: 'name', label: '域名', class: 'dns-mono' },
    { key: 'type', label: '类型', class: 'dns-mono' },
    { key: 'value', label: '值', class: 'dns-mono' },
    { key: 'ttl', label: 'TTL', align: 'right', render: (answer) => (answer.ttl ? `${answer.ttl} 秒` : '—') },
  ]

  return (
    <Panel title="即时查询" meta={<span>不需要先配区域，直接问任意域名</span>}>
      <div class="dns-form-grid">
        <Field label="域名" help="例如 example.com 或 www.example.com。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              spellcheck={false}
              maxlength={253}
              placeholder="example.com"
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void submit()
              }}
            />
          )}
        </Field>
        <Field label="查询类型" help="默认 A 记录（最常用）。">
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={type()}
              onChange={(event) => setType(event.currentTarget.value)}
            >
              <For each={QUERY_TYPES}>
                {(item) => (
                  <option value={item}>
                    {item} · {TYPE_HINT[item]}
                  </option>
                )}
              </For>
            </select>
          )}
        </Field>
      </div>
      <div class="dns-form-ops">
        <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
          {busy() ? '正在查询…' : '查询'}
        </button>
        <Show when={message()}>
          <span class="dns-msg" role="status">
            {message()}
          </span>
        </Show>
      </div>

      <Show when={error()}>
        {(err) => (
          <Callout tone="error" title="查询没有完成">
            <p>{err().message}</p>
            <Show when={err().hint}>
              <p>怎么办：{err().hint}</p>
            </Show>
          </Callout>
        )}
      </Show>

      <Show when={result()}>
        {(data) => (
          <div class="dns-query-result">
            <div class="dns-query-head">
              <Chip tone={data().rcode === 'NOERROR' && (data().answers?.length ?? 0) > 0 ? 'ok' : 'warn'}>
                {data().rcode === 'NOERROR'
                  ? `${data().answers?.length ?? 0} 条应答`
                  : `响应码 ${data().rcode || '—'}`}
              </Chip>
              <span class="dns-cell-label">
                耗时 {data().elapsed_ms || 0} ms · 查询器 {data().resolver || '—'}
                {data().note ? ` · ${data().note}` : ''}
              </span>
            </div>
            <Show
              when={(data().answers?.length ?? 0) > 0}
              fallback={
                <p class="dns-hint">
                  {data().rcode === 'NXDOMAIN'
                    ? '这个域名没有解析结果（NXDOMAIN：记录不存在）。换个类型或确认拼写。'
                    : '查询没有返回应答。可以换类型再试；持续失败时检查上游 DNS 是否可达。'}
                </p>
              }
            >
              <Table columns={columns()} rows={data().answers ?? []} caption={`${data().name} ${data().type}`} />
            </Show>
          </div>
        )}
      </Show>

      <Show when={!result() && !error()}>
        <p class="dns-hint">上面填一个域名、选好类型点「查询」就会显示结果（默认 A 记录，最常用）。</p>
      </Show>
    </Panel>
  )
}
