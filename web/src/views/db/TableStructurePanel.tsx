// 表结构只读浏览：点库加载表列表，点表名读取结构（describeTable + indexes），
// 展示列 / 索引 / 外键。全部只读，标识符由后端白名单校验，前端不再拼 SQL。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { dbHint, tt } from './api'
import type { DbController } from './useDb'

export interface TableStructurePanelProps {
  c: DbController
}

export default function TableStructurePanel(props: TableStructurePanelProps) {
  const c = props.c

  return (
    <section class="panel dbv-struct-panel">
      <div class="panel-head">
        <span class="panel-title">{tt('struct.title', '表结构')}</span>
        <span class="panel-meta">
          <Show when={c.selectedDb()}>{c.selectedDb()}</Show>
          <Show when={c.tables().length > 0}>
            {tt('struct.tableCount', ' · {n} 张表', { n: c.tables().length })}
          </Show>
        </span>
      </div>
      <div class="dbv-struct-body">
        <Show
          when={c.selectedDb()}
          fallback={
            <p class="dbv-hint">{tt('struct.pickDb', '先在上方数据库列表点一个库，表名会出现在这里。')}</p>
          }
        >
          <Show when={c.tableError()}>
            <ErrorState
              compact
              title={tt('struct.tablesFailed', '表列表读取失败')}
              message={c.tableError()}
              hint={dbHint(new Error(c.tableError()), c.dbType())}
              onRetry={() => c.selectDb(c.selectedDb())}
            />
          </Show>
          <Show when={!c.tableError()}>
            <Show when={c.tablesLoaded()} fallback={<Loading inline label={tt('struct.loadingTables', '正在读取表列表')} />}>
              <Show
                when={c.tables().length > 0}
                fallback={
                  <EmptyState
                    compact
                    title={tt('struct.noTables', '该库暂无表')}
                    description={tt('struct.noTablesHint', '可以先用 SQL 控制台建表，或换一个库。')}
                    actionText={tt('struct.reload', '重新加载')}
                    onAction={() => c.selectDb(c.selectedDb())}
                  />
                }
              >
                <div class="dbv-table-chips" role="group" aria-label={tt('struct.chipsLabel', '表名列表')}>
                  <For each={c.tables()}>
                    {(table) => (
                      // aria-pressed 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。
                      <button
                        type="button"
                        class={['dbv-table-chip mono', { 'is-active': c.structTarget()?.table === table.name }]}
                        aria-pressed={c.structTarget()?.table === table.name ? 'true' : 'false'}
                        title={[table.schema, table.type].filter(Boolean).join(' · ')}
                        onClick={() => c.showStructure(c.selectedDb(), table.name, table.schema)}
                      >
                        {table.name}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          </Show>

          <div class="dbv-struct-result">
            <Show when={c.structTarget()}>
              <p class="dbv-struct-title">
                {tt('struct.of', '表结构：')}
                <span class="mono">
                  {c.structTarget()?.db}.{c.structTarget()?.table}
                </span>
              </p>
            </Show>
            <Show when={c.structBusy()}>
              <Loading inline label={tt('struct.loading', '正在读取表结构')} />
            </Show>
            <Show when={c.structError()}>
              <ErrorState
                compact
                title={tt('struct.failed', '表结构读取失败')}
                message={c.structError()}
                hint={dbHint(new Error(c.structError()), c.dbType())}
                onRetry={() => c.showStructure(c.structTarget()?.db ?? '', c.structTarget()?.table ?? '', c.structTarget()?.schema)}
              />
            </Show>
            <Show when={!c.structBusy() && !c.structError()}>
              <Show
                when={c.structInfo()}
                fallback={
                  <p class="dbv-hint">{tt('struct.hint', '点表名查看列结构（只读）。')}</p>
                }
              >
                {(info) => (
                  <>
                    <Show when={info().meta}>
                      <p class="dbv-struct-meta">{info().meta}</p>
                    </Show>
                    <h4 class="dbv-h4">{tt('struct.columns', '列')}</h4>
                    <Show
                      when={info().columns.length > 0}
                      fallback={<p class="dbv-hint">{tt('struct.noColumns', '未读到列信息')}</p>}
                    >
                      <div class="dbv-result-scroll">
                        <table class="dbv-result-table">
                          <thead>
                            <tr>
                              <th scope="col">{tt('struct.colName', '名称')}</th>
                              <th scope="col">{tt('struct.colType', '类型')}</th>
                              <th scope="col">{tt('struct.colNullable', '可空')}</th>
                              <th scope="col">{tt('struct.colDefault', '默认值')}</th>
                              <th scope="col">{tt('struct.colComment', '备注')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={info().columns}>
                              {(col) => (
                                <tr>
                                  <td class="mono">{col.name}</td>
                                  <td>{col.type}</td>
                                  <td>{col.nullable ? tt('struct.yes', '是') : tt('struct.no', '否')}</td>
                                  <td class="mono">{col.def === '' ? '—' : col.def}</td>
                                  <td>{col.comment || col.extra || '—'}</td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </Show>
                    <h4 class="dbv-h4">{tt('struct.indexes', '索引')}</h4>
                    <Show
                      when={info().indexes.length > 0}
                      fallback={<p class="dbv-hint">{tt('struct.noIndex', '暂无索引')}</p>}
                    >
                      <div class="dbv-result-scroll">
                        <table class="dbv-result-table">
                          <thead>
                            <tr>
                              <th scope="col">{tt('struct.ixName', '名称')}</th>
                              <th scope="col">{tt('struct.ixKind', '类型')}</th>
                              <th scope="col">{tt('struct.ixCols', '列')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={info().indexes}>
                              {(index) => (
                                <tr>
                                  <td class="mono">{index.name}</td>
                                  <td>{index.kind}</td>
                                  <td class="mono">{index.columns || '—'}</td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </Show>
                    <Show when={info().foreignKeys.length > 0}>
                      <h4 class="dbv-h4">{tt('struct.fks', '外键')}</h4>
                      <div class="dbv-result-scroll">
                        <table class="dbv-result-table">
                          <thead>
                            <tr>
                              <th scope="col">{tt('struct.fkName', '名称')}</th>
                              <th scope="col">{tt('struct.fkCols', '本表列')}</th>
                              <th scope="col">{tt('struct.fkTarget', '引用表')}</th>
                              <th scope="col">{tt('struct.fkTargetCols', '引用列')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={info().foreignKeys}>
                              {(fk) => (
                                <tr>
                                  <td class="mono">{fk.name}</td>
                                  <td class="mono">{fk.columns}</td>
                                  <td class="mono">{fk.target || '—'}</td>
                                  <td class="mono">{fk.targetColumns || '—'}</td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    </section>
  )
}
