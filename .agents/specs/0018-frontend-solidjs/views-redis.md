# views-redis · Redis 视图 SolidJS 迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：实现完成，**构建与运行时未验证**（待 verifier）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md) 阶段 1
> 写域：`kore/web/src/views/redis/**`（只写本目录）· 对应旧模块 `kore/web/redis.js`（1705 行）
> 任务引用：Timeline `tree-55511702ab6ffe3f` / 任务 `views-batch3` · implementer `view-redis`

## 1. 结论

把旧 `web/redis.js` 的 Redis 管理视图迁移为 SolidJS 单视图（默认导出 `web/src/views/redis/index.tsx`），功能面覆盖：连接配置与自动探测、逻辑库 DB0–DB15、键浏览（模式 / 类型 / 分页）、键详情与五类结构化值读写、TTL、批量删除、重命名 / 迁移 / 复制、内存与统计、慢查询、服务端配置、BGSAVE、清空逻辑库（两级确认 + 审计说明）。

**构建未验证**：本轮按要求未运行 `pnpm -C web run build` / `tsc -b` / Vite，也未跑 VM E2E 与截图（G-28）。静态自检只做了只读 grep（见 §6）。

## 2. 文件清单

| 文件 | 行数 | 作用 |
| --- | --- | --- |
| `web/src/views/redis/index.tsx` | 124 | 默认导出 `RedisView`：插件可用性分支、页头、全局提示、各区块组装、`onSettled` 生命周期 |
| `web/src/views/redis/useRedis.ts` | 1489 | 控制器：`createStore` 状态 + 全部读写动作、generation 守卫、卸载清理 |
| `web/src/views/redis/types.ts` | 355 | 契约类型：逐项对齐插件 Go 结果结构与 JSON tag |
| `web/src/views/redis/api.ts` | 198 | `invokeRedis` / `invokeDiscoverServices`、格式化（字节 / TTL / 时长 / 时间）、错误→「怎么办」、discover 归一 |
| `web/src/views/redis/ConnectionSection.tsx` | 201 | 自动检测横幅（版本来源三态）+ 实例卡片 + 可操作空态 |
| `web/src/views/redis/ConnectionConfig.tsx` | 272 | 连接设置弹窗：按 `config.get` schema 渲染，保存走 `config.set` |
| `web/src/views/redis/DbSection.tsx` | 146 | `DbSection`（DB0–DB15 tablist + 键数）与 `FlushSection`（折叠的危险区） |
| `web/src/views/redis/KeysSection.tsx` | 233 | 键浏览工具条、分页表格、全选 / 批量删除确认 |
| `web/src/views/redis/KeyDetail.tsx` | 372 | 键详情、值编辑、TTL 预设、键管理表单 |
| `web/src/views/redis/OpsSection.tsx` | 306 | INFO 摘要 + keyspace、四张指标卡、慢查询表 |
| `web/src/views/redis/WriteSection.tsx` | 199 | 写入键（`redis.set`）与服务端配置（`serverConfig.get/set`） |
| `web/src/views/redis/redis.css` | 358 | 视图布局与旧版动态注入样式的补齐（只新增缺失类，复用 main.css） |

## 3. 功能对照（旧 `web/redis.js` → 新实现）

