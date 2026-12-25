// 容器的 API 适配与纯函数：只经共享 client 调插件方法；错误 → 人话「怎么办」。
// 契约来源：kore-plugin-container/internal/containerop（types.go / engine*.go / exec.go）。
import { apiGet, apiPost, ApiError } from '../../api/client'
import { t } from '../../i18n'
import type { TranslateParams } from '../../i18n'
import type { InstalledPlugin, PluginAvailability } from './types'

/** 插件 id：同时是 invoke 路径段与方法域前缀。 */
export const PLUGIN_ID = 'container'

/** 普通只读调用的超时（旧版 20s）。 */
const TIMEOUT_MS = 20_000
/** 真实 docker 动作（启停 / 拉取 / 删除 / 限额 / 引擎）的超时。 */
const LONG_TIMEOUT_MS = 180_000
/** 引擎包安装（apt/dnf，插件侧 300s）。 */
const INSTALL_TIMEOUT_MS = 330_000
/** exec 后端上限 30s，前端略放宽。 */
const EXEC_TIMEOUT_MS = 45_000

/** 本视图 i18n 取词：key 统一 container. 前缀，缺 key 回退中文。 */
export function tt(key: string, fallback: string, params?: TranslateParams): string {
  return t(`container.${key}`, params, fallback)
}

/** 调 container 方法（method 不带插件前缀）。 */
export function invokeContainer<T>(
  method: string,
  params: Record<string, unknown> = {},
  timeoutMs = TIMEOUT_MS,
): Promise<T> {
  const id = encodeURIComponent(PLUGIN_ID)
  return apiPost<T>(`/api/v1/invoke/${id}/${id}.${encodeURIComponent(method)}`, params, { timeoutMs })
}

/** 普通动作超时。 */
export const ACTION_TIMEOUT_MS = LONG_TIMEOUT_MS
/** 引擎安装超时。 */
export const ENGINE_INSTALL_TIMEOUT_MS = INSTALL_TIMEOUT_MS
/** exec 超时。 */
export const EXEC_TIMEOUT_MS_VALUE = EXEC_TIMEOUT_MS

/** 读已装插件清单。 */
export async function fetchPlugins(): Promise<InstalledPlugin[]> {
  const data = await apiGet<{ plugins?: InstalledPlugin[] }>('/api/v1/plugins')
  return Array.isArray(data.plugins) ? data.plugins : []
}

/** 按插件 id 判定可用性。 */
export function availabilityOf(plugins: InstalledPlugin[], id: string): PluginAvailability {
  const hit = plugins.find((item) => item.id === id)
  if (!hit) return 'missing'
  return hit.enabled ? 'ready' : 'disabled'
}

/** 字节数格式化。 */
export function fmtBytes(n: number | undefined | null): string {
  if (typeof n !== 'number' || !isFinite(n) || n < 0) return '—'
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let value = n
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return (i ? value.toFixed(1) : String(value)) + ' ' + units[i]
}

/** 错误原文。 */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error) return err.message
  return String(err ?? '')
}

/** 错误码。 */
export function errorCode(err: unknown): string {
  return err instanceof ApiError ? err.code : ''
}

/** detail 是 HTTP 错误体里的原始 JSON 字符串（如 {"reason":"need_root"}）：按 reason 判别。 */
export function reasonOfDetail(detail: unknown): string {
  if (!detail) return ''
  if (typeof detail === 'object') {
    const reason = (detail as { reason?: unknown }).reason
    return reason === undefined ? '' : String(reason)
  }
  try {
    const parsed: unknown = JSON.parse(String(detail))
    if (parsed && typeof parsed === 'object') {
      const reason = (parsed as { reason?: unknown }).reason
      return reason === undefined ? '' : String(reason)
    }
    return ''
  } catch {
    return ''
  }
}

/** 错误语义视图：标题 + 下一步动作 + 去掉错误码前缀的原文。 */
export interface ErrorView {
  title: string
  action: string
  detail: string
}

