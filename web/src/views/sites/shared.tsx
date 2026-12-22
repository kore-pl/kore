// 网站视图的小组件：面板壳、提示行、错误态、状态徽标、键值表、结果卡与动作状态机。
// 只做展示与状态收敛，不发请求；颜色一律走 --kore-* 令牌。
import { For, Show, createSignal } from 'solid-js'
import type { Accessor } from 'solid-js'
import type { JSX } from '@solidjs/web'
import type { ApiError } from '../../api/client'
import { ErrorState } from '../../components'
import { errText, siteHint } from './api'
import { tt } from './copy'

/** 统一面板：标题 + 可选说明/操作 + 内容（复用主壳 .panel 结构）。 */
export function Panel(props: {
  title: string
  meta?: JSX.Element
  actions?: JSX.Element
  class?: string
  children: JSX.Element
}) {
  return (
    <section class={['panel', 'sites-panel', props.class ?? '']}>
      <div class="panel-head sites-panel-head">
        <span class="panel-title">{props.title}</span>
        <div class="panel-meta sites-panel-meta">
          {props.meta}
          {props.actions}
        </div>
      </div>
      {props.children}
    </section>
  )
}

/** 一行提示：普通说明 / 成功 / 失败。 */
export function Note(props: {
  tone?: 'muted' | 'ok' | 'error'
  role?: 'status' | 'alert'
  children: JSX.Element
}) {
  return (
    <p
      role={props.role}
      class={[
        'sites-note',
        { 'is-ok': props.tone === 'ok', 'is-error': props.tone === 'error' },
      ]}
    >
      {props.children}
    </p>
  )
}

/** 动作状态：一条消息 + 语气 + 进行中标志，写操作共用。 */
export interface ActionStatus {
  message: Accessor<string>
  tone: Accessor<'muted' | 'ok' | 'error'>
  busy: Accessor<boolean>
  set: (text: string, tone?: 'muted' | 'ok' | 'error') => void
  run: <T>(label: string, work: () => Promise<T>, describe?: (result: T) => string) => Promise<T | undefined>
}

/**
 * 创建一个写操作状态机：统一「正在… / 已… / 失败 + 怎么办」三段文案与 busy 标志。
 * 必须在组件体内调用（内部建 signal）。
 */
export function createActionStatus(): ActionStatus {
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'muted' | 'ok' | 'error'>('muted')
  const [busy, setBusy] = createSignal(false)

  async function run<T>(
    label: string,
    work: () => Promise<T>,
    describe?: (result: T) => string,
  ): Promise<T | undefined> {
    setBusy(true)
    setTone('muted')
    setMessage(`正在${label}…`)
    try {
      const result = await work()
      setTone('ok')
      setMessage(`已${label}${describe ? `：${describe(result)}` : ''}`)
      return result
    } catch (err) {
      const hint = siteHint(err)
      setTone('error')
      setMessage(`${label}失败：${errText(err)}${hint ? ` ${hint}` : ''}`)
      return undefined
    } finally {
      setBusy(false)
    }
  }

  return {
    message,
    tone,
    busy,
    set: (text, next = 'muted') => {
      setMessage(text)
      setTone(next)
    },
    run,
  }
}

/** 动作状态的一行回显（空消息时不占位）。 */
export function ActionNote(props: { status: ActionStatus }) {
  return (
    <Show when={props.status.message()}>
      <Note role="status" tone={props.status.tone()}>
        {props.status.message()}
      </Note>
    </Show>
  )
}

/** 错误态：白话说明 + 怎么办 + 折叠错误码；error 为空时不渲染。 */
export function InlineError(props: {
  error: ApiError | string | null
  title?: string
  hint?: string
  onRetry?: () => void
}) {
  const message = () =>
    typeof props.error === 'string' ? props.error : (props.error?.message ?? '')
  const code = () => (props.error && typeof props.error !== 'string' ? props.error.code : undefined)
  const detail = () => {
    const err = props.error
    if (!err || typeof err === 'string' || err.detail === undefined) return undefined
    return typeof err.detail === 'string' ? err.detail : JSON.stringify(err.detail)
  }
  return (
    <Show when={props.error}>
      <div class="sites-inline-error">
        <ErrorState
          compact
          title={props.title ?? tt('error.title', '出错了')}
          message={message()}
          hint={props.hint || siteHint(props.error) || tt('error.hint', '请稍后重试；若连续失败，到「软件商店 → 插件管理」确认站点插件已启用。')}
          code={code()}
          detail={detail()}
          onRetry={props.onRetry}
          retryText={tt('retry', '重试')}
        />
      </div>
    </Show>
  )
}

/** 状态徽标：颜色只上在圆点，文本始终存在（双通道）。 */
export type ChipTone = 'ok' | 'warn' | 'fail' | 'na'

export function Chip(props: { tone: ChipTone; label: string; title?: string }) {
  return (
    <span class={['chip', `chip-${props.tone}`]} title={props.title}>
      <span class={['dot', { ok: props.tone === 'ok', warn: props.tone === 'warn', fail: props.tone === 'fail' }]} aria-hidden="true" />
      <span>{props.label}</span>
    </span>
  )
}

