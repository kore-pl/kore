// 加固建议：只读生成建议（suggest），确认后一键应用（apply-hardening）或按账本回滚（rollback-hardening）。
// 契约：suggest { disable_password_auth?, disable_root_login?, port?, max_auth_tries? }；
// 应用只写 sshd_config.d drop-in、不 reload sshd，且必须带一次性 confirm 令牌
// （GET /api/v1/plugins/ssh-guard/root-action/<id>/confirm-token）。
import { For, Show, createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import Modal from '../../components/Modal'
import { ROOT_ACTIONS, sshApi } from './api'
import type { SuggestParams, SuggestResult } from './types'
import { Chip, Mono, Notice, Section } from './ui'

const DROPIN_PATH = '/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf'

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 非安全上下文可能拒绝：退回 execCommand
    }
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.left = '-9999px'
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  document.body.removeChild(area)
  return ok
}

function riskLevelText(level: string): string {
  if (level === 'high') return '高危'
  if (level === 'medium') return '注意'
  return '提示'
}

export default function HardeningPanel() {
  const [pwOff, setPwOff] = createSignal(false)
  const [rootOff, setRootOff] = createSignal(false)
  const [port, setPort] = createSignal('')
  const [maxTries, setMaxTries] = createSignal('6')

  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<SuggestResult | null>(null)
  const [error, setError] = createSignal('')
  const [hint, setHint] = createSignal('')
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')

  const [cfgCopy, setCfgCopy] = createSignal('')
  const [cmdCopy, setCmdCopy] = createSignal('')
  const [verifyCopy, setVerifyCopy] = createSignal('')

  const [applyOpen, setApplyOpen] = createSignal(false)
  const [rollbackOpen, setRollbackOpen] = createSignal(false)
  const [ackApply, setAckApply] = createSignal(false)
  const [ackRollback, setAckRollback] = createSignal(false)
  const [hardBusy, setHardBusy] = createSignal(false)
  const [hardMsg, setHardMsg] = createSignal('')
  const [hardTone, setHardTone] = createSignal<'ok' | 'fail' | ''>('')

  function params(): SuggestParams {
    const out: SuggestParams = {}
    if (pwOff()) out.disable_password_auth = true
    if (rootOff()) out.disable_root_login = true
    const portValue = port().trim()
    if (portValue) out.port = Number.parseInt(portValue, 10)
    const maxValue = maxTries().trim()
    if (maxValue) out.max_auth_tries = Number.parseInt(maxValue, 10)
    return out
  }

  function hasParams(): boolean {
    const value = params()
    return (
      value.disable_password_auth !== undefined ||
      value.disable_root_login !== undefined ||
      value.port !== undefined ||
      value.max_auth_tries !== undefined
    )
  }

  function portError(): string {
    const raw = port().trim()
    if (!raw) return ''
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) return '端口必须是 1–65535 的整数（留空表示保持当前端口）'
    return ''
  }

  function maxError(): string {
    const raw = maxTries().trim()
    if (!raw) return ''
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 100) return '最大认证次数必须是 1–100 的整数'
    return ''
  }

  async function generate() {
    if (busy()) return
    const portIssue = portError()
    if (portIssue) {
      setError(portIssue)
      setResult(null)
      return
    }
    const maxIssue = maxError()
    if (maxIssue) {
      setError(maxIssue)
      setResult(null)
      return
    }
    setBusy(true)
    setError('')
    setHint('')
    setMsg('正在生成建议…')
    setTone('')
    try {
      const data = await sshApi.suggest(params())
      setResult(data)
      setMsg('')
    } catch (err) {
      const apiError = err as ApiError
      setError(apiError?.message || String(err))
      setHint(apiError?.hint || '')
      setResult(null)
      setMsg('')
    } finally {
      setBusy(false)
    }
  }

  async function copy(value: string, target: (text: string) => void) {
    const ok = await copyText(value)
    target(ok ? '已复制' : '复制失败：请手动选中文本复制')
  }

  function requestApply() {
    if (!result()) {
      setMsg('请先点「生成建议」，确认指令差异后再应用')
      setTone('fail')
      return
    }
    const portIssue = portError()
    if (portIssue) {
      setMsg(portIssue)
      setTone('fail')
      return
    }
    const maxIssue = maxError()
    if (maxIssue) {
      setMsg(maxIssue)
      setTone('fail')
      return
    }
    if (!hasParams()) {
      setMsg('请至少勾选一项加固项，应用不写入空配置')
      setTone('fail')
      return
    }
    setAckApply(false)
    setApplyOpen(true)
  }

  async function doApply() {
    if (hardBusy() || !ackApply()) return
    setHardBusy(true)
    setHardMsg('正在写入加固 drop-in…')
    setHardTone('')
    try {
      const token = await sshApi.confirmToken(ROOT_ACTIONS.dropin)
      if (!token?.token) throw new Error('未拿到一次性确认令牌：请确认当前是管理员会话，未写入任何文件')
      const applied = await sshApi.applyHardening(params(), token.token)
      setHardMsg(
        `已写入 ${applied.file || DROPIN_PATH}：应用不 reload，下次 sshd 重载/重启生效。请保留密钥会话并另开会话验证。`,
      )
      setHardTone('ok')
      setApplyOpen(false)
    } catch (err) {
      setHardMsg((err as ApiError)?.message || String(err))
      setHardTone('fail')
    } finally {
      setHardBusy(false)
    }
  }

  async function doRollback() {
    if (hardBusy() || !ackRollback()) return
    setHardBusy(true)
    setHardMsg('正在按变更账本回滚…')
    setHardTone('')
    try {
      const token = await sshApi.confirmToken(ROOT_ACTIONS.ledger)
      if (!token?.token) throw new Error('未拿到一次性确认令牌：请确认当前是管理员会话，未执行任何回滚')
      const rolled = await sshApi.rollbackHardening(token.token)
      setHardMsg(`已回滚：${rolled.file || DROPIN_PATH}。下次 sshd 重载/重启读回旧配置；请保留密钥会话。`)
      setHardTone('ok')
      setRollbackOpen(false)
    } catch (err) {
      setHardMsg((err as ApiError)?.message || String(err))
      setHardTone('fail')
    } finally {
      setHardBusy(false)
    }
  }

  const diffText = () => {
    const items = result()?.diff_from_current ?? []
    if (!items.length) return ['当前配置不可读或没有差异，写入后请用 sshd -T 复核生效值。']
    return items.map((item) => `${item.directive}: ${item.current || '—'} → ${item.suggested || '—'}`)
  }

  const riskText = () =>
    (result()?.risk ?? []).map(
      (risk) => `${riskLevelText(risk.level)} · ${risk.message}（回滚：${risk.rollback}）`,
    )

  return (
    <div class="sg-hardening">
      <Section
        title="加固建议"
        description="勾选要加固的项后生成建议：给出建议配置、与当前值的差异、风险与回滚，以及可整段复制的落地命令。"
      >
        <div class="sg-sug-form">
          <label class="sg-sug-toggle">
            <input type="checkbox" checked={pwOff()} onChange={(event) => setPwOff(event.currentTarget.checked)} />
            <span>关闭密码认证（仅保留密钥等）</span>
          </label>
          <label class="sg-sug-toggle">
            <input type="checkbox" checked={rootOff()} onChange={(event) => setRootOff(event.currentTarget.checked)} />
            <span>禁止 root 直接登录</span>
          </label>
          <label class="field">
            <span class="field-label">SSH 端口（留空 = 保持当前）</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="65535"
              placeholder="例如 2222"
              value={port()}
              onInput={(event) => setPort(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">最大认证次数</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="100"
              value={maxTries()}
              onInput={(event) => setMaxTries(event.currentTarget.value)}
            />
          </label>
        </div>

        <div class="sg-form-ops">
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void generate()}>
            {busy() ? '生成中…' : '生成建议'}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={requestApply}
          >
            一键应用
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => {
              setAckRollback(false)
              setRollbackOpen(true)
            }}
          >
            一键回滚
          </button>
        </div>

        <Show when={msg()}>
          <p class={['sg-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} aria-live="polite">
            {msg()}
          </p>
        </Show>

        <Show when={error()}>
          <Notice tone="fail" title="生成失败">
            <p>{error()}</p>
            <Show when={hint()}>
              <details class="sg-details">
                <summary>查看后端原始提示</summary>
                <p>{hint()}</p>
              </details>
            </Show>
          </Notice>
        </Show>

        <Show
          when={result()}
          fallback={
            <p class="sg-hint">
              勾选要加固的项后点「生成建议」：会给出建议配置、与当前值的差异、风险与回滚，以及可整段复制的落地命令。
            </p>
          }
        >
          {(data) => (
            <>
              <p class="sg-sug-note">
                这是只读预览（dry-run）：确认无误后可点「一键应用」经受控写下发，应用不会 reload sshd。
              </p>

              <div class="sg-sug-sec">
                <div class="sg-sug-head">
                  <span class="sg-sug-title">建议配置（/etc/ssh/sshd_config.d/kore.conf）</span>
                </div>
                <pre class="sg-cmd sg-sug-pre">{data().config_text || ''}</pre>
                <div class="sg-sug-ops">
                  <button
                    type="button"
                    class="btn btn-ghost sg-btn-sm"
                    onClick={() => void copy(data().config_text || '', setCfgCopy)}
                  >
                    复制配置
                  </button>
                  <span class="sg-msg">{cfgCopy()}</span>
                </div>
                <Show when={data().path_hint}>
                  <p class="sg-hint">{data().path_hint}</p>
                </Show>
              </div>

              <div class="sg-sug-sec">
                <div class="sg-sug-head">
                  <span class="sg-sug-title">与当前值对比</span>
                </div>
                <Show
                  when={(data().diff_from_current ?? []).length > 0}
                  fallback={<p class="sg-hint">{data().path_hint || '当前没有可对比的差异（可能未改动任何项）。'}</p>}
                >
                  <For each={data().diff_from_current ?? []}>
                    {(item) => (
                      <p class="sg-diff">
                        <Mono>{item.directive}:</Mono> <span class="sg-diff-cur">{item.current || '—'}</span>
                        <span class="sg-diff-arrow"> → </span>
                        <span class="sg-diff-new">{item.suggested || '—'}</span>
                      </p>
                    )}
                  </For>
                </Show>
              </div>

              <Show when={(data().risk ?? []).length > 0}>
                <div class="sg-sug-sec">
                  <div class="sg-sug-head">
                    <span class="sg-sug-title">风险提示（每条都带怎么回滚）</span>
                  </div>
                  <For each={data().risk}>
                    {(risk) => (
                      <div class={['sg-risk', `sg-risk-${risk.level || 'low'}`]}>
                        <div class="sg-risk-head">
                          <Chip
                            tone={risk.level === 'high' ? 'fail' : risk.level === 'medium' ? 'warn' : 'na'}
                            label={riskLevelText(risk.level)}
                          />
                          <Show when={risk.code}>
                            <Mono>{risk.code}</Mono>
                          </Show>
                        </div>
                        <p class="sg-risk-msg">{risk.message}</p>
                        <p class="sg-risk-rollback">回滚：{risk.rollback || '点本页「一键回滚」，按变更账本撤销；或在管理员会话手工 reload sshd'}</p>
                      </div>
                    )}
                  </For>
                </div>
              </Show>

              <div class="sg-sug-sec">
                <div class="sg-sug-head">
                  <span class="sg-sug-title">落地命令（整段复制，确认后手动执行）</span>
                </div>
                <pre class="sg-cmd sg-sug-pre">{(data().apply_commands ?? []).join('\n') || '（后端没有返回命令）'}</pre>
                <div class="sg-sug-ops">
                  <button
                    type="button"
                    class="btn btn-ghost sg-btn-sm"
                    onClick={() => void copy((data().apply_commands ?? []).join('\n'), setCmdCopy)}
                  >
                    复制全部命令
                  </button>
                  <span class="sg-msg">{cmdCopy()}</span>
                </div>
              </div>

              <Show when={(data().verify_commands ?? []).join('\n')}>
                <div class="sg-sug-sec">
                  <div class="sg-sug-head">
                    <span class="sg-sug-title">验证命令（sshd -T 看最终生效值）</span>
                  </div>
                  <pre class="sg-cmd sg-sug-pre">{(data().verify_commands ?? []).join('\n')}</pre>
                  <div class="sg-sug-ops">
                    <button
                      type="button"
                      class="btn btn-ghost sg-btn-sm"
                      onClick={() => void copy((data().verify_commands ?? []).join('\n'), setVerifyCopy)}
                    >
                      复制验证命令
                    </button>
                    <span class="sg-msg">{verifyCopy()}</span>
                  </div>
                </div>
              </Show>
            </>
          )}
        </Show>

        <Show when={hardMsg()}>
          <p class={['sg-msg', { 'is-ok': hardTone() === 'ok', 'is-fail': hardTone() === 'fail' }]} aria-live="polite">
            {hardMsg()}
          </p>
        </Show>

        <p class="sg-hint">
          「生成建议」只读预览；「一键应用」经内核受控写只写 drop-in，不 reload sshd——下次 sshd 重载/重启才生效，
          请保留密钥会话、别关终端。
        </p>
      </Section>

      {/* 应用确认：逐条列出文件、指令差异、风险与回滚，勾选后才能提交 */}
      <Modal
        open={applyOpen()}
        title="确认一键应用加固？"
        size="lg"
        closeOnMask={false}
        onClose={() => {
          if (!hardBusy()) setApplyOpen(false)
        }}
        footer={
          <>
            <button type="button" class="btn" disabled={hardBusy()} onClick={() => setApplyOpen(false)}>
              取消
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={hardBusy() || !ackApply()}
              onClick={() => void doApply()}
            >
              {hardBusy() ? '应用中…' : '确认应用'}
            </button>
          </>
        }
      >
        <div class="sg-hard-body">
          <p>将写入文件：{DROPIN_PATH}</p>
          <p>权限：0644 root:root；内容经受控写 allowlist 校验，不执行任何命令。</p>
          <p class="sg-hard-sub">指令差异：</p>
          <For each={diffText()}>{(line) => <p class="sg-hard-line">{line}</p>}</For>
          <p class="sg-hard-sub">风险与回滚方式：</p>
          <For each={riskText()}>{(line) => <p class="sg-hard-line">{line}</p>}</For>
          <p class="sg-hard-warn">应用只写入配置片段，不会重载 sshd：新设置要等下次 sshd 重载/重启才生效。</p>
          <p class="sg-hard-warn">请先确认已有一条可用的密钥登录会话，保留当前终端不要关闭；另开一个会话验证能登录后再自行 reload。</p>
          <Show when={hardMsg()}>
            <p class={['sg-msg', { 'is-ok': hardTone() === 'ok', 'is-fail': hardTone() === 'fail' }]} aria-live="polite">
              {hardMsg()}
            </p>
          </Show>
          <label class="sg-hard-ack">
            <input type="checkbox" checked={ackApply()} onChange={(event) => setAckApply(event.currentTarget.checked)} />
            <span>我已确认有可用密钥会话，明白下次 sshd 重载才生效，保留当前终端不关闭</span>
          </label>
        </div>
      </Modal>

      {/* 回滚确认：按账本撤销，不可逆提示 */}
      <Modal
        open={rollbackOpen()}
        title="确认回滚加固？"
        size="lg"
        closeOnMask={false}
        onClose={() => {
          if (!hardBusy()) setRollbackOpen(false)
        }}
        footer={
          <>
            <button type="button" class="btn" disabled={hardBusy()} onClick={() => setRollbackOpen(false)}>
              取消
            </button>
            <button
              type="button"
              class="btn btn-primary"
              disabled={hardBusy() || !ackRollback()}
              onClick={() => void doRollback()}
            >
              {hardBusy() ? '回滚中…' : '确认回滚'}
            </button>
          </>
        }
      >
        <div class="sg-hard-body">
          <p>将按变更账本撤销文件：{DROPIN_PATH}</p>
          <p>回滚方式：内核受控删除（删前强制备份，账本记 file.restore），不执行 shell 命令；只撤销文件内容，不会逆转 sshd 进程状态。</p>
          <p class="sg-hard-warn">请保留密钥会话，并明白下次 sshd 重载才读回旧配置。</p>
          <Show when={hardMsg()}>
            <p class={['sg-msg', { 'is-ok': hardTone() === 'ok', 'is-fail': hardTone() === 'fail' }]} aria-live="polite">
              {hardMsg()}
            </p>
          </Show>
          <label class="sg-hard-ack">
            <input type="checkbox" checked={ackRollback()} onChange={(event) => setAckRollback(event.currentTarget.checked)} />
            <span>我已确认要撤销这条加固写入，并保留密钥会话、明白下次 sshd 重载才读回旧配置</span>
          </label>
        </div>
      </Modal>
    </div>
  )
}
