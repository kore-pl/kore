// 告警工作流与留存设置（旧 web/monitor.js 的四块面板，monitor 0.7.0 方法）：
// 通知通道 / 告警规则 / 告警事件 / 留存设置。默认折叠，展开后才请求（不拖慢首屏）。
//
// 契约（../kore-plugin-monitor/internal/monitor）：
//   notifyChannelList / notifyChannelSet / notifyTest
//   alertRuleList / alertRuleSet / alertRuleDelete / alertEventList / alertAck
//   retentionGet / retentionSet
// 全部走 invoke('monitor', '<方法>')；凭据只显示 has_credential 徽标，后端从不回显，
// 前端也不缓存用户输入。每个写动作失败都在面板内给「怎么办」，不弹 alert、不静默吞错。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { invoke, toApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import type { AlertEvent, AlertRule, NotifyChannel, RetentionResult } from './types'

interface PanelMessage {
  text: string
  error: boolean
}

function errorText(err: unknown, action: string): string {
  const apiError = toApiError(err)
  return `${action}失败：${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}。请点「重新加载」重试；若提示状态目录未设置，请由内核启动插件后再试。`
}

function Message(props: { message: PanelMessage | null }) {
  return (
    <Show when={props.message}>
      {(message) => (
        <p class={{ 'kore-mon-wf-msg': true, 'is-error': message().error }} role="status">
          {message().text}
        </p>
      )}
    </Show>
  )
}

/** 高级设置整段：`<details>` 首次展开才挂载四块面板，之后保持挂载。 */
export function WorkflowSection() {
  const [opened, setOpened] = createSignal(false)
  return (
    <section class="panel kore-mon-panel kore-mon-advanced" aria-label="告警工作流与留存">
      <details
        onToggle={(event) => {
          if (event.currentTarget.open && !opened()) setOpened(true)
        }}
      >
        <summary class="kore-mon-advanced-summary" onClick={() => setOpened(true)}>
          <span>告警工作流与留存（高级）</span>
          <span class="kore-mon-muted">通知通道 / 规则 / 事件 / 留存设置</span>
        </summary>
        <Show when={opened()}>
          <div class="kore-mon-advanced-body">
            <RulesPanel />
            <EventsPanel />
            <ChannelsPanel />
            <RetentionPanel />
          </div>
        </Show>
      </details>
    </section>
  )
}

// ===== 告警规则 =====
const METRIC_OPTIONS = [
  { value: 'cpu', label: 'CPU 使用率' },
  { value: 'mem', label: '内存使用率' },
  { value: 'disk', label: '磁盘使用率' },
  { value: 'load', label: '负载（load1）' },
]

const OPERATOR_OPTIONS = [
  { value: '>=', label: '≥ 大于等于' },
  { value: '>', label: '> 大于' },
  { value: '<=', label: '≤ 小于等于' },
  { value: '<', label: '< 小于' },
  { value: '==', label: '= 等于' },
]

