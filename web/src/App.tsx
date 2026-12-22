// 根组件：按会话状态分流（加载 / 错误 / 未登录 / 已登录）。
// - 200 → Shell（已登录控制台）
// - 401 → Login（登录表单；全局 401 由 store/auth.ts 清会话后回到这里）
// - 网络错误 → 可重试的错误态
// 登录后的改密提示横幅（X-Kore-Password-Hint）不阻断操作，关闭后本会话不再出现。
import { Show, createSignal } from 'solid-js'
import { authed as isAuthed, initError, initSession, passwordHint, sessionReady } from './store/auth'
import { ErrorState, Loading } from './components'
import Shell from './Shell'
import Login from './views/Login'

const HINT_DISMISS_KEY = 'kore.passwordHintDismissed'

function readHintDismissed(): boolean {
  try {
    return sessionStorage.getItem(HINT_DISMISS_KEY) === '1'
  } catch {
    return false // 隐私模式 / 禁用存储：只在本次渲染生命周期内记住
  }
}

export default function App() {
  initSession()

  const [hintDismissed, setHintDismissed] = createSignal(readHintDismissed())
  const dismissHint = () => {
    setHintDismissed(true)
    try {
      sessionStorage.setItem(HINT_DISMISS_KEY, '1')
    } catch {
      // 存不进去也要让本次会话关掉横幅
    }
  }

  return (
    <div class="kore-app">
      <Show when={!sessionReady()}>
        <Loading minHeight="60dvh" label="正在连接 Kore 服务" />
      </Show>

      <Show when={sessionReady()}>
        <Show when={initError()}>
          <div class="app-init-error">
            <ErrorState
              title="无法连接到 Kore 服务"
              message={initError() ?? ''}
              hint="请确认 Kore 服务正在运行、地址可访问，然后重试。"
              onRetry={() => void initSession(true)}
            />
          </div>
        </Show>

        <Show when={isAuthed()}>
          <Shell>
            <Show when={passwordHint() && !hintDismissed()}>
              <div class="app-password-hint" role="status">
                <span class="app-password-hint-text">你正在使用初始口令，建议尽快修改密码。</span>
                <a class="app-password-hint-link" href="#/settings/user-center">
                  去修改
                </a>
                <button
                  type="button"
                  class="app-password-hint-close"
                  aria-label="关闭提示"
                  title="关闭提示"
                  onClick={dismissHint}
                >
                  ×
                </button>
              </div>
            </Show>
          </Shell>
        </Show>

        <Show when={!isAuthed() && !initError()}>
          <Login />
        </Show>
      </Show>
    </div>
  )
}
