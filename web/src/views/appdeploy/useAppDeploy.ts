// 应用部署视图的根控制器：
// - 插件可用性 / 版本探测（一次进页，不轮询）；
// - 长任务进度条（上传完成→服务端解压/登记/快照这段空窗用阶段文案推进，所有 timer 随操作
//   结束或页面卸载清理，不做后台常驻轮询，G-19）；
// - 组合四个分区（应用列表、日志、任务、模板 / 制品表单）。
import { createMemo, createSignal } from 'solid-js'
import {
  MIN_CONTROL_VERSION,
  PLUGIN_ID,
  availabilityOf,
  degrade,
  errorMessage,
  fetchPlugins,
  versionAtLeast,
  versionOf,
  type DegradeKind,
} from './api'
import type { InstalledPlugin, PluginAvailability, ProgressState } from './types'
import { createAppsSection } from './useApps'
import { createJobsSection } from './useJobs'
import { createLogsSection } from './useLogs'
import { createTemplatesSection } from './useTemplates'
import { createArtifactsSection } from './useArtifacts'

/** 服务端处理阶段的人话文案（旧版同样三段）。 */
const PHASES: { at: number; text: string }[] = [
  { at: 1200, text: '正在解压并校验制品…' },
  { at: 4500, text: '正在登记部署信息…' },
  { at: 10000, text: '服务端仍在处理，请稍候…' },
]

/** 分区共享的只读上下文与进度 API。 */
export interface DeployShared {
  availability: () => PluginAvailability
  version: () => string
  degradeOf: (err: unknown) => DegradeKind
  startProgress: (label: string) => void
  finishProgress: (label: string, hint?: string) => void
  warnProgress: (label: string, hint: string) => void
  failProgress: (label: string, err: unknown) => void
  stopProgress: () => void
}

export function createAppDeployController() {
  const [plugins, setPlugins] = createSignal<InstalledPlugin[] | null>(null)
  const [probeError, setProbeError] = createSignal('')
  const [progress, setProgress] = createSignal<ProgressState>({ tone: 'idle', phase: '', hint: '' })
  let disposed = false
  let timers: ReturnType<typeof setTimeout>[] = []
  const alive = () => !disposed

  const availability = createMemo<PluginAvailability>(() => {
    const list = plugins()
    if (list === null) return 'unknown'
    return availabilityOf(list, PLUGIN_ID)
  })
  const version = createMemo(() => {
    const list = plugins()
    return list === null ? '' : versionOf(list, PLUGIN_ID)
  })
  const versionProbed = createMemo(() => plugins() !== null)
  // 0.4.0 起有 stop/start/logs：版本未探明时照常显示（真不支持会走错误路径说明），
  // 已探明且确实更旧时隐藏，避免按钮点了必然失败。
  const supportsControl = createMemo(() => {
    const v = version()
    return !versionProbed() || !v || versionAtLeast(v, MIN_CONTROL_VERSION)
  })

  function stopProgress(): void {
    for (const timer of timers) clearTimeout(timer)
    timers = []
  }
  function startProgress(label: string): void {
    stopProgress()
    setProgress({ tone: 'busy', phase: `${label} · 正在提交到服务端…`, hint: '' })
    timers = PHASES.map((phase) =>
      setTimeout(() => {
        setProgress((prev) => (prev.tone === 'busy' ? { ...prev, phase: phase.text } : prev))
      }, phase.at),
    )
  }
  function finishProgress(label: string, hint = ''): void {
    stopProgress()
    setProgress({ tone: 'ok', phase: `${label}完成`, hint })
  }
  function warnProgress(label: string, hint: string): void {
    stopProgress()
    setProgress({ tone: 'warn', phase: `${label}完成（需注意）`, hint })
  }
  function failProgress(label: string, err: unknown): void {
    stopProgress()
    const kind = degrade(err, version())
    const hint =
      kind === 'unsupported'
        ? '当前插件版本较低，没有对应方法；请到软件商店升级应用部署插件后重试。'
        : kind === 'notinstalled'
          ? '应用部署插件未安装或未启用；请先到软件商店安装后重试。'
          : kind === 'denied'
            ? '当前账号没有部署权限；请让管理员在插件设置里授权后重试。'
            : '请检查制品包格式（tar.gz / zip）与文件权限，或稍后重试；反复失败请把错误原文交给维护者。'
    setProgress({
      tone: 'fail',
      phase: `${label}失败`,
      hint: `${errorMessage(err) || '未知错误'}。怎么办：${hint}`,
    })
  }

  const shared: DeployShared = {
    availability,
    version,
    degradeOf: (err) => degrade(err, version()),
    startProgress,
    finishProgress,
    warnProgress,
    failProgress,
    stopProgress,
  }

  const apps = createAppsSection(shared, {
    onControlled: (name) => logs.select(name),
  })
  const logs = createLogsSection(shared, () => apps.deploymentNames())
  const jobs = createJobsSection(shared)
  const refreshAfterWrite = () => {
    void apps.reload()
    void jobs.reload()
  }
  const templates = createTemplatesSection(shared, {
    takenNames: () => new Set(apps.deploymentNames()),
    onChanged: refreshAfterWrite,
  })
  const artifacts = createArtifactsSection(shared, {
    deploymentNames: () => apps.deploymentNames(),
    onChanged: refreshAfterWrite,
  })

  async function init(): Promise<void> {
    setProbeError('')
    let list: InstalledPlugin[]
    try {
      list = await fetchPlugins()
      if (!alive()) return
      setPlugins(list)
    } catch (err) {
      if (!alive()) return
      // 探测失败不等于「没装插件」：保持未知态并给可操作错误，绝不发 invoke。
      setProbeError(errorMessage(err) || '无法读取插件状态')
      return
    }
    // 不读刚写入的 memo：Solid 的写入要等 flush 才可见，这里直接用探测结果判断。
    if (!alive() || availabilityOf(list, PLUGIN_ID) !== 'ready') return
    void apps.reload()
    void jobs.reload()
    void templates.reload()
  }

  function dispose(): void {
    disposed = true
    stopProgress()
    apps.dispose()
    logs.dispose()
    jobs.dispose()
    templates.dispose()
    artifacts.dispose()
  }

  return {
    availability,
    version,
    versionProbed,
    supportsControl,
    probeError,
    progress,
    apps,
    logs,
    jobs,
    templates,
    artifacts,
    init,
    dispose,
  }
}
