// 终端视图的辅助面板：输入历史 / 快捷命令 / 文件传输 / 搜索回看 / 操作习惯 / 会话恢复。
// 每个面板自包含状态，只通过 props 回连主视图（发命令、填输入框、跳行、状态提示）。
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import { invoke, toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import { ErrorState } from '../../components'
import { fmtClock, fmtSize, historyCommand, historyText } from './codec'
import type { HistoryResult, SessionInfo } from './types'

type Say = (text: string, tone?: 'muted' | 'ok' | 'fail') => void

/* ===== 输入历史（terminal.history / terminal.history.clear）===== */

/** 输入历史面板：最近敲过的命令、搜索、填入输入框、两段式清空。 */
export function HistoryPanel(props: { onFill: (cmd: string) => void; onClose: () => void }) {
  const [data, setData] = createSignal<HistoryResult | null>(null)
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<ApiError | null>(null)
  const [query, setQuery] = createSignal('')
  const [armed, setArmed] = createSignal(false)
  const [message, setMessage] = createSignal('')

  async function load(): Promise<void> {
    setLoading(true)
    setError(null)
    try {
      setData(await invoke<HistoryResult>('terminal', 'history', { limit: 50 }))
    } catch (err) {
      setError(toApiError(err))
    } finally {
      setLoading(false)
    }
  }

  async function clear(): Promise<void> {
    if (!armed()) {
      setArmed(true)
      return
    }
    setArmed(false)
    try {
      const r = await invoke<{ cleared_sessions: number; cleared_entries: number }>('terminal', 'history.clear', {})
      setMessage(`已清空 ${r.cleared_entries || 0} 条输入（${r.cleared_sessions || 0} 个会话）`)
      await load()
    } catch (err) {
      setError(toApiError(err))
    }
  }

  const shown = createMemo(() => {
    const d = data()
    if (!d) return []
    const q = query().trim().toLowerCase()
    return (d.entries || [])
      .slice()
      .reverse()
      .filter((e) => !q || historyText(e.data).toLowerCase().includes(q))
  })

  onSettled(() => {
    void load()
  })

  return (
    <div class="term-panel term-panel-hist" aria-label="输入历史">
      <div class="term-panel-head">
        <span class="term-panel-title">输入历史</span>
        <span class="term-hint">
          {data() ? `${data()!.count || 0} 条 · 最多保留 ${data()!.max_entries ?? '—'} 条` : '最近敲过的命令'}
        </span>
        <span class="term-panel-ops">
          <button type="button" class="btn btn-ghost" onClick={() => void load()}>
            刷新
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => void clear()}>
            {armed() ? '确认清空？' : '清空历史'}
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            收起
          </button>
        </span>
      </div>
      <input
        class="term-input-text"
        type="search"
        placeholder="搜索历史命令（输入即筛选）"
        aria-label="搜索历史命令"
        value={query()}
        onInput={(ev) => setQuery(ev.currentTarget.value)}
      />
      <Show when={armed()}>
        <p class="term-hint">再点一次「确认清空？」删除全部输入历史；点「收起」放弃。</p>
      </Show>
      <Show when={message()}>
        <p class="term-ok term-hint" role="status">
          {message()}
        </p>
      </Show>
      <Show when={error()}>
        <ErrorState
          compact
          title="输入历史读取失败"
          message={error()!.message}
          hint="点「刷新」重试；反复失败请到「日志」页查看插件日志。"
          code={error()!.code}
          onRetry={() => void load()}
        />
      </Show>
      <Show when={!error() && loading()}>
        <p class="term-hint">正在读取…</p>
      </Show>
      <Show when={!error() && !loading() && data()?.enabled === false}>
        <p class="term-hint">输入历史在插件侧已关闭，这里不会有记录。</p>
      </Show>
      <Show when={!error() && !loading() && data()?.storage_error}>
        <p class="term-fail term-hint">历史存储异常（{data()!.storage_error}）：记录可能不全，可点「清空历史」重置。</p>
      </Show>
      <Show when={!error() && !loading() && data() && shown().length === 0}>
        <p class="term-hint">
          {query().trim() ? '没有匹配的历史命令：换个关键词，或点「清空历史」重置。' : '还没有输入历史：在终端里敲几条命令就有了。'}
        </p>
      </Show>
      <div class="term-list">
        <For each={shown()}>
          {(entry) => (
            <div class="term-hist-item">
              <span class="term-hist-at">{fmtClock(entry.at)}</span>
              <span class="term-hist-text">
                {historyText(entry.data)}
                {entry.truncated ? '（太长已截断）' : ''}
              </span>
              <span class="term-item-ops">
                <button
                  type="button"
                  class="btn btn-ghost"
                  title="只填入输入框，不会自动执行"
                  onClick={() => props.onFill(historyCommand(entry.data))}
                >
                  填入
                </button>
              </span>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}

/* ===== 快捷命令片段（内置几条 + 自定义存本机浏览器）===== */

interface Snip {
  name: string
  cmd: string
}

const SNIP_KEY = 'kore.terminal.snippets'
const BUILTIN_SNIPS: Snip[] = [
  { name: '看磁盘占用', cmd: 'df -h' },
  { name: '看内存占用', cmd: 'free -h' },
  { name: '看运行中的服务', cmd: 'systemctl list-units --type=service --state=running --no-pager | head -n 20' },
  { name: '看端口占用', cmd: 'ss -tulpn' },
]

function loadSnips(): Snip[] {
  try {
    const arr: unknown = JSON.parse(localStorage.getItem(SNIP_KEY) || '[]')
    if (!Array.isArray(arr)) return []
    return arr.filter(
      (x): x is Snip =>
        !!x && typeof x === 'object' && typeof (x as Snip).name === 'string' && typeof (x as Snip).cmd === 'string' && !!(x as Snip).cmd.replace(/\s+/g, ''),
    )
  } catch {
    return []
  }
}

function saveSnips(list: Snip[]): boolean {
  try {
    localStorage.setItem(SNIP_KEY, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}

function snippetShort(cmd: string): string {
  return cmd.length > 40 ? cmd.slice(0, 40) + '…' : cmd
}

/** 快捷命令面板：执行 / 填入 / 保存 / 两段式删除；内置片段不可删。 */
export function SnippetsPanel(props: { onRun: (cmd: string) => void; onFill: (cmd: string) => void; say: Say; onClose: () => void }) {
  const [mine, setMine] = createSignal<Snip[]>(loadSnips())
  const [name, setName] = createSignal('')
  const [cmd, setCmd] = createSignal('')
  const [armed, setArmed] = createSignal('')

  function reload(): void {
    setMine(loadSnips())
  }

  function save(): void {
    const command = cmd().replace(/\s+$/, '')
    if (!command.replace(/\s+/g, '')) {
      props.say('请先填写要保存的命令（例如 df -h），再点「保存片段」', 'fail')
      return
    }
    if (command.length > 2000) {
      props.say('命令太长（超过 2000 字），请拆成几条短的再保存', 'fail')
      return
    }
    const list = loadSnips()
    if (list.some((x) => x.cmd === command)) {
      props.say('这条命令已经在片段里了，请换个名字或直接点「执行」', 'fail')
      return
    }
    list.push({ name: name().trim() || snippetShort(command), cmd: command })
    if (!saveSnips(list)) {
      props.say('浏览器不允许保存片段（可能是隐私模式），本次仍可使用但刷新后会丢', 'fail')
      return
    }
    setName('')
    setCmd('')
    reload()
    props.say('片段已保存', 'ok')
  }

  function remove(snip: Snip): void {
    if (armed() !== snip.cmd) {
      setArmed(snip.cmd)
      props.say('再点一次「确认删除？」就从片段里移除这条命令', 'ok')
      return
    }
    setArmed('')
    if (saveSnips(loadSnips().filter((x) => x.cmd !== snip.cmd))) {
      reload()
      props.say(`已删除片段「${snip.name}」`, 'ok')
    }
  }

  function row(snip: Snip, builtin: boolean) {
    return (
      <div class="term-item">
        <div class="term-item-main">
          <span class="term-item-name">
            {snip.name}
            {builtin ? '（内置）' : ''}
          </span>
          <span class="term-item-cmd" title={snip.cmd}>
            {snip.cmd}
          </span>
        </div>
        <span class="term-item-ops">
          <button type="button" class="btn btn-ghost" title="把这条命令发到当前终端并回车" onClick={() => props.onRun(snip.cmd)}>
            执行
          </button>
          <button type="button" class="btn btn-ghost" title="只放进输入框，不会自动执行" onClick={() => props.onFill(snip.cmd)}>
            填入
          </button>
          <Show when={!builtin}>
            <button type="button" class="btn btn-ghost" onClick={() => remove(snip)}>
              {armed() === snip.cmd ? '确认删除？' : '删除'}
            </button>
          </Show>
        </span>
      </div>
    )
  }

  return (
    <div class="term-panel" aria-label="快捷命令">
      <div class="term-panel-head">
        <span class="term-panel-title">快捷命令</span>
        <span class="term-hint">「执行」直接发到当前会话，「填入」只放进输入框</span>
        <span class="term-panel-ops">
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            收起
          </button>
        </span>
      </div>
      <div class="term-fld">
        <input class="term-input-text" type="text" placeholder="名称（可留空）" aria-label="片段名称" value={name()} onInput={(ev) => setName(ev.currentTarget.value)} />
        <input
          class="term-input-text"
          type="text"
          placeholder="命令，例如 df -h"
          aria-label="片段命令"
          value={cmd()}
          onInput={(ev) => setCmd(ev.currentTarget.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault()
              save()
            }
          }}
        />
        <button type="button" class="btn" onClick={() => save()}>
          保存片段
        </button>
      </div>
      <p class="term-hint">片段只保存在这台电脑的浏览器里，不会上传服务器；内置的几条删不掉。</p>
      <div class="term-list">
        <Show when={mine().length === 0}>
          <p class="term-hint">还没有自定义片段：把常敲的命令填在上面一行，点「保存片段」。</p>
        </Show>
        <For each={mine()}>{(snip) => row(snip, false)}</For>
      </div>
      <div class="term-panel-head term-panel-subhead">内置常用</div>
      <div class="term-list">
        <For each={BUILTIN_SNIPS}>{(snip) => row(snip, true)}</For>
      </div>
    </div>
  )
}

/* ===== 文件传输（file 插件既有方法；大文件分块 + 断点续传 + 进度）===== */

const XFER_INLINE_MAX = 4 * 1024 * 1024 // 单帧约可承载 5.95 MiB（base64 膨胀 4/3），4 MiB 留余量
const XFER_CHUNK = 4 * 1024 * 1024
const XFER_DIR_KEY = 'kore.terminal.uploadDir'

interface XferItem {
  id: number
  name: string
  size: number
  sent: number
  state: 'wait' | 'run' | 'ok' | 'fail'
  msg: string
}

interface ResumeItem {
  file: File
  dir: string
  id: number
}

interface UploadStatus {
  received?: number
  exists?: boolean
}

function loadDir(): string {
  try {
    return localStorage.getItem(XFER_DIR_KEY) || '/tmp'
  } catch {
    return '/tmp'
  }
}

function saveDir(v: string): void {
  try {
    localStorage.setItem(XFER_DIR_KEY, v)
  } catch {
    // 隐私模式：本次仍生效
  }
}

// file 插件的路径口径是「配置根目录内的相对路径」（默认根是整机 /），
// 所以把用户习惯的绝对路径前导 / 去掉：默认根下 /tmp 与 tmp 等价。
function toPluginPath(raw: string): string {
  const p = String(raw || '').trim()
  if (!p || p === '/') return '.'
  const trimmed = p.replace(/^\/+/, '').replace(/\/+$/, '')
  return trimmed || '.'
}

function joinPath(dir: string, name: string): string {
  return dir === '.' ? name : dir + '/' + name
}

function dispPath(p: string): string {
  return p.charAt(0) === '/' ? p : '/' + p
}

function errText(err: ApiError): string {
  return (err.code ? '[' + err.code + '] ' : '') + (err.message || '未知错误')
}

// 传输失败的「怎么办」：把插件的高频报错翻成下一步动作，而不是只甩错误码。
function xferHint(err: ApiError): string {
  const m = String(err.message || '')
  if (m.includes('目标目录不存在')) return '。怎么办：先在上方终端里 mkdir -p 建好这个目录，或换一个已有目录'
  if (m.includes('相对路径')) return '。怎么办：路径按「文件管理」页的根目录算，去掉开头的 / 再试（例如 tmp）'
  if (err.code === 'E_NOTFOUND') return '。怎么办：确认路径拼写正确，或先在终端里 ls 看一下'
  if (err.code === 'E_NEED_ROOT') return '。怎么办：这个目录需要更高权限，换一个有写权限的目录'
  return '。可点「从断点续传」接着传'
}

function readSlice(file: File, start: number, end: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result || '')
      const comma = text.indexOf(',')
      resolve(comma >= 0 ? text.slice(comma + 1) : text)
    }
    reader.onerror = () => reject(new Error(`读取本机文件失败：${file.name}（${fmtSize(start)}–${fmtSize(end)}）`))
    reader.readAsDataURL(file.slice(start, end))
  })
}

