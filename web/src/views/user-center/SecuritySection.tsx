// 安全选项：两步验证 / API 令牌 / 登录网络限制。
// 这三块旧版在「设置 → 安全」（security.js）；新信息架构里收口到账户中心。
import { Show } from 'solid-js'
import type { SecurityOverview, SecurityStatus } from './api'
import IPAllowCard from './IPAllowCard'
import TokensCard from './TokensCard'
import TwoFactorCard from './TwoFactorCard'

export interface SecuritySectionProps {
  status: SecurityStatus | null
  /** 安全状态读取失败的原因（不影响上面的账户总览）。 */
  statusError: string
  overview: SecurityOverview | null
  /** 任一安全选项变化后重新拉取总览 / 状态。 */
  onChanged: () => void
}

export default function SecuritySection(props: SecuritySectionProps) {
  return (
    <section class="uc-section uc-security" id="uc-security-options" aria-labelledby="uc-security-title">
      <header class="uc-block-head">
        <div class="uc-block-heading">
          <h2 class="uc-block-title" id="uc-security-title">
            安全选项
          </h2>
          <p class="uc-block-desc">
            两步验证、API 令牌与登录网络限制。写操作都要当前口令；口令只在本次请求里使用，不保存、不回显。
          </p>
        </div>
      </header>

      <Show when={props.statusError}>
        <p class="uc-inline is-err" role="alert">
          {props.statusError}
        </p>
      </Show>

      <Show
        when={props.status}
        fallback={
          <Show when={!props.statusError}>
            <p class="uc-muted">正在读取安全选项状态…</p>
          </Show>
        }
      >
        {(status) => (
          <div class="uc-sec-stack">
            <TwoFactorCard
              enabled={status().totpEnabled}
              recoveryCodesLeft={props.overview?.twoFactor.recoveryCodesLeft ?? 0}
              createdAt={props.overview?.twoFactor.createdAt ?? ''}
              onChanged={() => props.onChanged()}
            />
            <TokensCard onChanged={() => props.onChanged()} />
            <IPAllowCard state={status().ipAllow} onChanged={() => props.onChanged()} />
          </div>
        )}
      </Show>
    </section>
  )
}
