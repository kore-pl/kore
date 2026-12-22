// 此 key 对应旧模块 web/fault-drill.js。
// 故障演练：主动演练「系统会怎么应对故障」。
//   ① 读 GET /api/v1/plugins 拿插件真实状态（id / name / state / enabled）；
//   ② 场景与目标插件只允许非核心白名单，核心 / 在用插件禁用并给人话原因；
//   ③ 执行前强确认（列目标、影响、supervisor 会自动重启，输入插件 ID 解锁）；
//   ④ 演练是只读观察：不 kill、不注入超时、不写磁盘，10 秒本地观察后生成报告；
//   ⑤ 报告落本机 localStorage（kore:faultdrill:v1），可导出 JSON / 清空。
// 纪律：无后端轮询；观察倒计时是用户主动触发的一次性定时器，卸载 / 取消即清理。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { apiGet, toApiError } from '../../api/client'
import { t } from '../../i18n'
import type { ApiError } from '../../api/client'
import { ConfirmDialog, EmptyState, ErrorState, Loading, Modal } from '../../components'
import {
  OBSERVE_SEC,
  SCENARIOS,
  clearReports,
  fmtRecover,
  fmtWhen,
  loadReports,
  riskTone,
  saveReport,
  toCandidates,
} from './drill'
import type { DrillReport, DrillScenario, PluginCandidate, PluginSummary } from './drill'
import './fault-drill.css'

interface RunResult {
  scenarioName: string
  targetName: string
  result: string
  recoverMs: number
}

