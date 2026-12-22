// 容器页签：列表（20 行分页 + 加载更多）、状态、CPU / 内存统计、行内日志 / 详情 / 健康检查 /
// 启停 / 重启 / 限额。保护名单行带锁标并禁用全部操作。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import type { StatusTone } from '../../components'
import { fmtBytes, stateLabel, tt } from './api'
import type { ContainerEntry, StatsResult } from './types'
import type { ContainerListSection } from './useContainerList'
import type { DrawerSection } from './useDrawer'

function stateTone(state: string): StatusTone {
  if (state === 'running') return 'ok'
  if (state === 'restarting' || state === 'paused') return 'warn'
  if (state === 'exited' || state === 'created') return 'na'
  return 'fail'
}

function LockIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      aria-hidden="true"
    >
      <path d="M6 9V7a4 4 0 0 1 8 0v2" />
      <path d="M4.5 9h11v8.5h-11z" />
      <path d="M10 12.5v2.5" />
    </svg>
  )
}

function MemoryBar(props: { percent: number; usage: number }) {
  const p = () => Math.max(0, Math.min(100, props.percent || 0))
  return (
    <span class="ctr-mem">
      <span
        class={['ctr-bar', { 'is-warn': p() >= 70 && p() < 90, 'is-high': p() >= 90 }]}
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={String(Math.round(p()))}
        aria-label={tt('stats.memAria', '内存占用 {n}%', { n: Math.round(p()) })}
        title={`${p().toFixed(1)}% · ${fmtBytes(props.usage)}`}
      >
        <span class="ctr-bar-fill" style={{ width: `${p().toFixed(1)}%` }} />
      </span>
      <span class="ctr-mem-text">{fmtBytes(props.usage)}</span>
    </span>
  )
}

