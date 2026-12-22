// 账户中心的内联 SVG 图标（20×20，currentColor，stroke 1.5，不引图标库）。
import { Switch, Match } from 'solid-js'

export type UcIconName =
  | 'key'
  | 'shield'
  | 'token'
  | 'network'
  | 'devices'
  | 'login'
  | 'refresh'
  | 'logout'
  | 'audit'
  | 'clock'
  | 'plus'
  | 'copy'
  | 'trash'
  | 'chevron'

export default function UcIcon(props: { name: UcIconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={props.size ?? 18}
      height={props.size ?? 18}
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <Switch>
        <Match when={props.name === 'key'}>
          <circle cx="7" cy="12" r="3.5" />
          <path d="M10 9.5 16 3.5M13 6.5l2 2M15 4.5l2 2" />
        </Match>
        <Match when={props.name === 'shield'}>
          <path d="M10 2.5 16 5v5c0 3.6-2.5 6.4-6 7.5-3.5-1.1-6-3.9-6-7.5V5z" />
          <path d="m7.5 10 1.8 1.8 3.4-3.6" />
        </Match>
        <Match when={props.name === 'token'}>
          <rect x="3" y="6" width="14" height="8" rx="2" />
          <path d="M6.5 10h7M6.5 12.5h4" />
        </Match>
        <Match when={props.name === 'network'}>
          <circle cx="10" cy="10" r="7" />
          <path d="M3 10h14M10 3c2 2 3 4.4 3 7s-1 5-3 7c-2-2-3-4.4-3-7s1-5 3-7z" />
        </Match>
        <Match when={props.name === 'devices'}>
          <rect x="2.5" y="4" width="11" height="8" rx="1.5" />
          <path d="M6 15h4M8 12v3M15 7h2.5v9H11" />
        </Match>
        <Match when={props.name === 'login'}>
          <path d="M12 3h3.5A1.5 1.5 0 0 1 17 4.5v11a1.5 1.5 0 0 1-1.5 1.5H12" />
          <path d="M3 10h9M9 7l3 3-3 3" />
        </Match>
        <Match when={props.name === 'refresh'}>
          <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6" />
          <path d="M16.5 3v3.5H13" />
        </Match>
        <Match when={props.name === 'logout'}>
          <path d="M8 3H4.5A1.5 1.5 0 0 0 3 4.5v11A1.5 1.5 0 0 0 4.5 17H8" />
          <path d="M12 6.5 15.5 10 12 13.5M15.5 10H7" />
        </Match>
        <Match when={props.name === 'audit'}>
          <path d="M5 2.5h7l3 3V17.5H5z" />
          <path d="M12 2.5v3h3M7.5 9h5M7.5 12h5M7.5 15h3" />
        </Match>
        <Match when={props.name === 'clock'}>
          <circle cx="10" cy="10" r="7" />
          <path d="M10 6v4.3l2.8 1.7" />
        </Match>
        <Match when={props.name === 'plus'}>
          <path d="M10 4v12M4 10h12" />
        </Match>
        <Match when={props.name === 'copy'}>
          <rect x="7" y="7" width="9" height="10" rx="1.5" />
          <path d="M13 7V4.5A1.5 1.5 0 0 0 11.5 3h-7A1.5 1.5 0 0 0 3 4.5v8A1.5 1.5 0 0 0 4.5 14H7" />
        </Match>
        <Match when={props.name === 'trash'}>
          <path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5 6.5 17h7l1-11.5M8.5 8.5v5M11.5 8.5v5" />
        </Match>
        <Match when={props.name === 'chevron'}>
          <path d="m6 8 4 4 4-4" />
        </Match>
      </Switch>
    </svg>
  )
}
