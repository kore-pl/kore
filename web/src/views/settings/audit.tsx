// 操作审计分区：最近记录 + 时间范围 / 结果 / 关键字筛选 + 分页。
// 契约来源：internal/core/httpapi/handlers_audit.go（since 必填、limit ≤1000、order=desc）。
// 这是「审计入口」的迁移形态：完整审计视图（异常聚合、CSV 导出）仍待独立卡片。
import { For, Show, createSignal, flush, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import { toApiError, type ApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import { fetchAudit, type AuditRecord } from './api'
import { AuditIcon } from './icons'
import { SettingsSection } from './shared'

const PAGE_SIZE = 20

type RangeKey = '7d' | '30d'
type ResultKey = '' | 'ok' | 'failed'

function sinceOf(range: RangeKey): string {
  const days = range === '30d' ? 30 : 7
  // 去掉毫秒，保持与 Go time.RFC3339 的字面一致（服务端 since 必填且按 RFC3339 解析）。
  return new Date(Date.now() - days * 86_400_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

function resultTone(result: string): 'ok' | 'warn' | 'fail' | 'na' {
  if (result === 'ok') return 'ok'
  if (result === 'denied') return 'warn'
  if (result === 'error') return 'fail'
  return 'na'
}

function resultLabel(result: string): string {
  if (result === 'ok') return '成功'
  if (result === 'denied') return '被拒绝'
  if (result === 'error') return '失败'
  return result || '未知'
}

export default function AuditSection() {
  const [rows, setRows] = createSignal<AuditRecord[]>([])
  const [total, setTotal] = createSignal(0)
  const [offset, setOffset] = createSignal(0)
  const [range, setRange] = createSignal<RangeKey>('7d')
  const [result, setResult] = createSignal<ResultKey>('')
  const [keyword, setKeyword] = createSignal('')
  const [appliedKeyword, setAppliedKeyword] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)

  let disposed = false
  let seq = 0
  let controller: AbortController | undefined

  async function load(reset: boolean) {
    controller?.abort()
    const current = new AbortController()
    controller = current
    const mySeq = ++seq
    setLoading(true)
    setError(null)
    try {
      const body = await fetchAudit(
        {
          since: sinceOf(range()),
          limit: PAGE_SIZE,
          offset: reset ? 0 : offset(),
          order: 'desc',
          q: appliedKeyword(),
          result: result(),
        },
        current.signal,
      )
      if (disposed || mySeq !== seq) return
      setRows(reset ? body.records : [...rows(), ...body.records])
      setTotal(body.total)
      setOffset((reset ? 0 : offset()) + body.records.length)
    } catch (err) {
      if (disposed || mySeq !== seq) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setError(apiError)
    } finally {
      if (!disposed && mySeq === seq) setLoading(false)
    }
  }

  onSettled(() => {
    void load(true)
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  function changeRange(next: RangeKey) {
    setRange(next)
    // Solid 2.0 的 setter 在下一次 flush 前不更新读取值；先 flush 再用新值发请求。
    flush()
    void load(true)
  }
  function changeResult(next: ResultKey) {
    setResult(next)
    flush()
    void load(true)
  }
  function applyKeyword(event: SubmitEvent) {
    event.preventDefault()
    setAppliedKeyword(keyword().trim())
    flush()
    void load(true)
  }

  const failureCount = () => rows().filter((row) => row.result !== 'ok').length

  return (
    <SettingsSection
      id="settings-audit"
      title="操作审计"
      subtitle="谁在什么时候做了什么：登录、改设置、启停插件、执行危险操作都会留下记录。"
      icon={<AuditIcon />}
      actions={
        <button type="button" class="btn btn-ghost" disabled={loading()} onClick={() => void load(true)}>
          刷新
        </button>
      }
    >
      <div class="settings-filterbar">
        <label class="settings-filter">
          <span>时间范围</span>
          <select class="field-input settings-select" value={range()} onChange={(event) => changeRange(event.currentTarget.value as RangeKey)}>
            <option value="7d">最近 7 天</option>
            <option value="30d">最近 30 天</option>
          </select>
        </label>
        <label class="settings-filter">
          <span>结果</span>
          <select class="field-input settings-select" value={result()} onChange={(event) => changeResult(event.currentTarget.value as ResultKey)}>
            <option value="">全部</option>
            <option value="failed">只看失败 / 被拒</option>
            <option value="ok">只看成功</option>
          </select>
        </label>
        <form class="settings-filter settings-filter-grow" onSubmit={applyKeyword}>
          <label for="settings-audit-q">关键字</label>
          <div class="settings-filter-inline">
            <input
              id="settings-audit-q"
              class="field-input"
              type="search"
              placeholder="动作、目标、操作者…"
              value={keyword()}
              onInput={(event) => setKeyword(event.currentTarget.value)}
            />
            <button type="submit" class="btn">
              查询
            </button>
          </div>
        </form>
      </div>

      <div class="settings-audit-summary" role="status">
        共 {total()} 条 · 已显示 {rows().length} 条
        <Show when={rows().length > 0}>
          <span> · 本页非成功 {failureCount()} 条</span>
        </Show>
        <Show when={appliedKeyword()}>
          <span> · 关键字「{appliedKeyword()}」</span>
        </Show>
      </div>

      <Show when={!error()} fallback={
        <ErrorState
          compact
          title="审计记录读取失败"
          message={error()?.message}
          hint="请确认服务正在运行、当前账号有查看审计的权限，然后重试。"
          code={error()?.code}
          detail={error()?.detail === undefined ? undefined : JSON.stringify(error()?.detail)}
          onRetry={() => void load(true)}
        />
      }>
        <Show when={!loading() || rows().length > 0} fallback={<Loading label="正在读取审计记录" />}>
          <Show
            when={rows().length > 0}
            fallback={
              <EmptyState
                compact
                title="这段时间没有审计记录"
                description="登录、改设置、启停插件等操作都会留下记录；可以换更长的时间范围或清空筛选再试。"
                actionText="查看最近 30 天"
                onAction={() => changeRange('30d')}
              />
            }
          >
            <ul class="settings-audit-list">
              <For each={rows()}>
                {(row) => (
                  <li class="settings-audit-item">
                    <div class="settings-audit-top">
                      <StatusDot tone={resultTone(row.result)} label={resultLabel(row.result)} />
                      <span class="settings-audit-action">{row.action || '（未命名动作）'}</span>
                      <time class="settings-audit-time" datetime={row.at || undefined}>
                        {formatTime(row.at)}
                      </time>
                    </div>
                    <div class="settings-audit-meta">
                      <span>操作者 {row.subject || '—'}</span>
                      <Show when={row.plugin}>
                        <span>插件 {row.plugin}</span>
                      </Show>
                      <Show when={row.target}>
                        <span>目标 {row.target}</span>
                      </Show>
                      <Show when={row.capability}>
                        <span>权限 {row.capability}</span>
                      </Show>
                    </div>
                    <Show when={(row.detail ?? []).length > 0}>
                      <details class="settings-audit-detail">
                        <summary>详情</summary>
                        <dl>
                          <For each={row.detail}>
                            {(entry) => (
                              <>
                                <dt>{entry.key}</dt>
                                <dd>{entry.value}</dd>
                              </>
                            )}
                          </For>
                        </dl>
                      </details>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <Show when={rows().length < total()}>
              <div class="settings-load-more">
                <button type="button" class="btn" disabled={loading()} onClick={() => void load(false)}>
                  {loading() ? '加载中…' : `加载更多（还有 ${total() - rows().length} 条）`}
                </button>
              </div>
            </Show>
          </Show>
        </Show>
      </Show>
      <p class="settings-foot-note">
        审计只记录最终生效的操作与结果，不保存口令；来源地址按网段脱敏保存。
      </p>
    </SettingsSection>
  )
}