export default function ContainersTab(props: {
  list: ContainerListSection
  drawer: DrawerSection
  onLimits: (c: ContainerEntry) => void
}) {
  const state = () => props.list.state
  const statsOf = (id: string): StatsResult | null | undefined => state().stats[id]
  const countText = () =>
    tt('list.count', '已显示 {shown} / 共 {total} 个容器', {
      shown: Math.min(state().shown, state().items.length),
      total: state().items.length,
    }) + (state().all ? tt('list.countAll', '（含已停止）') : '')

  return (
    <section class="panel ctr-panel" aria-label={tt('list.title', '容器列表')}>
      <div class="panel-head">
        <span class="panel-title">{tt('list.title', '容器列表')}</span>
        <span class="panel-meta">
          <span class="ctr-count">{state().loaded && !state().error ? countText() : ''}</span>
          <button type="button" class="btn btn-ghost ctr-mini-btn" onClick={() => void props.list.toggleAll()}>
            {state().all
              ? tt('list.onlyRunning', '只看运行中')
              : tt('list.includeStopped', '包含已停止的容器')}
          </button>
          <button
            type="button"
            class="btn btn-ghost ctr-mini-btn"
            disabled={state().loading}
            onClick={() => void props.list.reload()}
          >
            {state().loading ? tt('common.refreshing', '刷新中…') : tt('common.refresh', '刷新')}
          </button>
        </span>
      </div>

      <Show
        when={state().error}
        fallback={
          <Show
            when={state().loaded}
            fallback={<Loading label={tt('list.loading', '正在读取容器列表')} minHeight="140px" />}
          >
            <Show
              when={state().items.length}
              fallback={
                <EmptyState
                  title={
                    state().all
                      ? tt('list.emptyAll', '没有任何容器')
                      : tt('list.emptyRunning', '没有运行中的容器')
                  }
                  description={
                    state().all
                      ? tt('list.emptyAllDesc', '本机没有任何 Docker 容器。')
                      : tt('list.emptyRunningDesc', '当前没有运行中的容器；点上方「包含已停止的容器」可看全部。')
                  }
                  actionText={tt('common.refresh', '刷新')}
                  onAction={() => void props.list.reload()}
                />
              }
            >
              <div class="ctr-table-wrap">
                <table class="ctr-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('col.name', '名称')}</th>
                      <th scope="col">{tt('col.image', '镜像')}</th>
                      <th scope="col">{tt('col.state', '状态')}</th>
                      <th scope="col">CPU</th>
                      <th scope="col">{tt('col.memory', '内存')}</th>
                      <th scope="col">{tt('col.uptime', '运行时长')}</th>
                      <th scope="col">{tt('col.ops', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={state().items.slice(0, state().shown)}>
                      {(c) => {
                        const stats = () => statsOf(c.id)
                        const running = () => c.state === 'running'
                        const cpuText = () => {
                          const s = stats()
                          return typeof s?.cpu_percent === 'number' ? `${s.cpu_percent.toFixed(1)}%` : '—'
                        }
                        return (
                          <tr data-id={c.id}>
                            <td data-label={tt('col.name', '名称')} class="ctr-name">
                              <span class="ctr-name-text">{c.name || c.id}</span>
                              <Show when={c.protected}>
                                <span
                                  class="ctr-lock"
                                  title={tt('list.protected', '核心服务容器，不允许在此操作')}
                                  aria-label={tt('list.protected', '核心服务容器，不允许在此操作')}
                                >
                                  <LockIcon />
                                </span>
                              </Show>
                            </td>
                            <td data-label={tt('col.image', '镜像')} class="ctr-image mono">
                              {c.image || '—'}
                            </td>
                            <td data-label={tt('col.state', '状态')}>
                              <StatusDot tone={stateTone(c.state)} label={stateLabel(c.state)} detail={c.status} />
                            </td>
                            <td data-label="CPU" class="ctr-num">
                              {cpuText()}
                            </td>
                            <td data-label={tt('col.memory', '内存')}>
                              <Show
                                when={stats()?.memory}
                                fallback={<span class="ctr-num">—</span>}
                              >
                                {(mem) => <MemoryBar percent={mem().percent} usage={mem().usage} />}
                              </Show>
                            </td>
                            <td data-label={tt('col.uptime', '运行时长')} class="ctr-uptime">
                              {c.status || '—'}
                            </td>
                            <td data-label={tt('col.ops', '操作')} class="ctr-ops">
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected}
                                onClick={() => props.drawer.open('logs', c)}
                              >
                                {tt('op.logs', '日志')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected}
                                onClick={() => props.drawer.open('detail', c)}
                              >
                                {tt('op.detail', '详情')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected}
                                onClick={() => props.drawer.open('health', c)}
                              >
                                {tt('op.health', '健康检查')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected || running()}
                                onClick={() => void props.list.start(c)}
                              >
                                {state().rowBusy[c.id]
                                  ? tt('common.processing', '处理中…')
                                  : tt('op.start', '启动')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected || !running()}
                                onClick={() => props.list.askAction('stop', c)}
                              >
                                {tt('op.stop', '停止')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected || !running()}
                                onClick={() => props.list.askAction('restart', c)}
                              >
                                {tt('op.restart', '重启')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost"
                                disabled={c.protected}
                                onClick={() => props.onLimits(c)}
                              >
                                {tt('op.limits', '限额')}
                              </button>
                            </td>
                          </tr>
                        )
                      }}
                    </For>
                  </tbody>
                </table>
              </div>
              <Show when={state().shown < state().items.length}>
                <div class="ctr-more">
                  <button type="button" class="btn" onClick={() => props.list.loadMore()}>
                    {tt('list.more', '加载更多')}
                  </button>
                </div>
              </Show>
            </Show>
          </Show>
        }
      >
        <ErrorState
          title={tt('list.errorTitle', '容器列表读取失败')}
          message={state().error}
          hint={state().errorHint}
          code={state().errorCode}
          onRetry={() => void props.list.reload()}
        />
      </Show>
    </section>
  )
}
