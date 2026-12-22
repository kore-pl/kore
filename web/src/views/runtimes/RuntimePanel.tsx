// 单个运行时 tab 的内容：汇总条 + 版本 / 守护 / 虚拟环境 / 扩展 / 项目 / 体检。
// 插件未安装或未启用时只给可操作空态，不发起 invoke（避免无意义的错误）。
import { Show, Switch, Match } from 'solid-js'
import { EmptyState, StatusDot } from '../../components'
import type { ApiError } from '../../api/client'
import { tt } from './copy'
import type { RuntimeController } from './controller'
import DoctorPanel from './DoctorPanel'
import ExtPanel from './ExtPanel'
import GuardPanel from './GuardPanel'
import ProjectsPanel from './ProjectsPanel'
import { InlineError, Metric } from './shared'
import VenvPanel from './VenvPanel'
import VersionsPanel from './VersionsPanel'
import type { PluginAvailability } from './types'

/** 设默认版本失败的「怎么办」：按错误码给人话动作（旧版 pinHint 同口径）。 */
function pinHint(error: ApiError | null): string {
  if (!error) return ''
  const message = error.message || ''
  if (error.code === 'E_NOTFOUND' || /未检测到|未安装/.test(message)) {
    return tt(
      'pin.hint.notfound',
      '先装好运行时再设默认版本；可用上方「安装提示」里的命令装一个，然后点「重新探测」。',
    )
  }
  if (error.code === 'E_INVALID') {
    return tt(
      'pin.hint.invalid',
      '要设默认的版本必须在「版本列表」里（已检测到的）；刷新后重新点这一行的「设为默认」。',
    )
  }
  return tt('pin.hint.generic', '请刷新页面重试；反复失败把下方错误详情反馈给管理员。')
}

/** 汇总条：已装数量（Display）、默认 / 钉住版本、状态徽标。 */
function Summary(props: { runtime: RuntimeController }) {
  const versions = () => props.runtime.versions.state.versions
  const count = () => versions()?.length ?? 0
  const line = () => {
    const tab = props.runtime.tab
    if (versions() === null) return `${tt('status.detecting', '正在探测 ')}${tab.noun}…`
    if (count() === 0) return `${tt('status.notDetected', '未检测到 ')}${tab.noun}`
    return `${tt('summary.detected', '检测到 ')}${count()}${tt('unit.countSpaced', ' 个 ')}${tab.noun}${tt('summary.defaultSuffix', '，默认 ')}${props.runtime.versions.state.defaultVersion || '—'}`
  }
  return (
    <div class="rt-summary">
      <Metric value={versions() === null ? '…' : String(count())} label={tt('summary.versions', '个版本')} />
      <div class="rt-summary-main">
        <p class="rt-summary-line">{line()}</p>
        <Show when={props.runtime.versions.state.pinnedVersion}>
          <p class="rt-summary-pin">
            {`${tt('pin.current', '默认版本（站点/守护用）：')}${props.runtime.versions.state.pinnedVersion}`}
          </p>
        </Show>
      </div>
      <div class="rt-summary-side">
        <Show when={versions() !== null}>
          <StatusDot
            tone={count() > 0 ? 'ok' : 'na'}
            label={count() > 0 ? tt('badge.installed', '已安装') : tt('badge.notInstalled', '未安装')}
          />
        </Show>
        <Show when={props.runtime.versions.state.pinMessage}>
          <span class="rt-note-ok" role="status">
            {props.runtime.versions.state.pinMessage}
          </span>
        </Show>
      </div>
    </div>
  )
}

/** 运行时 tab 内容。 */
export default function RuntimePanel(props: {
  runtime: RuntimeController
  availability: PluginAvailability
}) {
  const tab = () => props.runtime.tab
  return (
    <div class="rt-tab-body">
      <Switch
        fallback={
          <>
            <Summary runtime={props.runtime} />
            <InlineError
              error={props.runtime.versions.state.pinError}
              title={tt('pin.err.title', '设置默认版本失败')}
              hint={pinHint(props.runtime.versions.state.pinError)}
            />

            <VersionsPanel tab={tab()} c={props.runtime.versions} />
            <GuardPanel
              tab={tab()}
              c={props.runtime.guard}
              versions={props.runtime.versions.state.versions ?? []}
            />
            <Show when={tab().id === 'python'}>
              <VenvPanel c={props.runtime.venv} />
            </Show>
            <ExtPanel c={props.runtime.ext} />
            <Show when={(props.runtime.versions.state.versions?.length ?? 0) > 0}>
              <ProjectsPanel tab={tab()} c={props.runtime.projects} />
            </Show>
            <DoctorPanel c={props.runtime.doctor} />
          </>
        }
      >
        <Match when={props.availability === 'missing'}>
          <EmptyState
            title={`${tt('plugin.missing.title', '还没安装 ')}${tab().noun}${tt('plugin.missing.titleSuffix', ' 运行时插件')}`}
            description={tt(
              'plugin.missing.desc',
              '安装后即可检测已装版本、管理扩展与虚拟环境、扫描项目并做健康检查。',
            )}
            actionText={tt('plugin.missing.action', '去商店安装')}
            href="#/store/store"
          />
        </Match>
        <Match when={props.availability === 'disabled'}>
          <EmptyState
            title={`${tab().noun}${tt('plugin.disabled.titleSuffix', ' 运行时插件已安装但未启用')}`}
            description={tt(
              'plugin.disabled.desc',
              '在「软件商店 → 插件管理」里启用它，再回到本页即可使用。',
            )}
            actionText={tt('plugin.disabled.action', '去插件管理')}
            href="#/store/plugins"
          />
        </Match>
      </Switch>
    </div>
  )
}
