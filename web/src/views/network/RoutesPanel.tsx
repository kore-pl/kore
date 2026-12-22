// 路由表：只读列表 + 添加 / 删除（都只生成执行计划；删默认路由必须二次确认）。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ConfirmDialog, ErrorState, Field, Loading, Table } from '../../components'
import type { TableColumn } from '../../components'
import PlanCard from './PlanCard'
import { call, isPluginMissing } from './api'
import type { Route, RouteListResult, ValidateResult, WriteResult } from './types'
import { Callout, Chip, Panel, PluginMissing, UnavailableCard } from './ui'

function isDefaultTarget(dst: string): boolean {
  return dst === 'default' || dst === '0.0.0.0/0' || dst === '::/0'
}

export default function RoutesPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<RouteListResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [plan, setPlan] = createSignal<WriteResult | null>(null)
  const [actionError, setActionError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [confirmDelete, setConfirmDelete] = createSignal<Route | null>(null)

  const [dst, setDst] = createSignal('')
  const [gateway, setGateway] = createSignal('')
  const [dev, setDev] = createSignal('')
  const [metric, setMetric] = createSignal('')
  const [persistent, setPersistent] = createSignal(false)
  const [formError, setFormError] = createSignal('')

  let controller: AbortController | null = null
  let disposed = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await call<RouteListResult>('routeList', {}, { signal: ctrl.signal })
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

  async function addRoute(): Promise<void> {
    if (busy()) return
    const target = dst().trim()
    const iface = dev().trim()
    if (!target || !iface) {
      setFormError('请填写目标网段与出接口。')
      return
    }
    setFormError('')
    setBusy(true)
    setActionError(null)
    try {
      await call<ValidateResult>('validate', {
        kind: 'cidr',
        value: isDefaultTarget(target) ? '0.0.0.0/0' : target,
      })
      const params: Record<string, unknown> = { dst: target, dev: iface, persistent: persistent() }
      if (gateway().trim()) params.gateway = gateway().trim()
      const metricValue = Number.parseInt(metric(), 10)
      if (Number.isFinite(metricValue) && metricValue > 0) params.metric = metricValue
      if (isDefaultTarget(target)) params.confirm = 'ui-confirm'
      const result = await call<WriteResult>('routeAdd', params)
      setPlan(result)
      await load()
    } catch (err) {
      setActionError(toApiError(err))
    } finally {
      setBusy(false)
    }
  }

  async function deleteRoute(route: Route): Promise<void> {
    if (busy()) return
    setBusy(true)
    setActionError(null)
    try {
      const params: Record<string, unknown> = { dst: route.dst }
      if (route.gateway) params.gateway = route.gateway
      if (route.dev) params.dev = route.dev
      if (route.metric) params.metric = route.metric
      if (route.default) params.confirm = 'ui-confirm'
      const result = await call<WriteResult>('routeDelete', params)
      setPlan(result)
      await load()
    } catch (err) {
      setActionError(toApiError(err))
    } finally {
      setBusy(false)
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

  const columns = (): TableColumn<Route>[] => [
    { key: 'dst', label: '目标', class: 'net-mono' },
    {
      key: 'gateway',
      label: '网关',
      render: (route) => <span class="net-mono">{route.gateway || '直连'}</span>,
    },
    {
      key: 'dev',
      label: '出接口',
      render: (route) => <span class="net-mono">{route.dev || '—'}</span>,
    },
    { key: 'metric', label: 'metric', align: 'right' },
    { key: 'protocol', label: '来源' },
    {
      key: 'type',
      label: '类型',
      render: (route) => (
        <Show when={route.default} fallback={<span>{route.type || 'unicast'}</span>}>
          <Chip tone="warn">默认路由</Chip>
        </Show>
      ),
    },
    {
      key: 'ops',
      label: '操作',
      render: (route) => (
        <button
          type="button"
          class="btn btn-ghost net-row-btn"
          disabled={busy()}
          onClick={() => {
            if (route.default) setConfirmDelete(route)
            else void deleteRoute(route)
          }}
        >
          删除
        </button>
      ),
    },
  ]

  return (
    <Panel
      title="路由表"
      meta={
        <Show when={data()}>
          {(list) => (
            <span>
              共 {list().count} 条
              {list().truncated ? '（已截断，仅显示前 2000 条）' : ''}
              {list().defaults.length ? ` · 默认路由 ${list().defaults.length} 条` : ''}
            </span>
          )}
        </Show>
      }
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在读取…' : '刷新'}
        </button>
      }
    >
      <Show when={actionError()}>
        {(err) => (
          <Callout tone="error" title="操作没有完成">
            <p>{err().message}</p>
            <Show when={err().hint}>
              <p>怎么办：{err().hint}</p>
            </Show>
            <code class="net-code">{err().code}</code>
          </Callout>
        )}
      </Show>

      <Show when={plan()}>{(result) => <PlanCard result={result()} onDismiss={() => setPlan(null)} />}</Show>

      <Switch>
        <Match when={error()}>
          {(err) =>
            isPluginMissing(err()) ? (
              <PluginMissing plugin="网络管理" />
            ) : (
              <ErrorState
                title="读取路由表失败"
                message={err().message}
                hint={err().hint ?? '请确认 kore 服务在运行、网络插件已启用；容器或精简系统需要 iproute2。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在读取路由表" />
        </Match>
        <Match when={data()}>
          {(list) => (
            <Show
              when={list().available}
              fallback={
                <UnavailableCard
                  title="路由表不可用"
                  error={list().error}
                  code={list().error_code}
                  hint={list().hint}
                  onRetry={() => void load()}
                />
              }
            >
              <Table
                columns={columns()}
                rows={list().routes}
                caption={`本机路由表（${list().routes.length} 条）`}
                empty={<span class="kore-table-empty-text">没有路由记录。</span>}
              />

              <details class="net-details net-route-add">
                <summary>添加路由（只生成计划）</summary>
                <div class="net-form-grid">
                  <Field label="目标网段" help="如 10.0.0.0/8；默认路由写 default。" required>
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        placeholder="10.0.0.0/8 或 default"
                        value={dst()}
                        onInput={(event) => setDst(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field label="下一跳网关" help="直连路由可留空。">
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        placeholder="192.168.1.1"
                        value={gateway()}
                        onInput={(event) => setGateway(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field label="出接口" help="如 enp5s0（必须是现有网卡）。" required>
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        placeholder="enp5s0"
                        value={dev()}
                        onInput={(event) => setDev(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field label="metric" help="留空 = 默认；越小优先级越高。">
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="number"
                        min="0"
                        value={metric()}
                        onInput={(event) => setMetric(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                </div>
                <label class="net-check-row">
                  <input
                    type="checkbox"
                    checked={persistent()}
                    onChange={(event) => setPersistent(event.currentTarget.checked)}
                  />
                  <span>重启后保留（计划里附持久化写法）</span>
                </label>
                <Show when={formError()}>
                  <p class="net-form-error" role="alert">
                    {formError()}
                  </p>
                </Show>
                <div class="net-form-ops">
                  <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void addRoute()}>
                    {busy() ? '正在生成…' : '生成添加计划'}
                  </button>
                </div>
              </details>
            </Show>
          )}
        </Match>
      </Switch>

      <ConfirmDialog
        open={confirmDelete() !== null}
        title="删除默认路由？"
        message="默认路由是所有非本网段流量的唯一出口：删除后远程管理连接会立即中断，且无法从网络侧恢复（需要带外 / 本地控制台）。"
        detail={`即将删除：${confirmDelete()?.dst ?? ''}${confirmDelete()?.gateway ? ` via ${confirmDelete()?.gateway}` : ''}。确认后只会生成执行计划，不会自动删除。`}
        tone="danger"
        confirmText="生成删除计划"
        busy={busy()}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          const target = confirmDelete()
          setConfirmDelete(null)
          if (target) void deleteRoute(target)
        }}
      />
    </Panel>
  )
}
