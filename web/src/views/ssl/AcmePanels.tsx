// ACME 两条路线（并存、互不互斥）：
// ① 内置（默认主推，标准库 RFC8555，零外部依赖）：ssl.acme.builtin.status / issue + ssl.acme.auto；
// ② 外部客户端（certbot / acme.sh）：ssl.acme.status / issue。
// 两者都会联网，必须用户勾选确认后才调用；builtin.status 只读、零联网，可自动加载。
import { For, Show, createEffect, createSignal } from 'solid-js'
import { Chip, InlineNote } from './ui'
import { fmtTime } from './api'
import type { SslController } from './useSsl'

/** CA 下拉兜底：状态未到时也能选（id 与 acmeproto 常量一致）。 */
const FALLBACK_CAS = [
  { id: 'letsencrypt-staging', label: "Let's Encrypt staging（测试，不占配额）" },
  { id: 'letsencrypt', label: "Let's Encrypt（生产）" },
  { id: 'litessl', label: 'LiteSSL（需 EAB）' },
] as const

/** 内置 ACME：状态、签发、自动续期设置。 */
export function BuiltinAcme(props: { c: SslController }) {
  const [domain, setDomain] = createSignal('')
  const [email, setEmail] = createSignal('')
  const [ca, setCa] = createSignal('')
  const [webroot, setWebroot] = createSignal('')
  const [confirm, setConfirm] = createSignal(false)
  const [formError, setFormError] = createSignal('')

  const [autoEnabled, setAutoEnabled] = createSignal(false)
  const [autoDays, setAutoDays] = createSignal('30')
  const [autoCa, setAutoCa] = createSignal('')
  const [autoWebroot, setAutoWebroot] = createSignal('')
  const [autoEmail, setAutoEmail] = createSignal('')
  const [autoConfirm, setAutoConfirm] = createSignal(false)

  const caOptions = () =>
    props.c.builtinStatus()?.presets?.length
      ? props.c.builtinStatus()!.presets.map((preset) => ({
          id: preset.id,
          label: preset.name + (preset.requires_eab ? '（需 EAB）' : ''),
        }))
      : FALLBACK_CAS.map((preset) => ({ id: preset.id, label: preset.label }))

  // 自动发现：webroot / CA 从只读状态带出，用户不必手抄环境细节。
  createEffect(
    () => props.c.builtinStatus(),
    (status) => {
      if (!status) return
      if (!webroot().trim() && status.webroot) setWebroot(status.webroot)
      if (!ca() && status.ca) setCa(status.ca)
      if (!autoWebroot().trim() && status.webroot) setAutoWebroot(status.webroot)
      if (!autoCa() && status.ca) setAutoCa(status.ca)
      if (typeof status.days_before === 'number' && status.days_before > 0) {
        setAutoDays(String(status.days_before))
      }
      setAutoEnabled(status.auto_renew)
    },
  )

  const busyIssue = () => props.c.isBusy('builtin:issue')
  const busyAuto = () => props.c.isBusy('acme:auto')

  async function submitIssue(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const domainValue = domain().trim().toLowerCase()
    const webrootValue = webroot().trim()
    if (!domainValue) {
      setFormError('请填写要申请证书的域名')
      return
    }
    if (!webrootValue) {
      setFormError('请填写站点根目录（webroot）：HTTP-01 校验文件要写进去')
      return
    }
    if (!confirm()) {
      setFormError('必须勾选「我确认联网申请」才会调用内置 ACME')
      return
    }
    setFormError('')
    const params: Record<string, unknown> = { domain: domainValue, webroot: webrootValue, confirm: true }
    if (email().trim()) params.email = email().trim()
    if (ca().trim()) params.ca = ca().trim()
    await props.c.builtinIssue(params)
    setConfirm(false)
  }

  async function submitAuto(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!autoConfirm()) {
      setFormError('必须勾选「我确认修改自动续期设置」才会保存')
      return
    }
    setFormError('')
    const params: Record<string, unknown> = { enabled: autoEnabled(), confirm: true }
    const days = Number.parseInt(autoDays(), 10)
    if (Number.isFinite(days) && days >= 1) params.days_before = days
    if (autoCa().trim()) params.ca = autoCa().trim()
    if (autoWebroot().trim()) params.webroot = autoWebroot().trim()
    if (autoEmail().trim()) params.email = autoEmail().trim()
    await props.c.acmeAuto(params)
    setAutoConfirm(false)
  }

  return (
    <section class="panel sslv-card" aria-label="内置 ACME">
      <div class="panel-head">
        <span class="panel-title">ACME 证书（内置 · 推荐）</span>
        <span class="panel-meta">
          零外部依赖 · 需手动确认 · 会联网
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadBuiltinStatus()}>
            刷新
          </button>
        </span>
      </div>
      <div class="sslv-card-body">
        <Show when={props.c.builtinError()}>
          {(error) => (
            <InlineNote tone="fail">
              读取内置 ACME 状态失败：{error()}。请点刷新重试；若反复失败，确认 ssl 插件已加载且为 0.5.0 以上版本。
            </InlineNote>
          )}
        </Show>

        <Show when={props.c.builtinStatus()}>
          {(status) => (
            <div class="sslv-acme-status" role="status">
              <div class="sslv-result-line">
                <Chip tone="ok">内置可用</Chip>
                <span class="sslv-mono">
                  CA：{status().ca || '—'}
                  {status().staging ? '（staging，浏览器不信任）' : ''}
                </span>
                <Chip tone={status().account_exists ? 'ok' : 'warn'}>
                  {status().account_exists ? '账户已注册' : '账户未注册'}
                </Chip>
                <Chip tone={status().auto_renew ? 'ok' : 'na'}>
                  {status().auto_renew ? '自动续期已开' : '自动续期关闭'}
                </Chip>
              </div>
              <div class="sslv-muted sslv-truncate" title={status().cert_dir}>
                证书目录：{status().cert_dir || '—'}
                {status().webroot ? ` · webroot：${status().webroot}` : ''}
                {status().days_before ? ` · 到期前 ${status().days_before} 天续期` : ''}
              </div>
              <Show when={status().hint}>
                <p class="sslv-footnote">提示：{status().hint}</p>
              </Show>
              <Show when={status().last_audit.length > 0}>
                <details class="sslv-details">
                  <summary>展开看最近审计（{status().last_audit.length} 条）</summary>
                  <div class="sslv-details-body">
                    <For each={status().last_audit.slice(-5).reverse()}>
                      {(entry) => (
                        <div class="sslv-muted">
                          {entry.at || '—'} · {entry.action || '—'} · {entry.domain || entry.ca || '—'} ·{' '}
                          {entry.result || '—'}
                          {entry.reason ? `（${entry.reason}）` : ''}
                        </div>
                      )}
                    </For>
                  </div>
                </details>
              </Show>
            </div>
          )}
        </Show>

        <form class="sslv-form" onSubmit={(event) => void submitIssue(event)}>
          <label class="sslv-field">
            <span class="sslv-label">域名</span>
            <input
              class="field-input"
              type="text"
              placeholder="www.example.com"
              value={domain()}
              onInput={(event) => setDomain(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">账号邮箱</span>
            <input
              class="field-input"
              type="email"
              placeholder="ops@example.com（可选，CA 用于联系）"
              value={email()}
              onInput={(event) => setEmail(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">CA 服务商</span>
            <select class="field-input" value={ca()} onChange={(event) => setCa(event.currentTarget.value)}>
              <For each={caOptions()}>{(option) => <option value={option.id}>{option.label}</option>}</For>
            </select>
          </label>
          <label class="sslv-field">
            <span class="sslv-label">密钥类型</span>
            <input class="field-input" type="text" value={statusKeyType(props)} disabled />
          </label>
          <label class="sslv-field sslv-span2">
            <span class="sslv-label">站点根目录（webroot）</span>
            <input
              class="field-input"
              type="text"
              placeholder="/install/data/sites/你的域名"
              aria-label="站点根目录 webroot（HTTP-01 校验文件写入处）"
              value={webroot()}
              onInput={(event) => setWebroot(event.currentTarget.value)}
            />
          </label>
          <p class="sslv-footnote sslv-span2">
            HTTP-01 校验文件会临时写进这个目录，签发后自动删除。
          </p>
          <label class="sslv-check sslv-span2">
            <input
              type="checkbox"
              checked={confirm()}
              onChange={(event) => setConfirm(event.currentTarget.checked)}
            />
            <span>我确认由内置 ACME 联网向 CA 申请证书（首次建议先用 staging）</span>
          </label>
          <Show when={formError()}>
            <p class="sslv-form-error sslv-span2" role="alert">
              {formError()}
            </p>
          </Show>
          <button
            type="submit"
            class="btn btn-primary sslv-submit"
            disabled={!confirm() || busyIssue()}
          >
            {busyIssue() ? '申请中…' : '申请证书（需勾选确认）'}
          </button>
          <p class="sslv-footnote sslv-span2">
            会占用 80 端口；域名需先解析到本机且 80 可访问。失败提示里会给排查办法，可先切 staging 跑通。
          </p>
        </form>

        <Show when={props.c.builtinResult()}>
          {(result) => (
            <div class="sslv-result">
              <div class="sslv-result-line">
                <Chip tone="ok">已签发并导入</Chip>
                <code class="sslv-mono">{result().cert_path || result().domain || '—'}</code>
                <span class="sslv-days">剩余 {result().days_left} 天</span>
                <span class="sslv-muted">到期 {fmtTime(result().not_after)}</span>
              </div>
              <Show when={result().staging}>
                <p class="sslv-footnote">
                  注意：当前是 staging 证书，浏览器不信任；验证通过后把 CA 换成 letsencrypt 或 litessl 再签一次。
                </p>
              </Show>
              <Show when={result().hint}>
                <p class="sslv-footnote">{result().hint}</p>
              </Show>
            </div>
          )}
        </Show>

        <hr class="sslv-divider" />

        <form class="sslv-form" onSubmit={(event) => void submitAuto(event)}>
          <p class="sslv-footnote sslv-span2">
            自动续期默认关闭：开启后内核每天 03:00 检查，到期前才联网续期；关闭则不联网。
          </p>
          <label class="sslv-check sslv-span2">
            <input
              type="checkbox"
              checked={autoEnabled()}
              onChange={(event) => setAutoEnabled(event.currentTarget.checked)}
            />
            <span>开启自动续期（会允许内核按计划联网检查）</span>
          </label>
          <label class="sslv-field">
            <span class="sslv-label">到期前多少天续期</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="90"
              value={autoDays()}
              onInput={(event) => setAutoDays(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">CA（可选）</span>
            <input
              class="field-input"
              type="text"
              placeholder="letsencrypt-staging（留空表示不改）"
              value={autoCa()}
              onInput={(event) => setAutoCa(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">webroot（可选）</span>
            <input
              class="field-input"
              type="text"
              placeholder="站点根目录（留空表示不改）"
              value={autoWebroot()}
              onInput={(event) => setAutoWebroot(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">邮箱（可选）</span>
            <input
              class="field-input"
              type="email"
              placeholder="账号邮箱（可选）"
              value={autoEmail()}
              onInput={(event) => setAutoEmail(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-check sslv-span2">
            <input
              type="checkbox"
              checked={autoConfirm()}
              onChange={(event) => setAutoConfirm(event.currentTarget.checked)}
            />
            <span>我确认保存上述设置（修改会写入 ACME 配置）</span>
          </label>
          <button
            type="submit"
            class="btn btn-ghost sslv-submit"
            disabled={!autoConfirm() || busyAuto()}
          >
            {busyAuto() ? '保存中…' : '保存 ACME 设置'}
          </button>
        </form>

        <Show when={props.c.autoResult()}>
          {(result) => (
            <div class="sslv-result">
              <div class="sslv-result-line">
                <Chip tone={result().auto_renew ? 'ok' : 'na'}>
                  {result().auto_renew ? '自动续期已开启' : '自动续期已关闭'}
                </Chip>
                <span class="sslv-muted">
                  CA：{result().ca || '—'}
                  {result().webroot ? ` · webroot：${result().webroot}` : ''}
                  {result().next_run_at ? ` · 下次检查 ${fmtTime(result().next_run_at)}` : ''}
                </span>
              </div>
              <Show when={result().warning}>
                <p class="sslv-footnote">{result().warning}</p>
              </Show>
              <Show when={result().hint}>
                <p class="sslv-footnote">怎么办：{result().hint}</p>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </section>
  )
}

/** 只读展示内置 ACME 的账户密钥类型（取自 status，不在前端决定）。 */
function statusKeyType(props: { c: SslController }): string {
  return props.c.builtinStatus()?.key_type || 'ecdsa256'
}

/** 外部 ACME 客户端：探测 + 显式确认后签发。 */
export function ExternalAcme(props: { c: SslController }) {
  const [domain, setDomain] = createSignal('')
  const [email, setEmail] = createSignal('')
  const [confirm, setConfirm] = createSignal(false)
  const [formError, setFormError] = createSignal('')

  const available = () => props.c.acmeStatus()?.available === true
  const busy = () => props.c.isBusy('acme:issue')

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    if (!domain().trim()) {
      setFormError('请填写要申请证书的域名')
      return
    }
    if (!email().trim()) {
      setFormError('请填写 ACME 账号邮箱')
      return
    }
    if (!confirm()) {
      setFormError('必须勾选「确认联网申请」才能调用 ACME')
      return
    }
    if (!available()) {
      setFormError('本机没有可用的 ACME 客户端（certbot / acme.sh）')
      return
    }
    setFormError('')
    await props.c.acmeIssue({
      domain: domain().trim().toLowerCase(),
      email: email().trim(),
      confirm: true,
    })
    setConfirm(false)
  }

  return (
    <section class="panel sslv-card" aria-label="外部 ACME 客户端">
      <div class="panel-head">
        <span class="panel-title">ACME 证书（外部客户端）</span>
        <span class="panel-meta">
          需手动确认 · 会联网
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadAcmeStatus()}>
            刷新
          </button>
        </span>
      </div>
      <div class="sslv-card-body">
        <Show when={props.c.acmeStatusError()}>
          {(error) => <InlineNote tone="fail">ACME 检测失败：{error()}</InlineNote>}
        </Show>
        <Show when={props.c.acmeStatus()}>
          {(status) => (
            <div class="sslv-acme-status">
              <Show
                when={status().available}
                fallback={
                  <>
                    <Chip tone="na">未安装</Chip>
                    <span class="sslv-mono">未检测到 certbot / acme.sh</span>
                    <span class="sslv-muted">无联网或未装客户端时，继续用自签或导入。</span>
                  </>
                }
              >
                <Chip tone="ok">可用</Chip>
                <span class="sslv-mono">
                  {status().tool || 'acme'} {status().version || ''}
                </span>
                <span class="sslv-muted">调用前需勾选确认；签发成功会自动纳入本页证书管理。</span>
              </Show>
            </div>
          )}
        </Show>

        <form class="sslv-form" onSubmit={(event) => void submit(event)}>
          <label class="sslv-field">
            <span class="sslv-label">域名</span>
            <input
              class="field-input"
              type="text"
              placeholder="www.example.com"
              value={domain()}
              onInput={(event) => setDomain(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field">
            <span class="sslv-label">账号邮箱</span>
            <input
              class="field-input"
              type="email"
              placeholder="ops@example.com"
              value={email()}
              onInput={(event) => setEmail(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-check sslv-span2">
            <input
              type="checkbox"
              checked={confirm()}
              onChange={(event) => setConfirm(event.currentTarget.checked)}
            />
            <span>我确认由本机 certbot / acme.sh 联网向公共 CA 申请证书</span>
          </label>
          <Show when={formError()}>
            <p class="sslv-form-error sslv-span2" role="alert">
              {formError()}
            </p>
          </Show>
          <button
            type="submit"
            class="btn btn-primary sslv-submit"
            disabled={!available() || !confirm() || busy()}
          >
            {busy() ? '申请中…' : '申请证书（需勾选确认）'}
          </button>
          <p class="sslv-footnote sslv-span2">
            ACME 会联网并占用 80 端口；未安装客户端或不允许出网时，请用自签证书或导入。
          </p>
        </form>

        <Show when={props.c.acmeResult()}>
          {(result) => (
            <div class="sslv-result">
              <div class="sslv-result-line">
                <Chip tone="ok">已签发并导入</Chip>
                <code class="sslv-mono">{result().cert_path || '—'}</code>
                <span class="sslv-days">剩余 {result().days_left ?? '—'} 天</span>
                <span class="sslv-muted">到期 {fmtTime(result().not_after)}</span>
                <Show when={result().fingerprint_sha256}>
                  <code class="sslv-mono sslv-muted" title={result().fingerprint_sha256}>
                    {String(result().fingerprint_sha256).slice(0, 16)}…
                  </code>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </div>
    </section>
  )
}