/** 文件传输面板：上传（分块 / 断点续传）、下载、拖拽文件入口。 */
export function TransferPanel(props: {
  available: boolean
  files: File[] | null
  onFilesConsumed: () => void
  say: Say
  onClose: () => void
}) {
  const [items, setItems] = createSignal<XferItem[]>([])
  const [dir, setDir] = createSignal(loadDir())
  const [overwrite, setOverwrite] = createSignal(true)
  const [busy, setBusy] = createSignal(false)
  const [downloadPath, setDownloadPath] = createSignal('')
  let resume: ResumeItem[] = []
  let seq = 0
  let fileInput: HTMLInputElement | undefined

  function updateItem(id: number, patch: Partial<XferItem>): void {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)))
  }

  function pct(item: XferItem): number {
    if (item.state === 'ok') return 100
    return item.size ? Math.floor((item.sent * 100) / item.size) : 0
  }

  function dirValue(): string {
    const d = dir().trim() || '/tmp'
    if (d.includes('..')) {
      props.say('路径里不能有 .. 段，请填一个具体目录（例如 /tmp）', 'fail')
      return ''
    }
    return toPluginPath(d)
  }

  async function chunkLoop(file: File, target: string, start: number, id: number): Promise<void> {
    let offset = start
    while (offset < file.size) {
      const end = Math.min(offset + XFER_CHUNK, file.size)
      updateItem(id, { sent: offset, msg: `已上传 ${fmtSize(offset)} / ${fmtSize(file.size)}` })
      const b64 = await readSlice(file, offset, end)
      const res = await invoke<{ received?: number }>('file', 'uploadChunk', {
        path: target,
        offset,
        data_base64: b64,
        total_size: file.size,
      })
      const next = res && typeof res.received === 'number' ? res.received : end
      if (next <= offset) {
        // 服务端没前进：以 uploadStatus 的权威字节为准，绝不本地硬推（会跳空冲突）。
        try {
          const st = await invoke<UploadStatus>('file', 'uploadStatus', { path: target })
          offset = st && typeof st.received === 'number' && st.received > offset ? st.received : end
        } catch {
          offset = end
        }
      } else {
        offset = next
      }
    }
    updateItem(id, { sent: file.size })
  }

  async function uploadFile(file: File, targetDir: string, id: number, ow: boolean): Promise<void> {
    const target = joinPath(targetDir, file.name)
    if (!file.size) {
      updateItem(id, { msg: '正在创建空文件…' })
      await invoke('file', 'write', { path: target, content: '', create_if_missing: true })
      return
    }
    if (file.size <= XFER_INLINE_MAX) {
      updateItem(id, { msg: `正在上传（${fmtSize(file.size)}，一次传完）…` })
      const b64 = await readSlice(file, 0, file.size)
      await invoke('file', 'upload', { path: targetDir, filename: file.name, data_base64: b64, overwrite: ow })
      updateItem(id, { sent: file.size })
      return
    }
    updateItem(id, { msg: '正在查询服务器已收到的字节…' })
    const st = await invoke<UploadStatus>('file', 'uploadStatus', { path: target })
    const received = st && typeof st.received === 'number' ? st.received : 0
    const exists = !!(st && st.exists)
    if (!exists) {
      await chunkLoop(file, target, 0, id)
      return
    }
    if (!ow) {
      if (received >= file.size) {
        updateItem(id, { sent: file.size, msg: '服务器上已有同名且大小一致的文件，已跳过（未覆盖）' })
        return
      }
      updateItem(id, { sent: received, msg: `同名文件上次只收到 ${fmtSize(received)}，接着往下传（不覆盖已有内容）` })
      await chunkLoop(file, target, received, id)
      return
    }
    updateItem(id, { msg: '覆盖同名文件：先清空旧内容…' })
    await invoke('file', 'write', { path: target, content: '', create_if_missing: true })
    await chunkLoop(file, target, 0, id)
  }

  async function doUpload(list: File[]): Promise<void> {
    if (!props.available) {
      props.say('文件插件未安装或未启用：请到「软件商店 → 插件管理」启用后再传文件', 'fail')
      return
    }
    if (busy()) {
      props.say('还有文件在传，请等这一批传完再选下一批', 'fail')
      return
    }
    const targetDir = dirValue()
    if (!targetDir) return
    if (!list.length) return
    saveDir(targetDir)
    setBusy(true)
    const ow = overwrite() // 一批文件用同一个覆盖策略，中途改勾选不影响本批
    let failed = 0
    for (const file of list) {
      const id = ++seq
      setItems((prev) => [...prev, { id, name: file.name, size: file.size, sent: 0, state: 'wait', msg: '排队中…' }])
      updateItem(id, { state: 'run', msg: '准备上传…' })
      try {
        await uploadFile(file, targetDir, id, ow)
        updateItem(id, { state: 'ok', sent: file.size, msg: `已上传到 ${dispPath(joinPath(targetDir, file.name))}` })
      } catch (err) {
        failed++
        const e = toApiError(err)
        updateItem(id, { state: 'fail', msg: errText(e) + xferHint(e) })
        resume.push({ file, dir: targetDir, id })
      }
    }
    setBusy(false)
    props.say(
      failed
        ? `上传结束：${list.length - failed} 个成功、${failed} 个未完成（可点「从断点续传」）`
        : `已上传 ${list.length} 个文件到 ${targetDir}`,
      failed ? 'fail' : 'ok',
    )
  }

  async function resumeUpload(): Promise<void> {
    if (busy()) {
      props.say('还有文件在传，请等这一批传完再续传', 'fail')
      return
    }
    if (!resume.length) {
      props.say('现在没有未完成的上传，请先点「选择文件」上传；传失败后才需要续传', 'fail')
      return
    }
    const list = resume
    resume = []
    setBusy(true)
    let failed = 0
    for (const r of list) {
      const target = joinPath(r.dir, r.file.name)
      updateItem(r.id, { state: 'run', msg: '正在查询服务器已收到的字节…' })
      try {
        const st = await invoke<UploadStatus>('file', 'uploadStatus', { path: target })
        const received = st && typeof st.received === 'number' ? st.received : 0
        if (received >= r.file.size) {
          updateItem(r.id, { state: 'ok', sent: r.file.size, msg: '服务器上已完整收到这个文件，无需再传' })
          continue
        }
        if (received > 0) updateItem(r.id, { msg: `从 ${fmtSize(received)} 处续传…` })
        await chunkLoop(r.file, target, received, r.id)
        updateItem(r.id, { state: 'ok', sent: r.file.size, msg: `续传完成，已上传到 ${dispPath(target)}` })
      } catch (err) {
        failed++
        updateItem(r.id, { state: 'fail', msg: errText(toApiError(err)) + '；可再点「从断点续传」' })
        resume.push(r)
      }
    }
    setBusy(false)
    props.say(failed ? '续传未全部完成，请再点一次「从断点续传」' : '断点续传完成', failed ? 'fail' : 'ok')
  }

  function saveBlob(data: { data_base64?: string; filename?: string }, p: string): void {
    const b64 = data?.data_base64 || ''
    if (!b64) {
      props.say('下载失败：服务器没有返回文件内容，请确认这是一个普通文件而不是目录', 'fail')
      return
    }
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const name = data?.filename || p.split('/').pop() || 'download'
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 4000)
    props.say(`已下载 ${name}（${fmtSize(bytes.length)}）`, 'ok')
  }

  async function doDownload(p: string): Promise<void> {
    p = String(p || '').trim()
    if (!p) {
      props.say('请填写服务器上的文件路径（例如 /var/log/syslog）再点「下载」', 'fail')
      return
    }
    if (p.includes('..')) {
      props.say('路径里不能有 .. 段，请填一个具体文件（例如 /var/log/syslog）', 'fail')
      return
    }
    const target = toPluginPath(p)
    try {
      const st = await invoke<{ is_dir?: boolean; size?: number }>('file', 'stat', { path: target })
      if (st && st.is_dir) {
        props.say('这是一个目录，不能直接下载，请填具体文件；或先在终端里打包成压缩包再下载', 'fail')
        return
      }
      const size = st && typeof st.size === 'number' ? st.size : 0
      if (size > XFER_INLINE_MAX) {
        props.say(`未下载：${p} 有 ${fmtSize(size)}，超过单次下载上限 4 MiB。怎么办：先在终端里压缩，或到「文件」页处理`, 'fail')
        return
      }
      const data = await invoke<{ data_base64?: string; filename?: string }>('file', 'download', { path: target })
      saveBlob(data, p)
    } catch (err) {
      props.say('下载失败：' + errText(toApiError(err)) + '。怎么办：确认路径存在且有读权限（可在终端里 ls 看一下）', 'fail')
    }
  }

  // 拖拽进来的文件由主视图转交：面板一出现就开传，传完清空入口。
  createEffect(
    () => props.files,
    (files) => {
      if (!files) return
      // effect 的 apply 仍在 owned scope 里：上传会写信号，整体推到微任务再启动，
      // 避免 dev 期的「owned scope 内写信号」守卫误报。
      queueMicrotask(() => {
        void doUpload(files)
        props.onFilesConsumed()
      })
    },
  )

  return (
    <div class="term-panel" aria-label="文件传输">
      <div class="term-panel-head">
        <span class="term-panel-title">文件传输</span>
        <span class="term-hint">大文件自动分块，断了能续传</span>
        <span class="term-panel-ops">
          <button type="button" class="btn btn-ghost" onClick={() => void resumeUpload()}>
            从断点续传
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            收起
          </button>
        </span>
      </div>
      <Show when={!props.available}>
        <p class="term-fail term-hint">
          文件插件未安装或未启用：上传 / 下载需要它。请到「软件商店 → 插件管理」启用「文件管理插件」后重试。
        </p>
      </Show>
      <div class="term-fld">
        <span class="term-hint">上传到</span>
        <input
          class="term-input-text"
          type="text"
          placeholder="/tmp 或 tmp（按「文件管理」的根目录算，默认根是整机 /）"
          aria-label="上传目标目录"
          value={dir()}
          onInput={(ev) => setDir(ev.currentTarget.value)}
        />
        <button type="button" class="btn" onClick={() => fileInput?.click()}>
          选择文件
        </button>
        <input
          ref={(el) => (fileInput = el)}
          type="file"
          multiple
          hidden
          onChange={(ev) => {
            const input = ev.currentTarget
            const fileList = input.files
            const files = fileList ? Array.from(fileList) : []
            input.value = ''
            if (files.length) void doUpload(files)
          }}
        />
      </div>
      <div class="term-fld">
        <label class="term-check">
          <input type="checkbox" checked={overwrite()} onChange={(ev) => setOverwrite(ev.currentTarget.checked)} />
          <span>覆盖同名文件</span>
        </label>
        <span class="term-hint">不勾选：同名大文件从断点续传，已传完的跳过</span>
      </div>
      <div class="term-list">
        <Show when={items().length === 0}>
          <p class="term-hint">还没有传输任务：点「选择文件」，或把文件直接拖到终端上。</p>
        </Show>
        <For each={items()} keyed={(item) => item.id}>
          {(item) => (
            <div class="term-xfer">
              <div class="term-xfer-top">
                <span class="term-xfer-name">
                  {item().name} · {fmtSize(item().size)}
                </span>
                <span class="term-xfer-pct">
                  {item().state === 'ok' ? '完成' : item().state === 'fail' ? '未完成' : pct(item()) + '%'}
                </span>
              </div>
              <div class={['term-xfer-bar', { 'is-done': item().state === 'ok', 'is-fail': item().state === 'fail' }]}>
                <i style={{ width: pct(item()) + '%' }} />
              </div>
              <div class={['term-xfer-msg', { 'is-fail': item().state === 'fail' }]}>
                {item().msg}
              </div>
            </div>
          )}
        </For>
      </div>
      <div class="term-fld">
        <span class="term-hint">下载</span>
        <input
          class="term-input-text"
          type="text"
          placeholder="/var/log/syslog（服务器上的绝对路径）"
          aria-label="要下载的服务器文件路径"
          value={downloadPath()}
          onInput={(ev) => setDownloadPath(ev.currentTarget.value)}
        />
        <button type="button" class="btn" onClick={() => void doDownload(downloadPath())}>
          下载
        </button>
      </div>
      <p class="term-hint">
        路径按「文件管理」页的根目录算：默认根是整机 /，所以 /tmp 和 tmp 指同一个地方；若文件管理收窄过根目录，填相对路径（如 www/html）。单次下载上限 4
        MiB，更大的文件请先压缩或到「文件」页处理；上传失败后点「从断点续传」不会重传已落盘的部分。
      </p>
    </div>
  )
}

