// 账户状态总览：六张卡回答「我的账号现在安全吗」。
// 数据全部来自 GET /api/v1/security/overview；值缺失时显示「未评估 / 未知」，不伪造安全状态。
import { For, Show, createMemo } from 'solid-js'
import type { SecurityOverview } from './api'
import UcIcon from './icons'
import type { UcIconName } from './icons'
import { fmtAgo, fmtTime, type Tone } from './meta'

interface CardSpec {
  id: string
  icon: UcIconName
  title: string
  value: string
  tone: Tone
  rows: [string, string][]
  actionLabel?: string
  onAction?: () => void
}

export interface OverviewCardsProps {
  overview: SecurityOverview | null
  onPassword: () => void
  onSessions: () => void
  onRecords: () => void
  onSecurity: () => void
  onTokens: () => void
}

function toneClass(tone: Tone): string {
  return `is-${tone}`
}

function StatCard(props: { spec: CardSpec }) {
  return (
    <article class="uc-card" aria-labelledby={`uc-card-${props.spec.id}`}>
      <div class="uc-card-head">
        <span class="uc-card-icon" aria-hidden="true">
          <UcIcon name={props.spec.icon} />
        </span>
        <h2 class="uc-card-title" id={`uc-card-${props.spec.id}`}>
          {props.spec.title}
        </h2>
        <span class={`uc-card-value ${toneClass(props.spec.tone)}`}>{props.spec.value}</span>
      </div>
      <dl class="uc-card-rows">
        <For each={props.spec.rows}>
          {([label, value]) => (
            <div class="uc-card-row">
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          )}
        </For>
      </dl>
      <Show when={props.spec.actionLabel && props.spec.onAction}>
        <div class="uc-card-foot">
          <button type="button" class="btn btn-ghost" onClick={() => props.spec.onAction?.()}>
            {props.spec.actionLabel}
          </button>
        </div>
      </Show>
    </article>
  )
}

export default function OverviewCards(props: OverviewCardsProps) {
  const cards = createMemo<CardSpec[]>(() => {
    const ov = props.overview
    if (!ov) return []
    const pw = ov.password
    const tf = ov.twoFactor
    const tk = ov.tokens
    const ip = ov.ipAllow
    const sess = ov.sessions
    const login = ov.login

    const pwTone: Tone = pw.score >= 3 ? 'ok' : pw.score === 2 ? 'warn' : pw.score === 0 ? 'bad' : 'muted'
    const pwDesc =
      pw.score === 0
        ? '偏弱，建议换成 14 位以上、字母 + 数字 + 符号的组合'
        : pw.score === 1
          ? '较弱，建议加长并混用大小写 / 数字 / 符号'
          : pw.score === 2
            ? '一般，还可以更长或加入符号'
            : pw.score >= 3
              ? '强度够用'
              : '还没评估过：下次改口令时会自动评估'

    return [
      {
        id: 'password',
        icon: 'key',
        title: '管理员口令',
        value: pw.label || '未评估',
        tone: pwTone,
        rows: [
          ['上次修改', pw.changedAt ? fmtTime(pw.changedAt) : '未知（未在本面板改过）'],
          ['强度说明', pwDesc],
          ['存储方式', `${pw.hashAlgorithm || 'PBKDF2'}${pw.hashIterations ? ` / ${pw.hashIterations} 次` : ''}`],
        ],
        actionLabel: '改口令',
        onAction: () => props.onPassword(),
      },
      {
        id: 'twofactor',
        icon: 'shield',
        title: '两步验证',
        value: tf.enabled ? '已开启' : '未开启',
        tone: tf.enabled ? 'ok' : 'warn',
        rows: [
          ['恢复码剩余', tf.enabled ? `${tf.recoveryCodesLeft} 个` : '—'],
          ['开启时间', tf.enabled ? fmtTime(tf.createdAt) : '—'],
          ['作用', '登录时除口令外再要一次手机验证码'],
        ],
        actionLabel: tf.enabled ? '管理两步验证' : '开启两步验证',
        onAction: () => props.onSecurity(),
      },
      {
        id: 'tokens',
        icon: 'token',
        title: 'API 令牌',
        value: `${tk.count || 0} 个`,
        tone: tk.count > 0 ? 'ok' : 'muted',
        rows: [
          ['最近使用', tk.lastUsedAt ? fmtAgo(tk.lastUsedAt) : '从未使用'],
          ['用途', '给脚本 / CLI 用的免页面登录凭证'],
          ['建议', tk.count > 0 ? '不用时及时吊销，尤其只读令牌' : '不需要脚本访问就不用生成'],
        ],
        actionLabel: '管理令牌',
        onAction: () => props.onTokens(),
      },
      {
        id: 'ipallow',
        icon: 'network',
        title: '登录白名单',
        value: ip.enabled ? '已开启' : '未开启',
        tone: ip.enabled ? 'ok' : 'muted',
        rows: [
          ['允许网段', ip.enabled ? `${ip.count} 条` : '不限（任意来源可尝试登录）'],
          ['开启后', '不在列表里的来源连口令都不校验'],
          ['建议', ip.enabled ? '换网络前先确认新网段已加入' : '有固定出口 IP 时建议开启'],
        ],
        actionLabel: '管理白名单',
        onAction: () => props.onSecurity(),
      },
      {
        id: 'sessions',
        icon: 'devices',
        title: '活跃登录',
        value: `${sess.active || 0} 处`,
        tone: (sess.active || 0) > 1 ? 'warn' : 'ok',
        rows: [
          ['当前设备', '已标记为本机这一处'],
          ['其它设备', (sess.active || 0) > 1 ? `${sess.active - 1} 处可踢下线` : '无'],
          ['建议', (sess.active || 0) > 1 ? '不是自己登录的就踢掉' : '只有当前这一处登录'],
        ],
        actionLabel: '查看会话',
        onAction: () => props.onSessions(),
      },
      {
        id: 'login',
        icon: 'login',
        title: '最近登录',
        value: login.lastSuccessAt ? fmtAgo(login.lastSuccessAt) : '暂无记录',
        tone: login.suspicious ? 'warn' : 'ok',
        rows: [
          ['来源', login.lastSuccessIp ? `${login.lastSuccessIp}（网段）` : '—'],
          ['24 小时内失败', `${login.failures24h || 0} 次`],
          ['异常', login.suspicious ? login.suspiciousReason || '有异常' : '未发现异常'],
        ],
        actionLabel: '看登录记录',
        onAction: () => props.onRecords(),
      },
    ]
  })

  return (
    <section class="uc-overview" aria-label="账户安全总览">
      <Show
        when={cards().length > 0}
        fallback={<p class="uc-muted">账户状态还没有读出来；加载失败时上方会给出原因与重试。</p>}
      >
        <div class="uc-grid">
          <For each={cards()}>{(spec) => <StatCard spec={spec} />}</For>
        </div>
      </Show>
    </section>
  )
}
