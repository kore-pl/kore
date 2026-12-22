// 文件管理的数据访问层：只经共享 client（apiGet / apiPost / invoke）发请求，不直接 fetch。
//
// 契约真源：
// - 内核 invoke 入口：internal/core/httpapi/handlers.go（POST /api/v1/invoke/{plugin}/{method}）
//   与 handlers_invoke.go（8 MiB 请求体上限、错误写回）；
// - 插件方法面：kore-plugin-file/internal/fileop（call.go 的方法表、各方法文件的结果 struct）；
// - 插件清单：kore-plugin-file/info.json 的 method_capabilities（本文件只用于可用性提示，不复制能力表）。
//
// 本文件同时收敛「后端错误 → 用户白话」：后端 message 原文必须原样到达界面，
// 但只读文件系统、目录非空这类可行动原因要翻译成「怎么办」，内部码只进日志与折叠区。
import { apiGet, invoke, toApiError } from '../../api/client'
import { formatBytes } from '../../utils/format'
import { t } from '../../i18n'
import type {
  FileBatchResult,
  FileChmodResult,
  FileCompressResult,
  FileCopyResult,
  FileDeleteResult,
  FileDownloadResult,
  FileEntry,
  FileExtractResult,
  FileListResult,
  FileMkdirResult,
  FileMoveResult,
  FileReadRangeResult,
  FileReadResult,
  FileRenameResult,
  FileSearchResult,
  FileStatResult,
  FileUploadChunkResult,
  FileUploadResult,
  FileUploadStatusResult,
  FileWriteRangeResult,
  FileWriteResult,
  PluginListResult,
  PluginStatus,
  TrashListResult,
  TrashPurgeResult,
  TrashRestoreResult,
} from './types'

/** 已安装插件列表（判断 file 插件是否可用）。 */
export const PLUGINS_ENDPOINT = '/api/v1/plugins'
/** 目录列表单批渲染上限：一次最多 200 行，其余「加载更多」。 */
export const LIST_PAGE = 200
/** 预览读取上限（file.read 默认值）：1 MiB。 */
export const MAX_READ = 1 << 20
/** 在线编辑 / 上传 / 下载的单帧上限：5 MiB（协议单帧 8 MiB，base64 膨胀后留余量）。 */
export const MAX_INLINE = 5 * 1024 * 1024
/** 分块上传的单块大小：4 MiB（base64 后约 5.33 MiB，低于协议单帧上限）。 */
export const CHUNK_SIZE = 4 * 1024 * 1024

/** 本地化文案：优先当前语言 → 中文主表 → 视图内兜底；绝不显示 key 名。 */
export function tr(key: string, fallback: string, params?: Record<string, string | number>): string {
  return t(key, params, fallback) || fallback
}

/** 相对根目录的展示路径：根目录显示为 "/"，其余 "/a/b"。 */
export function displayPath(path: string): string {
  return path ? `/${path}` : '/'
}

/** 拼接相对路径：base 为空时返回 name。 */
export function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name
}

/** 归档扩展名判定（与旧 files.js 的 isArchive 一致）。 */
export function isArchive(name: string): boolean {
  return /\.(zip|tar\.gz|tgz|tar)$/i.test(String(name || ''))
}

/** 单段名称校验：非空、非 . / ..、不含路径分隔符。 */
export function isBadName(name: string): boolean {
  return !name || name === '.' || name === '..' || /[/\\]/.test(name)
}

/** 字节数 → 可读大小（复用共享 1024 进制格式化）。 */
export function formatSize(value: number | null | undefined): string {
  return formatBytes(value)
}

// ===== 方法封装：方法名是完整限定名 <plugin-id>.<action> =====

