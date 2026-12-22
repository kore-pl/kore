// 伪静态（旧 web/site-edit.js 的「伪静态」+「自定义伪静态」两个面板）。
// 固定模板走 setRewrite / getRewrite；手写规则走 rewrite.set / rewrite.get / rewrite.remove。
// 保存失败时保留用户输入并把插件原文（含行号）显示在下方，不猜对错、不让人重打一遍。
import { For, Show, createSignal, onSettled } from 'solid-js'
import { Field } from '../../components'
import { site } from './api'
import { REWRITE_TEMPLATES, applyInfo } from './format'
import { tt } from './copy'
import { ActionNote, Panel, createActionStatus } from './shared'
import type {
  CustomRewriteGetResult,
  CustomRewriteRemoveResult,
  CustomRewriteSetResult,
  RewriteGetResult,
  RewriteSetResult,
} from './types'

export interface EditorRewriteProps {
  domain: string
  /** 当前模板（父级同时用它决定 PHP 面板是否显示）。 */
  template: string
  onTemplateChange: (template: string) => void
  onSaved: (message?: string) => void
}

/** 伪静态面板。 */
export default function EditorRewrite(props: EditorRewriteProps) {
  const [selected, setSelected] = createSignal(props.template || 'none')
  const [templateNote, setTemplateNote] = createSignal(tt('rewrite.currentLoading', '正在读取当前模板…'))
  const [customText, setCustomText] = createSignal('')
  const [customSaved, setCustomSaved] = createSignal('')
  const [customMeta, setCustomMeta] = createSignal(tt('rewrite.customLoading', '读取自定义规则中…'))
  const templateStatus = createActionStatus()
  const customStatus = createActionStatus()
  let disposed = false

  function paintCustom(r: CustomRewriteGetResult) {
    const saved = typeof r.text === 'string' ? r.text : ''
    setCustomSaved(saved)
    setCustomText(saved)
    const bits = [
      saved
        ? tt('rewrite.customEnabled', '已启用 {lines} 行', { lines: String(r.lines || 0) })
        : tt('rewrite.customNone', '当前未启用自定义规则'),
    ]
    if (r.vhost_path) {
      bits.push(
        tt('rewrite.customTarget', '落点 {path} 的内联受管块（WAF include 之后、root 之前）', {
          path: r.vhost_path,
        }),
      )
    }
    if (r.root_location) bits.push(tt('rewrite.customRootLocation', '规则自带 location /：默认静态处理已让位'))
    if (r.enabled === false) bits.push(tt('rewrite.customDisabled', '站点已停用，规则仍可编辑'))
    setCustomMeta(bits.join(' · '))
  }

  onSettled(() => {
    void site<RewriteGetResult>('getRewrite', { domain: props.domain }).then(
      (r) => {
        if (disposed) return
        const name = r.template || 'none'
        setSelected(name)
        props.onTemplateChange(name)
        setTemplateNote(
          tt('rewrite.current', '当前：{name}{disabled}', {
            name,
            disabled: r.enabled ? '' : tt('rewrite.currentDisabled', '（站点已停用，配置仍可读）'),
          }),
        )
      },
      (err) => {
        if (!disposed) setTemplateNote(tt('rewrite.getFail', 'getRewrite 读取失败：{msg}；下拉暂用 site.get 的值', { msg: err.message }))
      },
    )
    void site<CustomRewriteGetResult>('rewrite.get', { domain: props.domain }).then(
      (r) => {
        if (!disposed) paintCustom(r)
      },
      (err) => {
        if (!disposed) setCustomMeta(tt('rewrite.customGetFail', '自定义规则读取失败：{msg}；仍可在上面写好再保存', { msg: err.message }))
      },
    )
    return () => {
      disposed = true
    }
  })

  async function saveTemplate() {
    const result = await templateStatus.run(
      '设置伪静态',
      () => site<RewriteSetResult>('setRewrite', { domain: props.domain, template: selected() }),
      (r) =>
        `template=${r.template}${r.proxy_cleared ? tt('rewrite.proxyCleared', '；已自动清除反向代理（互斥）') : ''}${
          r.php_auto_enabled
            ? tt('rewrite.phpAuto', '；已自动启用 PHP {version}', { version: r.php_version || '' })
            : ''
        }${applyInfo(r)}`,
    )
    if (result) {
      props.onTemplateChange(selected())
      setTemplateNote(tt('rewrite.current', '当前：{name}', { name: selected() }))
      props.onSaved()
    }
  }

  async function saveCustom() {
    const text = customText()
    if (!text.replace(/\s+/g, '')) {
      customStatus.set(
        tt(
          'rewrite.emptyRules',
          '规则为空：要清空请点「清空规则」（空文本保存会被后端拒绝，避免把“没写”当成“已关闭”）',
        ),
        'error',
      )
      return
    }
    const result = await customStatus.run(
      '保存自定义伪静态',
      () => site<CustomRewriteSetResult>('rewrite.set', { domain: props.domain, text }),
      (r) =>
        tt('rewrite.savedLines', '{lines} 行', { lines: String(r.lines) }) +
        applyInfo(r) +
        (r.proxy_cleared ? tt('rewrite.proxyClearedShort', '；已自动清除反向代理（同槽位互斥）') : ''),
    )
    if (result) {
      paintCustom({
        domain: props.domain,
        vhost_path: result.vhost_path,
        text,
        lines: result.lines,
        bytes: result.bytes,
        present: true,
        enabled: true,
        root_location: result.root_location,
      })
      props.onSaved()
    }
  }

  async function removeCustom() {
    const result = await customStatus.run(
      '清空自定义伪静态',
      () => site<CustomRewriteRemoveResult>('rewrite.remove', { domain: props.domain }),
      (r) =>
        (r.removed
          ? tt('rewrite.removed', '已从 vhost 受管块移除自定义规则')
          : tt('rewrite.nothingToRemove', '本来就没有自定义规则')) +
        (r.changed ? '' : tt('rewrite.unchanged', '（vhost 未变更）')),
    )
    if (result) {
      setCustomSaved('')
      setCustomText('')
      setCustomMeta(tt('rewrite.customNone', '当前未启用自定义规则'))
      props.onSaved()
    }
  }

  return (
    <Panel title={tt('rewrite.title', '伪静态')} meta="setRewrite / getRewrite / rewrite.*">
      <form
        class="sites-form"
        onSubmit={(event) => {
          event.preventDefault()
          void saveTemplate()
        }}
      >
        <Field label={tt('rewrite.template', '模板（只允许固定枚举，不接受自定义片段）')}>
          {(control) => (
            <select
              {...control}
              class="field-input"
              value={selected()}
              onChange={(event) => {
                setSelected(event.currentTarget.value)
                // PHP 面板可见性随所选模板即时变化（旧版 syncPHPPanel 同口径）。
                props.onTemplateChange(event.currentTarget.value)
              }}
            >
              <For each={REWRITE_TEMPLATES}>{(name) => <option value={name}>{name}</option>}</For>
            </select>
          )}
        </Field>
        <p class="field-hint">{templateNote()}</p>
        <div class="sites-ops">
          <button type="submit" class="btn btn-primary" disabled={templateStatus.busy()}>
            {tt('rewrite.save', '保存伪静态')}
          </button>
        </div>
        <ActionNote status={templateStatus} />
      </form>

      <div class="sites-rewrite-custom">
        <span class="field-label">
          {tt('rewrite.customLabel', '自定义规则（可选：模板覆盖不到的手写伪静态）')}
        </span>
        <textarea
          class="field-input sites-textarea"
          rows={10}
          spellcheck={false}
          placeholder={'location = /old-path/ {\n    return 301 /new-path/;\n}\nlocation /news/ {\n    rewrite ^/news/(.*)$ /articles/$1.html last;\n}'}
          value={customText()}
          onInput={(event) => setCustomText(event.currentTarget.value)}
        />
        <p class="field-hint">{customMeta()}</p>
        <div class="sites-ops">
          <button
            type="button"
            class="btn btn-primary"
            disabled={customStatus.busy()}
            onClick={() => void saveCustom()}
          >
            {tt('rewrite.customSave', '保存规则')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            onClick={() => {
              setCustomText(customSaved())
              customStatus.set(
                customSaved()
                  ? tt('rewrite.reverted', '已恢复为上次保存的规则')
                  : tt('rewrite.revertedEmpty', '已恢复为空：当前没有自定义规则'),
              )
            }}
          >
            {tt('rewrite.revert', '撤销未保存修改')}
          </button>
          <button
            type="button"
            class="btn btn-ghost"
            disabled={customStatus.busy()}
            onClick={() => void removeCustom()}
          >
            {tt('rewrite.clear', '清空规则')}
          </button>
        </div>
        <ActionNote status={customStatus} />
        <Show when={customStatus.tone() === 'error'}>
          <p class="field-hint">
            {tt('rewrite.kept', '自定义伪静态未保存：vhost 已回滚到改动前，页面上的文字没有丢，改完可再存。')}
          </p>
        </Show>
      </div>
    </Panel>
  )
}
