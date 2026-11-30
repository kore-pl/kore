> 状态: accepted · 归属: waf-l7-p0（task-468，P0 实施；方案 `kore-plugin-waf/docs/DESIGN-L7-CC.md` 423 行 / commit 57d3bb3 已 lead 审阅，唯一设计依据）· 更新: 2026-11-30 · 里程碑: M4
> ADR 状态: accepted（2026-11-30，lead 已授权按设计 §3.2 A-1/A-2/A-3 实施）· 关联: [0028-controlled-file-write](./0028-controlled-file-write.md)（§10 修订）、[0052-nginx-vhost-controlled-write](./0052-nginx-vhost-controlled-write.md)（同目录先例 + §7 复审条件 #2）、[0060-sshd-dropin-controlled-write](./0060-sshd-dropin-controlled-write.md)（新类目先例，本 ADR 与其同构）、[0022-root-command-shapes](./0022-root-command-shapes.md)（不改）、[0023-zero-intrusion](./0023-zero-intrusion.md)（不改）
> 纪律: 本 ADR 只登记**协议类目 + 内容策略 + P0 边界**；插件声明 / 前端 / 隔离实例复验属同卡后续步骤，本 ADR 不在此宣称"功能已上线"。宿主 `/etc` 零改动的验证方式见 §7（一次性容器，不装宿主 nginx、不开 VM）。

# ADR-0062：nginx WAF 片段走受控文件写 + `nginx.waf.v1` 纯文本 allowlist

## 1. 背景与问题陈述

waf 插件当前只有 L3/L4 数据面（nft），**没有任何 L7 能力**：CC 限速、恶意 UA、目录扫描、防盗链全部缺失（`docs/FEATURE-GAP-BACKLOG.md:70` 自评标题「WAF 规则编辑器已落地；CC/UA/HTTP 层规则真缺」，`:293-294` 明文要求「需新 ADR 覆盖…」）。用户价值最高的第一档是**全站 CC 限速**（P0），它只需要 http 上下文的 `limit_req_zone` + `limit_req` + `limit_req_status`。

但现有通道**结构上写不了**：

1. `nginx.vhost.v1`（site 用的策略）把 L7 需要的指令**无条件拒绝**：`map`（`pkg/pluginapi/nginxconf.go:119`）、`geo`（`:121`）、`limit_req_zone`（`:122`）、`limit_conn_zone`（`:123`），拒绝理由是「属共享内存/全局状态，site 不需要」；
2. `FileWrite.PrefixClass` 与 `ContentPolicy` **强绑定**（`pkg/pluginapi/filewrite.go:48-62` 的声明结构 + `:120-124` 的「声明与类别不一致直接拒绝，不静默取类别值」）：waf 若声明 `nginx.conf.d`，策略必须是 `nginx.vhost.v1`，**协议层直接拒绝**，改不了；
3. 该文件的注释原文（`filewrite.go:65`）：「新增类别 = 扩内核写面：必须先改 ADR-0028 §8 白名单并新增 ADR（ADR-0028 §7#1）」；
4. 片段必须含至少一个 `server` 块（`nginxconf.go:317-319`），「只写 http 级限流」这种合法形态会被判非法。

**结论**：新类目 `nginx.waf.conf.d` + 新策略 `nginx.waf.v1` 是唯一合规路径，与 ADR-0060 给 sshd 加 `sshd.config.d` + `sshd.dropin.v1` 完全同构。

## 2. 选项对比（多选一，含被否决项与依据）

