// 此 key 对应旧模块 web/container.js。
// 容器管理：容器列表 / 日志 / 详情 / 统计 / 健康检查 / 终端命令 / 启停 / 镜像 / 引擎 / 备份与空间。
// 契约逐项对照 kore-plugin-container/internal/containerop（见 ./types.ts 文件头）；
// 视图只经 ./api.ts 调插件方法，插件未装时给可操作空态。
import { Match, Show, Switch, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading, Tabs } from '../../components'
import type { TabItem } from '../../components'
import { tt } from './api'
import ActionConfirm from './ActionConfirm'
import BackupTab from './BackupTab'
import ContainerDrawer from './ContainerDrawer'
import ContainersTab from './ContainersTab'
import EngineTab from './EngineTab'
import ImageConfirm from './ImageConfirm'
import ImagesTab from './ImagesTab'
import { createContainerController } from './useContainer'
import type { ContainerTab } from './useContainer'
import './container.css'

const TABS: TabItem[] = [
  { id: 'containers', label: '容器' },
  { id: 'images', label: '镜像' },
  { id: 'engine', label: '引擎' },
  { id: 'backup', label: '备份与空间' },
]

/** 容器视图（默认导出，registry.tsx 懒加载）。 */
export default function ContainerView() {
  const c = createContainerController()

  onSettled(() => {
    void c.init()
    // 卸载清理：所有在途响应由各分区的 alive 标记丢弃；本视图不建定时器 / 不轮询。
    return () => c.dispose()
  })

  return (
    <section class="ctr-page">
      <header class="view-head ctr-head">
        <div>
          <h2 class="view-title">{tt('title', '容器')}</h2>
          <p class="view-sub">
            {tt(
              'subtitle',
              '本机 Docker 容器：列表、日志、统计、启停与资源限额；另有镜像、引擎与「备份与空间」分区。核心服务容器带锁标不可操作。',
            )}
          </p>
        </div>
      </header>

      <Show when={c.notice()}>
        {(notice) => (
          <div
            class={['ctr-notice', notice().tone === 'ok' ? 'is-ok' : 'is-fail']}
            role={notice().tone === 'fail' ? 'alert' : 'status'}
          >
            <span>{notice().text}</span>
            <button
              type="button"
              class="ctr-notice-close"
              aria-label={tt('common.close', '关闭')}
              onClick={() => c.dismissNotice()}
            >
              ×
            </button>
          </div>
        )}
      </Show>

      <Show when={c.probeError()}>
        <ErrorState
          title={tt('probe.errorTitle', '无法读取插件状态')}
          message={c.probeError()}
          hint={tt('probe.errorHint', '请确认 Kore 服务正在运行；点重试再读一次。')}
          onRetry={() => void c.init()}
        />
      </Show>

      <Switch>
        <Match when={!c.probeError() && c.availability() === 'unknown'}>
          <Loading label={tt('probe.loading', '正在确认容器插件')} minHeight="160px" />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'missing'}>
          <EmptyState
            title={tt('plugin.missing', '容器插件尚未安装')}
            description={tt(
              'plugin.missingHint',
              '到软件商店安装「容器管理」插件并启用，装好回本页即可管理 Docker 容器。',
            )}
            actionText={tt('plugin.goStore', '去商店安装')}
            href="#/store"
          />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'disabled'}>
          <EmptyState
            title={tt('plugin.disabled', '容器插件已安装但未启用')}
            description={tt('plugin.disabledHint', '到「商店 → 插件管理」启用插件后回本页刷新。')}
            actionText={tt('plugin.goManage', '去插件管理')}
            href="#/store/plugins"
          />
        </Match>
        <Match when={!c.probeError() && c.availability() === 'ready'}>
          <Tabs
            tabs={TABS}
            active={c.tab()}
            onChange={(id) => c.switchTab(id as ContainerTab)}
            ariaLabel={tt('tabs.aria', '容器分区')}
            idPrefix="ctr"
          >
            <Switch>
              <Match when={c.tab() === 'containers'}>
                <ContainersTab
                  list={c.list}
                  drawer={c.drawer}
                  onLimits={(item) => c.images.askUpdate(item)}
                />
              </Match>
              <Match when={c.tab() === 'images'}>
                <ImagesTab images={c.images} />
              </Match>
              <Match when={c.tab() === 'engine'}>
                <EngineTab engine={c.engine} />
              </Match>
              <Match when={c.tab() === 'backup'}>
                <BackupTab backup={c.backup} />
              </Match>
            </Switch>
          </Tabs>
          <ContainerDrawer drawer={c.drawer} />
          <ActionConfirm list={c.list} />
          <ImageConfirm images={c.images} />
        </Match>
      </Switch>
    </section>
  )
}
