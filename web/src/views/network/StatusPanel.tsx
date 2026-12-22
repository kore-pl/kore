// 连通性自检：默认网关 / DNS 解析 / 外网连通（network.netStatus，只读探测）。
// 进页查一次，用户点刷新再查；不轮询（G-19）。切走时中止在途请求。
import { For, Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { call, isPluginMissing, managementSourceLabel, probeMethodLabel } from './api'
import type { NetStatusResult } from './types'
import { Callout, Chip, Panel, PluginMissing, UnavailableCard } from './ui'

export default function StatusPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<NetStatusResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)

  let controller: AbortController | null = null
  let disposed = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await call<NetStatusResult>('netStatus', {}, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setData(result)
      setError(null)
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

  // 页头「刷新」：refreshTick 变化时重查（跳过首次，挂载已查过一次）。
  createEffect(
    () => props.refreshTick,
    () => void load(),
    { defer: true },
  )

  return (
    <Panel
      title="连通性自检"
      meta={<span>默认网关 · DNS 解析 · 外网连通（只读）</span>}
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在自检…' : '重新自检'}
        </button>
      }
    >
      <Switch>
        <Match when={error()}>
          {(err) =>
            isPluginMissing(err()) ? (
              <PluginMissing plugin="网络管理" />
            ) : (
              <ErrorState
                title="连通性自检失败"
                message={err().message}
                hint={err().hint ?? '请确认 kore 服务在运行、网络插件已启用，然后重试。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在探测网关、DNS 与外网连通性" />
        </Match>
        <Match when={!data() && !loading() && !error()}>
          <Callout tone="warn" title="还没有探测结果">
            <p>本机网络状态暂时读不到。点「重新自检」再试一次。</p>
            <button type="button" class="btn" onClick={() => void load()}>
              重新自检
            </button>
          </Callout>
        </Match>
        <Match when={data()}>
          {(result) => (
            <Show
              when={result().available}
              fallback={
                <UnavailableCard
                  title="连通性自检不可用"
                  error={result().error}
                  code={result().error_code}
                  hint={result().hint}
                  onRetry={() => void load()}
                />
              }
            >
              <div class="net-status-top">
                <StatusDot
                  tone={result().failed === 0 ? 'ok' : result().failed > 0 ? 'warn' : 'na'}
                  label={result().failed === 0 ? '全部正常' : `${result().failed} 项异常`}
                />
                <Show when={result().degraded > 0}>
                  <Chip tone="warn">{result().degraded} 项降级</Chip>
                </Show>
                <Chip tone="ok">{result().healthy} 项正常</Chip>
                <p class="net-status-summary">{result().summary || '—'}</p>
              </div>

              <ul class="net-checks">
                <For each={result().checks}>
                  {(check) => (
                    <li class={['net-check', check.ok ? 'is-ok' : 'is-fail']}>
                      <span class="net-check-mark" aria-hidden="true">
                        {check.ok ? '✓' : '✗'}
                      </span>
                      <div class="net-check-body">
                        <div class="net-check-line">
                          <span class="net-check-label">{check.label}</span>
                          <Chip tone={check.ok ? 'ok' : 'warn'}>{check.ok ? '通过' : '失败'}</Chip>
                        </div>
                        <Show when={check.detail}>
                          <p class="net-check-detail">{check.detail}</p>
                        </Show>
                        <p class="net-check-meta">
                          {check.target ? `目标 ${check.target}` : '无目标'}
                          {' · '}方式 {probeMethodLabel(check.method)}
                          {check.latency_ms >= 0 ? ` · ${check.latency_ms} ms` : ''}
                        </p>
                      </div>
                    </li>
                  )}
                </For>
              </ul>

              <Callout tone="info">
                <p>
                  管理网卡：
                  {result().management_iface || '未判定'}
                  {result().management_iface
                    ? `（依据：${managementSourceLabel(result().management_source)}）`
                    : '（改地址或停用任何网卡都会按更高风险处理）'}
                </p>
                <p>自检只做只读探测，不会修改任何网络配置。</p>
              </Callout>
            </Show>
          )}
        </Match>
      </Switch>
    </Panel>
  )
}
