// 主壳布局与 hash 路由：侧边导航 + 顶栏 + hub tab/分区 + 懒加载视图。
// 替换旧 web/shell.js 与 web/app.js 的 HUB_DEFS / LEGACY_SUB。
//
// 路由唯一真源是 hash：
//   #/<hub>                         一级项（默认落到第一个 tab）
//   #/<hub>/<sub>                   hub 内 tab
//   #/<hub>/<sub>?section=<view>    tab 内分区（一个 tab 合并多个旧视图）
// 旧书签 #/<hub>/<旧 sub> 由 LEGACY_SUB 原地重定向（replaceState，不制造历史回环）。
import { For, Loading as AsyncBoundary, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Dynamic } from '@solidjs/web'
import { locale, setLocale, t } from './i18n'
import { effectiveTheme, toggleTheme } from './store/theme'
import { systemInfo } from './store/auth'
import { EmptyState, Loading as LoadingState, Tabs } from './components'
import type { TabItem } from './components'
import { viewFor } from './views/registry'

// ===== 导航信息架构（形状对齐旧 app.js HUB_DEFS） =====
// 形状约定（G-33 A6 / A5 静态解析依赖它）：一级项用 `id:`，hub 内 tab 用 `sub:`，
// tab 内分区用 `view:`。不要改成同一个字段名，否则一级菜单会被算成 20+ 项。
interface HubSection {
  view: string
  label: string
  labelKey?: string
}

interface HubTab {
  sub: string
  label: string
  labelKey?: string
  sections?: HubSection[]
}

interface HubDef {
  id: string
  label: string
  labelKey: string
  icon: string[]
  tabs: HubTab[]
}

// 图标只存内联 SVG path（20×20，currentColor，stroke 1.5）：不引图标库、不发额外请求。
const ICONS: Record<string, string[]> = {
  dashboard: ['M3 3h6v6H3z', 'M11 3h6v6h-6z', 'M3 11h6v6H3z', 'M11 11h6v6h-6z'],
  sites: [
    'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14',
    'M3 10h14',
    'M10 3c2 2.2 3 4.5 3 7s-1 4.8-3 7c-2-2.2-3-4.5-3-7s1-4.8 3-7',
  ],
  db: [
    'M4 5.5c0-1.4 2.7-2.5 6-2.5s6 1.1 6 2.5-2.7 2.5-6 2.5-6-1.1-6-2.5z',
    'M4 5.5v9c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-9',
    'M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5',
  ],
  files: [
    'M3 6a2 2 0 0 1 2-2h3l1.5 1.5H15a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    'M3 8h14',
  ],
  store: ['M3 7h14', 'M4 7l1.4-3.4h9.2L16 7', 'M5 7v9h10V7', 'M8.5 16v-4.5h3V16'],
  monitor: ['M3 16V4', 'M3 16h14', 'M6 12.5l3-4 3 2 4-6'],
  tasks: ['M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14', 'M10 6v4.2l2.6 1.5'],
  security: [
    'M10 3l6 2v5c0 3.6-2.4 6.2-6 7-3.6-.8-6-3.4-6-7V5z',
    'M10 7.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2',
    'M10 10.6v2.2',
  ],
  terminal: ['M3 4h14v12H3z', 'M6 8.5l2.5 1.75L6 12', 'M11 12h3'],
  settings: ['M3 6h14', 'M3 10h14', 'M3 14h14', 'M7 4v4', 'M13 8v4', 'M9 12v4'],
  search: ['M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10', 'M12.5 12.5 17 17'],
  // 面板入口：浏览器窗口 + 标题栏（与搜索 / 铃铛同为线性图标，不引图标库）。
  panel: ['M3 4.5h14v11H3z', 'M3 8h14'],
  bell: ['M10 3a4 4 0 0 0-4 4v3l-1.5 2.5h11L14 10V7a4 4 0 0 0-4-4', 'M8.5 15a1.5 1.5 0 0 0 3 0'],
  sun: [
    'M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
    'M10 2v1.5',
    'M10 16.5V18',
    'M2 10h1.5',
    'M16.5 10H18',
    'M4.3 4.3l1.1 1.1',
    'M14.6 14.6l1.1 1.1',
    'M15.7 4.3l-1.1 1.1',
    'M5.4 14.6l-1.1 1.1',
  ],
  moon: ['M16 12.5A6.5 6.5 0 0 1 7.5 4a6.5 6.5 0 1 0 8.5 8.5z'],
  globe: [
    'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14',
    'M3 10h14',
    'M10 3c1.8 2 2.7 4.4 2.7 7s-.9 5-2.7 7c-1.8-2-2.7-4.4-2.7-7S8.2 5 10 3',
  ],
  menu: ['M3 6h14', 'M3 10h14', 'M3 14h14'],
  close: ['M5 5l10 10', 'M15 5 5 15'],
}

