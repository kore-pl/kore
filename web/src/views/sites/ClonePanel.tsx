// 克隆站点（旧 web/sites.js buildClonePanel）：一个表单完成。
// 源站点自动带出、新域名预填、复制目录默认关闭并有说明；配置复制与目录复制分开如实披露。
import { Show, createSignal } from 'solid-js'
import { Field } from '../../components'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { errText, site, siteHint } from './api'
import { fmtBytes, suggestCloneDomain } from './format'
import { tt } from './copy'
import { Panel } from './shared'
import type { SiteCloneResult } from './types'

export interface ClonePanelProps {
  domain: string
  root: string
  /** 克隆成功后刷新列表。 */
  onCloned: () => void
  onStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 克隆错误的人话版本（旧 cloneErrorText 同口径）。 */
function cloneErrorText(err: ApiError): string {
  if (err.code === 'E_CONFLICT') return tt('clone.errConflict', '该域名已有站点，请换一个域名。')
  if (err.code === 'E_NOTFOUND') {
    return tt('clone.errNotFound', '请选择一个已托管的站点（当前站点可能不在插件清单里）。')
  }
  if (err.code === 'E_INVALID' && /KORE_STATE_DIR/.test(err.message)) {
    return tt(
      'clone.errStateDir',
      '复制站点目录只允许在插件的数据目录内进行；可以关闭「复制站点目录」，只克隆配置。',
    )
  }
  const hint = siteHint(err)
  return `${errText(err)}${hint ? ` ${hint}` : ''}`
}

/** 克隆站点面板。 */
export default function ClonePanel(props: ClonePanelProps) {
  const [newDomain, setNewDomain] = createSignal(suggestCloneDomain(props.domain))
  const [copyRoot, setCopyRoot] = createSignal(false)
  const [newRoot, setNewRoot] = createSignal(
    props.root ? `${String(props.root).replace(/\/+$/, '')}-clone` : '',
  )
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'muted' | 'ok' | 'error'>('muted')
  const [busy, setBusy] = createSignal(false)

  function say(text: string, next: 'muted' | 'ok' | 'error' = 'muted') {
    setMessage(text)
    setTone(next)
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (busy()) return
    const target = newDomain().trim().toLowerCase()
    if (!target) {
      say(tt('clone.needDomain', '请填写新域名。'), 'error')
      return
    }
    if (target === props.domain) {
      say(tt('clone.sameDomain', '新域名不能和源站点相同。'), 'error')
      return
    }
    if (copyRoot() && !newRoot().trim()) {
      say(tt('clone.needRoot', '勾选了复制站点文件，请填写新站点目录（或取消勾选只克隆配置）。'), 'error')
      return
    }
    const params: Record<string, unknown> = { source_domain: props.domain, new_domain: target }
    if (copyRoot()) {
      params.copy_root = true
      params.root = newRoot().trim()
    }
    setBusy(true)
    say(
      tt('clone.running', '正在复制配置{withFiles}，随后校验并 reload nginx…', {
        withFiles: copyRoot() ? tt('clone.withFiles', '与站点文件') : '',
      }),
    )
    try {
      const r = await site<SiteCloneResult>('clone', params)
      const lines = [
        tt('clone.copied', '配置已复制到 {domain}', { domain: r.domain }),
        r.ssl_copied ? tt('clone.ssl', '含 SSL') : '',
        tt('clone.rewrite', '伪静态 {state}', { state: r.rewrite_copied ? tt('clone.yes', '已复制') : tt('clone.none', '无') }),
        tt('clone.proxy', '反向代理 {state}', { state: r.proxy_copied ? tt('clone.yes', '已复制') : tt('clone.none', '无') }),
        tt('clone.redirects', '重定向 {count} 条', { count: String(r.redirect_count || 0) }),
        r.root_copied
          ? tt('clone.filesCopied', '站点文件：已复制 {count} 个文件，共 {size}', {
              count: String(r.copied_files || 0),
              size: fmtBytes(r.copied_bytes),
            })
          : tt('clone.filesShared', '站点文件：未复制（与源站点共用目录 {root}）', { root: r.root || '—' }),
        tt('clone.apply', 'nginx 校验：{test}；reload：{reload}；整体生效：{applied}', {
          test: r.test_skipped
            ? tt('clone.notTested', '未检测（本机未配置 nginx）')
            : r.test_passed
              ? tt('clone.passed', '通过')
              : tt('clone.failed', '失败'),
          reload: r.reload_skipped ? tt('clone.notRun', '未执行') : r.reloaded ? tt('clone.done', '已完成') : tt('clone.notDone', '未完成'),
          applied: r.applied ? tt('clone.yesShort', '是') : tt('clone.noShort', '否'),
        }),
        r.hint ?? '',
      ].filter(Boolean)
      say(lines.join('；'), r.applied ? 'ok' : 'error')
      props.onStatus(
        r.applied
          ? tt('clone.statusOk', '已克隆站点：{domain}（已生效）', { domain: r.domain })
          : tt('clone.statusPending', '已克隆站点：{domain}（未完全生效，见详情）', { domain: r.domain }),
        r.applied ? 'ok' : 'error',
      )
      props.onCloned()
    } catch (err) {
      say(`${tt('clone.failed', '克隆失败：')}${cloneErrorText(toApiError(err))}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title={tt('clone.title', '克隆站点')}
      meta={tt('clone.meta', '复制当前站点的全部配置到新域名（做测试环境）')}
    >
      <form class="sites-form" onSubmit={(event) => void submit(event)}>
        <div class="sites-form-grid">
          <Field label={tt('clone.newDomain', '新域名（至少两个标签，全小写）')} required>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                inputmode="url"
                value={newDomain()}
                onInput={(event) => setNewDomain(event.currentTarget.value)}
              />
            )}
          </Field>
        </div>

        <label class="field field-check">
          <input
            class="files-checkbox"
            type="checkbox"
            checked={copyRoot()}
            onChange={(event) => setCopyRoot(event.currentTarget.checked)}
          />
          <span>{tt('clone.copyRoot', '同时复制站点文件（默认关闭）')}</span>
        </label>
        <p class="field-hint">
          {copyRoot()
            ? tt(
                'clone.copyRootHint',
                '会把源目录的文件复制到新目录；目录必须在插件数据目录内（宿主路径会明确报错并提示改用只克隆配置）。',
              )
            : tt('clone.sharedHint', '关闭 = 新站点共用源目录（不复制文件），适合先验证配置。')}
        </p>

        <Show when={copyRoot()}>
          <Field label={tt('clone.newRoot', '新站点目录（勾选复制时必填）')} required>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                autocapitalize="off"
                spellcheck={false}
                inputmode="url"
                value={newRoot()}
                onInput={(event) => setNewRoot(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>

        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? tt('clone.busy', '正在克隆…') : tt('clone.action', '克隆站点')}
          </button>
        </div>
        <Show when={message()}>
          <p
            role="status"
            class={['sites-note', { 'is-ok': tone() === 'ok', 'is-error': tone() === 'error' }]}
          >
            {message()}
          </p>
        </Show>
      </form>
    </Panel>
  )
}
