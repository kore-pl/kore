// 防火墙插件调用封装：全部走共享 invoke（POST /api/v1/invoke/firewall/firewall.<verb>）。
// 方法名与 kore-plugin-firewall/info.json 的 method_capabilities 一一对应，不臆造动词。
import { invoke } from '../../api/client'
import type {
  ExportResult,
  FirewallStatus,
  ForwardListResult,
  ForwardWriteResult,
  ImportResult,
  IpCheck,
  IpListResult,
  IpWriteResult,
  RuleTestResult,
  RulesResult,
  SyncResult,
  WriteResult,
} from './types'

const PLUGIN = 'firewall'

export interface RuleWriteParams {
  port: number
  proto: string
  from: string
  comment?: string
  dry_run: boolean
}

export interface ForwardParams {
  local_port: number
  proto: string
  target_addr: string
  target_port: number
  comment?: string
  dry_run: boolean
  /** 预览之后的显式二级确认（执行时才带）。 */
  confirm?: string
}

export const firewallApi = {
  // 只读
  status: () => invoke<FirewallStatus>(PLUGIN, 'status'),
  rules: () => invoke<RulesResult>(PLUGIN, 'rules'),
  ipList: () => invoke<IpListResult>(PLUGIN, 'ipList'),
  ipValidate: (ip: string) => invoke<IpCheck>(PLUGIN, 'ipValidate', { ip }),
  forwardList: () => invoke<ForwardListResult>(PLUGIN, 'forwardList'),
  ruleTest: (sourceIp: string, targetPort: number, proto: string) =>
    invoke<RuleTestResult>(PLUGIN, 'ruleTest', { source_ip: sourceIp, target_port: targetPort, proto }),
  rulesExport: (format: 'json' | 'text') => invoke<ExportResult>(PLUGIN, 'rulesExport', { format }),
  rulesSync: () => invoke<SyncResult>(PLUGIN, 'rulesSync'),

  // 端口规则
  allowPort: (params: RuleWriteParams) => invoke<WriteResult>(PLUGIN, 'allowPort', { ...params }),
  denyPort: (params: RuleWriteParams) => invoke<WriteResult>(PLUGIN, 'denyPort', { ...params }),
  deleteRule: (index: number, dryRun: boolean) =>
    invoke<WriteResult>(PLUGIN, 'deleteRule', { index, dry_run: dryRun }),

  // 防火墙开关（仅 ufw）
  enable: (dryRun: boolean) => invoke<WriteResult>(PLUGIN, 'enable', { dry_run: dryRun }),
  disable: (dryRun: boolean) => invoke<WriteResult>(PLUGIN, 'disable', { dry_run: dryRun }),

  // IP 名单与防爆破
  ipAllow: (ip: string, comment: string, dryRun: boolean) =>
    invoke<IpWriteResult>(PLUGIN, 'ipAllow', { ip, comment, dry_run: dryRun }),
  ipDeny: (ip: string, comment: string, dryRun: boolean) =>
    invoke<IpWriteResult>(PLUGIN, 'ipDeny', { ip, comment, dry_run: dryRun }),
  ipRemove: (id: string, dryRun: boolean) => invoke<IpWriteResult>(PLUGIN, 'ipRemove', { id, dry_run: dryRun }),
  bruteSet: (enabled: boolean, threshold: number, banMin: number) =>
    invoke<{ enabled: boolean; threshold: number; ban_min: number }>(PLUGIN, 'bruteSet', {
      enabled,
      threshold,
      ban_min: banMin,
    }),

  // 端口转发
  forwardAdd: (params: ForwardParams) => invoke<ForwardWriteResult>(PLUGIN, 'forwardAdd', { ...params }),
  forwardDelete: (id: string, dryRun: boolean, confirm?: string) =>
    invoke<ForwardWriteResult>(PLUGIN, 'forwardDelete', { id, dry_run: dryRun, confirm }),

  // 导入（dry_run 看冲突，确认时带 confirm）
  rulesImport: (bundle: string, dryRun: boolean) =>
    invoke<ImportResult>(PLUGIN, 'rulesImport', dryRun ? { bundle, dry_run: true } : { bundle, dry_run: false, confirm: 'confirm' }),
}
