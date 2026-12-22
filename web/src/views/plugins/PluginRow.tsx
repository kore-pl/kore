// 插件表中的一行：主行（插件 / 版本 / 最新版本 / 深度 / 运行方式 / 状态 / 操作）
// + 展开的详情行（设置 / 升级 / 卸载 / ping 与口径说明）。
// 复用 styles/main.css 的 .plugin-table 结构与手机端 data-label 卡片化规则。
import { Match, Show, Switch } from 'solid-js'
import { StatusDot } from '../../components'
import type { PluginStatus, PluginsController } from './types'
import {
  crashCount,
  depthLabel,
  isMajorJump,
  lifecycleLabel,
  pluginStateInfo,
  upgradeState,
} from './data'

/** 列数：插件 / 版本 / 最新版本 / 深度 / 运行方式 / 状态 / 操作。 */
export const PLUGIN_COLUMNS = 7

/** 「最新版本」列：可升级（黄，可跨大版本）→ 最新（灰）→ 索引未收录（淡灰）。 */
function LatestCell(props: { plugin: PluginStatus }) {
  const state = () => upgradeState(props.plugin)
  const latest = () => String(props.plugin.latest_version || '')
  return (
    <Switch
      fallback={
        <span
          class="ver-muted"
          title={latest() ? `索引版本 v${latest()} 不高于已装版本` : '商店索引未收录该插件'}
        >
          索引未收录
        </span>
      }
    >
      <Match when={state() === 'upgradable'}>
        <div class="ver-cell">
          <span
            class="ver-upgradable"
            title={`可升级：当前 v${props.plugin.version}，索引 v${latest()}`}
          >
            v{props.plugin.version} → v{latest()}
          </span>
          <Show when={isMajorJump(props.plugin.version, latest())}>
            <span
              class="plugins-major"
              title="这次升级跨越大版本（如 0.x → 1.x），功能与配置项可能有变化"
            >
              跨大版本
            </span>
          </Show>
        </div>
      </Match>
      <Match when={state() === 'latest'}>
        <span class="ver-latest">v{latest()}</span>
      </Match>
    </Switch>
  )
}

