// WAF 插件调用封装：全部走共享 invoke（POST /api/v1/invoke/waf/waf.<verb>）。
// 方法名与 kore-plugin-waf/info.json 的 method_capabilities 一一对应，不臆造动词：
//   status / rules / logs / bans / config.get / config.set /
//   ban / unban / toggle / rule.add / rule.remove / rule.toggle /
//   l7.status / l7.enable / l7.disable / l7.p1Status / l7.p1Enable / l7.p1Disable
import { invoke } from '../../api/client'
import type {
  BanResult,
  BansResult,
  ConfigGetResult,
  ConfigSetResult,
  ConfigValue,
  L7ApplyResult,
  L7StatusResult,
  LogsResult,
  ModeResult,
  P1ApplyResult,
  P1StatusResult,
  RuleChangeResult,
  RulesResult,
  UnbanResult,
  WafStatus,
} from './types'

const PLUGIN = 'waf'

/** waf.logs 的入参（limit 上限 200，since 支持 1h / 30m / 7d / RFC3339 / YYYY-MM-DD）。 */
export interface LogsParams {
  limit?: number
  since?: string
  rule_id?: string
  engine?: string
}

/** waf.toggle 的入参：off 必须带 confirm=true。 */
export interface ToggleParams {
  mode: 'observe' | 'enforce' | 'off'
  level?: 'loose' | 'standard' | 'strict'
  confirm?: boolean
}

/** waf.ban 的入参：ttl_s=0 永久，非 0 时 60–2592000 秒。 */
export interface BanParams {
  ip: string
  ttl_s?: number
  reason?: string
}

/** waf.rule.add 的入参：expr 只能命中受控匹配器白名单。 */
export interface RuleAddParams {
  name: string
  expr: string
  action: 'drop' | 'accept'
  enabled?: boolean
}

/** waf.l7.enable 的入参：写宿主 nginx 片段必须显式确认。 */
export interface L7EnableParams {
  rate: number
  burst?: number
  status?: 429 | 503
  confirm: true
}

/** waf.l7.p1Enable 的入参：规则列表 + 显式确认。 */
export interface P1EnableParams {
  uaPatterns: string[]
  blockScanners: string[]
  refererAllow: string[]
  confirm: true
}

export const wafApi = {
  // ── 只读 ──
  status: () => invoke<WafStatus>(PLUGIN, 'status'),
  rules: () => invoke<RulesResult>(PLUGIN, 'rules'),
  logs: (params: LogsParams = {}) => invoke<LogsResult>(PLUGIN, 'logs', { ...params }),
  bans: (limit?: number) => invoke<BansResult>(PLUGIN, 'bans', limit ? { limit } : {}),
  configGet: () => invoke<ConfigGetResult>(PLUGIN, 'config.get'),

  // ── 数据面写 ──
  toggle: (params: ToggleParams) => invoke<ModeResult>(PLUGIN, 'toggle', { ...params }),
  ban: (params: BanParams) => invoke<BanResult>(PLUGIN, 'ban', { ...params }),
  unban: (ip: string) => invoke<UnbanResult>(PLUGIN, 'unban', { ip }),
  ruleAdd: (params: RuleAddParams) => invoke<RuleChangeResult>(PLUGIN, 'rule.add', { ...params }),
  ruleRemove: (name: string) => invoke<RuleChangeResult>(PLUGIN, 'rule.remove', { name }),
  ruleToggle: (name: string, enabled: boolean) =>
    invoke<RuleChangeResult>(PLUGIN, 'rule.toggle', { name, enabled }),

  // ── HTTP 层（nginx 片段，经 root-action 通道）──
  l7Status: () => invoke<L7StatusResult>(PLUGIN, 'l7.status'),
  l7Enable: (params: L7EnableParams) => invoke<L7ApplyResult>(PLUGIN, 'l7.enable', { ...params }),
  l7Disable: () => invoke<L7ApplyResult>(PLUGIN, 'l7.disable', { confirm: true }),
  p1Status: () => invoke<P1StatusResult>(PLUGIN, 'l7.p1Status'),
  p1Enable: (params: P1EnableParams) => invoke<P1ApplyResult>(PLUGIN, 'l7.p1Enable', { ...params }),
  p1Disable: () => invoke<P1ApplyResult>(PLUGIN, 'l7.p1Disable', { confirm: true }),

  // ── 配置 ──
  configSet: (values: Record<string, ConfigValue>) =>
    invoke<ConfigSetResult>(PLUGIN, 'config.set', { values }),
}
