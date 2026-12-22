// 已配置通道列表：类型徽标 + 启停状态 + 订阅摘要 + 地址 / 密钥 / 请求头元信息，
// 行内操作只有「发送测试 / 启用停用 / 删除」三项；删除由父视图二次确认。
import { For, Show } from 'solid-js'
import { EmptyState, StatusDot } from '../../components'
import { t } from '../../i18n'
import type { ChannelTarget } from './api'
import { kindBadge, subscriptionText, targetSummary, tlsLabel } from './meta'

export interface ChannelListProps {
  targets: ChannelTarget[]
  /** 正在执行写操作的通道 id（该行按钮禁用）。 */
  busyId: string
  onAdd: () => void
  onRefresh: () => void
  onTest: (target: ChannelTarget) => void
  onToggle: (target: ChannelTarget) => void
  onDelete: (target: ChannelTarget) => void
}

/** 头部密钥 / 请求头 / 收件人的一行小字：只展示「有没有」，绝不回显明文。 */
function TargetFacts(props: { target: ChannelTarget }) {
  const target = () => props.target
  return (
    <dl class="wh-facts">
      <div class="wh-fact">
        <dt>订阅</dt>
        <dd>{subscriptionText(target())}</dd>
      </div>
      <Show when={target().kind === 'webhook'}>
        <div class="wh-fact">
          <dt>密钥</dt>
          <dd>{target().secret_set ? '已设置（随请求头发送）' : '未设置'}</dd>
        </div>
        <div class="wh-fact">
          <dt>自定义请求头</dt>
          <dd>{target().headers?.length ? `${target().headers?.length} 条` : '无'}</dd>
        </div>
        <Show when={target().template}>
          <div class="wh-fact">
            <dt>JSON 模板</dt>
            <dd>已自定义</dd>
          </div>
        </Show>
      </Show>
      <Show when={target().kind === 'email' && target().email}>
        <div class="wh-fact">
          <dt>SMTP</dt>
          <dd>
            {target().email?.host}:{target().email?.port} · {tlsLabel(target().email?.tls ?? '')}
          </dd>
        </div>
        <div class="wh-fact">
          <dt>邮件口令</dt>
          <dd>{target().email?.password_set ? '已设置' : '未设置（匿名中继）'}</dd>
        </div>
      </Show>
      <Show when={target().kind === 'im'}>
        <div class="wh-fact">
          <dt>加签密钥</dt>
          <dd>{target().secret_set ? '已设置' : '未设置'}</dd>
        </div>
      </Show>
    </dl>
  )
}

export default function ChannelList(props: ChannelListProps) {
  return (
    <section class="panel wh-list-card" aria-labelledby="wh-list-title">
      <div class="panel-head">
        <span class="panel-title" id="wh-list-title">
          已配置通道（{props.targets.length}）
        </span>
        <span class="panel-meta">最多 16 条 · 新建默认不启用</span>
        <button type="button" class="btn btn-ghost wh-refresh" onClick={() => props.onRefresh()}>
          刷新
        </button>
      </div>

      <Show
        when={props.targets.length > 0}
        fallback={
          <EmptyState
            compact
            title="还没有通知通道"
            description="没有通道时告警只在站内显示。添加一条后先发测试，确认能收到再启用。"
            actionText="添加第一个通道"
            onAction={() => props.onAdd()}
          />
        }
      >
        <ul class="wh-targets">
          <For each={props.targets}>
            {(target) => (
              <li class="wh-target">
                <div class="wh-target-head">
                  <span class="wh-kind-badge">{kindBadge(target)}</span>
                  <h3 class="wh-target-name">{target.name || '未命名通道'}</h3>
                  <StatusDot
                    tone={target.enabled ? 'ok' : 'na'}
                    label={target.enabled ? '已启用' : '未启用'}
                  />
                  <code class="wh-target-id">{target.id}</code>
                </div>
                <p class="wh-target-url" title={targetSummary(target)}>
                  {targetSummary(target)}
                </p>
                <TargetFacts target={target} />
                <div class="wh-target-ops">
                  <button
                    type="button"
                    class="btn"
                    disabled={props.busyId !== ''}
                    onClick={() => props.onTest(target)}
                  >
                    发送测试
                  </button>
                  <button
                    type="button"
                    class={target.enabled ? 'btn' : 'btn btn-primary'}
                    disabled={props.busyId !== ''}
                    onClick={() => props.onToggle(target)}
                  >
                    {props.busyId === target.id ? '处理中…' : target.enabled ? '停用推送' : '启用推送'}
                  </button>
                  <button
                    type="button"
                    class="btn kore-btn-danger"
                    disabled={props.busyId !== ''}
                    onClick={() => props.onDelete(target)}
                  >
                    {t('common.delete')}
                  </button>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  )
}