| 旧功能 | 新实现 | 说明 |
| --- | --- | --- |
| `render()` 挂载 / `destroy()` | `index.tsx` + `useRedis.dispose()` | `onSettled` 返回清理函数 |
| 插件可用性 | `useRedis.init()`：`GET /api/v1/plugins` 判定 `missing / disabled / ready` | 未装 / 未启用给 `EmptyState`（去商店 / 去插件管理），不发 invoke |
| 自动探测 `discover.services` | `ConnectionSection` + `detect()` | 版本来源优先级 `server > running > null`；`unknown` 不显示横幅；只读 |
| 连接实例 `redis.instances` | 实例卡片 + `loadInstances()` | 可达 / 不可达状态点、版本、运行时长、错误 + 「怎么办」 |
| 连接配置面板（旧 `KoreShell.openConfig`） | `ConnectionConfig.tsx`（`config.get` / `config.set`） | 主壳 SolidJS 版尚无通用配置面板，按插件自描述 schema 在视图内实现；敏感字段 `***` 不提交 |
| 一键连接预填 host/port | `openConfig(true)` + `connPrefill` / `connAutoKeys` / `connAutoFocus` | 标「已自动填入」，密码框自动聚焦 |
| 逻辑库选择器 `redis.dbList` | `DbSection` | DB0–DB15、各库键数、服务端 databases、默认库落位；键盘 ←/→ |
| 键扫描 `redis.keyScan` | `KeysSection` + `loadKeys()` | 显式带 db、pattern、type、page、page_size；服务端分页 |
| 类型过滤 / 每页条数 / 查询 | 工具条 | 1–200 校验；Enter 触发 |
| 键详情 `redis.keyInfo` | `KeyDetail` | 类型 / 编码 / TTL / 内存 |
| 结构化值 `redis.keyValue` | `KeyDetail` + `loadStructuredValue()` | string/hash/list/set/zset 表格化 |
| 值编辑 `redis.keySet`（replace） | 编辑表格 + `saveValue()` | string 文本；hash/zset 两列；list/set 单列；整体替换 |
| TTL `redis.keyTtl` | 1h / 1d / 7d / 永久 | 成功后刷新详情与 INFO |
| 批量删除 `redis.keyDelete` | 复选框 + `ConfirmDialog` | 100 键上限由后端；二次确认 |
| 重命名 / 迁移 / 复制 | `redis.keyRename` / `redis.move` / `redis.copy` | 覆盖需勾选并带 `confirm`；结果改页面级提示并关闭详情 |
| 写入键 `redis.set` | `WriteSection` | 五类型 + TTL 预设 + 数据形状提示 |
| 持久化 `redis.bgsave` | AOF/RDB 卡片按钮 | 异步；1.5s 后单次回读，卸载清除 |
| 服务端配置 `serverConfig.get/set` | `WriteSection` | 三白名单参数；8 种淘汰策略 |
| 内存 / 碎片 / 慢查询 | `redis.memory` / `redis.persistence` / `redis.slowlog` | 四张指标卡 + 慢查询明细 |
| 清空逻辑库 `redis.dbFlush` | `FlushSection` | 折叠危险区；checkbox + 逐字 `FLUSHDB <db>` + ≥2 字审计说明 |
| 卸载清理 | `dispose()` | 作废在途响应（generation）、清 BGSAVE 定时器；**无轮询** |

## 4. 契约引用（真实方法面）

方法名与参数以 `kore-plugin-redis/info.json` 的 `methods` / `method_capabilities` 为准；结果结构对照 `kore-plugin-redis/internal/redisop/{types.go,dbkeys.go}`、`kore-plugin-discover/internal/probe/types.go`。

| 方法 | 关键参数 | 结果结构 |
| --- | --- | --- |
| `redis.instances` | `{}` | `InstancesResult{instances[],count}` |
| `redis.info` | `instance` | `InfoResult{server,clients,memory,stats,persistence,keyspace}` |
| `redis.keyScan` | `instance,db,pattern,type?,page,page_size,count?` | `KeyScanResult{keys[],page,page_size,total,scanned,truncated,has_more}` |
| `redis.keyValue` | `instance,db,key,type?` | `KeyValueResult{type,ttl_s,persistent,length,string_value,hash,list,set,zset,truncated}` |
| `redis.keySet` | `instance,db,key,type,value,ttl_s?,replace` | `KeySetResult{written,ttl_s,replace}` |
| `redis.keyDelete` | `instance,db,keys[]` | `KeyDeleteResult{deleted,keys[]}` |
| `redis.keyTtl` | `instance,db,key,seconds`（-1 清除） | `KeyTTLResult{ttl_s,cleared}` |
| `redis.keyRename` | `instance,db,key,new_key,nx?,confirm?` | `KeyRenameResult{renamed,target_existed,nx,hint?}` |
| `redis.move` | `instance,key,db` | `MoveResult{moved,hint?}` |
| `redis.copy` | `instance,key,dest,db?,replace?,confirm?` | `CopyResult{copied,replaced,dest_db,hint?}` |
| `redis.dbList` | `instance` | `DBListResult{databases[],total_keys,default_db,configured_databases}` |
| `redis.dbFlush` | `instance,db,confirm,confirm_text,audit_note` | `DBFlushResult{flushed,async,audit_note,message}` |
| `redis.keyInfo` | `instance,key`（**无 db**） | `KeyInfoResult{type,encoding,ttl_s,memory_bytes}` |
| `redis.memory` / `redis.persistence` / `redis.slowlog` | `instance` / `instance` / `instance,limit` | `MemoryResult` / `PersistenceResult` / `SlowlogResult` |
| `redis.set` | `instance,key,type,value,ttl_s?` | `SetResult{key,type,written,ttl_s}` |
| `redis.bgsave` | `instance` | `BgsaveResult{started,message}` |
| `redis.serverConfig.get/set` | `instance` / `instance,maxmemory?,maxmemory_policy?,timeout?` | `ServerConfigResult` / `ServerConfigSetResult` |
| `redis.config.get/set` | `{}` / `values` | `{schema,values,source}` / `{saved,applied,restart_required,warnings}` |
| `discover.services` | `{}` | `Service[]`（`id,name,found,running,port,client_version,server_version,version_source,…`） |

