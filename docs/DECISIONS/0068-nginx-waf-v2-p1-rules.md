> 状态: accepted · 归属: architect（task-42；2026-11-30 lead 裁决接受，task-45 scribe 落账）· 更新: 2026-11-30 · 里程碑: M5（P1；P0 = ADR-0062，M4）
> ADR 状态: **accepted**（2026-11-30 lead 裁决接受方案 A，见 §13「lead 裁决（2026-11-30）」；§0–§12 设计正文保留、不重写）——推荐 A 依赖三项跨仓/协议前提（site vhost 策略 v2、site 固定 include、内核新增三个类目）。本 ADR **只设计不实现**：不改代码、不改类目表、不改 site、不碰运行态。
> 关联: [0062-nginx-waf-conf-d-category](./0062-nginx-waf-conf-d-category.md)（P0 类目 / `nginx.waf.v1` / 三道门）、[0028-controlled-file-write](./0028-controlled-file-write.md)（§7#1 新类目须新 ADR、§4 审计只存哈希）、[0052-nginx-vhost-controlled-write](./0052-nginx-vhost-controlled-write.md)（§7#2 禁止直接放开 site allowlist；§3.3 `-t` 不是安全门）、[0060-sshd-dropin-controlled-write](./0060-sshd-dropin-controlled-write.md)（drop-in 先例）、[0023-zero-intrusion](./0023-zero-intrusion.md)（§3.5 豁免 #3）、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3.2、`kore-plugin-waf/docs/DESIGN-L7-CC.md` §4.2、`kore-plugin-site/render.go:9-41`
> 纪律: 所有 nginx 语义结论均有 2026-11-30 一次性 `nginx:alpine`（1.31.9）容器实测证据（§9），不靠记忆；`file:line` 相对 `kore` 仓根；不新增宿主路径、不新增 root 命令形状、不改 P0 的 `nginx.waf.v1`。

# ADR-0068：WAF P1（UA / 目录扫描 / 防盗链）——`nginx.waf.v2` 声明面 + `nginx.waf.server.v1` 执行面 + site 固定 include 契约

## 0. 结论（TL;DR）

1. **推荐 A**：新增**两个 WAF 内容策略 + 一类 site 策略版本**，把 P1 拆成「http 上下文声明面」与「server 上下文执行面」：
   - `nginx.waf.v2`（http）：只允许受限 `map`，产出 `0/1` 布尔变量；
   - `nginx.waf.server.v1`（server）：只允许 `valid_referers` + `if ($布尔) { return 403|444; }`；
   - `nginx.vhost.v2`（site vhost）：`v1 + 唯一固定 include 行`，让 site 在每个 `server {}` 内引入执行面文件。
2. **P1 三条规则全部可表达**：UA 黑名单、目录扫描（`$request_uri` 前缀）、防盗链（`valid_referers` + `$invalid_referer`）。关键安全性质：**攻击者可控字符串永远不进入指令参数**——UA / Referer / URI 只喂给 `map`，`if` 只测 `map` 产出的 `0/1`，`return` 只带字面状态码；**没有 `rewrite`、`set`、`return <URL>`**。
3. **`if` 与 `valid_referers` 在 http 上下文非法（实测 `[emerg] "if" directive is not allowed here`）**，所以 P1 不可能只在 `conf.d` 里完成；必须往 `server` 上下文注入固定片段。这是 P1 的真实成本，也是本 ADR 需要 lead 裁决的唯一原因。
4. **site 契约比 DESIGN-L7-CC §4.2 估计的多一层**：site 的 vhost 走内核 `file_write` + `nginx.vhost.v1`，而 `v1` **无条件拒绝 `include`**（`pkg/pluginapi/nginxconf.go:96`）。所以「site 在 server 里加一行 include」必须先有一个允许该**唯一固定 include** 的 vhost 策略版本。本文推荐新增 `nginx.vhost.v2` 而不是改 v1（与 §2 B 的否决理由同构：已 accepted 的策略面不原地放宽）。
5. **承重认证已做（§9）**：`map`（http）+ `if`/`valid_referers`（server）+ server 内 glob include 的组合在真 nginx 上 `-t` 通过、UA/扫描/防盗链真实生效；glob 零匹配与目录不存在都不报错，故「未启用 P1」时零副作用。
6. **新发现（P0 未暴露）**：nginx **接受重复 `map` 变量定义且后者覆盖前者**（`-t` exit 0、`-T` dump 出现 2 条定义、运行时后定义生效）。因此 P1 在 P0 三道门之外追加**第 4 项校验：dump 唯一性门 + 覆盖度门**，否则会出现「文件写成功、marker 在、规则却被覆盖/只覆盖部分 vhost」的静默失效。
7. **不给万能 allowlist**：不含 `allow`/`deny`/`satisfy`、不含 IP 白名单跳过、不含 `include`（v2 / server.v1 内）、不含任何「命中即放行」分支；三条规则互相独立，无法用 referer 白名单绕过 UA/扫描规则（§4.6）。

## 1. 问题与事实

### 1.1 P1 三条规则的最小 nginx 表达

| 规则 | 最小机制 | 指令上下文 | 能否只写 `conf.d`（http） |
| --- | --- | --- | --- |
| UA 黑名单 | `map $http_user_agent $bool { ~*<token> 1; }` + `if ($bool) { return 403; }` | `map`=http；`if`=server/location | **不能**（`if` 非法） |
| 目录扫描 | `map $request_uri $bool { ~*^/<prefix> 1; }` + 同上 | 同上 | **不能** |
| 防盗链 | `valid_referers none blocked server_names <domain>...;` + `if ($invalid_referer) { return 403; }` | `valid_referers`=server/location；`if`=server/location | **不能** |

结论：三条规则共享同一形状——**http 级算布尔，server 级短路返回**。这决定了「两个策略」而不是「一个策略」。

### 1.2 上下文事实（2026-11-30 容器实测，详见 §9）

| # | 事实 | 证据 |
| --- | --- | --- |
| F1 | 标准布局把 `/etc/nginx/conf.d/*.conf` include 在 `http {}` 内（P0 已核实，本次复核） | T1：`map` 在 conf.d 生效 |
| F2 | `if` 放在 http 上下文 → `nginx -t` **exit 1** | T2：`[emerg] "if" directive is not allowed here` |
| F3 | `valid_referers` 放在 http 上下文 → exit 1 | T3：`[emerg] "valid_referers" directive is not allowed here` |
| F4 | `include`（glob）在 `server {}` 内零匹配、甚至目录不存在，`nginx -t` 都 **exit 0** | T4 |
| F5 | `nginx -T` dump 会按 include 次数重复打印被 include 的文件内容 | T15 / T1 |
| F6 | 非 `.conf` 后缀的文件放在 conf.d **不会**被 http 级 `*.conf` 自动 include | T15：第二个 `.inc` 内含 `if`，`-t` 仍 exit 0 |

F2/F3 是承重事实：**P1 不是「再写个内容策略」，而是往 server 上下文注入一段固定内容**。

### 1.3 现有通道为什么不够（逐条事实）

1. `nginx.waf.v1` **结构性拒绝任何块**，且显式 deny `map` / `geo` / `if`（ADR-0062 §3.2）。P0 的 CC 片段因此只能是 http 叶子指令。
2. site 的 `nginx.vhost.v1` **无条件拒绝 `include`**（`pkg/pluginapi/nginxconf.go:96`，「可读取任意 root 可读文件」），且 `if` 只允许 `location` 内 `(!-e $request_filename)` 一种条件、体内只允许 `rewrite`（`PLUGIN-PROTOCOL` §3.1.3.2）。**它无法承载 P1 的条件返回**。
3. site 的 vhost 写入走内核 `file_write`（`kore-plugin-site/info.json` 的 `vhost-write`，`prefix_class=nginx.conf.d`、`content_policy=nginx.vhost.v1`），所以「site 自己加一行 include」会**被内核策略拒绝**，不是改一行 Go 模板就完事。
4. 因此 P1 要动三处：内核（新类目/策略/策略版本）、site（渲染 + 切类目 + 重渲染）、waf（两文件事务 + 四道门）。**DESIGN-L7-CC §4.2 的 C1 估计漏了第 3 条**——它默认 site 可以自由写 include，实际 site 也被自己的策略锁住。

## 2. 选项对比（A / B / C）

| 选项 | 做法 | 优点 | 代价 / 风险 | 结论 |
| --- | --- | --- | --- | --- |
| **A. 两个 WAF 策略 + site vhost 策略 v2（本 ADR）** | `nginx.waf.v2`（http 声明）+ `nginx.waf.server.v1`（server 执行）+ `nginx.vhost.v2`（v1 + 唯一固定 include）；执行面文件用 `.inc` 后缀放在已批准的 `/etc/nginx/conf.d/` | 上下文合法；声明面/执行面分离，攻击面可逐条论证；攻击者数据不进指令参数；回滚按两个文件；**零新宿主路径、零 mkdir、零新 root 命令形状**；已 accepted 的 `nginx.vhost.v1` / `nginx.waf.v1` 一行不改 | 三项协议前提（2 个 WAF 类目 + 1 个 site 类目）必须同批落地；两文件事务非原子（靠备份 + 回滚）；`if` 必须长期守住「只测布尔」；P1 只覆盖 site 管理的 vhost（§4.6 盲区） | **推荐（proposed，待 lead 裁决 site 契约）** |
| **B. 扩 `nginx.waf.v1`** | 在同一策略里允许 `map` / `if` / `valid_referers` | 零新类目 | ① **技术上不能独立完成 P1**：v1 的文件在 conf.d=http，`if`/`valid_referers` 仍非法（T2/T3），所以 B 仍要 server include，等于 A 的一半；② 把 P0 已 accepted 的「无块 / 6 指令 / ≤8 条 / 32 KiB」接受面改成有块，解析器从行式变块式，P0 的 45 条反例必须重新证明；③ 违反 ADR-0062 §3.2 的显式 deny 条款，改它要重开 0062 复审 | **否决** |
| **C. 只做 nft / 不做** | 不碰 L7 | 零风险 | nft 只看 IP/TCP，看不到 UA/Referer/URI；TLS 后连 URL 都没有；raw payload 匹配在分片/HTTP2 下不可靠，会把「防护」变成误伤源；L7 缺口原样保留 | **作为主案否决**；作为**降级路径**保留：lead 若否掉 site 契约，P1 不交付（只保留 P0 CC + nft），并如实登记能力缺口 |

