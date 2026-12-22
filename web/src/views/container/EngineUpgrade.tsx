// 升级检查：container.engine.upgrade 只给升级计划与可复制命令，面板不执行升级。
import { Show } from 'solid-js';
import { boolOr, tt, valueOr } from './api'
import { copyText } from './clipboard'
import type { EngineSection } from './useEngine'

export default function EngineUpgrade(props: { engine: EngineSection }) {
  const state = () => props.engine.state
  return (
    <Show when={state().upgradeLoaded}>
      <div class="ctr-exec-result">
        <Show when={state().upgradeError}>
          <div class="ctr-pull-result is-fail" role="alert">
            {state().upgradeError}
          </div>
          <p class="ctr-exec-hint">
            {tt('upgrade.howTo', '怎么办：{hint}', { hint: state().upgradeHint })}
          </p>
          <button type="button" class="btn" onClick={() => void props.engine.loadUpgrade()}>
            {tt('upgrade.recheck', '重新检查')}
          </button>
        </Show>
        <Show when={!state().upgradeError}>
          <h4>{tt('upgrade.title', '升级检查')}</h4>
          <p class="muted">
            {tt('upgrade.manager', '包管理器')}：{valueOr(state().upgrade?.manager)}
          </p>
          <p class="muted">
            {tt('upgrade.package', '包名')}：{valueOr(state().upgrade?.package)}
          </p>
          <p class="muted">
            {tt('upgrade.installed', '已安装版本')}：{valueOr(state().upgrade?.installed)}
          </p>
          <p class="muted">
            {tt('upgrade.candidate', '可升级到')}：{valueOr(state().upgrade?.candidate)}
          </p>
          <p class="muted">
            {tt('upgrade.upgradable', '是否需要升级')}：{boolOr(state().upgrade?.upgradable)}
          </p>
          <p class="ctr-exec-hint">
            {tt('upgrade.note', '面板不执行升级：以下命令只是升级计划，请在终端自行确认后再操作。')}
          </p>
          <Show when={state().upgrade?.hint}>
            <p class="ctr-exec-hint">{state().upgrade?.hint}</p>
          </Show>
          <Show
            when={state().upgrade?.commands?.length}
            fallback={<p class="muted">{tt('upgrade.noCommands', '后端没有给出可执行的升级命令。')}</p>}
          >
            <div class="ctr-eng-cmds">
              {state().upgrade?.commands.map((cmd) => (
                <div class="ctr-eng-cmd-row">
                  <pre>{cmd}</pre>
                  <button type="button" class="btn" onClick={() => copyText(cmd)}>
                    {tt('common.copy', '复制')}
                  </button>
                </div>
              ))}
            </div>
          </Show>
        </Show>
      </div>
    </Show>
  )
}
