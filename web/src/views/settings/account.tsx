// 账户与安全分区：会话状态 / 登录身份 / 到期时刻 / 改密 / 退出登录。
// 契约来源：handlers_auth.go（session、logout）、handlers_password.go（POST /auth/password）。
// 改密成功后服务端吊销全部会话并清 cookie，主壳据 auth store 自动回到登录页。
import { Show, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, Field, Modal, StatusDot } from '../../components'
import { toApiError } from '../../api/client'
import { changePassword, logout, passwordHint } from '../../store/auth'
import { formatExpiry, fetchSession, type SessionBody } from './api'
import { AccountIcon } from './icons'
import { AdvancedDetails, InlineStatus, Mono, SettingsRow, SettingsSection } from './shared'

// 与 internal/core/httpapi/handlers.go 的 passwordMinLen 对齐。
const PASSWORD_MIN_LEN = 12
// 单管理员体系：登录与改密都显式带账号（ADR-0057 T6），默认 admin。
const ADMIN_USERNAME = 'admin'

function readCsrfPresent(): boolean {
  return document.cookie.split(';').some((chunk) => chunk.trim().startsWith('kore_csrf='))
}

export default function AccountSection() {
  const [session, setSession] = createSignal<SessionBody | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal('')
  const [passwordOpen, setPasswordOpen] = createSignal(false)
  const [logoutOpen, setLogoutOpen] = createSignal(false)
  const [logoutBusy, setLogoutBusy] = createSignal(false)

  async function loadSession(signal?: AbortSignal) {
    setLoading(true)
    setError('')
    try {
      const body = await fetchSession(signal)
      setSession(body)
    } catch (err) {
      if (signal?.aborted) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      // 401 会由全局会话失效回调切回登录页；这里只把可读原因留在行内。
      setSession(null)
      setError(apiError.message || '会话状态读取失败，请稍后重试')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  onSettled(() => {
    const controller = new AbortController()
    void loadSession(controller.signal)
    return () => controller.abort()
  })

  const authed = () => session()?.authenticated === true

  async function confirmLogout() {
    if (logoutBusy()) return
    setLogoutBusy(true)
    await logout()
    // 会话清空后本视图随之卸载；失败也已在 store 内降级清本地态。
  }

  return (
    <SettingsSection
      id="settings-account"
      title="账户与安全"
      subtitle="登录身份、管理员口令与退出登录；主题和语言在下一张卡片。"
      icon={<AccountIcon />}
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void loadSession()} disabled={loading()}>
          刷新
        </button>
      }
    >
      <div class="settings-rows">
        <SettingsRow
          label="会话状态"
          help="「会话有效」表示当前浏览器已登录，可以改设置、执行需要管理员权限的操作。"
          value={
            <Show
              when={!loading()}
              fallback={<span class="settings-muted">读取中…</span>}
            >
              <Show
                when={!error()}
                fallback={<StatusDot tone="warn" label="状态未知" detail={error()} />}
              >
                <StatusDot
                  tone={authed() ? 'ok' : 'fail'}
                  label={authed() ? '会话有效' : '会话无效'}
                  detail={authed() ? undefined : '请重新登录后再查看设置'}
                />
              </Show>
            </Show>
          }
        />

        <Show when={session()}>
          <SettingsRow
            label="登录到期时刻"
            help="到期后需要重新输入口令；到期前持续使用会自动续期，以服务端配置为准。"
            value={<Mono>{formatExpiry(session()?.expires_at)}</Mono>}
          />
        </Show>

        <SettingsRow
          label="登录身份"
          help="Kore 是一台机器一个管理员，不提供多账号；要换人使用，请改口令并退出旧设备。"
          value="admin"
        />

        <SettingsRow
          label="修改管理员口令"
          help={`改完当前及其它设备上已登录的页面会全部失效，请用新口令重新登录；新口令至少 ${PASSWORD_MIN_LEN} 位。`}
        >
          <div class="settings-row-actions">
            <button type="button" class="btn" onClick={() => setPasswordOpen(true)}>
              修改口令
            </button>
            <Show when={passwordHint()}>
              <span class="settings-soft-warn">当前仍是初始口令，建议尽快修改</span>
            </Show>
          </div>
        </SettingsRow>

        <SettingsRow
          label="退出登录"
          help="在公共电脑上用完请退出；只结束当前浏览器的登录，不会修改口令。"
        >
          <button type="button" class="btn" onClick={() => setLogoutOpen(true)}>
            退出登录
          </button>
        </SettingsRow>

        <Show when={error() && !loading()}>
          <InlineStatus tone="err">
            {error()}
            <button type="button" class="btn btn-ghost settings-inline-btn" onClick={() => void loadSession()}>
              重试
            </button>
          </InlineStatus>
        </Show>

        <AdvancedDetails count={2}>
          <SettingsRow
            label="页面校验令牌"
            help="写请求会自动带上的一次性校验值，用于防止别的网站冒名提交；正常不需要关心。"
            value={
              readCsrfPresent()
                ? <StatusDot tone="ok" label="已下发" />
                : <StatusDot tone="warn" label="缺失" detail="写请求可能被拒绝；刷新页面或重新登录" />
            }
          />
          <SettingsRow
            label="登录凭证存放位置"
            help="凭证由浏览器 Cookie 保管，页面脚本读不到明文；退出或到期即失效。"
            value="浏览器 Cookie（HttpOnly）"
          />
        </AdvancedDetails>
      </div>

      <PasswordDialog open={passwordOpen()} onClose={() => setPasswordOpen(false)} />
      <ConfirmDialog
        open={logoutOpen()}
        title="确定退出 Kore 控制台？"
        message="退出后将清除本机会话并回到登录页；未提交的表单内容不会保留。"
        confirmText="确定退出"
        busy={logoutBusy()}
        onConfirm={() => void confirmLogout()}
        onCancel={() => setLogoutOpen(false)}
      />
    </SettingsSection>
  )
}

