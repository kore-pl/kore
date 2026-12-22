// 重新加载 DNS 服务：只在手工改过区域文件 / 配置后需要；记录增删改立即生效，不走这里。
import { createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import { Field } from '../../components'
import { call, engineLabel } from './api'
import type { ReloadResult } from './types'
import { Panel } from './ui'

export default function ReloadPanel() {
  const [zone, setZone] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'' | 'ok' | 'warn' | 'fail'>('')

  async function submit(): Promise<void> {
    if (busy()) return
    const zoneValue = zone().trim().replace(/^\.+/, '').toLowerCase()
    const params: Record<string, unknown> = zoneValue ? { zone: zoneValue } : {}
    setBusy(true)
    setMessage(zoneValue ? `正在重载区域 ${zoneValue}…` : '正在重载 DNS 服务…')
    setTone('')
    try {
      const result = await call<ReloadResult>('reload', params)
      if (result.reload_required) {
        setMessage(
          `插件不启停宿主服务：请在服务器上执行 ${result.command || '对应服务的重载命令'} 后刷新状态。`,
        )
        setTone('warn')
      } else {
        setMessage(
          `已重载${result.engine ? `（${engineLabel(result.engine)}）` : ''}${result.command ? `：${result.command}` : ''}。` +
            '记录写入不需要这一步，只有手工改过区域文件才需要。',
        )
        setTone('ok')
      }
    } catch (err) {
      const apiError = toApiError(err)
      setMessage(`重载失败：${apiError.message}${apiError.hint ? `。${apiError.hint}` : ''}`)
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="重新加载 DNS 服务" meta={<span>只用于手工改过区域文件 / 配置之后</span>}>
      <div class="dns-reload-form">
        <Field label="区域（可选）" help="留空 = 重载整个引擎；只填区域名 = 只重载该区域。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              placeholder="example.com（留空 = 整个引擎）"
              value={zone()}
              onInput={(event) => setZone(event.currentTarget.value)}
            />
          )}
        </Field>
        <button type="button" class="btn" disabled={busy()} onClick={() => void submit()}>
          {busy() ? '正在重载…' : '重新加载'}
        </button>
      </div>
      <p class="dns-hint">记录增删改立即生效，不需要重新加载。此按钮仅在你手工编辑过区域文件后使用。</p>
      <p class={['dns-msg', { 'is-ok': tone() === 'ok', 'is-warn': tone() === 'warn', 'is-fail': tone() === 'fail' }]} role="status">
        {message()}
      </p>
    </Panel>
  )
}
