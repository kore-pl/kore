// 流量规则 P1（nginx HTTP 层，waf.l7.p1*）：UA 黑名单 / 目录扫描 / 防盗链，两文件事务。
// 契约：waf.l7.p1Status {}、
//       waf.l7.p1Enable { uaPatterns[], blockScanners[], refererAllow[], confirm:true }、
//       waf.l7.p1Disable { confirm:true }。
// 声明面 kore-waf-p1-maps.conf（http）+ 执行面 kore-waf-p1-server.inc（server，由 site 固定 include）。
// 四道门：内容 → nginx -t → nginx -T（两 marker / map 唯一 / 覆盖度）→ reload；失败按逆序还原且不 reload。
import { Show, createEffect, createSignal, onSettled } from 'solid-js'
import { ApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import { wafApi } from './api'
import { bytesText, detailSteps, pairText, parseDetail, shortSha, utf8Bytes, yesNo } from './format'
import type { P1ApplyResult, P1StatusResult } from './types'
import { ApiFailure, Chip, Notice, Section, StepsBlock } from './ui'

interface P1SectionProps {
  generation: number
  onChanged: () => void
}

interface P1RulesInput {
  uaPatterns: string[]
  blockScanners: string[]
  refererAllow: string[]
}

type P1Pending = { step: 'enable'; rules: P1RulesInput } | { step: 'disable' } | null

const MAX_PATTERN_BYTES = 128
const MAX_ENTRIES = 128
const MAX_UNANCHORED = 8
const MAX_REFERERS = 32

function detailCoverage(detail: Record<string, unknown>): { expected: number; actual: number; matched: boolean } | null {
  const coverage = detail.coverage
  if (!coverage || typeof coverage !== 'object') return null
  const row = coverage as Record<string, unknown>
  if (row.expected === undefined && row.actual === undefined) return null
  return { expected: Number(row.expected) || 0, actual: Number(row.actual) || 0, matched: row.matched === true }
}

function coverageText(coverage: { expected: number; actual: number; matched: boolean } | null): string {
  if (!coverage) return ''
  return `覆盖度：期望 ${coverage.expected} 个 server 块，实际 ${coverage.actual} 个执行面 include${
    coverage.matched ? '（完整）' : '（不完整）'
  }。`
}

/** 三字段分开渲染（ADR-0068 §3.10）：不合并成一个「已回滚」。 */
function FieldsBlock(props: {
  reverted: boolean | undefined
  configValid: boolean | undefined
  verified: boolean | undefined
}) {
  return (
    <div class="waf-fields-block">
      <div class="waf-fields-title">结果核对（三个字段分开，不合并成一个「已回滚」）</div>
      <div class="waf-fields">
        <div class="waf-field">
          <span class="waf-field-label">回滚动作完成</span>
          <span class="waf-field-value">{yesNo(props.reverted)}</span>
        </div>
        <div class="waf-field">
          <span class="waf-field-label">回滚后配置合法</span>
          <span class="waf-field-value">{yesNo(props.configValid)}</span>
        </div>
        <div class="waf-field">
          <span class="waf-field-label">四道门全绿</span>
          <span class="waf-field-value">{yesNo(props.verified)}</span>
        </div>
      </div>
      <Show when={props.verified === true && props.reverted === false}>
        <p class="waf-hint">成功路径没有发生回滚，所以「回滚动作完成」为「否」是正常的。</p>
      </Show>
    </div>
  )
}

export default function P1Section(props: P1SectionProps) {
  let disposed = false
  let seq = 0
  const [data, setData] = createSignal<P1StatusResult | null>(null)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [step, setStep] = createSignal<'' | 'enable' | 'disable'>('')
  const [pending, setPending] = createSignal<P1Pending>(null)
  const [touched, setTouched] = createSignal(false)
  const [backfilled, setBackfilled] = createSignal(false)
  const [ua, setUa] = createSignal('')
  const [scanners, setScanners] = createSignal('')
  const [scanToggle, setScanToggle] = createSignal(false)
  const [referer, setReferer] = createSignal('')
  const [result, setResult] = createSignal<P1ApplyResult | null>(null)
  const [applyError, setApplyError] = createSignal<ApiError | null>(null)
  const [resultMsg, setResultMsg] = createSignal('')
  const [resultTone, setResultTone] = createSignal<'ok' | 'fail' | ''>('')
  let uaInput: HTMLTextAreaElement | undefined

  const maps = () => data()?.maps
  const server = () => data()?.server
  const coverage = () => data()?.coverage
  const marker = () => data()?.marker
  const errorCode = () => data()?.error_code || ''
  const enabled = () => !!data()?.enabled
  const writable = () => !!loaded() && !!data()?.available && !errorCode() && !busy()
  const canDisable = () =>
    !!loaded() &&
    !!data()?.available &&
    !!(maps()?.exists || server()?.exists) &&
    !busy() &&
    errorCode() !== 'E_NEED_ROOT' &&
    errorCode() !== 'E_NOTFOUND'
  const editable = () => writable() && !step()

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const status = await wafApi.p1Status()
      if (disposed || id !== seq) return
      setData(status)
      // 用户改过表单就绝不覆盖；三个列表全空（未启用 / 解析失败）也不回填。
      const rules = status.rules
      if (!touched() && rules && (rules.uaPatterns.length || rules.blockScanners.length || rules.refererAllow.length)) {
        setUa(rules.uaPatterns.join('\n'))
        setReferer(rules.refererAllow.join('\n'))
        setScanToggle(rules.blockScanners.length > 0)
        setScanners(rules.blockScanners.join('\n'))
        setBackfilled(true)
      } else if (!touched()) {
        // 两份片段都不存在 / 解析失败时没有可回填的规则：不留下过期的「已回填」提示。
        setBackfilled(false)
      }
    } catch (err) {
      if (disposed || id !== seq) return
      setData(null)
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

  function readUa(raw: string, out: string[]): string {
    const lines = raw.split(/\r?\n/)
    const seen = new Map<string, number>()
    let unanchored = 0
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line.trim()) continue
      const no = i + 1
      if (line !== line.trim()) {
        return `UA 黑名单第 ${no} 行首尾有空白：UA 规则只能是单个产品 token（如 sqlmap），空行才会被忽略`
      }
      if (/\s/.test(line)) {
        return `UA 黑名单第 ${no} 行包含空白字符：UA 规则不能带空格（不支持粘贴整段 UA；请填 sqlmap 这类 token）`
      }
      const bytes = utf8Bytes(line)
      if (bytes > MAX_PATTERN_BYTES) {
        return `UA 黑名单第 ${no} 行是 ${bytes} 字节，超过 ${MAX_PATTERN_BYTES} 字节上限（例：sqlmap）`
      }
      const previous = seen.get(line)
      if (previous) return `UA 黑名单第 ${no} 行与第 ${previous} 行重复（同一规则只写一次）`
      seen.set(line, no)
      if (!line.startsWith('^')) {
        unanchored += 1
        if (unanchored > MAX_UNANCHORED) {
          return `UA 黑名单里不以 ^ 开头的规则超过 ${MAX_UNANCHORED} 条：无锚定规则会扫描整个 UA，请给规则加 ^ 锚定（例：^sqlmap）`
        }
      }
      out.push(line)
    }
    return ''
  }

  function readScan(raw: string, out: string[]): string {
    const lines = raw.split(/\r?\n/)
    const seen = new Map<string, number>()
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line.trim()) continue
      const no = i + 1
      if (line !== line.trim() || /\s/.test(line)) {
        return `目录扫描第 ${no} 行包含空白字符：目录前缀不能带空格（例：/.git/）`
      }
      const bytes = utf8Bytes(line)
      if (bytes < 4) return `目录扫描第 ${no} 行太短：目录前缀至少 4 个字符（例：/.git/）`
      if (bytes > 64) return `目录扫描第 ${no} 行是 ${bytes} 字节，超过 64 字节上限`
      if (!line.startsWith('/') || !line.endsWith('/')) {
        return `目录扫描第 ${no} 行必须以 / 开头且以 / 结尾（例：/.git/、/wp-admin/）`
      }
      if (line.includes('//')) return `目录扫描第 ${no} 行不能包含空路径段（//）`
      if (!/^[A-Za-z0-9._~/-]+$/.test(line)) {
        return `目录扫描第 ${no} 行只允许 ASCII 路径字符 / . _ ~ - 与字母数字（例：/.git/）`
      }
      const previous = seen.get(line)
      if (previous) return `目录扫描第 ${no} 行与第 ${previous} 行重复（同一前缀只写一次）`
      seen.set(line, no)
      out.push(line)
    }
    return ''
  }

  function readReferer(raw: string, out: string[]): string {
    const lines = raw.split(/\r?\n/)
    const seen = new Map<string, number>()
    const hostPattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line.trim()) continue
      const no = i + 1
      if (/\s/.test(line.trim())) {
        return `防盗链第 ${no} 行包含空白字符：每行只填一个域名（例：example.com）`
      }
      const domain = line.trim().toLowerCase()
      const host = domain.startsWith('*.') ? domain.slice(2) : domain
      if (!hostPattern.test(host)) {
        return `防盗链第 ${no} 行不是合法域名：只允许全小写主机名或 *. 前缀（例：example.com、*.example.com；不支持 IP / 端口 / 路径 / 正则）`
      }
      const labels = host.split('.')
      if (labels.every((label) => /^\d+$/.test(label))) {
        return `防盗链第 ${no} 行是 IP 地址：valid_referers 只接受主机名（例：example.com）`
      }
      if (labels.some((label) => label.length > 63)) return `防盗链第 ${no} 行的域名标签超过 63 个字符`
      const previous = seen.get(domain)
      if (previous) return `防盗链第 ${no} 行与第 ${previous} 行重复（归一后同名只写一次）`
      seen.set(domain, no)
      out.push(domain)
    }
    return ''
  }

  function readRules(): { rules: P1RulesInput } | { err: string } {
    const uaPatterns: string[] = []
    const blockScanners: string[] = []
    const refererAllow: string[] = []
    let err = readUa(ua(), uaPatterns) || readReferer(referer(), refererAllow)
    if (err) return { err }
    if (scanToggle()) {
      err = readScan(scanners(), blockScanners)
      if (err) return { err }
      if (!blockScanners.length) {
        return { err: '已打开目录扫描拦截，但没有填任何目录前缀：请至少填一条（例：/.git/），或取消勾选' }
      }
    } else if (scanners().trim()) {
      return { err: '目录扫描前缀已填写，但「启用目录扫描拦截」没有勾选；勾选后才会随 P1 一起下发，或清空前缀' }
    }
    if (!uaPatterns.length && !blockScanners.length) {
      return { err: '至少需要一条 UA 规则或目录扫描规则：防盗链不能单独启用（声明面必须有 map 块）' }
    }
    if (uaPatterns.length + blockScanners.length > MAX_ENTRIES) {
      return { err: `UA 规则 + 目录扫描合计 ${uaPatterns.length + blockScanners.length} 条，超过 ${MAX_ENTRIES} 条上限` }
    }
    if (refererAllow.length > MAX_REFERERS) {
      return { err: `防盗链域名 ${refererAllow.length} 个，超过 ${MAX_REFERERS} 个上限` }
    }
    return { rules: { uaPatterns, blockScanners, refererAllow } }
  }

  function begin(action: 'enable' | 'disable') {
    if (action === 'enable' && !writable()) return
    if (action === 'disable' && !canDisable()) return
    setResult(null)
    setApplyError(null)
    setResultMsg('')
    if (action === 'enable') {
      const parsed = readRules()
      if ('err' in parsed) {
        setResultMsg(parsed.err)
        setResultTone('fail')
        return
      }
      setPending({ step: 'enable', rules: parsed.rules })
    } else {
      setPending({ step: 'disable' })
    }
    setStep(action)
  }

  async function apply() {
    const action = pending()
    if (!action || busy()) return
    setBusy(true)
    setResult(null)
    setApplyError(null)
    setResultMsg('')
    let changed = false
    try {
      const result =
        action.step === 'enable'
          ? await wafApi.p1Enable({ ...action.rules, confirm: true })
          : await wafApi.p1Disable()
      if (disposed) return
      setResult(result)
      const ok = !!result?.verified && (!!result?.applied || (action.step === 'disable' && !!result?.already_disabled))
      if (ok) {
        setTouched(false)
        if (action.step === 'disable' && !result.applied && result.already_disabled) {
          setResultMsg('P1 流量规则本来就是关闭状态（两份片段原本都不存在），未执行任何提权动作；已刷新上方状态。')
        } else if (action.step === 'disable') {
          setResultMsg('P1 流量规则已关闭：先删执行面再删声明面，nginx -t / -T / reload 均通过（手写 vhost 不受影响）。')
        } else {
          setResultMsg('P1 流量规则已生效：两份片段已写入并回读确认，nginx -t / -T / reload 全部通过。')
        }
        setResultTone('ok')
        changed = true
        props.onChanged()
      } else if (result?.applied) {
        setResultMsg('操作已下发，但没有通过最终校验（请刷新状态核对片段与 nginx -T）')
        setResultTone('fail')
      } else {
        setResultMsg('没有确认到 P1 状态改变（请刷新状态核对）')
        setResultTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setApplyError(err as ApiError)
    } finally {
      setBusy(false)
      setStep('')
      setPending(null)
      if (!disposed && !changed) void load()
    }
  }

  const confirmTitle = () => {
    if (pending()?.step === 'disable') return '关闭流量规则（P1）？'
    return enabled() ? '更新流量规则（P1）？' : '启用流量规则（P1）？'
  }
  const confirmMessage = () => {
    const action = pending()
    if (!action) return ''
    if (action.step === 'disable') {
      return '关闭会先删执行面（立即停止拦截）、再删声明面，然后 nginx -t / -T / reload；手写 vhost 不受影响。确定关闭？'
    }
    const ruleText = `将写入 ${action.rules.uaPatterns.length} 条 UA 规则、${action.rules.blockScanners.length} 条目录扫描规则、${action.rules.refererAllow.length} 个防盗链允许域名。`
    if (enabled()) {
      return `更新会重写两份片段（声明面 kore-waf-p1-maps.conf / 执行面 kore-waf-p1-server.inc）并 reload nginx；${ruleText}P1 对 site 管理的每个 server 生效，可能拦截 ACME 验证与健康检查。确定更新？`
    }
    return `启用会先写声明面 kore-waf-p1-maps.conf、再写执行面 kore-waf-p1-server.inc，随后依次执行 nginx -t / nginx -T / reload；任一步失败会回滚且不 reload。${ruleText}P1 对 site 管理的每个 server 生效，可能拦截 ACME 验证与健康检查。确定启用？`
  }
  const confirmText = () => {
    if (pending()?.step === 'disable') return '确认关闭'
    return enabled() ? '确认更新' : '确认启用'
  }

  const rollbackSentence = (reverted: boolean | undefined) =>
    reverted === false
      ? '回滚动作未完成：运行中的 nginx 可能已读到新片段，请按「回滚动作完成=否」与内核备份立即处置，再执行 nginx -t。'
      : '本次变更已按操作前内容还原，运行中的 nginx 仍是旧配置（未 reload）；没有把「命令执行过」当成「防护已生效」。'

  return (
    <Section
      title="流量规则（P1）"
      description="UA 黑名单 / 目录扫描 / 防盗链 · 全站按 server 生效"
      aside={
        <button type="button" class="btn btn-ghost" onClick={() => void load()}>
          刷新
        </button>
      }
    >
      <Notice tone="info" title="生效范围与误伤说明">
        <p>
          P1 规则写进 nginx 的 http / server 片段，对 site 插件管理的每个 server{} 生效（全站），不是只对某一个站点；
          手写 vhost 与不由 site 管理的 server 不在覆盖内。
        </p>
        <p>
          UA 黑名单只匹配不含空白的产品 token（如 sqlmap、nikto），不支持粘贴整段 UA；目录扫描按 URI 前缀拦截（如 /.git/，命中返回 444）。
        </p>
        <p>
          ACME 证书验证（HTTP-01）与监控健康检查可能被 UA 黑名单或目录扫描误伤：请把对应 token / 路径从规则里排除，或临时关闭 P1。
        </p>
      </Notice>

      <Show when={!loaded() && !error()}>
        <Loading label="正在读取 P1 流量规则状态…" />
      </Show>

      <Show when={error()}>
        {(err) => (
          <>
            <Show
              when={err().code === 'E_NOTFOUND'}
              fallback={<ApiFailure err={err()} verb="读取 P1 流量规则状态" onRetry={() => void load()} />}
            >
              <Notice tone="warn" title="当前安装的 WAF 插件还没有 P1 流量规则（waf.l7.p1*）">
                <p>P1 从 WAF 插件 0.8.0 起提供；到「软件商店 → 插件管理」升级后刷新本页。</p>
                <a class="btn btn-ghost" href="#/store/plugins">
                  打开软件商店
                </a>
              </Notice>
            </Show>
          </>
        )}
      </Show>

      <Show when={data()}>
        {(st) => (
          <>
            <div class="waf-status-top">
              <Chip tone={enabled() ? 'ok' : 'na'} label={enabled() ? 'P1 已生效' : 'P1 未生效'} />
              <Chip
                tone={st().pair === 'both' ? 'ok' : 'warn'}
                label={`配对：${pairText(st().pair)}`}
                detail={`pair=${st().pair || ''}`}
              />
              <Chip
                tone={coverage()?.matched ? 'ok' : 'warn'}
                label={`覆盖 ${Number(coverage()?.expected) || 0} / ${Number(coverage()?.actual) || 0}`}
              />
              <Show when={st().config_valid}>
                <Chip tone="ok" label="nginx 配置可解析" />
              </Show>
            </div>

            <div class="waf-kv-grid">
              <div class="waf-cell">
                <span class="waf-cell-label">启用状态</span>
                <span class="waf-cell-value">
                  {enabled()
                    ? '已生效（规则正在拦截）'
                    : st().pair === 'none'
                      ? '未启用'
                      : '未生效（按下方原因处理）'}
                </span>
              </div>
              <div class="waf-cell" title={`pair=${st().pair || ''}`}>
                <span class="waf-cell-label">两文件配对</span>
                <span class="waf-cell-value">{pairText(st().pair)}</span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">覆盖度（期望/实际）</span>
                <span class="waf-cell-value">
                  {Number(coverage()?.expected) || 0} / {Number(coverage()?.actual) || 0}
                  {coverage()?.matched ? '（完整）' : '（不完整）'}
                </span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">声明面</span>
                <span class="waf-cell-value">
                  {maps()?.exists ? `${bytesText(maps()?.size)} · ${shortSha(maps()?.sha256)}` : '未写入'}
                </span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">执行面</span>
                <span class="waf-cell-value">
                  {server()?.exists ? `${bytesText(server()?.size)} · ${shortSha(server()?.sha256)}` : '未写入'}
                </span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">nginx -T marker</span>
                <span class="waf-cell-value">
                  声明面 {marker()?.maps ? '命中' : '未命中'} / 执行面 {marker()?.server ? '命中' : '未命中'}
                </span>
              </div>
            </div>

            <p class="waf-path">
              声明面：{maps()?.path || '/etc/nginx/conf.d/kore-waf-p1-maps.conf'}
              （{maps()?.exists ? (maps()?.marker_present ? 'marker 正常' : 'marker 缺失，可能被手工改过') : '尚未写入'}）
            </p>
            <p class="waf-path">
              执行面：{server()?.path || '/etc/nginx/conf.d/kore-waf-p1-server.inc'}
              （{server()?.exists ? (server()?.marker_present ? 'marker 正常' : 'marker 缺失，可能被手工改过') : '尚未写入'}）
            </p>

            <Show when={st().summary}>
              <p class="waf-p1-summary">{st().summary}</p>
            </Show>

            <Show when={st().rules_error}>
              <Notice tone="fail" title="已落盘规则解析失败，表单未回填">
                <p>{st().rules_error}</p>
              </Notice>
            </Show>
            <Show when={backfilled() && !touched() && !st().rules_error}>
              <p class="waf-hint">表单已按当前落盘规则回填（改过的内容不会被状态刷新覆盖）；修改后点「更新流量规则」会整份重写两份片段。</p>
            </Show>

            <Show when={errorCode() === 'E_NEED_ROOT' || errorCode() === 'E_UNSUPPORTED'}>
              <ApiFailure
                err={
                  new ApiError({
                    code: errorCode(),
                    message: st().summary || 'P1 状态不可用',
                    hint: st().hint,
                  })
                }
                onRetry={() => void load()}
              />
            </Show>

            <Show when={!enabled() && !errorCode()}>
              <Show when={st().pair === 'declaration_only' || st().pair === 'server_only'}>
                <Notice tone="warn" title="两文件不完整：P1 尚未生效">
                  <p>当前：{pairText(st().pair)}。</p>
                  <p>
                    {st().pair === 'server_only'
                      ? '只有执行面时 nginx 会因 $kore_waf_ua_block / $kore_waf_scan_block 未定义而拒绝配置；建议先点「关闭流量规则」清理，再重新启用。'
                      : '只有声明面时规则是惰性的（没有 if 消费），流量不变；重新启用即可补齐执行面。'}
                  </p>
                  <p>
                    执行面要真正生效，site 必须在每个 server{} 内固定 include /etc/nginx/conf.d/kore-waf-*.inc：先升级 site 到 0.10.0，并重渲染全部已管理 vhost，再回来重新启用。
                  </p>
                </Notice>
              </Show>
              <Show when={st().pair === 'both'}>
                <Notice tone="warn" title="两文件都在，但 nginx 没有确认规则生效">
                  <p>{st().summary}</p>
                  <p>{coverageText(coverage() ?? null)}</p>
                  <p>
                    常见原因：site 未升级到 0.10.0 / 只重渲染了部分 vhost（执行面没有被每个 server 引入），或 $kore_waf_* map 被其它片段重复定义。
                  </p>
                  <pre class="waf-cmd">
                    {"sudo nginx -T | grep -c 'kore-waf-p1-server.inc'\nsudo nginx -T | grep -n 'kore_waf_ua_block\\|kore_waf_scan_block'"}
                  </pre>
                </Notice>
              </Show>
              <Show when={st().pair === 'none'}>
                <EmptyState
                  compact
                  title="P1 流量规则尚未启用"
                  description="在下面填写 UA 黑名单 / 目录扫描 / 防盗链后点「启用流量规则」（会先弹二次确认）。"
                  actionText="去填写规则"
                  onAction={() => uaInput?.focus()}
                />
              </Show>
            </Show>
            <Show when={enabled() && st().hint}>
              <p class="waf-hint">{st().hint}</p>
            </Show>
          </>
        )}
      </Show>

      <div class="waf-form-grid waf-form-narrow">
        <Field
          id="waf-p1-ua"
          label="UA 黑名单（每行一个 token，禁空白、单条 ≤128 字节）"
          help="不支持的整段 UA 会被拒绝；建议以 ^ 锚定（例：^sqlmap）"
          class="waf-field-wide"
        >
          {(control) => (
            <textarea
              {...control}
              ref={(el) => (uaInput = el)}
              class="field-input waf-textarea"
              rows={4}
              autocomplete="off"
              spellcheck="false"
              placeholder={'sqlmap\nnikto\nnmap'}
              value={ua()}
              disabled={!editable()}
              onInput={(event) => {
                setTouched(true)
                setUa(event.currentTarget.value)
              }}
            />
          )}
        </Field>

        <label class="waf-check waf-field-wide">
          <input
            type="checkbox"
            checked={scanToggle()}
            disabled={!editable()}
            onChange={(event) => {
              setTouched(true)
              setScanToggle(event.currentTarget.checked)
            }}
          />
          <span>启用目录扫描拦截（按 URI 前缀，命中返回 444）</span>
        </label>

        <Field
          label="目录扫描前缀（每行一个，/ 开头且 / 结尾）"
          help="例：/.git/；只有勾选上面的开关才会随 P1 下发"
          class="waf-field-wide"
        >
          {(control) => (
            <textarea
              {...control}
              class="field-input waf-textarea"
              rows={3}
              autocomplete="off"
              spellcheck="false"
              placeholder={'/.git/\n/wp-admin/\n/.svn/'}
              value={scanners()}
              disabled={!editable() || !scanToggle()}
              onInput={(event) => {
                setTouched(true)
                setScanners(event.currentTarget.value)
              }}
            />
          )}
        </Field>

        <Field
          label="防盗链允许域名（每行一个）"
          help="自动去首尾空白并转小写；留空 = 不做防盗链"
          class="waf-field-wide"
        >
          {(control) => (
            <textarea
              {...control}
              class="field-input waf-textarea"
              rows={3}
              autocomplete="off"
              spellcheck="false"
              placeholder={'example.com\n*.example.com'}
              value={referer()}
              disabled={!editable()}
              onInput={(event) => {
                setTouched(true)
                setReferer(event.currentTarget.value)
              }}
            />
          )}
        </Field>
      </div>

      <div class="waf-form-ops">
        <button
          type="button"
          class="btn btn-primary"
          disabled={!editable()}
          title={writable() ? (step() ? '请先在上方确认条里点「确认」或「取消」' : '') : '当前 root 通道 / nginx 不可写（原因见上方状态卡）'}
          onClick={() => begin('enable')}
        >
          {enabled() ? '更新流量规则' : '启用流量规则'}
        </button>
        <Show when={maps()?.exists || server()?.exists}>
          <button
            type="button"
            class="btn waf-danger"
            disabled={!canDisable() || !!step()}
            title={step() ? '请先在上方确认条里点「确认」或「取消」' : canDisable() ? '' : '当前没有可用的 root 通道（原因见上方状态卡）'}
            onClick={() => begin('disable')}
          >
            关闭流量规则
          </button>
        </Show>
      </div>

      <p class="waf-hint">
        {busy()
          ? '正在执行：写声明面 → 写执行面 → nginx -t → nginx -T（marker / 唯一性 / 覆盖度）→ reload；任一步失败会按操作前内容回滚，不会假成功。'
          : step()
            ? '请在上方确认条里点「确认」或「取消」；确认期间表单已锁定，确认文案与提交参数一致。'
            : writable()
              ? '启用 / 更新与关闭都会先弹二次确认；启停在两文件事务中执行，失败会自动回滚且不 reload nginx。加载状态时会按已落盘规则回填表单，你改过的内容不会被自动覆盖。'
              : !loaded()
                ? '正在读取 P1 流量规则状态…'
                : '当前不能写入：上方状态卡给出了原因与下一步（root 服务 / nginx 安装或配置 / site 升级）。'}
      </p>

      <Show when={resultMsg()}>
        <p class={['waf-msg', { 'is-ok': resultTone() === 'ok', 'is-fail': resultTone() === 'fail' }]} aria-live="polite">
          {resultMsg()}
        </p>
      </Show>

      <Show when={applyError()}>
        {(err) => {
          const detail = () => parseDetail(err().detail)
          const reverted = () => (typeof detail().reverted === 'boolean' ? (detail().reverted as boolean) : undefined)
          const configValid = () =>
            typeof detail().config_valid === 'boolean' ? (detail().config_valid as boolean) : undefined
          const verified = () => (typeof detail().verified === 'boolean' ? (detail().verified as boolean) : undefined)
          const cov = () => detailCoverage(detail())
          const code = () => err().code
          return (
            <>
              <Show
                when={code() === 'E_CONFLICT' || code() === 'E_UNSUPPORTED' || code() === 'E_UPSTREAM'}
                fallback={
                  <Show
                    when={code() === 'E_INVALID'}
                    fallback={<ApiFailure err={err()} verb="操作流量规则" />}
                  >
                    <Notice tone="fail" title="规则内容不合法，未写入宿主 nginx">
                      <p>{err().message || '后端拒绝了这份规则内容。'}</p>
                      <p>按提示修正后重试；UA 规则只能是不含空白的产品 token（如 sqlmap），不能粘贴整段 UA；防盗链不能单独启用。</p>
                    </Notice>
                  </Show>
                }
              >
                <div class="waf-callout is-fail" role="alert">
                  <div class="waf-callout-title">
                    {code() === 'E_CONFLICT'
                      ? '检测到规则冲突或覆盖缺口，本次变更已回滚'
                      : code() === 'E_UNSUPPORTED'
                        ? '宿主机 nginx 不满足 P1 的写入 / 生效条件'
                        : 'nginx 执行失败，本次变更已回滚'}
                  </div>
                  <p class="waf-callout-text">{err().message || '原因未知'}</p>
                  <p class="waf-callout-text">{rollbackSentence(reverted())}</p>
                  <Show when={code() === 'E_CONFLICT'}>
                    <p class="waf-callout-text">
                      常见原因：其它片段重复定义了 $kore_waf_ua_block / $kore_waf_scan_block（后写者覆盖先写者，nginx -t
                      不会报错）；或 site 只重渲染了部分 vhost，执行面没有覆盖每个 server{}。
                    </p>
                    <p class="waf-callout-text">怎么办：先升级 site 到 0.10.0 并重渲染全部 vhost；确认 $kore_waf_* 的 map 定义只有一份后再重试。</p>
                  </Show>
                  <Show when={code() === 'E_UNSUPPORTED'}>
                    <p class="waf-callout-text">
                      最常见原因：site 还没升级到 0.10.0，或升级后没有重渲染全部 vhost——执行面没有被任何 server{}
                      include；也可能是 nginx -T 本身失败。
                    </p>
                    <p class="waf-callout-text">怎么办：先升级 site 到 0.10.0 并重渲染全部 vhost，确认 nginx -t 通过后再重试。</p>
                  </Show>
                  <Show when={code() === 'E_UPSTREAM'}>
                    <p class="waf-callout-text">
                      修复 nginx 配置后重试；不要手工编辑 kore-waf-p1-*.conf / .inc，下次启停会被覆盖。
                    </p>
                  </Show>
                  <Show when={cov()}>
                    <p class="waf-callout-text">{coverageText(cov())}</p>
                  </Show>
                  <pre class="waf-cmd">
                    {"sudo nginx -t\nsudo nginx -T | grep -c 'kore-waf-p1-server.inc'"}
                  </pre>
                  <FieldsBlock
                    reverted={reverted()}
                    configValid={configValid()}
                    verified={verified()}
                  />
                  <StepsBlock steps={detailSteps(detail())} />
                  <details class="waf-details">
                    <summary>查看原始错误</summary>
                    <pre>{`code: ${err().code}\nstatus: ${err().status}\ndetail: ${
                      err().detail === undefined ? '—' : JSON.stringify(err().detail, null, 2)
                    }`}</pre>
                  </details>
                </div>
              </Show>
            </>
          )
        }}
      </Show>

      <Show when={result()}>
        {(value) => (
          <details class="waf-details waf-subsection">
            <summary>查看本次结果详情</summary>
            <FieldsBlock
              reverted={value().reverted}
              configValid={value().config_valid}
              verified={value().verified}
            />
            <p class="waf-hint">{coverageText(value().coverage ?? null)}</p>
            <StepsBlock steps={value().steps} />
          </details>
        )}
      </Show>

      <ConfirmDialog
        open={pending() !== null}
        title={confirmTitle()}
        message={confirmMessage()}
        tone={pending()?.step === 'disable' ? 'danger' : 'default'}
        confirmText={confirmText()}
        busy={busy()}
        onConfirm={() => void apply()}
        onCancel={() => {
          if (!busy()) {
            setStep('')
            setPending(null)
          }
        }}
      />
    </Section>
  )
}
