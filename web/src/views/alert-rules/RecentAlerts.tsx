// 最近告警（只读）：核对「测试触发」是否真的写进了告警中心。
// 契约 GET /api/v1/alerts?limit=8 → { alerts, count, unread, limit }（AlertView 见 types.ts）。
// 不轮询：挂载读一次，用户点「刷新」再读；卸载 abort 在途请求。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { apiGet, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { fmtShort, severityLabel, sourceLabel } from './types'
import type { AlertListBody, AlertView } from './types'

export default function RecentAlerts() {
  const [alerts, setAlerts] = createSignal<AlertView[]>([])
  const [unread, setUnread] = createSignal(0)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)

  let controller: AbortController | null = null
  let disposed = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    setError(null)
    try {
      const data = await apiGet<AlertListBody>('/api/v1/alerts?limit=8', { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setAlerts(Array.isArray(data.alerts) ? data.alerts : [])
      setUnread(Number(data.unread) || 0)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  return (
    <section class="panel ar-panel" aria-label="最近告警">
      <div class="panel-head">
        <span class="panel-title">
          最近告警
          <Show when={unread() > 0}>
            <span class="ar-unread">{unread()} 条未读</span>
          </Show>
        </span>
        <div class="panel-meta actions">
          <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
            {loading() ? '读取中…' : '刷新'}
          </button>
        </div>
      </div>
      <div class="ar-panel-body">
        <Show when={!loading()} fallback={<Loading label="正在读取告警中心" inline />}>
          <Show
            when={!error()}
            fallback={
              <Show
                when={error()?.status !== 501}
                fallback={
                  <p class="ar-muted">
                    告警中心后端未装配（HTTP 501）：本环境没有告警历史可读，测试触发也会被拒绝。
                  </p>
                }
              >
                <ErrorState
                  compact
                  title="告警历史读取失败"
                  message={error()?.message}
                  hint="请确认服务正在运行；权限不足时请用管理员账号登录。"
                  code={error()?.code}
                  onRetry={() => void load()}
                />
              </Show>
            }
          >
            <Show
              when={alerts().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="还没有告警记录"
                  description="内核检查点产生的告警与这里的测试触发都会出现在这里。"
                  actionText="重新检查"
                  onAction={() => void load()}
                />
              }
            >
              <ul class="ar-alert-list">
                <For each={alerts()}>
                  {(alert) => (
                    <li class={['ar-alert', `is-${alert.severity}`]}>
                      <span class="ar-alert-dot" aria-hidden="true" />
                      <div class="ar-alert-main">
                        <div class="ar-alert-line">
                          <span class="ar-alert-sev">{severityLabel(alert.severity)}</span>
                          <span class="ar-alert-title">{alert.title}</span>
                          <Show when={alert.count > 1}>
                            <span class="ar-alert-count">×{alert.count}</span>
                          </Show>
                          <Show when={!alert.seen}>
                            <span class="ar-alert-new">未读</span>
                          </Show>
                        </div>
                        <p class="ar-alert-meta">
                          {sourceLabel(alert.source)} · {fmtShort(alert.ts)}
                          <Show when={alert.detail}>
                            <span class="ar-alert-detail">{alert.detail}</span>
                          </Show>
                        </p>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  )
}
