// 四项关键指标（CPU / 内存 / 磁盘 / 负载）：全部读同一份系统快照，不新增请求。
// monitor 插件缺席时展示内核采样并明说「指标不全」；两种来源都失败时给可操作错误态。
import { For, Show } from 'solid-js'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { Icon } from './icons'
import { Meter, Sparkline } from './parts'
import { errorOf, type Loadable, type MetricData, type SystemSnapshot } from './types'
import { metricCards, pctText } from './system'

function MetricCard(props: { metric: MetricData }) {
  const aria = () => {
    const value = props.metric.value === '—' ? '未采集' : `${props.metric.value}${props.metric.unit}`
    return `${props.metric.label}：${value}。${props.metric.foot}`
  }
  return (
    <article class={['dash-metric', `is-${props.metric.tone}`]} aria-label={aria()}>
      <header class="dash-metric-head">
        <span class="dash-metric-label">
          <Icon name={props.metric.icon} size={14} />
          {props.metric.label}
        </span>
        <span class="dash-metric-flag">{props.metric.flag}</span>
      </header>
      <div class="dash-metric-value">
        {props.metric.value}
        <Show when={props.metric.unit}>
          <span class="dash-metric-unit">{props.metric.unit}</span>
        </Show>
      </div>
      <Show
        when={props.metric.history.length >= 2}
        fallback={<Meter pct={props.metric.pct} tone={props.metric.tone} label={`${props.metric.label}占用`} />}
      >
        <Sparkline
          values={props.metric.history}
          label={props.metric.label}
          unit={props.metric.unit}
          marks={props.metric.marks}
          max={props.metric.max}
        />
      </Show>
      <Show when={props.metric.rows.length > 0}>
        <div class="dash-metric-rows">
          <For each={props.metric.rows}>
            {(row) => (
              <div class="dash-metric-row" title={`${row.mount}：${row.usedText} / ${row.totalText}（${pctText(row.usedPercent)}）`}>
                <span class="dash-metric-row-name">{row.mount}</span>
                <span class="dash-metric-row-bar" aria-hidden="true">
                  <span style={{ width: `${row.usedPercent === null ? 0 : Math.max(0, Math.min(100, row.usedPercent))}%` }} />
                </span>
                <span class="dash-metric-row-val">{row.usedPercent === null ? '—' : `${row.usedPercent.toFixed(0)}%`}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
      <p class="dash-metric-foot">{props.metric.foot}</p>
    </article>
  )
}

export interface MetricsProps {
  system: Loadable<SystemSnapshot>
  onRetry: () => void
  errorHint?: string
}

export default function Metrics(props: MetricsProps) {
  return (
    <section class="dash-metrics-wrap" aria-label="关键指标">
      <Show when={props.system.status === 'loading'}>
        <Loading variant="skeleton" lines={4} label="正在读取系统指标" />
      </Show>

      <Show when={props.system.status === 'error'}>
        <ErrorState
          compact
          title="系统指标暂不可用"
          message={errorOf(props.system)?.message ?? '无法读取系统指标'}
          hint={props.errorHint || '请确认 Kore 服务正在运行；也可以先安装监控插件，再点重试。'}
          code={errorOf(props.system)?.code}
          detail={errorOf(props.system)?.detail === undefined ? undefined : JSON.stringify(errorOf(props.system)?.detail)}
          onRetry={props.onRetry}
        />
        <p class="dash-caption">
          如果还没安装监控插件，可以先
          <a class="dash-link" href="#/store">
            去软件商店
          </a>
          安装；内核采样也不可用时，请检查 Kore 服务是否正在运行。
        </p>
      </Show>

      <Show when={props.system.status === 'ok' && props.system.data}>
        <Show when={props.system.data!.source !== 'plugin'}>
          <div class="dash-notice" role="status">
            <span class="dash-notice-ico" aria-hidden="true">
              <Icon name="info" size={16} />
            </span>
            <div class="dash-notice-body">
              <p class="dash-notice-title">监控插件不可用，指标不全</p>
              <p class="dash-notice-text">
                内存占比、磁盘明细、网络收发与历史曲线由监控插件提供；当前是内核基础采样
                {props.system.data!.reason ? `（${props.system.data!.reason}）` : ''}。
              </p>
            </div>
            <a class="dash-link" href="#/store">
              去软件商店
              <Icon name="arrow" size={12} />
            </a>
          </div>
        </Show>
        <div class="dash-metrics">
          <For each={metricCards(props.system.data!)}>{(metric) => <MetricCard metric={metric} />}</For>
        </div>
      </Show>
    </section>
  )
}
