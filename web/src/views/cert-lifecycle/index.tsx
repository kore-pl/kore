// 此 key 对应旧模块 web/cert-lifecycle.js。
// 证书看板：全部已签发证书按到期时间排序，四个概览卡（总数 / 即将过期 / 已过期 / 自动续期），
// 点行展开 SAN / 指纹 / 链 / 握手详情；续期与解绑都需二次确认。
// 只复用 ssl 插件已有方法与内核 scheduler 任务，不新增后端。
import { For, Show, Switch, Match, createMemo, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import { daysLabel, daysOf, fmtTime, severity } from './api'
import { createCertLifecycle } from './useCertLifecycle'
import type { CertInfo } from './types'
import './cert-lifecycle.css'

/** 概览卡：一个大数字 + 口径说明，语气只上在数字上。 */
function StatCard(props: { label: string; value: number; hint: string; tone?: 'good' | 'warn' | 'fatal' }) {
  return (
    <div class="clv-stat" data-tone={props.tone ?? 'neutral'}>
      <span class="clv-stat-k">{props.label}</span>
      <span class="clv-stat-v">{props.value}</span>
      <span class="clv-stat-hint">{props.hint}</span>
    </div>
  )
}

/** 详情项：标签 + 值；指纹 / 序列号用等宽字体。 */
function DetailItem(props: { label: string; value: string; mono?: boolean }) {
  return (
    <div class="clv-detail-item">
      <div class="clv-detail-k">{props.label}</div>
      <div class={['clv-detail-v', { 'clv-mono': props.mono }]}>{props.value}</div>
    </div>
  )
}

/** 证书看板视图（默认导出，registry.tsx 懒加载）。 */
export default function CertLifecycleView() {
  const c = createCertLifecycle()
  const [renewTarget, setRenewTarget] = createSignal('')
  const [unbindTarget, setUnbindTarget] = createSignal<{ domain: string; sites: string[] } | null>(null)

  onSettled(() => {
    void c.init()
    // 卸载清理：停 30s 轮询、作废在途响应、清详情与提示。
    return () => c.dispose()
  })

  const sitesFor = (domain: string) => c.bindings().filter((binding) => binding.cert === domain)

  /** 自动续期任务：按任务名关联证书域名（沿用旧看板口径：相等或包含）。 */
  const autoRenewFor = (domain: string) =>
    c.tasks().find((task) => task.name === domain || (task.name && task.name.includes(domain))) ?? null

  const sortedCerts = createMemo(() =>
    c.certs()
      .slice()
      .sort((a, b) => {
        const da = Date.parse(a.not_after || '')
        const db = Date.parse(b.not_after || '')
        // 无法解析有效期（如解析失败条目）沉底，不伪装成最早过期。
        return (Number.isNaN(da) ? Infinity : da) - (Number.isNaN(db) ? Infinity : db)
      }),
  )

  const stats = createMemo(() => {
    let soon = 0
    let expired = 0
    let auto = 0
    for (const cert of c.certs()) {
      const level = severity(cert)
      if (level === 'soon') soon += 1
      if (level === 'expired') expired += 1
      if (autoRenewFor(cert.domain)) auto += 1
    }
    return { total: c.certs().length, soon, expired, auto }
  })

  const rowTone = (cert: CertInfo): string => {
    const level = severity(cert)
    return level === 'expired' ? 'is-expired' : level === 'soon' ? 'is-soon' : ''
  }

  return (
    <section class="clv-page">
      <header class="view-head clv-head">
        <div class="clv-head-text">
          <h2 class="view-title">证书看板</h2>
          <p class="view-sub">
            所有已签发证书按到期时间排序，30 天内到期或已过期会自动标红。点证书展开指纹、SAN 与证书链；续期和解绑都需二次确认。
          </p>
        </div>
        <div class="actions clv-head-actions">
          <label class="clv-auto">
            <input type="checkbox" checked={c.autoRefresh()} onChange={() => c.toggleAutoRefresh()} />
            <span>自动刷新（30s）</span>
          </label>
          <button type="button" class="btn" disabled={c.loading()} onClick={() => void c.load()}>
            {c.loading() ? '刷新中…' : '刷新'}
          </button>
        </div>
      </header>

      <Show when={c.notice()}>
        {(notice) => (
          <div class={['clv-notice', `is-${notice().tone}`]} role={notice().tone === 'error' ? 'alert' : 'status'}>
            <span class="clv-notice-text">{notice().text}</span>
            <button type="button" class="clv-notice-close" aria-label="关闭提示" onClick={() => c.dismissNotice()}>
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
            description="证书看板的数据来自 SSL 证书插件；到软件商店安装并启用后回到本页。"
            actionText="去商店安装"
            href="#/store"
          />
        </Match>
        <Match when={c.availability() === 'disabled'}>
          <EmptyState
            title="SSL 证书插件已安装但未启用"
            description="在「软件商店 → 插件管理」里启用它，再回到本页查看证书。"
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
        <Match when={c.availability() === 'ready'}>
          <div class="clv-stats">
            <StatCard label="证书总数" value={stats().total} hint="本机已纳入管理的证书" />
            <StatCard
              label="即将过期"
              value={stats().soon}
              hint="30 天内到期"
              tone={stats().soon ? 'warn' : 'good'}
            />
            <StatCard
              label="已过期"
              value={stats().expired}
              hint="需要立即处理"
              tone={stats().expired ? 'fatal' : 'good'}
            />
            <StatCard
              label="自动续期开启"
              value={stats().auto}
              hint="内核定时任务已登记"
              tone={stats().auto ? 'good' : undefined}
            />
          </div>
          <p class="clv-note">「即将过期」按剩余 30 天统计；自动续期状态来自内核已登记的定时任务。</p>

          <Show when={c.error()}>
            {(error) => (
              <ErrorState
                compact
                title="证书读取失败"
                message={error()}
                hint="请确认 ssl 插件已加载后重试。"
                onRetry={() => void c.load()}
              />
            )}
          </Show>

          <Show
            when={c.loaded() || c.error()}
            fallback={<Loading label="正在读取全部证书、站点绑定与自动续期任务" />}
          >
            <Show
              when={c.certs().length > 0}
              fallback={
                <Show when={!c.error()}>
                  <EmptyState
                    title="还没有证书"
                    description="证书到期会导致网站 HTTPS 告警。先签发一张证书，它就会出现在这里，临近过期会自动标红提醒。"
                    actionText="去签发证书"
                    href="#/security/ssl"
                  />
                </Show>
              }
            >
              <div class="clv-table-host">
                <table class="clv-table" aria-label="证书列表，按到期时间从早到晚排序">
                  <thead>
                    <tr>
                      <th scope="col">域名</th>
                      <th scope="col">颁发者</th>
                      <th scope="col">过期倒计时</th>
                      <th scope="col">绑定站点</th>
                      <th scope="col">自动续期</th>
                      <th scope="col">快捷操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={sortedCerts()}>
                      {(cert) => {
                        const level = () => severity(cert)
                        const binds = () => sitesFor(cert.domain)
                        const task = () => autoRenewFor(cert.domain)
                        const expanded = () => c.detailOf() === cert.domain
                        return (
                          <>
                            <tr
                              class={['clv-row', rowTone(cert)]}
                              tabindex="0"
                              role="button"
                              aria-expanded={expanded() ? 'true' : 'false'}
                              aria-label={`查看 ${cert.domain || '证书'} 详情`}
                              onClick={() => void c.toggleDetail(cert.domain)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' || event.key === ' ') {
                                  event.preventDefault()
                                  void c.toggleDetail(cert.domain)
                                }
                              }}
                            >
                              <td data-label="域名" class="clv-cell-domain">
                                <span class="clv-domain">{cert.domain || '—'}</span>
                                <Show when={cert.self_signed || cert.source}>
                                  <span class="clv-pill">{cert.self_signed ? '自签' : cert.source}</span>
                                </Show>
                                <Show when={cert.error}>
                                  <span class="clv-muted">解析失败：{cert.error}</span>
                                </Show>
                              </td>
                              <td data-label="颁发者">
                                <span class="clv-truncate" title={cert.issuer}>
                                  {cert.issuer || '—'}
                                </span>
                              </td>
                              <td data-label="过期倒计时">
                                <span class="clv-days" data-tone={level() === 'expired' ? 'fatal' : level() === 'soon' ? 'warn' : 'ok'}>
                                  {daysLabel(daysOf(cert))}
                                </span>
                                <span class="clv-muted">{cert.not_after ? `至 ${fmtTime(cert.not_after)}` : '—'}</span>
                              </td>
                              <td data-label="绑定站点">
                                <Show
                                  when={binds().length > 0}
                                  fallback={<span class="clv-muted">未绑定</span>}
                                >
                                  <For each={binds()}>
                                    {(binding) => (
                                      <span
                                        class={['clv-pill', { 'is-off': !binding.cert_exists }]}
                                        title={binding.cert_exists ? '归属已登记' : '证书已不在目录，需重新绑定'}
                                      >
                                        {binding.site || '—'}
                                      </span>
                                    )}
                                  </For>
                                </Show>
                              </td>
                              <td data-label="自动续期">
                                <Show
                                  when={task()}
                                  fallback={<span class="clv-pill is-off">未开启</span>}
                                >
                                  {(item) => (
                                    <>
                                      <span class="clv-pill is-ok">已开启</span>
                                      <Show when={item().next_run_at}>
                                        <span class="clv-muted">下次 {fmtTime(item().next_run_at)}</span>
                                      </Show>
                                    </>
                                  )}
                                </Show>
                              </td>
                              <td data-label="快捷操作">
                                <div class="clv-ops">
                                  <button
                                    type="button"
                                    class="clv-btn"
                                    disabled={c.isBusy(`renew:${cert.domain}`)}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      setRenewTarget(cert.domain)
                                    }}
                                  >
                                    续期
                                  </button>
                                  <button
                                    type="button"
                                    class="clv-btn clv-btn-danger"
                                    disabled={!binds().length || c.isBusy(`unbind:${cert.domain}`)}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      setUnbindTarget({
                                        domain: cert.domain,
                                        sites: binds().map((binding) => binding.site),
                                      })
                                    }}
                                  >
                                    解绑
                                  </button>
                                </div>
                              </td>
                            </tr>
                            <Show when={expanded()}>
                              <tr class="clv-detail">
                                <td colspan="6">
                                  <div class="clv-detail-grid">
                                    <DetailItem
                                      label="SAN / 全部域名"
                                      value={
                                        cert.domains && cert.domains.length
                                          ? cert.domains.join(', ')
                                          : cert.domain || '—'
                                      }
                                    />
                                    <DetailItem
                                      label="有效期"
                                      value={
                                        (cert.not_before ? `${fmtTime(cert.not_before)} → ` : '') +
                                        (cert.not_after ? fmtTime(cert.not_after) : '—')
                                      }
                                    />
                                    <DetailItem label="证书文件" value={cert.file || '—'} />
                                    <DetailItem
                                      label="公钥"
                                      value={[cert.key_type, cert.key_bits].filter(Boolean).join(' ') || '—'}
                                    />
                                    <Show when={c.detailLoading()}>
                                      <p class="clv-muted">
                                        正在读取证书指纹与链信息（真实 TLS 握手校验）…
                                      </p>
                                    </Show>
                                    <Show when={!c.detailLoading()}>
                                      <Show when={c.detailError()}>
                                        {(message) => <p class="clv-fail">详情读取失败：{message()}</p>}
                                      </Show>
                                      <Show when={c.detail()}>
                                        {(verify) => (
                                        <>
                                          <DetailItem
                                            label="指纹 SHA-256"
                                            value={verify().fingerprint_sha256 || '—'}
                                            mono
                                          />
                                          <DetailItem
                                            label="证书链"
                                            value={
                                              typeof verify().chain_length === 'number'
                                                ? `${verify().chain_length} 级（含叶子）`
                                                : '—'
                                            }
                                          />
                                          <DetailItem label="序列号" value={verify().serial || '—'} mono />
                                          <DetailItem label="使用者" value={verify().subject || '—'} />
                                          <DetailItem
                                            label="握手校验"
                                            value={
                                              verify().reachable === undefined
                                                ? '—'
                                                : verify().reachable
                                                  ? verify().matched
                                                    ? '可达且域名匹配'
                                                    : '可达但域名不匹配'
                                                  : `不可达：${verify().error || '连接失败'}`
                                            }
                                          />
                                        </>
                                        )}
                                      </Show>
                                    </Show>
                                  </div>
                                  <p class="clv-note">
                                    指纹与链来自 ssl.verify 的真实 TLS 握手结果；如站点尚未绑定该证书，握手信息可能为空或显示不匹配。
                                  </p>
                                </td>
                              </tr>
                            </Show>
                          </>
                        )
                      }}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </Show>
        </Match>
      </Switch>

      <ConfirmDialog
        open={!!renewTarget()}
        title="确认续期证书"
        message={`确认为「${renewTarget()}」续期？`}
        detail="续期会重新签发证书并覆盖当前文件（插件会先备份旧证书）。"
        confirmText="续期"
        onCancel={() => setRenewTarget('')}
        onConfirm={() => {
          const target = renewTarget()
          setRenewTarget('')
          void c.renew(target)
        }}
      />

      <ConfirmDialog
        open={!!unbindTarget()}
        title="解除归属登记"
        message={
          unbindTarget()
            ? `确认解除「${unbindTarget()!.domain}」与站点（${unbindTarget()!.sites.join('、')}）的归属登记？`
            : ''
        }
        detail="这只删证书插件里的归属记录，不会修改网站服务器配置。"
        confirmText="解除"
        tone="danger"
        onCancel={() => setUnbindTarget(null)}
        onConfirm={() => {
          const target = unbindTarget()
          setUnbindTarget(null)
          if (target) void c.unbind(target.domain, target.sites)
        }}
      />
    </section>
  )
}
