// 商店卡片：图标 / 名称 / 版本 / 深度与安装状态徽章 / 用途 / 升级勾选与更新说明 / 状态条 / 操作。
// 一个插件一张卡；「已安装但索引未收录」也会出现（否则该状态永远不可见）。
import { Match, Show, Switch } from 'solid-js'
import { formatBytes } from '../../utils/format'
import { cardState, describePlugin, depthInfo, isMajorJump, lifecycleLabel } from './data'
import { CheckIcon, PluginIcon } from './icons'
import type { StoreCardEntry, StoreController } from './types'

export default function StoreCard(props: { c: StoreController; plugin: StoreCardEntry }) {
  const installed = () => props.c.state.installed[props.plugin.id]
  const state = () => cardState(installed(), props.plugin.version, props.plugin.installedOnly)
  const status = () => props.c.statusFor(props.plugin)
  const active = () => installed()?.enabled === true || installed()?.desired === 'enabled'
  const depth = () => depthInfo(props.plugin.depth_level)
  // 批量 / 预设任务进行中时锁住所有写操作：并发安装会争 state.db 与同一插件目录。
  const locked = () => props.c.state.batch.running || props.c.state.presetRun?.running === true
  const blocked = () => locked() || props.c.isBusy(props.plugin.id)

  // aria-busy 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。
  return (
    <article
      class={['store-card', { 'is-installed': !!installed() }]}
      data-plugin-id={props.plugin.id}
      aria-busy={props.c.isBusy(props.plugin.id) ? 'true' : 'false'}
    >
      <div class="store-card-top">
        <span
          class="store-icon"
          role="img"
          aria-label={`${props.plugin.name || props.plugin.id} 图标`}
        >
          <PluginIcon id={props.plugin.id} />
        </span>
        <div class="store-card-head">
          <div class="store-card-name">{props.plugin.name || props.plugin.id}</div>
          <div class="store-card-sub">
            <span class="store-card-id mono">{props.plugin.id}</span>
            <span class="store-card-ver">v{props.plugin.version}</span>
            <Show when={props.plugin.size_bytes > 0}>
              <span class="store-card-ver muted">{formatBytes(props.plugin.size_bytes)}</span>
            </Show>
          </div>
        </div>
      </div>

      <div class="store-badges">
        <span class={['store-badge', depth().cls]}>{depth().text}</span>
        <Show when={lifecycleLabel(props.plugin.lifecycle)}>
          <span class="store-badge lifecycle">{lifecycleLabel(props.plugin.lifecycle)}</span>
        </Show>
        <Switch>
          <Match when={state() === 'latest'}>
            <span class="store-badge installed">
              <CheckIcon />
              <span>已安装</span>
            </span>
            <span class="store-badge muted">已是最新</span>
          </Match>
          <Match when={state() === 'upgradable'}>
            <span class="store-badge installed">已安装</span>
            <span class="store-badge upgrade">
              可升级 v{installed()?.version ?? '?'} → v{props.plugin.version}
            </span>
            <Show when={isMajorJump(installed()?.version ?? '', props.plugin.version)}>
              <span class="store-badge upgrade" title="这次升级跨越大版本，功能与配置项可能有变化">
                跨大版本
              </span>
            </Show>
          </Match>
          <Match when={state() === 'unindexed'}>
            <span class="store-badge installed">已安装</span>
            <span class="store-badge muted">索引未收录</span>
          </Match>
        </Switch>
      </div>

      <p class="store-desc">
        {props.plugin.installedOnly
          ? '该插件已安装，但当前商店索引未收录它。'
          : describePlugin(props.plugin)}
      </p>

      <Show when={state() === 'upgradable'}>
        <label class="store-pick">
          <input
            class="store-pick-cb"
            type="checkbox"
            checked={props.c.state.selected[props.plugin.id] === true}
            aria-label={`选择升级 ${props.plugin.name || props.plugin.id} 到 v${props.plugin.version}`}
            onChange={() => props.c.toggleSelected(props.plugin.id)}
          />
          <span class="store-pick-text">勾选后可批量升级</span>
        </label>

        <details class="store-notes" open={props.c.state.notes[props.plugin.id] === true}>
          <summary class="store-notes-summary" onClick={() => props.c.toggleNote(props.plugin.id)}>
            更新说明（v{props.plugin.version}）
          </summary>
          <div class="store-notes-body">
            <p class="store-notes-empty">
              该插件未提供更新说明（商店索引只记录了版本号）。升级后可在「插件管理」里查看实际变化。
            </p>
          </div>
        </details>
      </Show>

      <div
        class={['store-card-status', { [`is-${status()?.kind}`]: !!status() }]}
        role="status"
      >
        <Show when={status()}>
          {(st) => (
            <>
              <Show when={st().kind === 'ok'}>
                <CheckIcon />
              </Show>
              <span class="store-status-text">{st().text}</span>
              <Show when={st().hint}>
                <span class="store-status-hint">{st().hint}</span>
              </Show>
              <Show when={st().action}>
                {(action) => (
                  <Show
                    when={action().type === 'link'}
                    fallback={
                      <button
                        type="button"
                        class="btn btn-ghost store-status-action"
                        onClick={() => void props.c.enable(action().pluginId ?? '')}
                      >
                        {action().label}
                      </button>
                    }
                  >
                    <a class="store-status-link" href={action().href}>
                      {action().label}
                    </a>
                  </Show>
                )}
              </Show>
            </>
          )}
        </Show>
      </div>

      <div class="store-ops">
        <Show
          when={installed()}
          fallback={
            <>
              <button
                type="button"
                class="btn btn-ghost store-btn-offline"
                disabled={locked()}
                onClick={() => props.c.setDialog({ kind: 'offline', plugin: props.plugin })}
              >
                离线安装
              </button>
              <button
                type="button"
                class="btn btn-primary store-btn-install"
                disabled={blocked()}
                onClick={() => void props.c.install(props.plugin)}
              >
                安装
              </button>
            </>
          }
        >
          <a
            class="btn btn-ghost store-btn-setting"
            href="#/store/plugins"
            title="前往插件管理：启用、停用与配置插件"
          >
            设置
          </a>
          <button
            type="button"
            class="btn kore-btn-danger store-btn-uninstall"
            disabled={blocked() || !props.c.state.uninstallSupported}
            title={
              props.c.state.uninstallSupported
                ? '卸载插件：停止进程并删除程序文件，业务数据保留（需二次确认）'
                : '当前内核版本不支持卸载插件'
            }
            onClick={() => props.c.setDialog({ kind: 'uninstall', plugin: props.plugin })}
          >
            卸载
          </button>
          <Switch>
            <Match when={state() === 'upgradable'}>
              <button
                type="button"
                class="btn btn-primary store-btn-upgrade"
                disabled={blocked()}
                onClick={() => {
                  const ins = installed()
                  if (ins) props.c.setDialog({ kind: 'upgrade', plugin: props.plugin, installed: ins })
                }}
              >
                升级到 v{props.plugin.version}
              </button>
            </Match>
            <Match when={state() === 'latest'}>
              <button
                type="button"
                class="btn btn-ghost store-btn-reinstall"
                disabled={blocked()}
                onClick={() => props.c.setDialog({ kind: 'reinstall', plugin: props.plugin })}
              >
                重装
              </button>
            </Match>
            <Match when={state() === 'unindexed'}>
              <button
                type="button"
                class="btn btn-ghost store-btn-reinstall"
                disabled
                title="索引未收录该版本，无法重装；可停用插件"
              >
                重装
              </button>
            </Match>
          </Switch>
          <Show
            when={active()}
            fallback={
              <button
                type="button"
                class="btn btn-primary store-btn-enable"
                disabled={blocked()}
                onClick={() => void props.c.enable(props.plugin.id)}
              >
                启用
              </button>
            }
          >
            <button
              type="button"
              class="btn store-btn-muted"
              disabled={blocked()}
              onClick={() => void props.c.disable(props.plugin.id)}
            >
              停用
            </button>
          </Show>
        </Show>
      </div>
    </article>
  )
}
