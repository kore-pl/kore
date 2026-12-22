# views-terminal · Web 终端视图迁移（ADR-0080 阶段1）

> 状态: 实现完成；**构建与类型检查未验证**（本卡不跑 VM / 构建，统一由 verifier 验证）· 里程碑: M5 · 归属: implementer（agent 名 `view-terminal`）· 日期: 2026-12-22
> 任务: tree=`tree-55511702ab6ffe3f` · tasks=`views-batch3`
> 写域: `web/src/views/terminal/**`（本报告由任务卡明确要求写在 `.agents/specs/0018-frontend-solidjs/`）
> 依据: [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[0018 conventions](./conventions.md)、[0018 inventory](./inventory.md)、[DESIGN-SYSTEM](../../../docs/DESIGN-SYSTEM.md)、旧 `web/terminal.js`（1951 行）、`kore-plugin-terminal/info.json` + `methods.go`、`kore-plugin-file/info.json` + `internal/fileop/*.go`。

## 1. 结论

`terminal` 视图从 14 行占位 stub 重写为完整的 SolidJS 终端：多标签会话、VT/ANSI 输出渲染、命令行输入、2000 行回看缓冲、会话发现与恢复、输入历史、快捷命令、文件传输、回看搜索、复制粘贴、字号持久化、软键盘适配。

- 只改/建 `web/src/views/terminal/**`；未动 `registry.tsx`（该 key 已登记）、`Shell.tsx`、`App.tsx`、其它 views、`components`、`i18n`、`api/client.ts`、`store/**`、`styles/**`、`Makefile/scripts`、旧 `web/*.js`。
- 未新增 npm 依赖；未直接 `fetch`（全部走 `web/src/api/client.ts` 的 `apiGet` / `invoke`）；颜色全部走 `var(--kore-*)`（ANSI 256 色按调色板公式生成 hex，与旧版一致）；未 commit / push。
- **未在本机或 VM 跑 `pnpm -C web run build` / `tsc`**，类型与打包结果未验证；G-28 的双端截图未产出（需要可运行实例，留给 verifier）。

## 2. 文件清单

| 文件 | 行数 | 内容 |
| --- | --- | --- |
| `web/src/views/terminal/index.tsx` | 1211 | 默认导出 `TerminalView`：插件可用性探测、多标签 / 会话状态机、80ms 增量轮询、重连、resize、键盘输入、复制粘贴、字号、全屏、面板编排、JSX 外壳 |
| `web/src/views/terminal/vt.ts` | 785 | `Term`：VT/ANSI 子集渲染引擎（字符网格 + 滚动历史 + 增量 DOM 重绘），从旧 `Term` 原型逐方法迁移 |
| `web/src/views/terminal/panels.tsx` | 947 | 辅助面板：输入历史、快捷命令、文件传输（分块 / 断点续传 / 下载）、回看搜索、操作习惯、会话恢复选择条 |
| `web/src/views/terminal/codec.ts` | 81 | base64 编解码（插件数据编码口径）、流式 UTF-8 解码、历史命令去控制符、时间 / 体积格式化 |
| `web/src/views/terminal/keys.ts` | 65 | 键盘 → PTY 字节序列映射（基础键、F1–F12、Ctrl+方向、Alt 组合） |
| `web/src/views/terminal/types.ts` | 144 | 协议类型：`terminal.*` 的入参 / 结果、`/api/v1/plugins` 投影、状态与面板类型 |
| `web/src/views/terminal/terminal.css` | 566 | 本视图补充样式（标签栏、工具条、面板、传输进度、搜索高亮、会话条、移动端），复用 `main.css` 的 `.term*` 基础类 |

拆分理由：屏幕重绘是高频命令式 DOM 写入（`vt.ts`），面板各自持有独立状态（`panels.tsx`），协议类型与编解码是纯函数，Solid 只负责外围 UI 与生命周期。

## 3. 功能对照（旧 `web/terminal.js` → 新实现）

旧功能按旧源码逐段核对；「新实现」均在本目录内。

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| ANSI/VT 渲染（CR/LF/BS/HT、CSI 光标 / 清屏 / 插删、SGR、滚动区域、备用屏、光标显隐、保存恢复、OSC 丢弃） | `vt.ts` `Term` | 逐方法等价迁移：`sigOf` / `lineNode` / `paint` 增量重绘、历史行签名缓存 |
| 回看缓冲 2000 行 | `vt.ts` `HIST_MAX = 2000` | 历史行滚出即不可变；resize 变矮时顶部行进历史 |
| 多标签、每标签独立会话 / 屏幕 / 解码器 | `index.tsx` `Tab[]` + `Term[]` | 切换标签只摘挂 DOM、保存草稿与滚动位置；非活跃标签不轮询 |
| `terminal.create` 建会话 | `connect()` | `{cols, rows}` 来自 `measure()`（字号 × 等宽字宽 / 行高） |
| `terminal.write` 发送输入 | `send()` | 文本 `/r/n` 归一成 `\r`，再 base64（`encodeText`） |
| `terminal.read` 80ms 增量轮询 | `startPoll()` / `tick()` | 只让活跃标签轮询；`reading` 防重入；`max_bytes: 262144`；`TextDecoder` 流式解码 |
| `terminal.resize` | `scheduleResize()` | `ResizeObserver` + 300ms 防抖；字号 / 全屏 / 软键盘变化都触发；失败不拆会话 |
| `terminal.close` | `closeTab()` / `closeOne()` | 关闭标签时结束会话；最后一个标签关闭后自动新建 |
| `terminal.list` 会话发现 | `boot()` | 先读 `/api/v1/plugins` 判可用性；唯一存活会话静默恢复，多会话出选择条，无存活则新建 |
| `terminal.attach` 恢复 + 回放 | `restoreSession()` / `reconnect()` | 用 `[cursor-replay_bytes, cursor)` 回放重建屏幕，再续增量读；断线自动重连 |
| 断线重连状态机 | `reconnect()` | `E_NOTFOUND` / `E_CONFLICT` → 会话过期；`E_UNAUTHORIZED` → 保留会话、提示重新登录；其它 → 可点「重连」 |
| `terminal.history` / `history.clear` | `HistoryPanel` | 最近 50 条、搜索、填入输入框、两段式清空、刷新 |
| ↑/↓ 检索输入历史 | `ensureHistLines()` / `stepHistory()` | 仅在单行、光标贴边且历史已加载时拦截，避免抢 vim/less 的方向键 |
| 字号 A− / A+ 与 `localStorage['kore.terminal.fontSize']` | `applyFont()` / `loadFont()` | 11–20px，默认 13；所有标签同步；持久化 |
| 复制（选中 / 整屏含回看） | `copyOut()` / `copyText()` | `navigator.clipboard`，非安全上下文回退 `execCommand('copy')` |
| 右键粘贴 / 选中即复制开关 | `OptionsPanel` + `onContextMenu` / `onSelectCopy` | 设置存 `localStorage['kore.terminal.ux']`；未开启时保留浏览器菜单 |
| 大字面粘贴确认 | `onPaste` / `pasteText()` | >2000 字符或 >30 行先确认 |
| 软键盘 | `onVisualViewport()` + `terminal.css` | `visualViewport` 高度写 `--kore-vv-h`，滚到底并重新 resize；手机上输入层固定底部 |
| 全屏 | `toggleFull()` | 对 `.term` 请求 Fullscreen；`fullscreenchange` 触发 resize |
| 快捷命令（内置 4 条 + 自定义） | `SnippetsPanel` | `localStorage['kore.terminal.snippets']`；执行 / 填入 / 保存 / 两段式删除 |
| 文件上传（内联 / 分块 / 断点续传 / 进度） | `TransferPanel` | 复用 file 插件 `upload` / `uploadChunk` / `uploadStatus` / `write`；4 MiB 分块；不覆盖时从断点续传 |
| 文件下载 | `TransferPanel` | `file.stat` 判目录 / 大小上限 4 MiB → `file.download` → Blob 下载 |
| 拖拽文件到终端 | `onDrop()` → `setDroppedFiles()` | 自动打开传输面板并开传；普通文字拖拽不拦截 |
| 回看缓冲搜索 | `SearchPanel` | 只搜已显示的输出；命中行点击跳到对应 DOM 行并高亮；上限 300 条 |
| 卸载清理 | `onSettled()` 返回清理函数 | 停全部轮询、清 resize 防抖、断开 `ResizeObserver`、移除 visibility / fullscreen / pagehide / visualViewport 监听 |
| 插件未装 | `EmptyState` | 「终端插件未安装」→ 去软件商店；「未启用」→ 去插件管理；两种情况都不发 invoke |

## 4. 契约引用（方法 → 入参 → 前端消费字段 → Go 真源）

内核入口：`POST /api/v1/invoke/<plugin>/<plugin>.<method>`，body 为 JSON 对象；成功返回 result，失败为 `{code, message, detail?, hint?}`（`internal/core/httpapi/handlers_invoke.go`）。插件可用性来自 `GET /api/v1/plugins`（`handlers_plugins.go` / `types.go PluginStatus`）。

| 方法 | 入参 | 前端消费的结果字段 | Go 真源 |
| --- | --- | --- | --- |
| `terminal.create` | `{cols, rows}`（`shell` / `client_id` 可选） | `session_id, shell, pid, cols, rows` | `kore-plugin-terminal/methods.go` `createParams` / `createResult` |
| `terminal.write` | `{session_id, data(base64)}` | `written` | `writeParams` / `writeResult` |
| `terminal.resize` | `{session_id, cols, rows}` | `cols, rows` | `resizeParams` / `resizeResult` |
| `terminal.read` | `{session_id, max_bytes}`（增量）或 `{session_id, cursor, max_bytes}`（回放） | `data, bytes, cursor, replay, eof` | `readParams` / `readResult` |
| `terminal.attach` | `{session_id, cursor?}` | `session_id, cursor, replay_bytes, eof, shell, pid, cols, rows, idle_expires_at` | `attachParams` / `attachResult` |
| `terminal.close` | `{session_id}` | `closed` | `closeParams` / `closeResult` |
| `terminal.list` | `{}` | `sessions[]{session_id, shell, pid, cols, rows, eof, last_active, cursor}, count, max_sessions` | `listResult` + `internal/terminal/types.go Info` |
| `terminal.history` | `{limit}` | `enabled, entries[]{at, data, truncated}, count, max_entries, storage_error` | `historyParams` / `historyResult` |
| `terminal.history.clear` | `{}` | `cleared_sessions, cleared_entries` | `historyClearParams` / `historyClearResult` |
| `file.upload` | `{path, filename, data_base64, overwrite}` | `path, filename, size, sha256` | `kore-plugin-file/internal/fileop/transfer.go` |
| `file.uploadChunk` | `{path, offset, data_base64, total_size}` | `received, complete` | `internal/fileop/upload_chunk.go` |
| `file.uploadStatus` | `{path}` | `received, exists` | 同上 |
| `file.download` | `{path}` | `filename, size_bytes, data_base64` | `internal/fileop/transfer.go` |
| `file.stat` | `{path}` | `is_dir, size` | `internal/fileop/contracts.go` `StatResult` |
| `file.write` | `{path, content, create_if_missing}` | 写入结果 | `internal/fileop/contracts.go` `writeParams` |

方法清单与 capability 声明以 `kore-plugin-terminal/info.json` 的 `method_capabilities`（9 个方法）为真源；`file.*` 以 `kore-plugin-file/info.json` 为准。没有臆造方法。

## 5. VT/ANSI 引擎覆盖（`vt.ts`）

- **控制符**：CR / LF / VT / FF / BS / HT / BEL 忽略。
- **CSI**：`A B C D E F G H f d J K L M P S T X @ \``、`m`（SGR）、`h/l`（私有模式）、`r`（DECSTBM）、`s/u`（保存恢复光标）。
- **SGR**：0 / 1 / 3 / 4 / 7 / 22 / 23 / 24 / 27 / 39 / 49、30–37、40–47、90–97、100–107、`38;5;n` / `48;5;n` / `38;2;r;g;b` / `48;2;r;g;b`。
- **私有模式**：`?25` 光标显隐、`?7` 自动换行、`?1049/?1047/?47` 备用屏、`?1048` 保存恢复。
- **OSC**：标题 / 超链接整体丢弃，不阻塞。
- **明确不做**（忽略而非报错）：鼠标报告、字符集切换、图片协议。
- 屏幕模型：`rows × cols` 网格 + 独立历史；`paint()` 做公共前缀/后缀对齐，只替换变动行；`text()` 给复制与搜索提供与 `pn` 行号一一对应的纯文本。

## 6. 交互 / 视觉 / 无障碍 / 移动端

- **视觉**：Apple/Linear/Vercel 方向——克制的发丝边、标签页下沿强调线、面板层级用背景与 1px 边框区分，不堆阴影；颜色全部走 `--kore-*`，深浅主题自动切换；等宽字体走系统栈。
- **移动端（390px）**：`terminal.css` 640px 断点；工具条 / 面板按钮 / 复选框 / 输入框 ≥44px 命中区；输入框 16px 防 iOS 聚焦放大；输入层固定底部，stage 留出底部内边距，无整页横向滚动（标签栏自身横向滚动）。
- **键盘**：Tab 可达；Enter/Space 激活按钮；Esc 收起面板；F1–F12、Ctrl+字母、Ctrl+方向、Alt+字母、Shift+Tab 反向补全映射到 PTY。
- **ARIA**：屏幕 `role="log" aria-live="off" aria-label="终端输出"`（避免 80ms 一次的读屏轰炸），状态行 `role="status" aria-live="polite"`；标签按钮 `role="tab" aria-selected`；面板有 `aria-label`；错误原文只在 `<details>` 折叠区。
- **错误文案**：白话标题 + 「怎么办」动作 + 折叠的 `[code] message`；不把错误码放在主文案里。
- **资源纪律**：同一时刻只有活跃标签一个 80ms 定时器；页面隐藏 / 卸载即停；在途响应回来时若标签已关闭则丢弃，不重启轮询。

## 7. 未验证项

1. **构建 / 类型检查未验证**：本卡未跑 `pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh`，按任务要求交给 verifier 在 VM 内验证。
2. **G-28 双端截图未产出**：没有可运行实例 / 浏览器，`.agents/verify/screenshots/` 下没有 `terminal-desktop-*.png` / `terminal-mobile-*.png`；产品定位自评待截图验收时补。
3. **真机端到端未验证**：PTY 输出、vim/htop 整屏重绘、中文多字节流、软键盘、剪贴板权限、文件传输分块 / 续传都需要在真实 kore 实例 + terminal/file 插件上复跑。
4. **浏览器差异**：`navigator.clipboard` 在非安全上下文不可用（已做 `execCommand` 回退）；`visualViewport`、Fullscreen、`:has()` 的旧浏览器降级未实测。

## 8. 写域与共享文件声明

- 新增 / 修改全部在 `web/src/views/terminal/`：`index.tsx`、`vt.ts`、`panels.tsx`、`codec.ts`、`keys.ts`、`types.ts`、`terminal.css`。
- 未改共享文件：`registry.tsx`、`Shell.tsx`、`App.tsx`、`api/client.ts`、`store/**`、`components/**`、`i18n/**`、`styles/main.css`、`Makefile`、`scripts/**`、旧 `web/*.js`。
- 未新增 npm 依赖；未 commit / push / amend / reset；未碰运行态资产。
- 本轮未改动主实例的运行态配置（G-29）。
