# 0018 · G-33 可用性 6 项 FAIL 修复报告（A4 / A5）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 / G-33 · 写域: `kore/web/src/views/{db,batch,network,user-center,webhook}/**`
> 执行者: usability-fix（implementer）· 日期: 2026-12-23 · 未跑 VM（前端静态判据 + 类型检查在宿主机完成，按派单要求）

## 1. 起点与判据

`bash scripts/usability-check.sh --no-run-tests` 起点：**6 FAIL**（判据原文不改，脚本与 `web/usability.yaml` 未动）：

| 规则 | 目标 | 脚本原文 |
| --- | --- | --- |
| A4 | `web/src/views/db/api.ts` | 第 155 行用户可见字符串含「实例」 |
| A5 | `web/src/views/batch/index.tsx` | 无空状态（EmptyState / empty-state） |
| A5 | `web/src/views/batch/index.tsx` | 空状态无跳转（button/navigate/scrollIntoView/href/onAction） |
| A5 | `web/src/views/network/index.tsx` | 无空状态（EmptyState / empty-state） |
| A5 | `web/src/views/user-center/index.tsx` | 无空状态（EmptyState / empty-state） |
| A5 | `web/src/views/webhook/index.tsx` | 无空状态（EmptyState / empty-state） |

## 2. 逐项修了什么

### 2.1 A4 · db/api.ts：修正引号配对导致的误报（不改用户文案）

- 先核对事实：`grep -rn 实例 web/src/views/db/` 的命中**全部是注释**（`api.ts:158`、`useDb.ts`、`InstancesPanel.tsx`），没有任何渲染出去的字符串；即判据本身（用户可见字符串零内部术语）在 db 视图并没有真实违规。
- 根因：`api.ts` 第 140 / 160 行的正则字面量里有 `Can't connect` 的撇号。检查器的 `strip_comments` / 字符串扫描不认识正则字面量，把这个撇号当成字符串起始，后续整段代码（含第 158 行注释里的「实例卡」）被当成一个字符串，于是报在「第 155 行」。
- 修法：两处写成 `Can\x27t connect`（`\x27` 就是撇号，匹配语义完全不变；`node -e` 实测 `Can't connect` 命中、`Cannot connect` 不命中）。引号重新偶数配对后，注释被正常剥离，误报消失。
- 未改任何用户可见文案；也没有改判据或登记 pending（脚本 / yaml 不在写域）。

### 2.2 A5 · batch/index.tsx：向导断点空态

- 第 1 步 `opContext()` 缺失（场景无操作或状态过期）时，原来整块空白。补 `EmptyState`：「还没有可执行的操作」+ 说明 + 主操作「重新选择场景」→ `c.goBack()` 回场景选择。
- 第 2 步 `previewContext()` 缺失时同样补空态：「没有可预览的清单」+「回到目标选择」→ `c.goBack()`。
- 与 TargetPicker / ScenarioPicker 内部空态不重复：这两个组件在上下文缺失时根本不渲染。

### 2.3 A5 · network/index.tsx：未知分区兜底

- `Switch` 加 `fallback`：分区 id 不在 6 个 tab 内（重命名 / 旧链接）时不再空白，显示 `EmptyState`「这个网络分区没有内容」+ 主操作「回到连通性」→ `setTab('status')`。
- 各面板自己的插件缺失 / 空数据空态保持不变。

### 2.4 A5 · user-center/index.tsx：总览缺失空态

- 加载完成且无错误、但 `overview()` 仍为空（接口返回空）时，原来总览区空白。补 `EmptyState`：「账户总览暂时没有数据」+ 说明「会话与登录记录仍可查看」+ 主操作「重新读取」→ `loadAll()`。
- 各分区（会话 / 登录记录 / 安全选项）自己的空态保持不变，不做重复渲染。

### 2.5 A5 · webhook：通道空态上移到视图层

- 原来「还没有通知通道」在 `ChannelList` 内部（compact）。把这条空态上移到 `index.tsx`，主操作「添加第一个通道」→ `focusForm()`（滚动并聚焦表单首个控件），表单始终在下面可达。
- `ChannelList` 只在有通道时渲染：删掉其内部 fallback 与不再使用的 `onAdd` prop、`EmptyState` import（避免同页两条空态与死代码）；投递记录空态仍在 DeliveryHistory。

## 3. 自测结果

```
$ cd kore && bash scripts/usability-check.sh --no-run-tests
usability-check: 0 pass, 280 warn, 0 fail, 274 unverified（27 插件 / 10 一级菜单 / 45 视图）
EXIT=0
```

- 起点 6 FAIL → **0 FAIL**；WARN 数保持 **280** 不变（其它既有 WARN / A6 tab 推荐提示不变）。
- 类型检查（未动构建产物）：
```
$ cd kore/web && ./node_modules/.bin/tsc -b
EXIT=0
```
- 未跑 VM、未跑 Go 测试（本次只改前端视图，按派单「不跑 VM」）。
- `git status` 确认改动仅限写域内 6 个文件：`db/api.ts`、`batch/index.tsx`、`network/index.tsx`、`user-center/index.tsx`、`webhook/index.tsx`、`webhook/ChannelList.tsx`；未 commit / push / amend / reset。
