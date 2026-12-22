// 软件商店（Store）视图：浏览插件 / 场景预设 / 安装 / 升级
// 替换原生 store.js（约 30 KB）
import { For, Show, createSignal } from 'solid-js'
import { apiFetch } from '../api/client'

interface StorePlugin {
  id: string
  name: string
  description: string
  installed: boolean
  installed_version?: string
  latest_version?: string
  update_available: boolean
  size_bytes?: number
  tags?: string[]
}

interface StorePreset {
  id: string
  name: string
  description: string
  plugins: string[]
  out_of_box?: boolean
  installed?: boolean
}

interface StoreState {
  plugins: StorePlugin[]
  presets: StorePreset[]
  loading: boolean
  error: string | null
  activeTab: 'plugins' | 'presets'
}

// 插件安装状态（避免重复点击）
const [installingId, setInstallingId] = createSignal<string | null>(null)
const [installError, setInstallError] = createSignal<string | null>(null)

export default function Store() {
  const [state, setState] = createSignal<StoreState>({
    plugins: [],
    presets: [],
    loading: true,
    error: null,
    activeTab: 'plugins',
  })

  async function loadData() {
    setState((s) => ({ ...s, loading: true, error: null }))
    try {
      const [pluginsRes, presetsRes] = await Promise.allSettled([
        apiFetch<StorePlugin[]>('/api/v1/store/plugins'),
        apiFetch<StorePreset[]>('/api/v1/store/presets'),
      ])
      setState((s) => ({
        ...s,
        plugins: pluginsRes.status === 'fulfilled' ? (pluginsRes.value ?? []) : [],
        presets: presetsRes.status === 'fulfilled' ? (presetsRes.value ?? []) : [],
        loading: false,
      }))
    } catch (err) {
      setState((s) => ({
        ...s,
        loading: false,
        error: (err as { message?: string }).message || '加载失败',
      }))
    }
  }

  // SolidJS 2.0: 组件 mount 时加载一次（不需要 createEffect / onCleanup）
  loadData()

  async function handleInstall(pluginId: string) {
    setInstallError(null)
    setInstallingId(pluginId)
    try {
      await apiFetch<{ success: boolean }>('/api/v1/store/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plugin_id: pluginId }),
      })
      // 安装成功后刷新列表
      await loadData()
    } catch (err) {
      setInstallError((err as { message?: string }).message || '安装失败')
    } finally {
      setInstallingId(null)
    }
  }

  function formatBytes(bytes?: number): string {
    if (!bytes) return '—'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  }

  return (
    <div class="view store-view">
      {/* Tabs */}
      <div class="tabs store-tabs">
        <button
          class={`tab${state().activeTab === 'plugins' ? ' active' : ''}`}
          onClick={() => setState((s) => ({ ...s, activeTab: 'plugins' }))}
        >
          插件（{state().plugins.length}）
        </button>
        <button
          class={`tab${state().activeTab === 'presets' ? ' active' : ''}`}
          onClick={() => setState((s) => ({ ...s, activeTab: 'presets' }))}
        >
          场景预设（{state().presets.length}）
        </button>
      </div>

      <Show when={state().loading}>
        <div class="loading-indicator">加载中...</div>
      </Show>

      <Show when={state().error}>
        <div class="error-banner">加载失败：{state().error}</div>
      </Show>

      {/* 插件列表 */}
      <Show when={state().activeTab === 'plugins' && !state().loading}>
        <div class="plugin-grid">
          <For each={state().plugins}>
            {(plugin) => (
              <div class={`plugin-card${plugin.installed ? ' installed' : ''}`}>
                <div class="plugin-header">
                  <h3 class="plugin-name">{plugin.name}</h3>
                  <Show when={plugin.update_available}>
                    <span class="plugin-badge update">可升级</span>
                  </Show>
                  <Show when={plugin.installed}>
                    <span class="plugin-badge installed">已安装</span>
                  </Show>
                </div>
                <p class="plugin-desc">{plugin.description || '—'}</p>
                <div class="plugin-meta">
                  <span class="plugin-version">
                    {plugin.installed_version || '—'}
                    <Show when={plugin.update_available}>
                      {' → '}
                      {plugin.latest_version}
                    </Show>
                  </span>
                  <span class="plugin-size">{formatBytes(plugin.size_bytes)}</span>
                </div>
                <Show when={installError()}>
                  <div class="plugin-error">{installError()}</div>
                </Show>
                <div class="plugin-actions">
                  <Show when={!plugin.installed}>
                    <button
                      class="btn primary"
                      disabled={installingId() === plugin.id}
                      onClick={() => handleInstall(plugin.id)}
                    >
                      {installingId() === plugin.id ? '安装中...' : '安装'}
                    </button>
                  </Show>
                  <Show when={plugin.installed && plugin.update_available}>
                    <button
                      class="btn primary"
                      disabled={installingId() === plugin.id}
                      onClick={() => handleInstall(plugin.id)}
                    >
                      {installingId() === plugin.id ? '升级中...' : '升级'}
                    </button>
                  </Show>
                  <Show when={plugin.installed && !plugin.update_available}>
                    <button class="btn" disabled>
                      已是最新
                    </button>
                  </Show>
                </div>
              </div>
            )}
          </For>
        </div>
        <Show when={state().plugins.length === 0}>
          <div class="empty-state">没有可用插件</div>
        </Show>
      </Show>

      {/* 预设列表 */}
      <Show when={state().activeTab === 'presets' && !state().loading}>
        <div class="preset-grid">
          <For each={state().presets}>
            {(preset) => (
              <div class="preset-card">
                <h3 class="preset-name">{preset.name}</h3>
                <p class="preset-desc">{preset.description || '—'}</p>
                <div class="preset-plugins">
                  {preset.plugins?.length || 0} 个插件
                </div>
                <button
                  class="btn primary"
                  disabled={preset.installed}
                >
                  {preset.installed ? '已安装' : '一键安装'}
                </button>
              </div>
            )}
          </For>
        </div>
        <Show when={state().presets.length === 0}>
          <div class="empty-state">没有可用预设</div>
        </Show>
      </Show>
    </div>
  )
}
