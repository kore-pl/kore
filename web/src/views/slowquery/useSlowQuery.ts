// 慢查询视图控制器：连接多选、时间范围 / TopN / 阈值 / 排序，并发读取各连接 slowlog，
// 单连接失败不拖垮其余结果；执行计划按需读取。不建定时器、不轮询。
import { createMemo, createStore } from 'solid-js'
import {
  RANGES,
  downloadCsv,
  failureReason,
  invokeDb,
  loadInstances,
  normalizeRow,
  stripErr,
  tt,
  withinRange,
} from './data'
import type { FailedSource, PlanResult, SlowInstance, SlowQueryItem, SlowRow } from './types'

interface SlowState {
  instances: SlowInstance[]
  instancesLoaded: boolean
  picked: Record<string, boolean>
  rangeKey: string
  top: number
  minMs: number
  sortKey: 'totalMs' | 'executions' | 'rowsExamined'
  rows: SlowRow[]
  failed: FailedSource[]
  loaded: boolean
  busy: boolean
  msg: string
  msgErr: boolean
  planFor: SlowRow | null
  plan: PlanResult | null
  planBusy: boolean
  planErr: string
  disposed: boolean
}

export interface SlowController {
  instances: () => SlowInstance[]
  instancesLoaded: () => boolean
  picked: () => Record<string, boolean>
  rangeKey: () => string
  top: () => number
  minMs: () => number
  sortKey: () => string
  rows: () => SlowRow[]
  visibleRows: () => SlowRow[]
  failed: () => FailedSource[]
  loaded: () => boolean
  busy: () => boolean
  msg: () => string
  msgErr: () => boolean
  planFor: () => SlowRow | null
  plan: () => PlanResult | null
  planBusy: () => boolean
  planErr: () => string
  load: () => void
  togglePick: (key: string) => void
  setRange: (key: string) => void
  setTop: (value: number) => void
  setMinMs: (value: number) => void
  setSort: (key: 'totalMs' | 'executions' | 'rowsExamined') => void
  analyze: () => void
  showPlan: (row: SlowRow) => void
  closePlan: () => void
  exportCsv: () => void
  dispose: () => void
}

/** 连接的唯一键：引擎 + 名称（同名不同引擎不互相覆盖）。 */
export function instanceKey(inst: SlowInstance): string {
  return `${inst.engine}:${inst.name}`
}