export const fileApi = {
  list: (path: string): Promise<FileListResult> => invoke<FileListResult>('file', 'list', { path }),
  read: (path: string, maxBytes = MAX_READ): Promise<FileReadResult> =>
    invoke<FileReadResult>('file', 'read', { path, max_bytes: maxBytes }),
  readRange: (path: string, offset: number, limit: number): Promise<FileReadRangeResult> =>
    invoke<FileReadRangeResult>('file', 'readRange', { path, offset, limit }),
  write: (path: string, content: string, createIfMissing = true): Promise<FileWriteResult> =>
    invoke<FileWriteResult>('file', 'write', { path, content, create_if_missing: createIfMissing }),
  writeRange: (
    path: string,
    offset: number,
    dataBase64: string,
    expectedSha256?: string,
  ): Promise<FileWriteRangeResult> =>
    invoke<FileWriteRangeResult>('file', 'writeRange', {
      path,
      offset,
      data_base64: dataBase64,
      ...(expectedSha256 ? { expected_sha256: expectedSha256 } : {}),
    }),
  mkdir: (path: string, mode = '0755'): Promise<FileMkdirResult> =>
    invoke<FileMkdirResult>('file', 'mkdir', { path, mode }),
  rename: (path: string, name: string, overwrite = false): Promise<FileRenameResult> =>
    invoke<FileRenameResult>('file', 'rename', { path, name, overwrite }),
  delete: (path: string, recursive = false, permanent = false): Promise<FileDeleteResult> =>
    invoke<FileDeleteResult>('file', 'delete', { path, recursive, permanent }),
  stat: (path: string): Promise<FileStatResult> => invoke<FileStatResult>('file', 'stat', { path }),
  search: (params: Record<string, unknown>): Promise<FileSearchResult> =>
    invoke<FileSearchResult>('file', 'search', params),
  upload: (path: string, filename: string, dataBase64: string, overwrite: boolean): Promise<FileUploadResult> =>
    invoke<FileUploadResult>('file', 'upload', {
      path,
      filename,
      data_base64: dataBase64,
      overwrite,
    }),
  uploadChunk: (
    path: string,
    offset: number,
    dataBase64: string,
    totalSize: number,
  ): Promise<FileUploadChunkResult> =>
    invoke<FileUploadChunkResult>('file', 'uploadChunk', {
      path,
      offset,
      data_base64: dataBase64,
      total_size: totalSize,
    }),
  uploadStatus: (path: string): Promise<FileUploadStatusResult> =>
    invoke<FileUploadStatusResult>('file', 'uploadStatus', { path }),
  download: (path: string): Promise<FileDownloadResult> =>
    invoke<FileDownloadResult>('file', 'download', { path }),
  compress: (paths: string[], archivePath: string, format: string): Promise<FileCompressResult> =>
    invoke<FileCompressResult>('file', 'compress', { paths, archive_path: archivePath, format }),
  extract: (archivePath: string, destDir: string, overwrite: boolean): Promise<FileExtractResult> =>
    invoke<FileExtractResult>('file', 'extract', {
      archive_path: archivePath,
      dest_dir: destDir,
      overwrite,
    }),
  chmod: (path: string, mode: string, recursive: boolean): Promise<FileChmodResult> =>
    invoke<FileChmodResult>('file', 'chmod', { path, mode, recursive }),
  move: (src: string, dst: string, overwrite: boolean): Promise<FileMoveResult> =>
    invoke<FileMoveResult>('file', 'move', { src, dst, overwrite }),
  copy: (src: string, dst: string, overwrite: boolean): Promise<FileCopyResult> =>
    invoke<FileCopyResult>('file', 'copy', { src, dst, overwrite }),
  trashList: (limit: number): Promise<TrashListResult> =>
    invoke<TrashListResult>('file', 'trash.list', { limit }),
  trashRestore: (id: string, overwrite = false): Promise<TrashRestoreResult> =>
    invoke<TrashRestoreResult>('file', 'trash.restore', { id, overwrite }),
  trashPurge: (id: string, all = false): Promise<TrashPurgeResult> =>
    invoke<TrashPurgeResult>('file', 'trash.purge', { id, all }),
  batch: (op: string, items: Record<string, unknown>[]): Promise<FileBatchResult> =>
    invoke<FileBatchResult>('file', 'batch', { op, items }),
}

