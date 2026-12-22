// WAF 视图的局部展示原语：面板、状态标签、指标、提示条、内联消息、表格与执行步骤。
// 只做排版收敛，不含业务逻辑；状态一律「图形 + 文本」双通道（DESIGN-SYSTEM C7）。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import ErrorState from '../../components/ErrorState'
import StatusDot from '../../components/StatusDot'
import type { StatusTone } from '../../components/StatusDot'
import type { ApiError } from '../../api/client'

/** 面板：标题 + 可选说明 + 右上角操作 + 内容。 */
export function Section(props: {
  title: string
  description?: string
  aside?: JSX.Element
  children: JSX.Element
  class?: string
}) {
  return (
    <section class={['panel', 'waf-panel', props.class ?? '']}>
      <header class="panel-head waf-panel-head">
        <div class="waf-panel-heading">
          <h2 class="panel-title">{props.title}</h2>
          <Show when={props.description}>
            <p class="waf-panel-desc">{props.description}</p>
          </Show>
        </div>
        <Show when={props.aside}>
          <div class="panel-meta waf-panel-aside">{props.aside}</div>
        </Show>
      </header>
      <div class="waf-panel-body">{props.children}</div>
    </section>
  )
}

/** 状态标签（点 + 文本，detail 进 tooltip / 无障碍文本）。 */
export function Chip(props: { tone: StatusTone; label: string; detail?: string }) {
  return <StatusDot tone={props.tone} label={props.label} detail={props.detail} />
}

/** 指标：标签在上、值在下，值永远比标签高一档字号（DESIGN-SYSTEM C2）。 */
export function Stat(props: { label: string; value: JSX.Element | string; hint?: string }) {
  return (
    <div class="waf-stat">
      <span class="waf-stat-label">{props.label}</span>
      <span class="waf-stat-value">{props.value}</span>
      <Show when={props.hint}>
        <span class="waf-stat-hint">{props.hint}</span>
      </Show>
    </div>
  )
}

/** 提示条：title 一句结论，children 说明「怎么办」。 */
export function Notice(props: {
  tone?: 'info' | 'warn' | 'fail' | 'ok'
  title?: string
  children?: JSX.Element
}) {
  const tone = () => props.tone ?? 'info'
  return (
    <div class={['waf-notice', `is-${tone()}`]} role={tone() === 'info' ? 'note' : 'alert'}>
      <Show when={props.title}>
        <div class="waf-notice-title">{props.title}</div>
      </Show>
      <Show when={props.children}>
        <div class="waf-notice-text">{props.children}</div>
      </Show>
    </div>
  )
}

/** 内联消息（操作结果）：tone 只影响颜色，文本始终存在。 */
export function Msg(props: { text: string; tone?: 'ok' | 'fail' | 'warn' | '' }) {
  return (
    <p
      class={[
        'waf-msg',
        {
          'is-ok': props.tone === 'ok',
          'is-fail': props.tone === 'fail',
          'is-warn': props.tone === 'warn',
        },
      ]}
      aria-live="polite"
    >
      {props.text}
    </p>
  )
}

/** 等宽文本（IP、命令、路径、规则表达式）。 */
export function Mono(props: { children: JSX.Element | string; class?: string }) {
  return <span class={['waf-mono', props.class ?? '']}>{props.children}</span>
}

/** 键值清单（详情 / 属性块）。 */
export function KeyValues(props: { items: Array<[string, JSX.Element | string | null | undefined]> }) {
  return (
    <dl class="waf-kv">
      <For each={props.items}>
        {([key, value]) => (
          <div class="waf-kv-row">
            <dt>{key}</dt>
            <dd>{value === null || value === undefined || value === '' ? '—' : value}</dd>
          </div>
        )}
      </For>
    </dl>
  )
}

/** 比例条：数值与单位常显，不依赖 hover（G-32）。 */
export function Bar(props: { ratio: number; text: string; label?: string; detail?: string }) {
  const width = () => `${Math.max(2, Math.min(100, Math.round(props.ratio)))}%`
  const title = () => [props.label, props.text, props.detail].filter(Boolean).join(' · ')
  return (
    <div class="waf-bar-row">
      <div class="waf-bar-head">
        <span class="waf-bar-label">{props.label}</span>
        <span class="waf-bar-value">{props.text}</span>
      </div>
      <div class="waf-bar-track" title={title()} role="img" aria-label={title()}>
        <span class="waf-bar-fill" style={{ width: width() }} />
      </div>
      <Show when={props.detail}>
        <span class="waf-bar-detail">{props.detail}</span>
      </Show>
    </div>
  )
}

