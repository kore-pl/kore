// 此 key 对应旧模块 web/batch.js。
// 批量操作中心：选场景 → 选操作与勾选目标 → 预览影响清单 → 逐条执行并查看结果。
// 跨插件循环调用插件现成的 invoke，不在内核实现任何业务（薄壳红线 G-13）。
// 功能对照与契约引用见 .agents/specs/0018-frontend-solidjs/views-batch.md。
import { Match, Show, Switch, onSettled } from 'solid-js'
import { ConfirmDialog, EmptyState } from '../../components'
import { tt } from './copy'
import ExecutionPanel from './ExecutionPanel'
import PreviewPanel from './PreviewPanel'
import ScenarioPicker from './ScenarioPicker'
import { SCENARIOS } from './scenarios'
import Stepper from './Stepper'
import TargetPicker from './TargetPicker'
import { createBatchController } from './useBatch'
import './batch.css'

/** 批量操作视图（默认导出，registry.tsx 懒加载）。 */
export default function BatchView() {
  const c = createBatchController()

  onSettled(() => {
    void c.init()
    // 卸载清理：中止在途请求并停止后续条目，不留下越界的 signal 写入。
    return () => c.dispose()
  })

  return (
    <section class="batch-page">
      <header class="batch-hero">
        <p class="batch-eyebrow">{tt('eyebrow', '网站 · 批量操作')}</p>
        <h1 class="batch-title">{tt('title', '批量操作中心')}</h1>
        <p class="batch-lede">
          {tt(
            'subtitle',
            '跨插件一次处理多个目标：选目标、选操作、预览影响清单，再统一执行并查看每一条结果。',
          )}
        </p>
      </header>

      <Stepper step={c.step()} />

      {/* 常驻 live region：内容后插入才会被读屏播报，不能按需挂载。 */}
      <p class={['batch-status', `is-${c.status().tone}`]} role="status" aria-live="polite">
        {c.status().text}
      </p>

      <Switch>
        <Match when={c.step() === 0}>
          <ScenarioPicker
            scenarios={SCENARIOS}
            availabilityOf={c.availabilityOf}
            blocked={c.blocked()}
            onPick={(scenario) => c.pickScenario(scenario)}
          />
        </Match>

        <Match when={c.step() === 1}>
          <Show
            when={c.opContext()}
            fallback={
              <EmptyState
                title={tt('noOpTitle', '还没有可执行的操作')}
                description={tt(
                  'noOpDesc',
                  '这个场景没有可选操作，或页面状态已过期。回到场景选择重新开始即可。',
                )}
                actionText={tt('noOpAction', '重新选择场景')}
                onAction={() => c.goBack()}
              />
            }
          >
            {(ctx) => (
              <TargetPicker
                scenario={ctx().scenario}
                op={ctx().op}
                phase={c.phase()}
                targets={c.targets()}
                selected={c.selected()}
                error={c.listError()}
                onChooseOp={(op) => void c.chooseOp(op)}
                onToggle={(key) => c.toggle(key)}
                onAll={(on) => c.setAll(on)}
                onPreview={() => c.goPreview()}
                onBack={() => c.goBack()}
                onRetry={() => c.retryLoad()}
              />
            )}
          </Show>
        </Match>

        <Match when={c.step() === 2}>
          <Show
            when={c.previewContext()}
            fallback={
              <EmptyState
                title={tt('noPreviewTitle', '没有可预览的清单')}
                description={tt('noPreviewDesc', '目标选择可能已失效；回到上一步重新勾选后再预览。')}
                actionText={tt('noPreviewAction', '回到目标选择')}
                onAction={() => c.goBack()}
              />
            }
          >
            {(ctx) => (
              <PreviewPanel
                scenario={ctx().scenario}
                op={ctx().op}
                targets={ctx().targets}
                onBack={() => c.goBack()}
                onExecute={() => c.requestExecute()}
              />
            )}
          </Show>
        </Match>

        <Match when={c.step() === 3}>
          <ExecutionPanel
            phase={c.phase()}
            progress={c.progress()}
            results={c.results()}
            op={c.op()}
            failedCount={c.failedTargets().length}
            onAgain={() => c.reset()}
            onRetryFailed={() => c.retryFailed()}
          />
        </Match>
      </Switch>

      <ConfirmDialog
        open={c.confirmOpen()}
        title={tt('confirm.title', '确认批量执行')}
        message={tt('confirm.message', '将对 {n} 个目标执行「{op}」，请确认。', {
          n: c.selectedCount(),
          op: c.op()?.label() ?? '',
        })}
        detail={
          c.op()?.dangerous
            ? tt('confirm.danger', '这是危险操作：执行后不会自动回滚，请确认目标清单后再继续。')
            : undefined
        }
        tone={c.op()?.dangerous && !c.op()?.reversible ? 'danger' : 'default'}
        confirmText={tt('confirm.ok', '确认执行')}
        onConfirm={() => c.confirmExecute()}
        onCancel={() => c.cancelConfirm()}
      />
    </section>
  )
}
