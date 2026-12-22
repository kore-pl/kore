// 从模板部署分区：app-deploy.templates → app-deploy.deploy。
// 预设优先：进页默认选中第一个模板、自动填好应用名与端口，用户不填任何高级参数也能部署。
import { createMemo } from 'solid-js'
import { createStore } from 'solid-js'
import {
  errorMessage,
  humanError,
  invokeApp,
  normalizedName,
  suggestName,
  tt,
} from './api'
import type { DeployShared } from './useAppDeploy'
import type { AppTemplate, DeployResult, TemplatesResult } from './types'

export interface TemplatesState {
  loading: boolean
  loaded: boolean
  templates: AppTemplate[]
  error: string
  selectedId: string
  name: string
  hostPorts: Record<string, string>
  envValues: Record<string, string>
  busy: boolean
  message: string
  result: DeployResult | null
}

export interface TemplatesSection {
  state: TemplatesState
  selected: () => AppTemplate | null
  reload: () => Promise<void>
  select: (id: string) => void
  setName: (name: string) => void
  setHostPort: (containerPort: number, value: string) => void
  setEnv: (key: string, value: string) => void
  deploy: () => Promise<void>
  dispose: () => void
}

/** 从模板部署分区。 */
export function createTemplatesSection(
  shared: DeployShared,
  opts: { takenNames: () => Set<string>; onChanged: () => void },
): TemplatesSection {
  const [state, setState] = createStore<TemplatesState>({
    loading: false,
    loaded: false,
    templates: [],
    error: '',
    selectedId: '',
    name: '',
    hostPorts: {},
    envValues: {},
    busy: false,
    message: '',
    result: null,
  })
  let disposed = false
  const alive = () => !disposed

  const selected = createMemo(() => state.templates.find((tpl) => tpl.id === state.selectedId) ?? null)

  async function reload(): Promise<void> {
    if (!alive() || shared.availability() !== 'ready') return
    setState((s) => {
      s.loading = true
      s.error = ''
    })
    try {
      const data = await invokeApp<TemplatesResult>('templates', {})
      if (!alive()) return
      const list = Array.isArray(data.templates) ? data.templates : []
      const hit = list.find((tpl) => tpl.id === state.selectedId) ?? list[0] ?? null
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.templates = list
        if (hit) {
          s.selectedId = hit.id
          if (!s.name) s.name = suggestName(hit.id, opts.takenNames())
        } else {
          s.selectedId = ''
          s.name = ''
        }
      })
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.loading = false
        s.loaded = true
        s.error = humanError('读取模板目录', err, shared.version())
      })
    }
  }

  function select(id: string): void {
    const tpl = state.templates.find((item) => item.id === id)
    if (!tpl) return
    setState((s) => {
      s.selectedId = id
      s.name = suggestName(id, opts.takenNames())
      s.hostPorts = {}
      s.envValues = {}
      s.result = null
      s.message = ''
    })
  }

  function setName(name: string): void {
    setState((s) => {
      s.name = name
    })
  }

  function setHostPort(containerPort: number, value: string): void {
    setState((s) => {
      s.hostPorts[String(containerPort)] = value
    })
  }

  function setEnv(key: string, value: string): void {
    setState((s) => {
      s.envValues[key] = value
    })
  }

  async function deploy(): Promise<void> {
    const tpl = selected()
    if (state.busy) return
    if (!tpl) {
      setState((s) => {
        s.message = tt('tpl.pickFirst', '请先选择一个模板。怎么办：点上面的模板卡片。')
      })
      return
    }
    const name = normalizedName(state.name, tpl.id)
    const ports: { container_port: number; host_port: number }[] = []
    for (const port of tpl.ports) {
      const raw = String(state.hostPorts[String(port.container_port)] ?? '').trim()
      if (!raw) continue // 留空 → 后端用推荐端口并向上找可用端口
      const value = parseInt(raw, 10)
      if (!isFinite(value) || value < 1024 || value > 65535) {
        setState((s) => {
          s.message = tt(
            'tpl.badPort',
            '{label}填的不是 1024~65535 之间的数字。怎么办：改成合法端口或留空自动分配。',
            { label: port.label || '端口' },
          )
        })
        return
      }
      ports.push({ container_port: port.container_port, host_port: value })
    }
    const env: Record<string, string> = {}
    for (const field of tpl.env) {
      const value = state.envValues[field.key]
      if (value !== undefined && String(value) !== '') env[field.key] = String(value)
    }
    setState((s) => {
      s.busy = true
      s.message = ''
      s.result = null
    })
    shared.startProgress(`部署「${name}」`)
    try {
      const data = await invokeApp<DeployResult>(
        'deploy',
        { template: tpl.id, name, ports, env, volumes: [] },
        true,
      )
      if (!alive()) return
      setState((s) => {
        s.busy = false
        s.name = name
        s.result = data
      })
      shared.finishProgress(
        `部署「${name}」`,
        data.access_url ? `访问地址：${data.access_url}` : '容器已启动',
      )
      opts.onChanged()
    } catch (err) {
      if (!alive()) return
      setState((s) => {
        s.busy = false
        s.message = humanError('部署', err, shared.version())
      })
      shared.failProgress('部署', err)
    }
  }

  function dispose(): void {
    disposed = true
  }

  return { state, selected, reload, select, setName, setHostPort, setEnv, deploy, dispose }
}

/** 模板要求的人话摘要（内存 / 端口 / 必填配置 / 组件数），不暴露镜像与编排。 */
export function templateRequirements(tpl: AppTemplate): string {
  const parts: string[] = []
  if (typeof tpl.estimated_memory_mb === 'number' && tpl.estimated_memory_mb > 0) {
    parts.push(tt('tpl.memory', '内存约 {n} MiB', { n: tpl.estimated_memory_mb }))
  }
  for (const port of tpl.ports ?? []) {
    parts.push(
      `${port.label || '端口'} ${port.default_host_port || port.container_port || '—'}${
        port.default_host_port ? tt('tpl.recommended', '（推荐，可改）') : ''
      }`,
    )
  }
  const required = (tpl.env ?? []).filter((field) => field.required)
  if (required.length) {
    parts.push(
      tt('tpl.requiredConfig', '必填配置：{list}', {
        list: required.map((field) => field.label || field.key).join('、'),
      }),
    )
  }
  if ((tpl.services ?? []).length > 1) {
    parts.push(tt('tpl.services', '含数据库等 {n} 个组件', { n: tpl.services.length }))
  }
  return parts.length ? parts.join(' · ') : tt('tpl.outOfBox', '开箱即用，无需额外配置')
}

/** 端口输入框的帮助文案（已自动检测可用端口时明说）。 */
export function portHint(port: { default_host_port: number; container_port: number; suggested_host_port?: number }): string {
  const def = port.default_host_port || port.container_port || 0
  const suggested = port.suggested_host_port || 0
  if (suggested && def && suggested !== def) {
    return tt('tpl.portBusy', '推荐端口 {def} 已被占用，将自动改用 {sug}；也可自己填一个。', {
      def,
      sug: suggested,
    })
  }
  if (suggested) {
    return tt('tpl.portDetected', '已自动检测：端口 {sug} 可用（留空即用它）。', { sug: suggested })
  }
  return tt('tpl.portAuto', '留空则自动挑一个可用端口。')
}
