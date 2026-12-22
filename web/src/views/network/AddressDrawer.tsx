// 配置网卡地址抽屉：地址 / 网关 / DNS → 后端权威校验 → 生成执行计划。
// 高风险（管理网卡或判不出管理网卡）时必须显式勾选风险确认，才提交 confirm 令牌。
import { Show, createSignal } from 'solid-js'
import { toApiError } from '../../api/client'
import { Drawer, Field } from '../../components'
import { call } from './api'
import type { Iface, ValidateResult, WriteResult } from './types'
import { Callout, Chip, KvGrid } from './ui'

interface FormError {
  message: string
  hint?: string
  code?: string
}

export interface AddressDrawerProps {
  iface: Iface
  managementIface: string
  managementSource: string
  onClose: () => void
  onPlan: (result: WriteResult) => void
}

export default function AddressDrawer(props: AddressDrawerProps) {
  const [address, setAddress] = createSignal(() => props.iface.ipv4[0] ?? '')
  const [gateway, setGateway] = createSignal(() => props.iface.gateway ?? '')
  const [dns, setDns] = createSignal('')
  const [confirmed, setConfirmed] = createSignal(false)
  const [busy, setBusy] = createSignal(false)
  const [formError, setFormError] = createSignal<FormError | null>(null)

  // 管理网卡确定时是高风险；判不出管理网卡时后端要求 force + confirm（更高风险）。
  const managementKnown = () => props.managementIface !== ''
  const isManagement = () => props.iface.management
  const risky = () => isManagement() || !managementKnown()

  function fail(err: unknown): void {
    const apiError = toApiError(err)
    setFormError({
      message: apiError.message || '操作失败',
      hint: apiError.hint,
      code: apiError.code === 'E_UNKNOWN' ? undefined : apiError.code,
    })
  }

  async function submit(): Promise<void> {
    if (busy()) return
    const rawAddress = address().trim()
    if (!rawAddress) {
      setFormError({ message: '请填写 IP 地址（含前缀，如 192.168.1.50/24）。' })
      return
    }
    if (risky() && !confirmed()) {
      setFormError({
        message: '改这张网卡可能切断当前管理连接，请先勾选下方的风险确认。',
      })
      return
    }
    setBusy(true)
    setFormError(null)
    try {
      const validated = await call<ValidateResult>('validate', { kind: 'cidr', value: rawAddress })
      const normalized = validated.normalized || rawAddress
      const gatewayValue = gateway().trim()
      if (gatewayValue) {
        const gatewayCheck = await call<ValidateResult>('validate', {
          kind: 'gateway',
          value: gatewayValue,
          address: normalized,
        })
        if (gatewayCheck.same_subnet === false) {
          throw new Error(`网关 ${gatewayValue} 与地址 ${normalized} 不在同一网段，这样配置后该网卡不可达。`)
        }
      }
      const dnsList = dns()
        .split(/[,\s]+/)
        .filter(Boolean)
      if (dnsList.length > 0) {
        await call<ValidateResult>('validate', { kind: 'dns', value: dnsList.join(' '), values: dnsList })
      }
      const params: Record<string, unknown> = { iface: props.iface.name, address: normalized }
      if (gatewayValue) params.gateway = gatewayValue
      if (dnsList.length > 0) params.dns = dnsList
      if (risky()) {
        params.confirm = 'ui-confirm'
        if (!managementKnown()) params.force = true
      }
      const result = await call<WriteResult>('ifaceSet', params)
      setBusy(false)
      props.onPlan(result)
      props.onClose()
    } catch (err) {
      fail(err)
      setBusy(false)
    }
  }

  return (
    <Drawer
      open={true}
      title={`配置网卡地址 · ${props.iface.name}`}
      size="md"
      class="net-drawer-shell"
      onClose={() => {
        if (!busy()) props.onClose()
      }}
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={() => props.onClose()}>
            取消
          </button>
          <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
            {busy() ? '正在生成…' : '生成配置计划'}
          </button>
        </>
      }
    >
      <div class="net-drawer-body">
        <Callout tone="info" title="这里只生成执行计划">
          <p>计划包含原值、新值、备份、应用、回读校验与回滚命令；不会自动修改网络。</p>
        </Callout>

        <KvGrid
          rows={[
            { label: 'MAC', value: props.iface.mac || '—', mono: true },
            { label: '当前 IPv4', value: props.iface.ipv4.join('、') || '—', mono: true },
            { label: '当前 IPv6', value: props.iface.ipv6.join('、') || '—', mono: true },
            { label: '当前网关', value: props.iface.gateway || '—', mono: true },
          ]}
        />

        <Field label="IP 地址（含前缀）" help="例如 192.168.1.50/24；只写地址时按单主机处理（/32）。" required>
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              value={address()}
              onInput={(event) => setAddress(event.currentTarget.value)}
            />
          )}
        </Field>

        <Field label="默认网关" help="必须与上面的 IP 同网段，否则该网卡配完不可达；可留空。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              placeholder="192.168.1.1"
              value={gateway()}
              onInput={(event) => setGateway(event.currentTarget.value)}
            />
          )}
        </Field>

        <Field label="DNS（随网卡下发，可选）" help="多个用逗号或空格分隔；留空表示不改 DNS。">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="text"
              autocomplete="off"
              placeholder="223.5.5.5, 223.6.6.6"
              value={dns()}
              onInput={(event) => setDns(event.currentTarget.value)}
            />
          )}
        </Field>

        <Show when={risky()}>
          <div class="net-risk-box" role="group" aria-label="风险确认">
            <div class="net-risk-head">
              <Chip tone="fail">高风险</Chip>
              <strong>{isManagement() ? '你正在改「当前管理网卡」的地址' : '无法判定当前管理网卡'}</strong>
            </div>
            <p>
              {isManagement()
                ? '新地址生效的瞬间，现有 SSH / 面板会话会中断；如果新配置有误（网段、网关、前缀写错），你将无法远程回连，只能到机器前或用带外管理恢复。'
                : `未检测到管理网卡依据（${props.managementSource || '未判定'}），该操作按可能切断管理连接处理。请先确认这张网卡不是你的管理通道。`}
            </p>
            <label class="net-check-row">
              <input
                type="checkbox"
                checked={confirmed()}
                onChange={(event) => setConfirmed(event.currentTarget.checked)}
              />
              <span>
                {isManagement() ? '我已知悉风险，并准备好带外 / 本地恢复手段' : '我已核对管理通道，仍要对这张网卡操作'}
              </span>
            </label>
          </div>
        </Show>

        <Show when={formError()}>
          {(error) => (
            <Callout tone="error" title="没有生成计划">
              <p>{error().message}</p>
              <Show when={error().hint}>
                <p>怎么办：{error().hint}</p>
              </Show>
              <Show when={error().code}>
                <code class="net-code">{error().code}</code>
              </Show>
            </Callout>
          )}
        </Show>
      </div>
    </Drawer>
  )
}
