// 服务管理控制器：列表 / 过滤 / 详情抽屉（状态、日志、配置）/ 受控写动作 /
// 开机启动项与关键服务保护名单。
// 原则：进入视图才请求；不轮询；详情页签按需加载；写动作先确认再发，失败如实展示。
import { createMemo, createSignal } from 'solid-js'
import { errInfo, fetchPluginAvailability, serviceApi } from './api'
import type {
  ControlResult,
  ErrInfo,
  ProtectedEntry,
  Protection,
  ServiceConfig,
  ServiceEnvironment,
  ServiceFilter,
  ServiceItem,
  ServiceLogsResult,
  ServiceStatus,
  StartupResult,
  WriteVerb,
} from './api'

/** 列表分批渲染：默认 30 行 + 加载更多。 */
export const PAGE_SIZE = 30

/** 写动作的中文名。 */
export const VERB_LABEL: Record<WriteVerb, string> = {
  start: '启动',
  stop: '停止',
  restart: '重启',
  reload: '重载',
  enable: '开启开机自启',
  disable: '关闭开机自启',
}

/** 待确认的写动作。 */
export interface WriteConfirmState {
  verb: WriteVerb
  unit: string
  protection: Protection | null
  /** 关键服务停止 / 关自启时要求手动输入单元名。 */
  needType: boolean
}

/** 行内提示（成功绿色 / 警告黄色）。 */
export interface ServiceNotice {
  tone: 'ok' | 'warn'
  text: string
}

