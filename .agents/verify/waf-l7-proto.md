# nginx.waf.conf.d + nginx.waf.v1 验收报告（waf-l7-proto）

> 执行者：`waf-l7-proto`（implementer）· 时间 2026-11-30 18:13–18:40 +08 · 任务卡 `task-23`（kore）
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`
> 唯一设计依据：`docs/DECISIONS/0062-nginx-waf-conf-d-category.md`（下称 ADR-0062）
> 边界：只做内核 / `pkg/pluginapi` 协议层；未碰 waf 插件仓、web、`cmd/kored`、其它文档；未 push、未 amend、未 `git add .`。
> 实现提交：`c8d6df23101265c886069ab3dd9da1b3bdc1a68a`（5 files changed, 959 insertions，`git show --stat` 逐文件见 §0）

## 0. 交付清单与提交边界

| 文件 | 变更 | 内容 |
| --- | --- | --- |
| `pkg/pluginapi/filewrite.go` | +21 | `ContentPolicyNginxWAF = "nginx.waf.v1"`；`FileWritePrefixClasses["nginx.waf.conf.d"]`（§3.1 字段）；`ValidateFileWriteContent` 分派分支 |
| `pkg/pluginapi/nginxwaf.go` | +483（新） | `ValidateNginxWAFFragment` + 词法/结构解析 + 6 条指令逐条形状校验 + 引用存在性校验 |
| `pkg/pluginapi/nginxwaf_test.go` | +436（新） | 表驱动正/反例、拒绝集遍历、类目注册、分派、fuzz 入口 |
| `docs/PLUGIN-PROTOCOL.md` | +8 | §3.1.3.2 类目表增 `nginx.waf.conf.d` 行 + `nginx.waf.v1` 策略段 |
| `docs/DECISIONS/0062-nginx-waf-conf-d-category.md` | +11 | §10 append-only 实施注记（不改 §1–§9） |

- 提交命令使用精确路径（`git add -- <5 paths>` + `git commit -- <同 5 paths>`），提交后 `git status --short <5 paths>` 为空；`git show --stat c8d6df2` 只含上述 5 个文件。
- 本报告是**追加的验收产物**（未跟踪文件在实现提交之后单独提交），所以报告内引用的 sha 是**实现提交** sha，不是报告自身所在提交。

## 1. ADR 条目 → 代码 / 用例映射

| ADR-0062 条目 | 实现位置 | 对应用例 | 结果 |
| --- | --- | --- | --- |
| §3.1 类目 `Dir=/etc/nginx/conf.d/`、`Suffix=.conf`、`Mode=0644`、`Owner=root:root`、`PluginNamePrefix=true`、`ContentPolicy=nginx.waf.v1`、`MaxBytes=32 KiB` | `filewrite.go` `FileWritePrefixClasses["nginx.waf.conf.d"]` | `TestNginxWAFClassRegistration`（逐字段断言 + `MaxBytes==32*1024`） | PASS |
| §3.1 `target` 必须逐字等于类别目录 | 复用 `ValidateFileWriteTarget`（无新代码） | `TestNginxWAFClassRegistration`（目录通过 / 文件路径拒绝） | PASS |
| §3.1 路径逃逸防护逐层复用（单层名 / `..` / 分隔符 / 后缀 / `kore-<plugin>-` 前缀） | 复用 `ValidateFileWriteName` / `FileWritePath`（无新代码） | `TestNginxWAFClassRegistration` 的 7 个非法文件名子用例；`kore-waf-cc.conf` 拼出 `/etc/nginx/conf.d/kore-waf-cc.conf` | PASS |
| §3.2 / R-LEX-08 至少 1 条 `limit_req` | `ValidateNginxWAFFragment` 的 `limitReqCount == 0` 分支 | `B-15 无 limit_req`；正例全部含 `limit_req` | PASS |
| §3.2 / R-LEX-07 指令总数 ≤8 | `MaxNginxWAFDirectives = 8` + 解析期计数 | `B-14 指令数 9 条`（拒）；`8 条指令上限内`（收） | PASS |
| §3.2 / R-LEX-04 不允许任何块 | `parseNginxWAFDirectiveLine` 拒绝 `{` `}` | `N-01`…`N-05`（map / if / server / location / upstream 块） | PASS |
| §3.2 / R-DIR-01 `limit_req_zone` 恰好 3 参数、key 仅 `$binary_remote_addr`、zone 名 `^kore_waf_[a-z0-9_]{1,32}$`、size 合法且 ≤16m、rate 1..1000（r/s、r/m） | `validateNginxWAFReqZone` / `parseNginxWAFZoneSpec` / `validateNginxWAFZoneSize` / `validateNginxWAFLimitRate` | `N-06`（无前缀）、`N-11`（key 错）、`B-01`/`B-04`（rate 0/1001）、`B-12`（17m）；收侧 `B-02`/`B-03`、`B-13`、`1r/m`、`1000r/m`、`16M`、`16384k`、`1048576`、缺 rate、超长 zone 名、`16mb`/`16g`/`0m` | PASS |
| §3.2 / R-DIR-02 `limit_conn_zone` 恰好 2 参数，key/name/size 同 R-DIR-01 | `validateNginxWAFConnZone` | 多 rate（3 参数）拒绝；正例 `limit_conn_zone …:10m` | PASS |
| §3.2 / R-DIR-03 `limit_req` = `zone=<名>` + 可选 `burst=1..1000` + 可选 `nodelay`（顺序固定、各至多一次）；zone 必须本片段已定义 | `validateNginxWAFReq` / `validateNginxWAFBurst` / 引用存在性遍历 | `N-07`（未定义）、`I-07`（nodelay 重复）、参数顺序/过多/burst 重复；`B-05`/`B-08`（burst 0/1001）；收侧 `B-06`/`B-07`、无 burst、带 nodelay；`TestNginxWAFReferenceBeforeDefinition`（先引用后定义 PASS） | PASS |
| §3.2 / R-DIR-04 `limit_conn <名> <1..10000>`，**不得写 `zone=`** | `validateNginxWAFConn` | `N-15`（`zone=` 形式）、`B-09`/`B-11`（0/10001）、小数/负数；收侧 `B-10`（1 / 10000） | PASS |
| §3.2 / R-DIR-05/06 `*_status` 只允许 429 / 503 | `validateNginxWAFStatus` | `N-12`（200）、`429 503` 两参数、404；正例 429 + 503 | PASS |
| §3.2 / R-DIR-07 同族 zone 重名拒绝；req / conn 各自命名空间 | 两张 `map[string]int` + 重复检测 | `zone 重复定义`、`conn zone 重复定义`、`命名空间不互通` ×2、`跨族同名 zone`（收） | PASS |
| §3.2 显式拒绝（`DeniedNginxDirectives` 全集 + `deniedNginxPatterns` 前缀族，带理由；`limit_*_zone` 因属本策略 allowlist 而例外） | `validateNginxDenied` 复用（allowlist 命中时不查共享拒绝清单） | `TestNginxWAFDeniedDirectivesEachRejected`（遍历清单逐条，跳过 2 条 zone 指令）；`TestNginxWAFDeniedDirectiveFamiliesRejected`（lua/js/dav/`*_temp_path`）；`N-08`/`N-09`/`N-10`；`proxy_pass`/`ssl_certificate`/`root`/`alias` 默认拒 | PASS |
| §3.2 通用拒绝：引号 / 反斜杠续行 / 行内 `#` / `;` 注入 / `{}` / `%` / `$` 出 key 位置 / 非 ASCII | `parseNginxWAFDirectiveLine` | `I-01`、`I-02`、`I-03`、`I-04`、`N-13`、`N-14`；补充：`%`、`$` 出 key、非 ASCII 指令行 | PASS |
| §3.2 / R-LEX-01 公共前置（大小 / UTF-8 / NUL / 控制字）复用，不重复实现 | 复用 `ValidateFileWriteContent` 前置；`nginxwaf.go` 只做 UTF-8 兜底 | `TestNginxWAFContentPolicyDispatch`（NUL / 非法 UTF-8 / >32 KiB） | PASS |
| §3.2 / R-LEX-02 整行 `#` 注释允许且不计数；行内 `#` 拒绝 | `parseNginxWAFDirectives` | ADR-0062 §8.4 正例含中文 marker 注释；`N-14` 行内 `#` 拒绝 | PASS |
| §3.2 / R-LEX-03 每条指令一行，`;` 只在行尾且恰好一个 | `parseNginxWAFDirectiveLine` 的分号规则 | `N-13`（一行两指令）、`I-03`（缺分号）、`I-04`（两个分号）；`;;`/中间分号 | PASS |
| §3.2 / R-LEX-05 单 token ≤128 字符、单行 ≤512 字符 | `maxNginxWAFTokenRunes` / `maxNginxWAFLineRunes` | `超长 token`（129）、`超长行`（513） | PASS |
| §3.2 / R-LEX-06 指令名大小写敏感、只接受 6 条、其余默认拒 | `nginxWAFDirectiveSet` + `validateNginxDenied` | `不在 allowlist`、`指令名大小写变体`（`Limit_Req`） | PASS |
| §3.2 错误带行号与理由 | 所有行级错误 `nginx WAF 片段第 N 行：…` | 反例矩阵全部断言错误子串；行号由 `directive.line` / `lineNo` 携带 | PASS |
| §8.4 基准正例（逐字，含中文 marker 注释） | `nginxwaf.go` | `TestNginxWAFADR84Positive`（直接校验 + `ValidateFileWriteContent` + `ValidateFileWriteRequest` 三层） | PASS |
| §3.3 三道门 / §7 容器实测 | **不在本卡范围**（本卡只做内容门；`nginx -t` / `-T` / reload 接线属后续步骤） | 未在本卡新增；§7 的 V1/V2/V3 证据由 ADR 保留 | N/A（边界披露） |

