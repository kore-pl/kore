// 引擎页签：container.engine 只读状态 + 启动 / 停止 / 重启（面板内二次确认）+
// 升级检查（只给命令）+ 安装引擎（子组件）。
import { Show } from 'solid-js'
import { EmptyState, ErrorState, Loading } from '../../components'
import { boolOr, tt, valueOr } from './api'
import EngineInstall from './EngineInstall'
import EngineUpgrade from './EngineUpgrade'
import type { EngineSection } from './useEngine'

function Kv(props: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt>{props.label}</dt>
      <dd class={props.mono ? 'mono' : undefined}>{props.value}</dd>
    </>
  )
}

export default function EngineTab(props: { engine: EngineSection }) {
  const state = () => props.engine.state
  const eng = () => state().eng
  return (
    <section class="panel ctr-panel" aria-label={tt('engine.title', '容器引擎')}>
      <div class="panel-head">
        <span class="panel-title">{tt('engine.title', '容器引擎')}</span>
        <span class="panel-meta">
          <button
            type="button"
            class="btn btn-ghost ctr-mini-btn"
            disabled={state().busy !== ''}
            onClick={() => void props.engine.refresh()}
          >
            {state().loading ? tt('common.refreshing', '刷新中…') : tt('common.refresh', '刷新')}
          </button>
        </span>
      </div>

      <div class="ctr-engine-body">
        <Show when={state().notice}>
          <div
            class={['ctr-pull-result', state().noticeOk ? 'is-ok' : 'is-fail']}
            role="status"
          >
            {state().notice}
          </div>
        </Show>

        <Show
          when={state().error}
          fallback={
            <Show
              when={state().loaded}
              fallback={<Loading label={tt('engine.loading', '正在读取引擎信息')} minHeight="120px" />}
            >
              <Show when={eng()}>
                {(info) => (
                  <>
                    <Show
                      when={info().available}
                      fallback={
                        <EmptyState
                          title={tt('engine.unavailable', '未检测到可用的容器引擎')}
                          description={String(
                            info().install_hint ||
                              info().hint ||
                              tt('engine.unavailableHint', '请先安装并启动 Docker，然后点刷新。'),
                          )}
                          actionText={tt('engine.installOpen', '安装引擎')}
                          onAction={() => props.engine.openInstall()}
                        />
                      }
                    >
                      <dl class="ctr-detail">
                        <Kv label={tt('engine.available', '可用状态')} value={tt('engine.availableYes', '可用')} />
                        <Kv label={tt('engine.cliVersion', 'CLI 版本')} value={valueOr(info().cli_version)} mono />
                        <Kv label={tt('engine.engineVersion', '引擎版本')} value={valueOr(info().engine_version)} mono />
                        <Kv label={tt('engine.apiVersion', 'API 版本')} value={valueOr(info().api_version)} mono />
                        <Kv
                          label={tt('engine.platform', '平台')}
                          value={`${valueOr(info().os)} / ${valueOr(info().arch)}`}
                          mono
                        />
                        <Kv label={tt('engine.storageDriver', '存储驱动')} value={valueOr(info().storage_driver)} />
                        <Kv label={tt('engine.cgroupVersion', 'cgroup 版本')} value={valueOr(info().cgroup_version)} />
                        <Kv label={tt('engine.rootless', 'Rootless')} value={boolOr(info().rootless)} />
                        <Kv label={tt('engine.unit', '服务单元')} value={valueOr(info().unit)} mono />
                        <Kv label={tt('engine.active', '运行状态')} value={boolOr(info().active)} />
                        <Kv label={tt('engine.enabled', '开机自启')} value={boolOr(info().enabled)} />
                        <Kv
                          label={tt('engine.counts', '容器 / 镜像')}
                          value={`${valueOr(info().containers)} / ${valueOr(info().images)}`}
                        />
                        <Kv label={tt('engine.configPath', '配置路径')} value={valueOr(info().config_path)} mono />
                      </dl>
                    <div class="ctr-eng-actions">
                      <button
                        type="button"
                        class="btn btn-primary"
                        disabled={state().busy !== ''}
                        onClick={() => void props.engine.doAction('start')}
                      >
                        {state().busy === 'start' ? tt('engine.working', '处理中…') : tt('engine.start', '启动')}
                      </button>
                      <button
                        type="button"
                        class="btn"
                        disabled={state().busy !== ''}
                        onClick={() => props.engine.askConfirm('stop')}
                      >
                        {tt('engine.stop', '停止')}
                      </button>
                      <button
                        type="button"
                        class="btn"
                        disabled={state().busy !== ''}
                        onClick={() => props.engine.askConfirm('restart')}
                      >
                        {tt('engine.restart', '重启')}
                      </button>
                      <button
                        type="button"
                        class="btn"
                        disabled={state().busy !== ''}
                        onClick={() => void props.engine.loadUpgrade()}
                      >
                        {state().busy === 'upgrade'
                          ? tt('engine.checking', '检查中…')
                          : tt('engine.checkUpgrade', '检查升级')}
                      </button>
                      <button
                        type="button"
                        class="btn"
                        disabled={state().busy !== ''}
                        onClick={() => props.engine.openInstall()}
                      >
                        {tt('engine.installOpen', '安装引擎')}
                      </button>
                    </div>

                    {/* 条件先收成字符串：非 keyed 回调给的是 Accessor<string | boolean>，而 actionLabel 只收 string。 */}
                    <Show when={state().confirm !== '' && state().confirm !== 'install' ? state().confirm : ''}>
                      {(confirm) => (
                        <div class="ctr-eng-confirm" role="alert" aria-label={tt('engine.confirmAria', '确认引擎操作')}>
                          <p>
                            {tt(
                              'engine.confirmText',
                              '确认{action}引擎？本机全部容器都会中断，请先确认没有正在运行的重要服务。',
                              { action: props.engine.actionLabel(confirm()) },
                            )}
                          </p>
                          <div class="ctr-eng-confirm-ops">
                            <button
                              type="button"
                              class="btn btn-primary"
                              disabled={state().busy !== ''}
                              onClick={() =>
                                void props.engine.doAction(confirm() as 'start' | 'stop' | 'restart')
                              }
                            >
                              {tt('engine.confirmAction', '确认{action}', {
                                action: props.engine.actionLabel(confirm()),
                              })}
                            </button>
                            <button type="button" class="btn" onClick={() => props.engine.cancelConfirm()}>
                              {tt('common.cancel', '取消')}
                            </button>
                          </div>
                        </div>
                      )}
                    </Show>

                    </Show>
                    <EngineInstall engine={props.engine} />
                    <EngineUpgrade engine={props.engine} />
                  </>
                )}
              </Show>
            </Show>
          }
        >
          <ErrorState
            title={tt('engine.errorTitle', '引擎状态读取失败')}
            message={state().error}
            hint={state().errorHint}
            code={state().errorCode}
            onRetry={() => void props.engine.refresh()}
          />
        </Show>
      </div>
    </section>
  )
}
