// 引擎页：container.engine 状态 / engine.start / stop / restart（后两者需二次确认）/
// engine.upgrade（只给升级命令，面板不执行）/ engine.install（dry_run 预览 + 二次确认 + 回读验证）。
import { createStore, flush } from 'solid-js'
import {
  ACTION_TIMEOUT_MS,
  ENGINE_INSTALL_TIMEOUT_MS,
  boolOr,
  invokeContainer,
  summarizeError,
  tt,
  valueOr,
} from './api'
import type {
  EngineActionResult,
  EngineInfo,
  EngineInstallPlan,
  EngineInstallResult,
  EngineUpgrade,
} from './types'

/** 引擎包名闭集（与 ADR-0075 / engine_install.go EngineInstallPackages 一致）。 */
export const ENGINE_PACKAGES = ['docker.io', 'docker-ce', 'containerd.io'] as const

export interface EngineState {
  loading: boolean
  loaded: boolean
  eng: EngineInfo | null
  error: string
  errorHint: string
  errorCode: string
  busy: string
  confirm: string
  notice: string
  noticeOk: boolean
  upgradeLoaded: boolean
  upgrade: EngineUpgrade | null
  upgradeError: string
  upgradeHint: string
  upgradeCode: string
  installOpen: boolean
  installPkg: string
  installManager: string
  installTouched: boolean
  installPreview: EngineInstallPlan | null
  installResult: EngineInstallResult | null
  installError: string
  installHint: string
  installCode: string
}

export interface EngineSection {
  state: EngineState
  load: (silent?: boolean) => Promise<void>
  refresh: () => Promise<void>
  engUnit: () => string
  actionLabel: (action: string) => string
  askConfirm: (action: string) => void
  cancelConfirm: () => void
  doAction: (action: 'start' | 'stop' | 'restart') => Promise<void>
  loadUpgrade: () => Promise<void>
  openInstall: () => void
  closeInstall: () => void
  setInstallPkg: (pkg: string) => void
  previewInstall: () => Promise<void>
  doInstall: () => Promise<void>
  installOk: (result: EngineInstallResult | null) => boolean
  dispose: () => void
}

