# 文件管理视图（files）· SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建未验证**（按任务要求不在本卡跑 VM / 构建，统一由 verifier 验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 角色：implementer（agent 名 `view-files2`）· Timeline：tree `tree-55511702ab6ffe3f` · tasks `views-batch2`
> 写域：`web/src/views/files/**`（本报告 `views-files.md` 为任务要求的交付物）
> 依据文档：`kore/AGENTS.md`、根 `AGENTS.md`、ADR-0080、`conventions.md`、`inventory.md`、`docs/DESIGN-SYSTEM.md`、旧 `web/files.js`（1225 行）/ `web/files-l2.js`（532 行）、`kore-plugin-file/info.json` 与 `internal/fileop/**`、`internal/core/httpapi/handlers_invoke.go`

## 1. 结论

文件管理视图的占位 stub 已替换为完整的 SolidJS 实现：目录浏览与面包屑、文件名 / 内容搜索、上传（小文件整包 + 大文件 4 MiB 分块与断点续传）、下载、新建目录 / 文件、行内改名、预览、在线编辑（`readRange` / `writeRange` + sha256 乐观锁）、回收站（列表 / 恢复 / 覆盖恢复 / 彻底删除 / 清空）、压缩、解压、权限、移动、复制到（目录选择器）、批量移动 / 批量删除，以及 200 行分页、全选、属性与插件不可用空态。

- 契约逐项对照 `kore-plugin-file/internal/fileop` 的 Go 结构，不臆造字段；23 个 `file.*` 方法全部在 `api.ts` 有显式封装。
- 插件未安装 / 未启用 / 方法不存在时显示**可操作空态**（去商店安装、去插件管理启用、去升级、重新检查），不假装成功。
- 未改任何共享文件、未新增依赖、未 commit / push。

## 2. 文件清单

全部位于 `web/src/views/files/`（本卡写域）：

| 文件 | 行数 | 职责 |
| --- | --- | --- |
| `index.tsx` | 206 | 默认导出 `FilesView`：页头与概览、工具条、状态行、列表 / 搜索 / 回收站切换、预览双栏、弹层挂载 |
| `useFiles.ts` | 1363 | 控制器：全部信号、数据加载、写操作、上传、搜索、回收站、编辑器、改名、弹层状态机、生命周期清理 |
| `api.ts` | 336 | 23 个 `file.*` 方法的显式封装、插件可用性查询、错误 → 白话 / 提示、base64 / sha256 / 本地文件读取、排序与默认路径 |
| `types.ts` | 324 | 与 Go struct 逐字段对齐的协议类型（含全部入参结果与弹层状态联合类型） |
| `Toolbar.tsx` | 206 | 面包屑、默认动作（上传 / 新建 / 刷新）、勾选后的上下文栏、搜索条 |
| `FileList.tsx` | 340 | 目录表格、全选、行内改名、行操作菜单、空态、加载更多 |
| `SearchResults.tsx` | 130 | 搜索结果表、关键词 `<mark>` 高亮（不拼 innerHTML）、统计脚注 |
| `TrashPanel.tsx` | 129 | 回收站表格、勾选、恢复 / 彻底删除 / 清空入口 |
| `PreviewPanel.tsx` | 196 | 只读预览、在线编辑器、保存 / 冲突反馈、进入目录与下载 |
| `Dialogs.tsx` | 780 | 新建、删除、压缩、解压、权限、移动、批量移动、属性、彻底删除、覆盖恢复确认的分发与实现 |
| `DialogShell.tsx` | 74 | 弹层公共壳（统一页脚、忙碌态、行内错误）与按 kind 取载荷 |
| `UploadDialog.tsx` | 124 | 上传摘要、覆盖选项、进度条、失败明细、断点续传 / 取消 |
| `CopyDialog.tsx` | 144 | 复制到的目录浏览器（复用 `file.list`）、覆盖选项 |
| `icons.tsx` | 173 | 内联 SVG 图标（20×20、currentColor、stroke 1.5），不引图标库 |
| `files.css` | 721 | 本视图全部样式：页头、面板、表格、菜单、预览、进度、弹层、手机断点 |

合计 5246 行（含样式）。旧实现 `files.js` + `files-l2.js` 共 1757 行原生 JS，新实现把 DOM 拼装换成声明式组件，行数上升来自三态、可访问性与响应式结构的显式表达。

## 3. 功能对照（旧实现 → 新视图）

旧行号：`web/files.js` 记 `F:行`，`web/files-l2.js` 记 `L2:行`。

### 3.1 目录与列表

