// SSL 视图控制器：全局数据（证书 / 到期 / 归属 / 部署 / ACME / 任务）与全部写动作。
//
// 生命周期：index.tsx 在 onSettled 里调 init()，卸载时调 dispose()。
// 本视图不轮询：没有周期定时器；dispose 用 generation 作废全部在途响应，
// 并把提示 / 表单里的私钥等内存状态清空（旧 ssl.js 的 destroy 同口径）。
import { createSignal } from 'solid-js'
import type { ApiError } from '../../api/client'
import {
  RENEW_SCHEDULE,
  TIMEOUT,
  asApiError,
  availabilityOf,
  createTask,
  daysLabel,
  errText,
  fetchPlugins,
  fetchTasks,
  fmtTime,
  ssl,
} from './api'
import { SSL_PLUGIN_ID } from './api'
import type {
  ACMEAutoResult,
  ACMEBuiltinIssueResult,
  ACMEBuiltinStatus,
  ACMEIssueResult,
  ACMEStatus,
  BindingsResult,
  CertInfo,
  DeployApplyResult,
  DeployStatusResult,
  DeployStep,
  ExpiringResult,
  HTTPSStatusResult,
  PluginConfigGetResult,
  PluginConfigSetResult,
  RenewResult,
  RenewalTaskResult,
  SetBindingResult,
  RemoveBindingResult,
  SchedulerTask,
  SslListResult,
  StorageInfo,
  VerifyResult,
} from './types'

/** 插件在本机的可用状态。 */
export type PluginAvailability = 'checking' | 'missing' | 'disabled' | 'ready' | 'error'

/** 页面提示的语气。 */
export type NoticeTone = 'info' | 'ok' | 'error'

/** 一条页面级提示。 */
export interface SslNotice {
  tone: NoticeTone
  text: string
}

/** 提示条 / 结果卡的通用渲染字段。 */
export interface NoticeLine {
  tone: NoticeTone
  text: string
}

/**
 * SSL 视图控制器（类型由工厂返回值推导，不手写第二份接口）。
 */
