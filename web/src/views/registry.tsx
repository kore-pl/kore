// 视图注册表：把路由 key 映射到 SolidJS 组件，是新增视图的唯一入口。
//
// 约定（详见 .agents/specs/0018-frontend-solidjs/conventions.md）：
// - 每个 key 一个目录 web/src/views/<key>/index.tsx，默认导出组件；
// - Vite 的动态 import 必须可静态分析，所以这里写显式映射表，禁止变量拼接；
// - 新增视图：建目录 → 本文件 VIEW_KEYS 加 key → VIEWS 加一行。
import { lazy } from 'solid-js'
import type { Component } from 'solid-js'

/** 全部视图 key（顺序按信息架构排列，与 Shell.tsx 的 HUB_DEFS 对应）。 */
export const VIEW_KEYS = [
  'dashboard',
  'sites',
  'batch',
  'runtimes',
  'appdeploy',
  'container',
  'db',
  'db-tables',
  'slowquery',
  'redis',
  'files',
  'backup',
  'store',
  'plugins',
  'monitor',
  'health',
  'report',
  'topology',
  'disk-analysis',
  'logs',
  'process',
  'service',
  'alert-rules',
  'fault-drill',
  'log-alerts',
  'tasks',
  'calendar',
  'macros',
  'firewall',
  'waf',
  'sshguard',
  'dns',
  'network',
  'ssl',
  'cert-lifecycle',
  'integrity',
  'discover',
  'terminal',
  'settings',
  'webhook',
  'sysconfig',
  'user-center',
  'snapshot',
  'migrate',
  'config-drift',
] as const

export type ViewKey = (typeof VIEW_KEYS)[number]

/**
 * key → 懒加载组件。每条 import 都是字面量路径，Vite 可静态切分 chunk；
 * 不能写成 `import(`./${key}/index`)`（变量拼接会让 Vite 打包整棵目录树甚至失败）。
 */
export const VIEWS: Record<ViewKey, Component> = {
  dashboard: lazy(() => import('./dashboard/index')),
  sites: lazy(() => import('./sites/index')),
  batch: lazy(() => import('./batch/index')),
  runtimes: lazy(() => import('./runtimes/index')),
  appdeploy: lazy(() => import('./appdeploy/index')),
  container: lazy(() => import('./container/index')),
  db: lazy(() => import('./db/index')),
  'db-tables': lazy(() => import('./db-tables/index')),
  slowquery: lazy(() => import('./slowquery/index')),
  redis: lazy(() => import('./redis/index')),
  files: lazy(() => import('./files/index')),
  backup: lazy(() => import('./backup/index')),
  store: lazy(() => import('./store/index')),
  plugins: lazy(() => import('./plugins/index')),
  monitor: lazy(() => import('./monitor/index')),
  health: lazy(() => import('./health/index')),
  report: lazy(() => import('./report/index')),
  topology: lazy(() => import('./topology/index')),
  'disk-analysis': lazy(() => import('./disk-analysis/index')),
  logs: lazy(() => import('./logs/index')),
  process: lazy(() => import('./process/index')),
  service: lazy(() => import('./service/index')),
  'alert-rules': lazy(() => import('./alert-rules/index')),
  'fault-drill': lazy(() => import('./fault-drill/index')),
  'log-alerts': lazy(() => import('./log-alerts/index')),
  tasks: lazy(() => import('./tasks/index')),
  calendar: lazy(() => import('./calendar/index')),
  macros: lazy(() => import('./macros/index')),
  firewall: lazy(() => import('./firewall/index')),
  waf: lazy(() => import('./waf/index')),
  sshguard: lazy(() => import('./sshguard/index')),
  dns: lazy(() => import('./dns/index')),
  network: lazy(() => import('./network/index')),
  ssl: lazy(() => import('./ssl/index')),
  'cert-lifecycle': lazy(() => import('./cert-lifecycle/index')),
  integrity: lazy(() => import('./integrity/index')),
  discover: lazy(() => import('./discover/index')),
  terminal: lazy(() => import('./terminal/index')),
  settings: lazy(() => import('./settings/index')),
  webhook: lazy(() => import('./webhook/index')),
  sysconfig: lazy(() => import('./sysconfig/index')),
  'user-center': lazy(() => import('./user-center/index')),
  snapshot: lazy(() => import('./snapshot/index')),
  migrate: lazy(() => import('./migrate/index')),
  'config-drift': lazy(() => import('./config-drift/index')),
}

/** 按字符串 key 取视图（路由来自 hash，运行时才知值）；未知 key 返回 undefined。 */
export function viewFor(key: string): Component | undefined {
  return (VIEWS as Record<string, Component | undefined>)[key]
}

/** 类型守卫：字符串是否是已登记的视图 key。 */
export function isViewKey(key: string): key is ViewKey {
  return (VIEW_KEYS as readonly string[]).includes(key)
}
