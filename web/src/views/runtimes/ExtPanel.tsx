// 扩展管理面板（Node / PHP / Python 共用）：ext.list + ext.install + ext.remove。
// 契约：ext.list {} → { prefix, packages[{name,version}], count, hint? }
//       ext.install / ext.remove { packages: string[] } → 结果含 packages/removed、output、truncated。
// 隔离前缀固定为 <state>/global，由后端给出，前端只展示。
import { For, Show, createSignal } from 'solid-js'
import { ConfirmDialog, EmptyState, Field, Loading } from '../../components'
import { tt } from './copy'
import { InlineError, Note, Panel } from './shared'
import type { ExtController } from './useExt'

/** 扩展管理面板。 */
export default function ExtPanel(props: { c: ExtController }) {
  const [confirmName, setConfirmName] = createSignal('')
  let inputEl: HTMLInputElement | undefined
  const copy = () => props.c.copy()
  const removing = () => props.c.state.busy.startsWith('remove:')

  function focusInput(): void {
    inputEl?.focus()
    inputEl?.scrollIntoView({ block: 'center' })
  }

  return (
    <Panel
      title={tt('ext.panel.title', '扩展管理')}
      meta={<span>{copy().meta}</span>}
      actions={
        <button
          type="button"
          class="btn rt-row-btn"
          disabled={props.c.state.listLoading}
          onClick={() => void props.c.load(true)}
        >
          {props.c.state.listLoading ? tt('status.loadingShort', '读取中…') : tt('ext.btn.refresh', '刷新列表')}
        </button>
      }
    >
      <div class="rt-form-grid">
        <Field label={copy().fieldLabel} help={copy().fieldHint} class="rt-form-field">
          {(control) => (
            <input
              {...control}
              ref={(el) => {
                inputEl = el
              }}
              class="field-input rt-input"
              type="text"
              autocomplete="off"
              placeholder={copy().pkgExample}
              value={props.c.state.input}
              onInput={(event) => props.c.setInput(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void props.c.install()
              }}
            />
          )}
        </Field>
      </div>
      <div class="rt-actions-row">
        <button
          type="button"
          class="btn btn-primary rt-row-btn"
          disabled={!!props.c.state.busy}
          onClick={() => void props.c.install()}
        >
          {props.c.state.busy === 'install'
            ? tt('ext.btn.installing', '安装中…（最多 120 秒）')
            : tt('ext.btn.install', '安装扩展')}
        </button>
        <span class="rt-field-hint">{copy().installNote}</span>
      </div>

      <InlineError
        error={props.c.state.error}
        title={tt('ext.err.title', '扩展操作失败')}
        hint={tt(
          'ext.hint.generic',
          '检查包名（只允许字母数字和 . _ -，可带 ==版本）与网络后重试；反复失败请展开错误详情。',
        )}
      />
      <Show when={props.c.state.message}>
        <Note tone="ok">{props.c.state.message}</Note>
      </Show>

      <InlineError
        error={props.c.state.listError}
        title={tt('ext.err.listTitle', '扩展列表读取失败')}
        onRetry={() => void props.c.load(true)}
      />

      <Show when={!props.c.state.listError}>
        <Show
          when={props.c.state.packages}
          fallback={<Loading inline label={tt('ext.status.loading', '正在读取扩展列表')} />}
        >
          {(packages) => (
            <Show
              when={packages().length > 0}
              fallback={
                <EmptyState
                  compact
                  title={tt('ext.empty.title', '还没有隔离扩展')}
                  description={tt(
                    'ext.empty.desc',
                    '填好上方包名后点「安装扩展」，包只写进插件状态目录，不影响系统全局环境。',
                  )}
                  actionText={tt('ext.empty.action', '去填写包名')}
                  onAction={focusInput}
                />
              }
            >
              <div class="rt-scroll">
                <table class="rt-table">
                  <thead>
                    <tr>
                      <th scope="col">{tt('ext.col.name', '扩展')}</th>
                      <th scope="col">{tt('ext.col.version', '版本')}</th>
                      <th scope="col">{tt('col.actions', '操作')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={packages()}>
                      {(pkg) => (
                        <tr>
                          <td data-label={tt('ext.col.name', '扩展')}>{pkg.name || '—'}</td>
                          <td data-label={tt('ext.col.version', '版本')}>{pkg.version || '—'}</td>
                          <td data-label={tt('col.actions', '操作')}>
                            <button
                              type="button"
                              class="btn rt-row-btn"
                              disabled={!!props.c.state.busy}
                              onClick={() => setConfirmName(pkg.name)}
                            >
                              {props.c.state.busy === `remove:${pkg.name}`
                                ? tt('ext.btn.removing', '移除中…')
                                : tt('ext.btn.remove', '移除')}
                            </button>
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
              <Note>
                {`${tt('ext.count', '共 ')}${packages().length}${tt('ext.countSuffix', ' 个隔离扩展')}${
                  props.c.state.prefix
                    ? ` · ${tt('ext.prefix', '安装前缀：')}${props.c.state.prefix}`
                    : ''
                }`}
              </Note>
            </Show>
          )}
        </Show>
      </Show>

      <ConfirmDialog
        open={!!confirmName()}
        title={tt('ext.confirm.title', '移除扩展？')}
        message={
          confirmName()
            ? `${tt('ext.confirm.message', '将从隔离目录移除：')}${confirmName()}`
            : undefined
        }
        detail={tt('ext.confirm.detail', '只删除插件状态目录里的这一份，系统全局环境不受影响。')}
        confirmText={tt('ext.btn.remove', '移除')}
        tone="danger"
        busy={removing()}
        onCancel={() => setConfirmName('')}
        onConfirm={() => {
          const name = confirmName()
          setConfirmName('')
          if (name) void props.c.remove(name)
        }}
      />
    </Panel>
  )
}
