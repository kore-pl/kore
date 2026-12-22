// 概览：discover.summary 的结论 + 由 services / ports 现算的指标 + 插件安装建议。
// summary 不含计数，所有数字都从两份清单现算，不编造字段。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { foundServices, listeningPorts, pidOf, procNameOf, uniqByPort } from './derive'
import type { ListeningPort, ProcessListener, Service, Summary } from './types'
import { ErrorCallout, Metric, Panel } from './ui'

export interface OverviewPanelProps {
  summary: Summary | null
  error: ApiError | null
  services: Service[] | null
  ports: ListeningPort[] | null
  listeners: ProcessListener[] | null
  loading: boolean
  onRetry: () => void
}

export default function OverviewPanel(props: OverviewPanelProps) {
  const svc = () => foundServices(props.services)
  const open = () => uniqByPort(listeningPorts(props.ports))
  const docker = () => svc().find((s) => s.id === 'docker') ?? null
  // 归属识别率：真实反映「非 root 看不到别的 uid 进程」，不假装全都有归属。
  const withProc = () => open().filter((p) => procNameOf(p) || pidOf(props.listeners, p.port)).length

  return (
    <Panel title="概览" meta="summary + services + ports">
      <Show
        when={props.error}
        fallback={
          <Show
            when={props.summary}
            fallback={
              <Show
                when={props.loading}
                fallback={
                  <div class="empty-state">
                    <p class="empty-state-text">没有读到汇总结果：插件可能刚启动或返回为空。</p>
                    <button type="button" class="btn btn-primary" onClick={() => props.onRetry()}>
                      重新探测
                    </button>
                  </div>
                }
              >
                <Loading label="正在读取本机服务发现结果" />
              </Show>
            }
          >
            {(summary) => (
              <>
                <div class="disc-overview-top">
                  <StatusDot
                    tone={summary().ready ? 'ok' : 'warn'}
                    label={summary().ready ? '本机已就绪' : '暂未检测到可用服务'}
                  />
                  <p class="disc-conclusion">{summary().conclusion}</p>
                </div>

                <div class="disc-metrics">
                  <Metric
                    hero
                    label="已检测服务"
                    value={`${svc().length} 个`}
                    hint={`共探测 ${(props.services ?? []).length} 项`}
                  />
                  <Metric
                    hero
                    label="在听端口"
                    value={`${open().length} 个`}
                    hint="同一端口 IPv4 / IPv6 各一条，这里按端口去重"
                  />
                  <Metric
                    label="Web 服务器"
                    value={summary().web_server || '未检测到'}
                    hint={summary().web_server ? '来自本机探测结果' : '可装 nginx / caddy'}
                  />
                  <Metric
                    label="数据库"
                    value={summary().db || '未检测到'}
                    hint={summary().db ? '来自本机探测结果' : '可装 MySQL / PostgreSQL'}
                  />
                  <Metric
                    label="容器运行时"
                    value={docker() ? 'Docker' : '未检测到'}
                    hint={
                      docker()
                        ? docker()?.running
                          ? '运行中'
                          : '已安装，未在监听'
                        : '可装 Docker 后用容器插件管理'
                    }
                  />
                  <Metric
                    label="已识别归属"
                    value={`${withProc()} / ${open().length}`}
                    hint={
                      withProc() < open().length
                        ? '其余端口需要管理员权限才能读取进程，这是系统权限限制'
                        : '全部端口都识别到了进程'
                    }
                  />
                </div>

                <div class="disc-suggest">
                  <div class="disc-suggest-head">
                    <h3 class="disc-suggest-title">
                      {summary().suggestions.length
                        ? `接下来可以装这些插件（${summary().suggestions.length} 条建议）`
                        : '暂时没有额外的安装建议'}
                    </h3>
                  </div>
                  <Show when={summary().suggestions.length > 0}>
                    <ul class="disc-suggest-list">
                      <For each={summary().suggestions}>
                        {(item) => (
                          <li class="disc-suggest-item">
                            <span class="disc-suggest-plugin">{item.plugin}</span>
                            <span class="disc-suggest-reason">{item.reason}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <div class="disc-ops">
                    <a class="btn btn-ghost" href="#/store">
                      去软件商店
                    </a>
                  </div>
                </div>
              </>
            )}
          </Show>
        }
      >
        {(err) => <ErrorCallout error={err()} onRetry={props.onRetry} />}
      </Show>
    </Panel>
  )
}
