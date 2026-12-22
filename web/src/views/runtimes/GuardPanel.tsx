// 进程守护面板：守护列表 + 添加表单 + 启停 / 重启 / 日志 / 删除。
// 契约：guard.list {} → { apps[], count, root }；guard.add { name, dir, script, args[], version }；
//       guard.start / stop { names? }（空 = 全部）；guard.restart / remove { name }；
//       guard.logs { name, lines }。
// 不自动重启：进程退出后显示「已退出」并保留日志入口，由用户点「重启」。
import { For, Show, createSignal } from 'solid-js'
import { ConfirmDialog, EmptyState, Field, Loading } from '../../components'
import { tt } from './copy'
import type { RuntimeTab } from './data'
import GuardRow from './GuardRow'
import { InlineError, Note, Panel } from './shared'
import type { GuardController } from './useGuard'
import type { GuardForm } from './useGuard'
import type { RuntimeVersion } from './types'

/** 添加应用的字段配置：标签、帮助、占位。 */
const FORM_FIELDS: { key: keyof GuardForm; label: [string, string]; help: [string, string]; placeholder: string }[] = [
  {
    key: 'name',
    label: ['guard.field.name', '应用名'],
    help: ['guard.field.nameHint', '小写字母/数字/连字符，例如 my-api'],
    placeholder: 'my-api',
  },
  {
    key: 'dir',
    label: ['guard.field.dir', '目录'],
    help: ['guard.field.dirHint', '项目根目录，须在 /var/www、/opt、/home 或 Kore 状态目录内'],
    placeholder: '/var/www/my-api',
  },
  {
    key: 'script',
    label: ['guard.field.script', '入口脚本'],
    help: ['guard.field.scriptHint', '相对目录的入口文件'],
    placeholder: 'app.js',
  },
  {
    key: 'args',
    label: ['guard.field.args', '附加参数（可选）'],
    help: ['guard.field.argsHint', '空格分隔，例如 --port 3000'],
    placeholder: '--port 3000',
  },
]