function RulesPanel() {
  const [rules, setRules] = createSignal<AlertRule[]>([])
  const [loading, setLoading] = createSignal(true)
  const [message, setMessage] = createSignal<PanelMessage | null>(null)
  const [name, setName] = createSignal('')
  const [metric, setMetric] = createSignal('cpu')
  const [operator, setOperator] = createSignal('>=')
  const [threshold, setThreshold] = createSignal('90')
  const [duration, setDuration] = createSignal('0')
  const [silence, setSilence] = createSignal('300')
  const [saving, setSaving] = createSignal(false)
  const [pendingDelete, setPendingDelete] = createSignal<AlertRule | null>(null)
  const [deleting, setDeleting] = createSignal(false)

  async function reload(): Promise<void> {
    setLoading(true)
    try {
      const data = await invoke<{ rules?: AlertRule[]; warnings?: string[] }>('monitor', 'alertRuleList', {})
      setRules(data?.rules ?? [])
      if (data?.warnings?.length) setMessage({ text: data.warnings[0], error: false })
    } catch (err) {
      setMessage({ text: errorText(err, '读取告警规则'), error: true })
    } finally {
      setLoading(false)
    }
  }

  async function save(): Promise<void> {
    const value = Number(threshold())
    if (!Number.isFinite(value)) {
      setMessage({ text: '阈值请填一个数字，例如 90。', error: true })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      const params: Record<string, unknown> = {
        metric: metric(),
        operator: operator(),
        threshold: value,
        duration_s: Math.max(0, Number(duration()) || 0),
        silence_s: Math.max(0, Number(silence()) || 0),
        enabled: true,
      }
      if (name().trim()) params.name = name().trim()
      await invoke('monitor', 'alertRuleSet', params)
      setName('')
      setMessage({ text: '规则已保存。', error: false })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '保存规则'), error: true })
    } finally {
      setSaving(false)
    }
  }

  async function toggle(rule: AlertRule): Promise<void> {
    try {
      await invoke('monitor', 'alertRuleSet', { id: rule.id, metric: rule.metric, enabled: !rule.enabled })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '切换规则状态'), error: true })
    }
  }

  async function confirmDelete(): Promise<void> {
    const rule = pendingDelete()
    if (!rule) return
    setDeleting(true)
    try {
      await invoke('monitor', 'alertRuleDelete', { id: rule.id })
      setPendingDelete(null)
      setMessage({ text: '规则已删除，对应历史事件仍保留在「告警事件」里。', error: false })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '删除规则'), error: true })
    } finally {
      setDeleting(false)
    }
  }

  onSettled(() => {
    void reload()
  })

  return (
    <div class="kore-mon-wf-panel">
      <div class="kore-mon-wf-title">
        <h3>告警规则</h3>
        <button type="button" class="btn btn-ghost" onClick={() => void reload()} disabled={loading()}>
          重新加载
        </button>
      </div>
      <p class="kore-mon-wf-note">
        规则按「监控项 + 比较符 + 阈值」判定；持续时长内只触发一次（去抖），静默期内不重复提醒。每次进入监控页刷新时评估一次，不需要常驻定时器。
      </p>
      <div class="kore-mon-wf-form">
        <label class="kore-mon-wf-field">
          <span>规则名称</span>
          <input class="field-input" value={name()} placeholder="例如：CPU 持续偏高" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <label class="kore-mon-wf-field">
          <span>监控项</span>
          <select class="field-input" value={metric()} onChange={(e) => setMetric(e.currentTarget.value)}>
            <For each={METRIC_OPTIONS}>{(o) => <option value={o.value}>{o.label}</option>}</For>
          </select>
        </label>
        <label class="kore-mon-wf-field">
          <span>比较符</span>
          <select class="field-input" value={operator()} onChange={(e) => setOperator(e.currentTarget.value)}>
            <For each={OPERATOR_OPTIONS}>{(o) => <option value={o.value}>{o.label}</option>}</For>
          </select>
        </label>
        <label class="kore-mon-wf-field">
          <span>阈值</span>
          <input class="field-input" type="number" value={threshold()} onChange={(e) => setThreshold(e.currentTarget.value)} />
        </label>
        <label class="kore-mon-wf-field">
          <span>持续时长（秒）</span>
          <input class="field-input" type="number" min="0" value={duration()} onChange={(e) => setDuration(e.currentTarget.value)} />
        </label>
        <label class="kore-mon-wf-field">
          <span>静默期（秒）</span>
          <input class="field-input" type="number" min="0" value={silence()} onChange={(e) => setSilence(e.currentTarget.value)} />
        </label>
        <button type="button" class="btn btn-primary" onClick={() => void save()} disabled={saving()}>
          {saving() ? '保存中…' : '保存规则'}
        </button>
      </div>
      <Message message={message()} />
      <div class="kore-mon-scroll">
        <table class="kore-mon-wf-table">
          <thead>
            <tr>
              <th scope="col">名称</th>
              <th scope="col">条件</th>
              <th scope="col">持续/静默</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <Show when={rules().length > 0} fallback={<tr><td colspan="5" class="kore-mon-wf-empty">还没有告警规则。选一个监控项、填一个阈值（比如 CPU ≥ 90）后点「保存规则」，Kore 就会在超过阈值时记一条告警事件。</td></tr>}>
              <For each={rules()}>
                {(rule) => (
                  <tr>
                    <td>{rule.name || rule.id}</td>
                    <td class="mono">
                      {METRIC_OPTIONS.find((m) => m.value === rule.metric)?.label ?? rule.metric} {rule.operator} {rule.threshold}
                    </td>
                    <td>{(rule.duration_s ?? 0)}s / {(rule.silence_s ?? 0)}s</td>
                    <td>
                      <span class={{ 'kore-mon-wf-tag': true, on: !!rule.enabled, off: !rule.enabled }}>
                        {rule.enabled ? '已启用' : '已停用'}
                      </span>
                    </td>
                    <td class="kore-mon-wf-ops">
                      <button type="button" class="btn btn-ghost" onClick={() => void toggle(rule)}>
                        {rule.enabled ? '停用' : '启用'}
                      </button>
                      <button type="button" class="btn btn-ghost" onClick={() => setPendingDelete(rule)}>
                        删除
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </Show>
          </tbody>
        </table>
      </div>
      <ConfirmDialog
        open={pendingDelete() !== null}
        title="删除告警规则"
        message={`删除规则「${pendingDelete()?.name || pendingDelete()?.id || ''}」？`}
        detail="规则删除后不再评估；已产生的告警事件仍保留在「告警事件」里，不受影响。"
        tone="danger"
        confirmText="删除规则"
        busy={deleting()}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  )
}

// ===== 告警事件 =====
const EVENT_STATUS_LABEL: Record<string, string> = {
  firing: '未处理',
  acked: '已确认',
  resolved: '已恢复',
  failed: '通知失败',
}

function EventsPanel() {
  const [events, setEvents] = createSignal<AlertEvent[]>([])
  const [status, setStatus] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [message, setMessage] = createSignal<PanelMessage | null>(null)

  async function reload(filter: string = status()): Promise<void> {
    setLoading(true)
    try {
      const params: Record<string, unknown> = { limit: 50 }
      if (filter) params.status = filter
      const data = await invoke<{ events?: AlertEvent[] }>('monitor', 'alertEventList', params)
      setEvents(data?.events ?? [])
    } catch (err) {
      setMessage({ text: errorText(err, '读取告警事件'), error: true })
    } finally {
      setLoading(false)
    }
  }

  async function ack(event: AlertEvent): Promise<void> {
    try {
      await invoke('monitor', 'alertAck', { event_id: event.id, silence_s: 300 })
      setMessage({ text: '已确认这条告警，5 分钟内同一规则不再重复提醒。', error: false })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '确认告警'), error: true })
    }
  }

  onSettled(() => {
    void reload()
  })

  return (
    <div class="kore-mon-wf-panel">
      <div class="kore-mon-wf-title">
        <h3>告警事件</h3>
        <div class="kore-mon-wf-actions">
          <select class="field-input" aria-label="按状态筛选" value={status()} onChange={(e) => {
              const next = e.currentTarget.value
              setStatus(next)
              void reload(next)
            }}>
            <option value="">全部状态</option>
            <option value="firing">未处理（firing）</option>
            <option value="acked">已确认（acked）</option>
            <option value="failed">通知失败（failed）</option>
          </select>
          <button type="button" class="btn btn-ghost" onClick={() => void reload()} disabled={loading()}>
            重新加载
          </button>
        </div>
      </div>
      <p class="kore-mon-wf-note">
        这里保留最近的事件（触发值 / 时间 / 状态 / 处置），超过上限自动丢弃最旧的。「确认」表示这条已经有人看过：同一规则在恢复前不会再重复提醒。
      </p>
      <Message message={message()} />
      <div class="kore-mon-scroll">
        <table class="kore-mon-wf-table">
          <thead>
            <tr>
              <th scope="col">时间</th>
              <th scope="col">规则 / 通道</th>
              <th scope="col">触发值</th>
              <th scope="col">状态</th>
              <th scope="col">处置</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <Show when={events().length > 0} fallback={<tr><td colspan="6" class="kore-mon-wf-empty">还没有告警事件。配好规则后，资源持续超过阈值时这里会出现一条记录；通知发送失败也会记在这里（状态为「通知失败」），并附可读原因。</td></tr>}>
              <For each={events()}>
                {(event) => (
                  <tr>
                    <td class="kore-mon-ts">{event.at || '—'}</td>
                    <td>{event.rule_name || event.rule_id || '—'}</td>
                    <td class="mono">
                      {event.metric === 'notify' ? event.reason || '—' : `${event.value} / ${event.operator} ${event.threshold}`}
                    </td>
                    <td>
                      <span class="kore-mon-wf-tag">{EVENT_STATUS_LABEL[event.status ?? ''] ?? event.status}</span>
                    </td>
                    <td class="kore-mon-wf-note">
                      {event.acked_at ? `已确认于 ${event.acked_at}${event.silence_s ? `，静默 ${event.silence_s} 秒` : ''}` : '—'}
                    </td>
                    <td>
                      <Show when={event.status === 'firing'} fallback={<span class="kore-mon-muted">—</span>}>
                        <button type="button" class="btn btn-ghost" onClick={() => void ack(event)}>
                          确认
                        </button>
                      </Show>
                    </td>
                  </tr>
                )}
              </For>
            </Show>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ===== 通知通道 =====
function ChannelsPanel() {
  const [channels, setChannels] = createSignal<NotifyChannel[]>([])
  const [kinds, setKinds] = createSignal<{ kind: string; label: string; requires: string[]; help: string }[]>([])
  const [kind, setKind] = createSignal('webhook')
  const [name, setName] = createSignal('')
  const [url, setUrl] = createSignal('')
  const [host, setHost] = createSignal('')
  const [port, setPort] = createSignal('')
  const [from, setFrom] = createSignal('')
  const [to, setTo] = createSignal('')
  const [secret, setSecret] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [saving, setSaving] = createSignal(false)
  const [message, setMessage] = createSignal<PanelMessage | null>(null)

  const isEmail = () => kind() === 'email'
  const kindHelp = () => kinds().find((k) => k.kind === kind())?.help ?? ''

  async function reload(): Promise<void> {
    setLoading(true)
    try {
      const data = await invoke<{ channels?: NotifyChannel[]; kinds?: { kind: string; label: string; requires: string[]; help: string }[]; warnings?: string[] }>('monitor', 'notifyChannelList', {})
      setChannels(data?.channels ?? [])
      if (data?.kinds?.length) setKinds(data.kinds)
      if (data?.warnings?.length) setMessage({ text: data.warnings[0], error: false })
    } catch (err) {
      setMessage({ text: errorText(err, '读取通知通道'), error: true })
    } finally {
      setLoading(false)
    }
  }

  async function save(): Promise<void> {
    setSaving(true)
    setMessage(null)
    try {
      const params: Record<string, unknown> = { kind: kind() }
      if (name().trim()) params.name = name().trim()
      if (isEmail()) {
        params.host = host().trim()
        const portValue = Number(port())
        if (Number.isFinite(portValue)) params.port = portValue
        params.from = from().trim()
        params.to = to().split(',').map((v) => v.trim()).filter(Boolean)
      } else {
        params.url = url().trim()
      }
      if (secret()) params.secret = secret()
      await invoke('monitor', 'notifyChannelSet', params)
      setSecret('')
      setMessage({ text: '通道已保存。', error: false })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '保存通道'), error: true })
    } finally {
      setSaving(false)
    }
  }

  async function test(channel: NotifyChannel): Promise<void> {
    setMessage(null)
    try {
      const data = await invoke<{ delivery?: { sent?: boolean; skipped?: boolean; attempts?: number; reason?: string } }>('monitor', 'notifyTest', { id: channel.id })
      const delivery = data?.delivery ?? {}
      if (delivery.sent) setMessage({ text: `测试消息已发出（第 ${delivery.attempts} 次尝试成功）。没收到就看垃圾箱或群机器人是否被移出群。`, error: false })
      else setMessage({ text: `${delivery.skipped ? '已跳过：' : '发送失败：'}${delivery.reason || '未给出原因'}`, error: !delivery.skipped })
    } catch (err) {
      setMessage({ text: errorText(err, '发送测试'), error: true })
    }
  }

  async function toggle(channel: NotifyChannel): Promise<void> {
    try {
      await invoke('monitor', 'notifyChannelSet', { id: channel.id, enabled: !channel.enabled })
      await reload()
    } catch (err) {
      setMessage({ text: errorText(err, '切换通道状态'), error: true })
    }
  }

  onSettled(() => {
    void reload()
  })

  return (
    <div class="kore-mon-wf-panel">
      <div class="kore-mon-wf-title">
        <h3>通知通道</h3>
        <button type="button" class="btn btn-ghost" onClick={() => void reload()} disabled={loading()}>
          重新加载
        </button>
      </div>
      <p class="kore-mon-wf-note">
        只有你在这里配置并启用后，告警触发时才会向该地址推送一条消息；未启用时零对外连接。地址与密钥只存本机（文件权限 0600），页面只显示脱敏后的主机名。
      </p>
      <div class="kore-mon-wf-form">
        <label class="kore-mon-wf-field">
          <span>类型</span>
          <select class="field-input" value={kind()} onChange={(e) => setKind(e.currentTarget.value)}>
            <For each={kinds().length ? kinds() : [{ kind: 'webhook', label: 'Webhook' }]}>{(k) => <option value={k.kind}>{k.label}</option>}</For>
          </select>
        </label>
        <label class="kore-mon-wf-field">
          <span>名称</span>
          <input class="field-input" value={name()} placeholder="例如：运维群机器人" onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        <Show when={!isEmail()}>
          <label class="kore-mon-wf-field">
            <span>Webhook 地址</span>
            <input class="field-input" type="url" value={url()} placeholder="https://…" onInput={(e) => setUrl(e.currentTarget.value)} />
          </label>
        </Show>
        <Show when={isEmail()}>
          <label class="kore-mon-wf-field">
            <span>SMTP 主机</span>
            <input class="field-input" value={host()} placeholder="smtp.example.com" onInput={(e) => setHost(e.currentTarget.value)} />
          </label>
          <label class="kore-mon-wf-field">
            <span>端口</span>
            <input class="field-input" type="number" value={port()} placeholder="465" onChange={(e) => setPort(e.currentTarget.value)} />
          </label>
          <label class="kore-mon-wf-field">
            <span>发件人</span>
            <input class="field-input" type="email" value={from()} placeholder="ops@example.com" onInput={(e) => setFrom(e.currentTarget.value)} />
          </label>
          <label class="kore-mon-wf-field">
            <span>收件人</span>
            <input class="field-input" value={to()} placeholder="a@example.com,b@example.com" onInput={(e) => setTo(e.currentTarget.value)} />
          </label>
        </Show>
        <label class="kore-mon-wf-field">
          <span>凭据（不回显）</span>
          <input class="field-input" type="password" value={secret()} placeholder="密钥 / 授权码" onInput={(e) => setSecret(e.currentTarget.value)} />
        </label>
        <button type="button" class="btn btn-primary" onClick={() => void save()} disabled={saving()}>
          {saving() ? '保存中…' : '保存通道'}
        </button>
      </div>
      <Show when={kindHelp()}>
        <p class="kore-mon-wf-note">{kindHelp()}</p>
      </Show>
      <Message message={message()} />
      <div class="kore-mon-scroll">
        <table class="kore-mon-wf-table">
          <thead>
            <tr>
              <th scope="col">名称</th>
              <th scope="col">类型</th>
              <th scope="col">地址</th>
              <th scope="col">状态</th>
              <th scope="col">凭据</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <Show when={channels().length > 0} fallback={<tr><td colspan="6" class="kore-mon-wf-empty">还没有通知通道。选一种类型、填好地址后点「保存通道」，再用「发送测试」确认能收到——收不到就先别启用。</td></tr>}>
              <For each={channels()}>
                {(channel) => (
                  <tr>
                    <td>{channel.name || channel.id}</td>
                    <td class="mono">{channel.kind}</td>
                    <td class="mono">{channel.masked_url || (channel.host ? `${channel.host}:${channel.port}` : '—')}</td>
                    <td>
                      <span class={{ 'kore-mon-wf-tag': true, on: !!channel.enabled, off: !channel.enabled }}>
                        {channel.enabled ? '已启用' : '未启用'}
                      </span>
                    </td>
                    <td>
                      <span class={{ 'kore-mon-wf-tag': true, ok: !!channel.has_credential, off: !channel.has_credential }}>
                        {channel.has_credential ? '已配置凭据' : '无凭据'}
                      </span>
                    </td>
                    <td class="kore-mon-wf-ops">
                      <button type="button" class="btn btn-ghost" onClick={() => void test(channel)}>
                        发送测试
                      </button>
                      <button type="button" class="btn btn-ghost" onClick={() => void toggle(channel)}>
                        {channel.enabled ? '停用' : '启用'}
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </Show>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ===== 留存设置 =====
function RetentionPanel() {
  const [data, setData] = createSignal<RetentionResult | null>(null)
  const [interval, setIntervalValue] = createSignal('')
  const [days, setDays] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [saving, setSaving] = createSignal(false)
  const [message, setMessage] = createSignal<PanelMessage | null>(null)

  function paint(result: RetentionResult | null): void {
    setData(result)
    setIntervalValue(String(result?.settings?.sample_interval_s ?? ''))
    setDays(String(result?.settings?.retention_days ?? ''))
  }

  async function reload(): Promise<void> {
    setLoading(true)
    try {
      paint(await invoke<RetentionResult>('monitor', 'retentionGet', {}))
    } catch (err) {
      setMessage({ text: errorText(err, '读取留存设置'), error: true })
    } finally {
      setLoading(false)
    }
  }

  async function save(): Promise<void> {
    const params: Record<string, number> = {}
    const iv = Number(interval())
    const dd = Number(days())
    if (Number.isFinite(iv) && interval() !== '') params.sample_interval_s = iv
    if (Number.isFinite(dd) && days() !== '') params.retention_days = dd
    if (!params.sample_interval_s && !params.retention_days) {
      setMessage({ text: '请至少填采样间隔或保留天数再保存。', error: true })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      paint(await invoke<RetentionResult>('monitor', 'retentionSet', params))
      setMessage({ text: '留存设置已保存，下一次采样起生效。', error: false })
    } catch (err) {
      setMessage({ text: errorText(err, '保存留存设置'), error: true })
    } finally {
      setSaving(false)
    }
  }

  onSettled(() => {
    void reload()
  })

  const settings = () => data()?.settings
  const estimate = () => data()?.estimate
  const usage = () => data()?.usage

  return (
    <div class="kore-mon-wf-panel">
      <div class="kore-mon-wf-title">
        <h3>留存设置</h3>
        <button type="button" class="btn btn-ghost" onClick={() => void reload()} disabled={loading()}>
          重新加载
        </button>
      </div>
      <p class="kore-mon-wf-note">
        历史曲线是固定点数的环形缓冲（上限 {settings()?.max_points ?? 720} 点）：采样间隔 × 点数决定能回看多久。要留更久就调大采样间隔或调小频率，保存后会告诉你实际能留多少小时。
      </p>
      <div class="kore-mon-wf-form">
        <label class="kore-mon-wf-field">
          <span>采样间隔（秒）</span>
          <input class="field-input" type="number" min={settings()?.min_interval_s} max={settings()?.max_interval_s} value={interval()} onChange={(e) => setIntervalValue(e.currentTarget.value)} />
        </label>
        <label class="kore-mon-wf-field">
          <span>保留天数</span>
          <input class="field-input" type="number" min={settings()?.min_days} max={settings()?.max_days} value={days()} onChange={(e) => setDays(e.currentTarget.value)} />
        </label>
        <button type="button" class="btn btn-primary" onClick={() => void save()} disabled={saving() || loading()}>
          {saving() ? '保存中…' : '保存留存设置'}
        </button>
      </div>
      <Message message={message()} />
      <Show when={data()}>
        <p class="kore-mon-wf-note">
          按当前设置：每 {settings()?.sample_interval_s ?? '-'} 秒采样，保留 {settings()?.retention_days ?? '-'} 天，环形缓冲 {settings()?.effective_points ?? '-'} 点，约 {estimate()?.estimated_human ?? '-'}，实际可回看约 {typeof estimate()?.actual_kept_hours === 'number' ? estimate()!.actual_kept_hours!.toFixed(1) : '-'} 小时。 当前已占用：历史 {usage()?.history_human ?? '0 B'}（{usage()?.history_points ?? 0} 点）、告警文件 {usage()?.alerts_human ?? '0 B'}（{usage()?.alert_events ?? 0} 条事件），合计 {usage()?.total_human ?? '0 B'}。
          {usage()?.state_dir_writable === false ? ' 注意：状态目录不可写，设置无法保存。' : ''}
        </p>
        <Show when={estimate()?.advice}>
          <p class={{ 'kore-mon-wf-note': true, 'is-warning': !!estimate()?.truncated }}>{estimate()!.advice}</p>
        </Show>
      </Show>
    </div>
  )
}