## 2. 拒绝集 / 边界覆盖表（ADR §8.3 编号 → 用例 → 结果）

### 2.1 必需 15 条基础反例（N-01..N-15）

| 编号 | 用例（Go subtest） | 期望 | 结果 |
| --- | --- | --- | --- |
| N-01 | `map 块` | 拒（块 + 非 allowlist） | PASS |
| N-02 | `if 块` | 拒（块） | PASS |
| N-03 | `server 块` | 拒（块） | PASS |
| N-04 | `location 块` | 拒（块） | PASS |
| N-05 | `upstream 块` | 拒（块） | PASS |
| N-06 | `zone 无 kore_waf_ 前缀` | 拒 | PASS |
| N-07 | `引用未定义 zone` | 拒 | PASS |
| N-08 | `access_log 显式拒绝` | 拒（显式理由） | PASS |
| N-09 | `include 显式拒绝` | 拒（显式理由） | PASS |
| N-10 | `load_module 显式拒绝` | 拒（显式理由） | PASS |
| N-11 | `key 非 binary_remote_addr` | 拒 | PASS |
| N-12 | `状态码 200` | 拒 | PASS |
| N-13 | `一行两指令` | 拒（R-LEX-03） | PASS |
| N-14 | `行内注释` | 拒（行内 `#`） | PASS |
| N-15 | `limit_conn 写成 zone=` | 拒（R-DIR-04） | PASS |

