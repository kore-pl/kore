// 部署到站点：ssl.deploy.status / apply / retry。
// 三态来自服务端（issued / deployed / deploy_failed），前端只呈现事实，
// 不把「文件换好了」推断成「站点已生效」。
import { For, Show } from 'solid-js'
import { EmptyState, Loading } from '../../components'
import { DEPLOY_LABEL, DEPLOY_TONE, fmtTime, retryText } from './api'
import { InlineNote } from './ui'
import type { DeployRecord, DeployStep } from './types'
import type { SslController } from './useSsl'

/** 单条部署账本：整张证书的三态 + 逐站点回读 + 待执行步骤 + 操作。 */
function DeployRow(props: { c: SslController; rec: DeployRecord; steps: DeployStep[] }) {
  const busy = () => props.c.isBusy(`deploy:${props.rec.cert}`)
  return (
    <div class="sslv-deploy-row">
      <div class="sslv-deploy-head">
        <code class="sslv-mono">{props.rec.cert || '—'}</code>
        <span class={['sslv-deploy-state', `is-${DEPLOY_TONE[props.rec.state] ?? 'na'}`]}>
          {DEPLOY_LABEL[props.rec.state] ?? props.rec.state ?? '—'}
        </span>
        <span class="sslv-muted">重试 {retryText(props.rec)}</span>
        <Show when={props.rec.last_error}>
          <span class="sslv-danger">原因：{props.rec.last_error}</span>
        </Show>
      </div>

      <For each={props.rec.sites}>
        {(site) => (
          <div class="sslv-deploy-site">
            <span class="sslv-mono">{site.site || '—'}</span>
            <span class={['sslv-deploy-state', `is-${DEPLOY_TONE[site.state] ?? 'na'}`]}>
              {DEPLOY_LABEL[site.state] ?? site.state ?? '—'}
            </span>
            <Show when={site.observed_fingerprint_sha256}>
              <code class="sslv-mono sslv-muted" title={site.observed_fingerprint_sha256}>
                站点 {String(site.observed_fingerprint_sha256).slice(0, 16)}…
              </code>
            </Show>
            <Show when={site.reason}>
              <span class="sslv-danger">{site.reason}</span>
            </Show>
            <Show when={site.next_step}>
              <span class="sslv-muted">怎么办：{site.next_step}</span>
            </Show>
          </div>
        )}
      </For>

      <Show when={props.steps.length > 0}>
        <details class="sslv-deploy-steps">
          <summary>待执行 {props.steps.length} 步（经 site 受控通道）</summary>
          <ol>
            <For each={props.steps}>
              {(step) => (
                <li>
                  {step.kind === 'site_root_action'
                    ? `调用 site 的 root 动作 ${step.action_id || ''}（让 nginx 重新加载证书）`
                    : `调用 ${step.method || 'site.bindSSL'}（对齐站点证书路径，幂等）`}
                  <div class="sslv-muted">{step.reason}</div>
                </li>
              )}
            </For>
          </ol>
          <p class="sslv-footnote">
            执行完这些步骤后点「部署到站点」重新回读：只有握手取到的证书指纹与盘上一致，才会显示「已部署生效」。
          </p>
        </details>
      </Show>

      <div class="sslv-deploy-ops">
        <button
          type="button"
          class="btn btn-ghost"
          disabled={busy()}
          onClick={() => void props.c.deployCert(props.rec.cert, false)}
        >
          {busy() ? '部署中…' : '部署到站点'}
        </button>
        <Show when={props.rec.state === 'deploy_failed'}>
          <button
            type="button"
            class="btn btn-ghost"
            title="忽略退避窗口立刻重试（服务端仍会回读确认）"
            disabled={busy()}
            onClick={() => void props.c.deployCert(props.rec.cert, true)}
          >
            立即重试
          </button>
        </Show>
      </div>
    </div>
  )
}

export default function DeployPanel(props: { c: SslController }) {
  // 待执行步骤来自最近一次 deploy.apply 的结果；按证书名关联到账本行（DeployRecord 本身没有 steps）。
  const stepsFor = (cert: string): DeployStep[] => {
    const pending = props.c.deploySteps()
    return pending && pending.cert === cert ? pending.steps : []
  }
  return (
    <section class="panel sslv-card" aria-label="部署到站点">
      <div class="panel-head">
        <span class="panel-title">部署到站点</span>
        <span class="panel-meta">
          续期后自动编排 · 回读 TLS 确认真正生效
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadDeploy()}>
            刷新
          </button>
        </span>
      </div>
      <div class="sslv-card-body">
        <Show when={props.c.deployMsg()}>
          {(msg) => (
            <InlineNote tone={msg().tone === 'ok' ? 'ok' : msg().tone === 'error' ? 'fail' : 'muted'}>
              {msg().text}
            </InlineNote>
          )}
        </Show>

        <Show when={props.c.deployError()}>
          {(error) => (
            <div class="sslv-deploy-error">
              <span>
                读取部署状态失败：{error()}。点「刷新」重试；若插件版本低于 0.9.0，部署编排不可用（续期只换证书文件、站点不会自动加载）。
              </span>
              <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadDeploy()}>
                重试
              </button>
            </div>
          )}
        </Show>

        <Show when={props.c.deploy()} fallback={<Loading inline label="正在读取部署状态" />}>
          {(data) => (
            <>
              <div class="sslv-deploy-summary">
                <span class="sslv-stat is-ok">
                  已生效 <b>{data().deployed}</b>
                </span>
                <span class="sslv-stat is-warn">
                  待部署 <b>{data().issued}</b>
                </span>
                <span class="sslv-stat is-fail">
                  失败 <b>{data().failed}</b>
                </span>
                <Show when={data().retry.next_retry_at}>
                  <span class="sslv-muted">下次自动重试 {fmtTime(data().retry.next_retry_at)}</span>
                </Show>
                <Show when={data().retry.alert}>
                  <span class="sslv-stat is-fail">告警：已超重试上限</span>
                </Show>
                <Show when={data().failed > 0}>
                  <button
                    type="button"
                    class="btn btn-ghost"
                    disabled={props.c.isBusy('deploy:retry')}
                    onClick={() => void props.c.retryDeploys(false)}
                  >
                    {props.c.isBusy('deploy:retry') ? '重试中…' : '重试失败项'}
                  </button>
                </Show>
              </div>

              <Show
                when={data().records.length > 0}
                fallback={
                  <EmptyState
                    compact
                    title="还没有部署记录"
                    description="续期成功后会自动尝试部署；也可以先在上方登记证书归属，再点证书行的「部署到站点」。"
                  />
                }
              >
                <For each={data().records}>{(rec) => <DeployRow c={props.c} rec={rec} steps={stepsFor(rec.cert)} />}</For>
              </Show>

              <Show when={data().hint}>
                <p class="sslv-footnote">{data().hint}</p>
              </Show>
              <Show when={data().recommended_task?.method}>
                <p class="sslv-footnote">
                  建议把重试交给内核调度（替代等次日 24h）：{data().recommended_task.method}，周期{' '}
                  {data().recommended_task.schedule}。插件不能自建任务，需在任务页创建。
                </p>
              </Show>
            </>
          )}
        </Show>
      </div>
    </section>
  )
}