function newReportId(): string {
  return `drill-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export default function FaultDrillView() {
  const [plugins, setPlugins] = createSignal<PluginCandidate[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)
  const [selectedId, setSelectedId] = createSignal('')
  const [scenarioId, setScenarioId] = createSignal(SCENARIOS[0].id)
  const [confirmOpen, setConfirmOpen] = createSignal(false)
  const [confirmText, setConfirmText] = createSignal('')
  const [running, setRunning] = createSignal(false)
  const [observeLeft, setObserveLeft] = createSignal(OBSERVE_SEC)
  const [runResult, setRunResult] = createSignal<RunResult | null>(null)
  const [reports, setReports] = createSignal<DrillReport[]>(loadReports())
  const [clearOpen, setClearOpen] = createSignal(false)

  let controller: AbortController | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let revokeTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  const candidates = () => plugins().filter((plugin) => plugin.allowed)
  const blocked = () => plugins().filter((plugin) => !plugin.allowed)
  const selected = () => plugins().find((plugin) => plugin.id === selectedId() && plugin.allowed) ?? null
  const scenario = () => SCENARIOS.find((item) => item.id === scenarioId()) ?? SCENARIOS[0]

  function stopTimer(): void {
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
  }

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    setLoadError(null)
    try {
      const data = await apiGet<{ plugins?: PluginSummary[] }>('/api/v1/plugins', {
        signal: ctrl.signal,
      })
      if (disposed || ctrl.signal.aborted) return
      const next = toCandidates(Array.isArray(data.plugins) ? data.plugins : [])
      setPlugins(next)
      const firstAllowed = next.find((plugin) => plugin.allowed)
      if (!selectedId() || !next.some((plugin) => plugin.id === selectedId() && plugin.allowed)) {
        setSelectedId(firstAllowed?.id ?? '')
      }
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setLoadError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  function finishDrill(target: PluginCandidate, scn: DrillScenario, recoverMs: number): void {
    setRunning(false)
    setObserveLeft(0)
    const result = '观察完成：插件状态稳定 / 主壳可操作（只读模拟）'
    setRunResult({ scenarioName: scn.name, targetName: target.name, result, recoverMs })
    setReports(
      saveReport({
        id: newReportId(),
        scenario: scn.id,
        scenarioName: scn.name,
        target: target.id,
        targetName: target.name,
        time: new Date().toISOString(),
        result,
        recoverMs,
        dryRun: true,
      }, reports()),
    )
  }

  function startDrill(): void {
    const target = selected()
    if (!target || running()) return
    setConfirmOpen(false)
    setConfirmText('')
    setRunning(true)
    setObserveLeft(OBSERVE_SEC)
    setRunResult(null)
    const scn = scenario()
    const startedAt = Date.now()
    stopTimer()
    timer = setInterval(() => {
      const next = Math.max(0, observeLeft() - 1)
      setObserveLeft(next)
      if (next === 0) {
        stopTimer()
        finishDrill(target, scn, Date.now() - startedAt)
      }
    }, 1000)
  }

  function cancelDrill(): void {
    stopTimer()
    setRunning(false)
    setObserveLeft(OBSERVE_SEC)
  }

  function openConfirm(): void {
    if (!selected() || running()) return
    setConfirmText('')
    setConfirmOpen(true)
  }

  function exportReports(): void {
    const blob = new Blob([JSON.stringify(reports(), null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'kore-fault-drill-report.json'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    if (revokeTimer) clearTimeout(revokeTimer)
    revokeTimer = setTimeout(() => {
      URL.revokeObjectURL(url)
      revokeTimer = null
    }, 1000)
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      controller?.abort()
      stopTimer()
      if (revokeTimer) clearTimeout(revokeTimer)
      revokeTimer = null
    }
  })

  return (
    <div class="fd-view">
      <header class="fd-hero">
        <div class="fd-hero-copy">
          <p class="fd-eyebrow">监控 · 告警</p>
          <h1 class="fd-title">{t('nav.faultdrill', undefined, '故障演练')}</h1>
          <p class="fd-lede">
            主动观察系统在故障下的降级与自愈能力。演练只针对非核心插件白名单，核心插件与正在使用的插件不可演练。
          </p>
        </div>
        <div class="fd-pulse" aria-label="演练概览">
          <span class="fd-pulse-item">
            <span class="fd-pulse-dot is-info" aria-hidden="true" />
            可演练 <strong>{candidates().length}</strong>
          </span>
          <span class="fd-pulse-item">
            <span class="fd-pulse-dot is-neutral" aria-hidden="true" />
            演练记录 <strong>{reports().length}</strong>
          </span>
        </div>
      </header>

      <div class="fd-banner">
        <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M10 2.5 3.5 5v5c0 4 2.8 6.9 6.5 7.5 3.7-.6 6.5-3.5 6.5-7.5V5z" stroke-linejoin="round" />
          <path d="m7 9.8 2.2 2.2 3.8-4.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <p>
          <strong>安全承诺：</strong>
          本页为只读观察演练，绝不结束主壳/系统进程、不改动系统状态；真实故障注入需后端受控端点接入并真机验证。
        </p>
      </div>

      <div class="fd-grid">
        <div class="fd-col">
          <section class="panel fd-card" aria-label="选择演练场景">
            <div class="fd-card-head">
              <span class="fd-step" aria-hidden="true">1</span>
              <h2 class="fd-card-title">选择演练场景</h2>
            </div>
            <div class="fd-card-body">
              <div class="fd-scenarios" role="group" aria-label="演练场景">
                <For each={SCENARIOS}>
                  {(item) => (
                    <button
                      type="button"
                      class={['fd-scenario', item.id === scenarioId() ? 'is-active' : '']}
                      aria-pressed={item.id === scenarioId() ? 'true' : 'false'}
                      disabled={running()}
                      onClick={() => {
                        setScenarioId(item.id)
                        setRunResult(null)
                      }}
                    >
                      <span class="fd-scenario-top">
                        <span class="fd-scenario-name">{item.name}</span>
                        <span class={['fd-risk', `is-${riskTone(item.risk)}`]}>风险：{item.risk}</span>
                        <span class="fd-tag">{item.reversible ? '可逆' : '不可逆'}</span>
                      </span>
                      <span class="fd-scenario-desc">{item.does}</span>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </section>

          <section class="panel fd-card" aria-label="选择目标插件">
            <div class="fd-card-head">
              <span class="fd-step" aria-hidden="true">2</span>
              <h2 class="fd-card-title">选择目标插件（仅非核心白名单）</h2>
            </div>
            <div class="fd-card-body">
              <Show when={!loading()} fallback={<Loading label="正在读取插件列表" inline />}>
                <Show
                  when={!loadError()}
                  fallback={
                    <ErrorState
                      compact
                      title="插件列表读取失败"
                      message={loadError()?.message}
                      hint="请确认 Kore 服务正在运行后重试；仍失败时刷新页面。"
                      code={loadError()?.code}
                      onRetry={() => void load()}
                    />
                  }
                >
                  <Show
                    when={candidates().length > 0}
                    fallback={
                      <EmptyState
                        compact
                        title="当前没有可演练的插件"
                        description="所有插件都是核心能力或正在使用，这本身就是安全状态。安装一个非核心插件后可以再来演练。"
                        actionText="去软件商店"
                        href="#/store"
                      />
                    }
                  >
                    <ul class="fd-plugins">
                      <For each={candidates()}>
                        {(plugin) => (
                          <li class="fd-plugin">
                            <div class="fd-plugin-main">
                              <span class="fd-plugin-name">{plugin.name}</span>
                              <span class="fd-plugin-id">
                                {plugin.id} · 运行中
                              </span>
                            </div>
                            <button
                              type="button"
                              class="btn btn-ghost"
                              aria-pressed={selectedId() === plugin.id ? 'true' : 'false'}
                              disabled={running()}
                              onClick={() => {
                                setSelectedId(plugin.id)
                                setRunResult(null)
                              }}
                            >
                              {selectedId() === plugin.id ? '已选' : '选择'}
                            </button>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>

                  <Show when={blocked().length > 0}>
                    <details class="fd-blocked">
                      <summary>不可演练的插件（{blocked().length}）</summary>
                      <ul>
                        <For each={blocked()}>
                          {(plugin) => (
                            <li class="fd-blocked-item">
                              <span class="fd-blocked-name">{plugin.name}</span>
                              <span class="fd-plugin-id">{plugin.id}</span>
                              <span class="fd-blocked-reason">{plugin.reason}</span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </details>
                  </Show>
                </Show>
              </Show>
            </div>
          </section>

          <section class="panel fd-card" aria-label="执行演练">
            <div class="fd-card-head">
              <span class="fd-step" aria-hidden="true">3</span>
              <h2 class="fd-card-title">执行演练</h2>
            </div>
            <div class="fd-card-body">
              <dl class="fd-summary">
                <div>
                  <dt>场景</dt>
                  <dd>{scenario().name}</dd>
                </div>
                <div>
                  <dt>目标</dt>
                  <dd>{selected()?.name ?? '未选择'}</dd>
                </div>
              </dl>
              <p class="fd-note">
                执行前会二次确认：列出目标插件、影响说明与「supervisor 会自动重启」。
              </p>
              <p class="fd-note">
                场景说明：{scenario().expect}（{scenario().needBackend}）
              </p>
              <div class="fd-run-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={running() || !selected()}
                  onClick={openConfirm}
                >
                  开始演练
                </button>
                <Show when={running()}>
                  <button type="button" class="btn btn-ghost" onClick={cancelDrill}>
                    取消观察
                  </button>
                </Show>
              </div>

              <Show when={running()}>
                <div class="fd-progress">
                  <div class="fd-progress-head">
                    <span aria-live="polite">正在观察（{observeLeft()}s）…</span>
                    <span>不调用后端，仅本地倒计时</span>
                  </div>
                  <div
                    class="fd-progress-track"
                    role="progressbar"
                    aria-label="演练观察进度"
                    aria-valuemin={0}
                    aria-valuemax={OBSERVE_SEC}
                    aria-valuenow={OBSERVE_SEC - observeLeft()}
                  >
                    <span
                      class="fd-progress-fill"
                      style={{ width: `${((OBSERVE_SEC - observeLeft()) / OBSERVE_SEC) * 100}%` }}
                    />
                  </div>
                </div>
              </Show>

              <Show when={runResult()}>
                {(result) => (
                  <div class="fd-result" role="status">
                    <strong>演练结果：</strong>
                    <div>{result().result}</div>
                    <div class="fd-result-meta">
                      目标：{result().targetName} · 恢复耗时：{fmtRecover(result().recoverMs, true)}
                    </div>
                  </div>
                )}
              </Show>
            </div>
          </section>
        </div>

        <section class="panel fd-card fd-reports" aria-label="演练报告">
          <div class="fd-card-head">
            <span class="fd-step" aria-hidden="true">4</span>
            <h2 class="fd-card-title">演练报告</h2>
            <span class="fd-count">{reports().length}</span>
          </div>
          <div class="fd-card-body">
            <Show
              when={reports().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="还没有演练报告"
                  description="完成一次演练后会自动记录在这里，可导出 JSON 存档。"
                  actionText={candidates().length > 0 ? '先做一次演练' : undefined}
                  onAction={() => {
                    if (running()) return
                    if (!selected()) {
                      const first = candidates()[0]
                      if (!first) return
                      setSelectedId(first.id)
                    }
                    setConfirmText('')
                    setConfirmOpen(true)
                  }}
                />
              }
            >
              <ul class="fd-report-list">
                <For each={reports().slice(0, 10)}>
                  {(report) => (
                    <li class="fd-report">
                      <div class="fd-report-title">
                        {report.scenarioName} · {report.targetName}
                        <Show when={report.dryRun}>
                          <span class="fd-tag">只读观察</span>
                        </Show>
                      </div>
                      <div class="fd-report-meta">
                        时间：{fmtWhen(report.time)} · 结果：{report.result} · 恢复耗时：
                        {fmtRecover(report.recoverMs, report.dryRun)}
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <div class="fd-report-actions">
              <button
                type="button"
                class="btn btn-ghost"
                disabled={reports().length === 0}
                onClick={exportReports}
              >
                导出报告 JSON
              </button>
              <button
                type="button"
                class="btn btn-ghost kore-btn-danger"
                disabled={reports().length === 0}
                onClick={() => setClearOpen(true)}
              >
                清空本地报告
              </button>
            </div>
          </div>
        </section>
      </div>

      <Modal
        open={confirmOpen()}
        title="确认执行演练"
        size="md"
        closeOnMask={false}
        onClose={() => {
          setConfirmOpen(false)
          setConfirmText('')
        }}
        footer={
          <>
            <button
              type="button"
              class="btn"
              onClick={() => {
                setConfirmOpen(false)
                setConfirmText('')
              }}
            >
              取消
            </button>
            <button
              type="button"
              class="btn kore-btn-danger"
              disabled={!selected() || confirmText().trim() !== selected()?.id}
              onClick={startDrill}
            >
              开始演练（只读观察）
            </button>
          </>
        }
      >
        <p class="fd-confirm-line">
          目标插件：<strong>{selected()?.name}</strong>（{selected()?.id}）。
        </p>
        <p class="fd-confirm-line">会做什么：{scenario().does}</p>
        <p class="fd-confirm-line">影响：{scenario().expect}</p>
        <p class="fd-confirm-line">supervisor 会自动重启该插件；主壳与其它插件不受影响。</p>
        <p class="fd-confirm-line fd-muted">
          当前为只读观察演练，不会真正结束进程或改动系统；真实执行需后端受控端点接入并真机验证。
        </p>
        <label class="fd-confirm-field">
          <span>请输入插件 ID「{selected()?.id}」以解锁执行</span>
          <input
            class="field-input"
            type="text"
            data-autofocus
            autocomplete="off"
            value={confirmText()}
            onInput={(event) => setConfirmText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && confirmText().trim() === selected()?.id) {
                event.preventDefault()
                startDrill()
              }
            }}
          />
        </label>
      </Modal>

      <ConfirmDialog
        open={clearOpen()}
        title="清空本地演练报告？"
        message={`将删除本机保存的 ${reports().length} 条演练报告。`}
        detail="清空后无法恢复；已导出的 JSON 文件不受影响。"
        confirmText="确认清空"
        tone="danger"
        onConfirm={() => {
          clearReports()
          setReports([])
          setClearOpen(false)
        }}
        onCancel={() => setClearOpen(false)}
      />
    </div>
  )
}
