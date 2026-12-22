// nginx 不可用时的三选一恢复动作（提示条与「配置已保存·未生效」卡片共用）。
// 三个动作都不静默失败：没有安装命令 / 容器时按钮禁用并说明原因，用户永远知道下一步。
import { copyText } from './shared'
import { tt } from './copy'

export interface RecoveryActionsProps {
  /** site.list 的 nginx_install_command（按发行版识别，可能为空）。 */
  installCommand: string
  /** site.list 的 nginx_container（探测到的运行中容器名，可能为空）。 */
  nginxContainer: string
  /** 父视图执行 site.config.set（容器模式）并重新检测。 */
  onConnect: () => void
  onOpenConfig: () => void
  setStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 复制安装命令 / 连接容器 / 仅保存配置 / 打开连接配置。 */
export default function RecoveryActions(props: RecoveryActionsProps) {
  async function copyInstall() {
    const command = props.installCommand
    if (!command) {
      props.setStatus(
        tt(
          'recovery.noCommand',
          '没能识别本机包管理器：请按发行版自行安装 nginx（Debian/Ubuntu 用 apt，Fedora/RHEL 用 dnf，Alpine 用 apk），装好并启动后点「刷新」重试',
        ),
        'error',
      )
      return
    }
    const ok = await copyText(command)
    props.setStatus(
      ok
        ? tt('recovery.copied', '安装命令已复制：{cmd}（安装并启动 nginx 后点「刷新」重试）', { cmd: command })
        : tt('recovery.copyFail', '浏览器不允许自动复制：请手动复制 {cmd}', { cmd: command }),
      ok ? 'ok' : 'error',
    )
  }

  return (
    <div class="sites-ops sites-recovery">
      <button
        type="button"
        class="btn btn-primary"
        disabled={!props.installCommand}
        title={!props.installCommand ? tt('recovery.noCommandTitle', '没能识别本机包管理器，请按发行版安装 nginx') : undefined}
        onClick={() => void copyInstall()}
      >
        {tt('recovery.copy', '复制安装命令')}
      </button>
      <button
        type="button"
        class="btn"
        disabled={!props.nginxContainer}
        title={!props.nginxContainer ? tt('recovery.noContainer', '当前没有检测到运行中的 nginx 容器') : undefined}
        onClick={() => props.onConnect()}
      >
        {props.nginxContainer
          ? tt('recovery.connectNamed', '连接已检测容器 · {name}', { name: props.nginxContainer })
          : tt('recovery.connect', '连接已检测容器')}
      </button>
      <button
        type="button"
        class="btn btn-ghost"
        onClick={() =>
          props.setStatus(
            tt(
              'recovery.saveOnly',
              '已选择「仅保存配置」：建站只写配置、不会生效；装好 nginx 后重新建站或点「启用」即可生效',
            ),
            'ok',
          )
        }
      >
        {tt('recovery.saveOnlyAction', '仅保存配置')}
      </button>
      <button type="button" class="btn btn-ghost" onClick={() => props.onOpenConfig()}>
        {tt('recovery.openConfig', '打开连接配置')}
      </button>
    </div>
  )
}
