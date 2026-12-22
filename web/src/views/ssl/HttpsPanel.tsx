// 强制 HTTPS：ssl.https.status / enforce / unenforce。
// 本插件只登记「期望状态 + 只读判定」，真正让浏览器跳转由网站页完成，
// 所以 UI 分两层说人话：已记录（本页操作）与已生效（站点侧实测）。
import { Show, createEffect, createSignal } from 'solid-js'
import { Chip, InlineNote } from './ui'
import type { SslController } from './useSsl'

export default function HttpsPanel(props: { c: SslController }) {
  const [domain, setDomain] = createSignal('')
  const [userEdited, setUserEdited] = createSignal(false)
  const [autoNote, setAutoNote] = createSignal('')

  // 自动发现：第一张证书的域名先填好（易用性：不让人手抄），用户改过就不再覆盖。
  createEffect(
    () => props.c.certs(),
    (certs) => {
      if (userEdited() || domain().trim() || !certs.length) return
      const first = certs[0]?.domain
      if (!first) return
      setDomain(first)
      setAutoNote('已自动填入第一张证书的域名，可改成要设置的站点域名')
    },
  )

  const status = () => props.c.httpsStatus()
  const busyOn = () => props.c.isBusy('https:on')
  const busyOff = () => props.c.isBusy('https:off')

  return (
    <section class="panel sslv-card" aria-label="强制 HTTPS">
      <div class="panel-head">
        <span class="panel-title">强制 HTTPS</span>
        <span class="panel-meta">让网站自动从 http 跳到 https</span>
      </div>
      <div class="sslv-card-body">
        <div class="sslv-form">
          <label class="sslv-field sslv-span2">
            <span class="sslv-label">站点域名</span>
            <input
              class="field-input"
              type="text"
              placeholder="要设置的站点域名（如 www.example.com）"
              aria-label="要开启强制 HTTPS 的站点域名"
              value={domain()}
              onInput={(event) => {
                setUserEdited(true)
                setDomain(event.currentTarget.value)
              }}
            />
          </label>
          <Show when={autoNote()}>
            <p class="sslv-footnote sslv-span2">{autoNote()}</p>
          </Show>
          <div class="sslv-row-actions sslv-span2">
            <button
              type="button"
              class="btn btn-ghost"
              disabled={!domain().trim()}
              onClick={() => void props.c.checkHttps(domain())}
            >
              查看当前状态
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={!domain().trim() || busyOn() || status()?.force_https === true}
              onClick={() => void props.c.setHttps(domain(), true)}
            >
              {busyOn() ? '开启中…' : '开启强制 HTTPS'}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              disabled={!domain().trim() || busyOff() || status()?.force_https !== true}
              onClick={() => void props.c.setHttps(domain(), false)}
            >
              {busyOff() ? '关闭中…' : '关闭强制 HTTPS'}
            </button>
          </div>
          <p class="sslv-footnote sslv-span2">
            开启只是先在本页记下设置；真正让浏览器自动跳转，还需到网站页绑定证书并开启跳转。点「查看当前状态」可看是否已生效。
          </p>
        </div>

        <Show when={props.c.httpsError()}>
          {(error) => <InlineNote tone="fail">{error()}</InlineNote>}
        </Show>

        <Show when={status()}>
          {(st) => (
            <div class="sslv-https-status" role="status">
              <Chip tone={st().force_https ? 'ok' : 'warn'}>
                {st().force_https ? '浏览器会自动跳转到 HTTPS' : '目前不会自动跳转到 HTTPS'}
              </Chip>
              <span class="sslv-muted">{st().enforced ? '本页已记录' : '本页暂无记录'}</span>
              <details class="sslv-details">
                <summary>展开看详情</summary>
                <div class="sslv-details-body">
                  <p>
                    443 加密访问：{st().https.reachable ? '可用' : '不可用'}；80 跳转：
                    {st().http.redirects_to_https ? '已开启' : '未开启'}；判定：{st().verdict || '—'}
                  </p>
                  <Show when={st().https.error}>
                    <p class="sslv-danger">443 探测错误：{st().https.error}</p>
                  </Show>
                  <Show when={st().http.error}>
                    <p class="sslv-danger">80 探测错误：{st().http.error}</p>
                  </Show>
                  <Show when={st().hint}>
                    <p class="sslv-footnote">{st().hint}</p>
                  </Show>
                  <Show when={st().site_action?.method}>
                    <p class="sslv-footnote">
                      站点侧动作：{st().site_action.plugin}.{st().site_action.method}
                      （domain={st().site_action.params.domain}）
                    </p>
                  </Show>
                </div>
              </details>
            </div>
          )}
        </Show>
      </div>
    </section>
  )
}
