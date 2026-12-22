// 「未知方法」闸门：E_NOTFOUND + 未知方法不止一种情形，不能一律糊成「去升级」。
// 先查已装列表：① 列表里没有 → 其实是没装；② 有新版 → 去升级真能修；
// ③ 已是最新仍缺方法 → 主壳 / 页面与插件版本不配套，如实说明「升级帮不上忙」。
import { Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import Loading from '../../components/Loading'
import { loadInstalledPlugins } from './api'
import type { InstalledPlugin } from './types'
import { Callout, Note } from './ui'

export interface PluginGateProps {
  error: ApiError
  onRetry: () => void
}

export default function PluginGate(props: PluginGateProps) {
  // undefined = 查询中；null = 查询失败（≠ 未安装）；数组 = 真实已装列表。
  const [plugins, setPlugins] = createSignal<InstalledPlugin[] | null | undefined>(undefined)
  let disposed = false

  onSettled(() => {
    void loadInstalledPlugins().then((list) => {
      if (!disposed) setPlugins(list)
    })
    return () => {
      disposed = true
    }
  })

  const record = () => {
    const list = plugins()
    if (!list) return null
    return list.find((p) => p.id === 'discover') ?? null
  }

  const state = () => {
    const list = plugins()
    if (list === undefined) return 'loading' as const
    if (list === null) return 'unknown' as const
    const rec = record()
    if (!rec) return 'notinstalled' as const
    if (rec.update_available && rec.latest_version) return 'outdated' as const
    return 'mismatch' as const
  }

  return (
    <div class="disc-gate">
      <Show when={state() !== 'loading'} fallback={<Loading label="正在确认已装插件版本" />}>
        <Show when={state() === 'notinstalled'}>
          <Callout tone="warn" title="还没有安装「服务发现」插件">
            <p>
              后端返回「未知方法」，同时已装列表里没有 discover——说明这个插件还没装，不是版本旧。
            </p>
            <p>装上之后刷新本页，概览与端口列表就会自动出现。</p>
            <div class="disc-ops">
              <a class="btn btn-primary" href="#/store">
                去软件商店安装
              </a>
            </div>
          </Callout>
        </Show>

        <Show when={state() === 'outdated'}>
          <Callout tone="warn" title="已装的 discover 比本页面旧">
            <p>
              后端返回「未知方法」——插件缺少本页面要调用的方法；软件商店已有新版本 v
              {record()?.version || '?'} → v{record()?.latest_version}。
            </p>
            <p>升级后本页自动恢复，插件配置与已有探测结果不受影响。</p>
            <div class="disc-ops">
              <a class="btn btn-primary" href="#/store/plugins">
                去已装插件升级
              </a>
            </div>
          </Callout>
        </Show>

        <Show when={state() === 'mismatch'}>
          <Callout tone="warn" title="插件已是最新，仍缺少本页面要调用的方法">
            <p>
              当前 discover v{record()?.version || '?'} 已是索引里的最新版本，商店没有可升级的版本——所以「去升级」帮不上忙。
            </p>
            <p>
              这种情况意味着本页面与该插件版本不配套（主壳或页面比插件新）：请确认 kore 主壳是否也需要一起升级，或等待配套版本发布。
            </p>
            <p>在此之前本页保持不可用，不会显示半截数据。</p>
            <div class="disc-ops">
              <a class="btn btn-primary" href="#/store/plugins">
                查看已装插件
              </a>
            </div>
          </Callout>
        </Show>

        <Show when={state() === 'unknown'}>
          <Callout tone="warn" title="当前插件版本不支持这个能力">
            <p>后端返回「未知方法」，说明已装的 discover 版本可能比本页面旧。</p>
            <p>查不到已装插件列表，无法确认是「没装」还是「版本旧」；可以先重试，或去插件管理核对版本。</p>
            <div class="disc-ops">
              <button type="button" class="btn btn-primary" onClick={() => props.onRetry()}>
                重新探测
              </button>
              <a class="btn btn-ghost" href="#/store/plugins">
                查看已装插件
              </a>
            </div>
          </Callout>
        </Show>

        <Note small>页面用到的能力：服务与端口发现、汇总、探测配置读取（discover.services / ports / summary / config.get）。</Note>

        <Show when={props.error.code || props.error.hint}>
          <details class="disc-details">
            <summary>查看后端原始提示</summary>
            <Show when={props.error.code}>
              <div class="disc-code">{props.error.code}</div>
            </Show>
            <Show when={props.error.hint}>
              <p>{props.error.hint}</p>
            </Show>
          </details>
        </Show>
      </Show>
    </div>
  )
}
