// 此 key 对应旧模块 web/firewall.js。
// 防火墙视图：状态与启停、端口规则、IP 名单与防爆破、端口转发、规则测试、导入导出。
// 契约全部来自 kore-plugin-firewall 的 info.json 与 internal/fwop 结果结构；
// 插件未安装给可操作空态，available=false 时只读降级并说明怎么提权，不伪造成功。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Tabs from '../../components/Tabs'
import type { TabItem } from '../../components/Tabs'
import { t } from '../../i18n'
import { firewallApi } from './api'
import type { FirewallStatus } from './types'
import StatusPanel from './StatusPanel'
import RulesPanel from './RulesPanel'
import IpPanel from './IpPanel'
import ForwardPanel from './ForwardPanel'
import RuleTestPanel from './RuleTestPanel'
import TransferPanel from './TransferPanel'
import './firewall.css'

const TABS: TabItem[] = [
  { id: 'overview', label: '概览' },
  { id: 'rules', label: '端口规则' },
  { id: 'ip', label: 'IP 名单' },
  { id: 'forward', label: '端口转发' },
  { id: 'test', label: '规则测试' },
  { id: 'transfer', label: '导入导出' },
]

function isMissingPlugin(err: ApiError): boolean {
  return err.code === 'E_NOTFOUND' || err.status === 404
}

export default function FirewallView() {
  const [status, setStatus] = createSignal<FirewallStatus | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [missing, setMissing] = createSignal(false)
  const [tab, setTab] = createSignal('overview')
  const [generation, setGeneration] = createSignal(0)
  let disposed = false

  async function loadStatus() {
    setLoading(true)
    setError(null)
    try {
      const result = await firewallApi.status()
      if (disposed) return
      setMissing(false)
      setStatus(result)
    } catch (err) {
      if (disposed) return
      const apiError = err as ApiError
      if (isMissingPlugin(apiError)) {
        setMissing(true)
        setStatus(null)
      } else {
        setError(apiError)
      }
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void loadStatus()
    return () => {
      disposed = true
    }
  })

  // 防火墙可写 = 后端探测成功且是 ufw；iptables 只读，none 不可用。
  const canWrite = () => !!status()?.available && status()?.backend === 'ufw'
  // IP 名单 / 端口转发走 kore 自有 nft 表，不依赖 ufw，但仍需要 root 才能下发。
  const canAdmin = () => !!status()?.available

  function bump() {
    setGeneration((value) => value + 1)
  }

  return (
    <div class="fw-view">
      <header class="fw-view-head">
        <div class="fw-view-heading">
          <span class="fw-eyebrow">安全 · 网络防护</span>
          <h1 class="fw-title">{t('nav.firewall', undefined, '防火墙')}</h1>
          <p class="fw-sub">查看系统防火墙与规则；放行/拒绝端口、IP 名单与转发都先预览真实命令，确认后才执行。</p>
        </div>
        <button type="button" class="btn btn-ghost fw-head-refresh" onClick={() => void loadStatus()}>
          刷新状态
        </button>
      </header>

      <Show when={missing()}>
        <EmptyState
          title="还没有安装防火墙插件"
          description="防火墙、IP 名单与端口转发都由「防火墙」插件提供；安装后本页会自动就绪。"
          actionText="去软件商店安装"
          href="#/store"
        />
      </Show>

      <Show when={!missing()}>
        <Tabs tabs={TABS} active={tab()} onChange={(id) => setTab(id)} ariaLabel="防火墙分区">
          <Switch>
            <Match when={tab() === 'overview'}>
              <StatusPanel status={status()} loading={loading()} error={error()} onReload={() => void loadStatus()} onChanged={() => {
                void loadStatus()
                bump()
              }} />
            </Match>
            <Match when={tab() === 'rules'}>
              <RulesPanel canWrite={canWrite()} backend={status()?.backend ?? ''} generation={generation()} onChanged={bump} />
            </Match>
            <Match when={tab() === 'ip'}>
              <IpPanel canWrite={canAdmin()} generation={generation()} />
            </Match>
            <Match when={tab() === 'forward'}>
              <ForwardPanel canWrite={canAdmin()} generation={generation()} onChanged={bump} />
            </Match>
            <Match when={tab() === 'test'}>
              <RuleTestPanel />
            </Match>
            <Match when={tab() === 'transfer'}>
              <TransferPanel onImported={bump} />
            </Match>
          </Switch>
        </Tabs>
      </Show>
    </div>
  )
}