/** 引擎页分区。 */
export function createEngineSection(): EngineSection {
  const [state, setState] = createStore<EngineState>({
    loading: false,
    loaded: false,
    eng: null,
    error: '',
    errorHint: '',
    errorCode: '',
    busy: '',
    confirm: '',
    notice: '',
    noticeOk: true,
    upgradeLoaded: false,
    upgrade: null,
    upgradeError: '',
    upgradeHint: '',
    upgradeCode: '',
    installOpen: false,
    installPkg: 'docker.io',
    installManager: '',
    installTouched: false,
    installPreview: null,
    installResult: null,
    installError: '',
    installHint: '',
    installCode: '',
  })
  let disposed = false
  const alive = () => !disposed

  function engUnit(): string {
    return state.eng?.unit || 'docker'
  }

  function actionLabel(action: string): string {
    if (action === 'start') return tt('engine.start', '启动')
    if (action === 'stop') return tt('engine.stop', '停止')
    if (action === 'restart') return tt('engine.restart', '重启')
    if (action === 'install') return tt('engine.install', '安装引擎')
    return action
  }

  async function load(silent = false): Promise<void> {
    if (!alive()) return
    setState((s) => {
      s.error = ''
      s.errorHint = ''
      s.errorCode = ''
      if (!silent) {
        s.loading = true
        s.eng = null
      }
    })
    try {
      const data = await invokeContainer<EngineInfo>('engine')
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.eng = data
      })
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.error = summary.message
        s.errorHint = summary.hint
        s.errorCode = summary.code
      })
    }
  }

  async function refresh(): Promise<void> {
    setState((s) => {
      s.notice = ''
      s.noticeOk = true
    })
    await load()
  }

  function askConfirm(action: string): void {
    setState((s) => {
      s.confirm = action
    })
  }

  function cancelConfirm(): void {
    setState((s) => {
      s.confirm = ''
    })
  }

  async function doAction(action: 'start' | 'stop' | 'restart'): Promise<void> {
    if (state.busy) return
    const unit = engUnit()
    setState((s) => {
      s.busy = action
      s.confirm = ''
      s.notice = ''
    })
    try {
      const params: Record<string, unknown> = { unit }
      if (action !== 'start') params.confirm = true
      const data = await invokeContainer<EngineActionResult>(
        `engine.${action}`,
        params,
        ACTION_TIMEOUT_MS,
      )
      if (!alive()) return
      const ok = data.ok !== false
      setState((s) => {
        s.busy = ''
        if (s.eng) {
          s.eng.active = !!data.active
          s.eng.enabled = !!data.enabled
          if (data.engine_version !== undefined) s.eng.engine_version = data.engine_version
        }
        s.noticeOk = ok
        s.notice =
          (ok ? tt('engine.done', '已') : tt('engine.notDone', '未能')) +
          actionLabel(action) +
          tt('engine.result', '引擎：运行中={active}，开机自启={enabled}，引擎版本={version}', {
            active: boolOr(data.active),
            enabled: boolOr(data.enabled),
            version: valueOr(data.engine_version),
          }) +
          (data.hint ? `。${data.hint}` : '')
      })
      if (ok) void load(true)
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.busy = ''
        s.noticeOk = false
        s.notice = `${actionLabel(action)}${tt('engine.failed', '失败')}：${summary.message}。${summary.hint}`
      })
    }
  }

  async function loadUpgrade(): Promise<void> {
    if (state.busy) return
    setState((s) => {
      s.busy = 'upgrade'
      s.upgradeError = ''
      s.upgradeHint = ''
      s.upgradeCode = ''
      s.upgradeLoaded = false
      s.upgrade = null
    })
    try {
      const data = await invokeContainer<EngineUpgrade>('engine.upgrade')
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.upgradeLoaded = true
        s.upgrade = data
      })
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.busy = ''
        s.upgradeLoaded = true
        s.upgradeError = summary.message
        s.upgradeHint = summary.hint
        s.upgradeCode = summary.code
      })
    }
  }

  function openInstall(): void {
    if (state.busy || state.confirm) return
    setState((s) => {
      s.installOpen = true
      s.installPkg = state.installManager === 'dnf' ? 'docker-ce' : 'docker.io'
      s.installTouched = false
      s.installPreview = null
      s.installResult = null
      s.installError = ''
      s.installHint = ''
      s.installCode = ''
      s.notice = ''
    })
    flush() // 让 previewInstall 立刻读到刚写入的 installOpen / installPkg / installTouched
    void previewInstall()
  }

  function closeInstall(): void {
    setState((s) => {
      s.installOpen = false
      s.confirm = ''
    })
  }

  function setInstallPkg(pkg: string): void {
    setState((s) => {
      s.installPkg = pkg
      s.installTouched = true
    })
    flush()
    void previewInstall()
  }

  async function previewInstall(): Promise<void> {
    if (!state.installOpen || state.busy) return
    // 闭集之外的值绝不发给后端。
    if (!(ENGINE_PACKAGES as readonly string[]).includes(state.installPkg)) return
    const pkg = state.installPkg
    const touched = state.installTouched
    setState((s) => {
      s.busy = 'install'
      s.installPreview = null
      s.installResult = null
      s.installError = ''
      s.installHint = ''
      s.installCode = ''
      s.confirm = ''
    })
    try {
      const data = await invokeContainer<EngineInstallPlan>(
        'engine.install',
        { package: pkg, dry_run: true },
        ACTION_TIMEOUT_MS,
      )
      if (!alive()) return
      const manager = String(data.package_manager || '').toLowerCase()
      const shouldSwitch = !touched && manager === 'dnf' && pkg === 'docker.io'
      setState((s) => {
        s.busy = ''
        s.installManager = manager
        s.installPreview = data
        if (shouldSwitch) s.installPkg = 'docker-ce'
      })
      if (shouldSwitch) void previewInstall()
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.busy = ''
        s.installError = summary.message
        s.installHint = summary.hint
        s.installCode = summary.code
      })
    }
  }

  function installOk(result: EngineInstallResult | null): boolean {
    if (!result || result.executed === false || result.verified !== true) return false
    const code = result.exit_code
    if (code !== undefined && code !== null && Number(code) !== 0) return false
    const before = result.version_before
    const after = result.version_after
    if (before && after && String(before) === String(after)) return false
    return true
  }

  async function doInstall(): Promise<void> {
    if (!state.installPreview || state.busy) return
    const pkg = state.installPkg
    setState((s) => {
      s.confirm = ''
      s.busy = 'install'
      s.installResult = null
      s.installError = ''
      s.installHint = ''
      s.installCode = ''
    })
    try {
      const data = await invokeContainer<EngineInstallResult>(
        'engine.install',
        { package: pkg, confirm: true },
        ENGINE_INSTALL_TIMEOUT_MS,
      )
      if (!alive()) return
      setState((s) => {
        s.busy = ''
        s.installResult = data
        s.installPreview = null
      })
      if (installOk(data)) void load(true)
    } catch (err) {
      if (!alive()) return
      const summary = summarizeError(err)
      setState((s) => {
        s.busy = ''
        s.installError = summary.message
        s.installHint = summary.hint
        s.installCode = summary.code
      })
    }
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    load,
    refresh,
    engUnit,
    actionLabel,
    askConfirm,
    cancelConfirm,
    doAction,
    loadUpgrade,
    openInstall,
    closeInstall,
    setInstallPkg,
    previewInstall,
    doInstall,
    installOk,
    dispose,
  }
}
