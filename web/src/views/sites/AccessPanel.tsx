// 访问保护（旧 web/sites.js buildAccessPanel）：site.setPassword / site.clearPassword。
// 插件没有「读取是否已开启」的接口，所以重新打开详情时状态只能是「未确认」，
// 以设置 / 关闭的成功提示为准；密码永不回显、不回传。
import { Show, createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { errText, site } from './api'
import { tt } from './copy'
import { Chip, Panel } from './shared'
import type { SitePasswordResult } from './types'

export interface AccessPanelProps {
  domain: string
  onStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 密码 / 用户名相关错误的人话版本（旧 passwordErrorText 同口径）。 */
function passwordErrorText(err: ApiError): string {
  if (err.code === 'E_INVALID' && /密码/.test(err.message)) {
    return tt(
      'access.errPassword',
      '密码不符合要求：至少 8 个字符，不能包含换行。请换一个更长的密码。',
    )
  }
  if (err.code === 'E_INVALID' && /用户名/.test(err.message)) {
    return tt(
      'access.errUsername',
      '用户名不合法：只允许字母、数字、点、下划线、连字符，1–32 位，且以字母或数字开头。',
    )
  }
  if (err.code === 'E_NOTFOUND') {
    return tt('access.errNotFound', '站点不在插件清单里，请刷新站点列表后重试。')
  }
  return errText(err)
}

/** 访问保护面板。 */
export default function AccessPanel(props: AccessPanelProps) {
  const [username, setUsername] = createSignal('site')
  const [password, setPassword] = createSignal('')
  const [authState, setAuthState] = createSignal<'unknown' | 'protected' | 'public'>('unknown')
  const [authUser, setAuthUser] = createSignal('')
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'muted' | 'ok' | 'error'>('muted')
  const [busy, setBusy] = createSignal(false)

  function say(text: string, next: 'muted' | 'ok' | 'error' = 'muted') {
    setMessage(text)
    setTone(next)
  }

  async function enable(event: SubmitEvent) {
    event.preventDefault()
    if (busy()) return
    const user = username().trim()
    const pass = password()
    if (!user) {
      say(tt('access.needUser', '请填写用户名。'), 'error')
      return
    }
    if (!pass) {
      say(tt('access.needPassword', '请填写密码（至少 8 个字符）。'), 'error')
      return
    }
    setBusy(true)
    try {
      const r = await site<SitePasswordResult>('setPassword', {
        domain: props.domain,
        username: user,
        password: pass,
      })
      setPassword('')
      setAuthState('protected')
      setAuthUser(r.username || user)
      say(
        tt('access.setOk', '已设置访问保护（用户名 {user}）{unchanged}。密码不会显示也不回传，请自己妥善保存。', {
          user: r.username || user,
          unchanged: r.changed ? '' : tt('access.unchanged', '；密码未变化'),
        }),
        'ok',
      )
      props.onStatus(tt('access.statusOn', '已为 {domain} 开启访问保护', { domain: props.domain }), 'ok')
    } catch (err) {
      say(`${tt('access.setFail', '设置失败：')}${passwordErrorText(toApiError(err))}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    if (busy()) return
    setBusy(true)
    try {
      const r = await site<SitePasswordResult>('clearPassword', { domain: props.domain })
      setAuthState('public')
      say(
        r.changed
          ? tt('access.clearOk', '已关闭访问保护，站点恢复公开访问。')
          : tt('access.clearNoop', '该站点本来就没有开启密码保护。'),
        'ok',
      )
      props.onStatus(tt('access.statusOff', '已关闭 {domain} 的访问保护', { domain: props.domain }), 'ok')
    } catch (err) {
      say(`${tt('access.clearFail', '关闭失败：')}${passwordErrorText(toApiError(err))}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title={tt('access.title', '访问保护')}
      meta={
        <Chip
          tone={authState() === 'protected' ? 'ok' : 'na'}
          label={
            authState() === 'protected'
              ? tt('access.protected', '已保护{pair}', { pair: authUser() ? ` · ${authUser()}` : '' })
              : authState() === 'public'
                ? tt('access.public', '公开访问')
                : tt('access.unconfirmed', '未确认')
          }
        />
      }
    >
      <p class="field-hint">
        {tt('access.intro', '开启后浏览器会弹出登录框；密码只保存为加盐哈希，本页面不会显示，也不会回传。')}
      </p>
      <form class="sites-form" onSubmit={(event) => void enable(event)}>
        <div class="sites-form-grid">
          <label class="field">
            <span class="field-label">{tt('access.username', '用户名')}</span>
            <input
              class="field-input"
              type="text"
              autocomplete="username"
              value={username()}
              onInput={(event) => setUsername(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">{tt('access.password', '密码（至少 8 个字符）')}</span>
            <input
              class="field-input"
              type="password"
              autocomplete="new-password"
              value={password()}
              onInput={(event) => setPassword(event.currentTarget.value)}
            />
          </label>
        </div>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? tt('access.saving', '正在保存…') : tt('access.enable', '启用密码保护')}
          </button>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => void clear()}>
            {tt('access.clear', '关闭密码保护')}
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
      <p class="field-hint">
        {tt(
          'access.note',
          '说明：插件当前不提供「读取是否已开启」的接口，所以重新打开详情时状态显示为「未确认」；以设置 / 关闭的成功提示为准。',
        )}
      </p>
    </Panel>
  )
}
