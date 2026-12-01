# redis 插件形态纠偏 · 逻辑库与分类型键管理（task-197）

> 元信息：2026-12-01T21:20+08:00 · 执行者 `redis-shape`（单 owner 串行，预算 ≥20 分钟接口涟漪类）· 仓：`kore-plugin-redis` 0.6.2→**0.7.0** + 主壳 `web/redis.js` · 本轮**未改动主实例运行态**（G-29：无 `.kore-local*` / 8787 触碰；ui-shot 全走隔离实例 `/tmp` config/state/run/log）。

## 0. 结论

用户 2026-12-01 纠偏成立：竞品（宝塔 Redis 页，`db-parity-gap.md` §1.2 BT-R，2026-11-24 官方文档）明确有 **DB0–DB15 逻辑库切换、Key/TTL 增删改、RDB 备份恢复、清空库**；我方 redis 21 方法只有 get/set 字符串 + keys 扫描，**无 db 参数、无结构化 Key 编辑器**——大量插件形态停留在「连接工具」，不是「DB 管理产品」。

本轮补齐：后端 **9 个新方法**（`dbList` / `dbSelect` / `keyScan` / `keyValue` / `keySet` / `keyDelete` / `keyTtl` / `keyRename` / `dbFlush`）+ 前端 **DB0–DB15 选择器 + 分类型键浏览/编辑面板 + 批量勾选删除 + TTL 快捷设置 + 受控清库面板**。RDB 备份恢复已在既有 `bgsave` + backup 插件覆盖（见 §6 残余）。**Go 全套门禁 exit 0、dist 两打同 sha、前端 `node --check` / `make frontend` / `ui-shot` 双端 exit 0、真实 redis:7 E2E exit 0。**

## 1. 竞品对照（BT-R 官方文档 2026-11-24 vs 本轮前后）

| 竞品能力（BT-R 原文/准确转述） | 我方改动前 | 本轮后 | 证据 |
| --- | --- | --- | --- |
| DB0–DB15 逻辑库切换 | 无（键空间方法全部作用于配置里的单一默认库，无 db 参数） | `dbList` 列 16 库键数 + `dbSelect` 校验库可用；前端 16 chip 选择器（带各库键数，active 高亮） | `dbkeys.go:callDBList/callDBSelect`；截图 `redis-shape-desktop-01.png` 顶部 |
| Key 增删改 | `get` 只回 string/JSON 载荷、`set` 是 textarea 整段写入（无行级编辑） | `keyValue` 分类型结构化（`string_value`/`hash[{field,value}]`/`list[]`/`set[]`/`zset[{member,score}]` + 精确基数 `length`）；`keySet` 表格化行级编辑 + 新增/删除行 + **整体替换**（`replace:true` 先删后建，消除增量残值）；`keyDelete` 批量 ≤100 | DOM 断言：点开 hash 键后 `editRows=4, editInputs=8`（4 字段 × 2 列）——**不是 raw 文本** |
| TTL 增删改 | `expire`/`persist` 有（无库参数） | `keyTtl`：正整数设置 / `-1` 清除；前端键详情 1h/1d/7d/永久 四个快捷按钮 | `dbkeys.go:callKeyTTL`；`redis.js runKeyTTL` |
| 键浏览（类型过滤 + 分页） | `keys` 只有 pattern + limit（一次全拉，客户端截断 50 行渲染） | `keyScan`：`pattern` + `type`（6 类型枚举）+ 服务端分页 `page`/`page_size`（默认 50 上限 200）+ `count`（SCAN 提示）+ `total`(DBSIZE) + `has_more` | DOM 断言 `typeSel=7`（全部+6 类型）；分页条「第 1 页 · DB1 共 6 个键」 |
| 清空库 | **明确拒绝**（`flushdb` 在 deniedVerbReasons，只指路 keys+delete 逐键删） | `dbFlush`：**两级确认**（`confirm:true` 开关 + `confirm_text` 逐字 `FLUSHDB <db>`）+ `audit_note`（2–200 字，原样回显落审计）+ **只发 `FLUSHDB ASYNC`**（异步释放不阻塞主线程）；`system:admin` | `dbkeys.go:callDBFlush`；白名单 `whitelist.go` FLUSHDB 只允许 ASYNC 形态；DOM 断言 `清空 DB1` 按钮 disabled（未确认时） |
| RDB 备份恢复 | `bgsave` 已有 | 不在本卡范围（见 §6 残余） | — |

