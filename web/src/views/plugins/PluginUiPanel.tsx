// 插件 UI 沙箱桥（裁决 40 / 41，ADR-0040 未来方案的现有实现）：
// 插件 UI 不进主壳 realm，iframe 用 sandbox="allow-scripts" + srcdoc（origin 为 opaque 'null'），
// 子帧只能经 postMessage 请求主壳代为调用**已授予能力**内的插件方法。
// 管理 API（/api/v1/plugins/* 等）永不进白名单；服务端 bus 的能力校验才是权威，本桥只是兜底。
// 当前没有插件声明 web 段时整个面板不渲染（与旧版 hasPluginWebUi 判据一致）。
import { For, Show, createMemo, createSignal, onSettled } from 'solid-js'
import { invoke, toApiError } from '../../api/client'
import type { PluginStatus } from './types'

/** 业务方法语法：单段、点分多段，或插件协议标准 <plugin-id>:<action>。 */
const METHOD_RE = /^[a-z][a-z0-9_-]*(?:(?:\.|:)[a-z][a-z0-9_-]*)*$/
/** 管理面形态一律拒绝：路径式 /api/...、plugins 段、生命周期动词。 */
const ADMIN_RE =
  /^\/?(?:api(?:\/v\d+)?\/)?plugins(?:\/|$)|^\/?api\/|(?:^|[.:/])(?:enable|disable|install|uninstall|upgrade|remove)(?:$|[.:/])/i

interface InvokeErrorBody {
  code: string
  message: string
  detail?: string
  hint?: string
}

