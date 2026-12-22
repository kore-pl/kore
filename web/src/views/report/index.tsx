// 此 key 对应旧模块 web/report.js。
// 运行报告：把散落在监控 / 告警 / 插件 / 备份 / 审计页的数据聚合成一份可存档的运维报告
//（Markdown + 可打印 HTML），浏览器 Blob 下载，不落库、不新增后端端点。
//
// 数据契约（逐项对照，详见 report.ts 文件头）：
//   monitor.system（history）/ /api/v1/alerts / /api/v1/plugins /
//   backup.jobs / /api/v1/audit?since=&limit=1000&order=desc
// 纪律：不轮询（G-19）；一次「生成报告」只采集一次；切走视图中止在途请求并作废回填。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { apiGet, invoke, toApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import { RANGES, SOURCES, buildHtml, buildMarkdown, bytes, fileStamp, localTime, pct, rangeDef, sourceMeta, statusText, summarizeAlerts, summarizeAudit, summarizeBackups, summarizeHistory, summarizePlugins } from './report'
import type { AlertsList, AlertsSummary, AuditList, AuditSummary, BackupJobs, BackupsSummary, HistorySummary, MonitorHistory, PluginList, PluginsSummary, RangeDef, ReportModel, ReportSections, SectionResult } from './report'
import './report.css'

type Picked = Record<string, boolean>

function errorText(err: unknown): string {
  return toApiError(err).message || '未知错误'
}

/** 数据项摘要的统一形状：失败也带一份空数据，报告里如实标注而不是整份失败。 */
function failed<T>(data: T, err: unknown): SectionResult<T> {
  return { status: 'fail', error: errorText(err), data }
}

function succeeded<T>(data: T): SectionResult<T> {
  return { status: 'ok', error: '', data }
}

