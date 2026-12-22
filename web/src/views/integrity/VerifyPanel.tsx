// 单文件校验：给路径 + 期望 sha256，用 integrity.verify_file 当场比对。
import { Show, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import Field from '../../components/Field'
import { integrityApi } from './api'
import type { VerifyFileResult } from './types'
import { Notice, Section } from './ui'

export default function VerifyPanel() {
  const [path, setPath] = createSignal('')
  const [sha, setSha] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<VerifyFileResult | null>(null)
  const [error, setError] = createSignal('')

  async function run() {
    const file = path().trim()
    const expected = sha().trim()
    setResult(null)
    setError('')
    if (!file || !expected) {
      setError('请填写文件路径与期望的 sha256（64 位十六进制）。')
      return
    }
    if (busy()) return
    setBusy(true)
    try {
      setResult(await integrityApi.verifyFile(file, expected))
    } catch (err) {
      const apiError = toApiError(err)
      setError(`${apiError.message}${apiError.hint ? `（${apiError.hint}）` : ''}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      title="单文件校验"
      description="不知道某个文件有没有被改过？填路径和期望指纹，当场算一遍 sha256。"
    >
      <form
        class="int-verify-form"
        onSubmit={(event) => {
          event.preventDefault()
          void run()
        }}
      >
        <Field label="文件路径" help="必须是插件允许扫描范围内的绝对路径，例如 /etc/nginx/nginx.conf。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              placeholder="/etc/nginx/nginx.conf"
              value={path()}
              onInput={(event) => setPath(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label="期望的 sha256" help="64 位十六进制；可从上一次基线或备份记录里复制。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              placeholder="64 位十六进制摘要"
              value={sha()}
              onInput={(event) => setSha(event.currentTarget.value)}
            />
          )}
        </Field>
        <div class="int-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? '正在计算 sha256…' : '校验'}
          </button>
        </div>
      </form>

      <Show when={error()}>
        <Notice tone="warn" title="校验失败">
          <p>{error()}</p>
        </Notice>
      </Show>

      <Show when={result()}>
        {(res) => (
          <div class="int-verify-out">
            <div class={['int-verdict', res().match ? 'is-ok' : 'is-fail']}>
              <span class="int-verdict-dot" aria-hidden="true" />
              <span class="int-verdict-text">
                {res().match ? 'match: true · 文件未被改动' : 'match: false · 文件与期望指纹不一致'}
              </span>
            </div>
            <pre class="int-pre">
              {`实际 sha256：${res().actual_sha256 || '—'}\n期望 sha256：${res().expected_sha256 || '—'}`}
            </pre>
          </div>
        )}
      </Show>
    </Section>
  )
}
