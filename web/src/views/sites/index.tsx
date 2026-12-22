// 此 key 对应旧模块 web/sites.js（站点编辑来自 web/site-edit.js）。
// 网站管理：站点列表与搜索、建站向导、详情（运行状态 / 克隆 / 流量 / 访问保护 / 配置编辑器）、
// 启停与删除、插件缺失时一键安装、nginx 不可用时的三个可执行选项。
// 契约逐项对照 kore-plugin-site/info.json 与 methods.go；视图只经 ./api.ts 发请求。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { EmptyState, Loading } from '../../components'
import {
  SITE_PLUGIN_ID,
  errText,
  findInstalledPlugin,
  isPluginMissing,
  site,
  siteHint,
} from './api'
import { tt } from './copy'
import { Chip } from './shared'
import type { ChipTone } from './shared'
import { ResultCard } from './shared'
import type { ResultView } from './shared'
import ConfigPanel from './ConfigPanel'
import Detail from './Detail'
import InstallCard from './InstallCard'
import NginxNotice from './NginxNotice'
import SiteRow from './SiteRow'
import Wizard from './Wizard'
import type { SiteDeleteResult, SiteInfo, SiteListResult, SiteToggleResult } from './types'
import './sites.css'

/** 插件在本机的可用状态。 */
type PluginAvailability = 'unknown' | 'ready' | 'missing' | 'disabled'
/** 列表筛选。 */
type ListFilter = 'all' | 'on' | 'off'
/** 状态栏语气。 */
type StatusTone = 'muted' | 'ok' | 'error'

