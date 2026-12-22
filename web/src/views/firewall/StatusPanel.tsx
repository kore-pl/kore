// 概览：防火墙后端 / 开关 / 启停预览。
// 契约：firewall.status（只读探测）、firewall.enable / disable（dry_run 先预览，确认后执行）。
// SSH 保护：启用前若默认入站非放行且规则里未覆盖 22/tcp，必须勾选风险确认才允许执行。
import { Show, createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import { useToast } from '../../components/useToast'
import { firewallApi } from './api'
import type { FirewallRule, FirewallStatus, WriteResult } from './types'
import { Chip, CommandPreview, Notice, Stat } from './ui'

interface StatusPanelProps {
  status: FirewallStatus | null
  loading: boolean
  error: ApiError | null
  onReload: () => void
  onChanged: () => void
}

function backendText(backend: string): string {
  if (backend === 'ufw') return 'UFW'
  if (backend === 'iptables') return 'iptables'
  if (backend === 'none') return '未检测到'
  return backend || '未检测到'
}

/** 端口是否被规则覆盖：空端口 = 全端口；支持单端口、a:b 区间、逗号列表。 */
function portCovers(raw: number | string | null | undefined, port: number): boolean {
  const text = String(raw ?? '').trim()
  if (!text || text === 'any') return true
  return text.split(',').some((piece) => {
    const part = piece.trim()
    if (!part) return false
    const range = part.split(':')
    if (range.length === 2) {
      const lo = Number(range[0])
      const hi = Number(range[1])
      return Number.isFinite(lo) && Number.isFinite(hi) && port >= lo && port <= hi
    }
    return Number(part) === port
  })
}

/** SSH 是否已放行：只认入站 allow 且协议 tcp/any 的规则（读不到规则按未放行处理，fail-closed）。 */
function sshAllowed(rules: FirewallRule[]): boolean {
  return rules.some((rule) => {
    if (rule.action !== 'allow' || rule.direction === 'out') return false
    if (rule.proto && rule.proto !== 'tcp' && rule.proto !== 'any') return false
    return portCovers(rule.port, 22)
  })
}

export default function StatusPanel(props: StatusPanelProps) {
  const toast = useToast()
  const [switchEnable, setSwitchEnable] = createSignal<boolean | null>(null)
  const [preview, setPreview] = createSignal<WriteResult | null>(null)
  const [switchError, setSwitchError] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [risky, setRisky] = createSignal(false)
  const [riskChecked, setRiskChecked] = createSignal(false)

  const status = () => props.status
  const canWrite = () => !!status()?.available && status()?.backend === 'ufw'
  const canPreview = () => status()?.backend === 'ufw'

  function resetSwitch() {
    setSwitchEnable(null)
    setPreview(null)
    setSwitchError('')
    setRisky(false)
    setRiskChecked(false)
  }

  async function startSwitch(enable: boolean) {
    if (!canPreview() || busy()) return
    setSwitchEnable(enable)
    setPreview(null)
    setSwitchError('')
    setRisky(false)
    setRiskChecked(false)
    try {
      const result = enable ? await firewallApi.enable(true) : await firewallApi.disable(true)
      setPreview(result)
      if (enable && props.status && props.status.default_in !== 'allow') {
        // 规则读不到就无法确认 SSH 已放行：先按高风险处理，不假装安全。
        setRisky(true)
        try {
          const listed = await firewallApi.rules()
          setRisky(!sshAllowed(listed.rules ?? []))
        } catch {
          setRisky(true)
        }
      }
    } catch (err) {
      setSwitchError(errorLine(err))
    }
  }

  async function execSwitch() {
    const enable = switchEnable()
    if (enable === null || busy()) return
    if (risky() && !riskChecked()) return
    setBusy(true)
    try {
      const result = enable ? await firewallApi.enable(false) : await firewallApi.disable(false)
      toast.success((enable ? '已启用防火墙' : '已停用防火墙') + (result.command?.length ? `：${result.command.join(' ')}` : ''))
      resetSwitch()
      props.onChanged()
    } catch (err) {
      setSwitchError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="fw-status-panel">
      <Show when={props.loading && !props.status}>
        <Loading label="正在检测系统防火墙…" />
      </Show>

      <Show when={props.error}>
        {(err) => (
          <ErrorState
            title="读取防火墙状态失败"
            message={err().message}
            hint={err().hint ?? '请确认 kore 服务在运行；若提示需要管理员权限，请以 root 运行 kored 后重试。'}
            code={err().code}
            onRetry={() => props.onReload()}
            retryText="重新读取"
          />
        )}
      </Show>

      <Show when={!props.error ? status() : null}>
        {(st) => (
          <>
            <section class="fw-hero" aria-label="防火墙状态">
              <div class="fw-hero-top">
                <div class="fw-hero-heading">
                  <span class="fw-eyebrow">系统防火墙 · {backendText(st().backend)}</span>
                  <h2 class="fw-hero-title">
                    {st().available ? (st().enabled ? '已启用' : '未启用') : '状态不可读'}
                  </h2>
                  <p class="fw-hero-sub">
                    {st().available
                      ? st().enabled
                        ? '包过滤正在生效；规则变更会立即作用于当前规则集。'
                        : '防火墙未启用：已配置的规则不会生效。'
                      : '当前没有读取防火墙状态的权限，先按下面的提示提权。'}
                  </p>
                </div>
                <div class="fw-hero-badges">
                  <Chip
                    tone={st().available ? 'ok' : 'warn'}
                    label={st().available ? '状态可读' : '只读降级'}
                    detail={st().available ? '状态探测成功' : st().error || '状态探测失败'}
                  />
                  <button type="button" class="btn btn-ghost fw-refresh" onClick={() => props.onReload()}>
                    刷新
                  </button>
                </div>
              </div>

              <div class="fw-hero-stats">
                <Stat label="启用状态" value={st().available ? (st().enabled ? '已启用' : '未启用') : '不可读'} />
                <Stat label="默认入站" value={st().available ? st().default_in || '—' : '不可读'} />
                <Stat label="规则数" value={st().available ? String(st().rules_count) : '不可读'} />
              </div>

              <Show when={st().available && st().backend === 'ufw'}>
                <div class="fw-hero-switch">
                  <div class="fw-switch-text">
                    <strong>{st().enabled ? '防火墙已启用' : '防火墙未启用，规则不会生效'}</strong>
                    <p>
                      {st().enabled
                        ? '停用会失去全机包过滤保护。先看命令预览，再决定是否执行。'
                        : '启用前请确认 SSH 端口（默认 22/tcp）已放行，否则可能把自己锁在服务器外。'}
                    </p>
                  </div>
                  <button
                    type="button"
                    class={st().enabled ? 'btn fw-danger' : 'btn btn-primary'}
                    disabled={!canWrite() || busy()}
                    title={canWrite() ? '先预览命令，确认后才真正执行' : '需要系统管理员权限'}
                    onClick={() => void startSwitch(!st().enabled)}
                  >
                    {st().enabled ? '一键停用' : '一键启用'}
                  </button>
                </div>
              </Show>

              <Show when={!st().available}>
                <Notice
                  tone="warn"
                  title={st().backend === 'none' ? '未检测到可用的防火墙工具' : '只读降级：无法读取防火墙状态'}
                >
                  {st().backend === 'none'
                    ? '本机没有 ufw 或 iptables。安装 ufw（如 sudo apt install ufw）后点「刷新」即可使用。'
                    : st().hint ||
                      '以管理员身份（root）运行 kore 后点「刷新」，即可读取状态并使用一键开关。'}
                </Notice>
              </Show>

              <Show when={st().available && st().backend !== 'ufw'}>
                <Notice tone="info" title="当前后端是只读的">
                  检测到 {backendText(st().backend)}：可以查看规则，但启停与规则写入只支持 UFW。
                </Notice>
              </Show>
            </section>

            <Show when={switchEnable() !== null}>
              <section class="fw-switch-preview" aria-label="启停预览">
                <Show when={switchError()}>
                  <Notice tone="fail" title={switchEnable() ? '启用预览失败' : '停用预览失败'}>
                    {switchError()}
                  </Notice>
                </Show>
                <Show when={preview()}>
                  {(result) => (
                    <CommandPreview
                      command={result().command ?? []}
                      title={`${switchEnable() ? '一键启用' : '一键停用'}：将执行的命令（预览，尚未执行）`}
                      note={
                        switchEnable()
                          ? risky()
                            ? '高风险：SSH 端口可能未放行，启用后可能立刻断开远程连接。'
                            : '已确认 SSH 端口放行，或默认入站为放行；启用后远程连接应保持可用。'
                          : '停用会失去全机包过滤保护；确认后才执行。'
                      }
                    >
                      <Show when={switchEnable() && risky()}>
                        <Notice tone="warn" title="高风险：SSH 端口可能未放行">
                          当前默认入站为「{st().default_in || '拒绝'}」，且规则里没有确认放行 22/tcp。
                          建议先在「端口规则」放行 22/tcp，再来启用。
                        </Notice>
                        <label class="fw-check">
                          <input
                            type="checkbox"
                            checked={riskChecked()}
                            onChange={(event) => setRiskChecked(event.currentTarget.checked)}
                          />
                          <span>我确认已有其它登录方式（如服务器控制台），仍要启用</span>
                        </label>
                      </Show>
                      <div class="fw-preview-ops">
                        <button
                          type="button"
                          class={switchEnable() ? 'btn btn-primary' : 'btn fw-danger'}
                          disabled={busy() || (risky() && !riskChecked())}
                          onClick={() => void execSwitch()}
                        >
                          {busy() ? '执行中…' : switchEnable() ? '确认启用' : '确认停用'}
                        </button>
                        <button type="button" class="btn btn-ghost" disabled={busy()} onClick={resetSwitch}>
                          取消
                        </button>
                      </div>
                    </CommandPreview>
                  )}
                </Show>
              </section>
            </Show>
          </>
        )}
      </Show>
    </div>
  )
}

/** 把 ApiError / Error 归一成一行白话（错误码保留在括号里，便于排查）。 */
export function errorLine(err: unknown): string {
  if (!err) return '操作失败：原因未知'
  const e = err as ApiError
  const head = e.message || String(err)
  const hint = e.hint ? `。怎么办：${e.hint}` : '。怎么办：请点「刷新」重试，反复失败时检查管理员权限。'
  return head + hint
}
