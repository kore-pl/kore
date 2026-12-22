// file 插件的显式协议类型：逐字段对齐 kore-plugin-file/internal/fileop 的 Go 结构。
// 真源：contracts.go / transfer.go / edit_range.go / archive.go / extract.go / attrs.go /
// move.go / rename.go / copy.go / search.go / trash_types.go / batch.go / upload_chunk.go。
// 本文件只描述线上形状，不含展示逻辑；未知字段不臆造（Go 侧没有的字段这里也没有）。

/** 目录条目（file.list 的 entries[]）。 */
export interface FileEntry {
  name: string
  path: string
  is_dir: boolean
  size: number
  mode: string
  mod_time: string
  is_symlink: boolean
  uid: number
  gid: number
}

/** file.list 结果。path 为相对配置根目录的路径，根目录是 "."。 */
export interface FileListResult {
  path: string
  entries: FileEntry[]
  count: number
}

/** file.read 结果；二进制文件省略 content。 */
export interface FileReadResult {
  path: string
  content?: string
  size: number
  truncated: boolean
  is_binary: boolean
}

/** file.readRange 结果（base64 内容，适合二进制）。 */
export interface FileReadRangeResult {
  path: string
  offset: number
  size: number
  returned: number
  truncated: boolean
  data_base64: string
}

/** file.write 结果。 */
export interface FileWriteResult {
  path: string
  size: number
  mod_time: string
  created: boolean
}

/** file.writeRange 结果；sha256 是写后整文件摘要，供下一次乐观锁使用。 */
export interface FileWriteRangeResult {
  path: string
  offset: number
  written: number
  size: number
  sha256: string
}

/** file.mkdir 结果。 */
export interface FileMkdirResult {
  path: string
  mode: string
  created: boolean
}

/** file.delete 结果；默认进回收站时 trash_id 指向条目。 */
export interface FileDeleteResult {
  path: string
  deleted: boolean
  permanent: boolean
  trash_id?: string
}

/** file.stat 结果。 */
export interface FileStatResult {
  path: string
  size: number
  mode: string
  owner: { uid: number; gid: number }
  mod_time: string
  is_dir: boolean
  is_symlink: boolean
}

/** file.rename 结果。 */
export interface FileRenameResult {
  from: string
  to: string
  renamed: boolean
  method: string
}

/** file.move 结果。 */
export interface FileMoveResult {
  from: string
  to: string
  moved: boolean
  method: string
}

/** file.copy 结果。 */
export interface FileCopyResult {
  from: string
  to: string
  copied: boolean
  kind: string
  entries: number
  bytes: number
}

/** file.chmod 结果。 */
export interface FileChmodResult {
  path: string
  mode: string
  changed: number
}

/** file.compress 结果。 */
export interface FileCompressResult {
  archive_path: string
  size_bytes: number
  entries: number
  format: string
}

/** file.extract 结果。 */
export interface FileExtractResult {
  extracted: number
  skipped: string[] | null
  bytes: number
  format: string
}

/** file.search 的 entries[]：文件名命中 line=0，内容命中带行号与预览。 */
export interface FileSearchMatch {
  path: string
  name: string
  is_dir: boolean
  size: number
  mode: string
  mod_time: string
  is_symlink: boolean
  line: number
  preview: string
}

/** file.search 结果。 */
export interface FileSearchResult {
  path: string
  pattern: string
  content: string
  scanned: number
  matched: number
  skipped: number
  truncated: boolean
  entries: FileSearchMatch[]
}

/** 回收站条目（file.trash.list 的 entries[]，也是 meta.json 的形状）。 */
export interface TrashEntry {
  id: string
  path: string
  kind: string
  size: number
  deleted_at: string
}

/** file.trash.list 结果。 */
export interface TrashListResult {
  count: number
  total: number
  skipped: number
  truncated: boolean
  entries: TrashEntry[]
}

