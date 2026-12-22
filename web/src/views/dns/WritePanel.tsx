// 增删记录：BIND9 RFC 2136 动态更新（零 root；需一次性配好 TSIG 密钥）。
// 先本地校验形状，再二次确认，最后调用；结果以插件回读（verified / rolled_back）为准。
import { For, Show, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import { ConfirmDialog, Field } from '../../components'
import { WRITE_TYPES, WRITE_VALUE_HINT, TYPE_HINT, call } from './api'
import type { RecordWriteResult, WriteSeed } from './types'
import { Callout, Panel } from './ui'

type Op = 'add' | 'update' | 'delete'

interface PendingWrite {
  op: Op
  zone: string
  name: string
  type: string
  value: string
  oldValue: string
  ttl: number
}

const OP_LABEL: Record<Op, string> = { add: '新增', update: '修改', delete: '删除' }

export default function WritePanel(props: { seed: WriteSeed | null }) {
  const [mode, setMode] = createSignal<Op>(() => props.seed?.op ?? 'add')
  const [zone, setZone] = createSignal(() => props.seed?.zone ?? '')
  const [name, setName] = createSignal(() => props.seed?.name ?? '')
  const [type, setType] = createSignal(() => props.seed?.type ?? 'A')
  const [value, setValue] = createSignal(() => props.seed?.value ?? '')
  const [oldValue, setOldValue] = createSignal(() => props.seed?.value ?? '')
  const [ttl, setTtl] = createSignal(() => String(props.seed?.ttl ?? 300))
  const [pending, setPending] = createSignal<PendingWrite | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'' | 'ok' | 'fail'>('')

  const valueHint = () => WRITE_VALUE_HINT[type()] ?? '请按所选类型填写记录值'

  function fail(text: string): void {
    setMessage(text)
    setTone('fail')
  }

  function submit(override?: Op): void {
    if (busy()) return
    const op = override ?? mode()
    const zoneValue = zone().trim().replace(/^\.+/, '').toLowerCase()
    const nameValue = name().trim().replace(/^\.+/, '').toLowerCase()
    if (!zoneValue || !/^[a-z0-9._-]+$/.test(zoneValue)) {
      fail('请填区域名（例如 example.com，可在「区域与记录」里点「查看记录」自动核对）。')
      return
    }
    if (!nameValue || !/^[a-z0-9._*-]+$/.test(nameValue)) {
      fail('请填完整记录名（例如 www.example.com，只能含小写字母、数字、点、连字符、星号）。')
      return
    }
    if (nameValue !== zoneValue && !nameValue.endsWith(`.${zoneValue}`)) {
      fail(`记录名必须属于区域 ${zoneValue}：请以 .${zoneValue} 结尾，或等于区域名本身。`)
      return
    }
    if (op !== 'delete' && !value().trim()) {
      fail(`请填记录值：${valueHint()}`)
      return
    }
    const ttlValue = Number.parseInt(ttl(), 10)
    setMessage('')
    setTone('')
    setPending({
      op,
      zone: zoneValue,
      name: nameValue,
      type: type(),
      value: value().trim(),
      oldValue: oldValue().trim(),
      ttl: Number.isFinite(ttlValue) && ttlValue >= 0 ? ttlValue : 0,
    })
  }

  async function doWrite(target: PendingWrite): Promise<void> {
    if (busy()) return
    const method = target.op === 'add' ? 'record.add' : target.op === 'update' ? 'record.update' : 'record.delete'
    const params: Record<string, unknown> = { zone: target.zone, name: target.name, type: target.type }
    if (target.op !== 'delete') params.value = target.value
    if (target.op === 'update' && target.oldValue) params.old_value = target.oldValue
    if (target.op !== 'delete' && target.ttl > 0) params.ttl = target.ttl
    setBusy(true)
    setPending(null)
    setMessage(`正在${target.op === 'delete' ? '删除' : '写入'} ${target.type} ${target.name}…`)
    setTone('')
    try {
      const result = await call<RecordWriteResult>(method, params)
      const extra: string[] = []
      if (!result.changed) extra.push('目标已是该值（未重复写入）')
      if (result.verified) extra.push(`已回读确认生效${result.verified_by ? `（${result.verified_by}）` : ''}`)
      if (result.rolled_back) extra.push('校验失败已自动回滚，请到「区域与记录」核对')
      if (result.reload_required) extra.push('需要重载服务才生效')
      setMessage(
        `已${target.op === 'delete' ? '删除' : '写入'}记录 ${target.type} ${target.name}` +
          (extra.length ? `（${extra.join('；')}）` : '') +
          `。通道：${result.channel || '—'} · 权威服务器：${result.server || '—'}:${result.port || '—'}`,
      )
      setTone(result.rolled_back ? 'fail' : 'ok')
    } catch (err) {
      const apiError = toApiError(err)
      setMessage(
        `${target.op === 'delete' ? '删除' : '写入'}失败：${apiError.message}` +
          (apiError.hint ? `。${apiError.hint}` : '') +
          ' 修好后到「区域与记录」核对。',
      )
      setTone('fail')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="增删记录" meta={<span>BIND9 动态更新 · 立即生效 · 无需 reload</span>}>
      <div class="dns-write-grid">
        <Field label="区域" help="例如 example.com；可从「区域与记录」自动核对。" required>
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              placeholder="example.com"
              value={zone()}
              onInput={(event) => setZone(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label="记录名" help="完整名字，例如 www.example.com。" required>
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              placeholder="www.example.com"
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label="类型">
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={type()}
              onChange={(event) => setType(event.currentTarget.value)}
            >
              <For each={WRITE_TYPES}>
                {(item) => (
                  <option value={item}>
                    {item} · {TYPE_HINT[item] ?? item}
                  </option>
                )}
              </For>
            </select>
          )}
        </Field>
        <Show when={mode() !== 'delete'}>
          <Field label="记录值" help={valueHint()} required>
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                value={value()}
                onInput={(event) => setValue(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>
        <Show when={mode() === 'update'}>
          <Field label="旧值（可选）" help="作为前置条件：不一致时后端返回冲突，不会盲改。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                autocomplete="off"
                value={oldValue()}
                onInput={(event) => setOldValue(event.currentTarget.value)}
              />
            )}
          </Field>
        </Show>
        <Field label="TTL（秒，0=默认）">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="number"
              min="0"
              max="86400"
              value={ttl()}
              onInput={(event) => setTtl(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field label="操作">
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={mode()}
              onChange={(event) => setMode(event.currentTarget.value as Op)}
            >
              <option value="add">新增记录</option>
              <option value="update">修改记录</option>
              <option value="delete">删除记录</option>
            </select>
          )}
        </Field>
      </div>

      <div class="dns-form-ops">
        <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => submit()}>
          {busy() ? '正在写入…' : mode() === 'delete' ? '删除记录' : mode() === 'update' ? '保存修改' : '新增记录'}
        </button>
        <button
          type="button"
          class="btn btn-ghost"
          disabled={busy()}
          onClick={() => {
            setMode('delete')
            submit('delete')
          }}
        >
          直接删除
        </button>
        <Show when={message()}>
          <span class={['dns-msg', { 'is-ok': tone() === 'ok', 'is-fail': tone() === 'fail' }]} role="status">
            {message()}
          </span>
        </Show>
      </div>

      <Callout tone="info" title="首次使用需一次性配置">
        <p>
          bind9 区域开启 allow-update，生成 TSIG 密钥并让 kore 用户可读，然后在插件设置里填上密钥路径与权威服务器。
          写入不经 root、不改区域文件；失败会自动回滚。
        </p>
        <a class="dns-link" href="#/store/plugins">
          打开插件管理里的 DNS 设置
        </a>
      </Callout>

      <Show when={pending()}>
        {(target) => (
          <ConfirmDialog
            open={true}
            title={`确认${OP_LABEL[target().op]}记录？`}
            message={`${target().type} ${target().name}${
              target().op === 'delete' ? '' : ` → ${target().value}`
            }（区域 ${target().zone}）`}
            detail="删除 / 覆盖已有值不可直接撤销，确认无误后再点。写入会先校验后回读，失败自动回滚。"
            tone={target().op === 'delete' ? 'danger' : 'default'}
            confirmText="确认写入"
            busy={busy()}
            onCancel={() => setPending(null)}
            onConfirm={() => {
              const current = pending()
              if (current) void doWrite(current)
            }}
          />
        )}
      </Show>
    </Panel>
  )
}
