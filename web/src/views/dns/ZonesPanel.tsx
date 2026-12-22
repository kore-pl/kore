// 区域与记录：区域列表（dns.zones）→ 选中区域的记录（dns.records）。
// 每条可写记录带「改值 / 删除」快捷入口，点了把表单预填好跳到「增删记录」。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ErrorState, Loading, Table } from '../../components'
import type { TableColumn } from '../../components'
import { WRITE_TYPES, call, engineLabel } from './api'
import type { DnsRecord, RecordsResult, WriteSeed, ZoneEntry, ZonesResult } from './types'
import { Callout, Chip, Panel } from './ui'

export default function ZonesPanel(props: { refreshTick: number; onEdit: (seed: WriteSeed) => void }) {
  const [zones, setZones] = createSignal<ZonesResult | null>(null)
  const [zonesError, setZonesError] = createSignal<ApiError | null>(null)
  const [zonesLoading, setZonesLoading] = createSignal(true)
  const [activeZone, setActiveZone] = createSignal('')
  const [records, setRecords] = createSignal<RecordsResult | null>(null)
  const [recordsError, setRecordsError] = createSignal<ApiError | null>(null)
  const [recordsLoading, setRecordsLoading] = createSignal(false)

  let zonesController: AbortController | null = null
  let recordsController: AbortController | null = null
  let disposed = false

  async function loadZones(): Promise<void> {
    zonesController?.abort()
    const ctrl = new AbortController()
    zonesController = ctrl
    setZonesLoading(true)
    try {
      const result = await call<ZonesResult>('zones', {}, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setZones(result)
      setZonesError(null)
      const first = result.zones?.find((zone) => zone.readable)
      if (!activeZone() && first) void selectZone(first.name)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setZonesError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setZonesLoading(false)
    }
  }

  async function loadRecords(zone: string): Promise<void> {
    recordsController?.abort()
    const ctrl = new AbortController()
    recordsController = ctrl
    setRecordsLoading(true)
    setRecords(null)
    setRecordsError(null)
    try {
      const result = await call<RecordsResult>('records', { zone }, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setRecords(result)
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setRecordsError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setRecordsLoading(false)
    }
  }

  function selectZone(zone: string): void {
    if (activeZone() === zone) return
    setActiveZone(zone)
    void loadRecords(zone)
  }

  onSettled(() => {
    void loadZones()
    return () => {
      disposed = true
      zonesController?.abort()
      recordsController?.abort()
    }
  })

  createEffect(
    () => props.refreshTick,
    () => {
      void loadZones()
      if (activeZone()) void loadRecords(activeZone())
    },
    { defer: true },
  )

  const zoneColumns = (): TableColumn<ZoneEntry>[] => [
    { key: 'name', label: '区域', class: 'dns-mono' },
    { key: 'type', label: '类型' },
    {
      key: 'records_count',
      label: '记录数',
      align: 'right',
      render: (zone) => (zone.readable ? String(zone.records_count ?? 0) : '读不到'),
    },
    { key: 'engine', label: '所属引擎', render: (zone) => engineLabel(zone.engine) },
    {
      key: 'ops',
      label: '操作',
      render: (zone) => (
        <button
          type="button"
          class="btn btn-ghost dns-row-btn"
          disabled={activeZone() === zone.name}
          onClick={() => selectZone(zone.name)}
        >
          {activeZone() === zone.name ? '已展开' : '查看记录'}
        </button>
      ),
    },
  ]

  const recordColumns = (): TableColumn<DnsRecord>[] => [
    { key: 'type', label: '类型', class: 'dns-mono' },
    { key: 'name', label: '名称', class: 'dns-mono' },
    { key: 'ttl', label: 'TTL', align: 'right', render: (item) => `${item.ttl || 0} 秒` },
    { key: 'value', label: '值', class: 'dns-mono' },
    {
      key: 'ops',
      label: '操作',
      render: (item) => {
        const writable = WRITE_TYPES.includes(item.type)
        if (!writable) return <span class="dns-hint">结构记录，不可写</span>
        const seed = (op: 'update' | 'delete'): WriteSeed => ({
          op,
          zone: activeZone(),
          name: item.name,
          type: item.type,
          value: item.value,
          ttl: item.ttl,
        })
        return (
          <div class="dns-row-ops">
            <button type="button" class="btn btn-ghost dns-row-btn" onClick={() => props.onEdit(seed('update'))}>
              改值
            </button>
            <button type="button" class="btn btn-ghost dns-row-btn" onClick={() => props.onEdit(seed('delete'))}>
              删除
            </button>
          </div>
        )
      },
    },
  ]

  return (
    <Panel
      title="区域与记录"
      meta={
        <span>
          {zones() ? `${zones()?.zones?.length ?? 0} 个区域` : '正在读取…'}
          {activeZone() ? ` · 当前 ${activeZone()}` : ''}
        </span>
      }
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void loadZones()} disabled={zonesLoading()}>
          {zonesLoading() ? '正在读取…' : '刷新'}
        </button>
      }
    >
      <Switch>
        <Match when={zonesError()}>
          {(err) => (
            <ErrorState
              title="读取区域列表失败"
              message={err().message}
              hint={
                err().hint ??
                (err().code === 'E_NEED_ROOT'
                  ? '区域文件需要 root 权限才能读取：请让管理员调整文件权限，或以具备权限的方式运行 kore。面板不会伪造区域数据。'
                  : '请确认 DNS 插件已启用、插件设置里的区域文件路径正确，然后重试。')
              }
              code={err().code}
              onRetry={() => void loadZones()}
            />
          )}
        </Match>
        <Match when={!zones() && zonesLoading()}>
          <Loading label="正在读取区域列表" />
        </Match>
        <Match when={zones()}>
          {(result) => (
            <>
              <Show when={result().error_code}>
                <Callout tone="warn" title="部分区域读不到">
                  <p>插件返回状态码 {result().error_code}。已能读到的区域照常列出，读不到的标「读不到」。</p>
                  <Show when={result().hint}>
                    <p>怎么办：{result().hint}</p>
                  </Show>
                </Callout>
              </Show>
              <Show when={result().warnings?.length}>
                <Callout tone="warn" title="区域解析告警">
                  <ul class="dns-list">
                    {result().warnings?.slice(0, 4).map((warning) => (
                      <li>{warning}</li>
                    ))}
                  </ul>
                </Callout>
              </Show>
              <Show
                when={(result().zones?.length ?? 0) > 0}
                fallback={
                  <div class="dns-empty-block">
                    <p class="dns-empty-title">没有读到任何区域</p>
                    <p class="dns-hint">
                      systemd-resolved 不存区域表（只做转发），要托管区域请装 BIND9 或 dnsmasq；
                      已装但仍为空时，检查插件设置里的区域文件路径。
                    </p>
                    <a class="btn btn-primary" href="#/store/plugins">
                      检查插件设置
                    </a>
                  </div>
                }
              >
                <Table
                  columns={zoneColumns()}
                  rows={result().zones ?? []}
                  caption="DNS 区域（按名称排序）"
                  empty={<span class="kore-table-empty-text">没有区域。</span>}
                />
              </Show>

              <section class="dns-records" aria-label="区域记录">
                <div class="dns-records-head">
                  <h3 class="dns-records-title">区域记录{activeZone() ? ` · ${activeZone()}` : ''}</h3>
                  <Show when={records()?.engine}>
                    <Chip tone="na">引擎 {engineLabel(records()?.engine ?? '')}</Chip>
                  </Show>
                  <Show when={records()?.truncated}>
                    <Chip tone="warn">已截断（单次上限 500 条）</Chip>
                  </Show>
                </div>

                <Show when={!activeZone()}>
                  <p class="dns-hint">先在上面的区域表里点「查看记录」，这里会列出该区域的记录。</p>
                </Show>

                <Show when={activeZone() && recordsLoading()}>
                  <Loading label={`正在读取 ${activeZone()} 的记录`} />
                </Show>

                <Show when={recordsError()}>
                  {(err) => (
                    <ErrorState
                      title="读取记录失败"
                      message={err().message}
                      hint={err().hint ?? '请重试；反复失败时检查区域文件路径与读取权限。'}
                      code={err().code}
                      onRetry={() => void loadRecords(activeZone())}
                      retryText="重试"
                    />
                  )}
                </Show>

                <Show when={records()}>
                  {(result) => (
                    <>
                      <Show when={result().file}>
                        <p class="dns-hint dns-file">区域文件：{result().file}</p>
                      </Show>
                      <Show
                        when={(result().records?.length ?? 0) > 0}
                        fallback={
                          <p class="dns-hint">
                            这个区域里没有读到记录。区域文件可能只有 SOA/NS，或路径配置不对。
                          </p>
                        }
                      >
                        <Table
                          columns={recordColumns()}
                          rows={result().records ?? []}
                          caption={`${result().zone} 的记录（${result().count}/${result().total}）`}
                        />
                        <p class="dns-hint">
                          点记录上的「改值 / 删除」会把表单预填好并跳到「增删记录」；写入走动态更新，立即生效。
                        </p>
                      </Show>
                    </>
                  )}
                </Show>
              </section>
            </>
          )}
        </Match>
      </Switch>
    </Panel>
  )
}
