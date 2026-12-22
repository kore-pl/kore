// nginx 不可用时的「怎么办」提示条：配置能写、浏览器打不开这件事必须说清楚，
// 否则新人会以为站点坏了。三个可执行选项由 RecoveryActions 统一提供。
import { Show } from 'solid-js'
import RecoveryActions from './RecoveryActions'
import { tt } from './copy'

export interface NginxNoticeProps {
  visible: boolean
  /** site.list 的 nginx_reason（off 时的检测结果说明）。 */
  reason?: string
  installCommand: string
  nginxContainer: string
  onConnect: () => void
  onOpenConfig: () => void
  setStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 无 nginx 提示条（plugin ready 且 nginx_mode=off 时显示）。 */
export default function NginxNotice(props: NginxNoticeProps) {
  return (
    <Show when={props.visible}>
      <section class="panel sites-nginx-note">
        <div class="panel-head sites-panel-head">
          <span class="panel-title">
            {tt('nginx.title', '本机还没有可用的 nginx：配置可以保存，但不会自动生效')}
          </span>
        </div>
        <p class="sites-nginx-text">
          {tt(
            'nginx.text',
            '新建 / 删除站点会如实标记「配置已保存 · 未生效」，不会显示成已建好。选一种继续：装 nginx（复制命令）后点「刷新」；已有 nginx 容器就一键连接；只想先留配置就选「仅保存配置」。',
          )}
          <Show when={props.reason}>
            <span class="muted">{tt('nginx.reason', '（检测结果：{reason}）', { reason: props.reason ?? '' })}</span>
          </Show>
        </p>
        <RecoveryActions
          installCommand={props.installCommand}
          nginxContainer={props.nginxContainer}
          onConnect={props.onConnect}
          onOpenConfig={props.onOpenConfig}
          setStatus={props.setStatus}
        />
        <p class="field-hint">
          {props.installCommand
            ? tt('nginx.command', '安装命令（按本机发行版识别）：')
            : tt('nginx.noCommand', '未识别本机包管理器（apt/dnf/apk）：请按发行版安装 nginx 后点「刷新」。')}
          <span class="mono">{props.installCommand || tt('nginx.commandUnavailable', 'nginx 安装命令不可用')}</span>
        </p>
      </section>
    </Show>
  )
}
