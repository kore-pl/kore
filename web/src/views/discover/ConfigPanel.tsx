// 探测配置：discover.config.get 的只读声明 + 凭据注入状态。
// 这里只显示「需要什么凭据、从哪个环境变量读、当前是否已注入」，永远不显示凭据值。
import { For, Show } from 'solid-js'
import type { ApiError } from '../../api/client'
import Loading from '../../components/Loading'
import StatusDot from '../../components/StatusDot'
import type { ConfigGetResult } from './types'
import { Badge, ErrorCallout, Note, Panel } from './ui'

export interface ConfigPanelProps {
  config: ConfigGetResult | null
  error: ApiError | null
  loading: boolean
  onRetry: () => void
}

export default function ConfigPanel(props: ConfigPanelProps) {
  return (
    <Panel title="探测配置" meta="config.get · 只读">
      <Show
        when={props.error}
        fallback={
          <Show
            when={props.config}
            fallback={
              <Show
                when={props.loading}
                fallback={<Note>探测配置为空：插件没有返回配置信息，可重新探测一次。</Note>}
              >
                <Loading label="正在读取探测配置" />
              </Show>
            }
          >
            {(config) => (
              <>
                <p class="disc-config-hint">{config().hint}</p>

                <dl class="disc-kv">
                  <dt>插件</dt>
                  <dd class="disc-mono">{config().plugin}</dd>
                  <dt>写入配置文件</dt>
                  <dd>{config().persisted ? '是' : '否（配置由内核注入，插件不落盘）'}</dd>
                  <dt>凭据传输</dt>
                  <dd>{config().transport}</dd>
                </dl>

                <h3 class="disc-sub-title">探测凭据</h3>
                <Show
                  when={config().credential_requirements.length > 0}
                  fallback={<Note>没有需要声明的凭据：全部服务的版本都只能来自客户端二进制。</Note>}
                >
                  <div class="disc-cred-list">
                    <For each={config().credential_requirements}>
                      {(need) => (
                        <article class="disc-cred">
                          <div class="disc-cred-head">
                            <span class="disc-cred-label">{need.label}</span>
                            <StatusDot
                              tone={need.status === 'configured' ? 'ok' : 'warn'}
                              label={need.status === 'configured' ? '已配置' : '未配置'}
                              detail={
                                need.status === 'configured'
                                  ? `环境变量 ${need.env_var} 已注入`
                                  : `环境变量 ${need.env_var} 不存在或为空`
                              }
                            />
                            <Show when={!need.required}>
                              <Badge tone="muted">可选</Badge>
                            </Show>
                          </div>
                          <div class="disc-cred-meta">
                            <code class="disc-env">{need.env_var}</code>
                            <For each={need.services}>
                              {(id) => <Badge tone="proc">{id}</Badge>}
                            </For>
                          </div>
                          <p class="disc-cred-purpose">{need.purpose}</p>
                          <Show when={need.status !== 'configured'}>
                            <p class="disc-cred-fill">{need.fill_hint}</p>
                          </Show>
                        </article>
                      )}
                    </For>
                  </div>
                </Show>

                <Note small>
                  凭据只从插件进程的环境变量读取：值不进命令行参数、不回传、不落盘。补齐对应环境变量后重新探测即可。
                </Note>
              </>
            )}
          </Show>
        }
      >
        {(err) => <ErrorCallout error={err()} onRetry={props.onRetry} />}
      </Show>
    </Panel>
  )
}
