// 文件管理视图的内联 SVG 图标（20×20 视框、currentColor、stroke 1.5）。
// 不引图标库（conventions §9 禁止新增依赖），统一由本文件提供。
import type { JSX } from '@solidjs/web'

interface IconProps {
  class?: string
}

function svg(props: IconProps, children: JSX.Element): JSX.Element {
  return (
    <svg
      class={props.class ?? 'files-icon'}
      viewBox="0 0 20 20"
      width="20"
      height="20"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {children}
    </svg>
  )
}

export function FolderIcon(props: IconProps): JSX.Element {
  return svg(props, <path d="M2.75 5.5A1.75 1.75 0 0 1 4.5 3.75h3l1.75 2h6.25a1.75 1.75 0 0 1 1.75 1.75v7A1.75 1.75 0 0 1 15.5 16.25h-11A1.75 1.75 0 0 1 2.75 14.5z" />)
}

export function FileIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M5.75 2.75h5.5l3 3v11.5h-8.5z" />
      <path d="M11.25 2.75v3h3" />
    </>,
  )
}

export function LinkIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M8.5 11.5 11.5 8.5" />
      <path d="M7.25 13.25 5.9 14.6a2.75 2.75 0 0 1-3.9-3.9l2.7-2.7a2.75 2.75 0 0 1 3.9 0" />
      <path d="m12.75 6.75 1.35-1.35a2.75 2.75 0 0 1 3.9 3.9l-2.7 2.7a2.75 2.75 0 0 1-3.9 0" />
    </>,
  )
}

export function UploadIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M10 13.5V3.5" />
      <path d="m5.75 7.75 4.25-4.25 4.25 4.25" />
      <path d="M3.5 13.5v1.75a1.25 1.25 0 0 0 1.25 1.25h10.5a1.25 1.25 0 0 0 1.25-1.25V13.5" />
    </>,
  )
}

export function PlusIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M10 4.25v11.5" />
      <path d="M4.25 10h11.5" />
    </>,
  )
}

export function RefreshIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M16.25 10a6.25 6.25 0 1 1-1.83-4.42" />
      <path d="M16.25 3.5v4.25H12" />
    </>,
  )
}

export function SearchIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <circle cx="8.75" cy="8.75" r="5.5" />
      <path d="m13 13 3.75 3.75" />
    </>,
  )
}

export function TrashIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M3.5 5.5h13" />
      <path d="M7.5 5.5V3.75h5V5.5" />
      <path d="M5 5.5 5.75 16a1.25 1.25 0 0 0 1.25 1.25h6a1.25 1.25 0 0 0 1.25-1.25L15 5.5" />
      <path d="M8.25 8.75v5M11.75 8.75v5" />
    </>,
  )
}

export function DownloadIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M10 3.5v9.25" />
      <path d="m5.75 8.75 4.25 4.25 4.25-4.25" />
      <path d="M3.5 14.25v1a1.25 1.25 0 0 0 1.25 1.25h10.5a1.25 1.25 0 0 0 1.25-1.25v-1" />
    </>,
  )
}

export function MoreIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <circle cx="4.5" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="10" r="1" fill="currentColor" stroke="none" />
    </>,
  )
}

export function ChevronRightIcon(props: IconProps): JSX.Element {
  return svg(props, <path d="m7.5 4.5 5.5 5.5-5.5 5.5" />)
}

export function EditIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <path d="M12.5 3.75 16.25 7.5" />
      <path d="M4 16 4.75 12l8-8a1.77 1.77 0 0 1 2.5 2.5l-8 8z" />
      <path d="M4 16h4" />
    </>,
  )
}

export function LockIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <rect x="4.25" y="8.75" width="11.5" height="8" rx="1.5" />
      <path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25" />
    </>,
  )
}

export function InfoIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v4.5" />
      <circle cx="10" cy="6.25" r=".9" fill="currentColor" stroke="none" />
    </>,
  )
}

export function ArchiveIcon(props: IconProps): JSX.Element {
  return svg(
    props,
    <>
      <rect x="3" y="3.5" width="14" height="4" rx="1" />
      <path d="M4.25 7.5v8a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-8" />
      <path d="M8.25 11h3.5" />
    </>,
  )
}
