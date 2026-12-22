// 此 key 对应旧模块 web/plugins-view.js。
// 已装插件管理（软件商店 → 插件管理 tab）：插件表 / 启停 / 卸载 / 升级（单条、一键、批量）/
// ping / 插件设置 / 插件 UI 沙箱。数据与动作用 usePluginsController，本文件只做布局与三态出口。
import { Match, Show, Switch, createMemo } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { T, isMajorJump } from './data'
import PluginConfigDrawer from './PluginConfigDrawer'
import PluginUiPanel from './PluginUiPanel'
import PluginsTable from './PluginsTable'
import type { ConfirmRequest, ErrorLike, PluginStatus } from './types'
import { usePluginsController } from './usePlugins'
import './plugins.css'

/** 错误详情对象 → 折叠区里的文本。 */
function detailText(error: ErrorLike | null): string | undefined {
  if (!error || error.detail === undefined) return undefined
  if (typeof error.detail === 'string') return error.detail
  try {
    return JSON.stringify(error.detail)
  } catch {
    return String(error.detail)
  }
}

function pluginName(plugin: PluginStatus): string {
  return plugin.name || plugin.id
}

export default function PluginsView() {
  const c = usePluginsController()

  const subtitle = createMemo(() => {
    if (c.state.loading && !c.state.loaded) return '正在读取已安装插件…'
    if (c.state.error) return '插件列表暂时不可用'
    return `${c.counts().total} 个已安装 · ${c.upgradable().length} 个可升级 · ${c.counts().running} 个运行中`
  })

  /** 二次确认的标题 / 正文：升级先讲重启与跨大版本风险，卸载讲不可撤销。 */
  function confirmTitle(request: ConfirmRequest): string {
    return request.kind === 'uninstall'
      ? `卸载 ${pluginName(request.plugin)}`
      : `升级 ${pluginName(request.plugin)}`
  }

  function confirmDetail(request: ConfirmRequest): string | undefined {
    if (request.kind !== 'uninstall') return undefined
    return `程序文件：data/plugins/${request.plugin.id}/（所有版本）。插件业务数据留在安装目录外，不受影响。`
  }

  function confirmMessage(request: ConfirmRequest) {
    if (request.kind === 'uninstall') {
      return '将停止该插件并删除它的程序文件。此操作不可撤销；需要时可以重新安装。'
    }
    const from = request.plugin.version
    const to = String(request.plugin.latest_version || '')
    return (
      <div class="plugins-confirm-lines">
        <p>
          当前 v{from} → 新 v{to}；升级会重启该插件，重启期间可能短暂不可用（通常几秒到几十秒）；
          配置与启用状态会保留。
        </p>
        <Show when={isMajorJump(from, to)}>
          <p class="plugins-risk-major">
            这是一次跨大版本升级（v{from} → v{to}）：功能与配置项可能有变化，建议确认更新说明后再升级。
          </p>
        </Show>
      </div>
    )
  }

  return (
    <section class="plugins-view">
      <header class="plugins-head">
        <div class="plugins-head-main">
          <h2 class="plugins-title">{T('nav.store.plugins', '插件管理')}</h2>
          <p class="plugins-sub" aria-live="polite">
            {subtitle()}
          </p>
        </div>
        <div class="plugins-head-actions">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={c.state.loading || c.state.refreshing}
            title="重新读取已安装插件列表（不改变任何插件状态）"
            onClick={() => void c.load()}
          >
            {c.state.loading || c.state.refreshing ? '刷新中…' : '刷新列表'}
          </button>
        </div>
      </header>

      <Show when={c.state.notice}>
        {(notice) => (
          <div
            class={[
              'notice',
              'plugins-notice',
              {
                'plugins-notice-ok': notice().tone === 'ok',
                'notice-advisory': notice().tone === 'warn',
              },
            ]}
            role={notice().tone === 'error' ? 'alert' : 'status'}
          >
            <span
              class={[
                'dot',
                notice().tone === 'ok' ? 'ok' : notice().tone === 'warn' ? 'warn' : 'fail',
                'notice-dot',
              ]}
              aria-hidden="true"
            />
            <div class="notice-body">
              <div class="notice-title">{notice().text}</div>
            </div>
            <button
              type="button"
              class="btn btn-ghost notice-close"
              aria-label="关闭提示"
              onClick={() => c.dismissNotice()}
            >
              ×
            </button>
          </div>
        )}
      </Show>

      <Switch>
        <Match when={c.state.loading && !c.state.loaded}>
          <Loading variant="skeleton" lines={6} label="正在读取已安装插件" />
        </Match>
        <Match when={c.state.error}>
          <ErrorState
            title="插件列表读不出来"
            message={c.state.error?.message ?? ''}
            hint="请确认 Kore 服务正在运行、商店索引可读，然后重试；仍失败可查看插件日志。"
            code={c.state.error?.code}
            detail={detailText(c.state.error)}
            onRetry={() => void c.load()}
          />
        </Match>
        <Match when={c.state.plugins.length === 0}>
          <EmptyState
            title="还没有安装任何插件"
            description="装好插件后，在这里可以启用 / 停用、升级、设置、调用 ping 或卸载它。"
            actionText="去软件商店"
            href="#/store"
          />
        </Match>
        <Match when={true}>
          <PluginsTable c={c} />
        </Match>
      </Switch>

      <PluginUiPanel plugins={c.state.plugins} />

      <PluginConfigDrawer
        plugin={c.configFor()}
        open={c.configFor() !== null}
        onClose={() => c.closeConfig()}
        onSaved={() => void c.load({ quiet: true })}
      />

      <Show when={c.confirmRequest()}>
        {(request) => (
          <ConfirmDialog
            open={true}
            title={confirmTitle(request())}
            message={confirmMessage(request())}
            detail={confirmDetail(request())}
            tone={request().kind === 'uninstall' ? 'danger' : 'default'}
            confirmText={request().kind === 'uninstall' ? '确认卸载' : '确认升级'}
            busy={c.confirmBusy()}
            onConfirm={() => void c.runConfirmed()}
            onCancel={() => c.cancelConfirm()}
          />
        )}
      </Show>
    </section>
  )
}
