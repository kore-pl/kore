// 两张状态卡：插件（运行 / 空闲 / 停用 / 异常 + 常驻槽位）与告警（severity 计数 + 最近条目）。
// 数据各自独立降级：一张卡失败不影响另一张；空态都给下一步出口。
import { For, Show } from 'solid-js'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import { formatTime } from '../../utils/format'
import { Chip, EmptyLine, SectionHead } from './parts'
import { errorOf, type AlertsList, type Loadable, type PluginStatus, type SupervisorStats } from './types'
import { countAlerts, countPlugins, isUpgradable, pluginRuntimeState, severityTone, sortPlugins } from './system'

const PLUGIN_ROWS = 6
const ALERT_ROWS = 6

/** 今天的告警只显示时分秒，旧告警显示「月-日 时:分」，不把过期告警伪装成刚刚发生。 */
function severityLabel(severity: string): string {
  if (severity === 'critical') return '严重'
  if (severity === 'warning') return '警告'
  return '提示'
}

function shortTime(iso: string): string {
  const text = formatTime(iso)
  if (text === '—') return text
  const today = formatTime(new Date(), { dateOnly: true })
  return text.startsWith(today) ? text.slice(11) : text.slice(5, 16)
}

export interface PluginsCardProps {
  plugins: Loadable<PluginStatus[]>
  supervisor: SupervisorStats | null
  onRetry: () => void
}

export function PluginsCard(props: PluginsCardProps) {
  const list = () => props.plugins.data ?? []
  const counts = () => countPlugins(list())
  const sorted = () => sortPlugins(list())
  const meta = () =>
    props.plugins.status === 'ok' ? `${counts().total} 个已装 · ${counts().running} 个运行中` : ''

  return (
    <section class="dash-card" aria-labelledby="dash-plugins-title">
      <SectionHead titleId="dash-plugins-title" title="插件" meta={meta()} href="#/store/plugins" linkText="管理" />
      <div class="dash-card-body">
        <Show when={props.plugins.status === 'loading'}>
          <Loading inline label="正在读取插件" />
        </Show>

        <Show when={props.plugins.status === 'error'}>
          <ErrorState
            compact
            title="插件列表读取失败"
            message={errorOf(props.plugins)?.message ?? '无法读取插件列表'}
            hint="插件状态不影响你继续使用其它页面；可点重试，或去插件管理页查看。"
            code={errorOf(props.plugins)?.code}
            onRetry={props.onRetry}
          />
        </Show>

        <Show when={props.plugins.status === 'ok'}>
          <Show
            when={list().length > 0}
            fallback={
              <EmptyLine
                icon="plug"
                title="还没有安装插件"
                text="内核只做调度；监控、站点、数据库等能力都来自插件，装好后概览才会出现对应数据。"
                href="#/store"
                action="去软件商店"
              />
            }
          >
            <div class="dash-stat-row">
              <Chip tone="ok" text={`运行中 ${counts().running}`} />
              <Chip tone="na" text={`空闲 ${counts().idle}`} />
              <Chip tone="na" text={`已停用 ${counts().disabled}`} />
              <Chip
                tone={counts().failed > 0 ? 'fail' : 'na'}
                text={`异常 ${counts().failed}`}
                detail={counts().failed > 0 ? '有插件进程运行失败，去插件管理看日志' : undefined}
              />
            </div>
            <Show when={props.supervisor}>
              {(supervisor) => (
                <p class="dash-caption">
                  常驻 {supervisor().resident}/{supervisor().resident_max} · 可用槽位 {supervisor().lazy_slots} · 累计重启{' '}
                  {supervisor().restarts}
                  <Show when={counts().crashes > 0}> · 崩溃 {counts().crashes}</Show>
                </p>
              )}
            </Show>
            <ul class="dash-plugin-list">
              <For each={sorted().slice(0, PLUGIN_ROWS)}>
                {(plugin) => {
                  const view = pluginRuntimeState(plugin)
                  return (
                    <li class="dash-plugin-row">
                      <StatusDot tone={view.tone} label={view.label} detail={view.detail} />
                      <span class="dash-plugin-name">{plugin.name || plugin.id}</span>
                      <span class="dash-plugin-ver">v{plugin.version || '—'}</span>
                      <Show when={isUpgradable(plugin)}>
                        <span class="dash-tag is-info" title={`可更新到 ${plugin.latest_version || '新版本'}`}>
                          可更新
                        </span>
                      </Show>
                    </li>
                  )
                }}
              </For>
            </ul>
            <Show when={sorted().length > PLUGIN_ROWS}>
              <p class="dash-caption">
                还有 {sorted().length - PLUGIN_ROWS} 个插件，
                <a class="dash-link" href="#/store/plugins">
                  去插件管理看全部
                </a>
                。
              </p>
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  )
}

