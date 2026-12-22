// 四步进度条：选场景 → 选操作与目标 → 预览确认 → 执行与结果。
// 当前步用 aria-current=step 标注；已完成步显示勾，颜色 + 文字双通道。
import { For } from 'solid-js'
import { tt } from './copy'
import { CheckIcon } from './icons'

export default function Stepper(props: { step: number }) {
  const steps = () => [
    tt('step.scene', '选场景'),
    tt('step.targets', '选操作与目标'),
    tt('step.preview', '预览确认'),
    tt('step.execute', '执行与结果'),
  ]

  return (
    <ol class="batch-steps" aria-label={tt('steps.aria', '批量操作步骤')}>
      <For each={steps()}>
        {(label, index) => (
          <li
            class={[
              'batch-step',
              { 'is-active': index() === props.step, 'is-done': index() < props.step },
            ]}
            aria-current={index() === props.step ? 'step' : undefined}
          >
            <span class="batch-step-index" aria-hidden="true">
              {index() < props.step ? <CheckIcon /> : index() + 1}
            </span>
            <span class="batch-step-label">{label}</span>
          </li>
        )}
      </For>
    </ol>
  )
}
