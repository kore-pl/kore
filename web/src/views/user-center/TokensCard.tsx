// API 令牌卡片：列表 / 生成（明文只显示一次）/ 改来源绑定 / 吊销（二次确认）。
// 契约 handlers_security.go 的 /security/tokens*：创建与改绑定需当前口令，吊销只需会话 + CSRF。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState, Field } from '../../components'
import { t } from '../../i18n'
import { toApiError } from '../../api/client'
import { createToken, fetchTokens, revokeToken, updateTokenCIDRs } from './api'
import type { TokenCreated, TokenView } from './api'
import { copyText } from './clipboard'
import UcIcon from './icons'
import { fmtTime, scopeLabel } from './meta'

export interface TokensCardProps {
  /** 状态变化后由父视图重新拉取总览 / 安全状态。 */
  onChanged: () => void
}

function errText(err: unknown, fallback: string): string {
  const api = toApiError(err)
  if (api.status === 401) return `${api.message}（请确认当前管理员口令正确）`
  if (api.status === 501) return '当前服务没有启用账户安全功能，无法管理 API 令牌。'
  return api.message || fallback
}

/** 逗号 / 空格 / 换行分隔的网段列表。 */
function parseCIDRs(raw: string): string[] {
  return raw
    .split(/[\s,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export default function TokensCard(props: TokensCardProps) {
  const [tokens, setTokens] = createSignal<TokenView[]>([])
  const [loading, setLoading] = createSignal(true)
  const [listError, setListError] = createSignal('')
  const [password, setPassword] = createSignal('')
  const [name, setName] = createSignal('')
  const [scope, setScope] = createSignal('read')
  const [ttlDays, setTtlDays] = createSignal('90')
  const [cidrsText, setCidrsText] = createSignal('')
  const [busy, setBusy] = createSignal(false)
  const [formError, setFormError] = createSignal('')
  const [created, setCreated] = createSignal<TokenCreated | null>(null)
  const [copyState, setCopyState] = createSignal('')
  const [notice, setNotice] = createSignal('')
  const [revokeTarget, setRevokeTarget] = createSignal<TokenView | null>(null)
  const [editingId, setEditingId] = createSignal('')
  const [bindPassword, setBindPassword] = createSignal('')
  const [bindText, setBindText] = createSignal('')
  const [bindError, setBindError] = createSignal('')

  let disposed = false
  let controller: AbortController | undefined

  async function loadTokens(): Promise<void> {
    controller?.abort()
    const next = new AbortController()
    controller = next
    setLoading(true)
    setListError('')
    try {
      const body = await fetchTokens(next.signal)
      if (disposed) return
      setTokens(Array.isArray(body.tokens) ? body.tokens : [])
    } catch (err) {
      if (disposed) return
      const api = toApiError(err)
      if (api.code === 'E_ABORTED') return
      setListError(errText(err, '令牌列表读取失败，请刷新重试。'))
    } finally {
      if (!disposed) setLoading(false)
    }
  }

  onSettled(() => {
    void loadTokens()
    return () => {
      disposed = true
      controller?.abort()
    }
  })

  async function create(): Promise<void> {
    if (busy()) return
    if (!password()) {
      setFormError('请填写当前管理员口令。')
      return
    }
    if (!name().trim()) {
      setFormError('请给令牌起个名字，方便以后认出用途。')
      return
    }
    const ttl = Number.parseInt(ttlDays(), 10)
    if (ttlDays().trim() && (!Number.isFinite(ttl) || ttl < 1 || ttl > 365)) {
      setFormError('有效期须为 1–365 天；留空用后端默认值。')
      return
    }
    const cidrs = parseCIDRs(cidrsText())
    setBusy(true)
    setFormError('')
    setNotice('')
    try {
      const result = await createToken({
        password: password(),
        name: name().trim(),
        scope: scope(),
        ttl_days: Number.isFinite(ttl) ? ttl : 0,
        ...(cidrs.length > 0 ? { allowed_cidrs: cidrs } : {}),
      })
      if (disposed) return
      setPassword('')
      setName('')
      setCidrsText('')
      setCreated(result)
      setNotice('令牌已生成：明文只显示这一次，离开本页后无法再取回。')
      await loadTokens()
      props.onChanged()
    } catch (err) {
      if (!disposed) setFormError(errText(err, '生成失败，请稍后重试。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function revoke(): Promise<void> {
    const target = revokeTarget()
    if (!target || busy()) return
    setBusy(true)
    try {
      await revokeToken(target.id)
      if (disposed) return
      setRevokeTarget(null)
      setNotice(`令牌「${target.name}」已吊销；使用它的脚本会立即无法调用接口。`)
      await loadTokens()
      props.onChanged()
    } catch (err) {
      if (!disposed) setListError(errText(err, '吊销失败，请稍后重试。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function saveBinding(id: string): Promise<void> {
    if (busy()) return
    if (!bindPassword()) {
      setBindError('改来源绑定需要当前管理员口令。')
      return
    }
    setBusy(true)
    setBindError('')
    try {
      await updateTokenCIDRs(id, bindPassword(), parseCIDRs(bindText()))
      if (disposed) return
      setEditingId('')
      setBindPassword('')
      setBindText('')
      setNotice('来源绑定已更新：下一次请求就按新的网段校验。')
      await loadTokens()
      props.onChanged()
    } catch (err) {
      if (!disposed) setBindError(errText(err, '保存失败，请确认口令与网段格式。'))
    } finally {
      if (!disposed) setBusy(false)
    }
  }

  async function copy(value: string): Promise<void> {
    const ok = await copyText(value)
    setCopyState(ok ? '已复制。' : '复制失败，请手动选择文本复制。')
  }

  return (
    <article class="uc-sec-card" id="uc-tokens" aria-labelledby="uc-tokens-title">
      <header class="uc-sec-head">
        <span class="uc-sec-icon" aria-hidden="true">
          <UcIcon name="token" />
        </span>
        <div class="uc-sec-heading">
          <h3 class="uc-sec-title" id="uc-tokens-title">
            API 令牌
          </h3>
          <p class="uc-sec-desc">
            给脚本 / CLI 用的免页面登录凭证。明文只在创建时显示一次；不用了就吊销，尤其只读令牌。
          </p>
        </div>
        <span class="uc-flag">{tokens().length} 个</span>
      </header>

      <Show when={notice()}>
        <p class="uc-inline is-ok" role="status">
          {notice()}
        </p>
      </Show>

      <Show when={created()}>
        <div class="uc-created" role="status">
          <p class="uc-created-title">请立刻复制保存（只显示这一次）</p>
          <code class="uc-created-token">{created()?.token}</code>
          <div class="uc-created-ops">
            <button type="button" class="btn btn-ghost" onClick={() => void copy(created()?.token ?? '')}>
              <UcIcon name="copy" size={14} /> 复制令牌
            </button>
            <button type="button" class="btn btn-ghost" onClick={() => setCreated(null)}>
              我已保存
            </button>
          </div>
          <Show when={copyState()}>
            <p class="uc-hint">{copyState()}</p>
          </Show>
          <p class="uc-hint">
            调用示例：<code>curl -H "Authorization: Bearer &lt;令牌&gt;" http://127.0.0.1:8787/api/v1/system/info</code>
          </p>
        </div>
      </Show>

      <form
        class="uc-sec-form"
        onSubmit={(event) => {
          event.preventDefault()
          void create()
        }}
      >
        <div class="uc-form-grid">
          <Field label="当前口令" required help="生成令牌需要确认是本人操作。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="password"
                autocomplete="current-password"
                value={password()}
                onInput={(event) => setPassword(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="令牌名称" required help="例如「备份脚本」「CI 只读」。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="text"
                maxlength={64}
                placeholder="备份脚本"
                value={name()}
                onInput={(event) => setName(event.currentTarget.value)}
              />
            )}
          </Field>
          <Field label="权限范围" help="只读令牌不能改设置、不能踢会话。">
            {(control) => (
              <select
                {...control}
                class="field-input"
                value={scope()}
                onChange={(event) => setScope(event.currentTarget.value)}
              >
                <option value="read">只读（只能查看）</option>
                <option value="admin">全部（可修改设置）</option>
              </select>
            )}
          </Field>
          <Field label="有效期（天）" help="1–365 天；留空用后端默认值。">
            {(control) => (
              <input
                {...control}
                class="field-input"
                type="number"
                inputmode="numeric"
                min={1}
                max={365}
                placeholder="90"
                value={ttlDays()}
                onInput={(event) => setTtlDays(event.currentTarget.value)}
              />
            )}
          </Field>
        </div>
        <Field label="绑定来源网段（可选）" help="每行一个 CIDR；留空表示不限制来源。">
          {(control) => (
            <textarea
              {...control}
              class="field-input uc-textarea"
              rows={2}
              placeholder={'192.168.1.0/24\n10.0.0.0/8'}
              value={cidrsText()}
              onInput={(event) => setCidrsText(event.currentTarget.value)}
            />
          )}
        </Field>
        <Show when={formError()}>
          <p class="uc-inline is-err" role="alert">
            {formError()}
          </p>
        </Show>
        <div class="uc-sec-ops">
          <button type="submit" class="btn btn-primary" disabled={busy()}>
            {busy() ? '正在生成…' : '生成令牌'}
          </button>
        </div>
      </form>

      <div class="uc-subhead">已有令牌</div>

      <Show when={listError()}>
        <p class="uc-inline is-err" role="alert">
          {listError()}
          <button type="button" class="btn btn-ghost uc-inline-btn" onClick={() => void loadTokens()}>
            {t('common.retry')}
          </button>
        </p>
      </Show>

      <Show when={!listError()}>
        <Show
          when={!loading()}
          fallback={<p class="uc-muted">正在读取令牌列表…</p>}
        >
          <Show
            when={tokens().length > 0}
            fallback={
              <EmptyState
                compact
                title="还没有 API 令牌"
                description="用上面的表单生成第一个，脚本就能免登录调用接口。"
              />
            }
          >
            <ul class="uc-token-list">
              <For each={tokens()}>
                {(token) => (
                  <li class="uc-token">
                    <div class="uc-token-main">
                      <div class="uc-token-head">
                        <span class="uc-token-name">{token.name || '未命名令牌'}</span>
                        <span class={`uc-flag ${token.scope === 'admin' ? 'is-warn' : 'is-info'}`}>
                          {scopeLabel(token.scope)}
                        </span>
                      </div>
                      <dl class="uc-token-meta">
                        <div>
                          <dt>创建</dt>
                          <dd>{fmtTime(token.createdAt)}</dd>
                        </div>
                        <div>
                          <dt>到期</dt>
                          <dd>{fmtTime(token.expiresAt)}</dd>
                        </div>
                        <div>
                          <dt>最近使用</dt>
                          <dd>{token.lastUsedAt ? fmtTime(token.lastUsedAt) : '从未使用'}</dd>
                        </div>
                        <div>
                          <dt>来源绑定</dt>
                          <dd>{token.allowed_cidrs?.length ? token.allowed_cidrs.join('、') : '不限'}</dd>
                        </div>
                      </dl>
                      <div class="uc-token-ops">
                        <button
                          type="button"
                          class="btn btn-ghost"
                          onClick={() => {
                            setEditingId(editingId() === token.id ? '' : token.id)
                            setBindText((token.allowed_cidrs ?? []).join('\n'))
                            setBindPassword('')
                            setBindError('')
                          }}
                        >
                          {editingId() === token.id ? '收起绑定' : '改来源绑定'}
                        </button>
                        <button type="button" class="btn kore-btn-danger" onClick={() => setRevokeTarget(token)}>
                          <UcIcon name="trash" size={14} /> 吊销
                        </button>
                      </div>
                      <Show when={editingId() === token.id}>
                        <div class="uc-token-bind">
                          <Field label="当前口令" required>
                            {(control) => (
                              <input
                                {...control}
                                class="field-input"
                                type="password"
                                autocomplete="current-password"
                                value={bindPassword()}
                                onInput={(event) => setBindPassword(event.currentTarget.value)}
                              />
                            )}
                          </Field>
                          <Field label="来源网段" help="每行一个 CIDR；清空表示不再限制来源。">
                            {(control) => (
                              <textarea
                                {...control}
                                class="field-input uc-textarea"
                                rows={2}
                                value={bindText()}
                                onInput={(event) => setBindText(event.currentTarget.value)}
                              />
                            )}
                          </Field>
                          <Show when={bindError()}>
                            <p class="uc-inline is-err" role="alert">
                              {bindError()}
                            </p>
                          </Show>
                          <div class="uc-sec-ops">
                            <button
                              type="button"
                              class="btn btn-primary"
                              disabled={busy()}
                              onClick={() => void saveBinding(token.id)}
                            >
                              保存绑定
                            </button>
                            <button
                              type="button"
                              class="btn btn-ghost"
                              onClick={() => setEditingId('')}
                            >
                              取消
                            </button>
                          </div>
                        </div>
                      </Show>
                    </div>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </Show>

      <ConfirmDialog
        open={revokeTarget() !== null}
        title="吊销这个 API 令牌？"
        message={revokeTarget() ? `「${revokeTarget()?.name}」吊销后，使用它的脚本会立即无法调用接口。` : undefined}
        detail="此操作不可撤销；需要时只能重新生成一枚新令牌。"
        confirmText="吊销令牌"
        tone="danger"
        busy={busy()}
        onConfirm={() => void revoke()}
        onCancel={() => {
          if (!busy()) setRevokeTarget(null)
        }}
      />
    </article>
  )
}
