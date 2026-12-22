// 内核自升级分区：状态 / 校验并升级 / 任务进度 / 回滚。
// 契约来源：internal/core/httpapi/selfupdate.go
//   GET  /api/v1/system/upgrade             → SelfUpdateStatus
//   POST /api/v1/system/upgrade             → 202 SelfUpdateJob（source_path + sha256 + confirm）
//   GET  /api/v1/system/upgrade/jobs/{id}   → SelfUpdateJob（进程重启后 404，以 marker 为准）
//   POST /api/v1/system/upgrade/rollback    → 202 SelfUpdateJob（confirm）
// 服务端零 ticker（G-19），进度由本视图按需轮询（≤15 次、1s 间隔），卸载即清定时器。
import { Show, createSignal, onSettled } from 'solid-js'
import { ErrorState, Loading, Modal } from '../../components'
import { toApiError } from '../../api/client'
import {
  fetchUpgradeJob,
  fetchUpgradeStatus,
  isSha256,
  normalizeSha256,
  shortSha,
  startRollback,
  startUpgrade,
  type UpgradeJob,
  type UpgradeStatus,
} from './api'
import { UpgradeIcon } from './icons'
import { InlineStatus, Mono, SettingsRow, SettingsSection } from './shared'
import type { SettingsTone } from './shared'

interface ProgressState {
  tone: SettingsTone
  text: string
  code?: string
  detail?: string
}

type ConfirmKind = 'upgrade' | 'rollback'

const POLL_MAX = 15
const RESTART_MAX = 10

/** 升级标记状态 → 人话；未知值原样显示，不猜。 */
function markerLabel(state: string | undefined): string {
  if (state === 'pending') return '待确认（重启后核对）'
  if (state === 'success') return '已生效'
  if (state === 'rollback-pending') return '回滚待确认'
  return state || '未知'
}

