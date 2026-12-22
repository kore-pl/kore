// 规则测试：给定源 IP + 目标端口，推演会命中哪条规则、最终放行还是拒绝。
// 契约：firewall.ruleTest（只读、simulated=true，不执行任何写命令）与 firewall.ipValidate（源 IP 预校验）。
import { For, Show, createSignal } from 'solid-js'
import Table from '../../components/Table'
import type { TableColumn } from '../../components/Table'
import { firewallApi } from './api'
import type { RuleTestResult, RuleTestStep } from './types'
import { Chip, Mono, Notice, Section, Stat } from './ui'
import { errorLine } from './StatusPanel'

function decisionTone(decision: string): 'ok' | 'warn' | 'na' {
  if (decision === 'allow') return 'ok'
  if (decision === 'deny' || decision === 'reject') return 'warn'
  return 'na'
}

function decisionText(decision: string): string {
  if (decision === 'allow') return '放行'
  if (decision === 'deny') return '拒绝'
  if (decision === 'reject') return '拒绝（回应不可达）'
  return '无法判定'
}

function actionTone(action: string): 'ok' | 'warn' | 'na' {
  if (action === 'allow') return 'ok'
  if (action === 'deny' || action === 'reject') return 'warn'
  return 'na'
}

export default function RuleTestPanel() {
  const [sourceIp, setSourceIp] = createSignal('203.0.113.7')
  const [port, setPort] = createSignal('')
  const [proto, setProto] = createSignal('tcp')
  const [busy, setBusy] = createSignal(false)
  const [result, setResult] = createSignal<RuleTestResult | null>(null)
  const [error, setError] = createSignal('')

  async function run() {
    if (busy()) return
    const portValue = Number(port())
    if (!Number.isInteger(portValue) || portValue < 1 || portValue > 65535) {
      setError('目标端口必须是 1–65535 的整数')
      setResult(null)
      return
    }
    setError('')
    setBusy(true)
    try {
      const check = await firewallApi.ipValidate(sourceIp().trim())
      const outcome = await firewallApi.ruleTest(check.normalized, portValue, proto())
      setResult(outcome)
    } catch (err) {
      setError(errorLine(err))
      setResult(null)
    } finally {
      setBusy(false)
    }
  }

  const columns: TableColumn<RuleTestStep>[] = [
    {
      key: 'stage',
      label: '阶段',
      render: (step) => (step.stage === 'kore_iplist' ? 'kore 名单' : '宿主规则'),
    },
    { key: 'index', label: '序号', render: (step) => (step.index ? `#${step.index}` : '—') },
    { key: 'rule', label: '规则', class: 'fw-col-mono', render: (step) => <Mono>{step.rule || '—'}</Mono> },
    {
      key: 'action',
      label: '动作',
      render: (step) => <Chip tone={actionTone(step.action)} label={step.action || '—'} />,
    },
    { key: 'matched', label: '是否命中', render: (step) => (step.matched ? '命中' : '未命中') },
    { key: 'reason', label: '说明', render: (step) => step.reason || '—' },
  ]

  return (
    <Section
      title="规则测试"
      description="模拟来源 IP + 目标端口，看会命中哪条规则、最终放行还是拒绝，并列出完整命中链。"
    >
      <div class="fw-form-grid fw-test-grid">
        <label class="field">
          <span class="field-label">来源 IP</span>
          <input
            class="field-input"
            maxlength={64}
            placeholder="203.0.113.7"
            value={sourceIp()}
            onInput={(event) => setSourceIp(event.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span class="field-label">目标端口</span>
          <input
            class="field-input"
            type="number"
            min="1"
            max="65535"
            placeholder="22"
            value={port()}
            onInput={(event) => setPort(event.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span class="field-label">协议</span>
          <select class="field-input" value={proto()} onChange={(event) => setProto(event.currentTarget.value)}>
            <option value="tcp">tcp</option>
            <option value="udp">udp</option>
          </select>
        </label>
      </div>
      <div class="fw-form-ops">
        <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void run()}>
          {busy() ? '推演中…' : '开始测试'}
        </button>
        <span class="fw-hint">只推演，不改规则。</span>
      </div>

      <Show when={error()}>
        <Notice tone="fail" title="规则测试失败">
          {error()}
        </Notice>
      </Show>

      <Show
        when={result()}
        fallback={
          <p class="fw-callout-text">
            填写来源 IP 与目标端口，点「开始测试」看会命中哪条规则。测试只读取规则做推演，不会改动真实防火墙。
          </p>
        }
      >
        {(resultValue) => (
          <>
            <div class="fw-test-summary">
              <div class="fw-test-verdict">
                <Chip tone={decisionTone(resultValue().decision)} label={decisionText(resultValue().decision)} />
                <span class="fw-test-verdict-note">
                  {resultValue().stage ? `判定阶段：${resultValue().stage}` : '没有阶段信息'}
                </span>
              </div>
              <div class="fw-test-stats">
                <Stat label="命中规则" value={resultValue().matched_rule || '（无规则命中）'} />
                <Stat label="默认入站" value={resultValue().default_in || '不可读'} />
                <Stat label="已求值规则" value={String(resultValue().evaluated ?? 0)} />
              </div>
            </div>
            <Show when={(resultValue().notes ?? []).length > 0}>
              <ul class="fw-notes">
                <For each={resultValue().notes}>{(note) => <li>{note}</li>}</For>
              </ul>
            </Show>
            <Show when={(resultValue().chain ?? []).length > 0}>
              <Table columns={columns} rows={resultValue().chain} class="fw-chain-table" caption="命中链（按求值顺序）" />
            </Show>
            <p class="fw-hint">
              推演口径：kore 白/黑名单（nft 表，优先级先于宿主规则）→ 宿主端口规则首条命中即终止 → 默认入站策略。
              不确定的字段按「不匹配」处理并在说明里写明，不会把拿不准当成放行。
            </p>
          </>
        )}
      </Show>
    </Section>
  )
}
