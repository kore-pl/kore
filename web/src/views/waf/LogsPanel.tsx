// 日志与命中：引擎审计日志的聚合视图（Top 来源 IP / Top 命中规则 + 一键封禁）与最近记录。
// 契约：waf.logs { limit?, since?, rule_id?, engine? }（只读）、waf.bans（判断是否已在封禁名单）、
//       waf.ban { ip, ttl_s, reason }（写，需 root-action 通道）。
// 图表口径（G-32）：只用静态 CSS 条，不引入图表库、不建实例、无定时器；数值与单位常显。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import { formatTime } from '../../utils/format'
import { wafApi } from './api'
import { aggregateHits, failureLine, logActionText } from './format'
import type { LogEntry, LogSource } from './types'
import { ApiFailure, Bar, Chip, DataTable, Mono, Notice, Section } from './ui'

interface LogsPanelProps {
  canWrite: boolean
  lockedWhy: string
  generation: number
  onChanged: () => void
}

const HIT_RANGES: Array<{ v: string; label: string }> = [
  { v: '1h', label: '最近 1 小时' },
  { v: '24h', label: '最近 24 小时' },
  { v: '7d', label: '最近 7 天' },
]

function existingSources(sources: LogSource[]): LogSource[] {
  return sources.filter((source) => source.exists !== false && source.readable !== false)
}

