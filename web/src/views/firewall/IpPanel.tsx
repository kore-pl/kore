// IP 白名单 / 黑名单与防爆破：读名单 → 校验 IP → 预览命令 → 确认执行 → 删除（同样先预览）。
// 契约：firewall.ipList / ipValidate / ipAllow / ipDeny / ipRemove / bruteSet（见插件 info.json）。
// IPv4 与 IPv6 同权：地址族由插件的 ipValidate 裁决，前端只做长度与字符集预检。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { useToast } from '../../components/useToast'
import { formatTime } from '../../utils/format'
import { firewallApi } from './api'
import type { IpRule, IpWriteResult } from './types'
import { Chip, CommandPreview, Mono, Notice, Section } from './ui'
import { errorLine } from './StatusPanel'

interface IpPanelProps {
  canWrite: boolean
  generation: number
}

interface IpPending {
  mode: 'allow' | 'deny'
  ip: string
  comment: string
  family: string
}

const PRESETS: Array<{ label: string; ip: string; comment: string }> = [
  { label: '公司内网', ip: '10.0.0.0/8', comment: '公司内网' },
  { label: '家庭内网', ip: '192.168.1.0/24', comment: '家庭内网' },
  { label: '示例 IP', ip: '203.0.113.7', comment: '示例 IP' },
  { label: '示例 IPv6', ip: '2001:db8::1', comment: '示例 IPv6' },
]

function modeText(mode: string): string {
  if (mode === 'allow') return '白名单'
  if (mode === 'deny') return '黑名单'
  return '临时封禁'
}

function modeTone(mode: string): 'ok' | 'warn' | 'na' {
  if (mode === 'allow') return 'ok'
  if (mode === 'deny') return 'warn'
  return 'na'
}

/** 前端预检：只查空值、长度与允许字符；地址族与 CIDR 由插件裁决。 */
function precheck(raw: string): string {
  const value = raw.trim()
  if (!value) return '请先填写 IP 或网段（IPv4 如 203.0.113.7、IPv6 如 2001:db8::1）'
  if (value.length > 64) return 'IP 不能超过 64 个字符，请检查是否误把备注填进了地址栏'
  if (!/^[0-9A-Fa-f:./]+$/.test(value)) {
    return 'IP 只能包含数字、字母 a-f、点、冒号与斜杠：不支持主机名或 IPv6 zone id（如 fe80::1%eth0）'
  }
  return ''
}

