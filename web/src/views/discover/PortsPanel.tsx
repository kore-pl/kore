// 监听端口：前端过滤（端口 / 进程名 / 地址 / 归属 / PID / 容器），不轮询；
// 新增端口显著标记；默认只渲染前 20 行，其余按需展开（手机 DOM 不随端口数膨胀）。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Loading from '../../components/Loading'
import { familyText } from './format'
import {
  listeningPorts,
  matchPort,
  ownerLabel,
  pidOf,
  procNameOf,
  uniqByPort,
} from './derive'
import type {
  ContainerEntry,
  ListeningPort,
  PortDiff,
  ProcessEntry,
  ProcessListener,
  Service,
} from './types'
import { Badge, ErrorCallout, Panel } from './ui'

export interface PortsPanelProps {
  ports: ListeningPort[] | null
  error: ApiError | null
  services: Service[] | null
  listeners: ProcessListener[] | null
  procs: Record<number, ProcessEntry> | null
  byPort: Record<number, ContainerEntry> | null
  diff: PortDiff | null
  filter: string
  onlyNew: boolean
  shown: number
  onFilter: (value: string) => void
  onOnlyNew: (value: boolean) => void
  onShowMore: () => void
  onRetry: () => void
}

function isNewPort(diff: PortDiff | null, port: number): boolean {
  return !!diff && !diff.first && diff.newPorts.includes(port)
}

export default function PortsPanel(props: PortsPanelProps) {
  const all = () => uniqByPort(listeningPorts(props.ports))
  const query = () => props.filter.trim().toLowerCase()
  const rows = () => {
    let list = all().filter((p) =>
      matchPort(p, query(), {
        services: props.services ?? [],
        listeners: props.listeners,
        byPort: props.byPort,
      }),
    )
    if (props.onlyNew) list = list.filter((p) => isNewPort(props.diff, p.port))
    return list
  }
  const visible = () => rows().slice(0, props.shown)
  const meta = () => {
    const parts = [`在听 ${all().length} 个`]
    if (query()) parts.push(`匹配 ${rows().length} 个`)
    if (props.onlyNew) parts.push('只看新增')
    if (rows().length > visible().length) parts.push(`当前显示 ${visible().length} 个`)
    return parts.join('，')
  }

  function clearRowsFilter() {
    if (props.onlyNew) props.onOnlyNew(false)
    else props.onFilter('')
  }

  return (
    <Panel id="disc-ports-panel" title="监听端口" meta={meta()}>
      <div class="disc-filter">
        <label class="field disc-filter-field">
          <span class="field-label">按端口或进程名过滤</span>
          <input
            class="field-input"
            type="search"
            value={props.filter}
            placeholder="例如 3306 / nginx / 127.0.0.1"
            autocomplete="off"
            aria-label="按端口或进程名过滤"
            onInput={(event) => props.onFilter(event.currentTarget.value)}
          />
        </label>
        <label class="disc-check">
          <input
            type="checkbox"
            checked={props.onlyNew}
            disabled={!props.diff || props.diff.first}
            title={
              !props.diff || props.diff.first
                ? '首次扫描只记录基线；下次打开本页或重新探测后才有「新增」可对比'
                : undefined
            }
            onChange={(event) => props.onOnlyNew(event.currentTarget.checked)}
          />
          <span>只看新增端口</span>
        </label>
      </div>

      <Show
        when={props.error}
        fallback={
          <Show when={props.ports} fallback={<Loading label="正在读取监听端口" />}>
            <Show
              when={all().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="没有发现任何监听端口"
                  description="可能刚启动、或服务都被防火墙挡住了；过一会儿再探测一次。"
                  actionText="重新探测"
                  onAction={props.onRetry}
                />
              }
            >
              <Show
                when={rows().length > 0}
                fallback={
                  <EmptyState
                    compact
                    title={props.onlyNew ? '这次扫描没有新增端口' : `没有端口或进程名匹配「${props.filter.trim()}」`}
                    description="换个关键词，或回到全部端口继续看。"
                    actionText={props.onlyNew ? '看全部端口' : '清空过滤'}
                    onAction={clearRowsFilter}
                  />
                }
              >
                <div class="disc-table-wrap">
                  <table class="plugin-table disc-table" aria-label="监听端口列表">
                    <thead>
                      <tr>
                        <For each={['端口', '协议', '归属', '进程 / PID', '容器', '监听地址']}>
                          {(head) => <th scope="col">{head}</th>}
                        </For>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={visible()}>
                        {(p) => {
                          // 访问器而非一次性取值：For 的回调体不是跟踪作用域，
                          // 在 JSX 里读 pid()/container() 才能在增强数据到达后刷新。
                          const pid = () => pidOf(props.listeners, p.port)
                          const proc = () => {
                            const id = pid()
                            return id && props.procs ? props.procs[id] : null
                          }
                          const pname = () => procNameOf(p) || proc()?.name || ''
                          const container = () => props.byPort?.[p.port] ?? null
                          return (
                            <tr class={{ 'disc-row-new': isNewPort(props.diff, p.port) }}>
                              <td class="disc-num" data-label="端口">
                                <span>{p.port}</span>
                                <Show when={isNewPort(props.diff, p.port)}>
                                  <Badge tone="new">新增</Badge>
                                </Show>
                              </td>
                              <td data-label="协议">{familyText(p.family)}</td>
                              <td data-label="归属">
                                {ownerLabel(props.services ?? [], p.port, procNameOf(p)) || '未识别'}
                              </td>
                              <td class="disc-mono" data-label="进程 / PID">
                                <Show
                                  when={pname() || pid()}
                                  fallback={
                                    <span
                                      class="disc-muted"
                                      title="非 root 运行时只能看到同 uid 进程的 socket，进程名可能为空"
                                    >
                                      —
                                    </span>
                                  }
                                >
                                  {pname() || '进程'}
                                  {pid() ? ` · ${pid()}` : ''}
                                </Show>
                              </td>
                              <td class="disc-mono" data-label="容器">
                                <Show when={container()} fallback={<span class="disc-muted">—</span>}>
                                  {container()?.name || container()?.id || '容器'}
                                </Show>
                              </td>
                              <td class="disc-mono" data-label="监听地址">
                                {p.addr || '—'}
                              </td>
                            </tr>
                          )
                        }}
                      </For>
                    </tbody>
                  </table>
                </div>

                <Show when={rows().length > visible().length}>
                  <div class="disc-more">
                    <button type="button" class="btn btn-ghost" onClick={() => props.onShowMore()}>
                      显示更多（还剩 {rows().length - visible().length} 个）
                    </button>
                  </div>
                </Show>
              </Show>
            </Show>
          </Show>
        }
      >
        {(err) => <ErrorCallout error={err()} onRetry={props.onRetry} />}
      </Show>
    </Panel>
  )
}
