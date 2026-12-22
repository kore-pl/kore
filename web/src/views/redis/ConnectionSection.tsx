// 连接区：自动检测横幅 + 实例卡片。
// 自动检测只读（discover.services）：不装包、不启停服务；版本来源 server > client > unknown，
// 绝不把客户端版本当服务端版本。实例可达性来自 redis.instances 的真实 PING + INFO。
import { For, Match, Show, Switch } from 'solid-js'
import { EmptyState, Loading, StatusDot } from '../../components'
import { fmtUptime, hintFor, shortVersion, svcPort } from './api'
import type { InstanceStatus } from './types'
import type { RedisController } from './useRedis'

export default function ConnectionSection(props: { c: RedisController }) {
  const s = () => props.c.state

  const connected = (): InstanceStatus | null => s().instances.find((item) => item.reachable) ?? null

  const detected = () => s().discovery
  const bannerIsNone = () =>
    !connected() &&
    (s().discoveryState === 'error' || (s().discoveryState === 'ready' && (!detected() || !detected()?.running)))

  return (
    <section class="panel redis-conn-panel" aria-label="Redis 连接">
      <div class="panel-head">
        <span class="panel-title">Redis 连接</span>
        <span class="panel-meta">
          <Show when={s().instancesLoaded && s().instances.length > 0}>
            <span class="muted">{s().instances.length} 个连接</span>
          </Show>
          <button type="button" class="btn btn-ghost" onClick={() => props.c.openConfig(false)}>
            设置
          </button>
        </span>
      </div>

      {/* 自动检测横幅：与旧版一致，常驻在连接面板顶部 */}
      <div class="db-banner-host">
          <section class={['db-autodetect', { 'is-none': bannerIsNone() }]} aria-label="Redis 自动检测">
            <div class="db-auto-main" aria-live="polite">
              <Switch>
                {/* ① 已连通实例：服务端版本最可信 */}
                <Match when={connected()}>
                  {(inst) => (
                    <>
                      <span class="db-auto-badge">已连接</span>
                      <p class="db-auto-title">
                        已连接 Redis {shortVersion(inst().version) ? ` ${shortVersion(inst().version)}` : ''}（{inst().host}:
                        {inst().port}）
                      </p>
                      <p class="db-auto-text">
                        服务端信息来自已连通的连接（用配置里的凭据真实连上服务端），比本机自动检测更可信。连接信息可在「设置」里修改。
                      </p>
                      <Show when={s().autoNotice}>
                        {(notice) => <p class={`db-auto-result ${notice().tone}`}>{notice().text}</p>}
                      </Show>
                    </>
                  )}
                </Match>
                <Match when={s().discoveryState === 'loading'}>
                  <span class="db-auto-badge">自动检测</span>
                  <p class="db-auto-title">正在检测本机 Redis…</p>
                  <p class="db-auto-text">检测只读本机命令与监听端口，不会安装或启动任何服务。</p>
                </Match>
                <Match when={s().discoveryState === 'error'}>
                  <span class="db-auto-badge">自动检测不可用</span>
                  <p class="db-auto-title">未能完成自动检测</p>
                  <p class="db-auto-text">原因：{s().discoveryError}。可以手动填写连接信息，或点「重新检测」。</p>
                </Match>
                <Match when={!detected()}>
                  <span class="db-auto-badge">自动检测</span>
                  <p class="db-auto-title">未检测到本机 Redis</p>
                  <p class="db-auto-text">
                    安装服务后刷新本页会自动识别。Debian/Ubuntu：sudo apt install redis-server；RHEL：sudo dnf install redis。已有远程 Redis 可直接手动配置。
                  </p>
                </Match>
                <Match when={detected() && !detected()?.running}>
                  <span class="db-auto-badge">自动检测</span>
                  <p class="db-auto-title">
                    检测到本机 Redis {shortVersion(detected()?.server_version || detected()?.client_version) ? ` ${shortVersion(detected()?.server_version || detected()?.client_version)}` : ''}，但服务未运行
                  </p>
                  <p class="db-auto-text">启动服务后再点「重新检测」：systemctl start redis-server（或 redis）。</p>
                </Match>
                <Match when={detected()?.version_source === 'server'}>
                  <span class="db-auto-badge">自动检测</span>
                  <p class="db-auto-title">
                    检测到本机 Redis {shortVersion(detected()?.server_version) ? ` ${shortVersion(detected()?.server_version)}` : ''}（127.0.0.1:
                    {svcPort(detected())}）
                  </p>
                  <p class="db-auto-text">
                    {s().autoNotice?.tone === 'ok'
                      ? '已自动填入主机、端口并连接成功；可在「设置」里修改连接信息。'
                      : '已自动填入主机、端口；点「一键连接」后只需填写密码。'}
                  </p>
                  <Show when={s().autoNotice}>{(notice) => <p class={`db-auto-result ${notice().tone}`}>{notice().text}</p>}</Show>
                </Match>
                <Match when={detected()?.version_source === 'client'}>
                  <span class="db-auto-badge">自动检测</span>
                  <p class="db-auto-title">检测到本机 Redis 客户端（未连上服务端，需要密码）</p>
                  <p class="db-auto-text">
                    本机只探测到{detected()?.client_version ? `客户端版本 ${detected()?.client_version}` : '客户端，未拿到版本号'}
                    ，没有连上服务端；连上真实服务端后这里会显示服务端版本。已自动填入主机、端口；点「一键连接」后只需填写密码。
                  </p>
                  <Show when={s().autoNotice}>{(notice) => <p class={`db-auto-result ${notice().tone}`}>{notice().text}</p>}</Show>
                </Match>
              </Switch>
            </div>
            <div class="db-auto-actions">
              <Switch>
                <Match when={connected()}>
                  <button type="button" class="btn btn-primary" onClick={() => props.c.openConfig(false)}>
                    修改连接
                  </button>
                </Match>
                <Match when={!connected() && detected()?.running}>
                  <button type="button" class="btn btn-primary" onClick={() => props.c.openConfig(true)}>
                    一键连接
                  </button>
                </Match>
                <Match when={!connected() && !detected()?.running}>
                  <button type="button" class="btn btn-primary" onClick={() => props.c.openConfig(false)}>
                    手动配置
                  </button>
                </Match>
              </Switch>
              <button type="button" class="btn btn-ghost" onClick={() => void props.c.detect()}>
                重新检测
              </button>
            </div>
          </section>
      </div>

      <div class="redis-instance-body">
        <Show when={s().loadError}>
          <div class="empty-state" role="alert">
            <p class="empty-state-title">读取连接失败</p>
            <p class="empty-state-text">{s().loadError}</p>
            <p class="empty-state-text">怎么办：{hintFor(s().loadError)}</p>
            <button type="button" class="btn btn-primary" onClick={() => void props.c.reloadInstances()}>
              重新读取
            </button>
          </div>
        </Show>
        <Show when={!s().loadError && !s().instancesLoaded}>
          <Loading label="正在读取 Redis 连接" />
        </Show>
        <Show when={!s().loadError && s().instancesLoaded && s().instances.length === 0}>
          <EmptyState
            title="还没有 Redis 连接"
            description={
              s().discoveryState === 'loading'
                ? '正在检测本机 Redis…检测完成后这里会出现一键连接入口。'
                : detected()?.running
                  ? '已检测到本机 Redis。点上方「一键连接」，只需填写密码即可。'
                  : detected()
                    ? '检测到本机 Redis，但服务未运行。启动服务后点上方「重新检测」。'
                    : '未检测到本机 Redis。安装后刷新本页会自动识别，也可以用远程 Redis 手动配置。'
            }
            actionText="手动配置"
            onAction={() => props.c.openConfig(false)}
          />
        </Show>
        <Show when={!s().loadError && s().instancesLoaded && s().instances.length > 0}>
          <div class="redis-instances">
            <For each={s().instances}>
              {(inst) => {
                const active = () => inst.name === s().selected
                return (
                  <button
                    type="button"
                    class={['redis-instance', { 'is-active': active() }]}
                    aria-pressed={active() ? 'true' : 'false'}
                    onClick={() => void props.c.selectInstance(inst.name)}
                  >
                    <span class="redis-inst-head">
                      <span class="redis-inst-name">{inst.name === 'default' ? '默认连接' : inst.name}</span>
                      <StatusDot tone={inst.reachable ? 'ok' : 'fail'} label={inst.reachable ? '可达' : '不可达'} />
                    </span>
                    <span class="redis-inst-meta">
                      {inst.host || '—'}:{inst.port || 6379}
                    </span>
                    <Show
                      when={inst.reachable}
                      fallback={
                        <>
                          <span class="redis-inst-error">连接失败：{inst.error || '原因未知'}</span>
                          <span class="db-inst-hint">怎么办：{hintFor(inst.error)}</span>
                        </>
                      }
                    >
                      <span class="redis-inst-version">
                        {inst.version || '版本未知'} · 运行 {fmtUptime(inst.uptime_s)}
                      </span>
                    </Show>
                  </button>
                )
              }}
            </For>
          </div>
        </Show>
      </div>
    </section>
  )
}