export default function IpPanel(props: IpPanelProps) {
  const toast = useToast()
  let disposed = false
  let seq = 0
  const [rules, setRules] = createSignal<IpRule[]>([])
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)

  const [bruteEnabled, setBruteEnabled] = createSignal(false)
  const [threshold, setThreshold] = createSignal('5')
  const [banMin, setBanMin] = createSignal('10')
  const [bruteMsg, setBruteMsg] = createSignal('')
  const [bruteBusy, setBruteBusy] = createSignal(false)

  const [ipInput, setIpInput] = createSignal('')
  const [ipComment, setIpComment] = createSignal('')
  const [ipPreview, setIpPreview] = createSignal<IpWriteResult | null>(null)
  const [ipPending, setIpPending] = createSignal<IpPending | null>(null)
  const [ipError, setIpError] = createSignal('')
  const [ipBusy, setIpBusy] = createSignal(false)

  const [removeTarget, setRemoveTarget] = createSignal<{ rule: IpRule; preview: IpWriteResult } | null>(null)
  const [removeError, setRemoveError] = createSignal('')

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await firewallApi.ipList()
      if (disposed || id !== seq) return
      setRules(result.rules ?? [])
      setBruteEnabled(!!result.brute?.enabled)
      setThreshold(String(result.brute?.threshold ?? 5))
      setBanMin(String(result.brute?.ban_min ?? 10))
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

  async function saveBrute() {
    const th = Math.trunc(Number(threshold()))
    const bm = Math.trunc(Number(banMin()))
    if (!Number.isFinite(th) || th < 1 || th > 1000) {
      setBruteMsg('失败次数须为 1–1000 的整数')
      return
    }
    if (!Number.isFinite(bm) || bm < 1 || bm > 1440) {
      setBruteMsg('封禁时长须为 1–1440 分钟')
      return
    }
    setBruteBusy(true)
    try {
      const result = await firewallApi.bruteSet(bruteEnabled(), th, bm)
      setBruteMsg(
        '已保存：' + (result.enabled ? `开启，失败 ${result.threshold} 次封禁 ${result.ban_min} 分钟` : '已关闭'),
      )
      await load()
    } catch (err) {
      setBruteMsg(errorLine(err))
    } finally {
      setBruteBusy(false)
    }
  }

  async function startAdd(mode: 'allow' | 'deny') {
    if (ipBusy()) return
    const raw = ipInput().trim()
    const pre = precheck(raw)
    if (pre) {
      setIpError(pre)
      setIpPreview(null)
      setIpPending(null)
      return
    }
    setIpError('')
    setIpPreview(null)
    setIpPending(null)
    setIpBusy(true)
    try {
      const check = await firewallApi.ipValidate(raw)
      const comment = ipComment().trim()
      const previewResult =
        mode === 'allow' ? await firewallApi.ipAllow(check.normalized, comment, true) : await firewallApi.ipDeny(check.normalized, comment, true)
      setIpPending({ mode, ip: check.normalized, comment, family: check.family })
      setIpPreview(previewResult)
    } catch (err) {
      setIpError(errorLine(err))
    } finally {
      setIpBusy(false)
    }
  }

  async function execAdd() {
    const pending = ipPending()
    if (!pending || ipBusy()) return
    if (!props.canWrite) {
      setIpError('当前没有系统管理员权限，只能预览命令；以 root 运行 kore 后才能下发。')
      return
    }
    setIpBusy(true)
    try {
      const result =
        pending.mode === 'allow'
          ? await firewallApi.ipAllow(pending.ip, pending.comment, false)
          : await firewallApi.ipDeny(pending.ip, pending.comment, false)
      toast.success(`已添加 ${pending.ip} 到${modeText(pending.mode)}` + (result.note ? `：${result.note}` : ''))
      setIpPreview(null)
      setIpPending(null)
      setIpInput('')
      setIpComment('')
      await load()
    } catch (err) {
      setIpError(errorLine(err))
    } finally {
      setIpBusy(false)
    }
  }

  async function startRemove(rule: IpRule) {
    setRemoveError('')
    try {
      const preview = await firewallApi.ipRemove(rule.id, true)
      setRemoveTarget({ rule, preview })
    } catch (err) {
      setRemoveError(errorLine(err))
    }
  }

  async function execRemove() {
    const target = removeTarget()
    if (!target || ipBusy()) return
    if (!props.canWrite) {
      setRemoveError('当前没有系统管理员权限，只能预览命令；以 root 运行 kore 后才能下发。')
      return
    }
    setIpBusy(true)
    try {
      const result = await firewallApi.ipRemove(target.rule.id, false)
      toast.success(`已移除规则 ${target.rule.ip}` + (result.note ? `：${result.note}` : ''))
      setRemoveTarget(null)
      await load()
    } catch (err) {
      setRemoveError(errorLine(err))
    } finally {
      setIpBusy(false)
    }
  }

  const columns: TableColumn<IpRule>[] = [
    { key: 'mode', label: '类型', render: (rule) => <Chip tone={modeTone(rule.mode)} label={modeText(rule.mode)} /> },
    {
      key: 'ip',
      label: 'IP / 网段',
      class: 'fw-col-mono',
      render: (rule) => (
        <span class="fw-ip-cell">
          <Mono>{rule.ip}</Mono>
          <Show when={rule.ip.includes(':')}>
            <span class="fw-badge" title="IPv6 规则：写入 allow6/deny6 集合，链规则用 ip6 saddr 匹配">
              IPv6
            </span>
          </Show>
          <Show when={rule.expired}>
            <span class="fw-badge is-warn">已过期</span>
          </Show>
        </span>
      ),
    },
    { key: 'comment', label: '备注', render: (rule) => rule.comment || '手工添加' },
    { key: 'expires_at', label: '到期', render: (rule) => (rule.expires_at ? formatTime(rule.expires_at) : '长期') },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (rule) => (
        <button
          type="button"
          class="btn fw-danger fw-btn-sm"
          disabled={ipBusy()}
          title={props.canWrite ? '从名单和防火墙规则中移除' : '需要 root 运行 kore 才能真正下发，但仍可先看预览'}
          onClick={() => void startRemove(rule)}
        >
          删除
        </button>
      ),
    },
  ]

  return (
    <div class="fw-ip-panel">
      <Section
        title="IP 白名单 / 黑名单"
        description="白名单优先于黑名单；IPv6 写入 allow6/deny6 集合。所有变更先预览命令。"
        aside={
          <>
            <span class="fw-meta-count">{loaded() ? `${rules().length} 条` : ''}</span>
            <button type="button" class="btn btn-ghost" onClick={() => void load()}>
              刷新
            </button>
          </>
        }
      >
        <div class="fw-preset-row" aria-label="常用网段预设">
          <span class="fw-hint">一键填入：</span>
          {PRESETS.map((preset) => (
            <button
              type="button"
              class="btn btn-ghost fw-preset"
              title={`填入 ${preset.ip}`}
              onClick={() => {
                setIpInput(preset.ip)
                setIpComment(preset.comment)
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div class="fw-form-grid">
          <label class="field">
            <span class="field-label">IP / 网段（必填）</span>
            <input
              class="field-input"
              maxlength={64}
              placeholder="203.0.113.7 / 10.0.0.0/8 / 2001:db8::1"
              value={ipInput()}
              onInput={(event) => setIpInput(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">备注（可选，最多 64 字符）</span>
            <input
              class="field-input"
              maxlength={64}
              placeholder="例如 公司内网"
              value={ipComment()}
              onInput={(event) => setIpComment(event.currentTarget.value)}
            />
          </label>
        </div>
        <div class="fw-form-ops">
          <button type="button" class="btn btn-primary" disabled={ipBusy()} onClick={() => void startAdd('allow')}>
            预览白名单
          </button>
          <button type="button" class="btn fw-danger-outline" disabled={ipBusy()} onClick={() => void startAdd('deny')}>
            预览黑名单
          </button>
          <span class="fw-hint">地址族与归一化值由插件校验，前端口径一致。</span>
        </div>

        <Show when={ipError()}>
          <Notice tone="fail" title="无法继续">
            {ipError()}
          </Notice>
        </Show>

        <Show when={ipPreview()}>
          {(result) => (
            <CommandPreview
              command={result().command ?? []}
              note={
                (ipPending()?.family === 'ipv6'
                  ? 'IPv6 规则：写入 allow6/deny6 集合，链规则用 ip6 saddr 匹配。'
                  : 'IPv4 规则：写入 allow4/deny4 集合，链规则用 ip saddr 匹配。') +
                (props.canWrite ? '确认后才会真正下发到防火墙。' : '当前没有系统管理员权限，只能预览。')
              }
            >
              <div class="fw-preview-ops">
                <button type="button" class="btn btn-primary" disabled={ipBusy()} onClick={() => void execAdd()}>
                  {ipBusy() ? '执行中…' : '确认执行'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost"
                  disabled={ipBusy()}
                  onClick={() => {
                    setIpPreview(null)
                    setIpPending(null)
                  }}
                >
                  取消
                </button>
              </div>
            </CommandPreview>
          )}
        </Show>

        <Show when={removeTarget()}>
          {(target) => (
            <div class="fw-remove-box">
              <CommandPreview
                command={target().preview.command ?? []}
                title={`将移除 ${target().rule.ip} 的${modeText(target().rule.mode)}规则（预览，尚未执行）`}
                note="确认后会从名单与防火墙规则中同时移除；非 root 时后端会回拒绝原因与开启方式。"
              >
                <div class="fw-preview-ops">
                  <button type="button" class="btn fw-danger" disabled={ipBusy()} onClick={() => void execRemove()}>
                    {ipBusy() ? '移除中…' : '确认移除'}
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => setRemoveTarget(null)}>
                    取消
                  </button>
                </div>
              </CommandPreview>
            </div>
          )}
        </Show>
        <Show when={removeError()}>
          <Notice tone="fail" title="移除失败">
            {removeError()}
          </Notice>
        </Show>

        <Show when={error()}>
          {(err) => (
            <ErrorState
              compact
              title="读取 IP 名单失败"
              message={err().message}
              hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
              code={err().code}
              onRetry={() => void load()}
            />
          )}
        </Show>
        <Show when={!error()}>
          <Show when={loaded()} fallback={<Loading label="正在读取 IP 名单…" />}>
            <Show
              when={rules().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="还没有 IP 规则"
                  description="可以一键填入常用网段，或在上方填写 IP 后点「预览白名单 / 黑名单」。防爆破开启后，达到失败阈值的来源 IP 会自动出现在临时封禁里。"
                  actionText="重新读取 IP 名单"
                  onAction={() => void load()}
                />
              }
            >
              <Table columns={columns} rows={rules()} class="fw-ip-table" caption="IP 名单规则" />
            </Show>
          </Show>
        </Show>
      </Section>

      <Section title="防爆破" description="登录失败达到阈值就临时封禁来源 IP；到期自动解封，无需手工清理。">
        <div class="fw-brute">
          <label class="fw-check">
            <input
              type="checkbox"
              checked={bruteEnabled()}
              onChange={(event) => setBruteEnabled(event.currentTarget.checked)}
            />
            <span>开启防爆破</span>
          </label>
          <div class="fw-form-grid fw-brute-grid">
            <label class="field">
              <span class="field-label">失败几次后封禁（1–1000）</span>
              <input
                class="field-input"
                type="number"
                min="1"
                max="1000"
                value={threshold()}
                onInput={(event) => setThreshold(event.currentTarget.value)}
              />
            </label>
            <label class="field">
              <span class="field-label">封禁时长（分钟，1–1440）</span>
              <input
                class="field-input"
                type="number"
                min="1"
                max="1440"
                value={banMin()}
                onInput={(event) => setBanMin(event.currentTarget.value)}
              />
            </label>
          </div>
          <div class="fw-form-ops">
            <button type="button" class="btn btn-primary" disabled={bruteBusy()} onClick={() => void saveBrute()}>
              {bruteBusy() ? '保存中…' : '保存防爆破设置'}
            </button>
            <span class="fw-hint">保存即生效，无需重启。</span>
          </div>
          <Show when={bruteMsg()}>
            <Notice tone={bruteMsg().startsWith('已保存') ? 'ok' : 'fail'}>{bruteMsg()}</Notice>
          </Show>
        </div>
      </Section>
    </div>
  )
}
