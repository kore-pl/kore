// 此 key 对应旧模块 web/ssl.js。
// SSL 证书：证书列表 / 到期告警 / 自签 / 导入 / 续期 / 部署 / 归属登记 / 强制 HTTPS /
// 内置与外部 ACME / 握手验证 / 插件配置。插件未装或未启用时只给可操作空态，不发 invoke。
import { Match, Show, Switch, createSignal, onSettled } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { ExpiryStrip, VerifyBar } from './Overview'
import CertList from './CertList'
import DeployPanel from './DeployPanel'
import BindPanel from './BindPanel'
import HttpsPanel from './HttpsPanel'
import { BuiltinAcme, ExternalAcme } from './AcmePanels'
import { CreatePanels } from './CreatePanels'
import ConfigModal from './ConfigModal'
import { createSsl } from './useSsl'
import './ssl.css'

/** SSL 证书视图（默认导出，registry.tsx 懒加载）。 */
export default function SslView() {
  const c = createSsl()
  const [configOpen, setConfigOpen] = createSignal(false)

  onSettled(() => {
    void c.init()
    // 卸载清理：作废在途响应、清空提示与内存中的表单状态（本视图无周期定时器）。
    return () => c.dispose()
  })

  const ready = () => c.availability() === 'ready'

  return (
    <section class="sslv-page">
      <header class="view-head sslv-head">
        <div class="sslv-head-text">
          <h2 class="view-title">SSL 证书</h2>
          <p class="view-sub">
            到期告警、自签 / 导入 / 自动续期与真实 TLS 握手验证；ACME 有内置（默认推荐，零外部依赖）与外部客户端两条路线，均需手动确认。
          </p>
        </div>
        <div class="actions sslv-head-actions">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={!ready()}
            onClick={() => {
              setConfigOpen(true)
              void c.loadConfig()
            }}
          >
            插件设置
          </button>
          <button type="button" class="btn" disabled={!ready()} onClick={() => void c.loadAll()}>
            刷新
          </button>
        </div>
      </header>

      <Show when={c.notice()}>
        {(notice) => (
          <div
            class={['sslv-notice', `is-${notice().tone}`]}
            role={notice().tone === 'error' ? 'alert' : 'status'}
          >
            <span class="sslv-notice-text">{notice().text}</span>
            <button
              type="button"
              class="sslv-notice-close"
              aria-label="关闭提示"
              onClick={() => c.dismissNotice()}
            >
              ×
            </button>
          </div>
        )}
      </Show>

      <Switch>
        <Match when={c.availability() === 'checking'}>
          <Loading label="正在检查证书插件" />
        </Match>

        <Match when={c.availability() === 'missing'}>
          <EmptyState
            title="证书插件尚未安装"
            description="证书列表、签发、续期与部署都由 SSL 证书插件提供；到软件商店安装并启用后回到本页。"
            actionText="去商店安装"
            href="#/store"
          />
        </Match>

        <Match when={c.availability() === 'disabled'}>
          <EmptyState
            title="SSL 证书插件已安装但未启用"
            description="在「软件商店 → 插件管理」里启用它，再回到本页即可管理证书。"
            actionText="去插件管理"
            href="#/store/plugins"
          />
        </Match>

        <Match when={c.availability() === 'error'}>
          <ErrorState
            title="插件状态读取失败"
            message={c.availabilityError()}
            hint="确认 kore 服务在运行后重试；如果一直失败，请到插件管理里查看 SSL 证书插件状态。"
            onRetry={() => void c.init()}
          />
        </Match>

        <Match when={ready()}>
          <ExpiryStrip c={c} />
          <VerifyBar c={c} />
          <CertList c={c} />
          <DeployPanel c={c} />
          <div class="sslv-columns">
            <BindPanel c={c} />
            <HttpsPanel c={c} />
          </div>
          <BuiltinAcme c={c} />
          <ExternalAcme c={c} />
          <CreatePanels c={c} />
        </Match>
      </Switch>

      <ConfigModal c={c} open={configOpen()} onClose={() => setConfigOpen(false)} />
    </section>
  )
}
