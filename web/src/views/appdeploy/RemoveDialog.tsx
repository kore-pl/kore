// 移除部署的页内二次确认：手输部署名解锁（后端同时强制 confirm:true）。
// 移除会删容器与命名卷（含数据库数据），所以用 danger 色调 + 不可撤销说明。
import { Show } from 'solid-js'
import { Modal } from '../../components'
import { tt } from './api'
import type { AppsSection } from './useApps'

export default function RemoveDialog(props: { apps: AppsSection }) {
  const target = () => props.apps.removeTarget()
  const busy = () => props.apps.removeBusy()
  const unlocked = () => props.apps.removeTyped() === target() && !!target()
  return (
    <Modal
      open={!!target()}
      title={tt('remove.title', '移除部署确认')}
      size="sm"
      closeOnMask={!busy()}
      closeOnEsc={!busy()}
      onClose={() => props.apps.closeRemove()}
      footer={
        <>
          <button type="button" class="btn" disabled={busy()} onClick={() => props.apps.closeRemove()}>
            {tt('common.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn kore-btn-danger"
            disabled={!unlocked() || busy()}
            onClick={() => void props.apps.confirmRemove(target())}
          >
            {busy() ? tt('common.processing', '处理中…') : tt('remove.confirm', '确认移除')}
          </button>
        </>
      }
    >
      <p class="adp-rm-warn">
        {tt(
          'remove.warn',
          '将停止并删除「{name}」的全部容器与数据卷（数据库内容一并删除，不可恢复）。普通应用文件会保留。',
          { name: target() },
        )}
      </p>
      <label class="field adp-field">
        <span class="field-label">
          {tt('remove.typed', '请输入上面的部署名（完全一致才解锁确认按钮，防误删）')}
        </span>
        <input
          class="field-input"
          autocomplete="off"
          placeholder={target()}
          aria-label={tt('remove.typedAria', '输入部署名以确认移除')}
          value={props.apps.removeTyped()}
          onInput={(event) => props.apps.setRemoveTyped(event.currentTarget.value)}
        />
      </label>
      <Show when={props.apps.removeMsg()}>
        <p class="kore-modal-msg" role="alert">
          {props.apps.removeMsg()}
        </p>
      </Show>
    </Modal>
  )
}
