// 运维区：连接信息（INFO 摘要 + keyspace）+ 四张指标卡（内存 / 碎片率 / AOF·RDB / 慢查询 24h）
// + 慢查询明细表。只读为主，唯一的写操作是 BGSAVE（后台落盘，异步，完成后回读）。
import { For, Show } from 'solid-js'
import { Loading, StatusDot } from '../../components'
import { fmtAgo, fmtBytes, fmtClock, fmtDurUS, fmtInt, fmtUptime, keyspaceTotal } from './api'
import type { RedisController } from './useRedis'

/** 指标卡口径：最近 24h 慢查询条数。 */
const OPS_SLOWLOG_WINDOW_S = 86400

export default function OpsSection(props: { c: RedisController }) {
  const s = () => props.c.state

  const hitRate = () => {
    const stats = s().info?.stats
    if (!stats) return '—'
    const hits = stats.keyspace_hits || 0
    const misses = stats.keyspace_misses || 0
    const total = hits + misses
    return total ? `${((hits / total) * 100).toFixed(1)}%` : '—'
  }

  const keyspaceNames = () => Object.keys(s().info?.keyspace ?? {}).sort()
  const keyspaceCount = (name: string): string => {
    const m = /keys=(\d+)/.exec(String(s().info?.keyspace?.[name] ?? ''))
    return m ? m[1] : '?'
  }

  const memoryPercent = () => {
    const mem = s().memory
    if (!mem || mem.maxmemory <= 0) return 0
    return Math.min(100, (mem.used / mem.maxmemory) * 100)
  }

  const slowRecent = () => {
    const cutoff = Math.floor(Date.now() / 1000) - OPS_SLOWLOG_WINDOW_S
    return (s().slowlog?.entries ?? []).filter((entry) => entry && entry.ts >= cutoff).length
  }

  return (
    <>
      <section class="panel redis-info-panel" aria-label="连接信息">
        <div class="panel-head">
          <span class="panel-title">连接信息</span>
          <span class="panel-meta">
            内存 / 连接 / 命中率 / keyspace
            <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadInfo()}>
              刷新
            </button>
          </span>
        </div>
        <div class="redis-info">
          <Show when={s().infoError}>
            <div class="redis-notice redis-notice-fail" role="alert">
              信息读取失败：{s().infoError}
            </div>
          </Show>
          <Show when={!s().infoError && !s().info}>
            <Loading inline label="正在读取连接信息" />
          </Show>
          <Show when={s().info}>
            {(info) => (
              <>
                <div class="redis-stats">
                  <div class="redis-stat">
                    <span class="redis-stat-label">服务版本</span>
                    <span class="redis-stat-value">{info().server.version || '—'}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">运行时长</span>
                    <span class="redis-stat-value">{fmtUptime(info().server.uptime_s)}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">客户端连接</span>
                    <span class="redis-stat-value">{fmtInt(info().clients.connected)}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">TCP 端口</span>
                    <span class="redis-stat-value">{fmtInt(info().server.tcp_port)}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">内存使用</span>
                    <span class="redis-stat-value">{info().memory.used_memory_human || '—'}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">内存峰值</span>
                    <span class="redis-stat-value">{info().memory.used_memory_peak_human || '—'}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">最大内存</span>
                    <span class="redis-stat-value">{info().memory.maxmemory_human || '不限制'}</span>
                  </div>
                  <div class="redis-stat">
                    <span class="redis-stat-label">命中率</span>
                    <span class="redis-stat-value">{hitRate()}</span>
                  </div>
                </div>
                <div class="redis-keyspace">
                  <span class="redis-stat-label">keyspace</span>
                  <Show when={keyspaceNames().length === 0}>
                    <span class="muted">没有任何键</span>
                  </Show>
                  <For each={keyspaceNames()}>
                    {(name) => (
                      <span class="redis-ks-chip">
                        {name} · {keyspaceCount(name)} 个键
                      </span>
                    )}
                  </For>
                  <span class="muted">（键总数 {fmtInt(keyspaceTotal(info()))}）</span>
                </div>
              </>
            )}
          </Show>
        </div>
      </section>

      <div class="redis-ops-host">
        <div class="redis-ops-grid">
          {/* 卡 1：内存用量 */}
          <div class="redis-ops-card">
            <span class="redis-ops-label">内存用量</span>
            <Show when={s().memoryError}>
              <div class="redis-ops-value" title={s().memoryError}>
                —
              </div>
              <div class="redis-ops-sub">读取失败</div>
            </Show>
            <Show when={!s().memoryError && !s().memory}>
              <div class="redis-ops-value">…</div>
            </Show>
            <Show when={s().memory}>
              {(mem) => (
                <>
                  <div class="redis-ops-value" title={mem().maxmemory_policy ? `淘汰策略：${mem().maxmemory_policy}` : undefined}>
                    {fmtBytes(mem().used)}
                  </div>
                  <div class="redis-ops-bar">
                    <div
                      class={['redis-ops-bar-fill', { 'is-hot': mem().maxmemory > 0 && memoryPercent() >= 80, 'is-none': mem().maxmemory <= 0 }]}
                      style={mem().maxmemory > 0 ? { width: `${memoryPercent().toFixed(1)}%` } : undefined}
                    />
                  </div>
                  <div class="redis-ops-sub">
                    {mem().maxmemory > 0
                      ? `${fmtBytes(mem().used)} / ${fmtBytes(mem().maxmemory)}（${memoryPercent().toFixed(1)}%）`
                      : `未设上限（maxmemory=0）${mem().maxmemory_policy ? ` · ${mem().maxmemory_policy}` : ''}`}
                  </div>
                </>
              )}
            </Show>
          </div>

          {/* 卡 2：碎片率 */}
          <div class="redis-ops-card">
            <span class="redis-ops-label">内存碎片率</span>
            <Show when={s().memoryError}>
              <div class="redis-ops-value">—</div>
              <div class="redis-ops-sub">读取失败</div>
            </Show>
            <Show when={!s().memoryError && !s().memory}>
              <div class="redis-ops-value">…</div>
            </Show>
            <Show when={!s().memoryError && s().memory}>
              {(mem) => (
                <Show
                  when={mem().fragmentation_ratio > 0}
                  fallback={
                    <>
                      <div class="redis-ops-value">—</div>
                      <div class="redis-ops-sub">服务端未返回碎片率</div>
                    </>
                  }
                >
                  <div class={['redis-ops-value', mem().fragmentation_ratio >= 1.5 ? 'is-warn' : 'is-ok']}>
                    {mem().fragmentation_ratio.toFixed(2)}
                  </div>
                  <div class="redis-ops-sub">
                    {mem().fragmentation_ratio >= 1.5 ? '偏高（≥1.5），关注淘汰与内存交换' : '正常（<1.5）'}
                  </div>
                </Show>
              )}
            </Show>
          </div>

          {/* 卡 3：AOF / RDB */}
          <div class="redis-ops-card">
            <span class="redis-ops-label">AOF / RDB</span>
            <Show when={s().persistError}>
              <div class="redis-ops-value">—</div>
              <div class="redis-ops-sub">读取失败</div>
            </Show>
            <Show when={!s().persistError && !s().persist}>
              <div class="redis-ops-value">…</div>
            </Show>
            <Show when={s().persist}>
              {(persist) => (
                <>
                  <div class="redis-ops-dots">
                    <div class="redis-ops-dot-row" title={persist().aof_enabled && persist().aof_last_write_status !== 'ok' ? 'AOF 最近一次写入状态异常，可能丢数据' : undefined}>
                      <StatusDot
                        tone={persist().aof_enabled ? (persist().aof_last_write_status === 'ok' ? 'ok' : 'fail') : 'na'}
                        label={`AOF ${
                          persist().aof_enabled
                            ? persist().aof_last_write_status === 'ok'
                              ? '开启 · 写入正常'
                              : '开启 · 写入异常'
                            : '关闭'
                        }`}
                      />
                    </div>
                    <div class="redis-ops-dot-row" title={`上次保存时刻 ${fmtClock(persist().rdb_last_save_time)}`}>
                      <StatusDot
                        tone={persist().rdb_bgsave_in_progress ? 'warn' : 'ok'}
                        label={persist().rdb_bgsave_in_progress ? 'RDB BGSAVE 进行中' : `RDB 上次保存 ${fmtAgo(persist().rdb_last_save_time)}`}
                      />
                    </div>
                  </div>
                  <div class="redis-ops-sub">未落盘变更 {fmtInt(persist().rdb_changes_since_save)} 个键</div>
                  <button
                    type="button"
                    class="btn btn-ghost redis-ops-action"
                    disabled={s().bgBusy}
                    onClick={() => void props.c.runBgsave()}
                  >
                    {s().bgBusy ? '触发中…' : '立即落盘（BGSAVE）'}
                  </button>
                </>
              )}
            </Show>
          </div>

          {/* 卡 4：慢查询（24h） */}
          <div class="redis-ops-card">
            <span class="redis-ops-label">慢查询（24h）</span>
            <Show when={s().slowlogError}>
              <div class="redis-ops-value">—</div>
              <div class="redis-ops-sub">读取失败</div>
            </Show>
            <Show when={!s().slowlogError && !s().slowlogLoaded}>
              <div class="redis-ops-value">…</div>
            </Show>
            <Show when={!s().slowlogError && s().slowlogLoaded}>
              <div class={['redis-ops-value', slowRecent() > 0 ? 'is-warn' : 'is-ok']}>{fmtInt(slowRecent())}</div>
              <div class="redis-ops-sub">缓冲区共 {fmtInt(s().slowlog?.count ?? 0)} 条 · 明细见下方「慢查询」</div>
            </Show>
          </div>
        </div>
      </div>

      <section class="panel redis-slow-panel" aria-label="慢查询">
        <div class="panel-head">
          <span class="panel-title">慢查询</span>
          <span class="panel-meta">SLOWLOG</span>
        </div>
        <div class="redis-slowlog">
          <p class="redis-slow-note">
            仅记录执行时间超过 slowlog-log-slower-than（默认 10000µs = 10ms）的命令；缓冲区上限 slowlog-max-len（默认 128）条，读取时可能被截断。本页只读，不改动慢日志配置。
          </p>
          <Show when={s().slowlogError}>
            <div class="redis-notice redis-notice-fail" role="alert">
              慢查询读取失败：{s().slowlogError}
            </div>
          </Show>
          <Show when={!s().slowlogError && !s().slowlogLoaded}>
            <Loading inline label="正在读取慢查询" />
          </Show>
          <Show when={!s().slowlogError && s().slowlogLoaded && (s().slowlog?.entries ?? []).length === 0}>
            <div class="panel-empty">暂无慢查询记录——所有命令都在阈值之内。</div>
          </Show>
          <Show when={!s().slowlogError && (s().slowlog?.entries ?? []).length > 0}>
            <div class="redis-key-host">
              <table class="redis-table">
                <thead>
                  <tr>
                    <th scope="col">#</th>
                    <th scope="col">时间</th>
                    <th scope="col">耗时</th>
                    <th scope="col">命令 / 参数</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={s().slowlog?.entries ?? []}>
                    {(entry) => {
                      const full = `${entry.command}${entry.args_summary ? ` ${entry.args_summary}` : ''}`
                      return (
                        <tr>
                          <td class="redis-slow-id" data-label="#">{fmtInt(entry.id)}</td>
                          <td class="redis-slow-time" data-label="时间">{fmtClock(entry.ts)}</td>
                          <td class="redis-slow-dur" data-label="耗时">{fmtDurUS(entry.duration_us)}</td>
                          <td class="redis-slow-cmd" data-label="命令" title={full}>
                            {full}
                          </td>
                        </tr>
                      )
                    }}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </div>
      </section>
    </>
  )
}