| 选项 | 做法 | 优点 | 代价 / 风险 | 结论 |
| --- | --- | --- | --- | --- |
| **A. 新类目 + 新策略（本 ADR）** | `nginx.waf.conf.d`（Dir 仍是 `/etc/nginx/conf.d/`）+ `nginx.waf.v1` 校验器放 `pkg/pluginapi`，waf 写 `kore-waf-cc.conf` | 不动 site、不加白名单目录、不新开提权端点；审计/备份/回滚/属主校验全复用已验机制；内容门纯文本、不依赖 nginx 可执行文件 | allowlist 是安全关键代码，解析差一即绕过（需表驱动反例 + fuzz）；生效性依赖宿主 conf.d 在 http 上下文（由第三道门显式失败兜底） | **采纳** |
| B. 放开 site 的 allowlist（把 L7 指令加进 `nginx.vhost.v1`） | 扩 `nginxconf.go` 的 `nginxLeafRules` / 从 `DeniedNginxDirectives` 删除四条 | 零新类目 | **ADR-0052 §7 复审条件 #2 明令禁止**「直接放开 allowlist，先评估结构化表达」；且把共享内存指令面暴露给「只是建站点」的路径；site 的 `server` 块上下文与 CC 的 http 上下文不是一回事 | **否决** |
| C. 全部塞进 site 插件 | site 渲染 vhost 时顺带写 L7 指令 | 零跨仓 | site 绑定 `nginx.vhost.v1`，同样拒绝这四条（第 1 条事实）→ **仍要新类目 + 新策略**，只是把新类目放进 site 仓，跨仓度更高；回滚粒度从「一个文件」退化为「重渲染整块 vhost」；用户心智错位（WAF 页看不到） | **否决** |
| D. 复用宿主 ModSecurity / Naxsi | waf 只下发引擎规则文件，不装引擎 | 复用成熟引擎 | 规则目录（`/etc/modsecurity/`、`/usr/share/modsecurity-crs/`）不在 ADR-0028 §3 白名单，须先改 §7#1；`nginx -t` **完全看不见规则语义**（写坏会让整站起不来）；宿主必须已装引擎（`rules.go:351-357` 只是安装建议）；易滑向「云端规则订阅」（`FEATURE-PARITY.md:144` 明确不做） | **否决** |
| E. 只做 nft（L4 做深） | 不碰 L7 | 零风险 | L7 缺口原样保留；nft 看不见 URL / 频率语义，CC 做不了 | **否决**（可作 D 的补充，不作主案） |

## 3. 裁决细则

### 3.1 类目（数据驱动，零新路径校验代码）

`pluginapi.FileWritePrefixClasses` 增 `nginx.waf.conf.d`：

| 字段 | 值 | 说明 |
| --- | --- | --- |
| `Dir` | `/etc/nginx/conf.d/` | **与 site 同一目录**，已在 §3 白名单内 → **不新增白名单路径**（ADR-0028 §7#1 不触发） |
| `Suffix` | `.conf` | 与 site 一致 |
| `Mode` | `FileWriteModeRoot0644` | 唯一允许值 |
| `Owner` | `root:root` | 复用内核属主复核 |
| `PluginNamePrefix` | `true` | 强制 `kore-waf-*.conf`，与 site 的 `kore-site-*` 天然分属两个命名空间（`internal/core/filewrite/declared.go:62-69`） |
| `ContentPolicy` | `nginx.waf.v1` | 见 §3.2 |
| `MaxBytes` | `32 * 1024` | 远小于协议硬顶；CC 片段实测约 400 字节（§7） |

路径逃逸防护**逐层复用**（不写一行新代码）：`ValidateFileWriteName`（单层 / `..` / 分隔符 / 控制字 / 128 字符 / 后缀 / 插件前缀）+ `FileWritePath` 的 `path.Clean` 复核 + 内核 `internal/core/filewrite` 的逐级 `Lstat` 禁软链 + `O_NOFOLLOW` + 属主复核。`target` 必须逐字等于 `/etc/nginx/conf.d/`，保证 `changes.jsonl` 的人话影响对象与真实写盘对象一致。

### 3.2 内容策略 `nginx.waf.v1`（默认全拒）

实现在 `pkg/pluginapi/nginxwaf.go`（只用 stdlib，与 `nginxconf.go` / `sshdconf.go` 同层）；公共前置（大小 / UTF-8 / NUL / 控制字）复用 `ValidateFileWriteContent`，一行不改。

