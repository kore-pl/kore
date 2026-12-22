// 防护规则：kore_waf 链上的托管规则（启停 / 删除）+ 新增规则 + 底层规则计数器。
// 契约：waf.rules（只读）、waf.rule.add { name, expr, action }、
//       waf.rule.toggle { name, enabled }、waf.rule.remove { name }。
// 后端只接受受控匹配器白名单；内置规则只能停用不能删除（E_INVALID）。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import { wafApi } from './api'
import { actionText, bytesText, failureLine, rulePurpose, verdictText } from './format'
import type { ChainRule, NftRule, RuleSet, RulesResult } from './types'
import { ApiFailure, Chip, DataTable, Mono, Msg, Notice, Section } from './ui'

interface RulesPanelProps {
  canWrite: boolean
  lockedWhy: string
  generation: number
  onChanged: () => void
}

interface Matcher {
  v: string
  label: string
  hint: string
  need: boolean
}

const MATCHERS: Matcher[] = [
  { v: 'ip saddr', label: '来源 IPv4（ip saddr）', hint: 'IPv4 或网段，如 203.0.113.7 / 203.0.113.0/24', need: true },
  { v: 'ip6 saddr', label: '来源 IPv6（ip6 saddr）', hint: 'IPv6 或网段，如 2001:db8::1 / 2001:db8::/32', need: true },
  { v: 'tcp dport', label: 'TCP 端口（tcp dport）', hint: '端口或逗号列表，如 22 或 80,443', need: true },
  { v: 'udp dport', label: 'UDP 端口（udp dport）', hint: '端口或逗号列表，如 53 或 53,123', need: true },
  { v: 'ct state', label: '连接状态（ct state）', hint: 'new / established / related / invalid，可逗号组合', need: true },
  { v: 'tcp flags syn', label: 'SYN 扫描（tcp flags syn）', hint: '这个匹配器不需要值', need: false },
]

interface RulePreset {
  id: string
  label: string
  matcher: string
  action: 'drop' | 'accept'
  value?: string
  hint?: string
}

// 规则模板：把「用户想干什么」放在前面，匹配器 / 动作由模板带出（预设优先，仍可改）。
const RULE_PRESETS: RulePreset[] = [
  { id: 'ip-block', label: '封禁来源 IP（黑名单）', matcher: 'ip saddr', action: 'drop', hint: '203.0.113.7 或 203.0.113.0/24' },
  { id: 'port-block', label: '限制端口', matcher: 'tcp dport', action: 'drop', hint: '22 或 8080' },
  { id: 'invalid-drop', label: '丢弃畸形连接', matcher: 'ct state', action: 'drop', value: 'invalid' },
  { id: 'ip-allow', label: '放行办公 IP（白名单）', matcher: 'ip saddr', action: 'accept', hint: '198.51.100.7' },
]

function matcherDef(value: string): Matcher {
  return MATCHERS.find((item) => item.v === value) ?? MATCHERS[0]
}

function ruleFailure(err: ApiError, verb: string): string {
  const message = err.message || ''
  if (err.code === 'E_UNSUPPORTED' && /匹配器|白名单|不受控|expr/i.test(message)) {
    return `这个匹配条件暂不支持：${message}。可用的是：ip saddr / ip6 saddr / tcp dport / udp dport / ct state / tcp flags syn。`
  }
  if (/内置/.test(message)) return '内置规则只能停用不能删除（用「停用」按钮）。'
  return failureLine(err, verb)
}

