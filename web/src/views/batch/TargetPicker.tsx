// 第二步：选操作 + 勾选目标。
// 目标清单来自插件真实 list 方法（site.list / container.list），按操作的 eligible 过滤；
// 读取失败给「怎么办」与重试，插件不可用给可操作空态，清单为空给下一步出口。
import { For, Match, Show, Switch } from 'solid-js'
import type { ApiError } from '../../api/client'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import { errHint, errText, isPluginUnavailable } from './api'
import { tt } from './copy'
import { opToneClass, targetDetail, targetKey, targetMeta, targetName, targetNote, targetTone } from './display'
import type { BatchOp, BatchScenario, BatchTarget, Phase } from './types'

interface TargetPickerProps {
  scenario: BatchScenario
  op: BatchOp
  phase: Phase
  targets: BatchTarget[]
  selected: ReadonlySet<string>
  error: ApiError | null
  onChooseOp: (op: BatchOp) => void
  onToggle: (key: string) => void
  onAll: (on: boolean) => void
  onPreview: () => void
  onBack: () => void
  onRetry: () => void
}

/** 错误 detail 只进折叠区：对象序列化成字符串，原样保留。 */
function detailText(error: ApiError): string | undefined {
  if (error.detail === undefined || error.detail === null) return undefined
  return typeof error.detail === 'string' ? error.detail : JSON.stringify(error.detail)
}

export default function TargetPicker(props: TargetPickerProps) {
  // 目标为空时的下一步：回到对应资源页创建 / 查看。
  const emptyAction = () =>
    props.scenario.id === 'site'
      ? { text: tt('goSites', '去网站页'), href: '#/sites' }
      : { text: tt('goContainers', '去容器页'), href: '#/sites/appdeploy?section=container' }

  return (
    <section class="batch-panel" aria-labelledby="batch-pick-op">
      <header class="batch-panel-head">
        <div class="batch-panel-heading">
          <h2 class="batch-panel-title" id="batch-pick-op">
            {tt('pickOp', '第二步 · 选择操作与目标')}
          </h2>
          <p class="batch-panel-sub">{props.scenario.desc()}</p>
        </div>
        <button type="button" class="btn btn-ghost" onClick={() => props.onBack()}>
          {tt('back', '上一步')}
        </button>
      </header>

      <div class="batch-op-row" role="group" aria-label={tt('ops.aria', '可执行的批量操作')}>
        {/* aria-pressed 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
        <For each={props.scenario.ops}>
          {(item) => (
            <button
              type="button"
              class={['batch-op', opToneClass(item), { 'is-active': item.id === props.op.id }]}
              data-action={`batch-op-${item.id}`}
              aria-pressed={item.id === props.op.id ? 'true' : 'false'}
              onClick={() => props.onChooseOp(item)}
            >
              {item.label()}
            </button>
          )}
        </For>
      </div>

      <Switch>
        <Match when={props.phase === 'loadingTargets'}>
          <Loading inline label={tt('loadingTargets', '正在读取可处理的目标')} />
        </Match>

        <Match when={props.phase === 'targetsError'}>
          <Show
            when={props.error}
            fallback={<p class="batch-hint is-warn">{tt('targetsFailedShort', '读取目标失败，请重试。')}</p>}
          >
            {(error) => (
              <Show
                when={isPluginUnavailable(error())}
                fallback={
                  <ErrorState
                    title={tt('targetsFailedTitle', '读取目标失败')}
                    message={errText(error())}
                    hint={errHint(error())}
                    code={error().code}
                    detail={detailText(error())}
                    onRetry={() => props.onRetry()}
                  />
                }
              >
                <EmptyState
                  title={tt('plugin.unavailableTitle', '对应插件当前不可用')}
                  description={`${errText(error())} ${errHint(error())}`}
                  actionText={tt('plugin.goManage', '去插件管理')}
                  href="#/store/plugins"
                />
              </Show>
            )}
          </Show>
        </Match>

        <Match when={props.phase === 'targets'}>
          <Show
            when={props.targets.length > 0}
            fallback={
              <EmptyState
                title={tt('noTargetsTitle', '没有可处理的目标')}
                description={tt(
                  'noTargets',
                  '当前没有可处理的目标。可先到对应页面创建，或换一个操作再试。',
                )}
                actionText={emptyAction().text}
                href={emptyAction().href}
              />
            }
          >
            <div class="batch-toolbar">
              <p class="batch-count" aria-live="polite">
                {tt('selectedCount', '已勾选 {n} / {total} 个目标', {
                  n: props.selected.size,
                  total: props.targets.length,
                })}
              </p>
              <div class="batch-toolbar-actions">
                <button type="button" class="btn btn-ghost" onClick={() => props.onAll(true)}>
                  {tt('selectAll', '全选')}
                </button>
                <button type="button" class="btn btn-ghost" onClick={() => props.onAll(false)}>
                  {tt('selectNone', '全不选')}
                </button>
              </div>
            </div>

            <div class="batch-targets" role="group" aria-label={tt('targets.aria', '可处理的目标')}>
              <For each={props.targets}>
                {(target) => {
                  const key = targetKey(target)
                  return (
                    <label class="batch-target">
                      <input
                        type="checkbox"
                        data-action="batch-target"
                        checked={props.selected.has(key)}
                        onChange={() => props.onToggle(key)}
                      />
                      <span class="batch-target-main">
                        <span class="batch-target-name">{targetName(target)}</span>
                        <Show when={targetMeta(target)}>
                          <span class="batch-target-meta">{targetMeta(target)}</span>
                        </Show>
                      </span>
                      <StatusDot
                        tone={targetTone(target)}
                        label={targetNote(target)}
                        detail={targetDetail(target)}
                      />
                    </label>
                  )
                }}
              </For>
            </div>

            <div class="batch-actions">
              <span class="batch-meta">{tt('runHint', '每条独立执行，失败不影响其它条目。')}</span>
              <button
                type="button"
                class="btn btn-primary"
                data-action="batch-preview"
                disabled={props.selected.size === 0}
                onClick={() => props.onPreview()}
              >
                {tt('preview', '下一步 · 预览')}
              </button>
            </div>
            <Show when={props.selected.size === 0}>
              <p class="batch-hint is-warn" role="status">
                {tt('pickOne', '请至少勾选一个目标再继续。')}
              </p>
            </Show>
          </Show>
        </Match>

        <Match when={props.phase === 'idle'}>
          <p class="batch-hint">
            {tt('chooseOpHint', '选好操作后，这里会列出可以处理的目标，请从中勾选。')}
          </p>
        </Match>
      </Switch>
    </section>
  )
}
