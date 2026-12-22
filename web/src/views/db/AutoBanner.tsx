// 顶部连接横幅：优先说「已连上什么」，其次给「下一步怎么连」。
// MySQL 先经 discover.services 自动检测并预填 host/port/user（一键连接只需密码）；
// PostgreSQL 无 discover 探测，横幅按 instances 的连通状态与后端 hint 说话。
import { Show } from 'solid-js'
import { tt } from './api'
import { serviceStartHint, versionText } from './useDb'
import type { DbController } from './useDb'
import type { DiscoveredService } from './types'

export interface AutoBannerProps {
  c: DbController
}

/** 服务的展示名：版本串自带 MariaDB 标记时以版本为准。 */
function serviceLabel(service: DiscoveredService): string {
  return service.id === 'mariadb' ? 'MariaDB' : 'MySQL'
}

export default function AutoBanner(props: AutoBannerProps) {
  const c = props.c
  const connected = () => c.instances().find((item) => item.reachable)
  const service = () => c.discovery()
  const isPg = () => c.dbType() === 'postgres'

  function oneClick(): void {
    const svc = service()
    c.openConfig(
      { host: '127.0.0.1', port: String(svc?.port || 3306), user: 'root' },
      { host: true, port: true, user: true },
    )
  }

  return (
    <Show when={c.availability() === 'ready'}>
      <div
        class={['dbv-banner', { 'is-none': !connected() && (!service() || !service()?.running) }]}
        role="status"
      >
        <div class="dbv-banner-main">
          <Show
            when={connected()}
            fallback={
              <Show
                when={!isPg()}
                fallback={
                  <>
                    <span class="dbv-badge">PostgreSQL</span>
                    <p class="dbv-banner-title">
                      {tt('banner.pgNotConfigured', 'PostgreSQL 数据库连接未配置或不可达')}
                    </p>
                    <p class="dbv-banner-text">
                      {c.instHint() || tt('banner.pgHint', '先在「连接设置」里填写地址、端口、用户名与密码。')}
                    </p>
                  </>
                }
              >
                <Show
                  when={c.discoveryState() !== 'loading'}
                  fallback={
                    <>
                      <span class="dbv-badge">{tt('banner.detectingBadge', '自动检测')}</span>
                      <p class="dbv-banner-title">{tt('banner.detecting', '正在检测本机 MySQL/MariaDB…')}</p>
                      <p class="dbv-banner-text">
                        {tt('banner.detectingNote', '检测只读本机命令与监听端口，不会安装或启动任何服务。')}
                      </p>
                    </>
                  }
                >
                  <Show when={c.discoveryState() === 'ready'} fallback={
                    <>
                      <span class="dbv-badge">{tt('banner.detectUnavailable', '自动检测不可用')}</span>
                      <p class="dbv-banner-title">{tt('banner.detectFailed', '未能完成自动检测')}</p>
                      <p class="dbv-banner-text">
                        {tt('banner.detectFailedWhy', '原因：{reason}。可以手动填写连接信息，或点「重新检测」。', {
                          reason: c.discoveryError(),
                        })}
                      </p>
                    </>
                  }>
                    <Show
                      when={service()}
                      fallback={
                        <>
                          <span class="dbv-badge">{tt('banner.autoBadge', '自动检测')}</span>
                          <p class="dbv-banner-title">{tt('banner.notDetected', '未检测到本机 MySQL/MariaDB')}</p>
                          <p class="dbv-banner-text">
                            {tt(
                              'banner.installHint',
                              '安装服务后刷新本页会自动识别。Debian/Ubuntu：sudo apt install mariadb-server；RHEL：sudo dnf install mariadb-server。已有远程数据库可直接手动配置。',
                            )}
                          </p>
                        </>
                      }
                    >
                      {(svc) => (
                        <Show
                          when={svc().running}
                          fallback={
                            <>
                              <span class="dbv-badge">{tt('banner.autoBadge', '自动检测')}</span>
                              <p class="dbv-banner-title">
                                {tt('banner.foundStopped', '检测到本机 {label} {version}，但服务未运行', {
                                  label: serviceLabel(svc()),
                                  version: versionText(svc().server_version || svc().client_version),
                                })}
                              </p>
                              <p class="dbv-banner-text">{serviceStartHint(svc())}</p>
                            </>
                          }
                        >
                          <span class="dbv-badge">{tt('banner.autoBadge', '自动检测')}</span>
                          <p class="dbv-banner-title">
                            {svc().version_source === 'server'
                              ? tt('banner.foundServer', '检测到本机 {label} {version}（127.0.0.1:{port}）', {
                                  label: serviceLabel(svc()),
                                  version: versionText(svc().server_version),
                                  port: svc().port || 3306,
                                })
                              : tt('banner.foundClient', '检测到本机 {label} 客户端（未连上服务端，需要密码）', {
                                  label: serviceLabel(svc()),
                                })}
                          </p>
                          <p class="dbv-banner-text">
                            {tt(
                              'banner.prefillNote',
                              '已自动填入主机、端口、用户名；点「一键连接」后只需填写密码。',
                            )}
                          </p>
                        </Show>
                      )}
                    </Show>
                  </Show>
                </Show>
              </Show>
            }
          >
            {(inst) => (
              <>
                <span class="dbv-badge dbv-badge-ok">{tt('banner.connected', '已连接')}</span>
                <p class="dbv-banner-title">
                  {tt('banner.connectedTitle', '已连接 {engine} {version}（{host}:{port}）', {
                    engine: isPg() ? 'PostgreSQL' : inst().version && /mariadb/i.test(inst().version) ? 'MariaDB' : 'MySQL',
                    version: versionText(inst().version),
                    host: inst().host || '127.0.0.1',
                    port: inst().port || (isPg() ? 5432 : 3306),
                  })}
                </p>
                <p class="dbv-banner-text">
                  {tt(
                    'banner.connectedNote',
                    '连接信息来自插件设置，保存后下一次调用立即生效；要改地址或密码点「连接设置」。',
                  )}
                </p>
              </>
            )}
          </Show>
          <Show when={c.autoNotice()}>
            {(notice) => (
              <p class={['dbv-banner-result', { 'is-warn': notice().tone === 'warn' }]}>{notice().text}</p>
            )}
          </Show>
        </div>
        <div class="dbv-banner-actions">
          <Show when={!isPg() && service()?.running && !connected()}>
            <button type="button" class="btn btn-primary" onClick={oneClick}>
              {tt('banner.oneClick', '一键连接')}
            </button>
          </Show>
          <button type="button" class="btn btn-ghost" onClick={() => c.openConfig()}>
            {connected() ? tt('banner.editConn', '修改连接') : tt('banner.manualConfig', '手动配置')}
          </button>
          <Show when={!isPg()}>
            <button type="button" class="btn btn-ghost" onClick={() => c.detect()}>
              {connected() ? tt('banner.redetect', '重新检测') : tt('banner.redetect', '重新检测')}
            </button>
          </Show>
          <Show when={isPg()}>
            <button type="button" class="btn btn-ghost" onClick={() => c.loadInstances(false)}>
              {tt('banner.reload', '重新读取')}
            </button>
          </Show>
        </div>
      </div>
    </Show>
  )
}
