// 此 key 对应旧模块 web/health.js。
// 系统体检：点「开始体检」→ 并发采集 8 项只读指标 → 健康分 + 分项清单（绿/黄/红 + 每项「怎么办」）。
// 只读：全部是 GET 端点，不改任何设置；不轮询、不起定时器（G-19），一次点击只采一次。
// 切走视图时作废在途结果（generation 守卫），不把旧数据写回新视图。
import { For, Show, createSignal, onSettled } from 'solid-js'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import { t } from '../../i18n'
import { formatTime } from '../../utils/format'
import { CHECKS, runChecks, summarize } from './checks'
import type { CheckResult } from './checks'
import './health.css'

type Phase = 'idle' | 'running' | 'done'

const TONE_CLASS = { 100: 'ok', 50: 'warn', 0: 'bad' } as const
const TONE_TEXT = { 100: '正常', 50: '警告', 0: '异常' } as const

export default function HealthView() {
  const [phase, setPhase] = createSignal<Phase>('idle')
  const [results, setResults] = createSignal<CheckResult[]>([])
  const [finishedAt, setFinishedAt] = createSignal('')

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null

  const summary = () => summarize(results())

  async function run(): Promise<void> {
    if (phase() === 'running') return
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setPhase('running')
    try {
      const next = await runChecks(ctrl.signal)
      if (disposed || gen !== generation) return
      setResults(next)
      setFinishedAt(formatTime(new Date()))
      setPhase('done')
    } catch {
      if (disposed || gen !== generation) return
      // runChecks 内部已把单项失败折成黄档，这里只兜住意外中断：回到可重试态。
      setPhase('idle')
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      generation++
      controller?.abort()
    }
  })

  return (
    <div class="kore-health">
      <header class="kore-health-head">
        <div class="kore-health-head-text">
          <h1 class="kore-health-title">{t('nav.monitor', undefined, '监控')} · 系统体检</h1>
          <p class="kore-health-sub">
            一键从各只读数据源采集资源占用、插件状态、告警、定时任务与系统信息，给出健康分和每项「怎么办」。
            只读取、不改动任何设置。
          </p>
        </div>
        <button type="button" class="btn btn-primary kore-health-run" onClick={() => void run()} disabled={phase() === 'running'}>
          {phase() === 'running' ? '体检中…' : phase() === 'done' ? '重新体检' : '开始体检'}
        </button>
      </header>

      <Show when={phase() === 'running'}>
        <Loading label="正在采集 8 项只读指标" />
      </Show>

      <Show when={phase() === 'idle'}>
        <EmptyState
          title="还没有体检结果"
          description="体检会读取内核存活、资源占用、插件状态、告警、定时任务与系统信息，生成一份可以直接照着处理的健康报告。"
          actionText="开始体检"
          onAction={() => void run()}
        />
      </Show>

      <Show when={phase() === 'done'}>
        <section class={['kore-health-score', `is-${summary().tone}`]} aria-label="健康分">
          <div class="kore-health-score-num" aria-live="polite">
            {summary().total}
            <span class="kore-health-score-unit"> / 100</span>
          </div>
          <div class="kore-health-score-meta">
            <strong class="kore-health-score-label">{summary().label}</strong>
            <span class="kore-health-score-counts">
              共 8 项检查：{summary().ok} 项正常 · {summary().warn} 项警告 · {summary().bad} 项异常
            </span>
            <span class="kore-health-score-time">体检完成于 {finishedAt()}（数据现场采集，不改动任何设置）</span>
          </div>
          <div
            class="kore-health-score-bar"
            role="progressbar"
            aria-label="健康分"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={summary().total}
          >
            <span class="kore-health-score-fill" style={{ width: `${summary().total}%` }} />
          </div>
        </section>

        <ul class="kore-health-list">
          <For each={CHECKS}>
            {(check, index) => {
              const item = () => results()[index()]
              return (
                <li class={['kore-health-item', `is-${TONE_CLASS[item()?.score ?? 50]}`]}>
                  <span class="kore-health-dot" aria-hidden="true" />
                  <div class="kore-health-item-body">
                    <div class="kore-health-item-top">
                      <span class="kore-health-item-name">{check.name}</span>
                      <span class="kore-health-item-badge">{TONE_TEXT[item()?.score ?? 50]}</span>
                    </div>
                    <p class="kore-health-item-detail">{item()?.detail ?? '未采集'}</p>
                    <p class="kore-health-item-fix">
                      <span class="kore-health-fix-tag">怎么办：</span>
                      {item()?.fix ?? '重新体检一次。'}
                    </p>
                  </div>
                </li>
              )
            }}
          </For>
        </ul>
      </Show>
    </div>
  )
}
