// 批量操作的状态机与执行器：选场景 → 选操作与目标 → 预览 → 逐条执行。
// 所有插件调用经 ./api.ts（共享 client 封装）；卸载时 abort 在途请求并停止后续条目。
// 串行执行是刻意的：批量动作会改线上服务，逐条结果必须一一对应，失败也不中断其它条目。
import { createMemo, createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import {
  LIST_TIMEOUT_MS,
  errHint,
  errText,
  fetchInstalledPlugins,
  invokeBatch,
  isAborted,
  pluginAvailability,
} from './api'
import { tt } from './copy'
import { summarizeResult, targetKey, targetName } from './display'
import { SCENARIOS } from './scenarios'
import type {
  BatchOp,
  BatchResult,
  BatchScenario,
  BatchTarget,
  BlockedScenario,
  Phase,
  PluginAvailability,
  Progress,
  ScenarioId,
  StatusTone,
  Step,
} from './types'

function emptyProgress(): Progress {
  return { done: 0, ok: 0, fail: 0, total: 0, current: '' }
}

export function createBatchController() {
  // 卸载后就地丢弃一切在途结果；runToken 让「新一批」覆盖旧一批的循环。
  let disposed = false
  let runToken = 0
  let runAbort: AbortController | null = null

  const [step, setStep] = createSignal<Step>(0)
  const [scenario, setScenario] = createSignal<BatchScenario | null>(null)
  const [op, setOp] = createSignal<BatchOp | null>(null)
  const [targets, setTargets] = createSignal<BatchTarget[]>([])
  const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set<string>())
  const [phase, setPhase] = createSignal<Phase>('idle')
  const [listError, setListError] = createSignal<ApiError | null>(null)
  const [results, setResults] = createSignal<BatchResult[]>([])
  const [progress, setProgress] = createSignal<Progress>(emptyProgress())
  const [failedTargets, setFailedTargets] = createSignal<BatchTarget[]>([])
  const [confirmOpen, setConfirmOpen] = createSignal(false)
  const [status, setStatusSignal] = createSignal<{ text: string; tone: StatusTone }>({
    text: '',
    tone: 'muted',
  })
  const [availability, setAvailability] = createSignal<Record<ScenarioId, PluginAvailability>>({
    site: 'unknown',
    container: 'unknown',
  })
  const [blocked, setBlocked] = createSignal<BlockedScenario | null>(null)

  const picked = createMemo(() => targets().filter((target) => selected().has(targetKey(target))))
  const selectedCount = createMemo(() => picked().length)
  const opContext = createMemo(() => {
    const sc = scenario()
    const targetOp = op()
    return sc && targetOp ? { scenario: sc, op: targetOp } : null
  })
  const previewContext = createMemo(() => {
    const ctx = opContext()
    return ctx ? { ...ctx, targets: picked() } : null
  })

  function setStatus(text: string, tone: StatusTone = 'muted'): void {
    setStatusSignal({ text, tone })
  }

  /** 插件可用性（未探测到按 unknown，进场景后由真实 invoke 错误兜底）。 */
  function availabilityOf(id: ScenarioId): PluginAvailability {
    return availability()[id] ?? 'unknown'
  }

  /** 读插件列表，标出站点 / 容器插件是否可用；失败不挡路（错误留给真实调用）。 */
  async function init(): Promise<void> {
    try {
      const plugins = await fetchInstalledPlugins()
      if (disposed) return
      const next: Record<ScenarioId, PluginAvailability> = { site: 'unknown', container: 'unknown' }
      for (const item of SCENARIOS) next[item.id] = pluginAvailability(plugins, item.plugin)
      setAvailability(next)
    } catch {
      // 探测失败不是致命错误：场景仍可进入，invoke 的错误会给出「怎么办」。
    }
  }

  /** 选场景：插件缺失 / 未启用时给可操作空态，不进入下一步。 */
  function pickScenario(next: BatchScenario): void {
    const state = availabilityOf(next.id)
    if (state === 'missing' || state === 'disabled') {
      setBlocked({ scenario: next, state })
      return
    }
    setBlocked(null)
    setScenario(next)
    setOp(null)
    setTargets([])
    setSelected(new Set<string>())
    setResults([])
    setFailedTargets([])
    setListError(null)
    setProgress(emptyProgress())
    setPhase('idle')
    setStep(1)
    setStatus('')
  }

  /** 选操作并读取该操作下的可处理目标。 */
  async function chooseOp(next: BatchOp): Promise<void> {
    const sc = scenario()
    setOp(next)
    await loadTargets(sc, next)
  }

  async function loadTargets(sc: BatchScenario | null, targetOp: BatchOp): Promise<void> {
    if (!sc) return
    setPhase('loadingTargets')
    setListError(null)
    setStatus(tt('loadingTargets', '正在读取可处理的目标…'))
    try {
      const data = await invokeBatch<unknown>(
        sc.plugin,
        sc.listMethod,
        sc.listParams,
        undefined,
        LIST_TIMEOUT_MS,
      )
      // 用户可能已换了操作或离开视图：过期响应直接丢弃。
      if (disposed || op() !== targetOp) return
      const eligible = sc.parse(data).filter((target) => targetOp.eligible(target))
      setTargets(eligible)
      setSelected(new Set(eligible.map(targetKey)))
      setPhase('targets')
      setStatus(
        eligible.length ? tt('targetsLoaded', '已读取 {n} 个可处理目标', { n: eligible.length }) : '',
        eligible.length ? 'ok' : 'muted',
      )
    } catch (err) {
      if (disposed || op() !== targetOp || isAborted(err)) return
      setTargets([])
      setSelected(new Set<string>())
      setListError(toApiError(err))
      setPhase('targetsError')
      setStatus(errText(err), 'fail')
    }
  }

  /** 读取目标失败后的重试（沿用当前场景与操作）。 */
  function retryLoad(): void {
    const sc = scenario()
    const targetOp = op()
    if (sc && targetOp) void loadTargets(sc, targetOp)
  }

  function toggle(key: string): void {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function setAll(on: boolean): void {
    setSelected(on ? new Set(targets().map(targetKey)) : new Set<string>())
  }

  /** 进入预览；一个都没勾选时留在原地并提示。 */
  function goPreview(): void {
    if (!selectedCount()) {
      setStatus(tt('pickOne', '请至少勾选一个目标再继续。'), 'fail')
      return
    }
    setStep(2)
    setStatus('')
  }

  /** 上一步：预览 → 目标；目标 → 场景。执行中不可回退。 */
  function goBack(): void {
    if (step() === 2) {
      setStep(1)
      setStatus('')
      return
    }
    if (step() === 1) {
      setStep(0)
      setStatus('')
      setBlocked(null)
    }
  }

  /** 点执行：危险操作先弹确认框，其余直接跑。 */
  function requestExecute(): void {
    const targetOp = op()
    if (!targetOp || !selectedCount()) return
    if (targetOp.dangerous) {
      setConfirmOpen(true)
      return
    }
    void run(picked())
  }

  function confirmExecute(): void {
    setConfirmOpen(false)
    void run(picked())
  }

  function cancelConfirm(): void {
    setConfirmOpen(false)
  }

  /** 逐条串行执行；某条失败只记结果，不中断后续条目。 */
  async function run(list: BatchTarget[]): Promise<void> {
    const sc = scenario()
    const targetOp = op()
    if (!sc || !targetOp || list.length === 0) return

    runAbort?.abort()
    const token = ++runToken
    const abort = new AbortController()
    runAbort = abort

    setStep(3)
    setPhase('running')
    setResults([])
    setFailedTargets([])
    setProgress({ done: 0, ok: 0, fail: 0, total: list.length, current: '' })
    setStatus('')

    const failed: BatchTarget[] = []
    const collected: BatchResult[] = []
    let ok = 0
    let fail = 0
    let done = 0

    for (let index = 0; index < list.length; index += 1) {
      // 卸载 / 新一批：下一轮循环前停下，不再发后续请求。
      if (disposed || token !== runToken || abort.signal.aborted) return
      const target = list[index]
      const name = targetName(target)
      setProgress({ done, ok, fail, total: list.length, current: name })
      setStatus(tt('processing', '正在处理 {i}/{total}：{name}', { i: index + 1, total: list.length, name }))
      try {
        const data = await invokeBatch<unknown>(sc.plugin, targetOp.method, targetOp.params(target), abort.signal)
        if (disposed || token !== runToken) return
        ok += 1
        collected.push({ key: `${targetKey(target)}#${index}`, name, ok: true, detail: summarizeResult(data) })
      } catch (err) {
        if (disposed || token !== runToken || isAborted(err)) return
        fail += 1
        failed.push(target)
        collected.push({
          key: `${targetKey(target)}#${index}`,
          name,
          ok: false,
          detail: `${errText(err)}。${errHint(err)}`,
        })
      }
      done = index + 1
      setResults([...collected])
      setProgress({ done, ok, fail, total: list.length, current: name })
    }

    if (disposed || token !== runToken) return
    setFailedTargets(failed)
    setPhase('done')
    setStatus(
      tt('done', '完成：成功 {ok} 项 / 失败 {fail} 项 / 共 {total} 项', {
        ok,
        fail,
        total: list.length,
      }),
      fail ? 'fail' : 'ok',
    )
  }

  /** 只重试上一批的失败项。 */
  function retryFailed(): void {
    const list = failedTargets()
    if (list.length) void run(list)
  }

  /** 再做一批：回到场景选择并清空运行态。 */
  function reset(): void {
    runToken += 1
    runAbort?.abort()
    runAbort = null
    setStep(0)
    setScenario(null)
    setOp(null)
    setTargets([])
    setSelected(new Set<string>())
    setResults([])
    setFailedTargets([])
    setListError(null)
    setProgress(emptyProgress())
    setPhase('idle')
    setStatus('')
    setConfirmOpen(false)
    setBlocked(null)
  }

  /** 视图卸载：中止在途请求，后续循环不再推进。 */
  function dispose(): void {
    disposed = true
    runToken += 1
    runAbort?.abort()
    runAbort = null
  }

  return {
    // 状态
    step,
    scenario,
    op,
    targets,
    selected,
    phase,
    listError,
    results,
    progress,
    failedTargets,
    confirmOpen,
    status,
    blocked,
    picked,
    selectedCount,
    opContext,
    previewContext,
    // 动作
    availabilityOf,
    init,
    pickScenario,
    chooseOp,
    retryLoad,
    toggle,
    setAll,
    goPreview,
    goBack,
    requestExecute,
    confirmExecute,
    cancelConfirm,
    retryFailed,
    reset,
    dispose,
  }
}
