// 此 key 对应旧模块 web/files.js（L2 操作在 web/files-l2.js，已并入本目录）。
// 文件管理：目录浏览、搜索、回收站、预览 / 在线编辑、上传下载、压缩解压、
// 权限、移动复制与批量操作。契约见 ./types.ts 与 ./api.ts 文件头。
import { Match, Show, Switch } from 'solid-js'
import { EmptyState, ErrorState } from '../../components'
import { displayPath, errorText, hintFor, tr } from './api'
import Dialogs from './Dialogs'
import FileList from './FileList'
import PreviewPanel from './PreviewPanel'
import SearchResults from './SearchResults'
import FilesToolbar from './Toolbar'
import TrashPanel from './TrashPanel'
import { useFiles } from './useFiles'
import './files.css'

/** 插件不可用时的可操作空态：说清缺什么、给出安装/启用/升级出口，并允许重新检查。 */
function Unavailable(props: {
  title: string
  description: string
  actionText: string
  href: string
  onRetry: () => void
}) {
  return (
    <div class="files-unavailable">
      <EmptyState title={props.title} description={props.description} actionText={props.actionText} href={props.href} />
      <button type="button" class="btn btn-ghost" onClick={() => props.onRetry()}>
        {tr('files.plugin.recheck', '重新检查')}
      </button>
    </div>
  )
}

export default function FilesView() {
  const c = useFiles()

  const unavailable = () =>
    c.availability() === 'plugin-missing' ||
    c.availability() === 'plugin-disabled' ||
    c.availability() === 'method-missing'
  const ready = () => !unavailable() && !c.listError()
  const listTitle = () =>
    c.view() === 'trash'
      ? tr('files.tab.trash', '回收站')
      : c.view() === 'search'
        ? tr('files.search.result', '搜索结果')
        : tr('files.dirContent', '目录内容')
  const countText = () =>
    c.view() === 'trash'
      ? tr('files.count.items', '{n} 项', { n: c.trashEntries().length })
      : c.view() === 'search'
        ? tr('files.search.countMatch', '{n} 项匹配', { n: c.searchResult()?.entries.length ?? 0 })
        : tr('files.count.items', '{n} 项', { n: c.entries().length })
  const detailText = (detail: unknown): string => {
    if (detail === null || detail === undefined) return ''
    return typeof detail === 'string' ? detail : JSON.stringify(detail)
  }

  return (
    <section class="files-view">
      <header class="files-hero">
        <div class="files-hero-copy">
          <p class="files-eyebrow">Kore 控制台 · 文件</p>
          <h1 class="files-hero-title">{tr('files.title', '文件管理')}</h1>
          <p class="files-hero-lede">
            {tr(
              'files.subtitle',
              '浏览、上传、下载、压缩、解压、改权限与移动；路径始终以根目录相对形式显示。',
            )}
          </p>
        </div>
        <div class="files-hero-stats" role="group" aria-label={tr('files.hero.statsAria', '文件概览')}>
          <div class="files-stat">
            <span class="files-stat-value">{c.view() === 'trash' ? c.trashEntries().length : c.entries().length}</span>
            <span class="files-stat-label">{tr('files.hero.items', '当前条目')}</span>
          </div>
          <div class="files-stat">
            <span class="files-stat-value">{c.trashTotal()}</span>
            <span class="files-stat-label">{tr('files.hero.trash', '回收站可恢复')}</span>
          </div>
          <div class="files-stat files-stat-path">
            <span class="files-stat-value files-mono">
              {c.view() === 'trash' ? tr('files.tab.trash', '回收站') : displayPath(c.path())}
            </span>
            <span class="files-stat-label">{tr('files.hero.location', '当前位置')}</span>
          </div>
        </div>
      </header>

      <Show when={!unavailable() && c.view() !== 'trash'}>
        <FilesToolbar c={c} />
      </Show>

      <Show when={c.availability() === 'plugin-missing'}>
        <Unavailable
          title={tr('files.plugin.missingTitle', '文件管理插件未安装')}
          description={c.availabilityDetail()}
          actionText={tr('files.plugin.goStore', '去软件商店安装')}
          href="#/store"
          onRetry={() => c.retryAvailability()}
        />
      </Show>
      <Show when={c.availability() === 'plugin-disabled'}>
        <Unavailable
          title={tr('files.plugin.disabledTitle', '文件管理插件未启用')}
          description={c.availabilityDetail()}
          actionText={tr('files.plugin.goPlugins', '去插件管理启用')}
          href="#/store/plugins"
          onRetry={() => c.retryAvailability()}
        />
      </Show>
      <Show when={c.availability() === 'method-missing'}>
        <Unavailable
          title={tr('files.plugin.methodTitle', '文件管理插件版本过旧')}
          description={c.availabilityDetail()}
          actionText={tr('files.plugin.goUpgrade', '去软件商店升级')}
          href="#/store"
          onRetry={() => c.retryAvailability()}
        />
      </Show>

      <Show when={c.listError()}>
        {(err) => (
          <ErrorState
            title={tr('files.list.errorTitle', '读取目录失败')}
            message={errorText(err())}
            hint={
              hintFor('list', err()) ||
              tr('files.list.errorHint', '确认文件管理插件在运行；网络抖动可直接重试。')
            }
            code={err().code}
            detail={detailText(err().detail)}
            onRetry={() => void c.refresh()}
            retryText={tr('common.retry', '重试')}
          />
        )}
      </Show>

      <Show when={ready()}>
        <div
          class={[
            'files-status',
            'files-status-line',
            {
              'row-note-ok': c.status().tone === 'ok',
              'row-note-fail': c.status().tone === 'fail',
              muted: c.status().tone === 'muted',
            },
          ]}
          role="status"
          aria-live="polite"
        >
          <span class={['files-status-dot', `is-${c.status().tone}`]} aria-hidden="true" />
          <span>{c.status().text}</span>
        </div>

        <div class="files-layout">
          <section class="panel files-list-panel" aria-label={listTitle()}>
            <div class="panel-head files-panel-head">
              <div class="files-panel-title">
                <span class="panel-title">{listTitle()}</span>
                <span class="panel-meta">{countText()}</span>
              </div>
              <div class="panel-meta actions files-tabs" role="group" aria-label={tr('files.tabs.aria', '文件视图')}>
                <button
                  type="button"
                  aria-pressed={c.view() !== 'trash' ? 'true' : 'false'}
                  class={['btn', 'files-tab', c.view() !== 'trash' ? 'btn-primary' : 'btn-ghost']}
                  onClick={() => void c.showFiles()}
                >
                  {tr('files.tab.files', '文件')}
                </button>
                <button
                  type="button"
                  aria-pressed={c.view() === 'trash' ? 'true' : 'false'}
                  class={['btn', 'files-tab', c.view() === 'trash' ? 'btn-primary' : 'btn-ghost']}
                  onClick={() => void c.showTrash()}
                >
                  {tr('files.tab.trash', '回收站')}
                  {c.trashTotal() ? `（${c.trashTotal()}）` : ''}
                </button>
              </div>
            </div>
            <div class="files-list-host">
              <Switch>
                <Match when={c.view() === 'trash'}>
                  <TrashPanel c={c} />
                </Match>
                <Match when={c.view() === 'search'}>
                  <SearchResults c={c} />
                </Match>
                <Match when={true}>
                  <FileList c={c} />
                </Match>
              </Switch>
            </div>
          </section>

          <PreviewPanel c={c} />
        </div>
      </Show>

      <Dialogs c={c} />
    </section>
  )
}