/** 解析深链：`#/sites?domain=<域名>` 或 `#/sites/<域名>`（旧视图支持两种写法）。 */
function deepLinkDomain(raw: string): string {
  const hash = String(raw || '')
  const match = hash.match(/[?&]domain=([^&]+)/)
  if (match) {
    try {
      return decodeURIComponent(match[1])
    } catch {
      return match[1]
    }
  }
  const parts = hash
    .replace(/^#\/?/, '')
    .split('?')[0]
    .split('/')
  const knownTabs = ['sites', 'appdeploy', 'runtimes']
  if (parts[0] === 'sites' && parts[1] && !knownTabs.includes(parts[1])) {
    try {
      return decodeURIComponent(parts[1])
    } catch {
      return parts[1]
    }
  }
  return ''
}

/** nginx 命令通道的白话标签。 */
function nginxLabel(mode: string | undefined): { tone: ChipTone; label: string } {
  if (mode === 'host') return { tone: 'ok', label: tt('nginx.modeHost', '宿主 nginx') }
  if (mode === 'docker') return { tone: 'ok', label: tt('nginx.modeDocker', '容器 nginx') }
  if (mode === 'off') return { tone: 'na', label: tt('nginx.modeOff', '未检测到 nginx') }
  return { tone: 'na', label: mode || tt('nginx.modeUnknown', '未检测') }
}

/** 网站管理视图（默认导出，registry.tsx 懒加载）。 */
export default function SitesView() {
  const [plugin, setPlugin] = createSignal<PluginAvailability>('unknown')
  const [list, setList] = createSignal<SiteListResult | null>(null)
  const [listError, setListError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(false)
  const [statusText, setStatusText] = createSignal('')
  const [statusTone, setStatusTone] = createSignal<StatusTone>('muted')
  const [result, setResult] = createSignal<ResultView | null>(null)
  const [query, setQuery] = createSignal('')
  const [filter, setFilter] = createSignal<ListFilter>('all')
  const [configOpen, setConfigOpen] = createSignal(false)
  const [detailDomain, setDetailDomain] = createSignal<string | null>(null)
  const [detailRevision, setDetailRevision] = createSignal(0)
  let disposed = false
  let detailHost: HTMLDivElement | undefined
  let deepLinkHandled = false
  // 主壳首帧会把不认识的 query 归一掉（hashFor 只保留 section），所以在组件创建时
  // 先抓一份原始 hash；`#/sites/<域名>` 形式不受影响。
  const initialHash = window.location.hash

  function setStatus(text: string, tone: StatusTone = 'muted') {
    setStatusText(text)
    setStatusTone(tone)
  }

  const sites = () => list()?.sites ?? []
  const counts = createMemo(() => {
    const all = sites()
    return {
      total: all.length,
      on: all.filter((item) => item.enabled).length,
      confirmed: all.filter((item) => item.enabled && item.test_ok && item.reloaded).length,
    }
  })
  const filteredSites = createMemo(() => {
    const keyword = query().trim().toLowerCase()
    const mode = filter()
    return sites().filter((item) => {
      if (keyword && !item.domain.includes(keyword)) return false
      if (mode === 'on' && !item.enabled) return false
      if (mode === 'off' && item.enabled) return false
      return true
    })
  })
  const nginx = () => nginxLabel(list()?.nginx_mode)
  // InstallCard 只接受三态；'ready' 时该卡片根本不会渲染（Show 包裹）。
  const installState = (): 'unknown' | 'missing' | 'disabled' => {
    const current = plugin()
    return current === 'ready' ? 'unknown' : current
  }

  async function loadList(silent = false): Promise<SiteListResult | null> {
    setLoading(true)
    try {
      const data = await site<SiteListResult>('list')
      if (disposed) return null
      setPlugin('ready')
      setList(data)
      setListError(null)
      if (!silent) {
        setStatus(
          data.sites.length
            ? tt('page.loaded', '站点列表已刷新')
            : tt('page.loadedEmpty', '还没有站点：在上面填一个域名、点「一键创建站点」就能建好第一个'),
          'ok',
        )
      }
      openDeepLink(data)
      return data
    } catch (err) {
      if (disposed) return null
      const error = toApiError(err)
      if (isPluginMissing(error)) {
        // 新用户第一次点进「网站」的常见状态：内核没装站点插件。给一键安装入口，不留死胡同。
        setPlugin('missing')
        setList(null)
        setListError(null)
        if (!silent) setStatus(tt('page.needPlugin', '网站管理要先装站点插件：点下面的「一键安装站点插件」，装好就能建站'), 'error')
      } else {
        setListError(error)
        if (!silent) {
          const hint = siteHint(error)
          setStatus(`${tt('page.loadFail', '站点列表读取失败：')}${errText(error)}${hint ? ` ${hint}` : ''}`, 'error')
        }
      }
      return null
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  async function probePlugin(): Promise<PluginAvailability> {
    try {
      const installed = await findInstalledPlugin(SITE_PLUGIN_ID)
      if (!installed) return 'missing'
      return installed.enabled ? 'ready' : 'disabled'
    } catch {
      // 插件列表读不到不阻断本页：照常尝试 invoke，真实错误由 loadList 展示。
      return 'unknown'
    }
  }

  async function bootstrap() {
    const state = await probePlugin()
    if (disposed) return
    setPlugin(state)
    if (state === 'missing' || state === 'disabled') return
    await loadList()
  }

  onSettled(() => {
    void bootstrap()
    return () => {
      disposed = true
    }
  })

  function openDeepLink(fresh: SiteListResult) {
    if (deepLinkHandled) return
    const domain = deepLinkDomain(initialHash)
    if (!domain) {
      deepLinkHandled = true
      return
    }
    deepLinkHandled = true
    const known = (fresh.sites ?? []).some((item) => item.domain === domain)
    if (!known) {
      setStatus(tt('page.deepLinkUnknown', '链接里的站点 {domain} 不在列表里：可能已被删除，已回到站点列表', { domain }), 'error')
      return
    }
    openDetail(domain)
  }

  function openDetail(domain: string) {
    setDetailDomain(domain)
    queueMicrotask(() => detailHost?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
  }

  async function toggleSite(info: SiteInfo) {
    const label = info.enabled ? tt('row.disable', '停用') : tt('row.enable', '启用')
    setStatus(tt('page.toggling', '正在{label} {domain}…', { label, domain: info.domain }))
    try {
      const data = await site<SiteToggleResult>(info.enabled ? 'disable' : 'enable', { domain: info.domain })
      if (disposed) return
      setResult({ title: `${label}${tt('page.resultSuffix', '结果')} · ${info.domain}`, data: { ...data } })
      setStatus(
        tt('page.toggled', '已{label} {domain}（applied={applied}，reloaded={reloaded}）', {
          label,
          domain: info.domain,
          applied: String(data.applied),
          reloaded: String(data.reloaded),
        }),
        'ok',
      )
      setDetailRevision((n) => n + 1)
      await loadList(true)
    } catch (err) {
      if (disposed) return
      setResult({ title: `${label}${tt('page.failSuffix', '失败')} · ${info.domain}`, error: toApiError(err) })
      setStatus(`${label}${tt('page.failSuffix', '失败')}：${errText(err)}`, 'error')
    }
  }

  function handleDeleted(domain: string, data: SiteDeleteResult) {
    setResult({ title: `${tt('page.deleteResult', '删除结果')} · ${domain}`, data: { ...data } })
    setStatus(tt('page.deleted', '已处理删除：{domain}', { domain }), 'ok')
    if (detailDomain() === domain) setDetailDomain(null)
    void loadList(true)
  }

  function handleRowError(title: string, error: ApiError) {
    setResult({ title, error })
    setStatus(`${title}：${errText(error)}`, 'error')
  }

  async function connectContainer() {
    const name = list()?.nginx_container
    if (!name) return
    setStatus(tt('nginx.connecting', '正在把插件连接到 nginx 容器 {name}…', { name }))
    try {
      await site('config.set', { values: { nginx_mode: 'docker', docker_container: name } })
      if (disposed) return
      setStatus(tt('nginx.connected', '已连接 nginx 容器 {name}，正在重新检测…', { name }), 'ok')
      const fresh = await loadList(true)
      if (String(fresh?.nginx_mode) === 'off') {
        setStatus(
          tt(
            'nginx.stillOff',
            '已保存容器连接，但当前仍未检测到可用的 nginx：请确认容器在运行、且 conf.d 已挂载到宿主目录',
          ),
          'error',
        )
      } else {
        setStatus(tt('nginx.switched', '已切换到容器模式：现在建站会真正校验并 reload nginx'), 'ok')
      }
    } catch (err) {
      if (!disposed) setStatus(`${tt('nginx.connectFail', '连接容器失败：')}${errText(err)} ${siteHint(err)}`, 'error')
    }
  }

  function focusDomainField() {
    const input = document.querySelector<HTMLInputElement>('[data-field="domain"]')
    if (!input) return
    input.focus()
    input.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  return (
    <section class="sites-page">
      <header class="sites-head">
        <div class="sites-head-main">
          <h2 class="sites-title">{tt('page.title', '网站')}</h2>
          <p class="sites-sub">
            {tt(
              'page.subtitle',
              '填域名一次提交即可建站：目录自动推断并可选自动创建；SSL 与伪静态收在高级选项，点域名继续管理。',
            )}
          </p>
        </div>
        <div class="sites-head-actions">
          {/* aria-* 布尔属性在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
          <button
            type="button"
            class="btn btn-ghost"
            aria-expanded={configOpen() ? 'true' : 'false'}
            onClick={() => setConfigOpen((open) => !open)}
          >
            {configOpen() ? tt('page.configClose', '收起连接配置') : tt('page.config', '连接配置')}
          </button>
          <button
            type="button"
            class="btn"
            disabled={loading() || plugin() === 'missing' || plugin() === 'disabled'}
            onClick={() => void loadList()}
          >
            {loading() ? tt('page.refreshing', '刷新中…') : tt('page.refresh', '刷新')}
          </button>
        </div>
      </header>

      <Show when={plugin() === 'ready' && list()}>
        <div class="sites-hero" aria-label={tt('page.summary', '站点概况')}>
          <div class="sites-hero-main">
            <span class="sites-hero-num">{counts().total}</span>
            <span class="sites-hero-label">{tt('page.siteCount', '个站点')}</span>
          </div>
          <div class="sites-hero-meta">
            <Chip tone={nginx().tone} label={nginx().label} title={list()?.nginx_reason} />
            <span class="sites-hero-line">
              {tt('page.heroLine', '运行中 {on} · 已确认生效 {ok}', {
                on: String(counts().on),
                ok: String(counts().confirmed),
              })}
            </span>
          </div>
        </div>
      </Show>

      <Show when={statusText()}>
        <p
          role="status"
          class={[
            'sites-status',
            { 'is-ok': statusTone() === 'ok', 'is-error': statusTone() === 'error' },
          ]}
        >
          {statusText()}
        </p>
      </Show>

      <ResultCard result={result()} onDismiss={() => setResult(null)} />

      <Show when={plugin() !== 'ready'}>
        <InstallCard
          state={installState()}
          onInstalled={() => {
            void probePlugin().then((state) => {
              if (disposed) return
              setPlugin(state)
              if (state === 'ready') void loadList()
            })
          }}
          setStatus={setStatus}
        />
      </Show>

      <Show when={plugin() === 'ready'}>
        <Wizard
          defaultRootBase={list()?.default_root_base ?? ''}
          installCommand={list()?.nginx_install_command ?? ''}
          nginxContainer={list()?.nginx_container ?? ''}
          onConnect={() => void connectContainer()}
          onOpenConfig={() => setConfigOpen(true)}
          onStatus={setStatus}
          onCreated={() => void loadList(true)}
          onManage={openDetail}
          onGoFiles={() => {
            window.location.hash = '#/files/files'
          }}
        />
      </Show>

      <Show when={plugin() === 'ready'}>
        <NginxNotice
          visible={String(list()?.nginx_mode) === 'off'}
          reason={list()?.nginx_reason}
          installCommand={list()?.nginx_install_command ?? ''}
          nginxContainer={list()?.nginx_container ?? ''}
          onConnect={() => void connectContainer()}
          onOpenConfig={() => setConfigOpen(true)}
          setStatus={setStatus}
        />
      </Show>

      <Show when={configOpen() && plugin() === 'ready'}>
        <ConfigPanel
          onSaved={() => {
            void loadList(true)
          }}
        />
      </Show>

      <section class="panel sites-list-panel" aria-label={tt('page.listAria', '站点列表')}>
        <div class="panel-head sites-panel-head">
          <span class="panel-title">{tt('page.listTitle', '站点列表')}</span>
          <div class="panel-meta sites-panel-meta">
            <span>
              {sites().length
                ? tt('page.listMeta', '共 {n} 个站点', { n: String(sites().length) })
                : ''}
            </span>
          </div>
        </div>

        <Show when={sites().length > 0}>
          <div class="sites-toolbar">
            <input
              class="field-input sites-search"
              type="search"
              placeholder={tt('page.searchPlaceholder', '搜索域名…')}
              aria-label={tt('page.searchAria', '搜索站点域名')}
              value={query()}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
            <div class="sites-filters" role="group" aria-label={tt('page.filterAria', '按状态筛选')}>
              {/* 同上：aria-pressed 传字符串，不传 boolean。 */}
              <For
                each={[
                  { id: 'all' as ListFilter, label: tt('page.filterAll', '全部') },
                  { id: 'on' as ListFilter, label: tt('page.filterOn', '运行中') },
                  { id: 'off' as ListFilter, label: tt('page.filterOff', '已停用') },
                ]}
              >
                {(item) => (
                  <button
                    type="button"
                    class={['sites-filter', { 'is-active': filter() === item.id }]}
                    aria-pressed={filter() === item.id ? 'true' : 'false'}
                    onClick={() => setFilter(item.id)}
                  >
                    {item.label}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>

        <Show when={loading() && !list()}>
          <Loading label={tt('page.loading', '正在读取站点列表')} />
        </Show>
        <Show when={listError()}>
          {(error) => (
            <div class="sites-list-error">
              <p class="sites-error-text">
                {errText(error())}
                {siteHint(error()) ? ` ${siteHint(error())}` : ''}
              </p>
              <button type="button" class="btn" onClick={() => void loadList()}>
                {tt('page.retry', '重试')}
              </button>
            </div>
          )}
        </Show>

        <Show when={plugin() === 'ready' && !loading() && sites().length === 0}>
          <EmptyState
            title={tt('page.emptyTitle', '还没有站点')}
            description={tt('page.emptyDesc', '建好第一个站点后，这里会列出域名、生效状态与操作入口。')}
            actionText={tt('page.emptyAction', '创建第一个站点')}
            onAction={focusDomainField}
          />
        </Show>

        <Show when={sites().length > 0 && filteredSites().length === 0}>
          <div class="sites-list-empty">
            <p class="muted">{tt('page.noMatch', '没有匹配的站点：换个关键词或清除筛选。')}</p>
            <button
              type="button"
              class="btn btn-ghost is-sm"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              {tt('page.clearFilter', '清除筛选')}
            </button>
          </div>
        </Show>

        <Show when={filteredSites().length > 0}>
          <ul class="sites-list">
            <For each={filteredSites()}>
              {(item) => (
                <SiteRow
                  site={item}
                  onManage={openDetail}
                  onToggle={(target) => void toggleSite(target)}
                  onDeleted={handleDeleted}
                  onError={handleRowError}
                />
              )}
            </For>
          </ul>
        </Show>

        <Show when={plugin() === 'missing'}>
          <p class="sites-note sites-list-hint">
            {tt('page.installFirst', '站点插件装好后，这里会列出你已经建好的站点。')}
          </p>
        </Show>
        <Show when={plugin() === 'disabled'}>
          <p class="sites-note sites-list-hint">
            {tt('page.enableFirst', '启用站点插件后，这里会列出你已经建好的站点。')}
          </p>
        </Show>
      </section>

      <div ref={(el) => (detailHost = el)}>
        <For each={detailDomain() ? [detailDomain() as string] : []}>
          {(domain) => (
            <Detail
              domain={domain}
              revision={detailRevision()}
              onClose={() => setDetailDomain(null)}
              onChanged={() => void loadList(true)}
              onStatus={setStatus}
            />
          )}
        </For>
      </div>
    </section>
  )
}