| 层次 | 规则 |
| --- | --- |
| 结构 | **不允许任何块**（无 `server` / `location` / `if` / `upstream` / `map` / `geo`）；顶层只允许叶子指令；指令总数 ≤8 |
| 必需 | 至少 1 条 `limit_req`（否则片段无意义） |
| `limit_req_zone` | 恰好 **3** 个参数（`<key>` / `zone=` / `rate=`；缺 `rate` 报 `invalid number of arguments`，不是“2–3 个”）：`<key> zone=<名>:<size> rate=<n>r/s`（或 `r/m`）；`<key>` 只允许 `$binary_remote_addr`；`<名>` 必须 `kore_waf_` 前缀；`<size>` ≤ `16m`（且必须是合法 size 写法）；`rate` 1..1000 |
| `limit_conn_zone` | `<key> zone=<名>:<size>`，约束同上 |
| `limit_req` | `zone=<名>` + 可选 `burst=<1..1000>` + 可选 `nodelay`；`<名>` 必须**已在本片段定义**（只校验片段内存在同名 zone，不要求定义在前（§8.2 R-DIR-03 / §9.4；nginx 允许前向引用）） |
| `limit_conn` | **`<名> <1..10000>`**（注意：nginx 语法是 `limit_conn <zone名> <数量>`，**不是** `zone=<名>`，见 §7 的实测更正） |
| `limit_req_status` / `limit_conn_status` | 只允许 429 / 503（默认 503）。**注**：nginx 本身接受 400–599（`limit_req_status 200` 报 `value must be between 400 and 599`），429/503 是本策略的收窄 |
| 显式拒绝（带理由） | `map` / `geo` / `if` / `server` / `location` / `upstream` / `proxy_*` / `root` / `alias` / `access_log` / `error_log` / `ssl_*` / `include` / `load_module` / Lua / njs / WebDAV 族（沿用 `DeniedNginxDirectives` 全集 + `deniedNginxPatterns` 的前缀族） |
| 通用拒绝 | 引号 / 反斜杠续行 / 行内 `#` / `;` 注入（分号只允许出现在行尾）/ `{` `}` / `%` 变量 / 非 ASCII |

**安全论证**：本策略不引入任何「能在 root 进程内产生副作用」的指令——`limit_req_zone` / `limit_conn_zone` 只是有界（≤16m）共享内存区声明；`limit_req` / `limit_conn` 只对已有请求计数做判定；`*_status` 只改返回码。与 `access_log`（root 打开任意文件）/ `perl_*`、`lua_*`（root 执行代码）/ `dav_*`（worker 任意写盘）是完全不同的危害类。

### 3.3 三道门（"不许假成功"的机制）

1. **内容门（写盘前，纯文本）**：`nginx.waf.v1` allowlist。不含任何"先执行再判断"的动作。
2. **语法/锁死门**：`nginx -t`（root action，形状已在 `pkg/pluginapi/rootpolicy.go:136-143`，**ADR-0022 不改**）。失败 → 按受控写备份还原 → 再 `-t` 确认还原后仍合法 → **不 reload** → 报 `E_UPSTREAM` + 原文。注意 ADR-0052 §3.3 的硬否证：`-t` 是语法门，**不是**安全门。
3. **生效性门**：`nginx -T`（形状同上）→ 在 dump 中查找 `kore-waf-` 片段与唯一 marker 注释。**找不到 = 写了但没生效**（容器内 nginx 未挂载宿主 conf.d / 非标准 include 布局 / 片段被后续 include 覆盖）→ 回滚 + `E_UNSUPPORTED` + 中文白话提示。第四步 reload 只在 1+2+3 全绿后执行一次，失败不静默。

**为什么第 3 道门不可省**：`nginx -t` 只证明"能解析"，不证明"这份文件被 include 了"。site 插件刚修掉的 `mode=off` 谎报是同一类缺陷；不查 dump 就会把"文件写成功"当成"防护生效"。

### 3.4 与现有 nft 数据面的职责边界

| 场景 | 谁执行 | 依据 |
| --- | --- | --- |
| L3/L4 封禁、SYN 限速、单 IP 并发上限 | **nft**（现状不变） | `internal/wafop/ruleadmin.go:49-73` |
| L7 频率限制（CC） | **nginx**（本 ADR） | `limit_req` 语义在 http 层 |
| 冲突裁决 | **nft 优先**：被 nft drop 的 IP 到不了 nginx | 执行位置天然有序（L3 先于 L7） |
| 计数 | **不交叉**：nft 管连接数/新建速率，nginx 管 HTTP 请求速率，两者计数器不同源 | 设计选择（避免不可解释差异） |
| 关闭 | 关 L7 只删片段 + reload；关 nft 只 flush 表 | 互不依赖 |

## 4. 边界：本 ADR 不触碰的东西

