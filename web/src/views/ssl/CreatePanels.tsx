// 新建自签证书 / 导入已有证书：ssl.selfsign 与 ssl.import。
// 私钥只经 password 输入框粘贴，内容留在内存变量、提交后清空；
// 不回显、不写日志、不落 localStorage（卸载时也清空）。
import { Show, createSignal, onSettled } from 'solid-js'
import { InlineNote } from './ui'
import type { SslController } from './useSsl'

/** 自签证书表单。 */
function SelfSignForm(props: { c: SslController }) {
  const [domain, setDomain] = createSignal('')
  const [days, setDays] = createSignal('365')
  const [keyType, setKeyType] = createSignal('rsa2048')
  const [error, setError] = createSignal('')

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const domainValue = domain().trim().toLowerCase()
    const daysValue = Number.parseInt(days(), 10)
    if (!domainValue) {
      setError('请填写域名')
      return
    }
    if (!Number.isFinite(daysValue) || daysValue < 1) {
      setError('天数必须是正整数')
      return
    }
    setError('')
    const ok = await props.c.selfsign({ domain: domainValue, days: daysValue, key_type: keyType() })
    if (ok) setDomain('')
  }

  return (
    <form class="sslv-form" onSubmit={(event) => void submit(event)}>
      <label class="sslv-field sslv-span2">
        <span class="sslv-label">域名</span>
        <input
          class="field-input"
          type="text"
          placeholder="ui.kore.local"
          value={domain()}
          onInput={(event) => setDomain(event.currentTarget.value)}
        />
      </label>
      <label class="sslv-field">
        <span class="sslv-label">有效天数</span>
        <input
          class="field-input"
          type="number"
          min="1"
          max="3650"
          value={days()}
          onInput={(event) => setDays(event.currentTarget.value)}
        />
      </label>
      <label class="sslv-field">
        <span class="sslv-label">密钥类型</span>
        <select class="field-input" value={keyType()} onChange={(event) => setKeyType(event.currentTarget.value)}>
          <option value="rsa2048">RSA 2048</option>
          <option value="ecdsa256">ECDSA P-256</option>
        </select>
      </label>
      <Show when={error()}>
        <p class="sslv-form-error sslv-span2" role="alert">
          {error()}
        </p>
      </Show>
      <button type="submit" class="btn btn-primary sslv-submit" disabled={props.c.isBusy('selfsign')}>
        {props.c.isBusy('selfsign') ? '创建中…' : '创建自签证书'}
      </button>
      <p class="sslv-footnote sslv-span2">自签证书只用于测试 / 内网；默认 365 天。</p>
    </form>
  )
}

/** 导入证书表单：证书 + 私钥 + 可选链。 */
function ImportForm(props: { c: SslController }) {
  const [domain, setDomain] = createSignal('')
  const [certPem, setCertPem] = createSignal('')
  const [chainPem, setChainPem] = createSignal('')
  // 私钥两条来源：粘贴进内存的 keyPEM，或用户正在密码框里输入的 keyInput。
  const [keyPEM, setKeyPEM] = createSignal('')
  const [keyInput, setKeyInput] = createSignal('')
  const [keyNote, setKeyNote] = createSignal('私钥输入框为 password 类型：粘贴内容不回显、不记录，提交后清空。')
  const [error, setError] = createSignal('')

  onSettled(() => {
    // 卸载清理：私钥不留在任何地方。
    return () => {
      setKeyPEM('')
      setKeyInput('')
    }
  })

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const domainValue = domain().trim().toLowerCase()
    const certValue = certPem().trim()
    const keyValue = (keyPEM() || keyInput()).trim()
    if (!domainValue) {
      setError('请填写域名')
      return
    }
    if (!certValue) {
      setError('请粘贴证书 PEM')
      return
    }
    if (!keyValue) {
      setError('请粘贴私钥 PEM（输入框不会回显）')
      return
    }
    setError('')
    const ok = await props.c.importCert({
      domain: domainValue,
      cert_pem: certValue,
      key_pem: keyValue,
      chain_pem: chainPem().trim(),
    })
    if (ok) {
      setKeyPEM('')
      setKeyInput('')
      setKeyNote('私钥已提交并从输入区清空，不会回显、不会记录')
      setCertPem('')
      setChainPem('')
      setDomain('')
    }
  }

  return (
    <form class="sslv-form" onSubmit={(event) => void submit(event)}>
      <label class="sslv-field sslv-span2">
        <span class="sslv-label">域名</span>
        <input
          class="field-input"
          type="text"
          placeholder="www.example.com"
          value={domain()}
          onInput={(event) => setDomain(event.currentTarget.value)}
        />
      </label>
      <label class="sslv-field sslv-span2">
        <span class="sslv-label">证书 PEM</span>
        <textarea
          class="sslv-textarea"
          rows="4"
          placeholder={'-----BEGIN CERTIFICATE-----\n…'}
          value={certPem()}
          onInput={(event) => setCertPem(event.currentTarget.value)}
        />
      </label>
      <label class="sslv-field sslv-span2">
        <span class="sslv-label">私钥 PEM</span>
        <input
          class="field-input"
          type="password"
          autocomplete="new-password"
          placeholder="粘贴私钥 PEM（不会回显）"
          value={keyInput()}
          onPaste={(event) => {
            const text = event.clipboardData?.getData('text') ?? ''
            if (!text) return
            event.preventDefault()
            setKeyPEM(text)
            setKeyInput('')
            setKeyNote(`已接收私钥（${text.length} 字符），不会回显、不会记录`)
          }}
          onInput={(event) => {
            const value = event.currentTarget.value
            setKeyInput(value)
            if (value) {
              setKeyPEM('')
              setKeyNote('正在输入私钥（密码框显示为圆点，不会回显）')
            }
          }}
        />
      </label>
      <p class="sslv-footnote sslv-span2" role="status">
        {keyNote()}
      </p>
      <label class="sslv-field sslv-span2">
        <span class="sslv-label">链 PEM（可选）</span>
        <textarea
          class="sslv-textarea"
          rows="2"
          placeholder="可选：中间链 PEM"
          value={chainPem()}
          onInput={(event) => setChainPem(event.currentTarget.value)}
        />
      </label>
      <Show when={error()}>
        <p class="sslv-form-error sslv-span2" role="alert">
          {error()}
        </p>
      </Show>
      <button type="submit" class="btn btn-primary sslv-submit" disabled={props.c.isBusy('import')}>
        {props.c.isBusy('import') ? '导入中…' : '导入证书'}
      </button>
    </form>
  )
}

/** 底部两栏：自签 + 导入。 */
export function CreatePanels(props: { c: SslController }) {
  return (
    <div class="sslv-grid" id="sslv-create">
      <section class="panel sslv-card" aria-label="新建自签证书">
        <div class="panel-head">
          <span class="panel-title">新建自签证书</span>
          <span class="panel-meta">写入本机证书目录</span>
        </div>
        <div class="sslv-card-body">
          <SelfSignForm c={props.c} />
        </div>
      </section>
      <section class="panel sslv-card" aria-label="导入已有证书">
        <div class="panel-head">
          <span class="panel-title">导入已有证书</span>
          <span class="panel-meta">证书 + 私钥 + 可选链</span>
        </div>
        <div class="sslv-card-body">
          <ImportForm c={props.c} />
        </div>
      </section>
    </div>
  )
}