/** 按错误码 / detail.reason / 关键词给白话标题与「怎么办」（显式映射，未收录回退 hintFor）。 */
export function errorView(err: unknown): ErrorView {
  const code = errorCode(err)
  const msg = errorMessage(err)
  const detail = err instanceof ApiError ? reasonOfDetail(err.detail) : ''
  const clean = msg.replace(/^E_[A-Z_]+[:：]\s*/, '')
  if (code === 'E_UNAUTHORIZED' && (detail === 'protected' || /保护名单/.test(msg))) {
    return { title: '容器受保护', action: tt('hint.protected', '该容器在保护名单内，属于核心服务，不允许在此操作。'), detail: clean }
  }
  if (code === 'E_NEED_ROOT' || detail === 'need_root') {
    return {
      title: '需要宿主授权',
      action: /引擎|提权通道/.test(msg)
        ? tt(
            'hint.engineRoot',
            '引擎启停需要宿主 root：请用 sudo 启动 Kore 服务，或在宿主终端执行 sudo systemctl start/stop/restart <引擎名> 后刷新本页。',
          )
        : tt('hint.needRoot', '当前服务没有 docker 权限：请管理员给 Kore 运行用户授权 docker socket（或加入 docker 组）后重试。'),
      detail: clean,
    }
  }
  if (code === 'E_UNSUPPORTED' || detail === 'docker_missing') {
    return { title: '容器引擎不可用', action: hintFor(msg), detail: clean }
  }
  if (code === 'E_NOTFOUND') {
    return { title: '容器不存在', action: tt('hint.notFound', '容器可能已被删除：点「刷新」重新拉取列表。'), detail: clean }
  }
  if (code === 'E_UPSTREAM') {
    return {
      title: '引擎执行失败',
      action: tt('hint.upstream', 'docker 命令执行失败或超时：确认引擎运行中、磁盘未满，稍后重试。'),
      detail: clean,
    }
  }
  if (code === 'E_INVALID') {
    return { title: '参数有误', action: hintFor(msg), detail: clean }
  }
  return { title: '', action: hintFor(msg), detail: clean }
}

/** 通用「怎么办」：按错误原文关键词给可执行下一步。 */
export function hintFor(text: string): string {
  const msg = String(text || '')
  if (/插件.*未安装|插件不存在|未 enable/.test(msg)) {
    return tt('hint.pluginMissing', '容器插件还没装：到「软件商店」搜索 container 安装，装好后回本页点「刷新」。')
  }
  if (/E_UNSUPPORTED|daemon 不可达|未找到 docker|无法执行 docker/.test(msg)) {
    return tt(
      'hint.dockerMissing',
      'Docker 未安装或未启动：Debian/Ubuntu 用 curl -fsSL https://get.docker.com | sh 安装，RHEL 用 sudo dnf install docker；装好后 systemctl enable --now docker，再刷新本页。',
    )
  }
  if (/E_UNAUTHORIZED|保护名单/.test(msg)) {
    return tt('hint.protected', '该容器在保护名单（KORE_PROTECTED_CONTAINERS）内，属于核心服务，不允许在此操作。')
  }
  if (/E_NOTFOUND|容器不存在/.test(msg)) {
    return tt('hint.notFound', '容器可能已被删除：点「刷新」重新拉取列表。')
  }
  if (/E_UPSTREAM|超时/.test(msg)) {
    return tt('hint.upstream', 'docker 命令执行失败或超时：确认引擎运行中、磁盘未满，稍后重试。')
  }
  if (/镜像引用|E_INVALID/.test(msg)) {
    return tt(
      'hint.imageRef',
      '镜像名格式不对：须以字母或数字开头，只能用字母数字与 . _ / : @ -，不能带空格、引号或 $()；例如 nginx:latest、registry.example.com/app:v1。',
    )
  }
  return tt(
    'hint.default',
    '请确认 Docker 已启动且当前用户可访问 docker socket（或把用户加入 docker 组），然后重试。',
  )
}

/** 镜像页四类操作的「怎么办」：按错误码 + 关键词给可执行下一步。 */
export function imageHint(rule: 'pull' | 'rmi' | 'update', err: unknown): string {
  const code = errorCode(err)
  const msg = errorMessage(err)
  if (/E_INVALID/.test(code)) {
    if (rule === 'update') {
      return tt('hint.updateInvalid', '内存要在 6 MiB～1 TiB、CPU 要在 0.01～1024 核之间；至少填一项，改完再确认。')
    }
    if (rule === 'pull') {
      return tt(
        'hint.pullInvalid',
        '检查镜像名：如 nginx:latest、redis:7；仓库地址要写全（如 registry.example.com/app:v1），不要带空格或协议头 http://。',
      )
    }
    return tt('hint.rmiInvalid', '镜像名不对：用列表里显示的「仓库:标签」或镜像 ID，别手输十六进制短名；需要强删时勾「强制删除」。')
  }
  if (/E_NOTFOUND/.test(code)) {
    return tt('hint.imageGone', '镜像可能已被删掉或改名：回到镜像列表点「刷新」，从列表里复制完整引用再试。')
  }
  if (/E_UPSTREAM|超时|pull/.test(msg) && rule === 'pull') {
    return tt('hint.pullUpstream', '检查网络连接与镜像仓库地址：私有仓库要先 docker login；确认磁盘空间充足，然后重试。')
  }
  if (/E_UPSTREAM|被占用|in use|超时/.test(msg) && rule === 'rmi') {
    return tt('hint.rmiInUse', '镜像正被容器占用：先到「容器」页停掉并删除相关容器，或勾「强制删除」再确认。')
  }
  if (/E_UNAUTHORIZED|保护名单/.test(msg)) {
    return tt('hint.protectedUpdate', '该容器在保护名单内，不允许修改资源限额；联系管理员从 KORE_PROTECTED_CONTAINERS 移除后再试。')
  }
  return hintFor(msg)
}

