// 两步验证卡片：生成密钥 → 展示密钥 / 恢复码（只显示一次）→ 输 6 位码确认开启；
// 已开启时用「当前口令 + 验证码/恢复码」关闭。契约 handlers_security.go 的 totp/*。
import { Show, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, Field } from '../../components'
import { toApiError } from '../../api/client'
import { beginTOTP, disableTOTP, enableTOTP } from './api'
import type { TOTPEnrollment } from './api'
import { copyText } from './clipboard'
import UcIcon from './icons'
import { fmtTime } from './meta'

export interface TwoFactorCardProps {
  enabled: boolean
  recoveryCodesLeft: number
  createdAt: string
  /** 状态变化后由父视图重新拉取总览 / 安全状态。 */
  onChanged: () => void
}

function errText(err: unknown, fallback: string): string {
  const api = toApiError(err)
  if (api.status === 401) return `${api.message}（请确认当前管理员口令正确）`
  if (api.status === 501) return '当前服务没有启用账户安全功能，无法配置两步验证。'
  return api.message || fallback
}

export default function TwoFactorCard(props: TwoFactorCardProps) {
  const [password, setPassword] = createSignal('')
  const [code, setCode] = createSignal('')
  const [enrollment, setEnrollment] = createSignal<TOTPEnrollment | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [notice, setNotice] = createSignal('')
  const [copyState, setCopyState] = createSignal('')
  const [confirmDisable, setConfirmDisable] = createSignal(false)

  let disposed = false
  onSettled(() => () => {
    disposed = true
  })

  async function start(): Promise<void> {
    if (busy()) return
    if (!password()) {
      setError('请先填写当前管理员口令。')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await beginTOTP(password())
      if (disposed) return
      setPassword('')
      setEnrollment(result)
      setNotice('密钥已生成。请先在认证器里添加，再输入 6 位验证码确认开启。')
    } catch (err) {
      if (!disposed) setError(errText(err, '生成密钥失败，请稍后重试。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function confirm(): Promise<void> {
    if (busy()) return
    if (!enrollment()) {
      setError('请先点「生成密钥」并保存好密钥与恢复码。')
      return
    }
    if (!/^\d{6}$/.test(code().trim())) {
      setError('请输入认证器上的 6 位数字验证码。')
      return
    }
    setBusy(true)
    setError('')
    try {
      await enableTOTP(code().trim())
      if (disposed) return
      setCode('')
      setEnrollment(null)
      setNotice('两步验证已开启：下次登录会在口令之后再要一次验证码。')
      props.onChanged()
    } catch (err) {
      if (!disposed) setError(errText(err, '开启失败，请确认验证码后重试。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function doDisable(): Promise<void> {
    if (busy()) return
    setBusy(true)
    setError('')
    try {
      await disableTOTP(password(), code().trim())
      if (disposed) return
      setPassword('')
      setCode('')
      setConfirmDisable(false)
      setNotice('两步验证已关闭：之后登录只需要口令。')
      props.onChanged()
    } catch (err) {
      if (!disposed) setError(errText(err, '关闭失败，请确认口令与验证码后重试。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function copy(value: string, what: string): Promise<void> {
    const ok = await copyText(value)
    setCopyState(ok ? `${what}已复制。` : '复制失败，请手动选择文本复制。')
  }

  return (
    <article class="uc-sec-card" id="uc-2fa" aria-labelledby="uc-2fa-title">
      <header class="uc-sec-head">
        <span class="uc-sec-icon" aria-hidden="true">
          <UcIcon name="shield" />
        </span>
        <div class="uc-sec-heading">
          <h3 class="uc-sec-title" id="uc-2fa-title">
            两步验证
          </h3>
          <p class="uc-sec-desc">
            开启后，每次登录都要在口令之后输入认证器上的 6 位验证码；密钥与恢复码只在设置时显示一次。
          </p>
        </div>
        <span class={`uc-flag ${props.enabled ? 'is-ok' : 'is-warn'}`}>
          {props.enabled ? '已开启' : '未开启'}
        </span>
      </header>

      <Show when={props.enabled}>
        <dl class="uc-sec-rows">
          <div>
            <dt>恢复码剩余</dt>
            <dd>{props.recoveryCodesLeft} 个</dd>
          </div>
          <div>
            <dt>开启时间</dt>
            <dd>{fmtTime(props.createdAt)}</dd>
          </div>
        </dl>
      </Show>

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

      <Show
        when={!props.enabled}
        fallback={
          <div class="uc-sec-form">
            <Field label="当前口令" required help="关闭两步验证需要确认是本人操作。">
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
            <Field label="验证码或恢复码" required help="认证器上的 6 位数字，或一枚备用恢复码。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  placeholder="123456"
                  value={code()}
                  onInput={(event) => setCode(event.currentTarget.value)}
                />
              )}
            </Field>
            <button
              type="button"
              class="btn kore-btn-danger"
              disabled={busy()}
              onClick={() => {
                setError('')
                if (!password() || !code().trim()) {
                  setError('关闭需要当前口令 + 一个 6 位验证码或恢复码。')
                  return
                }
                setConfirmDisable(true)
              }}
            >
              关闭两步验证
            </button>
          </div>
        }
      >
        <Show
          when={enrollment()}
          fallback={
            <div class="uc-sec-form">
              <Field label="当前管理员口令" required help="确认是本人操作；口令只用于本次请求，不保存。">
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
              <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void start()}>
                {busy() ? '正在生成…' : '生成密钥'}
              </button>
            </div>
          }
        >
          {(pending) => (
            <div class="uc-sec-form">
              <div class="uc-secret">
                <div class="uc-secret-head">
                  <span>请在认证器里添加下面这条密钥（只显示这一次）</span>
                  <button
                    type="button"
                    class="btn btn-ghost uc-copy-btn"
                    onClick={() => void copy(pending().secret, '密钥')}
                  >
                    <UcIcon name="copy" size={14} /> 复制
                  </button>
                </div>
                <code class="uc-secret-value">{pending().secret}</code>
                <details class="uc-secret-more">
                  <summary>认证器链接（otpauth://）</summary>
                  <code class="uc-secret-value">{pending().otpauthURI}</code>
                </details>
              </div>

              <div class="uc-secret">
                <div class="uc-secret-head">
                  <span>恢复码（每枚可登录一次，请立刻保存）</span>
                  <button
                    type="button"
                    class="btn btn-ghost uc-copy-btn"
                    onClick={() => void copy(pending().recoveryCodes.join('\n'), '恢复码')}
                  >
                    <UcIcon name="copy" size={14} /> 复制
                  </button>
                </div>
                <ul class="uc-recovery">
                  {pending().recoveryCodes.map((item) => (
                    <li>
                      <code>{item}</code>
                    </li>
                  ))}
                </ul>
              </div>

              <Show when={copyState()}>
                <p class="uc-hint">{copyState()}</p>
              </Show>

              <Field label="认证器上的 6 位验证码" required help="输入后点「确认开启」；开启前密钥不会生效。">
                {(control) => (
                  <input
                    {...control}
                    class="field-input"
                    type="text"
                    inputmode="numeric"
                    autocomplete="one-time-code"
                    maxlength={6}
                    placeholder="123456"
                    value={code()}
                    onInput={(event) => setCode(event.currentTarget.value)}
                  />
                )}
              </Field>

              <div class="uc-sec-ops">
                <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void confirm()}>
                  {busy() ? '正在确认…' : '确认开启'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost"
                  disabled={busy()}
                  onClick={() => {
                    setEnrollment(null)
                    setCode('')
                    setNotice('已放弃本次设置；密钥没有生效，可以重新生成。')
                  }}
                >
                  取消
                </button>
              </div>
            </div>
          )}
        </Show>
      </Show>

      <ConfirmDialog
        open={confirmDisable()}
        title="关闭两步验证？"
        message="关闭后登录只需口令，安全性会下降。"
        detail="确认需要当前口令 + 有效验证码；如果只是要换手机，可以先关闭再重新开启。"
        confirmText="关闭两步验证"
        tone="danger"
        busy={busy()}
        onConfirm={() => void doDisable()}
        onCancel={() => {
          if (!busy()) setConfirmDisable(false)
        }}
      />
    </article>
  )
}
