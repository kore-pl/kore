// 此 key 对应旧模块 web/terminal.js。
// Web 终端：多标签会话、VT 输出渲染、命令行输入、回看缓冲、输入历史、快捷命令、
// 文件传输、搜索回看、字号持久化。契约见 kore-plugin-terminal/methods.go 与 info.json：
//   terminal.create / write / resize / read / close / list / attach / history / history.clear
//   → POST /api/v1/invoke/terminal/terminal.<action>（统一走 api/client.ts 的 invoke）。
// 文件传输复用 file 插件的既有方法（stat / upload / uploadChunk / uploadStatus / download / write）。
// 屏幕渲染是高频 DOM 写入，交给 vt.ts 的命令式增量重绘；Solid 负责外围 UI 与生命周期。
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js'
import { apiGet, invoke, toApiError } from '../../api/client'
import { EmptyState, Loading } from '../../components'
import { t } from '../../i18n'
import { b64decode, countLines, decodeStream, encodeText, historyCommand } from './codec'
import { keyBytes } from './keys'
import { HistoryPanel, OptionsPanel, SearchPanel, SessionChooser, SnippetsPanel, TransferPanel } from './panels'
import type {
  AttachResult,
  CreateResult,
  InstalledPlugin,
  ListResult,
  PanelName,
  PluginListResult,
  ReadResult,
  ResizeResult,
  SessionInfo,
  SessionState,
  StatusState,
  StatusTone,
} from './types'
import { Term } from './vt'
import './terminal.css'

const POLL_MS = 80 // 交互级延迟，每次都是增量读
const FONT_KEY = 'kore.terminal.fontSize'
const FONT_MIN = 11
const FONT_MAX = 20
const READ_CHUNK = 262144
const REPLAY_CHUNK = 1048576

type Availability = 'checking' | 'ready' | 'missing' | 'disabled'

interface Tab {
  id: number
  no: number
  S: SessionState
  term: Term | null
  decoder: TextDecoder
  screen: HTMLPreElement
  draft: string
  scrollTop: number
}

function loadFont(): number {
  try {
    const v = Number(localStorage.getItem(FONT_KEY))
    return v >= FONT_MIN && v <= FONT_MAX ? v : 13
  } catch {
    return 13
  }
}

function newSessionState(): SessionState {
  return {
    session: '',
    shell: '',
    pid: 0,
    cols: 80,
    rows: 24,
    poll: 0,
    reading: false,
    connecting: false,
    eof: false,
    idleAt: '',
    cursor: 0,
    reconnecting: false,
    histLines: null,
    histCursor: -1,
    draftInput: '',
  }
}

/** 错误文案三件套：白话「什么错了。怎么办：动作」+ 可折叠原始错误。 */
function sentence(title?: string, action?: string): string {
  const t = String(title || '').replace(/[\s。：:；;，,、]+$/, '') || '操作未完成'
  const a =
    String(action || '')
      .replace(/^\s*怎么办\s*[：:]?\s*/, '')
      .replace(/[\s。；;]+$/, '') || '按提示修正后重试；仍不成功请刷新页面，或到「日志」页查看插件日志'
  return t + '。怎么办：' + a + '。'
}

