# task-49 验收报告：ADR-0068 WAF P1-K1 + P1-K2（内核 / SDK：类目 / 策略 / 校验器）

> owner：`waf-p1-k1k2`（implementer）· 时间：2026-11-30 21:31–22:05 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`。
> 写域：`pkg/pluginapi/**`、`docs/PLUGIN-PROTOCOL.md`、`docs/DECISIONS/0028-controlled-file-write.md`（仅 append）、本文件。
> 依据：[ADR-0068](../../docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md) §3–§8 + 附录 A/B + §13 lead 裁决；执行契约：严格按 ADR 实现、不扩指令面、拒绝集逐条覆盖、不把校验写成「只查前缀」。
> 边界：**未碰** site/waf 插件仓、`web/`、`cmd/kored`、`internal/**`；未 push、未 amend、未 `git add .`。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 三个类目 | `nginx.waf.p1.d` / `nginx.waf.server.d` / `nginx.site.v2.conf.d` 已注册，`Dir`/`Suffix`/`Mode`/`Owner`/`PluginNamePrefix`/`MaxBytes` 逐项对齐 ADR §3.1 |
| 三个策略 | `nginx.waf.v2` / `nginx.waf.server.v1` / `nginx.vhost.v2` 已实现并接入 `ValidateFileWriteContent` 分派（fail-closed，未知策略仍拒绝） |
| 三个校验器 | `ValidateNginxWAFV2Fragment`（受限 map）· `ValidateNginxWAFServerFragment`（`valid_referers` + `if/return`）· `ValidateNginxVHostV2Fragment`（唯一固定 include 提取 + 委托 v1） |
| P1-K2 委托 | v2 =「提取固定 include 后**替换为空行**」+ 委托 `ValidateNginxVHostFragment`；`TestNginxVHostV2DelegatesToV1` 断言两边错误串逐字相同（含行号） |
| AllowedPrefixes 复核 | **不需要加类目**（三个新类目 `Dir` 与既有 `nginx.conf.d` 逐字相同，内核白名单从类目派生）；未修改 `internal/core/filewrite/**` |
| 文档同步 | `PLUGIN-PROTOCOL` §3.1.3.2 类目表 3 行 + 3 段策略说明；ADR-0028 §11 append-only 修订记录 |
| 新增测试 | 22 个测试函数 / **268 条用例（含子用例）**；3 个 fuzz 目标各 10s（0 crash） |
| 门禁 | 见 §4：`pluginapi -race` exit 0 / 根 `go build` exit 0 / `docs-check` exit 0 |
| 提交 | `c37f319086f8d0c0bf8718d3d5a1b417d0d2ea1c`（11 文件，+2208/−1），未 push、未 amend |

## 1. ADR → 代码 → 用例映射

| ADR 条款 | 代码位置 | 用例 |
| --- | --- | --- |
| §3.1 三个类目（`Dir`/`Suffix`/`Mode`/`Owner`/前缀/上限） | `pkg/pluginapi/filewrite.go` `FileWritePrefixClasses` | `TestNginxP1ClassRegistration`、`TestNginxP1ClassDeclarationBinding`、`TestNginxP1FileNameSuffixEnforced` |
| §3.1 三个策略常量（与类目强绑定） | `pkg/pluginapi/filewrite.go` `ContentPolicyNginxWAFV2` / `ContentPolicyNginxWAFServer` / `ContentPolicyNginxVHostV2` | `TestNginxP1PolicyConstants`、`TestNginxP1ClassDeclarationBinding` |
| 分派（唯一入口、fail-closed） | `ValidateFileWriteContent` 三个新 `case` | `TestNginxP1ContentPolicyDispatch`（合法过 / NUL 前置 / 未知策略拒 / 8 KiB 类目上限） |
| §3.3 + 附录 A（R2-*）受限 `map` | `pkg/pluginapi/nginxwafv2.go` | `TestNginxWAFV2CanonicalPositive`、`TestNginxWAFV2RejectMatrix`、`TestNginxWAFV2AcceptMatrix`、`TestNginxWAFV2DuplicateMapVariableRejected`、`TestNginxWAFV2DeniedDirectivesRejected` |
| §3.5 K-RE（线性子集） | `nginxwafv2.go` `validateNginxWAFV2Pattern` | 同上（R2-RE-01..08 每条一个反例 + 接受侧正例） |
| §3.8 上限（4 map / 128 条 / 128B / 无锚定 8） | `nginxwafv2.go` 常量 | `TestNginxWAFV2PublicLimits` + 边界用例（4/5 map、128/129 条、128/129 字节、8/9 无锚定） |
| §3.4 + 附录 B（RS-*）执行面 | `pkg/pluginapi/nginxwafserver.go` | `TestNginxWAFServerCanonicalPositive`、`TestNginxWAFServerRejectMatrix`、`TestNginxWAFServerAcceptMatrix`、`TestNginxWAFServerDeniedDirectivesEachRejected`、`TestNginxWAFServerDeniedDirectiveFamiliesRejected` |
| §3.6 Referer 文法与配对 | `nginxwafserver.go` `validateNginxWAFServerReferers` + 配对判据 | RS-REF-01..05 / RS-IF-06 用例 |
| §3.2 + §13.1 固定 include 契约 | `pkg/pluginapi/nginxconf_v2.go`（`NginxWAFP1IncludePath` / `NginxWAFP1IncludeDirective` 为渲染与校验共用字面量） | `TestNginxVHostV2CanonicalPositive`、`TestNginxVHostV2RejectMatrix`、`TestNginxVHostV2IncludeLiteral` |
| §3.2 末段「提取后委托 v1」 | `ValidateNginxVHostV2Fragment`（剥离为**空行**后调用 `ValidateNginxVHostFragment`） | `TestNginxVHostV2DelegatesToV1`、`TestNginxVHostV2LineNumbersPreserved` |
| §3.9 第 3 道门的「每 server 一次」前提 | `nginxconf_v2.go` `validateNginxVHostV2ServerInclude`（每 server 计数） | 多 server 正例 / 单 server 缺 include / 单 server 重复 include |
| §3.1 `.inc` 不被 http 自动 include | 类目后缀 `.inc` + 固定 include glob 以 `.inc` 结尾 | `TestNginxP1FileNameSuffixEnforced`、`TestNginxVHostV2IncludeLiteral` |
| 文档同步（G-06） | `docs/PLUGIN-PROTOCOL.md` §3.1.3.2 类目表 + 3 段策略；`docs/DECISIONS/0028-controlled-file-write.md` §11 | `bash scripts/docs-check.sh` |

## 2. 拒绝集覆盖表（逐条）

### 2.1 `nginx.waf.v2`（附录 A）

| 编号 | 判据 | 覆盖用例（均为拒绝侧，另见接受侧） | 结果 |
| --- | --- | --- | --- |
| R2-LEX-01 | UTF-8 / NUL / 控制字由 `ValidateFileWriteContent` 前置负责 | `TestNginxP1ContentPolicyDispatch`（NUL） | PASS |
| R2-LEX-02 | CR 显式拒绝；注释只允许首行 marker；块内空行拒绝 | CRLF / 额外注释 / 块内空行 三条 | PASS |
| R2-LEX-03 | 每指令一行、`;` 只在行尾、禁引号/续行/`%`/`{}`（块结构除外） | 单行块 / 引号 / 反斜杠续行 / 百分号 四条 | PASS |
| R2-LEX-04 | 1..4 个 map；头恰为 `map $<src> $<dst> {`；`}` 独占一行且列 0 | 五个 map / `}` 带缩进 / 单行块 | PASS |
| R2-LEX-05 | 单 token ≤128、单行 ≤512 | 超长 pattern（129B） / 超长行（513） | PASS |
| R2-LEX-06 | 只允许 `map`（其余全拒） | `geo` / `include` / 顶层 `return` + 「共享拒绝清单 32 条 + 4 个指令族」全量遍历 | PASS |
| R2-LEX-07 | 条目总数 ≤128 | 4 map × 33 = 132 条（第 129 条触发） | PASS |
| R2-LEX-08 | 首行必须 marker `# kore-waf-p1-maps v1` | 无 marker / marker 前缀错 | PASS |
| R2-MAP-01 | 源变量 ∈ {`$http_user_agent`,`$http_referer`,`$request_uri`} | `$http_host` / `$remote_addr` / `$invalid_referer` | PASS |
| R2-MAP-02 | 目标变量 `^kore_waf_[a-z0-9_]{1,32}$` | 缺前缀 / 大写 / 33 字符 | PASS |
| R2-MAP-03 | `default 0;` 恰好一次且第一条 | 缺 default / `default 1` / default 重复 | PASS |
| R2-MAP-04 | 条目只允许 `~*<pattern> 1;` | 精确匹配（无 `~*`）/ 值 `0` / `~`（区分大小写） | PASS |
| R2-MAP-05 | 目标变量同文件唯一 | 两个 map 同目标变量（**任务卡点名红线**） | PASS |
| R2-MAP-06 | 同一 map 内 pattern 去重 | 两条 `~*sqlmap 1;` | PASS |
| R2-MAP-07 | 禁 `hostnames` / `volatile` / `include` / 其它标志 | 三条 | PASS |
| R2-MAP-08 | 每个 map ≥1 条 pattern | 只有 default | PASS |
| R2-RE-01 | ASCII 可打印、无空白、无 `" ' # ; { }` | pattern 含空格 / 引号 / `%` / 非 ASCII | PASS |
| R2-RE-02 | 可选首字符 `^`；至多一个 `.*` | 两个 `^` / 两个 `.*` / `^.*` 假锚定 | PASS |
| R2-RE-03 | 元字符必须转义；裸 `.` 只允许作为 `.*` | `^abc.def`（裸 `.`） | PASS |
| R2-RE-04 | 禁 `\d`/`\x41` 等白名单外转义、分组、反向引用、前后瞻、字符类、交替、量词 `+ ? {m,n}`、`$` | 7 条（`\d` / `\x41` / `(a+)+` / `\1` / `(?=` / `[a-z]` / `a|b` / `+` / `?` / `{1,100}` / `$`） | PASS |
| R2-RE-05 | pattern ≤128B；无 `^` 的 ≤8 条 | 129B / 无锚定 9 条 | PASS |
| R2-RE-06 | 连续字面量 ≥4 | `^a` / `^abc` / `.*gh` | PASS |
| R2-RE-07 | pattern 全 ASCII | `~*^/日本語 1;` | PASS |
| R2-RE-08 | 只有一个 `^` 且在首位 | `^abc^def` | PASS |

### 2.2 `nginx.waf.server.v1`（附录 B）

| 编号 | 判据 | 覆盖用例 | 结果 |
| --- | --- | --- | --- |
| RS-LEX-01 | 公共前置同 R2-LEX-01 | `TestNginxP1ContentPolicyDispatch`（NUL / 8 KiB 上限） | PASS |
| RS-LEX-02 | CR 拒绝；注释只首行；块内空行拒绝 | 三条 | PASS |
| RS-LEX-03 | 指令数 ≤9；单行 ≤512 | 9 个 if（超限） / 513 字符行 | PASS |
| RS-LEX-04 | 只允许 `valid_referers` / `if` /（if 内）`return` | `map` / `include`（显式拒绝）、`rewrite` / `location` / 未知指令（不在 allowlist）、顶层 `return`；另加共享拒绝清单 32 条逐条 + 9 个前缀族成员 | PASS |
| RS-LEX-05 | 首行 marker | 无 marker / 前缀错 | PASS |
| RS-IF-01 | `if` 只在片段顶层、不嵌套 | 嵌套 `if` | PASS |
| RS-IF-02 | canonical 三行、4 空格缩进、`}` 列 0 | 单行块 / `{` 换行 / 2 空格 / 无缩进 / 双空格 if 头 | PASS |
| RS-IF-03 | 条件为裸变量 `$kore_waf_*` 或 `$invalid_referer` | `=` / `~*` / `!-e` / 非白名单变量 | PASS |
| RS-IF-04 | 状态只 403/444 且无参数 | `return 301 http://x;` / `return 200 "x";` / `return 404;` / 缺分号 / 双分号 | PASS |
| RS-IF-05 | if ≤8；变量不重复 | 9 个 if / 重复变量 | PASS |
| RS-IF-06 | `$invalid_referer` 与 `valid_referers` 成对 | 单独 invalid_referer / 无 consumer | PASS |
| RS-REF-01 | `valid_referers` ≤1 条 | 两条 | PASS |
| RS-REF-02 | 关键字顺序 `none→blocked→server_names`，各 ≤1 次 | 乱序 / 重复 `none` | PASS |
| RS-REF-03 | 域名形状或 `*.` 前缀 | 裸 `*` / `*.` / `exa mple.com` | PASS |
| RS-REF-04 | 禁 `~` 正则、IP、端口、scheme、路径、引号、变量 | `~\.google\.` / `1.2.3.4` / `http://x` / `example.com:8080` / `/path` / `"example.com"` | PASS |
| RS-REF-05 | ≤32 域名、去重、全小写 | 33 个域名 / 重复 / `Example.com` | PASS |
| RS-STR-01 | 至少 1 个 if | 只有 marker | PASS |
| RS-STR-02 | 无其它块、无未闭合 `}`、`}` 后无指令 | 多余 `}` / 未闭合 / 缺体 | PASS |

### 2.3 `nginx.vhost.v2`（§3.2 契约 + §3.7）

| 判据 | 覆盖用例 | 结果 |
| --- | --- | --- |
| 每个 server 块恰好一次固定 include | 缺 include / 重复 include / 多 server 中一个缺 | PASS |
| 字面量逐字（无变量 / 引号 / 其它路径 / 多参数） | 路径非固定 / 带引号 / 多一个参数 / 变量路径 | PASS |
| 独占一行 | 与 `listen` 同行 | PASS |
| 必须是 server 直接子级 | 顶层 include / `location` 内 include | PASS |
| 位置：`listen`/`server_name`/TLS 之后 | 在 `server_name` 之前 / 在 TLS 之前 | PASS |
| 位置：`root` 之前 | 在 `root` 之后 | PASS |
| 位置：早于任何 `return` / `rewrite` | 在 `return` 之后 / 在 location 内 `rewrite` 之后 | PASS |
| 不放宽 v1（v1 规则仍生效） | `access_log` / `root /` / `http{}` / 缺分号 / `if` 在 server 内（错误串逐字等于 v1） | PASS |
| 行号守恒 | include 行被替换为空行，委托后错误仍报原始第 5 行 | PASS |

### 2.4 §3.7 四类拒绝（(b) 注入面 / (c) 结构 / (d) 正则复杂度）

| 类 | 覆盖方式 | 结果 |
| --- | --- | --- |
| (a) 危险指令族 | 两个 WAF 策略**逐条遍历**共享 `DeniedNginxDirectives`（32 条）+ `deniedNginxPatterns` 代表成员（`lua_*` / `js_*` / `dav_*` / `*_temp_path`）；清单新增自动覆盖 | PASS |
| (b) 注入/编码 | 引号 / 续行 / 行内 `#` / 双 `;` / `%` / `{}` / 非 ASCII / CR（NUL 与 DEL 由公共前置） | PASS |
| (c) 嵌套/结构 | 非 canonical 块、嵌套 if、未闭合 / 多余 `}`、`}` 后接内容、`if` 头不在规范行 | PASS |
| (d) 正则复杂度 | 反向引用 / 前后瞻 / 字符类 / `{m,n}` / `+` / `?` / 交替 / `$` / 两个 `.*` / 假锚定 / 超长 / 无锚定超量 | PASS |

## 3. 测试与 fuzz

| 文件 | 内容 |
| --- | --- |
| `pkg/pluginapi/nginxwafv2_test.go` | R2-* 正反例矩阵（接受 21 / 拒绝 59）+ 重复 map 变量专项 + 上限常量 + 拒绝清单遍历 + fuzz |
| `pkg/pluginapi/nginxwafserver_test.go` | RS-* 正反例矩阵（接受 12 / 拒绝 54）+ 拒绝清单 32 条 + 前缀族 + 上限常量 + fuzz |
| `pkg/pluginapi/nginxconf_v2_test.go` | include 契约拒绝矩阵 19 条 + 正例 5 条（多 server / 无 TLS / 零缩进 / 单 server / v2 统一入口）+ v1 委托等价性 5 条 + 行号守恒 + 字面量 + fuzz |
| `pkg/pluginapi/nginxp1_category_test.go` | 三类目逐字段、声明强绑定、后缀强制、归属前缀、分派与类目上限、策略常量 |

fuzz（各 10s，`-run='^$'`，语料内联 `f.Add`；fuzz 生成语料留在 GOCACHE、未入仓）：

| 目标 | execs | 新增 interesting | 退出码 |
| --- | --- | --- | --- |
| `FuzzValidateNginxWAFV2Fragment` | 274,686 | 112 | 0 |
| `FuzzValidateNginxWAFServerFragment` | 311,904 | 163 | 0 |
| `FuzzValidateNginxVHostV2` | 280,402 | 133 | 0 |

## 4. 命令 + 退出码

```text
# 1) 验收主命令（pkg/pluginapi 嵌套 module，-race 全量）
cd pkg/pluginapi && GOWORK=off GOCACHE=/tmp/gocache-k1k2 GOTMPDIR=/tmp/gotmp-k1k2 go test -count=1 -race ./...
ok  github.com/pengtang1024/kore/pkg/pluginapi            1.134s
ok  github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest 1.019s
exit 0

# 2) 根仓构建（含 internal/core/filewrite 消费新类目）
GOWORK=off GOCACHE=/tmp/gocache-k1k2 GOTMPDIR=/tmp/gotmp-k1k2 go build ./...
exit 0

# 3) 文档门禁
bash scripts/docs-check.sh
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）        # WARN 是既有 11 份 docs 超 400 行，与本次改动无关
exit 0

# 4) AllowedPrefixes 复核（既有断言，未改 internal/**）
go test -count=1 -run TestAllowedPrefixesContainsDeclaredClass ./internal/core/filewrite/
ok  github.com/pengtang1024/kore/internal/core/filewrite 0.003s
exit 0

# 5) 三个 fuzz 短跑（命令同上，-fuzztime=10s）
go test -run='^$' -fuzz='^FuzzValidateNginxWAFV2Fragment$' -fuzztime=10s .      → exit 0
go test -run='^$' -fuzz='^FuzzValidateNginxWAFServerFragment$' -fuzztime=10s .  → exit 0
go test -run='^$' -fuzz='^FuzzValidateNginxVHostV2$' -fuzztime=10s .            → exit 0
```

## 5. P1-K2 复核：`internal/core/filewrite.AllowedPrefixes` 是否需要加类目

**结论：不需要。** 依据：

1. `internal/core/filewrite/filewrite.go` 的 `buildAllowedPrefixes()` **遍历 `pluginapi.FileWritePrefixClasses` 取 `class.Dir`** 并与 ADR-0028 一期目录合并去重（唯一组装点，不在内核抄第二份目录）。三个新类目的 `Dir` 都是 `/etc/nginx/conf.d/`，已被 `nginx.conf.d` / `nginx.waf.conf.d` 覆盖。
2. 我把「新类目 `Dir` 必须与既有 `nginx.conf.d` 的 `Dir` 逐字相同」写成断言（`TestNginxP1ClassRegistration`）——任何人把新类目指到新目录会立即红，同时提醒必须回来改 ADR-0028 §3 与白名单。
3. `WriteDeclared`（`internal/core/filewrite/declared.go:108`）写盘时传 `AllowedPrefixes: []string{dir}`（类别目录本身），与本条同源；`.inc` 后缀由**协议层** `ValidateFileWriteName` 强制，内核路径白名单只判目录前缀，因此 `.inc` 文件可写。
4. 复核命令 exit 0（§4 第 4 条）；本次**未修改** `internal/**`（写域外且无必要）。

## 6. 提交与写域

| 项 | 值 |
| --- | --- |
| commit | `c37f319086f8d0c0bf8718d3d5a1b417d0d2ea1c`（`[agent:waf-p1-k1k2]`） |
| 变更 | 11 文件，+2208 / −1：7 个新文件（3 校验器 + 4 测试）、`filewrite.go`、`nginxwaf_test.go`（3 行）、`PLUGIN-PROTOCOL.md`、ADR-0028 §11 |
| 写域核对 | `git status --short pkg/pluginapi docs` 为空（提交后无残留） |
| 未做 | 未 push、未 amend、未 `git add .`（`git add -- <精确路径>` + 同命令链 `git commit -- <精确路径>`） |

**测试改动披露（不是放宽断言）**：`pkg/pluginapi/nginxwaf_test.go` 里「未知策略 fail-closed」用例原本用 `nginx.waf.v2` 当占位名，而 `nginx.waf.v2` 自本卡起是真实策略，故占位名改为 `nginx.waf.v9`；**断言与期望串不变**（仍要求 err 含「没有校验实现」），并有注释说明原因。

## 7. 实现口径披露（ADR 有歧义/需取舍处）

1. **「每文件恰好一次」→ 实现取「每个 server 块恰好一次」**。ADR §3.2 第 3 条写「每文件恰好一次」，但同节第 1 条要求「每个渲染出的 server（含 force_https 的 80→443 跳转 server）各输出一行」，§3.9 第 3 道门又要求「`.inc` 段数 == site vhost 的 `server {` 块数」。后两条只有「每 server 一次」才自洽；按「每文件一次」会让 2-server vhost 的跳转 server 不受保护、且覆盖度门必然误判。实现与代码注释按「每 server 一次」，并据此写多 server 用例。
2. **空行**：v2 / server.v1 均只允许「块外」空行（marker 与首个块之间、块之间、末尾），块内空行拒绝（R2-LEX-02 / RS-LEX-02）。
3. **缩进**：v2 条目接受任意前导空白（`}` 仍强制列 0）；server.v1 的 `if` 体强制 4 空格（ADR 明文「4 空格」）。
4. **`^.*x` 被拒**：锚定前缀不能为空（`.*` 前的连续字面量必须 ≥4），因此不能靠 `^.*` 把无锚定扫描伪装成锚定来绕过「无锚定 ≤8」。
5. **`%` 在 pattern 内显式拒绝**（§3.7(b) 注入面），虽然 K-01 只点名了 `" ' # ; { }`。
6. **非固定形态的 include 不剥离**，原样留给 v1 以「无条件拒绝 include」拒绝——保证「任意 include 仍是 v1 的绝对真话」，v2 没有放宽 v1。
7. **委托顺序**：先 v1、后 include 契约，让基础语法/allowlist 错误优先暴露；等价性用例断言 v2 与 v1 的错误串**逐字相同**（含行号），不是「都失败就行」。

## 8. 残余风险与交接

1. **未跑 `nginx -t` / `-T`**：本卡只交付第 1 道门（纯文本策略）；语法门/生效性+唯一性+覆盖度门/重载门属 P1-W1，真机 E2E 属 P1-V1。本机无 nginx 二进制，未用容器补测（如需差分测试由 P1-V1 统一做）。
2. **校验器与 nginx 词法的差一风险**（ADR-0068 §7#4）：本卡用「逐行 + 单空格分隔 + 分号只在行尾 + 拒绝引号/续行/行内 `#`」压缩差异面，但**没有**容器差分证据；若 V1 发现差一，按 §7#4 fail-closed 收紧并新 ADR。
3. **K-RE 的 ≥4 字面量门槛是收窄**：`accepted ⇒ 合法 nginx 配置` 成立，但会拒绝「合法但过窄」的 pattern（如 `^abc`）——属设计取舍（§3.5 K-06），不是缺陷。
4. **P1-W1 前置**：`status` 的 `pair`（只有声明面 / 只有执行面）与 `coverage` 字段、`reverted/config_valid/verified` 三字段、四道门实现均不在本卡；`nginx -T` 唯一性门（重复 map 覆盖，§9 T12）是 P1 生效的必要条件。
5. **P1-S1 前置**：site 必须按 `pluginapi.NginxWAFP1IncludeDirective` **逐字**渲染、每个 server 各一行、位置在 `server_name`/TLS 之后 `root` 之前；升级后必须重渲染**全部**已管理 vhost，否则留覆盖缺口（由 W1 覆盖度门拦，不静默）。
6. **版本/tag 未 bump**：`pkg/pluginapi` 模块版本与 `kore` 发行版本由发版卡处理；site 的 `requires_kore >= 0.1.15` 需在发版时对齐（本卡未改版本文件，写域外）。
7. **未覆盖的形态**：`map` 的 `hostnames`/`volatile` 被拒后，域名类 UA 规则只能用 K-RE 字面量表达（ADR §3.5 已披露「带空格 UA 前缀不支持」）；`valid_referers` 不支持按站点差异化（全局语义，ADR §4.6）。