/** 进程守护面板。 */
export default function GuardPanel(props: {
  tab: RuntimeTab
  c: GuardController
  versions: RuntimeVersion[]
}) {
  const [removeName, setRemoveName] = createSignal('')
  let nameEl: HTMLInputElement | undefined
  const apps = () => props.c.state.apps ?? []
  const versionListId = () => `rt-guard-versions-${props.tab.id}`
  const removeBusy = () => props.c.state.busy === `remove:${removeName()}`

  function confirmRemove(): void {
    const name = removeName()
    if (!name) return
    void props.c.action('remove', name).then(() => setRemoveName(''))
  }

  return (
    <Panel
      title={tt('guard.panel', '进程守护')}
      meta={
        <span>
          {tt('guard.meta', '启动 / 停止 / 重启单个进程，看日志尾部；不做集群与编排')}
        </span>
      }
    >
      <div class="rt-toolbar rt-guard-toolbar">
        <button
          type="button"
          class="btn rt-row-btn"
          disabled={props.c.state.loading}
          onClick={() => void props.c.load(true)}
        >
          {props.c.state.loading
            ? tt('status.loadingShort', '读取中…')
            : tt('guard.btn.refresh', '刷新状态')}
        </button>
        <button type="button" class="btn btn-primary rt-row-btn" onClick={() => props.c.toggleForm()}>
          {props.c.state.showForm
            ? tt('guard.btn.cancelAdd', '取消添加')
            : tt('guard.btn.add', '添加应用')}
        </button>
        <button
          type="button"
          class="btn rt-row-btn"
          disabled={!apps().length || !!props.c.state.busy}
          onClick={() => void props.c.action('start', '')}
        >
          {tt('guard.btn.startAll', '全部启动')}
        </button>
        <button
          type="button"
          class="btn rt-row-btn"
          disabled={!apps().length || !!props.c.state.busy}
          onClick={() => void props.c.action('stop', '')}
        >
          {tt('guard.btn.stopAll', '全部停止')}
        </button>
        <Show when={props.c.state.root}>
          <span class="rt-field-hint">{`${tt('guard.rootPrefix', '日志目录：')}${props.c.state.root}`}</span>
        </Show>
      </div>

      <Show when={props.c.state.showForm}>
        <div class="rt-form-grid rt-guard-form">
          <For each={FORM_FIELDS}>
            {(field) => (
              <Field
                label={tt(field.label[0], field.label[1])}
                help={
                  field.key === 'script'
                    ? `${tt(field.help[0], field.help[1])}，${tt('guard.field.scriptExample', '例如 ')}${props.tab.edge}`
                    : tt(field.help[0], field.help[1])
                }
                class="rt-form-field"
              >
                {(control) => (
                  <input
                    {...control}
                    ref={(el) => {
                      if (field.key === 'name') nameEl = el
                    }}
                    class="field-input rt-input"
                    type="text"
                    autocomplete="off"
                    placeholder={field.key === 'script' ? props.tab.edge : field.placeholder}
                    value={props.c.state.form[field.key]}
                    onInput={(event) => props.c.setForm(field.key, event.currentTarget.value)}
                  />
                )}
              </Field>
            )}
          </For>
          <Field
            label={tt('guard.field.version', '运行版本')}
            help={tt('guard.field.versionHint', '只能填「版本列表」里已有的版本；留空用默认版本')}
            class="rt-form-field"
          >
            {(control) => (
              <>
                <input
                  {...control}
                  class="field-input rt-input"
                  type="text"
                  placeholder={tt('guard.field.versionPlaceholder', '留空 = 默认版本')}
                  value={props.c.state.form.version}
                  list={versionListId()}
                  onInput={(event) => props.c.setForm('version', event.currentTarget.value)}
                />
                <datalist id={versionListId()}>
                  <For each={props.versions}>{(version) => <option value={version.version} />}</For>
                </datalist>
              </>
            )}
          </Field>
        </div>
        <div class="rt-actions-row">
          <button
            type="button"
            class="btn btn-primary rt-row-btn"
            disabled={props.c.state.busy === 'add'}
            onClick={() => void props.c.add()}
          >
            {props.c.state.busy === 'add'
              ? tt('guard.btn.adding', '添加中…')
              : tt('guard.btn.save', '保存应用')}
          </button>
          <span class="rt-field-hint">
            {tt(
              'guard.add.note',
              '守护只在本机跑单进程；崩溃不会自动重启，会显示「已退出」并保留日志',
            )}
          </span>
        </div>
      </Show>

      <InlineError
        error={props.c.state.actionError}
        title={tt('guard.err.title', '守护操作失败')}
        hint={tt(
          'guard.hint.generic',
          '检查应用名 / 目录 / 入口脚本后重试；反复失败请展开错误详情或查看日志。',
        )}
      />
      <Show when={props.c.state.message}>
        <Note tone="ok">{props.c.state.message}</Note>
      </Show>
      <InlineError
        error={props.c.state.error}
        title={tt('guard.err.listTitle', '守护列表读取失败')}
        onRetry={() => void props.c.load(true)}
      />

      <Show when={!props.c.state.error}>
        <Show
          when={props.c.state.apps}
          fallback={<Loading inline label={tt('guard.loading', '正在读取守护列表')} />}
        >
          <Show
            when={apps().length > 0}
            fallback={
              <EmptyState
                compact
                title={tt('guard.empty.title', '还没有被守护的应用')}
                description={tt(
                  'guard.empty.desc',
                  '添加名称 / 目录 / 入口脚本后启动，适合常驻的 Node / Python / PHP 服务。',
                )}
                actionText={tt('guard.btn.add', '添加应用')}
                onAction={() => {
                  if (!props.c.state.showForm) props.c.toggleForm()
                  else {
                    nameEl?.focus()
                    nameEl?.scrollIntoView({ block: 'center' })
                  }
                }}
              />
            }
          >
            <div class="rt-scroll">
              <table class="rt-table">
                <thead>
                  <tr>
                    <th scope="col">{tt('guard.col.name', '应用')}</th>
                    <th scope="col">{tt('guard.col.dir', '目录 / 入口')}</th>
                    <th scope="col">{tt('guard.col.state', '状态')}</th>
                    <th scope="col">{tt('guard.col.version', '版本')}</th>
                    <th scope="col">{tt('col.actions', '操作')}</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={apps()}>
                    {(app) => (
                      <GuardRow c={props.c} app={app} onRemove={(name) => setRemoveName(name)} />
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Show>
      </Show>

      <ConfirmDialog
        open={!!removeName()}
        title={tt('guard.confirm.title', '删除守护应用？')}
        message={
          removeName()
            ? `${tt('guard.confirm.message', '将删除守护配置：')}${removeName()}`
            : undefined
        }
        detail={tt(
          'guard.confirm.detail',
          '运行中的进程不能删除；先停止。日志文件保留在插件状态目录，不会被一并删除。',
        )}
        confirmText={tt('guard.btn.remove', '删除')}
        tone="danger"
        busy={removeBusy()}
        onCancel={() => setRemoveName('')}
        onConfirm={confirmRemove}
      />
    </Panel>
  )
}
