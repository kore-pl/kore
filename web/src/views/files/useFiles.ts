// 文件管理控制器：状态、数据加载与全部写操作都收在这里，组件只读访问器 + 调动作。
//
// 生命周期纪律（conventions.md §3 / §5）：
// - onSettled 里做首次加载，并返回清理函数：卸载后置 disposed、递增 generation、
//   取消上传、清定时器与已创建的 object URL，迟到的异步结果一律丢弃；
// - 不用轮询：没有定时拉取，长任务（分块上传）只在用户动作里推进；
// - 写信号只发生在事件处理、onSettled 或 await 之后，不在组件体里写。
import { createMemo, createSignal, onSettled } from 'solid-js'
import { toApiError } from '../../api/client'
import type { ApiError } from '../../api/client'
import {
  CHUNK_SIZE,
  LIST_PAGE,
  MAX_INLINE,
  MAX_READ,
  base64ToBytes,
  decodeUtf8,
  defaultArchiveName,
  defaultExtractDest,
  displayPath,
  errorText,
  fetchFilePlugin,
  fileApi,
  fileRangeToBase64,
  fileToBase64,
  // formatSize 与其它显示工具同在 api.ts，此前漏导入（TS2304）。
  formatSize,
  hintFor,
  invokeFailureKind,
  isBadName,
  joinPath,
  looksBinary,
  sha256Hex,
  sortEntries,
  tr,
  bytesToBase64,
} from './api'
import type {
  Availability,
  DialogState,
  EditorState,
  FileBatchResult,
  FileEntry,
  FileSearchMatch,
  FileSearchResult,
  FileStatResult,
  FilesView,
  PreviewState,
  StatusLine,
  StatusTone,
  TrashEntry,
  UploadState,
} from './types'

/** 断点续传记录：只记失败的大文件，成功后移除。 */
interface ResumeItem {
  file: File
  path: string
  totalSize: number
}

/** 控制器对外的完整能力面：访问器 + 动作。 */
export interface FilesController {
  // 目录
  path: () => string
  entries: () => FileEntry[]
  visibleEntries: () => FileEntry[]
  hasMore: () => boolean
  checked: () => ReadonlySet<string>
  checkedEntries: () => FileEntry[]
  selectAllState: () => 'none' | 'some' | 'all'
  selected: () => FileEntry | null
  view: () => FilesView
  loading: () => boolean
  listError: () => ApiError | null
  status: () => StatusLine
  availability: () => Availability
  availabilityDetail: () => string
  // 搜索
  searchMode: () => 'name' | 'content'
  searchQuery: () => string
  searchResult: () => FileSearchResult | null
  searching: () => boolean
  // 回收站
  trashEntries: () => TrashEntry[]
  trashTotal: () => number
  trashChecked: () => ReadonlySet<string>
  trashCheckedIds: () => string[]
  trashLoading: () => boolean
  trashError: () => ApiError | null
  // 预览 / 编辑 / 改名
  preview: () => PreviewState | null
  editor: () => EditorState | null
  renaming: () => string | null
  // 弹层 / 上传
  dialog: () => DialogState | null
  upload: () => UploadState
  // 导航与列表
  navigate: (path: string) => void
  goUp: () => void
  refresh: () => Promise<void>
  loadMore: () => void
  retryAvailability: () => void
  selectEntry: (entry: FileEntry) => void
  openSearchHit: (entry: FileSearchMatch) => void
  toggleChecked: (path: string) => void
  toggleAll: () => void
  clearChecked: () => void
  bindFileInput: (el: HTMLInputElement) => void
  requestUpload: () => void
  handleFilesPicked: (files: File[]) => void
  // 搜索 / 回收站切换
  setSearchMode: (mode: 'name' | 'content') => void
  setSearchQuery: (query: string) => void
  runSearch: () => Promise<void>
  clearSearch: () => void
  showTrash: () => Promise<void>
  showFiles: () => Promise<void>
  toggleTrashChecked: (id: string) => void
  // 弹层入口
  openNewEntry: (isDir: boolean) => void
  openDelete: (entry: FileEntry) => void
  openBatchDelete: () => void
  openBatchMove: () => void
  openCompress: () => void
  openExtract: (entry: FileEntry) => void
  openChmod: (entry: FileEntry) => void
  openMove: (entry: FileEntry) => void
  openCopy: (entry: FileEntry) => void
  openInfo: (entry: FileEntry | null) => void
  openPurge: (ids: string[], all: boolean) => void
  openRenameTarget: () => void
  openCopyTarget: () => void
  openInfoTarget: () => void
  closeDialog: () => void
  // 弹层执行器（成功 resolves，失败抛出，由弹层显示 errText + hint）
  createEntry: (name: string, isDir: boolean) => Promise<void>
  deleteEntries: (entries: FileEntry[], recursive: boolean) => Promise<FileBatchResult>
  moveEntries: (entries: FileEntry[], target: string) => Promise<FileBatchResult>
  compressEntries: (entries: FileEntry[], name: string, format: string) => Promise<void>
  extractEntry: (entry: FileEntry, dest: string, overwrite: boolean) => Promise<void>
  chmodEntry: (entry: FileEntry, mode: string, recursive: boolean) => Promise<void>
  moveEntry: (entry: FileEntry, dst: string, overwrite: boolean) => Promise<void>
  copyEntry: (entry: FileEntry, dst: string, overwrite: boolean) => Promise<void>
  listDirs: (path: string) => Promise<FileEntry[]>
  statEntry: (entry: FileEntry | null) => Promise<FileStatResult>
  restoreTrash: (ids: string[]) => Promise<{ failed: string[]; conflicts: string[] }>
  confirmRestoreOverwrite: (ids: string[]) => Promise<void>
  purgeTrash: (ids: string[], all: boolean) => Promise<{ count: number; failed: string[] }>
  // 行内动作
  startRename: (entry: FileEntry) => void
  commitRename: (name: string) => Promise<boolean>
  cancelRename: () => void
  startEdit: (entry: FileEntry) => Promise<void>
  saveEdit: (text: string) => Promise<void>
  cancelEdit: () => void
  downloadEntry: (entry: FileEntry) => Promise<void>
  uploadFiles: (files: File[], overwrite: boolean) => Promise<void>
  resumeUpload: () => Promise<void>
  cancelUpload: () => void
}

