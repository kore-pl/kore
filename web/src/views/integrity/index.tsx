// 此 key 对应旧模块 web/integrity.js。
// 关键文件完整性：基线、扫描与变更追踪、扫描历史、基线版本、定时扫描、单文件校验。
// 契约全部来自 kore-plugin-integrity 的 info.json 与 internal/integrity 的 Go 结果结构；
// 插件未安装给可操作空态，旧插件缺字段时逐项回退，不伪造成功。
import { Show, createMemo, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Tabs from '../../components/Tabs'
import type { TabItem } from '../../components/Tabs'
import { integrityApi, isPluginMissing } from './api'
import { ackOf, changeText, KIND_META, runsInRange, visibleRows } from './changes'
import { csvCell, fmtBytes, fmtTime, splitPaths, stamp } from './format'
import {
  HISTORY_ROWS,
  loadAcks,
  loadHistory,
  loadRoots,
  saveAcks,
  saveHistory,
  saveRoots,
} from './storage'
import type {
  AckMap,
  BaselineListItem,
  ChangeRow,
  Filters,
  HistoryRun,
  Notice,
  RootMap,
  ScheduleRecord,
  StatusResult,
} from './types'
import OverviewPanel from './OverviewPanel'
import ChangesPanel from './ChangesPanel'
import BaselinesPanel from './BaselinesPanel'
import SchedulePanel from './SchedulePanel'
import VerifyPanel from './VerifyPanel'
import { BaselineDialog, RecoverDialog, RestoreDialog } from './Dialogs'
import { Notice as NoticeBox } from './ui'
import './integrity.css'

const TABS: TabItem[] = [
  { id: 'overview', label: '概览' },
  { id: 'changes', label: '变更追踪' },
  { id: 'baselines', label: '基线版本' },
  { id: 'schedule', label: '定时扫描' },
  { id: 'verify', label: '单文件校验' },
]

const INITIAL_FILTERS: Filters = {
  range: 'latest',
  kind: 'all',
  high: false,
  hideAck: false,
  q: '',
  pinAt: '',
}

export default function IntegrityView() {
  const [tab, setTab] = createSignal('overview')
  const [missing, setMissing] = createSignal(false)

  const [status, setStatus] = createSignal<StatusResult | null>(null)
  const [statusLoading, setStatusLoading] = createSignal(true)
  const [statusError, setStatusError] = createSignal<ApiError | null>(null)

  const [baselines, setBaselines] = createSignal<BaselineListItem[]>([])
  const [keep, setKeep] = createSignal(0)
  const [listRoots, setListRoots] = createSignal<string[]>([])
  const [baselineError, setBaselineError] = createSignal('')
  const [baselineLoading, setBaselineLoading] = createSignal(true)

  const [schedules, setSchedules] = createSignal<ScheduleRecord[]>([])
  const [scheduleHint, setScheduleHint] = createSignal('')
  const [scheduleError, setScheduleError] = createSignal('')

  const [history, setHistory] = createSignal<HistoryRun[]>([])
  const [acks, setAcks] = createSignal<AckMap>({})
  const [rootMap, setRootMap] = createSignal<RootMap>({})
  const [storageNote, setStorageNote] = createSignal('')

  const [busy, setBusy] = createSignal(false)
  const [checkError, setCheckError] = createSignal('')
  const [checkHint, setCheckHint] = createSignal('')
  const [notice, setNotice] = createSignal<Notice | null>(null)
  const [filters, setFilters] = createSignal<Filters>({ ...INITIAL_FILTERS })

  const [baselineOpen, setBaselineOpen] = createSignal(false)
  const [rebuild, setRebuild] = createSignal(false)
  const [restoreItem, setRestoreItem] = createSignal<BaselineListItem | null>(null)
  const [recoverRow, setRecoverRow] = createSignal<ChangeRow | null>(null)

  let disposed = false

  function markMissing(err: ApiError): boolean {
    if (!isPluginMissing(err)) return false
    setMissing(true)
    return true
  }

  async function loadStatus() {
    setStatusLoading(true)
    try {
      const result = await integrityApi.status()
      if (disposed) return
      setMissing(false)
      setStatus(result)
      setStatusError(null)
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (markMissing(apiError)) {
        setStatus(null)
      } else {
        setStatusError(apiError)
      }
    } finally {
      if (!disposed) setStatusLoading(false)
    }
  }

  async function loadBaselines() {
    setBaselineLoading(true)
    try {
      const result = await integrityApi.baselineList(20)
      if (disposed) return
      setBaselines(Array.isArray(result.baselines) ? result.baselines : [])
      setKeep(result.keep)
      // roots 是 0.6.0 的新字段：旧插件没有 → 空数组，概览自动回退到本页记忆口径。
      setListRoots(Array.isArray(result.roots) ? result.roots.slice(0, 64) : [])
      setBaselineError('')
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (markMissing(apiError)) return
      setBaselineError(`${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}`)
    } finally {
      if (!disposed) setBaselineLoading(false)
    }
  }

  async function loadSchedules() {
    try {
      const result = await integrityApi.scheduleGet()
      if (disposed) return
      setSchedules(Array.isArray(result.records) ? result.records : [])
      setScheduleHint(result.hint || '')
      setScheduleError('')
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (markMissing(apiError)) return
      setScheduleError(`${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}`)
    }
  }

  function refreshAll() {
    void loadStatus()
    void loadBaselines()
    void loadSchedules()
  }

  /** 扫描范围：插件真值 → 本页记忆 → 已提交的定时任务参数。 */
  const scope = createMemo<string[]>(() => {
    if (listRoots().length > 0) return listRoots().slice(0, 64)
    const id = status()?.latest_id
    if (id && rootMap()[id]?.length) return [...rootMap()[id]]
    for (const record of schedules()) {
      const params = record.recommended_task?.params
      const parsed: unknown = typeof params === 'string' ? safeParse(params) : params
      if (parsed && typeof parsed === 'object' && 'paths' in parsed) {
        const paths = (parsed as { paths?: unknown }).paths
        if (Array.isArray(paths) && paths.length > 0) return paths.map(String).slice(0, 64)
      }
    }
    return []
  })

  function safeParse(raw: string): unknown {
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  function rememberRoots(id: string, roots: string[]) {
    if (!id || roots.length === 0) return
    const next = { ...rootMap(), [id]: roots.slice(0, 64) }
    setRootMap(next)
    if (!saveRoots(next)) setStorageNote('浏览器存储不可用，扫描路径只保留到本次刷新前')
  }

  function recordRun(result: import('./types').CheckResult) {
    const at = result.checked_at || new Date().toISOString()
    const run: HistoryRun = {
      at,
      baseline_id: result.baseline_id || '',
      ok: !!result.ok,
      summary: result.summary || { added: 0, modified: 0, removed: 0, unchanged: 0, skipped: 0 },
      unchanged: result.unchanged || 0,
      truncated: !!result.truncated,
      rows: (awaitRows(result, at)),
    }
    const next = [run, ...history().filter((old) => old.at !== at)].slice(0, 20)
    setHistory(next)
    if (!saveHistory(next)) setStorageNote('浏览器存储不可用，扫描记录只保留到本次刷新前')
  }

  function awaitRows(result: import('./types').CheckResult, at: string): ChangeRow[] {
    const rows: ChangeRow[] = []
    const severity: Record<string, string> = Object.create(null)
    for (const change of result.changes || []) severity[change.path] = change.severity
    const push = (
      type: ChangeRow['type'],
      path: string,
      oldSha?: string,
      newSha?: string,
      oldMode?: string,
      newMode?: string,
      list?: string[],
      oldSize?: number,
      newSize?: number,
      sizeDelta?: number,
    ) => {
      rows.push({
        type,
        path,
        risk: 'other',
        riskLabel: '普通',
        riskTone: 'na',
        high: false,
        severity: severity[path] || 'warning',
        oldSha: oldSha || '',
        newSha: newSha || '',
        oldMode: oldMode || '',
        newMode: newMode || '',
        oldSize: typeof oldSize === 'number' ? oldSize : null,
        newSize: typeof newSize === 'number' ? newSize : null,
        sizeDelta: typeof sizeDelta === 'number' ? sizeDelta : null,
        changes: list || [],
        at,
      })
    }
    for (const path of result.removed || []) push('removed', path)
    for (const item of result.modified || []) {
      push('modified', item.path, item.old_sha256, item.new_sha256, item.old_mode, item.new_mode, item.changes, item.old_size, item.new_size, item.size_delta)
    }
    for (const path of result.added || []) push('added', path)
    return rows
  }

  async function runCheck() {
    if (busy()) return
    setBusy(true)
    setCheckError('')
    setCheckHint('')
    try {
      const result = await integrityApi.check()
      if (disposed) return
      recordRun(result)
      setTab('changes')
      void loadStatus()
      void loadBaselines()
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (markMissing(apiError)) return
      setCheckError(apiError.message)
      setCheckHint(apiError.hint || '')
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  function patchFilters(patch: Partial<Filters>) {
    setFilters((prev) => ({ ...prev, ...patch }))
  }

  function ackRow(row: ChangeRow) {
    const next = { ...acks(), [`${row.type}|${row.path}|${row.newSha || ''}|${row.oldSha || ''}`]: { at: new Date().toISOString() } }
    setAcks(next)
    if (!saveAcks(next)) setStorageNote('浏览器存储不可用，接受标记只保留到本次刷新前')
    setNotice({
      tone: 'ok',
      title: '已标记为接受',
      lines: [
        `${row.path.split('/').pop() || row.path} 记为本机已确认（只是本页标记，基线没有变化）。`,
        '要让这个变更正式进入基线，请点概览里的「新建基线」；想先看还有多少待处理，勾选「隐藏已接受」。',
      ],
    })
  }

  function unackRow(row: ChangeRow) {
    const next = { ...acks() }
    delete next[`${row.type}|${row.path}|${row.newSha || ''}|${row.oldSha || ''}`]
    setAcks(next)
    saveAcks(next)
  }

  function exportChanges() {
    const rows = visibleRows(runsInRange(history(), filters()), filters(), acks())
    if (rows.length === 0) {
      setNotice({
        tone: 'warn',
        title: '当前筛选下没有可导出的变更',
        lines: ['先点「立即扫描」，或把时间范围 / 类型放宽一点再导出。'],
      })
      return
    }
    const lines = ['类型,风险,路径,变化,旧sha256,新sha256,权限变化,原大小,现大小,大小变化,扫描时间,是否已接受']
    for (const row of rows) {
      const hasSize = row.oldSize !== null && row.newSize !== null
      lines.push(
        [
          KIND_META[row.type]?.text || row.type,
          row.riskLabel,
          row.path,
          changeText(row),
          row.oldSha,
          row.newSha,
          row.oldMode === row.newMode ? '' : `${row.oldMode} -> ${row.newMode}`,
          hasSize ? row.oldSize : '',
          hasSize ? row.newSize : '',
          hasSize ? (row.sizeDelta === null ? (row.newSize ?? 0) - (row.oldSize ?? 0) : row.sizeDelta) : '',
          row.at,
          ackOf(acks(), row) ? '是' : '否',
        ]
          .map(csvCell)
          .join(','),
      )
    }
    const name = `integrity-changes-${stamp()}.csv`
    try {
      const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.rel = 'noopener'
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
      setNotice({
        tone: 'ok',
        title: '变更清单已导出',
        lines: [`${rows.length} 条记录 · ${name}（utf-8 CSV，可直接给审计用）`],
      })
    } catch {
      setNotice({
        tone: 'warn',
        title: '导出失败',
        lines: ['浏览器拒绝了文件下载，请换一个浏览器或允许本站下载后重试。'],
      })
    }
  }

  function onBaselineCreated(
    result: import('./types').BaselineResult,
    roots: string[],
  ) {
    rememberRoots(result.id, roots)
    setCheckError('')
    const lines = [
      `路径 ${roots.join('、')} · 记录 ${result.entries || 0} 个文件 · ${fmtBytes(result.total_bytes)} · 耗时 ${result.duration_ms || 0} ms`,
    ]
    const warnings = result.warnings || []
    setNotice(
      (result.entries || 0) > 0
        ? { tone: 'ok', title: '基线已建立', lines }
        : {
            tone: 'warn',
            title: '基线已保存，但一条文件都没记录',
            lines: [...lines, ...(warnings.length > 0 ? warnings : ['所选路径下没有可读文件，请换一个路径重建。'])],
          },
    )
    void loadStatus()
    void loadBaselines()
  }

  function onRestored(result: import('./types').RestoreResult) {
    const lines = [result.message || (result.restored ? '已恢复为历史版本' : '当前基线已是该版本，无需恢复')]
    if (result.backup_path) lines.push(`恢复前的当前基线已备份：${result.backup_path}`)
    if (typeof result.changes === 'number' && !result.verified) {
      lines.push(`复核发现当前文件与该基线仍有 ${result.changes} 处不一致——基线已切换，但文件内容没有被改动。`)
    }
    if (result.hint) lines.push(result.hint)
    setNotice({
      tone: result.verified ? 'ok' : 'warn',
      title: result.restored ? '基线已恢复到历史版本' : '无需恢复',
      lines,
    })
    void loadStatus()
    void loadBaselines()
  }

  onSettled(() => {
    setHistory(loadHistory())
    setAcks(loadAcks())
    setRootMap(loadRoots())
    refreshAll()
    return () => {
      disposed = true
    }
  })

  return (
    <section class="int-view">
      <header class="int-hero">
        <div class="int-hero-text">
          <p class="int-eyebrow">安全 · 完整性</p>
          <h1 class="int-title">关键文件完整性</h1>
          <p class="int-lede">
            给关键文件建一份 sha256 基线，之后随时比对新增 / 修改 / 删除；高危目录单独高亮，单条变更可接受或按指引恢复。
          </p>
        </div>
        <div class="int-hero-actions">
          <button type="button" class="btn" onClick={() => refreshAll()}>
            刷新全部
          </button>
          <button type="button" class="btn btn-primary" onClick={() => { setRebuild(false); setBaselineOpen(true) }}>
            新建基线
          </button>
        </div>
      </header>

      <Show when={storageNote()}>
        <NoticeBox tone="warn" title="扫描记录只存在本页">
          <p>{storageNote()}</p>
        </NoticeBox>
      </Show>
      <Show when={notice()}>
        {(item) => (
          <div class="int-notice-host">
            <NoticeBox tone={item().tone} title={item().title}>
              {item().lines.map((line) => (
                <p>{line}</p>
              ))}
            </NoticeBox>
            <button type="button" class="btn btn-ghost int-mini" onClick={() => setNotice(null)}>
              关闭
            </button>
          </div>
        )}
      </Show>

      <Show
        when={!missing()}
        fallback={
          <EmptyState
            title="还没有安装「关键文件完整性」插件"
            description="基线、扫描、变更追踪与单文件校验都由 integrity 插件提供；安装并启用后本页会自动就绪。"
            actionText="去软件商店安装"
            href="#/store"
          />
        }
      >
        <Tabs tabs={TABS} active={tab()} onChange={setTab} ariaLabel="完整性分区" idPrefix="integrity-view" class="int-tabs">
          <Show when={tab() === 'overview'}>
            <OverviewPanel
              status={status()}
              loading={statusLoading()}
              error={statusError()}
              busy={busy()}
              history={history()}
              scope={scope()}
              onRetry={() => void loadStatus()}
              onScan={() => void runCheck()}
              onNewBaseline={() => { setRebuild(true); setBaselineOpen(true) }}
              onExport={exportChanges}
            />
          </Show>

          <Show when={tab() === 'changes'}>
            <ChangesPanel
              history={history()}
              acks={acks()}
              filters={filters()}
              status={status()}
              busy={busy()}
              checkError={checkError()}
              checkHint={checkHint()}
              onFilters={patchFilters}
              onScan={() => void runCheck()}
              onNewBaseline={() => { setRebuild(false); setBaselineOpen(true) }}
              onAck={ackRow}
              onUnack={unackRow}
              onRecover={setRecoverRow}
              onExport={exportChanges}
            />
          </Show>

          <Show when={tab() === 'baselines'}>
            <BaselinesPanel
              baselines={baselines()}
              keep={keep()}
              error={baselineError()}
              loading={baselineLoading()}
              onRefresh={() => void loadBaselines()}
              onNewBaseline={() => { setRebuild(true); setBaselineOpen(true) }}
              onRestore={setRestoreItem}
            />
          </Show>

          <Show when={tab() === 'schedule'}>
            <SchedulePanel
              schedules={schedules()}
              hint={scheduleHint()}
              error={scheduleError()}
              baselines={baselines()}
              defaultPaths={scope()}
              busy={busy()}
              onRefresh={() => void loadSchedules()}
              onNotice={setNotice}
              onChanged={() => { void loadSchedules(); void loadBaselines() }}
            />
          </Show>

          <Show when={tab() === 'verify'}>
            <VerifyPanel />
          </Show>
        </Tabs>
      </Show>

      <BaselineDialog
        open={baselineOpen()}
        rebuild={rebuild()}
        currentRoots={scope()}
        onClose={() => setBaselineOpen(false)}
        onCreated={onBaselineCreated}
      />
      <RestoreDialog item={restoreItem()} onClose={() => setRestoreItem(null)} onRestored={onRestored} />
      <RecoverDialog row={recoverRow()} onClose={() => setRecoverRow(null)} />
    </section>
  )
}
