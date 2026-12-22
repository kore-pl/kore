// 此 key 对应旧模块 web/network.js。
// 网络管理：连通性自检、网卡与地址、路由、系统 DNS、监听端口、变更记录。
// 写操作只生成执行计划（原值→新值→备份→应用→回读→回滚），不自动改网络；
// 插件未安装 / 无权限时给可操作空态或真实原因，不伪造成功。
import { Match, Switch, createSignal } from 'solid-js'
import { EmptyState, Tabs } from '../../components'
import ChangesPanel from './ChangesPanel'
import DnsConfigPanel from './DnsConfigPanel'
import IfacesPanel from './IfacesPanel'
import PortsPanel from './PortsPanel'
import RoutesPanel from './RoutesPanel'
import StatusPanel from './StatusPanel'
import './network.css'

const TABS = [
  { id: 'status', label: '连通性' },
  { id: 'ifaces', label: '网卡与地址' },
  { id: 'routes', label: '路由' },
  { id: 'dns', label: '系统 DNS' },
  { id: 'ports', label: '监听端口' },
  { id: 'changes', label: '变更记录' },
]

export default function NetworkView() {
  const [tab, setTab] = createSignal('status')
  // 页头「刷新」用递增令牌通知各面板重查；各面板自己负责请求与卸载中止。
  const [refreshTick, setRefreshTick] = createSignal(0)

  return (
    <section class="net-view">
      <header class="net-hero">
        <div class="net-hero-text">
          <p class="net-eyebrow">安全 · 网络边界</p>
          <h1 class="net-title">网络管理</h1>
          <p class="net-lede">
            查看本机网卡、地址、路由、DNS 与监听端口，并对网络配置生成可复核的变更计划（含备份、回读校验与回滚）。
            写操作不会自动执行。
          </p>
        </div>
        <div class="net-hero-actions">
          <button type="button" class="btn" onClick={() => setRefreshTick(refreshTick() + 1)}>
            刷新全部
          </button>
        </div>
      </header>

      <Tabs
        tabs={TABS}
        active={tab()}
        onChange={setTab}
        ariaLabel="网络管理分区"
        idPrefix="net-view"
        class="net-tabs"
      >
        <div class="net-body">
          <Switch
            fallback={
              <EmptyState
                title="这个网络分区没有内容"
                description="分区可能已被重命名，或链接已过期；回到连通性自检继续。"
                actionText="回到连通性"
                onAction={() => setTab('status')}
              />
            }
          >
            <Match when={tab() === 'status'}>
              <StatusPanel refreshTick={refreshTick()} />
            </Match>
            <Match when={tab() === 'ifaces'}>
              <IfacesPanel refreshTick={refreshTick()} />
            </Match>
            <Match when={tab() === 'routes'}>
              <RoutesPanel refreshTick={refreshTick()} />
            </Match>
            <Match when={tab() === 'dns'}>
              <DnsConfigPanel refreshTick={refreshTick()} />
            </Match>
            <Match when={tab() === 'ports'}>
              <PortsPanel refreshTick={refreshTick()} />
            </Match>
            <Match when={tab() === 'changes'}>
              <ChangesPanel refreshTick={refreshTick()} />
            </Match>
          </Switch>
        </div>
      </Tabs>
    </section>
  )
}
