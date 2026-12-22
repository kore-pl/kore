// Swap 分区：只读用量与清单 + 对已有交换文件的启用 / 停用。
// 契约：swap.get；swap.set {action, path}（本版本插件只开放 enable / disable，
// create / remove 需要 mkswap / fallocate 与 fstab 持久化，插件如实返回 E_UNSUPPORTED）。
// 停用是危险操作：先二次确认，结果以插件的 /proc/swaps 回读为准。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import ConfirmDialog from '../../components/ConfirmDialog'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { formatBytes } from '../../utils/format'
import { gateFor, sysApi } from './api'
import { dash, swapTypeText } from './display'
import type { SectionProps, SwapEntry } from './types'
import { BlockedNote, KvGrid, Msg, Panel, Stat } from './ui'
import { createCall, onGeneration } from './useCall'
import { createWrite } from './useWrite'

const entryColumns: TableColumn<SwapEntry>[] = [
  { key: 'path', label: '路径', render: (row) => <span class="sysconfig-mono">{row.path || '—'}</span> },
  { key: 'type', label: '类型', render: (row) => swapTypeText(row.type) },
  { key: 'size_bytes', label: '大小', align: 'right', render: (row) => formatBytes(row.size_bytes) },
  { key: 'used_bytes', label: '已用', align: 'right', render: (row) => formatBytes(row.used_bytes) },
  { key: 'priority', label: '优先级', align: 'right' },
]

