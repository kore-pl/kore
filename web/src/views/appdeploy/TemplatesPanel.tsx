// 从模板部署：选模板卡片 → 填名字 / 端口 / 环境变量 → app-deploy.deploy。
// 预设优先：默认选中第一个模板、自动填好合法应用名与推荐端口。
import { For, Show } from 'solid-js'
import { Field } from '../../components'
import { tt } from './api'
import NoticeBox from './NoticeBox'
import type { TemplatesSection } from './useTemplates'
import { portHint, templateRequirements } from './useTemplates'

export default function TemplatesPanel(props: { templates: TemplatesSection }) {
  const state = () => props.templates.state
  const selected = () => props.templates.selected()
  return (
    <section class="adp-deploy-panel" aria-label={tt('tpl.title', '从模板部署')}>
      <div class="adp-section-head">
        <div>
          <h3 class="adp-section-title">{tt('tpl.title', '从模板部署')}</h3>
          <p class="adp-section-sub">
            {tt('tpl.sub', '选内置模板，填个名字就能一键起 WordPress / nginx 等')}
          </p>
        </div>
        <button
          type="button"
          class="btn btn-ghost adp-mini-btn"
          disabled={state().loading}
          onClick={() => void props.templates.reload()}
        >
          {state().loading ? tt('common.loading', '读取中…') : tt('tpl.refresh', '刷新模板')}
        </button>
      </div>

      <Show when={state().error}>
        <NoticeBox tone="fail">
          {state().error}{' '}
          <button type="button" class="adp-inline-link" onClick={() => void props.templates.reload()}>
            {tt('common.retry', '重试')}
          </button>
        </NoticeBox>
      </Show>
      <Show when={!state().error && state().loading && !state().templates.length}>
        <p class="adp-hint">{tt('tpl.loading', '正在读取内置模板目录…')}</p>
      </Show>
      <Show when={!state().error && state().loaded && !state().templates.length}>
        <p class="adp-hint">
          {tt('tpl.empty', '暂时没有可用的内置模板。怎么办：点刷新重试；也可用「上传制品」部署自己的包。')}
        </p>
      </Show>

      <Show when={state().templates.length}>
        <div class="adp-tpl-cards" role="group" aria-label={tt('tpl.cardsAria', '可用模板')}>
          <For each={state().templates}>
            {(tpl) => {
              const active = () => state().selectedId === tpl.id
              // aria-pressed 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。
              return (
                <button
                  type="button"
                  class={['adp-tpl-card', { active: active() }]}
                  aria-pressed={active() ? 'true' : 'false'}
                  onClick={() => props.templates.select(tpl.id)}
                >
                  <span class="adp-tpl-name">{tpl.name || tpl.id}</span>
                  <span class="adp-tpl-desc">{tpl.description || ''}</span>
                  <span class="adp-tpl-req">{templateRequirements(tpl)}</span>
                </button>
              )
            }}
          </For>
        </div>
      </Show>

      <Show when={selected()}>
        {(tpl) => (
          <div class="adp-tpl-form">
            <Field
              label={tt('tpl.name', '应用名（已自动填好，可改；自动加 kore-app- 前缀，重名会加 -2）')}
              help={tt('tpl.nameHelp', '只能用小写字母 / 数字 / 连字符；这个名字同时是容器名，删除时按它定位。')}
            >
              {(control) => (
                <input
                  id={control.id}
                  class="field-input"
                  placeholder="kore-app-wordpress"
                  autocomplete="off"
                  value={state().name}
                  aria-describedby={control['aria-describedby']}
                  onInput={(event) => props.templates.setName(event.currentTarget.value)}
                />
              )}
            </Field>

            <For each={tpl().ports}>
              {(port) => (
                <Field
                  label={`${port.label || tt('tpl.port', '端口')}（${tt('tpl.hostPort', '宿主机端口，留空自动')}）`}
                  help={portHint(port)}
                >
                  {(control) => (
                    <input
                      id={control.id}
                      class="field-input"
                      type="number"
                      min="1024"
                      max="65535"
                      inputmode="numeric"
                      placeholder={String(port.suggested_host_port || port.default_host_port || '')}
                      value={state().hostPorts[String(port.container_port)] ?? ''}
                      aria-describedby={control['aria-describedby']}
                      onInput={(event) =>
                        props.templates.setHostPort(port.container_port, event.currentTarget.value)
                      }
                    />
                  )}
                </Field>
              )}
            </For>

            <For each={tpl().env}>
              {(field) => (
                <Field
                  label={`${field.label || field.key}${field.required ? `（${tt('common.required', '必填')}）` : ''}${
                    field.secret ? ` · ${tt('tpl.secretAuto', '留空自动生成')}` : ''
                  }`}
                  help={field.help || ''}
                >
                  {(control) => (
                    <input
                      id={control.id}
                      class="field-input"
                      type={field.secret ? 'password' : 'text'}
                      autocomplete="off"
                      placeholder={
                        field.default ||
                        (field.required ? tt('tpl.pleaseFill', '请填写') : tt('tpl.autoOrDefault', '自动生成/用默认值'))
                      }
                      value={state().envValues[field.key] ?? ''}
                      aria-describedby={control['aria-describedby']}
                      onInput={(event) => props.templates.setEnv(field.key, event.currentTarget.value)}
                    />
                  )}
                </Field>
              )}
            </For>

            <div class="adp-actions">
              <button
                type="button"
                class="btn btn-primary"
                disabled={state().busy}
                onClick={() => void props.templates.deploy()}
              >
                {state().busy ? tt('tpl.deploying', '正在部署…') : tt('tpl.deploy', '从模板一键部署')}
              </button>
            </div>
            <p class="adp-hint">
              {tt('tpl.note', '部署会启动真实容器；镜像由内置模板固定，不接受自定义镜像。')}
            </p>
            <Show when={state().message}>
              <NoticeBox tone="fail">{state().message}</NoticeBox>
            </Show>
            <Show when={state().result}>
              {(result) => (
                <div class="adp-result">
                  <span class={['chip', result().deployed ? 'chip-ok' : 'chip-warn']}>
                    {result().deployed ? tt('tpl.deployed', '已部署') : tt('tpl.unconfirmed', '部署未确认')}
                  </span>
                  <span class="mono">
                    {result().name} · {result().template}
                  </span>
                  <Show when={result().access_url}>
                    <p class="adp-path">
                      {tt('tpl.access', '访问地址：')}
                      <a
                        class="adp-link"
                        href={result().access_url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {result().access_url}
                      </a>
                    </p>
                  </Show>
                  <p class="adp-hint">
                    {tt(
                      'tpl.next',
                      '下一步：在左侧应用列表里看日志、停止或删除；要改代码就改挂载目录里的文件。',
                    )}
                  </p>
                  <Show when={result().id}>
                    <p class="adp-path mono">{tt('tpl.id', '部署 id：{id}', { id: result().id })}</p>
                  </Show>
                </div>
              )}
            </Show>
          </div>
        )}
      </Show>
    </section>
  )
}
