// 应用列表：状态 / 端口 / 访问地址 / 资源占用 + 行内下一步（打开、日志、启停、升级、删除）。
import { For, Show } from 'solid-js'
import { EmptyState, ErrorState, Loading, StatusDot } from '../../components'
import type { StatusTone } from '../../components'
import { MIN_METHOD_VERSION, fmtBytes, fmtTime, deploymentStatusText, tt } from './api'
import type { AppsSection } from './useApps'
import type { DeploymentView } from './types'

function statusTone(status: string): StatusTone {
  if (status === 'running') return 'ok'
  if (status === 'missing') return 'warn'
  return 'na'
}

function portsText(d: DeploymentView): string {
  const list = d.ports ?? []
  if (!list.length) return ''
  return list.map((p) => `${p.host_port || '—'} → ${p.container_port || '—'}`).join(' · ')
}

function usageText(d: DeploymentView): string {
  const usage = d.usage
  if (!usage) return ''
  const parts: string[] = []
  if (typeof usage.cpu_percent === 'number') parts.push(`CPU ${usage.cpu_percent.toFixed(1)}%`)
  if (typeof usage.mem_used_bytes === 'number') {
    parts.push(
      `内存 ${fmtBytes(usage.mem_used_bytes)}${
        typeof usage.mem_limit_bytes === 'number' && usage.mem_limit_bytes > 0
          ? ` / ${fmtBytes(usage.mem_limit_bytes)}`
          : ''
      }`,
    )
  }
  return parts.join(' · ')
}

