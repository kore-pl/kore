// 服务关系：服务 → 监听端口 → 进程 / 容器，纯 HTML/CSS 关系卡，不引图表库。
// 增强数据（process / container）取不到时整块降级，主清单照常渲染。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { fmtCPU, fmtMem, serviceVersion } from './format'
import {
  TYPE_LABEL,
  TYPE_ORDER,
  enrichmentNote,
  foundServices,
  listeningPorts,
  pidOf,
  portsOfService,
  procNameOf,
  serviceOfPort,
  typeOf,
  uniqByPort,
} from './derive'
import type {
  ContainerEntry,
  EnrichNotes,
  ListeningPort,
  PortDiff,
  ProcessEntry,
  ProcessListener,
  Service,
} from './types'
import { Badge, ErrorCallout, Panel } from './ui'

/** 单张关系卡最多平铺 6 个端口，其余折叠。 */
const MAX_REL_PORTS = 6
/** 「未归属端口」最多列 12 个。 */
const MAX_UNOWNED = 12

export interface RelationsPanelProps {
  services: Service[] | null
  ports: ListeningPort[] | null
  listeners: ProcessListener[] | null
  procs: Record<number, ProcessEntry> | null
  byPort: Record<number, ContainerEntry> | null
  notes: EnrichNotes
  diff: PortDiff | null
  error: ApiError | null
  onRetry: () => void
}

/** 新建端口标记：首次记录基线时不算「新增」。 */
function isNewPort(diff: PortDiff | null, port: number): boolean {
  return !!diff && !diff.first && diff.newPorts.includes(port)
}

function RelationCard(props: {
  service: Service
  ports: ListeningPort[]
  listeners: ProcessListener[] | null
  procs: Record<number, ProcessEntry> | null
  byPort: Record<number, ContainerEntry> | null
  diff: PortDiff | null
}) {
  const version = () => serviceVersion(props.service)
  const firstPid = () => (props.ports.length ? pidOf(props.listeners, props.ports[0].port) : 0)
  const firstContainer = () => (props.ports.length ? props.byPort?.[props.ports[0].port] ?? null : null)
  const type = () => typeOf(props.service)
  return (
    <article class="disc-rel-card">
      <div class="disc-rel-head">
        <span class="disc-rel-name">{props.service.name || props.service.id}</span>
        <StatusDot
          tone={props.service.running ? 'ok' : 'warn'}
          label={props.service.running ? '运行中' : '未监听'}
          detail={props.service.running_hint}
        />
        <Show when={version()}>
          <span class="disc-rel-ver">{version()}</span>
        </Show>
      </div>
      <div class="disc-rel-ports">
        <Show
          when={props.ports.length > 0}
          fallback={
            <div class="disc-rel-empty">
              {props.service.port ? `默认端口 ${props.service.port} 上没有监听` : '没有可判定的监听端口'}
            </div>
          }
        >
          <For each={props.ports.slice(0, MAX_REL_PORTS)}>
            {(p) => {
              const pid = () => pidOf(props.listeners, p.port)
              const proc = () => (pid() && props.procs ? props.procs[pid()] : null)
              const container = () => props.byPort?.[p.port] ?? null
              const procText = () => procNameOf(p) || proc()?.name || (pid() ? `pid ${pid()}` : '')
              const res = () => {
                const entry = proc()
                return entry ? [fmtMem(entry.rss_kib), fmtCPU(entry.cpu_pct)].filter(Boolean).join(' · ') : ''
              }
              return (
                <div class="disc-rel-port">
                  <span class="disc-portnum">
                    :{p.port}
                    <Show when={isNewPort(props.diff, p.port)}>
                      <Badge tone="new">新增</Badge>
                    </Show>
                  </span>
                  <div class="disc-rel-chain">
                    <Show
                      when={procText()}
                      fallback={
                        <Badge tone="muted" title="非 root 运行时只能看到同 uid 进程的 socket">
                          进程未识别
                        </Badge>
                      }
                    >
                      <Badge tone="proc" title="监听该端口的进程">
                        {procText()}
                        <Show when={pid()}>
                          <span class="disc-badge-sub"> pid {pid()}</span>
                        </Show>
                      </Badge>
                    </Show>
                    <Show when={container()}>
                      {(entry) => (
                        <>
                          <span class="disc-arrow">→</span>
                          <Badge
                            tone="container"
                            title={`容器 ${entry().image || ''}${entry().running_for ? ` · 已运行 ${entry().running_for}` : ''}`}
                          >
                            {entry().name || entry().id || '容器'}
                          </Badge>
                        </>
                      )}
                    </Show>
                    <Show when={res()}>
                      <span class="disc-rel-res">{res()}</span>
                    </Show>
                  </div>
                </div>
              )
            }}
          </For>
          <Show when={props.ports.length > MAX_REL_PORTS}>
            <div class="disc-rel-more">
              另 {props.ports.length - MAX_REL_PORTS} 个端口（在下方「监听端口」里看全量）
            </div>
          </Show>
        </Show>
      </div>
      <div class="disc-ops disc-rel-ops">
        <Show when={firstPid()}>
          <a class="btn btn-ghost disc-jump" href="#/monitor/process" title={`在进程页查看 pid ${firstPid()}`}>
            看进程
          </a>
        </Show>
        <Show when={firstContainer()}>
          <a
            class="btn btn-ghost disc-jump"
            href="#/sites/appdeploy?section=container"
            title="在容器页查看这个端口背后的容器"
          >
            看容器
          </a>
        </Show>
        <Show when={type() === 'db'}>
          <a class="btn btn-ghost disc-jump" href="#/db/db" title="去数据库页连接这个数据库">
            打开数据库
          </a>
        </Show>
        <Show when={type() === 'cache'}>
          <a class="btn btn-ghost disc-jump" href="#/db/redis" title="去 Redis 页查看这个缓存服务">
            打开 Redis
          </a>
        </Show>
        <Show when={type() === 'web'}>
          <a class="btn btn-ghost disc-jump" href="#/sites/sites" title="去网站页配置由它承载的站点">
            管理网站
          </a>
        </Show>
      </div>
    </article>
  )
}

