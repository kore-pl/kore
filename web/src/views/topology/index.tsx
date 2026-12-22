// 此 key 对应旧模块 web/topology.js。
// 服务拓扑：把已装插件、运行中容器、监听端口、站点画成一张关系图（纯 SVG 手绘，零图表库）。
// 静态关系图优先 SVG（G-32 §13 判据 5）；单页只有一个图实例（判据 2）；
// 节点 hover / 键盘聚焦 / 手机点按都出读数面板（判据 11）；面板 fixed 挂视图顶层，
// 不被 stage 的 overflow 裁切（判据 12）。窄屏用 CSS 切到等价列表，不做 JS 宽度探测。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { apiGet, invoke, toApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { aggregate, CARD_H, CARD_W, layout, MAX_NODES } from './graph'
import type { ContainerEntry, PluginEntry, PortEntry, SiteEntry, SourceResult, TopoNode } from './graph'
import './topology.css'

const KIND: Record<string, { label: string; color: string }> = {
  site: { label: '站点', color: 'var(--kore-info)' },
  container: { label: '容器', color: 'var(--kore-success)' },
  port: { label: '端口', color: 'var(--kore-warning)' },
  plugin: { label: '插件', color: 'var(--kore-text-2)' },
  db: { label: '数据库', color: 'var(--kore-danger)' },
  other: { label: '其他', color: 'var(--kore-text-3)' },
}

interface TipState {
  node: TopoNode
  x: number
  y: number
}

interface ChartHook {
  count: () => number
  dispose: () => void
}

function kindOf(node: TopoNode): { label: string; color: string } {
  return KIND[node.kind] ?? KIND.other
}

/** 把 promise 的成败折成 SourceResult，单个源失败不拖垮整张图。 */
async function settled<T>(work: () => Promise<T>): Promise<SourceResult<T>> {
  try {
    return { ok: true, data: await work() }
  } catch (err) {
    return { ok: false, error: toApiError(err).message }
  }
}

