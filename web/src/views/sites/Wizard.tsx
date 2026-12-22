// 一键建站向导（旧 web/site-edit.js renderWizard 的 SolidJS 版本）。
// 域名 + 目录（自动推断）+ 是否建目录合并到一次表单；SSL / 伪静态 / PHP / 端口收进「高级选项」。
// 提交链路串行执行并逐步回显：建目录（尽力而为）→ site.create → site.bindSSL →
// site.setRewrite → site.setPHP。每步只展示插件真实返回，不用「写过了」冒充「生效了」。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { errText, fileWrite, site, siteHint, sslList } from './api'
import { DOMAIN_RE, REWRITE_TEMPLATES, autoRoot, certBase, isPhpTemplate } from './format'
import { tt } from './copy'
import CreatedCard from './CreatedCard'
import type { PhpSetResult, RewriteSetResult, SiteCreateResult, SslBindResult, SslCert } from './types'

/** 向导步骤的真实状态。 */
interface Step {
  name: string
  state: 'ok' | 'fail' | 'skip'
  detail?: string
  hint?: string
}

export interface WizardProps {
  /** site.list 的 default_root_base（后端决定默认根，前端不写死 /var/www）。 */
  defaultRootBase: string
  installCommand: string
  nginxContainer: string
  onConnect: () => void
  onOpenConfig: () => void
  onStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
  /** 列表需要刷新（建站链路结束后，无论成败）。 */
  onCreated: () => void
  onManage: (domain: string) => void
  onGoFiles: () => void
}