export default function ReportView() {
  const [range, setRange] = createSignal('24h')
  const [picked, setPicked] = createSignal<Picked>(Object.fromEntries(SOURCES.map((s) => [s.key, true])))
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [messageErr, setMessageErr] = createSignal(false)
  const [model, setModel] = createSignal<ReportModel | null>(null)

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null
  let revokeTimer: ReturnType<typeof setTimeout> | null = null

  const chosen = () => SOURCES.filter((s) => picked()[s.key]).map((s) => s.key)

  async function collect(def: RangeDef, since: number, until: number, signal: AbortSignal): Promise<ReportSections> {
    const sections: ReportSections = {}
    const jobs: Promise<void>[] = []
    const keys = chosen()

    if (keys.includes('metrics')) {
      jobs.push(
        invoke<{ history?: MonitorHistory }>('monitor', 'system', {
          per_cpu: false,
          thresholds: { cpu_percent: 0, memory_percent: 0, disk_percent: 0 },
          history_points: def.points,
          history_interval_s: def.interval,
        }).then(
          (data) => {
            sections.metrics = succeeded<HistorySummary>(summarizeHistory(data?.history, since))
          },
          (err) => {
            sections.metrics = failed<HistorySummary>(summarizeHistory(null, since), err)
          },
        ),
      )
    }

    if (keys.includes('alerts')) {
      jobs.push(
        apiGet<AlertsList>('/api/v1/alerts?limit=500', { signal }).then(
          (data) => {
            sections.alerts = succeeded<AlertsSummary>(summarizeAlerts(data, since, until))
          },
          (err) => {
            sections.alerts = failed<AlertsSummary>(summarizeAlerts(null, since, until), err)
          },
        ),
      )
    }

    if (keys.includes('plugins')) {
      const auditForPlugins = apiGet<AuditList>(
        `/api/v1/audit?since=${encodeURIComponent(new Date(since).toISOString())}&limit=1000&order=desc`,
        { signal },
      ).catch(() => null)
      jobs.push(
        Promise.all([apiGet<PluginList>('/api/v1/plugins', { signal }).catch(() => null), auditForPlugins]).then(
          ([plugins, audit]) => {
            if (!plugins) {
              sections.plugins = failed<PluginsSummary>(
                summarizePlugins(null, audit, since, until),
                new Error('插件列表读取失败'),
              )
              return
            }
            sections.plugins = succeeded<PluginsSummary>(summarizePlugins(plugins, audit, since, until))
          },
        ),
      )
    }

    if (keys.includes('backups')) {
      // backup.jobs 的 limit 上限为 50（backupop.MaxJobsLimit），不猜、不越界。
      jobs.push(
        invoke<BackupJobs>('backup', 'jobs', { limit: 50 }).then(
          (data) => {
            sections.backups = succeeded<BackupsSummary>(summarizeBackups(data, since, until))
          },
          (err) => {
            sections.backups = failed<BackupsSummary>(summarizeBackups(null, since, until), err)
          },
        ),
      )
    }

    if (keys.includes('audit')) {
      jobs.push(
        apiGet<AuditList>(
          `/api/v1/audit?since=${encodeURIComponent(new Date(since).toISOString())}&limit=1000&order=desc`,
          { signal },
        ).then(
          (data) => {
            sections.audit = succeeded<AuditSummary>(summarizeAudit(data, since, until))
          },
          (err) => {
            sections.audit = failed<AuditSummary>(summarizeAudit(null, since, until), err)
          },
        ),
      )
    }

    await Promise.all(jobs)
    return sections
  }

  async function generate(): Promise<void> {
    const keys = chosen()
    if (keys.length === 0) {
      setMessage('请至少勾选一个数据项。')
      setMessageErr(true)
      return
    }
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setBusy(true)
    setMessage('正在汇总数据…')
    setMessageErr(false)
    setModel(null)

    const def = rangeDef(range())
    const until = Date.now()
    const since = until - def.ms
    try {
      const sections = await collect(def, since, until, ctrl.signal)
      if (disposed || gen !== generation) return
      const now = new Date()
      const sources = keys.map((key) => {
        const meta = sourceMeta(key)
        const section = sections[key as keyof ReportSections]
        const data = section?.data as { available?: boolean } | undefined
        const available = data?.available === true
        const status = section?.status === 'fail' ? 'fail' : available ? 'ok' : 'empty'
        return { key, label: meta.label, endpoint: meta.endpoint, note: meta.note, status } as const
      })
      setModel({
        meta: {
          generatedLocal: localTime(now),
          generatedISO: now.toISOString(),
          sinceLocal: localTime(since),
          untilLocal: localTime(until),
          rangeLabel: def.label,
        },
        sources,
        sections,
      })
      const failedCount = sources.filter((s) => s.status === 'fail').length
      setMessage(`报告已生成：${sources.length} 个数据项${failedCount ? `（${failedCount} 项读取失败，已如实标注）` : ''}。可下载 Markdown 或 HTML。`)
      setMessageErr(false)
    } catch (err) {
      if (disposed || gen !== generation) return
      setMessage(`生成失败：${errorText(err)}，请重试。`)
      setMessageErr(true)
    } finally {
      if (!disposed && gen === generation) setBusy(false)
    }
  }

  function download(text: string, filename: string, mime: string): void {
    const blob = new Blob([text], { type: mime })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.rel = 'noopener'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    if (revokeTimer) clearTimeout(revokeTimer)
    revokeTimer = setTimeout(() => {
      URL.revokeObjectURL(url)
      revokeTimer = null
    }, 4000)
  }

  function downloadAs(kind: 'md' | 'html'): void {
    const current = model()
    if (!current) return
    const stamp = fileStamp(new Date())
    try {
      if (kind === 'md') download(buildMarkdown(current), `kore-report-${stamp}.md`, 'text/markdown;charset=utf-8')
      else download(buildHtml(current), `kore-report-${stamp}.html`, 'text/html;charset=utf-8')
      setMessage(`已下载 kore-report-${stamp}.${kind === 'md' ? 'md' : 'html'}。`)
      setMessageErr(false)
    } catch (err) {
      setMessage(`下载失败：${errorText(err)}，请重试。`)
      setMessageErr(true)
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      generation++
      controller?.abort()
      if (revokeTimer) clearTimeout(revokeTimer)
      revokeTimer = null
    }
  })

  return (
    <div class="kore-report">
      <header class="kore-report-head">
        <h1 class="kore-report-title">运行报告</h1>
        <p class="kore-report-sub">一键汇总资源趋势、告警、插件、备份与审计，导出可存档的运维报告。</p>
      </header>

      <section class="panel kore-report-toolbar" aria-label="报告选项">
        <div class="kore-report-group">
          <label class="kore-report-group-title" for="report-range">
            时间范围
          </label>
          <select
            id="report-range"
            class="kore-report-select"
            value={range()}
            onChange={(event) => setRange(event.currentTarget.value)}
          >
            <For each={RANGES}>{(r) => <option value={r.key}>{r.label}</option>}</For>
          </select>
        </div>

        <fieldset class="kore-report-group kore-report-sources">
          <legend class="kore-report-group-title">数据项（可多选）</legend>
          <For each={SOURCES}>
            {(source) => (
              <label class="kore-report-check" title={source.hint}>
                <input
                  type="checkbox"
                  checked={!!picked()[source.key]}
                  aria-label={source.label}
                  onChange={(event) =>
                    setPicked((prev) => ({ ...prev, [source.key]: event.currentTarget.checked }))
                  }
                />
                <span>{source.label}</span>
              </label>
            )}
          </For>
        </fieldset>

        <div class="kore-report-group kore-report-actions">
          <button type="button" class="btn btn-primary" onClick={() => void generate()} disabled={busy()}>
            {busy() ? '正在生成…' : '生成报告'}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => downloadAs('md')}
            disabled={!model() || busy()}
          >
            下载 Markdown
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => downloadAs('html')}
            disabled={!model() || busy()}
          >
            下载 HTML
          </button>
        </div>
      </section>

      <Show when={message()}>
        <p class={{ 'kore-report-msg': true, 'is-error': messageErr() }} role="status">
          {message()}
        </p>
      </Show>

      <Show when={busy()}>
        <Loading label="正在汇总数据" />
      </Show>

      <section class="panel kore-report-preview" aria-label="报告预览">
        <div class="kore-report-preview-head">
          <span class="kore-report-preview-title">报告预览</span>
          <Show when={model()}>
            {(m) => (
              <span class="kore-report-preview-meta">
                {m().meta.generatedLocal} · {m().meta.rangeLabel}
              </span>
            )}
          </Show>
        </div>

        <Show
          when={model()}
          fallback={
            <EmptyState
              title="还没有生成报告"
              description="选择时间范围与数据项，点「生成报告」后在这里预览，再下载 Markdown 或可打印 HTML。"
              actionText="生成报告"
              onAction={() => void generate()}
            />
          }
        >
          {(m) => (
            <div class="kore-report-body">
              <ReportSection
                title="一、数据来源与口径"
                headers={['数据项', '端点', '口径与局限', '状态']}
                rows={m().sources.map((s) => [s.label, s.endpoint, s.note, statusText(s.status)])}
                note="取不到的项目一律标注「暂无数据」或「读取失败」，不以 0 或推测值代替。"
              />
              <MetricsSection section={m().sections.metrics} />
              <AlertsSection section={m().sections.alerts} />
              <PluginsSection section={m().sections.plugins} />
              <BackupsSection section={m().sections.backups} />
              <AuditSection section={m().sections.audit} />
            </div>
          )}
        </Show>
      </section>
    </div>
  )
}

