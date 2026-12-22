// 备份列表面板（旧 web/backups.js 的「备份列表」+ 行内校验 / 下载 / 删除确认 / 恢复向导入口）。
// 契约：backup.list {} → { backups[], count, duration_ms }
//   BackupInfo{ id,name,created_at,size_bytes,sha256?,entries?,compression?,corrupted,managed,
//               dimensions[], entities[], databases[] }
// 分批渲染（50 行 + 加载更多）：backup.list 一次返回全部，上百份时整表铺开太重。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { invokeBackup, TRANSFER_TIMEOUT_MS, VERIFY_TIMEOUT_MS } from './api'
import type { BackupData } from './data'
import { Chip, Mono, Note } from './shared'
import RestoreWizard from './RestoreWizard'
import { LIST_PAGE, errorText, isNotFoundError, shortSha } from './helpers'
import { ENTITY_LABELS } from './EntityPicker'
import { formatBytes, formatTime } from '../../utils/format'
import type { BackupInfo, DownloadData, VerifyData } from './types'

/** 行内校验结果。 */
type VerifyEntry =
  | { state: 'ok'; data: VerifyData }
  | { state: 'fail'; error: unknown }
  | { state: 'unsupported' }

/** 备份列表：表格 + 分页 + 行内操作。 */
export default function ListPanel(props: { data: BackupData }) {
  let disposed = false
  const abort = new AbortController()
  const blobUrls: string[] = []
  const revokeTimers: number[] = []

  const [verifyingId, setVerifyingId] = createSignal('')
  const [verifyMap, setVerifyMap] = createSignal<Record<string, VerifyEntry>>({})
  const [downloadingId, setDownloadingId] = createSignal('')
  const [deleteTarget, setDeleteTarget] = createSignal<BackupInfo | null>(null)
  const [deleting, setDeleting] = createSignal(false)
  const [wizardTarget, setWizardTarget] = createSignal<BackupInfo | null>(null)

  const backups = () => props.data.list()
  const shown = () => Math.min(props.data.listShown(), backups().length)

  function focusCreate(): void {
    document.getElementById('bkv-create-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function verify(backup: BackupInfo): Promise<void> {
    if (verifyingId()) return
    setVerifyingId(backup.id)
    try {
      const data = await invokeBackup<VerifyData>(
        'verify',
        { id: backup.id },
        { timeoutMs: VERIFY_TIMEOUT_MS, signal: abort.signal },
      )
      if (disposed) return
      setVerifyMap((prev) => ({ ...prev, [backup.id]: { state: 'ok', data } }))
      props.data.setStatus(`校验完成：${backup.id}`, data.ok ? 'ok' : 'fail')
    } catch (err) {
      if (disposed) return
      if (isNotFoundError(err)) {
        setVerifyMap((prev) => ({ ...prev, [backup.id]: { state: 'unsupported' } }))
        props.data.setStatus('当前备份插件版本不支持校验，请升级插件。', 'fail')
      } else {
        setVerifyMap((prev) => ({ ...prev, [backup.id]: { state: 'fail', error: err } }))
        props.data.setStatus(`校验失败：${errorText(err)}`, 'fail')
      }
    } finally {
      if (!disposed) setVerifyingId('')
    }
  }

  async function download(backup: BackupInfo): Promise<void> {
    if (downloadingId()) return
    setDownloadingId(backup.id)
    props.data.setStatus(`正在准备下载 ${backup.id}…`)
    const chunks: string[] = []
    let offset = 0
    try {
      for (;;) {
        const data = await invokeBackup<DownloadData>(
          'download',
          { id: backup.id, inline: true, offset },
          { timeoutMs: TRANSFER_TIMEOUT_MS, signal: abort.signal },
        )
        if (disposed) return
        if (data.data_base64) chunks.push(data.data_base64)
        if (!data.eof && typeof data.next_offset === 'number' && data.next_offset > offset) {
          offset = data.next_offset
          continue
        }
        if (!chunks.length) throw new Error('服务端未返回数据')
        const raw = atob(chunks.join(''))
        const bytes = new Uint8Array(raw.length)
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)
        const url = URL.createObjectURL(new Blob([bytes], { type: data.content_type || 'application/gzip' }))
        blobUrls.push(url)
        const link = document.createElement('a')
        link.href = url
        link.download = data.filename || `${backup.id}.tar.gz`
        link.rel = 'noopener'
        document.body.appendChild(link)
        link.click()
        link.remove()
        // 10 秒后释放 Blob URL；组件卸载时立即释放（见 onSettled 清理）。
        revokeTimers.push(
          window.setTimeout(() => {
            URL.revokeObjectURL(url)
            const at = blobUrls.indexOf(url)
            if (at >= 0) blobUrls.splice(at, 1)
          }, 10_000),
        )
        props.data.setStatus(`已开始下载 ${link.download}（${formatBytes(data.size_bytes || bytes.length)}）`, 'ok')
        break
      }
    } catch (err) {
      if (!disposed) props.data.setStatus(`下载失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setDownloadingId('')
    }
  }

  async function remove(): Promise<void> {
    const target = deleteTarget()
    if (!target) return
    setDeleting(true)
    try {
      await invokeBackup('delete', { id: target.id }, { timeoutMs: TRANSFER_TIMEOUT_MS, signal: abort.signal })
      if (disposed) return
      setDeleteTarget(null)
      props.data.setStatus(`已删除备份 ${target.id}`, 'ok')
      void props.data.loadList(true)
      void props.data.loadStats()
    } catch (err) {
      if (disposed) return
      props.data.setStatus(`删除失败：${errorText(err)}`, 'fail')
    } finally {
      if (!disposed) setDeleting(false)
    }
  }

  onSettled(() => {
    return () => {
      disposed = true
      abort.abort()
      for (const timer of revokeTimers) window.clearTimeout(timer)
      for (const url of blobUrls) URL.revokeObjectURL(url)
    }
  })

  return (
    <section class="panel bkv-panel" aria-labelledby="bkv-list-title">
      <header class="panel-head">
        <h2 class="panel-title" id="bkv-list-title">
          备份列表
        </h2>
        <div class="panel-meta">
          <Show when={backups().length > 0}>{backups().length} 个</Show>
          <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => void props.data.loadList(false)}>
            刷新
          </button>
        </div>
      </header>

      <Show when={props.data.listError()}>
        <div class="bkv-pad">
          <ErrorState
            compact
            title="备份列表没读出来"
            message={errorText(props.data.listError())}
            hint="请确认备份插件正在运行、备份目录可读，然后重试；一直失败可到「备份设置」核对目录权限。"
            code={String((props.data.listError() as { code?: string } | null)?.code ?? '')}
            onRetry={() => void props.data.loadList(false)}
          />
        </div>
      </Show>

      <Show when={!props.data.listError() && props.data.listLoading() && backups().length === 0}>
        <div class="bkv-pad">
          <Loading variant="skeleton" lines={4} label="正在读取备份列表" />
        </div>
      </Show>

      <Show when={!props.data.listError() && !props.data.listLoading() && backups().length === 0}>
        <EmptyState
          compact
          title="还没有备份"
          description="第一次备份成功后会按时间列在这里，并按保留份数自动清理。建议先备份站点目录。"
          actionText="去创建第一个备份"
          onAction={focusCreate}
        />
      </Show>

      <Show when={backups().length > 0}>
        <div class="bkv-table-scroll">
          <table class="bkv-table bkv-backup-table bkv-cards" aria-label="备份列表">
            <thead>
              <tr>
                <th scope="col">名称</th>
                <th scope="col">创建时间</th>
                <th scope="col">大小</th>
                <th scope="col">条目</th>
                <th scope="col">SHA256</th>
                <th scope="col">状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <For each={backups().slice(0, shown())}>
                {(backup) => {
                  const verifyEntry = () => verifyMap()[backup.id]
                  const verifyData = () => {
                    const entry = verifyEntry()
                    return entry && entry.state === 'ok' ? entry.data : null
                  }
                  const verifyUnsupported = () => verifyEntry()?.state === 'unsupported'
                  const verifyError = () => {
                    const entry = verifyEntry()
                    return entry && entry.state === 'fail' ? entry.error : null
                  }
                  return (
                  <>
                    <tr>
                      <td data-label="名称">
                        <span class="bkv-name">{backup.name || '—'}</span>
                        <span class="bkv-chips">
                          <Show when={backup.managed === false}>
                            <Chip tone="na" text="外部包" />
                          </Show>
                          <For each={entityKinds(backup)}>
                            {(kind) => <Chip tone="entity" text={ENTITY_LABELS[kind] ?? kind} />}
                          </For>
                        </span>
                        <Mono title={backup.id}>{backup.id}</Mono>
                        <Show when={(backup.databases ?? []).length > 0}>
                          <span class="bkv-id">
                            {(backup.databases ?? []).length} 个库：
                            {(backup.databases ?? []).map((item) => item.database).join('、')}
                          </span>
                        </Show>
                      </td>
                      <td data-label="创建时间">{formatTime(backup.created_at)}</td>
                      <td data-label="大小">{formatBytes(backup.size_bytes)}</td>
                      <td data-label="条目">{typeof backup.entries === 'number' ? backup.entries : '—'}</td>
                      <td data-label="SHA256">
                        <Mono title={backup.sha256}>{shortSha(backup.sha256)}</Mono>
                      </td>
                      <td data-label="状态">
                        <Chip
                          tone={backup.corrupted ? 'fail' : 'ok'}
                          text={backup.corrupted ? '已损坏' : '正常'}
                        />
                      </td>
                      <td data-label="操作">
                        <div class="bkv-row-ops">
                          <button
                            type="button"
                            class="btn btn-ghost"
                            disabled={downloadingId() === backup.id}
                            onClick={() => void download(backup)}
                          >
                            {downloadingId() === backup.id ? '下载中…' : '下载'}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost"
                            disabled={verifyingId() === backup.id || props.data.verifySupported() === false}
                            title={
                              props.data.verifySupported() === false
                                ? '当前备份插件版本不支持校验，请升级插件'
                                : ''
                            }
                            onClick={() => void verify(backup)}
                          >
                            {verifyingId() === backup.id ? '校验中…' : '校验'}
                          </button>
                          <button type="button" class="btn btn-ghost" onClick={() => setWizardTarget(backup)}>
                            恢复
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost bkv-danger"
                            onClick={() => setDeleteTarget(backup)}
                          >
                            删除
                          </button>
                        </div>
                      </td>
                    </tr>
                    <Show when={verifyData()}>
                      {(data) => (
                        <tr class="bkv-verify-row">
                          <td colspan={7}>
                            <div class="bkv-verify">
                              <Chip
                                tone={data().legacy ? 'warn' : data().ok ? 'ok' : 'fail'}
                                text={
                                  data().legacy
                                    ? '旧备份未记录 sha256，仅检查了可读性'
                                    : data().ok
                                      ? '校验通过'
                                      : '校验失败'
                                }
                              />
                              <Show when={!data().legacy && !data().ok}>
                                <p class="bkv-note is-fail">{firstFailedDetail(data().checks)}</p>
                              </Show>
                              <p class="bkv-muted">
                                sha256 {shortSha(data().sha256)} · {formatBytes(data().size_bytes)} · 条目{' '}
                                {data().entries} · 解压后 {formatBytes(data().uncompressed_bytes)} · sha 一致：
                                {data().sha_match ? '是' : '否'} · {formatTime(data().created_at)}
                              </p>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Show>
                    <Show when={verifyUnsupported()}>
                      <tr class="bkv-verify-row">
                        <td colspan={7}>
                          <Note tone="fail">当前备份插件版本不支持校验，请升级插件后重试。</Note>
                        </td>
                      </tr>
                    </Show>
                    <Show when={verifyError()}>
                      {(err) => (
                        <tr class="bkv-verify-row">
                          <td colspan={7}>
                            <Note tone="fail">校验请求失败：{errorText(err())}</Note>
                          </td>
                        </tr>
                      )}
                    </Show>
                  </>
                  )
                }}
              </For>
            </tbody>
          </table>
        </div>

        <Show when={shown() < backups().length}>
          <div class="bkv-list-more">
            <span class="panel-meta">已显示 {shown()} / 共 {backups().length} 个</span>
            <button type="button" class="btn" onClick={() => props.data.showMore()}>
              加载更多（剩余 {backups().length - shown()} 个）
            </button>
          </div>
        </Show>
        <p class="bkv-list-foot">每页 {LIST_PAGE} 行；列表按备份目录实际文件排列。</p>
      </Show>

      <ConfirmDialog
        open={!!deleteTarget()}
        title="删除这份备份？"
        tone="danger"
        busy={deleting()}
        confirmText="确认删除"
        message={
          <Show when={deleteTarget()}>
            {(backup) => (
              <span>
                将删除 {backup().name || '未命名'}（{backup().id}）：{formatBytes(backup().size_bytes)} ·{' '}
                {formatTime(backup().created_at)}
                {(backup().databases ?? []).length
                  ? ` · 含数据库 ${(backup().databases ?? []).map((item) => item.database).join('、')}`
                  : ''}
                。
              </span>
            )}
          </Show>
        }
        detail="删除会同时移除备份包与 .sha256 / .meta.json sidecar，不可恢复；含数据库的备份是唯一还原材料时尤其要确认。"
        onConfirm={() => void remove()}
        onCancel={() => {
          if (!deleting()) setDeleteTarget(null)
        }}
      />

      <Show when={wizardTarget()}>
        {(target) => (
          <RestoreWizard
            data={props.data}
            backup={target()}
            onClose={() => setWizardTarget(null)}
          />
        )}
      </Show>
    </section>
  )
}

/** 备份覆盖的实体类型（去重，按首次出现顺序）。 */
function entityKinds(backup: BackupInfo): string[] {
  const kinds: string[] = []
  for (const entity of backup.entities ?? []) {
    if (entity && entity.kind && kinds.indexOf(entity.kind) < 0) kinds.push(entity.kind)
  }
  if (!kinds.length) {
    for (const dim of backup.dimensions ?? []) {
      if (dim === 'site' && kinds.indexOf('site') < 0) kinds.push('site')
      if (dim === 'db' && kinds.indexOf('database') < 0) kinds.push('database')
    }
  }
  return kinds
}

/** 第一条失败检查的 detail（校验失败时告诉用户坏在哪）。 */
function firstFailedDetail(checks: { ok: boolean; detail: string }[]): string {
  const failed = (checks ?? []).find((check) => check && check.ok === false)
  return failed ? failed.detail : '没有具体失败项，请重试或重新打包。'
}
