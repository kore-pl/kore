// 暴力破解统计：登录失败来源、类型分布、逐小时趋势与 Top IP（可一键带到封禁表单）。
// 契约：ssh-guard.attempts { since }（RFC3339，最早 7 天前；窗口由本页按钮决定）。
// 图表手写 SVG、零依赖；每个数据点可读（点按柱子显示「小时 + 次数」，另附文字表格兜底）。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatTime } from '../../utils/format'
import { sshApi } from './api'
import type { AttemptsResult, HourCount, IpCount } from './types'
import { Bar, Chip, Mono, Section } from './ui'

export type AttemptsWindow = '24h' | '7d'

interface AttemptsPanelProps {
  window: AttemptsWindow
  onWindowChange: (value: AttemptsWindow) => void
  onBanRequest: (ip: string) => void
  readOnly: boolean
  readOnlyWhy: string
}

const WINDOWS: Array<{ value: AttemptsWindow; label: string }> = [
  { value: '24h', label: '最近 24 小时' },
  { value: '7d', label: '最近 7 天' },
]

/** 后端按 RFC3339 严格解析：裁掉毫秒，只留秒级。 */
function sinceISO(value: AttemptsWindow): string {
  const hours = value === '7d' ? 24 * 7 : 24
  // 留 5 分钟余量：插件硬限「最早 7 天前」，请求在路上多花几秒就会被判越界。
  return new Date(Date.now() - hours * 3600 * 1000 + 5 * 60 * 1000).toISOString().replace(/\.\d+Z$/, 'Z')
}

