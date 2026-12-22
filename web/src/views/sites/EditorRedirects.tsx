// 重定向（旧 web/site-edit.js 的「重定向」面板）：setRedirect / unsetRedirect。
// 列表直接渲染父级 site.get 的最新 redirects（写成功后父级回读），不另存一份会漂移的副本。
import { For, Show, createSignal } from 'solid-js'
import { Field } from '../../components'
import { site } from './api'
import { applyInfo } from './format'
import { tt } from './copy'
import { ActionNote, Panel, createActionStatus } from './shared'
import type { RedirectSetResult, RedirectSummary, RedirectUnsetResult } from './types'

export interface EditorRedirectsProps {
  domain: string
  redirects: RedirectSummary[]
  onSaved: (message?: string) => void
}

/** 重定向面板。 */
export default function EditorRedirects(props: EditorRedirectsProps) {
  const [fromPath, setFromPath] = createSignal('')
  const [toUrl, setToUrl] = createSignal('')
  const [code, setCode] = createSignal('301')
  const status = createActionStatus()

  async function add() {
    if (!fromPath().trim() || !toUrl().trim()) {
      status.set(tt('redirect.needBoth', '来源路径与目标都必须填写'), 'error')
      return
    }
    const result = await status.run(
      '新增重定向',
      () =>
        site<RedirectSetResult>('setRedirect', {
          domain: props.domain,
          from_path: fromPath().trim(),
          to_url: toUrl().trim(),
          code: Number.parseInt(code(), 10),
        }),
      (r) =>
        `from=${r.from_path} → ${r.to_url}（${r.code}）；${tt('redirect.total', '共 {n} 条', { n: String(r.redirects) })}${applyInfo(r)}`,
    )
    if (result) {
      setFromPath('')
      setToUrl('')
      props.onSaved()
    }
  }

  async function remove(path: string) {
    const result = await status.run(
      '删除重定向',
      () => site<RedirectUnsetResult>('unsetRedirect', { domain: props.domain, from_path: path }),
      (r) =>
        `removed=${String(r.removed)}；${tt('redirect.left', '剩余 {n} 条', { n: String(r.redirects) })}${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  return (
    <Panel
      title={tt('redirect.title', '重定向')}
      meta="setRedirect / unsetRedirect"
      class="sites-redirect-panel"
    >
      <Show
        when={props.redirects.length > 0}
        fallback={<p class="sites-note">{tt('redirect.none', '当前没有重定向。')}</p>}
      >
        <div class="sites-table-wrap">
          <table class="rows sites-rows">
            <thead>
              <tr>
                <th>{tt('redirect.from', '来源路径')}</th>
                <th>{tt('redirect.to', '目标')}</th>
                <th>{tt('redirect.code', '代码')}</th>
                <th>{tt('redirect.ops', '操作')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.redirects}>
                {(rule) => (
                  <tr>
                    <td class="mono">{rule.from_path}</td>
                    <td class="mono">{rule.to_url}</td>
                    <td>{String(rule.code)}</td>
                    <td class="cell-ops">
                      <button
                        type="button"
                        class="btn btn-ghost is-sm"
                        disabled={status.busy()}
                        onClick={() => void remove(rule.from_path)}
                      >
                        {tt('redirect.delete', '删除')}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
      <p class="field-hint">
        {tt('redirect.limit', '上限 32 条；相同 from_path 会被覆盖，code 只允许 301/302。')}
      </p>

      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <div class="sites-form-grid">
          <Field label={tt('redirect.fromLabel', '来源路径（/ 开头）')}>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                placeholder="/old"
                autocomplete="off"
                value={fromPath()}
                onInput={(event) => setFromPath(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('redirect.toLabel', '目标（http(s):// 或站内 /）')}>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                placeholder="https://example.com/new"
                autocomplete="off"
                value={toUrl()}
                onInput={(event) => setToUrl(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label={tt('redirect.codeLabel', '状态码')}>
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={code()}
                onChange={(event) => setCode(event.currentTarget.value)}
              >
                <option value="301">{tt('redirect.code301', '301 永久')}</option>
                <option value="302">{tt('redirect.code302', '302 临时')}</option>
              </select>
            )}
          </Field>
        </div>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={status.busy()}>
            {tt('redirect.add', '新增重定向')}
          </button>
        </div>
        <ActionNote status={status} />
      </form>
    </Panel>
  )
}
