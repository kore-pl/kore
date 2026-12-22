// 进程视图的共享只读面板：端口归属表（详情内按 pid / 全系统扫描共用）与进程树文本。
import { For, Show } from 'solid-js'
import { fmtInt } from './api'
import type { PortsResult, TreeResult } from './api'

/** 端口表：showProcess=true 时多一列「进程」（全系统扫描用）；query 非空时在表内过滤。 */
export function PortsTable(props: { data: PortsResult | null; showProcess?: boolean; query?: string }) {
  const all = () => props.data?.listeners ?? []
  const listeners = () => {
    const needle = (props.query ?? '').trim().toLowerCase()
    if (!needle) return all()
    return all().filter(
      (item) =>
        String(item.port).includes(needle) ||
        (item.address ?? '').toLowerCase().includes(needle) ||
        (item.name ?? '').toLowerCase().includes(needle) ||
        (item.protocol ?? '').toLowerCase().includes(needle),
    )
  }
  return (
    <Show
      when={listeners().length > 0}
      fallback={
        <p class="muted proc-tree-note">
          {(props.query ?? '').trim()
            ? '没有匹配的监听端口：换个端口号、地址或进程名，或清空过滤。'
            : '没有监听端口。'}
        </p>
      }
    >
      <div class="proc-port-wrap">
        <table class="proc-port-table">
          <thead>
            <tr>
              <th>{'端口'}</th>
              <th>{'协议'}</th>
              <th>{'监听地址'}</th>
              <Show when={props.showProcess}>
                <th>{'进程'}</th>
              </Show>
            </tr>
          </thead>
          <tbody>
            <For each={listeners()}>
              {(item) => (
                <tr>
                  <td data-label="端口">{item.port}</td>
                  <td data-label="协议">{item.protocol || '—'}</td>
                  <td data-label="监听地址">{item.address || '—'}</td>
                  <Show when={props.showProcess}>
                    <td data-label="进程">{`${item.name || '—'}（${item.pid}）`}</td>
                  </Show>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <p class="proc-port-meta">
        {`${
          (props.query ?? '').trim()
            ? `显示 ${listeners().length} / ${all().length} 个监听端口`
            : `共 ${listeners().length} 个监听端口`
        } · 扫描 ${fmtInt(props.data?.scanned_processes)} 个进程 / ${fmtInt(props.data?.scanned_fds)} 个 fd`}
        {props.data?.truncated ? '（部分 fd 因超限未扫描，结果可能不完整）' : ''}
        {'。归属来自 /proc/net/tcp{,6} 与 fd 反查，只反映读取那一刻的状态。'}
      </p>
    </Show>
  )
}

/** 进程树：缩进文本 + 节点 / 树根 / 截断口径。 */
export function ProcessTree(props: { data: TreeResult | null }) {
  return (
    <Show when={props.data} fallback={<p class="muted proc-tree-note">正在读取进程树…</p>}>
      {(data) => {
        const nodes = () => data().nodes ?? []
        return (
          <Show
            when={nodes().length > 0}
            fallback={<p class="muted proc-tree-note">进程树为空：这次扫描没有拿到可展示的进程。</p>}
          >
            <pre class="proc-tree-pre">
              {nodes()
                .map(
                  (node) =>
                    `${'  '.repeat(node.depth)}${node.pid}  ${node.name}${node.children_count ? `  (${node.children_count} 子)` : ''}`,
                )
                .join('\n')}
            </pre>
            <p class="proc-global-meta">
              {`共 ${nodes().length} / ${fmtInt(data().total)} 个节点 · ${(data().roots ?? []).length} 个树根`}
              {data().truncated
                ? ` · 已截断（深度 ≤${data().max_depth} / 节点 ≤${data().max_nodes}）`
                : ''}
              {'。缩进表示父子层级。'}
            </p>
          </Show>
        )
      }}
    </Show>
  )
}