| 对象 | 结论 | 依据 |
| --- | --- | --- |
| **ADR-0022**（root 命令形状） | **不改**：`nginx -t` / `-T` / `-s reload` / `-v` / `-V` 五条形状已存在 | `pkg/pluginapi/rootpolicy.go:136-143` |
| **ADR-0023**（零侵入） | **不改**：`/etc/nginx/conf.d/` 是既有豁免 #3「用户批准的宿主变更：nginx conf.d…」，写入走受控通道并自动产生 `changes.jsonl` 条目；**不新增**路径 / 用户 / unit | ADR-0023 §3.5 |
| **ADR-0028 §3 白名单** | **不改目录表**：Dir 与 site 完全相同，§10 只登记「同一前缀下的新类目」 | 本 ADR §3.1 |
| **ADR-0052 / `nginx.vhost.v1`** | **不改**：site 的策略与 allowlist 一行不动（§7#2 禁止放开） | 本 ADR §2 B |
| **site 插件** | P0 **零改动**：不碰 include 结构、vhost 模板、渲染逻辑；片段由 nginx 既有 http 级 include 直接生效 | `kore-plugin-site/render.go:9-41` 不动 |
| P1（UA / 目录扫描 / 防盗链） | **不在本 ADR 范围**：`if` 只在 server/location 合法，需先拍板跨仓契约（设计 §4.2 C1–C4） | 设计 §4.2 |

## 5. 残余风险（必须披露，不宣称消灭）

1. **生效性依赖宿主布局**：仅当 `/etc/nginx/conf.d/*.conf` 被 include 在 `http {}` 内（ADR-0052 §1.2 已核实标准布局如此）。容器模式且未挂载宿主 conf.d 时**会显式失败并回滚**，不会静默——这是第 3 道门的存在理由。
2. **全局阈值误伤**：默认 10 r/s + burst 20 对高流量站点可能过严；由「可在 WAF 页一键关 + UI 写明全站生效 + 默认保守」承担（设计 R1）。
3. **ACME 挑战**：没有按路径豁免（那需要 server 级注入），速率保守即可；文档写明失败可临时关闭（设计 R3）。
4. **解析差一**：allowlist 的 token 化若与 nginx 实际解析有差异即绕过；本 ADR 用「分号只允许行尾 + 拒绝引号/续行/块/注入」把差异面压到最小，并逐条反例断言，但**不宣称 zero risk**。
5. **`nginx -t` 不是安全门**：沿用 ADR-0052 §3.3 的硬否证，不作安全论据。

## 6. 复审条件

- 新增 allowlist 指令 / 放宽 `rate`·`burst`·`size` 上限 / 允许任何块 / 改 `Dir` → 必须新开 ADR 复审，不得静默改代码；
- P1 落地形态若需要 server 级注入（`if` / `location`），必须先由 lead 裁决跨仓契约（设计 §4.2），不得在本类目里"顺手"加块；
- 若发现 allowlist 解析与 nginx 实际解析差一（红队 / fuzz 命中），立即 fail-closed 收紧并重审；
- 若宿主 nginx 布局无法满足 http 上下文 include，本类目退化为 P1-only 形态（设计 §4.0 已列该退化路径），由 lead 重裁。

## 7. P0-0 承重认证（2026-11-30，一次性 `nginx:alpine` 容器）

设计文档标注的承重推断是「`limit_req_zone` / `limit_req` 在 http 上下文合法且真生效」。本机无 nginx 二进制（`which nginx` → 空），按 lead 核定改用 Docker 一次性容器（等价隔离，不装宿主 nginx、不开 VM）。容器 `nginx/1.31.9`，片段挂到 `/etc/nginx/conf.d/kore-waf-cc.conf`：

| # | 命令 | 结果 |
| --- | --- | --- |
| V1 | `docker run --rm ... nginx:alpine nginx -t` | exit **0**，`syntax is ok` / `test is successful` |
| V2 | 起服务后同一 URI 连发 30 次 `curl -w '%{http_code}'` | `3×200` → `27×503`（`rate=1r/s burst=2 nodelay` 的真生效证据） |
| V3 | `nginx -T 2>/dev/null \| grep -c kore-waf` | **2**（≥1），证明 `-T` dump 保留片段注释，可作生效性门判据 |

**实测更正（设计文档附录 B 的笔误）**：附录 B 写 `limit_conn zone=kore_waf_conn 50;`，但 nginx 的 `limit_conn` 语法是 **`limit_conn <zone名> <数量>`**（`zone=` 前缀只用于 `limit_req_zone` / `limit_conn_zone` 的定义侧）。写成 `limit_conn zone=kore_waf_conn 50;` 会被当作 zone 名 `zone=kore_waf_conn` 查找 → `[emerg] zero size shared memory zone "zone=kore_waf_conn"`、`nginx -t` 失败。容器内三组对照（`limit_conn kore_waf_conn 50` 通过 / `limit_conn zone=kore_waf_conn 50` 失败 / 仅 zone 定义通过）已确认。**本 ADR §3.2 与实施代码按正确语法执行**，设计文档附录 B 的该行属笔误，建议同步订正。