function newSessionId(): string {
  const bytes = new Uint8Array(16)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  return `kore-s-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** <plugin-id>:<action> / <plugin-id>.<action> → 所需能力；方法不属于该插件时返回 null。 */
function requiredCapability(pluginId: string, method: string): string | null {
  const separator = method.includes(':') ? ':' : '.'
  const parts = method.split(separator)
  if (parts.length !== 2 || parts[0] !== pluginId) return null
  return `${pluginId}:${parts[1]}`
}

/** 白名单 + 拒绝分支：只转发本插件的方法，且必须命中已授予能力。 */
function methodAllowed(pluginId: string, method: string, granted: string[]): boolean {
  if (typeof method !== 'string' || !METHOD_RE.test(method)) return false
  if (ADMIN_RE.test(method)) return false
  if (method.startsWith('kore.')) return false // 协议保留方法不对桥开放
  const capability = requiredCapability(pluginId, method)
  if (!capability) return false
  const wildcard = `${pluginId}:*`
  return granted.some((item) => item === capability || item === wildcard)
}

/** 用于演示按钮的第一个已授予能力（不含通配）。 */
function capabilityForDisplay(pluginId: string, granted: string[]): string {
  for (const value of granted) {
    const parts = value.split(':')
    if (parts.length === 2 && parts[0] === pluginId && parts[1] !== '*') return value
  }
  return ''
}

/** srcdoc 内的 RPC shim：只暴露 window.kore.invoke(method, params)。 */
function srcdocFor(sessionId: string, demoMethod: string): string {
  const sid = JSON.stringify(sessionId)
  const method = JSON.stringify(demoMethod)
  return [
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>plugin ui</title>',
    '<style>body{font:13px system-ui,sans-serif;padding:16px;margin:0;color:CanvasText}' +
      'button{min-height:44px;min-width:44px}#kore-out{margin-top:12px;word-break:break-word}</style>',
    '</head><body>',
    '<div>插件 UI 沙箱容器（独立 origin 边界模拟）</div>',
    `<button id="kore-probe" type="button">调用 ${demoMethod || '（未授予可展示的方法）'}</button>`,
    '<div id="kore-out" role="status"></div>',
    '<script>(function(){',
    `var SID=${sid};var seq=0;var pending={};`,
    'window.kore={',
    'invoke:function(m,p){return new Promise(function(resolve,reject){',
    'var reqId="req-"+(++seq);pending[reqId]={resolve:resolve,reject:reject};',
    'var payload=(p===undefined||p===null)?{}:p;',
    'parent.postMessage({type:"kore:invoke",kind:"kore.invoke",sessionId:SID,reqId:reqId,req_id:reqId,method:m,params:payload,params_json:JSON.stringify(payload)},"*");',
    '});},',
    'onEvent:function(topic,fn){return function(){};}',
    '};',
    'window.addEventListener("message",function(ev){',
    'var d=ev.data;if(!d||typeof d!=="object")return;',
    'if(d.type!=="kore:response"&&d.kind!=="kore.result")return;',
    'var id=d.reqId||d.req_id;var p=pending[id];if(!p)return;delete pending[id];',
    'if(d.ok){p.resolve(d.result!==undefined?d.result:(d.result_json?JSON.parse(d.result_json):{}));}',
    'else{p.reject(new Error(d.error&&d.error.message?d.error.message:"invoke failed"));}',
    '});',
    'var probe=document.getElementById("kore-probe");',
    'probe.addEventListener("click",function(){',
    `window.kore.invoke(${method},{}).then(function(r){`,
    'document.getElementById("kore-out").textContent="OK "+JSON.stringify(r);',
    '},function(e){document.getElementById("kore-out").textContent="ERR "+e.message;});',
    '});',
    '})();</script>',
    '</body></html>',
  ].join('\n')
}

/** 单个插件 UI 卡片：拥有自己的 iframe 会话、message 监听与清理。 */
function PluginUiCard(props: { plugin: PluginStatus }) {
  const [visible, setVisible] = createSignal(true)
  const sessionId = newSessionId()
  let frame: HTMLIFrameElement | undefined

  const granted = (): string[] => {
    const values = props.plugin.granted_capabilities
    return Array.isArray(values) ? values : []
  }
  const demoMethod = () => capabilityForDisplay(props.plugin.id, granted())
  const name = () => props.plugin.name || props.plugin.id

  function reply(
    reqId: string,
    ok: boolean,
    result?: unknown,
    error?: InvokeErrorBody,
  ): void {
    const target = frame?.contentWindow
    if (!target) return
    // 双写兼容：派发单 type/kore:response + FRONTEND §4.3 kind/kore.result。
    const body: Record<string, unknown> = {
      type: 'kore:response',
      kind: 'kore.result',
      reqId,
      req_id: reqId,
      ok,
    }
    if (ok) {
      body.result = result === undefined ? {} : result
      body.result_json = JSON.stringify(body.result)
    } else {
      body.error = error ?? { code: 'E_INVOKE', message: '调用失败' }
    }
    target.postMessage(body, '*')
  }

  async function handleInvoke(
    reqId: string,
    method: string,
    params: Record<string, unknown>,
  ): Promise<void> {
    if (!methodAllowed(props.plugin.id, method, granted())) {
      reply(reqId, false, undefined, {
        code: 'E_UNAUTHORIZED',
        message: `方法 ${method} 不在桥白名单或未授予能力`,
      })
      return
    }
    // 完整限定名 → 动作段：echo:ping / echo.ping 都转发为 echo.ping。
    const action = method.slice(props.plugin.id.length + 1)
    try {
      const result = await invoke(props.plugin.id, action, params)
      reply(reqId, true, result)
    } catch (err) {
      const apiError = toApiError(err)
      reply(reqId, false, undefined, {
        code: apiError.code,
        message: apiError.message,
        detail:
          typeof apiError.detail === 'string'
            ? apiError.detail
            : apiError.detail === undefined
              ? ''
              : JSON.stringify(apiError.detail),
        hint: apiError.hint ?? '',
      })
    }
  }

  function onMessage(event: MessageEvent): void {
    if (!visible()) return
    const data: unknown = event.data
    if (!data || typeof data !== 'object') return
    const payload = data as Record<string, unknown>
    if (payload.type !== 'kore:invoke' && payload.kind !== 'kore.invoke') return
    if (payload.sessionId !== sessionId) return
    if (!frame || event.source !== frame.contentWindow) return
    // srcdoc 的 origin 是 opaque 'null'；生产环境独立 origin 时必须精确相等。
    if (event.origin !== 'null') return
    const reqId = String(payload.reqId ?? payload.req_id ?? '')
    if (!reqId) return
    let params: unknown = payload.params
    if (params === undefined && typeof payload.params_json === 'string') {
      try {
        params = JSON.parse(payload.params_json)
      } catch {
        params = {}
      }
    }
    const body = params && typeof params === 'object' ? (params as Record<string, unknown>) : {}
    void handleInvoke(reqId, String(payload.method ?? ''), body)
  }

  onSettled(() => {
    window.addEventListener('message', onMessage, false)
    return () => window.removeEventListener('message', onMessage, false)
  })

  return (
    <Show when={visible()}>
      <div class="plugin-ui-card">
        <div class="plugin-ui-title">
          {name()} · {props.plugin.id}
        </div>
        <iframe
          ref={(el) => {
            frame = el
          }}
          class="plugin-frame"
          sandbox="allow-scripts"
          title={`插件 UI · ${props.plugin.id}`}
          srcdoc={srcdocFor(sessionId, demoMethod())}
        />
        <button
          type="button"
          class="plugin-ui-close"
          onClick={() => setVisible(false)}
        >
          卸载 UI
        </button>
      </div>
    </Show>
  )
}

/** 插件 UI 面板：只有 enabled 且声明了 web.entry 的插件才建帧（fail-closed）。 */
export default function PluginUiPanel(props: { plugins: PluginStatus[] }) {
  const items = createMemo(() =>
    props.plugins.filter(
      (plugin) => plugin.enabled === true && plugin.web && typeof plugin.web.entry === 'string',
    ),
  )
  return (
    <Show when={items().length > 0}>
      <section class="panel plugins-ui-panel">
        <div class="panel-head">
          <span class="panel-title">插件 UI（独立沙箱）</span>
        </div>
        <div class="plugin-ui-list">
          <For each={items()}>{(plugin) => <PluginUiCard plugin={plugin} />}</For>
        </div>
        <p class="plugins-ui-note">
          插件界面在独立沙箱里运行，只能调用它已被授予的方法；卸载 UI 不影响插件本身。
        </p>
      </section>
    </Show>
  )
}
