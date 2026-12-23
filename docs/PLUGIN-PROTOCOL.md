# 插件协议（kore.plugin.v1）

> 状态: draft · 归属: architect · 更新: 2026-12-01 · 里程碑: M0

本文件是 kore 插件协议的**唯一来源**：帧格式、握手、方法、事件、错误码、超时、心跳与热升级时序以本文为准。架构与实现（`pkg/pluginapi/`、`internal/core/bus/`、`internal/core/supervisor/`）与本文冲突时，先改本文（走 `docs/DECISIONS/` 的 ADR），再改代码。资源侧参数见 [RESOURCE-MODEL.md](./RESOURCE-MODEL.md)，持久化字段见 [DATA-MODEL.md](./DATA-MODEL.md)。

## 1. 设计目标与不目标

### 1.1 目标

1. **进程隔离下的最小契约**：插件是独立进程，只依赖 UDS + 4 字节长度前缀 + JSON，不引入 RPC 框架；内核与插件可各自升级、各自被替换。
2. **可手工调试**：任何一帧都能用 20 行脚本构造并打印；字段自描述，抓包即可读，不需要 `.proto` 描述文件与代码生成（M3 引入 protobuf 时保留 JSON 回退）。
3. **可演进**：加字段只允许可选、加事件只增不改、删改字段必须升主版本；主版本不匹配时拒绝加载，不做猜测兼容。
4. **资源与故障可控**：单帧上限 8 MiB、单次调用默认 15s、心跳 10s 三级判死，内核可单方面终止任何不响应的插件进程。

### 1.2 不目标

1. 不做传输层多路复用与流式帧：MVP 只有一问一答 + 单向事件；SSE 在 HTTP 层（`/api/v1/events`），不进入插件协议。
2. 不做插件间直连：插件 A 不得连接插件 B 的 socket，跨插件调用一律经内核 bus 转发并做 capabilities 校验。
3. 不承诺跨主机通信：只监听 UDS；任何 TCP 暴露都不属于本协议，可选 HTTP 监听只服务主壳前端与 CLI。
4. 不做协议层加密与令牌：安全边界由 socket 文件权限（0600）+ 独立系统用户 + capabilities 授权构成，不引入 mTLS/账号体系。

## 2. 插件包布局

### 2.1 来源与产物

插件包由**独立仓库** `kore-plugin-<id>` 的 `make dist` 生成，经该仓库的 GitHub Release 发布；`kore` 仓库不含任何插件源码（R1/R8）。每个 release 固定两类产物：`<id>-<version>.tar.gz`（包体，命名与 info.json 的 id/version 一致）与同名 `.sha256`（供 `sha256sum -c` 手工核对；安装时的比对基准是**已 ed25519 验签索引**声明的摘要或 CLI 显式 `--sha256`，不采信包旁 `.sha256` 作为认证来源）。**包内 `signature` 已按 [ADR-0063](./DECISIONS/0063-package-signature-verification.md) 退役**：安装不读取、也不要求包内签名，见 §2.3。

包内结构固定：`info.json` + `bin/<id>`（0755 静态二进制）+ 可选 `web/`（标准 ES module，入口 `web/index.js`），不含源码、不含 `signature`（包级签名已退役，见 §2.3）。

`kore-plugin-<id>` 仓库自带 `Makefile`（R7），`make dist` 固定三件事：`CGO_ENABLED=0` + `GOOS/GOARCH` 交叉编译出 `bin/<id>`、按上面的结构打 `tar.gz`、`sha256sum > <id>-<version>.tar.gz.sha256`。仓库固定含 `main.go`（仅 import `github.com/kore-pl/kore/pkg/pluginapi`）、`info.json`、可选 `web/`、`Makefile`（`build`/`dist`/`clean`）、`CHANGELOG.md`。

### 2.2 解包与命名规则

| 规则 | 值 | 违反处置 |
| --- | --- | --- |
| id | `^[a-z][a-z0-9-]{0,30}[a-z0-9]$`（2–32 字符、小写、不以 `-` 开头/结尾、不含 `--`，避免 socket/目录/日志文件名拼接后连续连字符歧义），与包名/info.json 一致 | 拒绝安装，`E_INVALID` |
| version | 语义化版本 `MAJOR.MINOR.PATCH`，与包名一致 | 拒绝安装，`E_INVALID` |
| 条目 | 相对路径，无 `/` 开头、`..`、符号链接/设备文件/硬链接；解压总量 ≤ **128 MiB**、条目 ≤ **2000**、单文件 ≤ **64 MiB**（防 zip-bomb），安装到 `/var/lib/kore/plugins/<id>/<version>/`（保留当前 + 上一版本） | 拒绝安装，`E_INVALID` |


### 2.3 校验和与包摘要锚定（包级签名已退役）

安装时对 `.tar.gz` 全文件算 SHA-256，与**调用方期望值**比对，通过后写入 bbolt `plugins` bucket 的 `package_sha256`；升级请求必须携带同一值，不一致返回 `E_CONFLICT`。**信任根是索引级 ed25519 验签**（`internal/core/market/verify.go` 用内置公钥校验 `plugins.json.sig`）：商店两条安装路径（下载安装 / 本地包安装）的期望摘要都取自**已验签索引**的 `sha256`，**包摘要 sha256 锚定已验签索引**，不符即拒（`ErrChecksum`）。**CLI 单包安装** `kored install --package <tar.gz>` 必须显式 `--sha256 <64位小写hex>`，缺失或非法退出码 2，不回退包旁 `.sha256`。**包级 ed25519 签名已按 ADR-0063 退役**：安装不读取包内 `signature`、不要求包内 `signature`，也没有 `allow_unsigned` / `signed` 配置与 `signature.*` 审计事件。`--scenario` 离线批量复用单装链路（管理员显式指定的本地预设/包目录，需停服），不要求 `--sha256`。

## 3. info.json

### 3.1 字段表

| 字段 | 类型 | 必填 | 默认 | 约束 |
| --- | --- | --- | --- | --- |
| id | string | 是 | — | 见 §2.2 正则；与包名一致 |
| name | string | 是 | — | 1–64 字符，展示名，中文允许 |
| version | string | 是 | — | 语义化版本，与包名一致 |
| protocol | string | 是 | — | MVP 只接受 `kore.plugin.v1` |
| requires_kore | string | 是 | — | 语义化区间，如 `">=0.1.0 <0.2.0"`（R3）；kore 加载时对照自身版本，不满足 → 拒绝加载并回 `E_UNSUPPORTED` |
| lifecycle | string | 否 | `lazy` | `resident` \| `lazy`（默认，G-14）\| `oneshot`（原 `type` 字段名废弃）；缺省即 lazy，显式 resident 才常驻 |
| idle_timeout_s | int | 否 | `60` | 仅 `lifecycle=lazy` 生效，范围 60–1800；其它 lifecycle 传值忽略并 WARN |
| entry | string | 是 | — | 相对包根的可执行路径，固定 `bin/<id>` |
| capabilities | string[] | 是 | — | 两层：6 个特权能力 + 插件自有 `<id>:<action>`（见 §3.1.2）；**非空：至少 1 项、上限 16 项** |
| method_capabilities | map<string,string> | 否 | 无 | 方法级能力覆盖：键为完整方法名 `<id>.<action>`（action 可点分，如 `db-mysql.config.get`），值为 6 项特权能力之一；未声明的方法回退 `capabilities`（见 §3.1.2.1）；上限 64 条 |
| resources.memory_mb | int | 是 | — | 4–12（常驻与活跃 lazy 上限 12，见 RESOURCE-MODEL） |
| resources.cpu_quota | string | 是 | — | `"10%"`–`"100%"`，映射 `cpu.max` |
| resources.pids_max | int | 是 | — | 16–512 |
| triggers | string[] | 是 | — | 元素 `<type>:<name>`，`type` ∈ `event` \| `schedule` \| `invoke`；`event` 的 `name` 匹配 `^[a-z][a-z0-9-]*\.[a-z][a-z0-9_-]*$`；`invoke` 允许单段动词或任意段点分名 `^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)*$`（如 `invoke:restart`、`invoke:site.restart`）；`schedule` M1 只校验非空（M2 解析表达式）；缺 `:`、类型不在枚举、name 非法 → `E_INVALID`；空数组合法 |
| depends_on | string[] | 是* | `[]` | 依赖的插件 id；安装时拓扑排序，缺失依赖拒绝安装；循环依赖直接拒绝并回 `E_INVALID`（`detail.cycle` 给环路径） |
| conflicts | string[] | 是* | `[]` | 冲突插件 id；与已装插件冲突时拒绝安装，回 `E_CONFLICT` |
| scenario_tags | string[] | 是* | `[]` | 枚举固定 5 值 `web`/`data`/`ops`/`sec`/`app`（**能力族标签，不等于 preset 名**）；空数组合法（不进商店分类），非空时每值必须在枚举内；写成 `dev`/`minimal`/`full` 等 preset 名 → `E_INVALID` |
| size_bytes | int | 是* | `0` | 由 `make dist` 打包时回填；仓库内可为 `0`；安装后为实际占用字节数（商店展示与磁盘预检），须 ≥ 0 |
| depth_level | string | 是 | — | G-20：插件深度等级，枚举 `production` \| `basic`；`basic` 不得被预设标为「开箱可用」、商店 UI 必须展示；`production` 必须过 `tests/fault/` 故障注入 |
| requires_root | bool | 否 | `false` | ADR-0018：插件是否需要宿主 root 权限；只影响降级提示与 `root_actions` 合法性，内核不据此判断业务语义 |
| root_actions | object[] | 否 | `[]` | 固定 argv 的提权动作清单（见 §3.1.3）；非空时必须同时 `requires_root:true`；**上限 20 条**（ADR-0068 §14 抬限：waf P1 在既有动作清单之上新增 2 条 `file_write` + 2 条 `file_delete`；单插件 >20 或出现 >旧上限的实际使用需重评） |
| store_visibility | string | 否 | `public` | `public` \| `hidden`（内部依赖插件不出现在商店列表） |
| protocol_minor | int | 否 | 0 | 见 §13 |
| post_upgrade | string | 否 | 无 | **升级后置动作**：完整方法名 `<id>.<action>`，域必须等于本插件 id；内核在安装/升级重载成功后调用一次。`desired=enabled` 立即执行；`desired=disabled` 的升级只登记新版本、不拉起进程，但记「待补跑」标记（`plugin_state.post_upgrade_pending`），用户随后 `Enable` 成功时补跑一次并清空（见 §12 第 6 步）。内核只校验形态与归属，不校验动作是否实现、不维护动词表（G-01）；失败不阻断安装但必须可见（WARN + 告警）。离线 CLI 升级（不经热重载）由安装器写同一「待补跑」标记，下次 serve 启动或启用时补跑 |
| web | `{entry: string}` | 否 | 无 | `entry` 固定 `web/index.js`；无前端时省略。**内核托管是显式可选项**（ADR-0081）：只有插件 id 被管理员写进配置 `panel.web_plugin_ids`（默认空）且已安装时，`web/` 资产才在 `GET /plugin-assets/<id>@<version>/<file>` 下可读（需会话；单段文件名 + 后缀白名单；带版本路径 `Cache-Control: immutable`）；否则一律 404。该路由不把管理 API 挂到插件前缀下，通用插件 UI 仍走主壳懒加载视图（ADR-0040） |

> 口径说明：`idle_timeout_s` 默认 60s 为 M2 实现口径（更早释放空闲 lazy 进程，贴合资源零侵占锚点）；配置可设 60–1800，需 300s 语义时显式配置。**不做 300s 下限**：该字段是 lazy 进程的**资源释放旋钮**，取小更贴合「资源零侵占」，加下限会让文档化的 60s 默认值变成非法配置，并让空闲 lazy 进程多占 5 倍内存；1Panel 的「min 300s」是**会话空闲**超时语义（对应 `auth.session_ttl`），不属于本字段（裁决见 `.agents/LOG/DECISIONS.md` 2026-11-23 条）。

