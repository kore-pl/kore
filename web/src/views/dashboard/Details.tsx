// 详情区：复杂信息默认收起，信息不删只降权（DESIGN-SYSTEM「复杂下沉」）。
// 三段：系统信息（版本 / 环境 / supervisor / 降权 / 路径）、指标来源与采样、采样历史。
// 采样历史表是迷你趋势线的精确读数兜底：每个历史点都在表里，带单位。
import { For, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import Loading from '../../components/Loading'
import { Icon } from './icons'
import type { IconName, Loadable, SystemInfoReport, SystemSnapshot } from './types'
import { errorOf, dataOf } from './types'
import { formatUptime, historyRows, pctText, sourceLabel } from './system'

function Fold(props: { title: string; icon: IconName; meta?: string; children: JSX.Element }) {
  return (
    <details class="dash-fold">
      <summary>
        <Icon name="chevron" size={12} class="dash-chev" />
        <span class="dash-fold-ico">
          <Icon name={props.icon} size={15} />
        </span>
        <span class="dash-fold-title">{props.title}</span>
        <Show when={props.meta}>
          <span class="dash-fold-meta">{props.meta}</span>
        </Show>
      </summary>
      <div class="dash-fold-body">{props.children}</div>
    </details>
  )
}

function Row(props: { label: string; value: string; tone?: 'ok' | 'warn' | 'fail' }) {
  return (
    <div class="dash-kv-row">
      <dt>{props.label}</dt>
      <dd class={props.tone ? `is-${props.tone}` : undefined}>{props.value}</dd>
    </div>
  )
}

export interface DetailsProps {
  info: Loadable<SystemInfoReport>
  system: Loadable<SystemSnapshot>
  onRetry: () => void
}

export default function Details(props: DetailsProps) {
  const info = () => dataOf(props.info)
  const system = () => dataOf(props.system)
  const historyPointCount = () => {
    const history = system()?.history
    if (!history) return 0
    return Math.max(
      history.timestamps.length,
      history.cpu.length,
      history.memory.length,
      history.load1.length,
      history.disk.length,
    )
  }

  return (
    <section class="dash-advanced" aria-label="详情">
      <h2 class="dash-advanced-title">详情</h2>

      <Fold
        title="系统信息"
        icon="info"
        meta={info() ? `kore ${info()!.version || '—'} · ${info()!.os || ''} ${info()!.kernel || ''}`.trim() : undefined}
      >
        <Show when={props.info.status === 'loading'}>
          <Loading inline label="正在读取系统信息" />
        </Show>
        <Show when={props.info.status === 'error'}>
          <p class="dash-inline-error">
            系统信息读取失败：{errorOf(props.info)?.message ?? '未知原因'}
            <button type="button" class="dash-link" onClick={() => props.onRetry()}>
              重试
            </button>
          </p>
        </Show>
        <Show when={info()}>
          {(report) => (
            <>
              <dl class="dash-kv">
                <Row label="版本" value={report().version || '—'} />
                <Row label="运行系统" value={[report().os, report().os_version].filter(Boolean).join(' ') || '—'} />
                <Row label="内核 / 架构" value={`${report().kernel || '—'} · ${report().arch || '—'}`} />
                <Row
                  label="隔离环境"
                  value={[
                    `cgroup ${report().cgroup_mode || '未知'}`,
                    report().systemd ? 'systemd' : '无 systemd',
                    report().selinux ? `SELinux ${report().selinux}` : '',
                    report().apparmor ? 'AppArmor' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
                <Row label="状态目录文件系统" value={report().fs_type || '—'} />
                <Row
                  label="常驻插件"
                  value={`${report().supervisor?.resident ?? 0}/${report().supervisor?.resident_max ?? 0} · 可用槽位 ${report().supervisor?.lazy_slots ?? 0} · 累计重启 ${report().supervisor?.restarts ?? 0}`}
                />
                <Row
                  label="插件降权"
                  value={
                    report().demotion?.enabled
                      ? '已生效：插件以独立低权用户运行'
                      : `未生效：${report().demotion?.reason || '原因未知'}`
                  }
                  tone={report().demotion?.enabled ? 'ok' : 'warn'}
                />
                <Row label="状态目录" value={report().paths?.state_dir || '—'} />
                <Row label="索引目录" value={report().paths?.index_dir || '—'} />
              </dl>
              <Show when={(report().warnings ?? []).length > 0}>
                <p class="dash-fold-note">环境提示（不阻断启动，但会影响隔离或限额的强度）：</p>
                <ul class="dash-warn-list">
                  <For each={report().warnings ?? []}>
                    {(warning) => (
                      <li>
                        <Icon name="warn" size={13} />
                        {warning}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </>
          )}
        </Show>
      </Fold>

      <Fold
        title="指标来源与采样"
        icon="load"
        meta={system() ? `${sourceLabel(system()!.source)}${system()!.sampledAt ? ` · ${system()!.sampledAt}` : ''}` : undefined}
      >
        <Show when={props.system.status === 'loading'}>
          <Loading inline label="正在读取指标" />
        </Show>
        <Show when={props.system.status === 'error'}>
          <p class="dash-inline-error">
            指标读取失败：{errorOf(props.system)?.message ?? '未知原因'}
            <button type="button" class="dash-link" onClick={() => props.onRetry()}>
              重试
            </button>
          </p>
        </Show>
        <Show when={system()}>
          {(snap) => (
            <>
              <dl class="dash-kv">
                <Row label="数据来源" value={sourceLabel(snap().source)} />
                <Show when={snap().reason}>
                  <Row label="为什么降级" value={snap().reason} />
                </Show>
                <Show when={snap().sampledAt}>
                  <Row label="插件采样时间" value={snap().sampledAt} />
                </Show>
                <Row label={snap().source === 'plugin' ? '系统运行时长' : 'Kore 服务运行时长'} value={formatUptime(snap().uptimeSec)} />
                <Show when={snap().net}>
                  {(net) => (
                    <Row
                      label={`网络（${net().name}，累计）`}
                      value={`↓ ${net().rxText} · ↑ ${net().txText}`}
                    />
                  )}
                </Show>
                <Row label="负载（1 / 5 / 15 分钟）" value={`${snap().load1 === null ? '—' : snap().load1!.toFixed(2)} / ${snap().load5 === null ? '—' : snap().load5!.toFixed(2)} / ${snap().load15 === null ? '—' : snap().load15!.toFixed(2)}`} />
              </dl>

              <Show when={snap().diskRows.length > 0}>
                <div class="dash-table-scroll">
                  <table class="dash-table">
                    <caption class="dash-table-caption">磁盘容量（按监控插件返回的挂载点）</caption>
                    <thead>
                      <tr>
                        <th scope="col">挂载点</th>
                        <th scope="col">已用</th>
                        <th scope="col">总量</th>
                        <th scope="col">占比</th>
                      </tr>
                    </thead>
                    <tbody>
                      <For each={snap().diskRows}>
                        {(disk) => (
                          <tr>
                            <td>{disk.mount}</td>
                            <td>{disk.usedText}</td>
                            <td>{disk.totalText}</td>
                            <td>{pctText(disk.usedPercent)}</td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </Show>

              <Show when={snap().warnings.length > 0}>
                <p class="dash-fold-note">插件采集提示：</p>
                <ul class="dash-warn-list">
                  <For each={snap().warnings}>
                    {(warning) => (
                      <li>
                        <Icon name="warn" size={13} />
                        {warning}
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </>
          )}
        </Show>
      </Fold>

      <Fold
        title="采样历史"
        icon="clock"
        meta={historyPointCount() > 0 ? `${historyPointCount()} 个采样点` : '无历史曲线'}
      >
        <Show
          when={historyPointCount() > 0}
          fallback={
            <p class="dash-caption">
              当前没有历史采样点：监控插件未启用，或插件刚启动还没积累到第二个点。装好并运行一段时间后这里会出现逐点记录。
            </p>
          }
        >
          <p class="dash-caption">
            逐点记录，最新在前；迷你趋势线上的每个点都能在这里读到精确值与单位。容量与间隔由监控插件的留存设置决定。
          </p>
          <div class="dash-table-scroll">
            <table class="dash-table">
              <thead>
                <tr>
                  <th scope="col">时间</th>
                  <th scope="col">CPU</th>
                  <th scope="col">内存</th>
                  <th scope="col">负载</th>
                  <th scope="col">磁盘</th>
                </tr>
              </thead>
              <tbody>
                <For each={historyRows(system()?.history ?? null)}>
                  {(row) => (
                    <tr>
                      <td>{row.time}</td>
                      <td>{row.cpu}</td>
                      <td>{row.memory}</td>
                      <td>{row.load}</td>
                      <td>{row.disk}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Fold>
    </section>
  )
}