> 边界说明：竞品页还有「远程纳管」（我方多实例 `instances` 配置已有）与「性能监控」（我方 memory/slowlog/persistence 卡片已有）——非本轮缺口。

## 2. 方法清单与 schema（显式，禁 any/object——G-24）

9 个新方法全部登记 `methodTable`（`call.go`）+ `info.json.method_capabilities`（30 条）+ `info.json.methods`（新增数组，30 条完整名单）：

| 方法 | 入参（显式形状） | 结果（显式形状） | 能力 |
| --- | --- | --- | --- |
| `redis.dbList` | `{instance?}` | `{instance,databases:[{index,keys}],total_keys,default_db,configured_databases}` | read |
| `redis.dbSelect` | `{instance?,db}` | `{instance,db,available,keys,samples[]}` | read |
| `redis.keyScan` | `{instance?,db,pattern?,type?,page?,page_size?,count?}` | `{instance,db,keys:[{key,type,ttl_s}],page,page_size,total,scanned,truncated,has_more}` | read |
| `redis.keyValue` | `{instance?,db,key,type?}` | `{instance,db,key,type,ttl_s,persistent,length,string_value,hash[],list[],set[],zset[],truncated}` | read |
| `redis.keySet` | `{instance?,db,key,type,value,ttl_s?,replace?}` | `{instance,db,key,type,written,ttl_s,replace}` | admin |
| `redis.keyDelete` | `{instance?,db,keys[]}` | `{instance,db,deleted,keys[]}` | admin |
| `redis.keyTtl` | `{instance?,db,key,seconds}` | `{instance,db,key,ttl_s,cleared}` | admin |
| `redis.keyRename` | `{instance?,db,key,new_key,nx?,confirm?}` | `{instance,db,key,new_key,renamed,target_existed,nx,hint?}` | admin |
| `redis.dbFlush` | `{instance?,db,confirm,confirm_text,audit_note}` | `{instance,db,flushed,async,audit_note,message}` | admin |

- `type` 枚举：`string/hash/list/set/zset`（keyScan 另接受 `stream` 只读过滤、`all`=不过滤）；value 形状随 type 定形（复用 `parseSetPayload` 的既有上限：单值 ≤1 MiB、单次 ≤1000 元素、总载荷 ≤4 MiB）。
- 涟漪登记：`businessVerb` 走 `methodTable` 自动生效；`Methods()` 计数 19→**28**；期望表 21→**30 条**；fake/fault/healthy 三个执行面替身全量补 9 方法；`capability_consistency_test` 双向断言通过。
- `methods` 数组为本仓首次引入（对齐 db-postgres 形态）；协议 §3.1 未列 `methods` 为必填，属可选清单字段，内核解析不受影响。

## 3. 命令安全（三层白名单 + 本轮新增）