const HUB_DEFS: HubDef[] = [
  {
    id: 'dashboard',
    label: '概览',
    labelKey: 'nav.dashboard',
    icon: ICONS.dashboard,
    tabs: [{ sub: 'dashboard', label: '概览', labelKey: 'nav.dashboard' }],
  },
  {
    id: 'sites',
    label: '网站',
    labelKey: 'nav.sites',
    icon: ICONS.sites,
    tabs: [
      {
        sub: 'sites',
        label: '网站',
        labelKey: 'nav.sites',
        sections: [
          { view: 'sites', label: '网站', labelKey: 'nav.sites' },
          { view: 'batch', label: '批量操作', labelKey: 'nav.batch' },
        ],
      },
      { sub: 'runtimes', label: '运行环境', labelKey: 'nav.runtimes' },
      {
        sub: 'appdeploy',
        label: '部署应用',
        labelKey: 'nav.appdeploy',
        sections: [
          { view: 'appdeploy', label: '应用部署', labelKey: 'nav.appdeploy' },
          { view: 'container', label: '容器', labelKey: 'nav.container' },
        ],
      },
    ],
  },
  {
    id: 'db',
    label: '数据库',
    labelKey: 'nav.db',
    icon: ICONS.db,
    tabs: [
      {
        sub: 'db',
        label: '数据库',
        labelKey: 'nav.db',
        sections: [
          { view: 'db', label: '数据库', labelKey: 'nav.db' },
          { view: 'db-tables', label: '表数据', labelKey: 'nav.dbTables' },
          { view: 'slowquery', label: '慢查询分析', labelKey: 'nav.slowquery' },
        ],
      },
      { sub: 'redis', label: 'Redis', labelKey: 'nav.redis' },
    ],
  },
  {
    id: 'files',
    label: '文件',
    labelKey: 'nav.files',
    icon: ICONS.files,
    tabs: [
      { sub: 'files', label: '文件管理', labelKey: 'nav.files' },
      { sub: 'backup', label: '备份', labelKey: 'nav.backup' },
    ],
  },
  {
    id: 'store',
    label: '软件商店',
    labelKey: 'nav.store',
    icon: ICONS.store,
    tabs: [
      { sub: 'store', label: '应用商店', labelKey: 'nav.store' },
      { sub: 'plugins', label: '插件管理', labelKey: 'nav.store.plugins' },
    ],
  },
  {
    id: 'monitor',
    label: '监控',
    labelKey: 'nav.monitor',
    icon: ICONS.monitor,
    tabs: [
      {
        sub: 'monitor',
        label: '监控',
        labelKey: 'nav.monitor',
        sections: [
          { view: 'monitor', label: '监控', labelKey: 'nav.monitor' },
          { view: 'health', label: '系统体检', labelKey: 'nav.health' },
          { view: 'report', label: '运行报告', labelKey: 'nav.report' },
          { view: 'topology', label: '服务拓扑', labelKey: 'nav.topology' },
          { view: 'disk-analysis', label: '磁盘分析', labelKey: 'nav.diskAnalysis' },
        ],
      },
      { sub: 'logs', label: '日志', labelKey: 'nav.logs' },
      { sub: 'process', label: '进程', labelKey: 'nav.process' },
      { sub: 'service', label: '服务管理', labelKey: 'nav.service' },
      {
        sub: 'alert',
        label: '告警',
        labelKey: 'nav.alert',
        sections: [
          { view: 'alert-rules', label: '告警规则', labelKey: 'nav.alertRules' },
          { view: 'fault-drill', label: '故障演练', labelKey: 'nav.faultdrill' },
          { view: 'log-alerts', label: '日志告警', labelKey: 'nav.logAlerts' },
        ],
      },
    ],
  },
  {
    id: 'tasks',
    label: '计划任务',
    labelKey: 'nav.tasks',
    icon: ICONS.tasks,
    tabs: [
      {
        sub: 'tasks',
        label: '计划任务',
        labelKey: 'nav.tasks',
        sections: [
          { view: 'tasks', label: '计划任务', labelKey: 'nav.tasks' },
          { view: 'calendar', label: '运维日历', labelKey: 'nav.calendar' },
          { view: 'macros', label: '操作宏', labelKey: 'nav.macros' },
        ],
      },
    ],
  },
  {
    id: 'security',
    label: '安全',
    labelKey: 'nav.security',
    icon: ICONS.security,
    tabs: [
      {
        sub: 'network',
        label: '网络边界',
        labelKey: 'nav.networkBoundary',
        sections: [
          { view: 'firewall', label: '防火墙', labelKey: 'nav.firewall' },
          { view: 'waf', label: 'Web 防火墙', labelKey: 'nav.waf' },
          { view: 'sshguard', label: 'SSH 防护', labelKey: 'nav.sshguard' },
          { view: 'dns', label: 'DNS 解析', labelKey: 'nav.dns' },
          { view: 'network', label: '网络管理', labelKey: 'nav.network' },
        ],
      },
      {
        sub: 'ssl',
        label: '证书',
        labelKey: 'nav.ssl',
        sections: [
          { view: 'ssl', label: '证书', labelKey: 'nav.ssl' },
          { view: 'cert-lifecycle', label: '证书看板', labelKey: 'nav.certLifecycle' },
        ],
      },
      {
        sub: 'integrity',
        label: '完整性',
        labelKey: 'nav.integrity',
        sections: [
          { view: 'integrity', label: '完整性', labelKey: 'nav.integrity' },
          { view: 'discover', label: '服务发现', labelKey: 'nav.discover' },
        ],
      },
    ],
  },
  {
    id: 'terminal',
    label: '终端',
    labelKey: 'nav.terminal',
    icon: ICONS.terminal,
    tabs: [{ sub: 'terminal', label: '终端', labelKey: 'nav.terminal' }],
  },
  {
    id: 'settings',
    label: '设置',
    labelKey: 'nav.settings',
    icon: ICONS.settings,
    tabs: [
      {
        sub: 'settings',
        label: '设置',
        labelKey: 'nav.settings',
        sections: [
          { view: 'settings', label: '设置', labelKey: 'nav.settings' },
          { view: 'webhook', label: '通知通道', labelKey: 'nav.webhook' },
        ],
      },
      { sub: 'sysconfig', label: '系统设置', labelKey: 'nav.sysconfig' },
      { sub: 'user-center', label: '账户中心', labelKey: 'nav.userCenter' },
      {
        sub: 'governance',
        label: '配置治理',
        labelKey: 'nav.governance',
        sections: [
          { view: 'snapshot', label: '配置快照', labelKey: 'nav.snapshot' },
          { view: 'migrate', label: '配置迁移', labelKey: 'nav.migrate' },
          { view: 'config-drift', label: '配置漂移', labelKey: 'nav.configDrift' },
        ],
      },
    ],
  },
]