- `requires_kore` 区间语义（R3）：MVP 只支持 `">=X.Y.Z <A.B.C"` 与 `">=X.Y.Z"` 两种写法；不支持 `^`/`~`/`||`；解析器用标准库自实现，不引第三方库（G-02）。
- 匹配规则：按 semver 比较 kore 版本；kore 版本含预发布号（如 `0.2.0-rc.1`）时拒绝匹配（MVP 不认 pre-release）。
- 失败行为：不匹配 → 拒绝安装/加载并回 `E_UNSUPPORTED`，`message` 同时带 kore 版本、`requires_kore`、`<id>@<version>`。
- `scenario_tags` 与 preset 是两套机制：tag 是能力族标签（5 值固定），**preset 按 `kore-plugins/presets/<id>.json` 的插件 id 列表装配，不按 tag 匹配**；tag 只作商店分类/搜索与预设编辑器筛选提示。`info.json.presets` **不是本协议字段**（§3.1 必填 14 项不含它、运行期无消费者），与 `kore-plugins/presets/*.json` 安装预设同名不同物；G-33 A2 的 `info.json.presets` WARN 仅属可用性门禁元数据，不代表协议要求。
- 与 `protocol` 的关系：`protocol` 是协议主版本、`requires_kore` 是内核版本区间，两者都要过；`protocol` 不变而 `requires_kore` 收窄是合法发布。REPOS 版本矩阵（0.2.x → `">=0.1.0 <0.3.0"`、1.0.x → `">=0.1.0 <2.0.0"`）符合上述规则。
- **必填口径（唯一真源，其它文档只引用不复制）**：**14 个必填** = 协议本表 9 项（`id` `name` `version` `protocol` `entry` `capabilities` `resources` `requires_kore` `triggers`）∪ AGENTS.md G-17 的 5 项（`depends_on` `conflicts` `scenario_tags` `size_bytes` `requires_kore`，与前者去重 1 项）∪ G-20 的 `depth_level`。判据是**键必须存在**；值为空数组 / `0` / `false` 合法（逐项语义见上表「约束」列）。上表 `必填=是*` 的 4 项即 G-17 增补项：**商店收录必填**，内核解析期仍按默认值放行（`[]` / `0`）。
- **必填字段来源归属（改判据只改这里）**：

| # | 字段 | 来源 | 一句话口径 |
| --- | --- | --- | --- |
| 1 | `id` | 协议 §3.1 | 唯一标识，匹配 §2.2 正则且 == 目录名后缀 `kore-plugin-<id>`（G-27） |
| 2 | `name` | 协议 §3.1 | 展示名，1–64 字符，中文允许；同时承担「一句话说明」 |
| 3 | `version` | 协议 §3.1 | 语义化版本，须 == `manifest.json.version`（发版一致性） |
| 4 | `protocol` | 协议 §3.1 | 协议主版本，MVP 只接受 `kore.plugin.v1` |
| 5 | `entry` | 协议 §3.1 | 包内可执行路径，固定 `bin/<id>` |
| 6 | `capabilities` | 协议 §3.1 | 能力声明，≥1 项、≤16 项（见 §3.1.2） |
| 7 | `resources` | 协议 §3.1 | 资源预算，三子键 `memory_mb` / `cpu_quota` / `pids_max` 均必填 |
| 8 | `requires_kore` | 协议 §3.1 + G-17 + G-14 | 内核版本区间；三处同源，G-14 另要求加载时校验 |
| 9 | `triggers` | 协议 §3.1 | 触发声明 `<type>:<name>`，空数组合法 |
| 10 | `depends_on` | G-17 | 依赖插件 id 列表；安装时拓扑排序，成环 → `E_INVALID` |
| 11 | `conflicts` | G-17 | 冲突插件 id 列表；与已装插件冲突 → `E_CONFLICT` |
| 12 | `scenario_tags` | G-17 | 能力族标签，5 值枚举；空数组合法（不进商店分类） |
| 13 | `size_bytes` | G-17 | 包体积字节数，`make dist` 回填；仓库内可为 `0` |
| 14 | `depth_level` | G-20 | `production` / `basic` 深度等级；商店 UI 必须展示 |

- **两个执行点，一套清单（不许出现第四份口径）**：①**仓库提交 / 商店收录**（`scripts/store-check.sh` 的 `REQ_FIELDS`）= 上表 14 项，缺任一即 FAIL；②**内核解析**（`internal/core/registry/manifest.go` 的 `requiredKeys`）= 9 项最小集，缺省值见上表「默认」列——②是①的严格子集，仓库提交必须满足①。`AGENTS.md` G-17 / §5 与 `.agents/QUALITY-GATES.md` 只引用本节，**不再各自维护字段清单**。
- **其余为可选**：`lifecycle`（缺省 `lazy`，G-14）、`idle_timeout_s`、`method_capabilities`（§3.1.2.1）、`requires_root` 与 `root_actions`（ADR-0018）、`store_visibility`、`protocol_minor`、`web`。
- **描述类字段不做必填**：`description` / `title` / `summary` / `name` 四选一即可，全缺只 WARN；`name` 已在必填 9 项内，故该条实际几乎不触发。

### 3.1.1 依赖解析（安装时）

1. 读取 `depends_on` 构建 DAG（节点 = 插件 id，边 = 依赖 → 被依赖），同时把 `conflicts` 与已装集合求交，有交集即拒绝并回 `E_CONFLICT`。
2. 检测环：DFS 三色标记，发现回边立即拒绝并回 `E_INVALID`，`detail.cycle` 给出环路径（如 `a → b → a`）。
3. 按拓扑序安装（同层按 id 字典序稳定排序）；依赖缺失回 `E_NOTFOUND`，版本不满足 `requires_kore`/`depends_on` 版本区间回 `E_UNSUPPORTED`。
4. 任一步失败按 SCENARIOS.md 的回滚策略处理已装部分；协议侧只提供钩子——`kore.hello` 成功前不标记 `installed`，失败时内核删除刚装目录并恢复 `plugin_state`。

### 3.1.2 capabilities 模型（两层）

**特权能力**（内核唯一白名单，6 个、固定不可扩展）：`system:read` `system:admin` `net:read` `net:write` `proc:read` `proc:write`，对宿主有实际影响，由内核集中校验授权；**插件自有能力** `<plugin-id>:<action>`，域必须等于声明它的插件 id（`site` 可声明 `site:read`，`db-mysql` 不得声明 `site:write`）。

**校验顺序**：语法 `^[a-z][a-z0-9-]{0,30}:[a-z][a-z0-9-]{0,30}$`，非法 → `E_INVALID`；域 ∈ 特权集 → 允许；否则域必须 == `info.json.id`，不等 → `E_INVALID`（message 说明原因）；**必须非空（≥1 项）且 ≤16 项**，空数组、重复项或超限 → `E_INVALID`。**校验点三处**（与 SECURITY §5 一致）：安装校验声明并写入授予记录 `granted_capabilities`（`granted_by/granted_at/capabilities[]`；升级新增能力记 `added_capabilities[]` 并 WARN，不阻断启用）、启用确认授予（清空待确认项，`enable:<subject>`）、调用时按声明做方法级校验。

**调用时校验（内核强制）**：`POST /api/v1/invoke/{plugin}/{method}` 在转发前，内核先验会话，再按目标插件 `info.json` 声明判定本次调用是否放行——**先查方法级 `method_capabilities`（命中即单独生效），未命中回退插件级 `capabilities`（多项取最高要求）**。规则**只看能力字符串的宿主前缀与动作级，不维护「方法 → 业务能力」映射表**（G-01）：

| 声明内容 | 判定 | 说明 |
| --- | --- | --- |
| `system:read` / `net:read` / `proc:read` | 任意已登录会话可调 | 只读，不改变宿主状态 |
| 动作段为 `write` / `admin` 的宿主能力（如 `net:write`、`proc:write`、`system:admin`） | 需 `system:admin`，或会话能力集含该项 | 写 / 管理，最高危 |
| 插件自有 `<id>:<action>` | 不影响宿主校验 | 归插件自治，内核不解释语义 |
| 宿主前缀下的未知动作（如 `system:superuser`） | `501 E_UNSUPPORTED` | fail-closed，不降级为只读 |

同一插件声明多项时取最高要求（未知宿主动作 > 写/管理 > 只读 > 无要求）。拒绝 → `403 E_UNAUTHORIZED`（message 写明「该方法需要 `<capability>` 权限」）并写审计 `capability.denied`（subject / 插件 id / 方法 / 原因，`result=denied`）。未声明任何能力 → 不需特权。**当前单管理员模式**：`kore_session` 未携带 capability 字段，有效会话按 6 项全权处理，检查在生产路径恒通过（首次检查打一次 WARN 说明降级）；多用户接入后由装配层注入 capability 解析器即生效。

**设计理由**：内核不得维护业务域名词表——只认识 6 个宿主级特权能力 + 通用语法，其余归插件自治；新增插件永远不需要改内核。

#### 3.1.2.1 方法级能力（method_capabilities，可选）

插件级 `capabilities` 无法区分「同一个插件里的只读方法与写方法」：声明 `system:admin` 的插件，其 `instances` / `query` 等只读方法也会被当成管理类，授权过严、审计爆炸。`method_capabilities` 把粒度下沉到方法，内核仍只做能力字符串比较（G-01）：

```json
"capabilities": ["system:admin"],
"method_capabilities": {
  "db-mysql.instances": "system:read",
  "db-mysql.databases": "system:read",
  "db-mysql.config.get": "system:read",
  "db-mysql.createDatabase": "system:admin"
}
```

- **键**：协议完整方法名 `<id>.<action>`；`<id>` 必须等于插件自身 `info.json.id`（防越权声明他人方法），`<action>` 匹配 `^[a-z][a-zA-Z0-9_]*(\.[a-z][a-zA-Z0-9_]*)*$`（段首小写字母；段内允许字母、数字、下划线，即 camelCase 与 snake_case 均可，如 `config.get` / `verify_file`；**连字符仍不接受**，`verify-file` 非法）。首字母仍限小写，`_leading` / `1status` 非法。
- **动作段不切分**（[ADR-0047](DECISIONS/0047-method-name-charset.md) §3.2）：整条键只有 `<id>` 与 `<action>` 之间那个 `.` 是分割点（`idPattern` 不含下划线与点，边界唯一）；动作段内部按整体匹配，内核从不按 `.` 或 `_` 分解层级——`a_b.c` 是一个整体动作名，不是 `a_b` 下的 `c`。内核不得据此表达业务结构（G-01）。
- **值**：只能是 6 项特权能力之一；插件自有 `<id>:<action>` 不得作为方法级值（内核不解释其语义）。
- **数量与重复**：上限 64 条；重复键直接拒绝（标准库对重复键是「后者覆盖」，对权限声明等价于静默提权/降权，必须 fail-closed）。
- **失败行为**：任一校验失败 → 插件加载失败，回 `E_INVALID`，`message` 带出错的方法名或能力名（安装、enable、热重载共用同一校验）。
- **回退语义**：未在该表声明的方法沿用插件级 `capabilities`（向后兼容；旧插件不写该字段行为完全不变）。命中方法级时**只按该条能力判定**，不与插件级多项取最高混算。
- **审计口径**：按**最终生效能力**判定——只有 `write` / `admin` 类才写 `invoke.<plugin>.<method>`；最终为 `*:read` 的方法不写（`audit.invoke_all=true` 时仍全量审计）。方法级能力让「同一插件只读方法不审计、写方法审计」成为协议能力，而不是内核业务词表。
- **诚实披露**：当前单管理员模式下会话恒持 6 项全权，授权侧检查在单用户生产路径恒通过；方法级能力此时**只在审计侧实际生效**。多用户接入并注入 capability 解析器后，方法级授权同时在授权侧生效。

### 3.1.3 root_actions（提权动作清单，ADR-0018 / ADR-0022）

需要宿主 root 的动作**不在插件进程里执行**：插件只声明固定 argv，由内核经 systemd transient unit 代理执行；插件自身永不获得 root，也不得自行 exec sudo / setuid / 直接写 `/etc`。

