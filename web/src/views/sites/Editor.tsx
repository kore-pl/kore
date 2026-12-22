// 站点 L2 配置编辑器外壳（旧 web/site-edit.js renderEditor）：
// 一个网格里放 SSL / 伪静态 / PHP / 反代 / 默认文档 / 重定向 / 启停，每块各自读数据、各自报状态。
// 伪静态模板信号提升到这里：PHP 面板只在 PHP 模板下显示。
import { Show, createSignal } from 'solid-js'
import { site } from './api'
import { applyInfo, isPhpTemplate } from './format'
import { tt } from './copy'
import { ActionNote, Panel, createActionStatus } from './shared'
import type { SiteGetResult, SiteToggleResult } from './types'
import EditorPhp from './EditorPhp'
import EditorRedirects from './EditorRedirects'
import EditorRewrite from './EditorRewrite'
import EditorSsl from './EditorSsl'
import { IndexSection, ProxySection } from './EditorProxyIndex'

export interface EditorProps {
  data: SiteGetResult
  onSaved: (message?: string) => void
}

/** 站点配置编辑器。 */
export default function Editor(props: EditorProps) {
  const [template, setTemplate] = createSignal(props.data.rewrite?.template || 'none')
  const status = createActionStatus()

  async function toggle() {
    const enabled = props.data.enabled
    const action = enabled ? 'disable' : 'enable'
    const label = enabled ? tt('power.disable', '停用站点') : tt('power.enable', '启用站点')
    const result = await status.run(label, () => site<SiteToggleResult>(action, { domain: props.data.domain }), (r) =>
      `enabled=${String(r.enabled)}${applyInfo(r)}`,
    )
    if (result) props.onSaved()
  }

  return (
    <section class="sites-editor" aria-label={tt('editor.aria', '站点配置')}>
      <header class="sites-editor-head">
        <h3 class="sites-detail-title">{tt('editor.title', '站点配置')}</h3>
        <p class="sites-detail-sub">
          {tt(
            'editor.sub',
            '所有写操作都会先做 nginx -t 校验，失败自动回滚；结果如实显示 applied / reloaded，不会把「已写盘」当成「已生效」。',
          )}
        </p>
      </header>
      <div class="sites-editor-grid">
        <EditorSsl domain={props.data.domain} ssl={props.data.ssl} onSaved={props.onSaved} />
        <EditorRewrite
          domain={props.data.domain}
          template={template()}
          onTemplateChange={setTemplate}
          onSaved={props.onSaved}
        />
        <Show when={isPhpTemplate(template())}>
          <EditorPhp domain={props.data.domain} onSaved={props.onSaved} />
        </Show>
        <ProxySection domain={props.data.domain} proxy={props.data.proxy} onSaved={props.onSaved} />
        <IndexSection domain={props.data.domain} index={props.data.index} onSaved={props.onSaved} />
        <EditorRedirects
          domain={props.data.domain}
          redirects={props.data.redirects}
          onSaved={props.onSaved}
        />
        <Panel title={tt('power.title', '站点启停')} meta="disable / enable">
          <p class="field-hint">
            {tt(
              'power.intro',
              '停用会把 vhost 内容备份到插件目录后摘掉 conf.d 片段，配置与备份全部保留；启用会把备份写回并重新 test / reload。',
            )}
          </p>
          <div class="sites-ops">
            <button
              type="button"
              class={props.data.enabled ? 'btn btn-ghost' : 'btn btn-primary'}
              disabled={status.busy()}
              onClick={() => void toggle()}
            >
              {props.data.enabled ? tt('power.disable', '停用站点') : tt('power.enable', '启用站点')}
            </button>
          </div>
          <ActionNote status={status} />
        </Panel>
      </div>
    </section>
  )
}