// 旧 hash 书签：inventory.md §1.3 的清单，key 是旧二级 sub，值是 [新 hub, 新 tab]。
const LEGACY_SUB: Record<string, readonly [string, string]> = {
  batch: ['sites', 'sites'],
  container: ['sites', 'appdeploy'],
  slowquery: ['db', 'db'],
  'disk-analysis': ['monitor', 'monitor'],
  health: ['monitor', 'monitor'],
  report: ['monitor', 'monitor'],
  topology: ['monitor', 'monitor'],
  'fault-drill': ['monitor', 'alert'],
  'log-alerts': ['monitor', 'alert'],
  calendar: ['tasks', 'tasks'],
  macros: ['tasks', 'tasks'],
  waf: ['security', 'network'],
  sshguard: ['security', 'network'],
  dns: ['security', 'network'],
  'cert-lifecycle': ['security', 'ssl'],
  discover: ['security', 'integrity'],
  snapshot: ['settings', 'governance'],
  migrate: ['settings', 'governance'],
  'config-drift': ['settings', 'governance'],
  webhook: ['settings', 'settings'],
}

const DEFAULT_HUB = 'dashboard'

interface RouteState {
  hub: string
  tab: string
  section: string
  /** 视图自定义查询参数（如 #/sites?domain=…），原样保留并透传，不参与路由解析。 */
  extra: string
}