export default function RulesPanel(props: RulesPanelProps) {
  let disposed = false
  let seq = 0
  const [data, setData] = createSignal<RulesResult | null>(null)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [msg, setMsg] = createSignal('')
  const [tone, setTone] = createSignal<'ok' | 'fail' | 'warn' | ''>('')
  const [deleteTarget, setDeleteTarget] = createSignal<ChainRule | null>(null)

  // 新增规则表单
  const [presetId, setPresetId] = createSignal(RULE_PRESETS[0].id)
  const [name, setName] = createSignal('')
  const [matcher, setMatcher] = createSignal(MATCHERS[0].v)
  const [value, setValue] = createSignal('')
  const [action, setAction] = createSignal<'drop' | 'accept'>('drop')
  let nameInput: HTMLInputElement | undefined
  let valueInput: HTMLInputElement | undefined

  const chain = () => data()?.chain ?? []
  const nftRules = (): NftRule[] => data()?.nft?.rules ?? []
  const rulesets = (): RuleSet[] => data()?.rulesets ?? []
  const builtinCount = () => chain().filter((rule) => rule.builtin).length
  const metaText = () => {
    if (!loaded()) return ''
    if (chain().length) return `${chain().length} 条（${builtinCount()} 内置）`
    return `${Number(data()?.nft?.rules_count ?? 0)} 条规则`
  }

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const result = await wafApi.rules()
      if (disposed || id !== seq) return
      setData(result)
    } catch (err) {
      if (disposed || id !== seq) return
      setError(err as ApiError)
    } finally {
      if (!disposed && id === seq) setLoaded(true)
    }
  }

  onSettled(() => {
    void load()
    return () => {
      disposed = true
    }
  })

  createEffect(
    () => props.generation,
    () => void load(),
    { defer: true },
  )

  async function toggleRule(rule: ChainRule) {
    if (busy() || !props.canWrite) return
    const enabled = rule.enabled === false
    setBusy(true)
    setMsg(`${enabled ? '正在启用' : '正在停用'} ${rule.name}…`)
    setTone('')
    try {
      const result = await wafApi.ruleToggle(rule.name, enabled)
      if (disposed) return
      setMsg(
        `${enabled ? '已启用' : '已停用'} ${rule.name}${result?.applied ? '（已回读确认）' : '（未回读确认，请刷新核对）'}`,
      )
      setTone(result?.applied ? 'ok' : 'warn')
      props.onChanged()
    } catch (err) {
      if (disposed) return
      setMsg(ruleFailure(err as ApiError, enabled ? '启用' : '停用'))
      setTone('fail')
    } finally {
      setBusy(false)
      if (!disposed) void load()
    }
  }

  async function removeRule(rule: ChainRule) {
    if (busy() || !props.canWrite) return
    setBusy(true)
    setMsg(`正在删除 ${rule.name}…`)
    setTone('')
    try {
      const result = await wafApi.ruleRemove(rule.name)
      if (disposed) return
      setMsg(`已删除 ${rule.name}${result?.applied ? '（已回读确认）' : ''}`)
      setTone('ok')
      props.onChanged()
    } catch (err) {
      if (disposed) return
      setMsg(ruleFailure(err as ApiError, '删除'))
      setTone('fail')
    } finally {
      setBusy(false)
      setDeleteTarget(null)
      if (!disposed) void load()
    }
  }

  function applyPreset(id: string) {
    setPresetId(id)
    const preset = RULE_PRESETS.find((item) => item.id === id)
    if (!preset) return
    setMatcher(preset.matcher)
    setAction(preset.action)
    setValue(preset.value ?? '')
  }

  async function submitRule() {
    if (busy() || !props.canWrite) return
    const ruleName = name().trim()
    const def = matcherDef(matcher())
    const ruleValue = value().trim()
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(ruleName)) {
      setMsg('规则名要小写字母开头，只用小写字母、数字和连字符（2–31 位），例如 allow-office')
      setTone('fail')
      nameInput?.focus()
      return
    }
    if (def.need && !ruleValue) {
      setMsg(`请填「${def.label}」的值：${def.hint}`)
      setTone('fail')
      valueInput?.focus()
      return
    }
    const expr = def.need ? `${def.v} ${ruleValue}` : def.v
    setBusy(true)
    setMsg(`正在新增规则 ${ruleName}…`)
    setTone('')
    try {
      const result = await wafApi.ruleAdd({ name: ruleName, expr, action: action() })
      if (disposed) return
      if (result?.applied) {
        setMsg(`已新增规则 ${ruleName}（${expr} → ${action()}），已回读确认。`)
        setTone('ok')
        setName('')
        setValue('')
        props.onChanged()
      } else {
        setMsg(`规则已提交，但没有通过回读校验${result ? '' : '（请刷新核对）'}`)
        setTone('warn')
      }
    } catch (err) {
      if (disposed) return
      setMsg(ruleFailure(err as ApiError, '新增规则'))
      setTone('fail')
    } finally {
      setBusy(false)
      if (!disposed) void load()
    }
  }

  const chainColumns = [
    {
      key: 'name',
      label: '规则名',
      class: 'waf-col-mono',
      render: (rule: ChainRule) => <Mono>{rule.name || '—'}</Mono>,
    },
    {
      key: 'expr',
      label: '匹配条件',
      class: 'waf-col-mono',
      render: (rule: ChainRule) => <Mono>{rule.expr || '—'}</Mono>,
    },
    { key: 'action', label: '动作', render: (rule: ChainRule) => actionText(rule.action) },
    {
      key: 'type',
      label: '类型',
      render: (rule: ChainRule) => (
        <Chip tone={rule.builtin ? 'na' : 'ok'} label={rule.builtin ? '内置' : '自定义'} />
      ),
    },
    {
      key: 'enabled',
      label: '状态',
      render: (rule: ChainRule) => (
        <Chip tone={rule.enabled === false ? 'warn' : 'ok'} label={rule.enabled === false ? '已停用' : '启用中'} />
      ),
    },
    {
      key: 'ops',
      label: '操作',
      class: 'waf-col-ops',
      render: (rule: ChainRule) => (
        <div class="waf-ops">
          <button
            type="button"
            class="btn waf-btn-sm"
            disabled={busy() || !props.canWrite}
            title={props.canWrite ? undefined : props.lockedWhy}
            onClick={() => void toggleRule(rule)}
          >
            {rule.enabled === false ? '启用' : '停用'}
          </button>
          <button
            type="button"
            class="btn waf-btn-sm waf-danger"
            disabled={rule.builtin || busy() || !props.canWrite}
            title={
              rule.builtin
                ? '内置规则只能停用不能删除'
                : !props.canWrite
                  ? props.lockedWhy
                  : '删除这条自定义规则'
            }
            onClick={() => setDeleteTarget(rule)}
          >
            删除
          </button>
        </div>
      ),
    },
  ]

  const nftColumns = [
    {
      key: 'handle',
      label: '序号',
      class: 'waf-col-num',
      render: (rule: NftRule) => `#${rule.handle || '?'}`,
    },
    {
      key: 'summary',
      label: '规则内容',
      render: (rule: NftRule) => (
        <div class="waf-rule-cell">
          <span>{rulePurpose(rule.summary)}</span>
          <code class="waf-rule-raw">{rule.summary || ''}</code>
        </div>
      ),
    },
    { key: 'verdict', label: '动作', render: (rule: NftRule) => verdictText(rule.verdict) },
    {
      key: 'packets',
      label: '命中包数',
      class: 'waf-col-num',
      render: (rule: NftRule) => String(Number(rule.packets) || 0),
    },
    {
      key: 'bytes',
      label: '字节数',
      class: 'waf-col-num',
      render: (rule: NftRule) => bytesText(rule.bytes),
    },
  ]

  const engineColumns = [
    { key: 'name', label: '规则集', render: (set: RuleSet) => <Mono>{set.name}</Mono> },
    {
      key: 'path',
      label: '路径',
      class: 'waf-col-mono',
      render: (set: RuleSet) => <Mono>{set.path}</Mono>,
    },
    { key: 'rule_count', label: '规则数', class: 'waf-col-num', render: (set: RuleSet) => String(set.rule_count) },
    {
      key: 'enabled',
      label: '状态',
      render: (set: RuleSet) => <Chip tone={set.enabled ? 'ok' : 'na'} label={set.enabled ? '生效目录' : '未生效'} />,
    },
  ]

  return (
    <div class="waf-rules">
      <Section
        title="防护规则"
        description="内置规则是基础防护（封禁名单 / SYN 限速 / 并发上限），只能停用不能删除；自定义规则可删可启停。"
        aside={
          <>
            <span class="waf-meta">{metaText()}</span>
            <button type="button" class="btn btn-ghost" onClick={() => void load()}>
              刷新
            </button>
          </>
        }
      >
        <Show when={!props.canWrite}>
          <p class="waf-hint">{props.lockedWhy}（规则仍可查看）</p>
        </Show>
        <Show when={!loaded() && !error()}>
          <Loading label="正在读取规则…" />
        </Show>
        <Show when={error()}>
          {(err) => <ApiFailure err={err()} verb="读取规则" onRetry={() => void load()} />}
        </Show>
        <Show when={loaded() && !error()}>
          <Show when={data()?.error_code}>
            <Notice tone="warn" title="引擎规则不可用（下方 nft 规则不受影响）">
              <p>{data()?.hint || '未检测到可用的 WAF 引擎。'}</p>
            </Notice>
          </Show>
          <Show
            when={chain().length > 0}
            fallback={
              <Show
                when={nftRules().length > 0}
                fallback={
                  <EmptyState
                    compact
                    title="当前没有装载任何规则"
                    description="切到「只记录不拦截」或「直接拦截」后会装载内置基础规则；也可以先新增一条自定义规则。"
                    actionText="刷新规则"
                    onAction={() => void load()}
                  />
                }
              >
                <DataTable columns={nftColumns} rows={nftRules()} />
              </Show>
            }
          >
            <DataTable columns={chainColumns} rows={chain()} />
          </Show>

          <Show when={chain().length > 0 && nftRules().length > 0}>
            <details class="waf-details waf-subsection">
              <summary>底层规则与计数器（{nftRules().length} 条）</summary>
              <DataTable columns={nftColumns} rows={nftRules()} />
            </details>
          </Show>

          <Show when={rulesets().length > 0}>
            <details class="waf-details waf-subsection">
              <summary>引擎规则集（{rulesets().length} 个 · 共 {Number(data()?.total ?? 0)} 条）</summary>
              <DataTable columns={engineColumns} rows={rulesets()} />
              <p class="waf-hint">
                「生效目录」只表示文件在生效目录且含有效规则，不等于已确认 nginx include 链。
              </p>
            </details>
          </Show>
        </Show>
        <Show when={msg()}>
          <Msg text={msg()} tone={tone()} />
        </Show>
      </Section>

      <Section title="新增规则" description="只支持受控匹配器，不支持自由表达式；提交后会回读 nft 链确认生效。">
        <div class="waf-form-grid">
          <Field label="规则模板" help="先选一个常见场景，匹配器 / 动作会自动带出，仍可改">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={presetId()}
                disabled={busy() || !props.canWrite}
                onChange={(event) => applyPreset(event.currentTarget.value)}
              >
                <For each={RULE_PRESETS}>
                  {(preset) => <option value={preset.id}>{preset.label}</option>}
                </For>
              </select>
            )}
          </Field>
          <Field label="规则名" help="小写字母开头，只用小写字母、数字和连字符（2–31 位）">
            {(control) => (
              <input
                {...control}
                ref={(el) => (nameInput = el)}
                class="field-input"
                type="text"
                autocomplete="off"
                maxlength={31}
                placeholder="例如 allow-office"
                value={name()}
                disabled={busy() || !props.canWrite}
                onInput={(event) => setName(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="匹配条件" help="后端只接受这 6 种匹配器">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={matcher()}
                disabled={busy() || !props.canWrite}
                onChange={(event) => {
                  const next = matcherDef(event.currentTarget.value)
                  setMatcher(next.v)
                  if (!next.need) setValue('')
                }}
              >
                <For each={MATCHERS}>{(item) => <option value={item.v}>{item.label}</option>}</For>
              </select>
            )}
          </Field>
          <Field label="匹配值" help={matcherDef(matcher()).hint}>
            {(control) => (
              <input
                {...control}
                ref={(el) => (valueInput = el)}
                class="field-input"
                type="text"
                autocomplete="off"
                placeholder={matcherDef(matcher()).hint}
                value={value()}
                disabled={busy() || !props.canWrite || !matcherDef(matcher()).need}
                onInput={(event) => setValue(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="动作" help="拦截 = 丢包；放行 = 命中即放行（不再走后面的规则）">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={action()}
                disabled={busy() || !props.canWrite}
                onChange={(event) => setAction(event.currentTarget.value === 'accept' ? 'accept' : 'drop')}
              >
                <option value="drop">拦截（drop）</option>
                <option value="accept">放行（accept）</option>
              </select>
            )}
          </Field>
        </div>
        <div class="waf-form-ops">
          <button
            type="button"
            class="btn btn-primary"
            disabled={busy() || !props.canWrite}
            title={props.canWrite ? undefined : props.lockedWhy}
            onClick={() => void submitRule()}
          >
            {busy() ? '处理中…' : '新增规则'}
          </button>
          <Show when={!props.canWrite}>
            <span class="waf-hint">规则增删 / 启停需要 root 提权通道；当前没有，表单已禁用。</span>
          </Show>
        </div>
        <p class="waf-hint">
          按 URL 路径 / User-Agent 拦截属于 HTTP 层规则，需要宿主装 ModSecurity / Naxsi
          并启用其规则文件——kore 只写自己 kore_waf 表里的网络层规则，不改宿主的 nginx / Apache 配置。
        </p>
      </Section>

      <ConfirmDialog
        open={deleteTarget() !== null}
        title={`删除规则 ${deleteTarget()?.name ?? ''}？`}
        message="删除后这条自定义规则会从 kore_waf 链上移除；如果还需要它，只能重新添加。内置规则不能删除。"
        tone="danger"
        confirmText="确认删除"
        busy={busy()}
        onConfirm={() => {
          const target = deleteTarget()
          if (target) void removeRule(target)
        }}
        onCancel={() => {
          if (!busy()) setDeleteTarget(null)
        }}
      />
    </div>
  )
}
