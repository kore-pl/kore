// 此 key 对应旧模块 web/user-center.js。
// 账户中心：先回答「我的账号现在安全吗」，再给下一步动作。
// 功能对齐旧版：账户总览六卡、活跃会话（单个踢 / 一键全踢）、最近登录记录（异常标记）、
// 改口令（内联弹层 + 强度提示）、退出登录；安全选项（两步验证 / API 令牌 / 登录网络限制）
// 旧版在「设置 → 安全」，新信息架构里收口到本页。
// 纪律：不轮询；进入或手动刷新时取一次；卸载即中止请求。
import { Show, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { t } from '../../i18n'
import { toApiError, type ApiError } from '../../api/client'
import { logout } from '../../store/auth'
import {
  fetchLoginRecords,
  fetchOverview,
  fetchSecurityStatus,
  fetchSession,
  fetchSessions,
  revokeOtherSessions,
  revokeSession,
} from './api'
import type {
  LoginRecord,
  SecurityOverview,
  SecurityStatus,
  SessionBody,
  SessionView,
} from './api'
import LoginRecordsSection from './LoginRecordsSection'
import OverviewCards from './OverviewCards'
import PasswordDialog from './PasswordDialog'
import SecuritySection from './SecuritySection'
import SessionsSection from './SessionsSection'
import UcIcon from './icons'
import './user-center.css'

type NoticeTone = 'info' | 'ok' | 'warn' | 'err'

interface Notice {
  tone: NoticeTone
  text: string
}

/** 安全选项失败时的白话说明：501 是「没启用」，不是网络错误。 */
function securityErrorMessage(api: ApiError): string {
  if (api.status === 501) return '当前服务没有启用账户安全功能，安全选项暂不可用；其它账户信息仍可查看。'
  if (api.status === 401 || api.status === 403) return `${api.message}（安全选项需要管理员会话）`
  return api.message
}

function jumpTo(id: string): void {
  const node = document.getElementById(id)
  if (!node) return
  node.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export default function UserCenterView() {
  const [overview, setOverview] = createSignal<SecurityOverview | null>(null)
  const [sessions, setSessions] = createSignal<SessionView[]>([])
  const [sessionsError, setSessionsError] = createSignal('')
  const [records, setRecords] = createSignal<LoginRecord[]>([])
  const [recordsError, setRecordsError] = createSignal('')
  const [ipMasked, setIpMasked] = createSignal(true)
  const [sessionBody, setSessionBody] = createSignal<SessionBody | null>(null)
  const [securityStatus, setSecurityStatus] = createSignal<SecurityStatus | null>(null)
  const [securityError, setSecurityError] = createSignal('')

  const [loading, setLoading] = createSignal(true)
  const [loadError, setLoadError] = createSignal<ApiError | null>(null)
  const [notice, setNotice] = createSignal<Notice | null>(null)
  const [busySessionId, setBusySessionId] = createSignal('')
  const [revokingOthers, setRevokingOthers] = createSignal(false)
  const [passwordOpen, setPasswordOpen] = createSignal(false)
  const [logoutOpen, setLogoutOpen] = createSignal(false)
  const [logoutBusy, setLogoutBusy] = createSignal(false)

  let disposed = false
  let seq = 0
  let controller: AbortController | undefined

  /** 一句结论：异常登录 > 未开 2FA > 口令偏弱 > 正常。 */
  const verdict = createMemo<{ tone: NoticeTone; text: string }>(() => {
    const ov = overview()
    if (!ov) return { tone: 'info', text: '正在读取账户安全状态…' }
    if (ov.login.suspicious) return { tone: 'warn', text: '最近登录有异常标记，建议先看登录记录' }
    if (!ov.twoFactor.enabled) return { tone: 'warn', text: '还没开启两步验证，建议开启' }
    if (ov.password.score < 2) return { tone: 'warn', text: '口令强度偏弱，建议尽快更换' }
    if ((ov.sessions.active || 0) > 1) return { tone: 'info', text: '有多处活跃登录，不是自己的就踢掉' }
    return { tone: 'ok', text: '未发现明显异常' }
  })

  async function loadAll(silent = false): Promise<void> {
    const mySeq = (seq += 1)
    controller?.abort()
    const next = new AbortController()
    controller = next
    if (!silent) setLoading(true)
    setLoadError(null)
    const fresh = () => !disposed && mySeq === seq
    const guard = (err: unknown): ApiError | null => {
      const api = toApiError(err)
      return api.code === 'E_ABORTED' ? null : api
    }

    const tasks: Promise<void>[] = [
      fetchOverview(next.signal).then(
        (value) => {
          if (fresh()) setOverview(value)
        },
        (err) => {
          const api = guard(err)
          if (api && fresh()) setLoadError(api)
        },
      ),
      fetchSessions(next.signal).then(
        (value) => {
          if (!fresh()) return
          setSessions(Array.isArray(value.sessions) ? value.sessions : [])
          setSessionsError('')
        },
        (err) => {
          const api = guard(err)
          if (api && fresh()) setSessionsError(api.message)
        },
      ),
      fetchLoginRecords(next.signal).then(
        (value) => {
          if (!fresh()) return
          setRecords(Array.isArray(value.records) ? value.records : [])
          setIpMasked(value.ipMasked !== false)
          setRecordsError('')
        },
        (err) => {
          const api = guard(err)
          if (api && fresh()) setRecordsError(api.message)
        },
      ),
      fetchSession(next.signal).then(
        (value) => {
          if (fresh()) setSessionBody(value)
        },
        () => {
          // 会话到期时间只是增强信息，失败不打扰。
        },
      ),
      fetchSecurityStatus(next.signal).then(
        (value) => {
          if (!fresh()) return
          setSecurityStatus(value)
          setSecurityError('')
        },
        (err) => {
          const api = guard(err)
          if (!api || !fresh()) return
          setSecurityStatus(null)
          setSecurityError(securityErrorMessage(api))
        },
      ),
    ]
    await Promise.all(tasks)
    if (fresh()) setLoading(false)
  }

  async function handleRevoke(session: SessionView): Promise<void> {
    if (busySessionId()) return
    setBusySessionId(session.id)
    try {
      const result = await revokeSession(session.id)
      if (disposed) return
      setNotice({
        tone: 'ok',
        text: result.revoked
          ? '该会话已踢下线，那台设备下次操作需要重新登录。'
          : '这条会话已不存在（可能已过期或被别处踢掉），列表已刷新。',
      })
      await loadAll(true)
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `踢下线失败：${toApiError(err).message}` })
    } finally {
      if (!disposed) setBusySessionId('')
    }
  }

  async function handleRevokeOthers(): Promise<void> {
    if (revokingOthers()) return
    setRevokingOthers(true)
    try {
      const result = await revokeOtherSessions()
      if (disposed) return
      setNotice({
        tone: 'ok',
        text: result.revoked > 0 ? `已踢下线 ${result.revoked} 处其它登录。` : '没有其它登录需要踢下线。',
      })
      await loadAll(true)
    } catch (err) {
      if (!disposed) setNotice({ tone: 'err', text: `一键全踢失败：${toApiError(err).message}` })
    } finally {
      if (!disposed) setRevokingOthers(false)
    }
  }

  async function doLogout(): Promise<void> {
    if (logoutBusy()) return
    setLogoutBusy(true)
    await logout()
    // 会话清空后 App 切回登录页，本视图随之卸载；失败也已在 store 内降级清本地态。
  }

  onSettled(() => {
    void loadAll()
    return () => {
      disposed = true
      seq += 1
      controller?.abort()
    }
  })

  return (
    <div class="uc-view">
      <header class="uc-hero">
        <div class="uc-hero-copy">
          <p class="uc-eyebrow">设置 · 账户与安全</p>
          <h1 class="uc-title">账户中心</h1>
          <p class="uc-lede">
            这里回答一个问题：我的管理账号现在安全吗。口令、两步验证、API 令牌、登录白名单、
            活跃会话与登录记录都在这一页；改口令和踢下线也在这里完成。
          </p>
        </div>
        <div class="uc-hero-ops">
          <span class={`uc-verdict is-${verdict().tone}`} role="status">
            <span class="uc-verdict-dot" aria-hidden="true" />
            {verdict().text}
          </span>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={loading()}
            onClick={() => void loadAll()}
          >
            <UcIcon name="refresh" size={14} /> 刷新
          </button>
          <button type="button" class="btn btn-primary" onClick={() => setPasswordOpen(true)}>
            改口令
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => setLogoutOpen(true)}>
            <UcIcon name="logout" size={14} /> 退出登录
          </button>
        </div>
      </header>

      <Show when={notice()}>
        <div
          class={{ 'uc-notice': true, [`is-${notice()?.tone}`]: true }}
          role={notice()?.tone === 'err' ? 'alert' : 'status'}
        >
          <span class="uc-notice-text">{notice()?.text}</span>
          <button type="button" class="uc-notice-close" aria-label={t('common.dismiss')} onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      </Show>

      <Show when={!loading()} fallback={<Loading label="正在读取账户安全状态" />}>
        <Show
          when={!loadError()}
          fallback={
            <ErrorState
              title="账户安全状态读取失败"
              message={loadError()?.message}
              hint="请确认 Kore 服务正在运行、当前账号有查看权限，然后重试；如果刚改过口令，请重新登录。"
              code={loadError()?.code}
              onRetry={() => void loadAll()}
            />
          }
        >
          <Show when={!overview()}>
            <EmptyState
              title="账户总览暂时没有数据"
              description="服务没有返回账户安全总览，下面的会话与登录记录仍可查看；重新读取一次通常就能恢复。"
              actionText="重新读取"
              onAction={() => void loadAll()}
            />
          </Show>

          <OverviewCards
            overview={overview()}
            onPassword={() => setPasswordOpen(true)}
            onSessions={() => jumpTo('uc-sessions')}
            onRecords={() => jumpTo('uc-login-records')}
            onSecurity={() => jumpTo('uc-security-options')}
            onTokens={() => jumpTo('uc-tokens')}
          />

          <SessionsSection
            sessions={sessions()}
            error={sessionsError()}
            sessionExpiresAt={sessionBody()?.expires_at ?? ''}
            busyId={busySessionId()}
            revokingOthers={revokingOthers()}
            onRevoke={(session) => void handleRevoke(session)}
            onRevokeOthers={() => void handleRevokeOthers()}
            onReload={() => void loadAll(true)}
          />

          <LoginRecordsSection
            records={records()}
            error={recordsError()}
            ipMasked={ipMasked()}
            onReload={() => void loadAll(true)}
            onOpenAudit={() => {
              window.location.hash = '#/settings/settings'
            }}
          />

          <SecuritySection
            status={securityStatus()}
            statusError={securityError()}
            overview={overview()}
            onChanged={() => void loadAll(true)}
          />
        </Show>
      </Show>

      <PasswordDialog open={passwordOpen()} onClose={() => setPasswordOpen(false)} />

      <ConfirmDialog
        open={logoutOpen()}
        title="确定退出 Kore 控制台？"
        message="退出后将清除本机会话并回到登录页；未提交的表单内容不会保留。"
        confirmText="确定退出"
        busy={logoutBusy()}
        onConfirm={() => void doLogout()}
        onCancel={() => {
          if (!logoutBusy()) setLogoutOpen(false)
        }}
      />
    </div>
  )
}