export default function TopologyView() {
  const [model, setModel] = createSignal<ReturnType<typeof aggregate> | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [allFailed, setAllFailed] = createSignal(false)
  const [errorText, setErrorText] = createSignal('')
  const [tip, setTip] = createSignal<TipState | null>(null)
  const [lastTouch, setLastTouch] = createSignal(0)

  let generation = 0
  let disposed = false
  let controller: AbortController | null = null

  const nodes = () => model()?.nodes ?? []
  const edges = () => model()?.edges ?? []
  const notes = () => model()?.notes ?? []

  async function load(): Promise<void> {
    const gen = ++generation
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    setTip(null)
    const signal = ctrl.signal
    const [plugins, containers, sites, ports] = await Promise.all([
      settled(() => apiGet<{ plugins?: PluginEntry[] }>('/api/v1/plugins', { signal })),
      settled(() => invoke<{ containers?: ContainerEntry[] }>('container', 'list', { all: false })),
      settled(() => invoke<{ sites?: SiteEntry[] }>('site', 'list', {})),
      settled(() => invoke<PortEntry[]>('discover', 'ports', {})),
    ])
    if (disposed || gen !== generation) return
    const next = aggregate(plugins, containers, sites, ports)
    setModel(next)
    const failed = [plugins, containers, sites, ports].filter((r) => !r.ok)
    setAllFailed(failed.length === 4)
    setErrorText(failed.map((r) => r.error || '未知错误').join('；'))
    setLoading(false)
  }

  function showTip(node: TopoNode, clientX: number, clientY: number): void {
    const tw = 240
    const th = 118
    const vw = window.innerWidth
    const vh = window.innerHeight
    let x = clientX + 14
    let y = clientY + 14
    if (x + tw > vw - 8) x = clientX - tw - 14
    if (y + th > vh - 8) y = clientY - th - 14
    setTip({
      node,
      x: Math.max(8, Math.min(x, vw - tw - 8)),
      y: Math.max(8, Math.min(y, vh - th - 8)),
    })
  }

  function go(route: string): void {
    window.location.hash = `#/${route}`
  }

  onSettled(() => {
    void load()
    const hook: ChartHook = {
      count: () => (nodes().length > 0 ? 1 : 0),
      dispose: () => {
        setModel(null)
        setTip(null)
      },
    }
    ;(window as unknown as Record<string, unknown>).__koreTopoChart = hook
    return () => {
      disposed = true
      generation++
      controller?.abort()
      delete (window as unknown as Record<string, unknown>).__koreTopoChart
    }
  })

  const L = createMemo(() => layout(nodes()))

  const laidNodes = createMemo(() => {
    const pos = L().pos
    return nodes().flatMap((node) => (pos[node.id] ? [{ node, pos: pos[node.id] }] : []))
  })

  const edgePaths = createMemo(() => {
    const pos = L().pos
    return edges().flatMap((edge) => {
      const a = pos[edge.from]
      const b = pos[edge.to]
      if (!a || !b) return []
      const x1 = a.x + CARD_W / 2
      const y1 = a.y + CARD_H
      const x2 = b.x + CARD_W / 2
      const y2 = b.y
      const my = (y1 + y2) / 2
      return [{
        id: `${edge.from}->${edge.to}`,
        d: `M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}`,
        arrow: `M${x2 - 5} ${y2 - 6} L${x2} ${y2} L${x2 + 5} ${y2 - 6}`,
      }]
    })
  })

  return (
    <div class="kore-topo">
      <header class="kore-topo-head">
        <div class="kore-topo-head-text">
          <h1 class="kore-topo-title">服务拓扑</h1>
          <p class="kore-topo-sub">
            站点 / 容器 / 端口 / 插件的关系一览；点节点跳转对应视图，悬停或点按可读出状态与详情。
          </p>
        </div>
        <button type="button" class="btn kore-topo-refresh" onClick={() => void load()} disabled={loading()}>
          {loading() ? '读取中…' : '刷新'}
        </button>
      </header>

      <div class="kore-topo-legend" aria-label="图例">
        <For each={['site', 'container', 'port', 'plugin', 'db']}>
          {(key) => (
            <span class="kore-topo-legend-item">
              <i style={{ background: KIND[key].color }} aria-hidden="true" />
              {KIND[key].label}
            </span>
          )}
        </For>
      </div>

      <Show when={loading()}>
        <Loading label="正在读取插件 / 容器 / 站点 / 端口" />
      </Show>

      <Show when={!loading() && allFailed()}>
        <ErrorState
          title="拓扑数据读取失败"
          message={errorText() || '四个数据源都不可用'}
          hint="请确认 Kore 服务正在运行、已登录；插件未安装时可以先到软件商店安装。"
          onRetry={() => void load()}
        />
      </Show>

      <Show when={!loading() && !allFailed() && nodes().length === 0}>
        <EmptyState
          title="还没有可展示的服务"
          description="拓扑图需要至少一个数据源有内容。先装一个插件（如站点 / 容器 / 服务发现），再回来刷新即可看到关系。"
          actionText="去软件商店装插件"
          href="#/store"
        />
      </Show>

      <Show when={!loading() && nodes().length > 0}>
        <div class="kore-topo-stage" role="group" aria-label="服务关系拓扑图（可交互节点）" onClick={() => setTip(null)}>
          <svg
            class="kore-topo-svg"
            viewBox={`0 0 ${L().width} ${L().height}`}
            preserveAspectRatio="xMidYMid meet"
          >
            <For each={edgePaths()}>
              {(edge) => (
                <>
                  <path class="kore-topo-edge" d={edge.d} />
                  <path class="kore-topo-edge-dir" d={edge.arrow} />
                </>
              )}
            </For>

            <For each={laidNodes()}>
              {(item) => (
                <g
                  class="kore-topo-node"
                  tabindex="0"
                  role="button"
                  aria-label={`${item.node.name}，${kindOf(item.node).label}，状态${item.node.status || '未知'}`}
                  onMouseEnter={(event) => showTip(item.node, event.clientX, event.clientY)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(event) => {
                    const rect = (event.currentTarget as SVGGElement).getBoundingClientRect()
                    showTip(item.node, rect.left + rect.width / 2, rect.top)
                  }}
                  onBlur={() => setTip(null)}
                  onTouchStart={(event) => {
                    setLastTouch(Date.now())
                    const touch = event.changedTouches[0]
                    showTip(item.node, touch ? touch.clientX : 0, touch ? touch.clientY : 0)
                  }}
                  onClick={(event) => {
                    event.stopPropagation()
                    showTip(item.node, event.clientX, event.clientY)
                    // 触摸后的合成 click 不跳转：面板里的「查看详情」才是手机入口。
                    if (Date.now() - lastTouch() > 500) go(item.node.route)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      go(item.node.route)
                    }
                  }}
                >
                  <rect x={item.pos.x} y={item.pos.y} width={CARD_W} height={CARD_H} rx="6" class="kore-topo-node-box" stroke={kindOf(item.node).color} />
                  <rect x={item.pos.x} y={item.pos.y + 6} width="4" height={CARD_H - 12} rx="2" fill={kindOf(item.node).color} />
                  <text x={item.pos.x + 14} y={item.pos.y + 20} class="kore-topo-node-name">
                    {item.node.name.length > 16 ? `${item.node.name.slice(0, 15)}…` : item.node.name}
                  </text>
                  <text x={item.pos.x + 14} y={item.pos.y + 36} class="kore-topo-node-meta">
                    {kindOf(item.node).label} · {item.node.status || '未知'}
                  </text>
                </g>
              )}
            </For>
          </svg>
        </div>

        <ul class="kore-topo-list" aria-label="服务节点列表">
          <For each={nodes()}>
            {(node) => (
              <li class="kore-topo-list-row">
                <button
                  type="button"
                  class="kore-topo-list-main"
                  aria-label={`${node.name}，${kindOf(node).label}，状态${node.status || '未知'}；点按查看详情`}
                  onClick={(event) => showTip(node, event.clientX, event.clientY)}
                  onPointerDown={(event) => showTip(node, event.clientX, event.clientY)}
                  onFocus={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    showTip(node, rect.left + rect.width / 2, rect.top)
                  }}
                >
                  <span class="kore-topo-list-dot" style={{ background: kindOf(node).color }} aria-hidden="true" />
                  <span class="kore-topo-list-name">
                    {node.name} · {kindOf(node).label} · {node.status || '未知'}
                  </span>
                </button>
                <a class="kore-topo-list-go" href={`#/${node.route}`}>
                  查看详情
                </a>
              </li>
            )}
          </For>
        </ul>

        <p class="kore-topo-note">
          共 {nodes().length} 个节点（上限 {MAX_NODES}，超出自动聚合）、{edges().length} 条关系；
          「可能宿主」「发布」是按名称推测的关系，仅作线索。
        </p>
      </Show>

      <Show when={!loading() && notes().length > 0}>
        <ul class="kore-topo-notes" aria-label="数据源提示">
          <For each={notes()}>{(note) => <li class="kore-topo-note">⚠ {note}</li>}</For>
        </ul>
      </Show>

      <Show when={tip()}>
        {(state) => (
          <div class="kore-topo-tip" role="status" style={{ left: `${state().x}px`, top: `${state().y}px` }}>
            <div class="kore-topo-tip-title">
              {state().node.name}（{kindOf(state().node).label}）
            </div>
            <div class="kore-topo-tip-row">状态：{state().node.status || '未知'}</div>
            <div class="kore-topo-tip-row">{state().node.detail || '详情未知'}</div>
            <a class="kore-topo-tip-go" href={`#/${state().node.route}`}>
              查看详情 →
            </a>
          </div>
        )}
      </Show>
    </div>
  )
}
