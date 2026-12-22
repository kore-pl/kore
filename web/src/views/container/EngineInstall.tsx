// 安装引擎：container.engine.install。包名闭集下拉 → dry_run 只读预览 → 面板内二次确认 →
// 真实执行并展示 executed / exit_code / version_before / version_after / verified / hint。
// 未回读验证不报成功。
import { Show } from 'solid-js'
import { boolOr, tt, valueOr } from './api'
import { ENGINE_PACKAGES } from './useEngine'
import type { EngineSection } from './useEngine'

const PACKAGE_LABELS: Record<string, string> = {
  'docker.io': 'docker.io（Debian/Ubuntu 发行版源）',
  'docker-ce': 'docker-ce（Docker 官方源，需先配置外部仓库）',
  'containerd.io': 'containerd.io（仅 containerd 运行时）',
}

export default function EngineInstall(props: { engine: EngineSection }) {
  const state = () => props.engine.state
  const busy = () => state().busy !== ''
  return (
    <Show when={state().installOpen}>
      <div class="ctr-eng-install">
        <h4>{tt('install.title', '安装引擎')}</h4>
        <p class="ctr-exec-hint">
          {tt('install.hint', '只从固定包清单选择，不能手输包名；预览是只读的，不会修改系统。')}
        </p>
        <label class="ctr-field">
          <span>{tt('install.package', '包名（docker.io / docker-ce / containerd.io）')}</span>
          <select
            aria-label={tt('install.packageAria', '要安装的引擎包名')}
            value={state().installPkg}
            disabled={busy() || state().confirm !== ''}
            onChange={(event) => props.engine.setInstallPkg(event.currentTarget.value)}
          >
            {ENGINE_PACKAGES.map((pkg) => (
              <option value={pkg}>{PACKAGE_LABELS[pkg] ?? pkg}</option>
            ))}
          </select>
        </label>
        <p class="muted">
          {tt('install.manager', '包管理器：{manager}', {
            manager: state().installManager || tt('install.managerUnknown', '未识别（预览时由后端确认）'),
          })}
        </p>
        <Show when={state().installManager === 'dnf'}>
          <p class="ctr-exec-hint">
            {tt(
              'install.dnfHint',
              'dnf 安装 docker-ce 需先配置 Docker 官方外部仓库；否则请改选 docker.io 或 containerd.io。',
            )}
          </p>
        </Show>
        <Show when={state().busy === 'install' && !state().installPreview && !state().installResult}>
          <p class="muted">{tt('install.previewing', '正在生成只读预览…')}</p>
        </Show>

        <Show when={state().installError}>
          <div class="ctr-pull-result is-fail" role="alert">
            {state().installError}
          </div>
          <p class="ctr-exec-hint">
            {tt('install.howTo', '怎么办：{hint}', {
              hint: state().installHint || tt('install.retryHint', '核对包管理器与仓库配置后重试。'),
            })}
          </p>
          <div class="ctr-row">
            <button type="button" class="btn" disabled={busy()} onClick={() => void props.engine.previewInstall()}>
              {tt('install.rePreview', '重新预览')}
            </button>
            <button type="button" class="btn" onClick={() => props.engine.closeInstall()}>
              {tt('common.close', '关闭')}
            </button>
          </div>
        </Show>

        <Show when={state().installPreview}>
          {(preview) => (
            <>
              <p class="muted">
                {tt('install.rowManager', '包管理器')}：{valueOr(preview().package_manager)}
              </p>
              <p class="muted">
                {tt('install.rowPackage', '包名')}：{valueOr(preview().package)}
              </p>
              <p class="muted">{tt('install.rowCommands', '将执行的命令')}：</p>
              <pre class="ctr-eng-command">{preview().commands?.join('\n') || '—'}</pre>
              <p class="muted">
                {tt('install.rowRisk', '风险')}：{valueOr(preview().risk)}
              </p>
              <Show when={preview().blocked_reason}>
                <p class="ctr-exec-hint">
                  {tt('install.blocked', '当前不可安装：{reason}', { reason: preview().blocked_reason ?? '' })}
                </p>
              </Show>
              <p class="ctr-exec-hint">
                {tt(
                  'install.previewNote',
                  '这是预演：不会修改系统。只有点「确认安装」并在面板内二次确认后才真正执行安装。',
                )}
              </p>
              <Show when={preview().hint}>
                <p class="ctr-exec-hint">{preview().hint}</p>
              </Show>
              <div class="ctr-row">
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={busy() || state().confirm !== ''}
                  onClick={() => props.engine.askConfirm('install')}
                >
                  {tt('install.confirm', '确认安装')}
                </button>
                <button type="button" class="btn" disabled={busy()} onClick={() => void props.engine.previewInstall()}>
                  {tt('install.rePreview', '重新预览')}
                </button>
                <button type="button" class="btn" onClick={() => props.engine.closeInstall()}>
                  {tt('common.cancel', '取消')}
                </button>
              </div>
            </>
          )}
        </Show>

        <Show when={state().confirm === 'install'}>
          <div class="ctr-eng-confirm" role="alert">
            <p>
              {tt(
                'install.confirmText',
                '确认安装引擎包「{pkg}」？这会修改系统（安装系统软件包），需要 root 授权；请先核对上面的命令与风险。',
                { pkg: state().installPkg },
              )}
            </p>
            <div class="ctr-eng-confirm-ops">
              <button type="button" class="btn btn-primary" disabled={busy()} onClick={() => void props.engine.doInstall()}>
                {tt('install.confirmDo', '确认执行安装')}
              </button>
              <button type="button" class="btn" onClick={() => props.engine.cancelConfirm()}>
                {tt('common.cancel', '取消')}
              </button>
            </div>
          </div>
        </Show>

        <Show when={state().installResult}>
          {(result) => {
            const ok = () => props.engine.installOk(result())
            return (
              <>
                <h4>{ok() ? tt('install.done', '安装完成（已回读验证）') : tt('install.notDone', '安装未完成')}</h4>
                <div class="ctr-exec-meta">
                  <span class={['chip', ok() ? 'chip-ok' : 'chip-fail']}>
                    {ok() ? tt('install.verified', '已验证') : tt('install.unverified', '未通过验证')}
                  </span>
                  <span class={['chip', Number(result().exit_code) === 0 ? 'chip-ok' : 'chip-fail']}>
                    {tt('install.exitCode', '退出码 {n}', { n: valueOr(result().exit_code) })}
                  </span>
                </div>
                <p class="muted">
                  {tt('install.before', '安装前版本')}：{valueOr(result().version_before)}
                </p>
                <p class="muted">
                  {tt('install.after', '安装后版本')}：{valueOr(result().version_after)}
                </p>
                <p class="muted">
                  {tt('install.executed', '是否已执行')}：{boolOr(result().executed)}
                </p>
                <p class="muted">
                  {tt('install.verifiedField', '回读验证')}：{boolOr(result().verified)}
                </p>
                <Show when={result().hint}>
                  <p class="ctr-exec-hint">
                    {ok()
                      ? result().hint
                      : tt('install.howTo', '怎么办：{hint}', { hint: result().hint ?? '' })}
                  </p>
                </Show>
                <div class="ctr-row">
                  <button type="button" class="btn" onClick={() => void props.engine.refresh()}>
                    {tt('install.refreshEngine', '刷新引擎状态')}
                  </button>
                  <button type="button" class="btn" onClick={() => props.engine.closeInstall()}>
                    {tt('install.close', '关闭安装面板')}
                  </button>
                </div>
              </>
            )
          }}
        </Show>
      </div>
    </Show>
  )
}
