// 此 key 对应旧模块 web/service.js（systemd 服务列表 / 详情 / 日志 / 配置 / 受控启停）。
// 迁移到 SolidJS：只经 ../../api/client 调 service.*；写动作先确认，关键服务要求输入单元名。
import { For, Show, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { enabledLabel, fmtInt, fmtMem, stateLabel, stateTone, tt } from './api'
import type { ServiceFilter } from './api'
import DetailDrawer from './DetailDrawer'
import WriteConfirm from './WriteConfirm'
import { PAGE_SIZE, createServiceController } from './useService'
import './service.css'

const FILTERS: { value: ServiceFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'running', label: '运行中' },
  { value: 'stopped', label: '已停止' },
  { value: 'failed', label: '失败' },
]

/** 服务管理视图（默认导出，registry.tsx 懒加载）。 */
export default function ServiceView() {
  const c = createServiceController()

  onSettled(() => {
    void c.init()
    // 卸载清理：作废在途响应（本视图不建定时器 / 不轮询）。
    return () => c.dispose()
  })

  const banner = () => {
    const env = c.env()
    if (!env) return <div class="svc-banner">{tt('banner.detecting', '正在检测宿主 systemd 环境…')}</div>
    if (!env.available) {
      return (
        <div class="svc-banner is-bad">
          <b>{tt('banner.unavailable', '本机无法使用服务管理：')}</b>
          <span>{c.envError() || tt('banner.noSystemd', '未检测到 systemd')}</span>
          <Show when={env.hint}>
            <span>{` ${env.hint}`}</span>
          </Show>
        </div>
      )
    }
    if (!env.can_control) {
      return (
        <div class="svc-banner">
          <b>{tt('banner.readonly', '当前为只读视图：')}</b>
          <span>
            {tt(
              'banner.readonlyWhy',
              '服务启停与开机自启需要宿主 root 权限；受控提权通道未开放 systemctl 写动词时本页只读。',
            )}
          </span>
          <Show when={env.control_hint}>
            <span>{` ${env.control_hint}`}</span>
          </Show>
        </div>
      )
    }
    return (
      <div class="svc-banner is-ok">
        <b>{tt('banner.controllable', '可执行启停：')}</b>
        <span>
          {tt(
            'banner.controllableWhy',
            '宿主 root 通道已开放；危险操作仍需二次确认，关键服务需输入服务名。',
          )}
        </span>
      </div>
    )
  }

  return (
    <section class="svc-page">
      <header class="view-head">
        <h2 class="view-title">{tt('title', '服务管理')}</h2>
        <p class="view-sub">
          {tt(
            'subtitle',
            '查看 systemd 服务的状态、日志与配置；在提权通道可用时执行启动、停止、重启与开机自启。',
          )}
        </p>
      </header>

      <Show when={c.availability() === 'missing' || c.availability() === 'disabled'}>
        <EmptyState
          title={
            c.availability() === 'disabled'
              ? tt('plugin.disabledTitle', '服务管理插件已安装但未启用')
              : tt('plugin.missingTitle', '服务管理插件尚未安装')
          }
          description={
            c.availability() === 'disabled'
              ? tt('plugin.disabledHint', '到「软件商店 → 插件管理」启用服务管理插件后刷新本页。')
              : tt(
                  'plugin.missingHint',
                  '服务列表、日志、配置与启停都由服务管理插件提供；到软件商店安装并启用后回到本页。',
                )
          }
          actionText={
            c.availability() === 'disabled' ? tt('plugin.manage', '去插件管理') : tt('plugin.store', '去商店安装')
          }
          href={c.availability() === 'disabled' ? '#/store/plugins' : '#/store'}
        />
      </Show>

      <Show when={c.availability() === 'unknown'}>
        <Show
          when={c.initError()}
          fallback={<Loading label={tt('loading', '正在连接服务管理插件')} minHeight="160px" />}
        >
          <ErrorState
            title={tt('init.failedTitle', '服务管理插件状态读取失败')}
            message={c.initError()}
            hint={tt('init.failedHint', '确认 kored 正在运行且服务管理插件已安装，然后重试。')}
            onRetry={() => void c.init()}
          />
        </Show>
      </Show>

      <Show when={c.availability() === 'ready'}>
        {banner()}

        <div class="svc-toolbar">
          <div class="svc-filters" role="group" aria-label={tt('toolbar.filterAria', '状态筛选')}>
            <For each={FILTERS}>
              {(item) => (
                <button
                  type="button"
                  class="svc-chip"
                  data-filter={item.value}
                  aria-pressed={c.filter() === item.value ? 'true' : 'false'}
                  onClick={() => c.changeFilter(item.value)}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>
          <input
            class="svc-search"
            type="search"
            placeholder={tt('toolbar.search', '搜索服务名或说明…')}
            aria-label={tt('toolbar.searchAria', '搜索服务')}
            value={c.query()}
            onInput={(event) => c.changeQuery(event.currentTarget.value)}
          />
          <button
            type="button"
            class="svc-btn"
            onClick={() => {
              void c.loadEnv().then(() => c.loadList(true))
            }}
          >
            {tt('toolbar.refresh', '刷新')}
          </button>
        </div>

        <Show when={c.notice()}>
          {(notice) => (
            <div class={['svc-notice', notice().tone === 'ok' ? 'is-ok' : 'is-warn']} role="status">
              <span>{notice().text}</span>
              <button type="button" class="svc-btn svc-notice-close" onClick={() => c.dismissNotice()}>
                {tt('toolbar.close', '关闭')}
              </button>
            </div>
          )}
        </Show>

        <p class="svc-count">
          {tt('toolbar.count', '共 {total} 个服务{visible}', {
            total: fmtInt(c.total()),
            visible:
              c.visibleItems().length !== c.total()
                ? tt('toolbar.visible', '，当前显示 {n} 个', { n: fmtInt(c.visibleItems().length) })
                : '',
          })}
        </p>

        <Show
          when={!c.listError()}
          fallback={
            <ErrorState
              compact
              title={tt('list.errorTitle', '服务列表读取失败')}
              message={c.listError()?.message}
              hint={c.listError()?.hint}
              code={c.listError()?.code}
              onRetry={() => void c.loadList(true)}
            />
          }
        >
          <Show
            when={c.items().length > 0}
            fallback={
              <Show
                when={!c.loading()}
                fallback={<Loading inline label={tt('list.loading', '正在读取服务列表')} />}
              >
                <EmptyState
                  compact
                  title={
                    c.query().trim()
                      ? tt('list.noMatchTitle', '没有匹配的服务')
                      : c.filter() === 'all'
                        ? tt('list.emptyTitle', '还没有可管理的服务')
                        : tt('list.emptyFilterTitle', '当前筛选下没有服务')
                  }
                  description={
                    c.query().trim()
                      ? tt('list.noMatchText', '换个服务名或说明的关键词，或清空搜索。')
                      : c.filter() === 'all'
                        ? tt('list.emptyText', '装一个服务（例如 nginx）后回到本页刷新即可看到。')
                        : tt('list.emptyFilterText', '切回「全部」看看其它服务。')
                  }
                  actionText={
                    c.query().trim()
                      ? tt('list.clearSearch', '清空搜索')
                      : c.filter() !== 'all'
                        ? tt('list.toAll', '查看全部服务')
                        : tt('list.retry', '刷新')
                  }
                  onAction={() => {
                    if (c.query().trim()) c.changeQuery('')
                    else if (c.filter() !== 'all') c.changeFilter('all')
                    else void c.loadList(true)
                  }}
                />
              </Show>
            }
          >
            <div class="svc-table-wrap">
              <table class="svc-table">
                <thead>
                  <tr>
                    <th>{'服务'}</th>
                    <th>{'状态'}</th>
                    <th>{'开机自启'}</th>
                    <th>{'PID'}</th>
                    <th>{'内存'}</th>
                    <th>{'操作'}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={c.shownItems()}>
                    {(item) => (
                      <tr>
                        <td data-label="服务">
                          <span class="svc-name">{item.name}</span>
                          <Show when={item.description}>
                            <span class="svc-desc">{item.description}</span>
                          </Show>
                        </td>
                        <td data-label="状态">
                          <span class={['svc-dot', stateTone(item.active_state)]} aria-hidden="true" />
                          <span>{stateLabel(item.active_state, item.sub_state)}</span>
                        </td>
                        <td data-label="开机自启">{enabledLabel(item.enabled)}</td>
                        <td data-label="PID">{item.main_pid > 0 ? String(item.main_pid) : '—'}</td>
                        <td data-label="内存">{fmtMem(item.memory_bytes)}</td>
                        <td data-label="操作">
                          <div class="svc-actions">
                            <button type="button" class="svc-btn" onClick={() => c.openDetail(item.name)}>
                              {tt('row.detail', '详情')}
                            </button>
                            <button
                              type="button"
                              class="svc-btn"
                              disabled={c.writeBlocked()}
                              title={
                                c.writeBlocked()
                                  ? `${tt('row.start', '启动')}需要宿主 root 权限：${c.writeBlockedReason()}`
                                  : undefined
                              }
                              onClick={() => void c.requestWrite('start', item.name)}
                            >
                              {tt('row.start', '启动')}
                            </button>
                            <button
                              type="button"
                              class="svc-btn"
                              disabled={c.writeBlocked()}
                              title={
                                c.writeBlocked()
                                  ? `${tt('row.restart', '重启')}需要宿主 root 权限：${c.writeBlockedReason()}`
                                  : undefined
                              }
                              onClick={() => void c.requestWrite('restart', item.name)}
                            >
                              {tt('row.restart', '重启')}
                            </button>
                            <button
                              type="button"
                              class="svc-btn"
                              disabled={c.writeBlocked()}
                              title={
                                c.writeBlocked()
                                  ? `${tt('row.stop', '停止')}需要宿主 root 权限：${c.writeBlockedReason()}`
                                  : undefined
                              }
                              onClick={() => void c.requestWrite('stop', item.name)}
                            >
                              {tt('row.stop', '停止')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <Show when={c.shownItems().length < c.visibleItems().length}>
              <div class="svc-more">
                <button type="button" class="svc-btn" onClick={() => c.loadMore()}>
                  {tt('list.more', '加载更多（还有 {n} 个）', {
                    n: c.visibleItems().length - c.shownItems().length,
                  })}
                </button>
              </div>
            </Show>
            <p class="svc-desc svc-page-meta">
              {tt('list.pageSize', '每批显示 {n} 行，点「加载更多」继续。', { n: PAGE_SIZE })}
            </p>
          </Show>
        </Show>

        <section class="svc-fold">
          <button
            type="button"
            class="svc-fold-toggle"
            aria-expanded={c.startupOpen() ? 'true' : 'false'}
            onClick={() => void c.toggleStartup()}
          >
            <span>{tt('startup.title', '开机启动项总览')}</span>
            <span class="svc-fold-arrow" aria-hidden="true">
              {c.startupOpen() ? '▾' : '▸'}
            </span>
          </button>
          <Show when={c.startupOpen()}>
            <div class="svc-fold-body">
              <Show when={c.startupError()}>
                {(error) => (
                  <div class="svc-err" role="alert">
                    {error().message}
                  </div>
                )}
              </Show>
              <Show when={!c.startupError()}>
                <Show
                  when={c.startup()}
                  fallback={<p class="svc-desc">{tt('startup.loading', '正在读取开机启动项…')}</p>}
                >
                  {(startup) => (
                    <>
                      <p class="svc-desc">
                        {tt('startup.summary', '共 {total} 个自启服务{failed}。', {
                          total: fmtInt(startup().total),
                          failed: startup().failed
                            ? tt('startup.failedPart', '，其中 {n} 个当前失败', {
                                n: fmtInt(startup().failed),
                              })
                            : '',
                        })}
                      </p>
                      <Show
                        when={startup().items.length > 0}
                        fallback={
                          <p class="svc-desc">{tt('startup.empty', '没有设置为开机自启的服务。')}</p>
                        }
                      >
                        <div class="svc-table-wrap">
                          <table class="svc-table">
                            <thead>
                              <tr>
                                <th>{'服务'}</th>
                                <th>{'自启'}</th>
                                <th>{'当前状态'}</th>
                                <th>{'说明'}</th>
                              </tr>
                            </thead>
                            <tbody>
                              <For each={startup().items}>
                                {(entry) => (
                                  <tr>
                                    <td data-label="服务">
                                      <span class="svc-name">{entry.name}</span>
                                    </td>
                                    <td data-label="自启">{enabledLabel(entry.enabled)}</td>
                                    <td data-label="当前状态">
                                      <span
                                        class={['svc-dot', entry.failed ? 'bad' : stateTone(entry.active_state)]}
                                        aria-hidden="true"
                                      />
                                      <span>
                                        {entry.failed
                                          ? tt('startup.failed', '失败（自启但起不来）')
                                          : stateLabel(entry.active_state)}
                                      </span>
                                    </td>
                                    <td data-label="说明" class="svc-desc">
                                      {entry.description || '—'}
                                    </td>
                                  </tr>
                                )}
                              </For>
                            </tbody>
                          </table>
                        </div>
                      </Show>
                    </>
                  )}
                </Show>
              </Show>
            </div>
          </Show>
        </section>

        <section class="svc-fold">
          <button
            type="button"
            class="svc-fold-toggle"
            aria-expanded={c.protectedOpen() ? 'true' : 'false'}
            onClick={() => void c.toggleProtected()}
          >
            <span>{tt('protected.title', '关键服务保护名单')}</span>
            <span class="svc-fold-arrow" aria-hidden="true">
              {c.protectedOpen() ? '▾' : '▸'}
            </span>
          </button>
          <Show when={c.protectedOpen()}>
            <div class="svc-fold-body">
              <Show when={c.protectedError()}>
                {(error) => (
                  <div class="svc-err" role="alert">
                    {error().message}
                  </div>
                )}
              </Show>
              <Show when={!c.protectedError()}>
                <Show
                  when={c.protectedList()}
                  fallback={<p class="svc-desc">{tt('protected.loading', '正在读取保护名单…')}</p>}
                >
                  {(units) => (
                    <>
                      <p class="svc-desc">
                        {tt(
                          'protected.note',
                          '以下服务被列为关键服务：停止 / 关闭自启需要输入服务名二次确认。',
                        )}
                      </p>
                      <Show
                        when={units().length > 0}
                        fallback={<p class="svc-desc">{tt('protected.empty', '当前没有受保护的单元。')}</p>}
                      >
                        <ul class="svc-log">
                          <For each={units()}>
                            {(entry) => (
                              <li>
                                <span class="svc-name">{entry.unit}</span>
                                <span>{`　${entry.reason}`}</span>
                              </li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    </>
                  )}
                </Show>
              </Show>
            </div>
          </Show>
        </section>
      </Show>

      <DetailDrawer c={c} />
      <WriteConfirm c={c} />
    </section>
  )
}
