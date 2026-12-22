// 证书列表：一张证书一行，保留旧版的到期 / 颁发者 / 密钥 / 链 / 指纹 / 部署 / 重试信息，
// 操作（验证 / 续期 / 自动续期 / 部署）逐行可用；续期前二次确认。
import { For, Show, createSignal } from 'solid-js'
import { ConfirmDialog, EmptyState, ErrorState, Loading } from '../../components'
import {
  DEPLOY_LABEL,
  DEPLOY_TONE,
  daysLabel,
  daysTone,
  fmtTime,
  retryText,
} from './api'
import { Chip } from './ui'
import type { CertInfo, DeployRecord } from './types'
import type { SslController } from './useSsl'

/** 滚动到页面下方的「新建自签证书 / 导入」区块。 */
function focusCreate(): void {
  const target = document.getElementById('sslv-create')
  if (target) {
    target.scrollIntoView({ block: 'start' })
    const input = target.querySelector<HTMLInputElement>('input[type="text"]')
    input?.focus()
  }
}

export default function CertList(props: { c: SslController }) {
  const [renewTarget, setRenewTarget] = createSignal('')

  const records = () => props.c.deploy()?.records ?? []
  const recordOf = (cert: CertInfo): DeployRecord | null =>
    records().find((record) => record.cert === cert.domain) ?? null

  return (
    <section class="panel sslv-card" aria-label="证书列表">
      <div class="panel-head">
        <span class="panel-title">证书列表</span>
        <span class="panel-meta">
          <Show when={props.c.certs().length > 0}>{props.c.certs().length} 张</Show>
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadCerts()}>
            刷新
          </button>
        </span>
      </div>

      <Show
        when={!props.c.certsError()}
        fallback={
          <div class="sslv-card-body">
            <ErrorState
              compact
              title="证书列表读取失败"
              message={props.c.certsError()?.message}
              hint={props.c.certsError()?.hint || '确认 SSL 证书插件已安装并启用，然后重试。'}
              code={props.c.certsError()?.code}
              onRetry={() => void props.c.loadCerts()}
            />
          </div>
        }
      >
        <Show
          when={props.c.certs().length > 0}
          fallback={
            <Show
              when={!props.c.certsLoading()}
              fallback={<Loading inline label="正在读取证书列表" minHeight="120px" />}
            >
              <div class="sslv-card-body">
                <EmptyState
                  compact
                  title="还没有证书"
                  description="先创建一张自签证书（内网 / 测试），或导入已有证书；证书出现后这里会显示到期时间与部署状态。"
                  actionText="创建第一张证书"
                  onAction={focusCreate}
                />
              </div>
            </Show>
          }
        >
          <div class="sslv-table-host">
            <table class="sslv-table" aria-label="TLS 证书列表">
              <thead>
                <tr>
                  <th scope="col">域名</th>
                  <th scope="col">到期</th>
                  <th scope="col">颁发者</th>
                  <th scope="col">密钥 / 链</th>
                  <th scope="col">指纹</th>
                  <th scope="col">部署</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.c.certs()}>
                  {(cert) => {
                    const record = () => recordOf(cert)
                    return (
                      <tr>
                        <td data-label="域名" class="sslv-cell-domain">
                          <span class="sslv-domain">{cert.domain || '—'}</span>
                          <span class="sslv-tags">
                            <Show when={cert.self_signed}>
                              <Chip tone="na">自签</Chip>
                            </Show>
                            <Show when={!cert.self_signed && cert.source}>
                              <span class="sslv-source">{cert.source}</span>
                            </Show>
                            <Show when={cert.expired}>
                              <Chip tone="fail">已过期</Chip>
                            </Show>
                            <Show when={cert.expiring_soon && !cert.expired}>
                              <Chip tone="warn">30 天内到期</Chip>
                            </Show>
                          </span>
                          <Show when={cert.error}>
                            <span class="sslv-cert-error">解析失败：{cert.error}</span>
                          </Show>
                        </td>
                        <td data-label="到期">
                          <div class="sslv-days" data-tone={daysTone(cert.days_left)}>
                            {daysLabel(cert.days_left)}
                          </div>
                          <div class="sslv-muted">{fmtTime(cert.not_after)}</div>
                        </td>
                        <td data-label="颁发者">
                          <span class="sslv-truncate" title={cert.issuer}>
                            {cert.issuer || '—'}
                          </span>
                        </td>
                        <td data-label="密钥 / 链">
                          <span>{[cert.key_type, cert.key_bits].filter(Boolean).join(' ') || '—'}</span>
                          <div class="sslv-muted">链 {cert.chain_length ?? '—'} 级</div>
                        </td>
                        <td data-label="指纹">
                          <code class="sslv-mono" title={cert.fingerprint_sha256}>
                            {cert.fingerprint_sha256
                              ? `${cert.fingerprint_sha256.slice(0, 16)}…`
                              : '—'}
                          </code>
                        </td>
                        <td data-label="部署">
                          <Show
                            when={record()}
                            fallback={<span class="sslv-muted">未部署</span>}
                          >
                            {(rec) => (
                              <>
                                <span
                                  class={['sslv-deploy-state', `is-${DEPLOY_TONE[rec().state] ?? 'na'}`]}
                                  title={rec().last_error}
                                >
                                  {DEPLOY_LABEL[rec().state] ?? rec().state ?? '—'}
                                </span>
                                <div class="sslv-muted">{retryText(rec())}</div>
                              </>
                            )}
                          </Show>
                        </td>
                        <td data-label="操作" class="sslv-ops">
                          <button
                            type="button"
                            class="btn btn-ghost"
                            onClick={() => void props.c.verify(cert.domain)}
                          >
                            验证
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost"
                            disabled={props.c.isBusy(`renew:${cert.domain}`)}
                            onClick={() => setRenewTarget(cert.domain)}
                          >
                            {props.c.isBusy(`renew:${cert.domain}`) ? '续期中…' : '续期'}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost"
                            title="创建内核任务：每天 03:00 检查，到期前 30 天才重签"
                            disabled={props.c.isBusy(`renewset:${cert.domain}`)}
                            onClick={() => void props.c.setupRenew(cert.domain)}
                          >
                            {props.c.isBusy(`renewset:${cert.domain}`) ? '设置中…' : '自动续期'}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost"
                            title="把这张证书铺到已绑定站点并 reload，然后回读 TLS 确认真的生效"
                            disabled={props.c.isBusy(`deploy:${cert.domain}`)}
                            onClick={() => void props.c.deployCert(cert.domain, false)}
                          >
                            {props.c.isBusy(`deploy:${cert.domain}`) ? '部署中…' : '部署到站点'}
                          </button>
                        </td>
                      </tr>
                    )
                  }}
                </For>
              </tbody>
            </table>
          </div>
          <Show when={props.c.storage()?.hint}>
            {(hint) => <p class="sslv-footnote">{hint()}</p>}
          </Show>
        </Show>
      </Show>

      <ConfirmDialog
        open={!!renewTarget()}
        title="确认续期证书"
        message={`将为「${renewTarget()}」重新签发证书并覆盖当前文件。`}
        detail="插件会在覆盖前备份旧证书；续期后会自动尝试部署到已登记站点并回读握手确认。"
        confirmText="续期"
        onCancel={() => setRenewTarget('')}
        onConfirm={() => {
          const target = renewTarget()
          setRenewTarget('')
          void props.c.renew(target)
        }}
      />
    </section>
  )
}
