// 此 key 对应旧模块 web/appdeploy.js。
// 应用部署：应用列表 / 运行日志 / 模板部署 / 上传制品 / 升级 / 任务历史。
// 契约与字段逐项对照 kore-plugin-app-deploy/internal/apop（见 ./types.ts 文件头）；
// 视图只经 ./api.ts 调插件方法，插件未装时给可操作空态。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading, Tabs } from '../../components'
import type { TabItem } from '../../components'
import { tt } from './api'
import AppsPanel from './AppsPanel'
import JobsPanel from './JobsPanel'
import LogsPanel from './LogsPanel'
import ProgressBar from './ProgressBar'
import RemoveDialog from './RemoveDialog'
import TemplatesPanel from './TemplatesPanel'
import UploadPanel from './UploadPanel'
import UpgradePanel from './UpgradePanel'
import { createAppDeployController } from './useAppDeploy'
import './appdeploy.css'

type DeployTab = 'templates' | 'upload' | 'upgrade'

const TABS: TabItem[] = [
  { id: 'templates', label: '从模板部署' },
  { id: 'upload', label: '上传制品' },
  { id: 'upgrade', label: '升级' },
]

/** 应用部署视图（默认导出，registry.tsx 懒加载）。 */
export default function AppDeployView() {
  const c = createAppDeployController()
  const [tab, setTab] = createSignal<DeployTab>('templates')

  onSettled(() => {
    void c.init()
    // 卸载清理：停止进度 timer，并让所有在途响应失效（本视图不轮询）。
    return () => c.dispose()
  })

  const counts = () => c.apps.counts()

  return (
    <section class="adp-page">
      <header class="view-head adp-head">
        <div>
          <h2 class="view-title">{tt('title', '应用部署')}</h2>
          <p class="view-sub">
            {tt(
              'subtitle',
              '一键部署内置模板或上传自己的制品；管理运行状态、日志、升级与历史任务。',
            )}
          </p>
        </div>
        <button type="button" class="btn adp-head-btn" onClick={() => void c.init()}>
          {tt('common.refresh', '刷新')}
        </button>
      </header>

      <Show when={c.probeError()}>
        <ErrorState
          title={tt('probe.error.title', '无法读取插件状态')}
          message={c.probeError()}
          hint={tt('probe.error.hint', '请确认 Kore 服务正在运行；点重试再读一次。')}
          onRetry={() => void c.init()}
        />
      </Show>

      <Switch>
        <Match when={!c.probeError() && c.availability() === 'unknown'}>
          <Loading label={tt('probe.loading', '正在确认应用部署插件')} minHeight="160px" />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'missing'}>
          <EmptyState
            title={tt('plugin.missing', '应用部署插件尚未安装')}
            description={tt(
              'plugin.missingHint',
              '到软件商店安装「应用部署」插件并启用，装好回本页即可部署应用。',
            )}
            actionText={tt('plugin.goStore', '去商店安装')}
            href="#/store"
          />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'disabled'}>
          <EmptyState
            title={tt('plugin.disabled', '应用部署插件已安装但未启用')}
            description={tt(
              'plugin.disabledHint',
              '到「商店 → 插件管理」启用插件后回本页刷新。',
            )}
            actionText={tt('plugin.goManage', '去插件管理')}
            href="#/store/plugins"
          />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'ready'}>
          <div class="adp-summary" aria-label={tt('summary.aria', '应用概览')}>
            <div class="adp-metric">
              <span class="adp-metric-value">{counts().total}</span>
              <span class="adp-metric-label">{tt('summary.apps', '应用')}</span>
            </div>
            <div class="adp-metric is-ok">
              <span class="adp-metric-value">{counts().running}</span>
              <span class="adp-metric-label">{tt('summary.running', '运行中')}</span>
            </div>
            <div class="adp-metric">
              <span class="adp-metric-value">{counts().stopped}</span>
              <span class="adp-metric-label">{tt('summary.stopped', '已停止')}</span>
            </div>
            <div class="adp-metric is-warn">
              <span class="adp-metric-value">{counts().missing}</span>
              <span class="adp-metric-label">{tt('summary.missing', '容器已不在')}</span>
            </div>
          </div>

          <ProgressBar state={c.progress()} />

          <div class="adp-grid">
            <AppsPanel
              apps={c.apps}
              version={c.version()}
              canControl={c.supportsControl()}
              onLogs={(name) => c.logs.select(name)}
              onUpgrade={(name) => {
                c.artifacts.setUpgradeName(name)
                setTab('upgrade')
              }}
              onDeployFirst={() => setTab('templates')}
            />
            <LogsPanel logs={c.logs} names={c.apps.deploymentNames()} />
          </div>

          <section class="panel adp-panel adp-deploy" aria-label={tt('deploy.aria', '部署方式')}>
            <Tabs
              tabs={TABS}
              active={tab()}
              onChange={(id) => setTab(id as DeployTab)}
              ariaLabel={tt('deploy.aria', '部署方式')}
              idPrefix="adp-deploy"
            >
              <Show when={tab() === 'templates'}>
                <TemplatesPanel templates={c.templates} />
              </Show>
              <Show when={tab() === 'upload'}>
                <UploadPanel artifacts={c.artifacts} />
              </Show>
              <Show when={tab() === 'upgrade'}>
                <UpgradePanel artifacts={c.artifacts} names={c.apps.deploymentNames()} />
              </Show>
            </Tabs>
          </section>

          <JobsPanel jobs={c.jobs} />
          <RemoveDialog apps={c.apps} />
        </Match>
      </Switch>
    </section>
  )
}
