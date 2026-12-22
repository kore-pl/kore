// 概览（默认视图）：健康焦点 + 四项指标 + 快捷入口 + 插件 / 告警状态 + 待办 + 详情。
// 此 key 对应旧模块 web/app.js（概览区），样式随视图加载（dashboard.css），不进首屏。
//
// 数据口径（一次性拉取，不轮询、不起定时器，G-19）：
//   monitor.system（插件）→ 不可用时降级 /api/v1/system/metrics（内核采样，字段更少，如实标注）
//   /api/v1/plugins、/api/v1/alerts、/api/v1/scheduler/tasks、/api/v1/system/info 各自独立降级。
// 卸载清理：onSettled 返回的清理函数中止在途请求并作废后续回填（generation 守卫）。
import { Show, createMemo, createSignal, onSettled } from 'solid-js'
import { apiGet, invoke, toApiError } from '../../api/client'
import type { ApiRequestInit } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { t } from '../../i18n'
import { formatTime } from '../../utils/format'
import Details from './Details'
import HealthHero from './HealthHero'
import Metrics from './Metrics'
import { AlertsCard, PluginsCard } from './StatusPanels'
import TodoPanel, { QuickActions } from './TodoPanel'
import { buildHealth } from './health'
import { Icon } from './icons'
import {
  countAlerts,
  countPlugins,
  snapshotFromKernel,
  snapshotFromPlugin,
} from './system'
import { buildTodos } from './todos'
import { dataOf, errorOf, loadError, loadOk } from './types'
import type {
  AlertsList,
  KernelMetrics,
  Loadable,
  MonitorSystem,
  PluginList,
  PluginStatus,
  SchedulerList,
  SchedulerTask,
  SystemInfoReport,
  SystemSnapshot,
} from './types'
import './dashboard.css'

