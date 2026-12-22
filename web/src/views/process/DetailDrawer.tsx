// 进程详情抽屉：基本信息、结束 / 优先级 / 进程树 / 端口 / 守护建议，以及单进程资源趋势。
// 全部危险操作二次确认；保护名单与受限进程的按钮禁用并说明原因。
import { For, Show } from 'solid-js'
import { Drawer, ErrorState, Loading } from '../../components'
import { KILL_SIGNALS, fmtElapsed, fmtInt, fmtKiB, fmtTime, tt } from './api'
import type { KillSignal } from './api'
import { PortsTable, ProcessTree } from './ProcPanels'
import TrendChart from './TrendChart'
import { NICE_PRESETS } from './useProcess'
import type { ProcessController } from './useProcess'

export default function DetailDrawer(props: { c: ProcessController }) {
  const c = props.c
  const detail = () => c.detail()
  const disabled = () => Boolean(detail()?.restricted || detail()?.protected)

  return (
    <Drawer
      open={c.drawerOpen()}
      title={c.detailPid() ? `进程详情 · PID ${c.detailPid()}` : tt('detail.title', '进程详情')}
      size="lg"
      onClose={() => c.closeDetail()}
    >
      <Show when={c.detailError()}>
        {(error) => (
          <ErrorState
            compact
            title={tt('detail.errorTitle', '进程详情读取失败')}
            message={error().message}
            hint={error().hint}
            code={error().code}
            onRetry={() => c.openDetail(c.detailPid())}
          />
        )}
      </Show>

      <Show
        when={detail()}
        fallback={
          <Show when={!c.detailError()}>
            <Loading inline label={tt('detail.loading', '正在读取进程详情')} />
          </Show>
        }
      >
        {(d) => (
          <>
            <dl class="proc-detail">
              <dt>{'状态'}</dt>
              <dd>{d().state || d().status?.state || '—'}</dd>
              <dt>{'优先级'}</dt>
              <dd>{`nice ${d().nice}（数字越小优先级越高）`}</dd>
              <dt>{'用户'}</dt>
              <dd>{`${d().user || '—'}${d().uid ? `（uid ${d().uid}）` : ''}`}</dd>
              <dt>{'VmRSS'}</dt>
              <dd>{fmtKiB(d().status?.vm_rss_kib)}</dd>
              <dt>{'VmPeak'}</dt>
              <dd>{fmtKiB(d().status?.vm_peak_kib)}</dd>
              <dt>{'线程'}</dt>
              <dd>{String(d().status?.threads ?? '—')}</dd>
              <dt>{'启动时间'}</dt>
              <dd>{fmtTime(d().started_at)}</dd>
              <dt>{'已运行'}</dt>
              <dd>{fmtElapsed(d().elapsed_s)}</dd>
              <dt>{'exe'}</dt>
              <dd class="mono">{d().exe || '—'}</dd>
              <dt>{'cwd'}</dt>
              <dd class="mono">{d().cwd || '—'}</dd>
              <dt>{'命令行'}</dt>
              <dd class="mono">{d().cmdline || '—'}</dd>
            </dl>

            <Show when={d().restricted}>
              <div class="proc-restricted-note">
                <span class="tag-muted">{tt('detail.restricted', '受限')}</span>
                <span class="muted">
                  {d().restricted_reason || tt('detail.restrictedReason', '进程信息不可读')}
                </span>
              </div>
            </Show>
            <Show when={d().protected}>
              <div class="proc-restricted-note">
                <span class="tag-muted">{tt('detail.protected', '保护')}</span>
                <span class="muted">
                  {d().protected_reason || tt('detail.protectedReason', '核心进程：不允许结束或调整优先级')}
                </span>
              </div>
            </Show>

            <div class="proc-actions">
              <button
                type="button"
                class="btn proc-danger"
                disabled={disabled()}
                title={
                  d().protected
                    ? tt('detail.killProtected', '保护名单内的进程不允许结束')
                    : d().restricted
                      ? tt('detail.killRestricted', '受限进程禁用结束操作')
                      : undefined
                }
                onClick={() => {
                  c.setConfirmKill(true)
                  c.setReniceOpen(false)
                }}
              >
                {tt('detail.kill', '结束进程')}
              </button>
              <button
                type="button"
                class="btn btn-ghost"
                disabled={disabled()}
                title={
                  d().protected
                    ? tt('detail.niceProtected', '保护名单内的进程不允许调整优先级')
                    : d().restricted
                      ? tt('detail.niceRestricted', '受限进程禁用优先级调整')
                      : undefined
                }
                onClick={() => {
                  c.setReniceOpen(!c.reniceOpen())
                  c.setConfirmKill(false)
                }}
              >
                {tt('detail.renice', '调整优先级')}
              </button>
              <button type="button" class="btn btn-ghost" onClick={() => void c.loadTree(d().pid)}>
                {c.treeOpen() ? tt('detail.treeCollapse', '收起进程树') : tt('detail.tree', '查看进程树')}
              </button>
              <button type="button" class="btn btn-ghost" onClick={() => void c.loadPorts(d().pid)}>
                {c.portsOpen() ? tt('detail.portsCollapse', '收起端口占用') : tt('detail.ports', '端口占用')}
              </button>
              <button type="button" class="btn btn-ghost" onClick={() => void c.loadWatchdog(d().pid, d().name)}>
                {c.wdOpen() ? tt('detail.wdCollapse', '收起守护建议') : tt('detail.wd', '守护建议')}
              </button>
            </div>

            <Show when={c.killError()}>
              <div class="proc-error" role="alert">
                {c.killError()}
              </div>
            </Show>
            <Show when={c.killResult()}>
              {(result) => (
                <div
                  class={result().killed && !result().still_alive ? 'proc-kill-ok' : 'proc-kill-warn'}
                  role="status"
                >
                  <p class="proc-kill-text">
                    {`signal=${result().signal} · killed=${String(result().killed)} · still_alive=${String(result().still_alive)} · waited_ms=${fmtInt(result().waited_ms)}`}
                  </p>
                  <Show when={result().note}>
                    <p class="proc-kill-note">{result().note}</p>
                  </Show>
                </div>
              )}
            </Show>

            <Show when={c.confirmKill()}>
              <div class="proc-confirm">
                <p class="proc-confirm-text">
                  {tt('detail.killConfirm', '确认结束 PID {pid}（{name}）？', {
                    pid: d().pid,
                    name: d().name,
                  })}
                </p>
                <code class="proc-confirm-cmd">{d().cmdline || tt('detail.noCmdline', '（无命令行）')}</code>
                <div class="proc-confirm-ops">
                  <select
                    class="proc-input"
                    aria-label={tt('detail.signalAria', '结束信号')}
                    value={c.signal()}
                    onChange={(event) => c.setSignal(event.currentTarget.value as KillSignal)}
                  >
                    <For each={KILL_SIGNALS}>{(sig) => <option value={sig}>{sig}</option>}</For>
                  </select>
                  <button
                    type="button"
                    class="btn proc-danger"
                    disabled={c.killBusy()}
                    onClick={() => void c.doKill()}
                  >
                    {c.killBusy() ? tt('detail.killing', '结束中…') : tt('detail.killConfirmOk', '确认结束')}
                  </button>
                  <button type="button" class="btn btn-ghost" onClick={() => c.setConfirmKill(false)}>
                    {tt('detail.cancel', '取消')}
                  </button>
                </div>
                <p class="proc-confirm-text">
                  {c.signal() === 'KILL'
                    ? tt('detail.killForce', 'SIGKILL 不可恢复：会带 force 强制确认。')
                    : tt('detail.killName', '提交时会带上进程名做校验（防止 PID 被复用后误杀同号进程）。')}
                </p>
              </div>
            </Show>

            <Show when={c.reniceOpen()}>
              <div class="proc-confirm">
                <p class="proc-confirm-text">
                  {tt('detail.reniceTitle', '调整 PID {pid}（{name}）的运行优先级', {
                    pid: d().pid,
                    name: d().name,
                  })}
                </p>
                <code class="proc-confirm-cmd">
                  {tt('detail.currentNice', '当前 nice：{nice}（数字越小优先级越高，范围 0–19）', {
                    nice: d().nice,
                  })}
                </code>
                <div class="proc-confirm-ops">
                  <select
                    class="proc-input"
                    aria-label={tt('detail.presetAria', '优先级预设')}
                    value={c.renicePreset()}
                    onChange={(event) => c.setRenicePreset(event.currentTarget.value)}
                  >
                    <For each={NICE_PRESETS}>
                      {(preset) => <option value={preset.key}>{preset.label}</option>}
                    </For>
                  </select>
                  <input
                    class="proc-input"
                    type="number"
                    min="0"
                    max="19"
                    step="1"
                    placeholder={tt('detail.customPlaceholder', '自定义 0–19（可选）')}
                    aria-label={tt('detail.customAria', '自定义 nice 值 0 到 19')}
                    value={c.reniceCustom()}
                    onInput={(event) => c.setReniceCustom(event.currentTarget.value)}
                  />
                  <button
                    type="button"
                    class="btn"
                    disabled={c.reniceBusy()}
                    onClick={() => void c.doRenice()}
                  >
                    {c.reniceBusy() ? tt('detail.reniceBusy', '调整中…') : tt('detail.reniceOk', '确认调整')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost"
                    onClick={() => c.setReniceOpen(false)}
                  >
                    {tt('detail.cancel', '取消')}
                  </button>
                </div>
                <p class="proc-confirm-text">
                  {tt(
                    'detail.reniceHint',
                    '把数字调小（提权）需要 root：内核需以系统服务（root）运行；调大（降优先级）随时可用。',
                  )}
                </p>
              </div>
            </Show>

            <Show when={c.reniceError()}>
              <div class="proc-error" role="alert">
                {c.reniceError()}
              </div>
            </Show>
            <Show when={c.reniceResult()}>
              {(result) => (
                <div class="proc-kill-ok" role="status">
                  {tt('detail.reniceResult', '已调整：nice {from} → {to}{same}；列表已刷新', {
                    from: result().previous,
                    to: result().nice,
                    same: result().changed ? '' : '（值相同，未变化）',
                  })}
                </div>
              )}
            </Show>

            <Show when={c.treeOpen()}>
              <div class="proc-tree">
                <div class="proc-tree-title">{tt('detail.treeTitle', '进程树')}</div>
                <Show when={c.treeError()} fallback={<ProcessTree data={c.tree()} />}>
                  <div class="proc-error" role="alert">
                    {c.treeError()}
                  </div>
                </Show>
              </div>
            </Show>

            <Show when={c.portsOpen()}>
              <div class="proc-tree">
                <div class="proc-tree-title">{tt('detail.portsTitle', '端口占用（监听中的端口）')}</div>
                <Show when={c.portsError()} fallback={<PortsTable data={c.ports()} />}>
                  <div class="proc-error" role="alert">
                    {c.portsError()}
                  </div>
                </Show>
              </div>
            </Show>

            <Show when={c.wdOpen()}>
              <div class="proc-tree">
                <div class="proc-tree-title">{tt('detail.wdTitle', '守护建议')}</div>
                <p class="proc-extra-tip">
                  {tt('detail.wdTip', '下面是一套可直接复制的 systemd 开机自启建议。Kore 只生成文本，不替你写文件、不启动服务。')}
                </p>
                <Show when={c.wdError()} fallback={<WatchdogCard data={c.wd()} />}>
                  <div class="proc-error" role="alert">
                    {c.wdError()}
                  </div>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>

      <section class="proc-trend-section" aria-label={tt('detail.trendTitle', '单进程资源趋势')}>
        <div class="proc-chart-head">
          <span>{tt('detail.trendTitle', '单进程资源趋势')}</span>
          <Show when={c.detailPid()}>
            <span class="proc-chart-val">PID {c.detailPid()}</span>
          </Show>
        </div>
        <Show when={c.trendHint()}>
          <p class="proc-chart-note" role="status">
            {c.trendHint()}
          </p>
        </Show>
        <Show when={(c.trend()?.points.length ?? 0) > 0}>
          <div class="proc-chart-grid">
            <TrendChart
              label={tt('detail.cpu', 'CPU 使用率')}
              unit="%"
              color="var(--kore-info)"
              points={c.trendCpu()}
              max={100}
            />
            <TrendChart
              label={tt('detail.rss', '内存 RSS')}
              unit=" MiB"
              color="var(--kore-success)"
              points={c.trendMem()}
            />
          </div>
          <p class="proc-chart-note">
            {tt('detail.trendNote', '共 {n} 点 · 采样间隔约 2s · 单图 ≤1000 点 · 悬停/点按读数', {
              n: c.trend()?.points.length ?? 0,
            })}
          </p>
        </Show>
      </section>
    </Drawer>
  )
}

/** 守护建议卡片：只展示插件生成的文本，不写文件、不启动服务。 */
function WatchdogCard(props: { data: ReturnType<ProcessController['wd']> }) {
  return (
    <Show when={props.data} fallback={<p class="muted proc-tree-note">{'尚未生成建议。'}</p>}>
      {(data) => (
        <div class="proc-wd-card">
          <p class="proc-wd-row">
            <span class="proc-wd-k">{'建议服务名：'}</span>
            <span>{data().unit_name || '—'}</span>
          </p>
          <p class="proc-wd-row">
            <span class="proc-wd-k">{'启动命令：'}</span>
            <span>{data().exec_start || '—'}</span>
          </p>
          <Show when={data().scope_guide}>
            <p class="proc-wd-row">{'两种用法，选一种（在终端里执行）：'}</p>
            <pre class="proc-wd-pre">{data().scope_guide}</pre>
          </Show>
          <Show when={data().user_unit}>
            <p class="proc-wd-row">{'① 用户级 unit（无需 root，存到 ~/.config/systemd/user/）：'}</p>
            <pre class="proc-wd-pre">{data().user_unit}</pre>
          </Show>
          <Show when={data().system_unit}>
            <p class="proc-wd-row">{'② 系统级 unit（需 root，存到 /etc/systemd/system/）：'}</p>
            <pre class="proc-wd-pre">{data().system_unit}</pre>
          </Show>
          <Show when={data().boundary}>
            <p class="proc-wd-boundary">{data().boundary}</p>
          </Show>
        </div>
      )}
    </Show>
  )
}
