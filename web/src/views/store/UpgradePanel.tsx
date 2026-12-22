// 升级中心：顶部汇总（已装 / 可升级）+ 一键全部升级 + 勾选批量升级 + 批量进度与逐项结果。
// 与卡片区的分工：卡片回答「这个插件什么状态」，这里回答「哪些要升、现在到哪、结果如何」。
import { For, Show } from 'solid-js'
import { RESULT_CLASS } from './data'
import type { StoreController } from './types'

export default function UpgradePanel(props: { c: StoreController }) {
  const batch = () => props.c.state.batch
  const hasResults = () => batch().results.length > 0
  const batchFailed = () => batch().results.some((item) => item.state !== 'ok')
  // 预设安装进行中时锁住批量升级入口（并发安装会争状态库）。
  const locked = () => batch().running || props.c.state.presetRun?.running === true

  return (
    <Show when={props.c.installedCount() > 0}>
      <div class="store-upgrade-summary">
        <span class="store-upgrade-text">
          {props.c.installedCount()} 个已安装，{props.c.upgradableCount()} 个可升级
        </span>
        <button
          type="button"
          class="btn btn-primary store-upgrade-all"
          disabled={locked() || props.c.upgradableCount() === 0}
          title="逐个升级全部可升级插件；升级会重启插件，失败项会在下方列出"
          onClick={() => props.c.requestBatch('all')}
        >
          {batch().running
            ? '升级中…'
            : props.c.upgradableCount() === 0
              ? '全部已是最新'
              : '一键全部升级'}
        </button>

        <Show when={batch().running}>
          <span class="store-upgrade-status" role="status">
            正在升级 {Math.min(batch().done + 1, batch().total)}/{batch().total}
            {batch().current ? ` · ${batch().current}` : ''}…
          </span>
        </Show>
        <Show when={!batch().running && batch().message}>
          <span
            class={['store-upgrade-status', { 'is-fail': batchFailed(), 'is-ok': !batchFailed() }]}
            role="status"
          >
            {batch().message}
          </span>
        </Show>

        {/* 勾选条：只在没有进行中任务、也没有待查看结果时出现 */}
        <Show when={!batch().running && !hasResults() && props.c.upgradableCount() > 0}>
          <div class="store-batch">
            <label class="store-pick-all">
              <input
                class="store-pick-cb"
                type="checkbox"
                disabled={locked()}
                checked={props.c.selectedCount() === props.c.upgradableCount()}
                aria-label={`全选可升级插件（共 ${props.c.upgradableCount()} 个）`}
                onChange={(event) => props.c.selectAll(event.currentTarget.checked)}
              />
              <span>全选 {props.c.upgradableCount()} 个可升级</span>
            </label>
            <span class="store-batch-count">已选 {props.c.selectedCount()} 个</span>
            <div class="store-batch-actions">
              <button
                type="button"
                class="btn btn-primary"
                disabled={locked() || props.c.selectedCount() === 0}
                title={
                  props.c.selectedCount()
                    ? '逐个升级已勾选插件（串行，失败不中断其余）'
                    : '先在卡片上勾选要升级的插件'
                }
                onClick={() => props.c.requestBatch('selected')}
              >
                升级所选（{props.c.selectedCount()}）
              </button>
              <Show when={props.c.selectedCount() > 0}>
                <button type="button" class="btn btn-ghost" onClick={() => props.c.selectAll(false)}>
                  清空选择
                </button>
              </Show>
            </div>
            <p class="store-batch-note">
              勾选多个可升级插件后一次升级；升级会重启插件，期间可能短暂不可用。
            </p>
          </div>
        </Show>

        {/* 进度态 */}
        <Show when={batch().running}>
          <div class="store-batch-results">
            <p class="store-risk">
              升级期间该插件会短暂不可用；请勿关闭本页，全部完成后会逐项列出结果。
            </p>
          </div>
        </Show>

        {/* 结果态：成功 / 失败 / 需重启，失败项可一键重试 */}
        <Show when={!batch().running && hasResults()}>
          <div class="store-batch-results">
            <ul class="store-batch-result-list">
              <For each={batch().results}>
                {(result) => (
                  <li>
                    <span class={RESULT_CLASS[result.state]}>
                      {result.name} v{result.from} → v{result.to}：
                      {result.state === 'restart' ? '需重启 kored' : result.state === 'ok' ? '成功' : '失败'}
                    </span>
                    <Show when={result.message && result.state !== 'ok'}>
                      <span class="store-risk">（{result.message}）</span>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <div class="store-batch-actions">
              <Show when={props.c.retryItems().length > 0}>
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={() => props.c.requestBatch('retry')}
                >
                  重试失败项（{props.c.retryItems().length}）
                </button>
              </Show>
              <button type="button" class="btn btn-ghost" onClick={() => props.c.clearBatchResults()}>
                关闭结果
              </button>
            </div>
          </div>
        </Show>
      </div>
    </Show>
  )
}
