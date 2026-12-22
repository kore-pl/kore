// 此 key 对应旧模块 web/log-alerts.js。
// 日志告警：配置「日志文本命中关键字 → 站内告警」的规则，并查看命中记录。
// 功能对齐旧版：规则新增 / 编辑 / 启停 / 删除（二次确认）、来源下拉（logs.sources）、
// 立即扫描（logs.tail 最近 200 行 → POST /api/v1/log-alerts/scan）、命中历史展示。
// 契约真源见 ./api.ts 文件头；旧版用 rule.Keyword 这类大写字段（读不到值），本轮按
// 真实 snake_case 契约修正，并去掉不存在的 hit.LineNo 之外的臆测字段。
// 纪律：不轮询；扫描是用户主动触发的一次性请求；卸载 abort 在途请求并作废回写。
import { Show, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ConfirmDialog, EmptyState } from '../../components'
import HitsPanel from './HitsPanel'
import RuleForm from './RuleForm'
import RulesPanel from './RulesPanel'
import {
  buildScanLines,
  createLogAlert,
  deleteLogAlert,
  fetchLogAlerts,
  fetchLogSources,
  scanLogAlerts,
  tailLogSource,
  updateLogAlert,
} from './api'
import { T } from './api'
import type { LogAlertHit, LogAlertRule, RuleInput, Severity, SourceStatus } from './api'
import './log-alerts.css'

/** 把任意错误转成「发生了什么 + 怎么办」的人话。 */
function actError(err: unknown, prefix: string): string {
  const api = toApiError(err)
  if (api.status === 401 || api.status === 403) {
    return `${prefix}：需要管理员权限，请用管理员账号登录后重试。`
  }
  if (api.status === 501) {
    return `${prefix}：当前环境未装配日志告警后端（HTTP 501），请使用完整安装版本。`
  }
  const base = api.message || '未知错误'
  return `${prefix}：${base}。请重试；仍失败请刷新页面。`
}

