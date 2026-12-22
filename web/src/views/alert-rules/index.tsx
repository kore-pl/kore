// 此 key 对应旧模块 web/alert-rules.js。
// 告警规则：用户自建「CPU / 内存 / 磁盘 / 负载 超过阈值 → 产生一条站内告警」的规则。
// 功能对齐旧版：规则新建 / 编辑 / 启用停用 / 删除（二次确认）/ 测试触发 / 重新加载；
// 规则存本机 localStorage（kore:alert-rules:v1，与旧版同键同形状）；
// 测试触发复用真实端点 POST /api/v1/alerts（severity=warning、source=resource），
// 成功后回填「最近触发 / 累计次数」，并在下方「最近告警」里可核对。
// 纪律：不轮询、无定时器；异步回写前判 disposed，卸载不残留请求。
import { Show, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { apiPost, toApiError } from '../../api/client'
import { ConfirmDialog, EmptyState } from '../../components'
import RecentAlerts from './RecentAlerts'
import RuleForm from './RuleForm'
import RulesList from './RulesList'
import type { RuleBusy } from './RulesList'
import { METRIC_MAP, T, loadRules, nowIso, saveRules, uid } from './types'
import type { AlertRule, AlertView, RuleDraft } from './types'
import './alert-rules.css'

function humanError(err: unknown): string {
  const api = toApiError(err)
  if (api.status === 401 || api.status === 403) {
    return '需要管理员权限才能发送测试告警。请切换到管理员账号后重试；规则本身已保存，不受影响。'
  }
  if (api.status === 501) {
    return '告警中心后端尚未装配，测试告警发不出去。请使用完整安装版本或联系管理员；规则本身已保存。'
  }
  const base = api.message || '未知错误'
  return `测试告警发送失败：${base}。请稍后重试；规则本身已保存。`
}

/** 表单卡片外壳：标题随「新建 / 编辑」切换，内容由调用方传入。 */
function RuleFormSection(props: { editing: AlertRule | null; children: JSX.Element }) {
  return (
    <section class="panel ar-panel" aria-label={props.editing ? '编辑告警规则' : '新建告警规则'}>
      <div class="panel-head">
        <span class="panel-title">{props.editing ? '编辑告警规则' : '新建告警规则'}</span>
      </div>
      <div class="ar-panel-body">
        <p class="ar-help">
          设置一条规则：当监控项超过阈值时，Kore 会向告警中心写入一条站内告警。
        </p>
        {props.children}
      </div>
    </section>
  )
}

export default function AlertRulesView() {
  const [rules, setRules] = createSignal<AlertRule[]>(loadRules())
  const [notice, setNotice] = createSignal('')
  const [error, setError] = createSignal('')
  const [formOpen, setFormOpen] = createSignal(false)
  const [formKey, setFormKey] = createSignal(0)
  const [editing, setEditing] = createSignal<AlertRule | null>(null)
  const [confirming, setConfirming] = createSignal<AlertRule | null>(null)
  const [busy, setBusy] = createSignal<RuleBusy | null>(null)

  let disposed = false

  onSettled(() => () => {
    disposed = true
  })

  const enabledCount = () => rules().filter((rule) => rule.enabled).length

  function clearMessages(): void {
    setNotice('')
    setError('')
  }

  function persist(next: AlertRule[], okMessage: string): boolean {
    setRules(next)
    const problem = saveRules(next)
    if (problem) {
      setNotice('')
      setError(problem)
      return false
    }
    setError('')
    setNotice(okMessage)
    return true
  }

  function reload(): void {
    setRules(loadRules())
    setConfirming(null)
    clearMessages()
  }

  function openCreate(): void {
    setEditing(null)
    setFormKey((key) => key + 1)
    setFormOpen(true)
    clearMessages()
  }

  function openEdit(rule: AlertRule): void {
    setEditing(rule)
    setFormKey((key) => key + 1)
    setFormOpen(true)
    clearMessages()
  }

  function cancelForm(): void {
    setFormOpen(false)
    setEditing(null)
  }

  function saveDraft(draft: RuleDraft): void {
    const current = editing()
    if (current && !rules().some((rule) => rule.id === current.id)) {
      setError('这条规则已不存在（可能已被删除或重新加载），请关闭表单后重新创建。')
      return
    }
    const next = current
      ? rules().map((rule) => (rule.id === current.id ? { ...rule, ...draft } : rule))
      : [
          ...rules(),
          {
            id: uid(),
            ...draft,
            enabled: true,
            createdAt: nowIso(),
            lastTriggeredAt: '',
            triggerCount: 0,
          },
        ]
    const ok = persist(
      next,
      current ? '规则已更新。' : '规则已创建并默认启用，可测试触发或随时停用。',
    )
    if (ok) cancelForm()
  }

  function toggle(rule: AlertRule): void {
    const next = rules().map((item) =>
      item.id === rule.id ? { ...item, enabled: !item.enabled } : item,
    )
    persist(next, rule.enabled ? '规则已停用，暂时不会产生告警。' : '规则已启用。')
  }

  async function testTrigger(rule: AlertRule): Promise<void> {
    const metric = METRIC_MAP[rule.metric]
    setBusy({ id: rule.id, kind: 'test' })
    clearMessages()
    try {
      const record = await apiPost<AlertView>('/api/v1/alerts', {
        severity: 'warning',
        source: 'resource',
        title: `【测试】${rule.name}：${metric.label}超过阈值 ${rule.threshold}${metric.unit}`,
        detail:
          `这是「告警规则」页的测试触发，用于确认规则能产生站内告警；` +
          `规则：${rule.name}，监控项：${metric.label}，阈值：${rule.threshold}${metric.unit}。` +
          `可在本页「最近告警」核对这条记录；真实自动判断将在监控采集侧接入后生效。`,
      })
      if (disposed) return
      const next = rules().map((item) =>
        item.id === rule.id
          ? { ...item, lastTriggeredAt: nowIso(), triggerCount: item.triggerCount + 1 }
          : item,
      )
      setRules(next)
      const problem = saveRules(next)
      if (problem) {
        setError(problem)
      } else {
        setNotice(
          `测试告警已写入告警中心：${record.title || rule.name}（${record.ts || nowIso()}）。这条规则的「最近触发」已更新。`,
        )
      }
    } catch (err) {
      if (!disposed) setError(humanError(err))
    } finally {
      if (!disposed) setBusy(null)
    }
  }

  function confirmDelete(): void {
    const target = confirming()
    if (!target) return
    setConfirming(null)
    persist(
      rules().filter((rule) => rule.id !== target.id),
      '规则已删除。',
    )
    if (editing()?.id === target.id) cancelForm()
  }

  return (
    <div class="ar-view">
      <header class="ar-hero">
        <div class="ar-hero-copy">
          <p class="ar-eyebrow">监控 · 告警</p>
          <h1 class="ar-title">{T('nav.alertRules', '告警规则')}</h1>
          <p class="ar-lede">
            在这里告诉 Kore 该盯什么、盯多紧。规则保存在这台机器上；测试触发会真的往告警中心写一条告警，方便你马上验证。
          </p>
        </div>
        <div class="ar-pulse" aria-label="规则概览">
          <span class="ar-pulse-item">
            <span class="ar-pulse-dot is-info" aria-hidden="true" />
            规则 <strong>{rules().length}</strong>
          </span>
          <span class="ar-pulse-item">
            <span class="ar-pulse-dot is-ok" aria-hidden="true" />
            已启用 <strong>{enabledCount()}</strong>
          </span>
          <button type="button" class="btn btn-ghost" onClick={reload}>
            重新加载
          </button>
        </div>
      </header>

      <Show when={notice()}>
        <p class="ar-notice" role="status">
          {notice()}
        </p>
      </Show>
      <Show when={error()}>
        <div class="ar-error" role="alert">
          <span>{error()}</span>
          <button type="button" class="btn btn-ghost" onClick={() => setError('')}>
            关闭
          </button>
        </div>
      </Show>

      {/* keyed 回调必须带参：Solid 2.0 的 NonZeroParams 会把零参回调判成 never。 */}
      <Show when={formOpen() ? formKey() : 0} keyed>
        {(_key) => (
          <RuleFormSection editing={editing()}>
            <RuleForm editing={editing()} busy={false} onSave={saveDraft} onCancel={cancelForm} />
          </RuleFormSection>
        )}
      </Show>

      <section class="panel ar-panel" aria-label="我的告警规则">
        <div class="panel-head">
          <span class="panel-title">
            我的告警规则 <span class="ar-count">{rules().length}</span>
          </span>
          <div class="panel-meta actions">
            <Show when={!formOpen()}>
              <button type="button" class="btn btn-primary" onClick={openCreate}>
                新建规则
              </button>
            </Show>
          </div>
        </div>
        <Show
          when={rules().length > 0}
          fallback={
            <div class="ar-panel-body">
              <EmptyState
                title="还没有告警规则"
                description="配一条规则，Kore 就能在资源超过阈值时往告警中心写一条提醒，不用再记硬编码的数字。"
                actionText="创建第一条告警规则"
                onAction={openCreate}
              />
            </div>
          }
        >
          <RulesList
            rules={rules()}
            busy={busy()}
            onToggle={toggle}
            onEdit={openEdit}
            onTest={(rule) => void testTrigger(rule)}
            onDelete={(rule) => setConfirming(rule)}
          />
        </Show>
      </section>

      <RecentAlerts />

      <ConfirmDialog
        open={confirming() !== null}
        title="删除这条告警规则？"
        message={`将删除规则「${confirming()?.name ?? ''}」。删除后无法恢复，也不会再产生对应告警。`}
        detail="已经产生的告警历史不受影响，会保留在告警中心。"
        confirmText="确认删除"
        tone="danger"
        onConfirm={confirmDelete}
        onCancel={() => setConfirming(null)}
      />
    </div>
  )
}
