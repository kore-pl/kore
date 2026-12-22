// 手动封禁（支持批量）+ fail2ban 封禁时长。
// 契约：ban.add { ip, confirm }（不可回滚，confirm 必须先经内核 confirm-token 端点签发）、
// config.get / config.set { bantime_s }（插件读不到 fail2ban 的 bantime，由运维填写后推算剩余时长）。
// 白名单是封禁前置门：这里先本地挡住并在提交前再读一次白名单，后端仍会硬拦。
import { Show, createEffect, createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import { useToast } from '../../components/useToast'
import { ROOT_ACTIONS, sshApi } from './api'
import { Notice, Section } from './ui'

interface BanPanelProps {
  readOnly: boolean
  readOnlyWhy: string
  onChanged: () => void
  /** 从「暴力破解统计」带过来的 IP（只预填，不自动执行不可回滚动作）。 */
  prefill: string | null
}

function parseTargets(raw: string): string[] {
  const parts = raw.split(/[\s,;\u3001\uFF0C\uFF1B]+/)
  const out: string[] = []
  for (const part of parts) {
    const ip = part.trim()
    if (ip && !out.includes(ip)) out.push(ip)
  }
  return out
}

function looksLikeIP(ip: string): boolean {
  return /^[0-9A-Fa-f:.]+$/.test(ip) && (ip.includes(':') || ip.includes('.'))
}

export default function BanPanel(props: BanPanelProps) {
  const toast = useToast()
  const [targets, setTargets] = createSignal(props.prefill ?? '')
  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal(props.prefill ? `已带入要封禁的 IP：${props.prefill}。确认后点「封禁这些 IP」。` : '')
  const [tone, setTone] = createSignal<'ok' | 'fail' | ''>('')

  createEffect(
    () => props.prefill,
    (value) => {
      if (value) {
        setTargets(value)
        setMsg(`已带入要封禁的 IP：${value}。确认后点「封禁这些 IP」。`)
        setTone('')
      }
    },
    { defer: true },
  )

  async function submitBan() {
    if (props.readOnly || busy()) return
    const ips = parseTargets(targets())
    if (!ips.length) {
      setMsg('请填一个 IP 地址（例如 203.0.113.7）')
      setTone('fail')
      return
    }
    const bad = ips.filter((ip) => !looksLikeIP(ip))
    if (bad.length) {
      setMsg('IP 格式不对：只接受纯 IPv4 / IPv6 地址（不支持网段）：' + bad.slice(0, 3).join('、'))
      setTone('fail')
      return
    }
    try {
      const whitelist = await sshApi.whitelist()
      const set = new Set((whitelist.entries ?? []).map((entry) => entry.ip))
      const blocked = ips.filter((ip) => set.has(ip))
      if (blocked.length) {
        setMsg(
          '这些 IP 在白名单里，封禁会被拒绝（防止把你自己锁在门外）：' +
            blocked.join('、') +
            '。请先到「白名单」移除，再封禁。',
        )
        setTone('fail')
        return
      }
    } catch {
      // 白名单读不到时不拦：后端仍会硬拦并给出 E_CONFLICT 原因
    }

    setBusy(true)
    let ok = 0
    const failed: string[] = []
    for (const [index, ip] of ips.entries()) {
      setMsg(`正在封禁 ${ip}（${index + 1}/${ips.length}）…`)
      setTone('')
      try {
        const token = await sshApi.confirmToken(ROOT_ACTIONS.ban)
        if (!token?.token) throw new Error('内核没有返回确认令牌')
        const result = await sshApi.banAdd(ip, token.token)
        if (result?.applied) {
          ok += 1
          if (!result.verified) failed.push(`${ip}：${result.note || '已执行，但回读未确认'}`)
        } else {
          failed.push(`${ip}：${result?.note || '没有确认到封禁结果'}`)
        }
      } catch (err) {
        const apiError = err as ApiError
        const why =
          apiError?.code === 'E_CONFLICT'
            ? '这个 IP 在白名单里，封禁被拒绝（防止把你锁在门外）——请先到「白名单」移除它'
            : apiError?.message || String(err)
        failed.push(`${ip}：${why}`)
      }
    }
    setBusy(false)
    setMsg(
      (ok ? `已封禁 ${ok} 个` : '一个都没封成功') +
        (failed.length ? `，失败 ${failed.length} 个：${failed.join('；')}` : ''),
    )
    setTone(ok ? (failed.length ? '' : 'ok') : 'fail')
    if (ok) {
      setTargets('')
      toast.success(`已封禁 ${ok} 个 IP`)
      props.onChanged()
    }
  }

  return (
    <div class="sg-ban-panel">
      <Section title="手动封禁" description="一行一个 IP，可批量；每个 IP 都先申请一次性确认令牌再提交。">
        <Show when={props.readOnly}>
          <Notice tone="warn" title="当前不能封禁">
            {props.readOnlyWhy} 需要：fail2ban 在运行 + kored 以 root 启动（提权通道）。
          </Notice>
        </Show>
        <label class="field">
          <span class="field-label">要封禁的 IP（一行一个，也接受逗号/空格分隔）</span>
          <textarea
            class="field-input sg-textarea"
            rows={3}
            maxlength={2000}
            placeholder={'203.0.113.7\n198.51.100.9'}
            autocomplete="off"
            spellcheck={false}
            value={targets()}
            onInput={(event) => setTargets(event.currentTarget.value)}
          />
        </label>
        <div class="sg-form-ops">
          <button
            type="button"
            class="btn btn-primary"
            disabled={props.readOnly || busy()}
            title={props.readOnly ? props.readOnlyWhy : undefined}
            onClick={() => void submitBan()}
          >
            {busy() ? '封禁中…' : '封禁这些 IP'}
          </button>
          <span class="sg-hint">
            封禁走内核提权通道执行 fail2ban-client；不可回滚，每个 IP 都会先申请一次性确认令牌再提交。
          </span>
        </div>
        <Show when={msg()}>
          <p class={['sg-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} aria-live="polite">
            {msg()}
          </p>
        </Show>
      </Section>

    </div>
  )
}
