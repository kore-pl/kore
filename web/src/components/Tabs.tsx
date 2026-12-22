// 可访问 Tabs：role=tablist + roving tabindex，←/→/↑/↓ 切换、Home/End 跳首尾，aria-selected 同步。
// 传 children 时同时渲染当前 tab 的 role=tabpanel；不传则只出 tab 条，面板由调用方自行渲染。
import { For, Show, createUniqueId } from 'solid-js'
import type { JSX } from '@solidjs/web'

export interface TabItem {
  id: string
  label: string
  disabled?: boolean
}

export interface TabsProps {
  tabs: TabItem[]
  /** 当前选中 tab 的 id。 */
  active: string
  onChange: (id: string) => void
  /** tablist 的可访问名称，如「设置分区」。 */
  ariaLabel?: string
  idPrefix?: string
  class?: string
  /** 当前 tab 的面板内容（可选）。 */
  children?: JSX.Element
}

export default function Tabs(props: TabsProps) {
  const fallbackPrefix = `kore-tabs-${createUniqueId()}`
  const prefix = () => props.idPrefix ?? fallbackPrefix
  const tabId = (id: string) => `${prefix()}-tab-${id}`
  const panelId = () => `${prefix()}-panel`
  const buttons = new Map<string, HTMLButtonElement>()

  const enabledTabs = () => props.tabs.filter((tab) => !tab.disabled)

  function activate(index: number) {
    const items = enabledTabs()
    if (items.length === 0) return
    const item = items[((index % items.length) + items.length) % items.length]
    buttons.get(item.id)?.focus()
    props.onChange(item.id)
  }

  function move(delta: number) {
    const items = enabledTabs()
    if (items.length === 0) return
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset?.tabId
    const current = items.findIndex((item) => item.id === focusedId)
    const base = current >= 0 ? current : items.findIndex((item) => item.id === props.active)
    activate((base >= 0 ? base : 0) + delta)
  }

  return (
    <div class={['kore-tabs', props.class ?? '']}>
      <div
        class="kore-tablist"
        role="tablist"
        aria-label={props.ariaLabel}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault()
            move(1)
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault()
            move(-1)
          } else if (event.key === 'Home') {
            event.preventDefault()
            activate(0)
          } else if (event.key === 'End') {
            event.preventDefault()
            activate(enabledTabs().length - 1)
          }
        }}
      >
        <For each={props.tabs}>
          {(tab) => (
            <button
              ref={(el) => buttons.set(tab.id, el)}
              type="button"
              id={tabId(tab.id)}
              data-tab-id={tab.id}
              class="kore-tab"
              role="tab"
              aria-selected={props.active === tab.id ? 'true' : 'false'}
              aria-controls={props.children ? panelId() : undefined}
              tabindex={props.active === tab.id && !tab.disabled ? 0 : -1}
              disabled={tab.disabled}
              onClick={() => {
                if (!tab.disabled) props.onChange(tab.id)
              }}
            >
              {tab.label}
            </button>
          )}
        </For>
      </div>
      <Show when={props.children}>
        <div
          class="kore-tab-panel"
          role="tabpanel"
          id={panelId()}
          aria-labelledby={tabId(props.active)}
          tabindex="0"
        >
          {props.children}
        </div>
      </Show>
    </div>
  )
}
