// 健康检查面板：逐项状态 + 详情 + 可从详情里提取的修复命令。
// 契约：doctor {} → { ok, checks: [{ name, status: pass|warn|fail, detail }] }。
import { For, Show } from 'solid-js'
import { Loading, StatusDot } from '../../components'
import { tt } from './copy'
import { InlineError, Note, Panel } from './shared'
import type { DoctorController } from './useDoctor'
import type { CheckStatus, DoctorCheck } from './types'

/** 从检查详情里提取可复制的修复命令（旧版 FIX 正则同口径，不臆造命令）。 */
const FIX_RE =
  /(apt install [a-zA-Z0-9_.+-]+|export [A-Z_][A-Z0-9_]*=[^\s；;，,]+|nvm install --lts|pyenv install [0-9.]+|pip install [a-zA-Z0-9_.+-]+)/

/** 检查项名 → 人话标签（未登记的原样显示，不隐藏）。 */
const CHECK_LABELS: Record<string, [string, string]> = {
  node: ['check.node', 'Node 安装'],
  npm: ['check.npm', 'npm 可用性'],
  global_packages_writable: ['check.globalWritable', '全局包目录可写'],
  node_env: ['check.nodeEnv', 'NODE_ENV 环境变量'],
  php: ['check.php', 'PHP 安装'],
  version_supported: ['check.versionSupport', '版本支持'],
  extensions: ['check.extensions', '扩展列表'],
  memory_limit: ['check.memoryLimit', '内存上限'],
  ini_loaded: ['check.iniLoaded', 'php.ini 加载'],
  python: ['check.python', 'Python 安装'],
  pip: ['check.pip', 'pip 可用性'],
  venv: ['check.venv', 'venv 支持'],
  site_packages: ['check.siteWritable', 'site-packages 可写'],
  path_conflict: ['check.pathConflict', '多版本冲突'],
  project_root: ['check.projectRoot', '项目目录'],
}

function statusTone(status: CheckStatus): 'ok' | 'warn' | 'fail' {
  if (status === 'fail') return 'fail'
  if (status === 'warn') return 'warn'
  return 'ok'
}

function statusLabel(status: CheckStatus): string {
  if (status === 'fail') return tt('doctor.fail', '失败')
  if (status === 'warn') return tt('doctor.warn', '警告')
  return tt('doctor.pass', '通过')
}

function checkLabel(name: string): string {
  const entry = CHECK_LABELS[name]
  return entry ? tt(entry[0], entry[1]) : name
}

function DoctorRow(props: { check: DoctorCheck }) {
  const fix = () => (props.check.status !== 'pass' ? FIX_RE.exec(props.check.detail || '') : null)
  return (
    <li class="rt-check">
      <StatusDot tone={statusTone(props.check.status)} label={statusLabel(props.check.status)} />
      <div class="rt-check-main">
        <span class="rt-check-name">{checkLabel(props.check.name)}</span>
        <span class="rt-check-detail">{props.check.detail || '—'}</span>
        <Show when={fix()}>
          {(match) => (
            <div class="rt-fix">
              <span class="rt-fix-label">{tt('doctor.fixLabel', '修复命令：')}</span>
              <code class="rt-cmd">{match()[1]}</code>
            </div>
          )}
        </Show>
      </div>
    </li>
  )
}

/** 健康检查面板。 */
export default function DoctorPanel(props: { c: DoctorController }) {
  const checks = () => props.c.state.checks ?? []
  const failCount = () => checks().filter((check) => check.status === 'fail').length
  const warnCount = () => checks().filter((check) => check.status === 'warn').length

  return (
    <Panel
      title={tt('panel.doctor', '健康检查')}
      meta={
        <Show when={!props.c.state.loading && (props.c.state.checks?.length ?? 0) > 0}>
          <Show
            when={failCount() > 0}
            fallback={
              <Show
                when={warnCount() > 0}
                fallback={<StatusDot tone="ok" label={tt('doctor.allPass', '全部通过')} />}
              >
                <StatusDot tone="warn" label={`${warnCount()}${tt('doctor.warnCount', ' 项警告')}`} />
              </Show>
            }
          >
            <StatusDot tone="fail" label={`${failCount()}${tt('doctor.failCount', ' 项失败')}`} />
          </Show>
        </Show>
      }
    >
      <InlineError
        error={props.c.state.error}
        title={tt('err.doctorFail', '健康检查失败')}
        onRetry={() => void props.c.load(true)}
      />
      <Show when={!props.c.state.error}>
        <Show
          when={props.c.state.checks}
          fallback={<Loading inline label={tt('status.checking', '正在体检')} />}
        >
          <Show
            when={checks().length > 0}
            fallback={
              <Note>
                {tt('doctor.empty', '没有返回检查项。')}{' '}
                <button type="button" class="rt-link-btn" onClick={() => void props.c.load(true)}>
                  {tt('btn.recheck', '重新体检')}
                </button>
              </Note>
            }
          >
            <ul class="rt-checks">
              <For each={checks()}>{(check) => <DoctorRow check={check} />}</For>
            </ul>
          </Show>
        </Show>
      </Show>
    </Panel>
  )
}
