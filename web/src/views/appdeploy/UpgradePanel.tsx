// 升级：同名新版本制品 → app-deploy.upgrade（后端先快照，异常自动回滚）。
import { For, Show } from 'solid-js'
import { Field } from '../../components'
import { fmtBytes, tt } from './api'
import NoticeBox from './NoticeBox'
import type { ArtifactsSection } from './useArtifacts'

export default function UpgradePanel(props: { artifacts: ArtifactsSection; names: string[] }) {
  const state = () => props.artifacts.state
  const current = () =>
    props.names.includes(state().upgradeName) ? state().upgradeName : (props.names[0] ?? '')
  return (
    <section class="adp-deploy-panel" aria-label={tt('upgrade.title', '升级')}>
      <div class="adp-section-head">
        <div>
          <h3 class="adp-section-title">{tt('upgrade.title', '升级')}</h3>
          <p class="adp-section-sub">
            {tt('upgrade.sub', '同名新版本：先自动快照，异常可回滚')}
          </p>
        </div>
      </div>
      <div class="adp-form-grid">
        <Field label={tt('upgrade.select', '选择应用')}>
          {(control) => (
            <select
              id={control.id}
              class="field-input"
              aria-label={tt('upgrade.selectAria', '选择要升级的应用')}
              disabled={!props.names.length}
              value={current()}
              onChange={(event) => props.artifacts.setUpgradeName(event.currentTarget.value)}
            >
              <Show when={!props.names.length}>
                <option value="">{tt('logs.noApps', '（暂无应用）')}</option>
              </Show>
              <For each={props.names}>{(name) => <option value={name}>{name}</option>}</For>
            </select>
          )}
        </Field>
        <Field label={tt('upgrade.file', '新版制品')} help={tt('upgrade.fileHelp', '支持 .tar.gz / .tgz / .tar / .zip。')}>
          {(control) => (
            <input
              id={control.id}
              class="field-input"
              type="file"
              accept=".gz,.tgz,.zip,.tar"
              aria-describedby={control['aria-describedby']}
              onChange={(event) => props.artifacts.setUpgradeFile(event.currentTarget.files?.[0] ?? null)}
            />
          )}
        </Field>
      </div>
      <div class="adp-actions">
        <button
          type="button"
          class="btn btn-primary"
          disabled={state().upgradeBusy || !props.names.length}
          onClick={() => void props.artifacts.submitUpgrade(current())}
        >
          {state().upgradeBusy ? tt('upgrade.busy', '升级中…') : tt('upgrade.submit', '上传新版本并升级')}
        </button>
      </div>
      <Show when={state().upgradeError}>
        <NoticeBox tone="fail">{state().upgradeError}</NoticeBox>
      </Show>
      <Show when={state().upgradeResult}>
        {(r) => (
          <div class="adp-result">
            <span class={['chip', r().upgraded ? 'chip-ok' : 'chip-warn']}>
              {r().upgraded ? tt('upgrade.done', '升级完成') : tt('upgrade.unconfirmed', '升级未确认')}
            </span>
            <span>
              {fmtBytes(r().bytes)} · {tt('upload.files', '{n} 个文件', { n: r().files })}
            </span>
            <Show when={r().snapshot}>
              <span class="chip chip-ok">{tt('upgrade.snapshot', '已自动快照，可回滚')}</span>
              <p class="adp-path mono">{tt('upgrade.snapshotPath', '快照位置：{path}', { path: r().snapshot })}</p>
            </Show>
            <Show when={r().rolled_back}>
              <span class="chip chip-warn">{tt('upgrade.rolledBack', '异常已自动回滚')}</span>
            </Show>
            <Show when={r().job?.id}>
              <p class="adp-path">
                {tt('upload.job', '任务 {id}', { id: r().job.id })}
                {r().job.status ? ` · ${r().job.status}` : ''}
              </p>
            </Show>
          </div>
        )}
      </Show>
    </section>
  )
}