export default function DashboardView() {
  const [system, setSystem] = createSignal<Loadable<SystemSnapshot>>({ status: 'loading' })
  const [plugins, setPlugins] = createSignal<Loadable<PluginStatus[]>>({ status: 'loading' })
  const [alerts, setAlerts] = createSignal<Loadable<AlertsList>>({ status: 'loading' })
  const [tasks, setTasks] = createSignal<Loadable<SchedulerTask[]>>({ status: 'loading' })
  const [info, setInfo] = createSignal<Loadable<SystemInfoReport>>({ status: 'loading' })
  const [checkedAt, setCheckedAt] = createSignal('')
  const [refreshing, setRefreshing] = createSignal(false)
  const [systemNote, setSystemNote] = createSignal('')

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null

  const systemData = () => dataOf(system())
  const pluginsData = () => dataOf(plugins())
  const alertsData = () => dataOf(alerts())
  const tasksData = () => dataOf(tasks())
  const infoData = () => dataOf(info())

  const initialLoading = createMemo(() =>
    [system(), plugins(), alerts(), tasks(), info()].every((value) => value.status === 'loading'),
  )

  const todosLoading = createMemo(
    () =>
      system().status === 'loading' ||
      plugins().status === 'loading' ||
      alerts().status === 'loading' ||
      tasks().status === 'loading',
  )

  const allFailed = createMemo(
    () =>
      system().status === 'error' &&
      plugins().status === 'error' &&
      alerts().status === 'error' &&
      tasks().status === 'error' &&
      info().status === 'error',
  )

  const health = createMemo(() => {
    const pluginList = pluginsData()
    const alertBody = alertsData()
    return buildHealth({
      system: systemData(),
      pluginCounts: pluginList === null ? null : countPlugins(pluginList),
      alertCounts: alertBody === null ? null : countAlerts(alertBody.alerts),
      alertsKnown: alertBody !== null,
      tasks: tasksData(),
    })
  })

  const todos = createMemo(() =>
    buildTodos({
      system: systemData(),
      plugins: pluginsData(),
      alerts: alertsData()?.alerts ?? null,
      tasks: tasksData(),
    }),
  )

  const failureDetail = () =>
    [
      `系统指标：${systemNote() || errorOf(system())?.message || '失败'}`,
      `插件：${errorOf(plugins())?.message ?? '失败'}`,
      `告警：${errorOf(alerts())?.message ?? '失败'}`,
      `计划任务：${errorOf(tasks())?.message ?? '失败'}`,
      `系统信息：${errorOf(info())?.message ?? '失败'}`,
    ].join('\n')

  async function load(): Promise<void> {
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    const init: ApiRequestInit = { signal: ctrl.signal }
    setRefreshing(true)
    const current = () => !disposed && gen === generation

    const settle = async <T,>(work: () => Promise<T>, apply: (value: Loadable<T>) => void): Promise<void> => {
      try {
        const value = await work()
        if (current()) apply(loadOk(value))
      } catch (err) {
        if (!current()) return
        const error = toApiError(err)
        if (error.code === 'E_ABORTED') return
        apply(loadError<T>(error))
      }
    }

    // 系统指标：先插件、后内核；两层都失败才是 error（保留两段原因）。
    const systemTask = (async () => {
      let reason = ''
      try {
        const data = await invoke<MonitorSystem>('monitor', 'system', {})
        if (!current()) return
        if (data && data.cpu) {
          setSystem(loadOk(snapshotFromPlugin(data)))
          setSystemNote('')
          return
        }
        reason = '监控插件没有返回系统数据'
      } catch (err) {
        if (!current()) return
        const error = toApiError(err)
        if (error.code === 'E_ABORTED') return
        reason = `监控插件不可用（${error.message}）`
      }
      try {
        const kernel = await apiGet<KernelMetrics>('/api/v1/system/metrics', init)
        if (!current()) return
        setSystem(loadOk(snapshotFromKernel(kernel, reason)))
        setSystemNote('')
      } catch (err) {
        if (!current()) return
        const error = toApiError(err)
        if (error.code === 'E_ABORTED') return
        setSystem(loadError<SystemSnapshot>(error))
        setSystemNote(`${reason}；内核采样也不可用（${error.message}）`)
      }
    })()

    await Promise.allSettled([
      systemTask,
      settle(
        () => apiGet<PluginList>('/api/v1/plugins', init).then((body) => (Array.isArray(body.plugins) ? body.plugins : [])),
        setPlugins,
      ),
      settle(() => apiGet<AlertsList>('/api/v1/alerts?limit=20', init), setAlerts),
      settle(
        () =>
          apiGet<SchedulerList>('/api/v1/scheduler/tasks', init).then((body) =>
            Array.isArray(body.tasks) ? body.tasks : [],
          ),
        setTasks,
      ),
      settle(() => apiGet<SystemInfoReport>('/api/v1/system/info', init), setInfo),
    ])

    if (!current()) return
    setCheckedAt(formatTime(new Date(), { timeOnly: true }))
    setRefreshing(false)
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      generation++
      controller?.abort()
    }
  })

  return (
    <div class="dash">
      <header class="dash-head">
        <div class="dash-head-text">
          <p class="dash-eyebrow-label">{t('nav.brandSub', undefined, '控制台')}</p>
          <h1 class="dash-title">{t('nav.dashboard', undefined, '概览')}</h1>
          <p class="dash-sub">一眼看清这台机器的健康、插件与告警；进入页面时拉取一次，不轮询。</p>
        </div>
        <div class="dash-head-actions">
          <Show when={checkedAt()}>
            <span class="dash-caption">检查于 {checkedAt()}</span>
          </Show>
          <button type="button" class="dash-btn" onClick={() => void load()} disabled={refreshing()}>
            <Icon name="refresh" size={14} class={refreshing() ? 'is-spinning' : undefined} />
            {refreshing() ? '检测中…' : '重新检测'}
          </button>
        </div>
      </header>

      <Show when={initialLoading()}>
        <Loading variant="skeleton" lines={7} label="正在读取概览" />
      </Show>

      <Show when={!initialLoading()}>
        <Show
          when={allFailed()}
          fallback={
            <>
              <HealthHero
                health={health()}
                checkedAt={checkedAt()}
                refreshing={refreshing()}
                onRefresh={() => void load()}
              />
              <Metrics system={system()} onRetry={() => void load()} errorHint={systemNote()} />
              <QuickActions />
              <div class="dash-columns">
                <PluginsCard
                  plugins={plugins()}
                  supervisor={infoData()?.supervisor ?? null}
                  onRetry={() => void load()}
                />
                <AlertsCard alerts={alerts()} onRetry={() => void load()} />
              </div>
              <TodoPanel items={todos()} loading={todosLoading()} />
              <Details info={info()} system={system()} onRetry={() => void load()} />
            </>
          }
        >
          <ErrorState
            title="概览数据读取失败"
            message="系统指标、插件、告警、计划任务与系统信息都没有响应。"
            hint="请确认 Kore 服务正在运行、网络可达，然后点重试；如果刚升级过，刷新页面再试。"
            code={errorOf(system())?.code}
            detail={failureDetail()}
            onRetry={() => void load()}
          />
        </Show>
      </Show>
    </div>
  )
}