/** GET /api/v1/plugins → file 插件视图（未装返回 null）；signal 用于视图卸载时取消。 */
export async function fetchFilePlugin(signal?: AbortSignal): Promise<PluginStatus | null> {
  const data = await apiGet<PluginListResult>(PLUGINS_ENDPOINT, signal ? { signal } : {})
  return (data.plugins ?? []).find((plugin) => plugin.id === 'file') ?? null
}

// ===== 错误 → 白话 =====

const READONLY_FS_RE = /read-only file system|EROFS|只读文件系统/i

/** 只读位置写入失败：内部码与英文细节只进控制台，界面给「怎么办」。 */
export function readOnlyFsText(err: unknown): string {
  const apiError = toApiError(err)
  if (apiError.code !== 'E_INTERNAL') return ''
  const detail = typeof apiError.detail === 'string' ? apiError.detail : ''
  if (!READONLY_FS_RE.test(apiError.message) && !READONLY_FS_RE.test(detail)) return ''
  console.warn('[kore/files] 只读位置写入失败（内部信息仅日志保留）:', apiError.message, detail)
  return tr('files.err.readOnlyFs', '这个位置不能写文件，请点到 home 或你的站点目录再试')
}

/** 错误原文：后端 message 原样保留，detail 不重复拼接；未知错误给兜底。 */
export function errorText(err: unknown): string {
  const readonly = readOnlyFsText(err)
  if (readonly) return readonly
  const apiError = toApiError(err)
  let text = apiError.message ? String(apiError.message) : tr('files.err.unknown', '未知错误')
  const detail =
    typeof apiError.detail === 'string'
      ? apiError.detail
      : apiError.detail === undefined || apiError.detail === null
        ? ''
        : JSON.stringify(apiError.detail)
  if (detail && text.indexOf(detail) < 0) text += `（${detail}）`
  return text
}

/** 按动作给「怎么办」提示；没有更具体的建议时返回空串。 */
export function hintFor(action: string, err: unknown): string {
  const apiError = toApiError(err)
  const message = String(apiError.message || '')
  if (/单帧|过大|超过.*上传|超过.*下载/.test(message)) {
    return tr('files.hint.frameLimit', '单帧上限 8 MiB，大文件请先压缩或用终端上传。')
  }
  if (apiError.code === 'E_CONFLICT') {
    return tr('files.hint.conflict', '目标已存在：勾选「覆盖」后重试，或换一个名称。')
  }
  if (apiError.code === 'E_RATELIMIT') {
    return tr('files.hint.rateLimit', '插件正在冷启动或排队已满，等几秒再重试。')
  }
  if (apiError.code === 'E_LIMIT') {
    return tr('files.hint.limit', '请求太大或并发太多：减少单次文件数，或稍后重试。')
  }
  if (apiError.code === 'E_UNAUTHORIZED') {
    return tr(
      'files.hint.unauthorized',
      '确认已登录，且文件管理插件已获所需权限（插件管理里可查看）；会话过期请重新登录。',
    )
  }
  if (apiError.code === 'E_UPSTREAM') {
    return tr('files.hint.upstream', '文件管理插件进程异常：到插件管理重启它，再回来重试。')
  }
  if (action === 'extract') {
    return tr('files.hint.extract', '解压先整包校验路径安全，含 .. / 绝对路径的条目会整包拒绝。')
  }
  if (action === 'chmod') {
    return tr('files.hint.chmod', 'mode 用八进制；目录必须保留执行位（如 0755）。')
  }
  if (action === 'search') {
    return tr('files.hint.search', '按文件名支持通配（如 *.log）；按内容只搜文本文件，单文件上限 1 MiB。')
  }
  if (action === 'copy' && apiError.code === 'E_CONFLICT') {
    return tr('files.hint.copyConflict', '目标已存在：勾选「覆盖同名」后重试，或换一个目录。')
  }
  if (action === 'rename') {
    return tr('files.hint.rename', '只支持同目录改名；同名冲突时换个名字，要换目录请用「移动」。')
  }
  if (action === 'batch') {
    return tr('files.hint.batch', '批量里单条失败不影响其他条目；失败项会逐条列出原因，可修好后重试。')
  }
  if (action === 'restore') {
    return tr('files.hint.restore', '原路径已有同名项：确认覆盖恢复，或先移走它。')
  }
  return ''
}

