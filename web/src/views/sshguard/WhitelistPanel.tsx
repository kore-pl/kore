// 白名单（自保）：先讲清「谁会免于被封」，再谈封谁。
// 契约：ssh-guard.whitelist（只读）、whitelist.add / whitelist.remove（{ip, note?}，保护性配置，
// 不需要 confirm 令牌，由页面做明确提示 + 二次确认）；解封白名单里仍被封的 IP 走 ban.remove。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatTime } from '../../utils/format'
import { sshApi } from './api'
import type { LoginCandidate, WhitelistEntry, WhitelistResult } from './types'
import { Chip, Mono, Notice, Section } from './ui'

interface WhitelistPanelProps {
  readOnly: boolean
  readOnlyWhy: string
  generation: number
  onChanged: () => void
}

type PendingMode = 'add' | 'remove'
interface Pending {
  ip: string
  mode: PendingMode
  note: string
}

function looksLikeIP(value: string): boolean {
  return /^[0-9A-Fa-f:.]+$/.test(value) && (value.includes(':') || value.includes('.'))
}

export default function WhitelistPanel(props: WhitelistPanelProps) {
  let disposed = false
  let seq = 0
  const [data, setData] = createSignal<WhitelistResult | null>(null)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [pending, setPending] = createSignal<Pending | null>(null)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')
  const [busy, setBusy] = createSignal(false)
  const [manual, setManual] = createSignal('')

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await sshApi.whitelist()
      if (disposed || id !== seq) return
      setData(result)
    } catch (err) {
      if (disposed || id !== seq) return
      setError(err as ApiError)
    } finally {
      if (!disposed && id === seq) setLoaded(true)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  createEffect(
    () => props.generation,
    () => {
      void load()
    },
    { defer: true },
  )

  function ask(ip: string, mode: PendingMode, note = '') {
    setPending({ ip, mode, note })
    setMsg('')
    setTone('')
  }

  async function submit() {
    const target = pending()
    if (!target || busy()) return
    setBusy(true)
    setMsg('')
    try {
      const result =
        target.mode === 'remove'
          ? await sshApi.whitelistRemove(target.ip)
          : await sshApi.whitelistAdd(target.ip, target.note || '手动填写')
      if (result.whitelist) setData(result.whitelist)
      const action =
        target.mode === 'remove'
          ? result.removed
            ? `已从白名单移除 ${target.ip}`
            : `这个 IP 本来不在白名单里：${target.ip}`
          : result.added
            ? `已加入白名单 ${target.ip}（这个地址不会再被封禁）`
            : `这个 IP 早在白名单里：${target.ip}`
      setMsg(action + (result.note ? `；${result.note}` : ''))
      setTone(result.added || result.removed ? 'ok' : '')
      setPending(null)
      props.onChanged()
    } catch (err) {
      const apiError = err as ApiError
      setMsg(apiError.message + (apiError.hint ? `（${apiError.hint}）` : ''))
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  async function unbanLocked(ips: string[]) {
    if (!ips.length || props.readOnly || busy()) return
    setBusy(true)
    const failed: string[] = []
    let done = 0
    for (const [index, ip] of ips.entries()) {
      setMsg(`正在解封 ${ip}（${index + 1}/${ips.length}）…`)
      setTone('')
      try {
        await sshApi.banRemove(ip)
        done += 1
      } catch {
        failed.push(ip)
      }
    }
    setBusy(false)
    setMsg(
      `已解封 ${done} 个` + (failed.length ? `，失败 ${failed.length} 个：${failed.join('、')}` : ''),
    )
    setTone(done ? (failed.length ? '' : 'ok') : 'fail')
    await load()
    props.onChanged()
  }

  const candidateColumns: TableColumn<LoginCandidate>[] = [
    { key: 'ip', label: 'IP 地址', class: 'sg-col-mono', render: (item) => <Mono>{item.ip}</Mono> },
    { key: 'last_seen', label: '最后成功登录', render: (item) => formatTime(item.last_seen) },
    { key: 'success', label: '成功次数', align: 'right', render: (item) => `${item.success} 次` },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (item) => (
        <button type="button" class="btn btn-ghost sg-btn-sm" disabled={busy()} onClick={() => ask(item.ip, 'add', '最近一次成功 SSH 登录的 IP')}>
          加入白名单
        </button>
      ),
    },
  ]

  const entryColumns: TableColumn<WhitelistEntry>[] = [
    { key: 'ip', label: 'IP 地址', class: 'sg-col-mono', render: (entry) => <Mono>{entry.ip}</Mono> },
    { key: 'added_at', label: '加入时间', render: (entry) => formatTime(entry.added_at) },
    { key: 'note', label: '备注', render: (entry) => entry.note || '—' },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (entry) => (
        <button type="button" class="btn btn-ghost sg-btn-sm" disabled={busy()} onClick={() => ask(entry.ip, 'remove')}>
          移出白名单
        </button>
      ),
    },
  ]

  const entrySet = () => new Set((data()?.entries ?? []).map((entry) => entry.ip))
  const extraCandidates = () => (data()?.candidates ?? []).filter((candidate) => !entrySet().has(candidate.ip))

  return (
    <Section
      title="白名单（防止把自己封掉）"
      description="白名单按 IP 精确匹配，是封禁的前置门：命中的地址不会被封。"
      aside={
        <>
          <span class="sg-meta-count">{loaded() && data() ? `${data()?.count ?? 0} 个` : ''}</span>
          <button type="button" class="btn btn-ghost" onClick={() => void load()}>
            刷新
          </button>
        </>
      }
    >
      <Show when={error()}>
        {(err) => (
          <ErrorState
            compact
            title="读取白名单失败"
            message={err().message}
            hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
            code={err().code}
            onRetry={() => void load()}
          />
        )}
      </Show>

      <Show when={!error()}>
        <Show when={loaded()} fallback={<Loading label="正在读取白名单…" />}>
          <Show when={data()}>
            {(wl) => (
              <>
                <div class="sg-wl-top">
                  <Show
                    when={wl().current_ip}
                    fallback={
                      <>
                        <Chip tone="warn" label="读不到你的登录 IP" />
                        <p class="sg-callout-text">
                          插件读不到 SSH 登录日志（当前来源：{wl().log_source || 'none'}），没法自动认出你的 IP。
                          请在下面「手动添加」里填你自己的出口 IP。
                        </p>
                      </>
                    }
                  >
                    <Chip
                      tone={wl().current_whitelisted ? 'ok' : 'warn'}
                      label={wl().current_whitelisted ? '已在白名单' : '不在白名单'}
                    />
                    <span class="sg-cell-label">你最近一次 SSH 登录的 IP：</span>
                    <Mono class="sg-wl-ip">{wl().current_ip}</Mono>
                    <span class="sg-cell-label">
                      （最后成功登录 {wl().candidates?.length ? formatTime(wl().candidates[0]?.last_seen) : '—'}）
                    </span>
                    <Show when={!wl().current_whitelisted}>
                      <button
                        type="button"
                        class="btn btn-primary"
                        disabled={busy()}
                        onClick={() => ask(wl().current_ip ?? '', 'add', '最近一次成功 SSH 登录的 IP')}
                      >
                        把 {wl().current_ip} 加入白名单
                      </button>
                    </Show>
                  </Show>
                </div>

                <p class="sg-hint">
                  白名单按 IP 精确匹配，防的是「把自己封在门外」。上面的 IP 是按 SSH 登录日志推算的：如果你不是从这台机器
                  SSH 过来的（比如只用浏览器打开面板），请手动填你的出口 IP。
                </p>

                <Show when={(wl().banned_whitelisted ?? []).length > 0}>
                  <Notice tone="warn" title="白名单里有 IP 仍被封禁（这就是会把自己锁在门外的情况）">
                    <p>这些地址在白名单里，但 fail2ban 还封着：{wl().banned_whitelisted.join('、')}</p>
                    <button
                      type="button"
                      class="btn btn-primary"
                      disabled={props.readOnly || busy()}
                      title={props.readOnly ? props.readOnlyWhy : undefined}
                      onClick={() => void unbanLocked(wl().banned_whitelisted)}
                    >
                      解封这些 IP
                    </button>
                  </Notice>
                </Show>

                <Show when={pending()}>
                  {(target) => {
                    const adding = target().mode !== 'remove'
                    return (
                      <div class="sg-confirm" role="alertdialog" aria-label="白名单变更确认">
                        <div class="sg-confirm-title">
                          {adding ? '确定把 ' : '确定把 '}
                          <Mono>{target().ip}</Mono>
                          {adding ? ' 加入白名单？' : ' 移出白名单？'}
                        </div>
                        <p class="sg-confirm-text">
                          {adding
                            ? '加入后这个 IP 不会再被本页封禁——这是防误封自己的保护。请确认它就是你自己的出口 IP；加错了可以随时移除。'
                            : '移出后它会重新进入自动封禁范围。如果你可能从这个 IP 登录，先别移除，否则下一次误封会把你锁在门外。'}
                        </p>
                        <div class="sg-ops">
                          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
                            {busy() ? '提交中…' : adding ? '确认加入' : '确认移除'}
                          </button>
                          <button type="button" class="btn btn-ghost" disabled={busy()} onClick={() => setPending(null)}>
                            取消
                          </button>
                        </div>
                      </div>
                    )
                  }}
                </Show>

                <Show when={extraCandidates().length > 0}>
                  <span class="sg-cell-label">最近成功登录的 IP（选出你自己的那条加入）</span>
                  <Table columns={candidateColumns} rows={extraCandidates()} class="sg-wl-table" caption="登录来源候选" />
                </Show>

                <Show
                  when={(wl().entries ?? []).length > 0}
                  fallback={
                    <EmptyState
                      compact
                      title="白名单是空的"
                      description="现在一旦你的 IP 被封，就只能从别的地址进来解封。建议先把你自己正在用的 IP 加进来。"
                      actionText="加我当前的 IP"
                      onAction={() => {
                        if (wl().current_ip) ask(wl().current_ip ?? '', 'add', '最近一次成功 SSH 登录的 IP')
                      }}
                    />
                  }
                >
                  <Table columns={entryColumns} rows={wl().entries} class="sg-wl-table" caption="白名单条目" />
                </Show>

                <div class="sg-wl-form">
                  <label class="field">
                    <span class="field-label">手动添加 IP（填你自己的出口 IP）</span>
                    <input
                      class="field-input"
                      maxlength={45}
                      placeholder="203.0.113.7"
                      autocomplete="off"
                      spellcheck={false}
                      value={manual()}
                      onInput={(event) => setManual(event.currentTarget.value)}
                    />
                  </label>
                  <button
                    type="button"
                    class="btn btn-ghost"
                    onClick={() => {
                      const ip = manual().trim()
                      if (!ip) {
                        setMsg('请填一个 IP 地址（例如 203.0.113.7）')
                        setTone('fail')
                        return
                      }
                      if (!looksLikeIP(ip)) {
                        setMsg('IP 格式不对：只接受纯 IPv4 / IPv6 地址（不支持网段）')
                        setTone('fail')
                        return
                      }
                      ask(ip, 'add', '手动填写')
                    }}
                  >
                    加入白名单
                  </button>
                </div>

                <Show when={wl().note}>
                  <p class="sg-hint">{wl().note}</p>
                </Show>

                <Show when={msg()}>
                  <p class={['sg-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} aria-live="polite">
                    {msg()}
                  </p>
                </Show>
              </>
            )}
          </Show>
        </Show>
      </Show>
    </Section>
  )
}
