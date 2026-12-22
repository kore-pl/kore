// 此 key 对应旧模块 web/migrate.js。
// 配置迁移：导出当前配置为带 sha256 的版本化 JSON；导入先校验预览、再二次确认应用。
// 与「配置快照」区分：快照是本机版本回溯，本页是跨机文件流转（换机迁移 / 环境复制 / 归档）。
// 请求全部走共享 api 封装（./api.ts → ../../api/client.ts），不直接 fetch。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading, useToast } from '../../components'
import { toApiError } from '../../api/client'
import { formatBytes, formatTime } from '../../utils/format'
import {
  MIGRATE_MAX_BYTES,
  MIGRATE_SCHEMA_VERSION,
  applyManifest,
  exportManifest,
  parseManifestFile,
  previewManifest,
  type MigrateApplyResult,
  type MigrateManifest,
  type MigratePreview,
} from './api'
import {
  actionLabel,
  actionTone,
  changeCount,
  describeError,
  downloadManifest,
  kindLabel,
  manifestCounts,
  shortSha,
  stateSummary,
  type DownloadHandle,
} from './helpers'
import './migrate.css'

/** 已选中并解析成功的迁移文件（服务端仍会权威校验）。 */
interface PickedFile {
  name: string
  size: number
  manifest: MigrateManifest
}

interface PreviewStatus {
  tone: 'ok' | 'err'
  title: string
  text: string
}

