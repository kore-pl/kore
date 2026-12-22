// 慢查询分析面板（数据库页内）：选库 / 阈值 / 条数 → slowlog 聚合 → 按总耗时排序的表格。
// MySQL 走 performance_schema digest，PostgreSQL 走 pg_stat_statements；两域都只读，
// PG 扩展未就绪时 available=false + hint（空态，不是错误）。
import { For, Show, createMemo } from 'solid-js'
import { ErrorState, Loading } from '../../components'
import { fmtInt, fmtMs, normalizeSlowRow, tt } from './api'
import { SLOW_LIMITS, SLOW_MIN_MS } from './useDb'
import type { DbController } from './useDb'
import type { SlowQueryItem, SlowRow } from './types'

export interface SlowQueryPanelProps {
  c: DbController
}

/** 慢查询错误 → 下一步（与旧 db.js 的 slowlogHintFor 同口径）。 */
function slowHint(text: string): string {
  if (/performance_schema/i.test(text)) {
    return tt('slow.hintPerfSchema', '慢查询统计需要数据库开启 performance_schema，见下方原始信息里的说明。')
  }
  if (/pg_stat_statements/i.test(text)) {
    return tt(
      'slow.hintPgStat',
      '需要在 PostgreSQL 里启用 pg_stat_statements：以管理员执行 CREATE EXTENSION pg_stat_statements，确认 shared_preload_libraries 已包含它，然后重启数据库服务再点「分析」。',
    )
  }
  if (/Access denied|denied for user|权限/i.test(text)) {
    return tt('slow.hintDenied', '当前账号没有 performance_schema 的读取权限：请让 DBA 授予 SELECT ON performance_schema.* 后再试。')
  }
  if (/2002|2003|refused|Can't connect|连接|timed out|超时/i.test(text)) {
    return tt('slow.hintConn', '检查连接配置：数据库是否已启动、地址与端口是否正确，再点「分析」重试。')
  }
  return tt('slow.hintGeneric', '先确认连接可用，再降低耗时阈值或换一个库重试；仍失败请把原始信息交给 DBA。')
}

