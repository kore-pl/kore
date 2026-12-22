// 此 key 对应旧模块 web/store.js。
// 软件商店：索引插件网格 + 分类 / 状态 / 搜索筛选 + 安装 / 升级 / 启停 / 卸载 +
// 批量升级中心 + 场景预设一键安装。
// 真实契约见 ./types.ts 与 ./data.ts 文件头；视图只经 ./data.ts 调 API。
import { For, Show, createMemo } from 'solid-js'
import { EmptyState, Loading } from '../../components'
import { CATEGORIES, SCOPES } from './data'
import PresetPanel from './PresetPanel'
import StoreCard from './StoreCard'
import StoreDialogs from './Dialogs'
import UpgradePanel from './UpgradePanel'
import { useStoreController } from './useStore'
import type { StoreController } from './types'
import './store.css'

/** 顶部统计：索引 / 已装 / 可升级 / 匹配 / 页码。 */
function stats(c: StoreController): string {
  if (c.state.loading) return '正在读取索引…'
  if (!c.state.plugins.length) {
    return c.state.indexError ? '索引暂不可用' : `共 0 个插件 · 已安装 ${c.installedCount()} 个`
  }
  const upgradable = c.upgradableCount()
  return (
    `共 ${c.state.plugins.length} 个插件 · 已安装 ${c.installedCount()} 个 · ` +
    `${upgradable ? `${upgradable} 个可升级` : '全部已是最新'} · ` +
    `匹配 ${c.visible().length} 个 · 第 ${c.currentPage()}/${c.pages()} 页`
  )
}

/** 空态：按「索引空 / 已装空 / 可更新空 / 筛选空」给完全不同的下一步。 */
function StoreEmpty(props: { c: StoreController }) {
  const info = createMemo(() => {
    const state = props.c.state
    const filtered = state.q.trim() !== '' || state.cat !== 'all'
    if (!state.plugins.length) {
      return {
        title: '商店索引里还没有插件',
        description: '索引为空通常是索引文件没读到或还没同步；重新读取一次即可恢复。',
        actionText: '重新读取索引',
        onAction: () => void props.c.refreshIndex(),
      }
    }
    if (state.scope === 'installed' && !filtered) {
      return {
        title: '还没有安装任何插件',
        description: '把状态切回「全部」，挑一个点「安装」；装完就会出现在这里。',
        actionText: '去全部插件里挑一个',
        onAction: () => props.c.clearFilters(),
      }
    }
    if (state.scope === 'upgradable' && !filtered) {
      return {
        title: '暂时没有可更新的插件',
        description: '已装插件都是最新版本；有新版本时会出现在这里。',
        actionText: '查看全部插件',
        onAction: () => props.c.clearFilters(),
      }
    }
    return {
      title: '没有找到匹配的插件',
      description: '换个关键词，或把分类 / 状态切回「全部」。',
      actionText: '清空筛选',
      onAction: () => props.c.clearFilters(),
    }
  })

  return (
    <EmptyState
      title={info().title}
      description={info().description}
      actionText={info().actionText}
      onAction={info().onAction}
    />
  )
}

