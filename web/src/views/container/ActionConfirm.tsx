// 停止 / 重启容器的页内二次确认：手输容器名解锁（后端同时强制 confirm:true）。
import { Show } from 'solid-js'
import { Modal } from '../../components'
import { tt } from './api'
import type { ContainerListSection } from './useContainerList'

export default function ActionConfirm(props: { list: ContainerListSection }) {
  const target = () => props.list.actionTarget()
  const unlocked = () => {
    const current = target()
    return !!current && props.list.actionTyped() === current.name
  }
  return (
    <Modal
      open={!!target()}
      title={
        target()?.kind === 'stop'
          ? tt('action.stopTitle', '停止容器')
          : tt('action.restartTitle', '重启容器')
      }
      size="sm"
      closeOnMask={!props.list.actionBusy()}
      closeOnEsc={!props.list.actionBusy()}
      onClose={() => props.list.cancelAction()}
      footer={
        <>
          <button
            type="button"
            class="btn"
            disabled={props.list.actionBusy()}
            onClick={() => props.list.cancelAction()}
          >
            {tt('common.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!unlocked() || props.list.actionBusy()}
            onClick={() => void props.list.confirmAction()}
          >
            {props.list.actionBusy() ? tt('common.processing', '处理中…') : tt('action.confirm', '确认执行')}
          </button>
        </>
      }
    >
      <p class="kore-modal-text">
        {tt('action.containerName', '容器名：{name}', { name: target()?.name ?? '' })}
      </p>
      <label class="field ctr-field">
        <span class="field-label">
          {tt('action.typedLabel', '容器名（与上面完全一致才解锁确认按钮，防误操作）')}
        </span>
        <input
          class="field-input"
          autocomplete="off"
          placeholder={tt('action.typedPlaceholder', '输入上面的容器名')}
          aria-label={tt('action.typedAria', '输入容器名以确认')}
          value={props.list.actionTyped()}
          onInput={(event) => props.list.setActionTyped(event.currentTarget.value)}
        />
      </label>
      <Show when={props.list.actionMsg()}>
        <p class="kore-modal-msg" role="alert">
          {props.list.actionMsg()}
        </p>
      </Show>
    </Modal>
  )
}
