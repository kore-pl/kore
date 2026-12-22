// 写能力摘要条：一眼看到「只读可用 / 写操作几项可用 / 是否 root」，
// 受限原因按插件给出的结构化 blocker 如实展开（不把「没实现」渲染成「可用后失败」）。
import { For, Show, createMemo } from 'solid-js'
import type { ApiError } from '../../api/client'
import Loading from '../../components/Loading'
import { blockerKindLabel, writeMethodCounts } from './api'
import type { Capabilities } from './types'
import { Callout, Chip } from './ui'

export default function CapabilityStrip(props: {
  caps: Capabilities | null
  error: ApiError | null
  loading: boolean
  onRetry: () => void
}) {
  const counts = createMemo(() => writeMethodCounts(props.caps))
  const blockers = createMemo(() => props.caps?.blockers ?? [])

  return (
    <section class="sysconfig-caps" aria-label="写能力摘要">
      <Show
        when={props.caps}
        fallback={
          <Show when={!props.error}>
            <Loading inline label="正在读取写能力" />
          </Show>
        }
      >
        {(caps) => (
          <>
            <div class="sysconfig-caps-main">
              <Chip tone="ok">只读可用</Chip>
              <Chip tone={counts().available > 0 ? 'ok' : 'warn'}>
                写操作 {counts().available}/{counts().total} 可用
              </Chip>
              <Chip tone={caps().root ? 'ok' : 'warn'}>
                {caps().root ? '插件以 root 运行' : '插件非 root 运行'}
              </Chip>
              <span class="sysconfig-caps-version">v{caps().version}</span>
            </div>
            <Show when={blockers().length > 0}>
              <details class="sysconfig-caps-details">
                <summary>查看受限原因（{blockers().length} 项）</summary>
                <ul class="sysconfig-blockers">
                  <For each={blockers()}>
                    {(blocker) => (
                      <li class="sysconfig-blocker">
                        <div class="sysconfig-blocker-head">
                          <Chip tone="warn">{blockerKindLabel(blocker.kind)}</Chip>
                          <span class="sysconfig-mono">{blocker.need}</span>
                        </div>
                        <p class="sysconfig-blocker-why">{blocker.why}</p>
                        <p class="sysconfig-blocker-next">下一步：{blocker.next_step}</p>
                      </li>
                    )}
                  </For>
                </ul>
              </details>
            </Show>
          </>
        )}
      </Show>

      <Show when={props.caps ? null : props.error}>
        {(err) => (
          <Callout tone="warn" title="写能力清单暂时读不到">
            <p>{err().message}</p>
            <button type="button" class="btn" onClick={() => props.onRetry()} disabled={props.loading}>
              {props.loading ? '重试中…' : '重试'}
            </button>
          </Callout>
        )}
      </Show>
    </section>
  )
}