/** 逐小时失败柱：点按/悬停显示读数，下方另给可展开的文字表。 */
function HourTimeline(props: { hours: HourCount[] }) {
  const [selected, setSelected] = createSignal<number | null>(null)
  const max = () => Math.max(1, ...props.hours.map((hour) => hour.failed || 0))
  const width = 360
  const height = 56
  const barWidth = () => width / Math.max(1, props.hours.length)
  const barHeight = (value: number) => Math.round((value / max()) * (height - 8))
  const current = () => (selected() === null ? null : props.hours[selected() ?? 0])

  return (
    <div class="sg-chart">
      <span class="sg-chart-label">每小时失败次数（最高 {max()} 次）</span>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label="按小时统计的登录失败次数：点按柱子读出每格数值">
        <For each={props.hours}>
          {(hour, index) => (
            <rect
              x={Math.round(index() * barWidth()) + 1}
              y={height - barHeight(hour.failed || 0)}
              width={Math.max(1, Math.round(barWidth()) - 2)}
              height={barHeight(hour.failed || 0)}
              fill="var(--kore-warning)"
              role="img"
              aria-label={`${hour.hour}：${hour.failed} 次失败`}
              tabindex="0"
              onPointerEnter={() => setSelected(index())}
              onClick={() => setSelected(index())}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setSelected(index())
                }
              }}
            />
          )}
        </For>
      </svg>
      <p class="sg-chart-readout" aria-live="polite">
        {current() ? `${current()?.hour}：${current()?.failed} 次失败` : '悬停或点按柱子读出每格数值'}
      </p>
      <details class="sg-chart-table">
        <summary>用表格查看逐小时数据</summary>
        <div class="sg-chart-table-scroll">
          <table class="sg-mini-table">
            <thead>
              <tr>
                <th scope="col">小时</th>
                <th scope="col">失败</th>
                <th scope="col">成功</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.hours}>
                {(hour) => (
                  <tr>
                    <td>{hour.hour}</td>
                    <td>{hour.failed} 次</td>
                    <td>{hour.success} 次</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

export default function AttemptsPanel(props: AttemptsPanelProps) {
  let disposed = false
  let seq = 0
  const [result, setResult] = createSignal<AttemptsResult | null>(null)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const data = await sshApi.attempts(sinceISO(props.window))
      if (disposed || id !== seq) return
      setResult(data)
    } catch (err) {
      if (disposed || id !== seq) return
      setError(err as ApiError)
    } finally {
      if (!disposed && id === seq) setLoaded(true)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  createEffect(
    () => props.window,
    () => {
      void load()
    },
    { defer: true },
  )

  const verdict = (): string => {
    const data = result()
    if (!data) return ''
    if (!data.failed) return '这个窗口内没有登录失败记录：看起来没人在试密码。'
    const tops = data.top_ips ?? []
    const top = tops[0]
    const share = top && data.failed ? Math.round((top.failed / data.failed) * 100) : 0
    if (tops.length <= 2 && share >= 60) {
      return `失败高度集中在 ${tops.length} 个 IP（最高 ${top?.ip ?? '—'} 占 ${share}%）：像定向暴力破解，建议直接封这些地址。`
    }
    if (tops.length >= 10) {
      return `失败来自 ${tops.length} 个以上不同 IP、单 IP 占比不高：像分布式扫描/撞库，建议按 Top IP 逐个封禁并确认密码策略。`
    }
    return `失败分散在 ${tops.length} 个 IP：${data.failed > 100 ? '量偏大，建议封 Top IP。' : '量不大，先观察。'}`
  }

  const columns: TableColumn<IpCount>[] = [
    { key: 'ip', label: '来源 IP', class: 'sg-col-mono', render: (item) => <Mono>{item.ip || '—'}</Mono> },
    { key: 'failed', label: '失败次数', align: 'right', render: (item) => `${item.failed ?? 0}` },
    {
      key: 'ratio',
      label: '占比',
      render: (item) => {
        const ratio = result()?.failed ? Math.round(((item.failed ?? 0) / (result()?.failed ?? 1)) * 100) : 0
        return <Bar ratio={ratio} text={`${ratio}%`} />
      },
    },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (item) => (
        <button
          type="button"
          class="btn btn-ghost sg-btn-sm"
          disabled={props.readOnly}
          title={props.readOnly ? props.readOnlyWhy : '带到下方「手动封禁」并立即封禁'}
          onClick={() => props.onBanRequest(item.ip)}
        >
          封禁此 IP
        </button>
      ),
    },
  ]

  return (
    <Section
      title="暴力破解统计"
      description="这个窗口里谁在试密码、从哪来、集中在什么类型。"
      aside={
        <div class="sg-seg" role="group" aria-label="统计窗口">
          <For each={WINDOWS}>
            {(item) => (
              <button
                type="button"
                class="sg-seg-btn"
                aria-pressed={props.window === item.value ? 'true' : 'false'}
                onClick={() => props.onWindowChange(item.value)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
      }
    >
      <Show when={error()}>
        {(err) => (
          <ErrorState
            compact
            title="读取失败统计失败"
            message={err().message}
            hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
            code={err().code}
            onRetry={() => void load()}
          />
        )}
      </Show>

      <Show when={!error()}>
        <Show when={loaded()} fallback={<Loading label="正在统计登录失败记录…" />}>
          <Show when={result()}>
            {(data) => (
              <>
                <div class="sg-attempt-head">
                  <Chip tone={data().failed ? 'warn' : 'ok'} label={`${data().failed ?? 0} 次失败`} />
                  <span class="sg-attempt-facts">
                    涉及 {data().unique_ips ?? 0} 个来源 IP · 无效用户 {data().invalid_users ?? 0} 次 · 成功登录{' '}
                    {data().successful_logins ?? 0} 次 · 日志来源 {data().source || '—'}
                    {data().events_without_time ? ` · ${data().events_without_time} 条无时间戳` : ''}
                  </span>
                </div>
                <p class="sg-verdict">{verdict()}</p>

                <Show when={(data().kinds ?? []).length > 0}>
                  <div class="sg-kinds">
                    <span class="sg-kinds-title">失败类型分布（共 {data().failed ?? 0} 次失败）</span>
                    <For each={data().kinds ?? []}>
                      {(kind) => (
                        <div class="sg-kind">
                          <span class="sg-kind-name">{kind.label || kind.kind || '—'}</span>
                          <Bar ratio={kind.ratio} text={`${kind.count} 次 · ${kind.ratio}%`} />
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                <Show when={(data().timeline_hourly ?? []).length > 0 && (data().failed ?? 0) > 0}>
                  <HourTimeline hours={data().timeline_hourly} />
                </Show>

                <Show when={data().note}>
                  <p class="sg-hint">{data().note}</p>
                </Show>

                <Show
                  when={(data().top_ips ?? []).length > 0}
                  fallback={
                    <p class="sg-hint">
                      没有可聚合的失败来源。日志读不到时请检查插件设置里的日志路径，或改用 journal 来源。
                    </p>
                  }
                >
                  <Table columns={columns} rows={(data().top_ips ?? []).slice(0, 10)} class="sg-attempt-table" caption="失败来源 Top 10" />
                  <p class="sg-hint">
                    统计窗口：{formatTime(data().since)} 至 {formatTime(data().until)}（由插件按日志时间聚合）。
                  </p>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </Show>
    </Section>
  )
}
