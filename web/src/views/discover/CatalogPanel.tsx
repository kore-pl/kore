// 服务目录：按服务类型分组，列出端口 / 进程 / PID / 运行时长 / 资源占用与跳转。
// 版本列区分服务端与客户端来源；进程与容器列在增强插件缺失时显示「—」，不编造。
import { For, Show, createMemo } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { fmtCPU, fmtDur, fmtMem, serviceVersion, versionSourceLabel } from './format'
import {
  TYPE_LABEL,
  TYPE_ORDER,
  enrichmentNote,
  foundServices,
  listeningPorts,
  pidOf,
  portsOfService,
  typeOf,
  uniqByPort,
} from './derive'
import type {
  ContainerEntry,
  EnrichNotes,
  ListeningPort,
  PortDiff,
  ProcessDetail,
  ProcessEntry,
  ProcessListener,
  Service,
} from './types'
import { Badge, ErrorCallout, Note, Panel } from './ui'

export interface CatalogPanelProps {
  services: Service[] | null
  ports: ListeningPort[] | null
  listeners: ProcessListener[] | null
  procs: Record<number, ProcessEntry> | null
  byPort: Record<number, ContainerEntry> | null
  details: Record<number, ProcessDetail>
  notes: EnrichNotes
  diff: PortDiff | null
  error: ApiError | null
  onRetry: () => void
}

interface RowData {
  ports: ListeningPort[]
  pid: number
  proc: ProcessEntry | null
  detail: ProcessDetail | null
  container: ContainerEntry | null
  uptime: string
  res: string
}

function isNewPort(diff: PortDiff | null, port: number): boolean {
  return !!diff && !diff.first && diff.newPorts.includes(port)
}

/** 版本列的悬浮说明：客户端与服务端版本分开展示，绝不混成一个号。 */
function versionDetail(s: Service): string | undefined {
  const parts: string[] = []
  if (s.client_version) parts.push(`客户端 ${s.client_version}`)
  if (s.server_version) parts.push(`服务端 ${s.server_version}`)
  if (s.version_hint) parts.push(s.version_hint)
  return parts.length > 0 ? parts.join('；') : undefined
}

