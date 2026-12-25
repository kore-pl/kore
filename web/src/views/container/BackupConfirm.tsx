// 备份 / 恢复 / 轮转 / 撤销的二次确认框：覆盖恢复需手输文件名解锁。
// 后端要求 confirm=true；失败把后端原因与「怎么办」留在框内，不伪造成功。
import { Show } from 'solid-js'
import { Modal } from '../../components'
import { tt } from './api'
import { baseName } from './useBackup'
import type { BackupConfirm as ConfirmState, BackupSection } from './useBackup'

export default function BackupConfirm(props: { c: BackupSection }) {
  const c = props.c
  const current = () => c.confirm()
  const backupItem = () => {
    const item = current()
    return item?.action === 'backup' ? item : null
  }
  const restoreItem = () => {
    const item = current()
    return item?.action === 'restore' ? item : null
  }
  const rotateItem = () => {
    const item = current()
    return item?.action === 'rotate' ? item : null
  }
  const undoItem = () => {
    const item = current()
    return item?.action === 'undo' ? item : null
  }

  const title = () => {
    const item = current()
    if (!item) return tt('backup.confirmTitle', '确认操作')
    switch (item.action) {
      case 'backup':
        return tt('backup.confirmBackup', '确认创建备份？')
      case 'restore':
        return item.overwrite
          ? tt('backup.confirmOverwrite', '确认覆盖恢复？')
          : tt('backup.confirmRestore', '确认恢复？')
      case 'rotate':
        return tt('backup.confirmRotate', '确认轮转旧备份？')
      case 'undo':
        return tt('backup.confirmUndo', '确认撤销轮转？')
    }
  }
  const canSubmit = () => {
    const item = current()
    if (!item || c.confirmBusy()) return false
    if (item.typed && c.confirmTyped().trim() !== item.typed) return false
    if (item.action === 'restore' && item.kind === 'volume' && !item.ref.trim()) return false
    return true
  }

  return (
    <Modal
      open={Boolean(current())}
      title={title()}
      size="sm"
      closeOnMask={!c.confirmBusy()}
      closeOnEsc={!c.confirmBusy()}
      onClose={() => c.cancelConfirm()}
      footer={
        <>
          <button
            type="button"
            class="btn"
            disabled={c.confirmBusy()}
            onClick={() => c.cancelConfirm()}
          >
            {tt('common.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!canSubmit()}
            onClick={() => void c.submitConfirm()}
          >
            {c.confirmBusy()
              ? tt('common.processing', '处理中…')
              : tt('backup.confirmOk', '确认执行')}
          </button>
        </>
      }
    >
      <Show when={backupItem()}>
        {(item) => (
          <p class="kore-modal-text">
            {tt(
              'backup.confirmBackupText',
              '将 {kind}「{ref}」打包到 Kore 备份目录，可能占用较多磁盘空间与时间。',
              {
                kind:
                  item().kind === 'volume' ? tt('backup.volume', '数据卷') : tt('backup.image', '镜像'),
                ref: item().ref,
              },
            )}
          </p>
        )}
      </Show>

      <Show when={restoreItem()}>
        {(item) => (
          <>
            <p class="kore-modal-text">
              {tt('backup.confirmRestoreText', '将从备份文件「{file}」恢复，请确认目标环境允许还原。', {
                file: baseName(item().entry.file),
              })}
            </p>
            <Show when={item().kind === 'volume'}>
              <label class="field ctr-field">
                <span class="field-label">
                  {tt('backup.restoreVolumeLabel', '恢复到哪个数据卷（以字母数字开头）')}
                </span>
                <input
                  class="field-input"
                  autocomplete="off"
                  value={item().ref}
                  aria-label={tt('backup.restoreVolumeAria', '目标数据卷名')}
                  onInput={(event) => c.setConfirmRestoreRef(event.currentTarget.value)}
                />
              </label>
            </Show>
            <Show when={item().overwrite}>
              <div class="ctr-backup-warn">
                {tt(
                  'backup.overwriteWarn',
                  '已存在的镜像标签或数据卷内容会被覆盖：请手动输入下方文件名解锁确认按钮。',
                )}
              </div>
            </Show>
          </>
        )}
      </Show>

      <Show when={rotateItem()}>
        {(item) => (
          <p class="kore-modal-text">
            {tt(
              'backup.confirmRotateText',
              '将每类超出 {keep} 份的旧备份移入隔离区（不直接删除），之后可按批次撤销。',
              { keep: item().keep },
            )}
          </p>
        )}
      </Show>

      <Show when={undoItem()}>
        {(item) => (
          <p class="kore-modal-text">
            {tt(
              'backup.confirmUndoText',
              '把批次「{id}」移入隔离区的备份移回原位；目标已存在的文件会跳过，不会覆盖。',
              { id: item().rotationId },
            )}
          </p>
        )}
      </Show>

      <Show when={current()?.typed}>
        {(typed) => (
          <label class="field ctr-field">
            <span class="field-label">
              {tt('backup.typedLabel', '输入下方文件名以确认（与上面完全一致才解锁）')}
            </span>
            <input
              class="field-input mono"
              autocomplete="off"
              placeholder={typed()}
              aria-label={tt('backup.typedAria', '输入备份文件名以确认')}
              value={c.confirmTyped()}
              onInput={(event) => c.setConfirmTyped(event.currentTarget.value)}
            />
          </label>
        )}
      </Show>

      <Show when={c.confirmMsg()}>
        <p class="kore-modal-msg" role="alert">
          {c.confirmMsg()}
        </p>
      </Show>
    </Modal>
  )
}
