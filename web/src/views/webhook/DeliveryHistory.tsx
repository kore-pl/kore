// 投递记录：最近 200 条投递结果（最新优先）。成功 / 失败双通道展示，
// 失败带原因与 HTTP 状态码；不显示 URL、请求头或密钥明文。
import { For, Show } from 'solid-js'
import { EmptyState } from '../../components'
import { formatTime } from '../../utils/format'
import type { ChannelDelivery } from './api'
import { eventLabel, severityLabel } from './meta'

export interface DeliveryHistoryProps {
  history: ChannelDelivery[]
}

/** 严重级别徽标语气：只给颜色分级，文本始终存在。 */
function severityTone(value: string): string {
  if (value === 'critical') return 'is-critical'
  if (value === 'warning') return 'is-warning'
  return 'is-info'
}

export default function DeliveryHistory(props: DeliveryHistoryProps) {
  // 后端按发生顺序追加，界面最新优先。
  const rows = () => props.history.slice().reverse()

  return (
    <section class="panel wh-history-card" aria-labelledby="wh-history-title">
      <div class="panel-head">
        <span class="panel-title" id="wh-history-title">
          投递记录
        </span>
        <span class="panel-meta">最近 200 条 · 最新优先</span>
      </div>

      <Show
        when={rows().length > 0}
        fallback={
          <EmptyState
            compact
            title="还没有投递记录"
            description="告警触发或点「发送测试」后会出现在这里；失败会写明原因。"
          />
        }
      >
        <div class="wh-history-wrap">
          <table class="wh-history">
            <caption class="wh-sr-only">最近 200 条通知投递结果</caption>
            <thead>
              <tr>
                <th scope="col">时间</th>
                <th scope="col">通道</th>
                <th scope="col">级别</th>
                <th scope="col">事件</th>
                <th scope="col">结果</th>
                <th scope="col">尝试</th>
              </tr>
            </thead>
            <tbody>
              <For each={rows()}>
                {(item) => (
                  <tr>
                    <td data-label="时间" class="wh-num">
                      {formatTime(item.at)}
                    </td>
                    <td data-label="通道">{item.name || item.target_id}</td>
                    <td data-label="级别">
                      <span class={`wh-sev ${severityTone(item.severity)}`}>
                        {severityLabel(item.severity)}
                      </span>
                    </td>
                    <td data-label="事件">{eventLabel(item.event)}</td>
                    <td data-label="结果">
                      <Show
                        when={item.status === 'ok'}
                        fallback={
                          <span class="wh-deliver is-fail">
                            失败
                            <Show when={item.http_code}>
                              <span class="wh-deliver-code">HTTP {item.http_code}</span>
                            </Show>
                            <Show when={item.err}>
                              <span class="wh-deliver-err">{item.err}</span>
                            </Show>
                          </span>
                        }
                      >
                        <span class="wh-deliver is-ok">
                          成功
                          <Show when={item.http_code}>
                            <span class="wh-deliver-code">HTTP {item.http_code}</span>
                          </Show>
                        </span>
                      </Show>
                    </td>
                    <td data-label="尝试" class="wh-num">
                      {item.attempts}
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  )
}