/** 服务管理控制器。 */
export function createServiceController() {
  const [availability, setAvailability] = createSignal<'unknown' | 'ready' | 'disabled' | 'missing'>(
    'unknown',
  )
  const [initError, setInitError] = createSignal('')

  const [env, setEnv] = createSignal<ServiceEnvironment | null>(null)
  const [envError, setEnvError] = createSignal('')

  const [items, setItems] = createSignal<ServiceItem[]>([])
  const [total, setTotal] = createSignal(0)
  const [filter, setFilter] = createSignal<ServiceFilter>('all')
  const [query, setQuery] = createSignal('')
  const [shown, setShown] = createSignal(PAGE_SIZE)
  const [loading, setLoading] = createSignal(false)
  const [listError, setListError] = createSignal<ErrInfo | null>(null)

  const [detailOpen, setDetailOpen] = createSignal(false)
  const [detailUnit, setDetailUnit] = createSignal('')
  const [detail, setDetail] = createSignal<ServiceStatus | null>(null)
  const [detailError, setDetailError] = createSignal<ErrInfo | null>(null)
  const [detailTab, setDetailTab] = createSignal<'status' | 'logs' | 'config'>('status')

  const [logs, setLogs] = createSignal<ServiceLogsResult | null>(null)
  const [logsError, setLogsError] = createSignal<ErrInfo | null>(null)
  const [logsSince, setLogsSince] = createSignal('-24h')
  const [logsLoading, setLogsLoading] = createSignal(false)

  const [config, setConfig] = createSignal<ServiceConfig | null>(null)
  const [configError, setConfigError] = createSignal<ErrInfo | null>(null)
  const [configLoading, setConfigLoading] = createSignal(false)

  const [startupOpen, setStartupOpen] = createSignal(false)
  const [startup, setStartup] = createSignal<StartupResult | null>(null)
  const [startupError, setStartupError] = createSignal<ErrInfo | null>(null)
  const [protectedOpen, setProtectedOpen] = createSignal(false)
  const [protectedList, setProtectedList] = createSignal<ProtectedEntry[] | null>(null)
  const [protectedError, setProtectedError] = createSignal<ErrInfo | null>(null)

  const [confirm, setConfirm] = createSignal<WriteConfirmState | null>(null)
  const [confirmInput, setConfirmInput] = createSignal('')
  const [confirmMsg, setConfirmMsg] = createSignal('')
  const [writeBusy, setWriteBusy] = createSignal(false)
  const [notice, setNotice] = createSignal<ServiceNotice | null>(null)

  let disposed = false
  let listGen = 0
  let detailGen = 0
  let logsGen = 0

  /** 写动作是否结构性不可用（宿主 root 通道未开放）。 */
  const writeBlocked = () => !env()?.can_control
  const writeBlockedReason = () =>
    env()
      ? env()!.control_reason ||
        '服务启停需要宿主 root 权限，当前受控提权通道未开放 systemctl 写动词。'
      : '正在检测宿主环境…'
  const writeHint = () =>
    env()?.control_hint || '请在宿主终端执行 systemctl 命令；本页可查看状态、日志与配置。'

  /** 探测插件可用性；就绪后先读环境能力，再读列表。 */
  async function init(): Promise<void> {
    setInitError('')
    try {
      const state = await fetchPluginAvailability('service')
      if (disposed) return
      setAvailability(state)
      if (state !== 'ready') return
      await loadEnv()
      await loadList(true)
    } catch (err) {
      if (!disposed) setInitError(errInfo(err).message)
    }
  }

  /** service.environment：systemd 是否可用、写动作提权通道是否开放。 */
  async function loadEnv(): Promise<ServiceEnvironment | null> {
    setEnvError('')
    try {
      const data = await serviceApi.environment()
      if (disposed) return null
      setEnv(data)
      if (!data.available) setEnvError(data.reason || '宿主未提供 systemd')
      return data
    } catch (err) {
      if (disposed) return null
      const info = errInfo(err)
      setEnvError(info.message)
      setEnv({
        available: false,
        reason: info.message,
        hint: info.hint ?? '',
        has_journal: false,
        can_control: false,
        control_reason: info.message,
        control_hint: '请确认服务管理插件已安装并运行。',
      })
      return null
    }
  }

  /** service.list：按过滤条件读单元行；失败保留错误与重试出口。 */
  async function loadList(reset = true): Promise<void> {
    const gen = ++listGen
    setLoading(true)
    setListError(null)
    try {
      const data = await serviceApi.list(filter())
      if (disposed || gen !== listGen) return
      setItems(data.items ?? [])
      setTotal(data.total ?? 0)
      if (reset) setShown(PAGE_SIZE)
      if (!data.available) {
        setListError({ message: data.error || '宿主 systemd 不可用', hint: data.hint })
      }
    } catch (err) {
      if (disposed || gen !== listGen) return
      setItems([])
      setTotal(0)
      setListError(errInfo(err))
    } finally {
      if (!disposed && gen === listGen) setLoading(false)
    }
  }

  /** 切换过滤条件并重读。 */
  function changeFilter(next: ServiceFilter): void {
    if (filter() === next) return
    setFilter(next)
    setShown(PAGE_SIZE)
    void loadList(true)
  }

  /** 搜索：客户端过滤服务名 / 说明，重置分页。 */
  function changeQuery(value: string): void {
    setQuery(value)
    setShown(PAGE_SIZE)
  }

  /** 加载更多。 */
  function loadMore(): void {
    setShown((prev) => Math.min(prev + PAGE_SIZE, visibleItems().length))
  }

  const visibleItems = createMemo(() => {
    const needle = query().trim().toLowerCase()
    if (!needle) return items()
    return items().filter(
      (item) =>
        (item.name ?? '').toLowerCase().includes(needle) ||
        (item.description ?? '').toLowerCase().includes(needle),
    )
  })
  const shownItems = createMemo(() => visibleItems().slice(0, shown()))

  /** 打开详情抽屉：重置页签与按需数据。 */
  function openDetail(unit: string): void {
    if (!unit) return
    detailGen += 1
    logsGen += 1
    setDetailUnit(unit)
    setDetailOpen(true)
    setDetail(null)
    setDetailError(null)
    setDetailTab('status')
    setLogs(null)
    setLogsError(null)
    setConfig(null)
    setConfigError(null)
    void loadDetail()
  }

  /** service.status：详情主体。 */
  async function loadDetail(): Promise<void> {
    const unit = detailUnit()
    if (!unit) return
    const gen = detailGen
    try {
      const data = await serviceApi.status(unit)
      if (disposed || gen !== detailGen) return
      setDetail(data)
    } catch (err) {
      if (disposed || gen !== detailGen) return
      setDetailError(errInfo(err))
    }
  }

  /** 关闭详情：作废在途响应并清空按需数据。 */
  function closeDetail(): void {
    detailGen += 1
    logsGen += 1
    setDetailOpen(false)
    setDetailUnit('')
    setDetail(null)
    setDetailError(null)
    setLogs(null)
    setLogsError(null)
    setConfig(null)
    setConfigError(null)
  }

  /** 切页签：日志 / 配置首次打开才请求，避免一次开抽屉发三个请求。 */
  function selectTab(tab: 'status' | 'logs' | 'config'): void {
    setDetailTab(tab)
    if (tab === 'logs' && logs() === null) void loadLogs()
    if (tab === 'config' && config() === null) void loadConfig()
  }

  /** service.logs：按时间窗读尾部行。 */
  async function loadLogs(): Promise<void> {
    const unit = detailUnit()
    if (!unit) return
    const gen = ++logsGen
    const since = logsSince()
    setLogsLoading(true)
    setLogsError(null)
    try {
      const data = await serviceApi.logs(unit, since)
      if (disposed || gen !== logsGen || detailUnit() !== unit) return
      setLogs({ ...data, lines: data.lines ?? [] })
    } catch (err) {
      if (disposed || gen !== logsGen || detailUnit() !== unit) return
      setLogsError(errInfo(err))
    } finally {
      if (gen === logsGen) setLogsLoading(false)
    }
  }

  /** service.config.get：只读展示单元文件与 drop-in。 */
  async function loadConfig(): Promise<void> {
    const unit = detailUnit()
    if (!unit) return
    setConfigLoading(true)
    setConfigError(null)
    try {
      const data = await serviceApi.configGet(unit)
      if (disposed || detailUnit() !== unit) return
      setConfig(data)
    } catch (err) {
      if (disposed || detailUnit() !== unit) return
      setConfigError(errInfo(err))
    } finally {
      setConfigLoading(false)
    }
  }

  /** 日志时间窗变化：立即重读。 */
  function changeLogsSince(next: string): void {
    setLogsSince(next)
    setLogs(null)
    void loadLogs()
  }

  /** 取某单元的 protection：详情已加载就用详情，否则为空（列表行不带保护信息）。 */
  function protectionOf(unit: string): Protection | null {
    const data = detail()
    return data && data.name === unit ? data.protection : null
  }

  /**
   * 请求一个写动作：不可用时直接说明原因；危险动作（停止 / 重启 / 关自启）先确认；
   * 关键服务的停止 / 关自启再要求手动输入单元名。
   */
  async function requestWrite(
    verb: WriteVerb,
    unit: string,
    protection?: Protection | null,
  ): Promise<void> {
    setConfirmMsg('')
    setNotice(null)
    if (writeBlocked()) {
      setNotice({ tone: 'warn', text: `${writeBlockedReason()} ${writeHint()}` })
      return
    }
    let guard = protection ?? protectionOf(unit)
    // 列表行不带 protection：写动作前先读一次详情，关键服务仍要走「输入服务名」这一级。
    if (guard === null) {
      try {
        const data = await serviceApi.status(unit)
        if (disposed) return
        guard = data.protection
      } catch (err) {
        if (disposed) return
        guard = null
        setNotice({
          tone: 'warn',
          text: `${errInfo(err).message}；未能读取保护信息，请先打开服务详情核对后再操作。`,
        })
      }
    }
    const needType = Boolean(guard?.protected) && (verb === 'stop' || verb === 'disable')
    // 受保护单元的**任何**写动作都要求 danger_ack（后端先拒、不交给下游），
    // 因此只要在保护名单内就必须走确认框，确认后带上 danger_ack。
    const dangerous =
      verb === 'stop' || verb === 'restart' || verb === 'disable' || Boolean(guard?.protected)
    if (!dangerous) {
      void performControl(verb, unit, false)
      return
    }
    setConfirmInput('')
    setConfirm({ verb, unit, protection: guard ?? null, needType })
  }

  /** 真正发请求：成功刷新列表与详情，失败把后端原文 + hint 留在确认框里。 */
  async function performControl(verb: WriteVerb, unit: string, dangerAck: boolean): Promise<void> {
    if (writeBusy()) return
    setWriteBusy(true)
    setConfirmMsg('')
    try {
      const data: ControlResult = await serviceApi.control(verb, unit, dangerAck)
      if (disposed) return
      setConfirm(null)
      setConfirmInput('')
      setNotice({
        tone: data.applied === false ? 'warn' : 'ok',
        text: `已${VERB_LABEL[verb]} ${unit}（当前 ${data.active_state || '未知'} / ${data.enabled || '未知'}）`,
      })
      await loadList(false)
      if (detailOpen() && detailUnit() === unit) await loadDetail()
    } catch (err) {
      if (disposed) return
      const info = errInfo(err)
      setConfirmMsg(`${info.message}${info.hint ? ` ${info.hint}` : ''}`)
    } finally {
      setWriteBusy(false)
    }
  }

  /** 提交确认框：关键服务必须输入完全一致的单元名。 */
  function submitConfirm(): void {
    const state = confirm()
    if (!state) return
    if (state.needType && confirmInput().trim() !== state.unit) return
    // 确认框本身就是二级确认：对受保护单元带上 danger_ack（非保护单元该字段被忽略）。
    void performControl(state.verb, state.unit, true)
  }

  /** 关闭确认框。 */
  function closeConfirm(): void {
    if (writeBusy()) return
    setConfirm(null)
    setConfirmInput('')
    setConfirmMsg('')
  }

  /** 关闭行内提示。 */
  function dismissNotice(): void {
    setNotice(null)
  }

  /** 开机启动项：首次展开才读取。 */
  async function toggleStartup(): Promise<void> {
    if (startupOpen()) {
      setStartupOpen(false)
      return
    }
    setStartupOpen(true)
    setStartupError(null)
    if (startup()) return
    try {
      const data = await serviceApi.startupList()
      if (!disposed) setStartup({ ...data, items: data.items ?? [] })
    } catch (err) {
      if (!disposed) setStartupError(errInfo(err))
    }
  }

  /** 关键服务保护名单：首次展开才读取。 */
  async function toggleProtected(): Promise<void> {
    if (protectedOpen()) {
      setProtectedOpen(false)
      return
    }
    setProtectedOpen(true)
    setProtectedError(null)
    if (protectedList()) return
    try {
      const data = await serviceApi.protectedList()
      if (!disposed) setProtectedList(data.units ?? [])
    } catch (err) {
      if (!disposed) setProtectedError(errInfo(err))
    }
  }

  /** 卸载清理：作废在途响应（本视图不建定时器 / 不轮询）。 */
  function dispose(): void {
    disposed = true
  }

  return {
    availability,
    initError,
    env,
    envError,
    items,
    total,
    filter,
    query,
    shown,
    loading,
    listError,
    detailOpen,
    detailUnit,
    detail,
    detailError,
    detailTab,
    logs,
    logsError,
    logsSince,
    logsLoading,
    config,
    configError,
    configLoading,
    startupOpen,
    startup,
    startupError,
    protectedOpen,
    protectedList,
    protectedError,
    confirm,
    confirmInput,
    setConfirmInput,
    confirmMsg,
    writeBusy,
    notice,
    visibleItems,
    shownItems,
    writeBlocked,
    writeBlockedReason,
    writeHint,
    init,
    loadEnv,
    loadList,
    changeFilter,
    changeQuery,
    loadMore,
    openDetail,
    closeDetail,
    loadDetail,
    selectTab,
    loadLogs,
    changeLogsSince,
    requestWrite,
    submitConfirm,
    closeConfirm,
    dismissNotice,
    toggleStartup,
    toggleProtected,
    dispose,
  }
}

/** 控制器类型（组件 props 用）。 */
export type ServiceController = ReturnType<typeof createServiceController>
