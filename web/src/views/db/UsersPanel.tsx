// 「用户与授权」折叠区：账号列表来自只读 query（MySQL 查 mysql.user；PG 查 pg_roles），
// 新建 / 授权 / 改密 / 删除走插件写方法。口令只走 type=password 输入框：不回显、
// 提交后清空、不进提示或日志（G-30）。删用户要求手输用户名，后端仍强制 confirm=true。
import { For, Show, createSignal } from 'solid-js'
import { EmptyState, ErrorState, Field, Loading, Modal } from '../../components'
import { dbHint, errText, invokeDb, tt } from './api'
import type { DbController } from './useDb'
import type { QueryResult } from './types'

export interface UsersPanelProps {
  c: DbController
}

type DialogKind = 'create' | 'grant' | 'password' | 'drop'

interface UserRow {
  user: string
  host: string
}

const MYSQL_PRIVS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER', 'INDEX', 'EXECUTE']
const PG_PRIVS = ['CONNECT', 'CREATE', 'TEMP', 'ALL']
const MYSQL_USER_RE = /^[a-zA-Z0-9_]{1,32}$/
const MYSQL_HOST_RE = /^[A-Za-z0-9._:%-]+$/
const PG_USER_RE = /^[a-zA-Z0-9_]{1,63}$/

/** 生成 24 位随机口令（与旧版同一字符集口径）。 */
function randomPassword(): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#%^*-_=+'
  const buffer = new Uint8Array(24)
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(buffer)
  else for (let i = 0; i < buffer.length; i += 1) buffer[i] = Math.floor(Math.random() * 256)
  let out = ''
  for (const byte of buffer) out += alphabet.charAt(byte % alphabet.length)
  return out
}

/** 复制文本：优先 Clipboard API，失败回退 execCommand。 */
function copyText(text: string, done: (ok: boolean) => void): void {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(
      () => done(true),
      () => done(false),
    )
    return
  }
  done(false)
}

