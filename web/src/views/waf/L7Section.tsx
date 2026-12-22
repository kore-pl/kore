// CC 限流（nginx HTTP 层，waf.l7.*）：状态 / 表单 / 二次确认 / 结果。
// 契约：waf.l7.status {}、waf.l7.enable { rate:1..1000, burst?:1..1000, status?:429|503, confirm:true }、
//       waf.l7.disable { confirm:true }。片段固定为 /etc/nginx/conf.d/kore-waf-cc.conf，
// 依次过 nginx -t → nginx -T（marker）→ nginx -s reload，任一步失败按操作前内容回滚。
// 状态是「片段存在 + nginx -T 含 marker」同时成立才算生效，不把「文件写了」当「已生效」。
import { For, Show, createEffect, createSignal, onSettled } from 'solid-js'
import { ApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import Field from '../../components/Field'
import Loading from '../../components/Loading'
import { wafApi } from './api'
import { bytesText, detailSteps, parseDetail, shortSha } from './format'
import type { L7ApplyResult, L7StatusResult } from './types'
import { ApiFailure, Chip, KeyValues, Notice, Section, StepsBlock } from './ui'

interface L7SectionProps {
  generation: number
  onChanged: () => void
}

interface L7Params {
  rate: number
  burst: number
  status: 429 | 503
}

type L7Pending = { step: 'enable'; params: L7Params } | { step: 'disable' } | null

const STATUS_OPTIONS: Array<{ v: 429 | 503; label: string }> = [
  { v: 429, label: '429 请求过多（Too Many Requests）' },
  { v: 503, label: '503 服务不可用（默认）' },
]

function statusText(code: number | undefined): string {
  if (Number(code) === 429) return '429 请求过多'
  if (Number(code) === 503) return '503 服务不可用'
  return '—'
}

export default function L7Section(props: L7SectionProps) {
  let disposed = false
  let seq = 0
  const [data, setData] = createSignal<L7StatusResult | null>(null)
  const [loaded, setLoaded] = createSignal(false)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [step, setStep] = createSignal<'' | 'enable' | 'disable'>('')
  const [pending, setPending] = createSignal<L7Pending>(null)
  const [touched, setTouched] = createSignal(false)
  const [rate, setRate] = createSignal('10')
  const [burst, setBurst] = createSignal('')
  const [status, setStatus] = createSignal<429 | 503>(503)
  const [result, setResult] = createSignal<L7ApplyResult | null>(null)
  const [applyError, setApplyError] = createSignal<ApiError | null>(null)
  const [resultMsg, setResultMsg] = createSignal('')
  const [resultTone, setResultTone] = createSignal<'ok' | 'fail' | ''>('')
  const [stepsDetail, setStepsDetail] = createSignal<Array<{ action: string; ok: boolean; detail?: string }>>([])
  const [rolledBack, setRolledBack] = createSignal<boolean | undefined>(undefined)
  let rateInput: HTMLInputElement | undefined

  const fragment = () => data()?.fragment
  const dump = () => data()?.dump
  const errorCode = () => data()?.error_code || ''
  const enabled = () => !!data()?.enabled
  const writable = () => !!loaded() && !!data()?.available && !errorCode() && !busy()
  const editable = () => writable() && !step()

  async function load() {
    const id = ++seq
    setLoaded(false)
    setError(null)
    try {
      const snapshot = await wafApi.l7Status()
      if (disposed || id !== seq) return
      setData(snapshot)
      const frag = snapshot.fragment
      if (!touched()) {
        if (frag?.rate) setRate(String(frag.rate))
        setBurst(frag?.burst ? String(frag.burst) : '')
        setStatus(frag?.status === 429 ? 429 : 503)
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

  function readParams(): { params: L7Params } | { err: string } {
    const rateText = rate().trim()
    const rateValue = Number(rateText)
    if (!/^\d+$/.test(rateText) || rateValue < 1 || rateValue > 1000) {
      return { err: '限速速率要填 1–1000 之间的整数（例：10 表示每个 IP 每秒最多 10 个请求）' }
    }
    const burstText = burst().trim()
    let burstValue = 0
    if (burstText) {
      burstValue = Number(burstText)
      if (!/^\d+$/.test(burstText) || burstValue < 1 || burstValue > 1000) {
        return { err: '突发额度留空表示不加突发；要填就填 1–1000 之间的整数（例：20）' }
      }
    }
    const statusValue = status()
    if (statusValue !== 429 && statusValue !== 503) return { err: '超限返回码只能选 429 或 503' }
    return { params: { rate: rateValue, burst: burstValue, status: statusValue } }
  }

  function begin(action: 'enable' | 'disable') {
    if (action === 'enable' && !writable()) return
    if (action === 'disable' && !writable()) return
    setResult(null)
    setApplyError(null)
    setResultMsg('')
    if (action === 'enable') {
      const parsed = readParams()
      if ('err' in parsed) {
        setResultMsg(parsed.err)
        setResultTone('fail')
        return
      }
      // 打开确认时冻结参数：确认文案与请求体共用同一份快照，确认期间改表单不会漂移。
      setPending({ step: 'enable', params: parsed.params })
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
    setStepsDetail([])
    setRolledBack(undefined)
    let changed = false
    try {
      const result =
        action.step === 'enable'
          ? await wafApi.l7Enable({ ...action.params, confirm: true })
          : await wafApi.l7Disable()
      if (disposed) return
      setResult(result)
      setStepsDetail(result?.steps ?? [])
      const ok = !!result?.verified && (!!result?.applied || (action.step === 'disable' && !!result?.already_disabled))
      if (ok) {
        setTouched(false)
        if (action.step === 'disable' && !result.applied && result.already_disabled) {
          setResultMsg('CC 限流本来就是关闭状态（片段原本就不存在），未执行任何提权动作；已刷新上方状态。')
        } else if (action.step === 'disable') {
          setResultMsg('CC 限流已关闭：片段已删除并 reload nginx（nginx -t / reload 均通过）；上方 nft 数据面的防护不受影响。')
        } else {
          setResultMsg(
            `CC 限流已生效：每 IP 每秒 ${action.params.rate} 个请求${
              action.params.burst ? `（突发 ${action.params.burst}）` : ''
            }，超限返回 ${action.params.status}；nginx -t / -T / reload 全部通过，片段已回读确认。`,
          )
        }
        setResultTone('ok')
        changed = true
        props.onChanged()
      } else if (result?.applied) {
        setResultMsg(`操作已下发，但没有通过最终校验${result ? '' : '（请刷新状态核对片段与 nginx -T）'}`)
        setResultTone('fail')
      } else {
        setResultMsg('没有确认到 CC 限流状态改变（请刷新状态核对）')
        setResultTone('fail')
      }
    } catch (err) {
      if (disposed) return
      const apiError = err as ApiError
      const detail = parseDetail(apiError.detail)
      setStepsDetail(detailSteps(detail))
      setRolledBack(typeof detail.rolled_back === 'boolean' ? detail.rolled_back : undefined)
      setApplyError(apiError)
    } finally {
      setBusy(false)
      setStep('')
      setPending(null)
      // 成功路径由 onChanged 统一触发刷新；失败路径自己重读状态，保证错误与状态一致。
      if (!disposed && !changed) void load()
    }
  }

  const confirmTitle = () => {
    if (pending()?.step === 'disable') return '关闭 CC 限流？'
    return enabled() ? '更新 CC 限流参数？' : '启用 CC 限流？'
  }
  const confirmMessage = () => {
    const action = pending()
    if (!action) return ''
    if (action.step === 'disable') {
      return '关闭会删除 CC 限流片段并 reload nginx，限速立即失效（上方 nft 数据面的封禁 / 防护不受影响）。确定关闭？'
    }
    const code = action.params.status
    return enabled()
      ? `更新会重写 /etc/nginx/conf.d/kore-waf-cc.conf 并 reload nginx：全站按客户端 IP 限速，超限请求返回 ${code}。确定更新？`
      : `启用会写入 /etc/nginx/conf.d/kore-waf-cc.conf，依次执行 nginx -t / -T 并在全部通过后 reload nginx；全站按客户端 IP 限速，超限请求返回 ${code}。确定启用？`
  }
  const confirmText = () => {
    if (pending()?.step === 'disable') return '确认关闭'
    return enabled() ? '确认更新' : '确认启用'
  }

  return (
    <Section
      title="CC 限流"
      description="按客户端 IP 限速（nginx HTTP 层，独立于上方 nft 数据面）。"
      aside={
        <button type="button" class="btn btn-ghost" onClick={() => void load()}>
          刷新
        </button>
      }
    >
      <Show when={!loaded() && !error()}>
        <Loading label="正在读取 CC 限流状态…" />
      </Show>

      <Show when={error()}>
        {(err) => (
          <>
            <Show
              when={err().code === 'E_NOTFOUND'}
              fallback={<ApiFailure err={err()} verb="读取 CC 限流状态" onRetry={() => void load()} />}
            >
              <Notice tone="warn" title="当前安装的 WAF 插件还没有 CC 限流（waf.l7.*）">
                <p>CC 限流从 WAF 插件 0.7.0 起提供；当前版本没有这个方法，页面上其它 nft 防护不受影响。</p>
                <p>到「软件商店 → 插件管理」把 WAF 升级到 0.7.x（或更高），刷新本页后即可配置。</p>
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
              <Chip
                tone={enabled() ? 'ok' : 'na'}
                label={
                  enabled()
                    ? 'CC 限流已生效'
                    : fragment()?.exists
                      ? '片段已写入，未确认生效'
                      : 'CC 限流未启用'
                }
              />
              <Chip tone={st().available ? 'ok' : 'warn'} label={st().available ? 'nginx 已就绪' : 'nginx 不可用'} />
            </div>

            <div class="waf-kv-grid">
              <div class="waf-cell">
                <span class="waf-cell-label">限速速率</span>
                <span class="waf-cell-value">
                  {fragment()?.rate ? `${fragment()?.rate} 请求/秒/IP` : '—'}
                </span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">突发额度</span>
                <span class="waf-cell-value">
                  {fragment()?.burst
                    ? `${fragment()?.burst} 个请求`
                    : fragment()?.exists
                      ? '未设置（不额外放行突发）'
                      : '—'}
                </span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">超限返回</span>
                <span class="waf-cell-value">{statusText(fragment()?.status)}</span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">片段大小</span>
                <span class="waf-cell-value">{fragment()?.exists ? bytesText(fragment()?.size) : '未写入'}</span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">片段摘要</span>
                <span class="waf-cell-value">{shortSha(fragment()?.sha256)}</span>
              </div>
              <div class="waf-cell">
                <span class="waf-cell-label">生效性检查</span>
                <span class="waf-cell-value">
                  {dump()?.checked
                    ? dump()?.ok
                      ? dump()?.contains_marker
                        ? 'nginx -T 已包含片段'
                        : 'nginx -T 未包含片段'
                      : 'nginx -T 未通过'
                    : '未执行'}
                </span>
              </div>
            </div>

            <p class="waf-path">
              片段：{fragment()?.path || '/etc/nginx/conf.d/kore-waf-cc.conf'}
              {fragment()?.exists
                ? fragment()?.marker_present
                  ? '（marker 正常）'
                  : '（marker 缺失，可能被手工改过）'
                : '（尚未写入）'}
            </p>

            <Show when={st().hint && !errorCode()}>
              <p class="waf-hint">{st().hint}</p>
            </Show>

            <Show when={errorCode() === 'E_NEED_ROOT' || errorCode() === 'E_UNSUPPORTED'}>
              <ApiFailure
                err={
                  new ApiError({
                    code: errorCode(),
                    message: st().hint || 'CC 限流状态不可用',
                    hint: st().hint,
                  })
                }
                onRetry={() => void load()}
              >
                <Show when={errorCode() === 'E_UNSUPPORTED' && dump()?.detail}>
                  <details class="waf-details">
                    <summary>查看 nginx -T 首行错误</summary>
                    <pre>{dump()?.detail}</pre>
                  </details>
                </Show>
              </ApiFailure>
            </Show>

            <Show when={errorCode() === 'E_NOTFOUND'}>
              <Notice tone="warn" title="当前安装的 WAF 插件还没有 CC 限流（waf.l7.*）">
                <p>到「软件商店 → 插件管理」把 WAF 升级到 0.7.x 后刷新本页。</p>
                <a class="btn btn-ghost" href="#/store/plugins">
                  打开软件商店
                </a>
              </Notice>
            </Show>

            <Show when={!errorCode() && !fragment()?.exists}>
              <EmptyState
                compact
                title="CC 限流尚未启用"
                description="在下面设置「每 IP 每秒请求数」后点「启用 CC 限流」（会先弹二次确认）。"
                actionText="去填写参数"
                onAction={() => rateInput?.focus()}
              />
            </Show>

            <Show when={!errorCode() && fragment()?.exists && !dump()?.contains_marker}>
              <Notice tone="warn" title="片段已写入，但 nginx -T 里没有它（写了但没生效）">
                <p>最常见原因是 /etc/nginx/conf.d 没有被 include 在 http 上下文。</p>
                <p>确认 nginx.conf 的 http {} 含 include /etc/nginx/conf.d/*.conf; 后刷新本页；必要时先停用再重新启用一次。</p>
                <pre class="waf-cmd">
                  {"grep -n 'conf.d/\\*.conf' /etc/nginx/nginx.conf\nsudo nginx -T | grep kore-waf-cc"}
                </pre>
              </Notice>
            </Show>
          </>
        )}
      </Show>

      <div class="waf-form-grid waf-form-narrow">
        <Field
          id="waf-l7-rate"
          label="每 IP 每秒请求数（必填，1–1000）"
          help="例：10 表示每个来源 IP 每秒最多 10 个请求"
        >
          {(control) => (
            <input
              {...control}
              ref={(el) => (rateInput = el)}
              class="field-input"
              type="number"
              min={1}
              max={1000}
              step={1}
              autocomplete="off"
              placeholder="10"
              value={rate()}
              disabled={!editable()}
              onInput={(event) => {
                setTouched(true)
                setRate(event.currentTarget.value)
              }}
            />
          )}
        </Field>
        <Field label="突发额度（可选，1–1000）" help="留空表示不加突发">
          {(control) => (
            <input
              {...control}
              class="field-input"
              type="number"
              min={1}
              max={1000}
              step={1}
              autocomplete="off"
              placeholder="20（留空表示不加突发）"
              value={burst()}
              disabled={!editable()}
              onInput={(event) => {
                setTouched(true)
                setBurst(event.currentTarget.value)
              }}
            />
          )}
        </Field>
        <Field label="超限返回码" help="超限请求返回给客户端的 HTTP 状态码">
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={String(status())}
              disabled={!editable()}
              onChange={(event) => {
                setTouched(true)
                setStatus(event.currentTarget.value === '429' ? 429 : 503)
              }}
            >
              <For each={STATUS_OPTIONS}>{(item) => <option value={String(item.v)}>{item.label}</option>}</For>
            </select>
          )}
        </Field>
      </div>

      <div class="waf-form-ops">
        <button
          type="button"
          class="btn btn-primary"
          disabled={!editable()}
          title={writable() ? (step() ? '请先在上方确认条里点「确认」或「取消」' : '') : '当前 nginx / root 通道不可写（原因见上方状态卡）'}
          onClick={() => begin('enable')}
        >
          {enabled() ? '更新限流参数' : '启用 CC 限流'}
        </button>
        <Show when={fragment()?.exists}>
          <button
            type="button"
            class="btn waf-danger"
            disabled={!editable()}
            title={writable() ? (step() ? '请先在上方确认条里点「确认」或「取消」' : '') : '当前 nginx / root 通道不可写（原因见上方状态卡）'}
            onClick={() => begin('disable')}
          >
            关闭 CC 限流
          </button>
        </Show>
      </div>

      <p class="waf-hint">
        {busy()
          ? '正在执行：写入片段 → nginx -t → nginx -T → nginx -s reload（任一步失败会回滚，不会假成功）。'
          : step()
            ? '请在上方确认条里点「确认」或「取消」；确认期间表单已锁定，确认文案与提交参数一致。'
            : writable()
              ? '启用 / 更新与关闭都会先弹二次确认；提交后按 nginx -t → nginx -T（确认片段被 include）→ nginx -s reload 顺序执行，任一步失败自动回滚到操作前内容。'
              : !loaded()
                ? '正在读取 CC 限流状态…'
                : '当前不能写入：上方状态卡给出了原因与下一步（root 服务 / nginx 安装或 conf.d include）。'}
      </p>

      <Show when={resultMsg()}>
        <p class={['waf-msg', { 'is-ok': resultTone() === 'ok', 'is-fail': resultTone() === 'fail' }]} aria-live="polite">
          {resultMsg()}
        </p>
      </Show>

      <Show when={applyError()}>
        {(err) => (
          <>
            <ApiFailure
              err={err()}
              verb="操作 CC 限流"
              commands={
                err().code === 'E_UNSUPPORTED' || err().code === 'E_UPSTREAM'
                  ? ['sudo nginx -t', 'sudo systemctl status nginx']
                  : undefined
              }
            />
            <Show when={rolledBack() !== undefined}>
              <p class="waf-hint">
                {rolledBack()
                  ? '本次变更已按操作前内容还原，运行中的 nginx 仍是旧配置（未 reload）；没有把「命令执行过」当成「防护已生效」。'
                  : '回滚动作未完成：运行中的 nginx 可能已读到新片段，请按内核备份立即处置，再执行 nginx -t。'}
              </p>
            </Show>
            <Show when={stepsDetail().length > 0}>
              <StepsBlock steps={stepsDetail()} title="查看回滚步骤" />
            </Show>
          </>
        )}
      </Show>

      <Show when={result()}>
        {(value) => (
          <details class="waf-details waf-subsection">
            <summary>查看本次结果详情</summary>
            <KeyValues
              items={[
                ['已下发', value().applied ? '是' : '否'],
                ['回读校验通过', value().verified ? '是' : '否'],
                ['当前启用状态', value().enabled ? '已生效' : '未生效'],
                ['回滚到操作前内容', value().rolled_back === undefined ? '未返回' : value().rolled_back ? '是' : '否'],
              ]}
            />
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
