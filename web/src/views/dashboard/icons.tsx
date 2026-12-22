// 内联 SVG 图标：20×20 描边语言（currentColor，stroke 1.6），不引图标库、不发请求。
// 路径语言与旧概览 web/app.js 的 OV_CHECK_ICON / OV_TODO_ICON 一致，只是迁成组件。
import { For } from 'solid-js'
import type { IconName } from './types'

const PATHS: Record<IconName, string[]> = {
  cpu: ['M6 6h8v8H6z', 'M8 3v3', 'M12 3v3', 'M8 17v-3', 'M12 17v-3', 'M3 8h3', 'M3 12h3', 'M17 8h-3', 'M17 12h-3'],
  memory: ['M3 7h14v6H3z', 'M6 10h2', 'M10 10h2', 'M14 10h1', 'M6 13v3', 'M14 13v3'],
  disk: ['M3 5h14v10H3z', 'M6 8h8', 'M6 12h.01', 'M10 12h.01'],
  load: ['M3 12h3l2-5 3 9 2-5h4'],
  shield: ['M10 3l6 2v5c0 3.6-2.4 6.2-6 7-3.6-.8-6-3.4-6-7V5z', 'M7.5 10l2 2 3.5-4'],
  clock: ['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M10 6v4l3 2'],
  bell: ['M10 3a4 4 0 0 0-4 4v3l-2 3h12l-2-3V7a4 4 0 0 0-4-4', 'M8.5 16a1.5 1.5 0 0 0 3 0'],
  plug: ['M7 3v4', 'M13 3v4', 'M5 7h10v3a5 5 0 0 1-5 5 5 5 0 0 1-5-5z', 'M10 15v3'],
  package: ['M10 2.5 3 6v8l7 3.5 7-3.5V6z', 'M3 6l7 3.5L17 6', 'M10 9.5V17'],
  terminal: ['M3 4h14v12H3z', 'M6 8.5l2.5 1.75L6 12', 'M11 12h3'],
  file: ['M5 3h7l4 4v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z', 'M12 3v4h4', 'M7 11h7', 'M7 14h5'],
  globe: ['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M3 10h14', 'M10 3c2 2.2 3 4.5 3 7s-1 4.8-3 7c-2-2.2-3-4.5-3-7s1-4.8 3-7'],
  refresh: ['M16 10a6 6 0 1 1-1.8-4.3', 'M16 3v4h-4'],
  arrow: ['M5 10h9', 'M10 6l4 4-4 4'],
  check: ['M5 10.5l3.5 3.5L15 7'],
  warn: ['M10 4l7 12H3z', 'M10 8v4', 'M10 14h.01'],
  fail: ['M6.5 6.5l7 7', 'M13.5 6.5l-7 7'],
  minus: ['M5 10h10'],
  chevron: ['M7.5 4 13 10l-5.5 6'],
  info: ['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M10 9v5', 'M10 6.4h.01'],
  down: ['M10 4v11', 'M6 11l4 4 4-4'],
  up: ['M10 16V5', 'M6 9l4-4 4 4'],
}

export interface IconProps {
  name: IconName
  size?: number
  class?: string
}

/** 语义图标：aria-hidden，含义由相邻文字或 aria-label 承担。 */
export function Icon(props: IconProps) {
  return (
    <svg
      class={['dash-icon', props.class ?? '']}
      viewBox="0 0 20 20"
      width={props.size ?? 20}
      height={props.size ?? 20}
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <For each={PATHS[props.name]}>{(d) => <path d={d} />}</For>
    </svg>
  )
}