### 2.2 边界值（B-01..B-15）

| 编号 | 用例 | 期望 | 结果 |
| --- | --- | --- | --- |
| B-01 | `rate=0r/s` | 拒 | PASS |
| B-02 | `rate=1r/s` | 接受 | PASS |
| B-03 | `rate=1000r/s` | 接受 | PASS |
| B-04 | `rate=1001r/s` | 拒 | PASS |
| B-05 | `burst=0` | 拒 | PASS |
| B-06 | `burst=1` | 接受 | PASS |
| B-07 | `burst=1000` | 接受 | PASS |
| B-08 | `burst=1001` | 拒 | PASS |
| B-09 | `limit_conn 0` | 拒 | PASS |
| B-10 | `limit_conn=1` / `10000` | 接受 | PASS |
| B-11 | `limit_conn 10001` | 拒 | PASS |
| B-12 | `zone=17m` | 拒 | PASS |
| B-13 | `zone=16m` | 接受 | PASS |
| B-14 | 9 条指令 | 拒 | PASS |
| B-15 | 无 `limit_req` | 拒 | PASS |

### 2.3 注入 / 编码类（I-01..I-08）

| 编号 | 用例 | 期望 | 结果 |
| --- | --- | --- | --- |
| I-01 | `反斜杠续行` | 拒 | PASS |
| I-02 | `引号` | 拒 | PASS |
| I-03 | `缺分号` | 拒 | PASS |
| I-04 | `两个分号` | 拒 | PASS |
| I-05 | `NUL`（经 `ValidateFileWriteContent`） | 拒（公共前置） | PASS |
| I-06 | `CRLF` | 拒（显式选择：拒绝，不静默归一） | PASS |
| I-07 | `nodelay 重复` | 拒 | PASS |
| I-08 | `rate 用 r/h` | 拒 | PASS |

> 追加覆盖（非 §8.3 编号）：`%` 变量、`$` 出 key 位置、非 ASCII 指令行、`worker_processes` / `Limit_Req` 默认拒、`proxy_pass` / `ssl_certificate` / `root` / `alias` 默认拒、`error_log` 显式拒、limit_conn 小数 / 负数、zone 大小 `16mb`/`16g`/`0m`、超长 zone 名、超长 token / 行、注释与空行混排、Tab/多空格、行尾空白、跨族同名 zone。

## 3. 门禁命令与退出码（最终交付树，含本报告）

