// G-32 占比图（静态 SVG，零图表库）：
// - 数据源 logs.aggregate：来源分布取 groups[].count；级别分布遍历 groups[].entries[].level
// - 单图点数 ≤1000（超出合并为「其他」），结构上限 1 个实例，随视图卸载一起销毁
// - 每个数据点 hover / focus / tap 可读，读数带单位「条」；图例常显数值与百分比
import { For, Show, createMemo, createSignal } from 'solid-js'
import { tt } from './api'
import type { AggregateResult } from './api'

const MAX_CHART_POINTS = 1000
const RADIUS = 44
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const CENTER = 56

const LEVEL_TONES: Record<string, string> = {
  error: 'var(--kore-danger)',
  warn: 'var(--kore-warning)',
  info: 'var(--kore-info)',
  debug: 'var(--kore-text-3)',
  other: 'var(--kore-text-2)',
}
const SOURCE_TONES = [
  'var(--kore-info)',
  'var(--kore-success)',
  'var(--kore-warning)',
  'var(--kore-danger)',
  'var(--kore-text-3)',
  'var(--kore-term-magenta)',
]

interface Segment {
  name: string
  count: number
  tone: string
}

/** 把聚合结果折成占比段；超过上限合并为「其他（N 项）」。 */
function segmentsOf(aggregate: AggregateResult | null, mode: 'source' | 'level'): Segment[] {
  if (!aggregate) return []
  let raw: Segment[] = []
  if (mode === 'level') {
    const levels: Record<string, number> = {}
    for (const group of aggregate.groups ?? []) {
      for (const entry of group.entries ?? []) {
        const level = String(entry.level ?? '').toLowerCase()
        const key = level === 'error' || level === 'warn' || level === 'info' || level === 'debug' ? level : 'other'
        levels[key] = (levels[key] ?? 0) + 1
      }
    }
    raw = (['error', 'warn', 'info', 'debug', 'other'] as const)
      .filter((key) => (levels[key] ?? 0) > 0)
      .map((key) => ({
        name: key === 'other' ? tt('chart.otherLevel', '其他级别') : key.toUpperCase(),
        count: levels[key],
        tone: LEVEL_TONES[key],
      }))
  } else {
    raw = (aggregate.groups ?? []).map((group, index) => ({
      name: group.source || tt('chart.unnamed', '未命名'),
      count: group.count ?? 0,
      tone: group.error ? 'var(--kore-text-3)' : SOURCE_TONES[index % SOURCE_TONES.length],
    }))
  }
  raw = raw.filter((segment) => segment.count > 0)
  if (raw.length <= MAX_CHART_POINTS) return raw
  const head = raw.slice(0, MAX_CHART_POINTS - 1)
  let rest = 0
  for (let i = MAX_CHART_POINTS - 1; i < raw.length; i += 1) rest += raw[i].count
  head.push({
    name: tt('chart.otherItems', '其他（{n} 项）', { n: raw.length - MAX_CHART_POINTS + 1 }),
    count: rest,
    tone: 'var(--kore-text-3)',
  })
  return head
}

export interface DistributionChartProps {
  aggregate: AggregateResult | null
  mode: 'source' | 'level'
  onModeChange: (mode: 'source' | 'level') => void
}