export default function CatalogPanel(props: CatalogPanelProps) {
  const services = () => foundServices(props.services)
  const open = () => uniqByPort(listeningPorts(props.ports))

  function rowOf(service: Service): RowData {
    const svcPorts = portsOfService(services(), open(), service)
    let pid = 0
    for (const p of svcPorts) {
      const found = pidOf(props.listeners, p.port)
      if (found) {
        pid = found
        break
      }
    }
    const proc = pid && props.procs ? props.procs[pid] : null
    const detail = pid ? props.details[pid] ?? null : null
    let container: ContainerEntry | null = null
    for (const p of svcPorts) {
      const entry = props.byPort?.[p.port] ?? null
      if (entry) {
        container = entry
        break
      }
    }
    const uptime =
      detail && detail.elapsed_s !== undefined && detail.elapsed_s !== null
        ? fmtDur(detail.elapsed_s)
        : container?.running_for || ''
    const res = proc ? [fmtMem(proc.rss_kib), fmtCPU(proc.cpu_pct)].filter(Boolean).join(' · ') : ''
    return { ports: svcPorts, pid, proc, detail, container, uptime, res }
  }

  const groups = () => {
    const byType: Record<string, Service[]> = {}
    for (const s of services()) {
      const key = typeOf(s)
      ;(byType[key] ??= []).push(s)
    }
    return TYPE_ORDER.filter((key) => (byType[key]?.length ?? 0) > 0).map((key) => ({
      key,
      label: TYPE_LABEL[key] || key,
      list: byType[key],
    }))
  }

  return (
    <Panel
      title="服务目录"
      meta={`已检测到 ${services().length} 个服务 / 共探测 ${(props.services ?? []).length} 项`}
    >
      <Show
        when={props.error}
        fallback={
          <Show when={props.services} fallback={<Loading label="正在读取本机服务目录" />}>
            <Show
              when={services().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="本机没有检测到任何已知服务"
                  description="nginx / MySQL / Redis / Docker 等都没找到；装好服务后重新探测即可。"
                  actionText="重新探测"
                  onAction={props.onRetry}
                />
              }
            >
              <For each={groups()}>
                {(group) => (
                  <section class="disc-cat-group">
                    <div class="disc-cat-group-head">
                      <span class="disc-cat-group-title">{group.label}</span>
                      <span class="disc-cat-group-meta">{group.list.length} 个</span>
                    </div>
                    <div class="disc-table-wrap">
                      <table class="plugin-table disc-table" aria-label={`服务目录：${group.label}`}>
                        <thead>
                          <tr>
                            <For
                              each={['服务', '版本', '状态', '端口', '进程 / PID', '运行时长', '资源占用', '操作']}
                            >
                              {(head) => <th scope="col">{head}</th>}
                            </For>
                          </tr>
                        </thead>
                        <tbody>
                          <For each={group.list}>
                            {(service) => {
                              // 行数据随 services / ports / 增强数据变化重算：For 的
                              // 回调体不是跟踪作用域，必须在 memo 里读信号。
                              const row = createMemo(() => rowOf(service))
                              // 标题文案在 memo 内一次取值：JSX 里重复调用 row() 不会被收窄。
                              const uptimeTitle = createMemo(() => {
                                const container = row().container
                                return container ? `运行时长来自容器状态：${container.status}` : undefined
                              })
                              const resTitle = createMemo(() => {
                                const data = row()
                                return data.res && data.proc
                                  ? `常驻内存 ${fmtMem(data.proc.rss_kib)} · CPU ${fmtCPU(data.proc.cpu_pct)}（process.list 采样）`
                                  : undefined
                              })
                              return (
                                <tr>
                                  <td data-label="服务">{service.name || service.id}</td>
                                  <td class="disc-mono" data-label="版本" title={versionDetail(service)}>
                                    <Show
                                      when={serviceVersion(service)}
                                      fallback={<span class="disc-muted">未获取</span>}
                                    >
                                      <span>{serviceVersion(service)}</span>
                                      <span class="disc-ver-src">{versionSourceLabel(service)}</span>
                                    </Show>
                                  </td>
                                  <td data-label="状态">
                                    <StatusDot
                                      tone={service.running ? 'ok' : 'warn'}
                                      label={service.running ? '运行中' : '未监听'}
                                      detail={service.running_hint}
                                    />
                                  </td>
                                  <td class="disc-num" data-label="端口">
                                    <Show
                                      when={row().ports.length > 0}
                                      fallback={service.port ? `${service.port}（未监听）` : '—'}
                                    >
                                      <span class="disc-portlist">
                                        <For each={row().ports.slice(0, 6)}>
                                          {(p, i) => (
                                            <>
                                              <Show when={i() > 0}>
                                                <span class="disc-sep">、</span>
                                              </Show>
                                              <span class="disc-portnum">
                                                {p.port}
                                                <Show when={isNewPort(props.diff, p.port)}>
                                                  <Badge tone="new">新增</Badge>
                                                </Show>
                                              </span>
                                            </>
                                          )}
                                        </For>
                                        <Show when={row().ports.length > 6}>
                                          <span class="disc-sep"> 另 {row().ports.length - 6} 个</span>
                                        </Show>
                                      </span>
                                    </Show>
                                  </td>
                                  <td class="disc-mono" data-label="进程 / PID">
                                    <Show
                                      when={row().pid}
                                      fallback={
                                        <span
                                          class="disc-muted"
                                          title="非 root 运行时只能看到同 uid 进程的 socket，进程名与 PID 可能为空"
                                        >
                                          —
                                        </span>
                                      }
                                    >
                                      {row().proc?.name || '进程'} · {row().pid}
                                    </Show>
                                  </td>
                                  <td class="disc-num" data-label="运行时长" title={uptimeTitle()}>
                                    {row().uptime || '—'}
                                  </td>
                                  <td class="disc-mono" data-label="资源占用" title={resTitle()}>
                                    {row().res || '—'}
                                  </td>
                                  <td data-label="操作">
                                    <div class="disc-row-ops">
                                      <Show when={row().pid}>
                                        <a class="btn btn-ghost" href="#/monitor/process">
                                          看进程
                                        </a>
                                      </Show>
                                      <Show when={row().container}>
                                        <a class="btn btn-ghost" href="#/sites/appdeploy?section=container">
                                          看容器
                                        </a>
                                      </Show>
                                      <Show when={group.key === 'db'}>
                                        <a class="btn btn-ghost" href="#/db/db">
                                          打开数据库
                                        </a>
                                      </Show>
                                      <Show when={group.key === 'cache'}>
                                        <a class="btn btn-ghost" href="#/db/redis">
                                          打开 Redis
                                        </a>
                                      </Show>
                                      <Show when={!row().pid && !row().container && group.key !== 'db' && group.key !== 'cache'}>
                                        <span class="disc-muted">—</span>
                                      </Show>
                                    </div>
                                  </td>
                                </tr>
                              )
                            }}
                          </For>
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </For>
              <Note small>{enrichmentNote(props.notes)}</Note>
            </Show>
          </Show>
        }
      >
        {(err) => <ErrorCallout error={err()} onRetry={props.onRetry} />}
      </Show>
    </Panel>
  )
}
