// 封禁名单：fail2ban 实际封禁（可解封）或日志推断的可疑 IP（不可当封禁）。
// 契约：ssh-guard.ban.list { limit }（只读）与 ban.remove { ip }（恢复性动作，无需令牌）。
// 一条记录回答四件事：谁被拦、凭什么、什么时候封的、还剩多久（读不到就说读不到）。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatTime } from '../../utils/format'
import { sshApi } from './api'
import type { BanItem } from './types'
import { Chip, Mono, Notice, Section } from './ui'

interface BansPanelProps {
  readOnly: boolean
  readOnlyWhy: string
  generation: number
  onChanged: () => void
}

function sourceText(item: BanItem): string {
  if (item.source === 'fail2ban') return 'fail2ban 封禁'
  if (item.source === 'log') return '日志推断（未真封）'
  return '未知'
}

/** 剩余秒数说成人话；null 表示读不到（插件不推测 bantime）。 */
function remainText(secs: number | null | undefined): string {
  if (secs === null || secs === undefined) return '未知（填「封禁时长」后可算）'
  const n = Number(secs)
  if (!Number.isFinite(n) || n < 0) return '未知'
  if (n === 0) return '已到时长上限，等 fail2ban 清理'
  if (n >= 86400) return `${Math.floor(n / 86400)} 天 ${Math.floor((n % 86400) / 3600)} 小时`
  if (n >= 3600) return `${Math.floor(n / 3600)} 小时 ${Math.floor((n % 3600) / 60)} 分钟`
  if (n >= 60) return `${Math.floor(n / 60)} 分钟`
  return `${n} 秒`
}

