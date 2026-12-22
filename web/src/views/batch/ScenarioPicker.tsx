// 第一步：选择批量场景（站点启停 / 容器重启）。
// 场景卡片是真正的 <button>（键盘 Enter/Space 原生可用）；插件缺失 / 未启用时
// 不进入下一步，而是在下方给可操作空态（去商店安装 / 去插件管理启用）。
import { For, Show } from 'solid-js'
import { EmptyState } from '../../components'
import { tt } from './copy'
import { ScenarioIcon } from './icons'
import type { BatchScenario, BlockedScenario, PluginAvailability } from './types'

interface ScenarioPickerProps {
  scenarios: BatchScenario[]
  availabilityOf: (id: BatchScenario['id']) => PluginAvailability
  blocked: BlockedScenario | null
  onPick: (scenario: BatchScenario) => void
}

/** 插件可用性小标签：只在需要用户处理时显示（ready / unknown 不制造噪音）。 */
function availabilityChip(state: PluginAvailability): { cls: string; text: string } | null {
  if (state === 'missing') return { cls: 'chip chip-warn', text: tt('plugin.missing', '插件未安装') }
  if (state === 'disabled') return { cls: 'chip chip-warn', text: tt('plugin.disabled', '插件未启用') }
  return null
}

/** 被插件可用性挡住时的空态文案与出口。 */
function blockedCopy(blocked: BlockedScenario): {
  title: string
  description: string
  actionText: string
  href: string
} {
  const name = blocked.scenario.id === 'site' ? tt('plugin.site', '站点插件') : tt('plugin.container', '容器插件')
  if (blocked.state === 'missing') {
    return {
      title: tt('plugin.missingTitle', '{name}尚未安装', { name }),
      description: tt('plugin.missingHint', '到软件商店安装并启用后，回本页即可批量处理。'),
      actionText: tt('plugin.goStore', '去软件商店'),
      href: '#/store',
    }
  }
  return {
    title: tt('plugin.disabledTitle', '{name}已安装但未启用', { name }),
    description: tt('plugin.disabledHint', '到「软件商店 → 插件管理」启用插件后，回本页刷新即可。'),
    actionText: tt('plugin.goManage', '去插件管理'),
    href: '#/store/plugins',
  }
}

export default function ScenarioPicker(props: ScenarioPickerProps) {
  return (
    <section class="batch-panel" aria-labelledby="batch-pick-scene">
      <header class="batch-panel-head">
        <div class="batch-panel-heading">
          <h2 class="batch-panel-title" id="batch-pick-scene">
            {tt('pickScene', '第一步 · 选择要批量处理的对象')}
          </h2>
          <p class="batch-panel-sub">
            {tt('pickSceneHint', '选择一类资源后，再决定对它执行什么操作。')}
          </p>
        </div>
      </header>

      <div class="batch-scenarios">
        <For each={props.scenarios}>
          {(scenario) => {
            const chip = () => availabilityChip(props.availabilityOf(scenario.id))
            return (
              <button
                type="button"
                class="batch-scenario"
                data-action={`batch-scenario-${scenario.id}`}
                onClick={() => props.onPick(scenario)}
              >
                <span class="batch-scenario-icon">
                  <ScenarioIcon id={scenario.id} />
                </span>
                <span class="batch-scenario-copy">
                  <span class="batch-scenario-title">{scenario.title()}</span>
                  <span class="batch-scenario-desc">{scenario.desc()}</span>
                  <Show when={chip()}>
                    {(item) => <span class={item().cls}>{item().text}</span>}
                  </Show>
                </span>
              </button>
            )
          }}
        </For>
      </div>

      <Show when={props.blocked}>
        {(blocked) => {
          const copy = () => blockedCopy(blocked())
          return (
            <EmptyState
              title={copy().title}
              description={copy().description}
              actionText={copy().actionText}
              href={copy().href}
            />
          )
        }}
      </Show>
    </section>
  )
}
