// 此 key 对应旧模块 web/runtimes.js。
// 运行环境：Node.js / PHP / Python 三 tab，一页管理版本、详情、项目、健康检查、
// 进程守护；Python 另有虚拟环境 / pip；三者共用隔离扩展管理。
// 契约与字段逐项对照见 ./types.ts 文件头；视图只经 ./data.ts 调 API。
import { For, Show, onSettled } from 'solid-js'
import { Tabs } from '../../components'
import type { TabItem } from '../../components'
import { createRuntimesController } from './controller'
import { tt } from './copy'
import { RUNTIMES } from './data'
import RuntimePanel from './RuntimePanel'
import './runtimes.css'

/** tab 条是静态的（运行时名称是专有名词，不随语言变化）。 */
const TABS: TabItem[] = RUNTIMES.map((tab) => ({ id: tab.id, label: tab.label }))

/** 运行环境视图（默认导出，registry.tsx 懒加载）。 */
export default function RuntimesView() {
  const c = createRuntimesController()

  onSettled(() => {
    // 先确认运行时插件是否可用，再由控制器的响应 effect 在可用性落定后发起 invoke：
    // 未安装 / 未启用时只显示空态，不打无意义的请求。
    void c.loadPlugins()
    // 卸载清理：让所有在途 invoke 的响应失效（本视图不建定时器 / 轮询）。
    return () => c.dispose()
  })

  return (
    <section class="rt-page">
      <header class="rt-head">
        <div class="rt-head-main">
          <h2 class="rt-title">{tt('title', '运行环境')}</h2>
          <p class="rt-sub">
            {tt(
              'subtitle',
              'Node.js / PHP / Python 的版本、详情、项目与健康检查；Python 另可建虚拟环境、装依赖（仅写插件允许目录）。',
            )}
          </p>
        </div>
        <div class="rt-head-actions">
          <button type="button" class="btn rt-head-btn" onClick={() => c.refresh()}>
            {tt('btn.redetect', '重新探测')}
          </button>
        </div>
      </header>

      <Tabs
        tabs={TABS}
        active={c.active()}
        onChange={(id) => {
          const tab = RUNTIMES.find((item) => item.id === id)
          if (tab) c.select(tab.id)
        }}
        ariaLabel={tt('aria.tablist', '运行时切换')}
        idPrefix="rt"
      />

      <div
        class="rt-body"
        role="tabpanel"
        id="rt-panel"
        aria-labelledby={`rt-tab-${c.active()}`}
        tabindex="0"
      >
        <For each={RUNTIMES}>
          {(tab) => (
            <Show when={c.active() === tab.id}>
              <RuntimePanel runtime={c.runtime(tab.id)} availability={c.availability(tab.id)} />
            </Show>
          )}
        </For>
      </div>
    </section>
  )
}