/** 执行步骤（CC 限流 / P1 的 root-action 链）：可展开，失败步骤标红。 */
export function StepsBlock(props: {
  steps: Array<{ action: string; ok: boolean; detail?: string }> | null | undefined
  title?: string
}) {
  const steps = () => props.steps ?? []
  return (
    <Show when={steps().length > 0}>
      <details class="waf-details">
        <summary>{props.title ?? `查看执行步骤（${steps().length} 步）`}</summary>
        <ol class="waf-steps">
          <For each={steps()}>
            {(step) => (
              <li class={step.ok ? 'is-ok' : 'is-fail'}>
                <span class="waf-step-mark" aria-hidden="true">
                  {step.ok ? '✓' : '✗'}
                </span>
                <span>
                  <Mono>{step.action}</Mono>
                  <Show when={step.detail}>：{step.detail}</Show>
                </span>
              </li>
            )}
          </For>
        </ol>
      </details>
    </Show>
  )
}

/**
 * 接口失败的统一呈现：白话原因 + 「怎么办」（后端 hint / 提权命令）+ 原始错误折叠区。
 * 主文案不出现内部术语，错误码与 detail 只在折叠区。
 */
export function ApiFailure(props: {
  err: ApiError
  verb?: string
  commands?: string[]
  onRetry?: () => void
  retryText?: string
  children?: JSX.Element
}) {
  const needRoot = () => props.err.code === 'E_NEED_ROOT'
  const title = () => {
    if (needRoot()) return '需要以 root 运行的 kore 服务（提权通道不可用）'
    if (props.err.code === 'E_NOTFOUND') return '当前安装的插件还没有这个功能'
    if (props.err.code === 'E_UNSUPPORTED') return '宿主机环境不满足这个操作的条件'
    return `${props.verb ?? '操作'}失败`
  }
  const hint = () => (props.err.hint && props.err.hint !== props.err.message ? props.err.hint : '')
  const fallbackHint = () => {
    if (needRoot()) {
      return '写操作要由以 root 运行的 kore 内核经提权通道执行；请把 kore 配置成 systemd 服务（unit 内 User=root）并重启，刷新本页后重试。'
    }
    if (props.err.code === 'E_NOTFOUND') return '到软件商店确认插件已安装，或升级到支持该功能的新版本。'
    if (props.err.code === 'E_UNSUPPORTED') return '先补齐宿主依赖（见下方命令或后端提示），再刷新重试。'
    return undefined
  }
  const detailText = () => {
    const detail = props.err.detail
    const parts: string[] = []
    if (props.err.status) parts.push(`HTTP ${props.err.status}`)
    if (detail !== undefined) {
      parts.push(typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2))
    }
    return parts.length ? parts.join('\n') : undefined
  }
  return (
    <div class="waf-failure">
      <ErrorState
        compact
        title={title()}
        message={props.err.message || '原因未知'}
        hint={hint() || fallbackHint()}
        code={props.err.code}
        detail={detailText()}
        onRetry={props.onRetry}
        retryText={props.retryText ?? '重试'}
      />
      <Show when={needRoot() && !(props.commands?.length ?? 0)}>
        <pre class="waf-cmd">sudo systemctl restart kore</pre>
      </Show>
      <For each={props.commands ?? []}>{(cmd) => <pre class="waf-cmd">{cmd}</pre>}</For>
      {props.children}
    </div>
  )
}

/** 表格列定义：key 用于取值，render 用于自定义单元格。 */
export interface Column<T> {
  key: string
  label: string
  class?: string
  render?: (row: T) => JSX.Element
}

/**
 * 响应式数据表：桌面是普通表格，手机（<640px）按 data-label 折成卡片行，
 * 不出现整页横向滚动（只允许表格自己横向滚动）。
 */
export function DataTable<T>(props: {
  columns: Array<Column<T>>
  rows: T[]
  empty?: JSX.Element
  class?: string
}) {
  return (
    <div class={['waf-table-wrap', props.class ?? '']}>
      <table class="waf-table">
        <thead>
          <tr>
            <For each={props.columns}>
              {(column) => (
                <th scope="col" class={column.class}>
                  {column.label}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <Show when={props.rows.length === 0}>
            <tr>
              <td class="waf-table-empty" colspan={props.columns.length}>
                {props.empty ?? '暂无数据'}
              </td>
            </tr>
          </Show>
          <For each={props.rows}>
            {(row) => (
              <tr>
                <For each={props.columns}>
                  {(column) => (
                    <td class={column.class} data-label={column.label}>
                      {column.render
                        ? column.render(row)
                        : String((row as unknown as Record<string, unknown>)[column.key] ?? '')}
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}