export function createSsl() {
  // ── 插件可用性 ──────────────────────────────────────────────────────
  const [availability, setAvailability] = createSignal<PluginAvailability>('checking')
  const [availabilityError, setAvailabilityError] = createSignal('')

  // ── 证书列表 ────────────────────────────────────────────────────────
  const [certs, setCerts] = createSignal<CertInfo[]>([])
  const [storage, setStorage] = createSignal<StorageInfo | null>(null)
  const [certsError, setCertsError] = createSignal<ApiError | null>(null)
  const [certsLoading, setCertsLoading] = createSignal(false)
  const [certsLoaded, setCertsLoaded] = createSignal(false)

  // ── 到期聚合 ────────────────────────────────────────────────────────
  const [expiry, setExpiry] = createSignal<ExpiringResult | null>(null)
  const [expiryError, setExpiryError] = createSignal('')

  // ── 证书归属登记 ────────────────────────────────────────────────────
  const [bindings, setBindings] = createSignal<BindingsResult | null>(null)
  const [bindingsError, setBindingsError] = createSignal('')
  const [bindingsLoading, setBindingsLoading] = createSignal(false)
  const [bindResult, setBindResult] = createSignal<SetBindingResult | null>(null)

  // ── 部署编排 ────────────────────────────────────────────────────────
  const [deploy, setDeploy] = createSignal<DeployStatusResult | null>(null)
  const [deployError, setDeployError] = createSignal('')
  const [deployMsg, setDeployMsg] = createSignal<NoticeLine | null>(null)
  // 待执行步骤只随 deploy.apply 的结果返回；部署账本（deploy.status）的 DeployRecord 没有 steps 字段。
  const [deploySteps, setDeploySteps] = createSignal<{ cert: string; steps: DeployStep[] } | null>(null)

  // ── ACME ───────────────────────────────────────────────────────────
  const [acmeStatus, setAcmeStatus] = createSignal<ACMEStatus | null>(null)
  const [acmeStatusError, setAcmeStatusError] = createSignal('')
  const [acmeResult, setAcmeResult] = createSignal<ACMEIssueResult | null>(null)
  const [builtinStatus, setBuiltinStatus] = createSignal<ACMEBuiltinStatus | null>(null)
  const [builtinError, setBuiltinError] = createSignal('')
  const [builtinResult, setBuiltinResult] = createSignal<ACMEBuiltinIssueResult | null>(null)
  const [autoResult, setAutoResult] = createSignal<ACMEAutoResult | null>(null)

  // ── 内核定时任务（自动续期状态） ────────────────────────────────────
  const [tasks, setTasks] = createSignal<SchedulerTask[]>([])
  const [tasksError, setTasksError] = createSignal('')

  // ── 握手验证 ────────────────────────────────────────────────────────
  const [verifyHost, setVerifyHost] = createSignal('')
  const [verifyResult, setVerifyResult] = createSignal<VerifyResult | null>(null)
  const [verifyError, setVerifyError] = createSignal('')
  const [verifyLoading, setVerifyLoading] = createSignal(false)

  // ── 插件配置面板（ssl.config.get / set） ────────────────────────────
  const [config, setConfig] = createSignal<PluginConfigGetResult | null>(null)
  const [configError, setConfigError] = createSignal('')
  const [configBusy, setConfigBusy] = createSignal(false)
  const [configSaved, setConfigSaved] = createSignal<PluginConfigSetResult | null>(null)

  // ── 页面级提示 / 逐项忙碌标记 ────────────────────────────────────────
  const [notice, setNotice] = createSignal<SslNotice | null>(null)
  const [httpsStatus, setHttpsStatus] = createSignal<HTTPSStatusResult | null>(null)
  const [httpsError, setHttpsError] = createSignal('')
  const [busy, setBusy] = createSignal<Record<string, boolean>>({})

  let disposed = false
  // 每类数据一个 generation：刷新同一类时旧响应作废，不同类互不干扰。
  const gens = {
    certs: 0,
    expiry: 0,
    bindings: 0,
    deploy: 0,
    acme: 0,
    builtin: 0,
    tasks: 0,
    verify: 0,
    https: 0,
    config: 0,
  }

  function bump(key: keyof typeof gens): number {
    gens[key] += 1
    return gens[key]
  }

  function fresh(key: keyof typeof gens, gen: number): boolean {
    return !disposed && gens[key] === gen
  }

  function isBusy(key: string): boolean {
    return !!busy()[key]
  }

  function setBusyKey(key: string, value: boolean): void {
    setBusy((prev) => ({ ...prev, [key]: value }))
  }

  function dismissNotice(): void {
    setNotice(null)
  }

  // ── 数据加载 ────────────────────────────────────────────────────────
  async function loadCerts(): Promise<void> {
    const gen = bump('certs')
    setCertsLoading(true)
    setCertsError(null)
    try {
      const data = await ssl<SslListResult>('list', {})
      if (!fresh('certs', gen)) return
      setCerts(Array.isArray(data.certs) ? data.certs : [])
      setStorage(data.storage ?? null)
      setCertsLoaded(true)
    } catch (err) {
      if (!fresh('certs', gen)) return
      setCertsError(asApiError(err))
      setCerts([])
    } finally {
      if (fresh('certs', gen)) setCertsLoading(false)
    }
  }

  async function loadExpiry(): Promise<void> {
    const gen = bump('expiry')
    setExpiryError('')
    try {
      const data = await ssl<ExpiringResult>('expiring', { days: 30 })
      if (!fresh('expiry', gen)) return
      setExpiry(data)
    } catch (err) {
      if (!fresh('expiry', gen)) return
      setExpiry(null)
      setExpiryError(errText(err))
    }
  }

  async function loadBindings(): Promise<void> {
    const gen = bump('bindings')
    setBindingsLoading(true)
    setBindingsError('')
    try {
      const data = await ssl<BindingsResult>('bind.list', {})
      if (!fresh('bindings', gen)) return
      setBindings(data)
    } catch (err) {
      if (!fresh('bindings', gen)) return
      setBindings(null)
      setBindingsError(errText(err))
    } finally {
      if (fresh('bindings', gen)) setBindingsLoading(false)
    }
  }

  async function loadDeploy(): Promise<void> {
    const gen = bump('deploy')
    setDeployError('')
    try {
      const data = await ssl<DeployStatusResult>('deploy.status', {})
      if (!fresh('deploy', gen)) return
      setDeploy(data)
    } catch (err) {
      if (!fresh('deploy', gen)) return
      setDeploy(null)
      setDeployError(errText(err))
    }
  }

  async function loadAcmeStatus(): Promise<void> {
    const gen = bump('acme')
    setAcmeStatusError('')
    try {
      const data = await ssl<ACMEStatus>('acme.status', {})
      if (!fresh('acme', gen)) return
      setAcmeStatus(data)
    } catch (err) {
      if (!fresh('acme', gen)) return
      setAcmeStatus(null)
      setAcmeStatusError(errText(err))
    }
  }

  async function loadBuiltinStatus(): Promise<void> {
    const gen = bump('builtin')
    setBuiltinError('')
    try {
      const data = await ssl<ACMEBuiltinStatus>('acme.builtin.status', {})
      if (!fresh('builtin', gen)) return
      setBuiltinStatus(data)
    } catch (err) {
      if (!fresh('builtin', gen)) return
      setBuiltinStatus(null)
      setBuiltinError(errText(err))
    }
  }

  async function loadTasks(): Promise<void> {
    const gen = bump('tasks')
    setTasksError('')
    try {
      const data = await fetchTasks()
      if (!fresh('tasks', gen)) return
      setTasks(data)
    } catch (err) {
      if (!fresh('tasks', gen)) return
      setTasks([])
      setTasksError(errText(err))
    }
  }

  /** 并行刷新全部数据源；各自失败只降级自己，不拖垮整页。 */
  async function loadAll(): Promise<void> {
    await Promise.all([
      loadCerts(),
      loadExpiry(),
      loadBindings(),
      loadDeploy(),
      loadAcmeStatus(),
      loadBuiltinStatus(),
      loadTasks(),
    ])
  }

  /** 首次进入：先判定插件可用性，未装 / 未启用不发任何 invoke。 */
  async function init(): Promise<void> {
    setAvailability('checking')
    setAvailabilityError('')
    try {
      const plugins = await fetchPlugins()
      if (disposed) return
      const state = availabilityOf(plugins, SSL_PLUGIN_ID)
      setAvailability(state)
      if (state === 'ready') await loadAll()
    } catch (err) {
      if (disposed) return
      setAvailability('error')
      setAvailabilityError(errText(err))
    }
  }

  // ── 握手验证 ────────────────────────────────────────────────────────
  async function verify(host?: string): Promise<void> {
    const target = (host ?? verifyHost()).trim()
    if (!target) {
      setVerifyError('请输入 host 或 host:port 再验证')
      return
    }
    setVerifyHost(target)
    const gen = bump('verify')
    setVerifyLoading(true)
    setVerifyError('')
    setVerifyResult(null)
    try {
      const result = await ssl<VerifyResult>('verify', { domain: target }, TIMEOUT.probe)
      if (!fresh('verify', gen)) return
      setVerifyResult(result)
    } catch (err) {
      if (!fresh('verify', gen)) return
      setVerifyError(errText(err))
    } finally {
      if (fresh('verify', gen)) setVerifyLoading(false)
    }
  }

  // ── 证书操作 ────────────────────────────────────────────────────────
  async function renew(domain: string): Promise<void> {
    if (!domain) return
    const key = `renew:${domain}`
    setBusyKey(key, true)
    setNotice({ tone: 'info', text: `正在续期 ${domain}（覆盖前会先备份旧证书）…` })
    try {
      const info = await ssl<RenewResult>('renew', { domain }, TIMEOUT.renew)
      if (disposed) return
      if (info.renewed === false) {
        setNotice({ tone: 'ok', text: `${domain} 未到续期窗口（${daysLabel(info.days_left)}），未改动任何文件` })
        await Promise.all([loadCerts(), loadExpiry()])
        return
      }
      const backup = info.backup_path ? `；旧证书已备份到 ${info.backup_path}` : ''
      setNotice({
        tone: 'ok',
        text: `已续期 ${domain}，新指纹 ${info.fingerprint_sha256 || '—'}（有效期至 ${fmtTime(info.not_after)}）${backup}。正在部署到站点并回读确认…`,
      })
      await Promise.all([loadCerts(), loadExpiry()])
      await deployCert(domain, false)
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `续期失败：${errText(err)}` })
    } finally {
      setBusyKey(key, false)
    }
  }

  /** 为一张证书生成并落库自动续期任务；已有同名任务时不重复创建。 */
  async function setupRenew(name: string): Promise<boolean> {
    if (!name) return false
    const key = `renewset:${name}`
    setBusyKey(key, true)
    try {
      const plan = await ssl<RenewalTaskResult>('renew.set', { name, days_before: 30 })
      if (disposed) return false
      const task = plan.recommended_task
      if (!task || !task.name) {
        setNotice({ tone: 'error', text: '插件没有返回可创建的任务描述，请确认 ssl 插件版本' })
        return false
      }
      const current = await fetchTasks()
      if (disposed) return false
      setTasks(current)
      const existing = current.find((item) => item.name === task.name)
      if (existing) {
        setNotice({
          tone: 'info',
          text: `已有自动续期任务：${existing.name}（下次 ${fmtTime(existing.next_run_at)}），未重复创建`,
        })
        return false
      }
      const params: Record<string, unknown> = { name: task.params.name }
      if (task.params.days_before) params.days_before = task.params.days_before
      const created = await createTask({
        name: task.name,
        plugin: task.plugin,
        method: task.method,
        params,
        schedule: task.schedule || RENEW_SCHEDULE,
        timeout_s: 300,
        enabled: true,
      })
      if (disposed) return false
      setTasks((prev) => [...prev, created])
      setNotice({
        tone: 'ok',
        text: `已创建自动续期任务：${created.name}，下次 ${fmtTime(created.next_run_at)} 执行（到期前 30 天才重签，未到期会跳过）`,
      })
      return true
    } catch (err) {
      if (!disposed) {
        const api = asApiError(err)
        setNotice({
          tone: 'error',
          text: (api.code === 'E_UNSUPPORTED' ? '内核未装配调度器：' : '设置自动续期失败：') + errText(err),
        })
      }
      return false
    } finally {
      setBusyKey(key, false)
    }
  }

  /** 批量设置自动续期（串行，逐张报告结果）。 */
  async function setupRenewFor(names: string[]): Promise<void> {
    const targets = names.filter(Boolean)
    if (!targets.length) return
    setBusyKey('renewset:batch', true)
    setNotice({ tone: 'info', text: `正在为 ${targets.length} 张证书创建自动续期任务…` })
    let created = 0
    try {
      for (const name of targets) {
        if (disposed) return
        if (await setupRenew(name)) created += 1
      }
      if (!disposed) {
        setNotice({
          tone: created ? 'ok' : 'info',
          text: created
            ? `已为 ${created} 张证书创建自动续期任务（每天 03:00 检查，到期前 30 天才重签）`
            : '没有新建任务：这些证书都已有同名自动续期任务',
        })
      }
    } finally {
      setBusyKey('renewset:batch', false)
    }
  }

  /** 部署证书到已登记站点并回读握手确认；只有 deployed 才说「生效」。 */
  async function deployCert(name: string, force = false): Promise<void> {
    if (!name) return
    const key = `deploy:${name}`
    setBusyKey(key, true)
    setDeploySteps(null)
    setDeployMsg({ tone: 'info', text: `正在部署 ${name} 并回读站点实际证书…` })
    try {
      const result = await ssl<DeployApplyResult>('deploy.apply', { name, force }, TIMEOUT.deploy)
      if (disposed) return
      // 待执行步骤是 apply 结果的一部分（driver=admin-session 时才非空），按证书名暂存给面板展示。
      setDeploySteps(result.steps?.length ? { cert: name, steps: result.steps } : null)
      if (result.state === 'deployed') {
        setDeployMsg({
          tone: 'ok',
          text: `已确认 ${name} 在 ${result.deployed} 个站点生效（TLS 握手指纹与盘上一致）`,
        })
      } else if (result.state === 'issued') {
        setDeployMsg({
          tone: 'info',
          text: '证书已签发，但还没有绑定站点：先登记证书归属，再用网站页指定站点部署',
        })
      } else {
        setDeployMsg({
          tone: 'error',
          text: `部署未生效：${result.record?.last_error || result.hint || '原因见下方部署明细'}`,
        })
      }
      await Promise.all([loadDeploy(), loadCerts()])
    } catch (err) {
      if (!disposed) setDeployMsg({ tone: 'error', text: `部署请求失败：${errText(err)}` })
    } finally {
      setBusyKey(key, false)
    }
  }

  /** 重试全部到点的失败部署（deploy.retry；force 忽略退避窗口）。 */
  async function retryDeploys(force: boolean): Promise<void> {
    setBusyKey('deploy:retry', true)
    setDeployMsg({ tone: 'info', text: force ? '正在忽略退避窗口立即重试…' : '正在重试到点的失败部署…' })
    try {
      const result = await ssl<{ deployed: number; failed: number; skipped: number; hint: string }>(
        'deploy.retry',
        { force },
        TIMEOUT.deploy,
      )
      if (disposed) return
      setDeployMsg({
        tone: result.failed ? 'error' : 'ok',
        text: `重试完成：生效 ${result.deployed}，失败 ${result.failed}，跳过 ${result.skipped}。${result.hint || ''}`,
      })
      await Promise.all([loadDeploy(), loadCerts()])
    } catch (err) {
      if (!disposed) setDeployMsg({ tone: 'error', text: `重试失败：${errText(err)}` })
    } finally {
      setBusyKey('deploy:retry', false)
    }
  }

  // ── 归属登记 ────────────────────────────────────────────────────────
  async function bind(cert: string, site: string, note: string): Promise<SetBindingResult | null> {
    setBusyKey('bind', true)
    setBindResult(null)
    try {
      const params: Record<string, unknown> = { cert, site }
      if (note.trim()) params.note = note.trim()
      const result = await ssl<SetBindingResult>('bind.set', params)
      if (disposed) return null
      setBindResult(result)
      setNotice({ tone: 'ok', text: `已登记 ${cert} → ${site}；下一步请到网站页完成实际绑定` })
      await loadBindings()
      return result
    } catch (err) {
      if (!disposed) {
        setNotice({
          tone: 'error',
          text: `登记失败：${errText(err)}。一张证书只能属于一个站点；若已有归属，先解除再登记。`,
        })
      }
      return null
    } finally {
      setBusyKey('bind', false)
    }
  }

  async function unbind(cert: string, site: string): Promise<void> {
    const key = `unbind:${cert}:${site}`
    setBusyKey(key, true)
    try {
      const result = await ssl<RemoveBindingResult>('bind.remove', { cert, site })
      if (disposed) return
      setNotice({
        tone: 'ok',
        text: `已解除 ${result.removed || 0} 条归属；站点侧绑定请到网站页用 site.unbindSSL 解除${result.hint ? `｜${result.hint}` : ''}`,
      })
      setBindResult(null)
      await loadBindings()
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `解除失败：${errText(err)}` })
    } finally {
      setBusyKey(key, false)
    }
  }

  // ── 强制 HTTPS ──────────────────────────────────────────────────────
  async function checkHttps(domain: string, silent = false): Promise<void> {
    const target = domain.trim().toLowerCase()
    if (!target) {
      setHttpsError('请先填写要设置的域名')
      return
    }
    const gen = bump('https')
    setHttpsError('')
    if (!silent) setNotice({ tone: 'info', text: `正在查看「${target}」的 HTTPS 状态…` })
    try {
      const data = await ssl<HTTPSStatusResult>('https.status', { domain: target }, TIMEOUT.probe)
      if (!fresh('https', gen)) return
      setHttpsStatus(data)
      if (!silent) {
        setNotice({
          tone: data.force_https ? 'ok' : 'info',
          text: data.force_https
            ? `「${target}」已开启强制 HTTPS：浏览器会自动跳转到加密地址`
            : `「${target}」尚未开启强制 HTTPS：可在下方点「开启」`,
        })
      }
    } catch (err) {
      if (!fresh('https', gen)) return
      setHttpsStatus(null)
      setHttpsError(`查不到「${target}」的 HTTPS 状态：${errText(err)}。请确认域名填写正确、服务可访问后重试。`)
      if (!silent) setNotice({ tone: 'error', text: `状态查询失败：${errText(err)}` })
    }
  }

  async function setHttps(domain: string, enforce: boolean): Promise<void> {
    const target = domain.trim().toLowerCase()
    if (!target) {
      setHttpsError('请先填写要设置的域名')
      return
    }
    const key = enforce ? 'https:on' : 'https:off'
    setBusyKey(key, true)
    setHttpsError('')
    setNotice({ tone: 'info', text: `正在${enforce ? '开启' : '关闭'}「${target}」的强制 HTTPS…` })
    try {
      const result = await ssl<{ hint?: string }>(enforce ? 'https.enforce' : 'https.unenforce', { domain: target })
      if (disposed) return
      setNotice({
        tone: 'ok',
        text: `已${enforce ? '开启' : '关闭'}「${target}」的强制 HTTPS 记录${result.hint ? `｜${result.hint}` : ''}`,
      })
      await checkHttps(target, true)
    } catch (err) {
      if (!disposed) {
        setNotice({
          tone: 'error',
          text: `${enforce ? '开启' : '关闭'}失败：${errText(err)}。请确认域名已绑证书、服务可访问后重试，或点「查看当前状态」复核。`,
        })
      }
    } finally {
      setBusyKey(key, false)
    }
  }

  // ── ACME 签发 ──────────────────────────────────────────────────────
  async function builtinIssue(params: Record<string, unknown>): Promise<void> {
    const domain = String(params.domain ?? '')
    setBusyKey('builtin:issue', true)
    setBuiltinResult(null)
    setNotice({ tone: 'info', text: `正在用内置 ACME 为 ${domain} 申请证书（会联网，可能需要 1–2 分钟）…` })
    try {
      const result = await ssl<ACMEBuiltinIssueResult>('acme.builtin.issue', params, TIMEOUT.issue)
      if (disposed) return
      setBuiltinResult(result)
      setNotice({
        tone: 'ok',
        text: `内置 ACME 签发成功：${domain}，有效期至 ${fmtTime(result.not_after)}，已纳入证书管理`,
      })
      await Promise.all([loadCerts(), loadExpiry(), loadBuiltinStatus()])
    } catch (err) {
      if (!disposed) {
        setNotice({
          tone: 'error',
          text: `内置 ACME 签发失败：${errText(err)}。首次建议把 CA 设为 staging 跑通，并确认域名已解析到本机、80 端口可访问。`,
        })
      }
    } finally {
      setBusyKey('builtin:issue', false)
    }
  }

  /** 保存 ACME 设置；开启自动续期时把插件给的任务原样落到内核 scheduler。 */
  async function acmeAuto(params: Record<string, unknown>): Promise<void> {
    const enabled = params.enabled === true
    setBusyKey('acme:auto', true)
    setAutoResult(null)
    setNotice({
      tone: 'info',
      text: `正在保存 ACME 设置${enabled ? '并开启自动续期（会允许内核每天联网检查）…' : '并关闭自动续期…'}`,
    })
    try {
      const result = await ssl<ACMEAutoResult>('acme.auto', params, TIMEOUT.write)
      if (disposed) return
      setAutoResult(result)
      const task = result.task
      if (!enabled || !task || !task.name) {
        setNotice({
          tone: enabled ? 'error' : 'ok',
          text: `ACME 设置已保存${enabled ? '；但返回里没有可创建的定时任务，请联系管理员检查插件版本' : ''}`,
        })
        await loadBuiltinStatus()
        return
      }
      const current = await fetchTasks()
      if (disposed) return
      setTasks(current)
      if (current.some((item) => item.name === task.name)) {
        setNotice({ tone: 'ok', text: `ACME 设置已保存；自动续期任务 ${task.name} 已存在，未重复创建` })
        return
      }
      const taskParams: Record<string, unknown> = {}
      if (task.params.days_before) taskParams.days_before = task.params.days_before
      const created = await createTask({
        name: task.name,
        plugin: task.plugin,
        method: task.method,
        params: taskParams,
        schedule: task.schedule || RENEW_SCHEDULE,
        timeout_s: 300,
        enabled: true,
      })
      if (disposed) return
      setTasks((prev) => [...prev, created])
      setNotice({
        tone: 'ok',
        text: `ACME 设置已保存；已创建自动续期任务 ${created.name}，每天 03:00 检查（到期前才续），下次 ${fmtTime(created.next_run_at)}`,
      })
      await loadBuiltinStatus()
    } catch (err) {
      if (!disposed) {
        setNotice({
          tone: 'error',
          text: `保存 ACME 设置失败：${errText(err)}。检查 webroot 是否为站点根目录、CA 是否需要 EAB；自动续期未生效前不会产生联网任务。`,
        })
      }
    } finally {
      setBusyKey('acme:auto', false)
    }
  }

  async function acmeIssue(params: Record<string, unknown>): Promise<void> {
    const domain = String(params.domain ?? '')
    setBusyKey('acme:issue', true)
    setAcmeResult(null)
    setNotice({ tone: 'info', text: `正在调用本机 ACME 客户端为 ${domain} 申请证书（会联网，可能需要 1–2 分钟）…` })
    try {
      const result = await ssl<ACMEIssueResult>('acme.issue', params, TIMEOUT.issue)
      if (disposed) return
      setAcmeResult(result)
      setNotice({ tone: 'ok', text: `ACME 签发成功：${domain}，有效期至 ${fmtTime(result.not_after)}，已纳入证书管理` })
      await Promise.all([loadCerts(), loadExpiry()])
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `ACME 签发失败：${errText(err)}` })
    } finally {
      setBusyKey('acme:issue', false)
    }
  }

  // ── 自签 / 导入 ────────────────────────────────────────────────────
  async function selfsign(params: Record<string, unknown>): Promise<boolean> {
    const domain = String(params.domain ?? '')
    setBusyKey('selfsign', true)
    setNotice({ tone: 'info', text: `正在签发 ${domain} 自签证书（${String(params.days ?? '')} 天）…` })
    try {
      const info = await ssl<CertInfo>('selfsign', params, TIMEOUT.write)
      if (disposed) return false
      setNotice({
        tone: 'ok',
        text: `已创建 ${domain}（${info.key_type || ''} ${info.key_bits || ''}），指纹 ${info.fingerprint_sha256 || '—'}，有效期至 ${fmtTime(info.not_after)}`,
      })
      await Promise.all([loadCerts(), loadExpiry()])
      return true
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `创建失败：${errText(err)}` })
      return false
    } finally {
      setBusyKey('selfsign', false)
    }
  }

  async function importCert(params: Record<string, unknown>): Promise<boolean> {
    const domain = String(params.domain ?? '')
    setBusyKey('import', true)
    setNotice({ tone: 'info', text: `正在校验并导入 ${domain}…` })
    try {
      const info = await ssl<CertInfo>('import', params, TIMEOUT.write)
      if (disposed) return false
      setNotice({
        tone: 'ok',
        text: `已导入 ${domain}，指纹 ${info.fingerprint_sha256 || '—'}，有效期至 ${fmtTime(info.not_after)}`,
      })
      await Promise.all([loadCerts(), loadExpiry()])
      return true
    } catch (err) {
      if (!disposed) setNotice({ tone: 'error', text: `导入失败：${errText(err)}` })
      return false
    } finally {
      setBusyKey('import', false)
    }
  }

  // ── 插件配置 ──────────────────────────────────────────────────────
  async function loadConfig(): Promise<void> {
    const gen = bump('config')
    setConfigError('')
    setConfigSaved(null)
    try {
      const data = await ssl<PluginConfigGetResult>('config.get', {})
      if (!fresh('config', gen)) return
      setConfig(data)
    } catch (err) {
      if (!fresh('config', gen)) return
      setConfig(null)
      setConfigError(errText(err))
    }
  }

  async function saveConfig(values: Record<string, unknown>): Promise<boolean> {
    setBusyKey('config:save', true)
    setConfigError('')
    try {
      const result = await ssl<PluginConfigSetResult>('config.set', { values }, TIMEOUT.write)
      if (disposed) return false
      setConfigSaved(result)
      setNotice({
        tone: 'ok',
        text: `插件配置已保存${result.restart_required ? '；证书目录变更需重启 kored 生效' : ''}${
          result.warnings?.length ? `（${result.warnings.join('；')}）` : ''
        }`,
      })
      await Promise.all([loadConfig(), loadBuiltinStatus()])
      return true
    } catch (err) {
      if (!disposed) setConfigError(errText(err))
      return false
    } finally {
      setBusyKey('config:save', false)
    }
  }

  // ── 卸载清理 ──────────────────────────────────────────────────────
  function dispose(): void {
    disposed = true
    // 让所有在途响应在同一微任务后判定为过期。
    for (const key of Object.keys(gens) as (keyof typeof gens)[]) gens[key] += 1
    setVerifyResult(null)
    setVerifyError('')
    setBindResult(null)
    setConfig(null)
    setConfigSaved(null)
    setNotice(null)
  }

  return {
    // 可用性 / 生命周期
    availability,
    availabilityError,
    init,
    dispose,
    // 数据
    certs,
    storage,
    certsError,
    certsLoading,
    certsLoaded,
    expiry,
    expiryError,
    bindings,
    bindingsError,
    bindingsLoading,
    bindResult,
    deploy,
    deployError,
    deployMsg,
    deploySteps,
    acmeStatus,
    acmeStatusError,
    acmeResult,
    builtinStatus,
    builtinError,
    builtinResult,
    autoResult,
    tasks,
    tasksError,
    httpsStatus,
    httpsError,
    // 验证
    verifyHost,
    setVerifyHost,
    verifyResult,
    verifyError,
    verifyLoading,
    // 配置
    config,
    configError,
    configSaved,
    loadConfig,
    saveConfig,
    // 提示
    notice,
    dismissNotice,
    // 忙碌标记
    isBusy,
    // 刷新
    loadAll,
    loadCerts,
    loadExpiry,
    loadBindings,
    loadDeploy,
    loadAcmeStatus,
    loadBuiltinStatus,
    loadTasks,
    // 动作
    verify,
    renew,
    setupRenew,
    setupRenewFor,
    deployCert,
    retryDeploys,
    bind,
    unbind,
    checkHttps,
    setHttps,
    builtinIssue,
    acmeAuto,
    acmeIssue,
    selfsign,
    importCert,
  }
}

/** 控制器类型：由工厂推导，组件之间直接传递同一份形状。 */
export type SslController = ReturnType<typeof createSsl>
