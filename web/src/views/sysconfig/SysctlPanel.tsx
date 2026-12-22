// 内核参数分区：白名单参数清单 + 单参数编辑（运行时写入 / 持久化 drop-in）。
// 契约：sysctl.get → params / allowlist / persist_dir；sysctl.set {key,value}；
// sysctl.persist {items:[{key,value}]}。两者都受真实写闸门限制，不可用时禁用并给原因。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import ConfirmDialog from '../../components/ConfirmDialog'
import ErrorState from '../../components/ErrorState'
import Loading from '../../components/Loading'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { gateFor, sysApi } from './api'
import { dash } from './display'
import type { SectionProps, SysctlParam } from './types'
import { BlockedNote, Chip, KvGrid, Msg, Panel } from './ui'
import { createCall, onGeneration } from './useCall'
import { createWrite } from './useWrite'

/** 待确认的写操作：运行时写入或持久化。 */
interface SysctlPending {
  kind: 'set' | 'persist'
  key: string
  value: string
}

export default function SysctlPanel(props: SectionProps) {
  const sysctl = createCall((signal) => sysApi.sysctl({ signal }))
  const write = createWrite()
  const [selected, setSelected] = createSignal<SysctlParam | null>(null)
  const [draft, setDraft] = createSignal('')
  const [pending, setPending] = createSignal<SysctlPending | null>(null)

  onSettled(() => {
    void sysctl.reload()
  })
  onGeneration(
    () => props.generation,
    () => void sysctl.reload(),
  )
  // 数据刷新后关闭编辑区：旧对象已经过期，继续编辑会拿旧值覆盖新状态。
  createEffect(
    () => sysctl.data(),
    () => {
      setSelected(null)
      setDraft('')
    },
    { defer: true },
  )

  const setGate = () => gateFor(props.caps, 'sysconfig.sysctl.set', sysctl.data())
  const persistGate = () => gateFor(props.caps, 'sysconfig.sysctl.persist')

  function edit(param: SysctlParam): void {
    setSelected(param)
    setDraft(param.value)
    write.reset()
  }

  function ask(kind: 'set' | 'persist'): void {
    const param = selected()
    if (!param) return
    const value = draft().trim()
    if (!value) {
      write.note('请先填写新值。')
      return
    }
    if (kind === 'set' && value === param.value) {
      write.note('与当前值相同，无需提交。', '')
      return
    }
    setPending({ kind, key: param.key, value })
  }

  async function apply(target: SysctlPending): Promise<void> {
    const isSet = target.kind === 'set'
    await write.run(
      () =>
        isSet
          ? sysApi.setSysctl(target.key, target.value)
          : sysApi.persistSysctl([{ key: target.key, value: target.value }]),
      isSet
        ? `${target.key} 已写入运行时值 ${target.value}，插件已回读校验。`
        : `${target.key} 已持久化到 ${dash(sysctl.data()?.persist_dir)}（重启后仍生效）。`,
      () => sysctl.reload(),
    )
    setPending(null)
  }

  const columns: TableColumn<SysctlParam>[] = [
    { key: 'key', label: '参数', render: (row) => <span class="sysconfig-mono">{row.key}</span> },
    {
      key: 'value',
      label: '当前值',
      render: (row) => <span class="sysconfig-mono">{row.value || '—'}</span>,
    },
    {
      key: 'writable',
      label: '可写',
      render: (row) => <Chip tone={row.writable ? 'ok' : 'na'}>{row.writable ? '白名单' : '只读'}</Chip>,
    },
    { key: 'description', label: '说明' },
    {
      key: 'actions',
      label: '操作',
      render: (row) => (
        <button type="button" class="btn" disabled={!row.writable} onClick={() => edit(row)}>
          编辑
        </button>
      ),
    },
  ]

  const data = () => sysctl.data()

  return (
    <>
      <Panel
        title="内核参数"
        description="只展示插件白名单内的参数；危险参数（如 kernel.*）一律不可写"
        aside={
          <button type="button" class="btn btn-ghost" disabled={sysctl.loading()} onClick={() => void sysctl.reload()}>
            {sysctl.loading() ? '读取中…' : '刷新'}
          </button>
        }
      >
        <Show when={sysctl.error()}>
          {(err) => (
            <ErrorState
              title="读取内核参数失败"
              message={err().message}
              hint={err().hint ?? '请确认 kore 服务与系统设置插件正常，然后重试。'}
              code={err().code}
              onRetry={() => void sysctl.reload()}
            />
          )}
        </Show>
        <Show when={sysctl.loading() && !data() && !sysctl.error()}>
          <Loading label="正在读取内核参数" />
        </Show>
        <Show when={data()}>
          {(value) => (
            <>
              <KvGrid
                rows={[
                  { label: '持久化目录', value: dash(value().persist_dir), mono: true },
                  { label: '可写白名单', value: `${(value().allowlist ?? []).length} 项` },
                  { label: '已读参数', value: `${(value().params ?? []).length} 项` },
                ]}
              />
              <Table columns={columns} rows={value().params ?? []} empty="没有读到内核参数。" />
            </>
          )}
        </Show>
      </Panel>

      <Show when={selected()}>
        {(param) => (
          <Panel
            title={`编辑 ${param().key}`}
            description={param().description || '白名单参数'}
            aside={
              <button type="button" class="btn btn-ghost" onClick={() => setSelected(null)}>
                关闭
              </button>
            }
          >
            <KvGrid
              rows={[
                { label: '当前值', value: param().value || '—', mono: true },
                {
                  label: '持久化落点',
                  value: dash(param().persist_path ?? data()?.persist_dir),
                  mono: true,
                },
              ]}
            />
            <label class="field">
              <span class="field-label">新值</span>
              <input
                class="field-input"
                type="text"
                autocomplete="off"
                spellcheck={false}
                value={draft()}
                onInput={(event) => setDraft(event.currentTarget.value)}
              />
              <span class="field-help">先「应用」写运行时值；需要重启后仍生效再点「持久化」。</span>
            </label>
            <div class="sysconfig-form-ops">
              <button
                type="button"
                class="btn btn-primary"
                disabled={!setGate().available || write.busy()}
                title={setGate().available ? undefined : setGate().reason}
                onClick={() => ask('set')}
              >
                {write.busy() ? '执行中…' : '应用（运行时）'}
              </button>
              <button
                type="button"
                class="btn"
                disabled={!persistGate().available || write.busy()}
                title={persistGate().available ? undefined : persistGate().reason}
                onClick={() => ask('persist')}
              >
                持久化
              </button>
            </div>
            <BlockedNote gate={setGate()} action="应用内核参数" />
            <BlockedNote gate={persistGate()} action="持久化内核参数" />
            <Msg text={write.message()} tone={write.tone()} />
          </Panel>
        )}
      </Show>

      <ConfirmDialog
        open={pending() !== null}
        title={pending()?.kind === 'persist' ? '确认持久化内核参数？' : '确认修改内核参数？'}
        message={
          pending()
            ? `${pending()?.kind === 'persist' ? '写入 /etc/sysctl.d 持久化文件' : '立即写入运行时值'}：${pending()?.key} = ${pending()?.value}`
            : ''
        }
        detail={
          pending()?.kind === 'persist'
            ? '持久化文件在重启后生效；写错可能影响网络、资源上限等系统行为。'
            : '内核参数立即生效，写错可能影响网络、资源上限等系统行为；插件会回读校验，失败会如实报错。'
        }
        tone="danger"
        confirmText={pending()?.kind === 'persist' ? '确认持久化' : '确认应用'}
        busy={write.busy()}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          const target = pending()
          if (target) void apply(target)
        }}
      />
    </>
  )
}