export interface AlertsCardProps {
  alerts: Loadable<AlertsList>
  onRetry: () => void
}

export function AlertsCard(props: AlertsCardProps) {
  const rows = () => props.alerts.data?.alerts ?? []
  const counts = () => countAlerts(rows())
  const unread = () => props.alerts.data?.unread ?? 0
  const meta = () =>
    props.alerts.status === 'ok' ? (unread() > 0 ? `${unread()} 条未读` : `${rows().length} 条记录`) : ''

  return (
    <section class="dash-card" aria-labelledby="dash-alerts-title">
      <SectionHead titleId="dash-alerts-title" title="告警" meta={meta()} href="#/monitor/alert" linkText="告警中心" />
      <div class="dash-card-body">
        <Show when={props.alerts.status === 'loading'}>
          <Loading inline label="正在读取告警" />
        </Show>

        <Show when={props.alerts.status === 'error'}>
          <ErrorState
            compact
            title="告警列表读取失败"
            message={errorOf(props.alerts)?.message ?? '无法读取告警'}
            hint="告警服务可能暂时繁忙；点重试，或稍后到告警中心查看。"
            code={errorOf(props.alerts)?.code}
            onRetry={props.onRetry}
          />
        </Show>

        <Show when={props.alerts.status === 'ok'}>
          <div class="dash-stat-row">
            <Show
              when={counts().critical + counts().warning + counts().info > 0}
              fallback={<Chip tone="ok" text="无告警" />}
            >
              <Show when={counts().critical > 0}>
                <Chip tone="fail" text={`严重 ${counts().critical}`} />
              </Show>
              <Show when={counts().warning > 0}>
                <Chip tone="warn" text={`警告 ${counts().warning}`} />
              </Show>
              <Show when={counts().info > 0}>
                <Chip tone="info" text={`提示 ${counts().info}`} />
              </Show>
            </Show>
            <Show when={unread() > 0}>
              <Chip tone="info" text={`未读 ${unread()}`} detail="铃铛上的红点口径：全库未读总数" />
            </Show>
          </div>

          <Show
            when={rows().length > 0}
            fallback={
              <EmptyLine
                icon="bell"
                title="最近没有告警"
                text="登录失败、权限拒绝、插件失败等事件会记录在这里；有历史记录也可去告警中心翻看。"
                href="#/monitor/alert"
                action="打开告警中心"
              />
            }
          >
            <ul class="dash-alert-list">
              <For each={rows().slice(0, ALERT_ROWS)}>
                {(alert) => (
                  <li class={['dash-alert-row', `is-${severityTone(alert.severity)}`, { 'is-seen': alert.seen === true }]}>
                    <span class="dash-dot" aria-hidden="true" />
                    <span class="dash-alert-sev">{severityLabel(alert.severity)}</span>
                    <span class="dash-alert-title" title={alert.detail || alert.title}>
                      {alert.title}
                    </span>
                    <span class="dash-alert-meta">
                      {shortTime(alert.ts)}
                      <Show when={(alert.count ?? 0) > 1}> · {alert.count} 次</Show>
                      <Show when={alert.seen === true}> · 已读</Show>
                    </span>
                  </li>
                )}
              </For>
            </ul>
            <Show when={rows().length > ALERT_ROWS}>
              <p class="dash-caption">
                还有 {rows().length - ALERT_ROWS} 条，
                <a class="dash-link" href="#/monitor/alert">
                  去告警中心看全部
                </a>
                。
              </p>
            </Show>
          </Show>
        </Show>
      </div>
    </section>
  )
}