- **方法面**：9 个新动词进 `methodTable`；`flushall` 拒绝理由更新为指向受控 `dbFlush`；裸 `flushdb` 方法名仍拒绝。
- **参数面**：新方法全部 `decodeStrictParams`（拒绝未知字段 + 尾随内容）；单测断言夹带 `command`/`argv`/`script` 一律 `E_INVALID` 且错误信息含「不接受任意命令」。
- **传输面**（`whitelist.go`）：新增 `DBSIZE`/`EXISTS`/`STRLEN`/`HLEN`/`LLEN`/`SCARD`/`ZCARD`；**`FLUSHDB` 只允许 `["FLUSHDB","ASYNC"]` 二参数形态**，裸 FLUSHDB 或其它子参数本地拒绝 `E_UNSUPPORTED`；`CONFIG GET` 读白名单新增只读诊断项 `databases`（写白名单不变，仍 3 项——`databases` 不可热改）。
- **门控**：db 强制 0–15（服务端调大 databases 也收口，越界本地拒绝）；keyDelete 100 键上限 + 去重 + 单键 ≤1024 字节；keyTtl 10 年上限；dbFlush 两级确认 + audit_note 2–200 字（缺任一在触达执行面前拒绝，单测证明 0 次执行面调用）；keyRename 默认 RENAMENX，覆盖需 `nx:false`+`confirm:true`。

## 4. 测试与退出码（命令原文 + exit code）

