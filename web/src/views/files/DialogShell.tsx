// 弹层公共壳：标题 + 说明 + 内容 + 统一页脚（取消 / 主操作）+ 行内错误。
// 所有文件管理弹层都基于它，避免每个弹层各写一套按钮与忙碌态。
import { Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { Modal } from '../../components'
import { tr } from './api'
import type { DialogState } from './types'
import type { FilesController } from './useFiles'

export interface FormDialogProps {
  title: string
  /** 顶部说明（白话，不用内部术语）。 */
  intro?: JSX.Element
  okText: string
  /** danger 用于不可逆操作（彻底删除）。 */
  tone?: 'default' | 'danger'
  busy?: boolean
  okDisabled?: boolean
  /** 行内错误（已本地化）。 */
  error?: string
  onOk: () => void
  onCancel: () => void
  children?: JSX.Element
}

export function FormDialog(props: FormDialogProps) {
  return (
    <Modal
      open
      title={props.title}
      size="md"
      closeOnMask={!props.busy}
      closeOnEsc={!props.busy}
      onClose={() => {
        if (!props.busy) props.onCancel()
      }}
      footer={
        <>
          <button type="button" class="btn" disabled={props.busy} onClick={() => props.onCancel()}>
            {tr('files.action.cancel', '取消')}
          </button>
          <button
            type="button"
            class={props.tone === 'danger' ? 'btn kore-btn-danger' : 'btn btn-primary'}
            disabled={props.busy || props.okDisabled}
            onClick={() => props.onOk()}
          >
            {props.busy ? tr('common.processing', '处理中…') : props.okText}
          </button>
        </>
      }
    >
      <Show when={props.intro}>
        <div class="kore-modal-text">{props.intro}</div>
      </Show>
      {props.children}
      <Show when={props.error}>
        <p class="kore-modal-msg" role="alert">
          {props.error}
        </p>
      </Show>
    </Modal>
  )
}

/** 从控制器当前的弹层状态里取出指定 kind 的载荷（仅在对应 Show 分支内可非空）。 */
export function dialogOf<K extends DialogState['kind']>(
  c: FilesController,
  kind: K,
): Extract<DialogState, { kind: K }> | null {
  const state = c.dialog()
  if (!state || state.kind !== kind) return null
  return state as Extract<DialogState, { kind: K }>
}