export default function StoreView() {
  const c = useStoreController()

  return (
    <section class="store">
      <header class="store-head">
        <div>
          <h2 class="store-title">软件商店</h2>
          <p class="store-sub" aria-live="polite">
            {stats(c)}
          </p>
        </div>
        <div class="store-head-actions">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={c.state.refreshing}
            onClick={() => void c.refreshIndex()}
          >
            {c.state.refreshing ? '正在读取索引…' : '重新读取索引'}
          </button>
        </div>
      </header>

      <Show when={c.state.notice}>
        {(notice) => (
          <div
            class={[
              'notice',
              'store-notice',
              {
                'store-notice-ok': notice().tone === 'ok',
                'notice-advisory': notice().tone !== 'ok',
              },
            ]}
            role="status"
          >
            <span class={['dot', notice().tone === 'ok' ? 'ok' : 'warn', 'notice-dot']} />
            <div class="notice-body">
              <div class="notice-title">{notice().text}</div>
            </div>
            <button
              type="button"
              class="btn btn-ghost notice-close"
              aria-label="关闭提示"
              onClick={() => c.dismissNotice()}
            >
              ×
            </button>
          </div>
        )}
      </Show>

      <Show when={c.state.indexError}>
        <div class="notice store-notice" role="alert">
          <span class="dot fail notice-dot" />
          <div class="notice-body">
            <div class="notice-title">{c.state.indexError}</div>
            <div class="notice-hint">
              请确认索引目录可读；索引刚更新时可点「重新读取索引」，仍失败则重启 kored 后再试。
            </div>
          </div>
          <button type="button" class="btn" onClick={() => void c.reloadAll()}>
            重试
          </button>
        </div>
      </Show>

      <Show when={c.state.requiresRestart}>
        <div class="notice store-restart notice-advisory" role="alert">
          <span class="dot warn notice-dot" />
          <div class="notice-body">
            <div class="notice-title">索引已更新，需重启 kored 才能载入新公钥</div>
            <div class="notice-hint">
              重启 kored 后刷新本页即可恢复商店；旧进程仍持有旧公钥，重试安装不会自动恢复。
            </div>
            <details class="store-restart-detail">
              <summary>错误码</summary>
              <code class="store-restart-code">{c.state.restartCode || 'E_UNAUTHORIZED'}</code>
            </details>
          </div>
        </div>
      </Show>

      <Show when={c.state.installedError}>
        <div class="notice store-notice notice-advisory" role="status">
          <span class="dot warn notice-dot" />
          <div class="notice-body">
            <div class="notice-title">{c.state.installedError}</div>
            <div class="notice-hint">商店仍可浏览；安装状态可能不是最新的。</div>
          </div>
          <button type="button" class="btn" onClick={() => void c.reloadInstalled()}>
            重试
          </button>
        </div>
      </Show>

      {/* 首屏数据到位后再出现，避免加载中显示「预设未装配」 */}
      <Show when={!c.state.loading}>
        <PresetPanel c={c} />
        <UpgradePanel c={c} />
      </Show>

      <div class="store-bar">
        <input
          class="field-input store-search"
          type="search"
          placeholder="按 id / 名称搜索插件"
          aria-label="搜索插件"
          autocomplete="off"
          value={c.state.q}
          onInput={(event) => c.setQuery(event.currentTarget.value)}
        />
        <div class="store-scopes" role="group" aria-label="按安装状态筛选">
          {/* aria-* 布尔属性在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
          <For each={SCOPES}>
            {(scope) => (
              <button
                type="button"
                class="store-cat store-scope"
                data-scope={scope.id}
                aria-pressed={c.state.scope === scope.id ? 'true' : 'false'}
                onClick={() => c.setScope(scope.id)}
              >
                {scope.label}
              </button>
            )}
          </For>
        </div>
        <div class="store-cats" role="group" aria-label="按分类筛选">
          {/* 同上：aria-pressed 传字符串，不传 boolean。 */}
          <For each={CATEGORIES}>
            {(category) => (
              <button
                type="button"
                class="store-cat"
                data-cat={category.id}
                aria-pressed={c.state.cat === category.id ? 'true' : 'false'}
                onClick={() => c.setCategory(category.id)}
              >
                {category.label}
              </button>
            )}
          </For>
        </div>
      </div>

      <Show when={c.polling()}>
        <p class="store-sse-note" role="status">
          实时进度不可用，安装期间每 2 秒刷新一次插件状态。
        </p>
      </Show>

      <Show
        when={!c.state.loading}
        fallback={<Loading variant="skeleton" lines={6} label="正在读取商店索引" />}
      >
        <Show when={c.visible().length > 0} fallback={<StoreEmpty c={c} />}>
          <div class="store-grid">
            <For each={c.pageItems()}>{(plugin) => <StoreCard c={c} plugin={plugin} />}</For>
          </div>
          <div class="store-pager-host">
            <div class="store-pager">
              <button
                type="button"
                class="btn btn-ghost"
                disabled={c.currentPage() <= 1}
                onClick={() => c.goPage(-1)}
              >
                上一页
              </button>
              <span class="muted">
                第 {c.currentPage()} / {c.pages()} 页 · 共 {c.visible().length} 个插件
              </span>
              <button
                type="button"
                class="btn btn-ghost"
                disabled={c.currentPage() >= c.pages()}
                onClick={() => c.goPage(1)}
              >
                下一页
              </button>
            </div>
          </div>
        </Show>
      </Show>

      <StoreDialogs c={c} />
    </section>
  )
}
