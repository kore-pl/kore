# task-24 · WAF 协议层 + `--scenario` 包摘要 · 独立验收（G-09 · R2）

> **角色**：`verifier-r2-security`（独立于实现者 `waf-l7-proto` / `scenario-sha`；G-09：implementer ≠ verifier）
> **被验提交**：`c8d6df2`（`feat(pluginapi): nginx.waf.conf.d 类目 + nginx.waf.v1 内容策略`）、`09f8f2c`（`fix(kored): --scenario 包摘要 fail-closed`）
> **验收时间**：2026-11-30 18:29–18:50（Asia/Shanghai）
> **验收基线**：起始 HEAD `aa4722f`；期间其他 agent 追加 `d1da4cf` / `a4bd8c2`（均只新增 `.agents/verify/*.md`），被验路径 `git status` 干净（§6.9）
> **纪律**：只读被验代码；对抗用例自写自跑；不修改被验代码/测试；不 push / 不 amend / 不 `git add .`；本文件是唯一提交物。
> **总评**：**PASS（有条件）**——实现符合 [ADR-0062](../../docs/DECISIONS/0062-nginx-waf-conf-d-category.md) / [ADR-0067](../../docs/DECISIONS/0067-scenario-offline-package-digest.md) 的权威口径，未发现 P0；1 项任务卡与 ADR 的规格冲突（P1-1）待 lead 裁决，2 项文档/加固观察（P2）。

## 1. 判据总表

| 编号 | 判据 | 结果 | 证据 |
| --- | --- | --- | --- |
| A1 | `pkg/pluginapi` `go test -race ./...` | ✅ PASS（exit 0） | §2 A1 |
| A2-1 | 合法 CC 片段 PASS | ✅ PASS | §3.2 15/15 |
| A2-2 | 块指令 `server`/`location`/`if`/`upstream`/`map`/`geo` 全拒 | ✅ PASS | §3.1 6/6 |
| A2-3 | 指令 >8 条 | ✅ PASS | `nine-directives` |
| A2-4 | 缺 `limit_req` | ✅ PASS | `missing-limit-req` |
| A2-5 | `limit_req_zone` 参数 ≠3 | ✅ PASS | 2 参数 / 4 参数两例 |
| A2-6 | key ≠ `$binary_remote_addr` | ✅ PASS | `key-not-binary` |
| A2-7 | zone 名无 `kore_waf_` 前缀 / 形状非法 | ✅ PASS | `zone-no-prefix` / `zone-upper` |
| A2-8 | size >16m | ✅ PASS | `17m` / `0` / `10x` 拒；`16m` 接受 |
| A2-9 | rate 0 / 1001 | ✅ PASS | `0r/s` / `1001r/s` / `10r/h` 拒；1 / 1000 / r/m 接受 |
| A2-10 | `limit_conn` 写成 `zone=` | ✅ PASS | `conn-zone-eq` |
| A2-11 | 引用未定义 zone（含跨族） | ✅ PASS | `undefined-zone` / `cross-family-ref` |
| A2-12 | 先引用后定义 | ⚠️ **P1-1** | 实际 **ACCEPT**；符合 ADR-0062 §8.2 R-DIR-03 / §9.4（判存在性），与任务卡「必须拒」及 ADR §3.2 括注冲突 |
| A2-13 | `limit_req_status 200` | ✅ PASS | 200 / 400 拒；429 / 503 接受 |
| A2-14 | 引号 / 续行 / 行内 `#` / 分号注入 / `{ }` / `%` / `$` 位置 / 非 ASCII | ✅ PASS | §3.1 共 11 例 |
| A2-15 | 类目与策略强绑定 | ✅ PASS | `nginx.waf.conf.d` + `nginx.vhost.v1` 拒；反向也拒 |
| A2-16 | 错误可读 | ✅ PASS | 拒绝消息均含行号 / 字节位置（片段级条件除外）+ 具体理由；62/62 均通过可读性断言 |
| A3-1 | `filewrite.go` 类目字段与 ADR-0062 §3.1 逐项一致 | ✅ PASS | §4.1 8/8 字段 |
| A3-2 | `PLUGIN-PROTOCOL` 类目表已更新 | ✅ PASS | §4.2（行 207 + 策略段行 219） |
| B1 | 三档优先级代码确认 | ✅ PASS | §4.3 |
| B2 | fail-closed 代码确认 | ✅ PASS | 规划期解析，`ResolveErr != nil` 不进入单装 |
| B3 | `go test -count=1 ./cmd/kored/...` | ✅ PASS（exit 0） | §2 B3 |
| B4-1 | 无 sidecar 且索引无 `id@version` → 失败且未调用安装 | ✅ PASS | 用例 A：exit 2；state 目录不存在；无 `配置:` 行 |
| B4-2 | sidecar 正确 → 进入安装 | ✅ PASS | 用例 B / B2 / K：exit 0；`installed advpkg 0.1.0` |
| B4-3 | sidecar 错 → 拒绝 | ✅ PASS | 用例 C（摘要不符）/ F（大写）/ G（空）：exit 2 |
| B4-4 | 索引命中且索引 sha 与包不符 → 拒绝 | ✅ PASS | 用例 D：exit 2；sidecar 正确也不采用（索引优先） |
| B4-5 | `--package` 缺 `--sha256` 仍 exit 2 | ✅ PASS | 用例 I：exit 2 + 可操作文案 |