export function createSlowController(): SlowController {
  const [S, setS] = createStore<SlowState>({
    instances: [],
    instancesLoaded: false,
    picked: {},
    rangeKey: '24h',
    top: 20,
    minMs: 500,
    sortKey: 'totalMs',
    rows: [],
    failed: [],
    loaded: false,
    busy: false,
    msg: '',
    msgErr: false,
    planFor: null,
    plan: null,
    planBusy: false,
    planErr: '',
    disposed: false,
  })
  const alive = (): boolean => !S.disposed
  const range = () => RANGES.find((item) => item.key === S.rangeKey) ?? RANGES[3]
  // 执行计划的归属比较用稳定键：store 代理与传入对象不是同一引用。
  const planKey = (row: SlowRow | null): string =>
    row ? `${row.engine}|${row.instance}|${row.digest}|${row.sql}` : ''

  const visibleRows = createMemo(() => {
    const key = S.sortKey
    return S.rows
      .filter((row) => withinRange(row, range()))
      .slice()
      .sort((a, b) => (Number(b[key]) || 0) - (Number(a[key]) || 0))
      .slice(0, S.top)
  })

  function load(): void {
    void loadInstances().then((data) => {
      if (!alive()) return
      const picked: Record<string, boolean> = {}
      for (const inst of data.instances) if (inst.reachable) picked[instanceKey(inst)] = true
      setS((s) => {
        s.instances = data.instances
        s.instancesLoaded = true
        s.picked = picked
        if (data.notes.length) {
          s.msg = data.notes.join('；')
          s.msgErr = true
        }
      })
    })
  }

  function togglePick(key: string): void {
    setS((s) => {
      s.picked = { ...s.picked, [key]: !s.picked[key] }
    })
  }

  function analyze(): void {
    if (S.busy) return
    const chosen = S.instances.filter((inst) => S.picked[instanceKey(inst)] && inst.reachable)
    if (chosen.length === 0) {
      setS((s) => {
        s.msg = tt('analyze.needPick', '请先勾选至少一个可达的数据库连接再分析')
        s.msgErr = true
      })
      return
    }
    setS((s) => {
      s.busy = true
      s.loaded = false
      s.msg = ''
      s.msgErr = false
      s.rows = []
      s.failed = []
      s.planFor = null
      s.plan = null
    })
    const jobs = chosen.map((inst) =>
      invokeDb<Record<string, unknown>>(inst.engine, 'slowlog', {
        instance: inst.name,
        min_ms: S.minMs,
        limit: S.top,
      }).then(
        (data) => ({ inst, data, error: '' }),
        (err: unknown) => ({ inst, data: null, error: err instanceof Error ? err.message : String(err) }),
      ),
    )
    Promise.all(jobs).then((results) => {
      if (!alive()) return
      const rows: SlowRow[] = []
      const failed: FailedSource[] = []
      for (const result of results) {
        const label = `${result.inst.engine === 'pg' ? 'PG' : 'MySQL'} · ${result.inst.name}`
        if (result.error) {
          failed.push({ name: label, reason: failureReason(result.error) })
          continue
        }
        const data = result.data ?? {}
        if (result.inst.engine === 'pg' && data.available === false) {
          failed.push({
            name: label,
            reason: tt('fail.pgUnavailable', 'pg_stat_statements 扩展未就绪（已安装并预加载后重启数据库服务再试）'),
          })
          continue
        }
        const queries = Array.isArray(data.queries) ? (data.queries as SlowQueryItem[]) : []
        for (const query of queries) {
          rows.push(normalizeRow(result.inst.engine, query, result.inst.name))
        }
        const warnings = Array.isArray(data.warnings) ? data.warnings : []
        if (warnings.length) {
          failed.push({
            name: label,
            reason: tt('fail.warnings', '有 {n} 行无法解析已跳过（不影响其余结果）', { n: warnings.length }),
          })
        }
      }
      setS((s) => {
        s.rows = rows
        s.failed = failed
        s.loaded = true
        s.busy = false
      })
    })
  }

  function showPlan(row: SlowRow): void {
    if (/\?/.test(row.sql)) {
      setS((s) => {
        s.planFor = row
        s.plan = null
        s.planBusy = false
        s.planErr = tt(
          'plan.params',
          '这条是归一化后的 SQL 摘要（含 ? 参数占位符），无法直接生成执行计划。请到「数据库」页用带上实际参数的完整 SQL 做 EXPLAIN 分析。',
        )
      })
      return
    }
    setS((s) => {
      s.planFor = row
      s.plan = null
      s.planBusy = true
      s.planErr = ''
    })
    const params: Record<string, unknown> = { instance: row.instance, sql: `EXPLAIN ${row.sql}`, limit: 50 }
    // PostgreSQL 的执行计划必须连到目标库；schema 字段在 PG 下就是数据库名。
    if (row.engine === 'pg' && row.schema) params.database = row.schema
    invokeDb<PlanResult>(row.engine, 'query', params).then(
      (data) => {
        if (!alive() || planKey(S.planFor) !== planKey(row)) return
        setS((s) => {
          s.planBusy = false
          s.plan = data ?? { columns: [], rows: [], row_count: 0, truncated: false }
        })
      },
      (err: unknown) => {
        if (!alive() || planKey(S.planFor) !== planKey(row)) return
        setS((s) => {
          s.planBusy = false
          s.planErr = tt(
            'plan.failed',
            '生成执行计划失败：{reason}。可到「数据库」页重试，或确认账号有 EXPLAIN 权限。',
            { reason: stripErr(err instanceof Error ? err.message : String(err)) },
          )
        })
      },
    )
  }

  function closePlan(): void {
    setS((s) => {
      s.planFor = null
      s.plan = null
      s.planErr = ''
      s.planBusy = false
    })
  }

  function exportCsv(): void {
    const rows = visibleRows()
    if (rows.length === 0) {
      setS((s) => {
        s.msg = tt('export.empty', '当前结果为空，没有可导出的记录')
        s.msgErr = true
      })
      return
    }
    const name = downloadCsv(rows)
    setS((s) => {
      s.msg = tt('export.ok', '已导出 {n} 条记录（{name}）', { n: rows.length, name })
      s.msgErr = false
    })
  }

  function dispose(): void {
    setS((s) => {
      s.disposed = true
    })
  }

  return {
    instances: () => S.instances,
    instancesLoaded: () => S.instancesLoaded,
    picked: () => S.picked,
    rangeKey: () => S.rangeKey,
    top: () => S.top,
    minMs: () => S.minMs,
    sortKey: () => S.sortKey,
    rows: () => S.rows,
    visibleRows,
    failed: () => S.failed,
    loaded: () => S.loaded,
    busy: () => S.busy,
    msg: () => S.msg,
    msgErr: () => S.msgErr,
    planFor: () => S.planFor,
    plan: () => S.plan,
    planBusy: () => S.planBusy,
    planErr: () => S.planErr,
    load,
    togglePick,
    setRange: (key) => setS((s) => { s.rangeKey = key }),
    setTop: (value) => setS((s) => { s.top = value }),
    setMinMs: (value) => setS((s) => { s.minMs = value }),
    setSort: (key) => setS((s) => { s.sortKey = key }),
    analyze,
    showPlan,
    closePlan,
    exportCsv,
    dispose,
  }
}

