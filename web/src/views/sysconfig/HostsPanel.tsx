// hosts 分区：/etc/hosts 只读视图（含受控块标记）+ 受控块编辑。
// 契约：hosts.get → entries / total / managed_count / raw / truncated / path；
// hosts.set {entries:[{ip,hostnames}]} 只替换 "# >>> kore-sysconfig >>> … # <<<" 之间的内容，
// 最多 32 条、不支持行内注释（内核 hosts.lines.v1）。写前二次确认，写后插件回读校验。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import ConfirmDialog from '../../components/ConfirmDialog'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { gateFor, sysApi } from './api'
import { dash } from './display'
import type { HostsEntry, HostsWriteEntry, SectionProps } from './types'
import { BlockedNote, Chip, KvGrid, Msg, Panel } from './ui'
import { createCall, onGeneration } from './useCall'
import { createWrite } from './useWrite'

/** 编辑行：受控输入，提交时才拼成 HostsWriteEntry（不含行内注释）。 */
interface HostRow {
  ip: string
  hostnames: string
}

const entryColumns: TableColumn<HostsEntry>[] = [
  { key: 'line', label: '#', align: 'right' },
  { key: 'ip', label: 'IP', render: (row) => <span class="sysconfig-mono">{row.ip}</span> },
  { key: 'hostnames', label: '主机名', render: (row) => (row.hostnames ?? []).join(' ') || '—' },
  { key: 'comment', label: '注释', render: (row) => row.comment || '—' },
  {
    key: 'managed',
    label: '来源',
    render: (row) => <Chip tone={row.managed ? 'info' : 'na'}>{row.managed ? '受控块' : '系统其它行'}</Chip>,
  },
]

/** 轻量 IP 形状检查（真正的合法性由插件用 net.ParseIP 判定）。 */
function looksLikeIp(value: string): boolean {
  if (!value) return false
  if (value.includes(':')) return /^[0-9A-Fa-f:.]+$/.test(value) && value.split(':').length >= 3
  const parts = value.split('.')
  return (
    parts.length === 4 &&
    parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  )
}

