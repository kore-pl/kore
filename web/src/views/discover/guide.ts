// discover 视图的错误「下一步」文案：每种失败都给出用户能执行的动作，
// 不出现内部术语；原始错误码与后端提示只进折叠区（由调用方渲染）。
import type { ErrorKind } from './api'

/** 一条错误引导：标题 + 说明 + 可复制命令 + 主操作。 */
export interface ErrorGuide {
  kind: ErrorKind
  title: string
  lines: string[]
  commands: string[]
  /** store = 去软件商店；plugins = 去插件管理；retry = 重新探测。 */
  action: 'store' | 'plugins' | 'retry'
  actionText: string
}

/** 按错误类别给出引导；未知一律「重试」。 */
export function errorGuide(kind: ErrorKind): ErrorGuide {
  switch (kind) {
    case 'notinstalled':
      return {
        kind,
        title: '还没有安装「服务发现」插件',
        lines: [
          '这个页面读的是 discover 插件探测到的本机服务与端口。装上它之后刷新本页，概览、端口列表就会自动出现——不需要再配任何参数。',
        ],
        commands: [],
        action: 'store',
        actionText: '去软件商店安装',
      }
    case 'unsupported':
      return {
        kind,
        title: '当前插件版本不支持这个能力',
        lines: ['后端返回「未知方法」，说明已装的 discover 版本比本页面旧。升级插件后本页会自动恢复。'],
        commands: [],
        action: 'plugins',
        actionText: '去已装插件升级',
      }
    case 'noperm':
      return {
        kind,
        title: '没有权限读取这些信息',
        lines: [
          '端口本身能看到，但「哪个进程占用了它」需要管理员权限（普通用户只能看到同 uid 的进程）。',
          'kore 的设计是让内核代理管理员动作：以管理员身份运行 kored 后刷新本页即可看到进程名。',
        ],
        commands: ['sudo systemctl restart kore'],
        action: 'retry',
        actionText: '重新探测',
      }
    case 'platform':
      return {
        kind,
        title: '这个平台暂不支持真实探测',
        lines: ['discover 插件只在 Linux 上提供真实实现（当前平台会返回「不支持」）。'],
        commands: [],
        action: 'retry',
        actionText: '重新探测',
      }
    default:
      return {
        kind,
        title: '读取失败',
        lines: ['后端返回了错误，这不是登录失效。稍后重试；持续失败请查看插件日志。'],
        commands: [],
        action: 'retry',
        actionText: '重新探测',
      }
  }
}