**A 的落地形态（为什么用 `.inc` 而不是新目录）**：

| 形态 | 做法 | 裁决 |
| --- | --- | --- |
| A1（采纳） | 执行面文件 `kore-waf-p1-server.inc` 放在 `/etc/nginx/conf.d/`；conf.d 的 http include 是 `*.conf`，**不匹配 `.inc`**（F6）；site 在 server 内 `include /etc/nginx/conf.d/kore-waf-*.inc;` | **采纳**：零新宿主路径、零 mkdir、零内核 mkdir 语义 |
| A2（否决） | 新目录 `/etc/nginx/kore-waf.d/` | 否决：内核 `filewrite` 要求父目录已存在且禁止软链（`internal/core/filewrite` 的 `checkNoSymlink`），**没有 mkdir 语义**；要建目录就得新增内核能力（改 ADR-0028 §2），成本大于收益 |
| A3（否决） | 改 `nginx.vhost.v1` 允许该固定 include | 否决：原地放宽已 accepted 策略，与 B 同构；见 §3.2 的 A/B 对比 |
| A4（否决） | site 渲染规则（DESIGN-L7-CC §4.2 C4） | 否决：职责颠倒、规则变更要重渲染 vhost、两插件共享配置面 |

## 3. 裁决细则

### 3.1 三个新类目（协议数据，全部落在已批准的 `/etc/nginx/conf.d/`）

| 类目 | `Dir` | `Suffix` | `Mode` / `Owner` | `ContentPolicy` | `MaxBytes` | 文件名（固定） |
| --- | --- | --- | --- | --- | --- | --- |
| `nginx.waf.p1.d` | `/etc/nginx/conf.d/` | `.conf` | `0644` / `root:root` | `nginx.waf.v2` | 32 KiB | `kore-waf-p1-maps.conf` |
| `nginx.waf.server.d` | `/etc/nginx/conf.d/` | `.inc` | `0644` / `root:root` | `nginx.waf.server.v1` | 8 KiB | `kore-waf-p1-server.inc` |
| `nginx.site.v2.conf.d` | `/etc/nginx/conf.d/` | `.conf` | `0644` / `root:root` | `nginx.vhost.v2` | 256 KiB | `kore-site-<domain>.conf` |

- 三个类目都 `PluginNamePrefix=true`：waf 只能写 `kore-waf-*`，site 只能写 `kore-site-*`，天然互斥。
- **不新增白名单路径**：三类目 `Dir` 全部与 ADR-0052 / ADR-0062 已批准的 `/etc/nginx/conf.d/` 逐字相同，kernel 的 `AllowedPrefixes` 不扩；`.inc` 不是可执行脚本，且被同一类别约束为 `.inc` + `kore-waf-` 前缀。
- **零新 root 命令形状**：`nginx -t` / `-T` / `-s reload` 三条形状已存在（`pkg/pluginapi/rootpolicy.go`），本 ADR 不改 ADR-0022。
- **`nginx.waf.v1` 与 `nginx.vhost.v1` 一行不改**：P0 的 CC 片段与既有 site vhost 继续按原策略校验；新策略是增量类目。

### 3.2 跨仓契约：site 在每个 `server {}` 内固定 include（本 ADR 的裁决闸门）

**契约内容**（`kore-plugin-site/render.go:9-41` 的 `renderVHost`）：

1. 每个渲染出的 `server { ... }`（含 `force_https` 时独立的 80→443 跳转 server）内，**固定输出且仅输出一行**：
   ```nginx
       include /etc/nginx/conf.d/kore-waf-*.inc;
   ```
2. 位置：`listen` / `server_name` / TLS 块之后、`root` 之前，且**必须早于该 server 内任何 `return` / `rewrite`**（nginx rewrite 模块按配置顺序执行，`return` 会短路后续 `if`；位置错了会出现「跳转 server 不执行 WAF」）。
3. 字面量固定：无变量、无引号、无其他路径、每文件恰好一次；glob 零匹配合法（F4）。
4. site 升级后**必须重渲染全部已管理 vhost**（旧 vhost 是 v1 内容、没有 include；不重渲染 → P1 覆盖缺口）。重渲染是幂等模板，`nginx -t` + `-T` 复核。
5. site 版本：0.9.0 → 0.10.0（minor），`requires_kore >= 0.1.15 <0.2.0`（内核先发新类目/策略）；写盘切到 `nginx.site.v2.conf.d` / `nginx.vhost.v2`。

**为什么必须走 `nginx.vhost.v2` 而不是改 v1**（A3 被否的完整理由，与 §2 B 同构）：

| 维度 | 新增 v2 | 改 v1 |
| --- | --- | --- |
| 已 accepted 策略面 | **不变**（v1 的「include 永不接受」仍是绝对真话） | 原地放宽：所有 site 安装瞬间接受 include 行 |
| 例外可复审性 | 例外只存在于 v2，独立 ADR/单测可逐条断言 | 例外混进 v1，P0 时代的红队用例语义被改写 |
| 迁移可观测性 | 新类目 = 显式升级信号；未升级的内核直接拒绝（fail-closed） | 老内核拒绝新 vhost（同样 fail-closed），但策略语义已悄悄变化 |
| 代码量 | 一个「v1 + 唯一固定 include」的包装校验器 | 改 v1 解析器 + 重跑全部 v1 用例 |

`nginx.vhost.v2` 的实现形状：先做**唯一固定 include 的提取与结构校验**（必须是 `server` 块的直接子级、深度 1、恰好一次、三个 token 逐字等于 `include` / `/etc/nginx/conf.d/kore-waf-*.inc` / `;`），把该行替换为空行后**委托 `ValidateNginxVHostFragment`**——v1 仍是其余全部规则的唯一真源。

**覆盖范围披露**：P1 只覆盖 **site 渲染的 server 块**。手写 vhost、非 site 管理的 server、以及 `nginx.conf` 自带 default server 不在覆盖内（它们没有那行 include）。这与 P0 CC 的 http 级全站覆盖不同，必须在 UI/文档写明。

### 3.3 `nginx.waf.v2`（http 声明面）：只允许受限 `map`

**文件形状（canonical，逐字节可复现）**：

```nginx
# kore-waf-p1-maps v1 - generated by kore-plugin-waf (nginx.waf.v2); do not edit
map $http_user_agent $kore_waf_ua_block {
    default 0;
    ~*sqlmap 1;
    ~*nikto 1;
}
map $request_uri $kore_waf_scan_block {
    default 0;
    ~*^/\.git/ 1;
    ~*^/wp-admin/ 1;
}
```

| 约束 | 值 |
| --- | --- |
| 块数 | 1..4 个 `map`，无其它指令 |
| 源变量 | `$http_user_agent` / `$http_referer` / `$request_uri`（白名单，逐字） |
| 目标变量 | `^kore_waf_[a-z0-9_]{1,32}$`；同文件内唯一；不得与 nginx 内建变量同名（前缀天然隔离） |
| 值 | 只允许字面量 `0` / `1`；`default 0;` 必须存在且恰好一次、必须是第一条 |
| 条目 | 只允许 `~*<pattern> 1;`；每个 map ≥1 条 pattern（否则该 map 无意义） |
| map 标志 | 禁止 `hostnames` / `volatile` / `include` / 其它任何标志（T6/T7 证明 nginx 接受，必须由策略拒绝） |
| 条目总数 | ≤128（跨所有 map） |
| 变量名长度 | ≤32 |

**`map` 为什么安全**：它在 master 解析期构建 hash/list，不做 I/O、不建共享内存、不加载代码；运行期在 worker 内按请求求值，只读父进程内存（COW）。唯一文件面是 `include` 子指令 → 显式拒绝（§4.3）。

### 3.4 `nginx.waf.server.v1`（server 执行面）：`valid_referers` + `if/return`

**文件形状（canonical）**：

```nginx
# kore-waf-p1-server v1 - generated by kore-plugin-waf (nginx.waf.server.v1); do not edit
valid_referers none blocked server_names *.example.com example.com;
if ($kore_waf_ua_block) {
    return 403;
}
if ($kore_waf_scan_block) {
    return 444;
}
if ($invalid_referer) {
    return 403;
}
```

| 约束 | 值 |
| --- | --- |
| 指令集 | 仅 `valid_referers`（0..1 条）与 `if`（1..8 个）；无其它指令 |
| `if` 形态 | 固定三行：`if ($<var>) {` / 4 空格 `return <403|444>;` / 列 0 `}`；一条 if 一个块 |
| `if` 条件 | **裸变量**，只允许 `$kore_waf_*`（形状同上）或 `$invalid_referer`；禁止 `=` `!=` `~` `~*` `!~`、禁止字面量、禁止括号运算、禁止 `-f`/`-e` 等文件测试（nginx 接受更宽形态，T10 已证 `if ($http_user_agent ~* ^sqlmap)` 合法，必须由策略拒绝） |
| `if` 体 | 恰好一条 `return`，状态只允许 `403` / `444`；**禁止 URL / 文本参数**（`return 301 http://...` 是开放重定向面；`return 200 "..."` 是反射面） |
| 禁止体指令 | `rewrite` / `set` / `break` / `add_header` / `try_files` / `proxy_pass` / 任何嵌套块（T11 证明 nginx 接受 `if { rewrite ... }`，必须由策略拒绝） |
| 嵌套 | `if` 不得嵌套（nginx 本身也拒绝，T8；策略仍显式拒，错误更清楚） |
| 变量唯一 | 同一变量至多一个 if；`$invalid_referer` 至多一个，且必须与 `valid_referers` 同文件出现（配对） |
| 总数 | 指令数 ≤9；变量名 ≤32；单行 ≤512 字符 |

**`if` 上下文约束（为什么只能这样）**：

