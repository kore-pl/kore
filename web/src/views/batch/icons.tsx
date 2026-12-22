// 本视图的内联 SVG 图标（不引图标库，20×20 网格，currentColor）。
import { For } from 'solid-js'
import type { ScenarioId } from './types'

const SCENARIO_PATHS: Record<ScenarioId, string[]> = {
  // 站点：地球 + 经线（与主壳 sites 导航图标同形，按 24 网格重绘）。
  site: [
    'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16',
    'M4 12h16',
    'M12 4c2.3 2.5 3.4 5.1 3.4 8s-1.1 5.5-3.4 8c-2.3-2.5-3.4-5.1-3.4-8S9.7 6.5 12 4',
  ],
  // 容器：立方体。
  container: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M12 12l8-4.5M12 12v9M12 12L4 7.5'],
}

export function ScenarioIcon(props: { id: ScenarioId }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <For each={SCENARIO_PATHS[props.id]}>{(d) => <path d={d} />}</For>
    </svg>
  )
}

/** 步骤完成标记。 */
export function CheckIcon() {
  return (
    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.5 6.2 5 8.7l4.5-5" />
    </svg>
  )
}
