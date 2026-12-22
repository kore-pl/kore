// 此 key 对应旧模块 web/sysconfig.js。
// 系统设置：概览、主机名 / 时区、Swap、hosts、内核参数、磁盘挂载。
// 契约来自 kore-plugin-sysconfig 的 info.json 与 internal/sysconfig/types.go；
// 写操作按插件返回的 available / root 闸门禁用并给原因，不伪造成功；
// 插件未安装时给可操作空态。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import Tabs from '../../components/Tabs'
import type { TabItem } from '../../components/Tabs'
import { t } from '../../i18n'
import CapabilityStrip from './CapabilityStrip'
import DiskPanel from './DiskPanel'
import HostPanel from './HostPanel'
import HostsPanel from './HostsPanel'
import OverviewPanel from './OverviewPanel'
import SwapPanel from './SwapPanel'
import SysctlPanel from './SysctlPanel'
import { isPluginMissing, sysApi } from './api'
import { createCall } from './useCall'
import './sysconfig.css'

const TABS: TabItem[] = [
  { id: 'overview', label: '概览' },
  { id: 'host', label: '主机名 / 时区' },
  { id: 'swap', label: 'Swap' },
  { id: 'hosts', label: 'hosts' },
  { id: 'sysctl', label: '内核参数' },
  { id: 'disk', label: '磁盘挂载' },
]

export default function SysconfigView() {
  const [tab, setTab] = createSignal('overview')
  // 外部刷新信号：变化时让当前分区重新拉取（切到别的分区也会在挂载时重新加载）。
  const [generation, setGeneration] = createSignal(0)
  const caps = createCall((signal) => sysApi.capabilities({ signal }))

  onSettled(() => {
    void caps.reload()
  })

  const missing = () => {
    const err = caps.error()
    return err !== null && isPluginMissing(err)
  }
  // 首次探测未回来前不挂载分区：避免插件未装时每个分区各报一次错。
  const probing = () => caps.loading() && !caps.data() && !caps.error()

  function refresh(): void {
    void caps.reload()
    setGeneration((value) => value + 1)
  }

  return (
    <section class="sysconfig-view">
      <header class="sysconfig-hero">
        <div class="sysconfig-hero-text">
          <p class="sysconfig-eyebrow">设置 · 主机</p>
          <h1 class="sysconfig-title">{t('nav.sysconfig', undefined, '系统设置')}</h1>
          <p class="sysconfig-lede">
            主机名、时区、Swap、hosts、内核参数与磁盘挂载集中在一页；只读信息直接可看，写操作按宿主真实权限逐项判定。
          </p>
        </div>
        <div class="sysconfig-hero-actions">
          <a class="btn" href="#/settings/settings">
            设置主页
          </a>
          <button type="button" class="btn" onClick={refresh}>
            刷新数据
          </button>
        </div>
      </header>

      <Show
        when={!missing()}
        fallback={
          <EmptyState
            title="还没有安装或启用系统设置插件"
            description="这个页面的能力由「系统设置」插件提供；安装并启用后，主机名、时区、Swap 等信息会自动出现。"
            actionText="去插件管理"
            href="#/store/plugins"
          />
        }
      >
        <Show when={!probing()} fallback={<Loading label="正在检测系统设置插件" />}>
          <CapabilityStrip
            caps={caps.data()}
            error={caps.error()}
            loading={caps.loading()}
            onRetry={() => void caps.reload()}
          />
          <Tabs
            tabs={TABS}
            active={tab()}
            onChange={setTab}
            ariaLabel="系统设置分区"
            idPrefix="sysconfig-view"
            class="sysconfig-tabs"
          >
            <Switch>
              <Match when={tab() === 'overview'}>
                <OverviewPanel />
              </Match>
              <Match when={tab() === 'host'}>
                <HostPanel caps={caps.data()} generation={generation()} />
              </Match>
              <Match when={tab() === 'swap'}>
                <SwapPanel caps={caps.data()} generation={generation()} />
              </Match>
              <Match when={tab() === 'hosts'}>
                <HostsPanel caps={caps.data()} generation={generation()} />
              </Match>
              <Match when={tab() === 'sysctl'}>
                <SysctlPanel caps={caps.data()} generation={generation()} />
              </Match>
              <Match when={tab() === 'disk'}>
                <DiskPanel caps={caps.data()} generation={generation()} />
              </Match>
            </Switch>
          </Tabs>
        </Show>
      </Show>
    </section>
  )
}
