// 虚拟环境面板（仅 Python）：venv.list / venv.create / pip.install / pip.list。
// 契约：venv.list {} → { root, venvs[{name,path,version}], count }
//       venv.create { path, python_version, packages }
//       pip.install { venv_path, packages }；pip.list { venv_path }
// 路径限制在插件允许目录内（后端白名单 + 软链防护 + 120s 超时）。
import { For, Show } from 'solid-js'
import { EmptyState, Field, Loading } from '../../components'
import { t } from '../../i18n'
import { tt } from './copy'
import { InlineError, Note, Panel } from './shared'
import type { VenvController } from './useVenv'
import type { VenvInfo } from './types'

/** 某个 venv 行展开后的装包 / 查看包工具。 */
function PipTools(props: { c: VenvController; venvPath: string }) {
  return (
    <div class="rt-detail">
      <Show when={props.c.state.pkgFor === props.venvPath && props.c.state.pkgMode === 'install'}>
        <div class="rt-toolbar">
          <label class="rt-label" for={`rt-pip-${props.venvPath}`}>
            {tt('venv.field.installPkgs', '要装的包')}
          </label>
          <input
            id={`rt-pip-${props.venvPath}`}
            class="rt-input"
            type="text"
            autocomplete="off"
            placeholder="requests flask==3.0.0"
            value={props.c.state.pkgInput}
            onInput={(event) => props.c.setPkgInput(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void props.c.install(props.venvPath)
            }}
          />
          <button
            type="button"
            class="btn btn-primary rt-row-btn"
            disabled={props.c.state.pkgBusy}
            onClick={() => void props.c.install(props.venvPath)}
          >
            {props.c.state.pkgBusy
              ? tt('venv.btn.installing', '安装中…（最多 120 秒）')
              : tt('venv.btn.installGo', '开始安装')}
          </button>
          <button type="button" class="btn rt-row-btn" onClick={() => props.c.closeTools()}>
            {t('common.cancel')}
          </button>
        </div>
        <p class="rt-field-hint">
          {tt(
            'venv.install.note',
            '包名只字母数字和 . _ -、可带 ==版本；pip 从 PyPI 联网下载，失败时检查网络或镜像源。',
          )}
        </p>
      </Show>
      <Show when={props.c.state.pkgFor === props.venvPath && props.c.state.pkgError}>
        {(error) => <InlineError error={error()} title={tt('venv.err.title', '依赖操作失败')} />}
      </Show>
      <Show
        when={
          props.c.state.pkgFor === props.venvPath &&
          props.c.state.pkgMode === 'list' &&
          props.c.state.pkgBusy
        }
      >
        <Note>{tt('venv.status.readingPkgs', '正在读取包列表…')}</Note>
      </Show>
      <Show when={props.c.state.pkgFor === props.venvPath && props.c.state.pkgResult}>
        <Note tone="ok">{props.c.state.pkgResult}</Note>
      </Show>
    </div>
  )
}

/** 一行虚拟环境：名称 / 路径 / 版本 / 装包与查看包。 */
function VenvRow(props: { c: VenvController; venv: VenvInfo }) {
  const opened = () =>
    props.c.state.pkgFor === props.venv.path &&
    (props.c.state.pkgMode === 'install' ||
      props.c.state.pkgBusy ||
      !!props.c.state.pkgResult ||
      !!props.c.state.pkgError)
  return (
    <>
      <tr>
        <td data-label={tt('venv.col.name', '环境名')}>{props.venv.name || '—'}</td>
        <td data-label={tt('venv.col.path', '路径')} class="rt-path">
          {props.venv.path || '—'}
        </td>
        <td data-label={tt('venv.col.version', 'Python 版本')}>{props.venv.version || '—'}</td>
        <td data-label={tt('col.actions', '操作')}>
          <div class="rt-row-btns">
            <button
              type="button"
              class="btn rt-row-btn"
              onClick={() => props.c.openInstall(props.venv.path)}
            >
              {tt('venv.btn.install', '装包')}
            </button>
            <button
              type="button"
              class="btn rt-row-btn"
              disabled={props.c.state.pkgBusy}
              onClick={() => void props.c.listPackages(props.venv.path)}
            >
              {props.c.state.pkgFor === props.venv.path &&
              props.c.state.pkgMode === 'list' &&
              props.c.state.pkgBusy
                ? tt('venv.btn.reading', '读取中…')
                : tt('venv.btn.listPkgs', '查看包')}
            </button>
          </div>
        </td>
      </tr>
      <Show when={opened()}>
        <tr class="rt-detail-row">
          <td colspan={4}>
            <PipTools c={props.c} venvPath={props.venv.path} />
          </td>
        </tr>
      </Show>
    </>
  )
}

