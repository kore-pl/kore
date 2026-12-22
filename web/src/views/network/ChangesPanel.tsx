// 变更记录：插件侧宿主变更计划账本（只读）。默认只显示最近 20 条。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ErrorState, Loading, Table } from '../../components'
import type { TableColumn } from '../../components'
import { formatTime } from '../../utils/format'
import { call, isPluginMissing } from './api'
import type { ChangeEntry, ChangesResult } from './types'
import { Callout, Chip, Panel, PluginMissing } from './ui'

const LIMIT = 20

function stateLabel(state: string): string {
  if (state === 'planned') return '计划（未执行）'
  if (state === 'applied') return '已应用'
  if (state === 'failed') return '失败'
  return state || '—'
}

function stateTone(state: string): 'ok' | 'warn' | 'fail' | 'na' {
  if (state === 'applied') return 'ok'
  if (state === 'planned') return 'warn'
  if (state === 'failed') return 'fail'
  return 'na'
}

export default function ChangesPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<ChangesResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)

  let controller: AbortController | null = null
  let disposed = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await call<ChangesResult>('changes', { limit: LIMIT }, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setData(result)
      setError(null)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  createEffect(
    () => props.refreshTick,
    () => void load(),
    { defer: true },
  )

  const columns = (): TableColumn<ChangeEntry>[] => [
    {
      key: 'ts',
      label: '时间',
      class: 'net-mono',
      render: (entry) => formatTime(entry.ts),
    },
    {
      key: 'summary',
      label: '摘要',
      render: (entry) => entry.summary || entry.action || '—',
    },
    { key: 'target', label: '对象', class: 'net-mono' },
    { key: 'before', label: '原值', class: 'net-mono' },
    { key: 'after', label: '新值', class: 'net-mono' },
    {
      key: 'state',
      label: '状态',
      render: (entry) => <Chip tone={stateTone(entry.state)}>{stateLabel(entry.state)}</Chip>,
    },
    { key: 'rollback_command', label: '回滚命令', class: 'net-mono' },
  ]

  return (
    <Panel
      title="变更记录"
      meta={<span>最近 {LIMIT} 条 · 含原值、新值与回滚命令</span>}
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在读取…' : '刷新'}
        </button>
      }
    >
      <Switch>
        <Match when={error()}>
          {(err) =>
            isPluginMissing(err()) ? (
              <PluginMissing plugin="网络管理" />
            ) : (
              <ErrorState
                title="读取变更账本失败"
                message={err().message}
                hint={err().hint ?? '账本在插件状态目录里；稍后重试，或检查插件是否正常运行。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在读取变更账本" />
        </Match>
        <Match when={data()}>
          {(result) => (
            <>
              <Show when={!result().available}>
                <Callout tone="warn" title="账本不可用">
                  <p>插件状态目录未注入时无法记录变更；本次仍可查看实时网络状态，但写操作不会留痕。</p>
                </Callout>
              </Show>
              <Show when={result().skipped_lines > 0}>
                <Callout tone="warn" title="账本里有无法解析的行">
                  <p>
                    已跳过 {result().skipped_lines} 行损坏记录（其余历史仍可读）。账本是追加写的运维文件，一行损坏不应让整段历史消失。
                  </p>
                </Callout>
              </Show>
              <Show when={result().note}>
                <p class="net-field-hint" role="note">
                  {result().note}
                </p>
              </Show>
              <Table
                columns={columns()}
                rows={result().entries}
                caption={`变更计划账本（${result().count} 条）`}
                empty={
                  <span class="kore-table-empty-text">
                    还没有记录。每次生成网络配置计划都会在这里留一条，含原值、新值与回滚命令。
                  </span>
                }
              />
              <Show when={result().journal_path}>
                <p class="net-field-hint">
                  账本位置：<code class="net-code">{result().journal_path}</code>
                </p>
              </Show>
              <Show when={result().entries.some((entry) => entry.blocked)}>
                <Callout tone="info" title="关于「计划（未执行）」">
                  <p>
                    当前版本网络写动作不经内核提权通道执行，账本里只会是 planned 条目；照着计划手工执行后，请自行核对回读结果。
                  </p>
                </Callout>
              </Show>
              <Show when={result().entries.some((entry) => entry.host_paths?.length)}>
                <p class="net-field-hint">
                  计划可能涉及安装目录外的宿主路径；执行前请逐条核对「会改写的宿主路径」并确认可回滚。
                </p>
              </Show>
            </>
          )}
        </Match>
      </Switch>
    </Panel>
  )
}
