// 商店的弹窗集合：离线安装（路径输入）/ 升级 / 重装 / 卸载 / 批量升级 / 预设安装确认。
// 危险操作（卸载）走 ConfirmDialog 的危险色，并且必须二次确认。
import { For, Show, createMemo, createSignal } from 'solid-js'
import { ConfirmDialog, Field, Modal } from '../../components'
import { T, isMajorJump, upgradeRiskLines } from './data'
import type { StoreCardEntry, StoreController } from './types'

/** 离线安装：只有用户点「离线安装」或后端明确要求本地包路径时才出现。 */
function OfflineInstallDialog(props: {
  plugin: StoreCardEntry
  onCancel: () => void
  onConfirm: (path: string) => void
}) {
  const [path, setPath] = createSignal('')
  const [error, setError] = createSignal('')
  let input!: HTMLInputElement

  function submit(): void {
    const value = path().trim()
    if (!value) {
      setError('请填写服务器上的插件包路径，例如 /opt/kore/echo-0.1.0.tar.gz')
      input?.focus()
      return
    }
    props.onConfirm(value)
  }

  return (
    <Modal
      open
      title={`离线安装 ${props.plugin.name || props.plugin.id}`}
      onClose={props.onCancel}
      footer={
        <>
          <button type="button" class="btn" onClick={props.onCancel}>
            取消
          </button>
          <button type="button" class="btn btn-primary" onClick={submit}>
            确认安装
          </button>
        </>
      }
    >
      <p class="kore-modal-text">离线安装使用服务器上已有的插件包（tar.gz），不访问网络。</p>
      <Field
        label="插件包路径"
        help="填服务器上的绝对路径，例如 /opt/kore/echo-0.1.0.tar.gz"
        error={error()}
      >
        {(control) => (
          <input
            {...control}
            ref={(el) => (input = el)}
            class="field-input mono"
            type="text"
            autocomplete="off"
            placeholder="/path/to/plugin-0.1.0.tar.gz"
            value={path()}
            onInput={(event) => {
              setPath(event.currentTarget.value)
              if (error()) setError('')
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                submit()
              }
            }}
          />
        )}
      </Field>
    </Modal>
  )
}