export function useFiles(): FilesController {
  // ===== 状态 =====
  const [path, setPath] = createSignal('')
  const [entries, setEntries] = createSignal<FileEntry[]>([])
  const [checked, setChecked] = createSignal<ReadonlySet<string>>(new Set<string>())
  const [selected, setSelected] = createSignal<FileEntry | null>(null)
  const [view, setView] = createSignal<FilesView>('files')
  const [listShown, setListShown] = createSignal(LIST_PAGE)
  const [loading, setLoading] = createSignal(false)
  const [listError, setListError] = createSignal<ApiError | null>(null)
  const [status, setStatus] = createSignal<StatusLine>({ text: '', tone: 'muted' })
  const [availability, setAvailability] = createSignal<Availability>('unknown')
  const [availabilityDetail, setAvailabilityDetail] = createSignal('')
  const [searchMode, setSearchMode] = createSignal<'name' | 'content'>('name')
  const [searchQuery, setSearchQuery] = createSignal('')
  const [searchResult, setSearchResult] = createSignal<FileSearchResult | null>(null)
  const [searching, setSearching] = createSignal(false)
  const [trashEntries, setTrashEntries] = createSignal<TrashEntry[]>([])
  const [trashTotal, setTrashTotal] = createSignal(0)
  const [trashChecked, setTrashChecked] = createSignal<ReadonlySet<string>>(new Set<string>())
  const [trashLoading, setTrashLoading] = createSignal(false)
  const [trashError, setTrashError] = createSignal<ApiError | null>(null)
  const [preview, setPreview] = createSignal<PreviewState | null>(null)
  const [editor, setEditor] = createSignal<EditorState | null>(null)
  const [renaming, setRenaming] = createSignal<string | null>(null)
  const [dialog, setDialog] = createSignal<DialogState | null>(null)
  const [upload, setUpload] = createSignal<UploadState>({
    running: false,
    label: '',
    detail: '',
    percent: null,
    failed: [],
    canResume: false,
  })

  // ===== 非响应式守卫 / 清理簿 =====
  let disposed = false
  let generation = 0
  let previewGeneration = 0
  let searchGeneration = 0
  let uploadCancelled = false
  let resumeList: ResumeItem[] = []
  let pendingSelect: string | null = null
  let fileInputEl: HTMLInputElement | null = null
  let availabilityController: AbortController | null = null
  const pendingUrls = new Set<string>()
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>()

  function later(fn: () => void, ms: number): void {
    const id = setTimeout(() => {
      pendingTimers.delete(id)
      fn()
    }, ms)
    pendingTimers.add(id)
  }

  function setStatusLine(text: string, tone: StatusTone = 'muted'): void {
    setStatus({ text, tone })
  }

  // ===== 派生 =====
  const checkedEntries = createMemo(() => entries().filter((entry) => checked().has(entry.path)))
  const visibleEntries = createMemo(() => entries().slice(0, listShown()))
  const hasMore = () => entries().length > listShown()
  const selectAllState = (): 'none' | 'some' | 'all' => {
    const total = entries().length
    const picked = checked().size
    if (picked === 0) return 'none'
    return picked >= total ? 'all' : 'some'
  }
  const trashCheckedIds = createMemo(() =>
    trashEntries()
      .filter((item) => trashChecked().has(item.id))
      .map((item) => item.id),
  )

  // ===== 目录列表 =====
  function applyListing(data: { path: string; entries: FileEntry[] }): FileEntry[] {
    const normalized = data.path === '.' ? '' : data.path
    setPath(normalized)
    const sorted = sortEntries(data.entries ?? [])
    setEntries(sorted)
    setListShown(LIST_PAGE)
    // 勾选只保留仍存在的条目，避免目录切换后“幽灵选择”。
    setChecked((prev) => new Set(sorted.filter((entry) => prev.has(entry.path)).map((entry) => entry.path)))
    setSelected((prev) => (prev ? (sorted.find((entry) => entry.path === prev.path) ?? null) : null))
    if (pendingSelect) {
      const target = sorted.find((entry) => entry.path === pendingSelect) ?? null
      pendingSelect = null
      if (target) {
        setSelected(target)
        void loadPreview(target)
      }
    }
    return sorted
  }

  async function loadDirectory(target: string): Promise<void> {
    const gen = ++generation
    setLoading(true)
    setListError(null)
    setStatusLine(tr('files.status.loading', '正在读取 {path}…', { path: displayPath(target) }))
    try {
      const data = await fileApi.list(target || '.')
      if (gen !== generation || disposed) return
      const sorted = applyListing(data)
      setAvailability('ready')
      setAvailabilityDetail('')
      setStatusLine(
        tr('files.status.total', '共 {n} 项 · {path}', { n: sorted.length, path: displayPath(data.path === '.' ? '' : data.path) }),
        'ok',
      )
    } catch (err) {
      if (gen !== generation || disposed) return
      await classifyListFailure(err, gen)
    } finally {
      if (gen === generation) setLoading(false)
    }
  }

  async function refresh(): Promise<void> {
    if (view() === 'trash') return showTrash()
    return loadDirectory(path())
  }

  /** 列表失败：先分清插件没装 / 没启用 / 方法不存在，其余按普通错误展示。 */
  async function classifyListFailure(err: unknown, gen: number): Promise<void> {
    const kind = invokeFailureKind(err)
    setEntries([])
    if (kind) {
      availabilityController?.abort()
      const controller = new AbortController()
      availabilityController = controller
      try {
        const plugin = await fetchFilePlugin(controller.signal)
        if (disposed || controller.signal.aborted || gen !== generation) return
        if (!plugin) {
          setAvailability('plugin-missing')
          setAvailabilityDetail(
            tr(
              'files.plugin.missingDetail',
              '文件管理插件还没有安装。装好「文件管理」插件后，这里就能浏览、上传和编辑文件。',
            ),
          )
          return
        }
        if (!plugin.enabled || plugin.desired === 'disabled' || plugin.state === 'stopped') {
          setAvailability('plugin-disabled')
          setAvailabilityDetail(
            tr('files.plugin.disabledDetail', '文件管理插件当前没有启用（状态：{state}）。到插件管理里启用后再回来。', {
              state: plugin.state || 'stopped',
            }),
          )
          return
        }
        if (kind === 'method') {
          setAvailability('method-missing')
          setAvailabilityDetail(
            tr(
              'files.plugin.methodDetail',
              '已安装的文件管理插件版本较旧，缺少这个功能。升级插件后再试。',
            ),
          )
          return
        }
        if (plugin.state === 'failed') {
          setAvailability('plugin-disabled')
          setAvailabilityDetail(
            tr('files.plugin.failedDetail', '文件管理插件启动失败（状态：failed）。到插件管理看日志并重启后再回来。'),
          )
          return
        }
      } catch (probeErr) {
        if (disposed || controller.signal.aborted || gen !== generation) return
        console.warn('[kore/files] 插件可用性探测失败', probeErr)
      }
    }
    if (gen !== generation) return
    setAvailability('ready')
    setListError(toApiError(err))
    setStatusLine(`${tr('files.status.readFail', '读取失败：')}${errorText(err)}`, 'fail')
  }

  function retryAvailability(): void {
    setAvailability('unknown')
    setAvailabilityDetail('')
    setListError(null)
    void refresh()
  }

  function navigate(next: string): void {
    setView('files')
    setSearchResult(null)
    setPath(next)
    setSelected(null)
    setChecked(new Set<string>())
    setRenaming(null)
    setListShown(LIST_PAGE)
    void loadDirectory(next)
  }

  function goUp(): void {
    const current = path()
    if (!current) return
    const slash = current.lastIndexOf('/')
    navigate(slash >= 0 ? current.slice(0, slash) : '')
  }

  function loadMore(): void {
    setListShown((shown) => shown + LIST_PAGE)
  }

  function toggleChecked(target: string): void {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(target)) next.delete(target)
      else next.add(target)
      return next
    })
  }

  function toggleAll(): void {
    setChecked((prev) => (prev.size >= entries().length ? new Set<string>() : new Set(entries().map((entry) => entry.path))))
  }

  function clearChecked(): void {
    setChecked(new Set<string>())
  }

  // ===== 预览 / 选择 =====
  async function loadPreview(entry: FileEntry): Promise<void> {
    const gen = ++previewGeneration
    if (entry.is_dir) {
      setPreview({ entry, loading: false, error: '', content: '', binary: false, truncated: false, size: 0 })
      return
    }
    setPreview({ entry, loading: true, error: '', content: '', binary: false, truncated: false, size: entry.size })
    try {
      const data = await fileApi.read(entry.path, MAX_READ)
      if (gen !== previewGeneration || disposed) return
      setPreview({
        entry,
        loading: false,
        error: '',
        content: data.content ?? '',
        binary: data.is_binary,
        truncated: data.truncated,
        size: data.size,
      })
    } catch (err) {
      if (gen !== previewGeneration || disposed) return
      setPreview({
        entry,
        loading: false,
        error: errorText(err),
        content: '',
        binary: false,
        truncated: false,
        size: entry.size,
      })
    }
  }

  /** 搜索结果行：目录直接进入；文件进入父目录并选中它。 */
  function openSearchHit(entry: FileSearchMatch): void {
    if (entry.is_dir) {
      navigate(entry.path)
      return
    }
    const slash = entry.path.lastIndexOf('/')
    pendingSelect = entry.path
    navigate(slash >= 0 ? entry.path.slice(0, slash) : '')
  }

  function selectEntry(entry: FileEntry): void {
    if (entry.is_dir) {
      navigate(entry.path)
      return
    }
    setSelected(entry)
    setRenaming(null)
    void loadPreview(entry)
  }

  // ===== 在线编辑（readRange / writeRange + sha 乐观锁）=====
  async function startEdit(entry: FileEntry): Promise<void> {
    if (entry.size > MAX_INLINE) {
      setStatusLine(tr('files.edit.tooLarge', '文件过大，仅支持预览，不支持在线编辑'), 'fail')
      return
    }
    setStatusLine(tr('files.edit.loading', '正在加载编辑器…'))
    try {
      const data = await fileApi.readRange(entry.path, 0, MAX_INLINE)
      const bytes = base64ToBytes(data.data_base64)
      if (looksBinary(bytes)) {
        setStatusLine(tr('files.edit.binaryNoEdit', '二进制文件不支持编辑'), 'fail')
        return
      }
      const text = decodeUtf8(bytes)
      if (text === null) {
        setStatusLine(tr('files.edit.notUtf8', '文件不是 UTF-8 文本，暂不支持在线编辑'), 'fail')
        return
      }
      const sha = await sha256Hex(bytes)
      if (disposed || selected()?.path !== entry.path) return
      setEditor({ entry, text, sha, size: bytes.length })
      setStatusLine(
        tr('files.edit.loaded', '已加载 {size}{note}', {
          size: formatSize(bytes.length),
          note: sha
            ? tr('files.edit.shaNote', '，保存时校验摘要')
            : tr('files.edit.noShaNote', '（浏览器不支持摘要，关闭乐观锁）'),
        }),
        'ok',
      )
    } catch (err) {
      setStatusLine(`${tr('files.edit.openFail', '打开编辑器失败：')}${errorText(err)}`, 'fail')
    }
  }

  async function saveEdit(text: string): Promise<void> {
    const current = editor()
    if (!current) return
    const bytes = new TextEncoder().encode(text)
    if (bytes.length > MAX_INLINE) {
      throw new Error(tr('files.edit.contentTooLarge', '内容超过单帧上限，请拆分文件'))
    }
    const result = await fileApi.writeRange(
      current.entry.path,
      0,
      bytesToBase64(bytes),
      current.sha ?? undefined,
    )
    setEditor(null)
    setStatusLine(tr('files.edit.saved', '已保存（{size}）', { size: formatSize(result.size) }), 'ok')
    await refresh()
  }

  function cancelEdit(): void {
    setEditor(null)
    setStatusLine(tr('files.edit.exited', '已退出编辑'), 'ok')
  }

  // ===== 行内改名 =====
  function startRename(entry: FileEntry): void {
    setRenaming(entry.path)
  }

  function cancelRename(): void {
    setRenaming(null)
  }

  async function commitRename(name: string): Promise<boolean> {
    const targetPath = renaming()
    const entry = targetPath ? entries().find((item) => item.path === targetPath) : undefined
    if (!entry) {
      setRenaming(null)
      return false
    }
    const next = name.trim()
    if (isBadName(next) || next === '.trash') {
      setStatusLine(
        tr('files.rename.invalid', '名称不合法：不能为空、不能含 / 或 \\，也不能是保留名 .trash'),
        'fail',
      )
      return false
    }
    if (next === entry.name) {
      setRenaming(null)
      return true
    }
    try {
      const result = await fileApi.rename(entry.path, next)
      setRenaming(null)
      setStatusLine(
        tr('files.rename.done', '已改名：{from} → {to}', {
          from: displayPath(result.from),
          to: displayPath(result.to),
        }),
        'ok',
      )
      await refresh()
      return true
    } catch (err) {
      if (toApiError(err).code === 'E_CONFLICT') {
        setStatusLine(tr('files.rename.conflict', '同名已存在，换个名字'), 'fail')
      } else {
        setStatusLine(
          `${tr('files.rename.fail', '改名失败：')}${errorText(err)} ${hintFor('rename', err)}`.trim(),
          'fail',
        )
      }
      return false
    }
  }

  // ===== 下载 =====
  async function downloadEntry(entry: FileEntry): Promise<void> {
    if (entry.size > MAX_INLINE) {
      setStatusLine(
        tr('files.download.tooLarge', '未下载：{path} 为 {size}，超过 5 MiB。单帧上限 8 MiB，大文件请先压缩或用终端下载。', {
          path: displayPath(entry.path),
          size: formatSize(entry.size),
        }),
        'fail',
      )
      return
    }
    try {
      const data = await fileApi.download(entry.path)
      const bytes = base64ToBytes(data.data_base64)
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/octet-stream' }))
      pendingUrls.add(url)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = data.filename || entry.name
      anchor.rel = 'noopener'
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      later(() => {
        URL.revokeObjectURL(url)
        pendingUrls.delete(url)
      }, 4000)
      setStatusLine(
        tr('files.download.done', '已下载 {path}（{size}）', {
          path: displayPath(entry.path),
          size: formatSize(data.size_bytes),
        }),
        'ok',
      )
    } catch (err) {
      setStatusLine(`${tr('files.download.fail', '下载失败：')}${errorText(err)} ${hintFor('download', err)}`.trim(), 'fail')
    }
  }

  // ===== 上传（小文件整包 / 大文件分块 + 断点续传）=====
  function bindFileInput(el: HTMLInputElement): void {
    fileInputEl = el
  }

  function requestUpload(): void {
    fileInputEl?.click()
  }

  function handleFilesPicked(files: File[]): void {
    if (!files.length) return
    setDialog({ kind: 'upload', files })
  }

  function setUploadProgress(label: string, detail = '', percent: number | null = null): void {
    setUpload((prev) => ({ ...prev, label, detail, percent }))
  }

  /** 用户取消：用带 name 的错误与真实失败区分，避免把「取消」记成失败明细。 */
  function cancelledError(): Error {
    const error = new Error(tr('files.upload.cancelled', '上传已取消'))
    error.name = 'UploadCancelled'
    return error
  }

  function isCancelledError(err: unknown): boolean {
    return err instanceof Error && err.name === 'UploadCancelled'
  }

  /** 从 offset 起逐块上传；游标严格跟随后端 received，不用本地 end 猜。 */
  async function chunkedUpload(file: File, target: string, startOffset: number): Promise<void> {
    let offset = startOffset
    while (offset < file.size) {
      if (uploadCancelled || disposed) throw cancelledError()
      const end = Math.min(offset + CHUNK_SIZE, file.size)
      const percent = Math.floor((offset * 100) / file.size)
      setUploadProgress(
        tr('files.upload.progress', '正在上传 {name}', { name: file.name }),
        tr('files.upload.bytes', '{done} / {total}（{percent}%）', {
          done: formatSize(offset),
          total: formatSize(file.size),
          percent,
        }),
        percent,
      )
      const dataBase64 = await fileRangeToBase64(file, offset, end)
      const result = await fileApi.uploadChunk(target, offset, dataBase64, file.size)
      const next = typeof result.received === 'number' ? result.received : end
      if (next <= offset) {
        // 后端未前进：查权威状态校正，禁止本地硬推造成跳空冲突。
        try {
          const state = await fileApi.uploadStatus(target)
          offset = state.received > offset ? state.received : end
        } catch {
          offset = end
        }
      } else {
        offset = next
      }
    }
  }

  async function uploadFiles(files: File[], overwrite: boolean): Promise<void> {
    if (upload().running) return
    uploadCancelled = false
    resumeList = []
    const small = files.filter((file) => file.size <= MAX_INLINE)
    const large = files.filter((file) => file.size > MAX_INLINE)
    const failed: string[] = []
    setUpload({
      running: true,
      label: tr('files.upload.preparing', '准备上传'),
      detail: tr('files.upload.summary', '目标目录 {path}，共 {total} 个文件（小文件 {small} / 大文件 {large}）', {
        path: displayPath(path()),
        total: files.length,
        small: small.length,
        large: large.length,
      }),
      percent: null,
      failed: [],
      canResume: false,
    })
    try {
      for (let i = 0; i < small.length; i += 1) {
        if (uploadCancelled || disposed) break
        const file = small[i]
        setUploadProgress(
          tr('files.upload.fileIndex', '上传第 {index}/{total} 个：{name}', {
            index: i + 1,
            total: small.length,
            name: file.name,
          }),
        )
        try {
          const dataBase64 = await fileToBase64(file)
          await fileApi.upload(path() || '.', file.name, dataBase64, overwrite)
        } catch (err) {
          failed.push(`${file.name}：${errorText(err)}`)
        }
      }
      for (let i = 0; i < large.length; i += 1) {
        if (uploadCancelled || disposed) break
        const file = large[i]
        const target = joinPath(path(), file.name)
        try {
          setUploadProgress(tr('files.upload.checking', '正在检查 {name} 的断点…', { name: file.name }))
          const state = await fileApi.uploadStatus(target)
          if (!overwrite && state.exists) {
            failed.push(
              tr('files.upload.exists', '{name}：目标已存在（{size}），未覆盖；勾选「覆盖同名文件」后重新上传', {
                name: file.name,
                size: formatSize(state.received),
              }),
            )
            resumeList.push({ file, path: target, totalSize: file.size })
            continue
          }
          // uploadChunk 用 O_CREATE 不截断：覆盖前先清空，避免旧内容尾部残留。
          if (overwrite && state.exists) await fileApi.write(target, '', true)
          await chunkedUpload(file, target, 0)
        } catch (err) {
          if (isCancelledError(err)) break
          failed.push(`${file.name}：${errorText(err)}`)
          resumeList.push({ file, path: target, totalSize: file.size })
        }
      }
    } finally {
      if (!disposed) {
        const cancelled = uploadCancelled
        if (cancelled) resumeList = []
        setUpload((prev) => ({
          ...prev,
          running: false,
          label: cancelled ? tr('files.upload.cancelledLabel', '上传已取消') : tr('files.upload.doneLabel', '上传结束'),
          failed,
          canResume: !cancelled && resumeList.length > 0,
        }))
        await refresh()
      }
    }
  }

  async function resumeUpload(): Promise<void> {
    if (upload().running) return
    uploadCancelled = false
    const queue = resumeList.slice()
    const failed: string[] = []
    setUpload((prev) => ({
      ...prev,
      running: true,
      label: tr('files.upload.resuming', '从断点续传'),
      failed: [],
    }))
    try {
      for (const item of queue) {
        if (uploadCancelled || disposed) break
        try {
          const state = await fileApi.uploadStatus(item.path)
          if (state.received >= item.totalSize) {
            resumeList = resumeList.filter((entry) => entry.path !== item.path)
            continue
          }
          await chunkedUpload(item.file, item.path, state.received)
          resumeList = resumeList.filter((entry) => entry.path !== item.path)
        } catch (err) {
          if (isCancelledError(err)) break
          failed.push(`${item.file.name}：${errorText(err)}`)
        }
      }
    } finally {
      if (!disposed) {
        setUpload((prev) => ({ ...prev, running: false, failed, canResume: resumeList.length > 0 }))
        await refresh()
      }
    }
  }

  function cancelUpload(): void {
    uploadCancelled = true
    setUpload((prev) => ({ ...prev, label: tr('files.upload.cancelling', '正在取消…') }))
  }

  // ===== 搜索 =====
  function searchParams(): Record<string, unknown> | null {
    const query = searchQuery().trim()
    if (!query) return null
    if (searchMode() === 'content') {
      return { path: path() || '.', pattern: '*', content: query, ignore_case: true, max_results: 200 }
    }
    const pattern = /[*?]/.test(query) ? query : `*${query}*`
    return { path: path() || '.', pattern, max_results: 200 }
  }

  async function runSearch(): Promise<void> {
    const params = searchParams()
    if (!params) {
      setStatusLine(
        tr('files.search.emptyQuery', '搜索关键词不能为空：按文件名填 *.log 之类，按内容填要查的文字'),
        'fail',
      )
      return
    }
    const gen = ++searchGeneration
    setSearching(true)
    const query = searchQuery().trim()
    setStatusLine(
      tr('files.search.searching', '正在{mode}搜索「{q}」…', {
        mode:
          searchMode() === 'name'
            ? tr('files.search.byName', '按文件名')
            : tr('files.search.byContent', '按内容'),
        q: query,
      }),
    )
    try {
      const data = await fileApi.search(params)
      if (gen !== searchGeneration || disposed) return
      setSearchResult(data)
      setView('search')
      setSelected(null)
      setChecked(new Set<string>())
      const note = data.truncated
        ? tr('files.search.truncated', '（结果较多，只显示前 {n} 条，请进入子目录或换更精确的关键词）', {
            n: data.matched,
          })
        : ''
      setStatusLine(
        tr('files.search.done', '搜索完成：{matched} 项匹配，扫描 {scanned} 项{skip}{note}', {
          matched: data.matched,
          scanned: data.scanned,
          skip: data.skipped
            ? tr('files.search.skipped', '，跳过 {n} 项（二进制/超大文件）', { n: data.skipped })
            : '',
          note,
        }),
        'ok',
      )
    } catch (err) {
      if (gen !== searchGeneration) return
      setStatusLine(`${tr('files.search.fail', '搜索失败：')}${errorText(err)} ${hintFor('search', err)}`.trim(), 'fail')
    } finally {
      if (gen === searchGeneration) setSearching(false)
    }
  }

  function clearSearch(): void {
    setSearchQuery('')
    setSearchResult(null)
    setView('files')
    void loadDirectory(path())
  }

  // ===== 回收站 =====
  async function loadTrashCount(): Promise<void> {
    try {
      const data = await fileApi.trashList(1)
      if (disposed) return
      setTrashTotal(data.total || 0)
    } catch {
      // 插件旧版本没有回收站：静默降级为无徽标，不打扰用户。
    }
  }

  async function showTrash(): Promise<void> {
    setView('trash')
    setRenaming(null)
    if (trashLoading()) return
    setTrashLoading(true)
    setTrashError(null)
    setStatusLine(tr('files.trash.loading', '正在读取回收站…'))
    try {
      const data = await fileApi.trashList(200)
      if (disposed) return
      setTrashEntries(data.entries ?? [])
      setTrashTotal(data.total ?? 0)
      setTrashChecked(new Set<string>())
      const corrupt = data.skipped
        ? tr('files.trash.corrupt', '（另有 {n} 项元数据损坏，未列出）', { n: data.skipped })
        : ''
      setStatusLine(
        tr('files.trash.total', '回收站共 {n} 项{limit}{corrupt}', {
          n: data.total,
          limit: data.truncated ? tr('files.trash.limit', '，仅显示最近 200 项') : '',
          corrupt,
        }),
        'ok',
      )
    } catch (err) {
      if (disposed) return
      setTrashError(toApiError(err))
      setStatusLine(`${tr('files.trash.readFail', '读取回收站失败：')}${errorText(err)}`, 'fail')
    } finally {
      setTrashLoading(false)
    }
  }

  async function showFiles(): Promise<void> {
    setView('files')
    await loadDirectory(path())
  }

  function toggleTrashChecked(id: string): void {
    setTrashChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function restoreTrash(ids: string[]): Promise<{ failed: string[]; conflicts: string[] }> {
    const failed: string[] = []
    const conflicts: string[] = []
    if (!ids.length) {
      setStatusLine(tr('files.trash.restoreNoSel', '请先勾选要恢复的项，或在行内点「恢复」'), 'fail')
      return { failed, conflicts }
    }
    setStatusLine(tr('files.trash.restoring', '正在恢复 {n} 项…', { n: ids.length }))
    for (const id of ids) {
      try {
        await fileApi.trashRestore(id)
      } catch (err) {
        if (toApiError(err).code === 'E_CONFLICT') conflicts.push(id)
        else failed.push(`${id}：${errorText(err)}`)
      }
    }
    if (conflicts.length) {
      setDialog({ kind: 'restore-conflict', ids: conflicts, failed })
      return { failed, conflicts }
    }
    await showTrash()
    await loadTrashCount()
    if (!failed.length) {
      setStatusLine(tr('files.trash.restored', '已恢复 {n} 项到原路径', { n: ids.length }), 'ok')
    } else {
      setStatusLine(
        tr('files.trash.restoreDone', '恢复完成：成功 {ok} 项，失败 {fail} 项：{detail}', {
          ok: ids.length - failed.length,
          fail: failed.length,
          detail: failed.slice(0, 3).join('；'),
        }),
        'fail',
      )
    }
    return { failed, conflicts }
  }

  async function confirmRestoreOverwrite(ids: string[]): Promise<void> {
    const failed: string[] = []
    for (const id of ids) {
      try {
        await fileApi.trashRestore(id, true)
      } catch (err) {
        failed.push(`${id}：${errorText(err)}`)
      }
    }
    setDialog(null)
    await showTrash()
    await loadTrashCount()
    if (!failed.length) {
      setStatusLine(tr('files.trash.restored', '已恢复 {n} 项到原路径', { n: ids.length }), 'ok')
    } else {
      setStatusLine(
        tr('files.trash.restoreDone', '恢复完成：成功 {ok} 项，失败 {fail} 项：{detail}', {
          ok: ids.length - failed.length,
          fail: failed.length,
          detail: failed.slice(0, 3).join('；'),
        }),
        'fail',
      )
    }
  }

  async function purgeTrash(ids: string[], all: boolean): Promise<{ count: number; failed: string[] }> {
    const count = all ? trashTotal() : ids.length
    const failed: string[] = []
    if (all) {
      try {
        await fileApi.trashPurge('', true)
      } catch (err) {
        failed.push(errorText(err))
      }
    } else {
      for (const id of ids) {
        try {
          await fileApi.trashPurge(id)
        } catch (err) {
          failed.push(`${id}：${errorText(err)}`)
        }
      }
    }
    await showTrash()
    await loadTrashCount()
    if (!failed.length) {
      setStatusLine(tr('files.purge.done', '已彻底删除 {n} 项，无法恢复', { n: count }), 'ok')
    } else {
      setStatusLine(
        tr('files.purge.doneSummary', '彻底删除完成：成功 {ok} 项，失败 {fail} 项', {
          ok: Math.max(0, count - failed.length),
          fail: failed.length,
        }),
        'fail',
      )
    }
    return { count, failed }
  }

  // ===== 弹层入口 =====
  function openNewEntry(isDir: boolean): void {
    setDialog({ kind: 'new', isDir })
  }

  function openDelete(entry: FileEntry): void {
    setDialog({ kind: 'delete', entries: [entry] })
  }

  function openBatchDelete(): void {
    const list = checkedEntries()
    if (!list.length) {
      setStatusLine(tr('files.batch.noSel', '请先勾选要操作的条目'), 'fail')
      return
    }
    setDialog({ kind: 'delete', entries: list })
  }

  function openBatchMove(): void {
    const list = checkedEntries()
    if (!list.length) {
      setStatusLine(tr('files.batch.moveTo.noSel', '请先勾选要移动的条目'), 'fail')
      return
    }
    setDialog({ kind: 'batch-move', entries: list })
  }

  function openCompress(): void {
    const list = checkedEntries()
    if (!list.length) {
      setStatusLine(tr('files.compress.noSel', '请先勾选要压缩的文件或目录'), 'fail')
      return
    }
    setDialog({ kind: 'compress', entries: list, suggestedName: defaultArchiveName(path()) })
  }

  function openExtract(entry: FileEntry): void {
    setDialog({ kind: 'extract', entry, defaultDest: defaultExtractDest(entry) })
  }

  function openChmod(entry: FileEntry): void {
    setDialog({ kind: 'chmod', entry, defaultMode: entry.mode || '0755' })
  }

  function openMove(entry: FileEntry): void {
    setDialog({ kind: 'move', entry, defaultDst: joinPath(path(), entry.name) })
  }

  function openCopy(entry: FileEntry): void {
    setDialog({ kind: 'copy', entry, startPath: path() })
  }

  function openInfo(entry: FileEntry | null): void {
    setDialog({ kind: 'info', entry })
  }

  function openPurge(ids: string[], all: boolean): void {
    const count = all ? trashTotal() : ids.length
    if (!count) {
      setStatusLine(tr('files.purge.noItems', '没有可彻底删除的项：请先勾选，或回收站本身是空的'), 'fail')
      return
    }
    setDialog({ kind: 'purge', ids, all, count })
  }

  function targetEntry(): FileEntry | null {
    const list = checkedEntries()
    if (list.length === 1) return list[0]
    return selected()
  }

  function openRenameTarget(): void {
    const entry = targetEntry()
    if (!entry) {
      setStatusLine(tr('files.selectForRename', '请先勾选或点选一个文件，再点「改名」'), 'fail')
      return
    }
    startRename(entry)
  }

  function openCopyTarget(): void {
    const entry = targetEntry()
    if (!entry) {
      setStatusLine(tr('files.selectForCopy', '请先勾选或点选一个文件，再点「复制到」'), 'fail')
      return
    }
    openCopy(entry)
  }

  function openInfoTarget(): void {
    openInfo(targetEntry())
  }

  function closeDialog(): void {
    setDialog(null)
  }

  // ===== 弹层执行器 =====
  async function createEntry(name: string, isDir: boolean): Promise<void> {
    if (isBadName(name)) throw new Error(tr('files.err.nameInvalid', '名称不能为空，且不能包含 / 或 \\'))
    const target = joinPath(path(), name)
    if (isDir) await fileApi.mkdir(target)
    else await fileApi.write(target, '', true)
    setDialog(null)
    setStatusLine(tr('files.created', '已创建 {path}', { path: displayPath(target) }), 'ok')
    await refresh()
  }

  async function deleteEntries(list: FileEntry[], recursive: boolean): Promise<FileBatchResult> {
    if (!list.length) return { op: 'delete', total: 0, succeeded: 0, failed: 0, items: [] }
    let result: FileBatchResult
    if (list.length === 1) {
      const entry = list[0]
      const res = await fileApi.delete(entry.path, recursive)
      result = {
        op: 'delete',
        total: 1,
        succeeded: 1,
        failed: 0,
        items: [
          { index: 0, op: 'delete', path: res.path, from: '', to: '', ok: true, trash_id: res.trash_id },
        ],
      }
    } else {
      result = await fileApi.batch(
        'delete',
        list.map((entry) => ({ path: entry.path, recursive })),
      )
    }
    setChecked(new Set<string>())
    await refresh()
    void loadTrashCount()
    return result
  }

  async function moveEntries(list: FileEntry[], target: string): Promise<FileBatchResult> {
    if (!list.length) return { op: 'move', total: 0, succeeded: 0, failed: 0, items: [] }
    const items = list.map((entry) => ({ src: entry.path, dst: joinPath(target.trim(), entry.name) }))
    const result = await fileApi.batch('move', items)
    setChecked(new Set<string>())
    await refresh()
    if (result.failed > 0) {
      setStatusLine(
        tr('files.batch.movePartial', '批量移动：成功 {ok} 项 / 失败 {fail} 项', {
          ok: result.succeeded,
          fail: result.failed,
        }),
        'fail',
      )
    } else {
      setStatusLine(tr('files.batch.moveDone', '已移动 {n} 项', { n: result.succeeded }), 'ok')
    }
    return result
  }

  async function compressEntries(list: FileEntry[], name: string, format: string): Promise<void> {
    const trimmed = name.trim()
    if (!trimmed || /^\//.test(trimmed) || /(^|\/)\.\.(\/|$)/.test(trimmed)) {
      throw new Error(tr('files.compress.badName', '归档文件名不能为空、不能以 / 开头、不能包含 ..'))
    }
    const archive = joinPath(path(), trimmed)
    const result = await fileApi.compress(
      list.map((entry) => entry.path),
      archive,
      format,
    )
    setChecked(new Set<string>())
    setDialog(null)
    await refresh()
    setStatusLine(
      tr('files.compress.done', '已生成 {path}（{size}，{entries} 项，{format}）', {
        path: displayPath(result.archive_path || archive),
        size: formatSize(result.size_bytes),
        entries: result.entries,
        format: result.format,
      }),
      'ok',
    )
  }

  async function extractEntry(entry: FileEntry, dest: string, overwrite: boolean): Promise<void> {
    const result = await fileApi.extract(entry.path, dest, overwrite)
    setDialog(null)
    await refresh()
    const skipped =
      result.skipped && result.skipped.length
        ? tr('files.extract.skipped', '，跳过 {n} 项', { n: result.skipped.length })
        : ''
    setStatusLine(
      tr('files.extract.done', '已解压 {n} 项到 {dest}（{format}，{size}{skipped}）', {
        n: result.extracted,
        dest: displayPath(dest),
        format: result.format,
        size: formatSize(result.bytes),
        skipped,
      }),
      'ok',
    )
  }

  async function chmodEntry(entry: FileEntry, mode: string, recursive: boolean): Promise<void> {
    const result = await fileApi.chmod(entry.path, mode, recursive)
    setDialog(null)
    await refresh()
    setStatusLine(
      tr('files.chmod.done', '已把 {path} 权限改为 {mode}（变更 {changed} 项）', {
        path: displayPath(result.path),
        mode: result.mode,
        changed: result.changed,
      }),
      'ok',
    )
  }

  async function moveEntry(entry: FileEntry, dst: string, overwrite: boolean): Promise<void> {
    const result = await fileApi.move(entry.path, dst, overwrite)
    setChecked(new Set<string>())
    setDialog(null)
    await refresh()
    setStatusLine(
      tr('files.move.done', '已移动 {from} → {to}（{method}）', {
        from: displayPath(result.from),
        to: displayPath(result.to),
        method: result.method,
      }),
      'ok',
    )
  }

  async function copyEntry(entry: FileEntry, dst: string, overwrite: boolean): Promise<void> {
    const result = await fileApi.copy(entry.path, dst, overwrite)
    setDialog(null)
    await refresh()
    setStatusLine(
      tr('files.copy.done', '已复制 {from} → {to}（{detail}）', {
        from: displayPath(result.from),
        to: displayPath(result.to),
        detail: result.kind === 'dir' ? `${result.entries} 项` : formatSize(result.bytes),
      }),
      'ok',
    )
  }

  async function listDirs(target: string): Promise<FileEntry[]> {
    const data = await fileApi.list(target || '.')
    return sortEntries(data.entries ?? []).filter((entry) => entry.is_dir)
  }

  async function statEntry(entry: FileEntry | null): Promise<FileStatResult> {
    return fileApi.stat(entry?.path || path() || '.')
  }

  // ===== 生命周期 =====
  onSettled(() => {
    void refresh().then(loadTrashCount)
    return () => {
      disposed = true
      generation += 1
      previewGeneration += 1
      searchGeneration += 1
      uploadCancelled = true
      availabilityController?.abort()
      for (const id of pendingTimers) clearTimeout(id)
      pendingTimers.clear()
      for (const url of pendingUrls) URL.revokeObjectURL(url)
      pendingUrls.clear()
    }
  })

  return {
    path,
    entries,
    visibleEntries,
    hasMore,
    checked,
    checkedEntries,
    selectAllState,
    selected,
    view,
    loading,
    listError,
    status,
    availability,
    availabilityDetail,
    searchMode,
    searchQuery,
    searchResult,
    searching,
    trashEntries,
    trashTotal,
    trashChecked,
    trashCheckedIds,
    trashLoading,
    trashError,
    preview,
    editor,
    renaming,
    dialog,
    upload,
    navigate,
    goUp,
    refresh,
    loadMore,
    retryAvailability,
    selectEntry,
    openSearchHit,
    toggleChecked,
    toggleAll,
    clearChecked,
    bindFileInput,
    requestUpload,
    handleFilesPicked,
    setSearchMode,
    setSearchQuery,
    runSearch,
    clearSearch,
    showTrash,
    showFiles,
    toggleTrashChecked,
    openNewEntry,
    openDelete,
    openBatchDelete,
    openBatchMove,
    openCompress,
    openExtract,
    openChmod,
    openMove,
    openCopy,
    openInfo,
    openPurge,
    openRenameTarget,
    openCopyTarget,
    openInfoTarget,
    closeDialog,
    createEntry,
    deleteEntries,
    moveEntries,
    compressEntries,
    extractEntry,
    chmodEntry,
    moveEntry,
    copyEntry,
    listDirs,
    statEntry,
    restoreTrash,
    confirmRestoreOverwrite,
    purgeTrash,
    startRename,
    commitRename,
    cancelRename,
    startEdit,
    saveEdit,
    cancelEdit,
    downloadEntry,
    uploadFiles,
    resumeUpload,
    cancelUpload,
  }
}