| 旧功能 | 新实现 | 契约 | 状态 |
| --- | --- | --- | --- |
| 面包屑导航、根目录 / 逐级 / 上一级（F:333-350） | `Toolbar.tsx` 面包屑 + `useFiles.goUp` | `file.list` | 对齐 |
| 目录列表、目录优先排序、条目字段（F:357-510） | `FileList.tsx` + `useFiles.applyListing` | `file.list` → `{path, entries[], count}`，条目含 `name/path/is_dir/size/mode/mod_time/is_symlink/uid/gid` | 对齐 |
| 200 行分批渲染 + 加载更多（F:18, 494-508） | `LIST_PAGE` / `listShown` / `loadMore` | 前端策略（后端 `file.list` 一次返回整目录） | 对齐 |
| 全选 / 单选 / 勾选剪枝（F:386-394, 259-266） | `SelectAllBox` + `toggleAll` / `toggleChecked` / `applyListing` 剪枝 | — | 对齐（全选增加 indeterminate） |
| 空目录两动作（上传 / 新建文件夹）（F:362-380） | `ListEmpty` + `EmptyState` | `file.upload` / `file.mkdir` | 对齐 |
| 行内改名、Enter 保存 / Esc 取消、保留名拒绝（F:1003-1043） | `RenameEditor` + `commitRename` | `file.rename` | 对齐 |
| 双击文件名改名（F:423-424） | 名称上 `onDblClick` | — | 对齐 |
| 行操作 `≤2 行内 + ⋯ 菜单`（F:429-491） | `RowMenu`：文件行「下载 + ⋯」，目录行只有 ⋯；菜单 fixed 定位、点空白收起、Esc 关闭 | — | 对齐（菜单项增加语义图标） |
| 键盘可操作行（Enter / Space）（F:401-409） | 行 `tabindex` + `onKeyDown` | — | 对齐 |

### 3.2 搜索

| 旧功能 | 新实现 | 契约 | 状态 |
| --- | --- | --- | --- |
| 按文件名 / 按内容两预设，裸词自动包 `*…*`（F:703-750） | `Toolbar` 分段按钮 + `useFiles.searchParams` / `runSearch` | `file.search {path, pattern, content?, ignore_case?, max_results?}` | 对齐 |
| 搜索结果表、命中行号与预览、关键词高亮（F:769-814） | `SearchResults.tsx` + `Marked` | `file.search` → `{scanned, matched, skipped, truncated, entries[]{path,name,is_dir,size,line,preview…}}` | 对齐（手机端不做 JS 宽度截断，改 CSS 折行，避免 `window.innerWidth` 布局分支） |
| 点击结果：目录进入 / 文件回父目录并选中（F:804-810） | `openSearchHit` + `pendingSelect` | `file.list` | 对齐 |
| 清除搜索（F:751-759） | `clearSearch` | — | 对齐 |

### 3.3 预览与编辑

| 旧功能 | 新实现 | 契约 | 状态 |
| --- | --- | --- | --- |
| 右侧预览：目录提示、二进制提示、截断提示、读取失败（F:577-623） | `PreviewPanel.tsx` `PreviewBody` | `file.read {path, max_bytes: 1 MiB}` → `{path, content?, size, truncated, is_binary}` | 对齐 |
| 在线编辑：整文件读取、二进制 / 非 UTF-8 拒绝、sha256 乐观锁（F:535-554） | `useFiles.startEdit` + `EditorPane` | `file.readRange {path, offset:0, limit}` → `{data_base64, size, returned, truncated}`；摘要用 WebCrypto | 对齐 |
| 保存：整文件覆盖写、冲突人话、超限拒绝（F:556-576） | `saveEdit` + 编辑器保存条 | `file.writeRange {path, offset:0, data_base64, expected_sha256?}` → `{written, size, sha256}` | 对齐（保存后用返回的 sha 更新下一次锁） |
| 编辑上限提示、过大只读（F:605-608） | 预览动作区提示 + 按钮禁用 | `MAX_INLINE = 5 MiB` | 对齐 |
| 属性弹层：stat 真实字段（F:187-224） | `InfoDialog` | `file.stat` → `{path,size,mode,owner{uid,gid},mod_time,is_dir,is_symlink}` | 对齐 |

### 3.4 写操作与 L2