/** 备份 / 恢复 / 轮转的「怎么办」：按错误码与后端原文给可执行下一步。 */
export function backupHint(rule: 'backup' | 'restore' | 'rotate' | 'undo', err: unknown): string {
  const code = errorCode(err)
  const msg = errorMessage(err)
  if (code === 'E_CONFLICT' || /拒绝覆盖|overwrite=true/.test(msg)) {
    return tt(
      'hint.backupConflict',
      '目标镜像标签或数据卷已有内容：先确认是否需要覆盖，勾选「覆盖已有内容」后再执行恢复。',
    )
  }
  if (code === 'E_INVALID') {
    if (rule === 'rotate') {
      return tt('hint.rotateInvalid', '保留份数需在 1～200 之间，类型只能选镜像、数据卷或全部；改好再确认。')
    }
    if (rule === 'undo') {
      return tt('hint.undoInvalid', '轮转批次号不正确：请从上方轮转结果里复制完整批次号，再执行撤销。')
    }
    if (rule === 'restore') {
      return tt(
        'hint.restoreInvalid',
        '请从历史备份列表里选择文件；卷恢复还需填写以字母数字开头的目标卷名，检查后重试。',
      )
    }
    return tt(
      'hint.backupInvalid',
      '请选择镜像或数据卷，并填写正确的镜像名或卷名（字母数字开头，可含 . _ -），检查后重试。',
    )
  }
  if (code === 'E_NOTFOUND' || /不存在/.test(msg)) {
    return tt('hint.backupGone', '备份或轮转记录可能已被移除：点「刷新」重新读取备份列表后再试。')
  }
  if (/KORE_STATE_DIR|状态目录/.test(msg)) {
    return tt(
      'hint.backupDir',
      '备份目录尚未就绪：请确认 Kore 由服务方式启动并设置了状态目录，然后刷新重试。',
    )
  }
  if (/helper 镜像/.test(msg)) {
    return tt(
      'hint.helperImage',
      '卷备份需要本机已有 alpine:3 辅助镜像：先拉取该镜像，或在「辅助镜像」栏填写本机已有的镜像名。',
    )
  }
  return errorView(err).action
}

/** 备份页错误摘要：保留错误标题与备份专项「怎么办」。 */
export function summarizeBackupError(rule: 'backup' | 'restore' | 'rotate' | 'undo', err: unknown): ErrorSummary {
  const view = errorView(err)
  return {
    message: view.title ? `${view.title}：${view.detail}` : errorMessage(err),
    hint: backupHint(rule, err),
    code: errorCode(err),
  }
}

/** 存入 store 的错误摘要（纯字符串：不把 Error 实例放进 Solid store，避免被代理后丢 instanceof）。 */
export interface ErrorSummary {
  message: string
  hint: string
  code: string
}

/** 通用错误摘要。 */
export function summarizeError(err: unknown): ErrorSummary {
  const view = errorView(err)
  return {
    message: view.title ? `${view.title}：${view.detail}` : view.detail || errorMessage(err),
    hint: view.action,
    code: errorCode(err),
  }
}

/** 镜像页错误摘要：保留错误码标题，hint 用 imageHint 的专项「怎么办」。 */
export function summarizeImageError(rule: 'pull' | 'rmi' | 'update', err: unknown): ErrorSummary {
  const view = errorView(err)
  return {
    message: view.title ? `${view.title}：${view.detail}` : errorMessage(err),
    hint: imageHint(rule, err),
    code: errorCode(err),
  }
}

/** 容器状态 → 语义色调（图形 + 文本双通道由 StatusDot 承担）。 */
export function stateLabel(state: string): string {
  if (state === 'running') return tt('state.running', '运行中')
  if (state === 'exited') return tt('state.exited', '已停止')
  if (state === 'restarting') return tt('state.restarting', '重启中')
  if (state === 'paused') return tt('state.paused', '已暂停')
  if (state === 'created') return tt('state.created', '已创建')
  return state || tt('state.unknown', '未知')
}

/** 健康状态 → 中文标签。 */
export function healthLabel(health: string): string {
  if (health === 'healthy') return tt('health.healthy', '健康')
  if (health === 'unhealthy') return tt('health.unhealthy', '不健康')
  if (health === 'starting') return tt('health.starting', '启动中')
  return health ? String(health) : tt('health.none', '未配置健康检查')
}

/** 值展示兜底。 */
export function valueOr(v: unknown): string {
  return v === undefined || v === null || v === '' ? '—' : String(v)
}

/** 布尔值展示兜底。 */
export function boolOr(v: unknown): string {
  return v === undefined || v === null ? '—' : v ? tt('common.yes', '是') : tt('common.no', '否')
}
