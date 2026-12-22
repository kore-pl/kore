// 待办面板 + 快捷入口：待办回答「有什么要处理」，每条整行可点直达；快捷入口给三个高频动作。
// 空待办不是留白：明确说「一切正常」并给保持建议。
import { For, Show } from 'solid-js'
import { Icon } from './icons'
import type { IconName, TodoItem } from './types'

const TODO_MAX = 3

export interface TodoPanelProps {
  items: TodoItem[]
  loading: boolean
}

export default function TodoPanel(props: TodoPanelProps) {
  const shown = () => props.items.slice(0, TODO_MAX)
  const rest = () => Math.max(0, props.items.length - TODO_MAX)

  return (
    <section class="dash-card dash-todo-card" aria-labelledby="dash-todo-title">
      <header class="dash-card-head">
        <h2 class="dash-card-title" id="dash-todo-title">
          待办事项
        </h2>
        <Show when={!props.loading}>
          <span class="dash-card-meta">{props.items.length > 0 ? `${props.items.length} 项` : '无'}</span>
        </Show>
        <a class="dash-link" href="#/monitor/alert">
          告警中心
          <Icon name="arrow" size={12} />
        </a>
      </header>
      <div class="dash-card-body">
        <Show
          when={shown().length > 0}
          fallback={
            <Show
              when={props.loading}
              fallback={
                <div class="dash-todo-ok">
                  <span class="dash-todo-ok-line">
                    <span class="dash-dot is-ok" aria-hidden="true" />
                    一切正常，没有需要处理的事
                  </span>
                  <p class="dash-caption">
                    磁盘、内存、计划任务、插件与告警都通过检查；建议保持现状，定期回来看一眼。
                  </p>
                </div>
              }
            >
              <p class="dash-caption">正在汇总待办…</p>
            </Show>
          }
        >
          <ul class="dash-todo-list">
            <For each={shown()}>
              {(item) => (
                <li>
                  <a class={['dash-todo', `is-${item.tone}`]} href={item.href} title={`${item.title}：${item.detail}`}>
                    <span class="dash-todo-ico" aria-hidden="true">
                      <Icon name={item.icon} size={17} />
                    </span>
                    <span class="dash-todo-main">
                      <span class="dash-todo-title">{item.title}</span>
                      <span class="dash-todo-detail">{item.detail}</span>
                    </span>
                    <span class="dash-todo-cta">
                      {item.cta}
                      <Icon name="arrow" size={13} />
                    </span>
                  </a>
                </li>
              )}
            </For>
          </ul>
          <Show when={rest() > 0}>
            <p class="dash-caption">还有 {rest()} 项，处理完上面几条后会自动更新；也可以直接去告警中心。</p>
          </Show>
          <Show when={props.loading}>
            <p class="dash-caption">正在更新待办…</p>
          </Show>
        </Show>
      </div>
    </section>
  )
}

interface QuickAction {
  label: string
  hint: string
  href: string
  icon: IconName
  primary?: boolean
}

// 三个高频动作（与旧概览 OV_ACTIONS 对齐：新建网站 / 查日志 / 打开终端）。
const ACTIONS: QuickAction[] = [
  { label: '新建网站', hint: '建站点、绑域名、部署应用', href: '#/sites', icon: 'globe', primary: true },
  { label: '查日志', hint: '按来源看实时日志', href: '#/monitor/logs', icon: 'file' },
  { label: '打开终端', hint: '直接进本机命令行', href: '#/terminal', icon: 'terminal' },
]

export function QuickActions() {
  return (
    <nav class="dash-actions" aria-label="快捷入口">
      <For each={ACTIONS}>
        {(action) => (
          <a class={['dash-action', { 'is-primary': action.primary === true }]} href={action.href} title={`${action.label}：${action.hint}`}>
            <span class="dash-action-ico" aria-hidden="true">
              <Icon name={action.icon} size={17} />
            </span>
            <span class="dash-action-text">
              <span class="dash-action-label">{action.label}</span>
              <span class="dash-action-hint">{action.hint}</span>
            </span>
            <Icon name="arrow" size={13} class="dash-action-go" />
          </a>
        )}
      </For>
    </nav>
  )
}
