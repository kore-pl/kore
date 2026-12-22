// 横向表单行：左侧 label、右侧控件 + 一行帮助 + 错误文案（aria-describedby 同 Field）。
// 适合设置页 / 详情页这类"标签-值"布局；紧凑纵向布局用 Field。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { createFieldA11y } from './Field'
import type { FieldBaseProps, FieldControl } from './Field'
import { t } from '../i18n'

export interface FormRowProps extends FieldBaseProps {
  class?: string
  /** 控件旁的附加内容：单位、「已自动检测」徽标等。 */
  aside?: JSX.Element
  children: (control: FieldControl) => JSX.Element
}

export default function FormRow(props: FormRowProps) {
  const a11y = createFieldA11y(props)
  return (
    <div class={['kore-form-row', { 'is-invalid': !!props.error }, props.class ?? '']}>
      <label class="kore-form-row-label" for={a11y.id()}>
        <span>{props.label}</span>
        <Show when={props.required}>
          <span class="kore-required" aria-hidden="true">
            *
          </span>
          <span class="kore-visually-hidden">{t('common.required')}</span>
        </Show>
      </label>
      <div class="kore-form-row-control">
        <div class="kore-form-row-input">
          {props.children(a11y.control())}
          <Show when={props.aside}>
            <span class="kore-form-row-aside">{props.aside}</span>
          </Show>
        </div>
        <Show when={props.help}>
          <p class="field-help" id={a11y.helpId()}>
            {props.help}
          </p>
        </Show>
        <Show when={props.error}>
          <p class="kore-field-error" id={a11y.errorId()} role="alert">
            {props.error}
          </p>
        </Show>
      </div>
    </div>
  )
}
