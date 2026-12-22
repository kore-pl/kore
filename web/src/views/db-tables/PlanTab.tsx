// 执行计划 tab：输入 SQL → explain 方法 → MySQL 表格计划 / PostgreSQL 文本计划。
// 只读；ANALYZE 仅 PostgreSQL 支持（会真实执行语句，界面上明确提示）。
import { For, Show, createSignal } from 'solid-js'
import { ErrorState, Loading } from '../../components'
import { cellText, tt } from './api'
import type { TablesController } from './useTables'

export interface PlanTabProps {
  c: TablesController
}

export default function PlanTab(props: PlanTabProps) {
  const c = props.c
  const isPg = () => c.dbType() === 'postgres'
  const [sql, setSql] = createSignal(
    `SELECT * FROM ${c.active()?.name ?? 'table'} LIMIT 100`,
  )
  const [analyze, setAnalyze] = createSignal(false)

  return (
    <div class="kdbx-plan-pane">
      <div class="kdbx-filter">
        <div class="kdbx-filter-row">
          <input
            class="field-input mono"
            aria-label={tt('plan.sql', '要分析的 SQL')}
            placeholder={`SELECT * FROM ${c.active()?.name ?? 'table'} WHERE …`}
            value={sql()}
            onInput={(event) => setSql(event.currentTarget.value)}
          />
          <Show when={isPg()}>
            <label class="kdbx-check">
              <input type="checkbox" checked={analyze()} onChange={(event) => setAnalyze(event.currentTarget.checked)} />
              <span>ANALYZE</span>
            </label>
          </Show>
          <button type="button" class="btn btn-primary" disabled={c.planBusy()} onClick={() => c.explain(sql(), analyze())}>
            {c.planBusy() ? tt('plan.running', '分析中…') : tt('plan.run', '分析')}
          </button>
        </div>
        <Show when={isPg() && analyze()}>
          <p class="kdbx-warn">
            {tt('plan.analyzeWarn', 'ANALYZE 会真实执行这条语句（只读语句才允许），请确认 SQL 不会修改数据。')}
          </p>
        </Show>
      </div>

      <Show when={c.planError()}>
        <ErrorState
          compact
          title={tt('plan.failed', '执行计划生成失败')}
          message={c.planError()}
          hint={tt('plan.failedHint', '确认 SQL 是 SELECT / EXPLAIN / WITH 开头、表名正确，且账号有 EXPLAIN 权限。')}
          onRetry={() => c.explain(sql(), analyze())}
        />
      </Show>
      <Show when={c.planBusy()}>
        <Loading inline label={tt('plan.loading', '正在分析执行计划')} />
      </Show>
      <Show when={!c.planBusy() && !c.planError()}>
        <Show
          when={c.plan()}
          fallback={
            <p class="kdbx-muted">
              {tt('plan.hint', '输入 SELECT 语句后点「分析」，这里会显示执行计划（缩进 + 成本 + 行数）。')}
            </p>
          }
        >
          {(plan) => (
            <>
              <p class="kdbx-meta">
                {isPg()
                  ? tt('plan.pgMeta', 'PostgreSQL 文本计划：cost=估算成本、rows=估算行数、actual=真实耗时与行数')
                  : tt('plan.myMeta', 'MySQL EXPLAIN 表格：rows=扫描行数、type=访问方式、key=用到的索引')}
              </p>
              <pre class="kdbx-plan">
                {isPg()
                  ? plan().planText.join('\n')
                  : plan().columns.length
                    ? [
                        plan().columns.join('\t'),
                        ...plan().rows.map((row) => plan().columns.map((col) => cellText(row[col])).join('\t')),
                      ].join('\n')
                    : JSON.stringify(plan(), null, 2)}
                {plan().truncated ? '\n（结果已截断，仅展示前若干行）' : ''}
              </pre>
              <Show when={!isPg() && plan().rows.length > 0}>
                <details class="kdbx-details">
                  <summary>{tt('plan.tableView', '表格视图')}</summary>
                  <div class="kdbx-wrap">
                    <table class="kdbx-grid">
                      <thead>
                        <tr>
                          <For each={plan().columns}>{(col) => <th scope="col">{col}</th>}</For>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={plan().rows}>
                          {(row) => (
                            <tr>
                              <For each={plan().columns}>{(col) => <td>{cellText(row[col])}</td>}</For>
                            </tr>
                          )}
                        </For>
                      </tbody>
                    </table>
                  </div>
                </details>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </div>
  )
}
