// 守护应用的一行：状态、进程信息、启停 / 重启 / 日志 / 删除，以及展开的日志尾部。
// 契约：guard.list 的 apps[] 与 guard.logs { name, lines } 的返回结构（三运行时同形）。
import { Show } from 'solid-js'
import { StatusDot } from '../../components'
import { formatBytes } from '../../utils/format'
import { tt } from './copy'
import { InlineError, Note } from './shared'
import type { GuardController } from './useGuard'
import type { GuardApp } from './types'

/** 守护状态 → 语义色（running 绿 / crashed 红 / 其余中性）。 */
export function guardStateTone(state: string): 'ok' | 'fail' | 'na' {
  if (state === 'running') return 'ok'
  if (state === 'crashed') return 'fail'
  return 'na'
}

/** 守护状态 → 人话。 */
export function guardStateLabel(state: string): string {
  if (state === 'running') return tt('guard.state.running', '运行中')
  if (state === 'crashed') return tt('guard.state.crashed', '已退出')
  return tt('guard.state.stopped', '已停止')
}

/** 运行时长（秒）→ 短句。 */
export function formatUptime(seconds: number): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  if (total < 60) return `${total}s`
  if (total < 3600) return `${Math.floor(total / 60)}${tt('unit.minutes', ' 分钟')}`
  if (total < 86400) return `${Math.floor(total / 3600)}${tt('unit.hours', ' 小时')}`
  return `${Math.floor(total / 86400)}${tt('unit.days', ' 天')}`
}

/** 守护日志展开行。 */
function GuardLog(props: { c: GuardController }) {
  return (
    <tr class="rt-detail-row">
      <td colspan={5}>
        <Show when={props.c.state.logError}>
          {(error) => <InlineError error={error()} title={tt('guard.err.logTitle', '日志读取失败')} />}
        </Show>
        <Show when={props.c.state.logLoading}>
          <Note>{tt('guard.logLoading', '正在读取日志…')}</Note>
        </Show>
        <Show when={props.c.state.log}>
          {(log) => {
            const linesText = () => {
              const lines = log().lines ?? []
              return lines.length > 0 ? lines.join('\n') : tt('guard.logEmpty', '（日志为空）')
            }
            return (
              <>
                <Note>
                  {`${tt('guard.logPath', '日志文件：')}${log().path || '—'}${
                    log().total_lines != null
                      ? `${tt('guard.logCount', ' · 最近 ')}${log().returned}${tt('guard.logCountSuffix', ' 行')}`
                      : ''
                  }${log().truncated ? tt('guard.logTruncated', ' · 太长已截断') : ''}`}
                </Note>
                <Show when={log().hint}>
                  <Note>{log().hint}</Note>
                </Show>
                <pre class="rt-log">{linesText()}</pre>
              </>
            )
          }}
        </Show>
      </td>
    </tr>
  )
}

/** 一行守护应用 +（可选）日志展开行。 */
export default function GuardRow(props: {
  c: GuardController
  app: GuardApp
  onRemove: (name: string) => void
}) {
  const busy = () => !!props.c.state.busy
  const logOpen = () => props.c.state.logFor === props.app.name
  return (
    <>
      <tr>
        <td data-label={tt('guard.col.name', '应用')}>
          <span class="rt-app-name">{props.app.name || '—'}</span>
          <Show when={props.app.pid}>
            <span class="rt-muted">{` · ${tt('guard.pid', '进程 ')}${props.app.pid}`}</span>
          </Show>
        </td>
        <td data-label={tt('guard.col.dir', '目录 / 入口')} class="rt-path">
          <div>{props.app.dir || '—'}</div>
          <div class="rt-muted">{props.app.script || '—'}</div>
        </td>
        <td data-label={tt('guard.col.state', '状态')}>
          <StatusDot tone={guardStateTone(props.app.state)} label={guardStateLabel(props.app.state)} />
          <Show when={props.app.state === 'running'}>
            <div class="rt-muted">
              {`${tt('guard.uptime', '已运行 ')}${formatUptime(props.app.uptime_s)}${
                props.app.rss_kb ? ` · ${tt('guard.memory', '内存 ')}${formatBytes(props.app.rss_kb * 1024)}` : ''
              }`}
            </div>
          </Show>
          <Show when={props.app.state !== 'running' && props.app.error}>
            <div class="rt-inline-error">{props.app.error}</div>
          </Show>
          <Show when={props.app.state !== 'running' && !props.app.error && props.app.last_error}>
            <div class="rt-muted">{props.app.last_error}</div>
          </Show>
        </td>
        <td data-label={tt('guard.col.version', '版本')}>
          <span class="rt-muted">{props.app.version || tt('guard.defaultVersion', '默认')}</span>
        </td>
        <td data-label={tt('col.actions', '操作')}>
          <div class="rt-row-btns">
            <Show
              when={props.app.state === 'running'}
              fallback={
                <button
                  type="button"
                  class="btn btn-primary rt-row-btn"
                  disabled={busy()}
                  onClick={() => void props.c.action('start', props.app.name)}
                >
                  {tt('guard.btn.start', '启动')}
                </button>
              }
            >
              <button
                type="button"
                class="btn rt-row-btn"
                disabled={busy()}
                onClick={() => void props.c.action('stop', props.app.name)}
              >
                {tt('guard.btn.stop', '停止')}
              </button>
              <button
                type="button"
                class="btn rt-row-btn"
                disabled={busy()}
                onClick={() => void props.c.action('restart', props.app.name)}
              >
                {tt('guard.btn.restart', '重启')}
              </button>
            </Show>
            <button
              type="button"
              class="btn rt-row-btn"
              onClick={() => void props.c.toggleLogs(props.app.name)}
            >
              {logOpen()
                ? tt('guard.btn.hideLog', '收起日志')
                : tt('guard.btn.logs', '日志')}
            </button>
            <button
              type="button"
              class="btn rt-row-btn"
              disabled={props.app.state === 'running'}
              title={
                props.app.state === 'running'
                  ? tt('guard.remove.running', '运行中的进程不能删除，先停止')
                  : undefined
              }
              onClick={() => props.onRemove(props.app.name)}
            >
              {tt('guard.btn.remove', '删除')}
            </button>
          </div>
        </td>
      </tr>
      <Show when={logOpen()}>
        <GuardLog c={props.c} />
      </Show>
    </>
  )
}