**条目上限 20**（ADR-0068 §14 抬限）：waf P1 在既有动作清单之上新增 2 条 `file_write`（声明面 / 执行面）+ 2 条 `file_delete`（回滚清理），恰好 20；这是为已裁决 P1 服务的一次性额度，不是普遍放开。**复审条件**：单插件 >20 条，或出现 >旧上限的实际使用（首个即 P1-W1）→ 重评复合动作 / 文件语义，不得由实现者自行再抬限。旧上限以内的既有清单逐字合法，故不升协议主版本；旧内核仍拒绝 17–20 条，首个使用 >旧上限的插件必须在 `requires_kore` 下界声明含本变更的内核版本。

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| id | string | 是 | `^[a-z][a-z0-9-]*$`；同一插件内唯一；用户只能按 id 选动作 |
| argv | string[] | 是 | **固定数组、不经 shell**：1–32 项；`argv[0]` 为命令名，或**落在系统二进制目录内**（`/bin` `/sbin` `/usr/bin` `/usr/sbin` `/usr/local/bin` `/usr/local/sbin`）的规范化绝对路径；整个 argv 必须匹配该命令的受控语句形状（§3.1.3.1）；每项 ≤256 字符、总长 ≤4096；不得含 NUL/控制字符 |
| timeout_s | int | 是 | 1–300；超时 kill transient unit |
| description | string | 否 | ≤200 字符；启用/升级确认时展示 |
| irreversible | bool | 否 | `true` 时必须携带一次性 `confirm` 令牌（见 §3.1.4） |
| writes_host | bool | 否 | 声明本动作会修改安装目录外的宿主状态（ADR-0023 §3.5 #3）。`true` 时 `target` 必填；执行成功后内核追加一条 `changes.jsonl`（DATA-MODEL §9.1）；**无 `purge_op` 的写宿主动作按不可逆处理**（需 `confirm` 令牌）；**`file_write` 动作除外**：其 `purge_op` 由内核运行时生成（有备份→`file.restore`、新文件→`file.remove`），只有显式 `irreversible: true` 才需 `confirm` |
| target | string | `writes_host=true` 时必填 | ≤200 字符；影响对象（人话），如 `/etc/nginx/conf.d/kore-a.conf`、`22/tcp`；写进变更账本供用户看懂"改了什么" |
| purge_op | object | 否 | **结构化回滚操作**（ADR-0023 §3.4）：`{kind,args}`，kind ∈ `file.remove`（args=`[path]`）/ `file.restore`（args=`[原文件,目标]`），路径必须绝对、非根、无 `..`；仅允许与 `writes_host=true` 同时出现。**协议不提供 shell 字符串回滚字段**——那等于把 RCE 面写进账本 |
| file_write | object | 否 | **受控文件写声明**（ADR-0052 裁决 A）：`{prefix_class, mode, content_policy, max_bytes?}`，见 §3.1.3.2。与 `argv` **互斥**（写文件不执行外部命令，声明了 `file_write` 还带 `argv` 直接拒绝）；出现时必须 `writes_host=true`、`target` 必须**逐字等于**类别目录（账本要能对上真实写入路径）；`timeout_s` 可省略。类别由内核定义，插件不能自报目录/后缀 |
| file_delete | object | 否 | **受控删除声明**（ADR-0053）：`{prefix_class}`，见 §3.1.3.3。与 `argv` **互斥**、与 `file_write` **不可同时声明**（一个动作只能有一种文件语义）；出现时必须 `writes_host=true`、`target` 必须**逐字等于**类别目录、**不得声明静态 `purge_op`**（回滚信息由内核按备份路径运行时生成）；`timeout_s` 可省略 |
| block_write | object | 否 | **单文件受控块写声明**（ADR-0028 §12）：`{path_class, mode, content_policy, max_bytes?}`，见 §3.1.3.4。与 `argv` / `file_write` / `file_delete` **全部互斥**；出现时必须 `writes_host=true`、`target` 必须**逐字等于**类别目标文件（如 `/etc/hosts`）、**不得声明静态 `purge_op`**（回滚信息由内核运行时生成）；`timeout_s` 可省略 |

**受控命令形状**（协议常量，唯一实现在 `pkg/pluginapi/rootpolicy.go`，决策见 [ADR-0022](DECISIONS/0022-root-command-shapes.md)、[ADR-0073](DECISIONS/0073-host-admin-root-surface.md) 与 [ADR-0074](DECISIONS/0074-package-manager-root-surface.md)）：`nginx` `ufw` `iptables` `systemctl` `crontab` `chmod` `chown` `docker` `nft` `resolvectl` `unbound-control` `dig` `fail2ban-client`（ADR-0022 的 13 个），ADR-0073 为服务器管理三插件追加的 `hostnamectl` `timedatectl` `sysctl` `mount` `umount` `swapon` `swapoff` `ip` `nmcli`（9 个），以及 ADR-0074 为数据库软件安装/升级追加的 `apt-get` / `dnf`（2 个）与 PostgreSQL 跨版本工具 `pg_upgradecluster` / `pg_dropcluster` / `pg_ctlcluster`（3 个），**合计 27 个**。**未使用的命令不进表**：每多一个命令就多一条被误用路径，`ipset` 因无消费者已被移除（ADR-0022），`netplan` / `networkctl` 因无受控形状落地也尚未进表（ADR-0073 §6）。白名单单位不是命令名而是**语句形状**——只给命令名、不给子命令与参数形状等于放行任意 argv。

#### 3.1.3.1 形状校验（两层）

1. **声明层**：`info.json` 里的 `argv` 必须逐位匹配该命令的某个语句形状（`Literal` 或 `ArgShape`：IP/CIDR、端口、`kore_` 前缀表名、单元名、路径…）。
2. **执行层**：请求里的追加参数（来自插件进程，**视为不可信**）只能落在该形状的 `Tail` 上，个数也要对上；`Tail` 为空表示该动作**禁止追加参数**。声明合法 ≠ 声明+追加合法（`nft list table …` 追加 `counter drop` 就能把只读动作变成写规则）。

其余硬规则：

- **绝对路径不绕过形状**，且目录必须在上面的系统二进制目录内——插件不能把自己写的可执行文件声明成 `/tmp/x/nft`。
- **`kore_` 命名空间**：`nft` 表名（以及将来任何集合后端）必须 `kore_` 前缀；不许操作宿主的 `filter` / `nat` 等表。
- **批处理**：一条动作可含多条语句（独立 `;` 元素分隔，≤8 句，花括号内的 `;` 不切分），**只有最后一条语句可带追加参数**。
- **表达式字符集**：`nft` 表达式 token 禁 `;`、引号、反引号、`$`、空白、换行，首字符不得是 `-`（挡住 `-f <脚本>`）；允许 `|` `&` `{}` `()` 是因为 nft 表达式需要，且 argv 不经 shell。
- **只读优先**：`iptables` / `docker` / `crontab` 只开放只读子命令；`chmod` 只允许三位八进制（**无 setuid/setgid/sticky**）且路径限定 kore 自有目录。`systemctl` 在 [ADR-0073](DECISIONS/0073-host-admin-root-surface.md) 起开放 6 个受控写动词（`start`/`stop`/`restart`/`reload`/`enable`/`disable` + `<unit>`），unit 必须严格匹配 `^[a-zA-Z0-9:_.@-]+\.(service|timer|socket)$`，且形状层拒绝保护名单 `kore.service` / `systemd-*` / `dbus*` / `ssh*` / `sshd*`；其余写操作要等真实消费者出现再按形状补齐并更新 ADR。
- **宿主机管理面**（ADR-0073）：9 个新命令全部**固定子命令 + 强形状参数**；`sysctl` 只接受白名单键与区间值（拒 `kernel.*` 提权面）、`mount` 设备与挂载点均在闭集内（拒 `/` `/etc` 与 `-o bind`）、`swapon`/`swapoff` 仅 kore 数据路径（拒 `-a`）、`ip` 拒 `-f`/`netns`/`rule`（`link set <dev> up|down` 受控开放，见 ADR-0073 §2.3）、`nmcli` 只开放已闭合属性。**ADR-0073 §2.3 增补（2026-12-02）**：用户值必须在运行期决定的动词（`systemctl` 写动词、`hostnamectl set-hostname`、`timedatectl set-timezone`、`sysctl -w`、`mount`/`umount`、`swapon`/`swapoff`、`ip` 写面、`nmcli` 写面、`resolvectl dns`）**声明段只保留固定头，用户值走带形状的 Tail**——Tail 元素与声明段用同一批 `ArgShape`（含结构化 Check），追加段关键字用 `kwShape` 锁成字面量；这不是放宽，是先给每个值位置定义合法形状。插件被攻破可停宿主任意**非保护**业务服务是本 ADR 明确保留的风险，由保护名单 + 审计 + 两级确认 + 逐动作授权缓解，详见 ADR-0073 §4/§5。
- **包管理面**（ADR-0074）：`apt-get` / `dnf` 只开放四条语句——元数据刷新（`apt-get update` / `dnf makecache`）、安装（`apt-get install -y --no-install-recommends <pkg>` / `dnf install -y <pkg>`）、仅升级（`apt-get install -y --only-upgrade --no-install-recommends <pkg>` / `dnf upgrade -y <pkg>`）、卸载（`apt-get remove -y <pkg>` / `dnf remove -y <pkg>`）。包名**不在声明段**，只能走 Tail 且限定 `shapeManagedDBPackage` 闭集（`mysql-server` / `default-mysql-server` / `mariadb-server` / `postgresql` / `postgresql-1x` / `postgresql-server`）；拒绝 `-o`、`--force-yes`、`--allow-unauthenticated`、`-t`、版本钉、通配符、架构后缀、多包、`purge`/`autoremove`/`dist-upgrade`。安装动作通过 `purge_kind=package.remove` 在 `changes.jsonl` 留下运行时回滚（ADR-0023 §12）；升级与卸载只进提权审计。PostgreSQL 跨版本另开放 `pg_upgradecluster` / `pg_dropcluster` / `pg_ctlcluster`（主版本 10–19 + 集群名强形状，仅 Debian 系可用）。
  **闭集扩展（[ADR-0075](DECISIONS/0075-container-engine-package-surface.md)）**：容器引擎安装复用上述 apt-get / dnf 语句形状，闭集服务对象扩到 `docker.io` / `docker-ce` / `containerd.io`（`podman` 不纳入），包名仍走 Tail 逐位校验、不开放引擎卸载与跨版本升级迁移。

**SDK 自检（`pkg/pluginapi` v0.1.2 起）**：公开 SDK 提供 `pluginapi.RootAction` 与 `pluginapi.ValidateRootAction`。插件应在自己的测试里读 `info.json` 的 `root_actions`，逐条调用 `ValidateRootAction`，失败即测试失败（样例见 `pkg/pluginapi/rootaction_test.go`）——不要手写一份 schema，也不要用跨仓 `replace`（G-17 禁止）；清单与代码的漂移应在插件 CI 暴露，而不是等用户安装时才报错。**形状表变更（ADR-0022）需要 SDK 新版本（v0.1.3+）**：插件钉的 SDK 尚未包含某命令时，自检应显式 skip 并写明「需要 pluginapi ≥ 该版本」，不得改写成本地宽松校验。

#### 3.1.3.2 受控文件写（`file_write`，ADR-0052）

`root_actions[]` 的元素是两种**互斥**形状之一：exec 动作（有 `argv`）或文件写动作（有 `file_write`）。正文不能塞进 `argv`/`args`（禁换行、总长 4096，装不下多行 vhost），也不能新开端点（会绕过 confirm/审计/变更账本），因此复用**同一端点**、只加两个请求字段：

| 请求字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `content` | string | `file_write` 动作必填 | 正文（UTF-8），≤256 KiB（协议硬顶 `pluginapi.MaxFileWriteContentBytes`）；动作的 `max_bytes` 只能收紧、不能放大；禁 NUL 与其它控制字符（`\n` `\r` `\t` 除外）。JSON 转义最坏把 1 个控制字节放大成 6 字节（`\uXXXX`） |
| `args[0]` | string | `file_write` 动作必填 | **单层文件名**（不含目录）：`kore-<plugin>-<slug>.conf`、≤128 字符、只允许 `[A-Za-z0-9._-]`、不得含 `..` 或路径分隔符。目录只来自类别定义，插件不能指定 |