| # | 命令（原样） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `cd pkg/pluginapi && GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-wafp GOTMPDIR=/tmp/gotmp-wafp go test -count=1 -race ./...` | **0** | `ok github.com/pengtang1024/kore/pkg/pluginapi 1.136s`；`ok .../pluginapitest 1.019s` |
| 2 | `cd kore && GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-wafp GOTMPDIR=/tmp/gotmp-wafp go build ./...` | **0** | 无输出 |
| 3 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；WARN 是既有 11 份 docs 行数越界（`docs/CORE.md` 等），与本卡无关；`docs/PLUGIN-PROTOCOL.md:583` 命中既有豁免 |
| 4 | `cd pkg/pluginapi && GOWORK=off … go vet ./...`（补充） | **0** | 无输出 |
| 5 | `cd pkg/pluginapi && GOWORK=off … go test -run '^$' -fuzz '^FuzzValidateNginxWAFFragment$' -fuzztime=10s`（fuzz 短跑） | **0** | `execs: 1069405`、`new interesting: 80`、`PASS`、11.069s，无 crash（失败语料未落 `testdata/fuzz`） |
| 6 | `gofmt -l pkg/pluginapi/`（补充） | **0** | 无输出（干净） |
| 7 | G-24 反向 grep（精确命令见下方代码块） | **1**（无匹配） | `no any / map[string]any`；G-24 判据是「无命中」 |

```bash
grep -nE 'map\[string\](any|interface\{\})|\bany\b' pkg/pluginapi/nginxwaf.go pkg/pluginapi/nginxwaf_test.go
```

> 过程如实记录：本报告首版把上面第 7 条命令放在表格行内代码里，`scripts/docs-check.sh` 的相对链接扫描把「方括号紧跟圆括号」的形状误判成一条相对链接并 FAIL（`docs-check: 4 pass, 1 warn, 1 fail`）。修复方式是把精确命令移入 fenced code block（检查器按设计跳过围栏代码块），随后重跑得到 `5 pass, 1 warn, 0 fail`；**未改 `docs-check.sh`、未删任何断言**。

## 4. 残余风险（披露，不宣称消灭）

1. **解析差一**：允许集的 token 化与 nginx 实际解析若有差一即可能绕过；本策略用「分号只允许行尾 + 拒绝引号/续行/块/注入 + 指令/参数形状白名单」把差异面压到最小，并用 fuzz 短跑（106 万次执行）兜 panic，但**不宣称 zero risk**（ADR-0062 §5 #4）。
2. **`nginx -t` 不是安全门**：本卡只实现内容门；语法门与生效性门（`nginx -T` 查找片段与 marker）不在本卡范围，不能被当作安全论据（ADR-0062 §3.3 / §5 #5）。
3. **宿主布局依赖**：片段生效要求宿主 `conf.d/*.conf` 被 include 在 `http {}` 内；不满足时由后续第三道门回滚 + `E_UNSUPPORTED`，本卡不实现该门（ADR-0062 §5 #1）。
4. **非 ASCII 的口径取舍**：ADR §3.2 正文写「非 ASCII 拒绝」，但 §8.4 的正例含中文 marker 注释且被明确要求接受；实现按**指令行**拒绝非 ASCII、整行 `#` 注释允许 UTF-8，并在 ADR-0062 §10 与 `PLUGIN-PROTOCOL` 中显式登记。若 lead 要求注释也纯 ASCII，需新开 ADR 复审（会与 §8.4 正例冲突）。
5. **size 下界**：ADR 只写「≤16m」，实现额外要求 ≥1 字节（`0m` 被拒）——这是更严的收窄，用于避免「过校验但 nginx 报 zero size shared memory zone」的假成功；若认为属于放宽需求，需 ADR 复审。
6. **未覆盖项（按任务边界）**：waf 插件侧 `info.json` 声明与 SDK 自检、前端、`nginx -t` / `-T` / reload 接线、真实 root e2e 均未在本卡执行；ADR §7 的容器实测证据保留在 ADR 内，本报告不重复宣称。
7. **共享工作区**：提交时工作树存在其它 agent 的未提交改动（`cmd/kored/install*.go`、`docs/CORE.md`、`docs/DECISIONS/0063-*` 等），本卡提交用精确路径且 `git show --stat` 已核对只含本卡 5 个文件；这些改动未被我触碰或带走。

## 5. 结论

ADR-0062 §3.1 类目与 §3.2 / 附录 A 的全部可判定规则已落到 `pkg/pluginapi`（`nginxwaf.go` + `filewrite.go` 分派），§8.3 的 N-01..N-15 / B-01..B-15 / I-01..I-08 逐条有表驱动用例且全绿，§8.4 正例逐字通过三层入口；三条验收命令 exit 0。实现提交 `c8d6df23101265c886069ab3dd9da1b3bdc1a68a`，未 push。
