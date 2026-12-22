// 制品分区：上传部署（upload → deployFromArtifact）与升级（upgrade）。
// 大文件走 base64（invoke 请求体上限 8 MiB，前端按 6 MiB 原文件预检）；
// 上传进度在共享 client 下只能是「进行中」不确定态（fetch 不暴露上传进度）。
import { createSignal } from 'solid-js'
import { createStore } from 'solid-js'
import {
  MAX_ARTIFACT_BYTES,
  artifactNameOf,
  errorMessage,
  fileToBase64,
  fmtBytes,
  humanError,
  invokeApp,
  tt,
} from './api'
import type { DeployShared } from './useAppDeploy'
import type {
  ArtifactDeployResult,
  ArtifactJob,
  UpgradeResult,
  UploadResult,
} from './types'

export interface ArtifactsState {
  uploadName: string
  uploadBusy: boolean
  uploadError: string
  uploadResult: UploadResult | null
  uploadDeploy: ArtifactDeployResult | null
  upgradeName: string
  upgradeBusy: boolean
  upgradeError: string
  upgradeResult: UpgradeResult | null
}

export interface ArtifactsSection {
  state: ArtifactsState
  uploadFile: () => File | null
  upgradeFile: () => File | null
  setUploadFile: (file: File | null) => void
  setUploadName: (name: string) => void
  setUpgradeName: (name: string) => void
  setUpgradeFile: (file: File | null) => void
  submitUpload: () => Promise<void>
  submitUpgrade: (name?: string) => Promise<void>
  dispose: () => void
}

/** 任务步骤 → 一行阶段文案（如 extract ✓ → register …）。 */
export function jobStepsText(job: ArtifactJob | undefined): string {
  const steps = job?.steps ?? []
  if (!steps.length) return ''
  return steps
    .map((step) => `${step.name || '步骤'}${step.status === 'succeeded' ? ' ✓' : step.status === 'failed' ? ' ✗' : ' …'}`)
    .join(' → ')
}

/** 制品分区。 */
export function createArtifactsSection(
  shared: DeployShared,
  opts: { deploymentNames: () => string[]; onChanged: () => void },
): ArtifactsSection {
  const [state, setState] = createStore<ArtifactsState>({
    uploadName: '',
    uploadBusy: false,
    uploadError: '',
    uploadResult: null,
    uploadDeploy: null,
    upgradeName: '',
    upgradeBusy: false,
    upgradeError: '',
    upgradeResult: null,
  })
  const [uploadFile, setUploadFileSignal] = createSignal<File | null>(null)
  const [upgradeFile, setUpgradeFileSignal] = createSignal<File | null>(null)
  let disposed = false
  const alive = () => !disposed

  function fileTooLarge(file: File): string {
    return tt(
      'artifact.tooLarge',
      '文件 {size} 超过单次调用上限（约 {max}）：请拆分制品或先在服务器解压后部署。',
      { size: fmtBytes(file.size), max: fmtBytes(MAX_ARTIFACT_BYTES) },
    )
  }

  function setUploadFile(file: File | null): void {
    setUploadFileSignal(file)
    setState((s) => {
      s.uploadError = ''
    })
  }

  function setUploadName(name: string): void {
    setState((s) => {
      s.uploadName = name
    })
  }

  function setUpgradeName(name: string): void {
    setState((s) => {
      s.upgradeName = name
    })
  }

  function setUpgradeFile(file: File | null): void {
    setUpgradeFileSignal(file)
    setState((s) => {
      s.upgradeError = ''
    })
  }

  async function submitUpload(): Promise<void> {
    if (state.uploadBusy) return
    const file = uploadFile()
    if (!file) {
      setState((s) => {
        s.uploadError = tt('artifact.pickFile', '请先选择一个 tar.gz / zip 制品文件。')
      })
      return
    }
    if (file.size > MAX_ARTIFACT_BYTES) {
      setState((s) => {
        s.uploadError = fileTooLarge(file)
      })
      return
    }
    const name = state.uploadName.trim() || artifactNameOf(file.name)
    setState((s) => {
      s.uploadBusy = true
      s.uploadError = ''
      s.uploadResult = null
      s.uploadDeploy = null
    })
    shared.startProgress(`部署「${name}」`)
    try {
      const base64 = await fileToBase64(file)
      if (!alive()) return
      const uploaded = await invokeApp<UploadResult>('upload', { name, content_base64: base64 }, true)
      if (!alive()) return
      setState((s) => {
        s.uploadResult = uploaded
      })
      const deployed = await invokeApp<ArtifactDeployResult>('deployFromArtifact', { name }, true)
      if (!alive()) return
      setState((s) => {
        s.uploadBusy = false
        s.uploadDeploy = deployed
      })
      shared.finishProgress(
        `部署「${name}」`,
        jobStepsText(deployed.job) || deployed.site_hint?.hint || '已解压并登记部署',
      )
      opts.onChanged()
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.uploadBusy = false
        s.uploadError = humanError('上传部署', err, shared.version())
      })
      shared.failProgress('上传部署', err)
    }
  }

  async function submitUpgrade(nameArg?: string): Promise<void> {
    if (state.upgradeBusy) return
    const file = upgradeFile()
    const name = nameArg || state.upgradeName || opts.deploymentNames()[0] || ''
    if (!file) {
      setState((s) => {
        s.upgradeError = tt('artifact.pickNewFile', '请选择新版制品文件。')
      })
      return
    }
    if (!name) {
      setState((s) => {
        s.upgradeError = tt('artifact.noApp', '请先上传并部署至少一个应用。')
      })
      return
    }
    if (file.size > MAX_ARTIFACT_BYTES) {
      setState((s) => {
        s.upgradeError = fileTooLarge(file)
      })
      return
    }
    setState((s) => {
      s.upgradeBusy = true
      s.upgradeError = ''
      s.upgradeResult = null
      s.upgradeName = name
    })
    shared.startProgress(`升级「${name}」`)
    try {
      const base64 = await fileToBase64(file)
      if (!alive()) return
      const data = await invokeApp<UpgradeResult>('upgrade', { name, content_base64: base64 }, true)
      if (!alive()) return
      setState((s) => {
        s.upgradeBusy = false
        s.upgradeResult = data
      })
      if (data.rolled_back) {
        shared.warnProgress(`升级「${name}」`, '升级异常已自动回滚，原版本仍可用')
      } else {
        shared.finishProgress(
          `升级「${name}」`,
          jobStepsText(data.job) || (data.snapshot ? '已自动快照，可回滚' : '升级完成'),
        )
      }
      opts.onChanged()
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.upgradeBusy = false
        s.upgradeError = humanError('升级', err, shared.version())
      })
      shared.failProgress('升级', err)
    }
  }

  function dispose(): void {
    disposed = true
  }

  return {
    state,
    uploadFile,
    upgradeFile,
    setUploadFile,
    setUploadName,
    setUpgradeName,
    setUpgradeFile,
    submitUpload,
    submitUpgrade,
    dispose,
  }
}