export default function SlowQueryPanel(props: SlowQueryPanelProps) {
  const c = props.c
  const isPg = () => c.dbType() === 'postgres'
  const rows = createMemo(() =>
    ((c.slow()?.queries ?? []) as SlowQueryItem[])
      .map((item) => normalizeSlowRow(c.dbType(), item, c.selected()))
      .sort((a, b) => (b.totalMs ?? 0) - (a.totalMs ?? 0)),
  )
  const meta = () => {
    const data = c.slow()
    if (!data) return ''
    return tt('slow.meta', '{count} 条 · {schema} · 阈值 ≥ {min} ms', {
      count: fmtInt(data.count ?? rows().length),
      schema: data.schema ? tt('slow.schemaOf', '库 {name}', { name: data.schema }) : tt('slow.allSchemas', '全部库'),
      min: fmtInt(data.min_ms ?? 0),
    })
  }

  return (
    <section class="panel dbv-slow-panel">
      <div class="panel-head">
        <span class="panel-title">{tt('slow.title', '慢查询分析')}</span>
        <span class="panel-meta">{tt('slow.sortedBy', '按总耗时排序')}</span>
      </div>
      <div class="dbv-slow-body">
        <p class="dbv-hint">
          {isPg()
            ? tt(
                'slow.sourcePg',
                '基于 pg_stat_statements 的聚合（只读）：需启用扩展并在 shared_preload_libraries 中预加载后重启数据库服务。',
              )
            : tt(
                'slow.sourceMy',
                '基于 performance_schema 的 digest 聚合（只读）：需要 performance_schema=ON 且当前账号有读取权限；不读慢查询日志文件。',
              )}
        </p>
        <div class="dbv-slow-form">
          <label class="dbv-inline-field">
            <span>{tt('slow.schema', '库')}</span>
            <select
              class="field-input"
              aria-label={tt('slow.schemaAria', '统计范围（库）')}
              value={c.slowSchema()}
              onChange={(event) => c.setSlowSchema(event.currentTarget.value)}
            >
              <option value="">{tt('slow.allSchemas', '全部库')}</option>
              <For each={c.dbs()}>{(db) => <option value={db.name}>{db.name}</option>}</For>
            </select>
          </label>
          <label class="dbv-inline-field">
            <span>{tt('slow.threshold', '阈值')}</span>
            <select
              class="field-input"
              aria-label={tt('slow.thresholdAria', '慢查询耗时阈值')}
              value={String(c.slowMinMs())}
              onChange={(event) => c.setSlowMinMs(Number(event.currentTarget.value) || 500)}
            >
              <For each={SLOW_MIN_MS}>{(ms) => <option value={String(ms)}>≥ {ms} ms</option>}</For>
            </select>
          </label>
          <label class="dbv-inline-field">
            <span>{tt('slow.limit', '条数')}</span>
            <select
              class="field-input"
              aria-label={tt('slow.limitAria', '返回条数（按总耗时倒序）')}
              value={String(c.slowLimit())}
              onChange={(event) => c.setSlowLimit(Number(event.currentTarget.value) || 20)}
            >
              <For each={SLOW_LIMITS}>{(n) => <option value={String(n)}>{n} 条</option>}</For>
            </select>
          </label>
          <button
            type="button"
            class="btn btn-primary"
            disabled={c.slowBusy() || !c.selected()}
            onClick={() => c.runSlow()}
          >
            {c.slowBusy() ? tt('slow.runningBtn', '分析中…') : tt('slow.run', '分析')}
          </button>
        </div>

        <Show when={c.slowBusy()}>
          <Loading inline label={tt('slow.running', '正在分析慢查询')} />
        </Show>
        <Show when={!c.slowBusy() && !c.slowError()}>
          <Show
            when={c.slowLoaded()}
            fallback={
              <p class="dbv-hint">
                {tt('slow.idle', '选好库与阈值后点「分析」；阈值越低、条数越多，聚合查询本身越慢（只读，不改服务端）。')}
              </p>
            }
          >
            <Show when={!(isPg() && c.slow()?.available === false)}>
              <p class="dbv-hint">{meta()}</p>
            </Show>
            <Show when={isPg() && c.slow()?.available === false}>
              <p class="dbv-slow-hint">
                {tt('slow.pgUnavailable', '慢查询统计尚不可用：需启用 pg_stat_statements 扩展并预加载后重启数据库服务。')}
              </p>
              <p class="dbv-hint">{c.slow()?.hint || slowHint('pg_stat_statements')}</p>
            </Show>
            <Show when={c.slow()?.hint && !(isPg() && c.slow()?.available === false)}>
              <p class="dbv-hint">{c.slow()?.hint}</p>
            </Show>
            <Show
              when={rows().length > 0}
              fallback={
                <p class="dbv-hint">
                  {tt('slow.empty', '当前阈值下没有聚合慢查询：把阈值调到 100 ms 或选「全部库」再看。')}
                </p>
              }
            >
              <div class="dbv-result-scroll">
                <table class="dbv-result-table dbv-slow-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('slow.colSql', 'SQL 摘要')}</th>
                      <th scope="col" class="dbv-num">{tt('slow.colExec', '执行次数')}</th>
                      <th scope="col" class="dbv-num">{tt('slow.colTotal', '总耗时')}</th>
                      <th scope="col" class="dbv-num">{tt('slow.colAvg', '平均')}</th>
                      <th scope="col" class="dbv-num">{tt('slow.colMax', '最大')}</th>
                      <th scope="col" class="dbv-num">{tt('slow.colRows', '扫描行数')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={rows()}>
                      {(row: SlowRow) => (
                        <tr>
                          <td>
                            <span
                              class="dbv-slow-sql mono"
                              title={[row.sql, row.digest ? `digest: ${row.digest}` : '', row.schema ? `库: ${row.schema}` : '']
                                .filter(Boolean)
                                .join('\n\n')}
                            >
                              {row.sql.length > 120 ? `${row.sql.slice(0, 120)}…` : row.sql}
                            </span>
                          </td>
                          <td class="dbv-num">{fmtInt(row.executions)}</td>
                          <td class="dbv-num">{fmtMs(row.totalMs)}</td>
                          <td class="dbv-num">{fmtMs(row.avgMs)}</td>
                          <td class="dbv-num">{fmtMs(row.maxMs)}</td>
                          <td class="dbv-num">
                            {typeof row.rowsExamined === 'number' ? fmtInt(Math.round(row.rowsExamined)) : '—'}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
            <Show when={(c.slow()?.warnings ?? []).length > 0}>
              <p class="dbv-hint">
                {tt('slow.warnings', '有 {n} 行无法解析，已跳过（不影响其余结果）', {
                  n: c.slow()?.warnings?.length ?? 0,
                })}
              </p>
            </Show>
          </Show>
        </Show>
        <Show when={c.slowError()}>
          <ErrorState
            compact
            title={tt('slow.failed', '慢查询分析失败')}
            message={c.slowError()}
            hint={slowHint(c.slowError())}
            onRetry={() => c.runSlow()}
          />
        </Show>
      </div>
    </section>
  )
}