/* ===== 回看缓冲搜索 ===== */

interface SearchHit {
  line: number
  text: string
}

/** 回看搜索：只在已显示过的输出里搜，命中行可点击跳转。 */
export function SearchPanel(props: { getText: () => string; onJump: (line: number) => void; onClose: () => void }) {
  const [query, setQuery] = createSignal('')
  const [index, setIndex] = createSignal(0)
  let inputEl: HTMLInputElement | undefined

  /** 扫一遍回看缓冲；上限 300 行，避免大缓冲把面板撑爆。 */
  function collect(q: string): SearchHit[] {
    const needle = q.trim().toLowerCase()
    if (!needle) return []
    const lines = props.getText().split('\n')
    const out: SearchHit[] = []
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(needle)) {
        out.push({ line: i, text: lines[i] })
        if (out.length >= 300) break
      }
    }
    return out
  }

  const hits = createMemo<SearchHit[]>(() => collect(query()))

  function jump(i: number, list = hits()): void {
    if (!list.length) return
    const next = (i + list.length) % list.length
    setIndex(next)
    props.onJump(list[next].line)
  }

  onSettled(() => {
    inputEl?.focus()
  })

  return (
    <div class="term-panel" aria-label="搜索回看">
      <div class="term-panel-head">
        <span class="term-panel-title">搜索回看</span>
        <span class="term-hint">
          {query().trim()
            ? hits().length
              ? `找到 ${hits().length} 行${hits().length >= 300 ? '（只列出前 300 行）' : ''}`
              : '没有匹配的行'
            : '只在已经显示过的输出里搜，不会去服务器查文件'}
        </span>
        <span class="term-panel-ops">
          <button type="button" class="btn btn-ghost" onClick={() => jump(index() - 1)}>
            上一处
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => jump(index() + 1)}>
            下一处
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            收起
          </button>
        </span>
      </div>
      <div class="term-fld">
        <input
          ref={(el) => (inputEl = el)}
          class="term-input-text"
          type="search"
          placeholder="搜索回看缓冲（例如 error、failed、端口号）"
          aria-label="搜索终端回看缓冲"
          value={query()}
          onInput={(ev) => setQuery(ev.currentTarget.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter') {
              ev.preventDefault()
              // 直接按输入框当前值算：信号在 flush 前读到的可能还是上一次的值。
              jump(0, collect(ev.currentTarget.value))
            } else if (ev.key === 'Escape') {
              ev.preventDefault()
              props.onClose()
            }
          }}
        />
      </div>
      <div class="term-list">
        <Show when={!query().trim()}>
          <p class="term-hint">输入关键字后按 Enter；命中行点一下就能跳到终端里那一行。</p>
        </Show>
        <Show when={query().trim() && hits().length === 0}>
          <p class="term-hint">没有匹配：换个关键字，或让终端先输出更多内容。</p>
        </Show>
        <For each={hits().slice(0, 200)}>
          {(hit, i) => (
            <button type="button" class="term-search-hit" onClick={() => jump(i())}>
              <span class="term-search-at">{hit.line + 1}</span>
              <span class="term-search-text">{hit.text.trim().slice(0, 300) || '（空行）'}</span>
            </button>
          )}
        </For>
      </div>
    </div>
  )
}

