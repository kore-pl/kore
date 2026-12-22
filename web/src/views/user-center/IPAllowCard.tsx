// 登录网络限制卡片：默认关闭；开启后只有列表内网段能登录（fail-closed）。
// 契约 handlers_security.go 的 GET/POST /security/ipallow（保存需当前口令）。
import { Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { toApiError } from '../../api/client'
import { fetchIPAllow, saveIPAllow } from './api'
import type { IPAllowState } from './api'
import UcIcon from './icons'

export interface IPAllowCardProps {
  state: IPAllowState
  /** 保存成功后由父视图重新拉取总览 / 安全状态。 */
  onChanged: () => void
}

function parseCIDRs(raw: string): string[] {
  return raw
    .split(/[\s,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function errText(err: unknown, fallback: string): string {
  const api = toApiError(err)
  if (api.status === 401) return `${api.message}（请确认当前管理员口令正确）`
  if (api.status === 501) return '当前服务没有启用账户安全功能，无法配置登录网络限制。'
  return api.message || fallback
}

export default function IPAllowCard(props: IPAllowCardProps) {
  const [enabled, setEnabled] = createSignal(props.state.enabled)
  const [cidrsText, setCidrsText] = createSignal((props.state.cidrs ?? []).join('\n'))
  const [password, setPassword] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [notice, setNotice] = createSignal('')

  let disposed = false
  onSettled(() => () => {
    disposed = true
  })

  function apply(state: IPAllowState): void {
    setEnabled(state.enabled)
    setCidrsText((state.cidrs ?? []).join('\n'))
  }

  async function reload(): Promise<void> {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      const state = await fetchIPAllow()
      if (disposed) return
      apply(state)
      setNotice('已重新读取服务端当前的白名单。')
    } catch (err) {
      setError(errText(err, '读取失败，请稍后重试。'))
    } finally {
      setBusy(false)
    }
  }

  async function save(): Promise<void> {
    if (busy()) return
    const cidrs = parseCIDRs(cidrsText())
    if (!password()) {
      setError('保存需要当前管理员口令。')
      return
    }
    if (enabled() && cidrs.length === 0) {
      setError('开启限制时至少要填一个网段，否则谁都登录不了。')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const state = await saveIPAllow(password(), enabled(), cidrs)
      if (disposed) return
      apply(state)
      setPassword('')
      setNotice(state.enabled ? '登录网络限制已开启：只有列表内网段能登录。' : '登录网络限制已关闭。')
      props.onChanged()
    } catch (err) {
      setError(errText(err, '保存失败，请检查口令与网段格式。'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article class="uc-sec-card" id="uc-ipallow" aria-labelledby="uc-ipallow-title">
      <header class="uc-sec-head">
        <span class="uc-sec-icon" aria-hidden="true">
          <UcIcon name="network" />
        </span>
        <div class="uc-sec-heading">
          <h3 class="uc-sec-title" id="uc-ipallow-title">
            登录网络限制
          </h3>
          <p class="uc-sec-desc">
            开启后，只有下面网段内的电脑能登录 Kore。请先加入你当前办公网络的网段，再点保存，否则会把自己挡在门外。
          </p>
        </div>
        <span class={`uc-flag ${enabled() ? 'is-ok' : 'is-muted'}`}>
          {enabled() ? '已开启' : '未开启'}
        </span>
      </header>

      <Show when={error()}>
        <p class="uc-inline is-err" role="alert">
          {error()}
        </p>
      </Show>
      <Show when={notice()}>
        <p class="uc-inline is-ok" role="status">
          {notice()}
        </p>
      </Show>

      <div class="uc-sec-form">
        <Field label="允许登录的网段" help="每行一个 CIDR，例如 192.168.1.0/24；也接受逗号分隔。">
          {(control) => (
            <textarea
              {...control}
              class="field-input uc-textarea"
              rows={4}
              placeholder={'127.0.0.1/32\n192.168.1.0/24'}
              value={cidrsText()}
              onInput={(event) => setCidrsText(event.currentTarget.value)}
            />
          )}
        </Field>

        <label class="uc-switch">
          <input
            type="checkbox"
            checked={enabled()}
            onChange={(event) => setEnabled(event.currentTarget.checked)}
          />
          <span>
            <span class="uc-switch-label">开启登录网络限制</span>
            <span class="uc-switch-hint">关闭时保持现有白名单但不生效。</span>
          </span>
        </label>

        <Field label="当前口令" required help="保存白名单需要确认是本人操作。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="password"
              autocomplete="current-password"
              value={password()}
              onInput={(event) => setPassword(event.currentTarget.value)}
            />
          )}
        </Field>

        <div class="uc-sec-ops">
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void save()}>
            {busy() ? '正在保存…' : '保存设置'}
          </button>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => void reload()}>
            重新读取
          </button>
        </div>
      </div>
    </article>
  )
}