/** 建站向导。 */
export default function Wizard(props: WizardProps) {
  const [domain, setDomain] = createSignal('')
  const [root, setRoot] = createSignal('')
  const [rootTouched, setRootTouched] = createSignal(false)
  const [makeDir, setMakeDir] = createSignal(true)
  const [port, setPort] = createSignal('80')
  const [sslOn, setSslOn] = createSignal(false)
  const [certs, setCerts] = createSignal<SslCert[]>([])
  const [certError, setCertError] = createSignal('')
  const [certLoaded, setCertLoaded] = createSignal(false)
  const [certFile, setCertFile] = createSignal('')
  const [certDir, setCertDir] = createSignal('/etc/kore/ssl')
  const [rewrite, setRewrite] = createSignal('none')
  const [phpVersion, setPhpVersion] = createSignal('auto')
  const [phpSocket, setPhpSocket] = createSignal('')
  const [steps, setSteps] = createSignal<Step[]>([])
  const [created, setCreated] = createSignal<{
    domain: string
    result: SiteCreateResult
    sslOk: boolean
    dirSkipped: string
  } | null>(null)
  const [submitting, setSubmitting] = createSignal(false)
  let domainEl: HTMLInputElement | undefined
  let disposed = false

  onSettled(() => {
    return () => {
      disposed = true
    }
  })

  /** 未手改时显示后端推断值；提交时未手改则不传 root（由后端决定零侵入默认根）。 */
  const suggestedRoot = () => autoRoot(props.defaultRootBase, domain().trim().toLowerCase())
  const rootValue = () => (rootTouched() ? root() : suggestedRoot())
  const showPhp = () => isPhpTemplate(rewrite())
  const certHint = () => {
    if (!certFile()) return tt('wizard.certEmptyHint', '证书目录为空或读取失败时，请先在 SSL 页自签或导入')
    const dir = (certDir().trim() || '/etc/kore/ssl').replace(/\/+$/, '')
    return tt('wizard.certHint', '证书：{cert}；私钥：{key}', {
      cert: `${dir}/${certFile()}`,
      key: `${dir}/${certBase(certFile())}.key`,
    })
  }

  async function loadCerts() {
    if (certLoaded()) return
    setCertLoaded(true)
    props.onStatus(tt('wizard.loadingCerts', '正在读取证书列表…'))
    try {
      const data = await sslList()
      if (disposed) return
      setCerts(Array.isArray(data.certs) ? data.certs : [])
      const first = data.certs?.[0]
      if (first) setCertFile(first.file)
    } catch (err) {
      if (disposed) return
      setCertError(errText(err))
      props.onStatus(`${tt('wizard.certsFail', '证书列表读取失败：')}${errText(err)}`, 'error')
    }
  }

  function resetRoot() {
    setRoot('')
    setRootTouched(false)
  }

  function again() {
    setCreated(null)
    domainEl?.focus()
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (submitting()) return
    const name = domain().trim().toLowerCase()
    // 展示用目录（含自动推断值）与提交用目录分开：未手改时不把 root 提交给后端，
    // 但「同时创建目录」仍要按推断值去建（旧版同口径）。
    const displayRoot = rootValue().trim()
    const submitRoot = (rootTouched() ? root() : '').trim()
    if (!DOMAIN_RE.test(name)) {
      props.onStatus(
        tt('wizard.badDomain', '域名不合法：请填小写字母、数字或连字符，至少两段并用点分开，例如 demo.kore.test'),
        'error',
      )
      domainEl?.focus()
      return
    }
    if (submitRoot && !submitRoot.startsWith('/')) {
      props.onStatus(
        tt('wizard.badRoot', '站点目录要填以 / 开头的完整路径；要恢复自动推断请点「恢复自动推断」'),
        'error',
      )
      return
    }
    const portNum = Number.parseInt(port(), 10)
    if (port() && (Number.isNaN(portNum) || portNum < 1 || portNum > 65535)) {
      props.onStatus(tt('wizard.badPort', '端口要填 1–65535 的数字（默认 80）'), 'error')
      return
    }
    if (sslOn() && !certFile()) {
      props.onStatus(
        tt('wizard.noCert', '已勾选 SSL，但证书列表为空：请先在 SSL 页自签 / 导入证书，或取消勾选'),
        'error',
      )
      return
    }

    setSubmitting(true)
    setSteps([])
    setCreated(null)
    const collected: Step[] = []
    const push = (step: Step) => {
      collected.push(step)
      setSteps([...collected])
    }
    let stopped = false
    let sslOk = false
    let dirSkipped = ''

    async function runStep<T>(
      label: string,
      work: () => Promise<T>,
      describe: (result: T) => string,
    ): Promise<T | null> {
      if (stopped) {
        push({ name: label, state: 'skip', detail: tt('wizard.skippedPrev', '前一步失败，未执行') })
        return null
      }
      props.onStatus(tt('wizard.running', '正在执行：{name}…', { name: label }))
      try {
        const result = await work()
        push({ name: label, state: 'ok', detail: describe(result) })
        return result
      } catch (err) {
        stopped = true
        push({ name: label, state: 'fail', detail: errText(err), hint: siteHint(err) })
        return null
      }
    }

    // 尽力而为的建目录：失败只记跳过，不阻断建站主链路。
    async function bestEffort(label: string, work: () => Promise<string>) {
      if (stopped) {
        push({ name: label, state: 'skip', detail: tt('wizard.skippedPrev', '前一步失败，未执行') })
        return
      }
      props.onStatus(tt('wizard.running', '正在执行：{name}…', { name: label }))
      try {
        push({ name: label, state: 'ok', detail: await work() })
      } catch (err) {
        dirSkipped = errText(err)
        push({
          name: label,
          state: 'skip',
          detail: tt(
            'wizard.dirSkipped',
            '未创建：{reason}；不影响站点配置，可到「文件管理」自行建目录',
            { reason: dirSkipped },
          ),
        })
      }
    }

    if (makeDir()) {
      if (!displayRoot) {
        push({
          name: tt('wizard.stepDir', '创建站点目录'),
          state: 'skip',
          detail: tt('wizard.dirNoPath', '未推断出目录路径：仅保存配置，可到「文件管理」自行建目录'),
        })
      } else {
        const rel = `${displayRoot.replace(/^\/+/, '').replace(/\/+$/, '')}/index.html`
        const welcome =
          '<!doctype html>\n<html lang="zh-CN">\n<head><meta charset="utf-8"><title>站点已创建</title></head>\n' +
          `<body><h1>站点已创建</h1><p>${name} 的目录由 Kore 自动创建。把你的网站文件放到这个目录即可。</p></body>\n</html>\n`
        await bestEffort(tt('wizard.stepDir', '创建站点目录'), async () => {
          const result = await fileWrite(rel, welcome)
          return tt('wizard.dirOk', '目录已创建并写入默认首页 index.html{new}', {
            new: result.created ? tt('wizard.dirNew', '（新建）') : '',
          })
        })
      }
    }

    const createParams: Record<string, unknown> = { domain: name }
    if (submitRoot) createParams.root = submitRoot
    if (port() && portNum !== 80) createParams.port = portNum
    const createResult = await runStep(
      tt('wizard.stepCreate', '创建站点'),
      () => site<SiteCreateResult>('create', createParams),
      (r) => {
        const pending = r.status === 'saved_not_applied' || r.applied === false
        return tt(
          'wizard.createDetail',
          '{path}；{apply}；nginx -t {test}；reload {reload}',
          {
            path: r.vhost_path || tt('wizard.rootFallback', '目录 {root}', { root: r.root || displayRoot || '默认' }),
            apply: pending ? tt('wizard.savedNotApplied', '配置已保存·未生效') : tt('wizard.applied', '已生效'),
            test: r.test_skipped ? tt('wizard.notTested', '未检测') : r.test_passed ? tt('wizard.passed', '通过') : tt('wizard.failed', '失败'),
            reload: r.reload_skipped ? tt('wizard.notRun', '未执行') : r.reloaded ? tt('wizard.reloaded', '已重载') : tt('wizard.notReloaded', '未重载'),
          },
        )
      },
    )

    if (sslOn()) {
      const dir = (certDir().trim() || '/etc/kore/ssl').replace(/\/+$/, '')
      await runStep(
        tt('wizard.stepSsl', '绑定证书'),
        () =>
          site<SslBindResult>('bindSSL', {
            domain: name,
            cert_path: `${dir}/${certFile()}`,
            key_path: `${dir}/${certBase(certFile())}.key`,
            force_https: true,
          }),
        (r) => {
          sslOk = true
          return tt('wizard.sslDetail', '证书已绑定；强制 HTTPS={force}', {
            force: r.force_https ? tt('wizard.yes', '是') : tt('wizard.no', '否'),
          })
        },
      )
    }

    if (rewrite() !== 'none') {
      await runStep(
        tt('wizard.stepRewrite', '设置伪静态'),
        () => site<RewriteSetResult>('setRewrite', { domain: name, template: rewrite() }),
        (r) =>
          `template=${r.template}${r.proxy_cleared ? tt('wizard.proxyCleared', '；已自动清除反向代理（互斥）') : ''}`,
      )
    }

    if (showPhp()) {
      await runStep(
        tt('wizard.stepPhp', '启用 PHP-FPM'),
        () => {
          const params: Record<string, unknown> = { domain: name }
          if (phpVersion().trim()) params.php_version = phpVersion().trim()
          if (phpSocket().trim()) params.socket = phpSocket().trim()
          return site<PhpSetResult>('setPHP', params)
        },
        (r) =>
          tt('wizard.phpDetail', '版本 {version}；socket {socket}{verified}', {
            version: r.php_version || 'auto',
            socket: r.php_socket || tt('wizard.autoDetect', '自动检测'),
            verified: r.php_socket_verified
              ? tt('wizard.verified', '（已验证）')
              : r.php_hint
                ? `（${r.php_hint}）`
                : '',
          }),
      )
    }

    if (disposed) return
    setSubmitting(false)
    const failed = collected.filter((step) => step.state === 'fail')
    if (failed.length) {
      props.onStatus(
        tt('wizard.failed', '建站未完成：{name} 失败，请按下面的提示处理后重试', { name: failed[0].name }),
        'error',
      )
      props.onCreated()
      return
    }
    const skipped = collected.filter((step) => step.state === 'skip').length
    const pending =
      createResult && (createResult.status === 'saved_not_applied' || createResult.applied === false)
    if (pending) {
      props.onStatus(
        tt(
          'wizard.savedPending',
          '配置已保存，但尚未生效：{domain}（本机没有可用的 nginx；按下方提示装好 nginx 后重新建站即可）',
          { domain: name },
        ),
        'error',
      )
    } else {
      props.onStatus(
        skipped
          ? tt('wizard.doneSkipped', '已建好 {domain}（{steps} 步，{skipped} 步跳过见明细）', {
              domain: name,
              steps: String(collected.length),
              skipped: String(skipped),
            })
          : tt('wizard.done', '已建好 {domain}（{steps} 步全部完成）', {
              domain: name,
              steps: String(collected.length),
            }),
        'ok',
      )
    }
    if (createResult) setCreated({ domain: name, result: createResult, sslOk, dirSkipped })
    setDomain('')
    setRoot('')
    setRootTouched(false)
    setMakeDir(true)
    setPort('80')
    setSslOn(false)
    setRewrite('none')
    setPhpVersion('auto')
    setPhpSocket('')
    props.onCreated()
  }

  return (
    <>
      <section class="panel sites-wizard">
        <div class="panel-head sites-panel-head">
          <span class="panel-title">{tt('wizard.title', '一键建站')}</span>
          <span class="panel-meta">
            {tt('wizard.meta', '填域名即可：目录自动推断、可自动创建；SSL 与伪静态在「高级选项」里')}
          </span>
        </div>
        <form class="sites-form sites-wizard-form" onSubmit={(event) => void submit(event)}>
          <div class="sites-form-grid">
            <Field
              label={tt('wizard.domain', '域名（小写，至少两个标签）')}
              help={tt('wizard.domainHelp', '只填这一项就能建站；目录、SSL 与伪静态都有默认值或可稍后再配。')}
              required
            >
              {(control) => (
                <input
                  {...control}
                  ref={(el) => (domainEl = el)}
                  class="field-input"
                  type="text"
                  placeholder="demo.kore.test"
                  autocomplete="off"
                  data-field="domain"
                  autocapitalize="off"
                  spellcheck={false}
                  value={domain()}
                  onInput={(event) => {
                    const next = event.currentTarget.value.toLowerCase()
                    event.currentTarget.value = next
                    setDomain(next)
                  }}
                />
              )}
            </Field>

            <Field
              label={tt('wizard.root', '站点目录')}
              help={tt('wizard.rootHelp', '按后端默认根自动推断；要放别处就直接改。没改过时不会把目录提交给后端，装在哪里由后端决定。')}
            >
              {(control) => (
                <>
                  <input
                    {...control}
                    class="field-input"
                    type="text"
                    placeholder={tt('wizard.rootPlaceholder', '留空 = 后端默认目录（安装目录内 sites/<域名>）')}
                    autocomplete="off"
                    value={rootValue()}
                    onInput={(event) => {
                      setRoot(event.currentTarget.value)
                      // 一旦编辑过就不再自动覆盖（清空也保留），「恢复自动推断」显式还原。
                      setRootTouched(true)
                    }}
                  />
                  <div class="sites-field-aside">
                    <Show when={!rootTouched() && !!suggestedRoot()}>
                      <span class="auto-badge">{tt('wizard.autoBadge', '已自动检测')}</span>
                    </Show>
                    <Show when={rootTouched()}>
                      <button type="button" class="btn btn-ghost is-sm" onClick={resetRoot}>
                        {tt('wizard.rootReset', '恢复自动推断')}
                      </button>
                    </Show>
                  </div>
                </>
              )}
            </Field>
          </div>

          <label class="field field-check">
            <input
              class="files-checkbox"
              type="checkbox"
              checked={makeDir()}
              onChange={(event) => setMakeDir(event.currentTarget.checked)}
            />
            <span>{tt('wizard.makeDir', '同时创建站点目录并放一个默认首页（推荐，开箱就能访问）')}</span>
          </label>
          <p class="field-hint">
            {tt(
              'wizard.makeDirHint',
              '不勾选也可建站：只写 nginx 配置，目录请你自己准备；文件管理插件没装或没权限时会自动跳过这一步并如实提示。',
            )}
          </p>

          <details class="sites-advanced">
            <summary class="sites-advanced-summary">
              {tt('wizard.advanced', '高级选项（SSL / 伪静态 / PHP / 端口，默认不用填）')}
            </summary>

            <label class="field field-check">
              <input
                class="files-checkbox"
                type="checkbox"
                checked={sslOn()}
                onChange={(event) => {
                  setSslOn(event.currentTarget.checked)
                  if (event.currentTarget.checked) void loadCerts()
                }}
              />
              <span>{tt('wizard.sslOn', '同时启用 SSL（证书从 ssl.list 选择）')}</span>
            </label>

            <Show when={sslOn()}>
              <div class="sites-ssl-box">
                <Field label={tt('wizard.cert', '证书（ssl.list）')}>
                  {(control) => (
                    <select
                      {...control}
                      class="field-input"
                      value={certFile()}
                      onChange={(event) => setCertFile(event.currentTarget.value)}
                    >
                      <Show when={certs().length === 0}>
                        <option value="">
                          {certError()
                            ? tt('wizard.certsError', '证书列表读取失败，可在 SSL 页检查插件')
                            : tt('wizard.certsEmpty', '证书目录为空，请先在 SSL 页自签或导入')}
                        </option>
                      </Show>
                      <For each={certs()}>
                        {(cert) => (
                          <option value={cert.file}>
                            {`${cert.domain || cert.file} · ${cert.file}（${cert.days_left} 天）`}
                          </option>
                        )}
                      </For>
                    </select>
                  )}
                </Field>
                <Field label={tt('wizard.certDir', '证书目录')}>
                  {(control) => (
                    <input
                      {...control}
                      class="field-input"
                      type="text"
                      autocomplete="off"
                      value={certDir()}
                      onInput={(event) => setCertDir(event.currentTarget.value)}
                    />
                  )}
                </Field>
                <p class="field-hint">{certHint()}</p>
              </div>
            </Show>

            <div class="sites-form-grid">
              <Field label={tt('wizard.rewrite', '伪静态模板')}>
                {(control) => (
                  <select
                    {...control}
                    class="field-input"
                    value={rewrite()}
                    onChange={(event) => setRewrite(event.currentTarget.value)}
                  >
                    <For each={REWRITE_TEMPLATES}>
                      {(name) => (
                        <option value={name}>
                          {name === 'none' ? tt('wizard.rewriteNone', 'none（默认，不启用）') : name}
                        </option>
                      )}
                    </For>
                  </select>
                )}
              </Field>

              <Field label={tt('wizard.port', '监听端口')} help={tt('wizard.portHelp', '默认 80；只在 nginx 另有监听端口时改。')}>
                {(control) => (
                  <input
                    {...control}
                    class="field-input"
                    type="number"
                    min="1"
                    max="65535"
                    placeholder="80"
                    value={port()}
                    onInput={(event) => setPort(event.currentTarget.value)}
                  />
                )}
              </Field>
            </div>

            <Show when={showPhp()}>
              <div class="sites-php-box">
                <p class="field-hint">
                  {tt(
                    'wizard.phpHint',
                    '所选模板需要 PHP-FPM 才能访问；不配置页面会一直 404。版本填 auto 会自动选用已检测到的最高版本；如未检测到，可先留空建站，再到站点详情里选版本。',
                  )}
                </p>
                <div class="sites-form-grid">
                  <Field label={tt('wizard.phpVersion', 'PHP 版本（auto = 自动检测）')}>
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        placeholder="auto"
                        autocomplete="off"
                        value={phpVersion()}
                        onInput={(event) => setPhpVersion(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                  <Field label={tt('wizard.phpSocket', 'FPM socket（可选，留空自动检测）')}>
                    {(control) => (
                      <input
                        {...control}
                        class="field-input"
                        type="text"
                        placeholder="/run/php/php8.3-fpm.sock"
                        autocomplete="off"
                        value={phpSocket()}
                        onInput={(event) => setPhpSocket(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                </div>
              </div>
            </Show>
          </details>

          <div class="sites-ops">
            <button type="submit" class="btn btn-primary sites-submit" disabled={submitting()}>
              {submitting()
                ? tt('wizard.submitting', '正在建站…')
                : tt('wizard.submit', '一键创建站点')}
            </button>
          </div>
        </form>

        <Show when={steps().length > 0}>
          <ol class="sites-steps" aria-label={tt('wizard.stepsLabel', '建站步骤')}>
            <For each={steps()}>
              {(step, index) => (
                <li class={['sites-step', `is-${step.state}`]}>
                  <span class="sites-step-no">{index() + 1}</span>
                  <span class="sites-step-name">{step.name}</span>
                  <span class="sites-step-state">
                    {step.state === 'ok'
                      ? tt('wizard.stepOk', '成功')
                      : step.state === 'fail'
                        ? tt('wizard.stepFail', '失败')
                        : tt('wizard.stepSkip', '跳过')}
                  </span>
                  <span class="sites-step-detail">{step.detail}</span>
                  <Show when={step.hint}>
                    <span class="sites-step-hint">{step.hint}</span>
                  </Show>
                </li>
              )}
            </For>
          </ol>
        </Show>
      </section>

      <Show when={created()}>
        {(info) => (
          <CreatedCard
            domain={info().domain}
            result={info().result}
            sslOk={info().sslOk}
            dirSkipped={info().dirSkipped}
            installCommand={props.installCommand}
            nginxContainer={props.nginxContainer}
            onConnect={props.onConnect}
            onOpenConfig={props.onOpenConfig}
            onManage={props.onManage}
            onAgain={again}
            onGoFiles={props.onGoFiles}
            setStatus={props.onStatus}
          />
        )}
      </Show>
    </>
  )
}
