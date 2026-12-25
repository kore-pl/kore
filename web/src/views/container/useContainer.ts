// 容器视图根控制器：插件可用性探测 + 三个页签（容器 / 镜像 / 引擎）的状态编排。
// 页签切换只重绘当前页，抽屉与确认层挂在页面根部不销毁；首次进页才拉对应数据。
import { createMemo, createSignal } from 'solid-js'
import {
  PLUGIN_ID,
  availabilityOf,
  errorMessage,
  fetchPlugins,
} from './api'
import type { InstalledPlugin, PluginAvailability } from './types'
import { createContainerListSection } from './useContainerList'
import type { ListNotice } from './useContainerList'
import { createDrawerSection } from './useDrawer'
import { createImagesSection } from './useImages'
import { createEngineSection } from './useEngine'
import { createBackupSection } from './useBackup'

export type ContainerTab = 'containers' | 'images' | 'engine' | 'backup'

export function createContainerController() {
  const [plugins, setPlugins] = createSignal<InstalledPlugin[] | null>(null)
  const [probeError, setProbeError] = createSignal('')
  const [tab, setTab] = createSignal<ContainerTab>('containers')
  const [notice, setNotice] = createSignal<ListNotice | null>(null)
  let disposed = false
  const alive = () => !disposed

  const availability = createMemo<PluginAvailability>(() => {
    const list = plugins()
    return list === null ? 'unknown' : availabilityOf(list, PLUGIN_ID)
  })

  // 抽屉先建：列表动作完成后要按容器 id 关掉对应的抽屉。
  const drawer = createDrawerSection()
  const list = createContainerListSection({
    onActionDone: (id) => drawer.closeIf(id),
  })
  const images = createImagesSection({
    notice: (next) => setNotice(next),
    onContainersChanged: () => void list.reload(),
  })
  const engine = createEngineSection()
  const backup = createBackupSection()

  async function init(): Promise<void> {
    setProbeError('')
    let installed: InstalledPlugin[]
    try {
      installed = await fetchPlugins()
      if (!alive()) return
      setPlugins(installed)
    } catch (err) {
      if (!alive()) return
      setProbeError(errorMessage(err) || '无法读取插件状态')
      return
    }
    // 不读刚写入的 memo：Solid 的写入要等 flush 才可见，直接看探测结果。
    if (!alive() || availabilityOf(installed, PLUGIN_ID) !== 'ready') return
    void list.reload()
  }

  function switchTab(next: ContainerTab): void {
    if (tab() === next) return
    setTab(next)
    if (next === 'images' && !images.state.loaded && !images.state.loading) void images.load()
    if (next === 'engine' && !engine.state.loaded && !engine.state.loading) void engine.load()
    if (next === 'backup' && !backup.state.loaded && !backup.state.loading) void backup.load()
  }

  function dismissNotice(): void {
    setNotice(null)
  }

  function dispose(): void {
    disposed = true
    drawer.dispose()
    list.dispose()
    images.dispose()
    engine.dispose()
    backup.dispose()
  }

  return {
    availability,
    probeError,
    tab,
    switchTab,
    notice,
    setNotice,
    dismissNotice,
    list,
    drawer,
    images,
    engine,
    backup,
    init,
    dispose,
  }
}
