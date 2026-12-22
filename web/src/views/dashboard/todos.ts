// 待办：把「需要人动手」的事收成一条清单，每条带直达入口与下一步动作。
// 顺序 = 严重度（异常 → 注意 → 提示），同级按影响面（告警 / 插件 > 磁盘 / 内存 > 任务 > 更新 / 安装）。
// 数据缺失时不臆造待办：对应来源读不到就缺席，由各卡片自己的错误态负责说明。
import type { AlertView, PluginStatus, SchedulerTask, SystemSnapshot, TodoItem } from './types'
import { countAlerts, isUpgradable, num } from './system'
import { failedTasks } from './health'

export interface TodoInput {
  system: SystemSnapshot | null
  plugins: PluginStatus[] | null
  alerts: AlertView[] | null
  tasks: SchedulerTask[] | null
}

const RANK: Record<TodoItem['tone'], number> = { fail: 0, warn: 1, info: 2 }

export function buildTodos(input: TodoInput): TodoItem[] {
  const items: TodoItem[] = []
  const push = (item: TodoItem) => items.push(item)

  if (input.alerts !== null) {
    const counts = countAlerts(input.alerts)
    if (counts.critical > 0) {
      push({
        tone: 'fail',
        title: `有 ${counts.critical} 条严重告警待处理`,
        detail: '严重告警通常意味着服务已经受影响，先看再决定是否忽略',
        href: '#/monitor/alert',
        cta: '查看告警',
        icon: 'bell',
      })
    } else if (counts.warning > 0) {
      push({
        tone: 'warn',
        title: `有 ${counts.warning} 条告警待确认`,
        detail: '确认后可标记已读，避免真正的严重告警被淹没',
        href: '#/monitor/alert',
        cta: '查看告警',
        icon: 'bell',
      })
    }
  }

  const failedPlugins = (input.plugins ?? []).filter((plugin) => plugin.state === 'failed')
  if (failedPlugins.length > 0) {
    push({
      tone: 'fail',
      title: `有 ${failedPlugins.length} 个插件运行失败`,
      detail: `${failedPlugins
        .slice(0, 2)
        .map((plugin) => plugin.name || plugin.id)
        .join('、')} 进程退出后不会自愈，去插件管理看日志并重启`,
      href: '#/store/plugins',
      cta: '去插件管理',
      icon: 'plug',
    })
  }

  const busyRestarts = (input.plugins ?? []).filter((plugin) => (plugin.restarts ?? 0) > 3)
  if (busyRestarts.length > 0) {
    const plugin = busyRestarts[0]
    push({
      tone: 'warn',
      title: `${plugin.name || plugin.id} 反复重启`,
      detail: `累计重启 ${plugin.restarts ?? 0} 次，通常是配置或依赖有问题；去插件管理看日志`,
      href: '#/store/plugins',
      cta: '看插件',
      icon: 'plug',
    })
  }

  const disks = input.system?.diskRows ?? []
  let hot: { mount: string; used: number } | null = null
  for (const disk of disks) {
    const used = num(disk.usedPercent)
    if (used === null || used < 85) continue
    if (hot === null || used > hot.used) hot = { mount: disk.mount, used }
  }
  if (hot !== null) {
    push({
      tone: hot.used >= 90 ? 'fail' : 'warn',
      title: `磁盘 ${hot.mount} 快满了`,
      detail: `已用 ${hot.used.toFixed(1)}%，清理大文件或扩容后再继续写入`,
      href: '#/monitor/monitor?section=disk-analysis',
      cta: '查磁盘',
      icon: 'disk',
    })
  }

  const memory = num(input.system?.memPercent)
  if (memory !== null && memory >= 80) {
    push({
      tone: 'warn',
      title: '内存占用偏高',
      detail: `已用 ${memory.toFixed(1)}%，继续上涨会拖慢响应；去监控看占用最高的进程`,
      href: '#/monitor',
      cta: '看监控',
      icon: 'memory',
    })
  }

  const failed = failedTasks(input.tasks)
  if (failed.length > 0) {
    push({
      tone: 'warn',
      title: `有 ${failed.length} 个计划任务上次执行失败`,
      detail: `最近失败：${failed
        .slice(0, 2)
        .map((task) => task.name || task.id)
        .join('、')}；去计划任务看输出并重试`,
      href: '#/tasks',
      cta: '看任务',
      icon: 'clock',
    })
  }

  const upgradable = (input.plugins ?? []).filter(isUpgradable)
  if (upgradable.length > 0) {
    push({
      tone: 'info',
      title: `有 ${upgradable.length} 个插件可更新`,
      detail: `例如 ${upgradable
        .slice(0, 2)
        .map((plugin) => `${plugin.name || plugin.id} ${plugin.version || '?'} → ${plugin.latest_version || '?'}`)
        .join('、')}`,
      href: '#/store',
      cta: '去升级',
      icon: 'package',
    })
  }

  if (input.system !== null && input.system.source !== 'plugin') {
    push({
      tone: 'info',
      title: '监控插件不可用，指标不全',
      detail: '内存占比、磁盘明细、网络收发与历史曲线由监控插件提供；当前只有内核基础采样',
      href: '#/store',
      cta: '去安装',
      icon: 'plug',
    })
  }

  return items.sort((a, b) => RANK[a.tone] - RANK[b.tone])
}