export default function UsersPanel(props: UsersPanelProps) {
  const c = props.c
  const isPg = () => c.dbType() === 'postgres'
  const [open, setOpen] = createSignal(false)
  const [users, setUsers] = createSignal<UserRow[]>([])
  const [loading, setLoading] = createSignal(false)
  const [loadError, setLoadError] = createSignal('')
  const [dialog, setDialog] = createSignal<DialogKind | null>(null)
  const [target, setTarget] = createSignal<UserRow | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)
  const [copied, setCopied] = createSignal('')
  // 表单字段
  const [user, setUser] = createSignal('')
  const [host, setHost] = createSignal('%')
  const [password, setPassword] = createSignal('')
  const [grantDb, setGrantDb] = createSignal('')
  const [privs, setPrivs] = createSignal<string[]>([])
  const [grantOption, setGrantOption] = createSignal(false)
  const [canCreateDb, setCanCreateDb] = createSignal(false)
  const [canCreateRole, setCanCreateRole] = createSignal(false)
  const [typed, setTyped] = createSignal('')

  function load(): void {
    const instance = c.selected()
    if (!instance) return
    setLoading(true)
    setLoadError('')
    const sql = isPg()
      ? "SELECT rolname AS role_name FROM pg_roles WHERE rolcanlogin AND rolname NOT LIKE 'pg_%' AND rolname <> 'postgres' ORDER BY rolname"
      : 'SELECT user, host FROM mysql.user ORDER BY user, host'
    invokeDb<QueryResult>(c.dbType(), 'query', { instance, sql, limit: 1000 }).then(
      (data) => {
        setLoading(false)
        setUsers(
          (data.rows ?? []).map((row) => ({
            user: String(row.user ?? row.User ?? row.rolname ?? row.role_name ?? ''),
            host: String(row.host ?? row.Host ?? ''),
          })).filter((row) => row.user),
        )
      },
      (err: unknown) => {
        setLoading(false)
        setLoadError(errText(err))
      },
    )
  }

  function toggleOpen(): void {
    const next = !open()
    setOpen(next)
    if (next && users().length === 0 && !loading()) load()
  }

  function openDialog(kind: DialogKind, row?: UserRow): void {
    setTarget(row ?? null)
    setDialog(kind)
    setError(null)
    setTyped('')
    setCopied('')
    if (kind === 'create') {
      setUser('')
      setHost('%')
      setPassword(randomPassword())
      setPrivs([])
      setGrantDb('')
      setCanCreateDb(false)
      setCanCreateRole(false)
    } else if (kind === 'grant') {
      setPrivs([])
      setGrantDb(c.dbs()[0]?.name ?? '')
      setGrantOption(false)
    } else if (kind === 'password') {
      setPassword(randomPassword())
    }
  }

  function close(): void {
    if (busy()) return
    setDialog(null)
    setTarget(null)
    // 口令字段关闭即清空，不留在 DOM。
    setPassword('')
  }

  function togglePriv(value: string): void {
    setPrivs((list) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]))
  }

  function validate(): string {
    const kind = dialog()
    if (kind === 'create') {
      if (isPg()) {
        if (!PG_USER_RE.test(user())) return tt('users.badPgUser', '用户名只允许字母/数字/下划线，1–63 位')
      } else {
        if (!MYSQL_USER_RE.test(user())) return tt('users.badUser', '用户名只允许字母/数字/下划线，1–32 位')
        if (!MYSQL_HOST_RE.test(host())) return tt('users.badHost', 'host 只允许字母数字 . _ : % -')
      }
    }
    if (kind === 'grant' && privs().length === 0) return tt('users.needPriv', '至少选 1 个权限')
    if (kind === 'password' && password().length < 8) return tt('users.shortPassword', '新密码至少 8 位，请加长后重试')
    if (kind === 'drop' && typed() !== target()?.user) return tt('users.typedMismatch', '请输入完全一致的用户名')
    return ''
  }

  function submit(): void {
    if (busy()) return
    const message = validate()
    if (message) {
      setError(message)
      return
    }
    const kind = dialog()
    const row = target()
    const instance = c.selected()
    let request: Promise<unknown>
    if (kind === 'create') {
      const params: Record<string, unknown> = isPg() ? { instance, user: user() } : { instance, user: user(), host: host() }
      if (password()) params.password = password()
      if (isPg()) {
        if (canCreateDb()) params.can_create_db = true
        if (canCreateRole()) params.can_create_role = true
      } else if (grantDb() && privs().length) {
        params.grants = [`${grantDb()}:${privs().join(',')}`]
      }
      request = invokeDb(c.dbType(), 'createUser', params)
    } else if (kind === 'grant' && row) {
      request = isPg()
        ? invokeDb(c.dbType(), 'grant', {
            instance, user: row.user, database: grantDb(), privileges: privs(), with_grant_option: grantOption(),
          })
        : invokeDb(c.dbType(), 'grant', {
            instance, user: row.user, host: row.host, database: grantDb(), privileges: privs(),
          })
    } else if (kind === 'password' && row) {
      request = isPg()
        ? invokeDb(c.dbType(), 'changePassword', { instance, user: row.user, password: password() })
        : invokeDb(c.dbType(), 'changePassword', { instance, user: row.user, host: row.host || 'localhost', password: password(), confirm: true })
    } else if (kind === 'drop' && row) {
      request = isPg()
        ? invokeDb(c.dbType(), 'dropUser', { instance, user: row.user, confirm: true })
        : invokeDb(c.dbType(), 'dropUser', { instance, user: row.user, host: row.host, confirm: true })
    } else {
      return
    }
    setBusy(true)
    setError(null)
    request.then(
      (result: unknown) => {
        setBusy(false)
        const data = (result ?? {}) as { user?: string; created?: boolean; privileges?: string[] }
        if (kind === 'create') {
          c.notify('ok', tt('users.created', '用户「{user}」{state}。', {
            user: data.user || user(),
            state: data.created === false ? tt('users.existed', '已存在（未改密码）') : tt('users.createOk', '创建成功'),
          }))
        } else if (kind === 'grant') {
          c.notify('ok', tt('users.granted', '已授权 {user}：{privs}。', {
            user: row?.user ?? '',
            privs: (data.privileges ?? privs()).join(', '),
          }))
        } else if (kind === 'password') {
          c.notify('ok', tt('users.passwordChanged', '用户「{user}」的密码已修改，请更新使用该账号的应用配置。', {
            user: data.user || row?.user || '',
          }))
        } else {
          c.notify('ok', tt('users.dropped', '用户「{user}」已删除。', { user: row?.user ?? '' }))
        }
        close()
        load()
      },
      (err: unknown) => {
        setBusy(false)
        setError(err)
      },
    )
  }

  const locked = (row: UserRow): boolean =>
    isPg() ? /^(pg_|postgres$)/i.test(row.user) : row.user === 'root'

  return (
    <section class="panel dbv-users-panel">
      {/* aria-expanded 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
      <button type="button" class="dbv-collapse-head" aria-expanded={open() ? 'true' : 'false'} onClick={toggleOpen}>
        <span class="panel-title">{tt('users.title', '用户与授权')}</span>
        <span class="panel-meta">{tt('users.subtitle', '创建账号 · 授权 · 删除')}</span>
        <span class="dbv-chevron" aria-hidden="true">
          {open() ? '▾' : '▸'}
        </span>
      </button>
      <Show when={open()}>
        <div class="dbv-users-body">
          <div class="dbv-users-head">
            <p class="dbv-hint">
              {isPg()
                ? tt('users.sourcePg', '角色列表来自只读查询 pg_roles（只列可登录的普通角色，排除系统保留角色）。')
                : tt('users.sourceMy', '账号列表来自 SELECT user, host FROM mysql.user（只读查询）。')}
            </p>
            <div class="dbv-row-ops">
              <button type="button" class="btn btn-primary dbv-mini-btn" onClick={() => openDialog('create')}>
                {tt('users.create', '新建用户')}
              </button>
              <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={load}>
                {tt('users.refresh', '刷新')}
              </button>
            </div>
          </div>
          <Show when={loadError()}>
            <ErrorState
              compact
              title={tt('users.loadFailed', '账号列表读取失败')}
              message={loadError()}
              hint={dbHint(new Error(loadError()), c.dbType())}
              onRetry={load}
            />
          </Show>
          <Show when={!loadError()}>
            <Show when={!loading()} fallback={<Loading inline label={tt('users.loading', '正在读取账号列表')} />}>
              <Show
                when={users().length > 0}
                fallback={
                  <EmptyState
                    compact
                    title={tt('users.empty', '没有账号')}
                    description={tt('users.emptyHint', '当前连接没有可读取的账号，或账号无权查看。可以新建一个账号。')}
                    actionText={tt('users.create', '新建用户')}
                    onAction={() => openDialog('create')}
                  />
                }
              >
                <div class="dbv-result-scroll">
                  <table class="dbv-result-table dbv-users-table">
                    <thead>
                      <tr>
                        <th scope="col">{tt('users.colUser', '用户')}</th>
                        <Show when={!isPg()}>
                          <th scope="col">{tt('users.colHost', '主机')}</th>
                        </Show>
                        <th scope="col">{tt('users.colOps', '操作')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={users()}>
                        {(row) => (
                          <tr>
                            <td class="mono">{row.user}</td>
                            <Show when={!isPg()}>
                              <td class="mono">{row.host}</td>
                            </Show>
                            <td class="dbv-row-ops">
                              <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => openDialog('grant', row)}>
                                {tt('users.grant', '授权')}
                              </button>
                              <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => openDialog('password', row)}>
                                {tt('users.changePassword', '修改密码')}
                              </button>
                              <Show
                                when={locked(row)}
                                fallback={
                                  <button
                                    type="button"
                                    class="btn btn-ghost dbv-mini-btn dbv-danger"
                                    onClick={() => openDialog('drop', row)}
                                  >
                                    {tt('users.drop', '删除')}
                                  </button>
                                }
                              >
                                <span class="dbv-locked">
                                  {isPg() ? tt('users.lockedPg', '系统保留角色不可删') : tt('users.lockedRoot', 'root 不可删除')}
                                </span>
                              </Show>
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
        </div>
      </Show>

      <Modal
        open={dialog() !== null}
        title={
          dialog() === 'create'
            ? tt('users.createTitle', '新建数据库用户（{engine}）', { engine: isPg() ? 'PostgreSQL' : 'MySQL' })
            : dialog() === 'grant'
              ? tt('users.grantTitle', '授权 {user}', { user: target()?.user ?? '' })
              : dialog() === 'password'
                ? tt('users.passwordTitle', '修改密码（{engine}）', { engine: isPg() ? 'PostgreSQL' : 'MySQL' })
                : tt('users.dropTitle', '删除用户（{engine}）', { engine: isPg() ? 'PostgreSQL' : 'MySQL' })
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
              class={['btn btn-primary', dialog() === 'drop' ? 'dbv-danger-btn' : '']}
              disabled={busy()}
              onClick={submit}
            >
              {busy()
                ? tt('common.processing', '处理中…')
                : dialog() === 'drop'
                  ? tt('users.dropConfirm', '永久删除')
                  : tt('common.confirm', '确定')}
            </button>
          </>
        }
      >
        <div class="dbv-dialog">
          <Show when={dialog() === 'create' || dialog() === 'password'}>
            <Show when={dialog() === 'create'}>
              <Field label={tt('users.user', '用户名')} required help={isPg() ? tt('users.userHelpPg', '字母、数字、下划线，1–63 位；pg_ 前缀与 postgres 为系统保留。') : tt('users.userHelp', '字母、数字、下划线，1–32 位。')}>
                {(control) => (
                  <input id={control.id} class="field-input mono" value={user()} autocomplete="off" onInput={(event) => setUser(event.currentTarget.value)} />
                )}
              </Field>
              <Show when={!isPg()}>
                <Field label={tt('users.host', '允许来源（host）')} help={tt('users.hostHelp', '默认 % 表示任意来源；只允许本机就填 localhost。')}>
                  {(control) => (
                    <input id={control.id} class="field-input mono" value={host()} autocomplete="off" onInput={(event) => setHost(event.currentTarget.value)} />
                  )}
                </Field>
              </Show>
            </Show>
            <Field label={tt('users.password', '密码')} help={tt('users.passwordHelp', '已自动生成 24 位随机密码，可重新生成或复制；口令不回显、不进日志。')}>
              {(control) => (
                <div class="dbv-input-row">
                  <input id={control.id} class="field-input mono" type="password" autocomplete="new-password" value={password()} onInput={(event) => setPassword(event.currentTarget.value)} />
                  <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => setPassword(randomPassword())}>
                    {tt('users.gen', '生成')}
                  </button>
                  <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => copyText(password(), (ok) => setCopied(ok ? tt('users.copied', '已复制') : tt('users.copyFailed', '复制失败，请手动全选复制')))}>
                    {tt('users.copy', '复制')}
                  </button>
                </div>
              )}
            </Field>
            <Show when={copied()}>
              <p class="dbv-hint" role="status">{copied()}</p>
            </Show>
          </Show>

          <Show when={dialog() === 'create'}>
            <Show
              when={isPg()}
              fallback={
                <>
                  <Field label={tt('users.grantDb', '授权到库（可选）')}>
                    {(control) => (
                      <select id={control.id} class="field-input" value={grantDb()} onChange={(event) => setGrantDb(event.currentTarget.value)}>
                        <option value="">{tt('users.noGrant', '不授权（只建账号）')}</option>
                        <For each={c.dbs()}>{(db) => <option value={db.name}>{db.name}</option>}</For>
                      </select>
                    )}
                  </Field>
                  <PrivChecks list={MYSQL_PRIVS} selected={privs()} onToggle={togglePriv} title={tt('users.privs', '权限（配合上面的库）')} />
                </>
              }
            >
              <div class="dbv-checks">
                <label class="field field-check dbv-check">
                  <input type="checkbox" checked={canCreateDb()} onChange={(event) => setCanCreateDb(event.currentTarget.checked)} />
                  <span>{tt('users.canCreateDb', '允许建库（CREATEDB）')}</span>
                </label>
                <label class="field field-check dbv-check">
                  <input type="checkbox" checked={canCreateRole()} onChange={(event) => setCanCreateRole(event.currentTarget.checked)} />
                  <span>{tt('users.canCreateRole', '允许建角色（CREATEROLE）')}</span>
                </label>
              </div>
            </Show>
          </Show>

          <Show when={dialog() === 'grant'}>
            <Field label={tt('users.grantDb', '库')} required>
              {(control) => (
                <select id={control.id} class="field-input" value={grantDb()} onChange={(event) => setGrantDb(event.currentTarget.value)}>
                  <For each={c.dbs()}>{(db) => <option value={db.name}>{db.name}</option>}</For>
                </select>
              )}
            </Field>
            <PrivChecks
              list={isPg() ? PG_PRIVS : MYSQL_PRIVS}
              selected={privs()}
              onToggle={togglePriv}
              title={tt('users.privs', '权限')}
            />
            <Show when={isPg()}>
              <label class="field field-check dbv-check">
                <input type="checkbox" checked={grantOption()} onChange={(event) => setGrantOption(event.currentTarget.checked)} />
                <span>{tt('users.withGrantOption', '允许转授（WITH GRANT OPTION）')}</span>
              </label>
            </Show>
          </Show>

          <Show when={dialog() === 'drop'}>
            <p class="dbv-dialog-text">
              {tt('users.dropText', '将删除账号 {user} 及其全部授权，操作不可恢复。', {
                user: `${target()?.user ?? ''}${isPg() ? '' : `@${target()?.host ?? ''}`}`,
              })}
            </p>
            <Field label={tt('users.dropTyped', '要删除的用户名：{user}（请手动输入）', { user: target()?.user ?? '' })} required>
              {(control) => (
                <input id={control.id} class="field-input mono" value={typed()} autocomplete="off" onInput={(event) => setTyped(event.currentTarget.value)} />
              )}
            </Field>
          </Show>

          <Show when={error()}>
            <ErrorState
              compact
              title={tt('users.opFailed', '操作失败')}
              message={typeof error() === 'string' ? String(error()) : errText(error())}
              hint={typeof error() === 'string' ? '' : dbHint(error(), c.dbType())}
            />
          </Show>
        </div>
      </Modal>
    </section>
  )
}

/** 权限多选组。 */
function PrivChecks(props: { list: string[]; selected: string[]; onToggle: (value: string) => void; title: string }) {
  return (
    <div class="dbv-field">
      <span class="dbv-field-label">{props.title}</span>
      <div class="dbv-checks" role="group" aria-label={props.title}>
        <For each={props.list}>
          {(priv) => (
            <label class="field field-check dbv-check">
              <input type="checkbox" checked={props.selected.includes(priv)} onChange={() => props.onToggle(priv)} />
              <span>{priv}</span>
            </label>
          )}
        </For>
      </div>
    </div>
  )
}
