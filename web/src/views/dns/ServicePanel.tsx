// DNS 服务管理：从已检测到的引擎里选一个，启动 / 停止 / 重启（后两者先确认），
// 并查看升级计划（只展示命令，面板不代执行）。动作结果以插件回读为准。
import { For, Show, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import { ConfirmDialog, EmptyState, Field, Loading } from '../../components'
import { call, enabledLabel, engineLabel } from './api'
import type { EngineControlResult, EngineStatus, EngineUpgradeResult, StatusResult } from './types'
import { Callout, Chip, CommandBlock, KvGrid, Panel } from './ui'

type Action = 'start' | 'stop' | 'restart'

const ACTION_VERB: Record<Action, string> = { start: '启动', stop: '停止', restart: '重启' }

export default function ServicePanel(props: { status: StatusResult | null; onChanged: () => void }) {
  const [engine, setEngine] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [confirmAction, setConfirmAction] = createSignal<'stop' | 'restart' | null>(null)
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'' | 'ok' | 'fail'>('')
  const [upgrade, setUpgrade] = createSignal<EngineUpgradeResult | null>(null)

  // 下拉只列已检测到或正在运行的服务。
  const candidates = (): EngineStatus[] =>
    (props.status?.engines ?? []).filter((item) => item.detected || item.running)

  function defaultEngine(): string {
    const list = candidates()
    const status = props.status
    const byEngine = list.find((item) => item.engine === status?.engine)
    if (byEngine) return byEngine.engine
    const primary = list.find((item) => item.primary)
    if (primary) return primary.engine
    return list[0]?.engine ?? ''
  }

  const effectiveEngine = () => engine() || defaultEngine()
  const current = () => candidates().find((item) => item.engine === effectiveEngine()) ?? null

  async function act(action: Action): Promise<void> {
    if (busy()) return
    const target = current()
    if (!target) return
    const verb = ACTION_VERB[action]
    setBusy(true)
    setMessage('')
    setTone('')
    setUpgrade(null)
    try {
      const params: Record<string, unknown> = { engine: target.engine }
      if (action !== 'start') params.confirm = true
      const result = await call<EngineControlResult>(`engine.${action}`, params)
      setMessage(
        `已${verb}「${engineLabel(result.engine)}」（运行：${result.running ? '运行中' : '未运行'}；` +
          `开机自启：${enabledLabel(result.enabled)}）。${result.hint ?? ''}`,
      )
      setTone('ok')
      props.onChanged()
    } catch (err) {
      const apiError = toApiError(err)
      setMessage(`${verb}失败：${apiError.message}${apiError.hint ? `。${apiError.hint}` : ''}`)
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  async function checkUpgrade(): Promise<void> {
    if (busy()) return
    const target = current()
    if (!target) return
    setBusy(true)
    setMessage('正在检查升级计划…')
    setTone('')
    try {
      const result = await call<EngineUpgradeResult>('engine.upgrade', { engine: target.engine })
      setUpgrade(result)
      setMessage('已获取升级计划（面板没有执行任何升级）。')
      setTone('ok')
    } catch (err) {
      const apiError = toApiError(err)
      setUpgrade(null)
      setMessage(`检查升级失败：${apiError.message}${apiError.hint ? `。${apiError.hint}` : ''}`)
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="DNS 服务管理" meta={<span>启动 · 停止 · 重启 · 升级计划</span>}>
      <Show when={props.status} fallback={<Loading label="正在读取 DNS 服务" />}>
        <Show
          when={candidates().length > 0}
          fallback={
            <EmptyState
              title="没有可管理的 DNS 服务"
              description="装好 BIND9 / dnsmasq / systemd-resolved 后重新探测，这里就会出现服务列表。"
              actionText="刷新状态"
              onAction={() => props.onChanged()}
            />
          }
        >
          <div class="dns-svc-form">
            <Field label="DNS 服务" help="从已检测到的服务里选一个，默认是你当前主用的。">
              {(control) => (
                <select
                  {...control}
                  class="field-input"
                  value={effectiveEngine()}
                  onChange={(event) => {
                    setEngine(event.currentTarget.value)
                    setConfirmAction(null)
                    setUpgrade(null)
                    setMessage('')
                    setTone('')
                  }}
                >
                  <For each={candidates()}>
                    {(item) => (
                      <option value={item.engine}>
                        {item.name || engineLabel(item.engine)}
                        {item.primary ? '（当前主用）' : ''}
                      </option>
                    )}
                  </For>
                </select>
              )}
            </Field>
          </div>

          <Show when={current()}>
            {(item) => (
              <>
                <KvGrid
                  rows={[
                    { label: 'DNS 服务', value: item().name || engineLabel(item().engine) },
                    { label: '版本', value: item().version || '—', mono: true },
                    {
                      label: '运行状态',
                      value: <Chip tone={item().running ? 'ok' : 'na'}>{item().running ? '运行中' : '未运行'}</Chip>,
                    },
                    { label: '开机自启', value: enabledLabel(item().enabled) },
                    { label: '服务单元', value: item().unit || '—', mono: true },
                    { label: '主用', value: item().primary ? '当前主用' : '—' },
                  ]}
                />
                <Show when={item().note || item().error || props.status?.hint}>
                  <p class="dns-hint">{item().note || item().error || props.status?.hint}</p>
                </Show>

                <div class="dns-form-ops">
                  <button
                    type="button"
                    class="btn btn-primary"
                    disabled={busy() || item().running}
                    onClick={() => void act('start')}
                  >
                    启动
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={busy() || !item().running}
                    onClick={() => setConfirmAction('stop')}
                  >
                    停止
                  </button>
                  <button
                    type="button"
                    class="btn"
                    disabled={busy() || !item().running}
                    onClick={() => setConfirmAction('restart')}
                  >
                    重启
                  </button>
                  <button type="button" class="btn" disabled={busy()} onClick={() => void checkUpgrade()}>
                    检查升级
                  </button>
                </div>
              </>
            )}
          </Show>

          <Show when={message()}>
            <p class={['dns-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} role="status">
              {message()}
            </p>
          </Show>

          <Show when={upgrade()}>
            {(plan) => (
              <Callout tone="warn" title="升级计划（只查看，没有执行）">
                <p>
                  DNS 服务：{engineLabel(plan().engine)} · 包管理器：{plan().manager || '—'} · 包名：
                  {plan().package || '—'}
                </p>
                <p>
                  已装版本：{plan().installed || '—'} · 候选版本：{plan().candidate || '—'} · 可升级：
                  {plan().upgradable ? '是' : '否'}
                </p>
                <CommandBlock commands={plan().commands ?? []} />
                <p>面板不代执行，请核对后自行在服务器执行。升级会重启 DNS 服务，本机解析会短暂中断。</p>
                <Show when={plan().hint}>
                  <p>{plan().hint}</p>
                </Show>
              </Callout>
            )}
          </Show>
        </Show>
      </Show>

      <ConfirmDialog
        open={confirmAction() !== null}
        title={`${ACTION_VERB[confirmAction() ?? 'stop']} DNS 服务？`}
        message={
          confirmAction() === 'stop'
            ? '停止会中断本机解析：依赖这台机器查域名的程序会暂时无法解析。先确认它没有对外提供解析服务。'
            : '重启期间本机解析会短暂中断，正在查询的程序可能报错。'
        }
        detail={`目标服务：${current()?.name || engineLabel(effectiveEngine())}。`}
        confirmText={`确认${ACTION_VERB[confirmAction() ?? 'stop']}`}
        busy={busy()}
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          const action = confirmAction()
          setConfirmAction(null)
          if (action) void act(action)
        }}
      />
    </Panel>
  )
}
