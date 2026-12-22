// 数据 tab：筛选 / 排序 / 分页 + 行增删改（写操作两级确认由后端裁决）。
// 桌面端是表格；≤640px 由 CSS 把同一张表转成卡片（td::before 读 data-label），不做 JS 宽度分支。
import { For, Show, createSignal } from 'solid-js'
import { EmptyState, ErrorState, Loading, Modal } from '../../components'
import { cellText, controlKind, fmtInt, tt } from './api'
import type { TablesController } from './useTables'
import { PAGE_SIZES } from './useTables'
import type { Row } from './types'

const OPS = ['=', '!=', '>', '>=', '<', '<=', 'LIKE', 'IS NULL', 'IS NOT NULL']

export interface RowsTabProps {
  c: TablesController
}

export default function RowsTab(props: RowsTabProps) {
  const c = props.c
  const [editing, setEditing] = createSignal<{ mode: 'insert' | 'edit'; row?: Row } | null>(null)
  const [deleting, setDeleting] = createSignal<Row | null>(null)

  const totalPages = () => Math.max(1, Math.ceil(c.count() / c.pageSize()))

  return (
    <div class="kdbx-rows">
      <div class="kdbx-filter">
        <div class="kdbx-filter-row">
          <button type="button" class="btn btn-ghost" onClick={() => c.addFilter()}>
            {tt('rows.addFilter', '+ 筛选条件')}
          </button>
          <Show when={c.filters().length > 0}>
            <button type="button" class="btn btn-primary" onClick={() => c.applyFilters()}>
              {tt('rows.apply', '应用筛选')}
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => c.clearFilters()}>
              {tt('rows.clear', '清空')}
            </button>
          </Show>
        </div>
        <For each={c.filters()}>
          {(filter, index) => (
            <div class="kdbx-filter-row">
              <select
                class="field-input"
                aria-label={tt('rows.filterColumn', '筛选列')}
                value={filter.column}
                onChange={(event) => c.updateFilter(index(), { column: event.currentTarget.value })}
              >
                <For each={c.columnsMeta()}>{(col) => <option value={col.name}>{col.name}</option>}</For>
              </select>
              <select
                class="field-input"
                aria-label={tt('rows.filterOp', '比较方式')}
                value={filter.op}
                onChange={(event) => c.updateFilter(index(), { op: event.currentTarget.value })}
              >
                <For each={OPS}>{(op) => <option value={op}>{op}</option>}</For>
              </select>
              <Show when={filter.op !== 'IS NULL' && filter.op !== 'IS NOT NULL'}>
                <input
                  class="field-input"
                  aria-label={tt('rows.filterValue', '筛选值')}
                  placeholder={tt('rows.filterValue', '值')}
                  value={filter.value}
                  onInput={(event) => c.updateFilter(index(), { value: event.currentTarget.value })}
                />
              </Show>
              <button
                type="button"
                class="btn btn-ghost"
                aria-label={tt('rows.removeFilter', '移除条件')}
                onClick={() => c.removeFilter(index())}
              >
                ✕
              </button>
            </div>
          )}
        </For>
      </div>

      <Show when={c.rowsError()}>
        <ErrorState
          compact
          title={tt('rows.loadFailed', '数据读取失败')}
          message={c.rowsError()}
          hint={tt('rows.loadHint', '确认连接可用、表名正确，或减少筛选条件后重试。')}
          onRetry={() => c.loadRows()}
        />
      </Show>
      <Show when={!c.rowsError()}>
        <Show when={!c.rowsBusy()} fallback={<Loading inline label={tt('rows.loading', '正在加载数据')} />}>
          <Show
            when={c.rows().length > 0}
            fallback={
              <EmptyState
                compact
                title={tt('rows.empty', '没有数据')}
                description={tt('rows.emptyHint', '当前筛选条件下没有行；可以清空筛选，或新增一行。')}
                actionText={tt('rows.addRow', '+ 新增行')}
                onAction={() => setEditing({ mode: 'insert' })}
              />
            }
          >
            <div class="kdbx-wrap">
              <table class="kdbx-grid">
                <thead>
                  <tr>
                    <th scope="col">{tt('rows.ops', '操作')}</th>
                    <For each={c.columns()}>
                      {(col) => {
                        const dir = () => c.order().find((item) => item.column === col)?.direction ?? ''
                        return (
                          <th
                            scope="col"
                            class={dir() === 'asc' ? 'sort-asc' : dir() === 'desc' ? 'sort-desc' : undefined}
                            aria-sort={dir() === 'asc' ? 'ascending' : dir() === 'desc' ? 'descending' : 'none'}
                          >
                            <button type="button" class="kdbx-sort" onClick={() => c.toggleOrder(col)}>
                              {col}
                            </button>
                          </th>
                        )
                      }}
                    </For>
                  </tr>
                </thead>
                <tbody>
                  <For each={c.rows()}>
                    {(row) => (
                      <tr>
                        <td class="kdbx-row-ops" data-label={tt('rows.ops', '操作')}>
                          <button type="button" class="btn btn-ghost" onClick={() => setEditing({ mode: 'edit', row })}>
                            {tt('rows.edit', '编辑')}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost kdbx-danger"
                            disabled={c.primaryKey().length === 0}
                            title={c.primaryKey().length === 0 ? tt('rows.noPk', '该表没有主键，无法安全删除单行。') : undefined}
                            onClick={() => setDeleting(row)}
                          >
                            {tt('rows.delete', '删除')}
                          </button>
                        </td>
                        <For each={c.columns()}>
                          {(col) => {
                            const value = row[col]
                            return (
                              <td
                                data-label={col}
                                class={value === null || value === undefined ? 'cell-null' : typeof value === 'number' ? 'cell-num' : undefined}
                              >
                                {cellText(value)}
                              </td>
                            )
                          }}
                        </For>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
            <div class="kdbx-ops-row">
              <button type="button" class="btn btn-primary" onClick={() => setEditing({ mode: 'insert' })}>
                {tt('rows.addRow', '+ 新增行')}
              </button>
            </div>
          </Show>

          <div class="kdbx-pager">
            <span class="muted">
              {tt('rows.total', '共 {x} 行', { x: fmtInt(c.count()) })}
              {c.truncated() ? ` · ${tt('rows.more', '还有更多')}` : ''}
            </span>
            <button type="button" class="btn btn-ghost" disabled={c.page() <= 1} onClick={() => c.setPage(c.page() - 1)}>
              ‹ {tt('rows.prev', '上一页')}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              disabled={c.page() >= totalPages()}
              onClick={() => c.setPage(c.page() + 1)}
            >
              {tt('rows.next', '下一页')} ›
            </button>
            <select
              class="field-input kdbx-page-size"
              aria-label={tt('rows.perPage', '每页行数')}
              value={String(c.pageSize())}
              onChange={(event) => c.setPageSize(Number(event.currentTarget.value) || 20)}
            >
              <For each={PAGE_SIZES}>{(size) => <option value={String(size)}>{tt('rows.perPageN', '每页 {x} 行', { x: size })}</option>}</For>
            </select>
            <span class="muted">{c.page()} / {totalPages()}</span>
          </div>
        </Show>
      </Show>

      <Show when={editing()}>
        {(edit) => (
          <RowForm
            c={c}
            mode={edit().mode}
            row={edit().row}
            onClose={() => setEditing(null)}
          />
        )}
      </Show>

      <Show when={deleting()}>
        {(row) => <DeleteDialog c={c} row={row()} onClose={() => setDeleting(null)} />}
      </Show>
    </div>
  )
}

/** 行编辑表单：按 describeTable 的列类型给控件；自增列不提交，编辑时主键只读。 */
function RowForm(props: {
  c: TablesController
  mode: 'insert' | 'edit'
  row?: Row
  onClose: () => void
}) {
  const c = props.c
  const pk = c.primaryKey()
  const columns = c.columnsMeta()
  const initial = new Map(
    columns.map((col) => {
      const raw = props.row ? props.row[col.name] : ''
      const isNull = props.row ? props.row[col.name] === null || props.row[col.name] === undefined : false
      const kind = controlKind(col.dataType)
      const text =
        raw === null || raw === undefined
          ? ''
          : kind === 'date'
            ? String(raw).replace('T', ' ').slice(0, 19)
            : cellText(raw)
      return [col.name, { text, isNull }]
    }),
  )
  const [draft, setDraft] = createSignal(initial)
  const [busy, setBusy] = createSignal(false)

  // 结构未读到时不渲染空表单：没有列名就无法安全地构造提交参数。
  if (columns.length === 0) {
    return (
      <div
        class="kdbx-overlay"
        role="presentation"
        onClick={(event) => {
          if (event.target === event.currentTarget) props.onClose()
        }}
      >
        <div class="kdbx-modal" role="alertdialog" aria-modal="true" aria-label={tt('form.noSchemaTitle', '尚未读到表结构')}>
          <h3>{tt('form.noSchemaTitle', '尚未读到表结构')}</h3>
          <p class="kdbx-dialog-text">
            {tt('form.noSchemaText', '读取表结构后才能安全地新增 / 编辑行；请稍后重试，或先刷新表结构。')}
          </p>
          <div class="kdbx-form-actions">
            <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
              {tt('common.cancel', '取消')}
            </button>
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => {
                c.reloadSchema()
                props.onClose()
              }}
            >
              {tt('form.reloadSchema', '重新读取结构')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  function patch(name: string, next: { text?: string; isNull?: boolean }): void {
    setDraft((current) => {
      const copy = new Map(current)
      copy.set(name, { ...(copy.get(name) ?? { text: '', isNull: false }), ...next })
      return copy
    })
  }

  async function submit(): Promise<void> {
    if (busy()) return
    setBusy(true)
    const values: Array<{ column: string; text: string; isNull: boolean }> = []
    for (const col of columns) {
      const item = draft().get(col.name) ?? { text: '', isNull: false }
      if (col.auto) continue
      if (props.mode === 'edit' && pk.includes(col.name)) continue
      // 新增行：留空且未勾 NULL → 不提交，让数据库套用自己的默认值。
      if (props.mode === 'insert' && !item.isNull && item.text === '') continue
      values.push({ column: col.name, text: item.text, isNull: item.isNull })
    }
    const ok =
      props.mode === 'insert'
        ? await c.insertRow(values)
        : await c.updateRow(props.row as Row, values)
    setBusy(false)
    if (ok) props.onClose()
  }

  return (
    <div class="kdbx-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) props.onClose() }}>
      <div class="kdbx-modal" role="dialog" aria-modal="true" aria-label={props.mode === 'insert' ? tt('form.insertTitle', '新增行') : tt('form.editTitle', '编辑行')}>
        <h3>{props.mode === 'insert' ? tt('form.insertTitle', '新增行') : tt('form.editTitle', '编辑行')}</h3>
        <div class="kdbx-form">
          <For each={columns}>
            {(col) => {
              const item = () => draft().get(col.name) ?? { text: '', isNull: false }
              const disabled = () => col.auto || (props.mode === 'edit' && pk.includes(col.name))
              const kind = controlKind(col.dataType)
              return (
                <div class="kdbx-form-row">
                  <label for={`kdbx-field-${col.name}`}>
                    {col.name}
                    <Show when={pk.includes(col.name)}>
                      <span class="kdbx-pk">{tt('form.pk', '主键')}</span>
                    </Show>
                    <Show when={col.auto}>
                      <span class="kdbx-pk">{tt('form.auto', '自动生成')}</span>
                    </Show>
                  </label>
                  <Show
                    when={!disabled()}
                    fallback={
                      <input id={`kdbx-field-${col.name}`} class="field-input" value={item().text} disabled placeholder={tt('form.autoPlaceholder', '自动生成')} />
                    }
                  >
                    <Show
                      when={kind === 'bool'}
                      fallback={
                        <Show
                          when={kind === 'textarea'}
                          fallback={
                            <input
                              id={`kdbx-field-${col.name}`}
                              class="field-input"
                              type={kind === 'number' ? 'number' : kind === 'date' ? 'text' : 'text'}
                              value={item().text}
                              disabled={item().isNull}
                              onInput={(event) => patch(col.name, { text: event.currentTarget.value })}
                            />
                          }
                        >
                          <textarea
                            id={`kdbx-field-${col.name}`}
                            class="field-input"
                            rows={3}
                            value={item().text}
                            disabled={item().isNull}
                            onInput={(event) => patch(col.name, { text: event.currentTarget.value })}
                          />
                        </Show>
                      }
                    >
                      <select
                        id={`kdbx-field-${col.name}`}
                        class="field-input"
                        value={item().text || 'true'}
                        disabled={item().isNull}
                        onChange={(event) => patch(col.name, { text: event.currentTarget.value })}
                      >
                        <option value="true">true</option>
                        <option value="false">false</option>
                      </select>
                    </Show>
                  </Show>
                  <Show when={!col.auto}>
                    <label class="kdbx-null">
                      <input
                        type="checkbox"
                        checked={item().isNull}
                        onChange={(event) => patch(col.name, { isNull: event.currentTarget.checked })}
                      />
                      <span>{tt('form.setNull', '置空(NULL)')}</span>
                    </label>
                  </Show>
                </div>
              )
            }}
          </For>
        </div>
        <div class="kdbx-form-actions">
          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => props.onClose()}>
            {tt('common.cancel', '取消')}
          </button>
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
            {busy() ? tt('common.processing', '处理中…') : tt('common.confirm', '确定')}
          </button>
        </div>
      </div>
    </div>
  )
}

/** 删除确认：必须手输 DELETE（前端门；后端仍强制 confirm=true）。 */
function DeleteDialog(props: { c: TablesController; row: Row; onClose: () => void }) {
  const c = props.c
  const pk = () => c.primaryKey()[0] ?? ''
  const [typed, setTyped] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const row = props.row

  function confirm(): void {
    if (typed().trim() !== 'DELETE' || busy()) return
    setBusy(true)
    void c.deleteRow(row).then((ok) => {
      setBusy(false)
      if (ok) props.onClose()
    })
  }

  return (
    <Modal
      open
      title={tt('delete.title', '删除这一行？')}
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
          <button
            type="button"
            class="btn btn-primary kdbx-danger-btn"
            disabled={busy() || typed().trim() !== 'DELETE'}
            onClick={confirm}
          >
            {busy() ? tt('common.processing', '处理中…') : tt('common.confirm', '确定删除')}
          </button>
        </>
      }
    >
      <p class="kdbx-dialog-text">
        {tt('delete.desc', '将按主键 {x}={y} 删除，不可恢复。', { x: pk(), y: cellText(row[pk()]) })}
      </p>
      <label class="field">
        <span class="field-label">{tt('delete.typed', '请输入 DELETE 以确认删除')}</span>
        <input
          class="field-input mono"
          value={typed()}
          placeholder="DELETE"
          autocomplete="off"
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
      </label>
    </Modal>
  )
}