function parseHash(hash: string): RouteState {
  const raw = String(hash || '').replace(/^#/, '')
  const [path, query = ''] = raw.split('?')
  const parts = path.replace(/^\/+/, '').split('/').filter(Boolean)
  const params = new URLSearchParams(query)
  const section = params.get('section') ?? ''
  params.delete('section')
  return { hub: parts[0] ?? '', tab: parts[1] ?? '', section, extra: params.toString() }
}

function hashFor(route: RouteState): string {
  const hub = route.hub || DEFAULT_HUB
  const tab = route.tab ? `/${route.tab}` : ''
  const params = new URLSearchParams(route.extra)
  if (route.section) params.set('section', route.section)
  const query = params.toString()
  return `#/${hub}${tab}${query ? `?${query}` : ''}`
}

/** 空 hash 归位概览；旧二级书签按 LEGACY_SUB 换到新 tab + 分区。 */
function normalizeRoute(route: RouteState): RouteState {
  if (!route.hub) return { hub: DEFAULT_HUB, tab: '', section: '', extra: route.extra }
  const legacy = route.tab ? LEGACY_SUB[route.tab] : undefined
  if (legacy) return { hub: legacy[0], tab: legacy[1], section: route.tab, extra: route.extra }
  return route
}

/** 用当前位置覆盖 URL（不新增历史条目），避免旧书签重定向后「后退」再被弹回。 */
function replaceHash(route: RouteState): void {
  const next = hashFor(route)
  if (window.location.hash === next) return
  try {
    window.history.replaceState(null, '', next)
  } catch {
    window.location.hash = next // file:// 等不允许 replaceState 的环境：退回普通赋值
  }
}

function tr(key: string | undefined, fallback: string): string {
  return key ? t(key, undefined, fallback) : fallback
}

function hubLabel(hub: HubDef): string {
  return tr(hub.labelKey, hub.label)
}

function tabLabel(tab: HubTab): string {
  return tr(tab.labelKey, tab.label)
}

function sectionLabel(section: HubSection): string {
  return tr(section.labelKey, section.label)
}

// ===== 通用小部件 =====
function SvgIcon(props: { paths: string[]; size?: number }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={props.size ?? 20}
      height={props.size ?? 20}
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <For each={props.paths}>{(d) => <path d={d} />}</For>
    </svg>
  )
}

function ViewLoading() {
  return <LoadingState variant="skeleton" lines={4} minHeight="160px" />
}

function NotFound(props: { path?: string; onSearch?: () => void }) {
  return (
    <div class="app-notfound" role="alert">
      <div class="app-notfound-code">404</div>
      <h2>{tr('common.notFoundTitle', '这个页面不存在')}</h2>
      <p>
        {tr('common.notFoundDesc', '地址可能输错了，或者页面已经搬走了。别急，用下面的按钮回到正轨。')}
        <Show when={props.path}>
          <span class="app-notfound-path">{props.path}</span>
        </Show>
      </p>
      <div class="app-notfound-actions">
        <a class="btn btn-primary" href="#/dashboard">
          {tr('common.notFoundHome', '返回概览')}
        </a>
        <Show when={props.onSearch}>
          <button type="button" class="btn" onClick={() => props.onSearch?.()}>
            {tr('common.notFoundSearch', '去搜索')}
          </button>
        </Show>
      </div>
    </div>
  )
}

