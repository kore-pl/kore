// 此 key 对应旧模块 web/process.js（列表 / 详情 / 树 / 端口 / 结束 / 优先级 / 趋势）。
// 迁移到 SolidJS：进程表 + 系统趋势 + 全系统工具 + 详情抽屉；不轮询，进入视图才请求。
import { For, Show, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { fmtInt, fmtKiB, tt } from './api'
import DetailDrawer from './DetailDrawer'
import { PortsTable, ProcessTree } from './ProcPanels'
import TrendChart from './TrendChart'
import { createProcessController } from './useProcess'
import type { SortKey } from './api'
import './process.css'

interface Column {
  key: string
  label: string
  sort?: SortKey
  asc?: boolean
}

const COLUMNS: Column[] = [
  { key: 'pid', label: 'PID', sort: 'pid', asc: true },
  { key: 'name', label: '名称', sort: 'name', asc: true },
  { key: 'user', label: '用户' },
  { key: 'state', label: '状态' },
  { key: 'rss', label: 'RSS', sort: 'mem' },
  { key: 'cpu', label: 'CPU%', sort: 'cpu' },
  { key: 'cmd', label: '命令' },
]

/** 进程视图（默认导出，registry.tsx 懒加载）。 */
export default function ProcessView() {
  const c = createProcessController()

  onSettled(() => {
    void c.init()
    // 卸载清理：作废在途响应、清延迟刷新定时器（图表组件各自清理 RAF / resize 监听）。
    return () => c.dispose()
  })

  return (
    <section class="proc-page">
      <header class="view-head">
        <h2 class="view-title">{tt('title', '进程')}</h2>
        <p class="view-sub">
          {tt(
            'subtitle',
            '来自 /proc 的真实进程：排序、过滤、详情、进程树与信号投递；危险操作二次确认。',
          )}
        </p>
      </header>

      <Show when={c.availability() === 'missing' || c.availability() === 'disabled'}>
        <EmptyState
          title={
            c.availability() === 'disabled'
              ? tt('plugin.disabledTitle', '进程插件已安装但未启用')
              : tt('plugin.missingTitle', '进程插件尚未安装')
          }
          description={
            c.availability() === 'disabled'
              ? tt('plugin.disabledHint', '到「软件商店 → 插件管理」启用进程插件后刷新本页。')
              : tt(
                  'plugin.missingHint',
                  '进程列表、详情、端口与结束操作都由进程插件提供；到软件商店安装并启用后回到本页。',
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
          fallback={<Loading label={tt('loading', '正在连接进程插件')} minHeight="160px" />}
        >
          <ErrorState
            title={tt('init.failedTitle', '进程插件状态读取失败')}
            message={c.initError()}
            hint={tt('init.failedHint', '确认 kored 正在运行且进程插件已安装，然后重试。')}
            onRetry={() => void c.init()}
          />
        </Show>
      </Show>

      <Show when={c.availability() === 'ready'}>
        <div class="proc-toolbar">
          <input
            class="proc-input proc-search"
            type="search"
            placeholder={tt('toolbar.filter', '过滤名称 / 命令行')}
            aria-label={tt('toolbar.filterAria', '过滤进程')}
            value={c.query()}
            onInput={(event) => c.changeQuery(event.currentTarget.value)}
          />
          <button type="button" class="btn btn-ghost" onClick={() => void c.load()}>
            {tt('toolbar.refresh', '刷新')}
          </button>
          <span class="proc-count muted">
            {c.items().length
              ? tt('toolbar.count', '已显示 {shown} / 共 {total} 个进程{filtered}', {
                  shown: fmtInt(Math.min(c.shown(), c.rows().length)),
                  total: fmtInt(c.displayTotal()),
                  filtered: c.query().trim() ? '（已过滤）' : '',
                })
              : ''}
          </span>
        </div>
        <div class="proc-note muted" title={c.cpuNote()}>
          {c.firstSample() ? tt('toolbar.firstSample', '首次采样无历史基线，CPU 显示为 0') : ''}
        </div>

        <section class="panel" aria-label={tt('history.title', '系统资源趋势')}>
          <div class="panel-head">
            <span class="panel-title">{tt('history.title', '系统资源趋势')}</span>
            <span class="panel-meta">
              {tt('history.meta', 'CPU % · 内存 MiB · 悬停/点按读数')}
            </span>
          </div>
          <div class="proc-chart-body">
            <Show
              when={(c.history()?.points.length ?? 0) > 0}
              fallback={
                <p class="proc-chart-note" role="status">
                  {c.historyNote() || tt('history.loading', '正在读取系统资源趋势…')}
                </p>
              }
            >
              <div class="proc-chart-grid">
                <TrendChart
                  label={tt('history.cpu', 'CPU 使用率')}
                  unit="%"
                  color="var(--kore-info)"
                  points={c.historyCpu()}
                  max={100}
                />
                <TrendChart
                  label={tt('history.mem', '内存占用')}
                  unit=" MiB"
                  color="var(--kore-success)"
                  points={c.historyMem()}
                />
              </div>
              <p class="proc-chart-note">
                {tt('history.note', '共 {n} 点 · 采样间隔 {interval}s · 单图 ≤1000 点 · 悬停/点按读数', {
                  n: c.history()?.points.length ?? 0,
                  interval: c.history()?.interval_s ?? '—',
                })}
                {c.historyNote() ? ` · ${c.historyNote()}` : ''}
              </p>
            </Show>
          </div>
        </section>

        <section class="panel" aria-label={tt('list.title', '进程列表')}>
          <div class="panel-head">
            <span class="panel-title">{tt('list.title', '进程列表')}</span>
            <span class="panel-meta">{tt('list.meta', '点列头排序 · 点行看详情')}</span>
          </div>
          <div class="proc-table-host">
            <Show
              when={!c.loadError()}
              fallback={
                <ErrorState
                  compact
                  title={tt('list.errorTitle', '进程列表读取失败')}
                  message={c.loadError()?.message}
                  hint={c.loadError()?.hint}
                  code={c.loadError()?.code}
                  onRetry={() => void c.load()}
                />
              }
            >
              <Show
                when={c.items().length > 0}
                fallback={
                  <Show
                    when={!c.loading()}
                    fallback={<Loading inline label={tt('list.loading', '正在读取进程列表')} />}
                  >
                    <EmptyState
                      compact
                      title={
                        c.query().trim()
                          ? tt('list.noMatchTitle', '没有匹配的进程')
                          : tt('list.emptyTitle', '没有可显示的进程')
                      }
                      description={
                        c.query().trim()
                          ? tt(
                              'list.noMatchText',
                              '当前筛选「{q}」没有命中；换个进程名或命令行的关键词。',
                              { q: c.query().trim() },
                            )
                          : tt(
                              'list.emptyText',
                              '这次读取回来的进程列表是空的（刚启动或采样被内核截断时会这样）；再读一次试试。',
                            )
                      }
                      actionText={
                        c.query().trim() ? tt('list.clear', '清空筛选') : tt('list.retry', '重新读取')
                      }
                      onAction={() =>
                        c.query().trim() ? c.changeQuery('') : void c.load()
                      }
                    />
                  </Show>
                }
              >
                <table class="proc-table">
                  <thead>
                    <tr>
                      <For each={COLUMNS}>
                        {(col) => (
                          <th
                            aria-sort={
                              col.sort && c.sort() === col.sort
                                ? col.asc
                                  ? 'ascending'
                                  : 'descending'
                                : 'none'
                            }
                          >
                            <Show
                              when={col.sort}
                              fallback={<span class="proc-th-label">{col.label}</span>}
                            >
                              {(sortKey) => (
                                <button
                                  type="button"
                                  class="proc-sort"
                                  aria-label={tt('list.sortBy', '按{label}排序', { label: col.label })}
                                  onClick={() => c.changeSort(sortKey())}
                                >
                                  {col.label}
                                  <Show when={c.sort() === col.sort}>
                                    <span class="proc-sort-arrow" aria-hidden="true">
                                      {col.asc ? '↑' : '↓'}
                                    </span>
                                  </Show>
                                </button>
                              )}
                            </Show>
                          </th>
                        )}
                      </For>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={c.visibleRows()}>
                      {(item) => {
                        const open = () => c.openDetail(item.pid)
                        return (
                          <tr
                            class="proc-row"
                            tabindex="0"
                            onClick={open}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                open()
                              }
                            }}
                          >
                            <td class="proc-num">{item.pid}</td>
                            <td class="proc-name">
                              <span>{item.name || '—'}</span>
                              <Show when={item.protected}>
                                <span
                                  class="tag-muted proc-restricted"
                                  title={
                                    item.protected_reason ||
                                    tt('list.protected', '核心进程：不允许结束或调整优先级')
                                  }
                                >
                                  {tt('list.protectedTag', '保护')}
                                </span>
                              </Show>
                              <Show when={item.restricted}>
                                <span
                                  class="tag-muted proc-restricted"
                                  title={item.restricted_reason || tt('list.restricted', '进程信息不可读')}
                                >
                                  {tt('list.restrictedTag', '受限')}
                                </span>
                              </Show>
                            </td>
                            <td>{item.user || '—'}</td>
                            <td>{item.state || '—'}</td>
                            <td class="proc-num">{fmtKiB(item.rss_kib)}</td>
                            <td class="proc-num">{`${(item.cpu_pct || 0).toFixed(1)}%`}</td>
                            <td class="proc-cmd" title={item.cmdline || ''}>
                              {item.cmdline || '—'}
                            </td>
                          </tr>
                        )
                      }}
                    </For>
                  </tbody>
                </table>
              </Show>
            </Show>
          </div>
          <Show when={!c.loadError() && c.rows().length > 0}>
            <div class="proc-more">
              <span class="muted">
                {tt('list.moreCount', '已显示 {shown} / 共 {total} 个进程', {
                  shown: fmtInt(Math.min(c.shown(), c.rows().length)),
                  total: fmtInt(c.displayTotal()),
                })}
              </span>
              <Show when={c.shown() < c.rows().length}>
                <button type="button" class="btn btn-ghost" onClick={() => c.loadMore()}>
                  {tt('list.more', '加载更多')}
                </button>
              </Show>
              <Show when={!c.query().trim() && c.total() > c.items().length}>
                <span class="muted">
                  {tt('list.capped', '（接口单次最多 {limit} 条，剩余 {rest} 个未返回）', {
                    limit: fmtInt(500),
                    rest: fmtInt(c.total() - c.items().length),
                  })}
                </span>
              </Show>
            </div>
          </Show>
        </section>

        <section class="panel proc-global-tools" aria-label={tt('global.title', '全系统工具')}>
          <div class="panel-head">
            <span class="panel-title">{tt('global.title', '全系统工具')}</span>
            <span class="panel-meta">
              {tt('global.meta', '端口占用 · 进程树 · 只读，点开才读取')}
            </span>
          </div>
          <div class="proc-global-actions">
            <button type="button" class="btn btn-ghost" onClick={() => void c.toggleGlobalPorts()}>
              {c.globalPortsOpen() ? tt('global.portsCollapse', '收起端口') : tt('global.ports', '读取端口')}
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => void c.toggleGlobalTree()}>
              {c.globalTreeOpen()
                ? tt('global.treeCollapse', '收起进程树')
                : tt('global.tree', '读取进程树')}
            </button>
          </div>

          <Show when={c.globalPortsOpen()}>
            <div class="proc-global-body">
              <div class="proc-global-filter">
                <input
                  class="proc-input"
                  type="search"
                  placeholder={tt('global.filterPlaceholder', '过滤端口 / 地址 / 进程名')}
                  aria-label={tt('global.filterAria', '过滤监听端口')}
                  value={c.globalPortsQuery()}
                  onInput={(event) => c.setGlobalPortsQuery(event.currentTarget.value)}
                />
                <button type="button" class="btn btn-ghost" onClick={() => void c.loadGlobalPorts()}>
                  {tt('global.reread', '重新读取')}
                </button>
              </div>
              <Show
                when={!c.globalPortsError()}
                fallback={
                  <div class="proc-error" role="alert">
                    {c.globalPortsError()}
                  </div>
                }
              >
                <PortsTable data={c.globalPorts()} showProcess query={c.globalPortsQuery()} />
              </Show>
            </div>
          </Show>

          <Show when={c.globalTreeOpen()}>
            <div class="proc-global-body">
              <div class="proc-global-filter">
                <button type="button" class="btn btn-ghost" onClick={() => void c.loadGlobalTree()}>
                  {tt('global.reread', '重新读取')}
                </button>
              </div>
              <Show
                when={!c.globalTreeError()}
                fallback={
                  <div class="proc-error" role="alert">
                    {c.globalTreeError()}
                  </div>
                }
              >
                <ProcessTree data={c.globalTree()} />
              </Show>
            </div>
          </Show>
        </section>
      </Show>

      <DetailDrawer c={c} />
    </section>
  )
}