export default function MigrateView() {
  const toast = useToast()

  const [manifest, setManifest] = createSignal<MigrateManifest | null>(null)
  const [exportedFile, setExportedFile] = createSignal('')
  const [exporting, setExporting] = createSignal(false)
  const [exportError, setExportError] = createSignal('')

  const [picked, setPicked] = createSignal<PickedFile | null>(null)
  const [fileError, setFileError] = createSignal('')
  const [preview, setPreview] = createSignal<MigratePreview | null>(null)
  const [previewing, setPreviewing] = createSignal(false)
  const [previewError, setPreviewError] = createSignal('')
  const [applying, setApplying] = createSignal(false)
  const [applyError, setApplyError] = createSignal('')
  const [result, setResult] = createSignal<MigrateApplyResult | null>(null)
  const [confirmOpen, setConfirmOpen] = createSignal(false)

  let fileInput: HTMLInputElement | undefined
  let disposed = false
  let fileSeq = 0
  let previewSeq = 0
  let exportController: AbortController | undefined
  let previewController: AbortController | undefined
  // 下载用的 blob URL 不能立刻回收（部分浏览器会下载失败），统一登记后延迟回收。
  const pendingDownloads: { url: string; timer: number }[] = []

  const counts = createMemo(() => manifestCounts(manifest()))

  const previewStatus = createMemo<PreviewStatus | null>(() => {
    const p = preview()
    if (!p) return null
    if (!p.compatible) {
      return { tone: 'err', title: '不能导入', text: p.reason || '文件与当前 Kore 版本不兼容' }
    }
    if (!p.sha_ok) {
      return { tone: 'err', title: '校验不通过', text: p.reason || '文件可能已损坏或被改动，请重新导出' }
    }
    return { tone: 'ok', title: '校验通过', text: p.reason || '格式、版本与校验值都正确，可以确认导入' }
  })

  const canApply = createMemo(() => {
    const p = preview()
    return !!p && p.compatible && p.sha_ok && !!picked() && !applying()
  })

  function scheduleRevoke(handle: DownloadHandle) {
    const entry = { url: handle.url, timer: 0 }
    entry.timer = window.setTimeout(() => {
      URL.revokeObjectURL(entry.url)
      const index = pendingDownloads.indexOf(entry)
      if (index >= 0) pendingDownloads.splice(index, 1)
    }, 10_000)
    pendingDownloads.push(entry)
  }

  // ---------- 导出 ----------
  async function doExport() {
    if (exporting()) return
    exportController?.abort()
    const controller = new AbortController()
    exportController = controller
    setExporting(true)
    setExportError('')
    try {
      const body = await exportManifest(controller.signal)
      if (disposed || controller.signal.aborted) return
      const handle = downloadManifest(body)
      scheduleRevoke(handle)
      setManifest(body)
      setExportedFile(handle.name)
      toast.success('迁移文件已下载：不含任何明文口令、令牌或会话数据')
    } catch (err) {
      if (disposed || controller.signal.aborted) return
      if (toApiError(err).code === 'E_ABORTED') return
      setExportError(describeError(err))
    } finally {
      if (!disposed && exportController === controller) setExporting(false)
    }
  }

  // ---------- 选择文件 ----------
  async function readFile(file: File | null) {
    if (!file) return
    const mySeq = ++fileSeq
    setPicked(null)
    setPreview(null)
    setPreviewError('')
    setApplyError('')
    setResult(null)
    setConfirmOpen(false)
    setFileError('')
    if (file.size > MIGRATE_MAX_BYTES) {
      setFileError(
        `文件 ${formatBytes(file.size)} 超过 ${formatBytes(MIGRATE_MAX_BYTES)} 的导入上限；请确认选的是导出的迁移 JSON，或重新导出一份。`,
      )
      return
    }
    let text: string
    try {
      text = await file.text()
    } catch {
      if (!disposed && mySeq === fileSeq) setFileError('读取文件失败，请重新选择文件')
      return
    }
    if (disposed || mySeq !== fileSeq) return
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      setFileError('这不是合法的 JSON 文件；请选择本页「导出当前配置」下载的完整文件。')
      return
    }
    const parsed = parseManifestFile(raw)
    if (!parsed) {
      setFileError('文件缺少必要的格式标识或配置内容，可能不是 Kore 配置迁移文件；请用本页面重新导出。')
      return
    }
    setPicked({ name: file.name, size: file.size, manifest: parsed })
  }

  // ---------- 预览 ----------
  async function doPreview() {
    const file = picked()
    if (!file || previewing()) return
    const mySeq = ++previewSeq
    previewController?.abort()
    const controller = new AbortController()
    previewController = controller
    setPreviewing(true)
    setPreviewError('')
    setApplyError('')
    setResult(null)
    setConfirmOpen(false)
    try {
      const body = await previewManifest(file.manifest, controller.signal)
      if (disposed || mySeq !== previewSeq) return
      setPreview(body)
      if (body.compatible && body.sha_ok) {
        toast.success(`校验通过：共 ${changeCount(body.changes)} 项变更，请核对后再确认`)
      }
    } catch (err) {
      if (disposed || mySeq !== previewSeq) return
      if (toApiError(err).code === 'E_ABORTED') return
      setPreviewError(describeError(err))
    } finally {
      if (!disposed && mySeq === previewSeq) setPreviewing(false)
    }
  }

  // ---------- 应用（二次确认后） ----------
  function askApply() {
    if (!canApply()) return
    setConfirmOpen(true)
  }

  async function doApply() {
    const file = picked()
    const p = preview()
    if (!file || !p || !p.compatible || !p.sha_ok || applying()) return
    setApplying(true)
    setApplyError('')
    try {
      const body = await applyManifest(file.manifest)
      if (disposed) return
      setResult(body)
      setPreview(null)
      setConfirmOpen(false)
      if (body.applied) toast.success(body.message || '导入完成')
      else toast.warning(body.message || '导入流程结束，但没有应用变更')
    } catch (err) {
      if (disposed) return
      setConfirmOpen(false)
      setApplyError(describeError(err))
      toast.error('导入失败，请查看页面内的原因后重试')
    } finally {
      if (!disposed) setApplying(false)
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      fileSeq += 1
      previewSeq += 1
      exportController?.abort()
      previewController?.abort()
      for (const entry of pendingDownloads) {
        window.clearTimeout(entry.timer)
        URL.revokeObjectURL(entry.url)
      }
      pendingDownloads.length = 0
    }
  })

  return (
    <div class="mig-view">
      <header class="mig-hero">
        <div class="mig-hero-copy">
          <p class="mig-eyebrow">配置治理 · 迁移</p>
          <h1 class="mig-title">配置迁移</h1>
          <p class="mig-lede">
            把当前配置导出成一份带校验值的版本化 JSON：装了哪些插件、什么版本、启停态、非敏感配置与预设。换机、复制环境或归档时带上它；导入前会先校验并列出将改变什么。
          </p>
        </div>
        <dl class="mig-pulse" aria-label="迁移文件概览">
          <div class="mig-pulse-item">
            <dt>格式</dt>
            <dd>kore-migrate</dd>
          </div>
          <div class="mig-pulse-item">
            <dt>格式版本</dt>
            <dd>v{MIGRATE_SCHEMA_VERSION}</dd>
          </div>
          <div class="mig-pulse-item">
            <dt>明文凭据</dt>
            <dd>不导出</dd>
          </div>
        </dl>
      </header>

      <aside class="mig-note" aria-label="说明">
        <p class="mig-note-title">和「配置快照」不一样</p>
        <p class="mig-note-text">
          配置快照是同一台机器上的版本回溯；配置迁移是文件在机器之间流转。导入只会自动应用插件的启停态，配置文件与预设的真源仍是 config.yaml 和软件商店索引，差异会作为手工步骤列出来。
        </p>
      </aside>

      <section class="panel mig-card" aria-labelledby="mig-export-title">
        <div class="panel-head">
          <span class="panel-title" id="mig-export-title">
            导出
          </span>
          <span class="panel-meta">下载带校验值的 JSON</span>
        </div>
        <div class="mig-card-body">
          <p class="mig-help">
            导出的文件带 Kore 版本、导出时间与内容校验值（sha256）；服务端用允许清单构造内容，口令、令牌、会话与鉴权哈希都不会出现在文件里。
          </p>
          <div class="mig-actions">
            <button
              type="button"
              class="btn btn-primary mig-btn"
              disabled={exporting()}
              aria-busy={exporting() ? 'true' : undefined}
              onClick={() => void doExport()}
            >
              {exporting() ? '正在导出…' : '导出当前配置'}
            </button>
          </div>
          <Show when={exportError()}>
            <p class="mig-inline is-err" role="alert">
              {exportError()}
            </p>
          </Show>
          <Show when={manifest()}>
            {(m) => (
              <div class="mig-export-result">
                <div class="mig-export-head">
                  <span class="mig-chip is-ok">已下载</span>
                  <code class="mig-file-name">{exportedFile()}</code>
                </div>
                <dl class="mig-kv">
                  <div class="mig-kv-item">
                    <dt>Kore 版本</dt>
                    <dd>{m().kore_version || '—'}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>导出时间</dt>
                    <dd>{formatTime(m().exported_at)}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>插件</dt>
                    <dd>{counts().plugins}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>预设</dt>
                    <dd>{counts().presets}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>自启动插件</dt>
                    <dd>{counts().autostart}</dd>
                  </div>
                  <div class="mig-kv-item is-wide">
                    <dt>sha256</dt>
                    <dd>
                      <code class="mig-mono" title={m().sha256}>
                        {shortSha(m().sha256)}
                      </code>
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </Show>
        </div>
      </section>

      <section class="panel mig-card" aria-labelledby="mig-import-title">
        <div class="panel-head">
          <span class="panel-title" id="mig-import-title">
            导入
          </span>
          <span class="panel-meta">校验 → 预览 → 确认</span>
        </div>
        <div class="mig-card-body">
          <p class="mig-help">
            选择一个迁移 JSON 文件，先点「预览差异」：服务端会校验文件格式、版本、校验值与主版本兼容性，并列出插件启停态的变化。校验不过不会进入应用步骤。
          </p>
          <div class="mig-file-row">
            <label class="kore-visually-hidden" for="mig-file-input">
              选择迁移 JSON 文件
            </label>
            <input
              id="mig-file-input"
              ref={(el) => (fileInput = el)}
              class="kore-visually-hidden"
              type="file"
              accept=".json,application/json"
              // Solid 的 DOM 属性用小写 tabindex（不是 React 的 tabIndex）。
              tabindex={-1}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0] ?? null
                event.currentTarget.value = ''
                void readFile(file)
              }}
            />
            <button type="button" class="btn mig-btn" onClick={() => fileInput?.click()}>
              选择迁移 JSON 文件
            </button>
            <span class="mig-file-selected">
              <Show when={picked()} fallback={<span class="mig-muted">未选择文件</span>}>
                {(file) => (
                  <>
                    <code class="mig-file-name">{file().name}</code>
                    <span class="mig-muted">{formatBytes(file().size)}</span>
                  </>
                )}
              </Show>
            </span>
            <button
              type="button"
              class="btn btn-primary mig-btn"
              disabled={!picked() || previewing()}
              aria-busy={previewing() ? 'true' : undefined}
              onClick={() => void doPreview()}
            >
              {previewing() ? '正在校验…' : '预览差异'}
            </button>
          </div>

          <Show when={!picked() && !fileError()}>
            <EmptyState
              compact
              title="还没有可预览的文件"
              description="选一份之前从本页导出的迁移 JSON；预览只读，不会改动任何配置。"
              actionText="选择迁移 JSON 文件"
              onAction={() => fileInput?.click()}
            />
          </Show>

          <Show when={fileError()}>
            <p class="mig-inline is-err" role="alert">
              {fileError()}
            </p>
          </Show>

          <Show when={previewing()}>
            <Loading inline label="正在校验文件并计算差异" />
          </Show>

          <Show when={previewError()}>
            <ErrorState
              compact
              title="校验失败"
              message={previewError()}
              hint="请确认文件完整、与当前 Kore 版本匹配，然后重新选择文件再试。"
              onRetry={() => void doPreview()}
            />
          </Show>

          <Show when={preview()}>
            {(p) => (
              <div class="mig-preview">
                <Show when={previewStatus()}>
                  {(status) => (
                    <p class={['mig-status-line', `is-${status().tone}`]} role={status().tone === 'err' ? 'alert' : 'status'}>
                      <span class="mig-status-dot" aria-hidden="true" />
                      <strong>{status().title}</strong>
                      <span>{status().text}</span>
                    </p>
                  )}
                </Show>

                <dl class="mig-kv">
                  <div class="mig-kv-item">
                    <dt>来源版本</dt>
                    <dd>{p().from_version || '—'}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>当前版本</dt>
                    <dd>{p().to_version || '—'}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>校验值</dt>
                    <dd>{p().sha_ok ? '通过' : '未通过'}</dd>
                  </div>
                  <div class="mig-kv-item">
                    <dt>自动变更</dt>
                    <dd>{changeCount(p().changes)} 项</dd>
                  </div>
                </dl>

                <Show
                  when={changeCount(p().changes) > 0}
                  fallback={<p class="mig-inline is-muted">没有需要自动应用的插件启停变更。</p>}
                >
                  <ul class="mig-change-list" aria-label="导入差异预览">
                    <For each={p().changes}>
                      {(change) => (
                        <li class="mig-change">
                          <span class="mig-change-kind">{kindLabel(change.kind)}</span>
                          <code class="mig-change-target">{change.target || '未知对象'}</code>
                          <span class="mig-change-values">
                            <span class="mig-change-k">当前</span>
                            <code class="mig-mono" title={change.from}>
                              {stateSummary(change.from)}
                            </code>
                            <span class="mig-arrow" aria-hidden="true">
                              →
                            </span>
                            <span class="mig-change-k">导入后</span>
                            <code class="mig-mono" title={change.to}>
                              {stateSummary(change.to)}
                            </code>
                          </span>
                          <span class={['mig-action', `is-${actionTone(change.action)}`]}>
                            {actionLabel(change.action)}
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>

                <Show when={(p().warnings ?? []).length > 0}>
                  <div class="mig-warnings" aria-label="导入提醒">
                    <p class="mig-warnings-title">预览提醒</p>
                    <ul>
                      <For each={p().warnings ?? []}>{(warning) => <li>{warning}</li>}</For>
                    </ul>
                  </div>
                </Show>

                <div class="mig-apply-bar">
                  <button
                    type="button"
                    class="btn mig-btn kore-btn-danger"
                    disabled={!canApply()}
                    aria-busy={applying() ? 'true' : undefined}
                    onClick={askApply}
                  >
                    {applying() ? '正在导入…' : '确认导入…'}
                  </button>
                  <span class="mig-help mig-apply-hint">
                    {canApply()
                      ? '下一步会再弹一次确认；配置文件与预设不会自动覆盖。'
                      : '校验不通过时不能导入，请重新导出一份文件。'}
                  </span>
                </div>

                <Show when={applyError()}>
                  <p class="mig-inline is-err" role="alert">
                    {applyError()}
                  </p>
                </Show>
              </div>
            )}
          </Show>
        </div>
      </section>

      <Show when={result()}>
        {(r) => (
          <section class="panel mig-card" aria-live="polite" aria-labelledby="mig-result-title">
            <div class="panel-head">
              <span class="panel-title" id="mig-result-title">
                导入结果
              </span>
              <span class={['mig-chip', r().applied ? 'is-ok' : 'is-warn']}>{r().applied ? '已应用' : '未应用'}</span>
              <button type="button" class="btn btn-ghost" onClick={() => setResult(null)}>
                关闭
              </button>
            </div>
            <div class="mig-card-body">
              <p class="mig-result-msg">{r().message || '导入流程已结束'}</p>
              <p class="mig-help">本次自动应用 {changeCount(r().changes)} 项插件启停变更。</p>
              <Show when={(r().manual_steps ?? []).length > 0}>
                <div class="mig-warnings">
                  <p class="mig-warnings-title">还需要你手工处理</p>
                  <ul>
                    <For each={r().manual_steps ?? []}>{(step) => <li>{step}</li>}</For>
                  </ul>
                </div>
              </Show>
            </div>
          </section>
        )}
      </Show>

      <ConfirmDialog
        open={confirmOpen()}
        title="确认导入这份配置？"
        tone="danger"
        confirmText="确认导入"
        busy={applying()}
        onCancel={() => {
          if (!applying()) setConfirmOpen(false)
        }}
        onConfirm={() => void doApply()}
        message={
          <div class="mig-confirm">
            <p>
              将按预览差异应用 <strong>{changeCount(preview()?.changes)}</strong> 项插件启停态。
            </p>
            <p>配置文件与预设不会自动覆盖：它们的真源是 config.yaml 与软件商店索引，导入后按提示人工对齐。</p>
            <p>应用中途失败会中止并回滚已改项，不留半应用状态；仍建议先导出一份当前配置作为回滚点。</p>
          </div>
        }
      />
    </div>
  )
}