- `if` 只在 `server` / `location` 合法（F2/F3）。本文件被 site include 在 **server 块内部**，所以片段里的 `if` 就是 server 级 `if`。
- server 级 `if` 处于 **server rewrite 阶段、location 选择之前**；`return` 会短路所有 location。这意味着：规则对**该 server 的全部请求**生效（含所有 location），且**无法被 location 里的配置撤销**。这是「全站生效」语义，也意味着 ACME 路径豁免在 P1 不可用（§4.6 残余风险）。
- 条件只测布尔变量，把「匹配」与「动作」彻底解耦：所有攻击者数据在 `map` 里被消化成 `0/1`，`if` 看到的只有两个常量。

### 3.5 `map` 键值文法与正则受限集（K-RE）

**条目文法**：`default 0;` 或 `~*<PATTERN> 1;`（大小写不敏感前缀/子串匹配）。

**K-RE 语法（线性时间子集，逐条可判定）**：

| 编号 | 规则 |
| --- | --- |
| K-01 | 只允许 ASCII 可打印字符；**禁止空白**（因此 pattern 是单 token，不需要引号）；禁止 `"` `'` `#` `;` `{` `}` |
| K-02 | 可选的首字符 `^`（锚定）；其余位置不得出现 `^` |
| K-03 | 字面字符集：除正则元字符外的可打印 ASCII；元字符 `. ^ $ | ? * + ( ) [ ] { } \` 必须以 `\` 转义后才算字面量 |
| K-04 | 转义白名单：只允许 `\. \^ \$ \| \? \* \+ \( \) \[ \] \{ \} \\`；其它 `\x` 一律拒绝 |
| K-05 | 至多一个未转义的 `.*`；不得有其它量词（`+` `?` `{m,n}`）、不得有分组、字符类、交替、反向引用、前后瞻、内联标志 |
| K-06 | 长度 ≤128 字节；无 `^` 的 pattern ≤8 条（其余必须有 `^`）；每条 pattern 的连续字面量长度 ≥4 |
| K-07 | 同一 map 内 pattern 不得重复；同一文件内不得重复定义目标变量 |
| K-08 | 语义固定：有 `^` = 锚定字面前缀（可带一个 `.*` 后再跟字面量）；无 `^` = 字面子串扫描（可带一个 `.*`） |

K-RE 的匹配复杂度：字面扫描/锚定前缀 + 至多一个 `.*`，**没有任何回溯结构**，PCRE 执行时间为 O(输入长度)；不存在灾难性回溯（§4.5）。

**UA pattern 的实际限制**：因禁止空白，UA 规则必须匹配**无空白的特征 token**（`sqlmap` / `nikto` / `Nmap` / `masscan` 等）。这是刻意的取舍：换来「pattern 是单 token、不需要引号解析」，把校验器与 nginx 词法的差异面压到最小。带空格的整段 UA 前缀（`^Mozilla/5.0 (compatible; Nmap`）**不支持**，属已披露限制，不是缺陷。

### 3.6 Referer 写法（防盗链）

| 约束 | 值 |
| --- | --- |
| 指令 | `valid_referers [none] [blocked] [server_names] <domain>...;`，至多 1 条 |
| 关键字顺序 | 固定 `none` → `blocked` → `server_names` → 域名；关键字各至多一次 |
| 域名 | 主机名形（文法见下方代码块），或 `*.` + 同形状；全小写 ASCII |
| 禁止 | `~` 正则形式（T9 证明 nginx 接受）、裸 `*`、IP、端口、scheme、路径、引号、变量 |
| 数量 | ≤32 个域名；去重；至少一个有效参数 |
| 配对 | 出现 `$invalid_referer` 的 if 时必须有 `valid_referers`；反之 `valid_referers` 存在时必须有且仅有一个 `$invalid_referer` 的 if（否则指令无消费者，属生成器 bug） |
| 语义 | `none` = 允许无 Referer；`blocked` = 允许 Referer 存在但非合法 URL（隐私浏览器/代理剥离）；两者默认开启，UI 可关 |

主机名文法（全小写 ASCII，标签 1..63 字符、不以 `-` 开头/结尾、至少两级）：

```text
^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$
```

**为什么 Referer 安全**：`valid_referers` 只解析 Referer 的 host 部分并设置 `$invalid_referer`（`1`/空），**不把 Referer 写回任何响应或指令参数**；`if` 只测这个布尔。没有 `return` 带 URL，因此不存在「用 Referer 拼跳转」的开放重定向/响应拆分面。

### 3.7 拒绝集（四类，逐条给理由）

**(a) 危险指令族（显式 deny，带理由）**

| 指令 / 族 | 理由 |
| --- | --- |
| `include` | 在 master 解析期读取任意 root 可读文件；`map` 的 `include` 子指令同样（T6 证明 nginx 接受）；本设计用**固定字面 include**（site v2）替代任意 include |
| `load_module` | dlopen 任意 `.so`，等于向 root 进程注入代码 |
| `perl*` / `lua_*` / `js_*` | 在 root master/worker 内执行代码 |
| `access_log` / `error_log` / `log_format` | root 打开/创建任意文件（ADR-0052 §2 实测可写 `/etc/cron.d`、`/etc/ld.so.preload`） |
| `dav_*` / `*_temp_path` / `proxy_cache_path` | worker 任意写盘 / 给 root 指定任意可写目录 |
| `proxy_*` / `fastcgi_*` / `uwsgi_*` / `scgi_*` / `grpc_*` / `upstream` | 改变请求去向，扩大 SSRF/后端形状面 |
| `listen` / `server` / `server_name` / `location` / `upstream` | 改变 server 结构、抢占默认站点、覆盖 site 路由 |
| `allow` / `deny` / `satisfy` / `auth_*` / `auth_request` | IP/认证放行面；本 ADR **不提供任何 allowlist 旁路** |
| `rewrite` / `set` / `break` / `return <URL>` / `try_files` | URI 改写/变量计算/开放重定向面（P1 只需要固定状态返回） |
| `root` / `alias` / `ssl_*` / `error_page` / `ssi` / `sub_filter` / `mirror` / `slice` / `internal` / `limit_except` | 文件路径、证书私钥、响应改写、内部重定向等与 P1 无关的副作用面 |
| `limit_req*` / `limit_conn*` | 属 P0 的 `nginx.waf.v1` 单一职责；混入 v2 会让共享内存面重新进入 P1 |
| `geo` | 见 §4.3：P1 无 IP 地理/网段需求，且 `include`/`proxy`/`ranges` 子面是额外的文件读与可伪造头信任；若未来需要另开 ADR |

**(b) 注入/编码面（两种策略都拒）**

引号 `"` `'`；反斜杠续行（K-RE 转义白名单之外）；行内 `#`；一行多条 `;`；`{` `}` 出现在块结构之外；`$` 出现在非白名单位置；`%`；NUL；CR（显式拒绝，不静默归一，沿用 ADR-0062 I-06 口径）；控制字符；DEL；token 内 Tab；非 ASCII（注释行允许 UTF-8 marker）；`\r\n` 分行的块结构。

**(c) 嵌套/结构面**

除 canonical `map { ... }` / `if (...) { ... }` 之外的任何块；嵌套 `if`；`if` 出现在 `map` 内；`map` 出现在 server.v1 内（T8 实测 `[emerg] "map" directive is not allowed here`）；块未闭合 / 多余 `}`；`}` 后还有指令；`if` 头与 `}` 不在规范行。

**(d) 正则复杂度面（K-RE 之外的构造一律拒）**

反向引用（`\1`..`\9`、`\k<`）；前后瞻（`(?=` `(?!` `(?<=` `(?<!`）；原子组 `(?>`；条件 `(?(...)` ；递归 `(?R`；命名组 `(?P`；内联标志 `(?i)`；字符类 `[...]`；量词 `{m,n}` / `+` / `?`；交替 `|`；锚点 `$`；一个以上 `.*`；pattern >128 字节；无锚定 pattern >8 条；连续字面量 <4。

### 3.8 体积与计数上限（含推导）

| 项 | 上限 | 推导 |
| --- | --- | --- |
| 声明文件 | 32 KiB | 128 条 pattern × ~160B ≈ 20 KiB + 结构余量；与 P0 同类目上限一致 |
| 执行文件 | 8 KiB | 8 个 if × ~50B + referer 行 ≤ ~1 KiB；8 KiB 有 8 倍余量 |
| map 数 | 4 | 三类源变量 + 1 个扩展位 |
| 条目总数 | 128 | 见下 |
| 无锚定 pattern | 8 | 无锚定是唯一「扫完整个输入」的形态；8 × 8 KiB = 64 KiB 最坏字节比较/请求 |
| 每 pattern | 128 B | 单 token、单行限制内；PCRE 编译内存有界 |
| if 块 | 8 | 三条规则 + 余量；每个 if 一次布尔判断 |
| referer 域名 | 32 | 覆盖典型多域名站点；`valid_referers` 列表是线性匹配 |

**每请求最坏成本**：锚定 pattern（≤120 条）首字节即失配，成本近似 O(1)；无锚定 ≤8 条 × 输入 ≤8 KiB = 64 KiB 字节扫描。按 PCRE 字面搜索 ~GB/s 量级，最坏约几十微秒；这是**有界**成本，不是零成本（§4.5 披露）。

### 3.9 与 `nginx -t` / `-T` 的关系：四道门

| 门 | 时机 | 判据 | 失败动作 |
| --- | --- | --- | --- |
| 1 内容门 | 写盘前（纯文本） | `nginx.waf.v2` / `nginx.waf.server.v1` / `nginx.vhost.v2` 校验器 | 拒绝写盘，`E_BAD_CONTENT`，带行号 |
| 2 语法门 | 两文件写完后 | `nginx -t` exit 0 | 按备份还原两文件 → 再 `-t` → **不 reload** → `E_UPSTREAM` + 原文 |
| 3 生效性 + 唯一性 + 覆盖度门 | `-t` 通过后 | `nginx -T`：① 两个 marker 都在 dump；② 每个 `$kore_waf_*` 的 `map` 定义在 dump 中**恰好 1 次**；③ `.inc` 的 dump 段数 == site vhost 的 `server {` 块数 | 还原两文件 → 再 `-t` → **不 reload** → `E_CONFLICT`（重复变量）/`E_UNSUPPORTED`（site 未升级/未重渲染） |
| 4 重载门 | 1–3 全绿后 | `nginx -s reload` exit 0 | 不静默：还原两文件 + `-t` 复核 → 报 `E_UPSTREAM`（旧 worker 继续按旧配置服务） |

> **2026-12-01 口径注（§15 更正，以本注为准；上表原文保留作历史证据）**：上表门 3 ③ 的「`.inc` 的 dump 段数」不成立——`nginx -T` 对同一被 include 文件只输出 1 段（§15.1）。覆盖度改为：**site 管理的 vhost（`kore-site-*.conf`）段内 `include .../kore-waf-*.inc;` 行数 == 这些 vhost 的 `server {` 块数**；`.inc` 文件段数仅作辅助字段 `coverage.inc_sections`，不参与 `matched` 判据；手写 vhost（非 `kore-site-*.conf`）的 include 不计入。

**为什么第 3 道门必须加两项 P0 没有的检查**：

1. **唯一性**：nginx 接受重复 `map` 变量且后者覆盖前者（T12：`-t` exit 0、dump 2 条定义、运行时 `sqlmap` 返回 200 = 我们的规则被覆盖）。只查 marker 会误报「已生效」。
2. **覆盖度**：`marker ≥1` 只证明「至少一个 server 引入了执行面」。若 site 升级后只重渲染了部分 vhost，其余 server 不执行规则——防护部分生效但不报错。用 dump 里 site vhost 段的 `server {` 计数做交叉校验，把「部分生效」变成显式失败。

**`nginx -t` 不是安全门**（沿用 ADR-0052 §3.3 的硬否证）：它只证明能解析，不证明内容安全、不证明被 include、不证明未被覆盖。安全边界只在第 1 道门。

### 3.10 回滚与状态一致性

**启用（两文件事务，顺序固定）**：

1. 读旧内容（内核写前备份负责落盘，`changes.jsonl` 记 `file.restore`/`file.remove`）。
2. 写声明文件（http，先写——只写它时是**惰性**的，没有 if 消费，不会改变流量）。
3. 写执行文件（server）。
4. 依次过 §3.9 的 2/3/4 门；任一门失败：按「执行文件 → 声明文件」逆序还原 → `nginx -t` 复核 → **不 reload** → 结构化报错。

**关闭（顺序与启用相反）**：先删执行文件（停止拦截）→ 再删声明文件（避免未定义变量）→ `-t` → `-T` 复核两 marker 均为 0 → reload。

**崩溃/半写状态**：

| 状态 | 后果 | 处置 |
| --- | --- | --- |
| 只有声明文件 | 惰性（map 已定义但无 if 消费）；流量不变 | status 报 `pair=incomplete` 且 `enabled=false`；下次 enable/disable 先清理 |
| 只有执行文件 | `nginx -t` 会因未定义变量失败（T7 实测 `unknown variable`）——这是**显式坏**，不是静默 | status 报 `E_CONFLICT`/`config_invalid=true` + 修复提示；disable 删除执行文件即恢复 |
| 两文件都在但 dump 覆盖度不足 | 部分 vhost 不受保护 | §3.9 第 3 门拦截；status 报 `coverage` 明细 |

**结果字段语义（吸取 P0 E2E 的 P2-2/P2-3）**：不再用单一 `rolled_back` 混表「回滚动作是否完成」与「回滚后配置是否合法」，改为三个字段：`reverted`（回滚动作完成）、`config_valid`（回滚后 `-t` 通过）、`verified`（四道门全绿）。`reload` 后旧 worker 排空窗口（P0 E2E 实测约 80ms）继续在文档披露，不当作失败。

### 3.11 测试与 fuzz 计划

| 层 | 内容 | 验收 |
| --- | --- | --- |
| 策略单测 | 附录 A/B 的 R2-* / RS-* 编号逐条表驱动；每个拒绝项一个用例，错误信息必须带行号与理由 | 覆盖率 = 被断言编号 / 总编号 = 100% |
| 语法反例矩阵 | 注入（引号/续行/行内 `#`/双 `;`/`{}`/`$`/`%`/NUL/CR/非 ASCII）、嵌套、正则炸弹（`(a+)+`、`\1`、`(?=`、`{1,100000}`、`|`、`[...]`）、超限（127/129 条、129B pattern、9 个 if、33 个域名） | 全部拒绝，且不 panic |
| fuzz | `FuzzValidateNginxWAFV2Decl` / `FuzzValidateNginxWAFServer` / `FuzzValidateNginxVHostV2`；属性：不 panic、accepted ⇒ 输出可被 canonical 语法重解析、accepted ⇒ 容器内 `nginx -t` exit 0（CI 批量，不放 fuzz 循环内） | 夜间 `-fuzztime=60s` + 种子语料入库 |
| 差分测试 | 用同一批 accepted 片段在 `nginx:alpine` 容器跑 `-t`，与校验器结论对比（accepted 必须 `-t` 过；rejected 不要求 `-t` 失败） | CI 容器 job，零差异 |
| 跨文件/门控测试 | 未定义变量（期望 `-t` 失败 → 门 2 回滚）、重复 map 变量（期望门 3 `E_CONFLICT`）、移除 site include（期望门 3 `E_UNSUPPORTED`）、只重渲染部分 vhost（期望覆盖度门失败）、坏配置注入（期望回滚 + 不 reload） | E2E 隔离容器/VM 上真跑 |
| 回滚测试 | 两文件各注入坏内容；模拟半写；模拟 reload 失败 | 还原后 `-t` exit 0、`-T` 无残留 marker、`changes.jsonl` 有对应 `file.restore` |
| 性能 | `nginx -t` 在满配片段（128 pattern / 8 if / 32 域名）下的耗时；容器内 `wrk`/`ab` 对比开启前后 P50/P99 | 记录基线；P99 增量在可解释范围内（不设拍脑袋阈值） |

## 4. 安全论证（逐条）

### 4.1 为什么这组指令不产生 root 进程副作用

**判据**：「root 进程副作用」= 下列任一机制被触发。逐指令对照：

| 机制 | `map` | `if` + `return 403/444` | `valid_referers` | 对照：被拒指令 |
| --- | --- | --- | --- | --- |
| 文件系统 open/read/write/unlink/rename/mkdir | **无**（唯一文件面 `include` 已拒） | 无 | 无 | `include`、`access_log`/`error_log`、`dav_*`、`*_temp_path`、`proxy_cache_path`、`ssl_certificate_key` |
| 动态代码加载 / 内嵌解释器 | 无 | 无 | 无 | `load_module`、`perl*`、`lua_*`、`js_*` |
| 网络 bind/listen/connect | 无 | 无 | 无 | `listen`、`upstream`、`proxy_pass`、`resolver` |
| 进程身份/生命周期（setuid/daemon/pid/signal） | 无 | 无 | 无 | `user`、`worker_processes`、`daemon`、`pid`、`master_process` |
| 共享内存 / 跨 worker 可变状态 | **无**（master 堆 + fork COW，只读） | 无 | 无 | `limit_req_zone`、`limit_conn_zone`、`lua_shared_dict`、`proxy_cache_path` |
| 配置期无界 CPU/内存 | 有界（≤4 map / ≤128 条 / ≤128B，PCRE 编译一次性） | 有界（≤8 块） | 有界（≤32 域名） | `log_format` 任意模板、`map` 的 `include` 读大文件 |
| 请求期无界 CPU | 有界（K-RE 线性 + 输入 8 KiB 上限） | 有界（一次布尔判断） | 有界（Referer host 线性解析） | 无约束 PCRE（`~` 形式）、`rewrite` 循环 |

**逐指令说明**：

- `map`：解析期在 master 内存建 hash/list；不打开文件、不建 SHM、不编译之外无副作用；worker 通过 fork 继承，只读。**唯一文件面是 `include` 子指令，已显式拒绝**。
- `if`：解析期生成一个「伪 location」配置；运行期只做表达式求值。限制为裸布尔 + `return` 后，运行期动作只有「以固定状态终止请求」，无文件、无网络、无进程操作。
- `return 403` / `return 444`：只写响应状态 / 关闭连接；`444` 是 nginx 特有「不回包直接关连接」，不会触发上游或磁盘。
- `valid_referers`：解析期建域名列表；运行期只解析 `$http_referer` 的 host 并置 `$invalid_referer`，不产生输出。

**结论**：本设计没有引入任何「root 身份可触发的 I/O / 代码执行 / 共享内存 / 进程控制」指令；它把 P1 的全部能力约束在「配置期有界内存 + 请求期有界 CPU + 固定状态码」三类。

### 4.2 `if` 上下文限制（为什么这样限）

1. **上下文必须合法**：`if` 只在 server/location（F2）。因此执行面文件必须被 site include 在 `server {}` 内；把它放回 conf.d 会 `-t` 失败（显式坏，不是静默绕过）。
2. **位置决定语义**：server 级 `if` 在 rewrite 阶段、location 之前执行，`return` 短路一切 location → 规则对该 server 全量生效且不可被 location 撤销。这既是「全站生效」的产品语义，也是「ACME 路径无法豁免」的原因（§4.6）。
3. **禁止嵌套**：nginx 自身拒绝（T8），策略再拒一次是为了给出可读错误，并防止未来 nginx 语义变化时静默接受。
4. **禁止体指令**：nginx 接受 `if { rewrite ... }`（T11），但 `rewrite` 会引入 URI 改写、循环、与 site 伪静态互相干扰的面；P1 只需要「拒绝」，不需要「改写」。
5. **禁止条件运算**：`if ($http_user_agent ~ ...)` 会把攻击者数据直接送进每请求正则（T10 证明 nginx 接受），既扩大正则 DoS 面，也让 `if` 的语义随 nginx 版本变化；把匹配全部收进 `map`，`if` 只测布尔，语义面最小。
6. **禁止 `return <URL>` / `<text>`**：URL 形式可用变量拼出开放重定向；文本形式会把内容反射给客户端。只留 `403`/`444` 两个无参数状态。

### 4.3 `map` / `geo` 的共享内存与 root 副作用面

- **`map` 与 `geo` 都不用共享内存**。它们与 `limit_req_zone` / `limit_conn_zone` / `lua_shared_dict` / `proxy_cache_path` 是不同机制：后四者在 master 建 SHM 段（或磁盘目录），前者只在配置内存建表。`map` 的输出是每请求变量，worker 只读继承。
- **`geo` 仍被拒**，理由不是 SHM，而是：① `include` 子指令在 master 读任意文件（与 `map` 同罪）；② `proxy` 让判定依赖 `X-Forwarded-For` 等**可伪造头**，把「基于来源地址」变成「基于攻击者自报」；③ `ranges` / 大 CIDR 表带来额外的配置期内存与匹配成本；④ **P1 没有 IP 地理/网段需求**——三条规则分别用 UA、URI、Referer，不需要 geo。未来若要做「按国家/网段」规则，另开 ADR 单独论证。
- **共享内存面的正面对照**：P0 的 `limit_req_zone` 是**有界**（≤16m）SHM；P1 完全不碰 SHM，所以 P1 的启用/停用不会改变 nginx 的 SHM 布局，也不会与 P0 的 zone 名冲突（变量/zone 命名空间分离）。

### 4.4 UA / Referer 注入 `return` / `rewrite` 的风险

**威胁链**：攻击者控制 `User-Agent` / `Referer` → 若这些值进入指令参数 → 配置注入（不可能，配置是静态文本）、响应拆分（nginx 已过滤头值中的 CR/LF）、开放重定向（`return 302 http://$http_host...`）、日志注入（`log_format` 已拒）。

**结构消除**（不是「过滤」而是「不构造」）：

1. 配置是**生成期静态文本**：pattern / 域名 / 变量名全部来自用户设置并经第 1 道门校验；请求头永远不参与配置文本生成。
2. `map` 是唯一接触请求头的指令，它把任意输入折叠为 `0`/`1` 两个常量。
3. `if` 只接受裸布尔变量；`return` 只接受字面状态码——**没有字符串拼接点**，因此不存在「UA 注入到 return/rewrite」的路径。
4. 没有任何 `rewrite` / `set` / `return <URL>`，所以不存在用请求头拼跳转目标的可能。

**残余**：请求头仍会进入 PCRE 匹配（`map`）。这是有界输入 + 线性 pattern（§4.5），不构成注入面。UA 黑名单本身是**纵深防御**，不是访问控制边界：非 ASCII 或构造过的 UA 不匹配即放行，这是 blocklist 的固有语义，已披露。

### 4.5 正则 DoS

**攻击**：构造让 pattern 灾难性回溯的输入；或高频请求放大每请求匹配成本。

**结构性防御**：

1. **K-RE 没有回溯结构**：无反向引用、无前后瞻、无嵌套量词、无交替、字符类、最多一个 `.*`。PCRE 对「字面量 + 可选单个 `.*`」的匹配是线性的；**灾难性回溯在本语法下不可构造**，不是「概率低」。
2. **输入有界**：nginx 对请求行/单个头有缓冲区上限（默认 8 KiB 量级）；pattern 只匹配 UA / Referer / request_uri 三者。
3. **数量有界**：≤128 条，其中无锚定 ≤8；最坏每请求 ≤64 KiB 字节扫描。
4. **编译有界**：≤128×128B ≈ 16 KiB PCRE，发生在 reload 时（master），毫秒级。
5. **无 `if` 内联正则**：正则只出现在 `map`，且只在变量被 `if` 消费时求值——每请求一次，不会因 location 嵌套重复求值。

**残余（披露，不宣称零成本）**：满配规则 + 高 RPS 下仍有可测量的 CPU 成本；若线上发现某条 pattern 造成热点，只能通过「它必须是字面量」这一事实定位（不存在复杂表达式），并调小数量/长度上限——改上限属协议变更，须复审。

### 4.6 其他安全属性与已知盲区

| 属性 | 说明 |
| --- | --- |
| Fail-closed | 策略拒绝、`-t` 失败、dump 检查失败、reload 失败 → 回滚 + 不静默；「写了但没生效」「部分生效」都有门拦截 |
| 最小权限 | 仍走内核 `file_write`（root broker + 审计 + 备份），插件不直接写 `/etc`；不新增 root 命令形状 |
| 审计 | 沿用 ADR-0028 §4：只记 `path`/`size`/`mode`/`sha256`/`previous_sha256`/`backup_path`，不存正文；每次 apply 产生两条写记录 |
| Host 头绕过 | 规则**不以 `$host` 为键**，Host 伪造不能选择/关闭规则；规则是全局的 |
| 覆盖盲区 | 只覆盖 site 渲染的 server（含跳转 server）。手写 vhost、非 site 管理的 server、`nginx.conf` 自带 default server 不受保护；UI 与文档必须写明 |
| ACME 误伤 | server 级 `return` 先于 location，**无法按 `/.well-known/acme-challenge/` 豁免**；UA/URI 规则若命中 CA 验证器或该路径会阻断签发。缓解：默认规则集不含 ACME 路径；UI 警告；失败可一键关闭（与 P0 R3 同口径） |
| 误伤合法流量 | UA 黑名单按 token 匹配，可能命中合法客户端（如 `python-requests`）；referer 白名单是**全局**域名列表（不支持按站点差异化）；均需 UI 明示 + 一键关闭 |
| 全局语义 | P1 与 P0 CC 一样是**全站**规则：一个站点的设置影响所有 site vhost。按站点差异化需要 per-server include（site 按域名 include 具体文件），属后续 ADR |
| 不给万能 allowlist | 无 `allow`/`deny`/`satisfy`、无 IP 信任旁路、无「命中即放行」分支；`valid_referers` 只是防盗链的**范围收窄**，不影响 UA/扫描两条独立 `if` |

## 5. 边界（本 ADR 不触碰）

| 对象 | 结论 | 依据 |
| --- | --- | --- |
| `nginx.waf.v1` / `nginx.waf.conf.d` / P0 CC 链路 | **不改**：v1 策略、类目、片段、三道门、E2E 行为一行不动 | ADR-0062 §3–§4 |
| `nginx.vhost.v1` / `nginx.conf.d` | **不改**：site 旧类目与旧策略保持可写、旧 vhost 继续合法 | ADR-0052 §7#2 |
| ADR-0022 root 命令形状 | **不改**：只用既有 `nginx -t` / `-T` / `-s reload` | `pkg/pluginapi/rootpolicy.go` |
| ADR-0028 §3 白名单目录表 | **不改**：三个新类目的 `Dir` 都是已批准的 `/etc/nginx/conf.d/`；§11 只追加类目与策略索引（由实现卡 append） | 本 ADR §3.1 |
| ADR-0023 §3.5 | **不改**：仍是豁免 #3「用户批准的宿主变更」，`changes.jsonl` 可回滚；不新增路径/用户/unit | ADR-0023 §3.5 |
| site 代码 / waf 代码 | **本 ADR 不实现**：只给契约与验收；实现卡另开 | 任务卡 task-42 |
| ModSecurity / Coraza / Naxsi | **不在本 ADR**：引擎规则语义 `nginx -t` 看不见，属另一决策 | DESIGN-L7-CC §2 D 已否 |

## 6. 被否项（汇总，含理由）

1. **B：扩 `nginx.waf.v1`** —— 上下文不合法（`if` 在 http 非法），且污染 P0 已 accepted 接受面。
2. **C：只做 nft / 不做** —— nft 看不见 UA/Referer/URI；作为主案否决，仅保留降级路径。
3. **新目录 `/etc/nginx/kore-waf.d/`** —— 内核 `filewrite` 无 mkdir、父目录必须存在；要做就得改 ADR-0028 的写原语。
4. **改 `nginx.vhost.v1` 允许固定 include** —— 原地放宽已 accepted 策略，与 B 同构。
5. **site 渲染规则（C4）** —— 职责颠倒、规则变更要重渲染 vhost、两插件共享配置面。
6. **每域名一个 glob 文件（C1）/ 占位文件覆盖（C2）** —— 跨域串规则 / 双 owner；DESIGN-L7-CC §4.2 已否。
7. **WAF 写 `server{}` 块抢占 vhost** —— 重复 `server_name`、劫持站点、与 site 抢默认站点。
8. **`if` 内联正则 / 条件运算** —— 攻击者数据进每请求正则、语义随版本漂移。
9. **`if` 体内 `rewrite` / `set` / `return <URL>` / `return <text>`** —— URI 改写、开放重定向、反射面。
10. **`map` 的 `include` / `hostnames` / `volatile`** —— 任意文件读 / 匹配语义变化 / 强制每请求重算。
11. **`geo`** —— 无 P1 需求；`include`/`proxy`/`ranges` 三个额外面。
12. **`valid_referers` 的 `~` 正则形式、裸 `*`、IP、端口、scheme** —— 正则 DoS 与匹配面扩大。
13. **UTF-8 / 引号 / 转义自由的正则** —— 校验器与 nginx 词法差异面；K-RE 只留单 token 字面量。
14. **IP allowlist / `allow`/`deny`/`satisfy` / 「可信来源跳过」** —— 万能 allowlist，本 ADR 明确不提供。
15. **`location` 块** —— site 拥有路由；WAF 插入 location 会遮蔽/改变站点行为（`^~` 还会跳过 site 的正则 location）。
16. **按站点差异化规则** —— 需要 per-server include 或 `$host` 键；前者 site 契约更重，后者有 Host 伪造/覆盖语义问题，另开 ADR。

## 7. 复审条件

1. **site 契约未获 lead 裁决，或 site 拒绝 `nginx.vhost.v2`** → 本 ADR 不转 accepted，P1 不交付（降级为 C，只保留 P0 CC + nft）。
2. 新增任何指令、放宽 K-RE 语法、放宽任何上限、允许 `location` / `geo` / `rewrite` / `include`（v2 或 server.v1 内）→ 必须新开 ADR 复审，不得由实现者自选。
3. `nginx.vhost.v2` 若需要比「唯一固定 include」更宽的权限 → 退回，本 ADR 不扩。
4. 发现校验器与 nginx 实际解析差一（红队 / fuzz / 差分测试命中）→ 立即 fail-closed 收紧并重审。
5. nginx 版本行为变化（`if` 语义、重复 `map` 覆盖顺序、glob include 语义）→ 重跑 §9 认证；任一事实翻转即重审。
6. 出现「写了但没生效」「部分 vhost 生效」的线上案例 → 检查第 3 道门是否覆盖该形态，补门禁而不是补文档。
7. 若 P1 规则造成可复现的业务误伤（ACME / 健康检查 / 合法 UA）→ 先评估「按路径/按站点豁免」是否需要 per-server include（新 ADR），不得在 v2 里加 `location` 绕过。

## 8. 实施拆分（后续卡，本 ADR 不实现）

| 卡 | 仓 | 内容 | 前置 |
| --- | --- | --- | --- |
| P1-K1 | kore | 三个类目 + 三个策略常量 + `ValidateNginxWAFV2Fragment` / `ValidateNginxWAFServerFragment` / `ValidateNginxVHostV2Fragment` + 表驱动单测 + fuzz；`docs/PLUGIN-PROTOCOL.md` §3.1.3.2 同步；ADR-0028 §11 append | 本 ADR accepted |
| P1-K2 | kore | `nginx.vhost.v2` 的委托实现（固定 include 提取 + v1 委托）+ 用例；核内 `AllowedPrefixes` 复核（应无需改） | K1 |
| P1-S1 | kore-plugin-site | `renderVHost` 增加固定 include 行（位置：`server_name`/TLS 之后、`root` 之前、任何 `return` 之前）；切类目 `nginx.site.v2.conf.d`；升级后重渲染全部 vhost；版本 0.10.0 / `requires_kore >=0.1.15` | K1/K2 已发布 |
| P1-W1 | kore-plugin-waf | 两文件渲染 + 四道门 + 唯一性/覆盖度检查 + `status` 的 `pair/coverage` 字段 + `reverted/config_valid/verified` 结果字段 + 前端表单（全局语义、ACME/误伤警告、UA 无空白限制）；版本 0.8.0 / `requires_kore >=0.1.15` | S1 已发布 |
| P1-V1 | 独立 verifier | 隔离容器/VM E2E：UA/扫描/防盗链真生效、四道门负例、回滚、覆盖度、`-T` 复核；产物 `.agents/verify/waf-l7-p1-e2e.md` | W1 |

**发布顺序硬约束**：K1/K2（内核）→ S1（site）→ W1（waf）。顺序颠倒会得到「类目不存在」的 `E_INVALID` 或「策略不存在」的 fail-closed——不会静默，但用户体验差，文档须写明。

## 9. 承重认证（2026-11-30，一次性 `nginx:alpine` 1.31.9 容器）

> 本机无 nginx 二进制（`which nginx` 为空），按 ADR-0062 §7 先例用 Docker 一次性容器；不装宿主 nginx、不开 VM、不改宿主 `/etc`。容器用后即删。

| # | 场景 | 命令 / 输入 | 结果 | 认证什么 |
| --- | --- | --- | --- | --- |
| T1 | 正向组合 | `map`(http) + `if`/`valid_referers`(server) + server 内 glob include | `nginx -t` **exit 0**；正常 UA 200、`sqlmap` UA **403**、`/.git/config` **444**（curl exit 52/`000`）、恶意 Referer **403**、无 Referer **200**、白名单 Referer **200** | P1 三条规则可表达且真生效 |
| T2 | `if` 放 http | `if (...) { return 403; }` 写进 conf.d | **exit 1**：`[emerg] "if" directive is not allowed here` | 必须 server 上下文 |
| T3 | `valid_referers` 放 http | 写进 conf.d | **exit 1**：`[emerg] "valid_referers" directive is not allowed here` | 同上 |
| T4 | glob 零匹配 / 目录不存在 | `include /etc/nginx/empty.d/*.conf;`（空目录 / 不存在目录） | 两者 **exit 0** | 「未启用 P1」零副作用；bootstrap 安全 |
| T5 | 生效性门 | 移除 site include 后 `-t` / `-T` | `-t` **exit 0**；dump marker **0** | 只查 `-t` 会漏「写了没生效」；`-T` 是必要门 |
| T6 | `map` 内的 `include` | `map ... { include /tmp/t/mapinc.conf; default 0; }` | **exit 0**（接受） | 必须显式拒绝，否则是 master 任意文件读 |
| T7 | `map` 的 `hostnames` / `volatile` | 同上 | **exit 0**（接受） | 语义变化面，必须拒绝 |
| T8 | `geo` 的 `include` / `proxy` | http 级 `geo { include ...; proxy 127.0.0.1; }` | **exit 0**（接受） | 必须整体拒绝 geo |
| T9 | `valid_referers ~regex` | server 级 `valid_referers ~\.google\.;` | **exit 0**（接受） | 必须拒绝 `~` 形式 |
| T10 | `if` 内联正则 | `if ($http_user_agent ~* ^sqlmap) { return 403; }` | **exit 0**（接受） | 必须拒绝条件运算 |
| T11 | `if` 体内 `rewrite` | `if ($kore_waf_h) { rewrite ^ /blocked last; }` | **exit 0**（接受） | 必须拒绝体指令 |
| T12 | **重复 `map` 变量** | 两个文件各定义 `$kore_waf_dup` | `-t` **exit 0**；`-T` dump 2 条定义；运行时后者生效（`sqlmap` **200**） | **新发现**：`-t` 挡不住覆盖；必须加唯一性门 |
| T13 | `return 444` 语义 | `if (...) { return 444; }` | curl **exit 52 / code 000**（空回复） | 444 = 关连接，符合设计 |
| T14 | 匹配语义 | `~*^sqlmap` / `~*Nikto`（子串）；map 值为 `0` / `""` | `SQLMap/1.7` **403**、带空格 UA 的 `Nikto` 子串 **403**；`0` / 空串均为 false（200） | K-RE 的大小写/子串/布尔语义 |
| T15 | `.inc` 布局 | `.inc` 放 conf.d；`default.conf` 的 http include 为 `*.conf`；server 内 include `kore-waf-*.inc` | 无 `.inc` 时 `-t` **exit 0**；有 `.inc` 时 `-t` **exit 0** 且 UA 403；第二个 `.inc` 内的 `if` **不被 http 解析**（`-t` 仍 0）；dump 同时含 `.conf` 与 `.inc` | `.inc` 避开 http 自动 include，且能被 server include |

**容器内 nginx 版本**：`nginx/1.31.9`（`nginx:alpine`）。**边界**：单容器、单 server、单一客户端 IP；未覆盖多 vhost、HTTP/2、TLS、真机 systemd、非标准 include 布局。这些属 P1-V1 的验收范围。

## 10. 附录 A：`nginx.waf.v2` 可测规格（Phase 2 单测编号）

### 10.1 词法/结构（R2-LEX）

| 编号 | 规则 | 接受 | 拒绝 |
| --- | --- | --- | --- |
| R2-LEX-01 | UTF-8 / 大小 / NUL / 控制字由 `ValidateFileWriteContent` 公共前置负责 | — | 超限、NUL、控制字 |
| R2-LEX-02 | 按 `\n` 切行；**CR 显式拒绝**；空行仅允许出现在块之间；注释只允许首行 marker | marker + 块间空行 | 行内 `#`、块内空行、CRLF |
| R2-LEX-03 | 每指令一行；`;` 只在行尾且恰好一个；禁止引号 / 反斜杠续行（K-RE 转义除外）/ `%` / `{}`（块结构除外） | canonical 片段 | `map ... { default 0; }` 单行、`"x"`、`a\`、`%h` |
| R2-LEX-04 | 1..4 个 `map` 块；header 恰为 `map $<src> $<dst> {`；`}` 独占一行且列 0 | canonical | 缺 `{`、`}` 带缩进、5 个 map |
| R2-LEX-05 | 单 token ≤128 字符；单行 ≤512 字符 | — | 超长 |
| R2-LEX-06 | 只允许 `map`；其余一律拒（含 `DeniedNginxDirectives` 全集与前缀族） | `map` | `geo`、`if`、`limit_req`、`include`、`server` |
| R2-LEX-07 | 条目总数 ≤128 | 128 | 129 |
| R2-LEX-08 | 首行必须是 marker `# kore-waf-p1-maps v1 ...` | 有 | 无 / 位置错 |

### 10.2 `map` 语义（R2-MAP）

| 编号 | 规则 | 接受 | 拒绝 |
| --- | --- | --- | --- |
| R2-MAP-01 | 源变量 ∈ {`$http_user_agent`,`$http_referer`,`$request_uri`} | 三者 | `$http_host`、`$remote_addr`、`$invalid_referer` |
| R2-MAP-02 | 目标变量 `^kore_waf_[a-z0-9_]{1,32}$` | `$kore_waf_ua_block` | `$kore_var`、`$kore_waf_A`、超 32 |
| R2-MAP-03 | `default 0;` 恰好一次且第一条 | 有 | 缺失 / 重复 / 非首条 / `default 1` |
| R2-MAP-04 | 其余条目只允许 `~*<PATTERN> 1;` | `~*sqlmap 1;` | 精确匹配 `sqlmap 1;`、值非 1 |
| R2-MAP-05 | 目标变量同文件唯一 | 各不同 | 重复定义（含空 body） |
| R2-MAP-06 | 同一 map 内 pattern 去重 | — | 重复 |
| R2-MAP-07 | 禁止 `hostnames` / `volatile` / `include` / 其它标志 | 无 | 任一 |
| R2-MAP-08 | 每个 map ≥1 条 pattern | 有 | 只有 default |

### 10.3 正则（R2-RE）

| 编号 | 规则 | 接受 | 拒绝 |
| --- | --- | --- | --- |
| R2-RE-01 | ASCII 可打印、无空白、无引号/`#`/`;`/`{}` | `~*^/\.git/ 1;` | `~*^a b 1;`、`"x"` |
| R2-RE-02 | 可选首字符 `^`；至多一个 `.*` | `^sqlmap`、`^Mozilla.*Nmap`、`sqlmap` | `^a^b`、两个 `.*` |
| R2-RE-03 | 元字符必须转义；转义白名单限定 | `\.git`、`\(` | `\d`、`\x41`、裸 `.` 语义（会被当作任意字符，但仍允许？→ 见 R2-RE-04） | 
| R2-RE-04 | 禁止 `|` / `[]` / `{m,n}` / `+` / `?` / `$` / 分组 / 反向引用 / 前后瞻 / 内联标志 | 纯字面 + `.*` | `(a+)+`、`\1`、`(?=`、`[a-z]`、`a|b` |
| R2-RE-05 | 长度 ≤128；无 `^` 的 pattern ≤8 | — | 129 / 9 条无锚定 |
| R2-RE-06 | 连续字面量长度 ≥4 | `sqlmap`、`/\.git/` | `a`、`ab` |
| R2-RE-07 | pattern 全 ASCII；大小写折叠由 `~*` 承担 | — | 非 ASCII |
| R2-RE-08 | 只允许一个 `^` 且在首位 | `^/wp-admin/` | `/wp-^admin` |

> R2-RE-03/04 的边界：裸 `.` 是正则元字符（任意字符），本策略**不禁止**它，但它会破坏「字面量」语义；实现必须把 `.` 归入「元字符必须转义」——即裸 `.` 只有在作为 `.*` 的一部分时合法，单独出现必须写成 `\.`。这条在实现卡的用例里逐条钉死。

## 11. 附录 B：`nginx.waf.server.v1` 可测规格（RS-*）

| 编号 | 规则 | 接受 | 拒绝 |
| --- | --- | --- | --- |
| RS-LEX-01 | 公共前置同 R2-LEX-01 | — | — |
| RS-LEX-02 | CR 拒绝；空行只允许在块之间；注释只允许首行 marker | canonical | 行内 `#`、块内空行 |
| RS-LEX-03 | 指令数 ≤9；单行 ≤512；token ≤128 | — | 超限 |
| RS-LEX-04 | 只允许 `valid_referers` / `if` / `return`（`return` 只在 if 内） | canonical | 其它指令 |
| RS-LEX-05 | 首行 marker `# kore-waf-p1-server v1 ...` | 有 | 无 |
| RS-IF-01 | `if` 只在片段顶层（即 server 上下文），不嵌套、不在 `location` 内 | canonical | 嵌套 / `location` |
| RS-IF-02 | canonical 三行：`if ($<var>) {` / 4 空格 `return <状态>;` / 列 0 `}` | 见 §3.4 | 单行块、`{` 换行、缩进不符 |
| RS-IF-03 | 条件为裸变量：`$kore_waf_*` 或 `$invalid_referer` | canonical | `if ($a = 1)`、`if ($a ~ x)`、`if (!-e ...)` |
| RS-IF-04 | 状态只 403 / 444；无参数 | `return 403;` | `return 301 http://x;`、`return 200 "x";` |
| RS-IF-05 | if ≤8；变量不重复 | — | 9 个 / 重复变量 |
| RS-IF-06 | `$invalid_referer` ≤1 且必须与 `valid_referers` 配对 | 配对 | 单独出现 / 无 consumers |
| RS-REF-01 | `valid_referers` ≤1 条 | — | 2 条 |
| RS-REF-02 | 关键字顺序 `none blocked server_names`，各 ≤1 次 | canonical | 乱序、重复 |
| RS-REF-03 | 域名形状（§3.6）或 `*.` 前缀 | `*.example.com`、`example.com` | `*`、`*.`、`exa mple.com` |
| RS-REF-04 | 禁止 `~` 正则、IP、端口、scheme、路径、引号、变量 | — | `~\.google\.`、`1.2.3.4`、`http://x` |
| RS-REF-05 | ≤32 域名、去重、全小写 ASCII | — | 33 / 重复 / 大写 |
| RS-STR-01 | 至少 1 个 if（否则文件无意义） | 1..8 | 0 |
| RS-STR-02 | 无其它块、无未闭合 `}`、`}` 后无指令 | canonical | 多余 `}`、`}` 后指令 |

## 12. 附录 C：与 DESIGN-L7-CC §4.2 的差异登记

| DESIGN-L7-CC §4.2 | 本 ADR | 原因 |
| --- | --- | --- |
| C1「site 固定 include」只算了 site 改 `renderVHost` | 还要 `nginx.vhost.v2`（新类目/策略） | site 的 vhost 走 `file_write` + `nginx.vhost.v1`，而 v1 无条件拒 `include`（`nginxconf.go:96`），不换策略写不进去 |
| C1 用「新子目录 + glob」 | 改为 `.inc` 同目录 | 内核 `filewrite` 无 mkdir；新目录需扩写原语 |
| C4「site 渲染规则」 | 仍否决，但补了「固定 include」这个中间形态 | 固定 include 让 WAF 拥有规则内容，责任边界清晰 |
| P1 成本「取决于契约裁决」 | 明确为 3 个类目 + 3 个策略 + 2 个仓改动 + 1 个 E2E 卡 | 本次实测与代码核查后的真实成本 |

## 13. lead 裁决（2026-11-30）

> 本节为 **append-only** 追加：§0–§12 的设计正文（含 §2 选项对比、§6 被否项、§7 复审条件、§9 实测证据）一字未改；仅文首两行元信息把 `proposed` 更新为 `accepted` 并在本节记录裁决。原文中「待 lead 裁决」「本 ADR 不转 accepted」等状态性表述，自本节起以本节为准。

### 13.1 裁决

- **接受方案 A**：`nginx.waf.v2`（http 声明面，只允许受限 `map`）+ `nginx.waf.server.v1`（server 执行面，`valid_referers` + `if ($布尔) { return 403|444; }`）+ `nginx.vhost.v2`（site vhost：`v1` + 唯一固定 include）。
- **固定 include 契约**：site 在每个 `server {}` 内固定输出 `include /etc/nginx/conf.d/kore-waf-*.inc;`；位置在 `listen` / `server_name` / TLS 之后、`root` 之前，且**必须早于该 server 内任何 `return` / `rewrite`**；每个 vhost 文件恰好一次，无变量 / 引号 / 其它路径，glob 零匹配合法。
- **site 升级**：site 0.10.0 切到 `nginx.site.v2.conf.d` / `nginx.vhost.v2` 后**必须重渲染全部已管理 vhost**（旧 vhost 是 v1 内容、没有 include；只重渲染一部分会留下 P1 覆盖缺口）；重渲染后以 `nginx -t` + `nginx -T` 复核。
- **失败回退到 v1**：升级 / 重渲染任一步失败（类目或策略缺失、`nginx -t` 失败、覆盖度不足、写入失败），site **不得停留半升级态**——回退到 `nginx.conf.d` / `nginx.vhost.v1` 旧类目与旧内容；回退后 `nginx -t` 通过才 reload，仍失败则保持旧配置、不 reload、结构化报错。P1 不生效，P0 CC 与既有站点行为不变。
- **实施顺序（硬约束）**：**P1-K1/K2（kore：三个类目 + 三个策略 + 委托实现）→ P1-S1（kore-plugin-site：固定 include + 切类目 + 重渲染全部 vhost）→ P1-W1（kore-plugin-waf：两文件事务 + 四道门）→ P1-V1（独立 verifier E2E）**。顺序颠倒会得到「类目不存在」的 `E_INVALID` 或「策略不存在」的 fail-closed——不静默，但不可交付。
- **生效前提**：本裁决只解除设计闸门，**不等于 P1 已交付**。四张实施卡全部验收通过前，对外仍按「P0 CC + nft」表述，P1 的 UA / 目录扫描 / 防盗链能力不得宣称可用。

### 13.2 代价（接受 A 的已知成本，不掩盖）

| 代价 | 说明 | 原文落点 |
| --- | --- | --- |
| 三项协议前提同批 | 2 个 WAF 类目 + 1 个 site 类目必须同批落地；只落一半是 fail-closed 的不可用态 | §3.1 / §3.2、§8 发布顺序 |
| 两文件事务非原子 | 声明面 + 执行面靠「先声明后执行 + 备份回滚」保证一致；崩溃窗口需 status 收敛 | §3.10 |
| server 级 `if` 长期守卫 | 必须长期保证「只测裸布尔 + 只 return 403/444」；任何放宽须新 ADR | §3.4 / §4.2 / §7#2 |
| 覆盖不完整 | 只覆盖 site 渲染的 `server`；手写 vhost、非 site 管理 server、`nginx.conf` 自带 default server 不在内 | §4.6 |
| ACME 无法按路径豁免 | server 级 `return` 先于 location；默认规则集不得含 ACME 路径，UI 须警告 | §4.6 |
| 全站语义 | 一个站点的设置影响所有 site vhost，不支持按站点差异化 | §4.6 |
| 有界但非零性能成本 | 满配 ≤128 pattern、无锚定 ≤8；最坏约 64 KiB 字节扫描/请求，不宣称零成本 | §3.8 / §4.5 |
| UA 无空白限制 | 只支持无空白特征 token，带空格的整段 UA 前缀不支持（已披露，非缺陷） | §3.5 |
| 两插件联动 | waf 前端须写全覆盖范围与误伤警告；site 升级须提示「重渲染全部 vhost」 | §3.2 / P1-W1 |

### 13.3 回退与降级

1. **P1 关闭回退**（正常运行期）：按 §3.10 逆序——先删执行面 `.inc`（停止拦截）→ 再删声明面 `.conf` → `nginx -t` + `-T` 复核两 marker 归零 → reload。glob 零匹配合法（§9 T4），故 site v2 的 include 行保留也不会报错或改变流量。
2. **site 升级失败回退到 v1**：停止切类目，按内核写前备份恢复 `nginx.vhost.v1` 内容与 `nginx.conf.d` 写盘；对全部 vhost 重渲染为 v1 形态；`nginx -t` 通过后才 reload。回退结果用 `reverted` / `config_valid` / `verified` 三字段分别报告，不以单一 `rolled_back` 混表。
3. **整个 P1 不交付的降级路径**：若 K1/K2 无法落地、site 拒绝 v2 或任一复审条件触发，回退到 §2 选项 C 的降级状态——只保留 P0 CC + nft，P1 能力缺口如实登记，不在 UI / 文档宣称已防护。
4. **内核增量不回收**：新增类目 / 策略版本一旦发布即保留（未被 site / waf 引用时是惰性的）；删除已发布类目或策略属破坏性协议变更，须新 ADR，不在本裁决授权范围。
5. **禁改写历史**：本 ADR 不 amend 已有提交；后续订正一律 append（在 §13 之后追加小节）。

### 13.4 被否项（沿用 §2 / §6，裁决时再次确认）

- **B：扩 `nginx.waf.v1`**——`if` / `valid_referers` 在 http 上下文非法（§9 T2/T3），B 仍要 server include；且会重开 P0 已 accepted 的接受面（§2）。否决。
- **C：只做 nft / 不做**——nft 看不到 UA / Referer / URI（§2）。作为主案否决，仅保留 §13.3 第 3 条降级路径。
- **新目录 `/etc/nginx/kore-waf.d/`**——内核 `filewrite` 无 mkdir、父目录必须已存在（§2 A2）。否决。
- **改 `nginx.vhost.v1` 允许固定 include**——原地放宽已 accepted 策略（§2 A3）。否决。
- **site 渲染规则（C4）**——职责颠倒、规则变更要重渲染 vhost、两插件共享配置面（§2 A4）。否决。
- **`if` 内联正则 / `if` 体内 `rewrite` / `return <URL>` / `geo` / `allow`/`deny` 旁路**——§3.7 / §4.2 / §6 已逐条否决，本次裁决不放宽。

### 13.5 复审条件

§7 的 7 条全部继续有效，并补充：

1. **site 拒绝 `nginx.vhost.v2` 或重渲染失败** → 按 §13.3 第 2 条回退 v1，P1 暂停；不得以「部分 vhost 有 include」交付。
2. **覆盖度门 / 唯一性门在真机不可用**（`nginx -T` 不可达、site vhost `server {` 计数不可靠）→ P1-W1 不得上线，回到设计复审。
3. **新增任何指令、放宽 K-RE / 上限 / `if` 形态、允许 `location` / `geo` / `rewrite` / `include`（v2 / server.v1 内）** → 新 ADR，不得由实现者自选（§7#2）。
4. **P1 造成可复现业务误伤**（ACME / 健康检查 / 合法 UA）→ 先评估 per-server include（新 ADR），不得在 v2 里加 `location` 绕过（§7#7）。
5. **实现与设计差一**（红队 / fuzz / 差分测试命中）→ 立即 fail-closed 收紧并重审（§7#4）。

### 13.6 裁决证据

- **设计依据**：§9 的 2026-11-30 `nginx:alpine` 1.31.9 容器 16 项实测（T1 正向组合生效、T2/T3 http 上下文非法、T4 glob 零匹配合法、T12 重复 `map` 覆盖、T15 `.inc` 布局）。
- **设计验收报告**：[`.agents/verify/waf-l7-p1-design.md`](../../.agents/verify/waf-l7-p1-design.md)（task-42 / `waf-p1-design`）。
- **本裁决落账**：`.agents/LOG/DECISIONS.md` 2026-11-30 条；`.agents/verify/adr-0068-accept.md`（docs-check / copy-consistency-check 退出码、commit）。
- **影响面**：本 ADR 本次只改文档元信息与追加本节；P1 代码、site、waf、运行态均未改动。

## 14. 实施前提补充：`root_actions` 上限 16→20（2026-11-30，append）

> 本节为 §13 之后的 append-only 追加，§0–§13 原文未改；本节只登记 P1 实施所需的协议额度调整，不改变 §13 的裁决与实施顺序。

### 14.1 裁决

- `info.json.root_actions` 条目上限由 **16** 提高到 **20**。
- 三处实现同改（同一提交）：内核 `internal/core/registry/validate.go` 的 `maxRootActions`、公开 SDK `pkg/pluginapi/pluginapitest/infocheck.go` 的 `MaxRootActions`、协议 [PLUGIN-PROTOCOL §3.1 / §3.1.3](../PLUGIN-PROTOCOL.md)。活文档 `docs/PLUGIN-SDK.md` / `docs/RELEASE.md` 的引用同步为 20；历史 ADR 与 `.agents/verify/` 冻结证据保留原文，不改写。

### 14.2 理由

§8 的 P1-W1（waf）在既有 16 条 `root_actions`（0.7.2 实测 16/16）之上新增 **2 条 `file_write`（声明面 / 执行面）+ 2 条 `file_delete`（回滚清理）**，合计恰好 20。维持 16 只有两条歪路：

1. 把四个动作压进一个复合动作——confirm / 回滚粒度变粗，审计无法区分四个文件操作，与 ADR-0052「一个动作一种文件语义」冲突；
2. 放宽 `file_write` 让一个动作写多个文件——扩大授权面，且需重开 ADR-0052。

抬 4 个名额只服务已裁决的 P1，且保留复审条件，比上述两条更可控。

### 14.3 兼容性与版本

- **不是破坏性协议变更，不升主版本**：抬限是放宽校验，16 条以内的既有清单逐字仍合法；没有「原本合法、现在非法」的输入。
- **旧内核仍拒绝 17–20 条**：首个使用 >16 条的插件（P1-W1）必须在 `requires_kore` 下界声明包含本变更的内核版本；不得只依赖插件侧 `pluginapitest` 自检。
- `kore` 版本号与 `pkg/pluginapi` tag 的 bump 不属于本卡写域：本卡只改上限与文档，发布时由发版卡统一处理（残余风险登记在 `.agents/verify/rootcap-20.md`）。

### 14.4 复审条件（触发即重评，不得由实现者自行再抬限）

1. 单插件 `root_actions` 需要 **>20** 条；
2. 出现任何 **>16 条实际使用**（首个即 P1-W1）——复核「复合动作 / 批处理 / 文件语义」是否才是正解，而不是把 20 当成新的默认额度；
3. 三处实现任一未同步、或活文档仍写 16（历史 ADR 与 `.agents/verify/` 冻结证据除外）。

### 14.5 落账与证据

- `.agents/LOG/DECISIONS.md` 2026-11-30 行（G-23）；
- 验收报告 [`.agents/verify/rootcap-20.md`](../../.agents/verify/rootcap-20.md)：20 允许 / 21 拒绝用例、命令与退出码、commit sha、残余风险；
- 提交 `[agent:rootcap-20]`，不 push / 不 amend / 不 `git add .`。

## 15. §9 T15 假设更正：`nginx -T` 对同一被 include 文件只输出 1 段（2026-11-30，append）

> 本节为 §14 之后的 append-only 追加：§0–§14 原文（含 §1.2 F5、§9 T15）一字未改。原文是当时的实测证据，保留不动；从本节起，**同一文件被多个 server include 时的 dump 段数**以本节更正后的事实为准。

### 15.1 事实更正

- §1.2 F5 与 §9 T15 的原文假设：`nginx -T` dump「会按 include 次数重复打印被 include 的文件内容」，因此可把 `.inc` 文件段数当作 include 次数。
- 真机更正（task-61，[`.agents/verify/waf-l7-p1-e2e.md`](../../.agents/verify/waf-l7-p1-e2e.md) §5.1）：nginx `1.22.1`（Debian 12 容器）里，2 个 site vhost 各有一行 `include /etc/nginx/conf.d/kore-waf-*.inc;`，`nginx -T` 的 `.inc` 文件段只有 **1 段**；`p1Status` 因此得到 `coverage={expected:2,actual:1,matched:false}`。
- 结论：`nginx -T` 按**被 include 文件**打印（每个唯一文件 1 段），不按 include 次数打印。§9 T15 的「dump 同时含 `.conf` 与 `.inc`」「`.inc` 避开 http 自动 include」两条仍成立；仅「按 include 次数重复」这一条不成立。

### 15.2 对实现的约束（P0-2）

- 覆盖度门**不得**数 `.inc` 文件段数；应数 site vhost `server {}` 段内的 `include .../kore-waf-*.inc;` 行数（等价于按 site server 计数）。
- 唯一性门仍在 dump 的定义行上数（T12 的重复 `map` 定义会真实出现多条定义行）；「单文件只 1 段」不等于「定义唯一」，两件事不能混。
- E2E 必须覆盖 **≥2 个 server**；单 server 的 1/1 不能证明覆盖度门正确。

### 15.3 边界与复审

- 本节证据来自 nginx `1.22.1`（Debian 12）；§9 原证据是 `nginx:alpine` `1.31.9`。两者对「同一文件多 include 的 dump 段数」若有版本差异，按本机部署版本重新认证；但覆盖度按 include 行计数对两个版本都成立，应作为实现口径。
- 触发复审：nginx 升级导致 `-T` 段数行为变化、site 渲染不再逐 server 固定 include、或 §3.9 的覆盖度判据变更。

### 15.4 关联实现变更（P0-1 / P1-2，非设计变更）

- 受控写文件后缀从固定 `.conf` 改为按 `pluginapi.FileWritePrefixClasses[class].Suffix` 校验（未声明默认 `.conf`）；`.inc` 仅 `nginx.waf.server.d` 声明写入口接受，直接受控写仍只认 `.conf`。
- 备份目录名由秒级时间戳改为「秒级时间戳 + 纳秒 + 进程内序号」，修同一秒两次写同一文件时备份 `O_EXCL` 碰撞导致回滚失败。
- 两条均为 P1 发布阻断缺陷的修复，不改变 §3.1/§3.4 的类目定义与内容策略；证据 [`.agents/verify/kfix-inc.md`](../../.agents/verify/kfix-inc.md)（task-62）。

### 15.5 落账

- 真机证据：[`.agents/verify/waf-l7-p1-e2e.md`](../../.agents/verify/waf-l7-p1-e2e.md)（task-61，commit `a001bb0`）。
- 本 append 随 task-62 提交（`.agents/verify/kfix-inc.md` 记录命令 / 退出码 / commit sha / 残余风险）；只追加本节，不改 §0–§14。
