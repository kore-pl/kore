// 此 key 对应旧模块 web/db-tables.js（表浏览 / 行增删改 / 结构 / 索引 / 执行计划）。
// 迁移到 SolidJS：连接、库、表三级选择 + 数据 / 结构 / 执行计划三个 tab，
// 契约逐项对照 kore-plugin-db-mysql 与 kore-plugin-db-postgres 的 Go 源码。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading, Tabs } from '../../components'
import type { TabItem } from '../../components'
import { errHint, tt } from './api'
import RowsTab from './RowsTab'
import StructureTab from './StructureTab'
import PlanTab from './PlanTab'
import { createTablesController } from './useTables'
import './db-tables.css'

type TabId = 'rows' | 'structure' | 'plan'

/** 表数据视图（默认导出，registry.tsx 懒加载）。 */
export default function DbTablesView() {
  const c = createTablesController()
  const [activeTab, setActiveTab] = createSignal<TabId>('rows')
  const tabs = (): TabItem[] => [
    { id: 'rows', label: tt('tab.rows', '数据') },
    { id: 'structure', label: tt('tab.structure', '结构') },
    { id: 'plan', label: tt('tab.plan', '执行计划') },
  ]

  onSettled(() => {
    void c.loadPlugins().then(() => c.loadInstances())
    return () => c.dispose()
  })

  return (
    <section class="dbx-page">
      <header class="view-head dbx-head">
        <div class="dbx-head-main">
          <h2 class="view-title">{tt('title', '表数据')}</h2>
          <p class="view-sub">
            {tt('subtitle', '浏览表、增删改行、查看结构与索引、分析执行计划；写操作需要管理员权限。')}
          </p>
        </div>
        <div class="dbx-type-switch" role="group" aria-label={tt('label.connectionType', '连接类型')}>
          {/* aria-pressed 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
          <button type="button" class="btn" aria-pressed={c.dbType() === 'mysql' ? 'true' : 'false'} onClick={() => c.switchType('mysql')}>
            MySQL
          </button>
          {/* 同上：aria-pressed 只接受 'true'/'false' 字符串。 */}
          <button
            type="button"
            class="btn"
            aria-pressed={c.dbType() === 'postgres' ? 'true' : 'false'}
            onClick={() => c.switchType('postgres')}
          >
            PostgreSQL
          </button>
        </div>
      </header>

      <Show when={c.notice()}>
        {(notice) => (
          <div class={['dbx-notice', `is-${notice().tone}`]} role="status">
            <span>{notice().text}</span>
            <button type="button" class="btn btn-ghost dbx-mini-btn" onClick={() => c.dismissNotice()}>
              {tt('common.close', '关闭')}
            </button>
          </div>
        )}
      </Show>

      <Show
        when={c.availability() === 'missing' || c.availability() === 'disabled'}
        fallback={
          <>
            <div class="dbx-bar">
              <label class="dbx-field">
                <span class="dbx-label">{tt('bar.connection', '连接')}</span>
                <select
                  class="field-input"
                  aria-label={tt('bar.connection', '连接')}
                  value={c.selected()}
                  onChange={(event) => c.selectInstance(event.currentTarget.value)}
                >
                  <option value="">{tt('bar.connHint', '选择连接')}</option>
                  <For each={c.instances()}>
                    {(inst) => (
                      <option value={inst.name}>
                        {inst.name}
                        {inst.reachable ? '' : tt('bar.unreachable', '（不可达）')}
                      </option>
                    )}
                  </For>
                </select>
              </label>
              <Show when={c.selected()}>
                <label class="dbx-field">
                  <span class="dbx-label">{tt('bar.database', '数据库')}</span>
                  <select
                    class="field-input"
                    aria-label={tt('bar.database', '数据库')}
                    value={c.selectedDb()}
                    onChange={(event) => c.selectDb(event.currentTarget.value)}
                  >
                    <option value="">{tt('bar.dbHint', '选择数据库')}</option>
                    <For each={c.dbs()}>{(db) => <option value={db.name}>{db.name}</option>}</For>
                  </select>
                </label>
              </Show>
              <button type="button" class="btn btn-ghost" onClick={() => c.loadInstances()}>
                {tt('bar.refresh', '刷新')}
              </button>
            </div>

            <Show when={c.connError()}>
              <ErrorState
                compact
                title={tt('conn.failed', '连接列表读取失败')}
                message={c.connError()}
                hint={errHint(new Error(c.connError()), c.dbType())}
                onRetry={() => c.loadInstances()}
              />
            </Show>

            <Show when={!c.connError()}>
              <Show
                when={c.selected()}
                fallback={
                  <EmptyState
                    title={tt('empty.noConn', '尚未选择数据库连接')}
                    description={
                      c.instances().length === 0
                        ? tt('empty.noConnHint', '还没有可用连接：先到「数据库」页配置地址与账号。')
                        : tt('empty.pickConn', '请在上方选择一个连接与数据库，再管理表数据。')
                    }
                    actionText={tt('empty.goDb', '去数据库页')}
                    href="#/db"
                  />
                }
              >
                <Show
                  when={c.selectedDb()}
                  fallback={
                    <EmptyState
                      title={tt('empty.noDb', '尚未选择数据库')}
                      description={tt('empty.noDbHint', '请在上方选择一个数据库。')}
                      actionText={tt('empty.refresh', '刷新连接')}
                      onAction={() => c.loadInstances()}
                    />
                  }
                >
                  <Show
                    when={c.active()}
                    fallback={
                      <section class="panel dbx-table-list-panel">
                        <div class="panel-head">
                          <span class="panel-title">{tt('tables.title', '表')}</span>
                          <span class="panel-meta">
                            {c.selectedDb()}
                            {c.tables().length ? tt('tables.count', ' · {n} 张', { n: c.tables().length }) : ''}
                          </span>
                        </div>
                        <Show when={c.tablesError()}>
                          <ErrorState
                            compact
                            title={tt('tables.failed', '表列表读取失败')}
                            message={c.tablesError()}
                            hint={errHint(new Error(c.tablesError()), c.dbType())}
                            onRetry={() => c.loadTables()}
                          />
                        </Show>
                        <Show when={!c.tablesError()}>
                          <Show
                            when={!c.tablesBusy()}
                            fallback={<Loading inline label={tt('tables.loading', '正在加载表列表')} />}
                          >
                            <Show
                              when={c.tables().length > 0}
                              fallback={
                                <EmptyState
                                  compact
                                  title={tt('tables.empty', '该数据库暂无表')}
                                  description={tt('tables.emptyHint', '可以先用「数据库」页的 SQL 控制台建表，再回到本页管理数据。')}
                                  actionText={tt('tables.reload', '重新加载表列表')}
                                  onAction={() => c.loadTables()}
                                />
                              }
                            >
                              <ul class="dbx-table-list" aria-label={tt('tables.listLabel', '表列表')}>
                                <For each={c.tables()}>
                                  {(table) => (
                                    <li>
                                      <button
                                        type="button"
                                        class="dbx-table-item"
                                        onClick={() => {
                                          setActiveTab('rows')
                                          c.openTable(table)
                                        }}
                                      >
                                        <span class="dbx-table-name mono">{table.name}</span>
                                        <span class="dbx-table-meta">
                                          {[
                                            table.schema,
                                            table.type,
                                            typeof table.row_estimate === 'number' && table.row_estimate >= 0
                                              ? tt('tables.rowsEst', '约 {x} 行', { x: table.row_estimate })
                                              : '',
                                          ]
                                            .filter(Boolean)
                                            .join(' · ')}
                                        </span>
                                      </button>
                                    </li>
                                  )}
                                </For>
                              </ul>
                            </Show>
                          </Show>
                        </Show>
                      </section>
                    }
                  >
                    <section class="panel dbx-detail-panel">
                      <div class="panel-head dbx-detail-head">
                        <span class="panel-title mono">
                          {c.active()?.name}
                          <Show when={c.active()?.schema}>
                            <span class="panel-meta">{c.active()?.schema}</span>
                          </Show>
                        </span>
                        <button
                          type="button"
                          class="btn btn-ghost dbx-mini-btn"
                          onClick={() => {
                            setActiveTab('rows')
                            c.backToTables()
                          }}
                        >
                          ← {tt('detail.back', '表列表')}
                        </button>
                      </div>
                      <Tabs
                        tabs={tabs()}
                        active={activeTab()}
                        onChange={(id) => setActiveTab(id as TabId)}
                        ariaLabel={tt('tab.label', '表详情分区')}
                        idPrefix="dbx"
                      />
                      <div class="dbx-tab-body">
                        <Show when={activeTab() === 'rows'}>
                          <RowsTab c={c} />
                        </Show>
                        <Show when={activeTab() === 'structure'}>
                          <StructureTab c={c} />
                        </Show>
                        <Show when={activeTab() === 'plan'}>
                          <PlanTab c={c} />
                        </Show>
                      </div>
                    </section>
                  </Show>
                </Show>
              </Show>
            </Show>
          </>
        }
      >
        <EmptyState
          title={
            c.availability() === 'disabled'
              ? tt('plugin.disabledTitle', '数据库连接插件未启用')
              : c.dbType() === 'postgres'
                ? tt('plugin.missingPg', 'PostgreSQL 连接插件尚未安装')
                : tt('plugin.missingMy', 'MySQL 连接插件尚未安装')
          }
          description={
            c.availability() === 'disabled'
              ? tt('plugin.disabled', '插件已安装但未启用：到「商店 → 插件管理」启用后刷新本页。')
              : tt('plugin.missingHint', '到软件商店安装数据库连接插件；装好并启用后本页会自动出现表数据管理。')
          }
          actionText={
            c.availability() === 'disabled'
              ? tt('plugin.goEnable', '去插件管理启用')
              : tt('plugin.goStore', '去商店安装')
          }
          href={c.availability() === 'disabled' ? '#/store/plugins' : '#/store'}
        />
      </Show>
    </section>
  )
}
