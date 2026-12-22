// SSL 视图的顶部概览：到期告警条（ssl.expiring 聚合）与真实 TLS 握手验证。
import { For, Show } from 'solid-js'
import { daysLabel, fmtTime } from './api'
import { Chip, InlineNote } from './ui'
import type { SslController } from './useSsl'

/** 到期告警条的语义语气：critical > warning > ok。 */
function expiryTone(critical: number, warning: number): 'critical' | 'warning' | 'ok' {
  if (critical > 0) return 'critical'
  if (warning > 0) return 'warning'
  return 'ok'
}

/** 告警条图标：只用静态 SVG（不在 <svg> 内放控制流，避免命名空间问题）。 */
function ExpiryIcon(props: { tone: 'critical' | 'warning' | 'ok' }) {
  return (
    <Show
      when={props.tone === 'ok'}
      fallback={
        <svg
          class="sslv-expiry-icon"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5v5.5" stroke-linecap="round" />
          <circle cx="12" cy="16.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      }
    >
      <svg
        class="sslv-expiry-icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        stroke-width="1.6"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 2.6 2.6L16.5 8.7" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </Show>
  )
}

/** 到期告警条：汇总 7 天内 / 30 天内到期，并提供批量设置自动续期的入口。 */
export function ExpiryStrip(props: { c: SslController }) {
  const entries = () => props.c.expiry()?.expiring ?? []
  const critical = () => entries().filter((item) => item.severity === 'critical')
  const warning = () => entries().filter((item) => item.severity === 'warning')
  const tone = () => expiryTone(critical().length, warning().length)
  const actionable = () => [...critical(), ...warning()]

  return (
    <section class={['sslv-expiry', `is-${tone()}`]} aria-label="证书到期概览" aria-live="polite">
      <ExpiryIcon tone={tone()} />
      <div class="sslv-expiry-body">
        <Show
          when={!props.c.expiryError()}
          fallback={
            <div class="sslv-expiry-fail">
              <span>到期检查失败：{props.c.expiryError()}</span>
              <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadExpiry()}>
                重试
              </button>
            </div>
          }
        >
          <Show
            when={props.c.expiry()}
            fallback={<span class="sslv-muted">正在检查证书到期…</span>}
          >
            {(data) => (
              <>
                <div class="sslv-expiry-text">
                  <Show
                    when={tone() !== 'ok'}
                    fallback={<span>全部证书 30 天以上到期（已检查 {data().checked} 张）</span>}
                  >
                    <span>
                      {critical().length ? `${critical().length} 张 7 天内到期或已过期` : ''}
                      {critical().length && warning().length ? ' + ' : ''}
                      {warning().length ? `${warning().length} 张 30 天内到期` : ''}
                      <span class="sslv-muted">（已检查 {data().checked} 张）</span>
                    </span>
                  </Show>
                </div>
                <Show when={actionable().length > 0}>
                  <div class="sslv-expiry-list">
                    <For each={actionable().slice(0, 6)}>
                      {(item) => (
                        <span class="sslv-expiry-item">
                          <strong>{item.name || '—'}</strong>
                          <span class={item.days_left < 0 ? 'sslv-danger' : 'sslv-warn'}>
                            {item.days_left < 0
                              ? `已过期 ${Math.abs(item.days_left)} 天`
                              : `剩余 ${item.days_left} 天`}
                          </span>
                          <span class="sslv-muted">（{fmtTime(item.not_after)}）</span>
                        </span>
                      )}
                    </For>
                    <Show when={actionable().length > 6}>
                      <span class="sslv-muted">等 {actionable().length} 张</span>
                    </Show>
                  </div>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </div>
      <Show when={actionable().length > 0}>
        <button
          type="button"
          class="btn btn-primary sslv-expiry-action"
          disabled={props.c.isBusy('renewset:batch')}
          onClick={() => void props.c.setupRenewFor(actionable().map((item) => item.name))}
        >
          为临期证书设置自动续期
        </button>
      </Show>
    </section>
  )
}

/** 握手验证：输入 host 或 host:port，调用 ssl.verify 做真实 TLS 握手（不改任何文件）。 */
export function VerifyBar(props: { c: SslController }) {
  return (
    <div class="sslv-verify">
      <div class="sslv-verify-inputrow">
        <input
          class="field-input sslv-verify-input"
          type="text"
          placeholder="host 或 host:port（如 127.0.0.1:443）"
          aria-label="验证目标 host 或 host:port"
          value={props.c.verifyHost()}
          onInput={(event) => props.c.setVerifyHost(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void props.c.verify()
            }
          }}
        />
        <button
          type="button"
          class="btn btn-primary"
          disabled={props.c.verifyLoading()}
          onClick={() => void props.c.verify()}
        >
          {props.c.verifyLoading() ? '验证中…' : '验证'}
        </button>
      </div>
      <Show when={props.c.verifyError()}>
        {(error) => <InlineNote tone="fail">{error()}</InlineNote>}
      </Show>
      <Show when={props.c.verifyResult()}>
        {(r) => (
          <div class="sslv-verify-result" role="status">
            <code class="sslv-mono">{r().address || r().host || '—'}</code>
            <Chip tone={r().reachable ? 'ok' : 'fail'}>{r().reachable ? '可达' : '不可达'}</Chip>
            <Chip tone={r().matched ? 'ok' : 'warn'}>{r().matched ? '域名匹配' : '域名不匹配'}</Chip>
            <span class="sslv-days">{daysLabel(r().days_left)}</span>
            <span class="sslv-muted">到期 {fmtTime(r().not_after)}</span>
            <Show when={r().issuer}>
              <span class="sslv-muted sslv-truncate" title={r().issuer}>
                颁发者 {r().issuer}
              </span>
            </Show>
            <Show when={r().fingerprint_sha256}>
              <code class="sslv-mono sslv-muted" title={r().fingerprint_sha256}>
                {String(r().fingerprint_sha256).slice(0, 16)}…
              </code>
            </Show>
            <Show when={r().error}>
              <span class="sslv-danger">握手错误：{r().error}</span>
            </Show>
          </div>
        )}
      </Show>
    </div>
  )
}
