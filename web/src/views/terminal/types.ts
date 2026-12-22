// 终端视图的协议类型与共享 UI 类型。
// 来源：kore-plugin-terminal/methods.go 的入参 / 结果 struct 与 info.json.method_capabilities；
// 字段名逐项对照，不臆造。只在本目录内使用。
import type { ApiError } from '../../api/client'

/** terminal.list 的会话条目（插件 internal/terminal/types.go Info）。 */
export interface SessionInfo {
  session_id: string
  client_id: string
  shell: string
  pid: number
  cols: number
  rows: number
  created_at: string
  last_active: string
  cursor: number
  eof: boolean
}

/** terminal.list 结果。 */
export interface ListResult {
  sessions: SessionInfo[]
  count: number
  max_sessions: number
}

/** terminal.create 结果。 */
export interface CreateResult {
  session_id: string
  client_id: string
  shell: string
  pid: number
  cols: number
  rows: number
}

/** terminal.read 结果；data 为 base64，cursor 是下次续读游标。 */
export interface ReadResult {
  data: string
  bytes: number
  cursor: number
  replay: boolean
  eof: boolean
}

/** terminal.attach 结果：会话快照 + 游标可恢复信息。 */
export interface AttachResult {
  session_id: string
  client_id: string
  attached: boolean
  cursor: number
  replay_bytes: number
  eof: boolean
  shell: string
  pid: number
  cols: number
  rows: number
  created_at: string
  last_active: string
  idle_expires_at: string
}

/** terminal.write / resize / close 的最小结果。 */
export interface WriteResult {
  written: number
}

export interface ResizeResult {
  cols: number
  rows: number
}

/** terminal.history 的条目。 */
export interface HistoryEntry {
  session_id: string
  seq: number
  at: string
  data: string
  bytes: number
  original_bytes: number
  truncated: boolean
}

/** terminal.history 结果。 */
export interface HistoryResult {
  enabled: boolean
  client_id: string
  session_id?: string
  entries: HistoryEntry[]
  count: number
  limit: number
  max_entries: number
  storage_error?: string
}

/** terminal.history.clear 结果。 */
export interface HistoryClearResult {
  cleared_sessions: number
  cleared_entries: number
}

/** /api/v1/plugins 的最小投影：只关心是否安装 / 启用。 */
export interface InstalledPlugin {
  id?: string
  enabled?: boolean
}

/** /api/v1/plugins 响应。 */
export interface PluginListResult {
  plugins?: InstalledPlugin[]
}

export type StatusTone = 'muted' | 'ok' | 'fail'

/** 顶部状态行：文案 + 语气 + 可折叠的原始错误。 */
export interface StatusState {
  text: string
  tone: StatusTone
  title?: string
  action?: string
  error?: ApiError
}

/** 当前打开的辅助面板（同一时刻只开一个）。 */
export type PanelName = '' | 'hist' | 'snip' | 'xfer' | 'search' | 'opt' | 'sess'

/** 终端会话的运行时状态（每个标签一份）。 */
export interface SessionState {
  session: string
  shell: string
  pid: number
  cols: number
  rows: number
  poll: number
  reading: boolean
  connecting: boolean
  eof: boolean
  idleAt: string
  cursor: number
  reconnecting: boolean
  histLines: string[] | null
  histCursor: number
  draftInput: string
}