/** 三态布尔徽标：通过 / 失败 / 未检测（没测不能显示成测挂）。 */
export function Flag(props: {
  value: boolean
  skipped?: boolean
  yes: string
  no: string
  detail?: string
  skipLabel?: string
}) {
  return (
    <Show
      when={!props.skipped}
      fallback={
        <Chip
          tone="na"
          label={props.skipLabel ?? tt('flag.skipped', '未检测（未配置 nginx）')}
          title={tt('flag.skippedHint', '本机没有可用的 nginx，未执行该项检测；这不是站点故障')}
        />
      }
    >
      <Chip
        tone={props.value ? 'ok' : 'fail'}
        label={props.value ? props.yes : props.no}
        title={!props.value ? props.detail : undefined}
      />
    </Show>
  )
}

/** 键值表（详情摘要）：值是任意 JSX，空值统一显示破折号。 */
export function Kv(props: { pairs: [string, JSX.Element | string | number | undefined | null][] }) {
  return (
    <dl class="sites-kv">
      <For each={props.pairs}>
        {([label, value]) => (
          <>
            <dt>{label}</dt>
            <dd>{value === undefined || value === null || value === '' ? '—' : value}</dd>
          </>
        )}
      </For>
    </dl>
  )
}

/** 一次操作的展示结果：成功带插件返回字段，失败带 ApiError。 */
export interface ResultView {
  title: string
  data?: Record<string, unknown>
  error?: ApiError | null
}

/**
 * 结果卡：只展示插件真实返回的字段，不把「配置写过了」说成「站点已生效」。
 * 字段缺失时整行不渲染（不编造默认值）。
 */
export function ResultCard(props: { result: ResultView | null; onDismiss?: () => void }) {
  const rows = (data: Record<string, unknown>): [string, JSX.Element | string][] => {
    const has = (key: string) => data[key] !== undefined && data[key] !== null
    const list: [string, JSX.Element | string][] = []
    if (has('domain')) list.push(['域名', String(data.domain)])
    if (has('vhost_path')) list.push(['vhost 路径', <span class="mono">{String(data.vhost_path)}</span>])
    if (has('backup_path')) list.push(['备份路径', <span class="mono">{String(data.backup_path)}</span>])
    if (has('test_passed')) {
      list.push([
        'nginx -t',
        <Flag
          value={!!data.test_passed}
          skipped={!!data.test_skipped}
          yes={tt('result.testOk', '通过')}
          no={tt('result.testFail', '失败')}
          detail={has('test_output') ? String(data.test_output) : undefined}
        />,
      ])
    }
    if (has('reloaded')) {
      list.push([
        '已 reload',
        <Flag
          value={!!data.reloaded}
          skipped={!!data.reload_skipped}
          yes={tt('result.reloaded', '已重载')}
          no={tt('result.notReloaded', '未重载')}
        />,
      ])
    }
    if (has('config_saved')) {
      list.push(['配置保存', data.config_saved ? '已保存' : '未保存'])
    }
    if (data.status === 'saved_not_applied') {
      list.push(['整体生效', <Chip tone="na" label={tt('result.savedNotApplied', '已保存配置 · 未生效')} />])
    } else if (has('applied')) {
      list.push([
        '整体生效',
        <Flag
          value={!!data.applied}
          yes={tt('result.applied', '已生效')}
          no={tt('result.notApplied', '未生效')}
        />,
      ])
    }
    if (has('changed')) {
      list.push(['配置变更', data.changed ? '是' : '否（与当前字节一致，已短路）'])
    }
    if (has('enabled')) list.push(['启用状态', data.enabled ? '已启用' : '已停用'])
    if (has('created')) list.push(['新建片段', data.created ? '是' : '否（覆盖已有）'])
    if (has('deleted')) list.push(['已删除', data.deleted ? '是' : '无托管站点可删'])
    return list
  }

  return (
    <Show when={props.result}>
      {(result) => (
        <section
          class={['panel', 'sites-result', { 'is-failed': !!result().error }]}
          aria-live="polite"
        >
          <div class="panel-head sites-panel-head">
            <span class="panel-title">{result().title}</span>
            <div class="panel-meta sites-panel-meta">
              <span>{result().error ? tt('result.failed', '未完成') : tt('result.fromPlugin', '插件返回')}</span>
              <Show when={props.onDismiss}>
                <button type="button" class="btn btn-ghost is-sm" onClick={() => props.onDismiss?.()}>
                  {tt('result.dismiss', '关闭')}
                </button>
              </Show>
            </div>
          </div>
          <Show
            when={!result().error}
            fallback={
              <p class="sites-result-error">
                {errText(result().error)}
                {siteHint(result().error) ? ` ${siteHint(result().error)}` : ''}
              </p>
            }
          >
            <Show when={result().data}>
              {(data) => (
                <>
                  <table class="rows sites-rows">
                    <tbody>
                      <For each={rows(data())}>
                        {([label, value]) => (
                          <tr>
                            <th>{label}</th>
                            <td>{value}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                  <Show when={data().message}>
                    <p
                      class={[
                        'sites-result-message',
                        { 'is-error': data().status === 'saved_not_applied' },
                      ]}
                    >
                      {String(data().message)}
                    </p>
                  </Show>
                </>
              )}
            </Show>
          </Show>
        </section>
      )}
    </Show>
  )
}

/** 复制到剪贴板；浏览器不允许时返回 false，由调用方给手动复制提示。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 权限被拒 / 非安全上下文：落到失败分支，由调用方提示手动复制。
  }
  return false
}
