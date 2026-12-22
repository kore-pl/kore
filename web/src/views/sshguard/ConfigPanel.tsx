// 防护设置：日志路径 / 日志来源 / 可疑阈值 / 原始日志尾部行数 / fail2ban 封禁时长。
// 契约：ssh-guard.config.get 与 config.set（全指针参数，未设置 = 不修改；配置只在插件进程内生效、不落盘）。
// bantime_s 插件读不到宿主 fail2ban 的值，由运维填写后封禁名单才能推算剩余时长。
import { Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { sshApi } from './api'
import type { ConfigResult } from './types'
import { Notice, Section } from './ui'

interface ConfigPanelProps {
  onChanged: () => void
}

const BANTIME_PRESETS: Array<[string, string]> = [
  ['10', '10 分钟'],
  ['60', '1 小时'],
  ['1440', '1 天'],
]

export default function ConfigPanel(props: ConfigPanelProps) {
  let disposed = false
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [config, setConfig] = createSignal<ConfigResult | null>(null)

  const [logPath, setLogPath] = createSignal('')
  const [logSource, setLogSource] = createSignal('auto')
  const [threshold, setThreshold] = createSignal('')
  const [rawTail, setRawTail] = createSignal('')
  const [bantime, setBantime] = createSignal('')

  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')

  function fill(result: ConfigResult) {
    setConfig(result)
    setLogPath(result.log_path ?? '')
    setLogSource(result.log_source || 'auto')
    setThreshold(String(result.suspicious_threshold ?? ''))
    setRawTail(String(result.raw_tail_limit ?? ''))
    setBantime(result.bantime_s > 0 ? String(Math.round(result.bantime_s / 60)) : '')
  }

  onSettled(() => {
    void sshApi
      .configGet()
      .then((result) => {
        if (disposed) return
        fill(result)
      })
      .catch((err) => {
        if (disposed) return
        setError(err as ApiError)
      })
      .finally(() => {
        if (!disposed) setLoaded(true)
      })
    return () => {
      disposed = true
    }
  })

  async function save(overrideBantime?: string) {
    if (busy()) return
    const bantimeRaw = (overrideBantime ?? bantime()).trim()
    const minutes = bantimeRaw === '' ? 0 : Number.parseInt(bantimeRaw, 10)
    if (!/^\d*$/.test(bantimeRaw) || Number.isNaN(minutes) || minutes < 0 || minutes > 525600) {
      setMsg('封禁时长请填 0–525600 的整数分钟（0 表示未知、不推算剩余时长）')
      setTone('fail')
      return
    }
    const thresholdRaw = threshold().trim()
    const thresholdValue = thresholdRaw === '' ? undefined : Number.parseInt(thresholdRaw, 10)
    if (thresholdRaw !== '' && (!/^\d+$/.test(thresholdRaw) || Number.isNaN(thresholdValue) || (thresholdValue ?? 0) < 1 || (thresholdValue ?? 0) > 10000)) {
      setMsg('可疑阈值必须是 1–10000 的整数')
      setTone('fail')
      return
    }
    const rawTailRaw = rawTail().trim()
    const rawTailValue = rawTailRaw === '' ? undefined : Number.parseInt(rawTailRaw, 10)
    if (rawTailRaw !== '' && (!/^\d+$/.test(rawTailRaw) || Number.isNaN(rawTailValue) || (rawTailValue ?? 0) < 0 || (rawTailValue ?? 0) > 500)) {
      setMsg('原始日志尾部行数必须是 0–500 的整数')
      setTone('fail')
      return
    }
    const path = logPath().trim()
    if (path && !path.startsWith('/')) {
      setMsg('日志路径必须是绝对路径（以 / 开头）')
      setTone('fail')
      return
    }

    setBusy(true)
    setMsg('正在保存设置…')
    setTone('')
    try {
      const result = await sshApi.configSet({
        bantime_s: minutes * 60,
        ...(path ? { log_path: path } : {}),
        log_source: logSource(),
        ...(thresholdValue !== undefined ? { suspicious_threshold: thresholdValue } : {}),
        ...(rawTailValue !== undefined ? { raw_tail_limit: rawTailValue } : {}),
      })
      fill(result)
      setMsg(result.bantime_s > 0 ? '已保存：封禁名单会按填写的封禁时长推算剩余时间' : '已保存：封禁时长未知，封禁名单不显示剩余时长')
      setTone('ok')
      props.onChanged()
    } catch (err) {
      setMsg((err as ApiError)?.message || String(err))
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Section
      title="防护设置"
      description="日志来源与统计口径；配置只在当前插件进程内生效，不写入磁盘。"
      aside={
        <button
          type="button"
          class="btn btn-ghost"
          onClick={() => {
            setError(null)
            setLoaded(false)
            void sshApi
              .configGet()
              .then((result) => fill(result))
              .catch((err) => setError(err as ApiError))
              .finally(() => setLoaded(true))
          }}
        >
          重新读取
        </button>
      }
    >
      <Show when={error()}>
        {(err) => (
          <ErrorState
            compact
            title="读取防护设置失败"
            message={err().message}
            hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
            code={err().code}
            onRetry={() => {
              setError(null)
              void sshApi.configGet().then((result) => fill(result)).catch((e) => setError(e as ApiError))
            }}
          />
        )}
      </Show>

      <Show when={!error()}>
        <Show when={loaded()} fallback={<Loading label="正在读取防护设置…" />}>
          <div class="sg-config-grid">
            <label class="field">
              <span class="field-label">SSH 日志路径（留空 = 按来源自动探测）</span>
              <input
                class="field-input"
                placeholder="/var/log/auth.log"
                value={logPath()}
                onInput={(event) => setLogPath(event.currentTarget.value)}
              />
            </label>
            <label class="field">
              <span class="field-label">日志来源</span>
              <select class="field-input" value={logSource()} onChange={(event) => setLogSource(event.currentTarget.value)}>
                <option value="auto">自动探测 (auto)</option>
                <option value="auth">auth 日志文件</option>
                <option value="journal">systemd journal</option>
              </select>
            </label>
            <label class="field">
              <span class="field-label">可疑 IP 判定阈值（1–10000）</span>
              <input
                class="field-input"
                type="number"
                min="1"
                max="10000"
                value={threshold()}
                onInput={(event) => setThreshold(event.currentTarget.value)}
              />
            </label>
            <label class="field">
              <span class="field-label">原始日志尾部行数（0–500）</span>
              <input
                class="field-input"
                type="number"
                min="0"
                max="500"
                value={rawTail()}
                onInput={(event) => setRawTail(event.currentTarget.value)}
              />
            </label>
            <label class="field">
              <span class="field-label">fail2ban 封禁时长（分钟，0 = 未知）</span>
              <input
                class="field-input"
                type="number"
                min="0"
                max="525600"
                placeholder="例如 10"
                value={bantime()}
                onInput={(event) => setBantime(event.currentTarget.value)}
              />
            </label>
            <div class="field">
              <span class="field-label">封禁时长快捷值</span>
              <div class="sg-preset-row">
                {BANTIME_PRESETS.map(([value, label]) => (
                  <button
                    type="button"
                    class="btn btn-ghost sg-preset"
                    onClick={() => {
                      setBantime(value)
                      void save(value)
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div class="sg-form-ops">
            <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void save()}>
              {busy() ? '保存中…' : '保存设置'}
            </button>
            <span class="sg-hint">保存即生效，无需重启。</span>
          </div>

          <Show when={msg()}>
            <p class={['sg-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} aria-live="polite">
              {msg()}
            </p>
          </Show>

          <Show when={config()?.persisted === false}>
            <Notice tone="info" title="只在本次运行内生效">
              {config()?.note || '配置不落盘：插件进程退出后会回到环境变量或默认值。'}
            </Notice>
          </Show>
        </Show>
      </Show>
    </Section>
  )
}
