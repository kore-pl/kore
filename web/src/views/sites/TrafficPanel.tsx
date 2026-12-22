// 流量统计（旧 web/sites.js buildTrafficPanel）：site.traffic 只读解析 nginx 访问日志。
// 日志读不到时如实说明原因，不展示任何推算值；不轮询，只在挂载与点「刷新」时读取。
import { For, Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { site } from './api'
import { fmtBytes } from './format'
import { tt } from './copy'
import { InlineError, Panel } from './shared'
import type { SiteTrafficResult } from './types'

/** 不可用原因的人话解释（与后端 reason 枚举对齐）。 */
const REASONS: Record<string, string> = {
  no_log_file: '未开启访问日志，或在默认路径找不到日志文件',
  permission_denied: '日志文件存在，但插件没有读取权限',
  no_entries: '日志文件里没有可解析的访问记录',
}

function emptyText(r: SiteTrafficResult): string {
  const why = REASONS[r.reason ?? ''] ?? r.reason ?? tt('traffic.noLog', '没有可用的访问日志')
  const lines = [`${why}。`]
  if (r.reason === 'no_log_file') {
    lines.push(
      tt('traffic.noLogFix', '在站点配置里加 access_log 指向日志文件后，后续访问就会开始记录。'),
    )
  }
  if (r.reason === 'permission_denied') {
    lines.push(
      tt(
        'traffic.permFix',
        '日志通常是 root:adm 0640，需要让插件用户可读，或把日志放到插件数据目录后用日志路径指定。',
      ),
    )
  }
  if (r.reason === 'no_entries') {
    lines.push(tt('traffic.formatFix', '确认 access_log 使用 nginx 默认的 combined 格式。'))
  }
  if (r.hint) lines.push(r.hint)
  return lines.join(' ')
}

/** 流量统计面板。 */
export default function TrafficPanel(props: { domain: string }) {
  const [data, setData] = createSignal<SiteTrafficResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(false)
  let disposed = false

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const result = await site<SiteTrafficResult>('traffic', { domain: props.domain, lines: 500 })
      if (!disposed) setData(result)
    } catch (err) {
      if (!disposed) setError(toApiError(err))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  const statusText = () =>
    (data()?.status ?? []).map((item) => `${item.class}：${item.count}`).join(' · ')

  return (
    <Panel
      title={tt('traffic.title', '流量统计')}
      meta={tt('traffic.meta', '解析 nginx 访问日志（只读）')}
      actions={
        <button type="button" class="btn btn-ghost is-sm" disabled={loading()} onClick={() => void load()}>
          {loading() ? tt('traffic.loading', '读取中…') : tt('traffic.refresh', '刷新')}
        </button>
      }
    >
      <InlineError
        error={error()}
        title={tt('traffic.errorTitle', '流量统计读取失败')}
        hint={tt('traffic.errorHint', '插件 0.4.2 之前没有该方法，请到「软件商店 → 插件管理」升级站点插件后重试。')}
        onRetry={() => void load()}
      />
      <Show when={data()}>
        {(r) => (
          <Show
            when={r().available}
            fallback={
              <div class="sites-traffic-empty">
                <p class="sites-note">{emptyText(r())}</p>
                {/* tried 可选：用可选链直接取长度，避免重复调用 r() 无法收窄。 */}
                <Show when={r().tried?.length}>
                  <p class="field-hint">
                    {tt('traffic.tried', '已尝试：{paths}', { paths: (r().tried ?? []).join('、') })}
                  </p>
                </Show>
                <p class="field-hint">
                  {tt('traffic.scope', '统计口径：最近 {lines} 行日志；当前没有数据，不展示任何推算值。', {
                    lines: String(r().lines || 0),
                  })}
                </p>
              </div>
            }
          >
            <table class="rows sites-rows sites-traffic-table">
              <tbody>
                <tr>
                  <th>{tt('traffic.requests', '请求数')}</th>
                  <td>{String(r().total_requests || 0)}</td>
                </tr>
                <tr>
                  <th>{tt('traffic.bytes', '发送字节')}</th>
                  <td>{fmtBytes(r().bytes_sent)}</td>
                </tr>
                <tr>
                  <th>{tt('traffic.ips', '独立 IP')}</th>
                  <td>{String(r().unique_ips || 0)}</td>
                </tr>
                <tr>
                  <th>{tt('traffic.window', '时间范围')}</th>
                  <td>{`${r().window_start || '—'} ~ ${r().window_end || '—'}`}</td>
                </tr>
                <tr>
                  <th>{tt('traffic.parsed', '解析行数')}</th>
                  <td>
                    {tt('traffic.parsedValue', '{parsed} 行{skipped}', {
                      parsed: String(r().parsed || 0),
                      skipped: r().skipped ? tt('traffic.skipped', '（跳过 {n} 行）', { n: String(r().skipped) }) : '',
                    })}
                  </td>
                </tr>
                <tr>
                  <th>{tt('traffic.status', '状态分布')}</th>
                  <td>{statusText() || '—'}</td>
                </tr>
              </tbody>
            </table>

            <Show when={(r().top_paths ?? []).length > 0}>
              <details class="sites-traffic-detail" open={(r().top_paths ?? []).length <= 5}>
                <summary>{tt('traffic.topPaths', '热门路径 Top 10（{count}）', { count: String((r().top_paths ?? []).length) })}</summary>
                <table class="rows sites-rows sites-traffic-table">
                  <tbody>
                    <For each={r().top_paths}>
                      {(item, index) => (
                        <tr>
                          <th>{index() + 1}</th>
                          <td>
                            <span class="mono">{item.path}</span>
                            {` · ${item.count} 次`}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </details>
            </Show>

            <Show when={(r().top_ips ?? []).length > 0}>
              <details class="sites-traffic-detail" open={(r().top_ips ?? []).length <= 5}>
                <summary>{tt('traffic.topIps', '请求来源 IP Top 10（{count}）', { count: String((r().top_ips ?? []).length) })}</summary>
                <table class="rows sites-rows sites-traffic-table">
                  <tbody>
                    <For each={r().top_ips}>
                      {(item, index) => (
                        <tr>
                          <th>{index() + 1}</th>
                          <td>
                            <span class="mono">{item.ip}</span>
                            {` · ${item.count} 次`}
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </details>
            </Show>

            <Show when={r().hint}>
              <p class="field-hint">{r().hint}</p>
            </Show>
          </Show>
        )}
      </Show>
    </Panel>
  )
}
