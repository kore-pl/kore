// 站点列表的单行：域名 + 真实生效状态 + 行内操作（管理 / 启停 / 状态 / 删除）。
// 状态值只来自插件返回（exists / test_ok / reloaded / site_dir_state），不把「写过了」当「生效了」。
import { Show, createSignal } from 'solid-js'
import { ConfirmDialog } from '../../components'
import type { ApiError } from '../../api/client'
import { toApiError } from '../../api/client'
import { site } from './api'
import { dirStateText, summarize } from './format'
import { tt } from './copy'
import { Chip, Flag } from './shared'
import type { SiteDeleteResult, SiteInfo, SiteStatusResult } from './types'

export interface SiteRowProps {
  site: SiteInfo
  onManage: (domain: string) => void
  onToggle: (site: SiteInfo) => void
  onDeleted: (domain: string, result: SiteDeleteResult) => void
  onError: (title: string, error: ApiError) => void
}

/** 站点列表行。 */
export default function SiteRow(props: SiteRowProps) {
  const [live, setLive] = createSignal<SiteStatusResult | null>(null)
  const [liveError, setLiveError] = createSignal<ApiError | null>(null)
  const [checking, setChecking] = createSignal(false)
  const [confirmOpen, setConfirmOpen] = createSignal(false)
  const [deleting, setDeleting] = createSignal(false)

  const domain = () => props.site.domain

  async function checkStatus() {
    setChecking(true)
    setLive(null)
    setLiveError(null)
    try {
      setLive(await site<SiteStatusResult>('status', { domain: domain() }))
    } catch (err) {
      setLiveError(toApiError(err))
    } finally {
      setChecking(false)
    }
  }

  async function doDelete() {
    setDeleting(true)
    try {
      const result = await site<SiteDeleteResult>('delete', { domain: domain() })
      setConfirmOpen(false)
      props.onDeleted(domain(), result)
    } catch (err) {
      setConfirmOpen(false)
      props.onError(`${tt('row.deleteFail', '删除失败')} · ${domain()}`, toApiError(err))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <li class={['sites-row', { 'is-off': !props.site.enabled }]} data-site={domain()}>
      <div class="sites-row-top">
        <button
          type="button"
          class="sites-domain mono"
          title={tt('row.openDetail', '打开站点详情')}
          onClick={() => props.onManage(domain())}
        >
          {domain()}
        </button>
        <div class="sites-row-badges">
          <Show when={!props.site.enabled}>
            <Chip
              tone="na"
              label={props.site.disabled ? tt('row.disabled', '已停用') : tt('row.notEnabled', '未启用')}
            />
          </Show>
          <Flag
            value={props.site.exists}
            yes={tt('row.vhostExists', 'vhost 存在')}
            no={tt('row.vhostMissing', 'vhost 缺失')}
          />
          <Flag
            value={props.site.test_ok}
            skipped={props.site.test_skipped}
            yes={tt('row.testOk', 'nginx -t 通过')}
            no={tt('row.testFail', 'nginx -t 失败')}
            detail={props.site.test_output}
          />
          <Flag
            value={props.site.reloaded}
            skipped={props.site.reload_skipped}
            yes={tt('row.loaded', '已加载')}
            no={tt('row.notLoaded', '未加载')}
          />
        </div>
      </div>

      <Show when={!props.site.test_ok && !props.site.test_skipped && props.site.test_output}>
        <p class="sites-row-why" title={props.site.test_output}>
          {summarize(props.site.test_output)}
        </p>
      </Show>

      <div class="sites-row-ops">
        <button type="button" class="btn is-sm" onClick={() => props.onManage(domain())}>
          {tt('row.manage', '管理')}
        </button>
        <Show when={props.site.exists || props.site.disabled}>
          <button type="button" class="btn btn-ghost is-sm" onClick={() => props.onToggle(props.site)}>
            {props.site.enabled ? tt('row.disable', '停用') : tt('row.enable', '启用')}
          </button>
        </Show>
        <button
          type="button"
          class="btn btn-ghost is-sm"
          disabled={checking()}
          onClick={() => void checkStatus()}
        >
          {checking() ? tt('row.checking', '检查中…') : tt('row.status', '状态')}
        </button>
        <button type="button" class="btn btn-ghost is-sm sites-danger" onClick={() => setConfirmOpen(true)}>
          {tt('row.delete', '删除')}
        </button>
      </div>

      <Show when={live() || liveError()}>
        <div class="sites-row-live" aria-live="polite">
          <Show when={liveError()}>
            {(error) => <span class="sites-row-live-error">{tt('row.checkFail', '检查失败：')}{error().message}</span>}
          </Show>
          <Show when={live()}>
            {(status) => (
              <>
                <Flag
                  value={status().test_passed}
                  skipped={status().test_skipped}
                  yes={tt('row.confOk', '配置通过')}
                  no={tt('row.confFail', '配置失败')}
                  detail={status().test_output}
                />
                <Chip
                  tone={
                    status().site_dir_state === 'present'
                      ? 'ok'
                      : status().site_dir_state === 'absent'
                        ? 'fail'
                        : 'na'
                  }
                  label={`${tt('row.dir', '目录')}${dirStateText(status().site_dir_state)}`}
                  title={status().site_dir_reason}
                />
                <Flag
                  value={status().loaded}
                  skipped={!status().load_checked}
                  yes={tt('row.loaded', '已加载')}
                  no={tt('row.notLoaded', '未加载')}
                />
              </>
            )}
          </Show>
        </div>
      </Show>

      <ConfirmDialog
        open={confirmOpen()}
        title={tt('row.deleteTitle', '删除站点')}
        message={tt(
          'row.deleteMsg',
          '将删除站点 {domain} 的托管 vhost 并 reload nginx；插件会先备份原 vhost。',
          { domain: domain() },
        )}
        detail={tt('row.deleteDetail', '站点目录与网站文件不会被删除；需要清理请到「文件」里手动处理。')}
        confirmText={tt('row.deleteConfirm', '确认删除')}
        tone="danger"
        busy={deleting()}
        onConfirm={() => void doDelete()}
        onCancel={() => setConfirmOpen(false)}
      />
    </li>
  )
}