/** file.trash.restore 结果。 */
export interface TrashRestoreResult {
  id: string
  path: string
  restored: boolean
}

/** file.trash.purge 结果。 */
export interface TrashPurgeResult {
  purged: number
  all: boolean
}

/** file.upload 结果。 */
export interface FileUploadResult {
  path: string
  filename: string
  size: number
  sha256: string
  created: boolean
}

/** file.uploadChunk 结果；received 是后端真实已落盘字节。 */
export interface FileUploadChunkResult {
  path: string
  received: number
  total_size?: number
  complete: boolean
  replayed: boolean
}

/** file.uploadStatus 结果；received 即断点续传应使用的 offset。 */
export interface FileUploadStatusResult {
  path: string
  received: number
  exists: boolean
}

/** file.download 结果。 */
export interface FileDownloadResult {
  filename: string
  size_bytes: number
  data_base64: string
}

/** file.batch 单条目错误（只含协议码与人话）。 */
export interface FileBatchError {
  code: string
  message: string
}

/** file.batch 单条目结果。 */
export interface FileBatchItemResult {
  index: number
  op: string
  path: string
  from: string
  to: string
  ok: boolean
  trash_id?: string
  error?: FileBatchError
}

/** file.batch 结果：部分失败不影响其它条目，逐项交代。 */
export interface FileBatchResult {
  op: string
  total: number
  succeeded: number
  failed: number
  items: FileBatchItemResult[]
}

/** GET /api/v1/plugins 的单插件视图（只取本视图用到的字段）。 */
export interface PluginStatus {
  id: string
  name: string
  version: string
  state: string
  desired: string
  enabled: boolean
}

/** GET /api/v1/plugins 响应。 */
export interface PluginListResult {
  plugins: PluginStatus[]
}

/** 目录视图 / 搜索 / 回收站三种主视图。 */
export type FilesView = 'files' | 'search' | 'trash'

/** 插件可用性：空态文案与可执行出口都由它决定。 */
export type Availability = 'unknown' | 'ready' | 'plugin-missing' | 'plugin-disabled' | 'method-missing'

/** 状态行语气（复用 .row-note 的 ok / fail）。 */
export type StatusTone = 'muted' | 'ok' | 'fail'

/** 状态行：text 已本地化，tone 决定颜色。 */
export interface StatusLine {
  text: string
  tone: StatusTone
}

/** 右侧预览面板的状态。 */
export interface PreviewState {
  entry: FileEntry
  loading: boolean
  error: string
  content: string
  binary: boolean
  truncated: boolean
  size: number
}

/** 在线编辑器状态：sha 为 null 表示浏览器不支持摘要，关闭乐观锁。 */
export interface EditorState {
  entry: FileEntry
  text: string
  sha: string | null
  size: number
}

/** 上传弹层的进度状态。 */
export interface UploadState {
  running: boolean
  label: string
  detail: string
  percent: number | null
  failed: string[]
  canResume: boolean
}

/** 弹层状态机：每个 kind 自带所需上下文，Dialogs.tsx 按 kind 渲染。 */
export type DialogState =
  | { kind: 'new'; isDir: boolean }
  | { kind: 'delete'; entries: FileEntry[] }
  | { kind: 'upload'; files: File[] }
  | { kind: 'compress'; entries: FileEntry[]; suggestedName: string }
  | { kind: 'extract'; entry: FileEntry; defaultDest: string }
  | { kind: 'chmod'; entry: FileEntry; defaultMode: string }
  | { kind: 'move'; entry: FileEntry; defaultDst: string }
  | { kind: 'copy'; entry: FileEntry; startPath: string }
  | { kind: 'batch-move'; entries: FileEntry[] }
  | { kind: 'info'; entry: FileEntry | null }
  | { kind: 'purge'; ids: string[]; all: boolean; count: number }
  | { kind: 'restore-conflict'; ids: string[]; failed: string[] }
