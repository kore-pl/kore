// 概览分区：主机身份、处理器、负载、内存 / Swap、磁盘用量（全部只读，来自 sysconfig.overview）。
// 一次调用拉全概览；不可读的分区如实标「不可读」，不显示 0%。
import { Show, onSettled } from 'solid-js'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatBytes, formatPercent, formatTime } from '../../utils/format'
import { sysApi } from './api'
import { mhzText, percentText, uptimeText } from './display'
import type { DiskUsage } from './types'
import { Chip, KvGrid, Meter, Panel, Stat } from './ui'
import { createCall } from './useCall'

const diskColumns: TableColumn<DiskUsage>[] = [
  {
    key: 'mount_point',
    label: '挂载点',
    render: (row) => <span class="sysconfig-mono">{row.mount_point || '—'}</span>,
  },
  {
    key: 'device',
    label: '设备',
    render: (row) => <span class="sysconfig-mono">{row.device || '—'}</span>,
  },
  { key: 'fstype', label: '文件系统' },
  {
    key: 'used_percent',
    label: '已用',
    align: 'right',
    render: (row) =>
      row.stats_available ? <span class="sysconfig-mono">{percentText(row.used_percent)}</span> : <Chip tone="na">不可读</Chip>,
  },
  {
    key: 'available_bytes',
    label: '可用',
    align: 'right',
    render: (row) => (row.stats_available ? formatBytes(row.available_bytes) : '—'),
  },
  {
    key: 'read_only',
    label: '状态',
    render: (row) => (
      <Chip tone={row.read_only ? 'warn' : 'ok'}>{row.read_only ? '只读' : '读写'}</Chip>
    ),
  },
]

export default function OverviewPanel() {
  const overview = createCall((signal) => sysApi.overview({ signal }))
  onSettled(() => {
    void overview.reload()
  })

  return (
    <Panel
      title="系统概览"
      description="主机身份、处理器、负载、内存与磁盘用量"
      aside={
        <button
          type="button"
          class="btn btn-ghost"
          disabled={overview.loading()}
          onClick={() => void overview.reload()}
        >
          {overview.loading() ? '读取中…' : '刷新'}
        </button>
      }
    >
      <Show when={overview.error()}>
        {(err) => (
          <ErrorState
            title="读取系统概览失败"
            message={err().message}
            hint={err().hint ?? '请确认 kore 服务在运行、系统设置插件已启用，然后重试。'}
            code={err().code}
            onRetry={() => void overview.reload()}
          />
        )}
      </Show>

      <Show when={overview.loading() && !overview.data() && !overview.error()}>
        <Loading label="正在读取系统概览" />
      </Show>

      <Show when={overview.data()}>
        {(data) => (
          <>
            <div class="sysconfig-stats">
              <Stat
                label="1 分钟负载"
                value={data().load.load1.toFixed(2)}
                hint={`5 分钟 ${data().load.load5.toFixed(2)} · 15 分钟 ${data().load.load15.toFixed(2)}`}
              />
              <Stat
                label="内存已用"
                display
                value={formatPercent(data().memory.used_percent)}
                hint={`${formatBytes(data().memory.used_bytes)} / ${formatBytes(data().memory.total_bytes)}`}
              />
              <Stat
                label="Swap 已用"
                value={formatPercent(data().memory.swap_used_percent)}
                hint={
                  data().memory.swap_total_bytes > 0
                    ? `${formatBytes(data().memory.swap_used_bytes)} / ${formatBytes(data().memory.swap_total_bytes)}`
                    : '未启用 Swap'
                }
              />
              <Stat
                label="处理器"
                value={`${data().cpu.cores} 核`}
                hint={data().cpu.model || '型号未识别'}
              />
            </div>

            <div class="sysconfig-meters">
              <div class="sysconfig-meter-block">
                <h3 class="sysconfig-sub">内存</h3>
                <Meter
                  percent={data().memory.used_percent}
                  label="内存使用率"
                  text={`${formatPercent(data().memory.used_percent)} · 可用 ${formatBytes(data().memory.available_bytes)}`}
                />
              </div>
              <div class="sysconfig-meter-block">
                <h3 class="sysconfig-sub">Swap</h3>
                <Meter
                  percent={data().memory.swap_used_percent}
                  label="Swap 使用率"
                  text={
                    data().memory.swap_total_bytes > 0
                      ? `${formatPercent(data().memory.swap_used_percent)} · 共 ${formatBytes(data().memory.swap_total_bytes)}`
                      : '未启用 Swap'
                  }
                />
              </div>
              <div class="sysconfig-meter-block">
                <h3 class="sysconfig-sub">负载</h3>
                <Meter
                  percent={data().load.load_percent}
                  label="负载占处理器比例"
                  text={`${percentText(data().load.load_percent)} · 运行中 ${data().load.running_procs} / 共 ${data().load.total_procs} 个进程`}
                />
              </div>
            </div>

            <h3 class="sysconfig-sub">主机身份</h3>
            <KvGrid
              rows={[
                { label: '主机名', value: data().host.hostname || '—', mono: true },
                {
                  label: '操作系统',
                  value:
                    [data().host.os_name, data().host.os_version].filter(Boolean).join(' ') ||
                    data().host.os_id ||
                    '—',
                },
                { label: '内核', value: data().host.kernel || '—', mono: true },
                { label: '架构', value: data().host.arch || '—', mono: true },
                { label: '运行时长', value: uptimeText(data().host.uptime_s) },
                { label: '开机时间', value: formatTime(data().host.boot_time) },
                {
                  label: '处理器',
                  value: `${data().cpu.model || '型号未识别'} · ${data().cpu.cores} 逻辑核${
                    data().cpu.physical_cores > 0 ? ` / ${data().cpu.physical_cores} 物理核` : ''
                  } · ${mhzText(data().cpu.mhz)}`,
                },
                { label: '采集时间', value: formatTime(data().collected_at) },
              ]}
            />

            <h3 class="sysconfig-sub">磁盘</h3>
            <Table columns={diskColumns} rows={data().disks ?? []} empty="没有读到任何磁盘分区。" />
            <p class="sysconfig-caption">
              「不可读」表示该分区的 statfs 失败（权限或伪文件系统），不是 0% 用量。
            </p>
          </>
        )}
      </Show>
    </Panel>
  )
}