## 2. 命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| A1 | `cd pkg/pluginapi && GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-vw GOTMPDIR=/tmp/gotmp-vw go test -count=1 -race ./...` | **0** | `ok .../pkg/pluginapi 1.176s`；`ok .../pkg/pluginapi/pluginapitest 1.026s` |
| A2 | `cd /tmp/kore-verify-r2/wafadv && GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-vw GOTMPDIR=/tmp/gotmp-vw go test -count=1 -v ./...` | **0** | `PASS`；8 个测试函数；62 拒绝 + 15 接受，全部 OK |
| B3 | `go test -count=1 ./cmd/kored/...` | **0** | `ok github.com/pengtang1024/kore/cmd/kored 12.976s` |
| B4 | 14 条黑盒（见 §3.4） | **0/2 按预期** | 见 §3.4；无一例偏离预期退出码 |
| 附 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`（WARN 为既有行数越界，与本卡无关） |

> 说明：A1 的 `-race` 是任务卡指定；B3 沿用任务卡原文（未加 `-race`，见 §6.1）。

## 3. 对抗用例矩阵

### 3.1 WAF 拒绝矩阵（62 例，全部被拒且错误可读）

测试入口：`pa.ValidateFileWriteContent(&FileWrite{PrefixClass:"nginx.waf.conf.d", Mode:"0644", ContentPolicy:"nginx.waf.v1"})`。每例同时断言：`err != nil`、错误含预期理由、带 `nginx WAF 片段第 N 行`（片段级条件与公共前置错误改为断言各自的可读文案）。下表「实测拒绝理由」为测试日志原文（截断 120 字符）。

| # | 用例 id | 实测拒绝理由 |
| --- | --- | --- |
| 1 | `block-server` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 2 | `block-location` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 3 | `block-if` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 4 | `block-upstream` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 5 | `block-map` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 6 | `block-geo` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 7 | `brace-close-only` | nginx WAF 片段第 1 行：不允许任何块（{ }）：WAF 片段只允许顶层叶子指令 |
| 8 | `nine-directives` | nginx WAF 片段第 9 行：指令数超过上限 8 条 |
| 9 | `missing-limit-req` | nginx WAF 片段至少需要一条 limit_req 指令（只有 zone 定义或 limit_conn 的片段没有意义） |
| 10 | `req-zone-args-2` | nginx WAF 片段第 1 行：limit_req_zone 必须恰好 3 个参数 <key> zone=<名>:<大小> rate=<n>r/s\|r/m（当前 2 项） |
| 11 | `req-zone-args-4` | nginx WAF 片段第 1 行：limit_req_zone 必须恰好 3 个参数 <key> zone=<名>:<大小> rate=<n>r/s\|r/m（当前 4 项） |
| 12 | `key-not-binary` | nginx WAF 片段第 1 行：limit_req_zone 的 key 只允许 $binary_remote_addr（当前 "$request_uri"） |
| 13 | `zone-no-prefix` | nginx WAF 片段第 1 行：zone 名 "wafcc" 形状非法（必须匹配 ^kore_waf_[a-z0-9_]{1,32}$） |
| 14 | `zone-upper` | nginx WAF 片段第 1 行：zone 名 "kore_waf_CC" 形状非法（必须匹配 ^kore_waf_[a-z0-9_]{1,32}$） |
| 15 | `size-17m` | nginx WAF 片段第 1 行：zone 大小必须在 1..16m 之间（当前 "17m"） |
| 16 | `size-0` | nginx WAF 片段第 1 行：zone 大小必须在 1..16m 之间（当前 "0"） |
| 17 | `size-nonnumeric` | nginx WAF 片段第 1 行：zone 大小 "10x" 不是合法 size 写法（例：10m / 512k） |
| 18 | `rate-0` | nginx WAF 片段第 1 行：rate 必须在 1..1000 之间（当前 0） |
| 19 | `rate-1001` | nginx WAF 片段第 1 行：rate 必须在 1..1000 之间（当前 1001） |
| 20 | `rate-rh` | nginx WAF 片段第 1 行：rate 必须是 <1..1000>r/s 或 <1..1000>r/m（只允许 r/s、r/m，当前 "rate=10r/h"） |
| 21 | `conn-zone-eq` | nginx WAF 片段第 4 行：limit_conn 的语法是 <zone名> <数量>，不得写 zone=<名>（nginx 会把 zone=... 当成 zone 名） |
| 22 | `conn-zone-args-3` | nginx WAF 片段第 1 行：limit_conn_zone 必须恰好 2 个参数 <key> zone=<名>:<大小>（当前 3 项） |
| 23 | `conn-args-1` | nginx WAF 片段第 4 行：limit_conn 必须恰好 2 个参数 <zone名> <1..10000>（当前 1 项） |
| 24 | `conn-10001` | nginx WAF 片段第 4 行：limit_conn 的连接数必须在 1..10000 之间（当前 10001） |
| 25 | `undefined-zone` | nginx WAF 片段第 1 行：limit_req 引用的 zone "kore_waf_missing" 未在本片段内定义（本策略要求片段自包含） |
| 26 | `cross-family-ref` | nginx WAF 片段第 2 行：limit_req 引用的 zone "kore_waf_conn" 未在本片段内定义（本策略要求片段自包含） |
| 27 | `duplicate-zone` | nginx WAF 片段第 2 行：zone "kore_waf_cc" 重复定义（首次定义在第 1 行） |
| 28 | `req-burst-0` | nginx WAF 片段第 2 行：burst 必须在 1..1000 之间（当前 0） |
| 29 | `req-burst-1001` | nginx WAF 片段第 2 行：burst 必须在 1..1000 之间（当前 1001） |
| 30 | `req-nodelay-twice` | nginx WAF 片段第 2 行：limit_req 参数只允许 zone=<名> [burst=<1..1000>] [nodelay]（顺序固定，当前 ["zone=kore_waf_cc" "nodelay" "nodelay"]） |
| 31 | `req-nodelay-then-burst` | nginx WAF 片段第 2 行：limit_req 参数只允许 zone=<名> [burst=<1..1000>] [nodelay]（顺序固定，当前 ["zone=kore_waf_cc" "nodelay" "burst=20"]… |
| 32 | `req-args-4` | nginx WAF 片段第 2 行：limit_req 参数只允许 zone=<名> [burst=<1..1000>] [nodelay]（当前 4 项） |
| 33 | `req-no-zone-eq` | nginx WAF 片段第 2 行：参数必须以 zone=<名> 开头（当前 "kore_waf_cc"） |
| 34 | `status-200` | nginx WAF 片段第 3 行：limit_req_status 只允许 429 / 503（默认 503；nginx 本身接受 400–599，本策略收窄，当前 "200"） |
| 35 | `status-400` | nginx WAF 片段第 3 行：limit_req_status 只允许 429 / 503（默认 503；nginx 本身接受 400–599，本策略收窄，当前 "400"） |
| 36 | `conn-status-200` | nginx WAF 片段第 3 行：limit_conn_status 只允许 429 / 503（默认 503；nginx 本身接受 400–599，本策略收窄，当前 "200"） |
| 37 | `status-args-2` | nginx WAF 片段第 3 行：limit_req_status 必须恰好 1 个参数（当前 2 项） |
| 38 | `quote` | nginx WAF 片段第 2 行：不允许引号或反斜杠续行 |
| 39 | `single-quote` | nginx WAF 片段第 2 行：不允许引号或反斜杠续行 |
| 40 | `continuation` | nginx WAF 片段第 2 行：不允许引号或反斜杠续行 |
| 41 | `inline-hash` | nginx WAF 片段第 2 行：行内 # 不允许（注释必须独占整行） |
| 42 | `semicolon-inject` | nginx WAF 片段第 2 行：分号只允许出现在行尾且恰好一个 |
| 43 | `double-semicolon` | nginx WAF 片段第 2 行：分号只允许出现在行尾且恰好一个 |
| 44 | `percent-var` | nginx WAF 片段第 2 行：不允许 % 变量 |
| 45 | `dollar-non-key` | nginx WAF 片段第 2 行：$ 只允许出现在 zone key 位置（取值为 $binary_remote_addr） |
| 46 | `non-ascii-directive` | nginx WAF 片段第 2 行：指令行不允许非 ASCII 字符 |
| 47 | `crlf` | nginx WAF 片段第 1 行：不允许 CR（CRLF 请改为 LF） |
| 48 | `token-too-long` | nginx WAF 片段第 2 行：token 超过 128 个字符 |
| 49 | `line-too-long` | nginx WAF 片段第 2 行：单行超过 512 个字符 |
| 50 | `empty` | 正文不能为空 |
| 51 | `nul` | 正文第 248 字节是 NUL |
| 52 | `control-char` | 正文第 248 字节是控制字符 0x7 |
| 53 | `invalid-utf8` | 正文必须是合法 UTF-8 |
| 54 | `oversize-32k` | 正文 40800 字节超过本动作上限 32768 |
| 55 | `uppercase-directive` | nginx WAF 片段第 2 行：指令 "Limit_Req" 不在 allowlist 内（nginx.waf.v1 只允许 limit_req_zone / limit_conn_zone / limit_req / limit_co… |
| 56 | `access-log` | nginx WAF 片段第 1 行：无条件拒绝 access_log —— 以 root master 打开/创建任意文件，可写 /etc/cron.d、/etc/ld.so.preload、口令文件… |
| 57 | `include` | nginx WAF 片段第 1 行：无条件拒绝 include —— 可读取任意 root 可读文件，解析错误还会回显目标文件首 token（ADR-0052 §2 #7）… |
| 58 | `load-module` | nginx WAF 片段第 1 行：无条件拒绝 load_module —— 在主配置上下文加载任意 .so，等于把代码注入 root nginx 进程（§2 #3） |
| 59 | `root` | nginx WAF 片段第 1 行：指令 "root" 不在 allowlist 内（nginx.waf.v1 只允许 limit_req_zone / limit_conn_zone / limit_req / limit_conn / … |
| 60 | `alias` | nginx WAF 片段第 1 行：指令 "alias" 不在 allowlist 内（nginx.waf.v1 只允许 limit_req_zone / limit_conn_zone / limit_req / limit_conn /… |
| 61 | `proxy-pass` | nginx WAF 片段第 1 行：指令 "proxy_pass" 不在 allowlist 内（nginx.waf.v1 只允许 limit_req_zone / limit_conn_zone / limit_req / limit_c… |
| 62 | `ssl-cert` | nginx WAF 片段第 1 行：指令 "ssl_certificate" 不在 allowlist 内（nginx.waf.v1 只允许 limit_req_zone / limit_conn_zone / limit_req / li… |

### 3.2 WAF 接受矩阵（15 例，全部 PASS）

| # | 用例 id | 说明 |
| --- | --- | --- |
| 1 | `canonical-adr-8.4` | ADR-0062 §8.4 六条正例（zone×2 + limit_req + limit_conn + status×2） |
| 2 | `minimal` | 最小合法片段：1 条 zone 定义 + 1 条 limit_req |
| 3 | `chinese-whole-line-comment` | 整行中文 marker 注释放行（ADR §10 实施取舍） |
| 4 | `cross-family-same-name` | req / conn 两个命名空间允许同名 zone |
| 5 | `tabs-and-multi-space` | Tab 与多空格分隔（自研 ASCII 分词器） |
| 6 | `trailing-whitespace` | 行尾空白被 Trim，不误判 |
| 7 | `size-16m` | size 上界 16m 接受 |
| 8 | `rate-1` | rate 下界 1 接受 |
| 9 | `rate-1000` | rate 上界 1000 接受 |
| 10 | `rate-1000rpm` | r/m 单位接受 |
| 11 | `burst-1` | burst 下界 1 接受 |
| 12 | `burst-1000` | burst 上界 1000 + nodelay 接受 |
| 13 | `conn-1-and-10000` | limit_conn 下界 1 / 上界 10000 接受 |
| 14 | `status-503` | limit_req_status 503 / limit_conn_status 429 接受 |
| 15 | `exactly-8-directives` | 指令数恰好 8 条（上界）接受 |

### 3.3 类目 / 强绑定 / 单一入口（8 个测试函数全部 PASS）

| 测试函数 | 断言 |
| --- | --- |
| `TestWAFRejectMatrix` | 上表 62 例逐条拒绝 |
| `TestWAFAcceptMatrix` | 上表 15 例逐条接受 |
| `TestReferenceBeforeDefinition` | 先引用后定义 ACCEPT（ADR §8.2 / §9.4；卡面冲突见 P1-1） |
| `TestWAFClassFieldsMatchADR` | 类目 8 字段与 ADR §3.1 全等；策略常量 = `nginx.waf.v1` |
| `TestWAFClassPolicyStrongBinding` | waf 类目 + 错策略拒；site 类目 + waf 策略拒；错误 mode / max_bytes 拒；`32768` 边界接受 |
| `TestWAFTargetAndName` | `target` 必须逐字 `/etc/nginx/conf.d/`；文件名必须 `kore-waf-*.conf`；跨插件前缀 / 错后缀 / `..` 拒 |
| `TestWAFRequestEndToEnd` | `ValidateFileWriteRequest` 单一入口：合法请求过、跨插件名拒、块内容拒 |
| `TestWAFMiscBoundary` | zone 名 `kore_waf_` + 32 字符接受、+33 字符拒绝 |

### 3.4 `--scenario` 黑盒（14 例，独立假包 + 独立状态目录）

夹具：假包 `advpkg-0.1.0.tar.gz`（`info.json` + 可执行 `bin/advpkg`，sha256 `41f830a5367f94cf44ea6f2972544ad32e9b72680e17bee87accca64778d26d6`），预设 `adv.json` 引用 `advpkg@0.1.0`。命令基线：

```bash
BIN=/tmp/kore-verify-r2/bin/kored
SC=/tmp/kore-verify-r2/scenario
CFG=$SC/base/config.yaml
PRES=$SC/presets
BASE="$BIN install --scenario adv --presets-dir $PRES --config $CFG"
```

| 用例 | 变化参数 / 夹具 | 退出码 | 关键证据 |
| --- | --- | --- | --- |
| A | `--packages-dir pkg-nosidecar --index-dir index-empty --state-dir state-a` | **2** | 规划期拒绝：`缺少摘要：索引（…）中没有 advpkg@0.1.0 的条目，包旁也没有 …`；`state-a` 不存在；输出无 `配置:` 行 ⇒ **未调用安装** |
| B | `--packages-dir pkg-sidecar-good --index-dir index-empty --state-dir state-b` | **0** | `（摘要来源: 包旁 .sha256）`；`installed advpkg 0.1.0`；`state-b/plugins/advpkg/0.1.0/bin/advpkg` 落盘 |
| B2 | `pkg-sidecar-alt`（`<pkg 去 .tar.gz>.sha256` 命名）+ `index-empty` | **0** | 两种 sidecar 命名均被接受，`installed` |
| C | `pkg-sidecar-bad`（合法 64hex 但与包不符）+ `index-empty` | **2** | `包 sha256 不符：声明 0000…，实际 41f8…`；无 `installed` |
| D | `pkg-sidecar-good`（**正确** sidecar）+ `index-hit-bad`（索引摘要错误） | **2** | `（摘要来源: 索引）`；声明 `1111…`；⇒ 索引优先，本地 sidecar 未覆盖权威值 |
| D2 | `pkg-sidecar-bad`（**错误** sidecar）+ `index-hit-good`（索引摘要正确） | **0** | `（摘要来源: 索引）`；`installed`；⇒ 索引优先于错误 sidecar |
| E | `pkg-sidecar-good` + `index-hit-invalidsha`（`sha256:"abc"`） | **2** | `索引条目 advpkg@0.1.0 的 sha256="abc" 缺失或不是 64 位小写 hex … 不回退包旁 .sha256`；⇒ 档位① fail-closed |
| F | `pkg-sidecar-upper`（大写摘要）+ `index-empty` | **2** | `首字段 … 不是 64 位小写 hex`；⇒ 档位② fail-closed |
| G | `pkg-sidecar-empty`（空文件）+ `index-empty` | **2** | `摘要文件 … 为空`；⇒ 档位② fail-closed |
| H | `pkg-sidecar-good` + `index-version-mismatch`（索引只有 0.1.1） | **0** | `（摘要来源: 包旁 .sha256）`；版本不匹配视为无条目，回退档位② |
| I | `$BIN install --package …/advpkg-0.1.0.tar.gz --config $CFG`（无 `--sha256`） | **2** | `install: 必须提供 --sha256 <64位小写hex> …` |
| J | `--package` + `--sha256 0000…`（错误摘要，附加用例） | **2** | `installer: sha256 校验失败: 包 sha256 不符`；`--package` 行为未变 |
| K | 不给 `--index-dir`，`pkg-sidecar-good`（附加用例） | **0** | 默认索引缺失按「无索引」处理，回退 sidecar，`installed` |
| L | `pkg-sidecar-good` + `index-empty-sha`（条目 `sha256:""`，附加用例） | **2** | 索引命中但空摘要 ⇒ fail-closed，不回退 sidecar |

> 「未调用安装」的判据是黑盒可观察事实：用例 A 的 `state-a` 目录完全不存在，且 stdout/stderr 没有单装阶段的 `配置:` 行；没有使用 mock/插桩（见 §6.5）。
> 成功安装会生成一次性管理员凭据文件；其内容未摘录（G-30）。

## 4. 静态核对

### 4.1 `filewrite.go` 类目字段 vs ADR-0062 §3.1

来源：[pkg/pluginapi/filewrite.go](../../pkg/pluginapi/filewrite.go#L107-L116) 的 `FileWritePrefixClasses["nginx.waf.conf.d"]`；判据来自 [ADR-0062 §3.1](../../docs/DECISIONS/0062-nginx-waf-conf-d-category.md#31-类目数据驱动零新路径校验代码)。

| 字段 | ADR-0062 §3.1 | 实测值 | 一致 |
| --- | --- | --- | --- |
| map key / `PrefixClass` | `nginx.waf.conf.d` | `nginx.waf.conf.d` | ✅ |
| `Dir` | `/etc/nginx/conf.d/` | `/etc/nginx/conf.d/` | ✅ |
| `Suffix` | `.conf` | `.conf` | ✅ |
| `Mode` | `FileWriteModeRoot0644`（`0644`） | `0644` | ✅ |
| `Owner` | `root:root` | `root:root` | ✅ |
| `PluginNamePrefix` | `true` | `true` | ✅ |
| `ContentPolicy` | `nginx.waf.v1` | `nginx.waf.v1` | ✅ |
| `MaxBytes` | `32 * 1024` | `32768` | ✅ |

强绑定实测（`TestWAFClassPolicyStrongBinding`）：`nginx.waf.conf.d` + `nginx.vhost.v1` ⇒ `file_write.content_policy="nginx.vhost.v1" 与类别 nginx.waf.conf.d 的策略 "nginx.waf.v1" 不一致（不允许静默取类别值）`；反向 `nginx.conf.d` + `nginx.waf.v1` 同样被拒。`mode=0640`、`max_bytes=32769` 被拒，`max_bytes=32768` 通过。分发见 [filewrite.go](../../pkg/pluginapi/filewrite.go#L290-L293)（`case ContentPolicyNginxWAF: return ValidateNginxWAFFragment(content)`）。

### 4.2 `PLUGIN-PROTOCOL` 类目表

- [docs/PLUGIN-PROTOCOL.md](../../docs/PLUGIN-PROTOCOL.md#L207)：`| nginx.waf.conf.d（ADR-0062） | /etc/nginx/conf.d/ | .conf / 0644 / root:root | kore-<plugin>- | nginx.waf.v1 | 32 KiB |`。
- 同文件 [L219-L224](../../docs/PLUGIN-PROTOCOL.md#L219-L224) 新增 `nginx.waf.v1` 策略段（结构 / 6 条 allowlist / 显式 deny / 词法拒绝 / 残余风险），与实现口径一致。
- `bash scripts/docs-check.sh` exit 0（§2 附）。

### 4.3 scenario 三档优先级与 fail-closed（代码确认）

来源：[cmd/kored/install_scenario.go](../../cmd/kored/install_scenario.go)。

| 档 | 代码位置 | 行为（与 ADR-0067 §1 对照） |
| --- | --- | --- |
| ① 索引 | [`resolveScenarioDigest` L534-L540](../../cmd/kored/install_scenario.go#L534-L540) | `index.digests[id@version]` 命中：非 64 位小写 hex ⇒ 立即错误、**不回退**；合法 ⇒ 返回 `("索引")` |
| ② 包旁 sidecar | [L541-L557](../../cmd/kored/install_scenario.go#L541-L557) | 依次试 `<pkg>.sha256` 与 `<pkg 去 .tar.gz>.sha256`；不存在则下一个；读失败 / 空首字段 / 非 64 位小写 hex ⇒ 立即错误；合法 ⇒ `("包旁 .sha256")` |
| ③ 两者都无 | [L561-L570](../../cmd/kored/install_scenario.go#L561-L570) | 可操作错误（报索引、两个候选路径、两条补齐办法），明确「不接受无摘要安装」 |
| fail-closed 规划期 | [L145-L157](../../cmd/kored/install_scenario.go#L145-L157) | 每条先解析摘要；失败写入 `ResolveErr`，在安装循环前完成 |
| fail-closed 执行期 | [L169-L178](../../cmd/kored/install_scenario.go#L169-L178) | `ResolveErr != nil` ⇒ 记失败并 `continue`，**不调用** `scenarioSingleInstall` |
| 显式摘要传入 | [L180-L184](../../cmd/kored/install_scenario.go#L180-L184) | 单装 `installOptions.sha256 = item.SHA256`；installer 的空值回退对 `--scenario` 不可达 |
| 默认索引 | [`scenarioIndexDir` L596-L615](../../cmd/kored/install_scenario.go#L596-L615) | `--index-dir` > `KORE_INDEX_DIR` > 配置 `paths.index_dir` |
| `--package` 不变 | [cmd/kored/install.go L88-L97](../../cmd/kored/install.go#L88-L97) | 仍先 `parsePackageSHA256`，缺失 / 非法 exit 2，不回退 sidecar |

## 5. P0 / P1 / P2

**P0：无。** 未发现可绕过内容门、可致 fail-open、或可让未校验包落位的路径。

### P1-1（规格冲突，待 lead 裁决）：任务卡「先引用后定义必须拒」与 ADR-0062 §8.2 / §9.4 冲突

- **事实**：任务卡 A2 要求「先引用后定义」被拒；实测**接受**（`limit_req zone=kore_waf_cc;` 写在使用该 zone 的 `limit_req_zone` 之前，同片段内存在定义即通过）。
- **实现依据**：[nginxwaf.go L149-L150](../../pkg/pluginapi/nginxwaf.go#L149-L150) 注释明写「引用校验放在所有定义收集之后：ADR-0062 R-DIR-03 明确『先后顺序不是 nginx 要求』……只要求片段自包含（存在性）」；实现者测试 [nginxwaf_test.go L326-L337](../../pkg/pluginapi/nginxwaf_test.go#L326-L337) 锁定该口径。
- **ADR 内部口径**：§3.2 括注写「先定义后引用」；但 §8.2 R-DIR-03 与 §9.4 明确「判存在性而非行号先后」（§9.4 原文：「所以校验器要判『本片段内出现过该名字』，不要判行号先后」）。
- **裁决建议**：以 §8.2 / §9.4 为准（与 nginx 实测一致），把任务卡与 §3.2 括注改为「必须在同一片段内定义（不要求行序）」；**不需要改代码**。若 lead 反而裁定以 §3.2 字面为准，则本项转 FAIL，需同步改 `nginxwaf.go`、`nginxwaf_test.go` 与 ADR §8.2 / §9.4。
- **当前判据**：本报告按更具体、更晚的 §8.2 / §9.4 判 **PASS**，并单列此 P1；若按任务卡字面，A2-12 为唯一不满足项。

### P2-1（文档精度）：ADR §3.2「显式拒绝（带理由）」对 `root` / `alias` / `proxy_*` / `ssl_*` 的描述偏宽

- **事实**：这四族不在 [`DeniedNginxDirectives`](../../pkg/pluginapi/nginxconf.go#L95-L128) 或 `deniedNginxPatterns` 中，实测错误为通用 `指令 "root" 不在 allowlist 内（…）`，而非 `无条件拒绝 <name> —— <理由>`。
- **安全性**：仍然拒绝（默认全拒），无绕过；[PLUGIN-PROTOCOL L220](../../docs/PLUGIN-PROTOCOL.md#L220-L220) 已如实写成「`proxy_*` / `ssl_*` / `root` / `alias` 及其余不在 allowlist 的指令默认拒绝」。
- **建议**：ADR §3.2 该行按 PLUGIN-PROTOCOL 拆成「显式拒绝（带理由）」与「默认拒绝」两栏；纯文档修订，P2。

### P2-2（加固观察）：索引内重复 `id@version` 条目静默 last-wins

- **事实**：[`loadScenarioIndex` L519](../../cmd/kored/install_scenario.go#L519) 用 `out.digests[item.ID+"@"+item.Version] = item.SHA256` 建表；同一 `plugins.json` 出现重复 `id@version` 时后值覆盖前值，无冲突报错（预设侧 `orderScenarioPlugins` 对重复插件 id 是显式拒绝的，二者口径不一致）。
- **定位**：ADR-0067 未要求重复检测，且在线索引由 serve 加载期验签 / 校验；这是**防御性加固**，不构成当前 ADR 违反，故 P2 而非 P1。
- **建议**：加载期对重复 `id@version` fail-closed（一行 map 已存在判断），与预设侧同口径。

## 6. 诚实边界（未覆盖 / 不可据本报告外推）

1. **`cmd/kored` 未加 `-race`**：任务卡 B1 只指定 `-count=1`；`pkg/pluginapi` 才是指定 `-race` 的项。并发数据竞争结论不覆盖 `cmd/kored`。
2. **WAF 只验协议层内容门**：未跑真实 nginx 的 `nginx -t`（语法门）与 `nginx -T`（生效性门）；ADR-0062 §3.3 明确这两道门属插件侧接线 / 后续步骤，不在 task-23 协议层范围。ADR §7 的 `nginx:alpine` 承重认证本次未复跑（未验证 docker 可用性，也不声称复现）。
3. **黑盒用假包与空默认配置**：未在真实宿主 nginx、真实签名索引、真实 presets 仓上跑；`--scenario` 对索引签名的信任边界沿用 ADR-0067 §3 的披露（本命令不重复验签），本次未改、未扩权。
4. **「未调用安装」是黑盒推断**：以「state 目录不存在 + 无单装 `配置:` 行」为证据，未插桩 / 未替换函数；对当前实现足够，但不能证明未来新增的静默副作用。
5. **对抗模块不在仓库内**：位于 `/tmp/kore-verify-r2/wafadv`（遵守「只提交报告」）；`/tmp` 可能被清理。报告保留了 `go.mod`、精确命令、全部 62 个用例 id 与实测理由，可按 §7 重建。
6. **首次 WAF 对抗运行有 3 个测试自身错误**：① 对片段级「缺 limit_req」错误误要求行号；② 把 `root` 误期望成「无条件拒绝」（实为默认拒绝）；③ 长 zone 名边界用例的引用名写错。修正的是测试夹具/断言，**未改被验代码**；修正后 62+15 全绿。这次失败恰好反证实现按预期拒绝/接受。
7. **未做 fuzz**：实现者已有 `FuzzValidateNginxWAFFragment` 入口，任务卡未要求；本报告是 62 条手写反例 + 15 条正例，不替代 fuzz 覆盖。
8. **未验证插件侧声明 / 前端 / 三道门接线 / reload**：ADR-0062 §10 明确不在 task-23 范围；本报告不对「P0 功能已上线」背书。
9. **验收基线变动**：起始 HEAD `aa4722f`，期间 `d1da4cf` / `a4bd8c2` 只新增 `.agents/verify/*.md`；`git status --short -- pkg/pluginapi cmd/kored internal/core/installer docs/PLUGIN-PROTOCOL.md docs/DECISIONS/0062… docs/DECISIONS/0067…` 为空，测试内容与目标提交一致。若后续有人改动这些路径，本报告结论需重跑。
10. **未复跑 `make check` 全量门禁**：只跑了任务卡指定命令 + `docs-check`（G-06 相关）；全量门禁由其他 verifier / CI 负责。

## 7. 复现清单

### 7.1 对抗模块

```text
/tmp/kore-verify-r2/wafadv/go.mod
  module koreverify/r2waf
  go 1.26
  require github.com/pengtang1024/kore/pkg/pluginapi v0.0.0
  replace github.com/pengtang1024/kore/pkg/pluginapi => /home/pt/Work/GolandProjects/kore-pl/kore/pkg/pluginapi
```

测试只 import `pkg/pluginapi` 的导出 API：`ValidateFileWriteContent`、`ValidateFileWrite`、`ValidateFileWriteTarget`、`ValidateFileWriteName`、`ValidateFileWriteRequest`、`FileWritePrefixClasses`、`ContentPolicyNginxWAF`；不 import 被验仓 `_test.go`、不调用实现者用例。

### 7.2 黑盒夹具

```text
/tmp/kore-verify-r2/scenario/
  base/config.yaml                     # 空默认配置（仅注释）
  presets/adv.json                     # {"schema_version":1,"id":"adv","plugins":[{"id":"advpkg","version":"0.1.0"}]}
  stage/info.json + stage/bin/advpkg   # 打包成 advpkg-0.1.0.tar.gz（bin 0755）
  pkg-nosidecar/ pkg-sidecar-good/ pkg-sidecar-alt/ pkg-sidecar-bad/ pkg-sidecar-upper/ pkg-sidecar-empty/
  index-empty/ index-hit-bad/ index-hit-good/ index-hit-invalidsha/ index-version-mismatch/ index-empty-sha/
```

`kored` 由 `go build -o /tmp/kore-verify-r2/bin/kored ./cmd/kored` 构建（BUILD_EXIT=0）。

### 7.3 证据落点

本轮命令输出保存在 `/tmp/kore-verify-r2/`（`waf-test.log`、`cmd-kored-test.log`、`build.log`、`out-*.log`、`docs-check.log`）与 `/home/pt/Work/GolandProjects/kore-pl/.verify-pkg-test.log`。这些是临时证据，**不入仓**；本报告是唯一提交物。