/** 虚拟环境面板。 */
export default function VenvPanel(props: { c: VenvController }) {
  let pathEl: HTMLInputElement | undefined
  return (
    <Panel
      title={tt('venv.panel.title', '虚拟环境')}
      meta={
        <span>
          {tt('venv.panel.meta', '建独立环境、装依赖；只写插件允许目录，不影响系统 Python')}
        </span>
      }
      actions={
        <button
          type="button"
          class="btn rt-row-btn"
          disabled={props.c.state.listLoading}
          onClick={() => void props.c.load(true)}
        >
          {props.c.state.listLoading
            ? tt('status.loadingShort', '读取中…')
            : tt('venv.btn.refresh', '刷新列表')}
        </button>
      }
    >
      <div class="rt-form-grid">
        <Field
          label={tt('venv.field.path', '环境路径')}
          help={tt(
            'venv.field.pathHint',
            '留空用默认的 <允许目录>/venvs/venv；必须是允许目录内的绝对路径',
          )}
          class="rt-form-field"
        >
          {(control) => (
            <input
              {...control}
              ref={(el) => {
                pathEl = el
              }}
              class="field-input rt-input"
              type="text"
              placeholder={
                props.c.state.root
                  ? `${props.c.state.root.replace(/\/+$/, '')}/venvs/venv`
                  : '/…/venvs/myenv'
              }
              value={props.c.state.path}
              onInput={(event) => props.c.setPath(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field
          label={tt('venv.field.version', 'Python 版本')}
          help={tt('venv.field.versionHint', '可留空用系统 python3；或填 3.11 / 3.11.2')}
          class="rt-form-field"
        >
          {(control) => (
            <input
              {...control}
              class="field-input rt-input"
              type="text"
              placeholder="3.11"
              value={props.c.state.version}
              onInput={(event) => props.c.setVersion(event.currentTarget.value)}
            />
          )}
        </Field>
        <Field
          label={tt('venv.field.pkgs', '初始依赖（可选）')}
          help={tt('venv.field.pkgsHint', '空格分隔，例如 requests flask==3.0.0')}
          class="rt-form-field"
        >
          {(control) => (
            <input
              {...control}
              class="field-input rt-input"
              type="text"
              autocomplete="off"
              placeholder="requests flask==3.0.0"
              value={props.c.state.packages}
              onInput={(event) => props.c.setPackages(event.currentTarget.value)}
            />
          )}
        </Field>
      </div>
      <div class="rt-actions-row">
        <button
          type="button"
          class="btn btn-primary rt-row-btn"
          disabled={props.c.state.busy}
          onClick={() => void props.c.create()}
        >
          {props.c.state.busy ? tt('venv.btn.creating', '创建中…') : tt('venv.btn.create', '建虚拟环境')}
        </button>
        <span class="rt-field-hint">
          {tt('venv.create.note', '已存在同路径环境不会覆盖；装包可在下方每行操作')}
        </span>
      </div>

      <InlineError
        error={props.c.state.error}
        title={tt('venv.err.createTitle', '创建虚拟环境失败')}
        hint={tt(
          'venv.hint.generic',
          '检查路径是否在允许目录内、包名是否合法；命令超过 120 秒会中止，可少装几个包分批执行。',
        )}
      />
      <Show when={props.c.state.message}>
        <Note tone="ok">{props.c.state.message}</Note>
      </Show>

      <InlineError
        error={props.c.state.listError}
        title={tt('venv.err.listTitle', '虚拟环境列表读取失败')}
        onRetry={() => void props.c.load(true)}
      />
      <Show when={!props.c.state.listError}>
        <Show
          when={props.c.state.venvs}
          fallback={<Loading inline label={tt('venv.status.loading', '正在读取虚拟环境列表')} />}
        >
          {(venvs) => (
            <Show
              when={venvs().length > 0}
              fallback={
                <EmptyState
                  compact
                  title={tt('venv.empty.title', '还没有虚拟环境')}
                  description={tt(
                    'venv.empty.desc',
                    '填好上方路径（留空用默认）后点「建虚拟环境」，即可拥有独立依赖空间。',
                  )}
                  actionText={tt('venv.empty.action', '去填写路径')}
                  onAction={() => {
                    pathEl?.focus()
                    pathEl?.scrollIntoView({ block: 'center' })
                  }}
                />
              }
            >
              <div class="rt-scroll">
                <table class="rt-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('venv.col.name', '环境名')}</th>
                      <th scope="col">{tt('venv.col.path', '路径')}</th>
                      <th scope="col">{tt('venv.col.version', 'Python 版本')}</th>
                      <th scope="col">{tt('col.actions', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={venvs()}>{(venv) => <VenvRow c={props.c} venv={venv} />}</For>
                  </tbody>
                </table>
              </div>
              <Note>
                {`${tt('venv.count', '共 ')}${venvs().length}${tt('venv.countSuffix', ' 个虚拟环境')}`}
              </Note>
            </Show>
          )}
        </Show>
      </Show>
    </Panel>
  )
}
