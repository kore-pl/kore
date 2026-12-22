// 软件商店的内联线性图标（viewBox 20×20，stroke 继承 currentColor）。
// 迁移自旧 web/store.js 的 ICON_PATHS：零外链、零字体、零 emoji（FRONTEND 红线 8）。
import { For } from 'solid-js'

const ICON_PATHS: Record<string, string[]> = {
  echo: ['M16 9a6 6 0 0 0-10.9-2.1', 'M4 3.5V8h4.5', 'M4 11a6 6 0 0 0 10.9 2.1', 'M16 16.5V12h-4.5'],
  site: [
    'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z',
    'M2 10h16',
    'M10 2c2.7 2 2.7 14 0 16',
    'M10 2c-2.7 2-2.7 14 0 16',
  ],
  file: ['M4 4h5l2 3h5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z'],
  ssl: [
    'M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9',
    'M5 9h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z',
    'M10 12.5v2',
  ],
  integrity: ['M5 2.5h10v15l-2.5-1.6L10 17.5l-2.5-1.6L5 17.5z', 'M8 7h4', 'M8 10.5h4'],
  cron: ['M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z', 'M10 5.5V10l3 1.8'],
  'ssh-guard': [
    'M16.5 6.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    'M11.5 9.5 4.5 16.5v2h2.5v-2h2v-2h2l1.6-1.6',
  ],
  monitor: ['M3.5 3.5v13h13', 'M6.5 12.5l3-3.5 2.5 2.5 4-5'],
  logs: [
    'M4.5 3a1 1 0 0 1 1-1H12l3.5 3.5V17a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z',
    'M12 2v4h3.5',
    'M7.5 9.5h5',
    'M7.5 12.5h5',
    'M7.5 15.5h3',
  ],
  dns: ['M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z', 'M13.8 6.2 11.7 11.7 6.2 13.8 8.3 8.3z'],
  'runtime-php': ['M7 5.5 2.5 10 7 14.5', 'M13 5.5 17.5 10 13 14.5', 'M11.2 4 8.8 16'],
  'runtime-node': ['M10 2.5 16.5 6.2v7.6L10 17.5 3.5 13.8V6.2z'],
  'runtime-python': [
    'M13.5 4.5c0-1.2-1.2-2-3.5-2s-3.5 1-3.5 3 1.5 2.8 3.5 2.8 3.5 1 3.5 3-1.2 3-3.5 3-3.5-.8-3.5-2',
  ],
  'db-mysql': [
    'M3.5 5.5c0-1.4 2.9-2.5 6.5-2.5s6.5 1.1 6.5 2.5-2.9 2.5-6.5 2.5-6.5-1.1-6.5-2.5z',
    'M3.5 5.5v9c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-9',
    'M3.5 10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5',
  ],
  'db-postgres': [
    'M3.5 4.5c0-1.2 2.9-2 6.5-2s6.5.8 6.5 2-2.9 2-6.5 2-6.5-.8-6.5-2z',
    'M3.5 4.5v11c0 1.2 2.9 2 6.5 2s6.5-.8 6.5-2v-11',
    'M3.5 8.5c0 1.2 2.9 2 6.5 2s6.5-.8 6.5-2',
    'M3.5 12.5c0 1.2 2.9 2 6.5 2s6.5-.8 6.5-2',
  ],
  redis: ['M11.5 2.5 5 11h4.2l-1.2 6.5L14.5 9h-4.2z'],
  backup: [
    'M4.5 3.5h9.2l2.8 2.8V16.5a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5z',
    'M7 3.5V8h6V3.5',
    'M6.5 17v-5.5h7V17',
  ],
  firewall: ['M10 2.5 16 4.8V10c0 3.9-2.5 6.4-6 7.5-3.5-1.1-6-3.6-6-7.5V4.8z'],
  waf: ['M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16z', 'M4.7 4.7l10.6 10.6'],
  container: ['M3.5 6.7 10 3l6.5 3.7v6.6L10 17l-6.5-3.7z', 'M3.5 6.7 10 10.4l6.5-3.7', 'M10 10.4V17'],
  'app-deploy': ['M10 12.5V4', 'M6.5 7.5 10 4l3.5 3.5', 'M4 12.5v3a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3'],
}

/** 线性图标：多条 path 共用一套描边参数。 */
export function LineIcon(props: { paths: string[]; class?: string }) {
  return (
    <svg
      class={props.class}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <For each={props.paths}>{(d) => <path d={d} />}</For>
    </svg>
  )
}

/** 插件图标：按 id 固定映射，未知 id 用容器图标兜底（与旧商店一致）。 */
export function PluginIcon(props: { id: string }) {
  return <LineIcon paths={ICON_PATHS[props.id] ?? ICON_PATHS.container} />
}

/** 成功勾（状态双通道里的图形通道，不用 emoji）。 */
export function CheckIcon() {
  return <LineIcon paths={['M4.5 10.5l3.5 3.5 7.5-8']} />
}