export default function StoreDialogs(props: { c: StoreController }) {
  const offline = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'offline' ? dialog.plugin : null
  })
  const upgrade = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'upgrade' ? dialog : null
  })
  const reinstall = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'reinstall' ? dialog.plugin : null
  })
  const uninstall = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'uninstall' ? dialog.plugin : null
  })
  const batch = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'batch' ? dialog : null
  })
  const preset = createMemo(() => {
    const dialog = props.c.dialog()
    return dialog?.kind === 'preset' ? dialog.preset : null
  })

  return (
    <>
      <Show when={offline()}>
        {(plugin) => (
          <OfflineInstallDialog
            plugin={plugin()}
            onCancel={() => props.c.setDialog(null)}
            onConfirm={(path) => {
              const target = plugin()
              props.c.setDialog(null)
              void props.c.installOffline(target, path)
            }}
          />
        )}
      </Show>

      <Show when={upgrade()}>
        {(item) => (
          <ConfirmDialog
            open
            title={`升级 ${item().plugin.name || item().plugin.id} 到 v${item().plugin.version}`}
            confirmText="确认升级"
            message={
              <div class="store-confirm">
                <p class="kore-modal-text">
                  当前 v{item().installed.version} → 新 v{item().plugin.version}。
                </p>
                <For each={upgradeRiskLines(item().installed, item().plugin.version)}>
                  {(line, index) => (
                    <p class={['store-risk', { 'is-major': index() > 0 }]}>{line}</p>
                  )}
                </For>
              </div>
            }
            onCancel={() => props.c.setDialog(null)}
            onConfirm={() => {
              const value = item()
              props.c.setDialog(null)
              void props.c.upgrade(value.plugin)
            }}
          />
        )}
      </Show>

      <Show when={reinstall()}>
        {(plugin) => (
          <ConfirmDialog
            open
            title={`重装 ${plugin().name || plugin().id}`}
            confirmText="确认重装"
            message={
              <div class="store-confirm">
                <p class="kore-modal-text">重装会覆盖当前安装目录，配置保留。</p>
                <p class="store-risk">安装包仍会按索引摘要与签名校验；重装期间插件会重启。</p>
              </div>
            }
            onCancel={() => props.c.setDialog(null)}
            onConfirm={() => {
              const target = plugin()
              props.c.setDialog(null)
              void props.c.reinstall(target)
            }}
          />
        )}
      </Show>

      <Show when={uninstall()}>
        {(plugin) => (
          <ConfirmDialog
            open
            tone="danger"
            title={T('store.uninstall.confirmTitle', '确认卸载 {name}', {
              name: plugin().name || plugin().id,
            })}
            confirmText={T('store.uninstall.confirmOk', '确认卸载')}
            cancelText={T('store.uninstall.cancel', '取消')}
            message={
              <div class="store-confirm">
                <p class="kore-modal-text">
                  将停止该插件并删除其程序文件（data/plugins/{plugin().id}/ 下所有版本）。
                </p>
                <p class="store-risk">插件业务数据（安装目录外）不受影响。此操作不可撤销。</p>
              </div>
            }
            onCancel={() => props.c.setDialog(null)}
            onConfirm={() => {
              const target = plugin()
              props.c.setDialog(null)
              void props.c.uninstall(target)
            }}
          />
        )}
      </Show>

      <Show when={batch()}>
        {(value) => (
          <ConfirmDialog
            open
            title={`确认升级 ${value().items.length} 个插件`}
            confirmText="确认升级"
            message={
              <div class="store-confirm">
                <ul class="store-batch-result-list">
                  <For each={value().items}>
                    {(item) => (
                      <li>
                        {item.plugin.name || item.plugin.id} v{item.installed.version} → v
                        {item.plugin.version}
                      </li>
                    )}
                  </For>
                </ul>
                <p class="store-risk">
                  升级会重启这些插件，期间可能短暂不可用（通常几秒到几十秒）；配置与启用状态会保留。
                </p>
                <Show
                  when={value().items.some((item) =>
                    isMajorJump(item.installed.version, item.plugin.version),
                  )}
                >
                  <p class="store-risk is-major">
                    其中包含跨大版本升级（如 0.x → 1.x），功能与配置项可能有变化，建议逐个确认。
                  </p>
                </Show>
                <p class="store-batch-note">升级会逐个串行执行；单个失败不会中断其余插件。</p>
              </div>
            }
            onCancel={() => props.c.setDialog(null)}
            onConfirm={() => {
              const value2 = value()
              props.c.setDialog(null)
              void props.c.startBatch(value2.items, value2.mode)
            }}
          />
        )}
      </Show>

      <Show when={preset()}>
        {(value) => (
          <ConfirmDialog
            open
            title={`安装预设「${value().name || value().id}」`}
            confirmText="开始安装"
            message={
              <div class="store-confirm">
                <Show when={value().description}>
                  <p class="kore-modal-text">{value().description}</p>
                </Show>
                <ul class="store-batch-result-list">
                  <For each={value().plugins ?? []}>
                    {(item) => (
                      <li>
                        {item.id} v{item.version} ·{' '}
                        {item.desired === 'enabled' ? '安装后启用' : '保持停用'}
                      </li>
                    )}
                  </For>
                </ul>
                <p class="store-risk">
                  会逐个安装（串行）；已安装的插件按版本决定是否覆盖升级。安装需要一些时间，请不要关闭本页。
                </p>
              </div>
            }
            onCancel={() => props.c.setDialog(null)}
            onConfirm={() => {
              const value2 = value()
              props.c.setDialog(null)
              void props.c.startPreset(value2)
            }}
          />
        )}
      </Show>
    </>
  )
}
