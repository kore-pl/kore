// 数据库列表面板：库列表（容量排序）+ 新建 / 删除 / 导出 / 导入入口。
// 写操作全部走后端方法并带 confirm=true；删库额外要求手输库名（前端门，后端仍强制 confirm）。
import { For, Show, createMemo, createSignal } from 'solid-js'
import { EmptyState, ErrorState, Field, Loading, Modal } from '../../components'
import { LONG_TIMEOUT_MS, dbHint, errText, fmtBytes, invokeDb, tt } from './api'
import type { DbController } from './useDb'
import { PgBackupDialog, PgBackupFilesDialog, PgRestoreDialog } from './PgBackup'
import type { DatabaseInfo } from './types'

/** 系统库：只读展示，不提供删除入口（后端同样拒绝）。 */
const SYSTEM_DBS: Record<'mysql' | 'postgres', string[]> = {
  mysql: ['mysql', 'information_schema', 'performance_schema', 'sys'],
  postgres: ['postgres', 'template0', 'template1'],
}

type DialogKind = 'create' | 'drop' | 'export' | 'import'

export interface DatabasesPanelProps {
  c: DbController
}

export default function DatabasesPanel(props: DatabasesPanelProps) {
  const c = props.c
  const [dialog, setDialog] = createSignal<DialogKind | null>(null)
  const [target, setTarget] = createSignal('')
  const [name, setName] = textSignal('')
  const [charset, setCharset] = textSignal('utf8mb4')
  const [owner, setOwner] = textSignal('')
  const [path, setPath] = textSignal('')
  const [typed, setTyped] = textSignal('')
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)
  // PostgreSQL 备份三件套各自独立弹窗：备份、备份文件、恢复。
  const [backupDb, setBackupDb] = createSignal<string | null>(null)
  const [filesOpen, setFilesOpen] = createSignal(false)
  const [restoreOpen, setRestoreOpen] = createSignal(false)
  const [restoreFile, setRestoreFile] = createSignal<string | undefined>(undefined)

  const isPg = () => c.dbType() === 'postgres'
  const sorted = createMemo(() =>
    [...c.dbs()].sort((a, b) => {
      const sa = typeof a.size_bytes === 'number' ? a.size_bytes : null
      const sb = typeof b.size_bytes === 'number' ? b.size_bytes : null
      if (sa !== null && sb !== null && sa !== sb) return sb - sa
      if (sa !== null && sb === null) return -1
      if (sa === null && sb !== null) return 1
      return a.name.localeCompare(b.name, 'zh-CN')
    }),
  )
  const hasSize = () => c.dbs().some((db) => typeof db.size_bytes === 'number')

  function open(kind: DialogKind, dbName = ''): void {
    setDialog(kind)
    setTarget(dbName)
    setError(null)
    setTyped('')
    setBusy(false)
    if (kind === 'create') {
      setName('')
      setCharset('utf8mb4')
      setOwner('')
    } else if (kind === 'export') {
      setPath(`${dbName}-${stamp()}.sql`)
    } else if (kind === 'import') {
      setPath('')
    }
  }

  function close(): void {
    if (!busy()) setDialog(null)
  }

  function run(): void {
    const kind = dialog()
    if (!kind || busy()) return
    setBusy(true)
    setError(null)
    const instance = c.selected()
    let request: Promise<unknown>
    if (kind === 'create') {
      request = isPg()
        ? invokeDb(c.dbType(), 'createDatabase', { instance, name: name().trim(), ...(owner().trim() ? { owner: owner().trim() } : {}) })
        : invokeDb(c.dbType(), 'createDatabase', { instance, name: name().trim(), charset: charset() })
    } else if (kind === 'drop') {
      request = isPg()
        ? invokeDb(c.dbType(), 'dropDatabase', { instance, name: target(), confirm: true })
        : invokeDb(c.dbType(), 'dropDatabase', { instance, name: target(), confirm: true })
    } else if (kind === 'export') {
      request = invokeDb(c.dbType(), 'export', { instance, database: target(), file_path: path().trim() }, LONG_TIMEOUT_MS)
    } else {
      request = invokeDb(c.dbType(), 'import', { instance, database: target(), file_path: path().trim() }, LONG_TIMEOUT_MS)
    }
    request.then(
      (result: unknown) => {
        setBusy(false)
        setDialog(null)
        const data = (result ?? {}) as { name?: string; created?: boolean; file_path?: string; size_bytes?: number; database?: string }
        if (kind === 'create') {
          c.notify('ok', tt('dbAdmin.created', '数据库「{name}」{state}。', {
            name: data.name || name(),
            state: data.created === false ? tt('dbAdmin.existed', '已存在（未改动）') : tt('dbAdmin.createOk', '创建成功'),
          }))
        } else if (kind === 'drop') {
          c.notify('ok', tt('dbAdmin.dropped', '数据库「{name}」已删除。', { name: target() }))
        } else if (kind === 'export') {
          c.notify('ok', tt('dbAdmin.exported', '已导出到 {path}{size}。', {
            path: data.file_path || path(),
            size: typeof data.size_bytes === 'number' ? `（${fmtBytes(data.size_bytes)}）` : '',
          }))
        } else {
          c.notify('ok', tt('dbAdmin.imported', '已导入到「{db}」。', { db: data.database || target() }))
        }
        c.refreshDbs()
      },
      (err: unknown) => {
        setBusy(false)
        setError(err)
      },
    )
  }

  const canSubmit = (): boolean => {
    const kind = dialog()
    if (kind === 'create') return name().trim().length > 0
    if (kind === 'drop') return typed() === target()
    if (kind === 'export' || kind === 'import') return path().trim().length > 0 && target().length > 0
    return false
  }

  return (
    <section class="panel dbv-dbs-panel">
      <div class="panel-head">
        <span class="panel-title">{tt('dbAdmin.title', '数据库')}</span>
        <span class="panel-meta">
          <Show when={c.dbs().length > 0}>{tt('dbAdmin.count', '{n} 个库', { n: c.dbs().length })}</Show>
        </span>
      </div>
      <div class="dbv-db-toolbar">
        <button
          type="button"
          class="btn btn-ghost dbv-mini-btn"
          disabled={!c.selected()}
          onClick={() => open('create')}
        >
          {tt('dbAdmin.create', '新建数据库')}
        </button>
        <Show
          when={!isPg()}
          fallback={
            <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => setFilesOpen(true)}>
              {tt('dbAdmin.backupFiles', '备份文件')}
            </button>
          }
        >
          <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => open('import', sorted()[0]?.name ?? '')}>
            {tt('dbAdmin.import', '导入')}
          </button>
        </Show>
        <label class="field field-check dbv-sys-toggle">
          <input
            type="checkbox"
            checked={c.includeSystem()}
            onChange={(event) => c.setIncludeSystem(event.currentTarget.checked)}
          />
          <span>{tt('dbAdmin.includeSystem', '显示系统库')}</span>
        </label>
      </div>
      <div class="dbv-db-list">
        <Show when={c.dbError()}>
          <ErrorState
            compact
            title={tt('dbAdmin.loadFailed', '库列表读取失败')}
            message={c.dbError()}
            hint={dbHint(new Error(c.dbError()), c.dbType())}
            onRetry={() => c.refreshDbs()}
          />
        </Show>
        <Show when={!c.dbError()}>
          <Show
            when={c.selected()}
            fallback={<p class="dbv-hint">{tt('dbAdmin.pickConn', '先选择一个数据库连接，再浏览或新建数据库。')}</p>}
          >
          <Show
            when={c.dbLoaded()}
            fallback={<Loading inline label={tt('dbAdmin.loading', '正在读取数据库')} />}
          >
            <Show
              when={sorted().length > 0}
              fallback={
                <EmptyState
                  compact
                  title={tt('dbAdmin.empty', '没有可展示的数据库')}
                  description={tt('dbAdmin.emptyHint', '系统库默认被过滤；连接不可达时也会为空。可勾选「显示系统库」或新建一个库。')}
                  actionText={tt('dbAdmin.create', '新建数据库')}
                  onAction={() => open('create')}
                />
              }
            >
              <p class="dbv-db-note">
                {hasSize()
                  ? tt('dbAdmin.sizeNote', '按容量从大到小排列；容量来自数据库元数据（只读）。')
                  : tt('dbAdmin.noSizeNote', '当前连接未提供库容量统计，这里只列库名。')}
              </p>
              <ul class="dbv-db-rows" aria-label={tt('dbAdmin.listLabel', '数据库列表')}>
                <For each={sorted()}>
                  {(db: DatabaseInfo) => (
                    <li class={['dbv-db-row', { 'is-active': c.selectedDb() === db.name }]}>
                      {/* aria-pressed 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
                      <button
                        type="button"
                        class="dbv-db-main"
                        aria-pressed={c.selectedDb() === db.name ? 'true' : 'false'}
                        onClick={() => c.selectDb(db.name)}
                      >
                        <span class="dbv-db-name mono">{db.name}</span>
                        <Show when={hasSize()}>
                          <span class="dbv-db-size">
                            {typeof db.size_bytes === 'number' ? fmtBytes(db.size_bytes) : tt('unit.unsupported', '不支持')}
                          </span>
                        </Show>
                        <span class="dbv-db-op">{tt('dbAdmin.browse', '浏览表')}</span>
                      </button>
                      <div class="dbv-db-ops">
                        <Show
                          when={!isPg()}
                          fallback={
                            <>
                              <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => setBackupDb(db.name)}>
                                {tt('dbAdmin.backup', '备份')}
                              </button>
                              <button
                                type="button"
                                class="btn btn-ghost dbv-mini-btn"
                                onClick={() => {
                                  setRestoreFile(undefined)
                                  setRestoreOpen(true)
                                }}
                              >
                                {tt('dbAdmin.restore', '恢复')}
                              </button>
                            </>
                          }
                        >
                          <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => open('export', db.name)}>
                            {tt('dbAdmin.export', '导出')}
                          </button>
                        </Show>
                        <Show when={!SYSTEM_DBS[c.dbType()].includes(db.name)}>
                          <button
                            type="button"
                            class="btn btn-ghost dbv-mini-btn dbv-danger"
                            onClick={() => open('drop', db.name)}
                          >
                            {tt('dbAdmin.drop', '删除')}
                          </button>
                        </Show>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          </Show>
        </Show>
      </div>

      {/* 新建 / 删除 / 导出 / 导入共用弹窗：字段按操作切换，提交走真实方法。 */}
      <Modal
        open={dialog() !== null}
        title={
          dialog() === 'create'
            ? tt('dbAdmin.createTitle', '新建数据库（{engine}）', { engine: isPg() ? 'PostgreSQL' : 'MySQL' })
            : dialog() === 'drop'
              ? tt('dbAdmin.dropTitle', '删除数据库（{engine}）', { engine: isPg() ? 'PostgreSQL' : 'MySQL' })
              : dialog() === 'export'
                ? tt('dbAdmin.exportTitle', '导出数据库')
                : tt('dbAdmin.importTitle', '导入 SQL 文件')
        }
        size="sm"
        closeOnMask={!busy()}
        closeOnEsc={!busy()}
        onClose={close}
        footer={
          <>
            <button type="button" class="btn btn-ghost" disabled={busy()} onClick={close}>
              {tt('common.cancel', '取消')}
            </button>
            <button
              type="button"
              class={['btn', dialog() === 'drop' ? 'dbv-danger-btn btn-primary' : 'btn-primary']}
              disabled={busy() || !canSubmit()}
              onClick={run}
            >
              {busy()
                ? tt('common.processing', '处理中…')
                : dialog() === 'drop'
                  ? tt('dbAdmin.dropConfirm', '永久删除')
                  : tt('common.confirm', '确定')}
            </button>
          </>
        }
      >
        <div class="dbv-dialog">
          <Show when={dialog() === 'create'}>
            <Field label={tt('dbAdmin.name', '库名')} required help={isPg() ? tt('dbAdmin.nameHelpPg', '只允许字母、数字、下划线，1–63 位。') : tt('dbAdmin.nameHelp', '只允许字母、数字、下划线，1–64 位。')}>
              {(control) => (
                <input
                  id={control.id}
                  class="field-input mono"
                  value={name()}
                  placeholder="kore_app"
                  autocomplete="off"
                  onInput={(event) => setName(event.currentTarget.value)}
                />
              )}
            </Field>
            <Show
              when={!isPg()}
              fallback={
                <Field label={tt('dbAdmin.owner', '所有者（可选）')} help={tt('dbAdmin.ownerHelp', '留空由数据库决定；填写必须是已存在的角色。')}>
                  {(control) => (
                    <input
                      id={control.id}
                      class="field-input mono"
                      value={owner()}
                      placeholder={tt('dbAdmin.ownerPlaceholder', '已有的角色名')}
                      autocomplete="off"
                      onInput={(event) => setOwner(event.currentTarget.value)}
                    />
                  )}
                </Field>
              }
            >
              <Field label={tt('dbAdmin.charset', '字符集')} help={tt('dbAdmin.charsetHelp', '不确定就保持 utf8mb4：能存中文与 emoji。')}>
                {(control) => (
                  <select id={control.id} class="field-input" value={charset()} onChange={(event) => setCharset(event.currentTarget.value)}>
                    <option value="utf8mb4">utf8mb4（推荐）</option>
                    <option value="utf8">utf8</option>
                    <option value="latin1">latin1</option>
                  </select>
                )}
              </Field>
            </Show>
          </Show>

          <Show when={dialog() === 'drop'}>
            <p class="dbv-dialog-text">
              {tt('dbAdmin.dropText', '将删除数据库「{name}」及其全部数据，操作不可恢复。删除前请先备份。', { name: target() })}
            </p>
            <Field label={tt('dbAdmin.dropTyped', '要删除的库名：{name}（请手动输入）', { name: target() })} required>
              {(control) => (
                <input
                  id={control.id}
                  class="field-input mono"
                  value={typed()}
                  placeholder={target()}
                  autocomplete="off"
                  onInput={(event) => setTyped(event.currentTarget.value)}
                />
              )}
            </Field>
          </Show>

          <Show when={dialog() === 'export' || dialog() === 'import'}>
            <Show when={dialog() === 'import'}>
              <Field label={tt('dbAdmin.targetDb', '目标库')} required>
                {(control) => (
                  <select id={control.id} class="field-input" value={target()} onChange={(event) => setTarget(event.currentTarget.value)}>
                    <For each={c.dbs()}>{(db) => <option value={db.name}>{db.name}</option>}</For>
                  </select>
                )}
              </Field>
            </Show>
            <Field
              label={dialog() === 'export' ? tt('dbAdmin.exportPath', '目标文件') : tt('dbAdmin.importPath', 'SQL 文件')}
              required
              help={tt('dbAdmin.pathHelp', '相对路径落在插件的导出目录（默认 <状态目录>/exports，可用 KORE_DB_EXPORT_DIR 修改）。')}
            >
              {(control) => (
                <input
                  id={control.id}
                  class="field-input mono"
                  value={path()}
                  placeholder="kore_app-20260101-120000.sql"
                  autocomplete="off"
                  onInput={(event) => setPath(event.currentTarget.value)}
                />
              )}
            </Field>
          </Show>

          <Show when={error()}>
            <ErrorState
              compact
              title={tt('dbAdmin.opFailed', '操作失败')}
              message={errText(error())}
              hint={dbHint(error(), c.dbType())}
            />
          </Show>
        </div>
      </Modal>

      <Show when={backupDb()}>
        {(db) => <PgBackupDialog c={c} database={db()} onClose={() => setBackupDb(null)} />}
      </Show>
      <Show when={filesOpen()}>
        <PgBackupFilesDialog
          c={c}
          onClose={() => setFilesOpen(false)}
          onRestore={(file) => {
            setFilesOpen(false)
            setRestoreFile(file)
            setRestoreOpen(true)
          }}
        />
      </Show>
      <Show when={restoreOpen()}>
        <PgRestoreDialog c={c} preselect={restoreFile()} onClose={() => setRestoreOpen(false)} />
      </Show>
    </section>
  )
}

/** 本地文本输入状态（每个弹窗字段一个）。 */
function textSignal(initial: string) {
  return createSignal(initial)
}

/** 导出默认文件名的时间戳（YYYYMMDD-HHMMSS）。 */
function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}