interface SectionProps {
  title: string
  headers: string[]
  rows: unknown[][]
  note: string
}

/** 预览区块：标题 + 一句口径 + 表格（无数据时给「暂无数据」而不是空白）。 */
function ReportSection(props: SectionProps) {
  return (
    <section class="kore-report-block">
      <h2 class="kore-report-block-title">{props.title}</h2>
      <Show when={props.note}>
        <p class="kore-report-note">{props.note}</p>
      </Show>
      <Show
        when={props.rows.length > 0}
        fallback={<p class="kore-report-muted">暂无数据</p>}
      >
        <div class="kore-report-table-wrap">
          <table class="kore-report-table">
            <thead>
              <tr>
                <For each={props.headers}>{(head) => <th scope="col">{head}</th>}</For>
              </tr>
            </thead>
            <tbody>
              <For each={props.rows}>
                {(row) => (
                  <tr>
                    <For each={row}>
                      {(cell) => <td>{cell === null || cell === undefined || cell === '' ? '—' : String(cell)}</td>}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  )
}

function MetricsSection(props: { section?: SectionResult<HistorySummary> }) {
  const ok = () => props.section?.status === 'ok' && props.section.data.available
  return (
    <ReportSection
      title="二、资源使用趋势"
      headers={['指标', '最小', '最大', '平均', '最新', '单位']}
      rows={ok() ? props.section!.data.rows.map((r) => [r.label, pct(r.min), pct(r.max), pct(r.avg), pct(r.latest), r.unit]) : []}
      note={
        ok()
          ? `采样区间 ${props.section!.data.coverageFrom} ～ ${props.section!.data.coverageTo}；${props.section!.data.points} 点${props.section!.data.intervalS ? `，间隔 ${props.section!.data.intervalS} 秒` : ''}`
          : props.section?.status === 'fail'
            ? `读取失败：${props.section.error}`
            : props.section
              ? 'monitor 插件未提供历史曲线'
              : '未选择该数据项。'
      }
    />
  )
}

function AlertsSection(props: { section?: SectionResult<AlertsSummary> }) {
  const ok = () => props.section?.status === 'ok' && props.section.data.available
  return (
    <ReportSection
      title="三、告警统计"
      headers={['时间', '级别', '来源', '标题', '合并次数']}
      rows={ok() ? props.section!.data.rows.slice(0, 40).map((r) => [localTime(r.ts), r.severity, r.source, r.title, r.count]) : []}
      note={
        ok()
          ? `窗口内 ${props.section!.data.total} 条（严重 ${props.section!.data.bySeverity.critical} / 警告 ${props.section!.data.bySeverity.warning} / 提示 ${props.section!.data.bySeverity.info}）`
          : props.section?.status === 'fail'
            ? `读取失败：${props.section.error}`
            : props.section
              ? '告警历史未装配或无记录'
              : '未选择该数据项。'
      }
    />
  )
}

function PluginsSection(props: { section?: SectionResult<PluginsSummary> }) {
  const ok = () => props.section?.status === 'ok' && props.section.data.available
  return (
    <ReportSection
      title="四、插件状态变更"
      headers={['时间', '操作者', '动作', '目标', '结果']}
      rows={ok() ? props.section!.data.changes.slice(0, 30).map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result]) : []}
      note={
        ok()
          ? `当前快照：已装 ${props.section!.data.snapshot.total}（运行 ${props.section!.data.snapshot.active} / 异常 ${props.section!.data.snapshot.failed}）；变更取审计 plugin.* 动作`
          : props.section?.status === 'fail'
            ? `读取失败：${props.section.error}`
            : props.section
              ? '插件列表不可读'
              : '未选择该数据项。'
      }
    />
  )
}