export default function HostsPanel(props: SectionProps) {
  const hosts = createCall((signal) => sysApi.hosts({ signal }))
  const write = createWrite()
  const [rows, setRows] = createSignal<HostRow[]>([])
  const [pending, setPending] = createSignal<HostsWriteEntry[] | null>(null)

  onSettled(() => {
    void hosts.reload()
  })
  onGeneration(
    () => props.generation,
    () => void hosts.reload(),
  )
  // 从服务端受控块回填编辑区；写成功后 reload 会再对齐一次。
  createEffect(
    () => hosts.data(),
    (value) => {
      if (!value) return
      setRows(
        (value.entries ?? [])
          .filter((entry) => entry.managed)
          .map((entry) => ({ ip: entry.ip, hostnames: (entry.hostnames ?? []).join(' ') })),
      )
    },
    { defer: true },
  )

  const gate = () => gateFor(props.caps, 'sysconfig.hosts.set', hosts.data())

  function addRow(): void {
    setRows((list) => [...list, { ip: '', hostnames: '' }])
  }

  function removeRow(target: HostRow): void {
    setRows((list) => list.filter((row) => row !== target))
  }

  function collect(): HostsWriteEntry[] | string {
    const filled = rows().filter((row) => row.ip.trim() || row.hostnames.trim())
    if (filled.length === 0) {
      return '受控块会被整体替换，至少保留一条条目；不想改就离开本页即可。'
    }
    if (filled.length > 32) {
      return `受控块单次最多 32 条，当前 ${filled.length} 条，请先删掉多余行。`
    }
    const out: HostsWriteEntry[] = []
    for (const [index, row] of filled.entries()) {
      const position = `第 ${index + 1} 条：`
      const ip = row.ip.trim()
      const hostnames = row.hostnames.split(/[\s,]+/).filter(Boolean)
      if (!looksLikeIp(ip)) return `${position}IP 地址不合法（${ip || '空'}）。`
      if (hostnames.length === 0) return `${position}至少填一个主机名。`
      if (hostnames.length > 32) return `${position}单条最多绑定 32 个主机名。`
      for (const name of hostnames) {
        if (!/^[A-Za-z0-9.-]+$/.test(name)) {
          return `${position}主机名 ${name} 只能含字母、数字、点和连字符（下划线会被内核拒绝）。`
        }
      }
      out.push({ ip, hostnames })
    }
    return out
  }

  function submit(): void {
    const result = collect()
    if (typeof result === 'string') {
      write.note(result)
      return
    }
    setPending(result)
  }

  async function apply(entries: HostsWriteEntry[]): Promise<void> {
    await write.run(
      () => sysApi.setHosts(entries),
      (receipt) =>
        `已把 ${receipt.observed.entries ?? entries.length} 条写入 ${receipt.observed.path ?? '/etc/hosts'} 的受控块，插件已回读校验。`,
      () => hosts.reload(),
    )
    setPending(null)
  }

  const data = () => hosts.data()

  return (
    <>
      <Panel
        title="/etc/hosts"
        description="系统的主机名解析表；kore 只改受控块，不碰你的其它行"
        aside={
          <button type="button" class="btn btn-ghost" disabled={hosts.loading()} onClick={() => void hosts.reload()}>
            {hosts.loading() ? '读取中…' : '刷新'}
          </button>
        }
      >
        <Show when={hosts.error()}>
          {(err) => (
            <ErrorState
              title="读取 hosts 失败"
              message={err().message}
              hint={err().hint ?? '请确认 kore 服务与系统设置插件正常，然后重试。'}
              code={err().code}
              onRetry={() => void hosts.reload()}
            />
          )}
        </Show>
        <Show when={hosts.loading() && !data() && !hosts.error()}>
          <Loading label="正在读取 hosts" />
        </Show>
        <Show when={data()}>
          {(value) => (
            <>
              <KvGrid
                rows={[
                  { label: '路径', value: dash(value().path), mono: true },
                  { label: '条目数', value: String(value().total) },
                  { label: '受控块条目', value: String(value().managed_count) },
                ]}
              />
              <Table columns={entryColumns} rows={value().entries ?? []} empty="hosts 里没有任何条目。" />
              <details class="sysconfig-details">
                <summary>查看文件原文（只读）{value().truncated ? ' · 已截断' : ''}</summary>
                <Show when={value().truncated}>
                  <p class="sysconfig-hint">原文过长被截断，编辑受控块请用下方表单而不是原文。</p>
                </Show>
                <pre class="sysconfig-raw">{value().raw || '# （文件为空）'}</pre>
              </details>
            </>
          )}
        </Show>
      </Panel>

      <Panel title="编辑受控块" description="只替换 kore 管理的块；提交前二次确认，写入后回读校验。">
        <Show when={data()}>
          <div class="sysconfig-editor">
            <div class="sysconfig-editor-head">
              <span class="sysconfig-editor-count">
                {rows().length} / 32 条
              </span>
              <button type="button" class="btn" onClick={addRow} disabled={rows().length >= 32}>
                添加条目
              </button>
            </div>
            <Show
              when={rows().length > 0}
              fallback={
                <p class="sysconfig-hint">
                  受控块当前为空。点「添加条目」填第一条 IP 与主机名，提交后会在 /etc/hosts 里创建受控块。
                </p>
              }
            >
              <div class="sysconfig-host-rows">
                <For each={rows()}>
                  {(row) => (
                    <div class="sysconfig-host-row">
                      <input
                        class="field-input sysconfig-host-ip"
                        type="text"
                        inputmode="text"
                        aria-label="IP 地址"
                        autocomplete="off"
                        spellcheck={false}
                        placeholder="IP，如 192.0.2.10"
                        value={row.ip}
                        onInput={(event) => {
                          row.ip = event.currentTarget.value
                        }}
                      />
                      <input
                        class="field-input"
                        type="text"
                        autocomplete="off"
                        spellcheck={false}
                        aria-label="主机名（空格分隔）"
                        placeholder="主机名，空格分隔，如 web-01 web"
                        value={row.hostnames}
                        onInput={(event) => {
                          row.hostnames = event.currentTarget.value
                        }}
                      />
                      <button type="button" class="btn" onClick={() => removeRow(row)}>
                        移除
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
            <div class="sysconfig-form-ops">
              <button
                type="button"
                class="btn btn-primary"
                disabled={!gate().available || write.busy() || rows().length === 0}
                title={gate().available ? undefined : gate().reason}
                onClick={submit}
              >
                {write.busy() ? '写入中…' : '写入受控块'}
              </button>
              <span class="sysconfig-hint">不支持行内注释；主机名只能用字母、数字、点和连字符。</span>
            </div>
            <BlockedNote gate={gate()} action="编辑受控块" />
            <Msg text={write.message()} tone={write.tone()} />
          </div>
        </Show>
      </Panel>

      <ConfirmDialog
        open={pending() !== null}
        title="确认替换受控块？"
        message={`将把 /etc/hosts 中 kore 受控块整体替换为 ${pending()?.length ?? 0} 条条目。`}
        detail="块外的其它行不受影响；写入后插件会回读校验，失败会如实报错。"
        tone="danger"
        confirmText="确认写入"
        busy={write.busy()}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const entries = pending()
          if (entries) void apply(entries)
        }}
      />
    </>
  )
}
