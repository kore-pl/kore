// 运行日志：选应用 / 行数 → app-deploy.logs；等宽展示 stdout+stderr，手动刷新，不轮询。
import { For, Show } from 'solid-js'
import { tt } from './api'
import type { LogsSection } from './useLogs'
import { TAIL_OPTIONS } from './useLogs'

export default function LogsPanel(props: { logs: LogsSection; names: string[] }) {
  const state = () => props.logs.state
  const current = () => (props.names.includes(state().name) ? state().name : (props.names[0] ?? ''))
  return (
    <section class="panel adp-panel" aria-label={tt('logs.title', '运行日志')}>
      <div class="panel-head">
        <span class="panel-title">{tt('logs.title', '运行日志')}</span>
        <span class="panel-meta">{state().meta || tt('logs.sub', '容器最近的输出（stdout + stderr）')}</span>
      </div>
      <div class="adp-logs-bar">
        <label class="field adp-field">
          <span class="field-label">{tt('logs.app', '应用')}</span>
          <select
            class="field-input"
            aria-label={tt('logs.appAria', '选择要查看日志的应用')}
            disabled={!props.names.length}
            value={current()}
            onChange={(event) => props.logs.select(event.currentTarget.value)}
          >
            <Show when={!props.names.length}>
              <option value="">{tt('logs.noApps', '（暂无应用）')}</option>
            </Show>
            <For each={props.names}>{(name) => <option value={name}>{name}</option>}</For>
          </select>
        </label>
        <label class="field adp-field adp-logs-tail">
          <span class="field-label">{tt('logs.tail', '行数')}</span>
          <select
            class="field-input"
            aria-label={tt('logs.tailAria', '日志行数')}
            value={String(state().tail)}
            onChange={(event) => props.logs.setTail(parseInt(event.currentTarget.value, 10) || 200)}
          >
            <For each={TAIL_OPTIONS}>{(n) => <option value={String(n)}>{tt('logs.lines', '{n} 行', { n })}</option>}</For>
          </select>
        </label>
        <div class="adp-actions">
          <button
            type="button"
            class="btn btn-primary"
            disabled={state().busy || !current()}
            onClick={() => void props.logs.reload(current())}
          >
            {state().busy ? tt('common.loading', '读取中…') : tt('logs.refresh', '刷新日志')}
          </button>
        </div>
      </div>
      <Show when={state().error}>
        <div class="adp-banner">
          <div class="adp-notice is-fail" role="alert">
            <span class="adp-notice-text">{state().error}</span>
          </div>
        </div>
      </Show>
      <pre class="adp-logs" aria-live="polite">
        {state().lines.length
          ? state().lines.join('\n')
          : current()
            ? tt('logs.empty', '（还没有日志；部署后容器启动输出会出现在这里）')
            : tt('logs.noAppsHint', '（先部署一个应用）')}
      </pre>
      <Show when={state().truncated}>
        <p class="adp-hint">
          {tt('logs.truncated', '日志过长，只显示最近的一段（可把行数调小或到容器插件看完整日志）。')}
        </p>
      </Show>
    </section>
  )
}