// ===== 全局搜索（最小命令面板：只搜已登记导航，不假造结果） =====
interface CommandEntry {
  path: string
  label: string
  group: string
}

function buildCommands(): CommandEntry[] {
  const out: CommandEntry[] = []
  for (const hub of HUB_DEFS) {
    const hl = hubLabel(hub)
    out.push({ path: hub.id, label: hl, group: tr('common.nav', '导航') })
    for (const tab of hub.tabs) {
      const tl = tabLabel(tab)
      out.push({ path: `${hub.id}/${tab.sub}`, label: `${hl} / ${tl}`, group: hl })
      for (const section of tab.sections ?? []) {
        out.push({
          path: `${hub.id}/${tab.sub}?section=${section.view}`,
          label: `${hl} / ${tl} / ${sectionLabel(section)}`,
          group: `${hl} / ${tl}`,
        })
      }
    }
  }
  return out
}

function CommandPalette(props: { onClose: () => void; onPick: (path: string) => void }) {
  const [query, setQuery] = createSignal('')
  const [active, setActive] = createSignal(0)
  let inputEl: HTMLInputElement | undefined

  onSettled(() => inputEl?.focus())

  const commands = createMemo(() => buildCommands())
  const filtered = createMemo(() => {
    const q = query().trim().toLowerCase()
    const all = commands()
    if (!q) return all.slice(0, 40)
    return all.filter((c) => c.label.toLowerCase().includes(q) || c.path.includes(q)).slice(0, 40)
  })

  const move = (delta: number) => {
    const max = filtered().length - 1
    if (max < 0) return
    setActive((index) => Math.min(max, Math.max(0, index + delta)))
  }

  const pick = (index: number) => {
    const item = filtered()[index]
    if (item) props.onPick(item.path)
  }

  return (
    <div
      class="app-palette-mask"
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <div class="app-palette" role="dialog" aria-modal="true" aria-label={tr('common.search', '搜索')}>
        <div class="app-palette-head">
          <SvgIcon paths={ICONS.search} />
          <input
            ref={(el) => (inputEl = el)}
            class="app-palette-input"
            type="search"
            value={query()}
            placeholder={tr('common.searchPlaceholder', '搜索功能或设置…')}
            aria-label={tr('common.search', '搜索')}
            aria-controls="app-palette-list"
            aria-activedescendant={filtered()[active()] ? `app-palette-opt-${active()}` : undefined}
            onInput={(event) => {
              setQuery(event.currentTarget.value)
              setActive(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                move(1)
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                move(-1)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                pick(active())
              }
            }}
          />
          <kbd class="app-kbd">Esc</kbd>
        </div>
        <Show
          when={filtered().length > 0}
          fallback={
            <EmptyState
              compact
              title={tr('common.searchEmptyTitle', '没有匹配的功能')}
              description={tr('common.searchEmptyDesc', '换个关键词试试，比如「网站」「日志」「设置」。')}
            />
          }
        >
          <ul class="app-palette-list" id="app-palette-list" role="listbox">
            <For each={filtered()}>
              {(item, index) => (
                <li
                  id={`app-palette-opt-${index()}`}
                  class={['app-palette-item', { 'is-active': active() === index() }]}
                  role="option"
                  aria-selected={active() === index() ? 'true' : 'false'}
                  onMouseEnter={() => setActive(index())}
                  onClick={() => pick(index())}
                >
                  <span class="app-palette-label">{item.label}</span>
                  <span class="app-palette-group">{item.group}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div class="app-palette-foot">
          <span><kbd class="app-kbd">↑</kbd><kbd class="app-kbd">↓</kbd> 选择</span>
          <span><kbd class="app-kbd">Enter</kbd> 打开</span>
          <span><kbd class="app-kbd">Ctrl K</kbd> 开关</span>
        </div>
      </div>
    </div>
  )
}

// ===== hub 主体：tab 条 → 分区条 → 懒加载视图 =====
function HubBody(props: { hub: HubDef; tab: HubTab; section?: HubSection }) {
  const showTabs = () => props.hub.tabs.length > 1
  const showSections = () => (props.tab.sections?.length ?? 0) > 1
  const currentSection = () => props.section ?? props.tab.sections?.[0]
  const activeView = () => currentSection()?.view ?? props.tab.sub

  const tabItems = (): TabItem[] =>
    props.hub.tabs.map((tab) => ({ id: tab.sub, label: tabLabel(tab) }))
  const sectionItems = (): TabItem[] =>
    (props.tab.sections ?? []).map((section) => ({ id: section.view, label: sectionLabel(section) }))

  return (
    <div class="app-hub">
      <Show when={showTabs()}>
        <Tabs
          class="app-hub-tabs"
          tabs={tabItems()}
          active={props.tab.sub}
          onChange={(id) => navigateTo(props.hub.id, id)}
          ariaLabel={`${hubLabel(props.hub)} ${tr('common.sections', '分区')}`}
          idPrefix={`hub-${props.hub.id}`}
        />
      </Show>
      <Show when={showSections()}>
        <Tabs
          class="app-section-tabs"
          tabs={sectionItems()}
          active={currentSection()?.view ?? ''}
          onChange={(id) => navigateTo(props.hub.id, props.tab.sub, id)}
          ariaLabel={`${tabLabel(props.tab)} ${tr('common.sections', '分区')}`}
          idPrefix={`sec-${props.hub.id}-${props.tab.sub}`}
        />
      </Show>
      <div class="app-view" role="region" aria-label={tabLabel(props.tab)}>
        <ActiveView viewKey={activeView()} />
      </div>
    </div>
  )
}

function ActiveView(props: { viewKey: string }) {
  const view = createMemo(() => viewFor(props.viewKey))
  return (
    <Show when={view()} fallback={<NotFound />}>
      {(component) => (
        <AsyncBoundary fallback={<ViewLoading />}>
          <Dynamic component={component()} />
        </AsyncBoundary>
      )}
    </Show>
  )
}

function navigateTo(hubId: string, tabId?: string, sectionId?: string): void {
  const next = `#/${hubId}${tabId ? `/${tabId}` : ''}${sectionId ? `?section=${sectionId}` : ''}`
  if (window.location.hash === next) return
  window.location.hash = next
}

// ===== 主壳 =====
export default function Shell(props: { children?: JSX.Element }) {
  const [route, setRoute] = createSignal<RouteState>(normalizeRoute(parseHash(window.location.hash)))
  const [drawerOpen, setDrawerOpen] = createSignal(false)
  const [searchOpen, setSearchOpen] = createSignal(false)
  let hamburgerEl: HTMLButtonElement | undefined
  let firstNavEl: HTMLAnchorElement | undefined

  const hub = createMemo(() => HUB_DEFS.find((item) => item.id === route().hub))
  const tab = createMemo(() => {
    const current = hub()
    if (!current) return undefined
    return current.tabs.find((item) => item.sub === route().tab) ?? current.tabs[0]
  })
  const section = createMemo(() => {
    const current = tab()
    if (!current?.sections?.length) return undefined
    return current.sections.find((item) => item.view === route().section) ?? current.sections[0]
  })

  // 面板入口（ADR-0081 S3）：URL 来自 /api/v1/system/info 的 panel 投影，只在
  // 面板插件已安装并启用（且已被允许托管资产）时非空。default_entry=panel 但
  // 入口缺失 = 后端已回退主壳，这里给一句提示，不假装面板可用。
  const panelEntryURL = () => systemInfo()?.panel?.entry_url ?? ''
  const panelFallback = () => systemInfo()?.panel?.default_entry === 'panel' && !panelEntryURL()

  const pageTitle = createMemo(() => {
    const current = hub()
    if (!current) return tr('common.notFoundTitle', '页面不存在')
    const currentTab = tab()
    const currentSection = section()
    const parts = [hubLabel(current)]
    if (current.tabs.length > 1 && currentTab) parts.push(tabLabel(currentTab))
    if ((currentTab?.sections?.length ?? 0) > 1 && currentSection) parts.push(sectionLabel(currentSection))
    return parts.join(' / ')
  })

  onSettled(() => {
    // 首帧归一：空 hash 归位概览、旧书签直接换到新地址（replaceState 不留历史）。
    replaceHash(route())

    const onHash = () => {
      const next = normalizeRoute(parseHash(window.location.hash))
      replaceHash(next)
      setRoute(next)
      setDrawerOpen(false)
      setSearchOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if ((event.ctrlKey || event.metaKey) && !event.altKey && key === 'k') {
        event.preventDefault()
        setSearchOpen((open) => !open)
        return
      }
      if (event.key !== 'Escape') return
      if (searchOpen()) {
        setSearchOpen(false)
        return
      }
      if (drawerOpen()) setDrawerOpen(false)
    }
    window.addEventListener('hashchange', onHash)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('keydown', onKeyDown)
    }
  })

  // 遮罩打开时锁 body 滚动（抽屉 / 命令面板共用）。
  createEffect(
    () => drawerOpen() || searchOpen(),
    (locked) => {
      document.body.classList.toggle('app-overlay-open', locked)
      return () => document.body.classList.remove('app-overlay-open')
    },
  )

  // 焦点跟手：打开抽屉聚焦第一项，关闭还给汉堡按钮（初始 false 不抢焦点）。
  createEffect(
    () => drawerOpen(),
    (open, prev) => {
      if (open) firstNavEl?.focus()
      else if (prev) hamburgerEl?.focus()
    },
  )

  createEffect(
    () => pageTitle(),
    (title) => {
      document.title = title ? `${title} · Kore` : 'Kore'
    },
  )

  const activeHubId = () => hub()?.id ?? ''
  const resolved = createMemo(() => {
    const currentHub = hub()
    const currentTab = tab()
    if (!currentHub || !currentTab) return null
    return { hub: currentHub, tab: currentTab, section: section(), extra: route().extra }
  })

  return (
    <div class="app-shell">
      <Show when={drawerOpen()}>
        <div class="app-drawer-backdrop" aria-hidden="true" onClick={() => setDrawerOpen(false)} />
      </Show>
      <aside
        id="app-sidebar"
        class={['app-sidebar', { 'is-open': drawerOpen() }]}
        aria-label={tr('nav.mainLabel', '主导航')}
      >
        <div class="app-brand">
          <span class="app-brand-mark" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
              <rect x="1.25" y="1.25" width="25.5" height="25.5" rx="7.5" stroke="currentColor" stroke-width="1.5" opacity=".45" />
              <path
                d="M9 8v12M9 14l7.5-6M9 14l7.5 6"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <span class="app-brand-text">
            <span class="app-brand-name">Kore</span>
            <span class="app-brand-sub">{tr('nav.brandSub', '控制台')}</span>
          </span>
        </div>
        <nav class="app-nav">
          <For each={HUB_DEFS}>
            {(item) => (
              <a
                href={`#/${item.id}`}
                ref={(el) => {
                  if (item.id === HUB_DEFS[0].id) firstNavEl = el
                }}
                class={['app-nav-item', { 'is-active': activeHubId() === item.id }]}
                aria-current={activeHubId() === item.id ? 'page' : undefined}
                onClick={() => setDrawerOpen(false)}
              >
                <span class="app-nav-icon">
                  <SvgIcon paths={item.icon} />
                </span>
                <span class="app-nav-label">{hubLabel(item)}</span>
              </a>
            )}
          </For>
        </nav>
        <div class="app-sidebar-foot">
          <span class="app-sidebar-version">SolidJS · ADR-0080</span>
        </div>
      </aside>

      <div class="app-main">
        <header class="app-topbar">
          <button
            ref={(el) => (hamburgerEl = el)}
            type="button"
            class="app-icon-btn app-menu-btn"
            aria-label={tr('nav.menu', '打开导航')}
            aria-expanded={drawerOpen() ? 'true' : 'false'}
            aria-controls="app-sidebar"
            onClick={() => setDrawerOpen((open) => !open)}
          >
            <SvgIcon paths={ICONS.menu} />
          </button>
          <div class="app-topbar-title" title={pageTitle()}>
            {pageTitle()}
          </div>
          <div class="app-topbar-actions">
            <Show when={panelEntryURL()}>
              {(url) => (
                <a
                  class="app-icon-btn"
                  href={url()}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={tr('nav.panel', '面板')}
                  title={tr('nav.panelHint', '在新标签页打开 Web 面板')}
                >
                  <SvgIcon paths={ICONS.panel} />
                </a>
              )}
            </Show>
            <button
              type="button"
              class="app-icon-btn app-search-btn"
              aria-label={tr('common.searchShortcut', '搜索（Ctrl+K）')}
              title={tr('common.searchShortcut', '搜索（Ctrl+K）')}
              aria-haspopup="dialog"
              aria-expanded={searchOpen() ? 'true' : 'false'}
              onClick={() => setSearchOpen(true)}
            >
              <SvgIcon paths={ICONS.search} />
              <span class="app-search-label">{tr('common.search', '搜索')}</span>
              <kbd class="app-kbd app-search-kbd">Ctrl K</kbd>
            </button>
            <a
              class="app-icon-btn"
              href="#/monitor/alert"
              aria-label={tr('nav.alert', '告警')}
              title={tr('nav.alert', '告警')}
            >
              <SvgIcon paths={ICONS.bell} />
            </a>
            <button
              type="button"
              class="app-icon-btn"
              aria-label={effectiveTheme() === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              title={effectiveTheme() === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
              onClick={() => toggleTheme()}
            >
              <SvgIcon paths={effectiveTheme() === 'dark' ? ICONS.sun : ICONS.moon} />
            </button>
            <button
              type="button"
              class="app-icon-btn app-locale-btn"
              aria-label={`${tr('settings.language.label', '界面语言')}：${locale() === 'zh-CN' ? '中文' : 'English'}`}
              title={`${tr('settings.language.label', '界面语言')}：${locale() === 'zh-CN' ? '中文' : 'English'}`}
              onClick={() => setLocale(locale() === 'zh-CN' ? 'en-US' : 'zh-CN')}
            >
              <SvgIcon paths={ICONS.globe} />
              <span class="app-locale-text">{locale() === 'zh-CN' ? '中' : 'EN'}</span>
            </button>
            <a
              class="app-icon-btn"
              href="#/settings"
              aria-label={tr('nav.settings', '设置')}
              title={tr('nav.settings', '设置')}
            >
              <SvgIcon paths={ICONS.settings} />
            </a>
          </div>
        </header>

        <Show when={panelFallback()}>
          <div class="app-panel-fallback" role="status">
            <SvgIcon paths={ICONS.panel} />
            <span>
              {tr('nav.panelFallback', '已配置默认进入面板，但面板插件未安装或未启用，已回退到主壳。')}
            </span>
          </div>
        </Show>

        {props.children}

        <main id="app-view" class="app-content">
          <Show
            when={resolved()}
            fallback={<NotFound path={hashFor(route())} onSearch={() => setSearchOpen(true)} />}
          >
            {(current) => (
              <HubBody hub={current().hub} tab={current().tab} section={current().section} />
            )}
          </Show>
        </main>
      </div>

      <Show when={searchOpen()}>
        <CommandPalette
          onClose={() => setSearchOpen(false)}
          onPick={(path) => {
            setSearchOpen(false)
            window.location.hash = `#/${path}`
          }}
        />
      </Show>
    </div>
  )
}
