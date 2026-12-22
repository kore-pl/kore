// SQL 写入面板（折叠区）：写语句两级确认 —— 勾选「我已确认」，DDL 还须手打确认短语。
// 前端只判定 UI 形态（读语句引导去只读控制台），真正合法性由后端 exec 的白名单裁决；
// 错误原样展示 code + message 并给「怎么办」。
import { For, Show, createMemo, createSignal } from 'solid-js'
import { cellText, dbHint, errText, fmtInt, invokeDb, tt } from './api'
import type { DbController } from './useDb'
import type { ExecResult } from './types'

export interface ExecPanelProps {
  c: DbController
}

interface Preset {
  key: string
  label: string
  sql: string
  hint: string
}

/** 常用写语句预设（只做示例模板，不预填真实库表）。 */
function presets(engine: 'mysql' | 'postgres'): Preset[] {
  if (engine === 'postgres') {
    return [
      { key: 'insert', label: tt('exec.preset.insert', '新增一行'), sql: "INSERT INTO demo (name, created_at) VALUES ('示例', NOW()) RETURNING id", hint: tt('exec.hint.insertPg', '向 demo 表插入一行并回读新 id；把 demo 换成你的表名。') },
      { key: 'update', label: tt('exec.preset.update', '修改数据'), sql: "UPDATE demo SET name = '新值' WHERE id = 1 RETURNING id, name", hint: tt('exec.hint.updatePg', '务必带 WHERE 条件，否则会改掉整张表；RETURNING 可回读改后的值。') },
      { key: 'delete', label: tt('exec.preset.delete', '删除数据'), sql: 'DELETE FROM demo WHERE id = 1 RETURNING id', hint: tt('exec.hint.delete', '务必带 WHERE 条件，否则会删掉整张表。') },
      { key: 'create', label: tt('exec.preset.create', '新建表'), sql: 'CREATE TABLE demo (id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name VARCHAR(64))', hint: tt('exec.hint.create', '建表属于结构变更，需手打确认短语 CREATE TABLE。') },
      { key: 'drop', label: tt('exec.preset.drop', '删除表'), sql: 'DROP TABLE demo', hint: tt('exec.hint.drop', '不可回滚：删表前请确认已备份，需手打确认短语 DROP TABLE。') },
    ]
  }
  return [
    { key: 'insert', label: tt('exec.preset.insert', '新增一行'), sql: "INSERT INTO demo (name, created_at) VALUES ('示例', NOW())", hint: tt('exec.hint.insertMy', '向 demo 表插入一行；把 demo 换成你的表名。') },
    { key: 'update', label: tt('exec.preset.update', '修改数据'), sql: "UPDATE demo SET name = '新值' WHERE id = 1", hint: tt('exec.hint.updateMy', '务必带 WHERE 条件，否则会改掉整张表。') },
    { key: 'delete', label: tt('exec.preset.delete', '删除数据'), sql: 'DELETE FROM demo WHERE id = 1', hint: tt('exec.hint.delete', '务必带 WHERE 条件，否则会删掉整张表。') },
    { key: 'create', label: tt('exec.preset.create', '新建表'), sql: 'CREATE TABLE demo (id INT PRIMARY KEY, name VARCHAR(64))', hint: tt('exec.hint.create', '建表属于结构变更，需手打确认短语 CREATE TABLE。') },
    { key: 'drop', label: tt('exec.preset.drop', '删除表'), sql: 'DROP TABLE demo', hint: tt('exec.hint.drop', '不可回滚：删表前请确认已备份，需手打确认短语 DROP TABLE。') },
  ]
}

const READ_KINDS = new Set(['SELECT', 'SHOW', 'DESCRIBE', 'DESC', 'EXPLAIN', 'WITH', 'TABLE', 'VALUES'])
const DATA_KINDS = new Set(['INSERT', 'UPDATE', 'DELETE', 'REPLACE', 'MERGE'])
const DDL_KINDS = new Set([
  'DROP', 'TRUNCATE', 'ALTER', 'CREATE', 'RENAME', 'GRANT', 'REVOKE', 'FLUSH', 'SET',
  'ANALYZE', 'OPTIMIZE', 'REPAIR', 'CALL', 'REINDEX', 'CLUSTER', 'VACUUM', 'RESET', 'COMMENT',
])

interface Classified {
  kind: 'read' | 'data' | 'ddl' | 'unknown'
  phrase: string
}

