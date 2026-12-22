// 服务详情抽屉：状态 / 日志 / 配置三个页签，日志与配置首次打开才请求。
// 写动作按钮在通道未开放时禁用并给出原因；关键服务显示保护说明。
import { For, Show } from 'solid-js'
import { Drawer, ErrorState, Loading, Tabs } from '../../components'
import { SINCE_OPTIONS, enabledLabel, fmtMem, fmtUptime, stateLabel, tt } from './api'
import type { WriteVerb } from './api'
import type { ServiceController } from './useService'
import { VERB_LABEL } from './useService'

const STATUS_ACTIONS: { verb: WriteVerb; label: string }[] = [
  { verb: 'start', label: '启动' },
  { verb: 'restart', label: '重启' },
  { verb: 'stop', label: '停止' },
  { verb: 'reload', label: '重载' },
]

const TABS = [
  { id: 'status', label: '状态' },
  { id: 'logs', label: '日志' },
  { id: 'config', label: '配置' },
]

export default function DetailDrawer(props: { c: ServiceController }) {
  const c = props.c
  return (
    <Drawer
      open={c.detailOpen()}
      title={c.detailUnit() || tt('detail.title', '服务详情')}
      size="lg"
      onClose={() => c.closeDetail()}
    >
      <Show when={c.detailError()}>
        {(error) => (
          <ErrorState
            compact
            title={tt('detail.errorTitle', '服务详情读取失败')}
            message={error().message}
            hint={error().hint}
            code={error().code}
            onRetry={() => void c.loadDetail()}
          />
        )}
      </Show>

      <Show
        when={c.detail()}
        fallback={
          <Show when={!c.detailError()}>
            <Loading inline label={tt('detail.loading', '正在读取服务详情')} />
          </Show>
        }
      >
        {(d) => (
          <>
            <Tabs
              tabs={TABS}
              active={c.detailTab()}
              ariaLabel={tt('detail.tabsAria', '服务详情分区')}
              onChange={(id) => c.selectTab(id as 'status' | 'logs' | 'config')}
            />

            <Show when={c.detailTab() === 'status'}>
              <Show when={d().protection?.protected}>
                <div class="svc-guard">
                  <b>{tt('detail.protected', '受保护服务：')}</b>
                  <span>{d().protection.reason}</span>
                </div>
              </Show>

              <dl class="svc-kv">
                <dt>{'状态'}</dt>
                <dd>{stateLabel(d().active_state, d().sub_state)}</dd>
                <dt>{'开机自启'}</dt>
                <dd>{enabledLabel(d().enabled)}</dd>
                <dt>{'主进程 PID'}</dt>
                <dd>{d().main_pid > 0 ? String(d().main_pid) : '—'}</dd>
                <dt>{'内存占用'}</dt>
                <dd>{fmtMem(d().memory_bytes)}</dd>
                <dt>{'启动时间'}</dt>
                <dd>{d().started_at || '—'}</dd>
                <dt>{'已运行'}</dt>
                <dd>{fmtUptime(d().uptime_s)}</dd>
                <dt>{'重启次数'}</dt>
                <dd>{typeof d().n_restarts === 'number' ? String(d().n_restarts) : '—'}</dd>
                <dt>{'最近日志'}</dt>
                <dd>{d().log_lines >= 0 ? `${d().log_lines} 行（24 小时内）` : '—'}</dd>
                <dt>{'单元文件'}</dt>
                <dd class="mono">{d().unit_file || '—'}</dd>
                <dt>{'硬依赖'}</dt>
                <dd>{d().requires?.length ? d().requires.join('、') : '—'}</dd>
                <dt>{'弱依赖'}</dt>
                <dd>{d().wants?.length ? d().wants.join('、') : '—'}</dd>
              </dl>

              <div class="svc-actions svc-detail-actions">
                <For each={STATUS_ACTIONS}>
                  {(action) => (
                    <button
                      type="button"
                      class="svc-btn"
                      disabled={c.writeBlocked()}
                      title={
                        c.writeBlocked()
                          ? `${action.label}需要宿主 root 权限：${c.writeBlockedReason()}`
                          : undefined
                      }
                      onClick={() => void c.requestWrite(action.verb, d().name, d().protection)}
                    >
                      {action.label}
                    </button>
                  )}
                </For>
                <button
                  type="button"
                  class="svc-btn"
                  disabled={c.writeBlocked()}
                  title={
                    c.writeBlocked()
                      ? `${tt('detail.enableToggle', '开机自启开关')}需要宿主 root 权限：${c.writeBlockedReason()}`
                      : undefined
                  }
                  onClick={() =>
                    void c.requestWrite(d().enabled === 'enabled' ? 'disable' : 'enable', d().name, d().protection)
                  }
                >
                  {d().enabled === 'enabled'
                    ? tt('detail.disable', '关闭自启')
                    : tt('detail.enable', '开启自启')}
                </button>
              </div>

              <Show when={c.writeBlocked()}>
                <div class="svc-banner svc-banner-inline">
                  <b>{tt('detail.blockedTitle', '为什么不能直接操作：')}</b>
                  <span>{`${c.writeBlockedReason()} ${c.writeHint()}`}</span>
                </div>
              </Show>
            </Show>

            <Show when={c.detailTab() === 'logs'}>
              <div class="svc-toolbar">
                <select
                  class="svc-search svc-since"
                  aria-label={tt('detail.logsRange', '日志时间范围')}
                  value={c.logsSince()}
                  onChange={(event) => c.changeLogsSince(event.currentTarget.value)}
                >
                  <For each={SINCE_OPTIONS}>
                    {(option) => <option value={option.value}>{option.label}</option>}
                  </For>
                </select>
                <button type="button" class="svc-btn" disabled={c.logsLoading()} onClick={() => void c.loadLogs()}>
                  {c.logsLoading() ? tt('detail.logsLoading', '读取中…') : tt('detail.logsRefresh', '刷新日志')}
                </button>
              </div>
              <Show when={c.logsError()}>
                {(error) => (
                  <div class="svc-err" role="alert">
                    {error().message}
                  </div>
                )}
              </Show>
              <Show when={!c.logsError()}>
                <Show
                  when={c.logs()}
                  fallback={<Loading inline label={tt('detail.logsLoading', '读取中…')} />}
                >
                  {(logs) => (
                    <Show
                      when={logs().lines.length > 0}
                      fallback={
                        <p class="svc-desc">
                          {tt('detail.logsEmpty', '这个时间范围内没有日志。换个时间范围再试。')}
                        </p>
                      }
                    >
                      <ul class="svc-log">
                        <For each={logs().lines}>{(line) => <li>{line}</li>}</For>
                      </ul>
                      <p class="svc-desc">
                        {tt('detail.logsNote', '仅显示最近 {n} 行（上限 {limit}）。', {
                          n: logs().lines.length,
                          limit: logs().limit,
                        })}
                      </p>
                    </Show>
                  )}
                </Show>
              </Show>
            </Show>

            <Show when={c.detailTab() === 'config'}>
              <Show when={c.configError()}>
                {(error) => (
                  <div class="svc-err" role="alert">
                    {error().message}
                  </div>
                )}
              </Show>
              <Show when={!c.configError()}>
                <Show
                  when={c.config()}
                  fallback={<Loading inline label={tt('detail.configLoading', '正在读取配置')} />}
                >
                  {(cfg) => (
                    <>
                      <dl class="svc-kv">
                        <dt>{'单元文件'}</dt>
                        <dd class="mono">{cfg().unit_file || '—'}</dd>
                      </dl>
                      <pre class="svc-pre">{cfg().content || '（空）'}</pre>
                      <div class="svc-banner svc-banner-inline">
                        <b>{tt('detail.readonly', '只读：')}</b>
                        <span>
                          {cfg().write_reason ||
                            tt(
                              'detail.readonlyReason',
                              '写入配置需要宿主 root 权限，当前通道未开放，因此这里只展示不修改。',
                            )}
                        </span>
                      </div>
                    </>
                  )}
                </Show>
              </Show>
            </Show>
          </>
        )}
      </Show>
    </Drawer>
  )
}

/** 写动作的中文名（确认框标题用）。 */
export function verbLabel(verb: WriteVerb): string {
  return VERB_LABEL[verb] ?? verb
}