export default function UpgradeSection() {
  const [status, setStatus] = createSignal<UpgradeStatus | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [statusError, setStatusError] = createSignal('')
  const [sourcePath, setSourcePath] = createSignal('')
  const [sha, setSha] = createSignal('')
  const [formError, setFormError] = createSignal('')
  const [progress, setProgress] = createSignal<ProgressState | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [confirmKind, setConfirmKind] = createSignal<ConfirmKind | null>(null)

  let disposed = false
  let timer: number | undefined
  let controller: AbortController | undefined

  const clearTimer = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer)
      timer = undefined
    }
  }
  const schedule = (fn: () => void, ms: number) => {
    clearTimer()
    timer = window.setTimeout(() => {
      timer = undefined
      fn()
    }, ms)
  }

  async function loadStatus() {
    if (disposed) return
    // 已有内容时静默刷新，避免进度/错误信息被整块 Loading 遮掉。
    if (!status()) setLoading(true)
    setStatusError('')
    controller?.abort()
    const current = new AbortController()
    controller = current
    try {
      const body = await fetchUpgradeStatus(current.signal)
      if (!disposed) setStatus(body)
    } catch (err) {
      if (disposed || current.signal.aborted) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setStatus(null)
      setStatusError(
        apiError.status === 501
          ? '当前内核没有启用自升级接口：请在服务器终端升级，或确认运行的是完整版本。'
          : apiError.message || '升级状态读取失败，请稍后重试。',
      )
    } finally {
      if (!disposed && controller === current) setLoading(false)
    }
  }

  onSettled(() => {
    void loadStatus()
    return () => {
      disposed = true
      clearTimer()
      controller?.abort()
    }
  })

  function requestUpgrade() {
    const path = sourcePath().trim()
    if (!path) {
      setFormError('请先填写新二进制在本机的绝对路径。')
      return
    }
    if (!path.startsWith('/')) {
      setFormError('请填绝对路径（以 / 开头），例：/var/lib/kore/incoming/kored')
      return
    }
    if (!isSha256(sha())) {
      setFormError('sha256 需要 64 位十六进制（可带 sha256: 前缀），可以先在服务器上执行 sha256sum 取得。')
      return
    }
    setFormError('')
    setConfirmKind('upgrade')
  }

  function handleJobStarted(job: UpgradeJob) {
    if (!job?.id) {
      setProgress({ tone: 'err', text: '服务端没有返回任务编号，请刷新状态后重试。' })
      setBusy(false)
      return
    }
    setProgress({ tone: 'info', text: job.message || '任务已受理，正在处理…' })
    void pollJob(job.id, 0)
  }

  function showRequestError(err: unknown, fallback: string) {
    const apiError = toApiError(err)
    setProgress({ tone: 'err', text: apiError.message || fallback, code: apiError.code })
    setBusy(false)
    void loadStatus()
  }

  async function doUpgrade() {
    setConfirmKind(null)
    setBusy(true)
    setProgress({ tone: 'info', text: '已提交：正在校验 sha256 并原子替换…' })
    try {
      const job = await startUpgrade(sourcePath().trim(), normalizeSha256(sha()))
      handleJobStarted(job)
    } catch (err) {
      showRequestError(err, '升级发起失败，请稍后重试。')
    }
  }

  async function doRollback() {
    setConfirmKind(null)
    setBusy(true)
    setProgress({ tone: 'info', text: '已提交回滚：正在校验上一版本并替换…' })
    try {
      const job = await startRollback()
      handleJobStarted(job)
    } catch (err) {
      showRequestError(err, '回滚发起失败，请稍后重试。')
    }
  }

  async function pollJob(id: string, attempt: number) {
    if (disposed) return
    if (attempt > POLL_MAX) {
      setProgress({
        tone: 'warn',
        text: '任务仍在执行或内核已重启；请稍后点「刷新」查看结果。',
      })
      setBusy(false)
      return
    }
    try {
      const job = await fetchUpgradeJob(id)
      if (disposed) return
      if (job.state === 'success') {
        setProgress({ tone: 'ok', text: job.message || '升级完成，新版本已生效。' })
        setBusy(false)
        void loadStatus()
        return
      }
      if (job.state === 'failed') {
        setProgress({
          tone: 'err',
          text: job.message || '升级失败',
          code: job.error_code,
          detail: job.output,
        })
        setBusy(false)
        void loadStatus()
        return
      }
      setProgress({ tone: 'info', text: `${job.message || '处理中'}…` })
      schedule(() => void pollJob(id, attempt + 1), 1000)
    } catch (err) {
      if (disposed) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      // 内核重启会清空内存任务表并短暂断连：401/404 都按「正在重启」处理。
      if (
        apiError.status === 401 ||
        apiError.status === 404 ||
        apiError.code === 'E_NETWORK' ||
        apiError.code === 'E_TIMEOUT'
      ) {
        setProgress({ tone: 'warn', text: '内核正在重启，等待新版本生效…' })
        schedule(() => void waitForRestart(0), 2000)
        return
      }
      setProgress({ tone: 'err', text: apiError.message, code: apiError.code })
      setBusy(false)
    }
  }

  async function waitForRestart(attempt: number) {
    if (disposed) return
    try {
      const body = await fetchUpgradeStatus()
      if (disposed) return
      setStatus(body)
      setStatusError('')
      setLoading(false)
      setProgress({
        tone: body.marker?.state === 'success' ? 'ok' : 'info',
        text:
          body.marker?.state === 'success'
            ? '新版本已生效（标记 success）。'
            : '内核已重新响应；如标记仍为 pending，请稍后刷新。',
      })
      setBusy(false)
    } catch {
      if (attempt < RESTART_MAX) {
        schedule(() => void waitForRestart(attempt + 1), 2000)
      } else {
        setProgress({ tone: 'warn', text: '内核仍未响应；请稍后手动刷新本页。' })
        setBusy(false)
      }
    }
  }

  const canUpgrade = () => status()?.can_upgrade === true && !busy()
  const canRollback = () => status()?.can_rollback === true && !busy()

  return (
    <SettingsSection
      id="settings-upgrade"
      title="内核升级"
      subtitle="用本机的新二进制替换当前内核并重启一次；先校验 sha256，失败不动现网。"
      icon={<UpgradeIcon />}
      actions={
        <button type="button" class="btn btn-ghost" disabled={loading() || busy()} onClick={() => void loadStatus()}>
          刷新
        </button>
      }
    >
      <Show when={!loading()} fallback={<Loading label="正在读取升级状态" />}>
        <Show
          when={!statusError()}
          fallback={
            <ErrorState
              compact
              title="升级状态读取失败"
              message={statusError()}
              hint="请确认 kore 服务正在运行并且当前账号有管理员权限，然后重试。"
              onRetry={() => void loadStatus()}
            />
          }
        >
          <Show when={status()}>
            {(current) => (
              <div class="settings-rows">
                <SettingsRow
                  label="当前二进制"
                  help="升级会原子替换这个文件，并把旧版本保留为 .prev 以便回滚。"
                  value={
                    <span class="settings-path-list">
                      <Mono>{current().current.path || '—'}</Mono>
                      <span>sha256 <Mono>{shortSha(current().current.sha256)}</Mono></span>
                    </span>
                  }
                />
                <SettingsRow
                  label="可回滚目标"
                  help="只有升级或回滚过的内核才有上一版本；首次升级前按钮不可用。"
                  value={
                    current().previous
                      ? <span class="settings-path-list">
                          <Mono>{current().previous?.path}</Mono>
                          <span>sha256 <Mono>{shortSha(current().previous?.sha256)}</Mono></span>
                        </span>
                      : '暂无上一版本'
                  }
                />
                <SettingsRow
                  label="最近一次升级"
                  help="重启后任务进度会从内存里消失，这个持久标记才是最终结果。"
                  value={
                    current().marker
                      ? <Mono>
                          {markerLabel(current().marker?.state)} · {current().marker?.version || '—'} · {current().marker?.updated_at || '—'}
                          {current().marker?.verified_at ? ` · 已确认 ${current().marker?.verified_at}` : ''}
                        </Mono>
                      : '本机尚未执行过内核升级'
                  }
                />
                <Show when={current().reason}>
                  <InlineStatus tone={current().can_upgrade ? 'info' : 'warn'}>{current().reason}</InlineStatus>
                </Show>

                <div class="settings-form">
                  <label class="field" for="settings-upgrade-path">
                    <span class="field-label">新二进制本机路径（绝对路径；不接受 URL）</span>
                    <input
                      id="settings-upgrade-path"
                      class="field-input"
                      type="text"
                      autocomplete="off"
                      placeholder="/var/lib/kore/incoming/kored"
                      value={sourcePath()}
                      disabled={busy()}
                      onInput={(event) => setSourcePath(event.currentTarget.value)}
                    />
                  </label>
                  <label class="field" for="settings-upgrade-sha">
                    <span class="field-label">期望 sha256（64 位十六进制）</span>
                    <input
                      id="settings-upgrade-sha"
                      class="field-input"
                      type="text"
                      autocomplete="off"
                      spellcheck={false}
                      placeholder="例如 3f7a…（共 64 位）"
                      value={sha()}
                      disabled={busy()}
                      onInput={(event) => setSha(event.currentTarget.value)}
                    />
                    <span class="field-help">
                      与服务端实际摘要不符时会直接失败，目标文件一个字节都不会改。
                    </span>
                  </label>
                  <Show when={formError()}>
                    <InlineStatus tone="err">{formError()}</InlineStatus>
                  </Show>
                  <div class="settings-row-actions">
                    <button type="button" class="btn btn-primary" disabled={!canUpgrade()} onClick={requestUpgrade}>
                      校验并升级
                    </button>
                    <button type="button" class="btn kore-btn-danger" disabled={!canRollback()} onClick={() => setConfirmKind('rollback')}>
                      回滚到上一版本
                    </button>
                  </div>
                </div>

                <Show when={progress()}>
                  {(state) => (
                    <div class="settings-progress">
                      <InlineStatus tone={state().tone}>{state().text}</InlineStatus>
                      <Show when={state().code || state().detail}>
                        <details class="settings-error-detail">
                          <summary>错误详情</summary>
                          <Show when={state().code}>
                            <div class="settings-mono">{state().code}</div>
                          </Show>
                          <Show when={state().detail}>
                            <pre class="settings-output">{state().detail}</pre>
                          </Show>
                        </details>
                      </Show>
                    </div>
                  )}
                </Show>
              </div>
            )}
          </Show>
        </Show>
      </Show>

      <PhraseConfirm
        open={confirmKind() !== null}
        kind={confirmKind()}
        busy={busy()}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => {
          if (confirmKind() === 'upgrade') void doUpgrade()
          else if (confirmKind() === 'rollback') void doRollback()
        }}
      />
    </SettingsSection>
  )
}

