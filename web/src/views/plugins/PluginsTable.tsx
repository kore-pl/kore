// 已装插件表：顶部汇总条（四态计数 + 可升级数 + 一键全部升级）
// + 勾选后出现的批量操作条 + 插件表。行内交互见 PluginRow。
import { For, Show, createEffect } from 'solid-js'
import PluginRow from './PluginRow'
import type { PluginsController } from './types'

/** 一个计数徽章：色点 + 中文标签 + 数字（颜色不单独表达状态）。 */
function Count(props: { tone: 'ok' | 'info' | 'na' | 'warn' | 'fail'; label: string; value: number }) {
  return (
    <span class={['plugins-count', `is-${props.tone}`]}>
      <span class={['dot', props.tone]} aria-hidden="true" />
      <span class="plugins-count-label">{props.label}</span>
      <strong class="plugins-count-value">{props.value}</strong>
    </span>
  )
}

/** 顶部汇总条：已启用 / 运行中 / 空闲 / 已停用（+ 异常）与一键全部升级。 */
function SummaryBar(props: { c: PluginsController }) {
  const batch = () => props.c.state.upgrade
  const statusText = () => (batch().running ? batch().status : batch().message)
  const allUpgradeText = () => {
    if (batch().running) return '升级中…'
    if (props.c.upgradable().length === 0) return '全部已是最新'
    return '一键全部升级'
  }

  return (
    <section class="plugins-summary" aria-label="插件汇总">
      <div class="plugins-summary-main">
        <div class="plugins-counts">
          <Count tone="ok" label="已启用" value={props.c.counts().enabled} />
          <Count tone="ok" label="运行中" value={props.c.counts().running} />
          <Count tone="info" label="空闲" value={props.c.counts().idle} />
          <Count tone="na" label="已停用" value={props.c.counts().disabled} />
          <Show when={props.c.counts().failed > 0}>
            <Count tone="fail" label="异常" value={props.c.counts().failed} />
          </Show>
        </div>
        <p class="plugins-summary-total">
          共 {props.c.counts().total} 个已安装，
          <strong class={props.c.upgradable().length ? 'plugins-upgradable' : undefined}>
            {props.c.upgradable().length} 个可升级
          </strong>
        </p>
      </div>

      <div class="plugins-summary-ops">
        <button
          type="button"
          class="btn btn-primary"
          disabled={batch().running || props.c.upgradable().length === 0}
          title="逐个升级可升级插件（失败项会列出，不中断剩余升级）"
          onClick={() => void props.c.upgradeAll()}
        >
          {allUpgradeText()}
        </button>
        <Show when={statusText()}>
          <span
            class={[
              'plugins-summary-status',
              {
                'is-ok': !batch().running && batch().failed.length === 0,
                'is-fail': !batch().running && batch().failed.length > 0,
              },
            ]}
            role="status"
          >
            {statusText()}
          </span>
        </Show>
      </div>

      <Show when={!batch().running && batch().failed.length > 0}>
        <div class="store-upgrade-fails" role="list">
          <For each={batch().failed}>
            {(line) => (
              <div class="store-upgrade-fail" role="listitem">
                {line}
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}

/** 勾选后才出现的批量条：批量升级 / 启用 / 停用 + 结果。 */
function BatchBar(props: { c: PluginsController }) {
  return (
    <Show when={props.c.pickedIds().length > 0}>
      <div class="plugins-batch-bar" role="region" aria-label="批量操作">
        <span class="plugins-batch-count">已选 {props.c.pickedIds().length} 个插件</span>
        <button
          type="button"
          class="btn"
          data-batch-op="upgrade"
          disabled={props.c.pickedUpgradable().length === 0 || props.c.state.upgrade.running}
          title={
            props.c.pickedUpgradable().length
              ? '升级选中的可升级插件（逐个确认后串行执行）'
              : '所选插件均已是最新'
          }
          onClick={() => void props.c.upgradePicked()}
        >
          批量升级
        </button>
        <button
          type="button"
          class="btn"
          data-batch-op="enable"
          disabled={!props.c.hasPickedOff() || props.c.state.upgrade.running}
          onClick={() => void props.c.batchLifecycle('enable')}
        >
          批量启用
        </button>
        <button
          type="button"
          class="btn"
          data-batch-op="disable"
          title="批量停用（可随时再启用）"
          disabled={!props.c.hasPickedOn() || props.c.state.upgrade.running}
          onClick={() => void props.c.batchLifecycle('disable')}
        >
          批量停用
        </button>
        <button type="button" class="btn btn-ghost" onClick={() => props.c.clearPicked()}>
          取消选择
        </button>
        <Show when={props.c.state.batchStatus}>
          <span class="plugins-batch-status" role="status">
            {props.c.state.batchStatus}
          </span>
        </Show>
      </div>
    </Show>
  )
}

export default function PluginsTable(props: { c: PluginsController }) {
  let allBox: HTMLInputElement | undefined

  // 部分勾选时表头复选框显示 indeterminate（原生属性只能经 ref 设置）。
  createEffect(
    () => props.c.somePicked(),
    (some) => {
      if (allBox) allBox.indeterminate = some
    },
  )

  return (
    <>
      <SummaryBar c={props.c} />
      <BatchBar c={props.c} />
      <div class="plugins-table-host">
        <table class="plugin-table">
          <thead>
            <tr>
              <th scope="col">
                <input
                  ref={(el) => {
                    allBox = el
                  }}
                  type="checkbox"
                  class="plugin-pick-cb plugin-pick-all"
                  checked={props.c.allPicked()}
                  aria-label="全选/取消全选插件（勾选后出现批量操作）"
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => props.c.setAllPicked(event.currentTarget.checked)}
                />
                插件
              </th>
              <th scope="col">版本</th>
              <th scope="col">最新版本</th>
              <th scope="col">深度</th>
              <th scope="col">运行方式</th>
              <th
                scope="col"
                title="运行中=进程就绪；空闲=已启用的按需启动插件空闲退出以省资源（正常）；已停用=用户主动停用（正常）；异常=启动失败或非预期退出。"
              >
                状态
              </th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.c.state.plugins}>
              {(plugin) => <PluginRow c={props.c} plugin={plugin} />}
            </For>
          </tbody>
        </table>
      </div>
    </>
  )
}