export default function LogsPanel(props: LogsPanelProps) {
  let disposed = false
  let hitSeq = 0
  let logSeq = 0

  // 命中分析
  const [range, setRange] = createSignal('24h')
  const [hitLogs, setHitLogs] = createSignal<LogEntry[]>([])
  const [hitLoaded, setHitLoaded] = createSignal(false)
  const [hitError, setHitError] = createSignal<ApiError | null>(null)
  const [hitBusy, setHitBusy] = createSignal(false)
  const [hitMsg, setHitMsg] = createSignal('')
  const [hitTone, setHitTone] = createSignal<'ok' | 'fail' | ''>('')
  const [hitCode, setHitCode] = createSignal('')
  const [hitHint, setHitHint] = createSignal('')
  const [bannedIps, setBannedIps] = createSignal<Set<string>>(new Set())
  const [banListNote, setBanListNote] = createSignal('')

  // 最近记录
  const [logs, setLogs] = createSignal<LogEntry[]>([])
  const [sources, setSources] = createSignal<LogSource[]>([])
  const [logsLoaded, setLogsLoaded] = createSignal(false)
  const [logsError, setLogsError] = createSignal<ApiError | null>(null)
  const [logsMeta, setLogsMeta] = createSignal('')
  const [logsCode, setLogsCode] = createSignal('')
  const [logsHint, setLogsHint] = createSignal('')

  async function loadHits() {
    const id = ++hitSeq
    setHitLoaded(false)
    setHitError(null)
    setHitMsg('')
    setHitCode('')
    setHitHint('')
    try {
      const data = await wafApi.logs({ limit: 200, since: range() })
      if (disposed || id !== hitSeq) return
      setHitLogs(data.entries ?? [])
      setHitCode(data.error_code || '')
      setHitHint(data.hint || '')
    } catch (err) {
      if (disposed || id !== hitSeq) return
      setHitError(err as ApiError)
    } finally {
      if (!disposed && id === hitSeq) setHitLoaded(true)
    }
  }

  async function loadBanned(): Promise<void> {
    setBanListNote('')
    try {
      const data = await wafApi.bans()
      if (disposed) return
      setBannedIps(new Set((data.bans ?? []).map((item) => item.ip)))
    } catch (err) {
      // 名单读不到只影响「已在封禁名单」标签，不影响命中统计本身。
      if (!disposed) setBanListNote((err as ApiError).message || '封禁名单暂不可读')
    }
  }

  async function loadLogs() {
    const id = ++logSeq
    setLogsLoaded(false)
    setLogsError(null)
    setLogsCode('')
    setLogsHint('')
    try {
      const data = await wafApi.logs({ limit: 20 })
      if (disposed || id !== logSeq) return
      setLogs(data.entries ?? [])
      setSources(data.sources ?? [])
      setLogsCode(data.error_code || '')
      setLogsHint(data.hint || '')
      setLogsMeta(
        `${Number(data.count ?? 0)} 条 · 扫描 ${Number(data.scanned_lines ?? 0)} 行 · 命中 ${Number(
          data.matched_lines ?? 0,
        )} 行${Number(data.skipped_unparsed ?? 0) > 0 ? ` · 跳过 ${Number(data.skipped_unparsed)} 行无法解析` : ''}`,
      )
    } catch (err) {
      if (disposed || id !== logSeq) return
      setLogsError(err as ApiError)
    } finally {
      if (!disposed && id === logSeq) setLogsLoaded(true)
    }
  }

  onSettled(() => {
    void loadHits()
    void loadBanned()
    void loadLogs()
    return () => {
      disposed = true
    }
  })

  createEffect(
    () => props.generation,
    () => {
      void loadHits()
      void loadBanned()
      void loadLogs()
    },
    { defer: true },
  )

  async function banFromHit(ip: string) {
    if (!props.canWrite || hitBusy()) return
    setHitBusy(true)
    setHitMsg(`正在把 ${ip} 加入封禁名单（1 天）…`)
    setHitTone('')
    try {
      const data = await wafApi.ban({ ip, ttl_s: 86400, reason: '命中分析：一键封禁' })
      if (disposed) return
      if (data?.banned) {
        setHitMsg(`已封禁 ${data.ip || ip}（1 天后自动解封；封禁名单里可手动解封）。`)
        setHitTone('ok')
        await loadBanned()
        void loadHits()
        props.onChanged()
      } else {
        setHitMsg(`没有确认到封禁结果${data?.hint ? `：${data.hint}` : '（请刷新封禁名单核对）'}`)
        setHitTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setHitMsg(failureLine(err as ApiError, '一键封禁'))
      setHitTone('fail')
    } finally {
      setHitBusy(false)
    }
  }

  const aggregate = () => aggregateHits(hitLogs())
  const blockedCount = () => hitLogs().filter((entry) => entry?.action === 'blocked').length
  const maxIp = () => {
    const list = aggregate().ips
    return list.length ? list[0].count : 1
  }
  const maxRule = () => {
    const list = aggregate().rules
    return list.length ? list[0].count : 1
  }

  const logColumns = [
    {
      key: 'time',
      label: '时间',
      class: 'waf-col-num',
      render: (entry: LogEntry) => formatTime(entry.time),
    },
    { key: 'ip', label: '来源 IP', class: 'waf-col-mono', render: (entry: LogEntry) => <Mono>{entry.ip || '—'}</Mono> },
    {
      key: 'uri',
      label: '请求路径',
      class: 'waf-col-mono',
      render: (entry: LogEntry) => <Mono>{entry.uri || '—'}</Mono>,
    },
    {
      key: 'rule_id',
      label: '命中规则',
      class: 'waf-col-mono',
      render: (entry: LogEntry) => <Mono>{entry.rule_id || '—'}</Mono>,
    },
    {
      key: 'action',
      label: '结果',
      render: (entry: LogEntry) => (
        <Chip
          tone={entry.action === 'blocked' ? 'fail' : 'warn'}
          label={logActionText(entry.action)}
        />
      ),
    },
  ]

  return (
    <div class="waf-logs-view">
      <Section
        title="命中分析"
        description="引擎审计日志聚合 · 一键封禁可疑 IP"
        aside={
          <>
            <span class="waf-meta">{hitLoaded() ? `${hitLogs().length} 条记录` : ''}</span>
            <select
              class="field-input waf-range"
              aria-label="统计时间范围"
              value={range()}
              onChange={(event) => {
                setRange(event.currentTarget.value)
                void loadHits()
              }}
            >
              <For each={HIT_RANGES}>{(item) => <option value={item.v}>{item.label}</option>}</For>
            </select>
            <button type="button" class="btn btn-ghost" onClick={() => void loadHits()}>
              刷新
            </button>
          </>
        }
      >
        <Show when={hitMsg()}>
          <p class={['waf-msg', { 'is-ok': hitTone() === 'ok', 'is-fail': hitTone() === 'fail' }]} aria-live="polite">
            {hitMsg()}
          </p>
        </Show>
        <Show when={hitError()}>
          {(err) => <ApiFailure err={err()} verb="读取命中记录" onRetry={() => void loadHits()} />}
        </Show>
        <Show when={hitCode()}>
          <Notice tone="warn" title="引擎日志不可用或不可读">
            <p>{hitHint() || '没有可统计的引擎日志：装好 ModSecurity / Naxsi 并启用审计日志后重试。'}</p>
          </Notice>
        </Show>
        <Show when={banListNote()}>
          <p class="waf-hint">封禁名单暂不可读（{banListNote()}）：一键封禁仍可提交，结果以「封禁名单」分区为准。</p>
        </Show>
        <Show when={!hitLoaded() && !hitError()}>
          <Loading label="正在统计命中记录…" />
        </Show>
        <Show when={hitLoaded() && !hitError()}>
          <div class="waf-hit-summary">
            <div class="waf-stat">
              <span class="waf-stat-label">记录数</span>
              <span class="waf-stat-value">{hitLogs().length} 条</span>
            </div>
            <div class="waf-stat">
              <span class="waf-stat-label">已拦截</span>
              <span class="waf-stat-value">{blockedCount()} 条</span>
            </div>
            <div class="waf-stat">
              <span class="waf-stat-label">仅记录</span>
              <span class="waf-stat-value">{hitLogs().length - blockedCount()} 条</span>
            </div>
            <div class="waf-stat">
              <span class="waf-stat-label">独立来源 IP</span>
              <span class="waf-stat-value">{aggregate().ips.length} 个</span>
            </div>
          </div>

          <Show
            when={hitLogs().length > 0}
            fallback={
              <EmptyState
                compact
                title="这个时间范围内没有命中记录"
                description={
                  existingSources(sources()).length
                    ? '可以换个时间范围，或确认引擎的审计日志已开启（SecAuditEngine RelevantOnly）。'
                    : '没有可统计的引擎日志：装好 ModSecurity / Naxsi 并启用审计日志后，这里会按来源 IP 与命中规则聚合。kore 自有的 nft 防护是网络层丢包，只记计数器——命中包数在「防护规则」表里看。'
                }
                actionText="换成最近 7 天"
                onAction={() => {
                  setRange('7d')
                  void loadHits()
                }}
              />
            }
          >
            <div class="waf-hit-block">
              <h3 class="waf-hit-title">Top 来源 IP</h3>
              <For each={aggregate().ips.slice(0, 8)}>
                {(item) => (
                  <div class="waf-hit-row">
                    <Bar
                      ratio={(item.count / maxIp()) * 100}
                      label={item.key}
                      text={`${item.count} 次`}
                      detail={`拦截 ${item.blocked} 次 · 仅记录 ${item.count - item.blocked} 次${
                        item.last ? ` · 最近 ${item.last}` : ''
                      }`}
                    />
                    <div class="waf-hit-ops">
                      <Show
                        when={!bannedIps().has(item.key)}
                        fallback={<Chip tone="na" label="已在封禁名单" />}
                      >
                        <button
                          type="button"
                          class="btn waf-btn-sm"
                          disabled={!props.canWrite || hitBusy()}
                          title={
                            props.canWrite
                              ? '把这个来源 IP 写进 kore 自有 nft 封禁集合（1 天后自动解封）'
                              : props.lockedWhy
                          }
                          onClick={() => void banFromHit(item.key)}
                        >
                          一键封禁 1 天
                        </button>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>

            <div class="waf-hit-block">
              <h3 class="waf-hit-title">Top 命中规则</h3>
              <For each={aggregate().rules.slice(0, 8)}>
                {(item) => (
                  <Bar
                    ratio={(item.count / maxRule()) * 100}
                    label={item.key}
                    text={`${item.count} 次`}
                    detail={`拦截 ${item.blocked} 次 · 仅记录 ${item.count - item.blocked} 次`}
                  />
                )}
              </For>
            </div>
          </Show>

          <p class="waf-hint">
            统计来自引擎审计日志；kore 自有 nft 规则（封禁 / 限速 / 并发）只记计数器，其命中在「防护规则」表的「命中包数」列。
            「一键封禁」写进 kore 自有的 nft 封禁集合，不改宿主已有防火墙，且与「封禁名单」是同一份数据。
          </p>
        </Show>
      </Section>

      <Section
        title="最近拦截记录"
        description="引擎平面，只读；只读日志文件尾部，不会把大日志读进内存。"
        aside={
          <>
            <span class="waf-meta">{logsMeta()}</span>
            <button type="button" class="btn btn-ghost" onClick={() => void loadLogs()}>
              刷新
            </button>
          </>
        }
      >
        <Show when={logsError()}>
          {(err) => <ApiFailure err={err()} verb="读取拦截日志" onRetry={() => void loadLogs()} />}
        </Show>
        <Show when={logsCode()}>
          <Notice tone="warn" title="引擎日志不可用或不可读">
            <p>{logsHint() || '日志文件存在但当前进程读不到：请检查文件权限，或以 root 运行 kore 服务。'}</p>
          </Notice>
        </Show>
        <Show when={!logsLoaded() && !logsError()}>
          <Loading label="正在读取拦截日志…" />
        </Show>
        <Show when={logsLoaded() && !logsError()}>
          <Show
            when={logs().length > 0}
            fallback={
              <EmptyState
                compact
                title="最近没有拦截记录"
                description={
                  existingSources(sources()).length
                    ? `已扫描 ${existingSources(sources()).length} 个日志文件，没有解析到拦截 / 检测记录。`
                    : '没有可读的引擎日志：装好 ModSecurity / Naxsi 后这里会显示拦截记录。'
                }
                actionText="刷新记录"
                onAction={() => void loadLogs()}
              />
            }
          >
            <DataTable columns={logColumns} rows={logs()} />
          </Show>
          <Show when={sources().length > 0}>
            <details class="waf-details waf-subsection">
              <summary>日志来源（{sources().length} 个）</summary>
              <ul class="waf-source-list">
                <For each={sources()}>
                  {(source) => (
                    <li>
                      <Mono>{source.path}</Mono>
                      <span class="waf-source-meta">
                        {source.exists === false
                          ? '不存在'
                          : source.readable === false
                            ? `不可读${source.error ? `：${source.error}` : ''}`
                            : `${source.lines} 行 · 命中 ${source.matched} 行${
                                source.truncated ? ' · 只读尾部（已截断）' : ''
                              }`}
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </details>
          </Show>
          <Show when={logs().length === 0 && sources().length === 0}>
            <Notice tone="info" title="还没有可读的日志来源">
              <p>日志路径可以在「插件设置」里配置；留空时按引擎使用内置缺省路径。</p>
            </Notice>
          </Show>
        </Show>
      </Section>
    </div>
  )
}
