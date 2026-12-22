// 任务 / 历史分区：app-deploy.jobs（上传、部署、升级的步骤时间线）。
import { createStore } from 'solid-js'
import { errorCode, errorMessage, invokeApp } from './api'
import type { DeployShared } from './useAppDeploy'
import type { ArtifactJob, JobsResult } from './types'

export interface JobsState {
  loading: boolean
  loaded: boolean
  jobs: ArtifactJob[]
  error: string
  errorCode: string
}

export interface JobsSection {
  state: JobsState
  reload: () => Promise<void>
  dispose: () => void
}

/** 任务 / 历史分区。 */
export function createJobsSection(shared: DeployShared): JobsSection {
  const [state, setState] = createStore<JobsState>({
    loading: false,
    loaded: false,
    jobs: [],
    error: '',
    errorCode: '',
  })
  let disposed = false
  const alive = () => !disposed

  async function reload(): Promise<void> {
    if (!alive() || shared.availability() !== 'ready') return
    setState((s) => {
      s.loading = true
    })
    try {
      const data = await invokeApp<JobsResult>('jobs')
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.jobs = Array.isArray(data.jobs) ? data.jobs : []
        s.error = ''
        s.errorCode = ''
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.error = errorMessage(err)
        s.errorCode = errorCode(err)
      })
    }
  }

  function dispose(): void {
    disposed = true
  }

  return { state, reload, dispose }
}
