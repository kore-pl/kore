// 容器抽屉：日志 / 详情 / 健康检查三态共用；详情底部带执行命令区。
import { Match, Show, Switch } from 'solid-js'
import { Drawer, ErrorState, Loading, StatusDot } from '../../components'
import { fmtBytes, healthLabel, stateLabel, tt, valueOr } from './api'
import ExecSection from './ExecSection'
import type { DrawerSection } from './useDrawer'

function healthTone(health: string): 'ok' | 'warn' | 'fail' | 'na' {
  if (health === 'healthy') return 'ok'
  if (health === 'unhealthy') return 'fail'
  if (health === 'starting') return 'warn'
  return 'na'
}

export default function ContainerDrawer(props: { drawer: DrawerSection }) {
  const state = () => props.drawer.state
  const title = () =>
    (state().mode === 'logs'
      ? tt('drawer.logs', '日志')
      : state().mode === 'health'
        ? tt('drawer.health', '健康检查')
        : tt('drawer.detail', '详情')) + ` · ${state().name}`

  return (
    <Drawer
      open={!!state().mode}
      title={title()}
      size="lg"
      ariaLabel={tt('drawer.aria', '容器详情')}
      onClose={() => props.drawer.close()}
    >
      <Show
        when={state().error}
        fallback={
          <Show
            when={!state().loading}
            fallback={<Loading label={tt('drawer.loading', '正在读取')} minHeight="120px" />}
          >
            <Switch>
              <Match when={state().mode === 'logs'}>
                <div class="ctr-field">
                  <span>{tt('drawer.since', '起始时间（可选，如 10m 或 2026-11-23T08:00:00）')}</span>
                  <input
                    value={state().since}
                    placeholder={tt('drawer.sincePlaceholder', '留空 = 不限')}
                    onInput={(event) => props.drawer.setSince(event.currentTarget.value)}
                  />
                </div>
                <button type="button" class="btn" onClick={() => void props.drawer.reload()}>
                  {tt('drawer.refetch', '重新拉取')}
                </button>
                <Show when={state().logs}>
                  {(logs) => (
                    <>
                      <Show
                        when={logs().lines.length > 0}
                        fallback={<p class="muted">{tt('drawer.noLogs', '该容器最近没有日志输出。')}</p>}
                      >
                        <pre class="ctr-log">{logs().lines.join('\n')}</pre>
                      </Show>
                      <Show when={logs().truncated}>
                        <p class="muted">
                          {tt('drawer.logsTruncated', '（输出超过 2 MiB 预算，已截断显示尾部）')}
                        </p>
                      </Show>
                    </>
                  )}
                </Show>
              </Match>

              <Match when={state().mode === 'health'}>
                <Show when={state().health}>
                  {(health) => (
                    <>
                      <dl class="ctr-detail">
                        <dt>{tt('drawer.runtimeState', '运行状态')}</dt>
                        <dd>
                          <StatusDot tone={health().running ? 'ok' : 'na'} label={stateLabel(health().status)} />
                        </dd>
                        <dt>{tt('drawer.healthState', '健康状态')}</dt>
                        <dd>
                          <StatusDot tone={healthTone(health().health)} label={healthLabel(health().health)} />
                        </dd>
                        <dt>{tt('drawer.isRunning', '是否运行中')}</dt>
                        <dd>{health().running ? tt('common.yes', '是') : tt('common.no', '否')}</dd>
                        <dt>{tt('drawer.restartCount', '重启次数')}</dt>
                        <dd class="mono">{valueOr(health().restart_count)}</dd>
                        <dt>{tt('drawer.startedAt', '启动时间')}</dt>
                        <dd class="mono">{valueOr(health().started_at)}</dd>
                      </dl>
                      <button type="button" class="btn" onClick={() => void props.drawer.reload()}>
                        {tt('drawer.recheck', '重新检查')}
                      </button>
                    </>
                  )}
                </Show>
              </Match>

              <Match when={state().mode === 'detail'}>
                <Show when={state().detail}>
                  {(detail) => (
                    <>
                      <dl class="ctr-detail">
                        <dt>{tt('drawer.image', '镜像')}</dt>
                        <dd class="mono">{valueOr(detail().image)}</dd>
                        <dt>{tt('drawer.state', '状态')}</dt>
                        <dd>
                          <StatusDot
                            tone={detail().state.running ? 'ok' : 'na'}
                            label={stateLabel(detail().state.status)}
                          />
                        </dd>
                        <dt>{tt('drawer.health', '健康检查')}</dt>
                        <dd>
                          <StatusDot tone={healthTone(detail().health)} label={healthLabel(detail().health)} />
                        </dd>
                        <dt>{tt('drawer.restartPolicy', '重启策略')}</dt>
                        <dd class="mono">{valueOr(detail().resources.restart_policy)}</dd>
                        <dt>{tt('drawer.restartCount', '重启次数')}</dt>
                        <dd class="mono">{valueOr(detail().state.restart_count)}</dd>
                        <dt>{tt('drawer.startedAt', '启动时间')}</dt>
                        <dd class="mono">{valueOr(detail().state.started_at)}</dd>
                        <dt>{tt('drawer.networkIp', '网络 IP')}</dt>
                        <dd class="mono">{valueOr(detail().network.ip)}</dd>
                        <dt>{tt('drawer.memLimit', '资源限额')}</dt>
                        <dd>
                          {detail().resources.memory_limit
                            ? fmtBytes(detail().resources.memory_limit)
                            : tt('drawer.unlimited', '不限制')}
                        </dd>
                        <dt>{tt('drawer.ports', '端口映射（{n}）', { n: detail().network.ports?.length ?? 0 })}</dt>
                        <Show
                          when={detail().network.ports?.length}
                          fallback={<dd>{tt('drawer.noPorts', '未发布端口')}</dd>}
                        >
                          <dd class="mono ctr-port-list">
                            <ul>
                              {detail().network.ports.map((port) => (
                                <li>
                                  {valueOr(port.host_ip === '' ? '0.0.0.0' : port.host_ip)}:
                                  {valueOr(port.host_port)} → {port.container_port}/{port.protocol}
                                </li>
                              ))}
                            </ul>
                          </dd>
                        </Show>
                        <dt>{tt('drawer.mounts', '挂载 / 卷（{n}）', { n: detail().mounts?.length ?? 0 })}</dt>
                        <Show when={detail().mounts?.length} fallback={<dd>{tt('drawer.noMounts', '无挂载')}</dd>}>
                          <dd class="mono ctr-port-list">
                            <ul>
                              {detail().mounts.map((mount) => (
                                <li>
                                  {mount.type === 'volume'
                                    ? tt('drawer.volume', '卷 ')
                                    : tt('drawer.bind', '绑定 ')}
                                  {mount.source} → {mount.destination}
                                  {mount.rw
                                    ? tt('drawer.rw', '（读写）')
                                    : tt('drawer.ro', '（只读）')}
                                </li>
                              ))}
                            </ul>
                          </dd>
                        </Show>
                      </dl>
                      <ExecSection drawer={props.drawer} />
                    </>
                  )}
                </Show>
              </Match>
            </Switch>
          </Show>
        }
      >
        <ErrorState
          title={tt('drawer.errorTitle', '读取失败')}
          message={state().error}
          hint={state().errorHint}
          code={state().errorCode}
          onRetry={() => void props.drawer.reload()}
        />
      </Show>
    </Drawer>
  )
}
