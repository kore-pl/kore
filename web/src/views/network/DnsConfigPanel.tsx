// 系统 DNS：现状（resolv.conf / resolved 上游）+ 修改表单（只生成执行计划）。
import { Match, Show, Switch, createEffect, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ErrorState, Field, Loading } from '../../components'
import PlanCard from './PlanCard'
import { call, dnsSourceLabel, isPluginMissing } from './api'
import type { DNSGetResult, ValidateResult, WriteResult } from './types'
import { Callout, Chip, KvGrid, Panel, PluginMissing, UnavailableCard } from './ui'

export default function DnsConfigPanel(props: { refreshTick: number }) {
  const [data, setData] = createSignal<DNSGetResult | null>(null)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [plan, setPlan] = createSignal<WriteResult | null>(null)
  const [actionError, setActionError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [servers, setServers] = createSignal('')
  const [search, setSearch] = createSignal('')
  const [formError, setFormError] = createSignal('')

  let controller: AbortController | null = null
  let disposed = false
  let prefilled = false

  async function load(): Promise<void> {
    controller?.abort()
    const ctrl = new AbortController()
    controller = ctrl
    setLoading(true)
    try {
      const result = await call<DNSGetResult>('dnsGet', {}, { signal: ctrl.signal })
      if (disposed || ctrl.signal.aborted) return
      setData(result)
      setError(null)
      if (!prefilled && result.available && result.state) {
        const upstreams = [...new Set(result.state.resolved_upstreams.flatMap((item) => item.servers ?? []))]
        const list = upstreams.length ? upstreams : (result.state.nameservers ?? [])
        if (list.length) setServers(list.slice(0, 4).join(', '))
        const searchList = (result.state.search ?? []).filter((item) => item !== '.')
        if (searchList.length) setSearch(searchList.join(' '))
        prefilled = true
      }
    } catch (err) {
      if (disposed || ctrl.signal.aborted) return
      setError(toApiError(err))
    } finally {
      if (!disposed && !ctrl.signal.aborted) setLoading(false)
    }
  }

  async function submit(): Promise<void> {
    if (busy()) return
    const list = servers()
      .split(/[,\s]+/)
      .filter(Boolean)
    if (!list.length) {
      setFormError('请填写至少一个 DNS 服务器地址。')
      return
    }
    setFormError('')
    setBusy(true)
    setActionError(null)
    try {
      await call<ValidateResult>('validate', { kind: 'dns', value: list.join(' '), values: list })
      const params: Record<string, unknown> = { servers: list }
      const searchList = search()
        .split(/[,\s]+/)
        .filter(Boolean)
      if (searchList.length) params.search = searchList
      const result = await call<WriteResult>('dnsSet', params)
      setPlan(result)
      await load()
    } catch (err) {
      setActionError(toApiError(err))
    } finally {
      setBusy(false)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  createEffect(
    () => props.refreshTick,
    () => void load(),
    { defer: true },
  )

  const upstreamRows = (state: DNSGetResult['state']): string =>
    (state.resolved_upstreams ?? [])
      .filter((item) => (item.servers ?? []).length > 0)
      .map((item) => `${item.link}：${item.servers.join(' ')}${item.default_route ? '（默认）' : ''}`)
      .join('\n')

  return (
    <Panel
      title="系统 DNS"
      meta={<span>解析方式 · 上游 · 修改计划（只生成计划）</span>}
      actions={
        <button type="button" class="btn btn-ghost" onClick={() => void load()} disabled={loading()}>
          {loading() ? '正在读取…' : '刷新'}
        </button>
      }
    >
      <Show when={actionError()}>
        {(err) => (
          <Callout tone="error" title="操作没有完成">
            <p>{err().message}</p>
            <Show when={err().hint}>
              <p>怎么办：{err().hint}</p>
            </Show>
            <code class="net-code">{err().code}</code>
          </Callout>
        )}
      </Show>

      <Show when={plan()}>{(result) => <PlanCard result={result()} onDismiss={() => setPlan(null)} />}</Show>

      <Switch>
        <Match when={error()}>
          {(err) =>
            isPluginMissing(err()) ? (
              <PluginMissing plugin="网络管理" />
            ) : (
              <ErrorState
                title="读取 DNS 配置失败"
                message={err().message}
                hint={err().hint ?? '请确认 kore 服务在运行、网络插件已启用。'}
                code={err().code}
                onRetry={() => void load()}
              />
            )
          }
        </Match>
        <Match when={!data() && loading()}>
          <Loading label="正在读取系统 DNS 配置" />
        </Match>
        <Match when={data()}>
          {(result) => (
            <Show
              when={result().available}
              fallback={
                <UnavailableCard
                  title="DNS 配置不可用"
                  error={result().error}
                  code={result().error_code}
                  hint={result().hint}
                  onRetry={() => void load()}
                />
              }
            >
              <div class="net-dns-state">
                <div class="net-dns-head">
                  <Chip tone={result().state.source === 'systemd-resolved' ? 'info' : 'na'}>
                    {dnsSourceLabel(result().state.source)}
                  </Chip>
                  <Chip tone={result().state.resolved_running ? 'ok' : 'na'}>
                    {result().state.resolved_running ? 'systemd-resolved 运行中' : 'systemd-resolved 未运行'}
                  </Chip>
                </div>
                <KvGrid
                  rows={[
                    { label: '配置文件', value: result().state.resolv_conf_path || '—', mono: true },
                    {
                      label: 'nameserver',
                      value: result().state.nameservers.length ? result().state.nameservers.join('、') : '—',
                      mono: true,
                    },
                    {
                      label: 'search 域',
                      value: result().state.search.length ? result().state.search.join(' ') : '—',
                      mono: true,
                    },
                    {
                      label: 'options',
                      value: result().state.options.length ? result().state.options.join(' ') : '—',
                      mono: true,
                    },
                    ...(upstreamRows(result().state)
                      ? [{ label: '真实上游', value: upstreamRows(result().state), mono: true }]
                      : []),
                  ]}
                />
                <Show when={result().state.warnings?.length}>
                  <Callout tone="warn" title="解析告警">
                    <ul class="net-list">
                      {result().state.warnings.map((warning) => (
                        <li>{warning}</li>
                      ))}
                    </ul>
                  </Callout>
                </Show>
              </div>

              <div class="net-form-grid net-dns-form">
                <Field label="DNS 服务器（最多 4 个）" help="只接受 IPv4/IPv6 地址；主机名会形成解析循环，会被拒绝。">
                  {(control) => (
                    <input
                      {...control}
                      class="field-input"
                      type="text"
                      autocomplete="off"
                      placeholder="223.5.5.5, 223.6.6.6"
                      value={servers()}
                      onInput={(event) => setServers(event.currentTarget.value)}
                    />
                  )}
                </Field>
                <Field label="search 域（可选）" help="多个用空格分隔，例如 corp.example.com。">
                  {(control) => (
                    <input
                      {...control}
                      class="field-input"
                      type="text"
                      autocomplete="off"
                      value={search()}
                      onInput={(event) => setSearch(event.currentTarget.value)}
                    />
                  )}
                </Field>
              </div>
              <Show when={formError()}>
                <p class="net-form-error" role="alert">
                  {formError()}
                </p>
              </Show>
              <div class="net-form-ops">
                <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void submit()}>
                  {busy() ? '正在生成…' : '生成 DNS 变更计划'}
                </button>
                <span class="net-field-hint">计划包含备份、回读校验与回滚命令；不会自动写入。</span>
              </div>
            </Show>
          )}
        </Match>
      </Switch>
    </Panel>
  )
}
