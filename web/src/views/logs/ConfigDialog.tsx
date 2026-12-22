// 日志设置弹窗：logs.config.get 读 schema / 当前来源，logs.config.set 保存（每行「名称=路径」或「名称=journal」）。
import { Show } from 'solid-js'
import { Loading, Modal } from '../../components'
import { tt } from './api'
import type { LogsController } from './useLogs'

export default function ConfigDialog(props: { c: LogsController }) {
  const c = props.c
  const field = () => c.config()?.schema.fields[0]
  const sourceText = () => {
    const source = c.config()?.source
    if (source === 'file') return tt('config.sourceFile', '来源：已保存的插件配置（config.json）')
    if (source === 'env')
      return tt('config.sourceEnv', '来源：环境变量 KORE_LOGS_SOURCES（保存后将以配置面板为准）')
    return tt('config.sourceNone', '来源：尚未配置（保存后立即生效，无需重启）')
  }

  return (
    <Modal
      open={c.configOpen()}
      title={tt('config.title', '日志设置')}
      size="lg"
      onClose={() => c.setConfigOpen(false)}
      footer={
        <>
          <button type="button" class="btn" onClick={() => c.setConfigOpen(false)}>
            {tt('config.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={c.configSaving() || !c.config()}
            onClick={() => void c.saveConfig()}
          >
            {c.configSaving() ? tt('config.saving', '保存中…') : tt('config.save', '保存并生效')}
          </button>
        </>
      }
    >
      <Show
        when={!c.configLoading()}
        fallback={<Loading label={tt('config.loading', '正在读取日志设置')} minHeight="120px" />}
      >
        <p class="logs-config-help">
          {field()?.help ||
            tt(
              'config.help',
              '每行一条 <名称>=<绝对路径>，或 <名称>=journal；例：syslog=/var/log/syslog、journal=journal',
            )}
        </p>
        <textarea
          class="logs-config-area"
          rows={8}
          aria-label={tt('config.sourcesAria', '日志来源列表')}
          placeholder="syslog=/var/log/syslog"
          value={c.configText()}
          onInput={(event) => c.setConfigText(event.currentTarget.value)}
        />
        <p class="logs-config-meta">{sourceText()}</p>
        <Show when={c.configError()}>
          <p class="logs-config-error" role="alert">
            {c.configError()}
          </p>
        </Show>
      </Show>
    </Modal>
  )
}
