// 此 key 对应旧模块 web/discover.js。
// 服务发现：本机已装服务、监听端口、服务 → 端口 → 进程 / 容器关系、与上次扫描的变化对比、
// 探测配置（凭据声明）。契约来自 kore-plugin-discover 的 info.json 与 internal/probe 源码；
// 插件未装给可操作空态，增强插件缺失只降级对应列，不阻塞主清单。
import { Show } from 'solid-js'
import EmptyState from '../../components/EmptyState'
import { t } from '../../i18n'
import { foundServices, listeningPorts, uniqByPort } from './derive'
import ChangePanel from './ChangePanel'
import CatalogPanel from './CatalogPanel'
import ConfigPanel from './ConfigPanel'
import OverviewPanel from './OverviewPanel'
import PluginGate from './PluginGate'
import PortsPanel from './PortsPanel'
import RelationsPanel from './RelationsPanel'
import { useDiscover } from './useDiscover'
import './discover.css'

export default function DiscoverView() {
  const disc = useDiscover()
  const portCount = () => uniqByPort(listeningPorts(disc.ports())).length
  const serviceCount = () => foundServices(disc.services()).length
  const retry = () => {
    void disc.refresh(true)
  }

  return (
    <section class="disc-view">
      <header class="disc-hero">
        <div class="disc-hero-text">
          <p class="disc-eyebrow">安全 · 完整性</p>
          <h1 class="disc-title">{t('nav.discover', undefined, '服务发现')}</h1>
          <p class="disc-lede">
            这台机器上装了什么、谁在监听哪个端口、属于哪个服务或容器——一眼看清，还能看到和上次相比多了什么。
          </p>
        </div>
        <div class="disc-hero-actions">
          <button
            type="button"
            class="btn btn-primary"
            disabled={disc.busy()}
            aria-busy={disc.busy() ? 'true' : undefined}
            onClick={retry}
          >
            {disc.busy() ? '探测中…' : '重新探测'}
          </button>
        </div>
      </header>

      <Show
        when={!disc.missing()}
        fallback={
          <div class="disc-missing">
            <EmptyState
              title="还没有安装或启用「服务发现」插件"
              description="服务、端口、进程归属与探测配置都由 discover 插件提供；装上并启用后本页会自动就绪。"
              actionText="去软件商店安装"
              href="#/store"
            />
            <p class="disc-missing-alt">
              已经装过？到 <a href="#/store/plugins">插件管理</a> 启用它，再回来刷新。
            </p>
          </div>
        }
      >
        <Show
          when={disc.unsupported()}
          fallback={
            <div class="disc-panels">
              <OverviewPanel
                summary={disc.summary()}
                error={disc.summaryError()}
                services={disc.services()}
                ports={disc.ports()}
                listeners={disc.enrich().listeners}
                loading={disc.loading()}
                onRetry={retry}
              />
              <ChangePanel
                ready={disc.diffReady()}
                diff={disc.diff()}
                baselineNote={disc.baselineNote()}
                snapshot={disc.snapshot()}
                portCount={portCount()}
                serviceCount={serviceCount()}
                onOnlyNew={disc.onlyNewPorts}
                onRefresh={retry}
              />
              <RelationsPanel
                services={disc.services()}
                ports={disc.ports()}
                listeners={disc.enrich().listeners}
                procs={disc.enrich().procs}
                byPort={disc.enrich().byPort}
                notes={disc.enrich().notes}
                diff={disc.diff()}
                error={disc.servicesError()}
                onRetry={retry}
              />
              <CatalogPanel
                services={disc.services()}
                ports={disc.ports()}
                listeners={disc.enrich().listeners}
                procs={disc.enrich().procs}
                byPort={disc.enrich().byPort}
                details={disc.enrich().details}
                notes={disc.enrich().notes}
                diff={disc.diff()}
                error={disc.servicesError()}
                onRetry={retry}
              />
              <PortsPanel
                ports={disc.ports()}
                error={disc.portsError()}
                services={disc.services()}
                listeners={disc.enrich().listeners}
                procs={disc.enrich().procs}
                byPort={disc.enrich().byPort}
                diff={disc.diff()}
                filter={disc.filter()}
                onlyNew={disc.onlyNew()}
                shown={disc.portsShown()}
                onFilter={disc.changeFilter}
                onOnlyNew={disc.toggleOnlyNew}
                onShowMore={disc.showMore}
                onRetry={retry}
              />
              <ConfigPanel
                config={disc.config()}
                error={disc.configError()}
                loading={disc.loading()}
                onRetry={retry}
              />
            </div>
          }
        >
          {(err) => <PluginGate error={err()} onRetry={retry} />}
        </Show>
      </Show>
    </section>
  )
}
