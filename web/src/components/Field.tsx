// 表单字段：label + 控件 + 一行帮助 + 错误文案，全部通过 aria-describedby 关联。
// children 是渲染函数，拿到 id / aria-* 后套在真正的控件上：
//   <Field label="站点名" help="只能用字母和数字">{c => <input id={c.id} aria-describedby={c['aria-describedby']} />}</Field>
import { Show, createUniqueId } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { t } from '../i18n'

export interface FieldControl {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: 'true'
  'aria-required'?: 'true'
}

export interface FieldBaseProps {
  label: string
  /** 一行帮助：说明格式 / 来源 / 影响。 */
  help?: string
  /** 错误文案（非空时同时标红并 aria-invalid）。 */
  error?: string
  required?: boolean
  /** 不传则自动生成唯一 id。 */
  id?: string
}

export interface FieldA11y {
  id: () => string
  helpId: () => string
  errorId: () => string
  describedBy: () => string | undefined
  control: () => FieldControl
}

/** 生成字段的 id 与 aria 关联；Field / FormRow 共用（必须在组件体内调用）。 */
export function createFieldA11y(props: FieldBaseProps): FieldA11y {
  const fallbackId = `kore-field-${createUniqueId()}`
  const id = () => props.id ?? fallbackId
  const helpId = () => `${id()}-help`
  const errorId = () => `${id()}-error`
  const describedBy = () => {
    const ids: string[] = []
    if (props.help) ids.push(helpId())
    if (props.error) ids.push(errorId())
    return ids.length > 0 ? ids.join(' ') : undefined
  }
  const control = (): FieldControl => {
    const result: FieldControl = { id: id() }
    const described = describedBy()
    if (described) result['aria-describedby'] = described
    if (props.error) result['aria-invalid'] = 'true'
    if (props.required) result['aria-required'] = 'true'
    return result
  }
  return { id, helpId, errorId, describedBy, control }
}

export interface FieldProps extends FieldBaseProps {
  class?: string
  children: (control: FieldControl) => JSX.Element
}

export default function Field(props: FieldProps) {
  const a11y = createFieldA11y(props)
  return (
    <div class={['field', 'kore-field', { 'is-invalid': !!props.error }, props.class ?? '']}>
      <label class="field-label kore-field-label" for={a11y.id()}>
        <span>{props.label}</span>
        <Show when={props.required}>
          <span class="kore-required" aria-hidden="true">
            *
          </span>
          <span class="kore-visually-hidden">{t('common.required')}</span>
        </Show>
      </label>
      {props.children(a11y.control())}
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
  )
}
