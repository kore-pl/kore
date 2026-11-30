# task-53 / G-09：ADR-0068 WAF P1-K1/K2 独立验证报告

> owner：`verifier-k1k2`（独立 verifier，G-09；implementer = `waf-p1-k1k2`，角色不兼任）
> 时间：2026-11-30 22:07–22:38 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`
> 被验提交：`c37f319086f8d0c0bf8718d3d5a1b417d0d2ea1c`（`[agent:waf-p1-k1k2]`，11 文件，+2208/−1）
> 依据：ADR-0068 §3–§9 + §13、任务卡 task-53；实现者报告 `.agents/verify/waf-p1-k1k2.md` 只用于对照写域与披露项，**不采信其结论**。
> 执行契约：独立复跑判据；对抗用例自写（`/tmp` 独立 module + `replace` 本地 `pkg/pluginapi`）；nginx 差分用 `nginx:alpine` 容器**真跑**；未改工作区代码、未改任何测试/评分/E2E 资产。
> 边界：本卡只新增本文件并提交；未 push / 未 amend / 未 `git add .`。

## 0. 总评

| 项 | 结论 |
| --- | --- |
| 总评 | **PASS**——通过 P1-K1/K2 内核侧门禁，**可放行 P1-S1**（S1 自身仍须按 §7 前置清单实施与验收） |
| P0 / P1 / P2 | **0 / 0 / 5**（P2 均为非阻断观察或下游契约依赖，见 §5） |
| A 组判据 | 4/4 复跑通过（pluginapi `-race`、根 `go build`、`docs-check`、`AllowedPrefixes` 断言） |
| 三类目 / 三策略 | 字段与 ADR §3.1 逐项一致；三策略已接入 `ValidateFileWriteContent` 分派，未知策略仍 fail-closed |
| B 组对抗 | 107 条显式用例 + 18 条差分用例 = **125 条断言，0 条不符预期** |
| C 组 nginx 差分 | `nginx/1.31.9`：接受样本 **18/18** `nginx -t` exit 0；高危项 **18/18**「策略拒绝 ∧ nginx 本身接受」 |
| 被验 commit | `c37f319086f8d0c0bf8718d3d5a1b417d0d2ea1c` |

> 一句话：内核侧“接受 ⇒ nginx 可解析、拒绝 ⇒ 覆盖 ADR 显式拒绝面”这两条都被独立证据撑住了；P1 整体仍不可宣称可用——S1/W1/V1 未交付。

## 1. A 组判据（独立复跑）

| # | 判据 | 命令（原文） | 退出码 / 结果 | 关键证据 |
| --- | --- | --- | --- | --- |
| A1 | `pkg/pluginapi` 全量 `-race` | `cd pkg/pluginapi && GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...` | **exit 0** | `ok .../pkg/pluginapi 1.147s`、`ok .../pluginapitest 1.021s`；零 `DATA RACE` |
| A2 | 根仓构建 | `GOWORK=off CGO_ENABLED=1 go build ./...` | **exit 0** | 无编译错误；`internal/core/filewrite` 消费新类目的路径可编译 |
| A3 | 文档门禁 | `bash scripts/docs-check.sh` | **exit 0** | `docs-check: 5 pass, 1 warn, 0 fail`；WARN = 11 份既有文档超 400 行（`CORE/DATA-MODEL/DESIGN-REDUCTION/DETAIL.*/SECURITY`），**不含本提交改动的 `PLUGIN-PROTOCOL.md` / ADR-0028** |
| A4 | `AllowedPrefixes` 断言 | `go test -count=1 -run TestAllowedPrefixesContainsDeclaredClass -v ./internal/core/filewrite/` | **exit 0** | `--- PASS: TestAllowedPrefixesContainsDeclaredClass`；三个新类目 `Dir` 与既有 `nginx.conf.d` 逐字相同，内核白名单从类目派生，无需扩路径 |
| A5 | 四个新测试真实执行 | `go test -v -run 'TestNginxP1\|TestNginxWAFV2\|TestNginxWAFServer\|TestNginxVHostV2' .` | **exit 0** | 22 个顶层测试函数、**268 条 RUN（含子用例）**、`SKIP` 计数 0；四个测试文件共 1136 行 |
| A6 | 现有测试改动审计 | `git show c37f319 -- pkg/pluginapi/nginxwaf_test.go` | 仅 1 处 | 未知策略占位名 `nginx.waf.v2` → `nginx.waf.v9`（v2 自本卡起是真实策略）；断言仍要求错误串含“没有校验实现”，**未放宽** |
| A7 | fuzz 冒烟（独立） | `go test -run='^$' -fuzz='^Fuzz…$' -fuzztime=5s .` ×3 | **exit 0 ×3** | execs：V2 741,530 / Server 461,806 / VHostV2 591,189；无 crash（5s 只作冒烟，不构成证明） |
| A8 | 代码面未漂移 | `git diff --stat c37f319..HEAD -- pkg/pluginapi docs` | **空输出** | 验证时 HEAD=`f753573`（其它 agent 只追加 `.agents/verify/*` 文档）；被验提交的代码/文档面未被后续提交改动 |

## 2. 三类目、三策略与分派（逐项对照 ADR）

### 2.1 三个新类目 vs ADR-0068 §3.1

实现位置：`pkg/pluginapi/filewrite.go:154-192`（`FileWritePrefixClasses`）。独立 module 直接读取该 map 逐字段断言：

| ADR §3.1 字段 | `nginx.waf.p1.d` | `nginx.waf.server.d` | `nginx.site.v2.conf.d` |
| --- | --- | --- | --- |
| `Dir` | `/etc/nginx/conf.d/` | `/etc/nginx/conf.d/` | `/etc/nginx/conf.d/` |
| `Suffix` | `.conf` | **`.inc`** | `.conf` |
| `Mode` / `Owner` | `0644` / `root:root` | `0644` / `root:root` | `0644` / `root:root` |
| `ContentPolicy` | `nginx.waf.v2` | `nginx.waf.server.v1` | `nginx.vhost.v2` |
| `MaxBytes` | 32 KiB | 8 KiB | 256 KiB（= 协议硬顶） |
| `PluginNamePrefix` | `true`（`kore-waf-*`） | `true`（`kore-waf-*`） | `true`（`kore-site-*`） |
| `Dir` 与既有 `nginx.conf.d` 逐字相同 | ✅ | ✅ | ✅ |

判定：**逐项一致**。与 ADR 一致但内核不强制、留给插件契约的项：ADR §3.1 的固定文件名（`kore-waf-p1-maps.conf` / `kore-waf-p1-server.inc` / `kore-site-<domain>.conf`）——类目只强制 `kore-<plugin>-` 前缀与类别后缀（见 P2-2）。

### 2.2 三个策略常量与分派

| 项 | 代码 | 独立验证 |
| --- | --- | --- |
| 策略常量 | `filewrite.go:45-65` | 独立 module 断言与类目绑定值逐字相同；既有 `nginx.vhost.v1` / `nginx.waf.v1` 常量未改 |
| 分派 | `ValidateFileWriteContent`，`filewrite.go:350-370` | 三个类目各用 canonical 正文走统一入口：**合法过**；把策略名改成 `<name>.unknown` 后全部 **fail-closed**（错误含“没有校验实现”） |
| 既有行为 | `git show c37f319 -- pkg/pluginapi/filewrite.go` | 该文件 **0 行删除**，改动纯新增；既有类目/策略一行未改 |

### 2.3 校验器 ↔ ADR 条款映射（抽查）

| ADR | 实现 | 独立结论 |
| --- | --- | --- |
| §3.3 + 附录 A（受限 `map`） | `nginxwafv2.go:71-176`、K-RE `:270-337` | 40 条拒绝 + 7 条接受全部符合预期（§3） |
| §3.4 + 附录 B（`valid_referers` + `if/return`） | `nginxwafserver.go:75-212`、referer `:236-287` | 34 条拒绝 + 5 条接受全部符合预期 |
| §3.2 / §13.1（vhost.v2 唯一固定 include + 委托 v1） | `nginxconf_v2.go:82-174`、常量 `:41-44` | 15 条拒绝 + 6 条接受；剥离 include 后 v1 规则仍生效（`access_log` 等被拒） |
| §3.9 第 3 道门“每 server 一次”前提 | `validateNginxVHostV2ServerInclude` | 多 server 每块各一行通过；任一 server 缺失/重复即拒 |

关于 ADR 两处读法差异，实现取“**每个 server 块恰好一次**”（ADR §3.2 第 1 条 + §3.9 覆盖度门“`.inc` dump 段数 == `server {` 块数”），而非“每文件一次”。该取舍与 ADR 的覆盖度判据自洽，**不构成偏差**；本报告按此口径验证。

## 3. B 组：对抗反证矩阵（独立 module，125 条断言）

### 3.1 方法

- 位置：`/tmp/waf-p1-adv`（**工作区外**，不入库）。
- 独立 module：`module wafp1adv` + `replace github.com/pengtang1024/kore/pkg/pluginapi => /home/pt/Work/GolandProjects/kore-pl/kore/pkg/pluginapi`，只调用导出 API（`ValidateNginxWAFV2Fragment` / `ValidateNginxWAFServerFragment` / `ValidateNginxVHostV2Fragment` / `ValidateFileWriteContent`），**不复用实现者测试夹具、不动仓库内测试**。
- 判定口径：拒绝 = 返回 err；接受 = nil。对“拒绝”另校验错误串命中**目标规则**（如“重复定义”“裸 `.`”“必须早于…return”），防止被 marker/行限等前置检查兜底而误判为覆盖。
- 汇总：`explicitCases=107 totalAssertions=125 acceptSamples=18 divergenceSamples=18 failures=0`，程序 exit 0。

### 3.2 任务卡点名项 → 用例映射

| 任务卡点名项 | 用例 | 结论 |
| --- | --- | --- |
| 重复 map 变量（后者覆盖） | V2-R-01 | 拒绝：“目标变量 `$kore_waf_dup` 重复定义（首次定义在第 2 行）” |
| map 内 include | V2-R-02 | 拒绝：条目必须是 `~*<pattern> 1;` |
| `hostnames` / `volatile` | V2-R-03/04 | 拒绝：map 第一条必须是 `default 0;` / 条目文法拒绝 |
| 非白名单源变量 | V2-R-05 | 拒绝：源变量不在白名单 |
| target 注入 | V2-R-06/40 | 拒绝：目标变量形状非法（含 33 字符超长） |
| `default` 非首行 / 重复 | V2-R-07/08/32 | 拒绝（含 `default 1;`） |
| 引号 / 花括号 / 分号注入 | V2-R-09/10/11/12 | 全部拒绝（含行尾追加指令） |
| 超长 / 超 128 条 | V2-R-13/14 | 拒绝：129 字节、129 条目（128 条接受见 V2-A-02） |
| 裸 `.` | V2-R-15 | 拒绝：裸 `.` 是正则元字符 |
| `(a+)+` / 反向引用 / 前后瞻 / 交替 / `^.*x` | V2-R-16/17/18/19/20/21 | 全部拒绝（含假锚定“连续字面量只有 0 个字符”） |
| server 面 `=` / `~*` / `!-e` | SRV-R-01/02/03 | 拒绝：if 头必须是裸变量 |
| `return` 3xx/URL/文本 | SRV-R-04/05/06 | 拒绝：只允许 403/444 且不得带参数 |
| 嵌套 if / 单行块 / 顶层 return | SRV-R-07/08/09 | 全部拒绝 |
| 9 个 if | SRV-R-10 | 拒绝：超过上限 8（8 个接受见 SRV-A-04/05） |
| 变量不配对 | SRV-R-11/12 | 两个方向都拒绝（invalid 无 referers / referers 无 consumer） |
| referers 2 条 | SRV-R-13 | 拒绝：至多 1 条 |
| IP / 正则 / 端口 | SRV-R-14/15/16（另 17/18 scheme/路径） | 全部拒绝 |
| vhost include 缺失 / 重复 / 位置错 / 非固定 / 多 server | VH-R-01…VH-R-12 | 全部拒绝（含 root 之后、return/rewrite 之后、server_name 之前、顶层/location 内、多 server 缺一） |

### 3.3 全量矩阵（机器生成，逐条给判定 + 实际理由）

### B.1 `nginx.waf.v2` 拒绝（40 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| V2-R-01 | 重复 map 变量（nginx 后者覆盖前者，ADR §9 T12） | 拒绝 | 目标变量 $kore_waf_dup 重复定义（首次定义在第 2 行）——nginx 接受重复 map 且后者覆盖前者，必须在此拒绝 |
| V2-R-02 | map 内 include（nginx 接受，必须拒） | 拒绝 | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "include /tmp/x.conf;"） |
| V2-R-03 | map 内 hostnames 标志 | 拒绝 | map 块的第一条必须是 `default 0;`（当前 "hostnames;"） |
| V2-R-04 | map 内 volatile 标志 | 拒绝 | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "volatile;"） |
| V2-R-05 | 非白名单源变量 $http_host | 拒绝 | 源变量 "$http_host" 不在白名单 {$http_user_agent, $http_referer, $request_uri} 内（R2-MAP-01） |
| V2-R-06 | target 注入（目标变量非 kore_waf_*） | 拒绝 | 目标变量 "$host" 形状非法（必须匹配 ^\$kore_waf_[a-z0-9_]{1,32}$，R2-MAP-02） |
| V2-R-07 | default 非首条 | 拒绝 | map 块的第一条必须是 `default 0;`（当前 "~*sqlmap 1;"） |
| V2-R-08 | default 重复 | 拒绝 | `default 0;` 只允许出现一次且必须是第一条 |
| V2-R-09 | pattern 引号注入 | 拒绝 | pattern 禁止出现 "\""（引号/行内 #/分号/块字符/百分号属注入面） |
| V2-R-10 | pattern 花括号注入 | 拒绝 | pattern 禁止出现 "{"（引号/行内 #/分号/块字符/百分号属注入面） |
| V2-R-11 | pattern 分号注入（跨指令） | 拒绝 | pattern 禁止出现 ";"（引号/行内 #/分号/块字符/百分号属注入面） |
| V2-R-12 | 条目行尾追加指令 | 拒绝 | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "~*sqlmap 1; return 403;"） |
| V2-R-13 | pattern 129 字节超限 | 拒绝 | pattern 超过 128 字节（当前 129） |
| V2-R-14 | 129 条目超限（4 map × 33） | 拒绝 | 条目总数超过上限 128 条 |
| V2-R-15 | 裸 `.`（任意字符，破坏字面量语义） | 拒绝 | 裸 `.` 是正则元字符（任意字符），必须写成 `\.`——只有 `.*` 里的 `.*` 合法 |
| V2-R-16 | 灾难性回溯 (a+)+ | 拒绝 | 正则元字符 "(" 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义） |
| V2-R-17 | 反向引用 \1 | 拒绝 | 转义 "\\1" 不在白名单内（只允许 \. \^ \$ \\| \? \* \+ \( \) \[ \] \{ \} \\，K-04） |
| V2-R-18 | 前视 (?=) | 拒绝 | 正则元字符 "(" 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义） |
| V2-R-19 | 后视 (?<=) | 拒绝 | 正则元字符 "(" 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义） |
| V2-R-20 | 交替 \| | 拒绝 | 正则元字符 "\|" 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义） |
| V2-R-21 | `^.*x` 假锚定 | 拒绝 | `.*` 之前的连续字面量只有 0 个字符（要求 ≥4，K-06） |
| V2-R-22 | `$` 锚点 | 拒绝 | 正则元字符 "$" 不允许（K-RE 只允许字面量 + 可选前导 ^ + 至多一个 .*；元字符需按白名单转义） |
| V2-R-23 | 非 ASCII pattern | 拒绝 | pattern 第 3 个字节 0xe6 不是 ASCII 可打印字符（禁止空白/控制字/非 ASCII） |
| V2-R-24 | CRLF | 拒绝 | 不允许 CR（CRLF 请改为 LF） |
| V2-R-25 | 缺首行 marker | 拒绝 | 必须是 marker "# kore-waf-p1-maps v1 ..."（当前 "map $http_user_agent $kore_waf_x {"） |
| V2-R-26 | 单行 map 块 | 拒绝 | map 头必须是 `map $<源变量> $<目标变量> {`（单空格分隔、`{` 在行尾，当前 "map $http_user_agent $kore_waf_x { default 0; ~*sqlmap 1; }"… |
| V2-R-27 | geo 块 | 拒绝 | map 头必须是 `map $<源变量> $<目标变量> {`（单空格分隔、`{` 在行尾，当前 "geo $geo {"） |
| V2-R-28 | 5 个 map 超限 | 拒绝 | map 块数超过上限 4 |
| V2-R-29 | 9 条无锚定 | 拒绝 | 无 `^` 的 pattern 超过上限 8 条（无锚定 pattern 会扫描整个输入） |
| V2-R-30 | `~` 区分大小写（只允许 ~*） | 拒绝 | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "~sqlmap 1;"） |
| V2-R-31 | 同一 map pattern 重复 | 拒绝 | 同一 map 内 pattern "^sqlmap" 重复（首次在第 4 行） |
| V2-R-32 | default 1 | 拒绝 | map 块的第一条必须是 `default 0;`（当前 "default 1;"） |
| V2-R-33 | 条目值非 1 | 拒绝 | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "~*sqlmap 0;"） |
| V2-R-34 | 只有 default 的空 map | 拒绝 | map 块 $kore_waf_x 至少需要一条 `~*<pattern> 1;` 条目（只有 default 的 map 无意义） |
| V2-R-35 | 多余 } | 拒绝 | map 头必须是 `map $<源变量> $<目标变量> {`（单空格分隔、`{` 在行尾，当前 "}"） |
| V2-R-36 | 额外注释行 | 拒绝 | 注释只允许首行的 marker（行内 # 与额外注释一律拒绝） |
| V2-R-37 | 块内空行 | 拒绝 | map 块内不允许空行（空行只允许出现在块之间） |
| V2-R-38 | map 未闭合 | 拒绝 | map 块未闭合（缺少 }） |
| V2-R-39 | 两个 .* | 拒绝 | pattern 至多允许一个 `.*`（K-05） |
| V2-R-40 | 目标变量 33 字符超长 | 拒绝 | 目标变量 "$kore_waf_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" 形状非法（必须匹配 ^\$kore_waf_[a-z0-9_]{1,32}$，R2-MAP-02） |

### B.2 `nginx.waf.v2` 接受（7 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| V2-A-01 | canonical 双 map | 接受 | 通过（符合预期） |
| V2-A-02 | 满配 4 map / 128 条目 | 接受 | 通过（符合预期） |
| V2-A-03 | pattern 恰好 128 字节 | 接受 | 通过（符合预期） |
| V2-A-04 | 无锚定 + 单个 .* | 接受 | 通过（符合预期） |
| V2-A-05 | 转义元字符 | 接受 | 通过（符合预期） |
| V2-A-06 | $http_referer 源变量 | 接受 | 通过（符合预期） |
| V2-A-07 | 无锚定字面子串 | 接受 | 通过（符合预期） |

### B.3 `nginx.waf.server.v1` 拒绝（34 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| SRV-R-01 | if 条件 `=` | 拒绝 | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if ($http_user_agent = sqlm… |
| SRV-R-02 | if 内联正则 ~* | 拒绝 | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if ($http_user_agent ~* ^sq… |
| SRV-R-03 | if 文件测试 !-e | 拒绝 | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if (!-e $request_filename) … |
| SRV-R-04 | return 3xx + URL | 拒绝 | `return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 "301 http://evil.example"） |
| SRV-R-05 | return 文本 | 拒绝 | `return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 "200 \"blocked\""） |
| SRV-R-06 | return 404（非 403/444） | 拒绝 | `return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 "404"） |
| SRV-R-07 | 嵌套 if | 拒绝 | if 体内只允许 `    return <403\|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，… |
| SRV-R-08 | 单行 if 块 | 拒绝 | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if ($kore_waf_h) { return 4… |
| SRV-R-09 | 顶层 return | 拒绝 | return 只允许出现在 if 块内（顶层 return 会无条件短路，不属于 P1 执行面） |
| SRV-R-10 | 9 个 if | 拒绝 | if 块数超过上限 8 |
| SRV-R-11 | $invalid_referer 无 valid_referers | 拒绝 | if ($invalid_referer) 必须与 valid_referers 配对（当前没有 valid_referers） |
| SRV-R-12 | valid_referers 无 consumer | 拒绝 | valid_referers 存在但缺少 `if ($invalid_referer)` consumer（指令无消费者属生成器 bug） |
| SRV-R-13 | 2 条 valid_referers | 拒绝 | valid_referers 至多 1 条（首次在第 2 行） |
| SRV-R-14 | valid_referers IP | 拒绝 | valid_referers 不接受 IP 地址 "1.2.3.4"（只允许主机名） |
| SRV-R-15 | valid_referers 正则 | 拒绝 | valid_referers 不接受正则形式 "~\\.google\\."（§9 T9 证明 nginx 接受，必须由策略拒绝） |
| SRV-R-16 | valid_referers 端口 | 拒绝 | 域名 "example.com:8080" 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |
| SRV-R-17 | valid_referers scheme | 拒绝 | 域名 "http://example.com" 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |
| SRV-R-18 | valid_referers 路径 | 拒绝 | 域名 "/path" 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |
| SRV-R-19 | 33 个 referer 域名 | 拒绝 | valid_referers 域名数超过上限 32 |
| SRV-R-20 | 关键字乱序 | 拒绝 | 关键字顺序固定 none → blocked → server_names 且各至多一次（当前 "none" 重复或乱序） |
| SRV-R-21 | if 体内 rewrite | 拒绝 | if 体内只允许 `    return <403\|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，… |
| SRV-R-22 | if 体内 set | 拒绝 | if 体内只允许 `    return <403\|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，… |
| SRV-R-23 | if 体内 add_header | 拒绝 | if 体内只允许 `    return <403\|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，… |
| SRV-R-24 | if 变量非白名单（大写） | 拒绝 | if 条件只允许裸变量 $kore_waf_<...> 或 $invalid_referer（当前 $Kore_waf_x） |
| SRV-R-25 | if 变量 $http_user_agent | 拒绝 | if 条件只允许裸变量 $kore_waf_<...> 或 $invalid_referer（当前 $http_user_agent） |
| SRV-R-26 | invalid_referer 重复 if | 拒绝 | 变量 $invalid_referer 重复出现在多个 if 中（首次在第 3 行） |
| SRV-R-27 | 缺 marker | 拒绝 | 必须是 marker "# kore-waf-p1-server v1 ..."（当前 "map $http_user_agent $x {"） |
| SRV-R-28 | 多余 } | 拒绝 | 多余的 } |
| SRV-R-29 | if 体内两条 return | 拒绝 | if 体内只允许一条 `return`（禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块） |
| SRV-R-30 | if 空体 | 拒绝 | if 块（第 2 行）缺少体指令 `    return 403\|444;` |
| SRV-R-31 | valid_referers 双空格 | 拒绝 | valid_referers 的参数之间必须是单个空格 |
| SRV-R-32 | referer 域名尾点 | 拒绝 | 域名 "example.com." 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |
| SRV-R-33 | 裸 *. referer | 拒绝 | 域名 "*." 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |
| SRV-R-34 | 裸 * referer | 拒绝 | 域名 "*" 形状非法（只允许全小写主机名或 `*.` 前缀的主机名；禁止裸 * / IP / 端口 / scheme / 路径 / 引号 / 变量） |

### B.4 `nginx.waf.server.v1` 接受（5 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| SRV-A-01 | canonical（3 if + referers） | 接受 | 通过（符合预期） |
| SRV-A-02 | 最小正例（仅 1 个 if） | 接受 | 通过（符合预期） |
| SRV-A-03 | 通配域名 referer | 接受 | 通过（符合预期） |
| SRV-A-04 | 满配 8 if + referers | 接受 | 通过（符合预期） |
| SRV-A-05 | 8 if 无 referers | 接受 | 通过（符合预期） |

### B.5 `nginx.vhost.v2` 拒绝（15 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| VH-R-01 | 缺固定 include | 拒绝 | 第 1 行的 server 块缺少固定 include `include /etc/nginx/conf.d/kore-waf-*.inc;`（ADR-0068 §3.2：每个 server 块必须恰好一行，否则该 se… |
| VH-R-02 | 同一 server 重复 include | 拒绝 | 第 1 行的 server 块出现 2 次固定 include（首个在第 4 行；每个 server 块恰好一次） |
| VH-R-03 | include 在 root 之后 | 拒绝 | 固定 include 必须在 root 之前（位置契约：server_name/TLS 之后、root 之前） |
| VH-R-04 | include 在 return 之后 | 拒绝 | 固定 include 必须早于该 server 内任何 return（否则 80→443 跳转 server 会短路 WAF） |
| VH-R-05 | include 在 location rewrite 之后 | 拒绝 | 固定 include 必须早于该 server 内任何 rewrite（nginx 按配置顺序执行 rewrite） |
| VH-R-06 | include 在 server_name 之前 | 拒绝 | 固定 include 必须出现在 listen / server_name / TLS 指令之后（ADR-0068 §3.2 第 2 条） |
| VH-R-07 | 非固定路径 include | 拒绝 | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） |
| VH-R-08 | 带引号 include | 拒绝 | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） |
| VH-R-09 | 变量路径 include | 拒绝 | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） |
| VH-R-10 | 顶层 include | 拒绝 | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） |
| VH-R-11 | location 内 include | 拒绝 | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） |
| VH-R-12 | 多 server 中一个缺 include | 拒绝 | 第 1 行的 server 块缺少固定 include `include /etc/nginx/conf.d/kore-waf-*.inc;`（ADR-0068 §3.2：每个 server 块必须恰好一行，否则该 se… |
| VH-R-13 | v1 规则仍生效（access_log） | 拒绝 | 无条件拒绝 access_log —— 以 root master 打开/创建任意文件，可写 /etc/cron.d、/etc/ld.so.preload、口令文件（§2 #4/#5） |
| VH-R-14 | http 块 | 拒绝 | 不支持的块指令 "http"（只允许 server/location/if） |
| VH-R-15 | 空片段 | 拒绝 | 至少需要一个 server 块 |

### B.6 `nginx.vhost.v2` 接受（6 条）

| 编号 | 对抗输入 / 目的 | 判定 | 理由（实际错误串） |
| --- | --- | --- | --- |
| VH-A-01 | 单 server | 接受 | 通过（符合预期） |
| VH-A-02 | 双 server（跳转 + 站点） | 接受 | 通过（符合预期） |
| VH-A-03 | 零缩进 include | 接受 | 通过（符合预期） |
| VH-A-04 | location if/rewrite 在 include 之后 | 接受 | 通过（符合预期） |
| VH-A-05 | 三 server 中的两 server | 接受 | 通过（符合预期） |
| VH-A-06 | site 形态（PHP + 伪静态 + 精确重定向） | 接受 | 通过（符合预期） |

## 4. C 组：nginx 真差分（`nginx:alpine` 1.31.9）

### 4.1 环境与命令

```bash
# 镜像：nginx:alpine（容器内 nginx/1.31.9）
docker run --rm nginx:alpine nginx -v
# 组合上下文：accept 样本按 kind 放进 http{} / server{} / 整个 vhost 片段；
# 固定 include 目标 /etc/nginx/conf.d/kore-waf-p1-server.inc 以只读目录挂载。
/tmp/waf-p1-adv/nginx-diff.sh
# 输出：accept-* 18/18 EXIT=0；divergence-* 18/18 EXIT=0；DOCKER_EXIT=0
```

### 4.2 接受样本：策略接受 ⇒ 真 nginx `-t` exit 0（18/18）

| 样本 | 上下文 | nginx -t |
| --- | --- | --- |
| SRV-A-01 | server | exit 0 |
| SRV-A-02 | server | exit 0 |
| SRV-A-03 | server | exit 0 |
| SRV-A-04 | server | exit 0 |
| SRV-A-05 | server | exit 0 |
| V2-A-01 | http | exit 0 |
| V2-A-02 | http | exit 0 |
| V2-A-03 | http | exit 0 |
| V2-A-04 | http | exit 0 |
| V2-A-05 | http | exit 0 |
| V2-A-06 | http | exit 0 |
| V2-A-07 | http | exit 0 |
| VH-A-01 | vhost | exit 0 |
| VH-A-02 | vhost | exit 0 |
| VH-A-03 | vhost | exit 0 |
| VH-A-04 | vhost | exit 0 |
| VH-A-05 | vhost | exit 0 |
| VH-A-06 | vhost | exit 0 |

补充：18 个接受样本覆盖 `nginx.waf.v2` 满配 4 map/128 条、128 字节 pattern、`.*`、转义元字符；`nginx.waf.server.v1` canonical / 8 if + referers / 通配域名；`nginx.vhost.v2` 单/双 server、跳转 server、零缩进 include、location if+rewrite，以及**site 形态**（PHP `fastcgi_pass` + 伪静态 `try_files` + `location = /old` 的 301 重定向）。

### 4.3 策略拒绝但 nginx 本身接受的高危项（18/18）

| 样本 | 上下文 | 策略拒绝理由（摘要） | nginx -t |
| --- | --- | --- | --- |
| DIV-01 | http | 目标变量 $kore_waf_dup 重复定义（首次定义在第 2 行）——nginx 接受重复 map 且后者覆盖前者，必须在此拒绝 | exit 0 |
| DIV-02 | http | map 块的第一条必须是 `default 0;`（当前 "hostnames;"） | exit 0 |
| DIV-03 | http | 条目必须是 `~*<pattern> 1;`（单空格分隔、值只允许字面量 1、分号在行尾；当前 "volatile;"） | exit 0 |
| DIV-04 | http | map 块的第一条必须是 `default 0;`（当前 "include /work/includes/map-extra.conf;"） | exit 0 |
| DIV-05 | http | map 头必须是 `map $<源变量> $<目标变量> {`（单空格分隔、`{` 在行尾，当前 "geo $kore_geo {"） | exit 0 |
| DIV-06 | server | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if ($http_user_agent ~* ^sq… | exit 0 |
| DIV-07 | server | if 体内只允许 `    return <403\|444>;`（4 空格缩进；禁止 rewrite / set / break / add_header / try_files / proxy_pass / 嵌套块，… | exit 0 |
| DIV-08 | server | valid_referers 不接受正则形式 "~\\.google\\."（§9 T9 证明 nginx 接受，必须由策略拒绝） | exit 0 |
| DIV-09 | server | `return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 "301 http://evil.example"） | exit 0 |
| DIV-10 | server | `return` 只允许 403 / 444 且不得带参数（URL 形式是开放重定向面、文本形式是反射面，当前 "200 \"blocked\""） | exit 0 |
| DIV-11 | server | if 块数超过上限 8 | exit 0 |
| DIV-12 | server | return 只允许出现在 if 块内（顶层 return 会无条件短路，不属于 P1 执行面） | exit 0 |
| DIV-13 | server | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if ($kore_waf_h = 1) {"） | exit 0 |
| DIV-14 | server | if 头必须是 `if ($<变量>) {`（裸变量、单空格、{ 在行尾；禁止 = != ~ ~* !~ / 字面量 / 括号运算 / -f -e 文件测试，当前 "if (!-e $request_filename) … | exit 0 |
| DIV-15 | server | valid_referers 不接受 IP 地址 "1.2.3.4"（只允许主机名） | exit 0 |
| DIV-16 | vhost | 无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7） | exit 0 |
| DIV-17 | vhost | 第 1 行的 server 块缺少固定 include `include /etc/nginx/conf.d/kore-waf-*.inc;`（ADR-0068 §3.2：每个 server 块必须恰好一行，否则该 se… | exit 0 |
| DIV-18 | vhost | 固定 include 必须在 root 之前（位置契约：server_name/TLS 之后、root 之前） | exit 0 |


### 4.4 高危项：策略拒绝 ∧ nginx 本身接受

见 §4.3 表中 `DIV-01`…`DIV-18` 行（同一批 18 条）。代表性收窄理由：

| 高危项 | nginx 行为 | 策略为何必须拒绝（ADR） |
| --- | --- | --- |
| 重复 `map` 变量（DIV-01） | `-t` exit 0，后者覆盖前者 | §9 T12：只查 marker 会误报“已生效”，必须内容层拒绝 |
| `map` 的 `hostnames` / `volatile` / `include`（DIV-02/03/04） | `-t` exit 0 | 匹配语义变化 / 每请求重算 / master 任意文件读 |
| `geo` + `include`（DIV-05） | `-t` exit 0 | 文件读 + 可伪造头信任；P1 无需求，整体拒绝 |
| `if` 内联正则 / `!-e` / `=`（DIV-06/13/14） | `-t` exit 0 | 攻击者数据进每请求正则 / 条件运算扩大语义面 |
| `if` 体内 `rewrite`（DIV-07） | `-t` exit 0 | URI 改写与 site 伪静态互相干扰 |
| `valid_referers ~regex`（DIV-08） | `-t` exit 0 | 正则 DoS 与匹配面扩大 |
| `return 301 URL` / `return 200 "text"`（DIV-09/10） | `-t` exit 0 | 开放重定向 / 响应反射面 |
| 9 个 `if`（DIV-11） | `-t` exit 0 | 上限收窄（有界成本） |
| 顶层 `return`（DIV-12） | `-t` exit 0 | 无条件短路，不属执行面 |
| `valid_referers` IP（DIV-15） | `-t` exit 0 | 只允许主机名（RS-REF-04） |
| vhost 任意 include（DIV-16） | `-t` exit 0 | v1 无条件拒 include；固定 include 是唯一例外 |
| vhost 缺固定 include / 位置在 root 之后（DIV-17/18） | `-t` exit 0 | 覆盖不全 / 位置契约（否则跳转 server 不执行 WAF） |

诚实说明：最初把“同一 server 重复固定 include”列为差分候选，实测 nginx 自身以 `conflicting parameter "*.example.com"` 拒绝（同一 `valid_referers` 被 include 两次），**不属于“nginx 接受”**，故未计入 18 条；策略仍更早拒绝该形态。

### 4.5 全布局 smoke（ADR §9 T1/T15 复核）

```bash
# conf.d 同时放：maps.conf（http 自动 include）、server.inc（.inc 不被 *.conf 匹配）、site vhost（server 内固定 include）
docker run --rm -v <conf.d>:/etc/nginx/conf.d:ro nginx:alpine nginx -t
# => "syntax is ok" / "test is successful"，exit 0
# nginx -T 中 "kore-waf-p1-maps v1" 1 次、"kore-waf-p1-server v1" 1 次
# 反证：把同一 .inc 直接 include 进 http{} => exit 1
#   [emerg] "valid_referers" directive is not allowed here .../kore-waf-p1-server.inc:2
```

结论：`.conf`/`.inc` 后缀分工是**承重设计**——`.inc` 不会被 http 的 `*.conf` 自动加载，只能由 server 内固定 include 引入；默认 nginx.conf 下全布局 `-t` 通过。

## 5. P0 / P1 / P2

### P0（阻断，必须修）

**无。**

### P1（安全缺陷，必须修）

**无。** 独立对抗没有找到“策略接受但违反 ADR 显式拒绝面”的输入；18 条“nginx 接受但策略拒绝”的高危项全部落在收窄侧。

### P2（非阻断观察 / 下游契约依赖）

1. **P2-1 `nginx.vhost.v2` 的位置锚点跨层偏严**：`root` / `return` / `rewrite` 取整个 server（含 `location` 内）最靠前的 token，因此“include 在某个 location 之后”会被拒，即使该 location 内指令在 nginx 执行序上晚于 server rewrite 阶段。这是 fail-closed 的更严口径，不是漏洞；**S1 必须把 include 插在 `root` 与所有 location 之前**（当前 site render 的插入点满足）。建议 S1 用例固定“location 内 return/rewrite 在 include 之后”的形态。
2. **P2-2 固定文件名是协议契约、内核不强制**：类目只强制 `kore-<plugin>-` 前缀 + `.conf`/`.inc` 后缀；ADR §3.1 的固定文件名需 W1/S1 按常量渲染。若写错名，内容策略仍守门，但 W1 的 `nginx -T` 唯一性/覆盖度门可能按约定匹配不到，需 W1 用例覆盖。
3. **P2-3 执行面单文件无法自证变量已定义**：`nginx.waf.server.v1` 接受 `$kore_waf_*` 而不检查声明面是否存在（ADR §3.10 已定义为“显式坏”，`nginx -t` 会失败）。W1 不得跳过第 2/3 道门；本卡 C 组组合上下文已为每个引用变量补 map 后才跑 `-t`。
4. **P2-4 `vhost.v2` 的 include 行对 CRLF 敏感**：带 `\r` 的 include 行不会被识别为固定行，随后被 v1 以“无条件拒绝 include”拒绝；其余行 CRLF 由 v1 tokenizer 当空白接受。属“更严”的不一致，site 输出 LF，无安全影响；若未来宿主配置为 CRLF 需留意。
5. **P2-5 `nginx.waf.v2` marker 只校验前缀**：marker 是注释行，不承担安全控制；内容策略仍是唯一安全边界。“文件由生成器产出”只能由 W1 写入链路保证，marker 不能证明来源。

## 6. 诚实边界（本轮未覆盖）

1. **未实现/未验证 P1-W1 四道门**：`nginx -T` 唯一性、覆盖度（`.inc` 段数 == site vhost `server {` 数）、回滚、reload 失败处理均不在 c37f319；本卡只说“策略门可用”，不说四道门可用。
2. **未实现 P1-S1**：site 尚未改；本轮以“site 形态 vhost + 固定 include”证明内核可承载（VH-A-06），不等于 S1 已验收。TLS 形态 vhost 未进容器（缺证书夹具）；vhost.v2 对 TLS 是委托既有 v1，S1/W1 真机需补带证书的 `nginx -t`。
3. **未做运行时 E2E**：UA 403 / 目录扫描 444 / 防盗链 403 的真实请求行为、reload 后旧 worker 排空、多 vhost 覆盖度，属 P1-V1。
4. **nginx 单版本**：只测 `nginx:alpine` 1.31.9；未覆盖其它发行版/OpenResty/njs 变体。
5. **fuzz 只是 5s 冒烟**（3 目标、~180 万 execs 合计），不是证明；`-race` 全量已跑。
6. **版本/发版依赖**：当前最新 tag `v0.1.13`，而 ADR §3.2 要求 S1 `requires_kore >= 0.1.15`；K1/K2 已提交但未发版。S1 代码可开工，发版前必须补 kore 版本 bump 与 tag，否则 S1 的 `requires_kore` 无法满足。
7. **并发工作区**：验证期间 HEAD 由 `bb911ca` 前移到 `f753573`（其它 agent 的 `.agents/verify/*` 文档提交）；`git diff --stat c37f319..HEAD -- pkg/pluginapi docs` 为空，被验代码/文档面未漂移。
8. **未改测试/评分/E2E 资产**：本卡只读仓库、只在 `/tmp` 建独立 module；工作区仅新增本报告。

## 7. 放行结论与 P1-S1 前置清单

**结论：PASS，可放行 P1-S1。** 内核侧三个类目、三个策略、三个校验器、分派、文档同步与 nginx 可解析性均有独立证据；未发现 P0/P1。

S1 开工/验收必须同时满足（缺一不可）：

1. 用导出常量 `pluginapi.NginxWAFP1IncludeDirective` / `NginxWAFP1IncludePath` 渲染 include 行，**不要手写第二份字面量**。
2. 每个渲染出的 `server {}`（含 `force_https` 的 80→443 跳转 server）**各恰好一行**；位置：`listen` / `server_name` / TLS 之后、`root` 之前、任何 `return` / `rewrite` 之前。
3. 写盘切到 `nginx.site.v2.conf.d` + `nginx.vhost.v2`；旧类目 `nginx.conf.d` / `nginx.vhost.v1` 保留可用。
4. 升级后**重渲染全部**已管理 vhost；失败按 ADR §13.1/§13.3 回退 v1（不得停留半升级态）。
5. 版本：`requires_kore >= 0.1.15` 必须由 kore 发版卡先满足（当前 tag `v0.1.13`）。
6. P1 整体对外仍按“P0 CC + nft”表述，直至 S1 + W1 + P1-V1 全部验收。

## 8. 复现材料

| 材料 | 路径（工作区外，未入库） |
| --- | --- |
| 独立对抗 module | `/tmp/waf-p1-adv/go.mod`（`replace` 本地 `pkg/pluginapi`） |
| 对抗程序 | `/tmp/waf-p1-adv/main.go` |
| 矩阵输出 | `/tmp/waf-p1-adv/run.log`、`/tmp/waf-p1-adv/out/results.json` |
| nginx 差分 harness | `/tmp/waf-p1-adv/nginx-diff.sh`、`/tmp/waf-p1-adv/nginx-diff.log` |
| 全布局 smoke 夹具 | `/tmp/waf-p1-adv/layout/` |

```text
# A 组（在 kore 仓内）
cd pkg/pluginapi && GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...   # exit 0
GOWORK=off CGO_ENABLED=1 go build ./...                                                   # exit 0
bash scripts/docs-check.sh                                                                # exit 0
go test -count=1 -run TestAllowedPrefixesContainsDeclaredClass ./internal/core/filewrite/ # exit 0

# B/C 组（独立 module + 容器）
cd /tmp/waf-p1-adv && GOWORK=off GOFLAGS=-mod=mod go run .   # explicitCases=107 totalAssertions=125 failures=0
/tmp/waf-p1-adv/nginx-diff.sh                                # accept 18/18、divergence 18/18 exit 0
```