/**
 * invoke 失败里区分「插件没装 / 方法不存在 / 其它」：
 * 内核把插件侧 E_NOTFOUND 原样回传（未知方法）或由 supervisor 报插件不存在。
 */
export function invokeFailureKind(err: unknown): 'plugin' | 'method' | '' {
  const apiError = toApiError(err)
  if (apiError.code !== 'E_NOTFOUND') return ''
  const message = String(apiError.message || '')
  if (/未知方法|unknown method|method/i.test(message)) return 'method'
  if (/插件|plugin/i.test(message)) return 'plugin'
  return 'plugin'
}

// ===== base64 / 摘要 / 本地文件读取 =====

/** 字节 → base64（分段，避免大数组一次性展开爆栈）。 */
export function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  const STEP = 0x8000
  for (let i = 0; i < bytes.length; i += STEP) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + STEP)))
  }
  return btoa(parts.join(''))
}

/** base64 → 字节。 */
export function base64ToBytes(encoded: string): Uint8Array {
  const raw = atob(encoded || '')
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i)
  return out
}

/** SHA-256 十六进制摘要；非安全上下文 / 不支持时返回 null（关闭乐观锁而不是假校验）。 */
export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (!(typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest)) return null
  try {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

/** 读整个本地文件为 base64。 */
export async function fileToBase64(file: File): Promise<string> {
  return bytesToBase64(new Uint8Array(await file.arrayBuffer()))
}

/** 只读本地文件的 [start, end) 区间为 base64，避免把大文件整个读进内存。 */
export async function fileRangeToBase64(file: File, start: number, end: number): Promise<string> {
  const chunk = await file.slice(start, end).arrayBuffer()
  return bytesToBase64(new Uint8Array(chunk))
}

/** UTF-8 严格解码；非法字节返回 null（界面据此拒绝在线编辑）。 */
export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** 含 NUL 字节即按二进制处理（与旧 files.js 的判定一致）。 */
export function looksBinary(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i += 1) if (bytes[i] === 0) return true
  return false
}

/** 目录条目：目录在前，再按中文名排序（与旧 files.js 一致）。 */
export function sortEntries(entries: FileEntry[]): FileEntry[] {
  return entries.slice().sort((a, b) => {
    if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1
    return String(a.name).localeCompare(String(b.name), 'zh-CN')
  })
}

/** 归档默认文件名：当前目录名 + 时间戳 + .zip（与旧 files-l2.js 的 dirBase + stamp 一致）。 */
export function defaultArchiveName(currentPath: string): string {
  const base = currentPath ? (currentPath.split('/').pop() ?? 'root') : 'root'
  const date = new Date()
  const pad = (n: number): string => (n < 10 ? `0${n}` : String(n))
  const stamp =
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `${base}-${stamp}.zip`
}

/** 归档默认解压目录：同目录下去掉归档扩展名的文件夹。 */
export function defaultExtractDest(entry: FileEntry): string {
  const slash = entry.path.lastIndexOf('/')
  const dir = slash >= 0 ? entry.path.slice(0, slash) : ''
  const base = (slash >= 0 ? entry.path.slice(slash + 1) : entry.path).replace(/\.(zip|tar\.gz|tgz|tar)$/i, '')
  return dir ? `${dir}/${base}` : base
}
