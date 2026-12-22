// 此 key 对应旧模块 web/slow-query.js（跨 MySQL / PostgreSQL 连接的慢查询聚合看板）。
// 迁移到 SolidJS：多连接勾选、时间范围 / TopN / 阈值 / 排序、优化建议、执行计划与 CSV 导出。
import { For, Show, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { MIN_MS, RANGES, SORTS, advice, engineLabel, fmtCount, fmtMs, fmtRows, tt } from './data'
import { TOPS } from './data'
import { createSlowController, instanceKey } from './useSlowQuery'
import './slowquery.css'

/** 慢查询分析视图（默认导出，registry.tsx 懒加载）。 */
export default function SlowQueryView() {
  const c = createSlowController()

  onSettled(() => {
    c.load()
    return () => c.dispose()
  })

  return (
    <section class="sqv-page">
      <header class="view-head">
        <h2 class="view-title">{tt('title', '慢查询分析')}</h2>
        <p class="view-sub">
          {tt(
            'subtitle',
            '跨 MySQL / PostgreSQL 连接聚合慢查询，按总耗时 / 执行次数 / 扫描行数排序，展示 SQL 摘要、带单位指标与优化建议。',
          )}
        </p>
      </header>

      <Show
        when={!(c.instancesLoaded() && c.instances().length === 0)}
        fallback={
          <EmptyState
            title={tt('empty.noConn', '还没有数据库连接')}
            description={tt(
              'empty.noConnHint',
              '先到「数据库」页配置 MySQL 或 PostgreSQL 连接（或安装数据库插件），再回来分析慢查询。',
            )}
            actionText={tt('empty.goDb', '去数据库页')}
            href="#/db"
          />
        }
      >
      <div class="sqv-toolbar panel">
        <div class="sqv-group sqv-group-wide">
          <span class="sqv-label">{tt('pick.label', '选择数据库连接（可多选）')}</span>
          <div class="sqv-inst-list">
            <Show
              when={c.instances().length > 0}
              fallback={<span class="sqv-note">{tt('pick.loading', '正在读取数据库连接…')}</span>}
            >
              <For each={c.instances()}>
                {(inst) => (
                  <label class="sqv-inst">
                    <input
                      type="checkbox"
                      checked={!!c.picked()[instanceKey(inst)]}
                      disabled={!inst.reachable}
                      aria-label={`${engineLabel(inst.engine)} ${inst.name}`}
                      onChange={() => c.togglePick(instanceKey(inst))}
                    />
                    <span>
                      {inst.engine === 'pg' ? 'PG' : 'MySQL'} · {inst.name}
                      {inst.reachable ? '' : tt('pick.unreachable', '（不可达）')}
                    </span>
                  </label>
                )}
              </For>
            </Show>
          </div>
        </div>

        <label class="sqv-group">
          <span class="sqv-label">{tt('range.label', '时间范围')}</span>
          <select
            class="field-input"
            aria-label={tt('range.label', '时间范围')}
            value={c.rangeKey()}
            onChange={(event) => c.setRange(event.currentTarget.value)}
          >
            <For each={RANGES}>{(item) => <option value={item.key}>{tt(`range.${item.key}`, item.label)}</option>}</For>
          </select>
        </label>

        <label class="sqv-group">
          <span class="sqv-label">{tt('top.label', '显示条数（TopN）')}</span>
          <select
            class="field-input"
            aria-label={tt('top.label', '显示条数')}
            value={String(c.top())}
            onChange={(event) => c.setTop(Number(event.currentTarget.value) || 20)}
          >
            <For each={TOPS}>{(n) => <option value={String(n)}>{n} 条</option>}</For>
          </select>
        </label>

        <label class="sqv-group">
          <span class="sqv-label">{tt('threshold.label', '耗时阈值')}</span>
          <select
            class="field-input"
            aria-label={tt('threshold.label', '慢查询耗时阈值')}
            value={String(c.minMs())}
            onChange={(event) => c.setMinMs(Number(event.currentTarget.value) || 500)}
          >
            <For each={MIN_MS}>{(ms) => <option value={String(ms)}>≥ {ms} ms</option>}</For>
          </select>
        </label>

        <div class="sqv-group sqv-actions">
          <button type="button" class="btn btn-primary" disabled={c.busy()} onClick={() => c.analyze()}>
            {c.busy() ? tt('analyze.running', '正在分析…') : tt('analyze.run', '开始分析')}
          </button>
          <button type="button" class="btn" disabled={c.busy() || c.rows().length === 0} onClick={() => c.exportCsv()}>
            {tt('analyze.export', '导出 CSV')}
          </button>
        </div>
      </div>

      <Show when={c.msg()}>
        <p class={['sqv-msg', c.msgErr() ? 'is-err' : 'is-ok']} role="status">
          {c.msg()}
        </p>
      </Show>

      <p class="sqv-note">
        {tt(
          'note.source',
          '数据来自各数据库的只读聚合视图：MySQL 为 performance_schema（需开启），PostgreSQL 为 pg_stat_statements（需安装并预加载）。时间范围按 MySQL 的最近执行时间过滤；PostgreSQL 聚合视图不含时间列，时间范围对其不生效。阈值与条数只影响读取量，分析过程不修改数据库。',
        )}
      </p>

      <Show when={c.failed().length > 0}>
        <div class="sqv-fail">
          <p>{tt('fail.summary', '有 {n} 个连接未能读取慢查询，其余连接结果照常展示：', { n: c.failed().length })}</p>
          <For each={c.failed()}>{(item) => <p>· {item.name}：{item.reason}</p>}</For>
        </div>
      </Show>

      <Show when={c.busy()}>
        <Loading label={tt('loading', '正在读取各数据库的慢查询并聚合')} />
      </Show>

      <Show when={!c.busy()}>
        <Show
          when={c.loaded()}
          fallback={
            <EmptyState
              compact
              title={tt('empty.before', '还没有分析结果')}
              description={tt(
                'empty.beforeHint',
                '勾选要分析的数据库连接（默认已选可达的连接），选好时间范围后点「开始分析」；耗时阈值越低、条数越多，读取本身越慢。',
              )}
              actionText={tt('empty.run', '开始分析')}
              onAction={() => c.analyze()}
            />
          }
        >
          <Show
            when={c.visibleRows().length > 0}
            fallback={
              <EmptyState
                compact
                title={tt('empty.none', '当前条件下没有慢查询')}
                description={tt('empty.noneHint', '试着放宽时间范围、降低耗时阈值，或确认数据库已开启慢查询统计视图。')}
                actionText={tt('empty.widen', '放宽到全部时间')}
                onAction={() => c.setRange('all')}
              />
            }
          >
            <p class="sqv-note">
              {tt('table.summary', '共 {n} 条（按{sort}从高到低）。点指标名可切换排序；「执行计划」会向数据库发一条只读 EXPLAIN。', {
                n: c.visibleRows().length,
                sort: tt(
                  `sort.${c.sortKey()}`,
                  SORTS.find((item) => item.key === c.sortKey())?.label ?? SORTS[0].label,
                ),
              })}
            </p>
            <div class="sqv-table-scroll">
              <table class="sqv-table">
                <thead>
                  <tr>
                    <th scope="col">{tt('col.instance', '数据库 / 库')}</th>
                    <th scope="col">{tt('col.sql', 'SQL 摘要')}</th>
                    <For each={SORTS}>
                      {(sort) => (
                        <th
                          scope="col"
                          class="sqv-num"
                          aria-sort={c.sortKey() === sort.key ? 'descending' : 'none'}
                        >
                          <button type="button" class="sqv-sort" onClick={() => c.setSort(sort.key)}>
                            {tt(`sort.${sort.key}`, sort.label)}
                            <Show when={c.sortKey() === sort.key}> ▼</Show>
                          </button>
                        </th>
                      )}
                    </For>
                    <th scope="col">{tt('col.advice', '优化建议')}</th>
                    <th scope="col">{tt('col.ops', '操作')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={c.visibleRows()}>
                    {(row) => (
                      <tr>
                        <td data-label={tt('col.instance', '数据库 / 库')}>
                          <span class="sqv-engine">
                            {row.engine === 'pg' ? 'PG' : 'MySQL'} · {row.instance}
                          </span>
                          <Show when={row.schema}>
                            <span class="sqv-schema">库 {row.schema}</span>
                          </Show>
                        </td>
                        <td data-label={tt('col.sql', 'SQL 摘要')}>
                          <span
                            class="sqv-sql mono"
                            title={`${row.sql}${row.digest ? `\n\ndigest: ${row.digest}` : ''}`}
                          >
                            {row.sql.length > 160 ? `${row.sql.slice(0, 160)}…` : row.sql}
                          </span>
                        </td>
                        <td data-label={tt('sort.total', '总耗时')} class="sqv-num">
                          {fmtMs(row.totalMs)}
                        </td>
                        <td data-label={tt('sort.executions', '执行次数')} class="sqv-num">
                          {fmtCount(row.executions)}
                        </td>
                        <td data-label={tt('sort.rows', '扫描行数')} class="sqv-num">
                          {fmtRows(row.rowsExamined)}
                        </td>
                        <td data-label={tt('col.advice', '优化建议')} class="sqv-advice">
                          {advice(row)}
                        </td>
                        <td data-label={tt('col.ops', '操作')}>
                          <button type="button" class="btn btn-ghost sqv-plan-btn" onClick={() => c.showPlan(row)}>
                            {tt('plan.open', '执行计划')}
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

      <Show when={c.planFor()}>
        {(row) => (
          <section class="panel sqv-plan">
            <div class="panel-head">
              <span class="panel-title">
                {tt('plan.title', '执行计划 · {instance}', { instance: row().instance })}
              </span>
              <button type="button" class="btn btn-ghost sqv-mini-btn" onClick={() => c.closePlan()}>
                {tt('plan.close', '关闭')}
              </button>
            </div>
            <div class="sqv-plan-body">
              <Show when={c.planBusy()}>
                <Loading inline label={tt('plan.loading', '正在获取只读执行计划')} />
              </Show>
              <Show when={c.planErr()}>
                <ErrorState
                  compact
                  title={tt('plan.failedTitle', '无法生成执行计划')}
                  message={c.planErr()}
                  hint={tt('plan.hint', '到「数据库」页用完整 SQL 重试，或确认账号有 EXPLAIN 权限。')}
                />
              </Show>
              <Show when={!c.planBusy() && !c.planErr() && c.plan()}>
                {(plan) => (
                  <Show
                    when={plan().rows.length > 0}
                    fallback={<p class="sqv-note">{tt('plan.noRows', '执行计划没有返回可展示的行。')}</p>}
                  >
                    <pre class="sqv-plan-pre">
                      {[
                        plan().columns.join(' | '),
                        ...plan().rows.map((item) =>
                          plan()
                            .columns.map((col) => (item[col] === null || item[col] === undefined ? '' : String(item[col])))
                            .join(' | '),
                        ),
                        ...(plan().truncated ? [tt('plan.truncated', '（结果已截断，仅展示前若干行）')] : []),
                      ].join('\n')}
                    </pre>
                  </Show>
                )}
              </Show>
            </div>
          </section>
        )}
      </Show>
      </Show>
    </section>
  )
}
