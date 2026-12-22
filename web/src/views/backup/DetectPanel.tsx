// 备份源只读探测结果（backup.sources.detect）：chip 列出探测到的目录，
// 可一键填入路径、把白名单外目录加入允许根路径，或重新检测。
// 契约见 ../kore-plugin-backup/internal/backupop/detect.go（DetectedSource / SourcesDetectResult）。
// 纪律：只在打开页面 / 点「重新检测」时各调一次，不轮询、不建常驻定时器（G-19）。
import { For, Show } from 'solid-js'
import type { DetectState } from './data'

/** 探测类别 → 中文标签（插件同时回传 label，这里只作缺省兜底）。 */
const KIND_LABELS: Record<string, string> = {
  site: '网站目录',
  config: '配置目录',
  app: '应用目录',
  data: '数据目录',
}

/** RFC3339 → 本地时分秒；非法值给空串。 */
function detectClock(iso?: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('zh-CN', { hour12: false })
}

export interface DetectPanelProps {
  detect: DetectState
  /** 当前已填的路径（判断 chip 是否已填入）。 */
  paths: string[]
  onTogglePath: (path: string) => void
  onAddAllowRoot: (path: string) => void
  onRefresh: () => void
  onOpenConfig: () => void
  /** 紧凑模式：只给一行元信息（定时备份表单用）。 */
  compact?: boolean
}

/** 来源探测区：完整模式出 chip，紧凑模式只出一行状态。 */
export default function DetectPanel(props: DetectPanelProps) {
  const data = () => props.detect.data
  const suggested = () => data()?.suggested_paths ?? []
  const clock = () => detectClock(data()?.detected_at)

  const compactText = () => {
    const state = props.detect.state
    if (state === 'loading') return '正在只读探测本机可备份的目录…'
    if (state === 'fail') return '自动探测没成功，请在下面手填路径，或到上面点「重新检测」。'
    if (state === 'ok' && suggested().length) {
      return `已按检测结果填好${clock() ? `（只读探测 ${clock()}）` : ''}；改过之后不会再被覆盖。`
    }
    if (state === 'ok') return '没检测到可备份目录，请在下面手填，或到上面点「重新检测」。'
    return ''
  }

  return (
    <Show
      when={props.compact}
      fallback={
        <FullDetect
          detect={props.detect}
          paths={props.paths}
          onTogglePath={props.onTogglePath}
          onAddAllowRoot={props.onAddAllowRoot}
          onRefresh={props.onRefresh}
          onOpenConfig={props.onOpenConfig}
        />
      }
    >
      <p class={['bkv-detect-meta', { 'is-fail': props.detect.state === 'fail' }]}>{compactText()}</p>
    </Show>
  )
}

/** 完整探测面板：状态说明 + 重新检测 + 目录 chip。 */
function FullDetect(props: DetectPanelProps) {
  const data = () => props.detect.data
  const sources = () => data()?.sources ?? []
  const suggested = () => data()?.suggested_paths ?? []
  const clock = () => detectClock(data()?.detected_at)
  const inUse = (path: string) => props.paths.indexOf(path) >= 0

  return (
    <div class={['bkv-detect', `is-${props.detect.state}`]}>
      <Show when={props.detect.state === 'loading'}>
        <p class="bkv-detect-meta">正在只读探测本机可备份的目录…</p>
      </Show>

      <Show when={props.detect.state === 'fail'}>
        <p class="bkv-detect-hint is-fail">
          自动探测没成功（{(props.detect.error as Error | undefined)?.message || '接口不可用'}）。
          怎么办：直接在下面手填绝对路径也能创建备份，或点「重新检测」再试一次。
        </p>
        <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => props.onRefresh()}>
          重新检测
        </button>
      </Show>

      <Show when={props.detect.state === 'ok'}>
        <div class="bkv-detect-head">
          <span class="bkv-detect-meta">
            {suggested().length
              ? `检测到 ${suggested().length} 个可直接备份的目录`
              : '本机没检测到可直接备份的目录'}
            {clock() ? ` · 只读探测 ${clock()}` : ''}
          </span>
          <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => props.onRefresh()}>
            重新检测
          </button>
        </div>

        <Show when={sources().length > 0}>
          <div class="bkv-chip-row" role="group" aria-label="检测到的备份源目录">
            <For each={sources()}>
              {(source) => (
                <span class={['bkv-detect-chip', `is-${source.kind}`]}>
                  <span class="bkv-chip-kind">{KIND_LABELS[source.kind] ?? source.label ?? '目录'}</span>
                  <span class="bkv-chip-path">{source.path}</span>
                  <Show when={source.kind === 'data'}>
                    <span class="bkv-chip-note" title={source.hint ?? '数据目录建议用「数据库备份」预设做一致性导出'}>
                      用数据库备份预设
                    </span>
                  </Show>
                  <Show when={source.kind !== 'data' && !source.in_roots}>
                    <button
                      type="button"
                      class="bkv-chip-btn"
                      title="该目录不在允许的根路径内，先加入才能备份"
                      onClick={() => props.onAddAllowRoot(source.path)}
                    >
                      加入允许根路径
                    </button>
                  </Show>
                  <Show when={source.kind !== 'data' && source.in_roots}>
                    <button
                      type="button"
                      class={['bkv-chip-btn', { 'is-on': inUse(source.path) }]}
                      aria-pressed={inUse(source.path) ? 'true' : 'false'}
                      onClick={() => props.onTogglePath(source.path)}
                    >
                      {inUse(source.path) ? '已填入' : '填入'}
                    </button>
                  </Show>
                </span>
              )}
            </For>
          </div>
        </Show>

        <Show when={!suggested().length && data()?.hint}>
          <p class="bkv-detect-hint is-fail">{data()?.hint}</p>
          <button type="button" class="btn btn-ghost bkv-small-btn" onClick={() => props.onOpenConfig()}>
            去备份设置加允许根路径
          </button>
        </Show>
        <Show when={suggested().length > 0 && data()?.note}>
          <p class="bkv-detect-hint">{data()?.note}</p>
        </Show>
      </Show>
    </div>
  )
}
