// PostgreSQL 备份 / 恢复 / 备份文件管理（旧 db-l2.js 的备份段迁移）。
// 契约：db-postgres.backup / restore / backupList / backupDelete / backupDownload
// （见 kore-plugin-db-postgres/internal/pgop/backup.go）。备份文件与 MySQL 导出共用
// KORE_DB_EXPORT_DIR；下载按 4 MiB 分块取 base64 再拼 Blob（单帧 8 MiB 上限）。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Field, Loading, Modal } from '../../components'
import { LONG_TIMEOUT_MS, dbHint, errText, fmtBytes, invokeDb, tt } from './api'
import type { DbController } from './useDb'
import type { BackupFile, BackupListResult } from './types'

/** 下载分块大小（与后端单帧上限对齐）。 */
const BACKUP_CHUNK = 4 * 1024 * 1024

interface BackupDialogProps {
  c: DbController
  database: string
  onClose: () => void
}

/** 把一份备份下载到浏览器（分块拼接）。 */
async function downloadBackup(c: DbController, file: BackupFile, onProgress: (text: string) => void): Promise<void> {
  const total = Math.max(1, Number(file.size_bytes) || 1)
  const chunks: Uint8Array[] = []
  let offset = 0
  for (let guard = 0; guard < 10_000; guard += 1) {
    const chunk = await invokeDb<{ data_base64?: string; next_offset?: number; eof?: boolean }>(
      'postgres',
      'backupDownload',
      { file_path: file.file_path, offset, limit: BACKUP_CHUNK },
      LONG_TIMEOUT_MS,
    )
    if (chunk.data_base64) chunks.push(base64Bytes(chunk.data_base64))
    offset = typeof chunk.next_offset === 'number' ? chunk.next_offset : total
    onProgress(tt('backup.downloading', '下载中… {pct}%', { pct: Math.min(100, Math.round((offset / total) * 100)) }))
    if (chunk.eof) break
  }
  const blob = new Blob(chunks as BlobPart[], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = file.file_name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  onProgress(tt('backup.downloaded', '已下载 {name}（{size}）。', { name: file.file_name, size: fmtBytes(file.size_bytes) }))
}

/** base64 → 字节。 */
function base64Bytes(value: string): Uint8Array {
  const binary = atob(value)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return out
}

/** 时间戳 → 本地可读时间。 */
function timeLabel(iso: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('zh-CN')
}

/** 备份数据库：格式 / 压缩 / 可选表 / 仅结构 / 文件名。 */
export function PgBackupDialog(props: BackupDialogProps) {
  const c = props.c
  const [format, setFormat] = createSignal('custom')
  const [compress, setCompress] = createSignal('6')
  const [tables, setTables] = createSignal('')
  const [schemaOnly, setSchemaOnly] = createSignal(false)
  const [path, setPath] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)

  function submit(): void {
    if (busy()) return
    setBusy(true)
    setError(null)
    const params: Record<string, unknown> = {
      instance: c.selected(),
      database: props.database,
      format: format(),
      compress: Number(compress()),
    }
    if (path().trim()) params.file_path = path().trim()
    const list = tables().split(/[,\s]+/).filter(Boolean)
    if (list.length) params.tables = list
    if (schemaOnly()) params.schema_only = true
    invokeDb<{ file_path?: string; size_bytes?: number; compression?: string }>('postgres', 'backup', params, LONG_TIMEOUT_MS).then(
      (data) => {
        setBusy(false)
        c.notify('ok', tt('backup.done', '已备份到 {path}（{size}{compression}）。', {
          path: data.file_path || '',
          size: fmtBytes(data.size_bytes),
          compression: data.compression ? `，${data.compression}` : '',
        }))
        props.onClose()
      },
      (err: unknown) => {
        setBusy(false)
        setError(err)
      },
    )
  }

  return (
    <Modal
      open
      title={tt('backup.title', '备份数据库（PostgreSQL）')}
      size="sm"
      closeOnEsc={!busy()}
      closeOnMask={!busy()}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.cancel', '取消')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={submit}>
            {busy() ? tt('common.processing', '处理中…') : tt('backup.start', '开始备份')}
          </button>
        </>
      }
    >
      <div class="dbv-dialog">
        <p class="dbv-dialog-text">
          {tt('backup.text', '把 {db} 备份成备份目录里的一个文件，之后可随时「恢复」回来。', { db: props.database })}
        </p>
        <Field label={tt('backup.format', '备份格式')} help={tt('backup.formatHelp', '不确定就用 custom：单文件、内置压缩、恢复最快。')}>
          {(control) => (
            <select id={control.id} class="field-input" value={format()} onChange={(event) => setFormat(event.currentTarget.value)}>
              <option value="custom">{tt('backup.formatCustom', 'custom 归档（推荐）')}</option>
              <option value="sql">{tt('backup.formatSql', 'sql 纯文本（可阅读，可自动 gzip）')}</option>
            </select>
          )}
        </Field>
        <Field label={tt('backup.compress', '压缩')}>
          {(control) => (
            <select id={control.id} class="field-input" value={compress()} onChange={(event) => setCompress(event.currentTarget.value)}>
              <option value="6">{tt('backup.compressDefault', '默认（级别 6）')}</option>
              <option value="9">{tt('backup.compressMax', '最高（级别 9，慢）')}</option>
              <option value="0">{tt('backup.compressNone', '不压缩（文件更大）')}</option>
            </select>
          )}
        </Field>
        <Field label={tt('backup.tables', '只备份这些表（可选）')} help={tt('backup.tablesHelp', '留空备份整库；多张用逗号分隔，如 public.orders,public.users。')}>
          {(control) => (
            <input
              id={control.id}
              class="field-input mono"
              value={tables()}
              placeholder="public.orders, public.users"
              autocomplete="off"
              onInput={(event) => setTables(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label={tt('backup.path', '文件名（可选）')} help={tt('backup.pathHelp', '留空自动生成 <库名>-<时间戳>.<后缀>；文件必须落在备份目录内。')}>
          {(control) => (
            <input
              id={control.id}
              class="field-input mono"
              value={path()}
              autocomplete="off"
              onInput={(event) => setPath(event.currentTarget.value)}
            />
          )}
        </Field>
        <label class="field field-check dbv-check">
          <input type="checkbox" checked={schemaOnly()} onChange={(event) => setSchemaOnly(event.currentTarget.checked)} />
          <span>{tt('backup.schemaOnly', '只备份结构（不含数据）')}</span>
        </label>
        <Show when={error()}>
          <ErrorState
            compact
            title={tt('backup.failed', '备份失败')}
            message={errText(error())}
            hint={dbHint(error(), 'postgres')}
          />
        </Show>
      </div>
    </Modal>
  )
}

/** 备份文件：列表 / 下载 / 恢复 / 删除（删除须手输文件名）。 */
export function PgBackupFilesDialog(props: { c: DbController; onClose: () => void; onRestore: (file: string) => void }) {
  const c = props.c
  const [data, setData] = createSignal<BackupListResult | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<unknown>(null)
  const [status, setStatus] = createSignal('')
  const [deleting, setDeleting] = createSignal<BackupFile | null>(null)

  // 首次加载不写状态（onSettled 是受 owner 管理的作用域）：初始 loading=true 已足够。
  function load(): void {
    invokeDb<BackupListResult>('postgres', 'backupList', { limit: 100 }).then(
      (result) => {
        setLoading(false)
        setData({ dir: result.dir || '', backups: result.backups ?? [], hint: result.hint })
      },
      (err: unknown) => {
        setLoading(false)
        setError(err)
      },
    )
  }

  function retry(): void {
    setLoading(true)
    setError(null)
    load()
  }

  onSettled(() => {
    load()
  })

  return (
    <Modal
      open
      title={tt('backups.title', '备份文件（PostgreSQL）')}
      size="lg"
      onClose={() => props.onClose()}
      footer={
        <>
          <button type="button" class="btn btn-ghost" onClick={retry}>
            {tt('backups.refresh', '刷新')}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            {tt('common.close', '关闭')}
          </button>
        </>
      }
    >
      <div class="dbv-dialog">
        <Show when={data()}>
          {(info) => (
            <p class="dbv-hint">
              {tt('backups.dir', '目录：{dir}', { dir: info().dir || '—' })}
              {info().hint ? `。${info().hint}` : ''}
            </p>
          )}
        </Show>
        <Show when={status()}>
          <p class="dbv-hint" role="status">
            {status()}
          </p>
        </Show>
        <Show when={error()}>
          <ErrorState
            compact
            title={tt('backups.loadFailed', '读取备份文件失败')}
            message={errText(error())}
            hint={dbHint(error(), 'postgres')}
            onRetry={retry}
          />
        </Show>
        <Show when={!error()}>
          <Show when={!loading()} fallback={<Loading inline label={tt('backups.loading', '正在读取备份文件')} />}>
            <Show
              when={(data()?.backups.length ?? 0) > 0}
              fallback={
                <EmptyState
                  compact
                  title={tt('backups.empty', '还没有备份文件')}
                  description={tt('backups.emptyHint', '关闭本窗口后在库行点「备份」生成一份，再回来恢复或下载。')}
                  actionText={tt('backups.refresh', '刷新')}
                  onAction={retry}
                />
              }
            >
              <div class="dbv-result-scroll">
                <table class="dbv-result-table dbv-backup-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('backups.colFile', '文件')}</th>
                      <th scope="col">{tt('backups.colOps', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={data()?.backups ?? []}>
                      {(file) => (
                        <tr>
                          <td data-label={tt('backups.colFile', '文件')}>
                            <span class="mono dbv-file-name">{file.file_name}</span>
                            <span class="dbv-file-meta">
                              {fmtBytes(file.size_bytes)} · {timeLabel(file.modified_at)}
                            </span>
                          </td>
                          <td data-label={tt('backups.colOps', '操作')} class="dbv-row-ops">
                            <button
                              type="button"
                              class="btn btn-ghost dbv-mini-btn"
                              onClick={() => {
                                setStatus(tt('backup.downloading', '下载中… {pct}%', { pct: 0 }))
                                downloadBackup(c, file, setStatus).catch((err: unknown) => {
                                  setStatus(
                                    `${tt('backups.downloadFailed', '下载失败：')}${errText(err)} ${tt('backups.howto', '怎么办：')}${dbHint(err, 'postgres')}`,
                                  )
                                })
                              }}
                            >
                              {tt('backups.download', '下载')}
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost dbv-mini-btn"
                              onClick={() => props.onRestore(file.file_path)}
                            >
                              {tt('backups.restore', '恢复')}
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost dbv-mini-btn dbv-danger"
                              onClick={() => setDeleting(file)}
                            >
                              {tt('backups.delete', '删除')}
                            </button>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </Show>
        </Show>
        <Show when={deleting()}>
          {(file) => (
            <DeleteBackupDialog
              c={c}
              file={file()}
              onClose={() => setDeleting(null)}
              onDeleted={() => {
                setDeleting(null)
                retry()
              }}
            />
          )}
        </Show>
      </div>
    </Modal>
  )
}

/** 删除备份文件：手输文件名确认。 */
function DeleteBackupDialog(props: { c: DbController; file: BackupFile; onClose: () => void; onDeleted: () => void }) {
  const [typed, setTyped] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)
  return (
    <Modal
      open
      title={tt('backups.deleteTitle', '删除备份文件')}
      size="sm"
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn btn-primary dbv-danger-btn"
            disabled={busy() || typed() !== props.file.file_name}
            onClick={() => {
              setBusy(true)
              invokeDb('postgres', 'backupDelete', { file_path: props.file.file_path, confirm: true }).then(
                () => {
                  setBusy(false)
                  props.c.notify('ok', tt('backups.deleted', '备份文件「{name}」已删除。', { name: props.file.file_name }))
                  props.onDeleted()
                },
                (err: unknown) => {
                  setBusy(false)
                  setError(err)
                },
              )
            }}
          >
            {busy() ? tt('common.processing', '处理中…') : tt('backups.deleteConfirm', '永久删除')}
          </button>
        </>
      }
    >
      <div class="dbv-dialog">
        <p class="dbv-dialog-text">
          {tt('backups.deleteText', '将删除备份文件 {name}（{size}），不可恢复。', {
            name: props.file.file_name,
            size: fmtBytes(props.file.size_bytes),
          })}
        </p>
        <Field label={tt('backups.deleteTyped', '要删除的文件名（请手动输入）')} required>
          {(control) => (
            <input
              id={control.id}
              class="field-input mono"
              value={typed()}
              autocomplete="off"
              onInput={(event) => setTyped(event.currentTarget.value)}
            />
          )}
        </Field>
        <Show when={error()}>
          <ErrorState
            compact
            title={tt('backups.deleteFailed', '删除失败')}
            message={errText(error())}
            hint={dbHint(error(), 'postgres')}
          />
        </Show>
      </div>
    </Modal>
  )
}

/** 恢复备份：选文件 + 目标库 + 恢复前快照 / 自动建库。 */
export function PgRestoreDialog(props: { c: DbController; preselect?: string; onClose: () => void }) {
  const c = props.c
  const [files, setFiles] = createSignal<BackupFile[]>([])
  const [loading, setLoading] = createSignal(true)
  const [file, setFile] = createSignal(props.preselect ?? '')
  const [database, setDatabase] = createSignal(c.selectedDb() || c.dbs()[0]?.name || '')
  const [snapshot, setSnapshot] = createSignal(true)
  const [createDb, setCreateDb] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)

  onSettled(() => {
    invokeDb<BackupListResult>('postgres', 'backupList', { limit: 100 }).then(
      (data) => {
        setLoading(false)
        const list = data.backups ?? []
        setFiles(list)
        if (!file() && list.length) setFile(list[0].file_path)
      },
      (err: unknown) => {
        setLoading(false)
        setError(err)
      },
    )
  })

  function submit(): void {
    if (busy() || !file() || !database().trim()) return
    setBusy(true)
    setError(null)
    invokeDb<{ database?: string; snapshot?: { file_path?: string } }>(
      'postgres',
      'restore',
      {
        instance: c.selected(),
        database: database().trim(),
        file_path: file(),
        confirm: true,
        snapshot: snapshot(),
        create_database: createDb(),
      },
      LONG_TIMEOUT_MS,
    ).then(
      (data) => {
        setBusy(false)
        c.notify('ok', tt('restore.done', '已恢复到「{db}」{snap}。建议在 SQL 控制台抽查关键表行数。', {
          db: data.database || database(),
          snap: data.snapshot?.file_path ? `；恢复前快照：${data.snapshot.file_path}` : '',
        }))
        c.refreshDbs()
        props.onClose()
      },
      (err: unknown) => {
        setBusy(false)
        setError(err)
      },
    )
  }

  return (
    <Modal
      open
      title={tt('restore.title', '恢复备份（PostgreSQL）')}
      size="md"
      closeOnEsc={!busy()}
      closeOnMask={!busy()}
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      footer={
        <>
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.cancel', '取消')}
          </button>
          <button type="button" class="btn btn-primary dbv-danger-btn" disabled={busy() || !file()} onClick={submit}>
            {busy() ? tt('common.processing', '处理中…') : tt('restore.confirm', '确认恢复')}
          </button>
        </>
      }
    >
      <div class="dbv-dialog">
        <p class="dbv-dialog-text">
          {tt('restore.text', '把备份文件恢复到指定数据库，用于回滚到备份时刻的状态。')}
        </p>
        <p class="dbv-warn">
          {tt(
            'restore.warn',
            '恢复会先删除目标库里的同名对象再重建（pg_restore --clean --if-exists，全程单事务），过程失败会整体回滚；成功则覆盖现有对象，不可撤销。建议保留「恢复前自动快照」。',
          )}
        </p>
        <Show when={loading()}>
          <Loading inline label={tt('restore.loading', '正在读取备份文件')} />
        </Show>
        <Show when={!loading() && files().length === 0}>
          <EmptyState
            compact
            title={tt('restore.noFiles', '备份目录里还没有备份文件')}
            description={tt('restore.noFilesHint', '先在库行点「备份」生成一份，再回来恢复。')}
            actionText={tt('restore.close', '关闭')}
            onAction={() => props.onClose()}
          />
        </Show>
        <Show when={files().length > 0}>
          <Field label={tt('restore.file', '备份文件')} required>
            {(control) => (
              <select id={control.id} class="field-input" value={file()} onChange={(event) => setFile(event.currentTarget.value)}>
                <For each={files()}>
                  {(item) => (
                    <option value={item.file_path}>
                      {item.file_name}（{fmtBytes(item.size_bytes)}，{timeLabel(item.modified_at)}）
                    </option>
                  )}
                </For>
              </select>
            )}
          </Field>
          <Field label={tt('restore.database', '恢复到哪个库')} required help={tt('restore.databaseHelp', '库名只允许字母、数字、下划线，1–63 位；库不存在时勾选下面的「自动创建」。')}>
            {(control) => (
              <input
                id={control.id}
                class="field-input mono"
                value={database()}
                autocomplete="off"
                onInput={(event) => setDatabase(event.currentTarget.value)}
              />
            )}
          </Field>
          <label class="field field-check dbv-check">
            <input type="checkbox" checked={snapshot()} onChange={(event) => setSnapshot(event.currentTarget.checked)} />
            <span>{tt('restore.snapshot', '恢复前自动快照（推荐：出错还能回到恢复前）')}</span>
          </label>
          <label class="field field-check dbv-check">
            <input type="checkbox" checked={createDb()} onChange={(event) => setCreateDb(event.currentTarget.checked)} />
            <span>{tt('restore.create', '目标库不存在时自动创建')}</span>
          </label>
        </Show>
        <Show when={error()}>
          <ErrorState
            compact
            title={tt('restore.failed', '恢复失败')}
            message={errText(error())}
            hint={dbHint(error(), 'postgres')}
          />
        </Show>
      </div>
    </Modal>
  )
}
