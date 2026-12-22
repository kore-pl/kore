// PHP-FPM 配置（旧 web/site-edit.js 的 PHP-FPM 面板）。
// 版本选项来自 getPHP.available 动态填充，不硬编码版本号；setPHP / unsetPHP 的错误原样展示。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { site } from './api'
import { applyInfo } from './format'
import { tt } from './copy'
import { ActionNote, InlineError, Panel, createActionStatus } from './shared'
import type { FpmCandidate, PhpGetResult, PhpSetResult } from './types'

export interface EditorPhpProps {
  domain: string
  onSaved: (message?: string) => void
}

/** PHP-FPM 面板。 */
export default function EditorPhp(props: EditorPhpProps) {
  const [available, setAvailable] = createSignal<FpmCandidate[]>([])
  const [enabled, setEnabled] = createSignal(false)
  const [version, setVersion] = createSignal('auto')
  const [socket, setSocket] = createSignal('')
  const [hint, setHint] = createSignal('')
  const [error, setError] = createSignal<ApiError | null>(null)
  const status = createActionStatus()
  let disposed = false

  onSettled(() => {
    void site<PhpGetResult>('getPHP', { domain: props.domain }).then(
      (r) => {
        if (disposed) return
        setAvailable(Array.isArray(r.available) ? r.available : [])
        setEnabled(!!r.php_enabled)
        setVersion(r.php_version || 'auto')
        setSocket(r.php_socket || '')
        setHint(r.hint || '')
      },
      (err) => {
        if (!disposed) setError(toApiError(err))
      },
    )
    return () => {
      disposed = true
    }
  })

  const note = () => {
    if (enabled()) {
      return tt('php.enabled', '当前已启用 PHP {version}（socket {socket}）；换版本或 socket 后点保存即可切换。', {
        version: version() || 'auto',
        socket: socket() || tt('php.auto', '自动检测'),
      })
    }
    if (available().length) {
      return tt('php.available', '当前未启用 PHP；本机检测到 {n} 个 FPM socket，选版本后点保存。', {
        n: String(available().length),
      })
    }
    return (
      hint() ||
      tt(
        'php.none',
        '本机未检测到可用的 PHP-FPM socket。请先安装 php-fpm（如 php8.2-fpm），或在下方手填 socket 路径后保存。',
      )
    )
  }

  async function save() {
    const params: Record<string, unknown> = { domain: props.domain }
    if (version() && version() !== 'auto') params.php_version = version()
    if (socket().trim()) params.socket = socket().trim()
    const result = await status.run('保存 PHP 设置', () => site<PhpSetResult>('setPHP', params), (r) =>
      `php_enabled=${String(r.php_enabled)}；version=${r.php_version || 'auto'}；socket=${r.php_socket || tt('php.auto', '自动检测')}${
        r.php_socket_verified ? tt('php.verified', '（已验证）') : r.php_hint ? `（${r.php_hint}）` : ''
      }${applyInfo(r)}`,
    )
    if (result) {
      setEnabled(result.php_enabled)
      setVersion(result.php_version || version())
      setSocket(result.php_socket || socket())
      props.onSaved()
    }
  }

  async function unset() {
    const result = await status.run('关闭 PHP', () => site<PhpSetResult>('unsetPHP', { domain: props.domain }), (r) =>
      `php_enabled=${String(r.php_enabled)}${applyInfo(r)}`,
    )
    if (result) {
      setEnabled(false)
      props.onSaved()
    }
  }

  return (
    <Panel title="PHP-FPM" meta="getPHP / setPHP / unsetPHP">
      <InlineError
        error={error()}
        title={tt('php.errorTitle', 'PHP 状态读取失败')}
        hint={tt('php.errorHint', '确认运行时 PHP 插件已启用；仍可手填 socket 后保存。')}
      />
      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <p class="field-hint">{note()}</p>
        <div class="sites-form-grid">
          <Field label={tt('php.version', 'PHP 版本')}>
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={version()}
                onChange={(event) => setVersion(event.currentTarget.value)}
              >
                <option value="auto">{tt('php.autoOption', 'auto（自动检测最高版本）')}</option>
                <For each={available()}>
                  {(candidate) => (
                    <option value={candidate.version || ''}>
                      {`${candidate.version || tt('php.defaultVersion', '默认')} · ${candidate.socket || ''}`}
                    </option>
                  )}
                </For>
              </select>
            )}
          </Field>
          <Field label={tt('php.socket', 'FPM socket（可选，留空自动检测）')}>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                placeholder="/run/php/php-fpm.sock"
                autocomplete="off"
                value={socket()}
                onInput={(event) => setSocket(event.currentTarget.value)}
              />
            )}
          </Field>
        </div>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={status.busy()}>
            {tt('php.save', '保存 PHP 设置')}
          </button>
          <button type="button" class="btn btn-ghost" disabled={status.busy()} onClick={() => void unset()}>
            {tt('php.unset', '关闭 PHP')}
          </button>
        </div>
        <ActionNote status={status} />
        <Show when={status.tone() === 'error' && /伪静态|rewrite/i.test(status.message())}>
          <p class="field-hint">
            {tt('php.rewriteConflict', 'PHP 伪静态模板仍启用时不能关闭 PHP：请先把上面的伪静态改成 none，再关闭 PHP。')}
          </p>
        </Show>
      </form>
    </Panel>
  )
}
