// 证书归属（站点绑定）：ssl.bind.list / bind.set / bind.remove。
// 本插件只登记「证书 → 站点」归属并给出 site.bindSSL 载荷，不写 web 服务器配置；
// 真正绑定证书 / 开启跳转由网站页完成（G-13）。
import { For, Show, createSignal } from 'solid-js'
import { ConfirmDialog, EmptyState, Loading } from '../../components'
import { fmtTime } from './api'
import { Chip, InlineNote } from './ui'
import type { SiteBinding } from './types'
import type { SslController } from './useSsl'

export default function BindPanel(props: { c: SslController }) {
  const [cert, setCert] = createSignal('')
  const [site, setSite] = createSignal('')
  const [note, setNote] = createSignal('')
  const [formError, setFormError] = createSignal('')
  const [unbindTarget, setUnbindTarget] = createSignal<SiteBinding | null>(null)

  const rows = () => props.c.bindings()?.bindings ?? []
  const certOptions = () => props.c.certs().filter((item) => item.domain)

  async function submit(event: SubmitEvent): Promise<void> {
    event.preventDefault()
    const certValue = cert().trim().toLowerCase()
    const siteValue = site().trim().toLowerCase()
    if (!certValue) {
      setFormError('请选择要登记的证书；没有证书时先创建自签证书或导入')
      return
    }
    if (!siteValue) {
      setFormError('请填写站点域名（这张证书要挂在哪个站点）')
      return
    }
    setFormError('')
    const result = await props.c.bind(certValue, siteValue, note())
    if (result) setNote('')
  }

  return (
    <section class="panel sslv-card" aria-label="证书归属">
      <div class="panel-head">
        <span class="panel-title">证书归属（站点绑定）</span>
        <span class="panel-meta">
          登记后到网站页完成实际绑定
          <button type="button" class="btn btn-ghost" onClick={() => void props.c.loadBindings()}>
            刷新
          </button>
        </span>
      </div>

      <div class="sslv-card-body">
        <Show when={props.c.bindingsError()}>
          {(error) => (
            <InlineNote tone="fail">
              读取归属失败：{error()}。请点刷新重试；若反复失败，确认 ssl 插件版本 ≥0.4.0。
            </InlineNote>
          )}
        </Show>

        <Show
          when={props.c.bindings()}
          fallback={<Loading inline label={props.c.bindingsLoading() ? '正在读取证书归属登记' : '证书归属'} />}
        >
          {(data) => (
            <Show
              when={rows().length > 0}
              fallback={
                <EmptyState
                  compact
                  title="还没有证书与站点的归属登记"
                  description="先在下方创建自签证书或导入已有证书，再登记它属于哪个站点。"
                />
              }
            >
              <ul class="sslv-bind-list" aria-label="证书归属登记列表">
                <For each={rows()}>
                  {(binding) => (
                    <li class="sslv-bind-row">
                      <div class="sslv-bind-main">
                        <span class="sslv-domain">{binding.cert || '—'}</span>
                        <span class="sslv-bind-arrow" aria-hidden="true">
                          →
                        </span>
                        <code class="sslv-mono">{binding.site || '—'}</code>
                        <Show when={binding.cert_exists === false}>
                          <Chip tone="fail">证书已不在目录</Chip>
                        </Show>
                      </div>
                      <div class="sslv-bind-meta">
                        <code class="sslv-mono sslv-muted" title={binding.cert_path}>
                          {binding.cert_path || '—'}
                        </code>
                        <code class="sslv-mono sslv-muted" title={binding.key_path}>
                          {binding.key_path || '—'}
                        </code>
                        <span class="sslv-muted">备注：{binding.note || '—'}</span>
                        <span class="sslv-muted">登记 {fmtTime(binding.updated_at || binding.created_at)}</span>
                      </div>
                      <div class="sslv-bind-ops">
                        <button
                          type="button"
                          class="btn btn-ghost"
                          disabled={props.c.isBusy(`unbind:${binding.cert}:${binding.site}`)}
                          onClick={() => setUnbindTarget(binding)}
                        >
                          解除归属
                        </button>
                      </div>
                    </li>
                  )}
                </For>
              </ul>
              <p class="sslv-footnote">
                {data().hint}（共 {data().count || rows().length} 条）
              </p>
            </Show>
          )}
        </Show>

        <form class="sslv-form" onSubmit={(event) => void submit(event)}>
          <label class="sslv-field">
            <span class="sslv-label">证书</span>
            <select
              class="field-input"
              aria-label="要登记的证书域名"
              value={cert()}
              onChange={(event) => setCert(event.currentTarget.value)}
            >
              <option value="">选择一张已有证书</option>
              <For each={certOptions()}>
                {(item) => (
                  <option value={item.domain}>
                    {item.domain}
                    {item.error ? '（解析失败）' : ''}
                  </option>
                )}
              </For>
            </select>
          </label>
          <label class="sslv-field">
            <span class="sslv-label">站点域名</span>
            <input
              class="field-input"
              type="text"
              placeholder="www.example.com"
              aria-label="站点域名"
              value={site()}
              onInput={(event) => setSite(event.currentTarget.value)}
            />
          </label>
          <label class="sslv-field sslv-span2">
            <span class="sslv-label">备注（可选）</span>
            <input
              class="field-input"
              type="text"
              placeholder="可选：用途备注（最多 200 字）"
              maxlength="200"
              value={note()}
              onInput={(event) => setNote(event.currentTarget.value)}
            />
          </label>
          <Show when={formError()}>
            <p class="sslv-form-error sslv-span2" role="alert">
              {formError()}
            </p>
          </Show>
          <button
            type="submit"
            class="btn btn-primary sslv-span2 sslv-submit"
            disabled={props.c.isBusy('bind')}
          >
            {props.c.isBusy('bind') ? '登记中…' : '登记归属'}
          </button>
          <p class="sslv-footnote sslv-span2">
            一张证书只能属于一个站点。这里只在本插件登记归属，不改站点配置；实际绑定请在网站页用给出的
            site.bindSSL 载荷操作。
          </p>
        </form>

        <Show when={props.c.bindResult()}>
          {(result) => (
            <div class="sslv-result">
              <div class="sslv-result-line">
                <Chip tone="ok">{result().created ? '已登记' : '已存在（备注已更新）'}</Chip>
                <span>
                  证书 {result().binding.cert || '—'} → 站点 {result().binding.site || '—'}
                </span>
              </div>
              <p class="sslv-footnote">
                下一步：到网站页执行 {result().site_bind.plugin || 'site'}.{result().site_bind.method || 'bindSSL'}，
                参数 domain={result().site_bind.params.domain || '—'}、cert_path=
                {result().site_bind.params.cert_path || '—'}、key_path=
                {result().site_bind.params.key_path || '—'}，force_https=true 会同时开启 80→443 跳转。
              </p>
              <Show when={result().hint}>
                <p class="sslv-footnote">{result().hint}</p>
              </Show>
              <Show when={result().https}>
                <p class="sslv-muted">HTTPS 判定：{result().https?.verdict || '—'}</p>
              </Show>
            </div>
          )}
        </Show>
      </div>

      <ConfirmDialog
        open={!!unbindTarget()}
        title="解除证书归属"
        message={
          unbindTarget()
            ? `确认解除「${unbindTarget()!.cert}」与站点「${unbindTarget()!.site}」的归属登记？`
            : ''
        }
        detail="这只删除证书插件里的归属记录，不会修改网站服务器配置；站点侧绑定请到网站页用 site.unbindSSL 解除。"
        confirmText="解除归属"
        tone="danger"
        onCancel={() => setUnbindTarget(null)}
        onConfirm={() => {
          const target = unbindTarget()
          setUnbindTarget(null)
          if (target) void props.c.unbind(target.cert, target.site)
        }}
      />
    </section>
  )
}
