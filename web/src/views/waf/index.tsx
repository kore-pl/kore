// 此 key 对应旧模块 web/waf.js。
// WAF 视图：运行状态、防护模式 / 等级、封禁名单、防护规则、日志与命中分析、HTTP 层（CC 限流 + P1）。
// 契约全部来自 kore-plugin-waf 的 info.json 与 internal/wafop 结果结构；
// 插件未安装给可操作空态，没有提权通道时只读降级并说明怎么补，不伪造成功。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Tabs from '../../components/Tabs'
import type { TabItem } from '../../components/Tabs'
import { t } from '../../i18n'
import { wafApi } from './api'
import { hasRootProblem } from './format'
import type { WafStatus } from './types'
import OverviewPanel from './OverviewPanel'
import BansPanel from './BansPanel'
import RulesPanel from './RulesPanel'
import LogsPanel from './LogsPanel'
import HttpPanel from './HttpPanel'
import ConfigModal from './ConfigModal'
import './waf.css'

const TABS: TabItem[] = [
  { id: 'overview', label: '概览' },
  { id: 'bans', label: '封禁名单' },
  { id: 'rules', label: '防护规则' },
  { id: 'logs', label: '日志与命中' },
  { id: 'http', label: 'HTTP 防护' },
]

function isMissingPlugin(err: ApiError): boolean {
  return err.code === 'E_NOTFOUND' || err.status === 404
}

export default function WafView() {
  const [status, setStatus] = createSignal<WafStatus | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [missing, setMissing] = createSignal(false)
  const [tab, setTab] = createSignal('overview')
  const [generation, setGeneration] = createSignal(0)
  const [configOpen, setConfigOpen] = createSignal(false)
  let disposed = false

  async function loadStatus() {
    setLoading(true)
    setError(null)
    try {
      const result = await wafApi.status()
      if (disposed) return
      setMissing(false)
      setStatus(result)
    } catch (err) {
      if (disposed) return
      const apiError = err as ApiError
      if (isMissingPlugin(apiError)) {
        setMissing(true)
        setStatus(null)
      } else {
        setError(apiError)
      }
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void loadStatus()
    return () => {
      disposed = true
    }
  })

  const backend = () => status()?.backend
  // 通道存在 ≠ 有 root：kored 非 root 启动时动作会被拒成 E_NEED_ROOT，原因写在 reason / hint 里。
  const rootMissing = () => hasRootProblem(backend()?.reason, backend()?.hint, status()?.hint)
  const canWrite = () => !!(backend()?.available && backend()?.channel && !rootMissing())
  const lockedWhy = () => {
    if (!status() && loading()) return '防护状态还没读到：正在读取，请稍候。'
    if (!status()) return '防护状态读取失败：先刷新状态或查看概览里的错误说明。'
    if (!backend()?.available) return '本机没有 nftables：IP 封禁与基础防护用不了（见概览的安装提示）。'
    if (rootMissing() || !backend()?.channel) {
      return '没有可用的提权通道：请把 kore 配置成以 root 运行的 systemd 服务并重启后刷新。'
    }
    return ''
  }

  function onChanged() {
    setGeneration((value) => value + 1)
    void loadStatus()
  }

  return (
    <div class="waf-view">
      <header class="waf-view-head">
        <div class="waf-view-heading">
          <span class="waf-eyebrow">安全 · Web 防护</span>
          <h1 class="waf-title">{t('nav.waf', undefined, 'Web 防火墙')}</h1>
          <p class="waf-sub">
            两层防护：引擎层按 URL / 参数拦请求（跟随宿主已装的 WAF 引擎），网络层由 kore
            自己封 IP、限扫描、限并发。
          </p>
        </div>
        <div class="waf-head-actions">
          <Show when={!missing()}>
            <button type="button" class="btn btn-ghost" onClick={() => setConfigOpen(true)}>
              插件设置
            </button>
          </Show>
          <button type="button" class="btn btn-ghost" onClick={() => onChanged()}>
            刷新
          </button>
        </div>
      </header>

      <Show when={missing()}>
        <EmptyState
          title="还没有安装 WAF 插件"
          description="防护状态、封禁名单、规则管理与日志分析都由「WAF」插件提供；安装后本页会自动就绪。"
          actionText="去软件商店安装"
          href="#/store"
        />
      </Show>

      <Show when={!missing()}>
        <Tabs tabs={TABS} active={tab()} onChange={(id) => setTab(id)} ariaLabel="Web 防火墙分区">
          <Switch>
            <Match when={tab() === 'overview'}>
              <OverviewPanel
                status={status()}
                loading={loading()}
                error={error()}
                canWrite={canWrite()}
                lockedWhy={lockedWhy()}
                onReload={() => void loadStatus()}
              />
            </Match>
            <Match when={tab() === 'bans'}>
              <BansPanel
                canWrite={canWrite()}
                lockedWhy={lockedWhy()}
                generation={generation()}
                onChanged={onChanged}
              />
            </Match>
            <Match when={tab() === 'rules'}>
              <RulesPanel
                canWrite={canWrite()}
                lockedWhy={lockedWhy()}
                generation={generation()}
                onChanged={onChanged}
              />
            </Match>
            <Match when={tab() === 'logs'}>
              <LogsPanel
                canWrite={canWrite()}
                lockedWhy={lockedWhy()}
                generation={generation()}
                onChanged={onChanged}
              />
            </Match>
            <Match when={tab() === 'http'}>
              <HttpPanel generation={generation()} onChanged={onChanged} />
            </Match>
          </Switch>
        </Tabs>
      </Show>

      <ConfigModal
        open={configOpen()}
        onClose={() => setConfigOpen(false)}
        onSaved={() => {
          onChanged()
        }}
      />
    </div>
  )
}
