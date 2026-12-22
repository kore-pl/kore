// 新增通知通道表单：按渠道类型分组显隐字段，保存后默认未启用（先测试再启用）。
// 校验与后端 webhook.go 的受控词表 / 长度上限逐项对齐，错误就地给「为什么 + 怎么改」。
import { For, Show, createSignal } from 'solid-js'
import Field from '../../components/Field'
import type { ChannelHeader, ChannelWriteBody, EmailTls, ImKind } from './api'
import { EVENT_OPTIONS, IM_HINT, KIND_OPTIONS, SEVERITY_OPTIONS, TLS_OPTIONS, splitKind } from './meta'

/** 表单里的渠道类型：IM 在后端统一是 im + im_kind，这里拆成三个易选项。 */
type FormKind = 'webhook' | 'email' | ImKind

export interface ChannelFormProps {
  /** 保存请求进行中。 */
  busy: boolean
  /** 提交请求体；返回 true 表示保存成功（表单据此清空）。 */
  onSubmit: (body: ChannelWriteBody) => Promise<boolean>
}

const MAX_HEADERS = 8
const MAX_RECIPIENTS = 10
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/
const HEADER_DENY = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'te',
  'trailer',
])

/** 勾选 / 取消勾选一个值，保持选项表顺序。 */
function toggleValue(list: string[], value: string, order: string[]): string[] {
  const next = list.includes(value) ? list.filter((item) => item !== value) : [...list, value]
  return order.filter((item) => next.includes(item))
}

/** 「Name: Value」多行文本 → 请求头数组；格式错误返回给用户看的提示。 */
function parseHeaders(raw: string): ChannelHeader[] | string {
  const lines = raw.split('\n')
  const out: ChannelHeader[] = []
  const seen = new Set<string>()
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (!line) continue
    const idx = line.indexOf(':')
    if (idx <= 0) return `请求头第 ${i + 1} 行格式不对，应写成「名称: 值」`
    const name = line.slice(0, idx).trim()
    const value = line.slice(idx + 1).trim()
    if (!HEADER_NAME.test(name)) return `请求头名称「${name}」无效：只能用字母、数字和 - _ 等符号`
    if (HEADER_DENY.has(name.toLowerCase())) return `请求头 ${name} 不允许自定义（由浏览器自动设置）`
    if (value.includes('\r') || value.includes('\n')) return `请求头 ${name} 的值不能包含换行`
    if (seen.has(name.toLowerCase())) return `请求头 ${name} 重复了，请合并成一条`
    seen.add(name.toLowerCase())
    out.push({ name, value })
  }
  if (out.length > MAX_HEADERS) return `自定义请求头最多 ${MAX_HEADERS} 条，当前 ${out.length} 条`
  return out
}

/** 逗号 / 空格 / 换行分隔的收件人列表，去空去重。 */
function parseRecipients(raw: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of raw.split(/[\s,，;；]+/)) {
    const value = part.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    out.push(value)
  }
  return out
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function looksLikeHttpUrl(value: string): boolean {
  if (!value || /\s/.test(value)) return false
  try {
    const parsed = new URL(value)
    if (parsed.username || parsed.password) return false
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname !== ''
  } catch {
    return false
  }
}

