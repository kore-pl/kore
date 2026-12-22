// SSL 绑定 / 解绑（旧 web/site-edit.js 的 SSL 面板）。
// 证书下拉来自 ssl 插件的 ssl.list；列表读不到时降级为手动填 cert / key 路径，不把用户卡死。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { errText, site, sslList } from './api'
import { applyInfo, certBase } from './format'
import { tt } from './copy'
import { ActionNote, Panel, createActionStatus } from './shared'
import type { SslBindResult, SslCert, SslSummary, SslUnbindResult } from './types'

export interface EditorSslProps {
  domain: string
  ssl: SslSummary
  onSaved: (message?: string) => void
}

/** SSL 证书面板。 */
export default function EditorSsl(props: EditorSslProps) {
  const [certs, setCerts] = createSignal<SslCert[]>([])
  const [certFile, setCertFile] = createSignal('')
  const initialCertPath = props.ssl.cert_path
  const [certDir, setCertDir] = createSignal(
    initialCertPath ? initialCertPath.slice(0, initialCertPath.lastIndexOf('/')) : '/etc/kore/ssl',
  )
  const [manual, setManual] = createSignal(false)
  const [certError, setCertError] = createSignal('')
  const [manualCert, setManualCert] = createSignal(props.ssl.cert_path ?? '')
  const [manualKey, setManualKey] = createSignal(props.ssl.key_path ?? '')
  const [forceHttps, setForceHttps] = createSignal(props.ssl.force_https !== false)
  const [tlsPort, setTlsPort] = createSignal('')
  const status = createActionStatus()
  let disposed = false

  const certPaths = () => {
    if (manual()) return { cert: manualCert().trim(), key: manualKey().trim() }
    const dir = (certDir().trim() || '/etc/kore/ssl').replace(/\/+$/, '')
    const file = certFile()
    return file ? { cert: `${dir}/${file}`, key: `${dir}/${certBase(file)}.key` } : { cert: '', key: '' }
  }
  const certHint = () => {
    const paths = certPaths()
    return paths.cert
      ? tt('ssl.hint', '证书：{cert}；私钥：{key}', { cert: paths.cert, key: paths.key })
      : tt('ssl.hintEmpty', '证书目录为空时，请先在 SSL 页自签或导入；也可直接填手动路径')
  }

  onSettled(() => {
    void sslList()
      .then((list) => {
        if (disposed) return
        const items = Array.isArray(list.certs) ? list.certs : []
        setCerts(items)
        if (items[0]) setCertFile(items[0].file)
      })
      .catch((err) => {
        if (disposed) return
        setManual(true)
        setCertError(errText(err))
      })
    return () => {
      disposed = true
    }
  })

  async function bind() {
    const paths = certPaths()
    if (!paths.cert || !paths.key) {
      status.set(tt('ssl.needPaths', '请先选择证书或填写证书 / 私钥路径'), 'error')
      return
    }
    const port = tlsPort().trim()
    if (port) {
      const n = Number.parseInt(port, 10)
      if (Number.isNaN(n) || n < 1 || n > 65535) {
        status.set(tt('ssl.badPort', 'TLS 端口要填 1–65535 的数字（留空默认 443）'), 'error')
        return
      }
    }
    const params: Record<string, unknown> = {
      domain: props.domain,
      cert_path: paths.cert,
      key_path: paths.key,
      force_https: forceHttps(),
    }
    if (port) params.tls_port = Number.parseInt(port, 10)
    const result = await status.run('绑定证书', () => site<SslBindResult>('bindSSL', params), (r) =>
      `ssl_bound=${String(r.ssl_bound)}；force_https=${String(r.force_https)}；TLS 端口 ${r.tls_port}${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  async function unbind() {
    const result = await status.run('解除 SSL 绑定', () => site<SslUnbindResult>('unbindSSL', { domain: props.domain }), (r) =>
      `ssl_bound=${String(r.ssl_bound)}${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  return (
    <Panel title={tt('ssl.title', 'SSL 证书')} meta="bindSSL / unbindSSL">
      <Show
        when={props.ssl.bound}
        fallback={
          <p class="sites-note">
            {tt('ssl.none', '当前未绑定证书（纯 HTTP）。从下方选择证书并绑定后，页面会回读 site.get 确认状态。')}
          </p>
        }
      >
        <table class="rows sites-rows">
          <tbody>
            <tr>
              <th>{tt('ssl.certPath', '证书路径')}</th>
              <td class="mono">{props.ssl.cert_path || '—'}</td>
            </tr>
            <tr>
              <th>{tt('ssl.keyPath', '私钥路径')}</th>
              <td class="mono">{props.ssl.key_path || '—'}</td>
            </tr>
            <tr>
              <th>{tt('ssl.force', '强制 HTTPS')}</th>
              <td>
                {props.ssl.force_https
                  ? tt('ssl.forceOn', '是（80 → 443）')
                  : tt('ssl.forceOff', '否（80/443 并存）')}
              </td>
            </tr>
            <tr>
              <th>{tt('ssl.tlsPortLabel', 'TLS 端口')}</th>
              <td>{props.ssl.tls_port || 443}</td>
            </tr>
          </tbody>
        </table>
        <div class="sites-ops">
          <button type="button" class="btn btn-ghost" disabled={status.busy()} onClick={() => void unbind()}>
            {tt('ssl.unbind', '解除绑定')}
          </button>
        </div>
      </Show>

      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void bind()
        }}
      >
        <Show when={!manual()}>
          <div class="sites-form-grid">
            <Field label={tt('ssl.pick', '证书（来自 ssl.list）')}>
              {(control) => (
                <select
                  {...control}
                  class="field-input"
                  value={certFile()}
                  onChange={(event) => setCertFile(event.currentTarget.value)}
                >
                  <Show when={certs().length === 0}>
                    <option value="">{tt('ssl.empty', '证书目录为空，请先在 SSL 页自签 / 导入')}</option>
                  </Show>
                  <For each={certs()}>
                    {(cert) => (
                      <option value={cert.file}>
                        {`${cert.domain || cert.file} · ${cert.file}（${cert.days_left} 天）`}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
            <Field label={tt('ssl.dir', '证书目录（KORE_SSL_CERT_DIR）')}>
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  placeholder="/etc/kore/ssl"
                  value={certDir()}
                  onInput={(event) => setCertDir(event.currentTarget.value)}
                />
              )}
            </Field>
          </div>
        </Show>

        <Show when={manual()}>
          <Show when={certError()}>
            <p class="field-hint row-note-fail">
              {tt('ssl.listFail', '证书列表读取失败：{msg}；已切换为手动路径', { msg: certError() })}
            </p>
          </Show>
          <div class="sites-form-grid">
            <Field label={tt('ssl.manualCert', '证书路径（手动）')}>
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  placeholder="/etc/kore/ssl/example.crt"
                  value={manualCert()}
                  onInput={(event) => setManualCert(event.currentTarget.value)}
                />
              )}
            </Field>
            <Field label={tt('ssl.manualKey', '私钥路径（手动）')}>
              {(control) => (
                <input
                  {...control}
                  class="field-input"
                  type="text"
                  placeholder="/etc/kore/ssl/example.key"
                  value={manualKey()}
                  onInput={(event) => setManualKey(event.currentTarget.value)}
                />
              )}
            </Field>
          </div>
        </Show>

        <p class="field-hint">{certHint()}</p>

        <div class="sites-form-grid">
          <label class="field field-check">
            <input
              class="files-checkbox"
              type="checkbox"
              checked={forceHttps()}
              onChange={(event) => setForceHttps(event.currentTarget.checked)}
            />
            <span>{tt('ssl.forceCheck', '强制 HTTPS（80 跳转到 443）')}</span>
          </label>
          <Field label={tt('ssl.tlsPort', 'TLS 端口（可选，默认 443）')}>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="number"
                min="1"
                max="65535"
                placeholder="443"
                value={tlsPort()}
                onInput={(event) => setTlsPort(event.currentTarget.value)}
              />
            )}
          </Field>
        </div>

        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={status.busy()}>
            {tt('ssl.bind', '绑定证书')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => setManual(!manual())}
          >
            {manual() ? tt('ssl.backToPick', '改回从证书列表选择') : tt('ssl.toManual', '手动填路径')}
          </button>
        </div>
        <ActionNote status={status} />
      </form>
    </Panel>
  )
}
