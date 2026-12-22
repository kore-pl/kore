// 场景预设区：预设卡片 + 一键安装（串行安装预设内插件）+ 本次运行的进度与逐项结果。
// 预设数据来自 GET /api/v1/store/presets（market.Preset），安装复用 POST /api/v1/store/install。
import { For, Show } from 'solid-js'
import { RESULT_CLASS } from './data'
import type { StoreController } from './types'

export default function PresetPanel(props: { c: StoreController }) {
  const run = () => props.c.state.presetRun
  const running = () => run()?.running === true
  // 批量升级进行中时不允许再开预设安装（并发安装会争状态库）。
  const locked = () => running() || props.c.state.batch.running

  return (
    <section class="store-presets" aria-labelledby="store-presets-title">
      <div class="store-presets-head">
        <h3 class="store-presets-title" id="store-presets-title">
          场景预设
        </h3>
        <span class="store-presets-meta">
          {props.c.state.presets.length ? `${props.c.state.presets.length} 个预设` : '预设未装配'}
        </span>
      </div>

      <div class="store-preset-row">
        <Show
          when={props.c.state.presets.length > 0}
          fallback={
            <p class="store-preset-empty">
              {props.c.state.presetError ?? '当前没有可用的场景预设。'}
            </p>
          }
        >
          <For each={props.c.state.presets}>
            {(preset) => (
              <article class="store-preset">
                <div class="store-preset-name">{preset.name || preset.id}</div>
                <div class="store-preset-sub">
                  {preset.plugins?.length ?? 0} 个插件 · {preset.out_of_box ? '开箱可用' : '需按需启用'}
                </div>
                <Show when={preset.description}>
                  <p class="store-preset-desc">{preset.description}</p>
                </Show>
                <button
                  type="button"
                  class="btn btn-primary store-preset-btn"
                  disabled={locked() || (preset.plugins?.length ?? 0) === 0}
                  title="逐个安装预设内的插件；安装需要一些时间"
                  onClick={() => props.c.setDialog({ kind: 'preset', preset })}
                >
                  {run()?.presetId === preset.id && running() ? '安装中…' : '一键安装'}
                </button>
              </article>
            )}
          </For>
        </Show>
      </div>

      <Show when={run()}>
        {(current) => (
          <div class="store-preset-run" role="status">
            <div class="store-preset-run-head">
              <strong>{current().name}</strong>
              <span>
                {current().running
                  ? `正在处理 ${Math.min(current().done + 1, current().total)}/${current().total}${
                      current().current ? ` · ${current().current}` : ''
                    }…`
                  : current().message}
              </span>
            </div>
            <Show when={current().results.length > 0}>
              <ul class="store-batch-result-list">
                <For each={current().results}>
                  {(result) => (
                    <li>
                      <span class={RESULT_CLASS[result.state]}>
                        {result.name} v{result.version}：{result.state === 'ok' ? '成功' : '失败'}
                      </span>
                      <Show when={result.message}>
                        <span class="store-risk">（{result.message}）</span>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={!current().running}>
                <div class="store-batch-actions">
                  <button type="button" class="btn btn-ghost" onClick={() => props.c.clearPresetRun()}>
                    关闭结果
                  </button>
                </div>
              </Show>
            </Show>
          </div>
        )}
      </Show>
    </section>
  )
}
