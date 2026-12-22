// 批量场景注册表：新增一种批量能力只需在此追加一项，执行器与 UI 完全复用（标准化流水线）。
// eligible 决定该操作下哪些目标可选；params 把目标翻译成插件单操作的真实入参。
// 契约见 ./types.ts 文件头；列表字段逐项对照插件 Go 结构，形状不符的条目直接丢弃。
import { tt } from './copy'
import type { BatchOp, BatchScenario, BatchTarget, ContainerTarget, SiteTarget } from './types'

// ===== 未知 JSON 的安全取值（插件返回的是 JSON，字段逐个核对后再用） =====

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asBool(value: unknown): boolean {
  return value === true
}

function asRows(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

// ===== 目标归一化 =====

/** site.list 的 sites[] 单条 → SiteTarget；缺域名视为无效条目。 */
function toSiteTarget(raw: unknown): SiteTarget | null {
  const row = asRecord(raw)
  if (!row) return null
  const domain = asString(row.domain)
  if (!domain) return null
  return {
    kind: 'site',
    domain,
    enabled: asBool(row.enabled),
    disabled: asBool(row.disabled),
    exists: asBool(row.exists),
    testOk: asBool(row.test_ok),
    reloaded: asBool(row.reloaded),
    testSkipped: asBool(row.test_skipped),
    reloadSkipped: asBool(row.reload_skipped),
    vhostPath: asString(row.vhost_path),
    outsideInstall: asBool(row.outside_install),
  }
}

/** container.list 的 containers[] 单条 → ContainerTarget；缺 id 视为无效条目。 */
function toContainerTarget(raw: unknown): ContainerTarget | null {
  const row = asRecord(raw)
  if (!row) return null
  const id = asString(row.id)
  if (!id) return null
  return {
    kind: 'container',
    id,
    name: asString(row.name),
    image: asString(row.image),
    state: asString(row.state),
    status: asString(row.status),
    protected: asBool(row.protected),
  }
}

/** 不变量：站点操作的 params 只会拿到站点目标；违反就是代码 bug，不静默传空域名。 */
function siteOf(target: BatchTarget): SiteTarget {
  if (target.kind !== 'site') throw new Error('批量操作：站点操作收到了非站点目标')
  return target
}

/** 不变量：容器操作的 params 只会拿到容器目标。 */
function containerOf(target: BatchTarget): ContainerTarget {
  if (target.kind !== 'container') throw new Error('批量操作：容器操作收到了非容器目标')
  return target
}

// ===== 站点：site.list / site.enable / site.disable =====

const SITE_OPS: BatchOp[] = [
  {
    id: 'enable',
    label: () => tt('op.enable', '批量启用'),
    method: 'enable',
    dangerous: false,
    reversible: true,
    eligible: (target) => target.kind === 'site' && !target.enabled,
    params: (target) => ({ domain: siteOf(target).domain }),
  },
  {
    // 批量停用可逆（随时再启用）→ 中性色，不占危险色（DESIGN-SYSTEM C7）。
    // 仍保留 dangerous 的二次确认步骤：批量操作先核对清单，只改颜色不改安全流程。
    id: 'disable',
    label: () => tt('op.disable', '批量停用'),
    method: 'disable',
    dangerous: true,
    reversible: true,
    eligible: (target) => target.kind === 'site' && target.enabled,
    params: (target) => ({ domain: siteOf(target).domain }),
  },
]

const SITE_SCENARIO: BatchScenario = {
  id: 'site',
  plugin: 'site',
  title: () => tt('scenario.site.title', '批量启停站点'),
  desc: () => tt('scenario.site.desc', '一次启用或停用多个网站；每条独立执行，某条失败不影响其它条目。'),
  listMethod: 'list',
  listParams: {},
  parse: (data) => {
    const body = asRecord(data)
    return asRows(body?.sites)
      .map(toSiteTarget)
      .filter((target): target is SiteTarget => target !== null)
  },
  ops: SITE_OPS,
}

// ===== 容器：container.list / container.restart =====

const CONTAINER_OPS: BatchOp[] = [
  {
    id: 'restart',
    label: () => tt('op.restart', '批量重启'),
    method: 'restart',
    dangerous: true,
    reversible: false,
    eligible: (target) => target.kind === 'container' && !target.protected,
    params: (target) => ({ id: containerOf(target).id, confirm: true }),
  },
]

const CONTAINER_SCENARIO: BatchScenario = {
  id: 'container',
  plugin: 'container',
  title: () => tt('scenario.container.title', '批量重启容器'),
  desc: () =>
    tt('scenario.container.desc', '一次重启多个本机容器；受保护的核心容器会被自动排除，重启属于危险操作需二次确认。'),
  // all=true：已停止的容器也列出来（restart 会把它们启动），与旧版一致。
  listMethod: 'list',
  listParams: { all: true },
  parse: (data) => {
    const body = asRecord(data)
    return asRows(body?.containers)
      .map(toContainerTarget)
      .filter((target): target is ContainerTarget => target !== null)
  },
  ops: CONTAINER_OPS,
}

/** 全部批量场景（信息架构顺序）。 */
export const SCENARIOS: BatchScenario[] = [SITE_SCENARIO, CONTAINER_SCENARIO]
