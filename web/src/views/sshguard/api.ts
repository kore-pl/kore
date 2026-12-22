// SSH 防护插件调用封装：业务方法走共享 invoke（POST /api/v1/invoke/ssh-guard/ssh-guard.<verb>），
// 一次性 confirm 令牌走内核的 root-action confirm-token 端点（GET，管理员会话签发）。
// 方法名与 kore-plugin-ssh-guard/info.json 的 method_capabilities 对应，不臆造动词。
import { apiGet, invoke } from '../../api/client'
import type {
  AttemptsResult,
  BanListResult,
  BanWriteResult,
  ConfigResult,
  ConfirmToken,
  HardeningApplyResult,
  HardeningRollbackResult,
  StatusResult,
  SuggestParams,
  SuggestResult,
  WhitelistResult,
  WhitelistWriteResult,
} from './types'

const PLUGIN = 'ssh-guard'

/** root-action id（info.json root_actions 的 id）。 */
export const ROOT_ACTIONS = {
  ban: 'fail2ban-banip',
  dropin: 'sshd-dropin-write',
  ledger: 'ledger-rollback-execute',
} as const

export const sshApi = {
  // 只读
  status: () => invoke<StatusResult>(PLUGIN, 'status'),
  attempts: (since: string) => invoke<AttemptsResult>(PLUGIN, 'attempts', { since }),
  banList: (limit = 100) => invoke<BanListResult>(PLUGIN, 'ban.list', { limit }),
  whitelist: () => invoke<WhitelistResult>(PLUGIN, 'whitelist'),
  configGet: () => invoke<ConfigResult>(PLUGIN, 'config.get'),
  suggest: (params: SuggestParams) => invoke<SuggestResult>(PLUGIN, 'suggest', { ...params }),

  // 写（封禁需要一次性 confirm 令牌；解封是恢复性动作，不需要）
  banAdd: (ip: string, confirm: string) => invoke<BanWriteResult>(PLUGIN, 'ban.add', { ip, confirm }),
  banRemove: (ip: string) => invoke<BanWriteResult>(PLUGIN, 'ban.remove', { ip }),
  whitelistAdd: (ip: string, note?: string) => invoke<WhitelistWriteResult>(PLUGIN, 'whitelist.add', { ip, note }),
  whitelistRemove: (ip: string) => invoke<WhitelistWriteResult>(PLUGIN, 'whitelist.remove', { ip }),
  configSet: (params: {
    bantime_s?: number
    log_path?: string
    log_source?: string
    suspicious_threshold?: number
    raw_tail_limit?: number
  }) => invoke<ConfigResult>(PLUGIN, 'config.set', { ...params }),

  // 加固：应用只写 drop-in，不 reload sshd；回滚走内核账本动作
  applyHardening: (params: SuggestParams, confirm: string) =>
    invoke<HardeningApplyResult>(PLUGIN, 'apply-hardening', { ...params, confirm }),
  rollbackHardening: (confirm: string) =>
    invoke<HardeningRollbackResult>(PLUGIN, 'rollback-hardening', { confirm }),

  /** 取一次性确认令牌（5 分钟有效、一次即废，只能由管理员会话签发）。 */
  confirmToken: (action: string) =>
    apiGet<ConfirmToken>(`/api/v1/plugins/${PLUGIN}/root-action/${action}/confirm-token`),
}
