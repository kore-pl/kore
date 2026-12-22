// 封禁名单：waf.bans（只读）+ waf.ban / waf.unban（写，需 root-action 通道）。
// 一条记录回答四件事：谁被拦、在哪个集合、还剩多久、能做什么。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import { wafApi } from './api'
import { checkIp, failureLine, modeText, remainText, setText } from './format'
import type { NftElement } from './types'
import { ApiFailure, Chip, DataTable, Mono, Msg, Section } from './ui'

interface BansPanelProps {
  canWrite: boolean
  lockedWhy: string
  generation: number
  onChanged: () => void
}

const TTL_PRESETS: Array<{ value: number; label: string }> = [
  { value: 3600, label: '1 小时' },
  { value: 86400, label: '1 天' },
  { value: 604800, label: '7 天' },
  { value: 0, label: '永久（手动解封）' },
]

export default function BansPanel(props: BansPanelProps) {
  let disposed = false
  let seq = 0
  const [bans, setBans] = createSignal<NftElement[]>([])
  const [present, setPresent] = createSignal(false)
  const [mode, setMode] = createSignal('')
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | 'warn' | ''>('')
  const [ip, setIp] = createSignal('')
  const [ttl, setTtl] = createSignal(3600)
  const [reason, setReason] = createSignal('')
  const [unbanTarget, setUnbanTarget] = createSignal('')
  let ipInput: HTMLInputElement | undefined

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const data = await wafApi.bans()
      if (disposed || id !== seq) return
      setBans(data.bans ?? [])
      setPresent(!!data.present)
      setMode(data.mode || '')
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
    () => void load(),
    { defer: true },
  )

  async function submitBan() {
    if (!props.canWrite || busy()) return
    const value = ip().trim()
    const bad = checkIp(value)
    if (bad) {
      setMsg(bad)
      setTone('fail')
      ipInput?.focus()
      return
    }
    setBusy(true)
    setMsg(`正在封禁 ${value}…`)
    setTone('')
    try {
      const data = await wafApi.ban({
        ip: value,
        ttl_s: ttl(),
        ...(reason().trim() ? { reason: reason().trim() } : {}),
      })
      if (disposed) return
      if (data?.banned) {
        setMsg(
          `已封禁 ${data.ip || value}（${setText(data.set)}，${
            data.ttl_s ? remainText({ ip: value, set: data.set ?? '', expires_s: data.ttl_s }) : '永久'
          }）。`,
        )
        setTone('ok')
        setIp('')
        setReason('')
        props.onChanged()
      } else {
        setMsg(`没有确认到封禁结果${data?.hint ? `：${data.hint}` : '（请刷新名单核对）'}`)
        setTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setMsg(failureLine(err as ApiError, '封禁'))
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  async function unban(target: string) {
    if (!props.canWrite || busy()) return
    setBusy(true)
    setMsg(`正在解封 ${target}…`)
    setTone('')
    try {
      const data = await wafApi.unban(target)
      if (disposed) return
      setMsg(data?.removed ? `已解封 ${target}。` : `${target} 本来就不在封禁名单里。`)
      setTone('ok')
      setUnbanTarget('')
      props.onChanged()
    } catch (err) {
      if (disposed) return
      setMsg(failureLine(err as ApiError, '解封'))
      setTone('fail')
    } finally {
      setBusy(false)
      setUnbanTarget('')
    }
  }

  const columns = [
    {
      key: 'ip',
      label: 'IP 地址',
      class: 'waf-col-mono',
      render: (item: NftElement) => <Mono>{item.ip}</Mono>,
    },
    {
      key: 'set',
      label: '所属集合',
      render: (item: NftElement) => setText(item.set),
    },
    {
      key: 'remain',
      label: '剩余时间',
      render: (item: NftElement) =>
        item.expires_s ? remainText(item) : item.timeout_s ? '即将到期' : '永久',
    },
    {
      key: 'ops',
      label: '操作',
      class: 'waf-col-ops',
      render: (item: NftElement) => (
        <button
          type="button"
          class="btn waf-btn-sm"
          disabled={!props.canWrite || busy()}
          title={props.canWrite ? '把这个地址从封禁集合移除' : props.lockedWhy}
          onClick={() => setUnbanTarget(item.ip)}
        >
          解封
        </button>
      ),
    },
  ]

  return (
    <div class="waf-bans">
      <Section
        title="封禁名单"
        description="来自 kore 自有的 nft 封禁集合（IPv4 / IPv6 分开），不影响宿主已有防火墙规则。"
        aside={
          <>
            <span class="waf-meta">{loaded() ? `${bans().length} 个` : ''}</span>
            <Chip
              tone={present() ? 'ok' : 'warn'}
              label={present() ? `数据面：${modeText(mode())}` : '数据面未初始化'}
            />
            <button type="button" class="btn btn-ghost" onClick={() => void load()}>
              刷新
            </button>
          </>
        }
      >
        <Show when={!props.canWrite}>
          <p class="waf-hint">{props.lockedWhy}（名单仍可查看）</p>
        </Show>
        <Show when={!loaded() && !error()}>
          <Loading label="正在读取封禁名单…" />
        </Show>
        <Show when={error()}>
          {(err) => <ApiFailure err={err()} verb="读取封禁名单" onRetry={() => void load()} />}
        </Show>
        <Show when={loaded() && !error()}>
          <Show
            when={bans().length > 0}
            fallback={
              <EmptyState
                compact
                title="还没有封禁任何 IP"
                description="在下面「添加封禁」填一个地址即可；封禁会写进 kore 自有的 nft 集合。"
                actionText="去添加封禁"
                onAction={() => ipInput?.focus()}
              />
            }
          >
            <DataTable columns={columns} rows={bans()} />
          </Show>
        </Show>
        <Show when={msg()}>
          <Msg text={msg()} tone={tone()} />
        </Show>
      </Section>

      <Section title="添加封禁" description="封禁写进 kore 自有的 nft 集合，不影响宿主已有防火墙规则。">
        <div class="waf-form-grid">
          <Field label="IP 地址" help="IPv4 / IPv6 地址或网段，如 203.0.113.7、2001:db8::/32">
            {(control) => (
              <input
                {...control}
                ref={(el) => (ipInput = el)}
                class="field-input"
                type="text"
                autocomplete="off"
                maxlength={64}
                placeholder="203.0.113.7 或 203.0.113.0/24"
                value={ip()}
                disabled={!props.canWrite || busy()}
                onInput={(event) => setIp(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="封禁时长" help="到期自动解封；永久封禁需要手动解封">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={String(ttl())}
                disabled={!props.canWrite || busy()}
                onChange={(event) => setTtl(Number(event.currentTarget.value))}
              >
                {TTL_PRESETS.map((preset) => (
                  <option value={String(preset.value)}>{preset.label}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="原因（可选）" help="只做记录，不会执行任何命令">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                maxlength={200}
                placeholder="例如：扫描器 / 暴力破解（可留空）"
                value={reason()}
                disabled={!props.canWrite || busy()}
                onInput={(event) => setReason(event.currentTarget.value)}
              />
            )}
          </Field>
        </div>
        <div class="waf-form-ops">
          <button
            type="button"
            class="btn btn-primary"
            disabled={!props.canWrite || busy()}
            title={props.canWrite ? undefined : props.lockedWhy}
            onClick={() => void submitBan()}
          >
            {busy() ? '处理中…' : '封禁这个 IP'}
          </button>
          <Show when={!props.canWrite}>
            <span class="waf-hint">当前没有可用的提权通道：表单已禁用，仍可查看状态与名单。</span>
          </Show>
        </div>
      </Section>

      <ConfirmDialog
        open={unbanTarget() !== ''}
        title={`解封 ${unbanTarget()}？`}
        message="解封只是把这个地址从封禁集合移除，之后仍可再次封禁；不会改动宿主已有的防火墙规则。"
        confirmText="确认解封"
        busy={busy()}
        onConfirm={() => void unban(unbanTarget())}
        onCancel={() => {
          if (!busy()) setUnbanTarget('')
        }}
      />
    </div>
  )
}
