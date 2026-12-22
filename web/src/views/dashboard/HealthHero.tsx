// 健康焦点卡：仪表（弧长=分值、中心=精确分、角标=状态形状）+ 一句人话结论 +
// 状态分布条 + 六项检查矩阵 + 可展开的分项明细。交互项一律是真实链接/按钮，
// 不手写 keydown 模拟按钮（键盘与读屏天然可达）。
import { For, Show } from 'solid-js'
import { Icon } from './icons'
import type { HealthCheck, HealthSummary, IconName, Tone } from './types'

const GAUGE_R = 38
const GAUGE_C = 2 * Math.PI * GAUGE_R

const TONE_TEXT: Record<Tone, string> = {
  ok: '正常',
  warn: '注意',
  fail: '异常',
  na: '未采集',
  info: '提示',
}

const CHECK_ICON: Record<string, IconName> = {
  cpu: 'cpu',
  mem: 'memory',
  disk: 'disk',
  load: 'load',
  svc: 'shield',
  job: 'clock',
}

function toneIcon(tone: Tone): IconName {
  if (tone === 'fail') return 'fail'
  if (tone === 'warn') return 'warn'
  if (tone === 'ok') return 'check'
  return 'minus'
}

function segments(counts: HealthSummary['counts']): { tone: Exclude<Tone, 'info'>; count: number }[] {
  const order: Exclude<Tone, 'info'>[] = ['fail', 'warn', 'ok', 'na']
  return order.filter((tone) => counts[tone] > 0).map((tone) => ({ tone, count: counts[tone] }))
}

function CheckCell(props: { check: HealthCheck }) {
  const actionable = () =>
    (props.check.tone === 'fail' || props.check.tone === 'warn') && Boolean(props.check.href)
  const label = () => `${props.check.label}：${props.check.value}。${props.check.detail}`
  const body = () => (
    <>
      <span class="dash-check-ico">
        <Icon name={CHECK_ICON[props.check.id] ?? 'shield'} size={17} />
      </span>
      <span class="dash-check-name">{props.check.label}</span>
      <span class="dash-check-val">{props.check.value}</span>
    </>
  )
  return (
    <Show
      when={actionable()}
      fallback={
        <div class={['dash-check', `is-${props.check.tone}`]} title={label()} role="img" aria-label={label()}>
          {body()}
        </div>
      }
    >
      <a class={['dash-check', `is-${props.check.tone}`, 'is-action']} href={props.check.href} title={label()} aria-label={`${label()}。点击${props.check.cta ?? '去处理'}`}>
        {body()}
      </a>
    </Show>
  )
}

export interface HealthHeroProps {
  health: HealthSummary
  checkedAt: string
  refreshing: boolean
  onRefresh: () => void
}

export default function HealthHero(props: HealthHeroProps) {
  const firstAction = () => props.health.checks.find((item) => (item.tone === 'fail' || item.tone === 'warn') && item.href)
  const arc = () => (props.health.score === null ? 0 : Math.max(1, (props.health.score / 100) * GAUGE_C))

  return (
    <section class={['dash-hero', `is-${props.health.tone}`]} aria-labelledby="dash-hero-title">
      <div class="dash-hero-main">
        <div
          class="dash-gauge"
          role="img"
          aria-label={`健康评分 ${props.health.score ?? '未采集'} 分，状态${props.health.stateText}`}
        >
          <svg viewBox="0 0 100 100" class="dash-gauge-svg" aria-hidden="true">
            <circle cx="50" cy="50" r={GAUGE_R} fill="none" stroke-width="7" class="dash-gauge-track" />
            <circle
              cx="50"
              cy="50"
              r={GAUGE_R}
              fill="none"
              stroke-width="7"
              stroke-linecap="round"
              class="dash-gauge-arc"
              transform="rotate(-90 50 50)"
              stroke-dasharray={`${arc()} ${GAUGE_C}`}
            />
            <text x="50" y="55" text-anchor="middle" class="dash-gauge-num">
              {props.health.score ?? '—'}
            </text>
            <text x="50" y="69" text-anchor="middle" class="dash-gauge-unit">
              分
            </text>
          </svg>
          <span class="dash-gauge-badge" aria-hidden="true">
            <Icon name={toneIcon(props.health.tone)} size={12} />
          </span>
        </div>

        <div class="dash-hero-text">
          <div class="dash-eyebrow">
            <span class="dash-eyebrow-label">系统状态</span>
            <span class={['dash-pill', `is-${props.health.tone}`]}>
              <span class="dash-pill-dot" aria-hidden="true" />
              {props.health.stateText}
            </span>
          </div>
          <h2 id="dash-hero-title" class="dash-hero-headline">
            {props.health.headline}
          </h2>
          <p class="dash-hero-sub">
            {props.health.checks.length} 项检查 · 正常 {props.health.counts.ok} · 注意 {props.health.counts.warn} · 异常{' '}
            {props.health.counts.fail} · 未采集 {props.health.counts.na}
            <Show when={props.checkedAt}>
              <span> · 检查于 {props.checkedAt}</span>
            </Show>
          </p>
        </div>

        <div class="dash-hero-tools">
          <Show
            when={firstAction()}
            fallback={
              <button type="button" class="dash-btn" onClick={() => props.onRefresh()} disabled={props.refreshing}>
                <Icon name="refresh" size={14} class={props.refreshing ? 'is-spinning' : undefined} />
                {props.refreshing ? '检测中…' : '重新检测'}
              </button>
            }
          >
            {(check) => (
              <a class="dash-btn dash-btn-primary" href={check().href ?? '#/monitor'}>
                {check().cta ?? '去处理'}
                <Icon name="arrow" size={14} />
              </a>
            )}
          </Show>
        </div>
      </div>

      <div
        class="dash-dist"
        role="img"
        aria-label={`检查分布：正常 ${props.health.counts.ok}，注意 ${props.health.counts.warn}，异常 ${props.health.counts.fail}，未采集 ${props.health.counts.na}`}
      >
        <For each={segments(props.health.counts)}>
          {(segment) => (
            <span
              class={['dash-dist-seg', `is-${segment.tone}`]}
              style={{ 'flex-grow': segment.count }}
              title={`${TONE_TEXT[segment.tone]} ${segment.count} 项`}
            />
          )}
        </For>
      </div>

      <div class="dash-checks" role="group" aria-label="六项检查状态">
        <For each={props.health.checks}>{(check) => <CheckCell check={check} />}</For>
      </div>

      <details class="dash-hero-details">
        <summary>
          <Icon name="chevron" size={12} class="dash-chev" />
          <span>{props.health.checks.length} 项检查明细</span>
          <Show when={props.health.counts.fail + props.health.counts.warn > 0}>
            <span class="dash-pill is-warn">
              <span class="dash-pill-dot" aria-hidden="true" />
              {props.health.counts.fail + props.health.counts.warn} 项需处理
            </span>
          </Show>
        </summary>
        <ul class="dash-check-list">
          <For each={props.health.checks}>
            {(check) => (
              <li class={['dash-check-row', `is-${check.tone}`]}>
                <span class="dash-dot" aria-hidden="true" />
                <span class="dash-check-row-label">{check.label}</span>
                <span class="dash-check-row-value">{check.value}</span>
                <span class="dash-check-row-detail">{check.detail}</span>
                <Show when={check.href && (check.tone === 'fail' || check.tone === 'warn')}>
                  <a class="dash-link" href={check.href}>
                    {check.cta ?? '去处理'}
                  </a>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </details>
    </section>
  )
}