interface PhraseConfirmProps {
  open: boolean
  kind: ConfirmKind | null
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** 高危操作确认：先列后果，再要求输入指定文字（与旧设置页同口径）。 */
function PhraseConfirm(props: PhraseConfirmProps) {
  const [typed, setTyped] = createSignal('')
  const phrase = () => (props.kind === 'rollback' ? '回滚' : '升级')
  const matched = () => typed().trim() === phrase()
  const title = () => (props.kind === 'rollback' ? '确认回滚到上一版本' : '确认升级内核')

  const cancel = () => {
    setTyped('')
    props.onCancel()
  }
  const confirm = () => {
    if (!matched() || props.busy) return
    setTyped('')
    props.onConfirm()
  }

  return (
    <Modal
      open={props.open}
      title={title()}
      size="md"
      class="settings-modal"
      closeOnMask={!props.busy}
      closeOnEsc={!props.busy}
      onClose={cancel}
      footer={
        <>
          <button type="button" class="btn" disabled={props.busy} onClick={cancel}>
            取消
          </button>
          <button type="button" class="btn kore-btn-danger" disabled={!matched() || props.busy} onClick={confirm}>
            {props.busy ? '处理中…' : props.kind === 'rollback' ? '确认回滚' : '确认升级'}
          </button>
        </>
      }
    >
      <div class="settings-dialog">
        <p class="kore-modal-text">
          {props.kind === 'rollback'
            ? '将用上一版本二进制替换当前内核，并重启一次。'
            : '将用你指定的新二进制替换当前内核，并重启一次。'}
        </p>
        <ul class="settings-consequences">
          <li>内核会重启，面板短暂断开（通常几秒），期间不要重复点击</li>
          <Show when={props.kind === 'upgrade'}>
            <li>sha256 与文件不符时直接失败，目标文件零改动</li>
            <li>升级完成后可点「回滚到上一版本」退回</li>
          </Show>
          <Show when={props.kind === 'rollback'}>
            <li>回滚后本次升级带来的修复与新功能不再生效</li>
            <li>没有上一版本时按钮不可用，不会发生任何替换</li>
          </Show>
          <li>升级会中断正在跑的长任务，建议先等它结束</li>
        </ul>
        <label class="field" for="settings-danger-phrase">
          <span class="field-label">为防误点，请输入「{phrase()}」确认：</span>
          <input
            id="settings-danger-phrase"
            class="field-input"
            type="text"
            autocomplete="off"
            spellcheck={false}
            placeholder={phrase()}
            data-autofocus
            value={typed()}
            onInput={(event) => setTyped(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                confirm()
              }
            }}
          />
        </label>
        <Show when={typed() && !matched()}>
          <InlineStatus tone="warn">还需要输入「{phrase()}」才能继续。</InlineStatus>
        </Show>
      </div>
    </Modal>
  )
}
