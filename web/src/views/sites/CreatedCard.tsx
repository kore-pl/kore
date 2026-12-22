// 建站成功后的出口卡片：立刻能在浏览器看到结果；打不开时给 hosts / nginx 两条「怎么办」。
// 配置已保存但没有 nginx 加载时（status=saved_not_applied 或 applied=false）绝不渲染
// 「站点已建好」，也不给浏览器 CTA——此刻打开一定打不开，给了就是让用户去撞墙。
import { Show } from 'solid-js'
import RecoveryActions from './RecoveryActions'
import { copyText } from './shared'
import { tt } from './copy'
import type { SiteCreateResult } from './types'

export interface CreatedCardProps {
  domain: string
  result: SiteCreateResult
  /** 建站链路里证书绑定成功。 */
  sslOk: boolean
  /** 建目录被跳过时的原因（空串表示没跳过）。 */
  dirSkipped: string
  installCommand: string
  nginxContainer: string
  onConnect: () => void
  onOpenConfig: () => void
  onManage: (domain: string) => void
  onAgain: () => void
  onGoFiles: () => void
  setStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 建站结果卡片。 */
export default function CreatedCard(props: CreatedCardProps) {
  const notApplied = () => props.result.status === 'saved_not_applied' || props.result.applied === false
  const url = () => `${props.sslOk ? 'https' : 'http'}://${props.domain}`

  async function copy(value: string, okText: string) {
    const ok = await copyText(value)
    props.setStatus(
      ok
        ? okText
        : tt('created.copyFail', '浏览器不允许自动复制：请手动选中 {value} 复制', { value }),
      ok ? 'ok' : 'error',
    )
  }

  const manageOps = () => (
    <>
      <button type="button" class="btn btn-ghost" onClick={() => props.onManage(props.domain)}>
        {tt('created.manage', '管理这个站点')}
      </button>
      <button type="button" class="btn btn-ghost" onClick={() => props.onAgain()}>
        {tt('created.again', '再建一个站点')}
      </button>
    </>
  )

  return (
    <Show
      when={!notApplied()}
      fallback={
        <section class="panel sites-created is-pending">
          <div class="panel-head sites-panel-head">
            <span class="panel-title">
              {tt('created.pendingTitle', '配置已保存 · 未生效 · {domain}', { domain: props.domain })}
            </span>
            <span class="panel-meta">
              {tt('created.pendingMeta', '已写入 vhost，但本机没有 nginx 加载它')}
            </span>
          </div>
          <div class="sites-created-body">
            <p class="sites-error-text">
              {props.result.message ||
                tt(
                  'created.pendingFallback',
                  '配置已保存，但本机没有可用的 nginx，尚未生效：安装并启动 nginx 后重新建站即可生效。',
                )}
            </p>
            <Show when={props.result.vhost_path}>
              <p class="field-hint">
                {tt('created.vhost', '配置片段：')}
                <span class="mono">{props.result.vhost_path}</span>
              </p>
            </Show>
            <RecoveryActions
              installCommand={props.installCommand}
              nginxContainer={props.nginxContainer}
              onConnect={props.onConnect}
              onOpenConfig={props.onOpenConfig}
              setStatus={props.setStatus}
            />
            <div class="sites-ops">
              {manageOps()}
            </div>
            <p class="field-hint">
              {tt(
                'created.pendingWhy',
                '为什么不能直接打开：本机没有 nginx 在监听，浏览器一定打不开。装好并启动 nginx 后点「刷新」（或重新建站），配置才会真正生效；已有 nginx 容器时点「连接已检测容器」会写入容器模式并重新检测。',
              )}
            </p>
            <Show when={props.dirSkipped}>
              <p class="sites-error-text">
                {tt('created.dirSkipped', '站点目录没创建成功，启用后页面可能 404：{reason}', {
                  reason: props.dirSkipped,
                })}
              </p>
            </Show>
          </div>
        </section>
      }
    >
      <section class="panel sites-created">
        <div class="panel-head sites-panel-head">
          <span class="panel-title">
            {tt('created.title', '站点已建好 · {domain}', { domain: props.domain })}
          </span>
          <span class="panel-meta">{tt('created.meta', '下一步：在浏览器打开看看')}</span>
        </div>
        <div class="sites-created-body">
          <div class="sites-created-url">
            <span class="mono">{url()}</span>
          </div>
          <div class="sites-ops">
            <button
              type="button"
              class="btn btn-primary"
              onClick={() => window.open(`${url()}/`, '_blank', 'noopener')}
            >
              {tt('created.open', '在浏览器打开')}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              onClick={() => void copy(url(), tt('created.urlCopied', '访问地址已复制：{url}', { url: url() }))}
            >
              {tt('created.copyUrl', '复制访问地址')}
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              onClick={() =>
                void copy(
                  `127.0.0.1 ${props.domain}`,
                  tt('created.hostsCopied', 'hosts 行已复制：请粘贴到 /etc/hosts，之后用 {url} 即可在本机预览', {
                    url: url(),
                  }),
                )
              }
            >
              {tt('created.copyHosts', '复制本机 hosts 行')}
            </button>
            {manageOps()}
          </div>
          <p class="field-hint">
            {tt(
              'created.howToOpen',
              '打不开怎么办：域名还没解析到这台机器时浏览器会打不开；本机预览请先点「复制本机 hosts 行」把「127.0.0.1 {domain}」贴到 /etc/hosts（Windows 为 C:\\Windows\\System32\\drivers\\etc\\hosts），再用上面的地址打开；正式访问请把域名解析到本机公网 IP。若仍打不开，再确认 nginx 已运行并 reload。',
              { domain: props.domain },
            )}
          </p>
          <Show when={props.dirSkipped}>
            <p class="sites-error-text">
              {tt('created.dirSkippedShort', '站点目录没创建成功，页面可能 404：{reason}', {
                reason: props.dirSkipped,
              })}
            </p>
            <div class="sites-ops">
              <button type="button" class="btn" onClick={() => props.onGoFiles()}>
                {tt('created.goFiles', '去文件管理建目录')}
              </button>
            </div>
          </Show>
        </div>
      </section>
    </Show>
  )
}
