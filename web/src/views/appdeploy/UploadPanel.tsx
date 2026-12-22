// 上传制品部署：选 tar.gz / zip → app-deploy.upload（base64）→ app-deploy.deployFromArtifact 登记部署。
// 上传是真实传输，进度只到「进行中」不确定态（共享 fetch 客户端不暴露上传字节进度）。
import { Show } from 'solid-js'
import { Field } from '../../components'
import { fmtBytes, tt } from './api'
import NoticeBox from './NoticeBox'
import type { ArtifactsSection } from './useArtifacts'

export default function UploadPanel(props: { artifacts: ArtifactsSection }) {
  const state = () => props.artifacts.state
  return (
    <section class="adp-deploy-panel" aria-label={tt('upload.title', '上传部署')}>
      <div class="adp-section-head">
        <div>
          <h3 class="adp-section-title">{tt('upload.title', '上传部署')}</h3>
          <p class="adp-section-sub">
            {tt('upload.sub', '选 tar.gz / zip 制品，上传后自动登记部署')}
          </p>
        </div>
      </div>
      <div class="adp-form-grid">
        <Field
          label={tt('upload.file', '制品文件')}
          help={tt('upload.fileHelp', '支持 .tar.gz / .tgz / .tar / .zip；单次调用上限约 5 MiB。')}
        >
          {(control) => (
            <input
              id={control.id}
              class="field-input"
              type="file"
              accept=".gz,.tgz,.zip,.tar"
              aria-describedby={control['aria-describedby']}
              onChange={(event) =>
                props.artifacts.setUploadFile(event.currentTarget.files?.[0] ?? null)
              }
            />
          )}
        </Field>
        <Field label={tt('upload.name', '应用名（留空按文件名）')}>
          {(control) => (
            <input
              id={control.id}
              class="field-input"
              placeholder="my-app"
              autocomplete="off"
              value={state().uploadName}
              onInput={(event) => props.artifacts.setUploadName(event.currentTarget.value)}
            />
          )}
        </Field>
      </div>
      <Show when={props.artifacts.uploadFile()}>
        {(file) => (
          <p class="adp-hint">
            {tt('upload.picked', '已选择：{name}（{size}）', {
              name: file().name,
              size: fmtBytes(file().size),
            })}
          </p>
        )}
      </Show>
      <div class="adp-actions">
        <button
          type="button"
          class="btn btn-primary"
          disabled={state().uploadBusy}
          onClick={() => void props.artifacts.submitUpload()}
        >
          {state().uploadBusy ? tt('upload.busy', '上传并部署中…') : tt('upload.submit', '上传并部署')}
        </button>
        <Show when={state().uploadBusy}>
          <span class="adp-inline-progress" role="status" aria-busy="true">
            <span class="adp-inline-progress-fill" aria-hidden="true" />
            {tt('upload.wait', '正在传输并解压，请勿关闭页面')}
          </span>
        </Show>
      </div>
      <p class="adp-hint">
        {tt('upload.note', '上传是真实传输：包会解压到插件数据目录，成功后自动登记部署（不启容器、不写 nginx）。')}
      </p>
      <Show when={state().uploadError}>
        <NoticeBox tone="fail">{state().uploadError}</NoticeBox>
      </Show>
      <Show when={state().uploadResult}>
        {(r) => (
          <div class="adp-result">
            <span class="chip chip-ok">{tt('upload.extracted', '已上传并解压')}</span>
            <span class="mono">
              {r().name} · {fmtBytes(r().bytes)} · {tt('upload.files', '{n} 个文件', { n: r().files })}
            </span>
            <p class="adp-path">
              {tt('upload.path', '已解压到 {path}', { path: r().path || '—' })}
            </p>
            <p class="adp-path mono">sha256 {r().sha256 || '—'}</p>
            <p class="adp-path">{tt('upload.job', '任务 {id}', { id: r().job || '—' })}</p>
            <Show when={state().uploadDeploy}>
              {(d) => (
                <>
                  <span class={['chip', d().deployed ? 'chip-ok' : 'chip-warn']}>
                    {d().deployed ? tt('upload.deployOk', '部署已登记') : tt('upload.deployUnconfirmed', '部署登记未确认')}
                  </span>
                  <Show when={d().site_hint?.hint}>
                    <p class="adp-path">
                      {tt('upload.siteHint', '建站提示：{hint}', { hint: d().site_hint.hint })}
                    </p>
                  </Show>
                  <Show when={d().hints?.length}>
                    <ul class="adp-hint-list">
                      {(d().hints ?? []).map((hint) => (
                        <li>{hint}</li>
                      ))}
                    </ul>
                  </Show>
                </>
              )}
            </Show>
          </div>
        )}
      </Show>
    </section>
  )
}
