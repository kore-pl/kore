// 监听端口：只读列表 + 暴露面摘要；「核对放行」跳到防火墙视图（本页不重复读防火墙）。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ErrorState, Loading, Table } from '../../components'
import type { TableColumn } from '../../components'
import { call, isPluginMissing, listenerScopeLabel } from './api'
import type { Listener, PortListenResult } from './types'
import { Chip, Panel, PluginMissing, UnavailableCard } from './ui'

export default function PortsPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<PortListenResult | null>(null)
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
      const result = await call<PortListenResult>('portListen', {}, { signal: ctrl.signal })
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

  createEffect(
    () => props.refreshTick,
    () => void load(),
    { defer: true },
  )

  // 跳防火墙视图核对放行状态：与旧版同一 hash 形状（section + port 提示）。
  function gotoFirewall(port: Listener): void {
    window.location.hash = `#/security/network?section=firewall&port=${port.port}`
  }

  const columns = (): TableColumn<Listener>[] => [
    { key: 'port', label: '端口', class: 'net-mono', align: 'right' },
    { key: 'proto', label: '协议', render: (item) => item.proto.toUpperCase() },
    { key: 'address', label: '监听地址', class: 'net-mono' },
    {
      key: 'scope',
      label: '暴露面',
      render: (item) => (
        <Chip tone={item.exposed ? 'warn' : 'na'}>{listenerScopeLabel(item.scope, item.exposed)}</Chip>
      ),
    },
    { key: 'iface', label: '归属网卡', class: 'net-mono' },
    { key: 'process', label: '进程' },
    { key: 'pid', label: 'PID', class: 'net-mono', align: 'right' },
    {
      key: 'ops',
      label: '操作',
      render: (item) => (
        <button type="button" class="btn btn-ghost net-row-btn" onClick={() => gotoFirewall(item)}>
          核对放行
        </button>
      ),
    },
  ]

  return (
    <Panel
      title="监听端口"
      meta={
        <Show when={data()}>
          {(result) => (
            <span>
              监听总数 {result().count} · 对外暴露 {result().exposed_count}
            </span>
          )}
        </Show>
      }
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在扫描…' : '重新扫描'}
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
                title="读取监听端口失败"
                message={err().message}
                hint={err().hint ?? '请确认 kore 服务在运行、网络插件已启用；读取进程归属通常需要更高权限。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在读取监听端口" />
        </Match>
        <Match when={data()}>
          {(result) => (
            <Show
              when={result().available}
              fallback={
                <UnavailableCard
                  title="监听端口不可用"
                  error={result().error}
                  code={result().error_code}
                  hint={result().hint}
                  onRetry={() => void load()}
                />
              }
            >
              <div class="net-port-summary">
                <Chip tone="info">监听 {result().count} 条</Chip>
                <Chip tone={result().exposed_count > 0 ? 'warn' : 'ok'}>
                  对外暴露 {result().exposed_count} 条
                </Chip>
                <Show when={result().truncated}>
                  <Chip tone="warn">已截断（上限 2000 条）</Chip>
                </Show>
                <Show when={!result().attributable}>
                  <span class="net-port-hint">
                    进程列不完整：低权下只能看到同 uid 的进程（这是 ss 的限制，不代表端口无人监听）
                  </span>
                </Show>
              </div>
              <Table
                columns={columns()}
                rows={result().listeners}
                caption="本机监听套接字（对公网暴露的排在前面）"
                empty={<span class="kore-table-empty-text">没有监听端口。</span>}
              />
              <p class="net-field-hint">
                「核对放行」会跳到防火墙视图并带上端口提示；本页不重复读取防火墙规则，避免两处口径漂移。
              </p>
            </Show>
          )}
        </Match>
      </Switch>
    </Panel>
  )
}
