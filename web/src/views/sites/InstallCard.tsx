// 站点插件缺失 / 未启用时的可操作空态：一键安装（商店索引 → 安装 → 启用）或去商店。
// 只用既有内核 API（/api/v1/store/plugins、/store/install、/plugins/{id}/enable），不改后端。
import { Show, createSignal } from 'solid-js'
import { EmptyState } from '../../components'
import {
  FILE_PLUGIN_ID,
  SITE_PLUGIN_ID,
  enablePlugin,
  errText,
  findStoreEntry,
  installStorePlugin,
  siteHint,
} from './api'
import { tt } from './copy'

export interface InstallCardProps {
  /** missing：未安装；disabled：已装未启用；unknown：还在确认。 */
  state: 'unknown' | 'missing' | 'disabled'
  /** 安装 / 启用成功后由父视图重新探测。 */
  onInstalled: () => void
  setStatus: (text: string, tone?: 'muted' | 'ok' | 'error') => void
}

/** 缺插件卡片。 */
export default function InstallCard(props: InstallCardProps) {
  const [busy, setBusy] = createSignal(false)
  const [withFile, setWithFile] = createSignal(true)
  const [message, setMessage] = createSignal('')
  const [tone, setTone] = createSignal<'muted' | 'ok' | 'error'>('muted')

  function say(text: string, next: 'muted' | 'ok' | 'error' = 'muted') {
    setMessage(text)
    setTone(next)
  }

  async function install() {
    setBusy(true)
    say(tt('install.readingIndex', '正在读取商店索引…'))
    try {
      const entry = await findStoreEntry(SITE_PLUGIN_ID)
      if (!entry) throw new Error(tt('install.notInIndex', '商店索引里没有站点插件，请到软件商店刷新索引后重试'))
      const mb = Math.max(1, Math.round((entry.size_bytes ?? 0) / 1024 / 1024))
      say(tt('install.installing', '正在安装站点插件 v{version}（首次约 {size} MB，需要联网）…', {
        version: entry.version,
        size: String(mb),
      }))
      await installStorePlugin(entry)
      if (withFile()) {
        say(tt('install.installingFile', '站点插件已装好，正在安装文件管理插件…'))
        const fileEntry = await findStoreEntry(FILE_PLUGIN_ID).catch(() => null)
        if (fileEntry) await installStorePlugin(fileEntry)
      }
      say(tt('install.enabling', '正在启用站点插件…'))
      await enablePlugin(SITE_PLUGIN_ID)
      if (withFile()) await enablePlugin(FILE_PLUGIN_ID).catch(() => undefined)
      say(tt('install.done', '站点插件已装好，填个域名就能建站。'), 'ok')
      props.setStatus(
        tt('install.doneStatus', '站点插件已装好：在上面填域名 → 点「一键创建站点」，几秒就能建好第一个站点'),
        'ok',
      )
      props.onInstalled()
    } catch (err) {
      const text = errText(err)
      // 已装过按成功处理：这里不做覆盖重装（重装会重置插件配置）。
      if (/已安装|已存在|E_CONFLICT/.test(text)) {
        say(tt('install.already', '站点插件已经装好了，填个域名就能建站。'), 'ok')
        props.onInstalled()
      } else {
        say(`${tt('install.failed', '安装没完成：')}${text} ${siteHint(err)}`, 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Show when={props.state === 'missing'}>
        <section class="panel sites-install-card">
          <div class="panel-head sites-panel-head">
            <span class="panel-title">{tt('install.title', '还差一步：装好「站点」插件就能建站')}</span>
            <span class="panel-meta">{tt('install.meta', '内核不自带 Web 服务，装完才有网站管理')}</span>
          </div>
          <div class="sites-install-body">
            <p class="sites-install-text">
              {tt(
                'install.text',
                'Kore 内核本身不带 Web 服务。装好站点插件后，在上面填一个域名、点一次，就能建好第一个站点（用本机 nginx 直接生效）。',
              )}
            </p>
            <label class="field field-check">
              <input
                class="files-checkbox"
                type="checkbox"
                checked={withFile()}
                onChange={(event) => setWithFile(event.currentTarget.checked)}
              />
              <span>
                {tt('install.withFile', '同时安装文件管理插件（用来自动创建站点目录和默认首页，建议保留）')}
              </span>
            </label>
            <div class="sites-ops">
              <button
                type="button"
                class="btn btn-primary"
                disabled={busy()}
                onClick={() => void install()}
              >
                {busy() ? tt('install.busy', '正在安装…') : tt('install.action', '一键安装站点插件')}
              </button>
              <a class="btn btn-ghost" href="#/store/store">
                {tt('install.toStore', '去软件商店自己挑')}
              </a>
            </div>
            <Show when={message()}>
              <p
                role="status"
                class={[
                  'sites-install-status',
                  { 'is-ok': tone() === 'ok', 'is-error': tone() === 'error' },
                ]}
              >
                {message()}
              </p>
            </Show>
          </div>
        </section>
      </Show>

      <Show when={props.state === 'disabled'}>
        <EmptyState
          title={tt('install.disabledTitle', '站点插件已安装，但还没有启用')}
          description={tt(
            'install.disabledDesc',
            '到「软件商店 → 插件管理」启用它，再回到本页就能建站与管理站点。',
          )}
          actionText={tt('install.disabledAction', '去插件管理')}
          href="#/store/plugins"
        />
      </Show>

      <Show when={props.state === 'unknown'}>
        <p class="muted sites-install-status" role="status">
          {tt('install.checking', '正在确认站点插件状态…')}
        </p>
      </Show>
    </>
  )
}
