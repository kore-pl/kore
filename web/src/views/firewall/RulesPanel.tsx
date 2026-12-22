// 端口规则：读取规则表 → 新增（预览 → 确认）→ 删除（预览 → 确认）。
// 契约：firewall.rules、firewall.allowPort / denyPort、firewall.deleteRule（均支持 dry_run）。
// available=false 时只保留只读展示，写按钮禁用并说明需要什么，不伪造成功。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { useToast } from '../../components/useToast'
import { firewallApi } from './api'
import type { RuleWriteParams } from './api'
import type { FirewallRule, WriteResult } from './types'
import { Chip, CommandPreview, Mono, Notice, Section } from './ui'
import { errorLine } from './StatusPanel'

interface RulesPanelProps {
  canWrite: boolean
  backend: string
  generation: number
  onChanged: () => void
}

function actionTone(action: string): 'ok' | 'warn' | 'na' {
  if (action === 'allow') return 'ok'
  if (action === 'deny' || action === 'reject') return 'warn'
  return 'na'
}

function actionText(action: string): string {
  if (action === 'allow') return '放行'
  if (action === 'deny') return '拒绝'
  if (action === 'reject') return '拒绝（回应）'
  return action || '—'
}

export default function RulesPanel(props: RulesPanelProps) {
  const toast = useToast()
  let disposed = false
  let seq = 0
  const [rules, setRules] = createSignal<FirewallRule[]>([])
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)

  // 新增表单
  const [action, setAction] = createSignal('allow')
  const [port, setPort] = createSignal('')
  const [proto, setProto] = createSignal('tcp')
  const [from, setFrom] = createSignal('any')
  const [comment, setComment] = createSignal('')
  const [preview, setPreview] = createSignal<WriteResult | null>(null)
  const [pending, setPending] = createSignal<RuleWriteParams | null>(null)
  const [pendingMethod, setPendingMethod] = createSignal<'allow' | 'deny'>('allow')
  const [formError, setFormError] = createSignal('')
  const [formBusy, setFormBusy] = createSignal(false)

  // 删除确认
  const [deleteTarget, setDeleteTarget] = createSignal<FirewallRule | null>(null)
  const [deletePreview, setDeletePreview] = createSignal<WriteResult | null>(null)
  const [deleteError, setDeleteError] = createSignal('')
  const [deleteBusy, setDeleteBusy] = createSignal(false)

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await firewallApi.rules()
      if (disposed || id !== seq) return
      setRules(result.rules ?? [])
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

  const portNumber = () => {
    const value = Number(port())
    return Number.isInteger(value) && value >= 1 && value <= 65535 ? value : null
  }

  const sshWarning = () => {
    const value = portNumber()
    if (value !== 22) return ''
    return action() === 'deny'
      ? '22 是 SSH 端口：拒绝它会让远程连接立刻断开，插件会拦下这个操作。'
      : '22 是 SSH 端口：放行它通常是你远程管理服务器所需的第一条规则。'
  }

  async function previewRule() {
    const value = portNumber()
    if (value === null) {
      setFormError('端口必须是 1–65535 的整数')
      setPreview(null)
      return
    }
    if (action() === 'deny' && value === 22) {
      setFormError('屏蔽 SSH 端口会导致无法连接服务器，系统会阻止此操作；请改用其它端口或先放行新 SSH 端口。')
      setPreview(null)
      return
    }
    const params: RuleWriteParams = {
      port: value,
      proto: proto(),
      from: from().trim() || 'any',
      dry_run: true,
    }
    if (action() === 'allow') params.comment = comment().trim()
    setFormError('')
    setPreview(null)
    setPending({ ...params, dry_run: false })
    setPendingMethod(action() === 'allow' ? 'allow' : 'deny')
    try {
      const result = action() === 'allow' ? await firewallApi.allowPort(params) : await firewallApi.denyPort(params)
      setPreview(result)
    } catch (err) {
      setPending(null)
      setFormError(errorLine(err))
    }
  }

  async function execRule() {
    const params = pending()
    if (!params || formBusy() || !props.canWrite) return
    setFormBusy(true)
    try {
      const result = pendingMethod() === 'allow' ? await firewallApi.allowPort(params) : await firewallApi.denyPort(params)
      toast.success('已执行：' + (result.command?.join(' ') || '规则已生效'))
      setPreview(null)
      setPending(null)
      setPort('')
      setComment('')
      await load()
      props.onChanged()
    } catch (err) {
      setFormError(errorLine(err))
    } finally {
      setFormBusy(false)
    }
  }

  async function startDelete(rule: FirewallRule) {
    if (!props.canWrite) return
    setDeleteTarget(rule)
    setDeletePreview(null)
    setDeleteError('')
    try {
      const result = await firewallApi.deleteRule(rule.index, true)
      setDeletePreview(result)
    } catch (err) {
      setDeleteError(errorLine(err))
    }
  }

  async function execDelete() {
    const rule = deleteTarget()
    if (!rule || deleteBusy() || !props.canWrite) return
    setDeleteBusy(true)
    try {
      const result = await firewallApi.deleteRule(rule.index, false)
      toast.success(`已删除规则 #${rule.index}` + (result.command?.length ? `：${result.command.join(' ')}` : ''))
      setDeleteTarget(null)
      setDeletePreview(null)
      await load()
      props.onChanged()
    } catch (err) {
      setDeleteError(errorLine(err))
    } finally {
      setDeleteBusy(false)
    }
  }

  const columns: TableColumn<FirewallRule>[] = [
    { key: 'index', label: '编号', class: 'fw-col-index', render: (rule) => <span class="fw-rule-index">#{rule.index}</span> },
    {
      key: 'action',
      label: '动作',
      render: (rule) => <Chip tone={actionTone(rule.action)} label={actionText(rule.action)} detail={rule.action} />,
    },
    { key: 'direction', label: '方向', render: (rule) => rule.direction || 'in' },
    { key: 'proto', label: '协议', render: (rule) => rule.proto || 'any' },
    {
      key: 'port',
      label: '端口',
      class: 'fw-col-mono',
      render: (rule) => <Mono>{rule.port === '' || rule.port === null ? 'any' : String(rule.port)}</Mono>,
    },
    { key: 'from', label: '来源', class: 'fw-col-mono', render: (rule) => rule.from || '0.0.0.0/0' },
    { key: 'comment', label: '备注', render: (rule) => rule.comment || '—' },
    {
      key: 'ops',
      label: '操作',
      align: 'right',
      render: (rule) => (
        <button
          type="button"
          class="btn fw-danger fw-btn-sm"
          disabled={!props.canWrite}
          title={props.canWrite ? '先预览命令，确认后再删除' : '需要系统管理员权限'}
          onClick={() => void startDelete(rule)}
        >
          删除
        </button>
      ),
    },
  ]

  return (
    <div class="fw-rules-panel">
      <Section
        title="当前规则"
        description={props.backend === 'ufw' ? 'UFW 规则表（编号即删除时使用的编号）。' : '只读：当前后端不支持写入。'}
        aside={
          <>
            <span class="fw-meta-count">{loaded() ? `${rules().length} 条` : ''}</span>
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
              title="读取规则失败"
              message={err().message}
              hint={err().hint ?? '请确认服务在运行，或稍后重试。'}
              code={err().code}
              onRetry={() => void load()}
            />
          )}
        </Show>
        <Show when={!error()}>
          <Show when={loaded()} fallback={<Loading label="正在读取规则…" />}>
            <Show
              when={rules().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="当前没有防火墙规则"
                  description="可能是规则被清空，或防火墙还没初始化。重新读取可确认；也可以在下面添加第一条规则。"
                  actionText="重新读取规则"
                  onAction={() => void load()}
                />
              }
            >
              <Table columns={columns} rows={rules()} class="fw-rules-table" caption="防火墙规则（按编号）" />
            </Show>
          </Show>
        </Show>
      </Section>

      <Section
        title="添加规则"
        description="先预览真实命令，确认后才执行。"
        aside={<Chip tone={props.canWrite ? 'ok' : 'warn'} label={props.canWrite ? '可写' : '只读'} />}
      >
        <div class="fw-form-grid">
          <label class="field">
            <span class="field-label">动作</span>
            <select class="field-input" value={action()} onChange={(event) => setAction(event.currentTarget.value)}>
              <option value="allow">放行 (allow)</option>
              <option value="deny">拒绝 (deny)</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label">端口</span>
            <input
              class="field-input"
              type="number"
              min="1"
              max="65535"
              placeholder="例如 18080"
              value={port()}
              onInput={(event) => setPort(event.currentTarget.value)}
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
            <span class="field-label">来源</span>
            <input
              class="field-input"
              placeholder="any / 10.0.0.0/8"
              value={from()}
              onInput={(event) => setFrom(event.currentTarget.value)}
            />
          </label>
          <Show when={action() === 'allow'}>
            <label class="field fw-field-wide">
              <span class="field-label">备注（可选，最多 64 字符）</span>
              <input
                class="field-input"
                maxlength={64}
                placeholder="例如 kore-web"
                value={comment()}
                onInput={(event) => setComment(event.currentTarget.value)}
              />
            </label>
          </Show>
        </div>
        <Show when={sshWarning()}>
          <Notice tone={action() === 'deny' ? 'fail' : 'info'}>{sshWarning()}</Notice>
        </Show>
        <Show when={formError()}>
          <Notice tone="fail" title="无法预览或执行">
            {formError()}
          </Notice>
        </Show>
        <div class="fw-form-ops">
          <button
            type="button"
            class="btn btn-primary"
            disabled={!props.canWrite}
            title={props.canWrite ? '只构造命令，不会执行' : '需要系统管理员权限'}
            onClick={() => void previewRule()}
          >
            预览命令
          </button>
          <span class="fw-hint">预览只构造命令，确认后才真正执行。</span>
        </div>
        <Show when={preview()}>
          {(result) => (
            <CommandPreview
              command={result().command ?? []}
              note={props.canWrite ? '确认后立即执行；如果执行被拒绝，原因会显示在这里。' : '当前没有系统管理员权限，只能预览。'}
            >
              <div class="fw-preview-ops">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!props.canWrite || formBusy()}
                  onClick={() => void execRule()}
                >
                  {formBusy() ? '执行中…' : '确认执行'}
                </button>
                <button
                  type="button"
                  class="btn btn-ghost"
                  disabled={formBusy()}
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
      </Section>

      <Show when={deleteTarget()}>
        {(rule) => (
          <Section
            title={`删除规则 #${rule().index}`}
            description={`${actionText(rule().action)} ${rule().direction || 'in'} ${rule().proto || 'any'}/${rule().port === '' ? 'any' : rule().port}，来源 ${rule().from || '0.0.0.0/0'}`}
          >
            <Show when={deleteError()}>
              <Notice tone="fail" title="删除失败">
                {deleteError()}
              </Notice>
            </Show>
            <Show
              when={deletePreview()}
              fallback={
                <Show when={!deleteError()}>
                  <Loading inline label="正在生成删除预览…" />
                </Show>
              }
            >
              {(previewResult) => (
                <CommandPreview
                  command={previewResult().command ?? []}
                  note={props.canWrite ? '预览模式，确认后执行删除；SSH 放行规则会被防火墙工具拒绝。' : '当前没有系统管理员权限，只能预览。'}
                >
                  <div class="fw-preview-ops">
                    <button
                      type="button"
                      class="btn fw-danger"
                      disabled={!props.canWrite || deleteBusy()}
                      onClick={() => void execDelete()}
                    >
                      {deleteBusy() ? '删除中…' : '确认删除'}
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost"
                      disabled={deleteBusy()}
                      onClick={() => {
                        setDeleteTarget(null)
                        setDeletePreview(null)
                        setDeleteError('')
                      }}
                    >
                      取消
                    </button>
                  </div>
                </CommandPreview>
              )}
            </Show>
          </Section>
        )}
      </Show>
    </div>
  )
}
