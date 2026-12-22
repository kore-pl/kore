// 反向代理与默认文档（旧 web/site-edit.js 的「反向代理」「默认文档」两个面板）。
// 反代与伪静态互斥：保存反代会自动清除伪静态，结果里如实披露 rewrite_cleared。
import { Show, createSignal } from 'solid-js'
import { Field } from '../../components'
import { site } from './api'
import { applyInfo } from './format'
import { tt } from './copy'
import { ActionNote, Panel, createActionStatus } from './shared'
import type { IndexResult, ProxySetResult, ProxySummary, ProxyUnsetResult } from './types'

export interface ProxySectionProps {
  domain: string
  proxy: ProxySummary
  onSaved: (message?: string) => void
}

/** 反向代理面板。 */
export function ProxySection(props: ProxySectionProps) {
  const [upstream, setUpstream] = createSignal(props.proxy.upstream ?? '')
  const [ws, setWs] = createSignal(!!props.proxy.ws)
  const status = createActionStatus()

  async function save() {
    if (!upstream().trim()) {
      status.set(tt('proxy.needUpstream', '请填写上游地址，例如 http://127.0.0.1:3000'), 'error')
      return
    }
    const result = await status.run(
      '设置反向代理',
      () => site<ProxySetResult>('setProxy', { domain: props.domain, upstream: upstream().trim(), ws: ws() }),
      (r) =>
        `upstream=${r.upstream}${
          r.rewrite_cleared
            ? tt('proxy.rewriteCleared', '；已自动清除伪静态（互斥）')
            : tt('proxy.rewriteKept', '；伪静态未受影响')
        }${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  async function unset() {
    const result = await status.run(
      '解除反向代理',
      () => site<ProxyUnsetResult>('unsetProxy', { domain: props.domain }),
      (r) => `proxy=${String(r.proxy)}${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  return (
    <Panel title={tt('proxy.title', '反向代理')} meta="setProxy / unsetProxy">
      <p class="field-hint">
        {tt('proxy.intro', '反代与伪静态互斥，会自动清除伪静态。upstream 只接受 http://host:port。')}
      </p>
      <Show when={props.proxy.enabled}>
        <table class="rows sites-rows">
          <tbody>
            <tr>
              <th>{tt('proxy.upstreamLabel', '上游')}</th>
              <td class="mono">{props.proxy.upstream || '—'}</td>
            </tr>
            <tr>
              <th>WebSocket</th>
              <td>{props.proxy.ws ? tt('proxy.wsOn', '已开启') : tt('proxy.wsOff', '未开启')}</td>
            </tr>
          </tbody>
        </table>
        <div class="sites-ops">
          <button type="button" class="btn btn-ghost" disabled={status.busy()} onClick={() => void unset()}>
            {tt('proxy.unset', '解除反代')}
          </button>
        </div>
      </Show>
      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div class="sites-form-grid">
          <Field label={tt('proxy.upstream', '上游地址')}>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                placeholder="http://127.0.0.1:3000"
                autocomplete="off"
                value={upstream()}
                onInput={(event) => setUpstream(event.currentTarget.value)}
              />
            )}
          </Field>
          <label class="field field-check">
            <input
              class="files-checkbox"
              type="checkbox"
              checked={ws()}
              onChange={(event) => setWs(event.currentTarget.checked)}
            />
            <span>{tt('proxy.wsCheck', '启用 WebSocket 升级头')}</span>
          </label>
        </div>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={status.busy()}>
            {tt('proxy.save', '保存反代')}
          </button>
        </div>
        <ActionNote status={status} />
      </form>
    </Panel>
  )
}

export interface IndexSectionProps {
  domain: string
  index: string[]
  onSaved: (message?: string) => void
}

/** 默认文档面板。 */
export function IndexSection(props: IndexSectionProps) {
  const DEFAULT_INDEX = ['index.html', 'index.htm', 'index.php']
  const [value, setValue] = createSignal(
    (props.index && props.index.length ? props.index : DEFAULT_INDEX).join(' '),
  )
  const status = createActionStatus()

  async function save() {
    const files = value()
      .split(/\s+/)
      .filter(Boolean)
    const params: Record<string, unknown> = { domain: props.domain }
    if (files.length) params.files = files
    const result = await status.run('设置默认文档', () => site<IndexResult>('setIndex', params), (r) =>
      `index=${(r.index || []).join(' ')}${applyInfo(r)}`,
    )
    if (result) {
      setValue((result.index || []).join(' '))
      props.onSaved()
    }
  }

  return (
    <Panel title={tt('index.title', '默认文档')} meta="setIndex">
      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Field
          label={tt('index.label', 'index 指令（空格分隔）')}
          help={tt('index.help', '默认 index.html index.htm index.php；留空提交会回落到这三个默认值。')}
        >
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              placeholder="index.html index.htm index.php"
              autocomplete="off"
              value={value()}
              onInput={(event) => setValue(event.currentTarget.value)}
            />
          )}
        </Field>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={status.busy()}>
            {tt('index.save', '保存默认文档')}
          </button>
        </div>
        <ActionNote status={status} />
      </form>
    </Panel>
  )
}
