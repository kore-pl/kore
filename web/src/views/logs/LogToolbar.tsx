// 日志工具栏：行数、搜索（防抖 + 回车立即）、级别筛选、跟随开关与下载 / 切割 / 刷新。
import { For, Show } from 'solid-js'
import { fmtSize, tt } from './api'
import type { LevelFilter } from './useLogs'
import type { LogsController } from './useLogs'

const LINE_OPTIONS = [100, 200, 500]
const LEVELS: { key: LevelFilter; label: string }[] = [
  { key: '', label: 'ALL' },
  { key: 'error', label: 'ERROR' },
  { key: 'warn', label: 'WARN' },
  { key: 'info', label: 'INFO' },
]

export default function LogToolbar(props: { c: LogsController }) {
  const c = props.c
  return (
    <div class="logs-toolbar">
      <label class="logs-field">
        <span class="logs-field-label">{tt('toolbar.lines', '行数')}</span>
        <select
          class="logs-input"
          value={String(c.lines())}
          onChange={(event) => c.setLines(Number(event.currentTarget.value) || 200)}
        >
          <For each={LINE_OPTIONS}>
            {(n) => <option value={String(n)}>{n} 行</option>}
          </For>
        </select>
      </label>

      <label class="logs-field logs-field-grow">
        <span class="logs-field-label">{tt('toolbar.search', '搜索')}</span>
        <input
          class="logs-input"
          type="search"
          autocomplete="off"
          placeholder={tt('toolbar.searchPlaceholder', '搜索关键字（输入即搜，字面匹配）')}
          aria-label={tt('toolbar.searchAria', '搜索关键字')}
          value={c.searchInput()}
          onInput={(event) => c.onSearchInput(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            c.submitSearch()
          }}
        />
      </label>

      <div class="logs-chips" role="group" aria-label={tt('toolbar.levelAria', '级别筛选')}>
        <For each={LEVELS}>
          {(def) => {
            const active = () => c.levelFilter() === def.key
            return (
              <button
                type="button"
                class={[
                  'logs-chip',
                  def.key ? `chip-${def.key}` : '',
                  active() ? 'is-active' : '',
                ]}
                aria-pressed={active() ? 'true' : 'false'}
                onClick={() => c.setLevelFilter(def.key)}
              >
                {def.label}
              </button>
            )
          }}
        </For>
      </div>

      <button
        type="button"
        class="logs-switch"
        role="switch"
        aria-checked={c.follow() ? 'true' : 'false'}
        aria-label={tt('toolbar.followAria', '跟随最新日志')}
        onClick={() => c.toggleFollow()}
      >
        <span class={['dot', c.follow() ? 'ok' : '']} aria-hidden="true" />
        <span>{tt('toolbar.follow', '跟随')}</span>
      </button>

      <div class="logs-toolbar-actions">
        <button
          type="button"
          class="btn btn-ghost"
          aria-label={tt('toolbar.downloadAria', '导出日志并下载')}
          disabled={c.busy() || !c.selected()}
          onClick={() => void c.download()}
        >
          {tt('toolbar.download', '下载')}
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          title={tt('toolbar.rotateTitle', '把当前日志文件重命名为时间戳文件并保留最近 5 份（需确认）')}
          aria-label={tt('toolbar.rotateAria', '切割当前日志文件')}
          disabled={!c.selected()}
          onClick={() => c.setRotateOpen(true)}
        >
          {tt('toolbar.rotate', '切割')}
        </button>
        <button type="button" class="btn btn-ghost" onClick={() => c.refresh()}>
          {tt('toolbar.refresh', '刷新')}
        </button>
      </div>

      <Show when={c.stats()}>
        {(stats) => (
          <div class="logs-stats logs-stats-inline" aria-label={tt('toolbar.statsAria', '文件统计')}>
            <span class="logs-stat-inline">
              <span class="logs-stat-label">{tt('toolbar.size', '总大小')}</span>
              <span class="logs-stat-value">
                {fmtSize(stats().size_bytes)}
              </span>
            </span>
            <span class="logs-stat-inline">
              <span class="logs-stat-label">{tt('toolbar.linesStat', '行数')}</span>
              <span class="logs-stat-value">
                {stats().lines === null
                  ? tt('toolbar.tooBig', '文件过大，未统计')
                  : stats().lines?.toLocaleString('zh-CN')}
              </span>
            </span>
            <span class="logs-stat-inline">
              <span class="logs-stat-label">{tt('toolbar.modified', '修改时间')}</span>
              <span class="logs-stat-value">{stats().modified_at || '—'}</span>
            </span>
            <Show when={stats().readable === false}>
              <span class="chip chip-fail">
                <span class="dot fail" aria-hidden="true" />
                {tt('toolbar.unreadable', '不可读')}
              </span>
            </Show>
            <Show when={stats().note}>
              <span class="logs-stat-note">{stats().note}</span>
            </Show>
          </div>
        )}
      </Show>
    </div>
  )
}