export default function LogAlertsView() {
  const [rules, setRules] = createSignal<LogAlertRule[]>([])
  const [hits, setHits] = createSignal<LogAlertHit[]>([])
  const [note, setNote] = createSignal('')
  const [sources, setSources] = createSignal<SourceStatus[]>([])
  const [sourcesNote, setSourcesNote] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)
  const [notice, setNotice] = createSignal('')
  const [actionError, setActionError] = createSignal('')

  const [formOpen, setFormOpen] = createSignal(false)
  const [formKey, setFormKey] = createSignal(0)
  const [editing, setEditing] = createSignal<LogAlertRule | null>(null)
  const [formBusy, setFormBusy] = createSignal(false)
  const [formError, setFormError] = createSignal('')

  const [confirming, setConfirming] = createSignal<LogAlertRule | null>(null)
  const [deleteBusy, setDeleteBusy] = createSignal(false)
  const [rowBusy, setRowBusy] = createSignal('')

  const [scanSource, setScanSource] = createSignal('')
  const [scanBusy, setScanBusy] = createSignal(false)
  const [scanSummary, setScanSummary] = createSignal('')

  let rulesCtrl: AbortController | null = null
  let disposed = false

  const sourceNames = () => sources().map((item) => item.name).filter(Boolean)
  // 首次使用：规则与命中都为空且没有加载错误 → 一个明确的开始状态，而不是两个空面板。
  const firstRun = () =>
    !loading() && !loadError() && rules().length === 0 && hits().length === 0
  const enabledCount = () => rules().filter((rule) => rule.enabled).length
  const totalHitCount = () =>
    rules().reduce((sum, rule) => sum + (Number(rule.hit_count) || 0), 0)

  async function loadRules(silent = false): Promise<void> {
    rulesCtrl?.abort()
    const ctrl = new AbortController()
    rulesCtrl = ctrl
    if (!silent) setLoading(true)
    try {
      const data = await fetchLogAlerts(ctrl.signal)
      if (disposed || ctrl.signal.aborted) return
      setRules(Array.isArray(data.rules) ? data.rules : [])
      setHits(Array.isArray(data.hits) ? data.hits : [])
      setNote(data.note ?? '')
      setLoadError(null)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setLoadError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  async function loadSources(): Promise<void> {
    try {
      const data = await fetchLogSources()
      if (disposed) return
      const list = Array.isArray(data.sources) ? data.sources : []
      setSources(list)
      setSourcesNote('')
      const names = list.map((item) => item.name).filter(Boolean)
      if (names.length > 0 && !names.includes(scanSource())) setScanSource(names[0])
    } catch {
      if (disposed) return
      setSources([])
      setSourcesNote('日志来源读取失败：请确认 logs 插件已安装并启用；仍可配置「所有来源」的规则。')
    }
  }

  function openCreate(): void {
    setEditing(null)
    setFormKey((key) => key + 1)
    setFormError('')
    setFormOpen(true)
  }

  function openEdit(rule: LogAlertRule): void {
    setEditing(rule)
    setFormKey((key) => key + 1)
    setFormError('')
    setFormOpen(true)
  }

  function closeForm(): void {
    setFormOpen(false)
    setEditing(null)
    setFormError('')
  }

  async function saveRule(input: RuleInput): Promise<void> {
    const current = editing()
    setFormBusy(true)
    setFormError('')
    try {
      if (current) await updateLogAlert(current.id, input)
      else await createLogAlert(input)
      if (disposed) return
      closeForm()
      setNotice(current ? '规则已更新并立即生效。' : '规则已创建并立即生效。')
      void loadRules(true)
    } catch (err) {
      if (!disposed) setFormError(actError(err, current ? '更新失败' : '新增失败'))
    } finally {
      if (!disposed) setFormBusy(false)
    }
  }

  async function toggleRule(rule: LogAlertRule): Promise<void> {
    if (rowBusy()) return
    setRowBusy(rule.id)
    setNotice('')
    setActionError('')
    try {
      await updateLogAlert(rule.id, {
        keyword: rule.keyword,
        source: rule.source,
        severity: rule.severity as Severity,
        enabled: !rule.enabled,
      })
      if (disposed) return
      setNotice(rule.enabled ? '规则已停用。' : '规则已启用。')
      void loadRules(true)
    } catch (err) {
      if (!disposed) setActionError(actError(err, '切换失败'))
    } finally {
      if (!disposed) setRowBusy('')
    }
  }

  async function confirmDelete(): Promise<void> {
    const target = confirming()
    if (!target || deleteBusy()) return
    setDeleteBusy(true)
    setNotice('')
    setActionError('')
    try {
      await deleteLogAlert(target.id)
      if (disposed) return
      setConfirming(null)
      setNotice('规则已删除（命中历史保留供回溯）。')
      void loadRules(true)
    } catch (err) {
      if (disposed) return
      setConfirming(null)
      setActionError(actError(err, '删除失败'))
    } finally {
      if (!disposed) setDeleteBusy(false)
    }
  }

  async function scanNow(): Promise<void> {
    if (scanBusy()) return
    const source = scanSource()
    if (!source) {
      setActionError(
        '还没有可扫描的日志来源。请先在「日志」页配置来源，或新建规则后到日志页读取内容再回来扫描。',
      )
      return
    }
    setScanBusy(true)
    setActionError('')
    setNotice('')
    setScanSummary('')
    try {
      const tail = await tailLogSource(source, 200)
      if (disposed) return
      const entries = tail.entries ?? []
      const lines = buildScanLines(entries)
      if (lines.length === 0) {
        setScanSummary(`日志来源「${source}」当前没有可扫描的行。`)
        return
      }
      const result = await scanLogAlerts(source, lines)
      if (disposed) return
      const matched = result.matched || 0
      const trimmed = lines.length < entries.length ? `（日志较长，只提交前 ${lines.length} 行）` : ''
      setScanSummary(
        `已扫描 ${result.scanned || 0} 行，命中 ${matched} 条${matched ? '，已写入告警中心' : ''}` +
          (result.note ? `；${result.note}` : '') +
          trimmed +
          '。',
      )
      void loadRules(true)
    } catch (err) {
      if (!disposed) {
        setActionError(actError(err, '扫描失败') + '请确认 logs 插件已启用、所选来源可读。')
      }
    } finally {
      if (!disposed) setScanBusy(false)
    }
  }

  onSettled(() => {
    void loadRules()
    void loadSources()
    return () => {
      disposed = true
      rulesCtrl?.abort()
    }
  })

  return (
    <div class="la-view">
      <header class="la-hero">
        <div class="la-hero-copy">
          <p class="la-eyebrow">监控 · 告警</p>
          <h1 class="la-title">{T('nav.logAlerts', '日志告警')}</h1>
          <p class="la-lede">
            让日志里出现 ERROR / panic / timeout 时收到站内告警。规则按关键字匹配，扫描只在你点「立即扫描」时发生一次。
          </p>
        </div>
        <div class="la-pulse" aria-label="日志告警概览">
          <span class="la-pulse-item">
            <span class="la-pulse-dot is-info" aria-hidden="true" />
            规则 <strong>{rules().length}</strong>
          </span>
          <span class="la-pulse-item">
            <span class="la-pulse-dot is-ok" aria-hidden="true" />
            已启用 <strong>{enabledCount()}</strong>
          </span>
          <span class="la-pulse-item">
            <span class="la-pulse-dot is-neutral" aria-hidden="true" />
            累计命中 <strong>{totalHitCount()}</strong>
          </span>
        </div>
      </header>

      <div class="la-boundary">
        <div class="la-boundary-item">
          <span class="la-boundary-title">阈值告警 · 告警规则页</span>
          <span class="la-boundary-text">监控指标数值超线：CPU / 内存 / 磁盘 / 负载。</span>
        </div>
        <div class="la-boundary-item">
          <span class="la-boundary-title">日志关键字 · 本页</span>
          <span class="la-boundary-text">日志文本命中关键字：数据源是 logs 插件的 tail / search。</span>
        </div>
        <p class="la-boundary-foot">
          两者命中后统一进入告警中心，复用 5 分钟去重与 webhook 出站；规则保存在当前进程内存中，重启后需重新配置。
        </p>
      </div>

      <Show when={notice()}>
        <p class="la-notice" role="status">
          {notice()}
        </p>
      </Show>
      <Show when={actionError()}>
        <div class="la-error" role="alert">
          <span>{actionError()}</span>
          <button type="button" class="btn btn-ghost" onClick={() => setActionError('')}>
            关闭
          </button>
        </div>
      </Show>

      <Show when={firstRun()}>
        <section class="panel la-panel" aria-label="开始使用日志告警">
          <div class="la-panel-body">
            <EmptyState
              title="还没有日志告警规则"
              description="配置一条关键字规则后，在日志页读到含关键字的行、点本页「立即扫描」就能收到站内告警。"
              actionText="新增第一条规则"
              onAction={openCreate}
            />
          </div>
        </section>
      </Show>

      <Show when={!firstRun()}>
        <RulesPanel
          rules={rules()}
          loading={loading()}
          error={loadError()}
          busyId={rowBusy()}
          note={note()}
          onRetry={() => void loadRules()}
          onCreate={openCreate}
          onEdit={openEdit}
          onToggle={(rule) => void toggleRule(rule)}
          onDelete={(rule) => setConfirming(rule)}
        />

        <HitsPanel
          hits={hits()}
          sources={sourceNames()}
          scanSource={scanSource()}
          scanBusy={scanBusy()}
          summary={scanSummary()}
          sourcesNote={sourcesNote()}
          onSourceChange={setScanSource}
          onScan={() => void scanNow()}
        />
      </Show>

      {/* keyed 回调必须带参：Solid 2.0 的 NonZeroParams 会把零参回调判成 never。 */}
      <Show when={formOpen() ? formKey() : 0} keyed>
        {(_key) => (
          <RuleForm
            rule={editing()}
            sources={sourceNames()}
            busy={formBusy()}
            error={formError()}
            onSubmit={(input) => void saveRule(input)}
            onCancel={closeForm}
          />
        )}
      </Show>

      <ConfirmDialog
        open={confirming() !== null}
        title="删除这条日志告警规则？"
        message={`将删除关键字「${confirming()?.keyword ?? ''}」的规则。删除后无法恢复，也不会再产生新告警。`}
        detail="已有命中历史会保留，便于回溯。"
        confirmText="确认删除"
        tone="danger"
        busy={deleteBusy()}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleteBusy()) setConfirming(null)
        }}
      />
    </div>
  )
}