/* ===== 操作习惯（右键粘贴 / 选中即复制，存本机浏览器）===== */

interface UxPrefs {
  rightPaste: boolean
  selectCopy: boolean
}

const UX_KEY = 'kore.terminal.ux'

function loadUx(): UxPrefs {
  try {
    const obj: unknown = JSON.parse(localStorage.getItem(UX_KEY) || '{}')
    const rec = (obj ?? {}) as Partial<UxPrefs>
    return { rightPaste: !!rec.rightPaste, selectCopy: !!rec.selectCopy }
  } catch {
    return { rightPaste: false, selectCopy: false }
  }
}

/** 操作习惯面板：两个开关即时生效并持久化到本机。 */
export function OptionsPanel(props: { say: Say; onClose: () => void }) {
  const [ux, setUx] = createSignal<UxPrefs>(loadUx())

  function update(key: keyof UxPrefs, value: boolean): void {
    const next = { ...ux(), [key]: value }
    setUx(next)
    try {
      localStorage.setItem(UX_KEY, JSON.stringify(next))
    } catch {
      props.say('浏览器不允许保存设置（可能是隐私模式），本次仍然生效', 'fail')
    }
    props.say(`${key === 'rightPaste' ? '右键粘贴' : '选中即复制'}：${value ? '已开启' : '已关闭'}`, 'ok')
  }

  return (
    <div class="term-panel" aria-label="操作习惯">
      <div class="term-panel-head">
        <span class="term-panel-title">操作习惯</span>
        <span class="term-panel-ops">
          <button type="button" class="btn btn-ghost" onClick={() => props.onClose()}>
            收起
          </button>
        </span>
      </div>
      <label class="term-check">
        <input type="checkbox" checked={ux().rightPaste} onChange={(ev) => update('rightPaste', ev.currentTarget.checked)} />
        <span>右键粘贴</span>
      </label>
      <p class="term-hint">在终端上点右键就粘贴剪贴板内容；浏览器不允许读剪贴板时会提示改用 Ctrl+Shift+V。</p>
      <label class="term-check">
        <input type="checkbox" checked={ux().selectCopy} onChange={(ev) => update('selectCopy', ev.currentTarget.checked)} />
        <span>选中即复制</span>
      </label>
      <p class="term-hint">鼠标选中文字就自动复制，适合经常复制报错信息排查。</p>
      <p class="term-hint">设置只保存在这台电脑的浏览器里，不影响其他人和服务器。快捷键：Ctrl+Shift+F 搜索回看，Esc 收起面板。</p>
    </div>
  )
}

