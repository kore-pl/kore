// 端口转发：本机端口 → 目标地址:端口。读列表与数据面状态，新增/删除都先预览再确认。
// 契约：firewall.forwardList / forwardAdd / forwardDelete（dry_run 预览；执行时带 confirm:'confirm'）。
// 目标校验在发请求前做本地预检，服务端（插件）仍是最终裁决者。
import { Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { useToast } from '../../components/useToast'
import { formatTime } from '../../utils/format'
import { firewallApi } from './api'
import type { ForwardParams } from './api'
import type { ForwardRule, ForwardWriteResult } from './types'
import { CommandPreview, Mono, Notice, Section } from './ui'
import { errorLine } from './StatusPanel'

interface ForwardPanelProps {
  canWrite: boolean
  generation: number
  onChanged: () => void
}

function isDottedQuad(value: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value)
  return !!match && match.slice(1).every((part) => Number(part) <= 255)
}

function parseIPv6(value: string): string | null {
  if (!value.includes(':') || !/^[0-9A-Fa-f:.]+$/.test(value)) return null
  try {
    return new URL(`http://[${value}]/`).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}

/** 目标地址本地预检：只给可操作的提示，不替后端裁决。 */
function targetProblem(raw: string, localAddrs: string[]): string {
  const value = raw.trim()
  if (!value) return '请填写目标 IP（如 10.0.0.5 / 2001:db8::5）：不支持主机名'
  if (/^127\./.test(value)) return '目标不能是本机回环地址 127.x：请填写目标机器的真实地址'
  if (value === '::1') return '目标不能是本机回环地址 ::1：请填写目标机器的真实地址'
  if (value === '0.0.0.0' || value === '::') return '目标不能是未指定地址，请填写真实地址'
  if (!value.includes(':') && !isDottedQuad(value)) return '目标必须是 IP 字面量（如 10.0.0.5），不支持主机名'
  if (value.includes(':') && value.split(':').length === 2 && value.includes('.')) {
    return '目标不要带端口（如 10.0.0.5:80），端口请填在「目标端口」里'
  }
  if (value.includes(':') && !parseIPv6(value)) return 'IPv6 地址不合法（如 2001:db8::5）'
  if (localAddrs.includes(value)) return '注意：该地址是本机地址，转发会把流量打回本机；若目标端口与本地端口相同会成环，服务端会拒绝。'
  return ''
}

function portValue(raw: string): number | null {
  const value = Number(raw)
  return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null
}

export default function ForwardPanel(props: ForwardPanelProps) {
  const toast = useToast()
  let disposed = false
  let seq = 0
  const [rules, setRules] = createSignal<ForwardRule[]>([])
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [plane, setPlane] = createSignal<{ ready: boolean; backend: string; reason?: string }>({ ready: false, backend: 'nft' })
  const [localAddrs, setLocalAddrs] = createSignal<string[]>([])

  const [localPort, setLocalPort] = createSignal('')
  const [proto, setProto] = createSignal('tcp')
  const [targetAddr, setTargetAddr] = createSignal('')
  const [targetPort, setTargetPort] = createSignal('')
  const [comment, setComment] = createSignal('')
  const [preview, setPreview] = createSignal<ForwardWriteResult | null>(null)
  const [pending, setPending] = createSignal<ForwardParams | null>(null)
  const [formError, setFormError] = createSignal('')
  const [formNotice, setFormNotice] = createSignal('')
  const [busy, setBusy] = createSignal(false)

  const [removeTarget, setRemoveTarget] = createSignal<{ rule: ForwardRule; preview: ForwardWriteResult } | null>(null)
  const [removeError, setRemoveError] = createSignal('')

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await firewallApi.forwardList()
      if (disposed || id !== seq) return
      setRules(result.rules ?? [])
      setPlane(result.data_plane ?? { ready: false, backend: 'nft' })
      setLocalAddrs(result.local_addrs ?? [])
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

  const hint = () => targetProblem(targetAddr(), localAddrs())

  async function previewAdd() {
    if (busy()) return
    const lp = portValue(localPort())
    const tp = portValue(targetPort())
    if (lp === null) {
      setFormError('本机端口必须是 1–65535 的整数')
      return
    }
    if (tp === null) {
      setFormError('目标端口必须是 1–65535 的整数')
      return
    }
    const problem = hint()
    if (problem && !problem.startsWith('注意')) {
      setFormError(problem)
      return
    }
    const params: ForwardParams = {
      local_port: lp,
      proto: proto(),
      target_addr: targetAddr().trim(),
      target_port: tp,
      comment: comment().trim(),
      dry_run: true,
    }
    setFormError('')
    setFormNotice('')
    setPreview(null)
    setPending(params)
    setBusy(true)
    try {
      const result = await firewallApi.forwardAdd(params)
      if (result.applied === false && result.note) {
        setFormNotice(result.note)
        setPending(null)
        return
      }
      setPreview(result)
    } catch (err) {
      setPending(null)
      setFormError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  async function execAdd() {
    const params = pending()
    if (!params || busy()) return
    if (!props.canWrite) {
      setFormError('当前没有系统管理员权限，只能预览命令；以 root 运行 kore 后才能下发。')
      return
    }
    setBusy(true)
    try {
      const result = await firewallApi.forwardAdd({ ...params, dry_run: false, confirm: 'confirm' })
      toast.success(result.note || '已添加端口转发')
      setPreview(null)
      setPending(null)
      setLocalPort('')
      setTargetAddr('')
      setTargetPort('')
      setComment('')
      await load()
      props.onChanged()
    } catch (err) {
      setFormError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  async function startRemove(rule: ForwardRule) {
    setRemoveError('')
    try {
      const preview = await firewallApi.forwardDelete(rule.id, true)
      setRemoveTarget({ rule, preview })
    } catch (err) {
      setRemoveError(errorLine(err))
    }
  }

  async function execRemove() {
    const target = removeTarget()
    if (!target || busy()) return
    if (!props.canWrite) {
      setRemoveError('当前没有系统管理员权限，只能预览；以 root 运行 kore 后才能删除。')
      return
    }
    setBusy(true)
    try {
      const result = await firewallApi.forwardDelete(target.rule.id, false, 'confirm')
      toast.success(result.note || `已删除转发 ${target.rule.proto}/${target.rule.local_port}`)
      setRemoveTarget(null)
      await load()
      props.onChanged()
    } catch (err) {
      setRemoveError(errorLine(err))
    } finally {
      setBusy(false)
    }
  }

  const columns: TableColumn<ForwardRule>[] = [
    { key: 'local_port', label: '本机端口', class: 'fw-col-mono', render: (rule) => <Mono>{String(rule.local_port)}</Mono> },
    { key: 'proto', label: '协议', render: (rule) => rule.proto || 'tcp' },
    {
      key: 'target',
      label: '转发到',
      class: 'fw-col-mono',
      render: (rule) => <Mono>{`${rule.target_addr}:${rule.target_port}`}</Mono>,
    },
    { key: 'comment', label: '备注', render: (rule) => rule.comment || '—' },
    { key: 'created_at', label: '创建时间', render: (rule) => formatTime(rule.created_at) },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (rule) => (
        <button type="button" class="btn fw-danger fw-btn-sm" disabled={busy()} onClick={() => void startRemove(rule)}>
          删除
        </button>
      ),
    },
  ]

  return (
    <div class="fw-forward-panel">
      <Section
        title="端口转发"
        description="把本机端口映射到另一台机器的端口（TCP/UDP）。只管理 kore 自有 nat 表，不动宿主其它转发规则。"
        aside={
          <button type="button" class="btn btn-ghost" onClick={() => void load()}>
            刷新
          </button>
        }
      >
        <Show
          when={plane().ready}
          fallback={
            <Notice tone="warn" title="端口转发当前不可执行">
              {plane().reason || '数据面未就绪：端口转发需要以 root 运行 kore，且本机有 nftables。'}
            </Notice>
          }
        >
          <Notice tone="ok" title="数据面就绪">
            规则将写入 kore 自有 nat 表（只管理 kore: 注释段），不影响宿主其它转发规则。
          </Notice>
        </Show>

        <div class="fw-form-grid">
          <label class="field">
            <span class="field-label">本机端口</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="65535"
              placeholder="8080"
              value={localPort()}
              onInput={(event) => setLocalPort(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">协议</span>
            <select class="field-input" value={proto()} onChange={(event) => setProto(event.currentTarget.value)}>
              <option value="tcp">tcp</option>
              <option value="udp">udp</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">目标 IP</span>
            <input
              class="field-input"
              maxlength={64}
              placeholder="10.0.0.5（不支持主机名）"
              value={targetAddr()}
              onInput={(event) => setTargetAddr(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span class="field-label">目标端口</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="65535"
              placeholder="80"
              value={targetPort()}
              onInput={(event) => setTargetPort(event.currentTarget.value)}
            />
          </label>
          <label class="field fw-field-wide">
            <span class="field-label">备注（可选）</span>
            <input
              class="field-input"
              maxlength={64}
              placeholder="例如 web"
              value={comment()}
              onInput={(event) => setComment(event.currentTarget.value)}
            />
          </label>
        </div>
        <Show when={hint()}>
          <p class={['fw-hint', { 'is-warn': !hint().startsWith('注意') }]}>{hint()}</p>
        </Show>
        <Show when={formError()}>
          <Notice tone="fail" title="无法继续">
            {formError()}
          </Notice>
        </Show>
        <Show when={formNotice()}>
          <Notice tone="info">{formNotice()}</Notice>
        </Show>
        <div class="fw-form-ops">
          <button type="button" class="btn btn-primary" disabled={busy() || !plane().ready} onClick={() => void previewAdd()}>
            预览命令
          </button>
          <span class="fw-hint">预览只构造命令，确认后才真正下发。</span>
        </div>

        <Show when={preview()}>
          {(result) => (
            <CommandPreview
              command={result().command ?? []}
              note="确认后才会真正下发到 kore 自有 nat 表；只管理 kore: 注释段。"
            >
              <div class="fw-preview-ops">
                <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void execAdd()}>
                  {busy() ? '执行中…' : '确认执行'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost"
                  disabled={busy()}
                  onClick={() => {
                    setPreview(null)
                    setPending(null)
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
                title={`将删除转发：本机 ${target().rule.proto}/${target().rule.local_port} → ${target().rule.target_addr}:${target().rule.target_port}`}
                note={target().preview.note || '确认后按 kore: 注释在宿主 nat 表定位并删除。'}
              >
                <Show when={removeError()}>
                  <Notice tone="fail">{removeError()}</Notice>
                </Show>
                <div class="fw-preview-ops">
                  <button type="button" class="btn fw-danger" disabled={busy()} onClick={() => void execRemove()}>
                    {busy() ? '删除中…' : '确认删除'}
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
          <Notice tone="fail" title="删除失败">
            {removeError()}
          </Notice>
        </Show>
      </Section>

      <Section
        title="当前转发规则"
        aside={<span class="fw-meta-count">{loaded() ? `${rules().length} 条` : ''}</span>}
      >
        <Show when={error()}>
          {(err) => (
            <ErrorState
              compact
              title="读取端口转发失败"
              message={err().message}
              hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
              code={err().code}
              onRetry={() => void load()}
            />
          )}
        </Show>
        <Show when={!error()}>
          <Show when={loaded()} fallback={<Loading label="正在读取端口转发…" />}>
            <Show
              when={rules().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="还没有端口转发规则"
                  description="端口转发把本机的一个端口映射到另一台机器的端口（如把公网 8080 转到内网 10.0.0.5:80）。填好上面的表单，先预览命令再确认执行。"
                  actionText="重新读取转发规则"
                  onAction={() => void load()}
                />
              }
            >
              <Table columns={columns} rows={rules()} class="fw-forward-table" caption="端口转发规则" />
            </Show>
          </Show>
        </Show>
      </Section>
    </div>
  )
}