export default function PluginRow(props: { c: PluginsController; plugin: PluginStatus }) {
  const id = () => props.plugin.id
  const name = () => props.plugin.name || props.plugin.id
  const info = () => pluginStateInfo(props.plugin)
  const upgrade = () => upgradeState(props.plugin)
  const busy = () => props.c.state.busy[id()] ?? ''
  const enabled = () => props.plugin.enabled === true
  const detailOpen = () => props.c.state.detail[id()] === true
  const picked = () => props.c.state.picked[id()] === true
  const ping = () => props.c.state.ping[id()]
  const crashes = () => crashCount(props.plugin)

  /** ping 不可用的原因（空串 = 可点）。 */
  const pingBlockedReason = (): string => {
    if (!enabled()) return '插件已停用，先点「启用」'
    if (props.plugin.state !== 'ready') {
      return String(props.plugin.lifecycle || '') === 'lazy'
        ? '插件当前空闲（按需启动，未驻留进程）'
        : '插件当前未就绪，稍后再试'
    }
    if (ping()?.supported === false) return '该插件不支持 ping 方法'
    return ''
  }

  /** 详情区的一行结果：ping 结果优先，其次状态说明。 */
  const note = (): { text: string; tone: 'ok' | 'fail' | '' } | null => {
    const p = ping()
    if (p?.error) return { text: `ping 失败：${p.error}`, tone: 'fail' }
    if (p?.result) return { text: `ping → ${p.result}`, tone: 'ok' }
    if (p && !p.supported) return { text: '该插件不支持 ping 方法', tone: '' }
    if (!enabled()) return { text: '已停用（可点「启用」）', tone: '' }
    if (props.plugin.state !== 'ready') {
      return {
        text:
          String(props.plugin.lifecycle || '') === 'lazy'
            ? '空闲（按需启动）'
            : `当前状态：${info().label}`,
        tone: '',
      }
    }
    return null
  }

  const lifecycleBusyText = () => {
    if (busy() === 'enable') return '启用中…'
    if (busy() === 'disable') return '停用中…'
    return enabled() ? '停用' : '启用'
  }

  return (
    <>
      <tr class="plugin-row" data-plugin-id={id()}>
        <td data-label="插件">
          <div class="plugin-id">
            <div class="plugins-id-line">
              <label class="plugins-pick">
                <input
                  type="checkbox"
                  class="plugin-pick-cb"
                  checked={picked()}
                  aria-label={`选择插件 ${name()}（勾选后可批量操作）`}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => props.c.togglePick(id(), event.currentTarget.checked)}
                />
              </label>
              <span class="plugin-id-name">{id()}</span>
            </div>
            <Show when={props.plugin.name && props.plugin.name !== id()}>
              <span class="plugin-id-alias">{props.plugin.name}</span>
            </Show>
          </div>
        </td>
        <td data-label="版本" class="plugin-ver">
          v{props.plugin.version || '?'}
        </td>
        <td data-label="最新版本">
          <LatestCell plugin={props.plugin} />
        </td>
        <td data-label="深度">{depthLabel(props.plugin.depth_level)}</td>
        <td data-label="运行方式">{lifecycleLabel(props.plugin.lifecycle)}</td>
        <td data-label="状态">
          <div class="plugin-state-cell">
            <StatusDot tone={info().tone} label={info().label} detail={info().detail} />
            <Show when={crashes()}>
              <span
                class="tag tag-muted plugins-crash-tag"
                title={`本次内核会话内累计崩溃 ${crashes()} 次：仅进程异常退出计入，主动停用/启动失败不计`}
              >
                崩溃 {crashes()} 次
              </span>
            </Show>
          </div>
        </td>
        <td data-label="操作" class="cell-ops">
          <button
            type="button"
            class="btn"
            data-action={enabled() ? 'disable' : 'enable'}
            title={enabled() ? '停用插件（可随时再启用）' : '启用插件'}
            disabled={busy() !== '' || props.c.state.upgrade.running}
            onClick={() => void props.c.setEnabled(props.plugin, !enabled())}
          >
            {lifecycleBusyText()}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            data-action="detail"
            aria-expanded={detailOpen() ? 'true' : 'false'}
            aria-controls={`plugins-detail-${id()}`}
            title="展开设置 / 升级 / 卸载 / 调用 ping（危险操作需二次确认）"
            onClick={() => props.c.toggleDetail(id())}
          >
            详情
          </button>
        </td>
      </tr>

      <Show when={detailOpen()}>
        <tr class="plugin-detail-row" id={`plugins-detail-row-${id()}`}>
          <td colspan={PLUGIN_COLUMNS}>
            <div class="plugins-detail" id={`plugins-detail-${id()}`}>
              <div class="plugins-detail-ops">
                <button
                  type="button"
                  class="btn"
                  title={`打开「${name()}」的设置，保存后立即生效`}
                  disabled={busy() !== ''}
                  onClick={() => props.c.openConfig(props.plugin)}
                >
                  设置
                </button>
                <Show when={upgrade() === 'upgradable'}>
                  <button
                    type="button"
                    class="btn btn-primary"
                    title={`升级到 v${props.plugin.latest_version}（会重启该插件，配置与启用状态保留）`}
                    disabled={busy() !== '' || props.c.state.upgrade.running}
                    onClick={() => props.c.askUpgrade(props.plugin)}
                  >
                    升级
                  </button>
                </Show>
                <button
                  type="button"
                  class="btn plugins-danger"
                  title={
                    props.c.state.uninstallSupported === false
                      ? '当前内核版本不支持卸载插件'
                      : '卸载插件：停止进程并删除程序文件，业务数据保留（需二次确认，不可撤销）'
                  }
                  disabled={busy() !== '' || props.c.state.uninstallSupported === false}
                  onClick={() => props.c.askUninstall(props.plugin)}
                >
                  卸载
                </button>
                <button
                  type="button"
                  class="btn"
                  title={pingBlockedReason() || '调用该插件的 ping 方法，确认进程能响应请求'}
                  disabled={busy() !== '' || pingBlockedReason() !== ''}
                  onClick={() => void props.c.ping(props.plugin)}
                >
                  {busy() === 'ping' ? '调用中…' : '调用 ping'}
                </button>
              </div>

              <Show when={note()}>
                {(line) => (
                  <p
                    class={[
                      'row-note',
                      {
                        'row-note-ok': line().tone === 'ok',
                        'row-note-fail': line().tone === 'fail',
                      },
                    ]}
                  >
                    {line().text}
                  </p>
                )}
              </Show>

              <Show when={busy() === 'upgrade'}>
                <p class="row-note" role="status">
                  正在升级，会重启该插件，稍候…
                </p>
              </Show>
              <Show when={busy() === 'uninstall'}>
                <p class="row-note" role="status">
                  正在卸载…
                </p>
              </Show>

              <Show when={crashes()}>
                <p class="row-note plugins-crash-note">
                  崩溃 {crashes()} 次（本次内核会话内累计，仅进程异常退出计入；主动停用与启动失败不计，内核重启后从
                  0 开始）
                </p>
              </Show>
            </div>
          </td>
        </tr>
      </Show>
    </>
  )
}