/* ===== 会话发现与恢复（terminal.list / terminal.attach）===== */

/** 未关闭会话选择条：恢复 = 接回原来的屏幕和输入，不用重开。 */
export function SessionChooser(props: {
  sessions: SessionInfo[]
  busy: boolean
  onResume: (info: SessionInfo) => void
  onCloseSession: (info: SessionInfo) => void
  onNew: () => void
}) {
  return (
    <div class="term-sess" aria-label="可恢复的终端会话">
      <div class="term-sess-title">检测到 {props.sessions.length} 个未关闭的会话，要恢复吗？</div>
      <div class="term-sess-sub">恢复 = 接回原来的屏幕和输入，不用重开；不需要的可以直接关掉。</div>
      <For each={props.sessions}>
        {(info) => (
          <div class="term-sess-row">
            <span class="term-sess-meta">
              {info.eof ? '会话已结束（可看最后输出）' : '可恢复'} · {info.shell || '登录 shell'} · 进程 {info.pid} · 最近活动{' '}
              {fmtClock(info.last_active)}
            </span>
            <span class="term-sess-ops">
              <button type="button" class="btn" disabled={props.busy} onClick={() => props.onResume(info)}>
                {info.eof ? '查看' : '恢复'}
              </button>
              <button type="button" class="btn btn-ghost" disabled={props.busy} onClick={() => props.onCloseSession(info)}>
                关闭
              </button>
            </span>
          </div>
        )}
      </For>
      <div class="term-sess-row">
        <span class="term-sess-meta">都不需要？直接开一个新标签。</span>
        <span class="term-sess-ops">
          <button type="button" class="btn btn-ghost" disabled={props.busy} onClick={() => props.onNew()}>
            新建会话
          </button>
        </span>
      </div>
    </div>
  )
}