export default function ChannelForm(props: ChannelFormProps) {
  const [kind, setKind] = createSignal<FormKind>('webhook')
  const [name, setName] = createSignal('')
  const [url, setUrl] = createSignal('')
  const [secret, setSecret] = createSignal('')
  const [imUrl, setImUrl] = createSignal('')
  const [imSecret, setImSecret] = createSignal('')
  const [headersText, setHeadersText] = createSignal('')
  const [template, setTemplate] = createSignal('')
  const [host, setHost] = createSignal('')
  const [port, setPort] = createSignal('')
  const [tls, setTls] = createSignal<EmailTls>('starttls')
  const [user, setUser] = createSignal('')
  const [password, setPassword] = createSignal('')
  const [from, setFrom] = createSignal('')
  const [recipients, setRecipients] = createSignal('')
  const [events, setEvents] = createSignal(EVENT_OPTIONS.map((item) => item.value))
  const [severities, setSeverities] = createSignal(SEVERITY_OPTIONS.map((item) => item.value))
  const [error, setError] = createSignal('')
  const [saving, setSaving] = createSignal(false)

  const busy = () => props.busy || saving()
  const isIm = () => kind() === 'wecom' || kind() === 'dingtalk' || kind() === 'feishu'

  function reset(): void {
    setName('')
    setUrl('')
    setSecret('')
    setImUrl('')
    setImSecret('')
    setHeadersText('')
    setTemplate('')
    setHost('')
    setPort('')
    setTls('starttls')
    setUser('')
    setPassword('')
    setFrom('')
    setRecipients('')
    setEvents(EVENT_OPTIONS.map((item) => item.value))
    setSeverities(SEVERITY_OPTIONS.map((item) => item.value))
  }

  /** 组装请求体；返回字符串表示校验失败（直接展示给用户）。 */
  function buildBody(): ChannelWriteBody | string {
    if (events().length === 0) return '请至少选择一种要推送的告警类型'
    if (severities().length === 0) return '请至少选择一个告警级别'
    const split = splitKind(kind())
    const body: ChannelWriteBody = {
      kind: split.kind,
      name: name().trim(),
      events: events(),
      severities: severities(),
    }
    if (split.kind === 'webhook') {
      const target = url().trim()
      if (!target) return '请填写你的接收地址（URL）'
      if (!looksLikeHttpUrl(target)) return '接收地址必须是 http:// 或 https:// 开头的完整地址'
      const headers = parseHeaders(headersText())
      if (typeof headers === 'string') return headers
      if (template().trim().length > 2048) return 'JSON 模板最长 2048 个字符'
      body.url = target
      body.secret = secret()
      body.headers = headers
      body.template = template().trim()
      return body
    }
    if (split.kind === 'email') {
      const mailHost = host().trim()
      if (!mailHost) return '请填写 SMTP 主机地址'
      if (/[\s/:]/.test(mailHost)) return 'SMTP 主机只填主机名或 IP，不要带协议、端口和路径'
      const portValue = port().trim() ? Number.parseInt(port(), 10) : 0
      if (port().trim() && (!Number.isFinite(portValue) || portValue < 1 || portValue > 65535)) {
        return 'SMTP 端口须为 1–65535 的数字；留空会按加密方式自动选择'
      }
      if (user() && !password()) return '填了 SMTP 账号就必须填口令；不需要认证时请把账号也留空'
      if (!user() && password()) return '填了口令就必须填 SMTP 账号'
      const to = parseRecipients(recipients())
      if (to.length === 0) return '请至少填写一个收件人邮箱'
      if (to.length > MAX_RECIPIENTS) return `收件人最多 ${MAX_RECIPIENTS} 个，当前 ${to.length} 个`
      const bad = to.find((item) => !looksLikeEmail(item))
      if (bad) return `收件人「${bad}」不是有效邮箱地址`
      const sender = from().trim() || user().trim()
      if (!sender) return '请填写发件人地址（或先填 SMTP 账号）'
      if (!looksLikeEmail(sender)) return '发件人地址无效，请填写完整邮箱地址'
      body.email = {
        host: mailHost,
        port: portValue,
        tls: tls(),
        user: user().trim(),
        password: password(),
        from: from().trim(),
        recipients: to,
      }
      return body
    }
    const botUrl = imUrl().trim()
    if (!botUrl) return '请填写机器人 Webhook 地址'
    if (!looksLikeHttpUrl(botUrl)) return '机器人地址必须是 https:// 开头的完整链接'
    body.url = botUrl
    body.secret = imSecret()
    body.im_kind = split.imKind
    return body
  }

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (busy()) return
    const body = buildBody()
    if (typeof body === 'string') {
      setError(body)
      return
    }
    setError('')
    setSaving(true)
    try {
      const ok = await props.onSubmit(body)
      if (ok) reset()
    } finally {
      setSaving(false)
    }
  }

  return (
    <section class="panel wh-form-card" id="wh-form" aria-labelledby="wh-form-title">
      <div class="panel-head">
        <span class="panel-title" id="wh-form-title">
          添加通知通道
        </span>
        <span class="panel-meta">保存后默认不启用</span>
      </div>
      <form class="wh-form" onSubmit={(event) => void submit(event)} novalidate>
        <Field
          label="渠道类型"
          help="告警触发时按这里的类型发送；地址填错不会有任何出站。"
          required
        >
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={kind()}
              onChange={(event) => {
                setKind(event.currentTarget.value as FormKind)
                setError('')
              }}
            >
              <For each={KIND_OPTIONS}>{(item) => <option value={item.value}>{item.label}</option>}</For>
            </select>
          )}
        </Field>

        <Field label="名称（可选）" help="留空按渠道类型自动命名，方便在投递记录里认出是哪条通道。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              maxlength={64}
              placeholder="例如：运维群 / 值班邮箱"
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
          )}
        </Field>

        <Show when={kind() === 'webhook'}>
          <Field
            label="接收地址（URL）"
            help="必须是 http:// 或 https:// 开头的完整地址；Kore 只向这个地址 POST 一条 JSON。"
            required
          >
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="url"
                inputmode="url"
                placeholder="https://你的服务/告警钩子"
                value={url()}
                onInput={(event) => setUrl(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="密钥（可选）" help="填写后随请求头 X-Kore-Webhook-Token 发送，供你的服务校验来源。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="password"
                autocomplete="new-password"
                placeholder="留空则不发送密钥"
                value={secret()}
                onInput={(event) => setSecret(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field
            label="自定义请求头（可选）"
            help={'每行一条，格式：Name: Value。最多 8 条；Host / Content-Length 等关键请求头不允许自定义。'}
          >
            {(control) => (
              <textarea
                {...control}
                class="field-input wh-textarea"
                rows={2}
                placeholder={'X-Env: prod\nAuthorization: Bearer …'}
                value={headersText()}
                onInput={(event) => setHeadersText(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field
            label="JSON 模板（可选）"
            help={'留空使用默认格式。可用占位符：{{source}} {{severity}} {{title}} {{detail}} {{time}} {{test}}，要放在双引号里；替换后必须是合法 JSON。'}
          >
            {(control) => (
              <textarea
                {...control}
                class="field-input wh-textarea wh-mono"
                rows={3}
                placeholder={'{"text":"{{title}}","level":"{{severity}}","at":"{{time}}"}'}
                value={template()}
                onInput={(event) => setTemplate(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>

        <Show when={kind() === 'email'}>
          <div class="wh-form-grid">
            <Field label="SMTP 主机" help="只填主机名或 IP，不要带 smtp:// 或路径。" required>
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  placeholder="smtp.example.com"
                  value={host()}
                  onInput={(event) => setHost(event.currentTarget.value)}
                />
              )}
            </Field>
            <Field label="端口" help="留空按加密方式默认：STARTTLS 587 / SSL 465 / 明文 25。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="number"
                  inputmode="numeric"
                  min={1}
                  max={65535}
                  placeholder="587"
                  value={port()}
                  onInput={(event) => setPort(event.currentTarget.value)}
                />
              )}
            </Field>
            <Field label="加密方式" help="优先用 STARTTLS；服务器只支持 465 时选 SSL。">
              {(control) => (
                <select
                  {...control}
                  class="field-input"
                  value={tls()}
                  onChange={(event) => setTls(event.currentTarget.value as EmailTls)}
                >
                  <For each={TLS_OPTIONS}>{(item) => <option value={item.value}>{item.label}</option>}</For>
                </select>
              )}
            </Field>
            <Field label="账号" help="不需要认证的中继可留空（口令也要留空）。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  autocomplete="off"
                  placeholder="bot@example.com"
                  value={user()}
                  onInput={(event) => setUser(event.currentTarget.value)}
                />
              )}
            </Field>
            <Field label="口令" help="只存在服务进程内存，不回显、不写日志。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="password"
                  autocomplete="new-password"
                  placeholder="SMTP 授权码 / 口令"
                  value={password()}
                  onInput={(event) => setPassword(event.currentTarget.value)}
                />
              )}
            </Field>
            <Field label="发件人" help="留空则用账号地址。">
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="email"
                  placeholder="bot@example.com"
                  value={from()}
                  onInput={(event) => setFrom(event.currentTarget.value)}
                />
              )}
            </Field>
          </div>
          <Field label="收件人" help="多个收件人用逗号或换行分隔，最多 10 个。">
            {(control) => (
              <textarea
                {...control}
                class="field-input wh-textarea"
                rows={2}
                placeholder={'ops@example.com, oncall@example.com'}
                value={recipients()}
                onInput={(event) => setRecipients(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>

        <Show when={isIm()}>
          <Field label="机器人 Webhook 地址" help="三家机器人的地址都是 https:// 开头的完整链接。" required>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="url"
                inputmode="url"
                placeholder="机器人详情页里的 Webhook 地址"
                value={imUrl()}
                onInput={(event) => setImUrl(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field
            label={kind() === 'wecom' ? '加签密钥（企业微信不需要，留空）' : '加签密钥（可选）'}
            help={kind() === 'wecom' ? '企业微信群机器人只认 Webhook 地址。' : '机器人安全设置选「加签」时填写；不填也能发。'}
          >
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="password"
                autocomplete="new-password"
                placeholder="机器人安全设置里的加签密钥"
                value={imSecret()}
                onInput={(event) => setImSecret(event.currentTarget.value)}
              />
            )}
          </Field>
          <p class="wh-hint">{IM_HINT[kind() as ImKind] ?? ''}</p>
        </Show>

        <fieldset class="wh-checks">
          <legend class="wh-legend">推送哪些告警</legend>
          <For each={EVENT_OPTIONS}>
            {(item) => (
              <label class="wh-check">
                <input
                  type="checkbox"
                  checked={events().includes(item.value)}
                  onChange={() =>
                    setEvents(toggleValue(events(), item.value, EVENT_OPTIONS.map((o) => o.value)))
                  }
                />
                <span class="wh-check-body">
                  <span class="wh-check-label">{item.label}</span>
                  <Show when={item.hint}>
                    <span class="wh-check-hint">{item.hint}</span>
                  </Show>
                </span>
              </label>
            )}
          </For>
        </fieldset>

        <fieldset class="wh-checks">
          <legend class="wh-legend">按级别推送</legend>
          <For each={SEVERITY_OPTIONS}>
            {(item) => (
              <label class="wh-check">
                <input
                  type="checkbox"
                  checked={severities().includes(item.value)}
                  onChange={() =>
                    setSeverities(
                      toggleValue(severities(), item.value, SEVERITY_OPTIONS.map((o) => o.value)),
                    )
                  }
                />
                <span class="wh-check-body">
                  <span class="wh-check-label">{item.label}</span>
                </span>
              </label>
            )}
          </For>
        </fieldset>

        <Show when={error()}>
          <p class="wh-form-error" role="alert">
            {error()}
          </p>
        </Show>

        <div class="wh-form-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? '正在保存…' : '保存通道（默认不启用）'}
          </button>
          <p class="wh-form-note">保存后先「发送测试」确认能收到，再启用推送。</p>
        </div>
      </form>
    </section>
  )
}
