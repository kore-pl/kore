// 结构 tab：列 / 索引 / 外键 + 建索引 / 删索引（删除须手输 DROP INDEX）。
import { For, Show, createSignal } from 'solid-js'
import { ErrorState, Loading, Modal } from '../../components'
import { tt } from './api'
import type { TablesController } from './useTables'
import type { IndexMeta } from './types'

export interface StructureTabProps {
  c: TablesController
}

export default function StructureTab(props: StructureTabProps) {
  const c = props.c
  const [indexName, setIndexName] = createSignal('')
  const [selectedCols, setSelectedCols] = createSignal<string[]>([])
  const [unique, setUnique] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [dropping, setDropping] = createSignal<IndexMeta | null>(null)

  function toggleColumn(name: string): void {
    setSelectedCols((list) => (list.includes(name) ? list.filter((item) => item !== name) : [...list, name]))
  }

  function buildIndex(): void {
    const name = indexName().trim()
    if (!name || selectedCols().length === 0 || busy()) return
    setBusy(true)
    void c.createIndex(name, selectedCols(), unique()).then((ok) => {
      setBusy(false)
      if (ok) {
        setIndexName('')
        setSelectedCols([])
        setUnique(false)
      }
    })
  }

  return (
    <div class="kdbx-structure">
      <Show when={c.schemaError()}>
        <ErrorState
          compact
          title={tt('structure.loadFailed', '表结构读取失败')}
          message={c.schemaError()}
          hint={tt('structure.loadHint', '确认连接可用、表仍存在，然后重试。')}
          onRetry={() => c.reloadSchema()}
        />
      </Show>
      <Show when={!c.schemaError()}>
        <Show when={c.structure()} fallback={<Loading inline label={tt('structure.loading', '正在读取表结构')} />}>
          {(info) => (
            <>
              <Show when={info().meta}>
                <p class="kdbx-meta">{info().meta}</p>
              </Show>

              <h4>{tt('structure.columns', '列')}</h4>
              <Show
                when={info().columns.length > 0}
                fallback={<p class="kdbx-muted">{tt('structure.noColumns', '未读到列信息')}</p>}
              >
                <div class="kdbx-wrap">
                  <table class="kdbx-grid">
                    <thead>
                      <tr>
                        <th scope="col">{tt('structure.colName', '名称')}</th>
                        <th scope="col">{tt('structure.colType', '类型')}</th>
                        <th scope="col">{tt('structure.colNullable', '可空')}</th>
                        <th scope="col">{tt('structure.colDefault', '默认值')}</th>
                        <th scope="col">{tt('structure.colComment', '备注')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={info().columns}>
                        {(col) => (
                          <tr>
                            <td data-label={tt('structure.colName', '名称')}>
                              <span class="kdbx-table-name">{col.name}</span>
                              <Show when={info().primaryKey.includes(col.name)}>
                                <span class="kdbx-pk"> {tt('structure.pk', '主键')}</span>
                              </Show>
                            </td>
                            <td data-label={tt('structure.colType', '类型')}>{col.dataType}</td>
                            <td data-label={tt('structure.colNullable', '可空')}>
                              {col.nullable ? tt('structure.yes', '是') : tt('structure.no', '否')}
                            </td>
                            <td data-label={tt('structure.colDefault', '默认值')} class="mono">
                              {col.defaultValue === '' ? 'NULL' : col.defaultValue}
                            </td>
                            <td data-label={tt('structure.colComment', '备注')}>{col.comment || col.extra || '—'}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>

              <h4>{tt('structure.indexes', '索引')}</h4>
              <Show
                when={info().indexes.length > 0}
                fallback={<p class="kdbx-muted">{tt('structure.noIndex', '暂无索引')}</p>}
              >
                <div class="kdbx-wrap">
                  <table class="kdbx-grid">
                    <thead>
                      <tr>
                        <th scope="col">{tt('structure.ixName', '名称')}</th>
                        <th scope="col">{tt('structure.ixType', '类型')}</th>
                        <th scope="col">{tt('structure.ixCols', '列')}</th>
                        <th scope="col">{tt('structure.ixOps', '操作')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={info().indexes}>
                        {(index) => (
                          <tr>
                            <td data-label={tt('structure.ixName', '名称')} class="kdbx-table-name">
                              {index.name}
                            </td>
                            <td data-label={tt('structure.ixType', '类型')}>{index.kind}</td>
                            <td data-label={tt('structure.ixCols', '列')} class="mono">
                              {index.columns || '—'}
                            </td>
                            <td data-label={tt('structure.ixOps', '操作')}>
                              <Show
                                when={!index.primary}
                                fallback={<span class="kdbx-muted">{tt('structure.ixPrimaryLocked', '主键索引不可删')}</span>}
                              >
                                <button type="button" class="btn btn-ghost kdbx-danger" onClick={() => setDropping(index)}>
                                  {tt('structure.dropIndex', '删索引')}
                                </button>
                              </Show>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>

              <Show when={info().foreignKeys.length > 0}>
                <h4>{tt('structure.fks', '外键')}</h4>
                <div class="kdbx-wrap">
                  <table class="kdbx-grid">
                    <thead>
                      <tr>
                        <th scope="col">{tt('structure.fkName', '名称')}</th>
                        <th scope="col">{tt('structure.fkCols', '本表列')}</th>
                        <th scope="col">{tt('structure.fkTarget', '引用表')}</th>
                        <th scope="col">{tt('structure.fkTargetCols', '引用列')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={info().foreignKeys}>
                        {(fk) => (
                          <tr>
                            <td data-label={tt('structure.fkName', '名称')} class="mono">{fk.name}</td>
                            <td data-label={tt('structure.fkCols', '本表列')} class="mono">{fk.columns}</td>
                            <td data-label={tt('structure.fkTarget', '引用表')} class="mono">{fk.target || '—'}</td>
                            <td data-label={tt('structure.fkTargetCols', '引用列')} class="mono">{fk.targetColumns || '—'}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>

              <h4>{tt('structure.createIndex', '建索引')}</h4>
              <div class="kdbx-index-form">
                <label class="kdbx-form-row">
                  <span>{tt('structure.ixNameLabel', '索引名')}</span>
                  <input
                    class="field-input mono"
                    value={indexName()}
                    placeholder={`idx_${c.active()?.name ?? 'table'}_col`}
                    autocomplete="off"
                    onInput={(event) => setIndexName(event.currentTarget.value)}
                  />
                </label>
                <div class="kdbx-form-row">
                  <span>{tt('structure.ixColsLabel', '列（多选）')}</span>
                  <div class="kdbx-col-checks">
                    <For each={info().columns}>
                      {(col) => (
                        <label class="kdbx-check">
                          <input
                            type="checkbox"
                            checked={selectedCols().includes(col.name)}
                            onChange={() => toggleColumn(col.name)}
                          />
                          <span class="mono">{col.name}</span>
                        </label>
                      )}
                    </For>
                  </div>
                </div>
                <label class="kdbx-check">
                  <input type="checkbox" checked={unique()} onChange={(event) => setUnique(event.currentTarget.checked)} />
                  <span>{tt('structure.ixUniqueOpt', '唯一索引')}</span>
                </label>
                <button type="button" class="btn btn-primary" disabled={busy()} onClick={buildIndex}>
                  {busy() ? tt('common.processing', '处理中…') : tt('structure.buildIndex', '创建索引')}
                </button>
              </div>
            </>
          )}
        </Show>
      </Show>

      <Show when={dropping()}>
        {(index) => (
          <DropIndexDialog
            c={c}
            index={index()}
            onClose={() => setDropping(null)}
          />
        )}
      </Show>
    </div>
  )
}

/** 删索引：必须手输 DROP INDEX。 */
function DropIndexDialog(props: { c: TablesController; index: IndexMeta; onClose: () => void }) {
  const [typed, setTyped] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  return (
    <Modal
      open
      title={tt('structure.dropTitle', '删除索引 {name}？', { name: props.index.name })}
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
            disabled={busy() || typed().trim() !== 'DROP INDEX'}
            onClick={() => {
              setBusy(true)
              void props.c.dropIndex(props.index.name).then((ok) => {
                setBusy(false)
                if (ok) props.onClose()
              })
            }}
          >
            {busy() ? tt('common.processing', '处理中…') : tt('common.confirm', '确定删除')}
          </button>
        </>
      }
    >
      <label class="field">
        <span class="field-label">{tt('structure.dropTyped', '请输入 DROP INDEX 以确认')}</span>
        <input
          class="field-input mono"
          value={typed()}
          placeholder="DROP INDEX"
          autocomplete="off"
          onInput={(event) => setTyped(event.currentTarget.value)}
        />
      </label>
    </Modal>
  )
}