**未调用但插件声明的**：`redis.dbSelect`（旧版注释提到、实际从未调用）、`redis.keys/get/delete/ttl/expire/persist/rename`（旧版改用带 db 的新方法）、`redis.server.{start,stop,restart,reload,enable,disable,logs}`、`redis.config.rewrite`。本视图不臆造入口。

## 5. 关键取舍与已知契约缺口

1. **`redis.keyInfo` 不接受 `db`**：插件实现是 `instance + key`，只作用于连接配置里的默认库；而 `keyValue / keySet / keyTtl` 显式带所选 db。因此切到非默认库时，键详情的「类型 / 编码 / TTL / 内存」可能来自另一个库。旧版同样如此，本轮不通过多传 `db` 绕过（严格解码会拒绝未知字段），已在报告显式记录，待插件侧补参数。
2. **键管理成功后关闭详情**：重命名 / 迁移 / 复制会让源键改名或换库，继续编辑旧键会写错对象；结果改为页面级提示并刷新键表 / INFO / 库列表。
3. **无轮询**：视图只在加载 / 操作后请求；BGSAVE 后的一次性回读定时器在 `dispose()` 清除。所有在途响应用 generation 守卫作废。
4. **i18n**：未新增 `redis.*` key（视图卡不得改 `web/src/i18n/**`）。中文为主、英文回退；共享组件内部继续走 `t()`。后续由 i18n owner 补表即可逐条替换。
5. **连接设置弹窗**：复用 `config.get` 的 schema 渲染（字段 key 与 `host/port/password/password_env/db/timeout_s/instances/password_envs` 一致），不硬编码表单。
6. **危险操作分级**：删除用 `ConfirmDialog`；清库默认折叠在 `<details>` 内，需三级信息齐全；覆盖重命名 / 复制需显式勾选并同时传 `confirm:true`。

## 6. 静态自检（只读，非门禁）

在 `kore/web/src/views/redis/` 内 grep：

- 无直接 `fetch(`、`window.`、`document.cookie`、`localStorage`、`matchMedia`、`innerWidth`（唯一 DOM API 是 DB tab 的键盘焦点 `document.getElementById(...).focus()`）。
- 无硬编码颜色：`redis.css` 与 TSX 中无 `#hex` / `rgba(`，全部 `var(--kore-*)`。
- 无 `classList` / `onMount` / `Suspense` / `solid-js/web` 等 1.x 写法；JSX 来自 `@solidjs/web` 的全局 JSX 类型。
- 无新增 npm 依赖；未改 `registry.tsx`、`Shell.tsx`、`App.tsx`、`api/client.ts`、`store/**`、`styles/**`、`Makefile/scripts`、旧 `web/*.js`。

## 7. 未验证项（交给 verifier）

1. **构建未验证**：`pnpm -C web run build`（含 `tsc -b`）与 `bash scripts/frontend-check.sh` 未运行；TypeScript 类型错误只能靠人工核对。
2. **VM E2E 未验证**：真实 Redis（含密码 / 多 DB / 大键 / 慢查询）下的连接、扫描、读写、删除、重命名、迁移、复制、清库未跑。
3. **G-28 双端证据未产出**：无 PC 1440×900 / 手机 390×844 截图；本卡不得按 G-28 记 PASS。
4. **390px 横向溢出**只能由 CSS 审查推断（表格均带 `redis-key-host` 滚动容器，编辑表 / 慢查询表沿用 main.css 的卡片化规则），未实测。
5. **深色 / 浅色主题**：只用令牌，未截图核对对比度。
