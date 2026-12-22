// 此 key 对应旧模块 web/dns.js。
// DNS 解析：解析状态、服务管理（启停 / 重启 / 升级计划）、即时查询、区域与记录、
// 增删记录（BIND9 动态更新）、重新加载。插件未安装时只给可操作空态；
// 无 DNS 服务 / 无 root 权限时按真实原因说明，不伪造成功。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import Tabs from '../../components/Tabs'
import QueryPanel from './QueryPanel'
import ReloadPanel from './ReloadPanel'
import ServicePanel from './ServicePanel'
import StatusPanel from './StatusPanel'
import WritePanel from './WritePanel'
import ZonesPanel from './ZonesPanel'
import { call, isPluginMissing } from './api'
import type { StatusResult, WriteSeed } from './types'
import './dns.css'

const TABS = [
  { id: 'status', label: '解析状态' },
  { id: 'service', label: '服务管理' },
  { id: 'query', label: '即时查询' },
  { id: 'zones', label: '区域与记录' },
  { id: 'write', label: '增删记录' },
  { id: 'maintenance', label: '重新加载' },
]

export default function DnsView() {
  const [status, setStatus] = createSignal<StatusResult | null>(null)
  const [statusError, setStatusError] = createSignal<ApiError | null>(null)
  const [statusLoading, setStatusLoading] = createSignal(true)
  const [tab, setTab] = createSignal('status')
  const [refreshTick, setRefreshTick] = createSignal(0)
  // 区域记录里的「改值 / 删除」把表单预填好并切到「增删记录」。
  const [writeSeed, setWriteSeed] = createSignal<WriteSeed | null>(null)

  let controller: AbortController | null = null
  let disposed = false

  async function loadStatus(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setStatusLoading(true)
    try {
      const result = await call<StatusResult>('status', {}, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setStatus(result)
      setStatusError(null)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setStatusError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setStatusLoading(false)
    }
  }

  function editRecord(seed: WriteSeed): void {
    setWriteSeed(seed)
    setTab('write')
  }

  onSettled(() => {
    void loadStatus()
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  createEffect(
    () => refreshTick(),
    () => void loadStatus(),
    { defer: true },
  )

  const pluginMissing = () => statusError() !== null && isPluginMissing(statusError())
  // 首次探测未回来前不挂载面板：避免插件未装时每个面板各报一次错。
  const probing = () => statusLoading() && !status() && !statusError()

  return (
    <section class="dns-view">
      <header class="dns-hero">
        <div class="dns-hero-text">
          <p class="dns-eyebrow">安全 · 网络边界</p>
          <h1 class="dns-title">DNS 解析</h1>
          <p class="dns-lede">查看本机 DNS 服务与区域记录，并直接查询任意域名的解析结果。</p>
        </div>
        <div class="dns-hero-actions">
          <a class="btn" href="#/store/plugins">
            DNS 设置
          </a>
          <button
            type="button"
            class="btn"
            onClick={() => {
              setRefreshTick(refreshTick() + 1)
              void loadStatus()
            }}
          >
            刷新全部
          </button>
        </div>
      </header>

      <Show
        when={!pluginMissing()}
        fallback={
          <EmptyState
            title="还没有安装或启用 DNS 插件"
            description="这个页面的能力由 DNS 插件提供：安装并启用后，状态、区域与记录会自动出现。"
            actionText="去插件管理"
            href="#/store/plugins"
          />
        }
      >
        <Show when={!probing()} fallback={<Loading label="正在检测 DNS 插件" />}>
          <Tabs
            tabs={TABS}
            active={tab()}
            onChange={setTab}
            ariaLabel="DNS 解析分区"
            idPrefix="dns-view"
            class="dns-tabs"
          >
            <div class="dns-body">
              <Switch>
                <Match when={tab() === 'status'}>
                  <StatusPanel
                    status={status()}
                    error={statusError()}
                    loading={statusLoading()}
                    onRetry={() => void loadStatus()}
                  />
                </Match>
                <Match when={tab() === 'service'}>
                  <ServicePanel status={status()} onChanged={() => void loadStatus()} />
                </Match>
                <Match when={tab() === 'query'}>
                  <QueryPanel />
                </Match>
                <Match when={tab() === 'zones'}>
                  <ZonesPanel refreshTick={refreshTick()} onEdit={editRecord} />
                </Match>
                <Match when={tab() === 'write'}>
                  <WritePanel seed={writeSeed()} />
                </Match>
                <Match when={tab() === 'maintenance'}>
                  <ReloadPanel />
                </Match>
              </Switch>
            </div>
          </Tabs>
        </Show>
      </Show>
    </section>
  )
}