| 旧功能 | 新实现 | 契约 | 状态 |
| --- | --- | --- | --- |
| 新建目录 / 空文件（F:173-183） | `NewEntryDialog` → `createEntry` | `file.mkdir {path, mode}` / `file.write {path, content:'', create_if_missing:true}` | 对齐 |
| 删除 → 回收站（F:246-258） | `DeleteDialog`（简单文件用共享 `ConfirmDialog`，目录 / 多项带递归选项） | `file.delete {path, recursive, permanent:false}` | 对齐 |
| 批量删除（L2:487-525） | `DeleteDialog` → `deleteEntries` | `file.batch {op:'delete', items[]}` → 逐项 `{ok, error{code,message}}` | 对齐（部分失败在弹层内逐条列出） |
| 批量移动（F:225-245） | `BatchMoveDialog` → `moveEntries` | `file.batch {op:'move', items:[{src,dst}]}` | 对齐 |
| 上传：小文件整包（L2:160-177） | `uploadFiles` 小文件段 | `file.upload {path, filename, data_base64, overwrite}` | 对齐 |
| 大文件分块 + 断点续传（L2:128-159, 194-246） | `chunkedUpload` / `resumeUpload` / `UploadDialog` | `file.uploadStatus {path}` → `{received, exists}`；`file.uploadChunk {path, offset, data_base64, total_size}` → `{received, complete, replayed}` | 对齐（游标严格跟随后端 `received`，不前进时回查 `uploadStatus`；覆盖前先 `file.write` 清空） |
| 上传进度、失败明细、可续传 | `UploadState` + 进度条 + 失败列表 | — | 对齐（增加「取消上传」：取消后不再发下一块） |
| 下载（L2:285-301） | `downloadEntry` | `file.download {path}` → `{filename, size_bytes, data_base64}` | 对齐（>5 MiB 明确拒绝并给替代方案） |
| 压缩（L2:307-331） | `CompressDialog` → `compressEntries` | `file.compress {paths, archive_path, format}` → `{archive_path,size_bytes,entries,format}` | 对齐 |
| 解压（L2:339-359） | `ExtractDialog` → `extractEntry` | `file.extract {archive_path, dest_dir, overwrite}` → `{extracted, skipped[], bytes, format}` | 对齐 |
| 权限（L2:360-377） | `ChmodDialog` → `chmodEntry` | `file.chmod {path, mode, recursive}` → `{path,mode,changed}` | 对齐（前端先校验八进制） |
| 移动（L2:378-398） | `MoveDialog` → `moveEntry` | `file.move {src,dst,overwrite}` → `{from,to,moved,method}` | 对齐 |
| 复制到（目录选择器）（L2:400-486） | `CopyDialog` → `copyEntry` | `file.copy {src,dst,overwrite}` → `{from,to,copied,kind,entries,bytes}`；目录浏览复用 `file.list` | 对齐（冲突时勾选覆盖后重试，不再叠第二层弹窗） |

### 3.5 回收站

| 旧功能 | 新实现 | 契约 | 状态 |
| --- | --- | --- | --- |
| 回收站计数徽标、进视图自动发现（F:815-824） | `loadTrashCount` + tab 徽标 | `file.trash.list {limit:1}` → `{total}` | 对齐 |
| 回收站列表、分页提示、损坏元数据提示（F:829-903） | `TrashPanel` + `showTrash` | `file.trash.list {limit:200}` → `{count,total,skipped,truncated,entries[]{id,path,kind,size,deleted_at}}` | 对齐 |
| 恢复所选 / 行内恢复、冲突后覆盖恢复（F:904-945） | `restoreTrash` + `RestoreConflictDialog` + `confirmRestoreOverwrite` | `file.trash.restore {id, overwrite?}` → `{id,path,restored}` | 对齐 |
| 彻底删除所选 / 清空、必须勾选「不可恢复」（F:946-1002） | `PurgeDialog` | `file.trash.purge {id}` 或 `{all:true}` → `{purged, all}` | 对齐 |

### 3.6 错误与边界

| 旧行为 | 新实现 | 状态 |
| --- | --- | --- |
| 只读文件系统错误归一为白话（F:81-103） | `api.ts readOnlyFsText`（内部码只进 console，用户只见「怎么办」） | 对齐 |
| 按动作给提示（F:104-116） | `api.ts hintFor`（并补 `E_RATELIMIT` / `E_LIMIT`） | 对齐 + 补充 |
| 后端 message / code / detail 原样保留 | `errorText`（detail 不重复拼接） | 对齐 |
| 插件旧版本无回收站时静默降级 | `loadTrashCount` 的 catch 静默；其它错误不吞 | 对齐 |
| 插件未装 / 停用 / 方法缺失 | 新增 `Availability` 空态（旧版只有红字状态行） | 增强 |

