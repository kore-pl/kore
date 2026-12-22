// 活跃会话：一处登录一行；当前会话不可踢（后端也拒绝），退出当前登录请用「退出登录」。
import { For, Show } from 'solid-js'
import { EmptyState } from '../../components'
import { t } from '../../i18n'
import type { SessionView } from './api'
import { fmtAgo, fmtTime, uaSummary } from './meta'

export interface SessionsSectionProps {
  sessions: SessionView[]
  /** 列表读取失败的原因（页面本身仍可显示其它区块）。 */
  error: string
  /** 当前会话到期时刻（GET /api/v1/auth/session）。 */
  sessionExpiresAt: string
  /** 正在踢下线的会话 id。 */
  busyId: string
  revokingOthers: boolean
  onRevoke: (session: SessionView) => void
  onRevokeOthers: () => void
  onReload: () => void
}

export default function SessionsSection(props: SessionsSectionProps) {
  const others = () => props.sessions.filter((session) => !session.current).length

  return (
    <section class="uc-section panel" id="uc-sessions" aria-labelledby="uc-sessions-title">
      <div class="uc-section-head">
        <div class="uc-section-heading">
          <h2 class="uc-section-title" id="uc-sessions-title">
            活跃登录（会话）
          </h2>
          <p class="uc-section-desc">
            每一行是一处已登录的设备或浏览器；「最后活跃」精确到约 5 分钟。
            <Show when={props.sessionExpiresAt}>
              <span class="uc-section-note"> 当前会话到期：{fmtTime(props.sessionExpiresAt)}。</span>
            </Show>
          </p>
        </div>
        <div class="uc-section-ops">
          <button type="button" class="btn btn-ghost" onClick={() => props.onReload()}>
            刷新
          </button>
          <Show when={others() > 0}>
            <button
              type="button"
              class="btn btn-ghost"
              disabled={props.revokingOthers}
              onClick={() => props.onRevokeOthers()}
            >
              {props.revokingOthers ? '正在踢…' : '一键全踢（保留当前）'}
            </button>
          </Show>
        </div>
      </div>

      <Show when={props.error}>
        <div class="uc-inline is-err" role="alert">
          <span>{props.error}</span>
          <button type="button" class="btn btn-ghost uc-inline-btn" onClick={() => props.onReload()}>
            {t('common.retry')}
          </button>
        </div>
      </Show>

      <Show when={!props.error}>
        <Show
          when={props.sessions.length > 0}
          fallback={
            <EmptyState
              compact
              title="还没有可显示的登录会话"
              description="可能是刚刚重启过内核，或会话已全部过期。刷新一次即可重新读取。"
              actionText="刷新"
              onAction={() => props.onReload()}
            />
          }
        >
          <div class="uc-table-wrap">
            <table class="uc-table">
              <caption class="uc-sr-only">当前活跃登录会话</caption>
              <thead>
                <tr>
                  <th scope="col">登录时间</th>
                  <th scope="col">来源</th>
                  <th scope="col">设备</th>
                  <th scope="col">最后活跃</th>
                  <th scope="col">到期时间</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.sessions}>
                  {(session) => (
                    <tr class={{ 'is-current': session.current }}>
                      <td data-label="登录时间" class="uc-num">
                        {fmtTime(session.createdAt)}
                      </td>
                      <td data-label="来源" class="uc-num">
                        {session.ip || '本机通道'}
                        <Show when={session.current}>
                          <span class="uc-flag is-info">当前</span>
                        </Show>
                      </td>
                      <td data-label="设备" class="uc-ua">
                        {uaSummary(session.userAgent)}
                      </td>
                      <td data-label="最后活跃" class="uc-num">
                        {fmtAgo(session.lastSeenAt)}
                      </td>
                      <td data-label="到期时间" class="uc-num">
                        {fmtTime(session.expiresAt)}
                      </td>
                      <td data-label="操作" class="uc-rowact">
                        <Show
                          when={!session.current}
                          fallback={<span class="uc-muted">当前会话</span>}
                        >
                          <button
                            type="button"
                            class="btn btn-ghost"
                            disabled={props.busyId === session.id}
                            onClick={() => props.onRevoke(session)}
                          >
                            {props.busyId === session.id ? '正在踢…' : '踢下线'}
                          </button>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
          <p class="uc-hint">
            踢下线会立即让那台设备退出登录，它下次操作需要重新输入口令。当前这一处不会被踢；
            要退出当前登录，请用页头的「退出登录」。
          </p>
        </Show>
      </Show>
    </section>
  )
}
