// 目标的展示映射与执行结果摘要。
// 所有用户可见文案都在渲染时取词（tt 读 locale），不在模块顶层算成常量。
import { statusToneFromState } from '../../components'
import type { StatusTone } from '../../components'
import { tt } from './copy'
import type { BatchOp, BatchTarget } from './types'

/** 目标在一批里的稳定标识（站点用域名，容器用 id）。 */
export function targetKey(target: BatchTarget): string {
  return target.kind === 'site' ? `site:${target.domain}` : `container:${target.id}`
}

/** 目标主名称。 */
export function targetName(target: BatchTarget): string {
  return target.kind === 'site' ? target.domain : target.name || target.id
}

/** 状态短标签（图形 + 文本双通道里的文本）。 */
export function targetNote(target: BatchTarget): string {
  if (target.kind === 'site') {
    return target.enabled ? tt('target.enabled', '当前启用') : tt('target.disabled', '当前停用')
  }
  if (target.protected) return tt('target.protected', '受保护')
  return target.state || tt('target.unknown', '状态未知')
}

/** 状态语义色。 */
export function targetTone(target: BatchTarget): StatusTone {
  if (target.kind === 'site') return target.enabled ? 'ok' : 'na'
  if (target.protected) return 'warn'
  return statusToneFromState(target.state)
}

/** 状态详情（进 tooltip 与屏幕阅读器文本）。 */
export function targetDetail(target: BatchTarget): string | undefined {
  if (target.kind === 'site') {
    if (target.outsideInstall) return tt('target.outsideInstall', '站点根在安装目录之外')
    if (target.enabled && target.reloaded) return tt('target.loaded', '配置已加载到 nginx')
    if (target.enabled && !target.reloadSkipped && !target.reloaded) {
      return tt('target.notLoaded', '配置尚未确认加载')
    }
    if (target.testOk) return tt('target.testOk', '配置校验通过')
    return undefined
  }
  return target.protected
    ? tt('target.protectedHint', '核心服务容器在保护名单内，不参与批量操作')
    : target.status || undefined
}

/** 目标次级信息（站点 vhost 路径 / 容器镜像）。 */
export function targetMeta(target: BatchTarget): string {
  return target.kind === 'site' ? target.vhostPath : target.image
}

/** 操作按钮的语气类：可逆的危险操作中性化，危险且不可逆才染红（DESIGN-SYSTEM C7）。 */
export function opToneClass(op: BatchOp): string {
  if (!op.dangerous) return ''
  return op.reversible ? 'is-muted' : 'is-danger'
}

/** 执行成功时把插件返回的显式字段翻成一句话（只读已声明的字段，不猜）。 */
export function summarizeResult(data: unknown): string {
  const body =
    data !== null && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : null
  if (!body) return ''
  const parts: string[] = []
  if (body.applied === true) parts.push(tt('result.applied', '已生效'))
  if (body.reloaded === true) parts.push(tt('result.reloaded', '已重载'))
  if (body.ok === true) parts.push(tt('result.ok', '操作成功'))
  if (body.changed === false) parts.push(tt('result.unchanged', '无需变更'))
  if (body.applied === true && body.enabled === true) parts.push(tt('result.enabled', '已启用'))
  if (body.applied === true && body.enabled === false) parts.push(tt('result.disabled', '已停用'))
  if (typeof body.state === 'string' && body.state) parts.push(`${tt('result.state', '状态')}：${body.state}`)
  if (typeof body.status === 'string' && body.status) parts.push(body.status)
  return [...new Set(parts)].join(' · ')
}