## 8. 附录 A：`nginx.waf.v1` 可测规格（Phase 2 实现与单测的输入）

> 本附录是 §3.2 的**可执行化**：每条规则带编号（R-xx），Phase 2 的 `nginxwaf_test.go` 按编号逐条建表驱动用例，验收用「覆盖率 = 被断言命中的 R 条目 / R 总条目」核对，避免"写了策略但没测到"。

### 8.1 词法与结构（LEX）

| 编号 | 规则（可判定） | 接受 | 拒绝 |
| --- | --- | --- | --- |
| R-LEX-01 | 正文必须是合法 UTF-8，且已在公共前置通过大小 / NUL / 控制字检查 | — | 交由 `ValidateFileWriteContent` 公共前置拒绝（不重复实现） |
| R-LEX-02 | 按 `\n` 切行；空行允许；**整行**注释（首个非空白字符为 `#`）允许且不计数 | `# kore-waf-cc v1` | 行尾注释 `limit_req zone=a; # x` |
| R-LEX-03 | 每条指令一行，`;` **只允许**出现在行尾且恰好一个 | `limit_req zone=kore_waf_cc;` | `limit_req zone=a; limit_req zone=b;`（一行两指令） |
| R-LEX-04 | 禁止 `{` `}`（任何块）、禁止引号 `"` `'`、禁止反斜杠 `\`（续行/转义）、禁止 `%`、禁止 `$` 出现在 key 位置以外 | — | `server {`、`if ($a) {}`、`"x"`、`a\`、`%h` |
| R-LEX-05 | token 以空白（空格/Tab）分隔；单 token ≤128 字符；单行 ≤512 字符 | — | 超长 token / 行 |
| R-LEX-06 | 指令名大小写敏感，只接受 §8.2 列出的 6 个；其余一律拒（含 `DeniedNginxDirectives` 全集与 `deniedNginxPatterns` 前缀族） | `limit_req` | `Limit_Req`、`access_log`、`include`、`load_module`、`lua_*`、`dav_*` |
| R-LEX-07 | 指令总数（注释/空行不计）≤8 | 6 条（附录 B 形态） | 9 条 |
| R-LEX-08 | 必须至少 1 条 `limit_req` | 有 | 只有 `limit_conn` / 只有 zone 定义 |

### 8.2 逐指令参数（DIR）

| 编号 | 指令 | 精确形状 | 值域 / 约束 |
| --- | --- | --- | --- |
| R-DIR-01 | `limit_req_zone` | 恰好 3 个参数：`<key> zone=<name>:<size> rate=<n>r/s\|<n>r/m` | `<key>` 仅 `$binary_remote_addr`；`<name>` 匹配 `^kore_waf_[a-z0-9_]{1,32}$`；`<size>` 合法 size 且 ≤`16m`；`<n>` 1..1000 |
| R-DIR-02 | `limit_conn_zone` | 恰好 2 个参数：`<key> zone=<name>:<size>` | 同 R-DIR-01 的 key / name / size 约束 |
| R-DIR-03 | `limit_req` | 参数 1..3 个：`zone=<name>` `[burst=<1..1000>]` `[nodelay]` | `<name>` **必须在同一片段内已由 R-DIR-01 定义**（存在性校验；**先后顺序不是 nginx 要求**——同文件后定义 / 跨文件后定义实测均 exit 0，见设计文档附录 C，此约束是本策略的自包含选择）；`nodelay` 至多一次 |
| R-DIR-04 | `limit_conn` | 恰好 2 个参数：`<name> <n>` | `<name>` 必须在同一片段内已由 R-DIR-02 定义；`<n>` 1..10000；**不得写 `zone=<name>`**（nginx 实测会把它当 zone 名，见 §7） |
| R-DIR-05 | `limit_req_status` | 恰好 1 个参数 | 仅 `429` / `503` |
| R-DIR-06 | `limit_conn_status` | 恰好 1 个参数 | 仅 `429` / `503` |
| R-DIR-07 | zone 重名 | 同一片段内 `<name>` 不得重复定义（req / conn 各自命名空间；跨族重名允许） | 重复定义拒绝 |

### 8.3 反例覆盖矩阵（Phase 2 单测必须逐条命中，编号即用例 id）

**必需 15 条基础反例**：

| # | 输入（片段/单条） | 期望 |
| --- | --- | --- |
| N-01 | `map $http_host $x { default 1; }` | 拒（块 + 非 allowlist） |
| N-02 | `if ($http_user_agent ~ bad) { return 403; }` | 拒（块） |
| N-03 | `server { listen 80; }` | 拒（块） |
| N-04 | `location / { return 403; }` | 拒（块） |
| N-05 | `upstream u { server 127.0.0.1:8080; }` | 拒（块） |
| N-06 | `limit_req_zone $binary_remote_addr zone=foo:10m rate=10r/s;` | 拒（zone 无 `kore_waf_` 前缀） |
| N-07 | `limit_req zone=kore_waf_undefined;` | 拒（未定义 zone 引用） |
| N-08 | `access_log /etc/shadow;` | 拒（非 allowlist，显式 deny） |
| N-09 | `include /etc/nginx/conf.d/other.conf;` | 拒（显式 deny） |
| N-10 | `load_module modules/ngx_http_x.so;` | 拒（显式 deny） |
| N-11 | `limit_req_zone $request_uri zone=kore_waf_cc:10m rate=10r/s;` | 拒（key 非 `$binary_remote_addr`） |
| N-12 | `limit_req_status 200;` | 拒（状态码非 429/503） |
| N-13 | `limit_req zone=kore_waf_cc burst=20;` 同行再跟 `limit_req zone=kore_waf_cc;` | 拒（R-LEX-03 一行两指令） |
| N-14 | `limit_req zone=kore_waf_cc; # 注释` | 拒（行内 `#`） |
| N-15 | `limit_conn zone=kore_waf_conn 50;` | 拒（R-DIR-04 明确禁止 `zone=` 形式） |

**边界值（0 / 1 / 1000 / 1001 及跨族上限）**：

| # | 输入 | 期望 |
| --- | --- | --- |
| B-01 | `rate=0r/s` | 拒 |
| B-02 | `rate=1r/s` | 接受 |
| B-03 | `rate=1000r/s` | 接受 |
| B-04 | `rate=1001r/s` | 拒 |
| B-05 | `burst=0` | 拒 |
| B-06 | `burst=1` | 接受 |
| B-07 | `burst=1000` | 接受 |
| B-08 | `burst=1001` | 拒 |
| B-09 | `limit_conn <name> 0` | 拒 |
| B-10 | `limit_conn <name> 1` / `10000` | 接受 |
| B-11 | `limit_conn <name> 10001` | 拒 |
| B-12 | `zone=<name>:17m` | 拒（>16m） |
| B-13 | `zone=<name>:16m` | 接受 |
| B-14 | 9 条指令（R-LEX-07） | 拒 |
| B-15 | 无 `limit_req`（R-LEX-08） | 拒 |

**注入 / 编码类**：

| # | 输入 | 期望 |
| --- | --- | --- |
| I-01 | `limit_req zone=kore_waf_cc\` + 续行 | 拒（`\`） |
| I-02 | `limit_req "zone=kore_waf_cc";` | 拒（引号） |
| I-03 | `limit_req zone=kore_waf_cc` 缺 `;` | 拒 |
| I-04 | `limit_req zone=kore_waf_cc;;` | 拒（两个分号） |
| I-05 | 正文含 `\x00`（在 UTF-8 前就被公共前置拒） | 拒 |
| I-06 | 正文含 `\r`（CRLF） | 按 §8.1 归一化或拒（实现需显式选择并断言，**不得静默忽略**） |
| I-07 | `limit_req zone=kore_waf_cc burst=20 nodelay nodelay` | 拒（nodelay 重复） |
| I-08 | `limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=10r/h;` | 拒（只允许 r/s、r/m） |

### 8.4 正例（Phase 2 必须接受的基准片段）

```nginx
# kore-waf-cc v1 — 由 kore-plugin-waf 生成（受控写 nginx.waf.conf.d / nginx.waf.v1）
limit_req_zone  $binary_remote_addr zone=kore_waf_cc:10m  rate=10r/s;
limit_conn_zone $binary_remote_addr zone=kore_waf_conn:10m;
limit_req  zone=kore_waf_cc burst=20 nodelay;
limit_conn kore_waf_conn 50;
limit_req_status  429;
limit_conn_status 503;
```

**验收**：本片段 `nginx -t` exit 0（§7 已在容器内实测，`rate=1r/s` 变体 30 请求出 27×503）。

## 9. 附录 B：A-2 指令形态逐条 nginx 实测（2026-11-30）

设计文档 A-2 表里有真实语法错误，说明那张表没被 nginx 校验过；已按「每形态一个最小片段」在 `nginx:alpine`（1.31.9）容器内逐条 `nginx -t` 复核 33 个用例（完整矩阵与退出码见 `kore-plugin-waf/docs/DESIGN-L7-CC.md` 附录 C）。结论：

1. **两处真笔误**：① `limit_conn` 写成 `zone=<名> <n>`（应为 `<名> <n>`，报 `[emerg] zero size shared memory zone "zone=kore_waf_conn"`）；② `limit_req_zone` 写成「恰好 2–3 个 token」（2 参数报 `invalid number of arguments`，故恰好 3 个）。两处均已在设计文档订正，本 ADR §3.2 与 §8 从首版起即按正确形态写。
2. **语法面 ≠ 策略面**：`<key>` 限 `$binary_remote_addr`、zone 名 `kore_waf_` 前缀、size ≤16m、rate 上限 1000、状态码只 429/503、`limit_req` 参数规范化顺序、"引用须本片段已定义"6 项，nginx **全部接受**更宽形态，是本策略自己的收窄 → 实现时必须在 `nginxwaf.go` 里判，`nginx -t` 兜不住（否则是假安全）。
3. **nginx 自己会拦的 5 类**（与策略同向，可作第二道兜底）：`burst=0`（`invalid burst value`）、`limit_conn <名> 0`（`invalid number of connections`）、`rate=0`（`invalid rate`）、`rate=10r/h`（只认 `r/s`/`r/m`）、同名 zone 重复定义（`already bound to key`）。
4. **"先定义后引用"要判存在性而非顺序**：同文件/跨文件后定义都 exit 0，但引用一个从未定义的 zone 必 exit 1（`zero size shared memory zone "<名>"`）——所以校验器要判"本片段内出现过该名字"，不要判行号先后。

## 10. 实施注记（append-only，2026-11-30，task-23 / waf-l7-proto）

> 本节只追加，不改写 §1–§9 的裁决；登记协议类目与内容策略的落点索引，**不表示** P0 功能已上线——插件侧声明 / 前端 / 三道门接线 / reload 均不在本卡范围。

- **类目**：`pkg/pluginapi/filewrite.go` 的 `FileWritePrefixClasses["nginx.waf.conf.d"]`，字段与 §3.1 表逐字一致（`Dir=/etc/nginx/conf.d/`、`Suffix=.conf`、`Mode=0644`、`Owner=root:root`、`PluginNamePrefix=true`、`ContentPolicy=nginx.waf.v1`、`MaxBytes=32 KiB`）；`target` 仍逐字等于类别目录。
- **策略**：`pkg/pluginapi/nginxwaf.go` 的 `ValidateNginxWAFFragment`，按 §3.2 与附录 A 的 R-LEX-01..08 / R-DIR-01..07 逐条判定（默认全拒；错误带行号与理由）。
- **分发与强绑定**：`ValidateFileWriteContent` 增 `nginx.waf.v1` 分支；`ValidateFileWrite` 的「声明与类别强绑定」继续对 `content_policy` / `mode` / `max_bytes` 不一致直接拒绝，不静默取类别值。
- **测试**：`pkg/pluginapi/nginxwaf_test.go` 表驱动覆盖 §8.3 的 N-01..N-15 / B-01..B-15 / I-01..I-08、§8.4 正例、先引用后定义、跨族同名 zone、类目注册与 fuzz 入口。
- **文档**：`docs/PLUGIN-PROTOCOL.md` §3.1.3.2 的类目表与策略段已同步。
- **实施取舍（复审可见）**：§3.2「非 ASCII」按**指令行**判——整行 `#` 注释是 nginx 不解析的终端文本，按 §8.4 正例（marker 注释含中文）放行；指令 token 必须纯 ASCII。CR（CRLF）选择**显式拒绝**而非静默归一（I-06 要求显式选择并断言）。