function BackupsSection(props: { section?: SectionResult<BackupsSummary> }) {
  const ok = () => props.section?.status === 'ok' && props.section.data.available
  return (
    <ReportSection
      title="五、备份完成情况"
      headers={['开始时间', '名称', '维度', '状态', '条目', '大小', '错误']}
      rows={
        ok()
          ? props.section!.data.rows
              .slice(0, 30)
              .map((r) => [localTime(r.started), r.name, r.dimensions, r.status, r.entries ?? '—', bytes(r.bytes), r.error])
          : []
      }
      note={
        ok()
          ? `窗口内 ${props.section!.data.total} 个作业：成功 ${props.section!.data.succeeded} / 失败 ${props.section!.data.failed}`
          : props.section?.status === 'fail'
            ? `读取失败：${props.section.error}`
            : props.section
              ? 'backup 插件未提供作业记录'
              : '未选择该数据项。'
      }
    />
  )
}

function AuditSection(props: { section?: SectionResult<AuditSummary> }) {
  const ok = () => props.section?.status === 'ok' && props.section.data.available
  return (
    <ReportSection
      title="六、操作审计摘要"
      headers={['时间', '操作者', '动作', '目标', '结果', '详情']}
      rows={ok() ? props.section!.data.rows.map((r) => [localTime(r.at), r.subject, r.action, r.target, r.result, r.detail]) : []}
      note={
        ok()
          ? `窗口内 ${props.section!.data.total} 条（成功 ${props.section!.data.byResult.ok} / 拒绝 ${props.section!.data.byResult.denied}）`
          : props.section?.status === 'fail'
            ? `读取失败：${props.section.error}`
            : props.section
              ? '审计无记录'
              : '未选择该数据项。'
      }
    />
  )
}