export default function RelationsPanel(props: RelationsPanelProps) {
  const services = () => foundServices(props.services)
  const open = () => uniqByPort(listeningPorts(props.ports))
  const unowned = () =>
    open().filter((p) => !serviceOfPort(props.services ?? [], p.port, procNameOf(p)))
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
  const hasAny = () => groups().length > 0 || unowned().length > 0

  return (
    <Panel title="服务关系" meta="服务 → 端口 → 进程 / 容器">
      <Show
        when={props.error}
        fallback={
          <Show when={props.services} fallback={<Loading label="正在整理服务与端口的关系" />}>
            <Show
              when={hasAny()}
              fallback={
                <EmptyState
                  compact
                  title="没有可画成关系的服务或端口"
                  description="本机还没装已知服务，或在听端口都是未识别的进程。"
                  actionText="重新探测"
                  onAction={props.onRetry}
                />
              }
            >
              <For each={groups()}>
                {(group) => (
                  <section class="disc-rel-group">
                    <div class="disc-rel-group-head">
                      <span class="disc-rel-group-title">{group.label}</span>
                      <span class="disc-rel-group-meta">
                        {group.list.length} 个服务 ·{' '}
                        {group.list.reduce(
                          (n, s) => n + portsOfService(services(), open(), s).length,
                          0,
                        )}{' '}
                        个监听端口
                      </span>
                    </div>
                    <div class="disc-rel-cards">
                      <For each={group.list}>
                        {(service) => (
                          <RelationCard
                            service={service}
                            ports={portsOfService(services(), open(), service)}
                            listeners={props.listeners}
                            procs={props.procs}
                            byPort={props.byPort}
                            diff={props.diff}
                          />
                        )}
                      </For>
                    </div>
                  </section>
                )}
              </For>

              <Show when={unowned().length > 0}>
                <section class="disc-rel-group">
                  <div class="disc-rel-group-head">
                    <span class="disc-rel-group-title">其他监听端口</span>
                    <span class="disc-rel-group-meta">
                      {unowned().length} 个端口没有匹配到已知服务
                    </span>
                  </div>
                  <div class="disc-rel-chips">
                    <For each={unowned().slice(0, MAX_UNOWNED)}>
                      {(p) => {
                        const pid = () => pidOf(props.listeners, p.port)
                        const container = () => props.byPort?.[p.port] ?? null
                        const name = () => procNameOf(p) || (pid() ? `pid ${pid()}` : '')
                        return (
                          <span class="disc-rel-chip">
                            <span class="disc-portnum">:{p.port}</span>
                            <Show when={name()}>
                              <Badge tone="proc">{name()}</Badge>
                            </Show>
                            <Show when={isNewPort(props.diff, p.port)}>
                              <Badge tone="new">新增</Badge>
                            </Show>
                            <Show when={container()}>
                              {(entry) => <Badge tone="container">{entry().name || '容器'}</Badge>}
                            </Show>
                          </span>
                        )
                      }}
                    </For>
                  </div>
                  <Show when={unowned().length > MAX_UNOWNED}>
                    <div class="disc-rel-more">
                      另 {unowned().length - MAX_UNOWNED} 个，见下方「监听端口」
                    </div>
                  </Show>
                  <div class="disc-ops">
                    <a class="btn btn-ghost disc-jump" href="#/monitor/process">
                      去进程页看全部端口
                    </a>
                  </div>
                </section>
              </Show>

              <p class="disc-note disc-note-small">{enrichmentNote(props.notes)}</p>
            </Show>
          </Show>
        }
      >
        {(err) => <ErrorCallout error={err()} onRetry={props.onRetry} />}
      </Show>
    </Panel>
  )
}