/** 与后端 writeguard 同口径的前端形态判定（只决定 UI，不决定合法性）。 */
export function classify(sql: string, engine: 'mysql' | 'postgres'): Classified {
  const text = String(sql || '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(engine === 'postgres' ? /(^|\n)\s*--[^\n]*/g : /(^|\n)\s*(--[^\n]*|#[^\n]*)/g, ' ')
    .trim()
  const first = /^([a-zA-Z]+)/.exec(text)
  if (!first) return { kind: 'unknown', phrase: '' }
  const keyword = first[1].toUpperCase()
  if (READ_KINDS.has(keyword)) return { kind: 'read', phrase: keyword }
  const two = /^([a-zA-Z]+)\s+([a-zA-Z]+)/.exec(text)
  const phrase = two ? `${two[1]} ${two[2]}`.toUpperCase() : keyword
  if (DDL_KINDS.has(keyword)) return { kind: 'ddl', phrase }
  if (DATA_KINDS.has(keyword)) return { kind: 'data', phrase: keyword }
  return { kind: 'unknown', phrase: '' }
}

export default function ExecPanel(props: ExecPanelProps) {
  const c = props.c
  const engine = () => c.dbType()
  const [sql, setSql] = createSignal('')
  const [phrase, setPhrase] = createSignal('')
  const [confirmed, setConfirmed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal('')
  const [result, setResult] = createSignal<ExecResult | null>(null)
  const [open, setOpen] = createSignal(false)

  const classified = createMemo(() => classify(sql(), engine()))
  const note = createMemo(() => {
    const kind = classified()
    if (kind.kind === 'read') {
      return tt('exec.noteRead', '检测到读语句（{kw}）：请到上方只读 SQL 控制台执行，本面板不接读语句。', { kw: kind.phrase })
    }
    if (kind.kind === 'ddl') {
      return tt('exec.noteDdl', '检测到结构变更（{kw}）：勾选确认框并手打「{kw}」后才能执行。', { kw: kind.phrase })
    }
    if (kind.kind === 'data') {
      return engine() === 'postgres'
        ? tt('exec.noteDataPg', '检测到普通写入（{kw}）：勾选确认框即可执行；RETURNING 可回读受影响行。', { kw: kind.phrase })
        : tt('exec.noteData', '检测到普通写入（{kw}）：勾选确认框即可执行；务必带上 WHERE 条件。', { kw: kind.phrase })
    }
    return engine() === 'postgres'
      ? tt('exec.noteUnknownPg', '填入 INSERT / UPDATE / DELETE / MERGE 或结构变更语句，本面板会自动判断确认级别。')
      : tt('exec.noteUnknown', '填入 INSERT / UPDATE / DELETE / REPLACE 或结构变更语句，本面板会自动判断确认级别。')
  })

  function applyPreset(preset: Preset): void {
    setSql(preset.sql)
    setError('')
    const kind = classify(preset.sql, engine())
    if (kind.kind === 'ddl') setPhrase(kind.phrase)
  }

  function run(): void {
    if (busy()) return
    const text = sql().trim()
    const kind = classified()
    if (!text) {
      setError(tt('exec.empty', '请输入 SQL 后再执行'))
      return
    }
    if (kind.kind === 'read') {
      setError(tt('exec.readRejected', '这是读语句（{kw}）：请到上方只读 SQL 控制台执行', { kw: kind.phrase }))
      return
    }
    if (!confirmed()) {
      setError(tt('exec.needConfirm', '请先勾选「我已确认」；这是写操作，不可回滚'))
      return
    }
    if (kind.kind === 'ddl' && phrase().trim().toUpperCase() !== kind.phrase) {
      setError(tt('exec.needPhrase', '结构变更必须手打确认短语「{kw}」（大小写不敏感）', { kw: kind.phrase }))
      return
    }
    const params: Record<string, unknown> = {
      instance: c.selected(),
      sql: text,
      confirm: true,
      confirm_text: kind.kind === 'ddl' ? phrase().trim() : '',
    }
    if (engine() === 'postgres' && c.selectedDb()) params.database = c.selectedDb()
    setBusy(true)
    setError('')
    setResult(null)
    invokeDb<ExecResult>(engine(), 'exec', params).then(
      (data) => {
        setBusy(false)
        setResult(data ?? {})
        c.notify(
          'ok',
          tt('exec.done', '写入已执行：{kind}，影响行数 {rows}', {
            kind: data?.kind === 'ddl' ? tt('exec.ddlKind', '结构变更') : tt('exec.dataKind', '数据写入'),
            rows: data?.row_count ?? 0,
          }),
        )
      },
      (err: unknown) => {
        setBusy(false)
        setError(errText(err))
      },
    )
  }

  return (
    <section class="panel dbv-exec-panel">
      {/* aria-expanded 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
      <button
        type="button"
        class="dbv-collapse-head"
        aria-expanded={open() ? 'true' : 'false'}
        onClick={() => setOpen((value) => !value)}
      >
        <span class="panel-title">{tt('exec.title', 'SQL 写入（INSERT / UPDATE / 结构变更）')}</span>
        <span class="panel-meta">{tt('exec.subtitle', '两级确认 · 不可回滚')}</span>
        <span class="dbv-chevron" aria-hidden="true">
          {open() ? '▾' : '▸'}
        </span>
      </button>
      <Show when={open()}>
        <div class="dbv-exec-body">
          <p class="dbv-warn">
            {tt(
              'exec.warn',
              '写语句不可回滚：执行前请确认已备份。普通写入勾选确认即可；DROP / ALTER / CREATE 等结构变更还须手打确认短语（如 DROP TABLE）。读语句请用上方只读控制台。',
            )}
          </p>
          <div class="dbv-presets" role="group" aria-label={tt('exec.presets', '常用写语句示例')}>
            <span class="dbv-field-label">{tt('exec.presets', '常用示例：')}</span>
            <For each={presets(engine())}>
              {(preset) => (
                <button type="button" class="btn btn-ghost dbv-mini-btn" title={preset.hint} onClick={() => applyPreset(preset)}>
                  {preset.label}
                </button>
              )}
            </For>
          </div>
          <label class="dbv-field">
            <span class="dbv-field-label">{tt('exec.sqlLabel', 'SQL（单条写语句）')}</span>
            <textarea
              class="field-input dbv-textarea mono"
              rows={5}
              spellcheck={false}
              placeholder={
                engine() === 'postgres'
                  ? "INSERT INTO demo (name) VALUES ('示例') RETURNING id"
                  : "INSERT INTO demo (name) VALUES ('示例')"
              }
              value={sql()}
              onInput={(event) => setSql(event.currentTarget.value)}
            />
          </label>
          <label class="field field-check dbv-check">
            <input type="checkbox" checked={confirmed()} onChange={(event) => setConfirmed(event.currentTarget.checked)} />
            <span>{tt('exec.confirmCheck', '我已确认：知道这条语句会改数据且不可回滚')}</span>
          </label>
          <Show when={classified().kind === 'ddl'}>
            <label class="dbv-field">
              <span class="dbv-field-label">{tt('exec.phraseLabel', '确认短语（结构变更必填）')}</span>
              <input
                class="field-input mono"
                value={phrase()}
                placeholder={classified().phrase || 'DROP TABLE'}
                autocomplete="off"
                onInput={(event) => setPhrase(event.currentTarget.value)}
              />
            </label>
          </Show>
          <p class="dbv-hint" aria-live="polite">
            {note()}
          </p>
          <div class="dbv-sql-ops">
            <button type="button" class="btn btn-primary dbv-danger-btn" disabled={busy()} onClick={run}>
              {busy() ? tt('common.processing', '处理中…') : tt('exec.run', '执行写入')}
            </button>
            <Show when={busy()}>
              <span class="dbv-muted" role="status">
                {tt('exec.running', '执行中…')}
              </span>
            </Show>
          </div>
          <Show when={error()}>
            <p class="dbv-notice is-warn" role="alert">
              {error()} {tt('exec.howto', '怎么办：')}
              {dbHint(new Error(error()), engine())}
            </p>
          </Show>
          <Show when={result()}>
            {(data) => (
              <div class="dbv-exec-result">
                <p class="dbv-notice is-ok">
                  {tt('exec.resultSummary', '执行完成：{kind} · 目标 {target} · 影响行数 {rows}', {
                    kind: data().kind === 'ddl' ? tt('exec.ddlKind', '结构变更') : tt('exec.dataKind', '数据写入'),
                    target: data().instance || c.selected(),
                    rows: fmtInt(data().row_count),
                  })}
                </p>
                <Show when={(data().columns ?? []).length > 0}>
                  <div class="dbv-result-scroll">
                    <table class="dbv-result-table">
                      <thead>
                        <tr>
                          <For each={data().columns ?? []}>{(col) => <th scope="col">{col}</th>}</For>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={data().rows ?? []}>
                          {(row) => (
                            <tr>
                              <For each={data().columns ?? []}>
                                {(col) => <td>{cellText(row?.[col])}</td>}
                              </For>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </Show>
              </div>
            )}
          </Show>
        </div>
      </Show>
    </section>
  )
}
