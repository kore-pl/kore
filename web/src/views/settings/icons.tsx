// 设置视图的内联图标：20×20、currentColor、stroke 1.5，不引图标库、不发额外请求。
import type { JSX } from '@solidjs/web'

function Icon(props: { paths: string[]; children?: JSX.Element }): JSX.Element {
  return (
    <svg
      viewBox="0 0 20 20"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.paths.map((d) => (
        <path d={d} />
      ))}
      {props.children}
    </svg>
  )
}

export function AccountIcon() {
  return <Icon paths={['M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7', 'M3.5 17c.6-3.2 3.2-5 6.5-5s5.9 1.8 6.5 5']} />
}

export function AppearanceIcon() {
  return (
    <Icon
      paths={[
        'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14',
        'M10 3a7 7 0 0 1 0 14',
      ]}
    />
  )
}

export function SystemIcon() {
  return (
    <Icon
      paths={[
        'M6 6h8v8H6z',
        'M10 2v2',
        'M10 16v2',
        'M2 10h2',
        'M16 10h2',
        'M4.5 4.5 6 6',
        'M14 14l1.5 1.5',
        'M15.5 4.5 14 6',
        'M6 14l-1.5 1.5',
      ]}
    />
  )
}

export function UpgradeIcon() {
  return <Icon paths={['M10 16V4', 'M5 9l5-5 5 5', 'M3 17h14']} />
}

export function AuditIcon() {
  return (
    <Icon
      paths={[
        'M5 3h7l3 3v11H5z',
        'M12 3v3h3',
        'M7.5 9.5h5',
        'M7.5 12.5h5',
        'M7.5 15.5h3',
      ]}
    />
  )
}

export function EntriesIcon() {
  return <Icon paths={['M8 12l4-4', 'M6.5 8.5 4.8 10.2a3.2 3.2 0 0 0 4.5 4.5l1.7-1.7', 'M13.5 11.5l1.7-1.7a3.2 3.2 0 0 0-4.5-4.5l-1.7 1.7']} />
}

export function AboutIcon() {
  return <Icon paths={['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M10 9v5', 'M10 6.4v.2']} />
}

export function ChevronIcon() {
  return <Icon paths={['M8 5l5 5-5 5']} />
}
