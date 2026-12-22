// 保留策略面板（旧 web/backups.js 的「保留策略」）：
// 预览（dry_run，不删任何文件）→ 确认后清理；只删本插件创建、且不是最新一份的旧备份。
// 契约：backup.retention { preset?, keep, dry_run } → RetentionData
//   { kept, deleted[], freed_bytes, dry_run, protected[], preset?, schedule? }
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { invokeBackup, RETENTION_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import { Note } from './shared'
import { KEEP_MAX, KEEP_MIN, errorText } from './helpers'
import { formatBytes } from '../../utils/format'
import type { RetentionData } from './types'

export interface RetentionPanelProps {
  data: BackupData
}

/** 保留策略：预设 + 份数 + 预览 / 清理 + 结果清单。 */
export default function RetentionPanel(props: RetentionPanelProps) {
  let disposed = false
  const abort = new AbortController()

  const [preview, setPreview] = createSignal<{ keep: number; data: RetentionData } | null>(null)
  const [result, setResult] = createSignal<RetentionData | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal<{ text: string; tone: 'info' | 'ok' | 'fail' }>({
    text: '',
    tone: 'info',
  })

  function setNote(text: string, tone: 'info' | 'ok' | 'fail' = 'info'): void {
    setMessage({ text, tone })
  }

  const keep = () => props.data.retentionKeep()
  const setKeep = (value: string) => props.data.setRetentionKeep(value)
  /** 份数被改动后旧预览失效：不自动重发请求，只禁用清理并提示重新预览。 */
  const previewStale = () => {
    const current = preview()
    return !!current && current.keep !== Number.parseInt(keep(), 10)
  }

  function clearOutcome(): void {
    setPreview(null)
    setResult(null)
  }

  async function runPreview(): Promise<void> {
    if (busy()) return
    const keepValue = Number.parseInt(keep(), 10)
    if (Number.isNaN(keepValue) || keepValue < KEEP_MIN || keepValue > KEEP_MAX) {
      setNote(`保留份数必须是 ${KEEP_MIN}–${KEEP_MAX} 的整数。`, 'fail')
      return
    }
    setBusy(true)
    clearOutcome()
    setNote('正在预演清理（不会删任何文件）…')
    try {
      const data = await invokeBackup<RetentionData>(
        'retention',
        { keep: keepValue, dry_run: true },
        { timeoutMs: RETENTION_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      setPreview({ keep: keepValue, data })
      setResult(data)
      setNote(
        data.deleted.length
          ? `确认后将真正删除上面 ${data.deleted.length} 份旧备份。`
          : '没有需要清理的旧备份（最新一份与外来备份受保护）。',
        data.deleted.length ? 'info' : 'ok',
      )
    } catch (err) {
      if (disposed) return
      setNote(`预演失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function runCleanup(): Promise<void> {
    if (busy()) return
    const current = preview()
    if (!current) {
      setNote('请先点「预览」确认将删除的清单。', 'fail')
      return
    }
    const keepValue = Number.parseInt(keep(), 10)
    if (keepValue !== current.keep) {
      setNote('保留份数已改动，请重新预览。', 'fail')
      return
    }
    setBusy(true)
    setNote('正在清理…')
    try {
      const data = await invokeBackup<RetentionData>(
        'retention',
        { keep: keepValue },
        { timeoutMs: RETENTION_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      setPreview(null)
      setResult(data)
      setNote(`清理完成：保留 ${data.kept} 份，释放 ${formatBytes(data.freed_bytes)}。`, 'ok')
      void props.data.loadList(true)
      void props.data.loadStats()
    } catch (err) {
      if (disposed) return
      setNote(`清理失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      abort.abort()
    }
  })

  const outcome = () => result()

  return (
    <section class="panel bkv-panel" aria-labelledby="bkv-retention-title">
      <header class="panel-head">
        <h2 class="panel-title" id="bkv-retention-title">
          保留策略
        </h2>
        <div class="panel-meta">只删本插件创建、且不是最新一份的旧备份</div>
      </header>

      <div class="bkv-form">
        <p class="field-hint">
          常用方案在「定时备份」里点一下即可同时填好频率与份数；这里只负责预览和清理。
        </p>

        <div class="bkv-grid">
          <Field label="保留份数（1–100）" help="按创建时间倒序只留最近 N 份。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="number"
                min={KEEP_MIN}
                max={KEEP_MAX}
                value={keep()}
                onInput={(event) => {
                  setKeep(event.currentTarget.value)
                  clearOutcome()
                }}
              />
            )}
          </Field>
          <div class="bkv-retention-ops">
            <button type="button" class="btn" disabled={busy()} onClick={() => void runPreview()}>
              预览（不删除）
            </button>
            <button
              type="button"
              class="btn bkv-danger"
              disabled={
                busy() || !preview() || previewStale() || (preview()?.data.deleted.length ?? 0) === 0
              }
              onClick={() => void runCleanup()}
            >
              立即清理
            </button>
          </div>
        </div>

        <p class="field-hint">
          最新一份永不删除；手工放入的外部包（无插件 sidecar）一律跳过。清理前务必先预览。
        </p>

        <Show when={previewStale()}>
          <Note tone="info">保留份数已改动：请重新点「预览」确认将删除的清单，再执行清理。</Note>
        </Show>

        <Show when={message().text}>
          <Note tone={message().tone}>{message().text}</Note>
        </Show>

        <Show when={outcome()}>
          {(data) => (
            <div class="bkv-ret-result">
              <p class={['bkv-ret-head', { 'is-ok': !data().dry_run }]}>
                {(data().dry_run ? '预览：将删除 ' : '已删除 ') + data().deleted.length + ' 份，'}
                {(data().dry_run ? '预计释放 ' : '释放 ') + formatBytes(data().freed_bytes) + '，保留 ' + data().kept + ' 份'}
              </p>
              <Show when={data().deleted.length > 0}>
                <ul class="bkv-ret-list">
                  <For each={data().deleted}>
                    {(item) => (
                      <li>
                        {item.id} · {formatTaskTime(item.created_at)} · {formatBytes(item.size_bytes)}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
              <Show when={data().protected.length > 0}>
                <p class="bkv-muted">
                  跳过 {data().protected.length} 份非本插件创建的备份（不会删除）：
                  {data().protected.map((item) => item.id).join('、')}
                </p>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </section>
  )
}

/** RFC3339 → 本地时间；空值 / 非法值原样或「—」。 */
function formatTaskTime(value?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', { hour12: false })
}
