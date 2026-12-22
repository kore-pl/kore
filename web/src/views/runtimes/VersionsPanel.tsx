// 版本列表面板：已装版本、来源、默认 / 钉住标记、展开详情与「设为默认」。
// 契约：versions → { versions[], default_version, pinned_version?, hint? }；
//       info { version } → 各运行时自己的详情字段；use { version }（空串 = 取消钉住）。
import { For, Show } from 'solid-js'
import { Loading, StatusDot } from '../../components'
import { tt } from './copy'
import type { RuntimeTab } from './data'
import { CommandList, InlineError, Kv, Panel } from './shared'
import type { VersionsController } from './useVersions'
import type { RuntimeInfo, RuntimeVersion } from './types'

/** 版本来源的人话说明（旧版 SRC 映射）。 */
function sourceHint(source: string): string {
  if (source === 'path') return 'PATH'
  if (source === 'known_path') return tt('src.known', '常用路径')
  return source
}

/** 详情键值对：按运行时字段组装（字段来自各插件 InfoResult，不臆造）。 */
function detailPairs(tab: RuntimeTab, info: RuntimeInfo): [string, string][] {
  if (tab.id === 'node') {
    const globalPackages =
      info.global_packages == null
        ? '—'
        : `${info.global_packages.toLocaleString('zh-CN')}${tt('unit.count', ' 个')}`
    return [
      [tt('detail.npmVersion', 'npm 版本'), info.npm_version || '—'],
      [tt('detail.v8', 'V8 引擎'), info.v8 || '—'],
      [tt('detail.openssl', 'OpenSSL'), info.openssl || '—'],
      [tt('detail.globalPkgs', '全局包'), globalPackages],
    ]
  }
  if (tab.id === 'php') {
    const extensions = info.extensions || []
    const ini = info.ini_settings
    const extText = extensions.length
      ? `${extensions.length}${tt('unit.countColon', ' 个：')}${extensions.slice(0, 6).join(' / ')}${extensions.length > 6 ? ' …' : ''}`
      : '—'
    return [
      [tt('detail.iniPath', '配置文件'), info.ini_path || tt('detail.iniNone', '未加载 php.ini')],
      [tt('detail.extensions', '扩展'), extText],
      ['memory_limit', ini?.memory_limit || '—'],
      ['upload_max_filesize', ini?.upload_max_filesize || '—'],
      ['post_max_size', ini?.post_max_size || '—'],
      [
        'max_execution_time',
        ini?.max_execution_time === '0'
          ? tt('detail.noLimit', '0（不限制）')
          : ini?.max_execution_time || '—',
      ],
    ]
  }
  const installed =
    info.installed_packages == null
      ? '—'
      : `${info.installed_packages.toLocaleString('zh-CN')}${tt('unit.count', ' 个')}`
  return [
    [tt('detail.pipVersion', 'pip 版本'), info.pip_version || '—'],
    [tt('detail.sitePackages', 'site-packages'), info.site_packages || '—'],
    [tt('detail.installedPkgs', '已安装包'), installed],
    [tt('detail.venvOK', 'venv 可用'), info.venv_available ? tt('yes', '是') : tt('no', '否')],
  ]
}

function VersionDetail(props: { tab: RuntimeTab; c: VersionsController; version: string }) {
  return (
    <div class="rt-detail">
      <Show when={props.c.state.infoErrors[props.version]}>
        {(error) => <InlineError error={error()} />}
      </Show>
      <Show
        when={props.c.state.info[props.version]}
        fallback={
          <p class="rt-note">
            {props.c.state.infoLoading === props.version
              ? `${tt('status.reading', '正在读取 ')}${props.version}${tt('status.readingSuffix', ' 的详情…')}`
              : tt('detail.expandHint', '展开后读取详情…')}
          </p>
        }
      >
        {(info) => <Kv pairs={detailPairs(props.tab, info())} />}
      </Show>
    </div>
  )
}

