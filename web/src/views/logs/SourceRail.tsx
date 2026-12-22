// 日志来源栏：来源清单（文件 / journal）、可读性、大小与修改时间；选中态可键盘操作。
// 来源为空时不是死胡同：直接给「打开设置添加来源」按钮。
import { For, Show } from 'solid-js'
import { fmtSize, fmtTime, sourceFileText, tt } from './api'
import type { SourceStatus } from './api'

export interface SourceRailProps {
  sources: SourceStatus[]
  selected: string
  onSelect: (name: string) => void
  onConfigure: () => void
}

export default function SourceRail(props: SourceRailProps) {
  return (
    <section class="panel logs-src-panel" aria-label={tt('sources.title', '日志来源')}>
      <div class="panel-head">
        <span class="panel-title">{tt('sources.title', '日志来源')}</span>
        <span class="panel-meta">
          {props.sources.length ? `${props.sources.length} 个来源` : ''}
        </span>
      </div>

      <Show
        when={props.sources.length > 0}
        fallback={
          <div class="logs-src-empty">
            <p class="logs-src-empty-title">{tt('sources.emptyTitle', '未配置日志来源')}</p>
            <p class="logs-src-empty-text">
              {tt(
                'sources.emptyText',
                '添加一个日志文件或 systemd journal 来源后即可查看、搜索与跟随；保存后立即生效，无需重启。',
              )}
            </p>
            <button type="button" class="btn btn-primary" onClick={() => props.onConfigure()}>
              {tt('sources.emptyAction', '添加来源')}
            </button>
          </div>
        }
      >
        <div class="logs-src-list">
          <For each={props.sources}>
            {(src) => {
              const active = () => src.name === props.selected
              return (
                <button
                  type="button"
                  class={['logs-src', active() ? 'is-active' : '']}
                  aria-pressed={active() ? 'true' : 'false'}
                  onClick={() => props.onSelect(src.name)}
                >
                  <span class="logs-src-head">
                    <span class="logs-src-name">{src.name}</span>
                    <span class="logs-src-tags">
                      <Show when={src.type === 'journal'}>
                        <span class="tag-muted" title={tt('sources.journalTitle', 'systemd journal 来源')}>
                          journal
                        </span>
                      </Show>
                      <span class={['chip', src.readable ? 'chip-ok' : 'chip-fail']}>
                        <span class={['dot', src.readable ? 'ok' : 'fail']} aria-hidden="true" />
                        {src.readable ? tt('sources.readable', '可读') : tt('sources.unreadable', '不可读')}
                      </span>
                    </span>
                  </span>
                  <span class="logs-src-file mono">{sourceFileText(src)}</span>
                  <span class="logs-src-meta">
                    {fmtSize(src.size_bytes)} · {fmtTime(src.modified_at)}
                  </span>
                  <Show when={src.note}>
                    <span class="logs-src-note">{src.note}</span>
                  </Show>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
    </section>
  )
}