| 命令（`GOWORK=off GOCACHE=/tmp/gocache-redis GOTMPDIR=/tmp/gotmp-redis`） | 退出码 | 关键输出 |
| --- | --- | --- |
| `mkdir -p /tmp/gotmp-redis` | 0 | — |
| `go build ./...`（插件仓） | **0** | 无输出 |
| `go vet ./...` | **0** | 无输出 |
| `gofmt -l .` | **0** | 空（clean） |
| `go test -timeout 200s ./...` | **0** | 6 包全 ok：根 / plugincfg / redisop / boundary / e2e / fault |
| `go test -count=1 ./tests/fault/...`（默认） | **0** | ok 0.005s |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...`（真跑） | **0** | ok 1.619s（kill/timeout/disk/cgroup 四类真注入） |
| E2E：`docker run -d --name kore-redis-test -p 16379:6379 redis:7-alpine` + `KORE_REDIS_E2E=1 KORE_REDIS_E2E_PORT=16379 go test -timeout 180s ./tests/e2e/` | **0** | 真实 redis:7 容器：步骤 11a–11h 全过（dbList 16 库 → dbSelect db=1 → keySet hash → keyValue → keyScan → keyTtl → keyRename → keyDelete db=1）；容器已 `docker rm -f` 清理 |
| 新单测 `go test -run 'TestDB\|TestKey\|TestLogical' ./internal/redisop/` | **0** | 13 个用例：方法注册计数、成功路径、库范围 -1/16/99 拒绝 + 0/15 放行、批量 101/100/重复/超长/空、dbFlush 六种缺项 0 执行面调用 + 合法请求库号=3 且 audit_note 回显、分页上限、TTL 边界、rename 门控、注入拒绝 |
| `make dist`（第 1 次） | **0** | `打包完成: dist/redis-0.7.0.tar.gz sha256=cd6ee88b…` |
| `make dist`（第 2 次） | **0** | 同 sha；**SHA_MATCH=yes** |
| `node --check web/redis.js`（kore 仓） | **0** | 无输出 |
| `make frontend`（kore 仓） | **0** | 首屏 **86,134 B gzip ≤ 307,200**（余量 221,066）；i18n 增量 2,981 ≤ 3,072 |
| `bash scripts/ui-shot.sh --scene redis-shape --route db/redis --desktop --mobile --mock <mock> --expect-text '逻辑库' --scroll-to '.redis-dbbar-host' --settle 1800` | **0** | desktop 1440×2599 / mobile 390×844；`expect-text` DOM 断言通过；隔离实例 pid=2305587 port=52421，退出即清 |

**DOM 级证据**（ui-shot 衍生 harness，mock 数据驱动，临时脚本已删）：DB 选择器 16 chip（`DB1 · 6` active）、键表 6 行、点开 hash 键后编辑表 `4 行 × 8 输入框`、类型下拉 7 项、清库面板 3 输入 + `清空 DB1` 按钮 disabled、面板序列含「逻辑库（DB0–DB15）/ 清空逻辑库（危险）」。发现并修复一个真实缺陷：`loadDBs` 更新默认库后清库按钮文案未跟随（曾显示「清空 DB0」而选中库是 DB1——危险动作指向错库），修复后同源。

## 5. 版本 / dist / 截图 / 提交

- **版本**：`0.6.2 → 0.7.0`（feat→minor）；`info.json` / `manifest.json` 同步 bump；`CHANGELOG.md` 新增 v0.7.0 条目（feat/security/test/chore 全列）；README 协议面表格 +9 行、安全章节与故障矩阵同步 28 方法。
- **dist**：`dist/redis-0.7.0.tar.gz`，sha256 `cd6ee88b308961ead7cabbfac7f1cbf394462da54440b1db265d580199b26ac1`，size_bytes=1,550,700（两打一致）。
- **G-28 双端截图**（`.agents/verify/screenshots/`，`file` 实测）：

| 文件 | 实测 | 内容 |
| --- | --- | --- |
| `redis-shape-desktop-01.png` | 1440×2599 full-page | DB0–DB15 选择器（DB1 高亮带键数）→ 键浏览（类型过滤 + 分页条）→ 键详情（hash 结构化表 4 行）→ 慢查询 → 写入键 → 清空逻辑库（危险，两级确认控件）→ 服务端配置 |
| `redis-shape-mobile-01.png` | 390×844 | 同视图响应式：DB chip 单行换行、触摸目标 ≥44px（CSS 显式 min-height 44px）、面板不溢出 |

sha256：desktop `9529df9e…` / mobile `315c4f7d…`（两图不同源，非同图缩放）。

### 产品定位自评（G-28 三问）

**① 解决什么问题**：以前用户在面板上看不到 Redis 有哪些逻辑库、库里有几个键，键值只能整段 JSON 看不能改，清库要去服务器敲 `redis-cli FLUSHDB`（还容易敲错库）。现在选库、按类型过滤翻页浏览、表格化编辑 hash/list/set/zset（行级增删 + 整体保存）、勾选批量删、TTL 一键设置、受控清库（两级确认 + 审计），全部在页面上三步内完成。

**② 与宝塔/1Panel 差距**：宝塔 Redis 页有的 DB0–DB15 切换、Key/TTL 增删改、清空库本轮补齐；它还有 RDB 备份恢复的页面化入口（我方 bgsave 有、恢复走 backup 插件的文件闭环，页面未串成「Redis 备份」专属流）；1Panel 的 Redis 走 RedisInsight 外链形态，我方内置轻量视图，定位不同。

**③ 可用还是占位**：**可用**。后端 9 方法对真实 redis:7 容器 E2E 全过（步骤 11a–11h）；前端截图来自隔离实例 + mock 数据的真浏览器 DOM（expect-text + scroll-to 断言 + 编辑表行数/输入框数 DOM 证据）；清库按钮在未完成两级确认时 disabled，确认短语与选中库同源。

## 6. 提交与残余

- 提交：`[agent:redis-shape]` 前缀，两仓各自精确 pathspec 提交（插件仓 15 文件；kore 仓 `web/redis.js` + 2 截图 + 本报告），不 push、不 amend、无 `git add .`。
- 残余（下一卡候选，非本轮范围）：
  1. **RDB 备份恢复页面化**：`bgsave` + backup 插件能力已有，但 Redis 视图没有「备份/恢复」专属面板（对照 BT-R 的 RDB 备份恢复）。
  2. `stream` 类型只读浏览可进 keyScan 过滤，但 keyValue/keySet 不支持（返回明确 `E_UNSUPPORTED`，非静默）。
  3. `kore-plugins` 索引仓的 `versions.lock.json` 同步未做（发版流程归属 store-check 管辖，本轮只到 dist 两打；索引未收录 0.7.0 前，商店仍显示 0.6.2）。
- 本轮写域恪守：`kore-plugin-redis/{internal,info.json,manifest.json,CHANGELOG.md,README.md,tests}` + `kore/web/redis.js` + `kore/.agents/verify/redis-shape.md` + `screenshots`；未碰他人 dirty（`web/db-mysql.js` 等原样未动）。
