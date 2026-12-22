// 此 key 对应旧模块 web/backups.js。
// 备份视图：备份列表 / 新建（计划与立即备份）/ 恢复向导 / 删除 / 定时与保留 /
// 目标与预设 / 来源检测 / 统计 / 导入导出与校验。插件未安装或未启用时给可操作空态。
// 数据与契约见 ./types.ts、./api.ts；共享数据层见 ./data.ts。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { createBackupData } from './data'
import CreatePanel from './CreatePanel'
import SchedulePanel from './SchedulePanel'
import RetentionPanel from './RetentionPanel'
import JobsPanel from './JobsPanel'
import ListPanel from './ListPanel'
import UploadDialog from './UploadDialog'
import ConfigDrawer from './ConfigDrawer'
import { Metric, Note } from './shared'
import { tt } from './copy'
import { formatBytes, formatTime } from '../../utils/format'
import './backup.css'

/** 备份主视图（registry.tsx 懒加载的默认导出）。 */
export default function BackupView() {
  const data = createBackupData()
  const [uploadOpen, setUploadOpen] = createSignal(false)
  const [configOpen, setConfigOpen] = createSignal(false)

  onSettled(() => {
    void data.init()
    return () => data.dispose()
  })

  return (
    <section class="bkv-page">
      <header class="bkv-hero">
        <div class="bkv-hero-copy">
          <p class="bkv-eyebrow">文件 · 备份与还原</p>
          <h1 class="bkv-title">{tt('nav.backup', '备份')}</h1>
          <p class="bkv-lede">
            打包目录、定时执行、按份数保留与完整性校验；恢复与删除都需要页面内二次确认。
          </p>
        </div>
        <div class="bkv-hero-actions">
          <Show when={data.availability() === 'ready'}>
            <Show when={data.pluginVersion()}>
              <span class="bkv-version">备份插件 v{data.pluginVersion()}</span>
            </Show>
            <Show when={data.uploadSupported() === true}>
              <button type="button" class="btn btn-ghost" onClick={() => setUploadOpen(true)}>
                导入备份
              </button>
            </Show>
            <button type="button" class="btn btn-ghost" onClick={() => setConfigOpen(true)}>
              备份设置
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => data.refreshAll()}>
              刷新
            </button>
          </Show>
        </div>
      </header>

      <Show when={data.status().text}>
        <p class={['bkv-status', `is-${data.status().tone}`]} role="status" aria-live="polite">
          {data.status().text}
        </p>
      </Show>

      <Switch>
        <Match when={data.availability() === 'unknown'}>
          <Loading label="正在确认备份插件" />
        </Match>

        <Match when={data.availability() === 'error'}>
          <ErrorState
            title="读不到插件列表"
            message="无法确认备份插件是否已安装，可能是服务暂时不可用。"
            hint="请确认 Kore 服务正在运行后重试；如果一直失败，刷新页面或查看服务日志。"
            onRetry={() => void data.reloadPlugins()}
          />
        </Match>

        <Match when={data.availability() === 'missing'}>
          <EmptyState
            title="还没安装备份插件"
            description="备份与还原由「备份」插件提供。安装并启用后，这里可以打包目录、备份数据库、恢复与清理旧包。"
            actionText="去商店安装"
            href="#/store/store"
          />
          <div class="bkv-empty-links">
            <a class="btn btn-ghost" href="#/store/plugins">
              查看已装插件
            </a>
            <a class="btn btn-ghost" href="#/files/files">
              先去文件管理
            </a>
          </div>
        </Match>

        <Match when={data.availability() === 'disabled'}>
          <EmptyState
            title="备份插件已安装但未启用"
            description="在「软件商店 → 插件管理」里启用它，再回到本页即可使用。"
            actionText="去插件管理"
            href="#/store/plugins"
          />
        </Match>

        <Match when={data.availability() === 'ready'}>
          <div class="bkv-metrics" role="group" aria-label="备份概览">
            <Metric
              label="备份份数"
              value={data.stats()?.total_count ?? '—'}
              hint="按备份目录实际文件统计"
            />
            <Metric
              label="占用空间"
              value={data.stats() ? formatBytes(data.stats()?.total_bytes) : '—'}
              hint="压缩包与 sidecar 合计"
            />
            <Metric small label="最早一份" value={formatTime(data.stats()?.oldest)} hint="保留策略的清理起点" />
            <Metric small label="最新一份" value={formatTime(data.stats()?.newest)} hint="永不删除的一份" />
          </div>

          <Show when={data.statsFailed()}>
            <Note>保留统计暂不可用；列表、备份与恢复功能不受影响。</Note>
          </Show>

          <div class="bkv-layout">
            <div class="bkv-main">
              <CreatePanel data={data} onOpenConfig={() => setConfigOpen(true)} />
              <ListPanel data={data} />
              <JobsPanel data={data} />
            </div>
            <aside class="bkv-rail" aria-label="定时与保留">
              <SchedulePanel data={data} />
              <RetentionPanel data={data} />
            </aside>
          </div>
        </Match>
      </Switch>

      <Show when={uploadOpen()}>
        <UploadDialog data={data} onClose={() => setUploadOpen(false)} />
      </Show>
      <Show when={configOpen()}>
        <ConfigDrawer data={data} onClose={() => setConfigOpen(false)} />
      </Show>
    </section>
  )
}
