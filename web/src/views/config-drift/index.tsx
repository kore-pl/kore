// 此 key 对应旧模块 web/config-drift.js。
// 配置漂移检测：把「当前配置」与选中的基线快照主动对比，列出改动的插件项，
// 并从操作审计关联「谁在何时改了什么」；可接受当前配置为新基线，或回滚到基线（二次确认）。
// 与 snapshot 视图不同层：snapshot 是两个快照手动对比；本页是「当前态 vs 基线 + 审计溯源 + 接受/回滚」闭环。
// 零轮询：只在用户点「检测漂移」、接受基线或回滚后请求；卸载即中止在途请求。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading, useToast } from '../../components'
import { toApiError, type ApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import {
  AUDIT_LIMIT,
  createSnapshot,
  diffSnapshot,
  listAudit,
  listSnapshots,
  rollbackSnapshot,
  type AuditRecord,
  type DriftDiffItem,
  type DriftRollFail,
  type DriftSnapshot,
} from './api'
import { baselineSince, describeError, isUnknownMatch, kindLabel, matchAudit, showValue } from './audit'
import './drift.css'

/** 基线选择是前端偏好，存在浏览器里；不碰任何运行态文件（G-29 / G-31）。 */
const BASELINE_STORAGE_KEY = 'kore.drift.baseline'
const BASELINE_NAME = '漂移基线'

function stamp(date: Date): string {
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function readSavedBaseline(): string {
  try {
    return window.localStorage.getItem(BASELINE_STORAGE_KEY) ?? ''
  } catch {
    return '' // 隐私模式 / 禁用存储：退回默认最新快照
  }
}

function saveBaseline(id: string): void {
  try {
    window.localStorage.setItem(BASELINE_STORAGE_KEY, id)
  } catch {
    // 存不进去也要让本次选择生效，只是刷新后不保留
  }
}

export default function ConfigDriftView() {
  const toast = useToast()

  const [snapshots, setSnapshots] = createSignal<DriftSnapshot[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)
  const [baselineId, setBaselineId] = createSignal('')

  const [detecting, setDetecting] = createSignal(false)
  const [detected, setDetected] = createSignal(false)
  const [detectError, setDetectError] = createSignal('')
  const [changes, setChanges] = createSignal<DriftDiffItem[]>([])
  const [audit, setAudit] = createSignal<AuditRecord[]>([])
  const [auditError, setAuditError] = createSignal('')
  const [lastChecked, setLastChecked] = createSignal('')

  const [busy, setBusy] = createSignal(false)
  const [resultMsg, setResultMsg] = createSignal('')
  const [rollFailures, setRollFailures] = createSignal<DriftRollFail[]>([])

  const [confirm, setConfirm] = createSignal<DriftSnapshot | null>(null)
  const [rollbackBusy, setRollbackBusy] = createSignal(false)
  const [rollbackError, setRollbackError] = createSignal('')

  let disposed = false
  let loadSeq = 0
  let detectSeq = 0
  let listController: AbortController | undefined
  let diffController: AbortController | undefined

  const baseline = createMemo(() => snapshots().find((snap) => snap.id === baselineId()) ?? null)
  const driftCount = createMemo(() => changes().length)

  // ---------- 快照列表 ----------
  async function loadSnapshots() {
    const mySeq = ++loadSeq
    listController?.abort()
    const controller = new AbortController()
    listController = controller
    setLoading(true)
    setLoadError(null)
    try {
      const body = await listSnapshots(controller.signal)
      if (disposed || mySeq !== loadSeq) return
      const list = Array.isArray(body.snapshots) ? body.snapshots : []
      setSnapshots(list)
      if (!list.length) {
        resetDetection()
        setBaselineId('')
        return
      }
      // 基线默认策略：localStorage 里仍在列表里 → 用它；否则保留当前有效选择；再否则取最新。
      const saved = readSavedBaseline()
      const savedExists = list.some((snap) => snap.id === saved)
      const current = baselineId()
      const keepCurrent = !!current && list.some((snap) => snap.id === current)
      const next = keepCurrent ? current : savedExists ? saved : list[0].id
      // 基线变了：旧的检测结果与在途请求都作废，避免「检测中」永远停住。
      if (next !== current) resetDetection()
      setBaselineId(next)
    } catch (err) {
      if (disposed || mySeq !== loadSeq) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      resetDetection()
      setSnapshots([])
      setBaselineId('')
      setLoadError(apiError)
    } finally {
      if (!disposed && mySeq === loadSeq) setLoading(false)
    }
  }

  /** 作废在途检测与上一轮结果（切基线 / 列表变化 / 接受新基线时调用）。 */
  function resetDetection() {
    detectSeq += 1
    diffController?.abort()
    setDetecting(false)
    setDetected(false)
    setDetectError('')
    setChanges([])
    setAudit([])
    setAuditError('')
    setResultMsg('')
    setRollFailures([])
  }

  function chooseBaseline(id: string) {
    if (id === baselineId()) return
    resetDetection()
    setBaselineId(id)
    saveBaseline(id)
  }

  // ---------- 检测漂移 ----------
  async function detect(options: { keepOutcome?: boolean } = {}) {
    const id = baselineId()
    if (!id || detecting()) return
    const mySeq = ++detectSeq
    diffController?.abort()
    const controller = new AbortController()
    diffController = controller
    setDetecting(true)
    setDetected(false)
    setDetectError('')
    setChanges([])
    setAudit([])
    setAuditError('')
    if (!options.keepOutcome) {
      setResultMsg('')
      setRollFailures([])
    }

    const [diff, auditResult] = await Promise.allSettled([
      diffSnapshot(id, controller.signal),
      listAudit(baselineSince(baseline()?.created_at), AUDIT_LIMIT, controller.signal),
    ])
    if (disposed || mySeq !== detectSeq || baselineId() !== id) return
    if (diff.status === 'rejected') {
      const apiError = toApiError(diff.reason)
      if (apiError.code !== 'E_ABORTED') setDetectError(describeError(diff.reason))
      setDetecting(false)
      return
    }
    setChanges(Array.isArray(diff.value.changes) ? diff.value.changes : [])
    if (auditResult.status === 'fulfilled') {
      setAudit(Array.isArray(auditResult.value.records) ? auditResult.value.records : [])
    } else {
      const apiError = toApiError(auditResult.reason)
      if (apiError.code !== 'E_ABORTED') {
        setAuditError(`审计记录暂不可用（${apiError.message}），下方溯源均标「未知」`)
      }
    }
    setDetected(true)
    setLastChecked(new Date().toISOString())
    setDetecting(false)
  }

  // ---------- 接受为新基线 ----------
  async function acceptBaseline() {
    if (busy() || detecting()) return
    setBusy(true)
    try {
      const snap = await createSnapshot(`${BASELINE_NAME} · ${stamp(new Date())}`)
      if (disposed) return
      if (!snap?.id) {
        toast.warning('新基线已创建，但没有拿到 id，请刷新后重新选择')
        return
      }
      saveBaseline(snap.id)
      // 先补选项再改 value：select 的 value 在选项不存在时会被浏览器重置成第一项。
      setSnapshots((list) => [snap, ...list.filter((item) => item.id !== snap.id)])
      setBaselineId(snap.id)
      resetDetection()
      setResultMsg('已接受当前配置为新基线，后续检测以它为参照')
      toast.success('已接受当前配置为新基线')
    } catch (err) {
      if (disposed) return
      toast.error(`接受失败：${describeError(err)}`)
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  // ---------- 回滚到基线：二次确认 ----------
  function askRollback() {
    const snap = baseline()
    if (!snap || busy() || detecting() || !detected()) return
    setRollbackError('')
    setConfirm(snap)
  }

  async function doRollback() {
    const snap = confirm()
    if (!snap || rollbackBusy()) return
    setRollbackBusy(true)
    setRollbackError('')
    try {
      const body = await rollbackSnapshot(snap.id)
      if (disposed) return
      const applied = Array.isArray(body.applied) ? body.applied.length : 0
      const failed = Array.isArray(body.failed) ? body.failed : []
      setRollFailures(failed)
      setResultMsg(`回滚完成：改动 ${applied} 项${failed.length ? `，跳过 / 失败 ${failed.length} 项` : ''}`)
      setConfirm(null)
      if (failed.length) toast.warning('回滚完成，但有项目未完成，见下方清单')
      else toast.success('回滚完成')
      // 保留回滚结果（detect 默认会清空），差异列表仍按新状态重算。
      await detect({ keepOutcome: true })
    } catch (err) {
      if (disposed) return
      setRollbackError(describeError(err))
    } finally {
      if (!disposed) setRollbackBusy(false)
    }
  }

  onSettled(() => {
    void loadSnapshots()
    return () => {
      disposed = true
      loadSeq += 1
      detectSeq += 1
      listController?.abort()
      diffController?.abort()
    }
  })

  return (
    <div class="drift-view">
      <header class="drift-hero">
        <div class="drift-hero-copy">
          <p class="drift-eyebrow">配置治理 · 漂移</p>
          <h1 class="drift-title">配置漂移</h1>
          <p class="drift-lede">
            选一个快照当基线，一键对比「现在的配置」改了哪些地方：插件新增 / 移除、版本与启停变化。每条变化尽量关联到操作审计，告诉你谁在什么时候动的；确认是预期的就接受为新基线，改坏了就回滚。
          </p>
        </div>
        <dl class="drift-pulse" aria-label="漂移概览">
          <div class="drift-pulse-item">
            <dt>快照</dt>
            <dd>{snapshots().length}</dd>
          </div>
          <div class="drift-pulse-item">
            <dt>当前基线</dt>
            <dd title={baseline()?.name || undefined}>{baseline()?.name || '未选择'}</dd>
          </div>
          <div class="drift-pulse-item">
            <dt>漂移项</dt>
            <dd>{detected() ? driftCount() : '—'}</dd>
          </div>
        </dl>
      </header>

      <aside class="drift-note" aria-label="说明">
        <p class="drift-note-title">它能做什么、不能做什么</p>
        <p class="drift-note-text">
          回滚只恢复插件的启停态：不动网站文件、数据库和插件包版本，也不会自动卸载基线里没有的插件。审计查不到来源时会明确标「未知」，不猜。基线选择只存在浏览器里，不写任何运行态文件。
        </p>
      </aside>

      <section class="panel drift-card" aria-labelledby="drift-baseline-title">
        <div class="panel-head">
          <span class="panel-title" id="drift-baseline-title">
            选择基线并检测
          </span>
          <button type="button" class="btn btn-ghost" disabled={loading()} onClick={() => void loadSnapshots()}>
            {loading() ? '刷新中…' : '刷新快照'}
          </button>
        </div>
        <div class="drift-card-body">
          <div class="drift-bar">
            <label class="drift-bar-label" for="drift-baseline">
              基线快照
            </label>
            <select
              id="drift-baseline"
              class="field-input drift-select"
              disabled={loading() || !!loadError() || detecting() || snapshots().length === 0}
              value={baselineId()}
              onChange={(event) => chooseBaseline(event.currentTarget.value)}
            >
              <Show when={snapshots().length > 0} fallback={<option value="">（暂无快照）</option>}>
                <For each={snapshots()}>
                  {(snap) => (
                    <option value={snap.id}>
                      {(snap.name || '未命名快照') + ' · ' + formatTime(snap.created_at) + ' · ' + snap.id}
                    </option>
                  )}
                </For>
              </Show>
            </select>
            <button
              type="button"
              class="btn btn-primary drift-btn"
              disabled={!baselineId() || detecting()}
              aria-busy={detecting() ? 'true' : undefined}
              onClick={() => void detect()}
            >
              {detecting() ? '检测中…' : '检测漂移'}
            </button>
            <button type="button" class="btn drift-btn" disabled={busy() || detecting()} onClick={() => void acceptBaseline()}>
              接受为新基线
            </button>
            <button
              type="button"
              class="btn drift-btn kore-btn-danger"
              disabled={busy() || detecting() || !detected() || !baseline()}
              onClick={askRollback}
            >
              回滚到基线
            </button>
          </div>
          <Show when={busy()}>
            <p class="drift-inline" role="status">
              正在采集当前配置并创建快照…
            </p>
          </Show>
          <Show when={detected() ? lastChecked() : ''}>
            <p class="drift-inline is-muted">最近检测：{formatTime(lastChecked())}</p>
          </Show>
        </div>
      </section>

      <Show when={loading() && !loadError()}>
        <Loading label="正在读取快照列表" />
      </Show>

      <Show when={loadError()}>
        {(error) => (
          <ErrorState
            title="快照列表读取失败"
            message={error().message}
            hint="请确认服务正在运行、当前账号有查看配置的权限，然后重试。"
            code={error().code}
            onRetry={() => void loadSnapshots()}
          />
        )}
      </Show>

      <Show when={!loading() && !loadError() && snapshots().length === 0}>
        <EmptyState
          title="还没有配置快照"
          description="先到「配置快照」给当前配置建一个基线，再回来检测改了哪些地方。"
          actionText="去建基线快照"
          href="#/settings/governance?section=snapshot"
        />
      </Show>

      <Show when={!loadError() && snapshots().length > 0}>
        <section class="panel drift-card" aria-labelledby="drift-result-title">
          <div class="panel-head">
            <span class="panel-title" id="drift-result-title">
              检测结果
            </span>
            <span class="panel-meta">
              <Show when={baseline()} fallback="未选择基线">
                {(snap) => `基线：${snap().name || '未命名快照'}`}
              </Show>
            </span>
          </div>
          <div class="drift-card-body">
            <Show when={auditError()}>
              <p class="drift-audit-note" role="status">
                {auditError()}
              </p>
            </Show>

            <Show when={!detecting()} fallback={<Loading inline label="正在对比当前配置与基线，并关联操作审计" />}>
              <Show when={!detectError()} fallback={<ErrorState compact title="检测失败" message={detectError()} hint="请确认基线快照仍存在、服务正常，然后重试。" onRetry={() => void detect()} />}>
                <Show when={resultMsg()}>
                  <p class={['drift-inline', rollFailures().length > 0 ? 'is-warn' : 'is-ok']} role="status">
                    {resultMsg()}
                  </p>
                </Show>

                <Show when={rollFailures().length > 0}>
                  <ul class="drift-fail-list" aria-label="回滚未完成的项目">
                    <For each={rollFailures()}>
                      {(fail) => (
                        <li class="drift-fail">
                          <code>{fail.plugin_id || '未知插件'}</code>
                          <span class="drift-fail-action">{fail.action || '未知动作'}</span>
                          <span class="drift-muted">{fail.error || '未知原因'}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>

                <Show when={detected()} fallback={<p class="drift-inline is-muted">选好基线后，点「检测漂移」对比当前配置与基线。</p>}>

                  <Show
                    when={driftCount() > 0}
                    fallback={
                      <p class="drift-banner is-ok">
                        <span class="drift-banner-dot" aria-hidden="true" />
                        配置与基线一致，未发现漂移
                      </p>
                    }
                  >
                    <p class="drift-banner is-warn">
                      <span class="drift-banner-dot" aria-hidden="true" />
                      发现 {driftCount()} 项配置漂移
                    </p>
                    <ul class="drift-change-list" aria-label="配置漂移清单">
                      <For each={changes()}>
                        {(change) => {
                          // 用 memo 保持响应式：审计记录晚于差异到达时，溯源也要跟着更新。
                          const match = createMemo(() => matchAudit(change, audit()))
                          return (
                            <li class="drift-change">
                              <span class={['drift-change-kind', `is-${change.kind}`]}>{kindLabel(change.kind)}</span>
                              <code class="drift-change-target">{change.plugin_id || '未知配置项'}</code>
                              <span class="drift-change-values">
                                <span class="drift-change-k">基线</span>
                                <span>{showValue(change, 'from')}</span>
                                <span class="drift-arrow" aria-hidden="true">
                                  →
                                </span>
                                <span class="drift-change-k">现在</span>
                                <span>{showValue(change, 'to')}</span>
                              </span>
                              <span class="drift-trace">
                                <Show
                                  when={!isUnknownMatch(match())}
                                  fallback={
                                    <span class="drift-trace-unknown">
                                      操作者未知 · 时间未知 · 动作未知（审计无匹配记录）
                                    </span>
                                  }
                                >
                                  <span class="drift-trace-who">{match().who}</span>
                                  <span> · {match().when} · {match().action}</span>
                                </Show>
                              </span>
                            </li>
                          )
                        }}
                      </For>
                    </ul>
                  </Show>
                </Show>
              </Show>
            </Show>
          </div>
        </section>
      </Show>

      <ConfirmDialog
        open={!!confirm()}
        title="确认回滚到基线？"
        tone="danger"
        confirmText="确认回滚"
        busy={rollbackBusy()}
        onCancel={() => {
          if (!rollbackBusy()) setConfirm(null)
        }}
        onConfirm={() => void doRollback()}
        message={
          <Show when={confirm()}>
            {(snap) => (
              <div class="drift-confirm">
                <p>
                  目标基线：「{snap().name || '未命名快照'}」（{formatTime(snap().created_at)}）
                </p>
                <p>会改动什么：把基线里记录的插件启停态恢复到系统（启用未启用的 / 停用已启用的）。</p>
                <p>不会改动：网站文件、数据库、插件包版本；基线里没有的插件不会被自动卸载。</p>
                <p>操作不可自动撤销，请先看清上方的漂移列表。</p>
                <Show when={rollbackError()}>
                  {(error) => (
                    <p class="drift-confirm-error" role="alert">
                      {error()}
                    </p>
                  )}
                </Show>
              </div>
            )}
          </Show>
        }
      />
    </div>
  )
}