## 4. 契约引用（Go 真源 → 前端）

| 契约 | Go 真源（相对 `kore-plugin-file/`） | 前端实现 |
| --- | --- | --- |
| 方法表 / 裸名兼容 | `internal/fileop/call.go` | `api.ts fileApi`（全部写完整限定名） |
| list / read / write / mkdir / stat / delete | `internal/fileop/{list,read,write,mkdir,stat,delete}.go`、`contracts.go` | `types.ts` 对应接口 + `useFiles` |
| readRange / writeRange | `internal/fileop/edit_range.go` | `FileReadRangeResult` / `FileWriteRangeResult` |
| upload / download | `internal/fileop/transfer.go` | `FileUploadResult` / `FileDownloadResult` |
| uploadChunk / uploadStatus | `internal/fileop/upload_chunk.go` | `FileUploadChunkResult` / `FileUploadStatusResult` |
| compress / extract | `internal/fileop/{archive,extract}.go` | `FileCompressResult` / `FileExtractResult` |
| chmod | `internal/fileop/attrs.go` | `FileChmodResult` |
| move / rename / copy | `internal/fileop/{move,rename,copy}.go` | `FileMoveResult` / `FileRenameResult` / `FileCopyResult` |
| search | `internal/fileop/search.go` | `FileSearchResult` / `FileSearchMatch` |
| trash.list / restore / purge | `internal/fileop/{trash,trash_types,trash_restore}.go` | `TrashListResult` / `TrashRestoreResult` / `TrashPurgeResult` |
| batch | `internal/fileop/batch.go` | `FileBatchResult` / `FileBatchItemResult` |
| 错误码（E_INVALID / E_NOTFOUND / E_CONFLICT / E_INTERNAL / E_UPSTREAM / E_UNSUPPORTED） | `internal/fileop/errors.go`、`pkg/pluginapi` | `ApiError.code` 原样保留，`hintFor` 只加建议 |
| invoke 入口与 8 MiB 上限 | `kore/internal/core/httpapi/handlers.go`（路由）、`handlers_invoke.go`（`maxInvokeBody`、错误写回） | `api.ts fileApi` 经 `invoke('file', …)`；大文件分块阈值 `CHUNK_SIZE = 4 MiB` |
| 插件清单与可用性 | `kore/internal/core/httpapi/types.go` `PluginStatus`、`handlers_plugins.go` | `fetchFilePlugin` 读 `/api/v1/plugins` 的 `id/enabled/desired/state` |
| 方法不存在 | 插件 `call.go` 返回 `E_NOTFOUND`「未知方法: …」 | `invokeFailureKind` 区分 plugin / method，进入对应空态 |

## 5. SolidJS 与约定核对

- **一个视图一个目录、一个默认导出**：`index.tsx` 默认导出 `FilesView`，文件头注明对应旧模块 `web/files.js`。
- **共享组件**：`EmptyState` / `ErrorState` / `Loading` / `Modal` / `ConfirmDialog` / `Field` 全部从 `../../components` 引入；危险操作有二次确认。
- **API 封装**：只经 `web/src/api/client.ts` 的 `invoke` / `apiGet` / `toApiError`，无直接 `fetch`。
- **三态**：加载用 `<Loading />`；错误用 `<ErrorState />`（白话 + 怎么办 + 折叠 code/detail + 重试）；空态用 `<EmptyState />`（说什么空 + 为什么 + 一个动作）。
- **生命周期**：`useFiles` 在 `onSettled` 里首载并返回清理函数（置 disposed、递增 generation、取消上传、abort 插件探测、清定时器与 object URL）；`Toolbar` 的外部点击监听、`RowMenu` 的菜单监听、`CopyDialog` / `InfoDialog` 的异步结果都带清理或守卫。**没有轮询**，分块上传只在用户动作里推进。
- **Solid 2.0 写法**：`createEffect` 只用两参数形式；不解构 props；不在组件体写信号；弹层初始化用可写派生信号 `createSignal(() => state()?.default)`，避免顶层读取。
- **移动端**：断点只用 CSS（640 / 1024）；手机端按钮 / 菜单 / 输入框 ≥44px，输入框 16px 防聚焦放大；表格沿用 main.css 的卡片化规则（`data-label` 复原列名）；弹层复用共享 Modal 的贴底布局与 safe-area。
- **主题**：颜色全部 `var(--kore-*)`，深浅色由 `data-kore-effective` 切换；无硬编码 hex。

## 6. i18n

