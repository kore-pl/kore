// 此 key 对应旧模块 web/logs.js（日志查看 / 过滤 / 搜索 / 跟随 / 清理 / 下载）。
// 迁移到 SolidJS：视图只经 ../../api/client 调 logs.* 方法；插件未装 / 未启用给可操作空态。
import { Show, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { tt } from './api'
import ConfigDialog from './ConfigDialog'
import DistributionChart from './DistributionChart'
import LogStream from './LogStream'
import LogToolbar from './LogToolbar'
import MaintenanceDrawer from './MaintenanceDrawer'
import SourceRail from './SourceRail'
import UsagePanel from './UsagePanel'
import { createLogsController } from './useLogs'
import './logs.css'

/** 日志视图（默认导出，registry.tsx 懒加载）。 */
export default function LogsView() {
  const c = createLogsController()

  onSettled(() => {
    void c.init()
    // 卸载清理：作废在途响应，清跟随 / 搜索 / 聚合定时器。
    return () => c.dispose()
  })

  return (
    <section class="logs-page">
      <header class="view-head logs-head">
        <div class="logs-head-main">
          <h2 class="view-title">{tt('title', '日志')}</h2>
          <p class="view-sub">
            {tt(
              'subtitle',
              '按来源查看尾部日志、关键字搜索与级别筛选；支持跟随、导出与维护，只读不暴露宿主路径。',
            )}
          </p>
        </div>
        <div class="logs-head-actions">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={c.availability() !== 'ready'}
            onClick={() => void c.openConfig()}
          >
            {tt('head.settings', '设置')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={c.availability() !== 'ready'}
            onClick={() => c.setMaintenanceOpen(true)}
          >
            {tt('head.maintenance', '维护')}
          </button>
        </div>
      </header>

      <Show when={c.availability() === 'missing' || c.availability() === 'disabled'}>
        <EmptyState
          title={
            c.availability() === 'disabled'
              ? tt('plugin.disabledTitle', '日志插件已安装但未启用')
              : tt('plugin.missingTitle', '日志插件尚未安装')
          }
          description={
            c.availability() === 'disabled'
              ? tt(
                  'plugin.disabledHint',
                  '到「软件商店 → 插件管理」启用日志插件后刷新本页即可查看日志。',
                )
              : tt(
                  'plugin.missingHint',
                  '日志查看、搜索、跟随与清理都由日志插件提供；到软件商店安装并启用后回到本页。',
                )
          }
          actionText={
            c.availability() === 'disabled' ? tt('plugin.manage', '去插件管理') : tt('plugin.store', '去商店安装')
          }
          href={c.availability() === 'disabled' ? '#/store/plugins' : '#/store'}
        />
      </Show>

      <Show when={c.availability() === 'unknown'}>
        <Show
          when={c.initError()}
          fallback={<Loading label={tt('loading', '正在连接日志插件')} minHeight="160px" />}
        >
          <ErrorState
            title={tt('init.failedTitle', '日志插件状态读取失败')}
            message={c.initError()}
            hint={tt('init.failedHint', '确认 kored 正在运行且日志插件已安装，然后重试。')}
            onRetry={() => void c.init()}
          />
        </Show>
      </Show>

      <Show when={c.availability() === 'ready'}>
        <div class="logs-layout">
          <SourceRail
            sources={c.sources()}
            selected={c.selected()}
            onSelect={(name) => c.selectSource(name)}
            onConfigure={() => void c.openConfig()}
          />

          <section class="panel logs-view-panel" aria-label={tt('panel.title', '日志内容')}>
            <div class="panel-head">
              <span class="panel-title">{tt('panel.title', '日志内容')}</span>
              <span class="panel-meta">{tt('panel.meta', '只读 · 单行上限 8 KiB')}</span>
            </div>
            <Show
              when={c.selected()}
              fallback={
                <div class="logs-pick-hint">
                  {tt('panel.pick', '从左侧选择一个日志来源开始查看。')}
                </div>
              }
            >
              <LogToolbar c={c} />
              <LogStream c={c} />
              <DistributionChart
                aggregate={c.aggregate()}
                mode={c.chartMode()}
                onModeChange={(mode) => c.setChartMode(mode)}
              />
              <UsagePanel
                usage={c.usage()}
                error={c.usageError()}
                onRefresh={() => void c.loadUsage()}
              />
            </Show>
          </section>
        </div>
      </Show>

      <ConfigDialog c={c} />
      <MaintenanceDrawer c={c} />
      <ConfirmDialog
        open={c.rotateOpen()}
        title={tt('rotate.title', '切割日志文件？')}
        message={tt(
          'rotate.message',
          '会把「{source}」的当前文件重命名为同目录下的时间戳文件，并只保留最近 5 份切割文件。',
          { source: c.selected() || '—' },
        )}
        detail={tt(
          'rotate.detail',
          '正在写入该文件的进程需要重载或重启后才会写回原路径；切割后本页会自动刷新来源与内容。',
        )}
        confirmText={tt('rotate.confirm', '切割日志')}
        tone="danger"
        busy={c.rotateBusy()}
        onCancel={() => c.setRotateOpen(false)}
        onConfirm={() => void c.rotate()}
      />
    </section>
  )
}
