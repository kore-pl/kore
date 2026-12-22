// 镜像页的通用确认层：pull / rmi 手输镜像名，update 手输容器名；
// rmi 可选「强制删除」，update 可选内存 / CPU 限额。
import { Show } from 'solid-js'
import { Modal } from '../../components'
import { tt } from './api'
import type { ImagesSection } from './useImages'

export default function ImageConfirm(props: { images: ImagesSection }) {
  const target = () => props.images.target()
  const rule = () => target()?.rule ?? 'pull'
  const unlocked = () => {
    const current = target()
    return !!current && props.images.typed() === current.name
  }
  const title = () =>
    rule() === 'rmi'
      ? tt('image.rmiTitle', '删除镜像（不可撤销）')
      : rule() === 'update'
        ? tt('image.updateTitle', '修改容器资源限额')
        : tt('image.pullTitle', '拉取镜像（会联网）')
  return (
    <Modal
      open={!!target()}
      title={title()}
      size="sm"
      closeOnMask={!props.images.busy()}
      closeOnEsc={!props.images.busy()}
      onClose={() => props.images.cancelConfirm()}
      footer={
        <>
          <button
            type="button"
            class="btn"
            disabled={props.images.busy()}
            onClick={() => props.images.cancelConfirm()}
          >
            {tt('common.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={!unlocked() || props.images.busy()}
            onClick={() => props.images.submitConfirm()}
          >
            {props.images.busy() ? tt('common.processing', '处理中…') : tt('image.confirm', '确认执行')}
          </button>
        </>
      }
    >
      <p class="kore-modal-text">
        {rule() === 'update'
          ? tt('image.containerName', '容器：{name}；请手动输入容器名确认：', { name: target()?.name ?? '' })
          : tt('image.imageName', '镜像：{ref}；请手动输入完整镜像名确认：', { ref: target()?.ref ?? '' })}
      </p>
      <label class="field ctr-field">
        <span class="field-label">
          {rule() === 'update'
            ? tt('image.typedContainer', '容器名（与上面完全一致才解锁确认按钮，防误操作）')
            : tt('image.typedImage', '镜像名（与上面完全一致才解锁确认按钮，防误操作）')}
        </span>
        <input
          class="field-input"
          autocomplete="off"
          placeholder={
            rule() === 'update'
              ? tt('image.typedContainerPlaceholder', '输入上面的容器名')
              : tt('image.typedImagePlaceholder', '输入上面的镜像名')
          }
          aria-label={tt('image.typedAria', '输入名称以确认操作')}
          value={props.images.typed()}
          onInput={(event) => props.images.setTyped(event.currentTarget.value)}
        />
      </label>
      <Show when={rule() === 'rmi'}>
        <label class="ctr-check">
          <input
            type="checkbox"
            checked={props.images.force()}
            onChange={(event) => props.images.setForce(event.currentTarget.checked)}
          />
          <span>
            {tt('image.force', '强制删除（镜像被容器占用时才需要，可能导致容器无法启动）')}
          </span>
        </label>
      </Show>
      <Show when={rule() === 'update'}>
        <label class="ctr-field">
          <span>{tt('image.memory', '内存上限（MiB，留空=不改；范围 6 MiB～1 TiB）')}</span>
          <input
            type="number"
            min="6"
            placeholder={tt('image.memoryPlaceholder', '如 512')}
            value={props.images.memory()}
            onInput={(event) => props.images.setMemory(event.currentTarget.value)}
          />
        </label>
        <label class="ctr-field">
          <span>{tt('image.cpus', 'CPU 核数（留空=不改；范围 0.01～1024）')}</span>
          <input
            type="number"
            min="0.01"
            step="0.01"
            placeholder={tt('image.cpusPlaceholder', '如 1.5')}
            value={props.images.cpus()}
            onInput={(event) => props.images.setCpus(event.currentTarget.value)}
          />
        </label>
        <p class="ctr-exec-hint">
          {tt('image.updateHint', '至少填一项；只改填了的那一项，另一项保持原样。')}
        </p>
      </Show>
      <Show when={props.images.msg()}>
        <p class="kore-modal-msg" role="alert">
          {props.images.msg()}
        </p>
      </Show>
    </Modal>
  )
}