function VersionsTable(props: { tab: RuntimeTab; c: VersionsController; versions: RuntimeVersion[] }) {
  const label = (key: string, fallback: string) => tt(key, fallback)
  return (
    <div class="rt-scroll">
      <table class="rt-table rt-versions-table">
        <thead>
          <tr>
            <th scope="col">{label('col.version', '版本')}</th>
            <th scope="col">{label('col.path', '路径')}</th>
            <th scope="col">{label('col.source', '来源')}</th>
            <th scope="col">{label('col.default', '默认')}</th>
            <th scope="col">{label('col.actions', '操作')}</th>
          </tr>
        </thead>
        <tbody>
          <For each={props.versions}>
            {(version) => (
              <>
                <tr
                  class={['rt-row', { 'is-open': props.c.state.selected === version.version }]}
                  onClick={() => props.c.toggle(version.version)}
                >
                  <td data-label={label('col.version', '版本')}>
                    {/* Solid 2.0 的 JSX 类型把 aria-expanded 定为字符串枚举，布尔值需显式转成 'true' / 'false' */}
                    <button
                      type="button"
                      class="rt-version-btn"
                      aria-expanded={props.c.state.selected === version.version ? 'true' : 'false'}
                      onClick={(event) => {
                        event.stopPropagation()
                        props.c.toggle(version.version)
                      }}
                    >
                      <span class="rt-caret" aria-hidden="true">
                        {props.c.state.selected === version.version ? '▾' : '▸'}
                      </span>
                      {version.version || '—'}
                    </button>
                  </td>
                  <td data-label={label('col.path', '路径')} class="rt-path">
                    {version.path || '—'}
                  </td>
                  <td data-label={label('col.source', '来源')} title={sourceHint(version.source)}>
                    {version.source || '—'}
                  </td>
                  <td data-label={label('col.default', '默认')}>
                    <Show
                      when={version.is_default}
                      fallback={
                        <Show
                          when={props.c.state.pinnedVersion === version.version}
                          fallback={<span class="rt-muted">—</span>}
                        >
                          <StatusDot tone="info" label={label('pin.badge', '已设为默认')} />
                        </Show>
                      }
                    >
                      <StatusDot tone="ok" label={label('col.default', '默认')} />
                    </Show>
                  </td>
                  <td data-label={label('col.actions', '操作')}>
                    <button
                      type="button"
                      class="btn rt-row-btn"
                      disabled={!!props.c.state.pinBusy}
                      onClick={(event) => {
                        event.stopPropagation()
                        void props.c.pin(version.version)
                      }}
                    >
                      {props.c.state.pinBusy === version.version
                        ? label('pin.saving', '保存中…')
                        : props.c.state.pinnedVersion === version.version
                          ? label('pin.reset', '取消默认')
                          : label('pin.set', '设为默认')}
                    </button>
                  </td>
                </tr>
                <Show when={props.c.state.selected === version.version}>
                  <tr class="rt-detail-row">
                    <td colspan={5}>
                      <VersionDetail tab={props.tab} c={props.c} version={version.version} />
                    </td>
                  </tr>
                </Show>
              </>
            )}
          </For>
        </tbody>
      </table>
    </div>
  )
}

/** 版本列表面板（加载 / 错误 / 空 / 表格四态）。 */
export default function VersionsPanel(props: { tab: RuntimeTab; c: VersionsController }) {
  return (
    <Panel
      title={tt('panel.versions', '版本列表')}
      meta={
        <Show when={props.c.state.versions?.length}>
          <span>{tt('panel.versionsMeta', '点击版本行展开该版本的详情')}</span>
        </Show>
      }
    >
      <InlineError
        error={props.c.state.error}
        title={tt('err.versionFail', '版本探测失败')}
        hint={tt(
          'err.versionHint',
          '确认运行时插件已在「软件商店 → 插件管理」启用，且插件状态目录可读；改好后点「重新探测」。',
        )}
        onRetry={() => void props.c.load(true)}
      />
      <Show when={!props.c.state.error}>
        <Show
          when={props.c.state.versions}
          fallback={
            <Loading
              inline
              label={`${tt('status.detecting', '正在探测 ')}${props.tab.noun}`}
            />
          }
        >
          {(versions) => (
            <Show
              when={versions().length > 0}
              fallback={
                <div class="rt-empty">
                  <h3 class="rt-empty-title">
                    {tt('status.notDetected', '未检测到 ')}
                    {props.tab.noun}
                  </h3>
                  <p class="rt-empty-text">
                    {props.c.state.hint ||
                      tt('empty.hint', '安装后点「重新探测」即可看到版本。')}
                  </p>
                  <CommandList tab={props.tab} />
                  <div class="rt-empty-actions">
                    <button type="button" class="btn btn-primary" onClick={() => void props.c.load(true)}>
                      {tt('btn.redetect', '重新探测')}
                    </button>
                  </div>
                </div>
              }
            >
              <VersionsTable tab={props.tab} c={props.c} versions={versions()} />
            </Show>
          )}
        </Show>
      </Show>
    </Panel>
  )
}
