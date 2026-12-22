// 详情抽屉里的「执行命令」：container.exec（argv 数组、不经 shell）。
// root 身份必须显式勾选确认；策略拒绝不给「重试」误导。
import { Show } from 'solid-js'
import { tt } from './api'
import { copyText } from './clipboard'
import { isRootUserValue } from './useDrawer'
import type { DrawerSection } from './useDrawer'

export default function ExecSection(props: { drawer: DrawerSection }) {
  const exec = () => props.drawer.exec
  const root = () => isRootUserValue(props.drawer.currentUser())
  return (
    <section class="ctr-exec" aria-label={tt('exec.title', '执行命令')}>
      <p class="ctr-exec-warn">
        {tt('exec.warn', '在这里执行的命令会以容器内身份运行，可能修改容器内容。')}
      </p>
      <p class="ctr-exec-hint">
        {tt(
          'exec.hint',
          '每个参数一行，不经过 shell：没有管道、&&、重定向；第一行是程序名，后续每行是它的参数。',
        )}
      </p>
      <textarea
        class="ctr-exec-cmd"
        aria-label={tt('exec.cmdAria', '命令参数，每行一个')}
        placeholder={'ls\n-l\n/var/log'}
        value={exec().cmd}
        onInput={(event) => props.drawer.setExecCmd(event.currentTarget.value)}
      />
      <div class="ctr-exec-opts">
        <label class="ctr-field">
          <span>{tt('exec.workdir', '工作目录（可选）')}</span>
          <input
            placeholder={tt('exec.workdirPlaceholder', '留空 = 容器默认目录')}
            value={exec().workdir}
            onInput={(event) => props.drawer.setExecWorkdir(event.currentTarget.value)}
          />
        </label>
        <label class="ctr-field">
          <span>{tt('exec.user', '容器内身份')}</span>
          <select
            aria-label={tt('exec.userAria', '容器内身份')}
            value={exec().userPreset}
            onChange={(event) =>
              props.drawer.setUserPreset(event.currentTarget.value as '' | 'root' | '__custom')
            }
          >
            <option value="">{tt('exec.userDefault', '默认（容器内非 root）')}</option>
            <option value="root">{tt('exec.userRoot', 'root（需确认）')}</option>
            <option value="__custom">{tt('exec.userCustom', '自定义…')}</option>
          </select>
          <Show when={exec().userPreset === '__custom'}>
            <input
              placeholder={tt('exec.userCustomPlaceholder', '如 nginx 或 1000:1000')}
              aria-label={tt('exec.userCustomAria', '自定义容器内身份')}
              value={exec().customUser}
              onInput={(event) => props.drawer.setCustomUser(event.currentTarget.value)}
            />
          </Show>
        </label>
      </div>
      <Show when={root()}>
        <label class="ctr-exec-check">
          <input
            type="checkbox"
            checked={exec().confirm}
            onChange={(event) => props.drawer.setExecConfirm(event.currentTarget.checked)}
          />
          <span>{tt('exec.confirmRoot', '我确认以 root 执行')}</span>
        </label>
      </Show>
      <div class="ctr-exec-actions">
        <button
          type="button"
          class="btn btn-primary"
          disabled={!props.drawer.canExec()}
          onClick={() => void props.drawer.runExec()}
        >
          {exec().busy ? tt('exec.running', '执行中…') : tt('exec.run', '执行命令')}
        </button>
      </div>
      <Show when={exec().error}>
        <div class="ctr-exec-error" role="alert">
          {exec().error}
        </div>
      </Show>
      <Show when={exec().result}>
        {(result) => (
          <div class="ctr-exec-result">
            <div class="ctr-exec-meta">
              <span class={['chip', result().exit_code === 0 ? 'chip-ok' : 'chip-fail']}>
                {tt('exec.exitCode', '退出码 {n}', { n: result().exit_code })}
              </span>
              <Show when={result().timed_out}>
                <span class="chip chip-warn">{tt('exec.timedOut', '超时已终止（后端上限 30 秒）')}</span>
              </Show>
              <Show when={typeof result().duration_ms === 'number'}>
                <span class="muted">{tt('exec.seconds', '{n} 秒', { n: (result().duration_ms / 1000).toFixed(1) })}</span>
              </Show>
              <Show when={result().stdout_truncated || result().stderr_truncated}>
                <span class="chip chip-warn">{tt('exec.truncated', '输出已截断')}</span>
              </Show>
            </div>
            <Show when={result().stdout_truncated || result().stderr_truncated}>
              <p class="ctr-exec-hint">
                {tt('exec.truncatedHint', '输出过大已截断，建议缩小范围（加 head/tail 或减少输出行数）后再看。')}
              </p>
            </Show>
            <div class="ctr-exec-out-label">
              <span>stdout</span>
              <button type="button" class="btn btn-ghost" onClick={() => copyText(result().stdout || '')}>
                {tt('common.copy', '复制')}
              </button>
            </div>
            <pre class="ctr-exec-out">{result().stdout || tt('exec.emptyOutput', '（空）')}</pre>
            <div class="ctr-exec-out-label">
              <span>stderr</span>
              <button type="button" class="btn btn-ghost" onClick={() => copyText(result().stderr || '')}>
                {tt('common.copy', '复制')}
              </button>
            </div>
            <pre class="ctr-exec-out">{result().stderr || tt('exec.emptyOutput', '（空）')}</pre>
          </div>
        )}
      </Show>
    </section>
  )
}