export default function BansPanel(props: BansPanelProps) {
  let disposed = false
  let seq = 0
  const [bans, setBans] = createSignal<BanItem[]>([])
  const [source, setSource] = createSignal('')
  const [note, setNote] = createSignal('')
  const [whitelisted, setWhitelisted] = createSignal(0)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [selected, setSelected] = createSignal<Record<string, boolean>>({})
  const [confirmIp, setConfirmIp] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await sshApi.banList(100)
      if (disposed || id !== seq) return
      const list = result.bans ?? []
      setBans(list)
      setSource(result.source || '')
      setNote(result.note || '')
      setWhitelisted(result.whitelisted || 0)
      // 勾选集只保留仍存在的地址（避免解封后批量按钮还记着旧 IP）
      const previous = selected()
      const keep: Record<string, boolean> = {}
      for (const item of list) if (item.address && previous[item.address]) keep[item.address] = true
      setSelected(keep)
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

  const inferredList = () => !!source() && source() !== 'fail2ban'
  const selectedIps = () => bans().filter((item) => item.address && selected()[item.address]).map((item) => item.address)

  function toggle(address: string, checked: boolean) {
    setSelected((previous) => {
      const next = { ...previous }
      if (checked) next[address] = true
      else delete next[address]
      return next
    })
  }

  async function unbanMany(ips: string[]) {
    if (!ips.length || props.readOnly || busy()) return
    setBusy(true)
    const failed: string[] = []
    let ok = 0
    for (const [index, ip] of ips.entries()) {
      setMsg(`正在解封 ${ip}（${index + 1}/${ips.length}）…`)
      setTone('')
      try {
        await sshApi.banRemove(ip)
        ok += 1
      } catch {
        failed.push(ip)
      }
    }
    setBusy(false)
    setMsg(`已解封 ${ok} 个` + (failed.length ? `，失败 ${failed.length} 个：${failed.join('；')}` : ''))
    setTone(ok ? (failed.length ? '' : 'ok') : 'fail')
    setSelected({})
    setConfirmIp('')
    await load()
    props.onChanged()
  }

  const columns: TableColumn<BanItem>[] = [
    {
      key: 'check',
      label: '',
      class: 'sg-col-check',
      render: (item) => (
        <label class="sg-checkwrap">
          <input
            type="checkbox"
            class="sg-check"
            checked={!!selected()[item.address]}
            aria-label={`选择 ${item.address}`}
            onChange={(event) => toggle(item.address, event.currentTarget.checked)}
          />
        </label>
      ),
    },
    {
      key: 'address',
      label: 'IP 地址',
      class: 'sg-col-mono',
      render: (item) => (
        <span class="sg-ip-cell">
          <Mono>{item.address || '—'}</Mono>
          <Show when={item.whitelisted}>
            <span class="sg-badge" title="该地址在白名单里却仍被封着：先去白名单一键解封">
              白名单
            </span>
          </Show>
        </span>
      ),
    },
    {
      key: 'source',
      label: '来源',
      render: (item) => (
        <Chip
          tone={item.source === 'fail2ban' ? 'warn' : 'na'}
          label={sourceText(item)}
          detail={item.source}
        />
      ),
    },
    { key: 'rule', label: '触发规则', render: (item) => item.rule || item.reason || '—' },
    {
      key: 'banned_at',
      label: '封禁时间',
      render: (item) =>
        item.banned_at ? `${formatTime(item.banned_at)}${item.banned_at_source === 'log' ? '（推断）' : ''}` : '—',
    },
    {
      key: 'remaining_s',
      label: '剩余时长',
      render: (item) => (item.source === 'fail2ban' ? remainText(item.remaining_s) : '—'),
    },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (item) => {
        const inferred = item.source !== 'fail2ban'
        if (confirmIp() === item.address) {
          return (
            <span class="sg-row-ops">
              <span class="sg-cell-label">确定解封？</span>
              <button type="button" class="btn sg-btn-sm" disabled={busy()} onClick={() => void unbanMany([item.address])}>
                确认
              </button>
              <button type="button" class="btn btn-ghost sg-btn-sm" onClick={() => setConfirmIp('')}>
                取消
              </button>
            </span>
          )
        }
        return (
          <button
            type="button"
            class="btn sg-btn-sm"
            disabled={props.readOnly || busy() || inferred}
            title={
              inferred
                ? '这是从日志推断的可疑 IP，并没有真的被封禁；需要封禁请用下方「手动封禁」'
                : props.readOnly
                  ? props.readOnlyWhy
                  : '解封后该 IP 可以重新连接'
            }
            onClick={() => setConfirmIp(item.address)}
          >
            解封
          </button>
        )
      },
    },
  ]

  return (
    <Section
      title="封禁名单"
      description="fail2ban 当前封禁与日志推断的可疑 IP；来源逐条标明，不混为一谈。"
      aside={
        <>
          <span class="sg-meta-count">{loaded() ? `${bans().length} 个` : ''}</span>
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
            title="读取封禁名单失败"
            message={err().message}
            hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
            code={err().code}
            onRetry={() => void load()}
          />
        )}
      </Show>

      <Show when={!error()}>
        <Show when={loaded()} fallback={<Loading label="正在读取封禁名单…" />}>
          <Show
            when={bans().length > 0}
            fallback={
              <EmptyState
                compact
                title="没有封禁记录"
                description={
                  props.readOnly
                    ? '自动封禁未启用时，这里不会出现新条目。'
                    : '当前没有封禁任何 IP。可以在「手动封禁」里填一个地址。'
                }
                actionText="重新读取"
                onAction={() => void load()}
              />
            }
          >
            <Show when={inferredList()}>
              <Notice tone="warn" title="下面是「可疑 IP」而不是封禁名单">
                <p>当前没有运行中的 fail2ban，插件只能从登录日志里按阈值挑出可疑来源；这些 IP 并没有被真正封禁。</p>
                <p>要真正封禁，请先启动 fail2ban，再用「手动封禁」。</p>
                <pre class="sg-cmd">sudo systemctl enable --now fail2ban</pre>
                <Show when={note()}>
                  <p>{note()}</p>
                </Show>
              </Notice>
            </Show>
            <Show when={!inferredList() && note()}>
              <p class="sg-hint">{note()}</p>
            </Show>

            <div class="sg-bulk">
              <label class="sg-checkwrap">
                <input
                  type="checkbox"
                  class="sg-check"
                  aria-label="全选当前封禁名单"
                  checked={bans().length > 0 && selectedIps().length === bans().length}
                  onChange={(event) => {
                    if (event.currentTarget.checked) {
                      const all: Record<string, boolean> = {}
                      for (const item of bans()) if (item.address) all[item.address] = true
                      setSelected(all)
                    } else {
                      setSelected({})
                    }
                  }}
                />
                <span class="sg-cell-label">全选</span>
              </label>
              <span class="sg-cell-label">
                {selectedIps().length ? `已选 ${selectedIps().length} 个` : '勾选左侧方框可批量解封'}
              </span>
              <button
                type="button"
                class="btn sg-unban"
                disabled={!selectedIps().length || props.readOnly || busy() || inferredList()}
                title={inferredList() ? '日志推断的可疑 IP 并没有真的被封禁' : props.readOnly ? props.readOnlyWhy : undefined}
                onClick={() => void unbanMany(selectedIps())}
              >
                批量解封
              </button>
            </div>

            <Table columns={columns} rows={bans()} class="sg-bans-table" caption="封禁 / 可疑 IP 清单" />

            <Show when={whitelisted() > 0}>
              <p class="sg-hint">
                名单里有 {whitelisted()} 个 IP 在白名单里却仍被封着：先去「白名单」用一键解封，否则它们下次还会被封。
              </p>
            </Show>
          </Show>
        </Show>
      </Show>

      <Show when={msg()}>
        <p class={['sg-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} aria-live="polite">
          {msg()}
        </p>
      </Show>
    </Section>
  )
}
