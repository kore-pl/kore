// 网卡与地址：网卡卡片（状态 / 地址 / 流量）+ 改地址抽屉 + 启停（只生成计划）。
import { For, Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ConfirmDialog, EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import { formatBytes } from '../../utils/format'
import AddressDrawer from './AddressDrawer'
import PlanCard from './PlanCard'
import {
  backendLabel,
  call,
  ifaceStateLabel,
  ifaceStateTone,
  isPluginMissing,
  managementSourceLabel,
} from './api'
import type { Iface, IfaceListResult, WriteResult } from './types'
import { Callout, Chip, KvGrid, Panel, PluginMissing, UnavailableCard } from './ui'
import type { KvRow } from './ui'

function ifaceRows(iface: Iface): KvRow[] {
  const rows: KvRow[] = [
    { label: 'MAC', value: iface.mac || '—', mono: true },
    { label: 'MTU', value: String(iface.mtu) },
    { label: 'IPv4', value: iface.ipv4.length ? iface.ipv4.join('、') : '—', mono: true },
    { label: 'IPv6', value: iface.ipv6.length ? iface.ipv6.join('、') : '—', mono: true },
    {
      label: '网关',
      value: iface.gateway || (iface.default_route ? '（默认路由但无网关）' : '—'),
      mono: true,
    },
  ]
  if (iface.traffic) {
    rows.push({
      label: '流量',
      value: `收 ${formatBytes(iface.traffic.rx_bytes)} / 发 ${formatBytes(iface.traffic.tx_bytes)}`,
      mono: true,
    })
    if (iface.traffic.rx_errors || iface.traffic.tx_errors) {
      rows.push({
        label: '错误包',
        value: `收 ${iface.traffic.rx_errors} / 发 ${iface.traffic.tx_errors}`,
      })
    }
  } else {
    rows.push({ label: '流量', value: '不可读（sysfs 无权限或非 Linux）' })
  }
  return rows
}

export default function IfacesPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<IfaceListResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [selected, setSelected] = createSignal<Iface | null>(null)
  const [plan, setPlan] = createSignal<WriteResult | null>(null)
  const [actionError, setActionError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [confirmDown, setConfirmDown] = createSignal<Iface | null>(null)

  let controller: AbortController | null = null
  let disposed = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await call<IfaceListResult>('ifaceList', {}, { signal: ctrl.signal })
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

  async function switchIface(iface: Iface, up: boolean): Promise<void> {
    if (busy()) return
    setBusy(true)
    setActionError(null)
    try {
      const params: Record<string, unknown> = { iface: iface.name }
      if (!up) {
        params.confirm = 'ui-confirm'
        // 判不出管理网卡时后端要求显式 force；用户已在确认框里读过风险。
        if (!data()?.management_iface) params.force = true
      }
      const result = await call<WriteResult>(up ? 'ifaceUp' : 'ifaceDown', params)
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

  const downTarget = () => confirmDown()
  const downIsManagement = () => downTarget()?.management === true
  const managementUnknown = () => !data()?.management_iface

  return (
    <Panel
      title="网卡与地址"
      meta={
        <Show when={data()}>
          {(list) => (
            <span>
              {backendLabel(list().backend)}
              {list().management_iface
                ? ` · 管理网卡 ${list().management_iface}（${managementSourceLabel(list().management_source)}）`
                : ' · 管理网卡未判定（改地址 / 停用按更高风险处理）'}
            </span>
          )}
        </Show>
      }
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在探测…' : '重新探测'}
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

      <Show when={plan()}>
        {(result) => <PlanCard result={result()} onDismiss={() => setPlan(null)} />}
      </Show>

      <Switch>
        <Match when={error()}>
          {(err) =>
            isPluginMissing(err()) ? (
              <PluginMissing plugin="网络管理" />
            ) : (
              <ErrorState
                title="读取网卡失败"
                message={err().message}
                hint={err().hint ?? '请确认 kore 服务在运行、网络插件已启用；容器或精简系统需要 iproute2。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在读取网卡、地址与流量" />
        </Match>
        <Match when={data()}>
          {(list) => (
            <Show
              when={list().available}
              fallback={
                <UnavailableCard
                  title="网卡探测不可用"
                  error={list().error}
                  code={list().error_code}
                  hint={list().hint}
                  onRetry={() => void load()}
                />
              }
            >
              <Show when={list().backend_detail}>
                <p class="net-field-hint">后端探测：{list().backend_detail}</p>
              </Show>
              <Show
                when={list().ifaces.length > 0}
                fallback={
                  <EmptyState
                    title="没有检测到网卡"
                    description="容器或精简系统常见：确认已安装 iproute2，且 /sys/class/net 可读。"
                    actionText="重新探测"
                    onAction={() => void load()}
                  />
                }
              >
                <div class="net-iface-grid">
                  <For each={list().ifaces}>
                    {(iface) => (
                      <article
                        class={[
                          'net-iface',
                          { 'is-management': iface.management, 'is-loopback': iface.loopback },
                        ]}
                      >
                        <header class="net-iface-head">
                          <span class="net-iface-name">{iface.name}</span>
                          <StatusDot
                            tone={ifaceStateTone(iface.state)}
                            label={ifaceStateLabel(iface.state, iface.oper_state)}
                          />
                          <Show when={iface.management}>
                            <Chip tone="warn">当前管理网卡</Chip>
                          </Show>
                          <Show when={iface.loopback}>
                            <Chip tone="na">回环</Chip>
                          </Show>
                        </header>
                        <KvGrid rows={ifaceRows(iface)} class="net-iface-kv" />
                        <div class="net-iface-ops">
                          <button type="button" class="btn" onClick={() => setSelected(iface)}>
                            配置地址
                          </button>
                          <button
                            type="button"
                            class="btn"
                            disabled={busy()}
                            onClick={() => {
                              if (iface.state === 'up') setConfirmDown(iface)
                              else void switchIface(iface, true)
                            }}
                          >
                            {iface.state === 'up' ? '停用' : '启用'}
                          </button>
                        </div>
                      </article>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          )}
        </Match>
      </Switch>

      <Show when={selected()}>
        {(iface) => (
          <AddressDrawer
            iface={iface()}
            managementIface={data()?.management_iface ?? ''}
            managementSource={data()?.management_source ?? ''}
            onClose={() => setSelected(null)}
            onPlan={(result) => setPlan(result)}
          />
        )}
      </Show>

      <ConfirmDialog
        open={downTarget() !== null}
        title={`停用网卡「${downTarget()?.name ?? ''}」？`}
        message={
          downIsManagement()
            ? '这张网卡承载当前管理连接：停用会立即失去远程访问，只能到机器前或用带外管理恢复。'
            : managementUnknown()
              ? '无法判定管理网卡，停用任何网卡都按可能切断管理连接处理。'
              : '停用会中断经由这张网卡的所有连接；如果它是唯一出口，影响等同断网。'
        }
        detail="确认后只会生成执行计划（含备份、回读校验与回滚命令），不会自动停用网卡。"
        confirmText="生成停用计划"
        busy={busy()}
        onCancel={() => setConfirmDown(null)}
        onConfirm={() => {
          const target = downTarget()
          setConfirmDown(null)
          if (target) void switchIface(target, false)
        }}
      />
    </Panel>
  )
}
