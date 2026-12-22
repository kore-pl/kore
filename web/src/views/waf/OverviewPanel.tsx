// 概览：引擎 / 数据面状态、防护模式与防护等级。
// 契约：waf.status（只读）与 waf.toggle { mode, level?, confirm? }（写，需 root-action 通道）。
// 没有提权通道时整页只读：按钮禁用并说明「缺什么、怎么补」，不允许能填到提交才报错。
import { For, Show, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import ConfirmDialog from '../../components/ConfirmDialog'
import Loading from '../../components/Loading'
import { wafApi } from './api'
import { failureLine, hasRootProblem, levelText, modeText } from './format'
import type { WafStatus } from './types'
import { ApiFailure, Chip, Msg, Notice, Section, Stat } from './ui'

interface OverviewPanelProps {
  status: WafStatus | null
  loading: boolean
  error: ApiError | null
  canWrite: boolean
  lockedWhy: string
  onReload: () => void
}

type ModeId = 'observe' | 'enforce' | 'off'
type Pending = { kind: 'off' } | { kind: 'mode'; mode: Exclude<ModeId, 'off'> } | null

const MODES: Array<{ id: ModeId; title: string; desc: string }> = [
  {
    id: 'observe',
    title: '只记录不拦截',
    desc: '命中规则只计数和记日志，请求照常放行。用来先观察规则有没有误伤。',
  },
  {
    id: 'enforce',
    title: '直接拦截',
    desc: '命中规则直接丢包：封禁名单、扫描限速、并发上限全部生效。',
  },
  {
    id: 'off',
    title: '关闭防护',
    desc: '清空规则，封禁名单保留但不再生效。',
  },
]

const LEVELS: Array<{ id: 'loose' | 'standard' | 'strict'; title: string; desc: string }> = [
  {
    id: 'loose',
    title: '宽松',
    desc: '只保留 IP 封禁名单，不做扫描限速与并发限制。排障或活动期间临时放宽时用。',
  },
  {
    id: 'standard',
    title: '标准',
    desc: '封禁名单 + SYN 扫描限速（每源 60 次/秒）+ 单 IP 并发上限 200。日常推荐。',
  },
  {
    id: 'strict',
    title: '严格',
    desc: '在标准之上再加：丢弃畸形连接、限制 SSH 暴力破解（每源 10 次/分钟）。对外服务推荐。',
  },
]

export default function OverviewPanel(props: OverviewPanelProps) {
  const [modeBusy, setModeBusy] = createSignal(false)
  const [levelBusy, setLevelBusy] = createSignal(false)
  const [modeMsg, setModeMsg] = createSignal('')
  const [modeTone, setModeTone] = createSignal<'ok' | 'fail' | 'warn' | ''>('')
  const [levelMsg, setLevelMsg] = createSignal('')
  const [levelTone, setLevelTone] = createSignal<'ok' | 'fail' | 'warn' | ''>('')
  const [pending, setPending] = createSignal<Pending>(null)
  let disposed = false

  onSettled(() => () => {
    disposed = true
  })

  const backend = () => props.status?.backend
  // 通道存在 ≠ 有 root：kored 非 root 启动时动作会被拒成 E_NEED_ROOT，原因写在 reason / hint 里。
  const rootMissing = () => hasRootProblem(backend()?.reason, backend()?.hint, props.status?.hint)
  const currentMode = (): ModeId => {
    const mode = backend()?.mode
    return mode === 'observe' || mode === 'enforce' ? mode : 'off'
  }
  const currentLevel = () => backend()?.level || props.status?.level || ''
  const engineText = () => {
    const st = props.status
    if (!st?.available) return '未检测到'
    return `${st.engine || '—'}${st.version ? ` · ${st.version}` : ''}`
  }

  function chooseMode(mode: ModeId) {
    if (!props.canWrite || modeBusy() || levelBusy()) return
    if (mode === currentMode()) {
      setModeMsg(`当前已是「${modeText(mode)}」，无需切换。`)
      setModeTone('')
      return
    }
    setModeMsg('')
    setPending(mode === 'off' ? { kind: 'off' } : { kind: 'mode', mode })
  }

  async function applyMode() {
    const action = pending()
    if (!action || modeBusy()) return
    const mode: ModeId = action.kind === 'off' ? 'off' : action.mode
    setModeBusy(true)
    setModeMsg('正在下发规则并回读校验…')
    setModeTone('')
    try {
      const data = await wafApi.toggle(
        action.kind === 'off' ? { mode, confirm: true } : { mode },
      )
      if (disposed) return
      if (data?.applied && data?.verified) {
        setModeMsg(`已切换为「${modeText(mode)}」：规则已下发并回读确认（${(data.rules ?? []).length} 条）。`)
        setModeTone('ok')
      } else if (data?.applied) {
        setModeMsg(
          `规则已下发，但没有通过回读校验${data.hint ? `：${data.hint}` : '（建议再点一次或检查 nft 版本）'}`,
        )
        setModeTone('warn')
      } else {
        setModeMsg(`没有生效${data?.hint ? `：${data.hint}` : '（请查看状态卡的提示）'}`)
        setModeTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setModeMsg(failureLine(err as ApiError, '切换防护模式'))
      setModeTone('fail')
    } finally {
      setModeBusy(false)
      setPending(null)
      if (!disposed) props.onReload()
    }
  }

  async function applyLevel(level: 'loose' | 'standard' | 'strict') {
    if (levelBusy() || modeBusy() || !props.canWrite) return
    const mode = currentMode()
    if (mode === 'off') {
      setLevelMsg('先选择一种防护模式（只记录或直接拦截），等级才会生效。')
      setLevelTone('warn')
      return
    }
    if (level === currentLevel()) return
    setLevelBusy(true)
    setLevelMsg(`正在把防护等级切到「${levelText(level)}」并回读校验…`)
    setLevelTone('')
    try {
      const data = await wafApi.toggle({ mode, level })
      if (disposed) return
      if (data?.applied && data?.verified) {
        setLevelMsg(
          `已切换为「${levelText(level)}」：等级已生效（${(data.rules ?? []).length} 条内置规则，已回读确认）。`,
        )
        setLevelTone('ok')
      } else {
        setLevelMsg(
          `等级没有确认生效${data?.hint ? `：${data.hint}` : '（请刷新后再看当前等级）'}`,
        )
        setLevelTone('fail')
      }
    } catch (err) {
      if (disposed) return
      setLevelMsg(failureLine(err as ApiError, '切换防护等级'))
      setLevelTone('fail')
    } finally {
      setLevelBusy(false)
      if (!disposed) props.onReload()
    }
  }

  const pendingMode = () => {
    const action = pending()
    return action?.kind === 'mode' ? action.mode : ''
  }
  const confirmTitle = () =>
    pending()?.kind === 'off' ? '关闭 Web 防护？' : `切换到「${modeText(pendingMode())}」？`
  const confirmMessage = () => {
    if (pending()?.kind === 'off') {
      return '关闭后封禁名单仍在但不生效，服务器会重新暴露在扫描与暴力破解下。确定关闭防护？'
    }
    return pendingMode() === 'enforce'
      ? '切换到「直接拦截」后，命中封禁名单 / 扫描限速 / 并发上限的请求会被直接丢弃（客户端看到连接中断）。确定切换？'
      : '切换到「只记录不拦截」后，命中规则的请求不再被丢弃，服务器会重新暴露在扫描与暴力破解下（只留日志）。确定切换？'
  }

  return (
    <div class="waf-overview">
      <Section
        title="运行状态"
        description="引擎层只读探测；网络层由 kore 自己的 nft 数据面落地。"
        aside={
          <button type="button" class="btn btn-ghost" onClick={() => props.onReload()}>
            刷新
          </button>
        }
      >
        <Show when={props.loading && !props.status}>
          <Loading label="正在读取防护状态…" />
        </Show>

        <Show when={props.error}>
          {(err) => (
            <ApiFailure
              err={err()}
              verb="读取防护状态"
              commands={err().code === 'E_NEED_ROOT' ? ['sudo systemctl restart kore'] : []}
              onRetry={() => props.onReload()}
            />
          )}
        </Show>

        <Show when={props.status}>
          {(st) => (
            <>
              <div class="waf-hero">
                <div class="waf-hero-top">
                  <div class="waf-hero-heading">
                    <span class="waf-eyebrow">网络层数据面 · {backend()?.tool || 'nft'}</span>
                    <h3 class="waf-hero-title">{modeText(backend()?.mode)}</h3>
                    <p class="waf-hero-sub">
                      两层防护：引擎层按 URL / 参数拦请求（跟随宿主已装的 WAF 引擎），网络层由 kore
                      自己封 IP、限扫描、限并发。
                    </p>
                  </div>
                  <div class="waf-hero-badges">
                    <Chip
                      tone={st().available ? 'ok' : 'na'}
                      label={st().available ? '引擎已就绪' : '未装 WAF 引擎'}
                    />
                    <Chip
                      tone={backend()?.present && backend()?.mode !== 'off' ? 'ok' : 'warn'}
                      label={
                        backend()?.present ? `数据面：${modeText(backend()?.mode)}` : '数据面未初始化'
                      }
                    />
                    <Chip
                      tone={props.canWrite ? 'ok' : 'warn'}
                      label={props.canWrite ? '可执行防护操作' : '只读：没有提权通道'}
                      detail={props.canWrite ? undefined : props.lockedWhy}
                    />
                  </div>
                </div>

                <div class="waf-hero-stats">
                  <Stat label="防护引擎" value={engineText()} />
                  <Stat
                    label="引擎规则"
                    value={st().available ? `${Number(st().rules_count) || 0} 条` : '—'}
                  />
                  <Stat
                    label="IP 封禁数"
                    value={backend()?.present ? String(Number(backend()?.banned_count) || 0) : '—'}
                  />
                  <Stat
                    label="已装防护规则"
                    value={backend()?.present ? String(Number(backend()?.rules_count) || 0) : '—'}
                  />
                  <Stat label="防护模式" value={modeText(backend()?.mode)} />
                  <Stat label="防护等级" value={backend()?.present ? levelText(currentLevel()) : '—'} />
                  <Stat
                    label="数据面后端"
                    value={`${backend()?.tool || 'nft'}${
                      backend()?.table ? ` · ${backend()?.table}/${backend()?.chain || 'input'}` : ''
                    }`}
                  />
                </div>
              </div>

              {/* 降级指引：按「引擎 → nftables → 提权通道 → 表状态」顺序只给最该看的那一条。 */}
              <Show when={!st().available}>
                <Notice tone="warn" title="HTTP 层规则没有引擎在管（不影响 IP 封禁）">
                  <p>
                    kore 不内置 WAF 引擎：装了本插件也只做「IP 封禁 + SYN 扫描限速 + 并发上限」这类网络层防护。
                    需要按 URL / 参数拦截 SQL 注入、XSS 之类，请另装 ModSecurity 或 Naxsi 并启用对应 nginx 模块。
                  </p>
                  <pre class="waf-cmd">{'sudo apt install libmodsecurity3\napt install nginx-module-modsecurity   # 以发行版包名为准'}</pre>
                  <Show when={st().hint}>
                    <details class="waf-details">
                      <summary>查看后端原始提示</summary>
                      <p>{st().hint}</p>
                    </details>
                  </Show>
                  <Show when={(st().probed ?? []).length > 0}>
                    <details class="waf-details">
                      <summary>引擎探测证据（{st().probed?.length} 项）</summary>
                      <ul class="waf-source-list">
                        <For each={st().probed ?? []}>
                          {(probe) => (
                            <li>
                              <span>{probe.engine}</span>
                              <span class="waf-source-meta">
                                {probe.found ? '命中' : '未命中'} · {probe.evidence || '无证据说明'}
                              </span>
                            </li>
                          )}
                        </For>
                      </ul>
                    </details>
                  </Show>
                </Notice>
              </Show>

              <Show when={!backend()?.available}>
                <Notice tone="warn" title="本机没有 nftables，IP 封禁与基础防护用不了">
                  <p>封禁与防护规则落在 kore 自有的 nft 表里（不改宿主既有规则）。装上 nftables 后刷新本页即可。</p>
                  <pre class="waf-cmd">
                    {'sudo apt install nftables      # Debian / Ubuntu\nsudo dnf install nftables      # RHEL / Fedora'}
                  </pre>
                  <Show when={backend()?.hint || backend()?.reason}>
                    <p class="waf-hint">{backend()?.hint || backend()?.reason}</p>
                  </Show>
                </Notice>
              </Show>

              <Show when={backend()?.available && (rootMissing() || !backend()?.channel)}>
                <Notice tone="fail" title="没有可用的提权通道（写操作已禁用）">
                  <p>
                    封禁、切换模式与规则管理都要由以 root 运行的 kore 内核经提权通道执行；当前通道不可用。
                  </p>
                  <Show when={backend()?.hint || backend()?.reason}>
                    <p class="waf-hint">{backend()?.hint || backend()?.reason}</p>
                  </Show>
                  <pre class="waf-cmd">sudo systemctl restart kore</pre>
                </Notice>
              </Show>

              <Show
                when={
                  backend()?.available && backend()?.channel && !rootMissing() && !backend()?.present
                }
              >
                <Notice tone="info" title="数据面还没初始化（正常，第一次启用时自动建表）">
                  <p>点下面「只记录不拦截」或「直接拦截」会自动建 kore 自有 nft 表与封禁集合；也可以先加一个封禁 IP。</p>
                </Notice>
              </Show>
            </>
          )}
        </Show>
      </Section>

      <Section
        title="防护模式"
        description="切换后自动回读校验；关闭防护与观察↔拦截切换都要二次确认。"
      >
        <div class="waf-option-grid">
          <For each={MODES}>
            {(item) => (
              <button
                type="button"
                class={['waf-option', { 'is-active': currentMode() === item.id }]}
                aria-pressed={currentMode() === item.id ? 'true' : 'false'}
                disabled={!props.canWrite || modeBusy() || levelBusy()}
                title={!props.canWrite ? props.lockedWhy : undefined}
                onClick={() => chooseMode(item.id)}
              >
                <span class="waf-option-head">
                  <span class="waf-option-title">{item.title}</span>
                  <Show when={currentMode() === item.id}>
                    <span class="waf-option-badge">当前</span>
                  </Show>
                </span>
                <span class="waf-option-desc">{item.desc}</span>
              </button>
            )}
          </For>
        </div>
        <Show when={!props.canWrite}>
          <p class="waf-hint">{props.lockedWhy}</p>
        </Show>
        <Show when={modeMsg()}>
          <Msg text={modeMsg()} tone={modeTone()} />
        </Show>
      </Section>

      <Section title="防护等级" description="在同一模式下调整内置防护的覆盖面；等级从链上回读，不是配置值。">
        <div class="waf-option-grid">
          <For each={LEVELS}>
            {(item) => (
              <button
                type="button"
                class={['waf-option', { 'is-active': currentLevel() === item.id }]}
                aria-pressed={currentLevel() === item.id ? 'true' : 'false'}
                disabled={!props.canWrite || modeBusy() || levelBusy() || currentMode() === 'off'}
                title={
                  currentMode() === 'off'
                    ? '先选择一种防护模式（只记录或直接拦截），等级才会生效'
                    : !props.canWrite
                      ? props.lockedWhy
                      : undefined
                }
                onClick={() => void applyLevel(item.id)}
              >
                <span class="waf-option-head">
                  <span class="waf-option-title">{item.title}</span>
                  <Show when={currentLevel() === item.id}>
                    <span class="waf-option-badge">当前</span>
                  </Show>
                </span>
                <span class="waf-option-desc">{item.desc}</span>
              </button>
            )}
          </For>
        </div>
        <Show when={currentMode() === 'off'}>
          <p class="waf-hint">当前防护已关闭：开启「只记录不拦截」或「直接拦截」后再选等级。</p>
        </Show>
        <Show when={!props.canWrite}>
          <p class="waf-hint">{props.lockedWhy}</p>
        </Show>
        <Show when={levelMsg()}>
          <Msg text={levelMsg()} tone={levelTone()} />
        </Show>
      </Section>

      <ConfirmDialog
        open={pending() !== null}
        title={confirmTitle()}
        message={confirmMessage()}
        tone={pending()?.kind === 'off' ? 'danger' : 'default'}
        confirmText={pending()?.kind === 'off' ? '确认关闭防护' : '确认切换'}
        busy={modeBusy()}
        onConfirm={() => void applyMode()}
        onCancel={() => {
          if (!modeBusy()) setPending(null)
        }}
      />
    </div>
  )
}
