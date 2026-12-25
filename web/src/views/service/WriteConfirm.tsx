// 写动作确认框：停止 / 重启 / 关自启先确认；关键服务再要求手动输入单元名。
// 通道未开放时如实说明「确认后仍会失败」，绝不把未执行渲染成成功。
import { Show } from 'solid-js'
import { Modal } from '../../components'
import { tt } from './api'
import type { WriteVerb } from './api'
import { VERB_LABEL } from './useService'
import type { ServiceController } from './useService'

/** 每个写动作的影响说明（白话，不用内部术语）。 */
function describe(verb: WriteVerb): string {
  switch (verb) {
    case 'stop':
      return tt('confirm.stop', '停止后该服务不再对外提供能力，依赖它的站点与应用可能立刻报错。')
    case 'restart':
      return tt('confirm.restart', '重启会短暂中断服务，正在处理的请求可能失败。')
    case 'disable':
      return tt('confirm.disable', '关闭自启后，下次开机不会自动拉起该服务。')
    case 'enable':
      return tt('confirm.enable', '开启自启后，下次开机会自动拉起该服务。')
    case 'start':
      return tt('confirm.start', '启动会立即拉起该服务并开始对外提供能力。')
    case 'reload':
      return tt('confirm.reload', '重载会重新读取配置，不中断服务；配置有误时可能失败。')
    default:
      return tt('confirm.generic', '该操作会改变服务的运行状态。')
  }
}

export default function WriteConfirm(props: { c: ServiceController }) {
  const c = props.c
  const state = () => c.confirm()
  const title = () => {
    const current = state()
    return current ? `确认${VERB_LABEL[current.verb]} ${current.unit}？` : tt('confirm.title', '确认操作')
  }
  const canSubmit = () => {
    const current = state()
    if (!current || c.writeBusy()) return false
    if (current.needType) return c.confirmInput().trim() === current.unit
    return true
  }

  return (
    <Modal
      open={Boolean(state())}
      title={title()}
      size="sm"
      closeOnMask={!c.writeBusy()}
      closeOnEsc={!c.writeBusy()}
      onClose={() => c.closeConfirm()}
      footer={
        <>
          <button type="button" class="btn" disabled={c.writeBusy()} onClick={() => c.closeConfirm()}>
            {tt('confirm.cancel', '取消')}
          </button>
          <button
            type="button"
            class="btn kore-btn-danger"
            disabled={!canSubmit()}
            onClick={() => c.submitConfirm()}
          >
            {c.writeBusy()
              ? tt('confirm.busy', '处理中…')
              : tt('confirm.ok', '确认{label}', { label: state() ? VERB_LABEL[state()!.verb] : '' })}
          </button>
        </>
      }
    >
      <Show when={state()}>
        {(current) => (
          <>
            <Show when={current().protection?.protected}>
              <div class="svc-guard">
                <b>{tt('confirm.protected', '这是关键服务：')}</b>
                <span>{current().protection?.reason}</span>
                <span>
                  {' '}
                  {tt(
                    'confirm.protectedAck',
                    '确认后将以二次确认标记提交；后端会拒绝未确认的关键服务操作。',
                  )}
                </span>
              </div>
            </Show>
            <p class="kore-modal-text">{describe(current().verb)}</p>
            <Show when={current().needType}>
              <p class="svc-desc">
                {tt('confirm.typeTip', '为避免误操作，请手动输入服务名 {unit} 确认：', {
                  unit: current().unit,
                })}
              </p>
              <input
                class="svc-dialog-input"
                type="text"
                aria-label={tt('confirm.typeAria', '输入服务名确认')}
                placeholder={current().unit}
                value={c.confirmInput()}
                onInput={(event) => c.setConfirmInput(event.currentTarget.value)}
              />
            </Show>
            <div class="svc-guard svc-guard-warn">
              <b>{tt('confirm.warnTitle', '注意：')}</b>
              <span>
                {c.writeBlocked()
                  ? tt(
                      'confirm.warnBlocked',
                      '当前无法执行启停（需要宿主 root 权限，受控提权通道未开放 systemctl 写动词）。确认后请求会被明确拒绝并展示原因，不会真正执行。',
                    )
                  : tt('confirm.warnOk', '该操作会立即执行并记入操作审计。')}
              </span>
            </div>
            <Show when={c.confirmMsg()}>
              <div class="svc-err" role="alert">
                {c.confirmMsg()}
              </div>
            </Show>
          </>
        )}
      </Show>
    </Modal>
  )
}