- 统一用 `tr(key, 中文兜底, params)` → `t(key, params, fallback)`；缺项回退中文，**绝不显示 key 名**。
- 事实：`en-US.ts` 已有 165 个旧 `files.*` key（旧版文案表迁入），`zh-CN.ts` 没有 `files.*` 条目；因此英文界面用现成英文，中文界面走本视图兜底。
- 本卡新增（未改 `web/src/i18n/**`，按约定由 i18n 负责人加表）的 key 集中在这些区域：`files.plugin.*`、`files.hero.*`、`files.upload.*`、`files.download.*`、`files.delete.*`、`files.compress.*`、`files.extract.*`、`files.chmod.*`、`files.move.*`、`files.copy.*`、`files.batch.*`、`files.trash.*`（新增项）、`files.search.*`（新增项）、`files.preview.*`（新增项）、`files.list.*`、`files.context.aria`、`files.clearSelection`、`files.count.items`、`files.created`、`files.action.create` / `saving`。命名均为「区域.语义」。

## 7. 有意差异（与旧版不同之处）

1. **回收站 / 搜索 / 文件列表统一为一个面板内的三个视图**，用 `aria-pressed` 切换按钮；旧版是同一宿主里手工重绘。
2. **手机端搜索结果不做 JS 截断**：旧版读 `window.innerWidth` 截短命中行，违反「布局只用 CSS」约定；现在整段展示，由 CSS 折行 / 省略。
3. **复制冲突不再叠第二层弹窗**：目标已存在时在同一个弹层里提示勾选「覆盖同名」后重试，操作路径更短。
4. **删除确认**：简单文件删除用共享 `ConfirmDialog`；目录 / 多项删除用带「递归删除」选项的弹层；彻底删除必须勾选「我已知晓：无法恢复」。三者都是显式二次确认。
5. **上传可取消**：旧版关掉弹层后上传仍在跑；新版取消后不再发送下一块（已发出的块不回收）。
6. **插件不可用空态**：旧版只在状态行报错；新版区分未安装 / 未启用 / 方法缺失并给出口。
7. **预览编辑器不强制关闭**：切换文件时编辑器状态保留，回到原文件可继续（与旧版一致）。

## 8. 未验证项（不得当作已通过）

1. **构建未验证**：未跑 `pnpm -C web run build` / `tsc -b` / `bash scripts/frontend-check.sh`（按任务要求由 verifier 统一验证）。
2. **本地只做了语法 / 模块解析**：15 个文件用 esbuild `transformSync`（loader ts/tsx/css）解析通过；又用 esbuild 在内存里（`write:false`，不落产物）从 `index.tsx` 打包了本地 import 图，共享模块与 23 个方法封装均可解析、无缺失导出。这只证明语法与模块连通，**不构成类型检查或构建**。
3. **VM E2E 未跑**：未在隔离 VM 上装插件、未做真实上传 / 断点续传 / 编辑器冲突 / 回收站往返。
4. **G-28 未满足**：未产出 PC 1440×900 与手机 390×844 截图（本卡无构建与浏览器环境），因此不能声明「完成」；需 verifier 在可用环境补双端截图。
5. **390px 布局未实测**：断点与触摸尺寸按约定编写，未经浏览器测量。
6. **大目录分页性能未实测**：200 行分页逻辑已实现，未做上万条目实测。
7. **真实插件版本差异**：`file.uploadChunk` / `uploadStatus` / 回收站需要较新的 file 插件；旧版本时通过错误提示与空态降级，未在旧版插件上实跑。

### G-28 产品定位自评（文字，截图待补）

- **本页解决什么用户问题**：在浏览器里安全地管理插件根目录内的文件——找文件、看内容、改文本、传下载、批量整理、误删找回，不用打开终端。
- **与宝塔 / 1Panel 同类功能的差距**：核心文件操作面已覆盖（列表 / 搜索 / 编辑 / 上传下载 / 压缩解压 / 权限 / 回收站 / 批量）；仍缺拖拽上传、图片 / PDF 等富预览、代码高亮、多标签、分片下载与超大文件流式传输。
- **当前是「可用」还是「占位」**：功能实现为「可用」，但本卡未经构建与浏览器验证，验收状态应为「未验证」。

## 9. 改动与纪律

- 只改 / 建 `web/src/views/files/**`；`registry.tsx`、`Shell.tsx`、`App.tsx`、其它 views、components、i18n、`api/client.ts`、store、styles、Makefile / scripts、旧 `web/*.js` 均未动。
- 未 commit / push / amend / reset；未碰运行态；未安装任何宿主包。