export default function AppsPanel(props: {
  apps: AppsSection
  version: string
  canControl: boolean
  onLogs: (name: string) => void
  onUpgrade: (name: string) => void
  onDeployFirst: () => void
}) {
  const state = () => props.apps.state
  return (
    <section class="panel adp-panel" aria-label={tt('apps.title', '应用列表')}>
      <div class="panel-head">
        <span class="panel-title">{tt('apps.title', '应用列表')}</span>
        <span class="panel-meta">
          {tt('apps.meta', '状态、端口、访问地址与资源占用一览')}
          <button
            type="button"
            class="btn btn-ghost adp-mini-btn"
            disabled={state().loading}
            onClick={() => void props.apps.reload()}
          >
            {state().loading ? tt('common.refreshing', '刷新中…') : tt('apps.refresh', '刷新列表')}
          </button>
        </span>
      </div>

      <Show when={state().denied}>
        <div class="adp-banner">
          <span class="adp-notice is-fail" role="alert">
            <span class="adp-notice-text">{state().denied}</span>
          </span>
        </div>
      </Show>
      <Show when={state().notice}>
        {(notice) => (
          <div class="adp-banner">
            <div
              class={['adp-notice', notice().tone === 'ok' ? 'is-ok' : 'is-fail']}
              role={notice().tone === 'fail' ? 'alert' : 'status'}
            >
              <span class="adp-notice-text">{notice().text}</span>
              <button
                type="button"
                class="adp-notice-close"
                aria-label={tt('common.close', '关闭')}
                onClick={() => props.apps.dismissNotice()}
              >
                ×
              </button>
            </div>
          </div>
        )}
      </Show>

      <Show
        when={state().error}
        fallback={
          <Show
            when={state().loaded}
            fallback={<Loading label={tt('apps.loading', '正在读取应用列表')} minHeight="120px" />}
          >
            <Show
              when={state().deployments.length}
              fallback={
                <EmptyState
                  title={tt('apps.empty.title', '还没有应用')}
                  description={tt(
                    'apps.empty.desc',
                    '选上面的模板一键部署，或上传自己的 tar.gz / zip 制品；部署后这里会显示状态、端口与访问地址。',
                  )}
                  actionText={tt('apps.empty.action', '从模板部署第一个应用')}
                  onAction={() => props.onDeployFirst()}
                />
              }
            >
              <div class="adp-app-list">
                <For each={state().deployments}>
                  {(d) => {
                    const name = () => d.name || d.id
                    const busy = () => state().rowBusy[name()] === true
                    return (
                      <article class="adp-app" aria-label={name()}>
                        <div class="adp-app-head">
                          <h3 class="adp-app-name mono">{name()}</h3>
                          <StatusDot
                            tone={statusTone(d.status)}
                            label={deploymentStatusText(d.status)}
                            detail={`${d.containers?.length ?? 0} 个容器`}
                          />
                          <span class="adp-app-sub">
                            {tt('apps.sub', '模板 {tpl} · 创建于 {time}', {
                              tpl: d.template || 'artifact',
                              time: fmtTime(d.created_at),
                            })}
                          </span>
                        </div>
                        <dl class="adp-app-meta">
                          <Show when={portsText(d)}>
                            <div class="adp-meta-item">
                              <dt>{tt('apps.ports', '端口')}</dt>
                              <dd class="mono">{portsText(d)}</dd>
                            </div>
                          </Show>
                          <Show when={d.access_url}>
                            <div class="adp-meta-item">
                              <dt>{tt('apps.access', '访问')}</dt>
                              <dd>
                                <a
                                  class="adp-link"
                                  href={d.access_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {d.access_url}
                                </a>
                              </dd>
                            </div>
                          </Show>
                          <Show when={usageText(d)}>
                            <div class="adp-meta-item">
                              <dt>{tt('apps.usage', '占用')}</dt>
                              <dd>{usageText(d)}</dd>
                            </div>
                          </Show>
                        </dl>
                        <Show when={d.hint}>
                          <p class="adp-app-hint">{d.hint}</p>
                        </Show>
                        <div class="adp-app-ops">
                          <Show when={d.access_url}>
                            <a
                              class="btn btn-ghost"
                              href={d.access_url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {tt('apps.open', '打开')}
                            </a>
                          </Show>
                          <Show when={props.canControl}>
                            <button type="button" class="btn btn-ghost" onClick={() => props.onLogs(name())}>
                              {tt('apps.logs', '日志')}
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost"
                              disabled={busy() || d.status === 'missing'}
                              title={
                                d.status === 'missing'
                                  ? tt('apps.missingHint', '容器已不在，无法启动；请移除后重新部署')
                                  : undefined
                              }
                              onClick={() =>
                                void props.apps.control(name(), d.status === 'running' ? 'stop' : 'start')
                              }
                            >
                              {busy()
                                ? tt('common.processing', '处理中…')
                                : d.status === 'running'
                                  ? tt('apps.stop', '停止')
                                  : tt('apps.start', '启动')}
                            </button>
                          </Show>
                          <button type="button" class="btn btn-ghost" onClick={() => props.onUpgrade(name())}>
                            {tt('apps.upgrade', '升级')}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost adp-danger"
                            onClick={() => props.apps.askRemove(name())}
                          >
                            {tt('apps.remove', '删除')}
                          </button>
                        </div>
                      </article>
                    )
                  }}
                </For>
                <Show when={state().usageError}>
                  <p class="adp-hint">{state().usageError}</p>
                </Show>
              </div>
            </Show>
          </Show>
        }
      >
        <Show
          when={state().errorKind === 'notinstalled'}
          fallback={
            <ErrorState
              title={tt('apps.error.title', '应用列表读取失败')}
              message={state().error}
              hint={
                state().errorKind === 'unsupported'
                  ? tt(
                      'apps.error.unsupported',
                      '当前插件版本较低，没有列表方法（已确认版本 {v} < {min}）：请到软件商店升级应用部署插件后刷新本页。',
                      { v: props.version || '未知', min: MIN_METHOD_VERSION },
                    )
                  : tt(
                      'apps.error.hint',
                      '先点「重试」；反复出现说明前端与插件的方法契约不一致，请把错误原文交给维护者。',
                    )
              }
              code={state().errorCode}
              onRetry={() => void props.apps.reload()}
            />
          }
        >
          <EmptyState
            title={tt('plugin.missing', '应用部署插件尚未安装')}
            description={tt(
              'plugin.missingHint',
              '到软件商店安装「应用部署」插件并启用，装好回本页即可部署应用。',
            )}
            actionText={tt('plugin.goStore', '去商店安装')}
            href="#/store"
          />
        </Show>
      </Show>
    </section>
  )
}