interface PasswordDialogProps {
  open: boolean
  onClose: () => void
}

function PasswordDialog(props: PasswordDialogProps) {
  const [current, setCurrent] = createSignal('')
  const [next, setNext] = createSignal('')
  const [confirm, setConfirm] = createSignal('')
  const [message, setMessage] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  const clearInputs = () => {
    setCurrent('')
    setNext('')
    setConfirm('')
  }

  const close = () => {
    if (busy()) return
    clearInputs()
    setMessage('')
    props.onClose()
  }

  async function submit() {
    if (busy()) return
    // G-30：错误只说规则，绝不回显输入内容。
    if (!current()) {
      setMessage('请先填写当前口令。')
      return
    }
    if (!next()) {
      setMessage('请填写新口令。')
      return
    }
    if (next().length < PASSWORD_MIN_LEN) {
      setMessage(`新口令至少 ${PASSWORD_MIN_LEN} 位，建议更长或用密码管理器生成。`)
      return
    }
    if (next() === current()) {
      setMessage('新口令不能和当前口令相同，请换一个。')
      return
    }
    if (next() !== confirm()) {
      setMessage('两次输入的新口令不一致，请再核对一次。')
      return
    }
    setBusy(true)
    setMessage('正在提交…')
    const result = await changePassword(ADMIN_USERNAME, current(), next())
    if (result.ok) {
      // 服务端已吊销全部会话；主壳自动切到登录页，本弹层随视图卸载。
      clearInputs()
      setBusy(false)
      props.onClose()
      return
    }
    setBusy(false)
    setMessage(result.message ?? '口令修改失败，请稍后重试')
  }

  return (
    <Modal
      open={props.open}
      title="修改管理员口令"
      size="md"
      class="settings-modal"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={close}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={close}>
            取消
          </button>
          <button type="button" class="btn kore-btn-danger" disabled={busy()} onClick={() => void submit()}>
            {busy() ? '提交中…' : '确认修改'}
          </button>
        </>
      }
    >
      <div class="settings-dialog">
        <ul class="settings-consequences">
          <li>当前及其它设备上已登录的页面会全部失效</li>
          <li>需要用新口令重新登录，旧口令立即作废</li>
          <li>口令只保存在内核里，页面不回显、也不写浏览器存储</li>
        </ul>
        <Field label="当前口令" required id="settings-pw-current">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="password"
              autocomplete="current-password"
              data-autofocus
              value={current()}
              onInput={(event) => setCurrent(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field
          label={`新口令（至少 ${PASSWORD_MIN_LEN} 位）`}
          required
          id="settings-pw-new"
          help="建议用密码管理器生成并保存；不要复用其它网站的密码。"
        >
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="password"
              autocomplete="new-password"
              value={next()}
              onInput={(event) => setNext(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label="确认新口令" required id="settings-pw-confirm">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="password"
              autocomplete="new-password"
              value={confirm()}
              onInput={(event) => setConfirm(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void submit()
                }
              }}
            />
          )}
        </Field>
        <Show when={message()}>
          <InlineStatus tone={busy() ? 'info' : 'err'}>{message()}</InlineStatus>
        </Show>
        <div class="settings-dialog-note">
          提交后如需取消，请等本次请求结束；请求进行中弹层不可关闭。
        </div>
      </div>
    </Modal>
  )
}
