// SQL 控制台面板：多标签、查询历史、执行 / 导出与结构化结果表。
// 只走只读 db-*.query（写语句在「SQL 写入」面板，走 exec 两级确认）。
import { For, Show } from 'solid-js'
import { cellText, fmtInt, tt } from './api'
import type { DbController } from './useDb'

export interface SqlConsoleProps {
  c: DbController
}

export default function SqlConsole(props: SqlConsoleProps) {
  const c = props.c
  const ctl = c.console
  const isPg = () => c.dbType() === 'postgres'

  return (
    <section class="panel dbv-sql-panel">
      <div class="panel-head">
        <span class="panel-title">{tt('sql.title', 'SQL 控制台')}</span>
        <span class="panel-meta">{tt('sql.shortcut', 'Ctrl+Enter 执行')}</span>
      </div>
      <p class="dbv-readonly">
        {isPg()
          ? tt('sql.readonlyPg', '仅支持 SELECT / SHOW / EXPLAIN / WITH（只读；选中库后查询在该库执行）')
          : tt('sql.readonlyMy', '仅支持 SELECT / SHOW / DESCRIBE / EXPLAIN')}
      </p>

      <div class="dbv-sql-tabs" role="tablist" aria-label={tt('sql.tabsLabel', 'SQL 查询标签')}>
        <For each={ctl.tabs()}>
          {(tab, index) => (
            <button
              type="button"
              role="tab"
              aria-selected={ctl.active() === index() ? 'true' : 'false'}
              class={['dbv-sql-tab', { 'is-active': ctl.active() === index() }]}
              onClick={() => ctl.switchTab(index())}
            >
              {tt('sql.tab', '查询 {n}', { n: index() + 1 })}
            </button>
          )}
        </For>
      </div>

      <div class="dbv-sql-history">
        {/* aria-expanded 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。 */}
        <button
          type="button"
          class="btn btn-ghost dbv-mini-btn"
          aria-expanded={ctl.historyOpen() ? 'true' : 'false'}
          onClick={() => ctl.toggleHistory()}
        >
          {tt('history.toggle', '查询历史')}（{ctl.history().length}）
        </button>
        <Show when={ctl.historyOpen()}>
          <div class="dbv-history-list">
            <Show
              when={ctl.history().length > 0}
              fallback={
                <p class="dbv-hint">
                  {tt('history.empty', '还没有历史：成功执行一次查询后会自动保存最近 50 条。')}
                </p>
              }
            >
              <For each={ctl.history()}>
                {(item, index) => (
                  <button
                    type="button"
                    class="dbv-history-item"
                    title={`${item.sql}\n\n点击把这条 SQL 放回当前标签，可再点「执行」重放。`}
                    onClick={() => ctl.replay(index())}
                  >
                    <span class="dbv-history-sql">{item.sql.replace(/\s+/g, ' ').slice(0, 120)}</span>
                    <span class="dbv-history-time">
                      {new Date(item.at).toLocaleString('zh-CN')}
                      {item.database ? ` · ${item.database}` : ''}
                    </span>
                  </button>
                )}
              </For>
            </Show>
          </div>
        </Show>
      </div>

      <textarea
        class="dbv-sql-input"
        rows={5}
        spellcheck={false}
        aria-label={tt('sql.inputLabel', 'SQL 输入')}
        placeholder={isPg() ? 'SELECT version()' : 'SELECT * FROM demo LIMIT 20'}
        value={ctl.activeTab()?.sql ?? ''}
        onInput={(event) => ctl.setSql(ctl.active(), event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            ctl.run()
          }
        }}
      />

      <div class="dbv-sql-ops">
        <button type="button" class="btn btn-primary" disabled={ctl.busy()} onClick={() => ctl.run()}>
          {tt('sql.run', '执行')}
        </button>
        <button type="button" class="btn btn-ghost" onClick={() => ctl.download('csv')}>
          {tt('sql.exportCsv', '导出 CSV')}
        </button>
        <button type="button" class="btn btn-ghost" onClick={() => ctl.download('json')}>
          {tt('sql.exportJson', '导出 JSON')}
        </button>
        <span class="dbv-hint">{tt('sql.csvHint', 'CSV 带 UTF-8 BOM，Excel 打开中文不乱码')}</span>
        <Show when={ctl.busy()}>
          <span class="dbv-muted" role="status">
            {tt('sql.running', '执行中…')}
          </span>
        </Show>
      </div>

      <div class="dbv-sql-result">
        <Show when={ctl.activeTab()?.error}>
          <p class="dbv-notice is-warn" role="alert">
            {ctl.activeTab()?.error}
          </p>
        </Show>
        <Show
          when={ctl.activeTab()?.result}
          fallback={
            <p class="dbv-result-empty">
              {ctl.activeTab()?.error
                ? tt('sql.noRows', '查询未返回结果')
                : tt('sql.resultHint', '执行 SQL 后在此查看结果')}
            </p>
          }
        >
          {(result) => (
            <>
              <div class="dbv-result-meta">
                <span>{tt('sql.rows', '{n} 行', { n: fmtInt(result().row_count ?? result().rows?.length ?? 0) })}</span>
                <Show when={result().truncated}>
                  <span class="dbv-truncated">
                    {tt('sql.truncated', '已截断，仅显示前 {n} 行', { n: result().rows?.length ?? 0 })}
                  </span>
                </Show>
              </div>
              <Show
                when={(result().columns ?? []).length > 0}
                fallback={<p class="dbv-result-empty">{tt('sql.noColumns', '查询未返回列')}</p>}
              >
                <div class="dbv-result-scroll">
                  <table class="dbv-result-table">
                    <thead>
                      <tr>
                        <For each={result().columns}>{(col) => <th scope="col">{col}</th>}</For>
                      </tr>
                    </thead>
                    <tbody>
                      <Show
                        when={(result().rows ?? []).length > 0}
                        fallback={
                          <tr>
                            <td class="dbv-result-empty" colspan={result().columns.length}>
                              {tt('sql.zeroRows', '（0 行）')}
                            </td>
                          </tr>
                        }
                      >
                        <For each={result().rows}>
                          {(row) => (
                            <tr>
                              <For each={result().columns}>
                                {(col) => (
                                  <td class={row?.[col] === null || row?.[col] === undefined ? 'dbv-null' : undefined}>
                                    {cellText(row?.[col])}
                                  </td>
                                )}
                              </For>
                            </tr>
                          )}
                        </For>
                      </Show>
                    </tbody>
                  </table>
                </div>
              </Show>
            </>
          )}
        </Show>
      </div>
    </section>
  )
}