export default function TerminalView() {
  const [availability, setAvailability] = createSignal<Availability>('checking')
  const [tabs, setTabs] = createSignal<Tab[]>([])
  const [activeId, setActiveId] = createSignal(0)
  const [status, setStatus] = createSignal<StatusState>({ text: '准备中…', tone: 'muted' })
  const [fontSize, setFontSize] = createSignal(loadFont())
  const [panel, setPanel] = createSignal<PanelName>('')
  const [sessions, setSessions] = createSignal<SessionInfo[]>([])
  const [sessionsBusy, setSessionsBusy] = createSignal(false)
  const [retryVisible, setRetryVisible] = createSignal(false)
  const [maxSessions, setMaxSessions] = createSignal(0)
  const [fileAvailable, setFileAvailable] = createSignal(true)
  const [droppedFiles, setDroppedFiles] = createSignal<File[] | null>(null)

  let termEl: HTMLDivElement | undefined
  let stageEl: HTMLDivElement | undefined
  let screensEl: HTMLDivElement | undefined
  let inputEl: HTMLTextAreaElement | undefined
  let tabSeq = 0
  let disposed = false
  let resizeTimer = 0
  let observer: ResizeObserver | null = null
  let observedStage: HTMLElement | null = null

  const active = (): Tab | null => {
    const list = tabs()
    return list.find((t) => t.id === activeId()) ?? null
  }

  // 显式 void 返回：用花括号体，避免把 setTabs 的返回值 Tab[] 当成函数返回值。
  const updateTabs = (): void => {
    setTabs((prev) => prev.slice())
  }

  /** 标签是否仍在打开列表里：异步响应回来时用它丢弃已关闭标签的工作，避免重启轮询泄漏。 */
  function isOpen(tab: Tab): boolean {
    return tabs().includes(tab)
  }

  function say(text: string, tone: StatusTone = 'muted'): void {
    setStatus({ text, tone })
  }

  function fail(err: unknown, title: string, action?: string): void {
    const e = toApiError(err)
    setStatus({ text: e.message, tone: 'fail', title, action, error: e })
  }

  function applyScreenFont(screen: HTMLElement, size = fontSize()): void {
    screen.style.fontSize = size + 'px'
    screen.style.lineHeight = Math.round(size * 1.5) + 'px'
  }

  function makeScreen(): HTMLPreElement {
    const sc = document.createElement('pre')
    sc.className = 'term-screen'
    // 终端输出是高频流：role=log 保留语义，但 aria-live 关掉，避免读屏每 80ms 播报一次；
    // 状态行（role=status）单独承担需要被听到的提示。
    sc.setAttribute('role', 'log')
    sc.setAttribute('aria-live', 'off')
    sc.setAttribute('aria-label', '终端输出')
    applyScreenFont(sc)
    return sc
  }

  function makeTab(): Tab {
    tabSeq++
    return {
      id: tabSeq,
      no: tabSeq,
      S: newSessionState(),
      term: null,
      decoder: new TextDecoder('utf-8'),
      screen: makeScreen(),
      draft: '',
      scrollTop: 0,
    }
  }

  /** 把当前标签的屏幕挂进 stage；切换标签只是摘挂 DOM（Term.pn 缓存跟着 screen 走）。 */
  function syncActiveScreen(target?: Tab): void {
    const host = screensEl
    const tab = target ?? active()
    if (!host || !tab) return
    if (tab.screen.parentNode !== host) {
      while (host.firstChild) host.removeChild(host.firstChild)
      host.appendChild(tab.screen)
    }
    if (stageEl) stageEl.scrollTop = tab.scrollTop
  }

  // 标签 / 可用性 / 字号变化后同步屏幕（effect 在 DOM 提交后运行，Show 刚挂载也能拿到 ref）。
  createEffect(
    () => ({ id: activeId(), list: tabs(), ready: availability() === 'ready', font: fontSize() }),
    (state) => {
      if (!state.ready) return
      const tab = state.list.find((t) => t.id === state.id)
      if (!tab) return
      const host = screensEl
      if (!host) return
      if (tab.screen.parentNode !== host) {
        while (host.firstChild) host.removeChild(host.firstChild)
        host.appendChild(tab.screen)
      }
      applyScreenFont(tab.screen)
      if (stageEl && observedStage !== stageEl && observer) {
        if (observedStage) observer.unobserve(observedStage)
        observer.observe(stageEl)
        observedStage = stageEl
      }
    },
  )

  /* ===== 会话轮询 ===== */

  function stopPoll(tab: Tab): void {
    if (tab.S.poll) {
      clearInterval(tab.S.poll)
      tab.S.poll = 0
    }
  }

  function stopAllPoll(): void {
    for (const tab of tabs()) stopPoll(tab)
  }

  function startPoll(tab: Tab): void {
    stopPoll(tab)
    // 后台标签页不轮询：可见性恢复时由 onVisibility 重新启动；已关闭标签不再启动。
    if (disposed || document.hidden || !isOpen(tab)) return
    tab.S.poll = window.setInterval(() => void tick(tab), POLL_MS)
  }

  async function tick(tab: Tab): Promise<void> {
    const s = tab.S
    if (s.reading || !s.session || disposed || !isOpen(tab)) return
    s.reading = true
    try {
      const r = await invoke<ReadResult>('terminal', 'read', { session_id: s.session, max_bytes: READ_CHUNK })
      if (disposed || !isOpen(tab)) return
      if (typeof r.cursor === 'number') s.cursor = r.cursor
      if (r.data) {
        const text = decodeStream(tab.decoder, r.data) // 流式解码：容忍截断的多字节
        if (text) {
          tab.term?.feed(text)
          tab.term?.paint(tab.screen)
          // 仅前台自动跟底
          if (active() === tab && atBottom() && stageEl) stageEl.scrollTop = stageEl.scrollHeight
        }
      }
      if (r.eof) {
        stopPoll(tab)
        s.eof = true
        updateTabs()
        if (active() === tab) say('会话已退出（可新建会话）', 'fail')
      }
    } catch (err) {
      if (!disposed && isOpen(tab)) void reconnect(tab, err)
    } finally {
      s.reading = false
    }
  }

  function expireSession(tab: Tab): void {
    stopPoll(tab)
    tab.S.session = ''
    tab.S.cursor = 0
    tab.S.eof = false
    if (active() === tab) {
      setRetryVisible(true)
      say('会话已被服务器回收（空闲超时），请点「新建会话」重开', 'fail')
    }
    updateTabs()
  }

  /** 断线重连状态机：读取失败 → attach(cursor) → 回放补输出 → 继续增量读。 */
  async function reconnect(tab: Tab, rawErr: unknown): Promise<void> {
    const s = tab.S
    const err = toApiError(rawErr)
    if (disposed || !s.session || s.reconnecting || !isOpen(tab)) return
    stopPoll(tab)
    if (err.code === 'E_NOTFOUND') {
      expireSession(tab)
      return
    }
    s.reconnecting = true
    if (active() === tab) say('正在重连…')
    const from = s.cursor
    try {
      const a = await invoke<AttachResult>('terminal', 'attach', { session_id: s.session, cursor: from })
      if (disposed || !isOpen(tab) || s.session !== a.session_id) return
      s.eof = !!a.eof
      s.idleAt = a.idle_expires_at || ''
      let added = 0
      if (typeof a.cursor === 'number' && a.cursor > from) {
        try {
          const r = await invoke<ReadResult>('terminal', 'read', { session_id: s.session, cursor: from, max_bytes: REPLAY_CHUNK })
          if (r.data) {
            const text = tab.decoder.decode(b64decode(r.data))
            if (text) {
              added = countLines(text)
              tab.term?.feed(text)
              tab.term?.paint(tab.screen)
              if (active() === tab && stageEl) stageEl.scrollTop = stageEl.scrollHeight
            }
            if (typeof r.cursor === 'number') s.cursor = r.cursor
          }
        } catch {
          // 补读失败不拆会话：后续输出仍会继续。
        }
      }
      if (active() === tab) say(added > 0 ? `已恢复（补了 ${added} 行）` : '已恢复', 'ok')
      // 只让活跃标签轮询：切走期间不恢复它的定时器，切回时 switchTab 会续读。
      if (!s.eof && active() === tab) startPoll(tab)
    } catch (rawAerr) {
      const aerr = toApiError(rawAerr)
      if (aerr.code === 'E_NOTFOUND' || aerr.code === 'E_CONFLICT') {
        expireSession(tab)
        return
      }
      if (aerr.code === 'E_UNAUTHORIZED') {
        if (active() === tab) {
          fail(aerr, '登录状态已失效', '刷新页面重新登录后点「重连」恢复；会话内容仍保留在服务器上')
          setRetryVisible(true)
        }
        return
      }
      if (active() === tab) {
        fail(aerr, '重连失败', '点「重连」再试；反复失败请刷新页面')
        setRetryVisible(true)
      }
    } finally {
      s.reconnecting = false
    }
  }

  /* ===== 会话创建 / 恢复 ===== */

  function measure(): { cols: number; rows: number } {
    // 等宽字宽≈0.6×字号、行高=1.5×字号：字号可调后列/行必须跟着变，否则折行错位。
    const w = stageEl?.clientWidth || 640
    const h = stageEl?.clientHeight || 360
    const font = fontSize()
    const cw = Math.max(6, Math.round(font * 0.6))
    const lh = Math.round(font * 1.5)
    return {
      cols: Math.max(20, Math.min(300, Math.floor(w / cw))),
      rows: Math.max(6, Math.min(120, Math.floor(h / lh))),
    }
  }

  function atBottom(): boolean {
    if (!stageEl) return true
    return stageEl.scrollHeight - stageEl.scrollTop - stageEl.clientHeight < 24
  }

  async function connect(tab: Tab | null): Promise<void> {
    if (!tab || disposed || tab.S.connecting) return
    const s = tab.S
    s.connecting = true
    setRetryVisible(false)
    say('正在创建会话…')
    const geo = measure()
    try {
      const r = await invoke<CreateResult>('terminal', 'create', { cols: geo.cols, rows: geo.rows })
      if (disposed || !isOpen(tab)) {
        // 创建期间标签已被关掉：把刚建的会话收掉，别留孤儿进程。
        void invoke('terminal', 'close', { session_id: r.session_id }).catch(() => {})
        return
      }
      s.session = r.session_id
      s.shell = r.shell
      s.pid = r.pid
      s.cols = r.cols
      s.rows = r.rows
      s.eof = false
      s.idleAt = ''
      s.cursor = 0
      s.histLines = null
      s.histCursor = -1
      tab.decoder = new TextDecoder('utf-8')
      tab.term = new Term(r.cols, r.rows) // 每标签独立解码 / 屏幕状态
      tab.screen.textContent = ''
      updateTabs()
      if (active() === tab) {
        say('已连接', 'ok')
        startPoll(tab)
        inputEl?.focus()
      }
      // 非活跃标签不轮询：切回时 switchTab 会从游标续读。
    } catch (err) {
      const e = toApiError(err)
      if (e.code === 'E_NOTFOUND') {
        // create 阶段没有「会话不存在」的语义：这里通常是终端插件已被卸载。
        setAvailability('missing')
        return
      }
      setRetryVisible(true)
      if (e.code === 'E_RATELIMIT') {
        fail(e, `会话数已达上限（最多 ${maxSessions() || 4} 个）`, '先关闭一个已有标签或会话再试')
      } else {
        fail(e, '创建会话失败', '检查终端服务后点「重连」重试；反复失败请到「日志」页查看插件日志')
      }
    } finally {
      s.connecting = false
    }
  }

  /** terminal.attach：接管存活会话 → 用回放窗口重建屏幕 → 继续增量读。 */
  async function restoreSession(tab: Tab, info: SessionInfo): Promise<void> {
    if (disposed || tab.S.connecting) return
    const s = tab.S
    s.connecting = true
    setRetryVisible(false)
    say('正在恢复会话…')
    try {
      const a = await invoke<AttachResult>('terminal', 'attach', { session_id: info.session_id })
      if (disposed || !isOpen(tab)) return
      s.session = a.session_id
      s.shell = a.shell
      s.pid = a.pid
      s.cols = a.cols
      s.rows = a.rows
      s.eof = !!a.eof
      s.idleAt = a.idle_expires_at || ''
      s.cursor = typeof a.cursor === 'number' ? a.cursor : 0
      tab.decoder = new TextDecoder('utf-8')
      const term = new Term(a.cols, a.rows)
      tab.term = term
      tab.screen.textContent = ''
      setPanel('')
      updateTabs()
      say(a.eof ? '会话已结束' : '已恢复会话', a.eof ? 'fail' : 'ok')
      // 回放 [cursor-replay_bytes, cursor) 重建刷新前的屏幕；max 放宽到 1MiB 顺带吃掉
      // attach 与 read 之间新到的输出（读游标小于当前偏移时走服务端补读窗口，不重复不遗漏）。
      const replayBytes = typeof a.replay_bytes === 'number' ? a.replay_bytes : 0
      const from = Math.max(0, a.cursor - replayBytes)
      if (replayBytes > 0) {
        try {
          const r = await invoke<ReadResult>('terminal', 'read', { session_id: a.session_id, cursor: from, max_bytes: REPLAY_CHUNK })
          if (disposed) return
          if (r.data) {
            const text = tab.decoder.decode(b64decode(r.data))
            if (text) {
              term.feed(text)
              term.paint(tab.screen)
              if (active() === tab && stageEl) stageEl.scrollTop = stageEl.scrollHeight
            }
            if (typeof r.cursor === 'number') s.cursor = r.cursor
          }
        } catch {
          // 回放失败不拆会话：直接进入增量读，旧屏幕内容缺失但可用。
        }
      }
      if (!s.eof && active() === tab) startPoll(tab)
      else stopPoll(tab)
      inputEl?.focus()
    } catch (err) {
      fail(err, '恢复会话失败', '点「重连」再试；已为你新建会话')
      setRetryVisible(true)
      // connect 有 connecting 守卫：先释放再派发，否则自动新建会被自己挡掉。
      s.connecting = false
      void connect(tab)
    } finally {
      s.connecting = false
    }
  }

  /* ===== 标签管理 ===== */

  function switchTab(tab: Tab): void {
    const prev = active()
    if (prev === tab) return
    if (prev) {
      if (inputEl) prev.draft = inputEl.value
      if (stageEl) prev.scrollTop = stageEl.scrollTop
      stopPoll(prev)
    }
    setActiveId(tab.id)
    if (inputEl) inputEl.value = tab.draft
    if (stageEl) stageEl.scrollTop = tab.scrollTop
    syncActiveScreen(tab)
    setPanel('')
    if (tab.S.session && !tab.S.eof) startPoll(tab)
    else stopPoll(tab)
    if (tab.S.session) say(tab.S.eof ? '会话已结束' : `已切到终端 ${tab.no}`, tab.S.eof ? 'fail' : 'ok')
    else say('未连接，点「新建会话」开始')
    inputEl?.focus()
    scheduleResize()
  }

  function addTab(connectIt = true): Tab {
    const tab = makeTab()
    setTabs((prev) => [...prev, tab])
    switchTab(tab)
    if (connectIt) void connect(tab)
    return tab
  }

  function closeTab(tab: Tab): void {
    stopPoll(tab)
    const id = tab.S.session
    if (id) void invoke('terminal', 'close', { session_id: id }).catch(() => {})
    const list = tabs()
    const idx = list.indexOf(tab)
    const left = list.filter((t) => t !== tab)
    if (!left.length) {
      // 至少保留一个标签：旧版同样在关掉最后一个后自动新建。
      setTabs([])
      setActiveId(0)
      addTab()
      return
    }
    setTabs(left)
    if (activeId() === tab.id) {
      const next = left[Math.min(idx, left.length - 1)]
      switchTab(next)
    }
  }

  /* ===== 会话发现 ===== */

  async function closeOne(info: SessionInfo): Promise<void> {
    setSessionsBusy(true)
    for (const tab of tabs()) {
      if (tab.S.session === info.session_id) {
        stopPoll(tab)
        tab.S.session = ''
        tab.S.eof = false
        tab.term = null
        tab.screen.textContent = ''
        if (active() === tab) say('当前标签的会话已关闭', 'fail')
      }
    }
    updateTabs()
    try {
      await invoke('terminal', 'close', { session_id: info.session_id })
      const left = sessions().filter((s) => s.session_id !== info.session_id)
      setSessions(left)
      const live = left.filter((s) => !s.eof)
      if (!left.length || !live.length) {
        setPanel('')
        const tab = active()
        if (tab && !tab.S.session) void connect(tab)
      }
    } catch (err) {
      fail(err, '关闭会话失败', '刷新页面后重试；反复失败请到「日志」页查看插件日志')
    } finally {
      setSessionsBusy(false)
    }
  }

  async function boot(): Promise<void> {
    setAvailability('checking')
    say('准备中…')
    let plugins: InstalledPlugin[] | null = null
    try {
      const data = await apiGet<PluginListResult>('/api/v1/plugins')
      plugins = Array.isArray(data.plugins) ? data.plugins : []
    } catch {
      plugins = null // 插件列表读不到不阻断：invoke 的错误态会给出可操作提示。
    }
    if (disposed) return
    if (plugins) {
      const term = plugins.find((p) => p.id === 'terminal')
      if (!term) {
        setAvailability('missing')
        return
      }
      if (term.enabled === false) {
        setAvailability('disabled')
        return
      }
      setFileAvailable(!!plugins.find((p) => p.id === 'file' && p.enabled !== false))
    }
    setAvailability('ready')
    // active() 此刻还没有被本函数改动过，读到的就是真值；没有标签就先建一个。
    const first: Tab = active() ?? addTab(false)
    try {
      const r = await invoke<ListResult>('terminal', 'list', {})
      if (disposed) return
      setMaxSessions(r.max_sessions || 0)
      const all = r.sessions || []
      const live = all.filter((s) => !s.eof)
      setSessions(all)
      if (live.length === 1 && all.length === 1) {
        // 唯一存活会话 → 首个标签静默恢复（少步骤）。
        void restoreSession(first, live[0])
        return
      }
      if (live.length >= 1) {
        // 多会话 → 选择条（恢复 / 关闭 / 新建）。
        setPanel('sess')
        say('发现可恢复的会话', 'ok')
        return
      }
      void connect(first)
    } catch (err) {
      if (disposed) return
      const e = toApiError(err)
      if (e.code === 'E_NOTFOUND') {
        setAvailability('missing')
        return
      }
      // 探活失败不砖化视图：退回新建，具体错误由 create 的错误态呈现。
      void connect(first)
    }
  }

  /* ===== 输入 / 键盘 ===== */

  function send(text: string): void {
    const tab = active()
    const s = tab?.S
    if (!tab || !s?.session || !tab.term) return
    const payload = text.replace(/\r\n/g, '\r').replace(/\n/g, '\r')
    invoke('terminal', 'write', { session_id: s.session, data: encodeText(payload) }).catch((err) => {
      const e = toApiError(err)
      if (e.code === 'E_NOTFOUND') expireSession(tab)
      else fail(e, '发送失败', '点「重连」恢复会话后重试')
    })
  }

  async function ensureHistLines(tab: Tab, done: () => void): Promise<void> {
    if (tab.S.histLines) {
      done()
      return
    }
    try {
      const r = await invoke<{ entries?: { data: string }[] }>('terminal', 'history', { limit: 100 })
      tab.S.histLines = (r.entries || []).map((e) => historyCommand(e.data)).filter((v) => v)
    } catch {
      tab.S.histLines = []
    }
    done()
  }

  function stepHistory(tab: Tab, dir: number): void {
    const lines = tab.S.histLines || []
    if (!lines.length || !inputEl) return
    if (tab.S.histCursor < 0) tab.S.draftInput = inputEl.value
    let next: number
    if (dir < 0) next = Math.min(lines.length - 1, tab.S.histCursor + 1)
    else next = tab.S.histCursor - 1
    if (next < -1) next = -1
    tab.S.histCursor = next
    inputEl.value = next < 0 ? tab.S.draftInput || '' : lines[next]
    const end = inputEl.value.length
    inputEl.setSelectionRange(end, end)
  }

  function onKeyDown(ev: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): void {
    if (ev.isComposing) return
    // Ctrl+Shift+F 打开回看搜索（Ctrl+F 留给 shell 的前向字符移动）；Esc 只在新面板打开时拦截，
    // 否则 vim / less 里的 Esc 会被吞掉。
    if (ev.ctrlKey && ev.shiftKey && !ev.altKey && (ev.key === 'F' || ev.key === 'f')) {
      ev.preventDefault()
      toggleSearch()
      return
    }
    if (ev.key === 'Escape' && panel()) {
      ev.preventDefault()
      setPanel('')
      inputEl?.focus()
      return
    }
    const tab = active()
    if (tab) {
      const value = ev.currentTarget.value
      // ↑/↓ 检索输入历史：仅在单行、光标贴边且历史已加载时拦截，避免抢走 shell / vim 的方向键。
      if (
        !ev.ctrlKey &&
        !ev.altKey &&
        !ev.metaKey &&
        (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') &&
        !value.includes('\n') &&
        tab.S.histLines &&
        tab.S.histLines.length
      ) {
        const atStart = ev.currentTarget.selectionStart === 0 && ev.currentTarget.selectionEnd === 0
        const atEnd = ev.currentTarget.selectionStart === value.length && ev.currentTarget.selectionEnd === value.length
        if ((ev.key === 'ArrowUp' && atStart) || (ev.key === 'ArrowDown' && atEnd)) {
          ev.preventDefault()
          stepHistory(tab, ev.key === 'ArrowUp' ? -1 : 1)
          return
        }
      }
      if (!tab.S.histLines && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) void ensureHistLines(tab, () => {})
    }
    const bytes = keyBytes(ev)
    if (!bytes) return // 普通可打印字符交给 input 事件（IME 合成也走那里）
    ev.preventDefault()
    send(bytes)
  }

  function focusInput(): void {
    // 有文字选区时不清选区——鼠标复制是终端的第一诉求。
    const sel = window.getSelection()?.toString() ?? ''
    if (sel) return
    inputEl?.focus()
  }

  /* ===== 复制 / 粘贴 ===== */

  function copyText(text: string, okMsg: string): void {
    if (!text) {
      say('没有可复制的内容：请先选中文字，或连上会话后再试', 'fail')
      return
    }
    const ok = (): void => say(okMsg || `已复制 ${text.length} 字符`, 'ok')
    const fallback = (): void => {
      // 非安全上下文（http + 非 localhost）没有 clipboard API。
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', 'readonly')
      ta.style.position = 'fixed'
      ta.style.top = '-1000px'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      let done = false
      try {
        done = document.execCommand('copy')
      } catch {
        done = false
      }
      document.body.removeChild(ta)
      if (done) ok()
      else say('复制被浏览器拒绝：请手动选中后按 Ctrl+C', 'fail')
    }
    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(text).then(ok, fallback)
    else fallback()
  }

  function copyOut(): void {
    const sel = (window.getSelection()?.toString() ?? '').replace(/\s+$/, '')
    if (sel) {
      copyText(sel, `已复制选中的文字 ${sel.length} 字符`)
      return
    }
    const text = active()?.term?.text() ?? ''
    if (!text) {
      say('没有可复制的输出：请先选中文字，或连上会话后再试', 'fail')
      return
    }
    copyText(text, `已复制整屏 ${text.length} 字符（含回看缓冲）`)
  }

  function pasteText(text: string): void {
    const tab = active()
    if (!tab?.S.session || !tab.term) {
      say('还没有打开会话，请先点「新建会话」再粘贴', 'fail')
      return
    }
    text = String(text || '')
    if (!text) {
      say('剪贴板是空的，请先复制要粘贴的内容', 'fail')
      return
    }
    const lines = text.split('\n').length
    if ((text.length > 2000 || lines > 30) && !window.confirm(`内容较大（${text.length} 字符 / ${lines} 行），确认粘贴到终端？`)) return
    send(text)
    say(`已粘贴 ${text.length} 字符到终端`, 'ok')
    inputEl?.focus()
  }

  function readClipboard(): void {
    if (!navigator.clipboard?.readText) {
      say('这个浏览器不支持直接读剪贴板，请用 Ctrl+Shift+V 或在输入框长按粘贴', 'fail')
      return
    }
    void navigator.clipboard.readText().then(pasteText, () =>
      say('浏览器没允许读取剪贴板，请先在页面上点一下再试，或用 Ctrl+Shift+V 粘贴', 'fail'),
    )
  }

  function onContextMenu(ev: MouseEvent): void {
    if (!loadUxRightPaste()) return // 未开启：保留浏览器菜单（用户可手动粘贴）
    ev.preventDefault()
    readClipboard()
  }

  function onSelectCopy(): void {
    if (!loadUxSelectCopy()) return
    window.setTimeout(() => {
      const sel = (window.getSelection()?.toString() ?? '').replace(/\s+$/, '')
      if (sel) copyText(sel, `已复制选中内容 ${sel.length} 字符`)
    }, 10)
  }

  /* ===== 字号 / 尺寸 / 全屏 ===== */

  function applyFont(delta: number): void {
    const next = Math.max(FONT_MIN, Math.min(FONT_MAX, fontSize() + delta))
    setFontSize(next)
    try {
      localStorage.setItem(FONT_KEY, String(next))
    } catch {
      // 隐私模式禁用存储：本次仍生效。
    }
    // 信号在 flush 前读到的可能还是旧值：显式传新字号，别让后台标签漏改。
    for (const tab of tabs()) applyScreenFont(tab.screen, next)
    say(`字号 ${next}px`, 'ok')
    scheduleResize()
  }

  function scheduleResize(): void {
    clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      resizeTimer = 0
      const tab = active()
      if (disposed || !tab || !tab.S.session || !tab.term) return
      const geo = measure()
      const s = tab.S
      if (geo.cols === s.cols && geo.rows === s.rows) return
      s.cols = geo.cols
      s.rows = geo.rows
      tab.term.resize(geo.cols, geo.rows)
      invoke<ResizeResult>('terminal', 'resize', { session_id: s.session, cols: geo.cols, rows: geo.rows })
        .then((r) => {
          s.cols = r.cols
          s.rows = r.rows
          updateTabs()
        })
        .catch(() => {
          // resize 失败不拆会话，下一次变化再试。
        })
    }, 300)
  }

  function toggleFull(): void {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
      return
    }
    if (termEl?.requestFullscreen) termEl.requestFullscreen().catch(() => say('当前浏览器不允许全屏', 'fail'))
    else say('当前浏览器不支持全屏', 'fail')
  }

  function onVisualViewport(): void {
    // 软键盘弹起：容器高度跟随可视视口，输出滚到底，键盘不再挤坏布局。
    const vv = window.visualViewport
    if (!vv) return
    document.documentElement.style.setProperty('--kore-vv-h', Math.round(vv.height) + 'px')
    if (vv.height + 100 < window.innerHeight) {
      if (stageEl) stageEl.scrollTop = stageEl.scrollHeight
      scheduleResize()
    }
  }

  function onVisibility(): void {
    // 后台停轮询，回前台恢复。
    if (document.hidden) stopAllPoll()
    else {
      const tab = active()
      if (tab && tab.S.session && !tab.S.eof && !tab.S.poll && !disposed) startPoll(tab)
    }
  }

  function onPageHide(): void {
    // 刷新 / 关标签不关闭会话：留给下一次 terminal.list 自动发现并恢复；服务端空闲回收。
    stopAllPoll()
  }

  /* ===== 面板与工具动作 ===== */

  function togglePanel(name: Exclude<PanelName, ''>): void {
    setPanel((prev) => (prev === name ? '' : name))
  }

  function toggleSearch(): void {
    // 面板挂载后由 SearchPanel 自己的 onSettled 聚焦输入框。
    setPanel((prev) => (prev === 'search' ? '' : 'search'))
  }

  function fillInput(cmd: string): void {
    if (!cmd || !inputEl) return
    inputEl.value = cmd
    const tab = active()
    if (tab) tab.S.histCursor = -1
    const end = cmd.length
    inputEl.setSelectionRange(end, end)
    inputEl.focus()
    say('已填入输入框（按 Enter 才会执行）', 'ok')
  }

  function runSnippet(cmd: string): void {
    const tab = active()
    if (!tab?.S.session || !tab.term) {
      say('还没有打开会话，请先点上方的「新建会话」再执行片段', 'fail')
      return
    }
    if (tab.S.eof) {
      say('当前会话已结束，请先点「新建会话」再执行片段', 'fail')
      return
    }
    send(cmd + '\n')
    say('已发送到终端：' + (cmd.length > 40 ? cmd.slice(0, 40) + '…' : cmd), 'ok')
    inputEl?.focus()
  }

  function jumpToLine(line: number): void {
    const tab = active()
    if (!tab?.term || !stageEl) return
    const node = tab.term.pn[line]
    if (node) {
      // 行节点已画出：精确滚到那一行并高亮。
      const sr = stageEl.getBoundingClientRect()
      const nr = node.getBoundingClientRect()
      const top = nr.top - sr.top + stageEl.scrollTop
      stageEl.scrollTop = Math.max(0, top - Math.round(stageEl.clientHeight / 3))
      node.classList.add('term-hit')
      window.setTimeout(() => node.classList.remove('term-hit'), 1600)
    } else {
      // 刚 resize / 还没重绘：按行高估算，至少滚到附近，不让点击看起来没反应。
      const lh = Math.max(12, Math.round(fontSize() * 1.5))
      stageEl.scrollTop = Math.max(0, Math.round(line * lh) - Math.round(stageEl.clientHeight / 3))
    }
    const text = (tab.term.text().split('\n')[line] ?? '').trim().slice(0, 60)
    say(`第 ${line + 1} 行：${text || '（空行）'}`, 'ok')
  }

  function hasFiles(ev: DragEvent): boolean {
    const types = ev.dataTransfer?.types
    if (!types) return false
    return Array.from(types).includes('Files')
  }

  function onDragOver(ev: DragEvent): void {
    if (!hasFiles(ev)) return
    ev.preventDefault()
    if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'
  }

  function onDrop(ev: DragEvent): void {
    if (!hasFiles(ev)) return
    ev.preventDefault()
    const dt = ev.dataTransfer
    const fileList = dt ? dt.files : null
    const files = fileList ? Array.from(fileList) : []
    if (!files.length) return
    // 幂等打开传输面板：拖拽时面板一定可见，不会「传了但看不到」。
    setDroppedFiles(files)
    setPanel('xfer')
  }

  const footText = createMemo(() => {
    const s = active()?.S
    if (!s?.session) return '点击屏幕后直接输入；Enter 执行、Ctrl+C 中断。'
    const base = `会话 ${s.session} · ${s.shell} · 进程 ${s.pid} · ${s.cols}×${s.rows}`
    if (s.eof) return base + ' · 会话已结束（shell 已退出，点「新建会话」继续）'
    if (s.idleAt) {
      const mins = Math.max(0, Math.round((new Date(s.idleAt).getTime() - Date.now()) / 60000))
      return (
        base +
        (mins > 0 ? ` · 再空闲 ${mins} 分钟无操作会被回收（刷新页面会自动恢复）` : ' · 马上会被回收（再敲一条命令即可续期）')
      )
    }
    return base
  })

  function tabLabel(tab: Tab): string {
    const s = tab.S
    return `终端 ${tab.no}` + (s.session ? (s.eof ? ' · 已结束' : '') : ' · 未连接')
  }

  onSettled(() => {
    if (typeof ResizeObserver !== 'undefined') observer = new ResizeObserver(() => scheduleResize())
    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('fullscreenchange', scheduleResize)
    window.addEventListener('pagehide', onPageHide)
    const vv = window.visualViewport
    vv?.addEventListener('resize', onVisualViewport)
    void boot()
    return () => {
      disposed = true
      stopAllPoll()
      clearTimeout(resizeTimer)
      observer?.disconnect()
      observer = null
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('fullscreenchange', scheduleResize)
      window.removeEventListener('pagehide', onPageHide)
      vv?.removeEventListener('resize', onVisualViewport)
      document.documentElement.style.removeProperty('--kore-vv-h')
      inputEl?.blur()
    }
  })

  return (
    <section class="term-view">
      <Show when={availability() === 'checking'}>
        <Loading label="正在检查终端插件…" />
      </Show>
      <Show when={availability() === 'missing'}>
        <EmptyState
          title="终端插件未安装"
          description="Web 终端由「终端」插件提供，装好之后就能在这里打开服务器的命令行。"
          actionText="去软件商店"
          href="#/store"
        />
      </Show>
      <Show when={availability() === 'disabled'}>
        <EmptyState
          title="终端插件未启用"
          description="插件已安装但在「插件管理」里被停用了，启用后即可打开终端。"
          actionText="去插件管理"
          href="#/store/plugins"
        />
      </Show>
      <Show when={availability() === 'ready'}>
        <div class="term" ref={(el) => (termEl = el)}>
          <div class="term-bar panel-head">
            <span class="panel-title">{t('nav.terminal') || '终端'}</span>
            <span
              class={[
                'term-status',
                status().tone === 'ok' ? 'term-ok' : status().tone === 'fail' ? 'term-fail' : 'muted',
              ]}
              role="status"
              aria-live="polite"
            >
              <Show when={status().error} fallback={<span>{status().text}</span>}>
                {(err) => (
                  <>
                    <span>{sentence(status().title, status().action)}</span>
                    <details class="term-err-details">
                      <summary>查看原始错误（排障用）</summary>
                      <pre>{`[${err().code}] ${err().message}`}</pre>
                    </details>
                  </>
                )}
              </Show>
            </span>
            <span class="term-ops">
              <button type="button" class="btn" onClick={() => addTab()}>
                新建会话
              </button>
              <button type="button" class="btn" disabled={!active()?.S.session} onClick={() => { const tab = active(); if (tab) closeTab(tab) }}>
                关闭会话
              </button>
              <button type="button" class="btn" onClick={() => togglePanel('hist')}>
                输入历史
              </button>
              <button type="button" class="btn term-fbtn" title="缩小字号" aria-label="缩小字号" onClick={() => applyFont(-1)}>
                A−
              </button>
              <button type="button" class="btn term-fbtn" title="放大字号" aria-label="放大字号" onClick={() => applyFont(1)}>
                A+
              </button>
              <button type="button" class="btn term-copy" title="复制选中的文字；没有选中就复制整屏（含回看缓冲）" onClick={() => copyOut()}>
                复制
              </button>
              <button type="button" class="btn term-full" title="全屏显示终端（Esc 退出）" onClick={() => toggleFull()}>
                全屏
              </button>
              <Show when={retryVisible()}>
                <button
                  type="button"
                  class="btn term-retry"
                  onClick={() => {
                    const tab = active()
                    if (!tab) return
                    if (tab.S.session) void reconnect(tab, new Error('手动重连'))
                    else void connect(tab)
                  }}
                >
                  重连
                </button>
              </Show>
            </span>
          </div>

          <div class="term-tabs" role="tablist" aria-label="终端标签">
            {/* 行数据每次 updateTabs 都重建：标签状态（已结束 / 未连接）是就地改的，靠身份 diff 不会刷新。 */}
            <For each={tabs().map((t) => ({ id: t.id, label: tabLabel(t) }))}>
              {(row) => (
                <span class="term-tab-wrap" role="presentation">
                  {/* aria-selected 在 Solid 的 JSX 类型里只接受 'true' | 'false' 字符串。 */}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={row.id === activeId() ? 'true' : 'false'}
                    class={['term-tab', { 'is-active': row.id === activeId() }]}
                    title={row.id === activeId() ? '当前标签' : '切换到这个终端标签'}
                    onClick={() => {
                      const tab = tabs().find((x) => x.id === row.id)
                      if (tab) switchTab(tab)
                    }}
                  >
                    {row.label}
                  </button>
                  <button
                    type="button"
                    class="term-tab-x"
                    aria-label={`关闭${row.label}`}
                    title="关闭这个标签（结束会话）"
                    onClick={() => {
                      const tab = tabs().find((x) => x.id === row.id)
                      if (tab) closeTab(tab)
                    }}
                  >
                    ×
                  </button>
                </span>
              )}
            </For>
            <button type="button" class="term-tab-add" title="新建终端标签（新会话）" aria-label="新建终端标签" onClick={() => addTab()}>
              +
            </button>
          </div>

          <div class="term-tools">
            <button type="button" class="btn" title="保存常用命令，一键发到当前会话" onClick={() => togglePanel('snip')}>
              快捷命令
            </button>
            <button type="button" class="btn" title="把本机文件传到服务器，或从服务器下载（也可把文件直接拖到终端上）" onClick={() => togglePanel('xfer')}>
              传文件
            </button>
            <button type="button" class="btn" title="在回看缓冲里搜关键字并跳到那一行（Ctrl+Shift+F）" onClick={() => toggleSearch()}>
              搜索回看
            </button>
            <button type="button" class="btn btn-ghost" title="右键粘贴 / 选中即复制等操作习惯开关" onClick={() => togglePanel('opt')}>
              体验设置
            </button>
          </div>

          <Show when={panel() === 'sess'}>
            <SessionChooser
              sessions={sessions()}
              busy={sessionsBusy()}
              onResume={(info) => {
                const tab = active()
                if (tab) void restoreSession(tab, info)
              }}
              onCloseSession={(info) => void closeOne(info)}
              onNew={() => {
                setPanel('')
                const tab = active()
                if (tab && !tab.S.session) void connect(tab)
              }}
            />
          </Show>
          <Show when={panel() === 'hist'}>
            <HistoryPanel onFill={fillInput} onClose={() => setPanel('')} />
          </Show>
          <Show when={panel() === 'snip'}>
            <SnippetsPanel onRun={runSnippet} onFill={fillInput} say={say} onClose={() => setPanel('')} />
          </Show>
          <Show when={panel() === 'xfer'}>
            <TransferPanel
              available={fileAvailable()}
              files={droppedFiles()}
              onFilesConsumed={() => setDroppedFiles(null)}
              say={say}
              onClose={() => setPanel('')}
            />
          </Show>
          <Show when={panel() === 'search'}>
            <SearchPanel getText={() => active()?.term?.text() ?? ''} onJump={jumpToLine} onClose={() => setPanel('')} />
          </Show>
          <Show when={panel() === 'opt'}>
            <OptionsPanel say={say} onClose={() => setPanel('')} />
          </Show>

          <div
            class="term-stage"
            ref={(el) => (stageEl = el)}
            onClick={focusInput}
            onContextMenu={onContextMenu}
            onMouseUp={onSelectCopy}
            onDragOver={onDragOver}
            onDrop={onDrop}
          >
            <div class="term-screens" ref={(el) => (screensEl = el)} />
            <textarea
              ref={(el) => (inputEl = el)}
              class="term-input"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              aria-label="终端输入"
              onKeyDown={onKeyDown}
              onInput={(ev) => {
                if (ev.isComposing) return
                const value = ev.currentTarget.value
                if (!value) return
                ev.currentTarget.value = ''
                send(value)
              }}
              onPaste={(ev) => {
                const clip = ev.clipboardData?.getData('text') ?? ''
                if (!clip) return
                const lines = clip.split('\n').length
                if ((clip.length > 2000 || lines > 30) && !window.confirm(`内容较大（${clip.length} 字符 / ${lines} 行），确认粘贴到终端？`)) {
                  ev.preventDefault()
                }
              }}
            />
          </div>
          <div class="term-foot muted">{footText()}</div>
        </div>
      </Show>
    </section>
  )
}

/** 操作习惯存本机浏览器；面板与终端事件各读一份，避免跨组件共享状态。 */
function loadUxRightPaste(): boolean {
  try {
    const obj = JSON.parse(localStorage.getItem('kore.terminal.ux') || '{}') as { rightPaste?: boolean }
    return !!obj.rightPaste
  } catch {
    return false
  }
}

function loadUxSelectCopy(): boolean {
  try {
    const obj = JSON.parse(localStorage.getItem('kore.terminal.ux') || '{}') as { selectCopy?: boolean }
    return !!obj.selectCopy
  } catch {
    return false
  }
}
