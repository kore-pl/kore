// 此 key 对应旧模块 web/webhook.js。
// 通知通道：Webhook / 邮件(SMTP) / 企业微信 / 钉钉 / 飞书机器人。
// 功能对齐旧版：通道列表、新建（默认不启用）、发送测试、启用停用、删除（二次确认）、
// 最近 200 条投递记录；数据只来自 /api/v1/webhook，写请求由共享 client 带 CSRF 双提交头。
// 纪律：不轮询（测试后只做一次有界刷新）、卸载即中止请求并清定时器。
import { Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { t } from '../../i18n'
import { toApiError, type ApiError } from '../../api/client'
import { formatTime } from '../../utils/format'
import {
  createChannel,
  deleteChannel,
  listChannels,
  setChannelEnabled,
  testChannel,
} from './api'
import type { ChannelDelivery, ChannelTarget, ChannelWriteBody } from './api'
import ChannelForm from './ChannelForm'
import ChannelList from './ChannelList'
import DeliveryHistory from './DeliveryHistory'
import { eventLabel } from './meta'
import './webhook.css'

type NoticeTone = 'info' | 'ok' | 'warn' | 'err'

interface Notice {
  tone: NoticeTone
  text: string
}

/** ApiError → 白话 + 下一步；错误码留在折叠区，不塞进主文案。 */
function describeError(err: unknown): string {
  const api = toApiError(err)
  if (api.status === 401 || api.status === 403) {
    return `${api.message}（写操作需要管理员会话；只读账号不能改通知通道）`
  }
  if (api.status === 501) {
    return '当前内核版本没有装配通知通道后端，这个功能暂不可用；请升级内核或使用完整安装版本。'
  }
  if (api.code === 'E_NETWORK' || api.code === 'E_TIMEOUT') {
    return `${api.message} 请确认 Kore 服务正在运行，然后重试。`
  }
  return api.hint ? `${api.message}（${api.hint}）` : api.message
}

export default function WebhookView() {
  const [targets, setTargets] = createSignal<ChannelTarget[]>([])
  const [history, setHistory] = createSignal<ChannelDelivery[]>([])
  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)
  const [busyId, setBusyId] = createSignal('')
  const [creating, setCreating] = createSignal(false)
  const [notice, setNotice] = createSignal<Notice | null>(null)
  const [confirming, setConfirming] = createSignal<ChannelTarget | null>(null)
  const [deleting, setDeleting] = createSignal(false)

  let disposed = false
  let seq = 0
  let controller: AbortController | undefined
  let reloadTimer: ReturnType<typeof setTimeout> | undefined

  const enabledCount = createMemo(() => targets().filter((target) => target.enabled).length)
  const lastDelivery = createMemo(() => {
    const list = history()
    return list.length > 0 ? list[list.length - 1] : undefined
  })

  async function load(silent = false): Promise<void> {
    const mySeq = (seq += 1)
    controller?.abort()
    const next = new AbortController()
    controller = next
    if (!silent) setLoading(true)
    setLoadError(null)
    try {
      const body = await listChannels(next.signal)
      if (disposed || mySeq !== seq) return
      setTargets(Array.isArray(body.targets) ? body.targets : [])
      setHistory(Array.isArray(body.history) ? body.history : [])
    } catch (err) {
      if (disposed || mySeq !== seq) return
      const apiError = toApiError(err)
      if (apiError.code === 'E_ABORTED') return
      setLoadError(apiError)
    } finally {
      if (!disposed && mySeq === seq) setLoading(false)
    }
  }

  /** 测试事件是异步投递：只做一次有界刷新，不轮询；卸载时清掉。 */
  function scheduleReload(): void {
    if (reloadTimer) clearTimeout(reloadTimer)
    reloadTimer = setTimeout(() => {
      reloadTimer = undefined
      void load(true)
    }, 1200)
  }

  function focusForm(): void {
    const node = document.getElementById('wh-form')
    if (!node) return
    node.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const control = node.querySelector<HTMLElement>('select, input, textarea')
    control?.focus({ preventScroll: true })
  }

  async function handleCreate(body: ChannelWriteBody): Promise<boolean> {
    setCreating(true)
    try {
      const result = await createChannel(body)
      if (disposed) return false
      setTargets((list) => [...list, result.target])
      setNotice({
        tone: 'ok',
        text: `通道「${result.target.name}」已保存，当前未启用。先发送测试确认能收到，再启用推送。`,
      })
      return true
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `保存失败：${describeError(err)}` })
      return false
    } finally {
      if (!disposed) setCreating(false)
    }
  }

  async function handleToggle(target: ChannelTarget): Promise<void> {
    if (busyId()) return
    setBusyId(target.id)
    try {
      const result = await setChannelEnabled(target.id, !target.enabled)
      if (disposed) return
      setTargets((list) => list.map((item) => (item.id === result.target.id ? result.target : item)))
      setNotice({
        tone: 'ok',
        text: target.enabled
          ? '已停用：这条通道不再发送告警。'
          : '已启用：符合条件的新告警会推送到这条通道。',
      })
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `操作失败：${describeError(err)}` })
    } finally {
      if (!disposed) setBusyId('')
    }
  }

  async function handleTest(target: ChannelTarget): Promise<void> {
    if (busyId()) return
    setBusyId(target.id)
    try {
      const result = await testChannel(target.id)
      if (disposed) return
      setNotice({
        tone: 'info',
        text: `测试事件「${eventLabel(result.event)}」已排队，结果稍后出现在投递记录里（失败会写明原因）。`,
      })
      scheduleReload()
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `测试请求失败：${describeError(err)}` })
    } finally {
      if (!disposed) setBusyId('')
    }
  }

  async function confirmDelete(): Promise<void> {
    const target = confirming()
    if (!target || deleting()) return
    setDeleting(true)
    try {
      await deleteChannel(target.id)
      if (disposed) return
      setTargets((list) => list.filter((item) => item.id !== target.id))
      setConfirming(null)
      setNotice({ tone: 'ok', text: '通道已删除，不会再向它发送任何消息。' })
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `删除失败：${describeError(err)}` })
    } finally {
      if (!disposed) setDeleting(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      seq += 1
      controller?.abort()
      if (reloadTimer) clearTimeout(reloadTimer)
    }
  })

  return (
    <div class="wh-view">
      <header class="wh-hero">
        <div class="wh-hero-copy">
          <p class="wh-eyebrow">设置 · 告警外发</p>
          <h1 class="wh-title">通知通道</h1>
          <p class="wh-lede">
            告警除了站内铃铛，还可以按你的配置推到你自己的 Webhook、邮箱或企业微信 / 钉钉 / 飞书群。
            没有启用任何通道时不会产生一条对外连接。
          </p>
        </div>
        <dl class="wh-pulse" aria-label="通知通道概览">
          <div class="wh-pulse-item">
            <dt>通道</dt>
            <dd>{targets().length}</dd>
          </div>
          <div class="wh-pulse-item">
            <dt>已启用</dt>
            <dd>{enabledCount()}</dd>
          </div>
          <div class="wh-pulse-item">
            <dt>最近投递</dt>
            <dd>{lastDelivery() ? formatTime(lastDelivery()?.at) : '暂无'}</dd>
          </div>
        </dl>
      </header>

      <aside class="wh-boundary" aria-label="数据边界说明">
        <span class="wh-boundary-dot" aria-hidden="true" />
        <div>
          <p class="wh-boundary-title">边界说明 · 你的数据你做主</p>
          <p class="wh-boundary-text">
            Kore 不主动收集任何数据；出站地址、密钥与邮箱口令都由你填写，只在告警触发或你点「发送测试」时才发一条消息。
            密钥与口令只保存在服务进程内存里，重启面板后需要重新填写；日志与投递记录只记对端主机名和结果，
            不记完整地址、请求头或口令。
          </p>
        </div>
      </aside>

      <Show when={notice()}>
        <div class={{ 'wh-notice': true, [`is-${notice()?.tone}`]: true }} role={notice()?.tone === 'err' ? 'alert' : 'status'}>
          <span class="wh-notice-text">{notice()?.text}</span>
          <button type="button" class="wh-notice-close" aria-label={t('common.dismiss')} onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      </Show>

      <Show
        when={!loadError()}
        fallback={
          <ErrorState
            title="通知通道读取失败"
            message={loadError()?.message}
            hint="请确认 Kore 服务正在运行、当前账号有查看权限，然后重试。"
            code={loadError()?.code}
            onRetry={() => void load()}
          />
        }
      >
        <Show when={!loading()} fallback={<Loading label="正在读取通知通道" />}>
          <Show
            when={targets().length > 0}
            fallback={
              <EmptyState
                title="还没有通知通道"
                description="没有通道时告警只在站内显示。添加一条后先发测试，确认能收到再启用。"
                actionText="添加第一个通道"
                onAction={focusForm}
              />
            }
          >
            <ChannelList
              targets={targets()}
              busyId={busyId()}
              onRefresh={() => void load(true)}
              onTest={(target) => void handleTest(target)}
              onToggle={(target) => void handleToggle(target)}
              onDelete={(target) => setConfirming(target)}
            />
          </Show>
          <div class="wh-grid">
            <ChannelForm busy={creating()} onSubmit={handleCreate} />
            <DeliveryHistory history={history()} />
          </div>
        </Show>
      </Show>

      <ConfirmDialog
        open={confirming() !== null}
        title="删除这条通知通道？"
        message={
          confirming()
            ? `「${confirming()?.name || confirming()?.id}」删除后将不再向它发送任何消息，包括测试事件。`
            : undefined
        }
        detail="删除不可撤销；地址与密钥不会保留。想暂时停发可以先「停用推送」。"
        confirmText="删除通道"
        tone="danger"
        busy={deleting()}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting()) setConfirming(null)
        }}
      />
    </div>
  )
}
