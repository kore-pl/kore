// 连接实例卡与连接状态统计：实例卡是选择器（aria-pressed 双通道），
// 不可达时给白话原因 + 下一步；状态区把 status 方法的指标画成紧凑网格。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import { fmtInt, fmtPct, fmtUptime, tt } from './api'
import { instanceHint, versionText } from './useDb'
import type { DbController } from './useDb'

export interface PanelProps {
  c: DbController
}

/** 连接实例面板：标题 + 数量 + 设置入口；空态 / 错误态 / 卡片列表三态齐全。 */
export function InstancesPanel(props: PanelProps) {
  const c = props.c
  const engine = () => (c.dbType() === 'postgres' ? 'PostgreSQL' : 'MySQL')

  return (
    <section class="panel dbv-inst-panel">
      <div class="panel-head">
        <span class="panel-title">{tt('instances.title', '{engine} 连接', { engine: engine() })}</span>
        <span class="panel-meta">
          <Show when={c.instances().length > 0}>
            {tt('instances.count', '{n} 个连接', { n: c.instances().length })}
          </Show>
          <button type="button" class="btn btn-ghost dbv-mini-btn" onClick={() => c.openConfig()}>
            {tt('instances.settings', '连接设置')}
          </button>
        </span>
      </div>
      <div class="dbv-inst-body">
        <Show when={c.loadError()}>
          <ErrorState
            compact
            title={tt('instances.loadFailed', '读取连接失败')}
            message={c.loadError()}
            hint={instanceHint(c.loadError(), c.dbType())}
            onRetry={() => c.loadInstances(false)}
          />
        </Show>
        <Show when={!c.loadError()}>
          <Show
            when={c.instances().length > 0}
            fallback={
              <Show
                when={!c.loadingInstances()}
                fallback={<Loading label={tt('instances.loading', '正在读取连接')} />}
              >
                <EmptyState
                  compact
                  title={
                    c.dbType() === 'postgres'
                      ? tt('instances.noPg', '还没有 PostgreSQL 连接')
                      : tt('instances.noMy', '还没有数据库连接')
                  }
                  description={
                    c.instHint() ||
                    (c.dbType() === 'postgres'
                      ? tt('instances.noPgHint', '在连接设置里填写地址、端口、用户名与密码后即可连接。')
                      : tt('instances.noMyHint', '本机已检测到数据库时可一键连接；远程数据库请手动填写地址与账号。'))
                  }
                  actionText={tt('instances.configure', '配置连接')}
                  onAction={() => c.openConfig()}
                />
              </Show>
            }
          >
            <div class="dbv-instances" role="list" aria-label={tt('instances.listLabel', '数据库连接列表')}>
              <For each={c.instances()}>
                {(inst) => (
                  // aria-pressed 的 JSX 类型只接受 'true'/'false' 字符串，不能直接传 boolean。
                  <button
                    type="button"
                    role="listitem"
                    class={['dbv-instance', { 'is-active': c.selected() === inst.name }]}
                    aria-pressed={c.selected() === inst.name ? 'true' : 'false'}
                    onClick={() => c.selectInstance(inst.name)}
                  >
                    <span class="dbv-inst-head">
                      <span class="dbv-inst-name">
                        {inst.name === 'default' ? tt('instances.default', '默认连接') : inst.name}
                      </span>
                      <StatusDot
                        tone={inst.reachable ? 'ok' : 'fail'}
                        label={inst.reachable ? tt('instances.reachable', '可达') : tt('instances.unreachable', '不可达')}
                        detail={inst.error}
                      />
                    </span>
                    <span class="dbv-inst-meta">
                      {inst.host || '—'}:{inst.port || (c.dbType() === 'postgres' ? 5432 : 3306)}
                    </span>
                    <Show
                      when={inst.reachable}
                      fallback={
                        <>
                          <span class="dbv-inst-error">
                            {tt('instances.connectFailed', '连接失败：')}
                            {inst.error || tt('instances.unknownReason', '原因未知')}
                          </span>
                          <span class="dbv-inst-hint">
                            {tt('instances.howto', '怎么办：')}
                            {instanceHint(inst.error, c.dbType())}
                          </span>
                        </>
                      }
                    >
                      <span class="dbv-inst-version">{versionText(inst.version)}</span>
                    </Show>
                  </button>
                )}
              </For>
            </div>
          </Show>
        </Show>
      </div>
    </section>
  )
}

/** 连接状态统计：MySQL 与 PostgreSQL 的指标不同，各自成表。 */
export function StatusPanel(props: PanelProps) {
  const c = props.c
  const stats = () => {
    const data = c.status()
    if (!data) return []
    if (c.dbType() === 'postgres') {
      return [
        [tt('status.connections', '连接数'), fmtInt(data.connections)],
        [tt('status.databases', '数据库'), fmtInt(data.databases)],
        [tt('status.uptime', '运行时长'), fmtUptime(data.uptime_s)],
        [tt('status.cacheHit', '缓存命中率'), fmtPct(data.cache_hit_ratio)],
        [tt('status.blocksHit', '命中块'), fmtInt(data.blocks_hit)],
        [tt('status.version', '版本'), data.version || '—'],
      ] as Array<[string, string]>
    }
    return [
      [tt('status.threads', '连接线程'), fmtInt(data.threads_connected)],
      [tt('status.uptime', '运行时长'), fmtUptime(data.uptime_s)],
      [tt('status.queries', '查询总数'), fmtInt(data.queries)],
      [tt('status.slowQueries', '慢查询'), fmtInt(data.slow_queries)],
      [tt('status.maxConnections', '最大连接'), fmtInt(data.max_connections)],
      [tt('status.version', '版本'), data.version || '—'],
    ] as Array<[string, string]>
  }

  return (
    <Show when={c.selected()}>
      <section class="panel dbv-status-panel">
        <div class="panel-head">
          <span class="panel-title">{tt('status.title', '连接状态')}</span>
          <span class="panel-meta">
            {c.currentInstance()?.name === 'default'
              ? tt('instances.default', '默认连接')
              : c.currentInstance()?.name}
          </span>
        </div>
        <div class="dbv-status">
          <Show when={c.statusError()}>
            <ErrorState
              compact
              title={tt('status.failed', '状态读取失败')}
              message={c.statusError()}
              hint={instanceHint(c.statusError(), c.dbType())}
              onRetry={() => c.refreshStatus()}
            />
          </Show>
          <Show when={!c.statusError()}>
            <Show when={c.status()} fallback={<Loading inline label={tt('status.loading', '正在读取连接状态')} />}>
              <div class="dbv-stats">
                <For each={stats()}>
                  {([label, value]) => (
                    <div class="dbv-stat">
                      <span class="dbv-stat-label">{label}</span>
                      <span class="dbv-stat-value" title={value}>
                        {value}
                      </span>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>
        </div>
      </section>
    </Show>
  )
}
