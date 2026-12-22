// 此 key 对应旧模块 web/sshguard.js。
// SSH 防护视图：防护状态、暴力破解统计、白名单、封禁名单、手动封禁、加固建议。
// 契约全部来自 kore-plugin-ssh-guard 的 info.json 与 Go 结果结构；
// 插件未安装给可操作空态，fail2ban 不可用时只读降级并说明怎么补，不伪造成功。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import type { ApiError } from '../../api/client'
import EmptyState from '../../components/EmptyState'
import Tabs from '../../components/Tabs'
import type { TabItem } from '../../components/Tabs'
import { t } from '../../i18n'
import { sshApi } from './api'
import type { StatusResult } from './types'
import StatusPanel, { canAutoBan } from './StatusPanel'
import AttemptsPanel from './AttemptsPanel'
import type { AttemptsWindow } from './AttemptsPanel'
import WhitelistPanel from './WhitelistPanel'
import BansPanel from './BansPanel'
import BanPanel from './BanPanel'
import HardeningPanel from './HardeningPanel'
import ConfigPanel from './ConfigPanel'
import './sshguard.css'

const TABS: TabItem[] = [
  { id: 'overview', label: '防护状态' },
  { id: 'attempts', label: '暴力破解统计' },
  { id: 'whitelist', label: '白名单' },
  { id: 'bans', label: '封禁名单' },
  { id: 'ban', label: '手动封禁' },
  { id: 'config', label: '防护设置' },
  { id: 'hardening', label: '加固建议' },
]

function isMissingPlugin(err: ApiError): boolean {
  return err.code === 'E_NOTFOUND' || err.status === 404
}

export default function SshGuardView() {
  const [status, setStatus] = createSignal<StatusResult | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [missing, setMissing] = createSignal(false)
  const [tab, setTab] = createSignal('overview')
  const [attemptsWindow, setAttemptsWindow] = createSignal<AttemptsWindow>('24h')
  const [generation, setGeneration] = createSignal(0)
  const [banPrefill, setBanPrefill] = createSignal<string | null>(null)
  let disposed = false

  async function loadStatus() {
    setLoading(true)
    setError(null)
    try {
      const result = await sshApi.status()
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

  const readOnly = () => !canAutoBan(status())
  const readOnlyWhy = () =>
    '当前没有可用的自动封禁能力（fail2ban 未装或未运行），封禁/解封按钮已禁用。'

  function bump() {
    setGeneration((value) => value + 1)
  }

  function requestBan(ip: string) {
    setBanPrefill(ip)
    setTab('ban')
  }

  return (
    <div class="sg-view">
      <header class="sg-view-head">
        <div class="sg-view-heading">
          <span class="sg-eyebrow">安全 · SSH 防护</span>
          <h1 class="sg-title">{t('nav.sshguard', undefined, 'SSH 防护')}</h1>
          <p class="sg-sub">看看谁在试密码、封掉它、管好白名单——别把你自己封在门外。</p>
        </div>
        <button type="button" class="btn btn-ghost sg-head-refresh" onClick={() => void loadStatus()}>
          刷新状态
        </button>
      </header>

      <Show when={missing()}>
        <EmptyState
          title="还没有安装 SSH 防护插件"
          description="防护状态、封禁名单与加固建议都由「SSH 加固」插件提供；安装后本页会自动就绪。"
          actionText="去软件商店安装"
          href="#/store"
        />
      </Show>

      <Show when={!missing()}>
        <Tabs tabs={TABS} active={tab()} onChange={(id) => setTab(id)} ariaLabel="SSH 防护分区">
          <Switch>
            <Match when={tab() === 'overview'}>
              <StatusPanel status={status()} loading={loading()} error={error()} onReload={() => void loadStatus()} />
            </Match>
            <Match when={tab() === 'attempts'}>
              <AttemptsPanel
                window={attemptsWindow()}
                onWindowChange={(value) => setAttemptsWindow(value)}
                onBanRequest={requestBan}
                readOnly={readOnly()}
                readOnlyWhy={readOnlyWhy()}
              />
            </Match>
            <Match when={tab() === 'whitelist'}>
              <WhitelistPanel readOnly={readOnly()} readOnlyWhy={readOnlyWhy()} generation={generation()} onChanged={bump} />
            </Match>
            <Match when={tab() === 'bans'}>
              <BansPanel readOnly={readOnly()} readOnlyWhy={readOnlyWhy()} generation={generation()} onChanged={bump} />
            </Match>
            <Match when={tab() === 'ban'}>
              <BanPanel readOnly={readOnly()} readOnlyWhy={readOnlyWhy()} onChanged={bump} prefill={banPrefill()} />
            </Match>
            <Match when={tab() === 'config'}>
              <ConfigPanel onChanged={bump} />
            </Match>
            <Match when={tab() === 'hardening'}>
              <HardeningPanel />
            </Match>
          </Switch>
        </Tabs>
      </Show>
    </div>
  )
}