export default function DistributionChart(props: DistributionChartProps) {
  const [focus, setFocus] = createSignal<Segment | null>(null)
  const segments = createMemo(() => segmentsOf(props.aggregate, props.mode))
  const total = createMemo(() => segments().reduce((sum, segment) => sum + segment.count, 0))
  const arcs = createMemo(() => {
    let acc = 0
    return segments().map((segment) => {
      const length = total() > 0 ? (CIRCUMFERENCE * segment.count) / total() : 0
      const arc = { ...segment, acc, length }
      acc += length
      return arc
    })
  })
  const pct = (count: number) => (total() > 0 ? ((count / total()) * 100).toFixed(1) : '0.0')
  const summary = () =>
    tt('chart.summary', '最近命中{by}分布，共 {total} 条；{detail}', {
      by: props.mode === 'source' ? tt('chart.bySource', '来源') : tt('chart.byLevel', '级别'),
      total: total(),
      detail: segments()
        .map((segment) => `${segment.name} ${segment.count} 条`)
        .join('；'),
    })
  const scopeNote = () => {
    const aggregate = props.aggregate
    if (!aggregate) return ''
    const scope = aggregate.truncated
      ? tt('chart.scopeTruncated', '最近 {count} 条（已达上限，仅样本）', { count: aggregate.count ?? 0 })
      : tt('chart.scope', '最近 {count} 条', { count: aggregate.count ?? 0 })
    return aggregate.errors
      ? `${scope} · ${tt('chart.errors', '{n} 个来源读取失败', { n: aggregate.errors })}`
      : scope
  }

  return (
    <section class="logs-chart" aria-label={tt('chart.title', '最近命中分布')}>
      <div class="logs-chart-head">
        <span class="logs-chart-title">{tt('chart.title', '最近命中分布')}</span>
        <span class="logs-chart-note">{scopeNote()}</span>
        <span class="logs-chart-tabs" role="group" aria-label={tt('chart.dimension', '统计维度')}>
          <button
            type="button"
            class="logs-chart-tab"
            aria-pressed={props.mode === 'source' ? 'true' : 'false'}
            onClick={() => props.onModeChange('source')}
          >
            {tt('chart.bySource', '按来源')}
          </button>
          <button
            type="button"
            class="logs-chart-tab"
            aria-pressed={props.mode === 'level' ? 'true' : 'false'}
            onClick={() => props.onModeChange('level')}
          >
            {tt('chart.byLevel', '按级别')}
          </button>
        </span>
      </div>

      <Show
        when={segments().length > 0}
        fallback={
          <p class="logs-chart-empty">
            {tt('chart.empty', '暂无可统计的命中数据（读取日志后显示来源 / 级别占比）')}
          </p>
        }
      >
        <div class="logs-chart-body">
          <svg
            viewBox="0 0 112 112"
            class="logs-chart-donut"
            role="img"
            aria-label={summary()}
          >
            <circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke="var(--kore-bg-0)" stroke-width="14" />
            <For each={arcs()}>
              {(arc) => (
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={RADIUS}
                  fill="none"
                  stroke={arc.tone}
                  stroke-width="14"
                  stroke-dasharray={`${Math.max(0, arc.length - 0.6).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`}
                  stroke-dashoffset={(-arc.acc).toFixed(2)}
                  transform={`rotate(-90 ${CENTER} ${CENTER})`}
                  class="logs-chart-arc"
                  tabindex="0"
                  aria-label={`${arc.name}：${arc.count} 条 · ${pct(arc.count)}%`}
                  onPointerEnter={() => setFocus(arc)}
                  onPointerDown={() => setFocus(arc)}
                  onPointerLeave={() => setFocus(null)}
                  onFocus={() => setFocus(arc)}
                  onBlur={() => setFocus(null)}
                />
              )}
            </For>
            <text
              x={CENTER}
              y={CENTER - 2}
              text-anchor="middle"
              fill="var(--kore-text-1)"
              font-size="16"
              font-weight="600"
            >
              {focus() ? focus()!.count.toLocaleString('zh-CN') : total().toLocaleString('zh-CN')}
            </text>
            <text x={CENTER} y={CENTER + 14} text-anchor="middle" fill="var(--kore-text-3)" font-size="9">
              {focus() ? `${focus()!.name} · ${pct(focus()!.count)}%` : tt('chart.unit', '条命中')}
            </text>
          </svg>

          <ul class="logs-chart-legend" aria-label={tt('chart.legend', '各段明细')}>
            <For each={segments()}>
              {(segment) => (
                  <li
                    class="logs-chart-row is-interactive"
                    tabindex="0"
                    aria-label={`${segment.name}：${segment.count} 条 · ${pct(segment.count)}%`}
                    onPointerEnter={() => setFocus(segment)}
                    onPointerDown={() => setFocus(segment)}
                    onPointerLeave={() => setFocus(null)}
                    onFocus={() => setFocus(segment)}
                    onBlur={() => setFocus(null)}
                  >
                    <i class="logs-chart-dot" style={{ background: segment.tone }} aria-hidden="true" />
                    <span class="logs-chart-name">{segment.name}</span>
                    <span class="logs-chart-val">
                      {segment.count.toLocaleString('zh-CN')} 条 · {pct(segment.count)}%
                    </span>
                  </li>
              )}
            </For>
          </ul>
        </div>
      </Show>
    </section>
  )
}
