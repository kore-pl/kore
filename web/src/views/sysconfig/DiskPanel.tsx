// 磁盘挂载分区：当前挂载清单（含卸载）+ 未挂载候选（挂载，可选持久化到 fstab）。
// 契约：disk.list → mounts / candidates / fstab_path / writable；
// disk.umount {mount_point,persist}、disk.mount {device,mount_point,persist?,fstype?,options?}。
// 卸载是不可逆的危险操作：二次确认；关键挂载点由插件拒绝，本页不重复维护黑名单。
import { For, Show, createSignal, onSettled } from 'solid-js'
import ConfirmDialog from '../../components/ConfirmDialog'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatBytes } from '../../utils/format'
import { gateFor, sysApi } from './api'
import { dash, optionsText, percentText } from './display'
import type { DiskUsage, SectionProps } from './types'
import { BlockedNote, Chip, KvGrid, Mono, Msg, Panel } from './ui'
import { createCall, onGeneration } from './useCall'
import { createWrite } from './useWrite'
import CandidateCard from './CandidateCard'

export default function DiskPanel(props: SectionProps) {
  const disk = createCall((signal) => sysApi.disk({ signal }))
  const umountWrite = createWrite()
  const [umountPersist, setUmountPersist] = createSignal(false)
  const [pendingUmount, setPendingUmount] = createSignal<string | null>(null)

  onSettled(() => {
    void disk.reload()
  })
  onGeneration(
    () => props.generation,
    () => void disk.reload(),
  )

  const umountGate = () => gateFor(props.caps, 'sysconfig.disk.umount')

  const mountColumns: TableColumn<DiskUsage>[] = [
    {
      key: 'device',
      label: '设备',
      render: (row) => <span class="sysconfig-mono">{row.device || '—'}</span>,
    },
    {
      key: 'mount_point',
      label: '挂载点',
      render: (row) => <span class="sysconfig-mono">{row.mount_point || '—'}</span>,
    },
    { key: 'fstype', label: '类型' },
    {
      key: 'read_only',
      label: '读写',
      render: (row) => <Chip tone={row.read_only ? 'warn' : 'ok'}>{row.read_only ? '只读' : '读写'}</Chip>,
    },
    {
      key: 'used_percent',
      label: '已用',
      align: 'right',
      render: (row) => (row.stats_available ? percentText(row.used_percent) : '不可读'),
    },
    {
      key: 'available_bytes',
      label: '可用',
      align: 'right',
      render: (row) => (row.stats_available ? formatBytes(row.available_bytes) : '—'),
    },
    { key: 'mount_options', label: '选项', render: (row) => <Mono>{optionsText(row.mount_options)}</Mono> },
    {
      key: 'actions',
      label: '操作',
      render: (row) => (
        <button
          type="button"
          class="btn"
          disabled={!umountGate().available || umountWrite.busy()}
          title={umountGate().available ? undefined : umountGate().reason}
          onClick={() => setPendingUmount(row.mount_point)}
        >
          卸载
        </button>
      ),
    },
  ]

  async function doUmount(mountPoint: string): Promise<void> {
    const persist = umountPersist()
    await umountWrite.run(
      () => sysApi.umount(mountPoint, persist),
      (receipt) =>
        `已卸载 ${receipt.observed.mount_point ?? mountPoint}${receipt.observed.persist === 'true' ? '，并已从开机挂载中移除' : ''}，插件已回读校验。`,
      () => disk.reload(),
    )
    setPendingUmount(null)
  }

  const data = () => disk.data()

  return (
    <>
      <Panel
        title="磁盘挂载"
        description="当前挂载、未挂载的设备与 /etc/fstab 持久化"
        aside={
          <button type="button" class="btn btn-ghost" disabled={disk.loading()} onClick={() => void disk.reload()}>
            {disk.loading() ? '读取中…' : '刷新'}
          </button>
        }
      >
        <Show when={disk.error()}>
          {(err) => (
            <ErrorState
              title="读取磁盘信息失败"
              message={err().message}
              hint={err().hint ?? '请确认 kore 服务与系统设置插件正常，然后重试。'}
              code={err().code}
              onRetry={() => void disk.reload()}
            />
          )}
        </Show>
        <Show when={disk.loading() && !data() && !disk.error()}>
          <Loading label="正在读取磁盘信息" />
        </Show>
        <Show when={data()}>
          {(value) => (
            <>
              <KvGrid
                rows={[
                  { label: 'fstab', value: dash(value().fstab_path), mono: true },
                  { label: '当前挂载', value: `${(value().mounts ?? []).length} 项` },
                  { label: '未挂载候选', value: `${(value().candidates ?? []).length} 项` },
                ]}
              />
              <div class="sysconfig-table-head">
                <h3 class="sysconfig-sub">当前挂载</h3>
                <label class="sysconfig-check">
                  <input
                    type="checkbox"
                    checked={umountPersist()}
                    onChange={(event) => setUmountPersist(event.currentTarget.checked)}
                  />
                  <span>卸载时同时移除开机挂载</span>
                </label>
              </div>
              <Table columns={mountColumns} rows={value().mounts ?? []} empty="没有读到挂载点。" />
              <BlockedNote gate={umountGate()} action="卸载挂载点" />
              <Msg text={umountWrite.message()} tone={umountWrite.tone()} />
            </>
          )}
        </Show>
      </Panel>

      <Show when={data()}>
        {(value) => (
          <Panel
            title="未挂载的设备"
            description="发现但没有挂载点的块设备；挂载点由你指定，可同时写入 fstab"
          >
            <Show
              when={(value().candidates ?? []).length > 0}
              fallback={<p class="sysconfig-hint">没有发现未挂载的块设备（或设备清单不可读）。</p>}
            >
              <div class="sysconfig-candidates">
                <For each={value().candidates ?? []}>
                  {(candidate) => (
                    <CandidateCard
                      candidate={candidate}
                      caps={props.caps}
                      availability={value()}
                      onDone={() => void disk.reload()}
                    />
                  )}
                </For>
              </div>
            </Show>
          </Panel>
        )}
      </Show>

      <ConfirmDialog
        open={pendingUmount() !== null}
        title="确认卸载磁盘？"
        message={`将执行 umount ${pendingUmount() ?? ''}${umountPersist() ? '，并从 /etc/fstab 移除对应记录' : ''}。正在使用该挂载点的进程会受影响。`}
        detail="系统关键挂载点（/、/boot、/usr、/etc、/home 等）会被插件拒绝，不会执行。"
        tone="danger"
        confirmText="确认卸载"
        busy={umountWrite.busy()}
        onCancel={() => setPendingUmount(null)}
        onConfirm={() => {
          const target = pendingUmount()
          if (target) void doUmount(target)
        }}
      />
    </>
  )
}
