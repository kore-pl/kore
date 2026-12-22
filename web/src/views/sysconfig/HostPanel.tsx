// 主机名 / 时区分区：只读现状 + 写表单。
// 契约：hostname.get / hostname.set {hostname}、timezone.get / timezone.set {timezone}；
// 写操作按 capabilities.methods 与结果自带的 writable / blocked_reason 双重闸门判定。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import ErrorState from '../../components/ErrorState'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import { gateFor, sysApi } from './api'
import { dash, ntpText, ntpTone } from './display'
import type { SectionProps } from './types'
import { BlockedNote, Chip, KvGrid, Msg, Panel } from './ui'
import { createCall, onGeneration } from './useCall'
import { createWrite } from './useWrite'

export default function HostPanel(props: SectionProps) {
  const host = createCall((signal) => sysApi.hostname({ signal }))
  const tz = createCall((signal) => sysApi.timezone({ signal }))
  const hostWrite = createWrite()
  const tzWrite = createWrite()
  const [hostDraft, setHostDraft] = createSignal('')
  const [tzDraft, setTzDraft] = createSignal('')

  onSettled(() => {
    void host.reload()
    void tz.reload()
  })
  onGeneration(
    () => props.generation,
    () => {
      void host.reload()
      void tz.reload()
    },
  )
  // 数据（重新）加载后把草稿对齐到当前值；用户输入期间不重跑。
  createEffect(
    () => host.data(),
    (value) => {
      if (value) setHostDraft(value.hostname)
    },
    { defer: true },
  )
  createEffect(
    () => tz.data(),
    (value) => {
      if (value) setTzDraft(value.timezone)
    },
    { defer: true },
  )

  const hostGate = () => gateFor(props.caps, 'sysconfig.hostname.set', host.data())
  const tzGate = () => gateFor(props.caps, 'sysconfig.timezone.set', tz.data())
  // 当前时区若不在白名单里也要能显示/保持选中，否则下拉会静默跳到第一项。
  const timezoneOptions = (): string[] => {
    const value = tz.data()
    if (!value) return []
    const list = value.timezones ?? []
    return value.timezone && !list.includes(value.timezone) ? [value.timezone, ...list] : list
  }

  function submitHostname(): void {
    const value = hostDraft().trim()
    const current = host.data()?.hostname ?? ''
    if (!value) {
      hostWrite.note('请先填写新主机名，例如 web-01。')
      return
    }
    if (value === current) {
      hostWrite.note('与当前主机名相同，无需提交。', '')
      return
    }
    if (/\s/.test(value)) {
      hostWrite.note('主机名不能包含空格。')
      return
    }
    if (value.length > 64) {
      hostWrite.note('主机名不能超过 64 个字符。')
      return
    }
    if (value.includes('.')) {
      hostWrite.note('静态主机名不能含点；要设完整域名请在宿主终端使用 hostnamectl --static。')
      return
    }
    void hostWrite.run(
      () => sysApi.setHostname(value),
      (result) => `主机名已改为 ${result.observed.hostname ?? value}，插件已回读校验。`,
      () => host.reload(),
    )
  }

  function submitTimezone(): void {
    const value = tzDraft()
    const current = tz.data()?.timezone ?? ''
    if (!value) {
      tzWrite.note('请先从列表选择时区。')
      return
    }
    if (value === current) {
      tzWrite.note('与当前时区相同，无需提交。', '')
      return
    }
    void tzWrite.run(
      () => sysApi.setTimezone(value),
      (result) => `时区已改为 ${result.observed.timezone ?? value}，插件已回读校验。`,
      () => tz.reload(),
    )
  }

  return (
    <div class="sysconfig-grid-2">
      <Panel title="主机名" description="主机名是这台机器在网络里的名字（最长 64 字符，不含点）。">
        <Show when={host.error()}>
          {(err) => (
            <ErrorState
              compact
              title="读取主机名失败"
              message={err().message}
              code={err().code}
              onRetry={() => void host.reload()}
            />
          )}
        </Show>
        <Show when={host.loading() && !host.data() && !host.error()}>
          <Loading label="正在读取主机名" />
        </Show>
        <Show when={host.data()}>
          {(data) => (
            <>
              <KvGrid
                rows={[
                  { label: '当前主机名', value: dash(data().hostname), mono: true },
                  { label: 'FQDN', value: dash(data().fqdn), mono: true },
                ]}
              />
              <Field
                label="新主机名"
                help="只允许字母、数字、连字符与下划线；不能含点和空格。"
                id="sysconfig-hostname-input"
              >
                {(control) => (
                  <input
                    {...control}
                    class="field-input"
                    type="text"
                    maxlength={64}
                    placeholder="例如 web-01"
                    autocomplete="off"
                    spellcheck={false}
                    disabled={!hostGate().available || hostWrite.busy()}
                    value={hostDraft()}
                    onInput={(event) => setHostDraft(event.currentTarget.value)}
                  />
                )}
              </Field>
              <div class="sysconfig-form-ops">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!hostGate().available || hostWrite.busy()}
                  title={hostGate().available ? undefined : hostGate().reason}
                  onClick={submitHostname}
                >
                  {hostWrite.busy() ? '正在修改…' : '修改主机名'}
                </button>
                <span class="sysconfig-hint">改完由插件回读 /proc/sys/kernel/hostname 校验。</span>
              </div>
              <BlockedNote gate={hostGate()} action="修改主机名" />
              <Msg text={hostWrite.message()} tone={hostWrite.tone()} />
            </>
          )}
        </Show>
      </Panel>

      <Panel title="时区" description="时区与 NTP 同步状态；修改会影响系统日志与计划任务的时间。">
        <Show when={tz.error()}>
          {(err) => (
            <ErrorState
              compact
              title="读取时区失败"
              message={err().message}
              code={err().code}
              onRetry={() => void tz.reload()}
            />
          )}
        </Show>
        <Show when={tz.loading() && !tz.data() && !tz.error()}>
          <Loading label="正在读取时区" />
        </Show>
        <Show when={tz.data()}>
          {(data) => (
            <>
              <KvGrid
                rows={[
                  { label: '当前时区', value: dash(data().timezone), mono: true },
                  { label: '本地时间', value: dash(data().local_time), mono: true },
                  { label: 'UTC 偏移', value: dash(data().utc_offset), mono: true },
                  {
                    label: 'NTP',
                    value: (
                      <>
                        <Chip tone={ntpTone(data().ntp_synchronized)}>{ntpText(data().ntp_synchronized)}</Chip>
                        <Show when={data().ntp_service}>
                          <span class="sysconfig-inline-note"> · {data().ntp_service}</span>
                        </Show>
                      </>
                    ),
                  },
                ]}
              />
              <Field label="新时区" help="只列出插件白名单内的 IANA 时区，避免手打错。" id="sysconfig-timezone-select">
                {(control) => (
                  <select
                    {...control}
                    class="field-input"
                    disabled={!tzGate().available || tzWrite.busy()}
                    value={tzDraft()}
                    onChange={(event) => setTzDraft(event.currentTarget.value)}
                  >
                    <Show when={!tzDraft()}>
                      <option value="">请选择时区</option>
                    </Show>
                    <For each={timezoneOptions()}>
                      {(zone) => <option value={zone}>{zone}</option>}
                    </For>
                  </select>
                )}
              </Field>
              <div class="sysconfig-form-ops">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={!tzGate().available || tzWrite.busy()}
                  title={tzGate().available ? undefined : tzGate().reason}
                  onClick={submitTimezone}
                >
                  {tzWrite.busy() ? '正在修改…' : '修改时区'}
                </button>
                <span class="sysconfig-hint">改完由插件回读当前时区校验。</span>
              </div>
              <BlockedNote gate={tzGate()} action="修改时区" />
              <Msg text={tzWrite.message()} tone={tzWrite.tone()} />
            </>
          )}
        </Show>
      </Panel>
    </div>
  )
}