- **HTTP body 上限必须提高**：当前 `maxRootActionBody` 是 64 KiB（`internal/core/httpapi/handlers_rootaction.go:17`），装不下 256 KiB 正文；按上面的转义最坏倍数，接线时须提升到 **≥ 2 MiB**，解码后仍按 256 KiB 判。旧内核收到 `content` 会因 `DisallowUnknownFields` 直接 `E_INVALID`——这是协议**加法**，新插件必须把 `requires_kore` 收窄到含本字段的内核版本，`protocol_minor` 按 §13 协商。
- **类别（`prefix_class`）**：类别由内核 `pluginapi.FileWritePrefixClasses` 唯一定义；`mode` 只接受字符串 `"0644"`（JSON 整数 `644` 是十进制 0o1204，权限位歧义必须焊死）。**新增类别 = 扩内核写面**，须按 ADR-0028 §7#1 改白名单并新增 ADR。

  | 类别 | 目录（固定、带尾斜杠） | 后缀 / 权限 / 属主 | 文件名前缀 | 内容策略 | 默认上限 |
  | --- | --- | --- | --- | --- | --- |
  | `nginx.conf.d` | `/etc/nginx/conf.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `nginx.vhost.v1` | 256 KiB |
  | `nginx.waf.conf.d`（ADR-0062） | `/etc/nginx/conf.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `nginx.waf.v1` | 32 KiB |
  | `nginx.waf.p1.d`（ADR-0068） | `/etc/nginx/conf.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `nginx.waf.v2` | 32 KiB |
  | `nginx.waf.server.d`（ADR-0068） | `/etc/nginx/conf.d/` | `.inc` / `0644` / `root:root` | `kore-<plugin>-` | `nginx.waf.server.v1` | 8 KiB |
  | `nginx.site.v2.conf.d`（ADR-0068） | `/etc/nginx/conf.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `nginx.vhost.v2` | 256 KiB |
  | `sshd.config.d`（ADR-0060） | `/etc/ssh/sshd_config.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `sshd.dropin.v1` | 256 KiB（插件可自我收紧，如 64 KiB） |
  | `sysctl.conf.d` / `host.sysctl.d`（ADR-0073） | `/etc/sysctl.d/` | `.conf` / `0644` / `root:root` | `kore-<plugin>-` | `host.sysctl.v1` | 16 KiB |

  路径逃逸防护（单层文件名 / `..` / 路径分隔符 / 后缀 / 插件前缀 / `path.Clean` 复核 / 内核禁软链 + 属主复核）两类**完全共用**，`target` 必须逐字等于上表类别目录。

  **ADR-0073 的收窄说明**：`/etc/sysctl.d/` 本就在 ADR-0028 的 `AllowedPrefixesV1` 内，`sysctl.conf.d` / `host.sysctl.d` 两个名字共享同一目录、后缀、属主与内容策略，不扩大内核写白名单。`/etc/hosts` 与 `/etc/fstab` 是**固定单文件**，无法用「目录 + 后缀 + 插件名前缀」的 `FileWriteClass` 表达，也不能给 `/etc/` 造类别（会把任意 `/etc/*.conf` 纳入全局白名单）。它们由独立的 `block_write` 语义承载（ADR-0028 §12，见 §3.1.3.4）：只改文件里属于本插件的 `# kore:begin/end <plugin>` 标记块，其余字节逐字保留。
- **内容 allowlist（`nginx.vhost.v1`，实现 `pkg/pluginapi/nginxconf.go`，手写解析、零第三方依赖）**：conf.d 片段会被 **root master** 解析，ADR-0052 §2 实测 `log_format`+`access_log` 能让 root 创建 `/etc/cron.d/*`、写 `/etc/ld.so.preload`；`root /;` 可经 HTTP 读任意 worker 可读文件；而 `nginx -t` 对这些配置**全部 exit 0**（root 下"测试"本身就会打开目标文件）——**校验禁止依赖 `nginx -t`**，只能对文本纯解析。
  - **结构**：顶层只允许 `server{}`（`http`/`stream`/`events`/顶层指令一律拒绝）；`location` 只在 `server` 内；`if` 只在 `location` 内且条件只允许 `(!-e $request_filename)`（伪静态模板所需，体内只允许 `rewrite`）；`location` 不嵌套；嵌套深度 ≤4、指令数 ≤2048。
  - **指令 allowlist（23 条叶子 + 3 种块）**：`server` `location` `if`（块）+ `listen` `server_name` `root` `alias` `index` `auth_basic` `auth_basic_user_file` `try_files` `return` `rewrite` `proxy_pass` `proxy_set_header` `proxy_http_version` `fastcgi_pass` `fastcgi_index` `fastcgi_param` `ssl_certificate` `ssl_certificate_key` `ssl_protocols` `ssl_ciphers` `ssl_prefer_server_ciphers` `ssl_session_cache` `ssl_session_timeout`。**不在表内一律拒绝**（指令名大小写敏感，`ACCESS_LOG` 同样拒绝）。
  - **无条件拒绝（有显式理由，`pluginapi.DeniedNginxDirectives` 是唯一清单）**：`include`（读任意 root 可读文件，解析错误会回显目标文件首 token）、`load_module`（root 进程加载任意 `.so`）、`log_format` + `access_log`（root 任意文件创建/追加 → `/etc/cron.d`、`/etc/ld.so.preload`、口令文件）、`error_log`（同上）、`perl*` / `lua_*` / `js_*`（root 进程内执行代码）、`dav_*`（worker 身份任意写盘）、`*_temp_path`（给 root 指定任意可写目录）、`map` / `upstream` / `geo`（组合成注入链、绕过上游形状校验）、`limit_*_zone` / `proxy_cache_path`（全局共享内存 / 任意缓存目录）、`ssi` / `sub_filter` / `auth_request`。
  - **参数形状**：`root`/`alias` 必须是规范化绝对路径且落在站点根前缀内（缺省 `/var/www/`，拒绝 `/` 与 `..`）；`ssl_certificate*` 必须落在**运行时注入**的证书目录白名单内（白名单为空即拒绝，不猜安装路径）；`auth_basic_user_file` 必须在受控目录内；`fastcgi_pass` 只允许 `unix:` + 标准 FPM socket 目录（不开 TCP）；`proxy_pass` 只允许 `http(s)://host[:port][/path]`（无 userinfo、无变量），**禁止本机 kore 管理端口**（缺省 8787，可配）；`listen` 只允许裸端口 + `ssl`/`http2`，**禁止 `default_server`**（抢占默认站点 = 劫持所有未匹配域名）；`server_name` 不接受正则；`return` 只允许 3xx + 跳转目标；`rewrite` 的 replacement 必须以 `/`、`$` 或 `http(s)://` 开头，flag ∈ {`last`,`break`,`redirect`,`permanent`}。

**SDK 自检**：插件读自己的 `info.json`，逐条 `pluginapi.ValidateRootAction`，再把渲染出的每个 vhost 交给 `pluginapi.ValidateFileWriteRequest(pluginID, action, fileName, content, opts)`——正例必须覆盖 PHP 块、伪静态块、SSL 块，反例必须覆盖上面的无条件拒绝集。校验器是**安全关键代码**：改动必须过 fuzz（`FuzzValidateNginxVHostFragment`）与红队绕过集；新增 allowlist 指令须走 ADR-0052 §7#2 复审。**残余风险必须披露**：allowlist 内仍有副作用——`proxy_pass` 可反代到本机服务（产品功能，含 8787 已由形状拦直连、挡不住二次代理），`root` 指向的站点根内可能有敏感文件。

- **内容 allowlist（`nginx.waf.v1`，[ADR-0062](DECISIONS/0062-nginx-waf-conf-d-category.md)，实现 `pkg/pluginapi/nginxwaf.go`，手写解析、零第三方依赖）**：`nginx.waf.conf.d` 与 site 共用目录 `/etc/nginx/conf.d/`，但策略**独立**——L7 CC 限速需要 http 上下文的 `limit_req_zone` / `limit_req`，而 `nginx.vhost.v1` 无条件拒绝 `limit_*_zone`（ADR-0052 §7#2 又禁止直接放开 site 的 allowlist），因此新开类目而不是放宽 site。
  - **结构**：不允许任何块（`server` / `location` / `if` / `upstream` / `map` / `geo`）；顶层只允许叶子指令；指令总数 ≤8；至少 1 条 `limit_req`。
  - **allowlist（6 条，默认全拒）**：`limit_req_zone`（恰好 3 参数 `$binary_remote_addr zone=<名>:<大小> rate=<1..1000>r/s|r/m`）、`limit_conn_zone`（恰好 2 参数）、`limit_req`（`zone=<名>` + 可选 `burst=<1..1000>` + 可选 `nodelay`，顺序固定、各至多一次）、`limit_conn`（`<名> <1..10000>`；nginx 语法不是 `zone=`）、`limit_req_status` / `limit_conn_status`（只 429 / 503）。zone 名必须匹配 `^kore_waf_[a-z0-9_]{1,32}$`、大小合法且 ≤16m；`limit_req` / `limit_conn` 引用的 zone 必须在**同一片段内已定义**（自包含；判存在性，不判行号先后）。
  - **显式 deny（`pluginapi.DeniedNginxDirectives` 全集 + `deniedNginxPatterns` 前缀族，`limit_*_zone` 因属本策略 allowlist 而例外）**：`map` / `geo` / `upstream` / `include` / `load_module` / `access_log` / `error_log` / `proxy_cache_path` / `ssi` / `sub_filter` / `auth_request` / Lua / njs / WebDAV / `*_temp_path` 等带理由拒绝；`proxy_*` / `ssl_*` / `root` / `alias` 及其余不在 allowlist 的指令默认拒绝。
  - **词法拒绝**：引号 / 反斜杠续行 / 行内 `#` / 行内 `;`（分号只允许行尾且恰好一个）/ `{` `}` / `%` / `$` 出现在 zone key 位置以外 / 指令行非 ASCII；整行 `#` 注释按 nginx 语义不参与解析（允许 UTF-8，ADR-0062 §8.4 正例含中文 marker 注释）；单 token ≤128 字符、单行 ≤512 字符；CR（CRLF）**显式拒绝**而非静默归一。
  - **残余风险**：allowlist 解析与 nginx 实际解析若存在差一即可能绕过（本策略用「分号只允许行尾 + 拒绝引号/续行/块/注入」压缩差异面，但不宣称 zero risk）；`nginx -t` 只是语法门、不是安全门；片段生效依赖宿主把 `conf.d/*.conf` include 在 `http {}` 内（第三道门 `nginx -T` 复核生效性）。

- **内容 allowlist（`nginx.waf.v2`，[ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md)，实现 `pkg/pluginapi/nginxwafv2.go`）**：WAF P1 的**声明面**，落在 http 上下文（conf.d 的 `*.conf` 被 include 在 `http{}` 内），因此 `map` 合法、`if` / `valid_referers` 非法（ADR-0068 §9 T2/T3 实测 `[emerg] ... is not allowed here`）。只允许受限 `map`，把攻击者可控输入折叠成 `0/1` 布尔变量——攻击者字符串永远不进入指令参数，也不存在「命中即放行」分支。
  - **结构**：1–4 个 `map` 块、无其它指令；首行必须是 marker `# kore-waf-p1-maps v1 ...`；`map` 头恰为 `map $<源变量> $<目标变量> {`（单空格、`{` 在行尾），`}` 独占一行且列 0；map 块内不许空行、行内 `#`、引号、续行、`%`、`{}`。
  - **源变量白名单**：`$http_user_agent` / `$http_referer` / `$request_uri`（逐字；`$host` / `$remote_addr` 等不在内）。
  - **目标变量**：`^kore_waf_[a-z0-9_]{1,32}$`，同文件内唯一——nginx 接受重复 `map` 且**后者覆盖前者**（ADR-0068 §9 T12），唯一性只能在内容层判。
  - **值**：只允许字面量 `0` / `1`；`default 0;` 恰好一次且必须是第一条；其余条目只允许 `~*<pattern> 1;`。
  - **上限**：条目总数 ≤128、每个 map ≥1 条 pattern、pattern ≤128 字节、无 `^` 的 pattern ≤8 条（无锚定是唯一扫全输入的形态）。
  - **K-RE 语法**（线性时间子集）：ASCII 可打印、无空白；可选前导 `^`；只允许字面量 + 至多一个 `.*`；元字符必须按白名单转义（`\. \^ \$ \| \? \* \+ \( \) \[ \] \{ \} \\`）；禁反向引用 / 前后瞻 / 分组 / 字符类 / 交替 / 嵌套量词 / 裸 `.`；每段连续字面量 ≥4 字符（`^.*x` 这类假锚定因此被拒）。**灾难性回溯在本语法下不可构造**（ADR-0068 §4.5）。
  - **显式拒绝**：`hostnames` / `volatile` / `include` 等 map 子指令；`geo` / `if` / `server` / `limit_req*` 及共享 `DeniedNginxDirectives` 全集。

- **内容 allowlist（`nginx.waf.server.v1`，[ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md)，实现 `pkg/pluginapi/nginxwafserver.go`）**：WAF P1 的**执行面**。后缀 `.inc` 是承重设计：conf.d 的 http include 只匹配 `*.conf`，`.inc` **不会**被 http 上下文自动加载（那里 `if` 非法、会让 `nginx -t` 直接失败），只能由 site 在每个 `server {}` 内用固定 include 引入（ADR-0068 §3.2 / §9 T15）。
  - **指令集**：只允许 `valid_referers`（0..1 条）与 `if`（1..8 个），顶层指令 ≤9；首行 marker `# kore-waf-p1-server v1 ...`。
  - **`if` 形态**：canonical 三行——`if ($<变量>) {` / 4 空格 `return <403|444>;` / 列 0 `}`；条件只允许**裸变量** `$kore_waf_*` 或 `$invalid_referer`（禁 `=` `!=` `~` `~*` `!~`、字面量、括号运算、`-f`/`-e` 文件测试）；体内恰好一条 `return`，状态只 `403` / `444`、**不得带 URL / 文本参数**；禁 `rewrite` / `set` / `break` / `add_header` / `try_files` / `proxy_pass` / 嵌套块；同一变量至多一个 `if`。
  - **`valid_referers`**：关键字顺序固定 `none → blocked → server_names`（各至多一次），域名为主机名形（全小写 ASCII、至少两级）或 `*.` 前缀，≤32 个、去重；禁 `~` 正则、IP、端口、scheme、路径、引号、变量。`$invalid_referer` 与 `valid_referers` 必须**成对**（各恰好一条 / 一个 consumer）。
  - **语义披露**：server 级 `if` 在 location 选择之前执行，`return` 会短路所有 location——规则对该 server 的**全部请求**生效、无法按路径豁免（ACME 路径在 P1 不可豁免，ADR-0068 §4.6）。

- **内容 allowlist（`nginx.vhost.v2`，[ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md)，实现 `pkg/pluginapi/nginxconf_v2.go`）**：= `nginx.vhost.v1` 的全部规则 + **唯一固定 include**，用于让 site 在每个 `server {}` 内引入 WAF 执行面。实现形状是「提取固定 include 后**委托 `nginx.vhost.v1`**」，v1 仍是其余全部规则的唯一真源（不是把 `include` 加进 v1 的 allowlist；ADR-0068 §3.2 A3 否决）。
  - **唯一固定行**：`include /etc/nginx/conf.d/kore-waf-*.inc;`（三个 token 逐字，无变量 / 引号 / 其它路径；常量 `pluginapi.NginxWAFP1IncludeDirective` / `NginxWAFP1IncludePath` 是渲染与校验共用的单一来源）。
  - **归属**：必须是 `server` 块的直接子级（顶层 / `location` / `if` 内仍按 v1「无条件拒绝 include」）；**每个 server 块恰好一次**（含 `force_https` 的 80→443 跳转 server——§3.9 覆盖度门「site vhost 段内 include 行数 == `server {` 块数」只有在「每 server 一次」时成立）。
  - **位置**：`listen` / `server_name` / TLS 指令之后，`root` 之前，且早于该 server 内任何 `return` / `rewrite`（位置错了会出现「跳转 server 不执行 WAF」）。
  - 提取时把该行替换为**空行**（不是删除），因此委托后报错的行号与原始文件一致。**覆盖盲区**：只覆盖 site 渲染的 `server`（手写 vhost、非 site 管理的 server 不在内，ADR-0068 §4.6）。

- **内容 allowlist（`sshd.dropin.v1`，ADR-0060，实现 `pkg/pluginapi/sshdconf.go`，手写解析、零第三方依赖）**：`sshd_config.d` 片段由 **root sshd** 解析，`Include` / `AuthorizedKeysCommand` / `HostKey` 可形成 root 任意文件读取与命令执行面；`sshd -t` 只校验语法且不校验安全性（root 下 `-t` 会真实打开 HostKey 等文件），**禁止把 `sshd -t` 当内容安全门**，只能对文本纯解析。
  - **结构**：逐行 `Directive value...`；整行 `#` 注释可，行内 `#`、行尾 `\` 续行、`%` / `${}` 变量、引号、`;`、`{}` 一律拒（防「校验器看到的」与「sshd 解析的」不一致）。
  - **allowlist（10 条，默认全拒）**：`PasswordAuthentication` / `PubkeyAuthentication` / `KbdInteractiveAuthentication` = `yes`/`no`；`PermitRootLogin` = `yes`/`prohibit-password`/`forced-commands-only`/`no`；`PermitEmptyPasswords` 只 `no`；`MaxAuthTries` 1..100；`ClientAliveInterval` 0..3600；`ClientAliveCountMax` 0..10；`LoginGraceTime` 1..600；`MaxStartups` `start:rate:full` 三段各 1..1000；参数只接受 ASCII 十进制整数（拒 `+`/`-`）。
  - **显式 deny（`pluginapi.DeniedSSHDDirectives` 是唯一清单，18 条 + 3 族带理由）**：`Include`（拉外部配置绕过 allowlist）、`Match`（条件块吞掉后续配置）、`AuthorizedKeys*` / `AuthorizedPrincipals*`（重定向认证锚点 / root 命令执行）、`HostKey*`（加载任意密钥）、`Port` / `ListenAddress`（改变监听面可致锁死）、`Subsystem` / `ForceCommand`（改变会话语义）、`AllowTcpForwarding` / `AllowStreamLocalForwarding` / `PermitTunnel` / `PermitListen` / `PermitOpen`（打开转发面）；不在 allowlist 的其它指令一律拒。
  - **上限**：参数个数每规则精确锁定（≤4）、单 token ≤1024 字符、单片段指令数 ≤128（可用 `FileWriteOptions.SSHD.MaxDirectives` 收紧）。
  - **应用 ≠ reload**：一键应用只写 drop-in，不 reload/restart sshd（ADR-0060 §3.3）；生效值由写后 `sshd -T` 复核；`PasswordAuthentication no` 等业务后果由「保留密钥会话 + 一键回滚 + 隔离 VM 先验」承担，不由 allowlist 消除。

**执行口径（K3 已接线，2026-11-24）**：**`file_write` 动作不走 `os/exec`**，在 `privilege.Execute` 内按声明分派到受控写：

1. **schema**：`args` 必须恰为 1 个元素（单层文件名 `kore-<plugin>-<slug>.conf`）；`content` 只属于 file_write，exec 动作携带一律 `E_INVALID`（不静默丢弃）；声明仍走 `pluginapi.ValidateRootAction`（与 `argv` 互斥、必须 `writes_host`、`target` 必须等于类别目录）；
2. **内容策略**：`pluginapi.ValidateFileWriteRequest`（K2 校验器）复核文件名形状/后缀/归属与正文；HTTP body 上限 `maxRootActionBody` 已提到 **2 MiB**（256 KiB 正文最坏 JSON 转义 ×6 + 余量），**解码后**仍按 256 KiB 硬顶判；
3. **confirm → root → 账本**：**`file_write` 只在显式 `irreversible: true` 时要 confirm**（可回滚性由写前备份 + 运行时 `purge_op` 保证——干净声明不需要令牌，否则插件 bearer 永远拿不到只有管理员能签的令牌）；exec 动作仍按「`irreversible` 或 `writes_host` 且无 `purge_op`」判；非 root 返回 `E_NEED_ROOT`；`changes.jsonl` 账本未装配即拒绝（不留「改了宿主却查无此事」）；
4. **写**：审计 begin（写盘前、fail-closed，只记 `path/sha256/size/mode/copy_path`，**不记正文**）→ 写前备份到 `<state>/backups/<plugin>/<ts>/` → 同目录临时文件 + `rename` 原子替换 → **属主复核 `root:root 0644`**（`internal/platform.VerifyOwner`；失败**回滚**：有备份则恢复，新文件则删除，并以 `E_OWNER_MISMATCH` 拒绝）→ 审计 end；同一路径的并发写在进程内**按路径锁**串行（锁覆盖「检查 → 写」整段，防 TOCTOU 与备份链错乱）；
5. **回滚账本**：`changes.jsonl` 的 `purge_op` 是**运行时**得到的结构化操作——有备份 → `file.restore`（备份路径, 目标路径），新文件 → `file.remove`（目标路径）；永不存 shell 字符串。

**证书/口令目录白名单（运行时注入）**：`FileWriteOptions.Nginx.CertPrefixes` / `AuthFilePrefixes` 缺省为空 → `ssl_certificate*` / `auth_basic_user_file` 一律拒绝（错误信息明说「白名单为空」，不猜安装路径）。三张白名单**按文件种类分配**，不要把同一份目录列表同时喂给 cert 与 auth（最小权限）：

| 白名单 | 吃什么目录 | 理由 |
| --- | --- | --- |
| `CertPrefixes`（`ssl_certificate*`） | **只**吃 `KORE_FILE_WRITE_ALLOW_DIRS` 注入的目录（`<install>/data/ssl/`） | 证书/私钥只有安装目录一个合法来源（ADR-0023 §3 C）；`/etc/nginx/conf.d/` 是 vhost drop-in 目录，不是证书目录——并进来只让 `ssl_certificate*` 可指向任意片段（nginx 解析失败、无外泄通道，但仍是放宽） |
| `AuthFilePrefixes`（`auth_basic_user_file`） | **类别目录 + 注入目录** | 站点插件的 htpasswd **与 vhost 同目录**写（`<confDir>/kore-site-auth.<domain>.htpasswd`，`kore-plugin-site/password.go` `authFilePath`）；不给类别目录 = 站点 basic auth 过不了内核校验。注入目录保留「口令文件放 `<install>/data/…`」的部署 |
| vhost 写盘 `internal/core/filewrite.AllowedPrefixes` | 类别目录（从 `FileWritePrefixClasses` 派生）+ ADR-0028 一期目录 | 只有 vhost 片段写在这里；与 cert/auth 是两个维度，不互相借道 |

- **协议类别目录**（唯一真源，如 `/etc/nginx/conf.d/`）由内核从 `pluginapi.FileWritePrefixClasses` 派生，不在 `cmd`/`internal` 抄路径字面量；
- **安装路径目录**（如 `<install>/data/ssl/`）只能**运行时注入**：环境变量 `KORE_FILE_WRITE_ALLOW_DIRS`（路径列表，`os.PathListSeparator` 分隔；未设置 = 空 = 拒绝）。内核不猜安装布局；
- 分配结果经 `pluginapi.FileWriteOptionsWithDirs(certDirs, authDirs)` 注入——`nginx`/`ssl` 是薄壳门禁业务域词（G-01），赋值只允许发生在 `pkg/pluginapi`；helper 做词法规范化（绝对路径、无 `..`/变量/控制字符、补尾斜杠、去重、非法逐条丢弃），**纯词法不 stat/不解析软链**。
- **运维口径：不要加引号**（`KORE_FILE_WRITE_ALLOW_DIRS` 用 systemd `Environment=` 固定，unit 内 root 所有、非 root 不可改；本地模式由同权用户控制）：
  - 正确：`Environment=KORE_FILE_WRITE_ALLOW_DIRS=/opt/kore/data/ssl/:/opt/kore/data/auth/`
  - 错误：`Environment="KORE_FILE_WRITE_ALLOW_DIRS=\"/opt/kore/data/ssl/\""`——多出来的引号让条目**不以 `/` 开头**，helper 视为非法并**逐条丢弃**，结果是 `ssl_certificate*` / `auth_basic_user_file` 继续被拒。这是 **fail-closed（不静默放行），但也不会报「引号多了」**，只表现为证书指令被拒，容易误判成"目录没建"。
  - 同理不要用 `~` / `$HOME`（不展开，同样被丢弃）；不带尾斜杠可以（helper 会补），但**不要拼相对路径**。
  - 落地后自检：`systemctl show kore -p Environment`（或 `printf '%s\n' "$KORE_FILE_WRITE_ALLOW_DIRS"`）确认每项都以 `/` 开头、值里没有引号。
- 单测：`cmd/kored` 覆盖「空注入 → `<install>/data/ssl/` 证书拒绝 / 注入后放行 + `/opt/kore/data/ssl-evil/` 边界不被放行 / ssl_certificate 指向 conf.d 必须拒绝（收窄核心回归）/ auth 三类分配 / 反例自证：把 `certDirs` 改回 `dirs`（classDirs+envDirs）核心回归用例立即 FAIL / 非法条目丢弃」；`pkg/pluginapi` 覆盖 helper 语义与反例自证。

**真机 root e2e（未执行；本机非 root，`/etc/nginx/conf.d` 为开发假象）**：

1. `make build` 后以系统服务形态运行（`User=root`），或在隔离实例里用 `KORE_HOME=/tmp/kore-e2e sudo -E ./bin/kored --config <隔离配置>`；
2. 管理会话登录后 `POST /api/v1/plugins/site/root-action`，body `{"action_id":"<file_write 动作>","args":["kore-site-test.conf"],"content":"server { listen 8099; server_name e2e.test; root /var/www/e2e; }"}`（干净的 `file_write` 声明不需要 confirm 令牌；只有显式 `irreversible: true` 才签）；
3. `stat -c '%U:%G %a' /etc/nginx/conf.d/kore-site-test.conf` → `root:root 644`；`nginx -t`（宿主装 nginx 时）→ `syntax is ok`；
4. 二次写同文件 → `<state>/backups/site/<ts>/kore-site-test.conf` 存在，`changes.jsonl` 末条 `purge_op.kind=file.restore`；按该 `purge_op` 回滚 → 恢复旧内容；删除目标后备份仍在；
5. 反例：非 root 启动 → `E_NEED_ROOT`；文件名 `evil.conf` / 别的插件前缀 → `E_INVALID`；正文 >256 KiB → `E_INVALID`；含 `access_log` → `E_INVALID`。其余 exec 动作仍走：内核 `POST /api/v1/plugins/<id>/root-action` → **`os/exec` 直接执行固定 argv**（不经 shell、不经 `systemd-run`、不依赖 polkit / systemd）：新进程组（`Setpgid`）+ 超时 / 取消时 `kill(-pgid, SIGKILL)` 回收整棵进程树；`exit_code` 是**被调命令的真实退出码**（`exec.ExitError.ExitCode()`）；stdout/stderr 各截断 1 MiB；`LC_ALL=C`。请求只能给 `action_id` 与追加参数（附在固定 argv 之后，不能替换 `argv[0]`，并逐位通过 §3.1.3.1 的执行层形状校验）。响应里的 `unit`（`kore-root-<plugin>-<action>-<rand>`）只是审计关联标识。

#### 3.1.3.3 受控删除（`file_delete`，ADR-0053）

删除是**第三种**动作形状（exec / file_write 之外的 file_delete），与 `file_write` 对称：只声明类别，不声明目录、不声明文件名，请求只给 `args[0]`。

**SDK 版本要求**：`FileDelete` / `ValidateFileDelete` / `ValidateFileDeleteTarget` / `FileDeletePath` / `ValidateFileDeleteRequest` 自 `pkg/pluginapi/v0.3.0` 起导出（annotated tag `pkg/pluginapi/v0.3.0`）。插件钉的 SDK < v0.3.0 时 `info.json` 里的 `file_delete` 字段在编译期不存在——升级 SDK，不要在插件侧手写一份宽松 schema（那会让声明与内核校验各说各话）。

| 请求字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `args[0]` | string | `file_delete` 动作必填 | **单层文件名**，与 `file_write` 同一套规则（`kore-<plugin>-<slug>.conf`、≤128 字符、只允许 `[A-Za-z0-9._-]`、不得含 `..`/路径分隔符/后缀伪装）——**谁能写这个文件就必须谁能删它**，否则 A 插件能删 B 插件的片段 |
| `content` | — | 禁止 | `file_delete` 带正文一律 `E_INVALID`（不许「同名删除 + 顺便写点什么」两种语义混在一条请求里） |

**执行口径（已接线，2026-11-24）**：`file_delete` 走 `privilege.executeFileDelete`，**不走 `os/exec`**（绝不退化成 `rm`）：

1. **schema**：`args` 必须恰为 1 个元素；声明走 `pluginapi.ValidateRootAction`（无 `argv`、`writes_host=true`、`target` 等于类别目录、无静态 `purge_op`、不与 `file_write` 并存）；
2. **confirm → root → 账本**：**只在显式 `irreversible: true` 时要 confirm**——删除在实现上**强制先备份**，可回滚性由备份 + 运行时 `purge_op` 保证；非 root → `E_NEED_ROOT`；账本未装配 → 拒绝（不留「删了却查无此事」）；
3. **删**：**删前**属主复核（`internal/platform.VerifyOwner`，防同名文件被替换）→ 备份到 `<state>/backups/<plugin>/<ts>/`（**失败即中止删除**，不存在无备份删除）→ 审计 begin（fail-closed，记 `path/sha256/size/mode/copy_path`，不记正文）→ `unlink` → `fsync(dir)`（unlink 是目录项变更，不 sync 崩溃后文件会复活）→ 审计 end；
4. **回滚账本**：`purge_op` **恒为** `file.restore(备份路径, 原路径)`——`file.restore` 的执行体是「读备份内容 + 按备份携带的原 mode 原子写回目标」（2026-11-28 修，原裸 `rename` 会丢 0644 mode，见 ADR-0028 §2.1），即完整的逐属性删除恢复机制，**不需要新增 purge kind**；
5. **目标不存在 → `E_NOTFOUND`，不静默成功**：静默成功会让「我删了」与「本来就没有」不可区分，账本会记一条没发生过的删除（审计说谎）。**幂等由插件层负责**（site 的 `deleteLocked` 按自身清单幂等返回 `deleted=false`）。

**为什么不复用 `purge_op` 当删除请求**：`PurgeOp` 没有类别约束（只有 `kind` + `args`，路径只挡 `/` 与 `..`），一旦可当请求用，插件就从「只能删类别目录下自己的片段」变成「能删任意绝对路径」——那是权限放大。`purge_op` 的语义是「如何**撤销**这个动作」，且由内核运行时生成、不可由插件请求。

**为什么不用「写空片段」代替删除**：协议层拒空正文，且 nginx 的 `include .../*.conf` 仍会加载该文件——「站点的 server 块没了但文件还在」，用户看到的是「站删了又没删」。删除的定义是文件不存在。

**停用/启用的推荐表达（插件侧）**：`os.Rename` 不是写也不是删。推荐「停用 = 内容备份到插件自有目录 + `file_delete`；启用 = `file_write` 写回」——用已有两个原语表达，**不新增 rename 原语**，同时消灭留在 conf.d 里的 `.conf.disabled` 孤儿文件。

**G-01 边界**：内核只校验 schema（id/argv/timeout/file_write/file_delete）与**参数形状**（族/前缀/地址/端口、文件名/内容策略这些语法级约束），不判断「这是防火墙动作 / 这是建站动作」——业务语义留在插件自己的 `id` 与 `description`；nginx 片段的指令 allowlist 实现放在 `pkg/pluginapi`（协议策略层），不进 `internal/core`（业务词表会触发薄壳门禁）。

**降级（硬要求）**：非 root 启动的 kored → `E_NEED_ROOT` + 可操作 `hint`；**无 systemd 不再是降级条件**（ADR-0049 后照常执行）；平台无进程组语义（当前仅 Tier B 未实现 Job Object）→ `502 E_UPSTREAM` 显式拒绝，禁止静默退化为「只杀直接子进程」。禁止静默失败、空错误或把权限错误映射成 `E_INVALID`。

#### 3.1.3.4 单文件受控块写（`block_write`，ADR-0028 §12）

`file_write` 面向「白名单目录下的 drop-in 文件」（整文件替换）；`/etc/hosts`、`/etc/fstab` 是**宿主主配置文件**，ADR-0028 §7#1 禁止整文件覆盖，因此新增第三种文件语义：只替换本插件标记块，其余字节逐字保留。

| 字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `path_class` | string | 是 | `hosts` / `fstab`；目标文件由内核 `pluginapi.FileBlockClasses` 唯一定义（`/etc/hosts`、`/etc/fstab`），插件不能给路径 |
| `mode` | string | 是 | 只接受 `"0644"`（字符串，避免 JSON 整数权限位歧义） |
| `content_policy` | string | 是 | 必须与类别一致：`hosts.lines.v1` / `fstab.lines.v1`（不接受静默取类别值） |
| `max_bytes` | int | 否 | 0 = 类别默认（8 KiB）；只能收紧，不能放大 |

| 请求字段 | 类型 | 必填 | 约束 |
| --- | --- | --- | --- |
| `content` | string | 是 | **块体**（不含标记行）；UTF-8、无 NUL/控制字符；受 `content_policy` 逐行校验 |
| `args` | — | 禁止 | 目标文件由 `path_class` 决定，块写带 `args` 一律 `E_INVALID` |

**执行口径（已接线）**：`privilege.executeFileBlockWrite` → `filewrite.WriteBlock`，**不走 `os/exec`**：

1. **合并**：读取目标文件，定位 `# kore:begin <plugin>` / `# kore:end <plugin>`。0 对 → 末尾追加；恰好 1 对 → 只替换标记之间的行；多对 / 未闭合 / 标记变形 → `E_CONFLICT`，不猜不自动修复；块体内出现标记前缀 → 拒绝（防伪造嵌套块）。标记之外的字节逐字保留。
2. **落盘**：路径级进程内互斥锁（同一文件并发块写串行）→ 符号链接/非常规文件拒绝 → **整文件**写前备份到 `<state>/backups/<plugin>/<ts>/`（失败即中止）→ 审计 fail-closed（只记哈希/大小/模式/备份路径）→ 同目录临时文件 + fsync + rename + 目录 fsync 原子替换 → 属主/权限复核，失败回滚。
3. **回滚账本**：`purge_op` 由运行时生成——旧文件存在 → `file.restore(备份, 目标)`；新文件 → `file.remove(目标)`。**不新增 PurgeOp kind**，与 `file_write` 共用同一条恢复链路。
4. **confirm**：与 `file_write` 同口径——只有显式 `irreversible: true` 才需一次性令牌；可回滚性由写前备份 + 运行时 `purge_op` 保证。
5. **内容策略**：`hosts.lines.v1` 只接受 `IP hostname...` 行（`net.ParseIP` 复核、主机名字符集 `[A-Za-z0-9.-]`、≤32 行、拒绝空行与行内 `#`）；`fstab.lines.v1` 只接受 6 字段记录（受控 device/mountpoint/fstype/options、`dump=0`、`pass∈{0,1,2}`、swap 的挂载点可为 `none`）。

### 3.1.4 不可回滚动作的 confirm 令牌

`irreversible: true` 的动作执行前必须携带一次性 `confirm` 令牌：

1. 管理会话调用 `GET /api/v1/plugins/<id>/root-action/<action_id>/confirm-token` 签发（5 分钟有效、绑定 `plugin_id + action_id`、单次有效、进程重启即失效）；
2. `POST .../root-action` 的 body 带 `{"action_id":"...","confirm":"<token>"}`；
3. 缺失 / 过期 / 绑定不匹配 / 已使用一律 `E_UNAUTHORIZED`，并写一条 `root.action` 的 `deny` 审计。

### 3.2 resident 示例（site）

```json
{
  "id": "site", "name": "站点管理", "version": "0.1.0",
  "protocol": "kore.plugin.v1", "requires_kore": ">=0.1.0 <0.2.0", "lifecycle": "resident",
  "entry": "bin/site",
  "capabilities": ["site:read", "site:write", "net:read"],
  "resources": { "memory_mb": 10, "cpu_quota": "50%", "pids_max": 128 },
  "triggers": ["invoke:site.list"],
  "depends_on": [], "conflicts": [], "scenario_tags": ["web"], "size_bytes": 31457280, "store_visibility": "public",
  "description": "静态站点与反向代理配置管理",
  "web": { "entry": "web/index.js" }
}
```

### 3.3 oneshot 示例（backup）

```json
{
  "id": "backup", "name": "备份执行器", "version": "0.1.0",
  "protocol": "kore.plugin.v1", "requires_kore": ">=0.1.0 <0.2.0", "lifecycle": "oneshot",
  "entry": "bin/backup",
  "capabilities": ["system:read", "backup:run"],
  "resources": { "memory_mb": 8, "cpu_quota": "100%", "pids_max": 256 },
  "triggers": ["invoke:backup.run", "schedule:daily@03:00"],
  "depends_on": [], "conflicts": [], "scenario_tags": ["data", "ops"], "size_bytes": 20971520,
  "description": "按计划执行一次性备份任务，执行完退出"
}
```

## 4. 帧格式

### 4.1 布局

```text
+-----------------------------+--------------------------------+
| length (4B BE unsigned u32) | JSON payload (length 字节)     |
+-----------------------------+--------------------------------+
```

一帧 = 4 字节大端无符号长度 + 该长度的 UTF-8 JSON 载荷，**没有任何额外帧头字节**；`length = len(payload)`，不含长度字段自身 4 字节。所有帧的载荷都是一个完整 JSON 对象（无 BOM、无尾随字节），帧类型写在 JSON 的 `type` 字段里，而不是帧头。

### 4.2 类型枚举

| type 值（JSON 字符串） | 方向 | 含义 |
| --- | --- | --- |
| `request` | 双向 | 方法调用请求，见 §7.2 envelope |
| `response` | 双向 | 方法调用响应：`{type,id,req_id,result}` 或 `{type,id,req_id,error}`（回显请求 `req_id`） |
| `event` | 插件→内核 | 单向事件，见 §8 envelope |
| `ping` / `pong` | 双向 | 传输层探活与应答：`{"type":"ping","ts":<unix 纳秒>}`，pong 原样回填 ts |

`ping`/`pong` 同样必须是 JSON 对象，不存在「空载荷」形式；`ping/pong` 是传输层探活，`kore.ping` 是应用层方法（内核 bus 发起、插件返回自身状态），两者不可互相替代。

### 4.3 上限与超限处理

- 上限：`length ≤ 8,388,608` 字节（8 MiB，指整个 JSON 载荷），不存在「扣掉帧头」的口径；`encoding=json` 会话下帧载荷最小 **2 字节**（`{}` 才合法），`0`/`1` 字节直接拒绝，M3 protobuf 会话按连接编码放宽；接收侧读满 4 字节后先判断，超限**不读 payload** 并立即 `close(conn)`、WARN `frame_oversize`，该次调用回 `E_INVALID`（400）；单帧须 15s 内读完，否则按失联处理（§11）。发送侧编码前检查，超限不写字节直接返回 `E_INVALID`。

## 5. kore.hello 握手

插件进程启动后 2s 内必须 `connect` 到 `/run/kore/plugins/<id>.sock` 并发送第一帧，首帧必须是 `kore.hello` 请求；否则内核关闭连接、杀进程、状态置 `failed`。

请求：

```json
{"type":"request","id":"01JC8Q2F9K3M4N5P6Q7R8S9T0V","method":"kore.hello","params":{
  "plugin_id":"site","version":"0.1.0","protocol":"kore.plugin.v1","requires_kore":">=0.1.0 <0.2.0",
  "pid":12345,"capabilities":["site:read","site:write"],
  "started_at":"2026-11-21T20:40:15.123+08:00"}}
```

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| plugin_id | string | 是 | 必须与内核登记 id 一致，否则 `E_UNAUTHORIZED` |
| version | string | 是 | 插件版本，与 info.json 一致 |
| protocol | string | 是 | 固定 `kore.plugin.v1` |
| requires_kore | string | 是 | 与 info.json 一致；对照内核版本校验区间 |
| pid | int | 是 | 插件进程 pid，内核用 `SO_PEERCRED` 交叉校验 |
| capabilities | string[] | 是 | 必须 ⊆ info.json 声明，超集拒绝 |
| started_at | string | 是 | RFC 3339 带毫秒与时区 |

响应（内核→插件）：

```json
{"type":"response","id":"01JC8Q2F9K3M4N5P6Q7R8S9T0V","result":{
  "ok":true,"kernel_version":"0.1.0","protocol":"kore.plugin.v1",
  "protocol_minor":0,"encoding":"json","session_id":"s-01JC8Q2G...","heartbeat_interval_s":10,
  "methods":[{"name":"site.list","idempotent":true,"timeout_ms":15000}]}}
```

- `methods` 为可选能力表：只有在此声明 `idempotent: true` 的业务方法才允许内核自动重试（§10）；`encoding` 声明本连接编码（MVP 恒为 `json`，M3 可为 `protobuf`）。协商顺序固定：`requires_kore` 可解析 → kore 版本落在区间内 → `protocol` 主版本匹配 → 平台身份校验（peercred 或 HMAC，§17）→ `capabilities` ⊆ `info.json` 声明 → 登记路由；任一步失败回 `E_UNSUPPORTED` / `E_UNAUTHORIZED` 并 SIGKILL 不进入 ready（防 kore 降级）。握手超时 2s，超时或出错杀进程置 `failed`，`session_id` 每次启动唯一、重启后旧 session 作废。

## 6. 生命周期状态机

状态集合与 ARCHITECTURE.md §7 同名：`installed`、`enabled`、`starting`、`ready`、`degraded`、`stopping`、`stopped`、`failed`；升级不新增状态——新进程走 enabled→starting→ready、旧进程走 ready→stopping（§12），registry 的 `upgrade_in_progress` 标记不参与状态机。

| 从 | 到 | 触发者 | 动作 | 超时 | 失败去向 |
| --- | --- | --- | --- | --- | --- |
| installed | enabled | 运维 `POST /plugins/{id}/enable` | 校验 info.json、capabilities 声明合法（§3.1.2），写 `plugin_state.desired=enabled` | — | 保持 installed |
| enabled | starting | supervisor（enable / autostart / 退避重启） | 建 cgroup、以 `kore-<id>` 拉起 `bin/<id>`、主壳创建 socket | 进程创建 3s | failed |
| starting | ready | supervisor | 2s 内收到合法 `kore.hello`，登记 bus 路由 | hello ≤ 2s | failed（SIGKILL；计一次失败尝试，未达 3 次按 `1s → 2s → 4s` 排下一次） |
| ready | degraded | supervisor | ping 连续 3 次超时（10s 周期、单次 2s）→ 暂停新调用路由（503 + `E_UPSTREAM`），继续探测 | 30s | — |
| degraded | ready | supervisor | 任一次 ping 成功，恢复路由、计数清零 | 2s | 保持 degraded |
| ready | failed | supervisor | 进程自行退出（非 Stop）→ 记 `plugin.crash`（detail 含 `attempts` / `next_delay`），调度第 1 次重试（`1s`） | — | 退避重试；3 次耗尽保持 failed |
| degraded | starting | supervisor | 60s（6 次）无任何响应 → 退避重启 `1s → 2s → 4s`（最多 3 次） | 60s | 3 次耗尽 → failed（`plugin.retry_exhausted`） |
| ready/degraded | stopping | supervisor（disable / stop / upgrade / 关机） | 停止路由，发 `kore.shutdown`，等在途调用结束 | 优雅 5s | SIGKILL 后 stopped（记 `killed=true`） |
| stopping | stopped | supervisor | 进程退出（0 或 SIGKILL），清 socket、cgroup、run.json | 5s + 1s | failed |
| stopped | starting | supervisor（enable） | 清退避计数后重新拉起 | — | failed |
| failed | starting | 运维显式 `POST /plugins/{id}/enable` / `invoke` / 重装 | `resetRetry`：取消待执行重试、清除 `failed_reason` 与退避计数，立即尝试 | — | 保持 failed |

规则：崩溃后自动退避重试 `1s → 2s → 4s`、**最多 3 次**，成功（`markReady`）清零，耗尽记 `plugin.retry_exhausted` 保持 `failed`、不再自动拉起并在 `/system/info` 暴露 `last_error`（ADR-0071）；显式 `enable` / `invoke` 会重置计数并立即再试，避免崩溃循环无限重拉耗尽宿主；运维卸载从 `installed` 直达 `stopped`（删包与状态，无进程可停）。lazy 额外路径：`idle`（进程不存在）→（唤醒）`starting` → `ready` →（`idle_timeout_s` 到）`draining` → `stopped(idle)`，对外展示 lazy-idle 且不计入常驻进程数；唤醒源 = 业务方法调用 / 事件订阅命中 / 显式 `POST /api/v1/plugins/{id}/enable`。

冷启动约束：插件 init 阶段不得建立网络/数据库连接、不得扫描大目录；从 exec 到 `kore.hello` 完成 p95 ≤ 300ms，超时判启动失败（SIGKILL + `failed`），lazy 唤醒同样适用。

## 7. 方法表

### 7.1 必选方法

| 方法 | 方向 | 参数 | 返回 | 超时 | 幂等 |
| --- | --- | --- | --- | --- | --- |
| kore.hello | 插件→内核 | §5 请求字段 | §5 响应字段 | 2s | 否（重连必须重新握手） |
| kore.ping | 内核→插件 | `{}` | `{status:"ready",uptime_s,goroutines,rss_kb}` | 2s | 是 |
| kore.shutdown | 内核→插件 | `{reason,grace_ms}`（默认 `grace_ms=5000`） | `{ok:true}` | 5s 等待进程退出，超时 SIGKILL | 否；重复调用直接返回 `ok` |
| kore.reload | 内核→插件 | `{reason:"config",config_digest}` | `{ok:true,config_digest}` | 10s | 是（同入参可安全重放） |

`kore.reload` 只重读插件自身配置，不允许更换版本、不允许改 capabilities；失败时插件必须保持旧配置继续服务（不允许半加载状态）。协议面口径为「**4 个必选方法 + 1 条必选事件通道**」：方法 = hello/ping/shutdown/reload，事件通道 = `kore.event`（`type` 固定 `event`，是帧类型而非方法）。

### 7.2 业务调用 envelope

```json
{"type":"request","id":"01JC8Q3A7B8C9D0E1F2G3H4J5K","req_id":"r-01JC8Q3A","method":"site.list",
 "params":{"domain":"example.com"},"timeout_ms":15000}
```

- `id`：连接内请求标识，32 位小写 hex（16 字节随机），内核生成、插件原样回填，同一连接并发按 id 匹配且不得复用；**编解码层不解析 `id` 语义（只搬运），生成与校验归 `bus`**——M3 protobuf 复用同一入口时不做语义解析。`method`：`<plugin>.<verb>`，`<plugin>` 必须等于自身 id，跨插件名 `E_NOTFOUND`，`kore.*` 业务入口一律 400 `E_INVALID`。**方法段语法**：段首字符必须为小写字母，段内允许字母（含大写，即 camelCase）、数字、`_` 与 `-`——插件按自身命名声明 `site.bindSSL` / `site.setRewrite` 这类方法时，HTTP 入口与内核必须同口径放行，否则会出现“插件声明了却调不到”。
- `req_id`：**跨进程追踪标识**（HTTP 侧生成并透传，如 `r-01JC8Q3A`）：请求帧必带，响应帧必须原样回显；`id` 只用于连接内匹配，两者不得混用或互相替代。
- Response 固定字段：`type`、`id`、`req_id`（**必填回显，必须与请求一致**）、`result` 或 `error` 二选一；缺 `req_id` 视为协议违规，调用方按 `E_INVALID` 处理。
- `params`：JSON 对象，缺省为 `{}`；业务字段由插件定义，必须可向后兼容（加可选字段）。`timeout_ms`：缺省或 `<= 0` 一律视为**未设置**、取默认 15000；有效范围 1000–120000，越界按边界夹取（下限 1000、上限 120000），由调用方在截断处打 WARN（SDK 本身不写日志）。统一入口：HTTP `POST /api/v1/invoke/{plugin}/{method}`，body 即 `params`；内核组装 envelope 后转发，响应解包为 `{result}` 或 `{error}`。

### 7.2.1 方法名调用契约（HTTP 入口）

调用形态固定为 `POST /api/v1/invoke/<plugin-id>/<plugin-id>.<action>`：

- **方法段必须带域前缀**：`method` 一律写成 `<plugin-id>.<action>`，前缀与 URL 里的 `<plugin-id>` 一致；内核只校验与转发，**不补前缀、不改写、不做别名或大小写映射**。
- **裸方法名一律 `E_NOTFOUND`**：`POST /api/v1/invoke/db-postgres/instances` → 404 `{"code":"E_NOTFOUND","message":"未知方法: instances"}`；插件不要求、也不应保留裸动词兼容层。跨插件前缀（对 `db-postgres` 传 `db-mysql.instances`）同样 404；`kore.*` 走业务入口一律 400 `E_INVALID`（§7.2）。
- 调用方（主壳视图、脚本、插件桥）必须把完整方法名**写死**在常量或拼装函数里，不得由裸 action 交给后端"猜"前缀；拼错即 404，不会被静默重试或回退（§10 的重试只看送达与幂等，不看方法名）。

| 场景 | 请求 | 结果 |
| --- | --- | --- |
| ✅ 正确 | `POST /api/v1/invoke/db-postgres/db-postgres.instances` | 200，`{"instances":[...],"count":N}` |
| ❌ 裸方法名 | `POST /api/v1/invoke/db-postgres/instances` | 404 `E_NOTFOUND 未知方法: instances` |
| ❌ 跨插件前缀 | `POST /api/v1/invoke/db-postgres/db-mysql.instances` | 404 `E_NOTFOUND` |
| ❌ 内核命名空间 | `POST /api/v1/invoke/db-postgres/kore.ping` | 400 `E_INVALID`（`kore.*` 业务入口一律拒绝） |

### 7.3 可选配置方法

插件可额外实现 `<id>.config.get` / `<id>.config.set`，把环境变量 + 重启的配置方式换成自描述表单；字段类型、存储路径（`<state_dir>/plugins/<id>/config.json`，0600）、优先级（文件 > 环境变量 > 默认值）与热生效口径见 [PLUGIN-CONFIG.md](./PLUGIN-CONFIG.md)。两个方法都是普通业务方法，仍走 §7.2 envelope 与 `POST /api/v1/invoke/{plugin}/{method}`；未实现时返回 `E_NOTFOUND`，不影响插件加载。

## 8. 事件类型

插件→内核只有一条事件通道 `kore.event`（单向，`type` 固定为 `event`，不是独立方法）：内核不 ack；`seq` 每连接单调递增（重连从 0 重置），内核按 `ts` 落盘、不保证跨插件全局有序；发送失败或队列满时丢弃并累加 `event_dropped`，**不得阻塞业务调用**。envelope：

```json
{"type":"event","event":"plugin.log","seq":42,"ts":"2026-11-21T20:40:15.123+08:00","data":{...}}
```

- 信封固定字段：`seq`（uint64，每连接单调递增、从 1 开始，用于去重与断点续传，重连归零）、`ts`（RFC3339 字符串，事件产生时间）、`data`（字段由 §8 事件表逐项定义，未登记事件拒绝）。

| 事件 | 方向 | data 字段 | 用途 |
| --- | --- | --- | --- |
| plugin.log | 插件→内核 | `level`(debug/info/warn/error)、`msg`、`fields`(map<string,string>，≤16 键，值 ≤1 KiB) | 写入 `/var/log/kore/plugins/<id>.log`，前缀 `[plugin:<id>]` |
| plugin.health | 插件→内核 | `state`、`rss_kb`、`goroutines`、`last_error` | 供 `/system/info` 与前端展示，不写 bbolt |
| plugin.state | 内核→插件 | `from`、`to`、`reason` | 通知插件自身状态变化（如 disable 前的 stopping） |
| system.event | 内核→插件 | `kind`、`subject`、`detail` | 内核级广播（如证书续期完成、配置重载），订阅由插件在 hello 的 `methods` 外声明 `events: []` |



## 9. 错误码

错误体统一为 `{"code":"E_*","message":"人类可读","detail":{}}`，`detail` 允许为空对象。

| code | HTTP 映射 | 含义 | 调用方处置 |
| --- | --- | --- | --- |
| E_INVALID | 400 | 参数/帧格式非法，含超限帧、非法 JSON | 修参数后重试；不可重试同一请求 |
| E_UNAUTHORIZED | 401 | 未登录、session 失效、capability 不足、索引验签失败 | 重新登录或申请授权；不重试 |
| E_NOTFOUND | 404 | 插件/方法/资源不存在 | 校正 id/method；不重试 |
| E_CONFLICT | 409 | 状态冲突：升级中/未 ready/重复操作、包 sha256 不符、重复安装 | 重新读取当前状态后决定 |
| E_UPSTREAM | 502 | 仅插件进程无响应/崩溃、连接中断、握手失败 | 可重试（幂等方法）或提示插件不可用 |
| E_INTERNAL | 500 | 内核自身错误（bbolt 写失败、序列化失败） | 不重试，上报并查内核日志 |
| E_UNSUPPORTED | 501 | 协议主版本不符、能力未实现、平台不支持 cgroup | 升级内核或插件；不重试 |
| E_RATELIMIT | 429 | 触发限流（登录、oneshot 并发队列满） | 按 `Retry-After` 退避后重试 |
| E_LIMIT | 413 | **并发在途字节预算耗尽**（当前仅内核 `POST /invoke` 的请求体预算；不是插件方法错误） | 按 `Retry-After` 退避后重试；降低并发或请求体，或调大 `KORE_INVOKE_BUDGET`（≤64 MiB）/部署内存限额 |
| E_NEED_ROOT | 403 | 动作需要宿主 root，但 kored 非 root 启动 | 按 `hint` 以**系统服务形态**运行 kored（内核即 root，见 ADR-0042）；不要用 sudo 包装单次请求；不重试 |
| E_NO_SYSTEMD | 501 | **保留码：协议兼容用，ADR-0049 起不再返回**（提权通道已不依赖 systemd） | 不会出现；老客户端收到时按旧口径理解即可，不需要换环境 |

路由层因插件 `degraded` 主动拒绝时返回 503 + `E_UPSTREAM`（`detail.retry_after_s`）：502 表示调用已发出后失败，503 表示未发出即拒绝，调用方按同一 code 处理。

## 10. 超时与重试

| 场景 | 超时 | 重试 |
| --- | --- | --- |
| 业务调用默认 | 15000ms（envelope 可覆盖，上限 120000ms） | 仅幂等方法，最多 2 次，退避 1s / 3s |
| kore.hello / kore.reload | 2s / 10s | hello 不重试、失败即 failed；reload 幂等，最多 1 次 |
| kore.ping | 2s | 由心跳循环驱动（§11），不算业务重试 |
| kore.shutdown | 5s 优雅期 | 不重试，超时 SIGKILL |
| 单帧读取 | 15s | 不重试，按失联处理 |

重试判定：只有「请求未送达」（`ECONNREFUSED`、写前失败）或方法在 §7 / hello `methods` 中声明幂等时才重试；请求已写出后一律不重试，避免重复执行。重试必须复用同一 `id`，插件可据此去重。HTTP 端到端预算 30s（见 ARCHITECTURE §5.1）包含 bus 15s 调用与路由/序列化开销，两者不是同一指标。

## 11. 心跳与失联判定

- 周期：内核每 10s 向 ready/degraded 插件发一次 `kore.ping`，超时 2s；连续 3 次失败（约 30s）→ 状态 `degraded`，日志 WARN，`/system/info` 可见，仍继续以 10s 周期探测。
- 60s 内无任何成功响应 → 判定失联，supervisor 杀进程并按 §6 走 `starting` 重启；重启按崩溃退避策略最多 3 次（`1s → 2s → 4s`），耗尽 → `failed`，不再自动拉起，需人工 enable。oneshot 插件不参与心跳（进程生命周期即调用生命周期），只有执行中超时（§RESOURCE-MODEL §5）。

## 12. 热升级时序

1. `POST /api/v1/plugins/{id}/upgrade`，body `{version, package_sha256}`；升级中/未 ready/重复升级等状态冲突回 409 `E_CONFLICT`，进程崩溃或无响应回 502 `E_UPSTREAM`；校验包 sha256 与期望值（已验签索引声明 / 调用方 `--sha256`），不符回 `E_CONFLICT`；解包到 `/var/lib/kore/plugins/<id>/<new_version>/`，校验 info.json 的 id/version/protocol/requires_kore，失败删目录、旧进程不动并回 `E_INVALID`。
2. 以同一 `kore-<id>` 用户、同一 cgroup 拉起新进程，使用临时 socket `/run/kore/plugins/<id>.next.sock`，等待 `kore.hello`（2s）。起不来或握手失败：SIGKILL 新进程、清理临时 socket 与目录，旧进程不动，回 `E_UPSTREAM`。
3. 切换 bus 路由到新 socket（registry 单写锁内一次替换），尝试 `kore.ping` 确认可用（2s）。失败：路由回切旧 socket，SIGKILL 新进程，回 `E_UPSTREAM`。
4. 向旧进程发 `kore.shutdown{reason:"upgrade",grace_ms:5000}`，等其退出（超时 SIGKILL）；旧 socket 删除、临时 socket 重命名为正式路径、状态 `ready`、记升级审计；删除更早版本目录，保留当前与上一版本并写 `plugin_state.last_upgrade_at`。

6. **升级后置动作**：重载成功后，若新清单声明了 `post_upgrade`，内核经 bus 按声明调用一次（15s 上限），让插件迁移宿主侧的存量引用（如写进 crontab 的二进制版本路径）。lazy 插件为此会被冷启一次，动作完成后仍由 `idle_timeout_s` 回收，不改变常驻配额与状态机。动作失败不回滚安装（新版本已可用），但写 WARN 日志 + 告警中心一条记录，禁止静默；插件必须保证该动作**幂等**。**执行时机（两个诉求同时满足）**：① `desired_state=enabled` 的重载——装配层先 `catalog.Enable` 并拉起后端，再调用本动作，立即执行；② `desired=disabled`（或状态库无该插件记录）的重载——**不拉起进程、不执行动作**（用户禁用即不想它运行），但若本次是升级（新旧版本不同）且清单声明了 `post_upgrade`，装配层把新版本写进 `plugin_state.post_upgrade_pending`；用户随后 `Enable` 成功时，后端消费该标记、经 bus 补跑一次并清空，保证插件不会带着未迁移的旧外部引用上线。首次安装（无旧版本）与同版本重装不是升级，不留标记，`Enable` 不会误跑。重载在停止旧版本 / 装载清单 / 登记 / 启用任一步失败时同样不执行。③ **离线 CLI 安装/升级**（serve 停止、`kored install --package` 独占 `state.db`，不经本重载入口）：由安装器在落库时按同一判据（旧版本 → 新版本且新清单声明了 `post_upgrade`）写 `plugin_state.post_upgrade_pending`，下次 `serve` 启动恢复 `desired=enabled` 时经 `Enable` 消费补跑，禁用态插件留到用户下次启用；CLI 输出会明确打印「待补跑」而不是假装迁移已完成。

回滚兜底：第 3 步之后若新进程在 60s 内心跳失败且自动重试耗尽（3 次），回滚到上一版本一次（重新走 2–5 步拉起旧版本），仍失败则 `failed` 并暴露错误。升级全过程不允许两个进程同时监听正式 socket，避免请求乱序。

## 13. 版本协商

- `protocol` 字符串只承载主版本：MVP 仅 `kore.plugin.v1`。主版本不匹配（`kore.plugin.v2`）→ 拒绝加载，`E_UNSUPPORTED`，不尝试兼容；协议包 `pkg/pluginapi` 的破坏性改动 = kore 主版本 + ADR + 插件索引标不兼容（R2）。
- 次版本用 `protocol_minor`（int，默认 0）表达：内核 hello 响应返回自身 `protocol_minor`；插件可在 hello 请求 `require_minor` 要求更高次版本，内核不足回 `E_UNSUPPORTED`；未显式要求时按最低公共能力运行，内核忽略未知字段/事件、插件容忍缺失可选字段（读默认值）。
- 编码协商：M3 双编码由 `kore.hello` 的 `encoding` 字段（`json` | `protobuf`）做**会话级**协商；协商成功后该连接后续帧换编码，帧结构不变（仍是 4 字节长度 + 载荷），不设全局编码位。

## 14. 安全约束

- socket 权限：`/run/kore/kore.sock` 与运行目录 0700/0600、属主为主壳运行用户；插件 socket 由主壳（root）创建后 `chown kore-<id>`、0600，仅该插件可读写。内核 `accept` 后用内核凭据（Linux `SO_PEERCRED`、macOS `LOCAL_PEERCRED`、Windows HMAC 见 §17）校验 uid/pid，不符即关闭连接并记审计。capabilities 校验点三处（§3.1.2：安装声明 / 启用授予 / 调用校验）；**supervisor** 另在拉起前按能力收紧用户组、可写目录、cgroup 与出网，运行时与方法级两关都过才放行，缺一即 `E_UNAUTHORIZED`；协议不携带用户凭据、插件不得外报，`net:write` 仅表示允许出网、不表示允许上传遥测。

## 15. 插件 SDK 最小接口

Go 侧（`pkg/pluginapi`，import `github.com/kore-pl/kore/pkg/pluginapi`；插件仓库只允许依赖该公开包，禁止 import `kore/internal/*`——Go 的 internal 规则在编译期直接拒绝）：

```go
type Handler interface {
	Hello(ctx context.Context, req HelloRequest) (HelloResponse, error)
	Ping(ctx context.Context) (PingResponse, error)
	Shutdown(ctx context.Context, req ShutdownRequest) error
	Reload(ctx context.Context, req ReloadRequest) (ReloadResponse, error)
	Handle(ctx context.Context, method string, params json.RawMessage) (json.RawMessage, error)
}
```

echo 插件骨架（约 30 行，`kore-plugin-echo/main.go` 为 M1 验证件）：

```go
func main() {
    h := &echo{}; conn, err := pluginapi.Dial(os.Getenv("KORE_PLUGIN_SOCK")); if err != nil { log.Fatal(err) } // echo.sock
    defer conn.Close(); if err := pluginapi.Handshake(conn, h, "echo", "0.1.0"); err != nil { log.Fatal(err) }
    pluginapi.Serve(conn, h) // 阻塞，读帧→分发→写 response；kore.shutdown 后返回
}
type echo struct{}
func (e *echo) Handle(ctx context.Context, method string, p json.RawMessage) (json.RawMessage, error) {
    if method != "echo.echo" { return nil, pluginapi.ErrNotFound }
    return p, nil // 原样回显 params
}
func (e *echo) Ping(context.Context) (pluginapi.PingResponse, error) { return pluginapi.PingResponse{Status: "ready"}, nil }
```

## 16. 演进规则

1. 加字段必须可选且有默认值；删字段、改语义/类型/枚举含义 → 升主版本（`kore.plugin.v2`），旧版本并存一个 M 周期后下线，各仓库独立 tag、插件不强制跟随 kore（R4）。
2. **`post_upgrade` 属加字段演进**（可选、有默认值、缺省不调用），按 §16.1 不构成破坏性协议改动：不升 `kore.plugin.v2`、不升 kore 主版本；老内核忽略该字段时插件行为必须不变（插件侧保留启动期兜底）。判断与代价见 [ADR-0048](./DECISIONS/0048-post-upgrade-hook.md)。
3. 事件只增不改：已有事件字段只能追加可选字段，新事件用新 `event` 名；新方法只增（未注册返回 `E_NOTFOUND`），错误码只增且必须给 HTTP 映射与调用方处置；编码只在 `kore.hello.encoding` 内会话级协商，破坏性变更必须先在 `docs/DECISIONS/` 留 ADR。

## 17. 跨平台传输与身份校验

**传输统一 AF_UNIX**：Linux/macOS 用原生 Unix socket；Windows 10 1809+ 由 Go 标准库 `net.Listen("unix", path)` 支持，socket 固定放 `%ProgramData%\kore\run\kore.sock`，**不引 `go-winio`**。Windows < 10 1809 → 拒绝启动，退出码 6（与 RESOURCE-MODEL §3.9 一致）。

**平台身份校验三态（握手顺序中位于 `protocol` 之后、`capabilities` 之前）**：
- Linux/macOS：`accept` 后用内核凭据（Linux `SO_PEERCRED`、macOS `LOCAL_PEERCRED`）取 uid/pid，必须等于登记的 `kore-<id>` uid 与 hello 的 pid，否则关闭连接并写审计。
- Windows：无 peercred，hello **必须**携带 `auth` 字段：`{"plugin_id":"site","nonce":"<32B base64url>","hmac":"<base64>"}`；`hmac = HMAC-SHA256(KORE_PLUGIN_TOKEN, plugin_id|nonce|pid|started_at)`（UTF-8、`|` 分隔、无空格）。token 由主壳 spawn 时经环境变量 `KORE_PLUGIN_TOKEN` 下发，每插件每版本独立、进程启动后不落盘；校验失败关闭连接并写审计。

**插件进程环境变量（唯一名，禁止别名）**：`KORE_PLUGIN_ID`（插件 id）、`KORE_PLUGIN_SOCK`（自身 socket 路径）、`KORE_PLUGIN_TOKEN`（Windows HMAC 密钥；Linux/macOS 也注入但仅用于审计关联）、`KORE_STATE_DIR`、`KORE_LOG_DIR`、`KORE_PLUGIN_DATA`（插件可写数据根，内核按 0700 创建并 chown 到 `kore-<id>`）、`KORE_INSTALL_DIR`（安装根，只读资源定位）；旧别名一律删除、禁止再用，插件读到未知变量必须忽略而非报错。

**Windows 同用户残余风险**：Windows 无独立系统用户等价物，同用户进程理论上可读主壳内存；但插件只经 UDS 与主壳通信（无 TCP、无共享内存、无环境变量泄漏 token）、token 进程内不落盘、`%ProgramData%\kore\run\` 的 ACL 仅 SYSTEM/Administrators/服务账户可写。已能读主壳内存的进程早已越过边界，故该残余风险可接受，并在 ADR 记录 M3 复核条件（引入 AppContainer 或独立服务账户时重评）。