export default function SwapPanel(props: SectionProps) {
  const swap = createCall((signal) => sysApi.swap({ signal }))
  const write = createWrite()
  const [path, setPath] = createSignal('')
  const [pendingDisable, setPendingDisable] = createSignal<string | null>(null)

  onSettled(() => {
    void swap.reload()
  })
  onGeneration(
    () => props.generation,
    () => void swap.reload(),
  )
  // 数据加载后预填一个可操作的路径：优先数据目录内已启用的条目，否则给默认文件名。
  createEffect(
    () => swap.data(),
    (value) => {
      if (!value) return
      const root = (value.data_root ?? '').replace(/\/+$/, '')
      const managed = (value.entries ?? []).find((entry) => root && entry.path.startsWith(`${root}/`))
      setPath(managed?.path ?? (root ? `${root}/swapfile` : ''))
    },
    { defer: true },
  )

  const gate = () => gateFor(props.caps, 'sysconfig.swap.set', swap.data())

  async function doSwap(action: 'enable' | 'disable', target: string): Promise<void> {
    await write.run(
      () => sysApi.setSwap({ action, path: target }),
      (result) =>
        `${action === 'enable' ? '已启用' : '已停用'} ${result.observed.path ?? target}，插件已回读 /proc/swaps 校验。`,
      () => swap.reload(),
    )
    setPendingDisable(null)
  }

  function submit(action: 'enable' | 'disable'): void {
    const target = path().trim()
    if (!target) {
      write.note('请先填写交换文件路径（必须在插件数据目录内）。')
      return
    }
    const root = (data()?.data_root ?? '').replace(/\/+$/, '')
    if (root && target.startsWith('/') && !target.startsWith(`${root}/`)) {
      write.note(`交换文件必须放在插件数据目录 ${root} 内（安装目录外不写）。`)
      return
    }
    if (action === 'disable') {
      setPendingDisable(target)
      return
    }
    void doSwap('enable', target)
  }

  const data = () => swap.data()

  return (
    <>
      <Panel
        title="Swap 状态"
        description="交换空间用量、swappiness 与当前启用的交换文件"
        aside={
          <button type="button" class="btn btn-ghost" disabled={swap.loading()} onClick={() => void swap.reload()}>
            {swap.loading() ? '读取中…' : '刷新'}
          </button>
        }
      >
        <Show when={swap.error()}>
          {(err) => (
            <ErrorState
              title="读取 Swap 信息失败"
              message={err().message}
              hint={err().hint ?? '请确认 kore 服务与系统设置插件正常，然后重试。'}
              code={err().code}
              onRetry={() => void swap.reload()}
            />
          )}
        </Show>
        <Show when={swap.loading() && !data() && !swap.error()}>
          <Loading label="正在读取 Swap 信息" />
        </Show>
        <Show when={data()}>
          {(value) => (
            <>
              <div class="sysconfig-stats">
                <Stat label="总量" value={formatBytes(value().total_bytes)} hint="所有已启用交换空间" />
                <Stat label="已用" value={formatBytes(value().used_bytes)} />
                <Stat
                  label="swappiness"
                  value={value().swappiness >= 0 ? String(value().swappiness) : '—'}
                  hint="0–100，越高越倾向换出"
                />
                <Stat label="单文件上限" value={formatBytes(value().max_file_bytes)} hint="插件允许创建的交换文件上限" />
              </div>
              <KvGrid
                rows={[
                  { label: '交换文件目录', value: dash(value().data_root), mono: true },
                  { label: '条目数', value: String((value().entries ?? []).length) },
                ]}
              />
              <h3 class="sysconfig-sub">当前 Swap 清单</h3>
              <Table
                columns={entryColumns}
                rows={value().entries ?? []}
                empty="当前没有启用的交换空间。"
              />
            </>
          )}
        </Show>
      </Panel>

      <Panel title="管理 Swap" description="对插件数据目录下已有的交换文件执行启用或停用。">
        <Show when={data()}>
          <FieldPath path={path()} disabled={!gate().available || write.busy()} onInput={setPath} />
          <div class="sysconfig-form-ops">
            <button
              type="button"
              class="btn btn-primary"
              disabled={!gate().available || write.busy()}
              title={gate().available ? undefined : gate().reason}
              onClick={() => submit('enable')}
            >
              {write.busy() ? '执行中…' : '启用 Swap'}
            </button>
            <button
              type="button"
              class="btn kore-btn-danger"
              disabled={!gate().available || write.busy()}
              title={gate().available ? undefined : gate().reason}
              onClick={() => submit('disable')}
            >
              停用 Swap
            </button>
            <span class="sysconfig-hint">路径必须在 {dash(data()?.data_root)} 内；停用前会二次确认。</span>
          </div>
          <BlockedNote gate={gate()} action="管理 Swap" />
          <Msg text={write.message()} tone={write.tone()} />
          <p class="sysconfig-caption">
            新建 / 删除交换文件需要 mkswap、fallocate 并写 fstab，本版本插件未开放；请在宿主终端完成创建后再回本页启用。
          </p>
        </Show>
        <Show when={!data() && !swap.loading() && !swap.error()}>
          <p class="sysconfig-hint">先读取 Swap 状态后才能管理。</p>
        </Show>
      </Panel>

      <ConfirmDialog
        open={pendingDisable() !== null}
        title="确认停用 Swap？"
        message={`将执行 swapoff ${pendingDisable() ?? ''}：正在使用交换空间的进程会被换回内存，系统可能短时变慢。`}
        detail="插件会回读 /proc/swaps 确认停用结果；失败会如实报错，不会伪装成功。"
        tone="danger"
        confirmText="停用"
        busy={write.busy()}
        onCancel={() => setPendingDisable(null)}
        onConfirm={() => {
          const target = pendingDisable()
          if (target) void doSwap('disable', target)
        }}
      />
    </>
  )
}

/** 交换文件路径输入（Field 的 id / aria 关联在视图内固定一份）。 */
function FieldPath(props: { path: string; disabled: boolean; onInput: (value: string) => void }) {
  return (
    <label class="field">
      <span class="field-label">交换文件路径</span>
      <input
        class="field-input"
        type="text"
        autocomplete="off"
        spellcheck={false}
        placeholder="/var/lib/kore/swap/swapfile"
        disabled={props.disabled}
        value={props.path}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <span class="field-help">只接受插件数据目录内的路径；相对路径会按数据目录解析。</span>
    </label>
  )
}
