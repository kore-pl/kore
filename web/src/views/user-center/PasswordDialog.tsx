// 修改管理员口令弹层：前端强度提示 + 就地校验；成功后服务端吊销全部会话（含当前），
// 主壳据 auth store 自动回到登录页，所以这里只需要关闭弹层。
import { Show, createSignal } from 'solid-js'
import { Field, Modal } from '../../components'
import { t } from '../../i18n'
import { changePassword } from '../../store/auth'
import { ADMIN_USERNAME, PASSWORD_MIN_LEN, passwordStrength } from './meta'

export interface PasswordDialogProps {
  open: boolean
  onClose: () => void
}

export default function PasswordDialog(props: PasswordDialogProps) {
  const [current, setCurrent] = createSignal('')
  const [next, setNext] = createSignal('')
  const [confirm, setConfirm] = createSignal('')
  const [message, setMessage] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  const strength = () => passwordStrength(next())

  function clear(): void {
    setCurrent('')
    setNext('')
    setConfirm('')
    setMessage('')
  }

  function close(): void {
    if (busy()) return
    clear()
    props.onClose()
  }

  async function submit(): Promise<void> {
    if (busy()) return
    // G-30：错误只说规则，绝不回显输入内容。
    if (!current()) {
      setMessage('请先填写当前口令。')
      return
    }
    if (next().length < PASSWORD_MIN_LEN) {
      setMessage(`新口令至少 ${PASSWORD_MIN_LEN} 位，建议 14 位以上并混用大小写、数字与符号。`)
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
    setMessage('正在校验并保存…')
    const result = await changePassword(ADMIN_USERNAME, current(), next())
    if (result.ok) {
      clear()
      setBusy(false)
      props.onClose()
      return
    }
    setBusy(false)
    setMessage(result.message ?? '口令没有改动，请检查当前口令是否正确。')
  }

  return (
    <Modal
      open={props.open}
      title="修改管理员口令"
      size="md"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={close}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
            {busy() ? '正在保存…' : '保存新口令'}
          </button>
        </>
      }
    >
      <div class="uc-dialog">
        <ul class="uc-consequences">
          <li>修改后所有已登录的页面（含当前这台）都会失效，需要用新口令重新登录</li>
          <li>新口令只保存在内核里，页面不回显、也不写浏览器存储</li>
          <li>至少 {PASSWORD_MIN_LEN} 位，建议 14 位以上并混用大小写、数字与符号</li>
        </ul>

        <Field label="当前口令" required>
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="password"
              autocomplete="current-password"
              value={current()}
              onInput={(event) => setCurrent(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label={`新口令（至少 ${PASSWORD_MIN_LEN} 位）`} required>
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

        <div class="uc-meter" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <i class={{ 'is-on': index < strength().score, [`is-${strength().tone}`]: index < strength().score }} />
          ))}
        </div>
        <p class="uc-meter-hint">
          新口令强度：
          <span class={`uc-tone-${strength().tone}`}>{strength().label}</span>
        </p>

        <Field label="再输一次新口令" required>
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
          <p class="uc-inline is-err" role="alert">
            {message()}
          </p>
        </Show>
      </div>
    </Modal>
  )
}
