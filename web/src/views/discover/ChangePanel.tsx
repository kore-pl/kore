// 变化提示：与浏览器本地保存的上次扫描基线对比（新增 / 消失的端口与服务）。
// 基线只存端口号与服务 id，不上报；存储不可用时如实说明，不假装对比成功。
import { For, Show } from 'solid-js'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { fmtDay } from './format'
import type { Baseline, PortDiff } from './types'
import { Badge, Note, Panel } from './ui'

/** 每类变化最多列 8 个，其余折叠成「另 N 个」。 */
const MAX_DIFF = 8

export interface ChangePanelProps {
  ready: boolean
  diff: PortDiff | null
  baselineNote: string
  snapshot: Baseline | null
  portCount: number
  serviceCount: number
  onOnlyNew: () => void
  onRefresh: () => void
}

interface DiffGroup {
  label: string
  tone: 'new' | 'gone'
  items: string[]
}

export default function ChangePanel(props: ChangePanelProps) {
  const groups = (): DiffGroup[] => {
    const d = props.diff
    if (!d || d.first) return []
    return [
      { label: '新增端口', tone: 'new' as const, items: d.newPorts.map((p) => `:${p}`) },
      { label: '消失端口', tone: 'gone' as const, items: d.gonePorts.map((p) => `:${p}`) },
      {
        label: '新增服务',
        tone: 'new' as const,
        items: d.newServices.map((s) => s.name || s.id),
      },
      {
        label: '消失服务',
        tone: 'gone' as const,
        items: d.goneServices.map((s) => s.name || s.id),
      },
    ].filter((g) => g.items.length > 0)
  }
  const total = () => groups().reduce((n, g) => n + g.items.length, 0)

  return (
    <Panel title="与上次扫描对比" meta="本机浏览器记录，不上报">
      <Show when={props.ready} fallback={<Loading label="正在与上次扫描结果对比" />}>
        <Show
          when={props.diff}
          fallback={
            <Note>
              {props.baselineNote ||
                '浏览器不允许本页保存扫描基线（可能是隐私模式或本地存储被禁用），所以看不到和上次的变化；端口与服务清单照常可用。'}
            </Note>
          }
        >
          {(d) => (
            <>
              <Show
                when={!d().first}
                fallback={
                  <div class="disc-change-head">
                    <Show
                      when={!props.baselineNote}
                      fallback={<StatusDot tone="warn" label="基线未保存" />}
                    >
                      <StatusDot tone="ok" label="已记录为基线" />
                    </Show>
                    <span class="disc-change-text">
                      {props.baselineNote
                        ? `${props.baselineNote}，所以这次看不到「和上次相比」的变化；端口、关系与服务目录照常可用。`
                        : `本次扫描已记为基线：在听 ${props.snapshot?.ports.length ?? props.portCount} 个端口、已检测 ${props.serviceCount} 个服务。下次打开本页时，这里会列出新增和消失的端口与服务。`}
                    </span>
                  </div>
                }
              >
                <div class="disc-change-head">
                  <StatusDot
                    tone={total() ? 'warn' : 'ok'}
                    label={total() ? '有变化' : '无变化'}
                  />
                  <span class="disc-change-text">
                    {total()
                      ? `与上次扫描（${fmtDay(d().at)}）相比：新增端口 ${d().newPorts.length} 个、消失端口 ${d().gonePorts.length} 个、新增服务 ${d().newServices.length} 个、消失服务 ${d().goneServices.length} 个。`
                      : `与上次扫描（${fmtDay(d().at)}）相比没有变化：在听 ${props.portCount} 个端口、已检测 ${props.serviceCount} 个服务。`}
                  </span>
                </div>
                <Show when={props.baselineNote}>
                  <Note small>{props.baselineNote}：本次基线未更新，对比仍以更早一次为准。</Note>
                </Show>

                <Show when={total() > 0}>
                  <div class="disc-change-groups">
                    <For each={groups()}>
                      {(group) => (
                        <div class="disc-change-group">
                          <span class="disc-change-label">
                            {group.label}（{group.items.length}）
                          </span>
                          <div class="disc-change-chips">
                            <For each={group.items.slice(0, MAX_DIFF)}>
                              {(item) => <Badge tone={group.tone}>{item}</Badge>}
                            </For>
                            <Show when={group.items.length > MAX_DIFF}>
                              <span class="disc-change-more">
                                另 {group.items.length - MAX_DIFF} 个
                              </span>
                            </Show>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>

                <div class="disc-ops">
                  <Show when={d().newPorts.length > 0}>
                    <button type="button" class="btn btn-ghost" onClick={() => props.onOnlyNew()}>
                      只看新增端口
                    </button>
                  </Show>
                  <button type="button" class="btn btn-ghost" onClick={() => props.onRefresh()}>
                    重新探测
                  </button>
                </div>
                <Note small>
                  基线会在每次成功扫描后自动更新为本次结果；对比只在浏览器本地进行，不上报任何数据。
                </Note>
              </Show>
            </>
          )}
        </Show>
      </Show>
    </Panel>
  )
}
