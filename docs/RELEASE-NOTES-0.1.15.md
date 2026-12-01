> 状态: draft · 归属: scribe · 更新: 2026-12-01 · 里程碑: M5
> 适用: `kore` v0.1.15（含未单独发布的 v0.1.14 累积变更）· 配套 `kore-plugin-site` v0.10.2 / `kore-plugin-waf` v0.9.0

# kore 0.1.15 发布说明

## 1. 概要

`v0.1.15` 是 WAF 流量层与内核可靠性收口的一版：内核侧补齐 WAF L7 的 P0（CC 限流）与 P1（UA / 目录扫描 / 防盗链）所需的受控写类目、内容策略与 site vhost 契约，新增 supervisor 崩溃自动退避重试，并把 `root_actions` 上限由 16 提到 20。插件侧同窗口发布 `site 0.10.2`（v2 vhost + 自定义 TLS 端口）与 `waf 0.9.0`（P1 状态规则回读）。

上一个已发布 tag 是 `v0.1.13`，`v0.1.14` 只提交未发版，因此本版是 **`v0.1.13 → v0.1.15` 的累积发布**：v0.1.14 的 ADR-0062/0063/0067 与 G06/G08 取证一并包含在内。全部改动为**非破坏性扩展**，`0.1.15 < 0.2.0` 仍落在 24 仓既有 `requires_kore` 上界内（G-14）；`site 0.10.2` / `waf 0.9.0` 的下界已抬到 `>=0.1.15`。

## 2. 版本与兼容矩阵

| 组件 | 版本 | tag | 与内核的关系 |
| --- | --- | --- | --- |
| `kore` 内核 | 0.1.15 | `v0.1.15` | 本版 |
| `kore-plugin-site` | 0.10.2 | `v0.10.2` | `requires_kore >=0.1.15 <0.2.0` |
| `kore-plugin-waf` | 0.9.0 | `v0.9.0` | `requires_kore >=0.1.15 <0.2.0` |
| `kore-plugins` 索引 | 静态索引 | 不发插件 tag | 已收录 site 0.10.2 / waf 0.9.0 的 sha256 与 `size_bytes` |
| `pkg/pluginapi` SDK | 导出面有新增，见 §4 | 待发版人按 [RELEASE](RELEASE.md) §4 裁决 | 新增策略常量、vhost.v2 校验器与 `MaxRootActions=20` |

两个插件（`site 0.10.2` / `waf 0.9.0`）的 `root_actions` 与 `requires_kore` 强绑定：`waf 0.9.0` 恰为 **20/20** 条，旧内核在清单校验阶段直接 fail-closed，不会静默降级。**升级顺序必须是内核 → site → waf**（site 需先完成 v2 vhost 全量重渲染，waf P1 的覆盖度门才有对象）。

## 3. 重点变更

### 3.1 ADR-0062 · WAF L7 P0：CC 限流受控写

新增类目 `nginx.waf.conf.d`（`/etc/nginx/conf.d/`、`.conf`、0644、`kore-waf-` 前缀、32 KiB）与纯文本内容策略 `nginx.waf.v1`：只接受 `limit_req_zone` / `limit_conn_zone` / `limit_req` / `limit_conn` / `limit_req_status` / `limit_conn_status` 六条指令的逐条形状校验，至少 1 条 `limit_req`、指令总数 ≤8；不新增白名单目录、不新增 root 命令形状，审计 / 备份 / 回滚复用既有受控写机制。

waf 侧据此写 `kore-waf-cc.conf` 做全站 CC 限速，并以 `nginx -t`、`nginx -T` 生效性、`nginx -s reload` 三门前置校验兜底。真机 E2E：`rate=2/burst=1` 串行 `2×200 + 8×503`、并发 `10×503`、disable 后恢复 200、两条负例回滚无残留。详见 [ADR-0062](DECISIONS/0062-nginx-waf-conf-d-category.md)。

### 3.2 ADR-0068 · WAF P1：三策略 + site/waf 版本

P1 把「http 级算布尔、server 级短路返回」拆成三个内容策略，攻击者可控字符串（UA / Referer / URI）只进入 `map`，`if` 只测 `map` 产出的 `0/1`，`return` 只带字面状态码：

- `nginx.waf.v2`（http 声明面）：只允许受限 `map`，源变量白名单 `$http_user_agent` / `$http_referer` / `$request_uri`，目标 `kore_waf_*`，首条 `default 0;`，只允许 `~*<pattern> 1;`，上限 4 map / 128 条 / 128 B；
- `nginx.waf.server.v1`（server 执行面）：`valid_referers` 0..1 条 + 裸变量 `if` 1..8 个，`return` 只允许 `403` / `444`，禁 `rewrite` / `set` / `return <URL>`；
- `nginx.vhost.v2`（site vhost）：`v1 + 唯一固定 include`（`/etc/nginx/conf.d/kore-waf-*.inc`），必须是 `server` 块直接子级、深度 1、恰好一次，其余规则委托 `nginx.vhost.v1`。

配套改动：内核新增三个受控写类目（`nginx.waf.p1.d` / `nginx.waf.server.d` / `nginx.site.v2.conf.d`）与三个校验器，未知策略仍 fail-closed；`site 0.10.0` 起写盘切到 `nginx.site.v2.conf.d` / `nginx.vhost.v2`，每个 `server {}` 固定输出一行 include，升级后对全部已管理 vhost 做幂等全量重渲染，失败用 `vhost-write-v1` 回退；`site 0.10.1` 默认站点根回归 `/var/www/<domain>`（ADR-0069）；`site 0.10.2` 支持自定义 TLS 监听端口且重渲染不覆盖，`force_https` 跳转目标同步实际端口。`waf 0.8.1` 修正覆盖度判据（按 `nginx -T` 对同一 include 只输出 1 段的事实），`waf 0.9.0` 新增 `p1Status.rules` / `rules_error` 只读回读，刷新/换页不再丢规则。

真机 E2E：`p1Enable` 200 / coverage 2/2、sqlmap / Nikto / evil referer 403、`/.git/` `/.svn/` 444、good / 无 Referer 200、四道门负例 `E_INVALID` / `E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 真返回且零残留、`p1Disable` 恢复 200、幂等成立。详见 [ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md)。

### 3.3 ADR-0071 · supervisor 崩溃自动退避重试

`ready` 状态下进程自行退出（非 `Stop` / lazy 空闲 / oneshot 回收）视为崩溃：默认最多 3 次连续自动重试，间隔 **1s → 2s → 4s**（`RetryMax=3` / `RetryBase=1s` / `RetryMaxDelay=4s`），启动成功（`markReady`）即清零，3 次耗尽记 `plugin.retry_exhausted` 并保持 `failed`、不再拉起。显式 `enable` / `invoke` 立即重试并清零，`Stop` 取消待执行重试，主动停止不会被退避复活。

不新增 `backoff` / `degraded` 状态，不引入 ticker（每个退避只创建一个单次 `Timer`），重试重新走槽位准入与冷启动闸门，lazy 重试成功后重新计时空闲。审计事件 `plugin.crash` / `plugin.retry` / `plugin.retry_exhausted` 的 detail 带 `attempts` 与 `next_delay`。真机 `kill -9` E2E：`kill→ready` 实测 1018.6–1023.8 ms，启动失败路径实测 1s/2s/4s 后耗尽，耗尽后显式 enable 24.2 ms 内恢复。详见 [ADR-0071](DECISIONS/0071-supervisor-backoff-retry.md)。

### 3.4 `root_actions` 上限 16 → 20

`info.json.root_actions` 条目上限由 16 提高到 20，三处实现同改：内核 `internal/core/registry/validate.go` 的 `maxRootActions`、公开 SDK `pkg/pluginapi/pluginapitest/infocheck.go` 的 `MaxRootActions`、协议 [PLUGIN-PROTOCOL](PLUGIN-PROTOCOL.md) §3.1.3。抬限只服务 P1：waf 在既有 16 条之上新增 2 条 `file_write`（声明面 / 执行面）+ 2 条 `file_delete`（回滚清理），合计恰好 **20/20**。

这是放宽校验，不是破坏性协议变更；但旧内核仍拒绝 17–20 条，故首个使用 >16 条的插件（waf 0.9.0）必须在 `requires_kore` 下界声明包含本变更的内核版本。`root_actions` 已顶到 20，后续新增动作须按 [ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md) §14.4 复审（复合动作 / 批处理 / 文件语义），不得把 20 当成新的默认额度。

### 3.5 G02 流量层闭环

[PARITY-GAP](PARITY-GAP.md) 的 G02（WAF 流量层规则不全）于 2026-12-01 标为**已闭环**：CC 部分由 ADR-0062 + waf `l7.enable` / `l7.disable` / `l7.status` + 真 nginx E2E（`92b6db1`）覆盖；P1 部分由 ADR-0068 方案 A + waf 0.9.0 / site 0.10.2 + 真机 E2E（`85ba5a9`）覆盖。UA / 目录扫描 / 防盗链规则面已完整，可对 WAF 流量层能力作承诺。

剩余非阻断项：多 IP / TLS / 生产负载未测，ModSecurity 不做（不属 v1 范围），P1 只覆盖 site 管理的 vhost（手写 vhost 的 include 不计入覆盖度）。

### 3.6 产品分级 17/3 → 18/2

[ADR-0070](DECISIONS/0070-waf-product-grade-18-2.md) 于 2026-12-01 accepted：`waf` 由基础级升**生产级**，[PLUGIN-CATALOG](PLUGIN-CATALOG.md) §6.1 的计数口径由「17 生产级 / 3 基础级」改为「**18 生产级 / 2 基础级**」（剩余基础级为 `ssh-guard` / `integrity`）。注意两个轴不要混：变的是 20 个产品插件的能力分级，不是 `depth_level` 元数据——索引 / 仓库的 depth 口径仍是 **23 production / 1 basic（仅 `integrity`）**，`waf` 与 `echo` 本来就是 production。

升级依据是能力面（ADR-0062 / ADR-0068 真机 E2E）与判据 ① 边界用例、② 故障注入的齐备性；② 按门禁口径满足、按字面物理口径不满足，差额以 B1–B3 技术债显式登记（见 §5）。

### 3.7 门禁与机制改进

- `case-check` 抽出 `case_collisions` 并对 `.git` / 验证缓存 / `.tmp*` 显式 prune（真实工作区 251.01s → 54.51s / 44.87s，判决计数不变），新增 `--self-test` 7 例；
- `store-check` 的 `DOC_VERSION_DRIFT` 覆盖 `CONTRIBUTING.md` 并带 `file:line`，版本正则支持 2–3 段 semver，`--self-test` 3→6 例；
- `oss-check` 对缓存目录显式 prune 并新增 10 例自测；
- `install_scenario` 的重复 `id@version` 判据覆盖空版本（`E_INVALID`，空版本不进摘要表）；
- `uninstall` 的 `stopped` 改为回读调用前 `plugin_state.actual`（仅 `starting` / `ready` / `draining` 算运行中，已 stopped / failed 不再谎报 true）；
- `ui-shot` 登录补 username + 分区深链断言 + 移动端目标面板滚动。

### 3.8 v0.1.14 累积（含在本次发布内）

- **ADR-0067 · `--scenario` 包摘要 fail-closed**：索引 `sha256` → 包旁 `.sha256` → 两者都缺即 fail-closed，摘要不符返回 `ErrChecksum`（退出码 2）；
- **ADR-0063 B1/B3**：`kored install --package` 强制显式 `--sha256`，缺失 / 非法退出码 2，退役包级 ed25519 验签残留；
- **G08 文案口径一致性**：`scripts/copy-consistency-check.sh` 接入 `canonical-check` 规则 6 与 `make check` 第 5 段（阻断级）；
- **G06 Linux 兼容矩阵 R2**：六发行版容器冒烟 + debian:12 arm64 仿真（标注非真机），`docs/COMPATIBILITY.md` 10/10 行已取证。

### 3.9 低内存 `/invoke` 预算自适应（task-102）

`/invoke` 在途字节预算从「`min(16 MiB, memory.max/4)`，env 可覆盖到 64 MiB」改为 **`min(KORE_INVOKE_BUDGET, clamp(memory.max/5, 4 MiB, 16 MiB))`**：无 cgroup 限额时取默认 16 MiB；`KORE_INVOKE_BUDGET`（单位字节）改为**只降不升**的上界。直接结果：64 MiB cgroup → **12.8 MiB**（8 MiB 顶格 body 的 16 MiB 计价在**读 body 前**即 413，进程不再进入 OOM 边缘）、128 MiB → **16 MiB 封顶**（8 MiB body 恰好准入）、≤20 MiB → 4 MiB 下限。

413 `E_LIMIT` 文案补齐内存限额与调法（提高 `memory.max` 到 ≥128 MiB / 把单请求 body 降到当前预算的一半以内 / `KORE_INVOKE_BUDGET` 只能下调）；启动日志打印 `budget_source` 公式链；`GET /-/healthz` 新增 `invoke_budget_source` 只读字段（additive）。**运行建议：64 MiB 下单请求 body ≤6 MiB（12 MiB 计价，留约 0.8 MiB 余量）；要支持 8 MiB 顶格 body 请用 ≥128 MiB。** 单测覆盖 64M/128M/无 cgroup/env 与「8 MiB 在 64M 下 413、128M 下 200、4 MiB 在 64M 下 200」，64 MiB cgroup E2E 见 `.agents/verify/invoke-mem11.md`。

## 4. 升级与发布前置

1. **先发内核**：`v0.1.15` 的 tag 必须盖住本轮最终 HEAD（并行提交收口后重取 `git rev-parse HEAD`），annotated 且显式钉 sha；`git rev-parse v0.1.15^{}` 必须等于打 tag 时的 HEAD。
2. **再发 site 0.10.2**：升级后首次调用会对全部已管理 vhost 做 v2 全量重渲染；失败自动用 `vhost-write-v1` 写回旧内容，不会半升级。旧内核会在清单校验阶段拒绝 v2 类目。
3. **最后发 waf 0.9.0**：P1 四道门（`nginx -t`、dump 唯一性、覆盖度、reload）要求 site 已重渲染；waf 的 20 条 `root_actions` 要求内核 ≥0.1.15。
4. **发布窗口冻结**：三仓一旦开始 tag → 推三端 → 建 release，立即冻结源码提交，直到 tag 与 release 资产双向核对完成；同一仓同一时刻只允许一个发版动作。
5. **索引收口**：`kore-plugins/index/plugins.json` 已收录 site 0.10.2 / waf 0.9.0 的 sha256 与 `size_bytes` 并完成重签；但 release 资产必须先就绪（`download_url` 可下载且 sha 一致），再推索引，避免商店指向不存在的资产。
6. **三端顺序**：Gitea（权威源）先推，再 GitHub、Gitee 镜像；Gitee release 只保留最近 5 个，Gitea 侧 release 按 `scripts/gitee-release-fill.sh --require-dist` 补建。
7. **SDK tag 裁决**：`pkg/pluginapi` 导出面本版有新增（三个策略常量、`ValidateNginxVHostV2Fragment`、`MaxRootActions=20`）。按 [RELEASE](RELEASE.md) §4.1 的「导出面变化必须发 SDK 版本」，应由发版人裁决是否补 `pkg/pluginapi/v0.5.0`，并完成干净目录消费验证；本轮不代打。

## 5. 已知限制与不承诺项

- **B1 · 故障注入部分真实（v1.1 前非阻断）**：kill -9 / 超时（真实子进程 `sleep 5` + `context` 100ms 到点杀进程并回收）/ `ENOSPC`（`/dev/full`）/ cgroup OOM 四类已有真实故障用例（`kore-plugin-waf/tests/fault/real_*.go`，`KORE_REAL_FAULT=1` 门控、默认 skip；证据 `d06998b` + `0032c41`）；**四方法（status / rules / logs / toggle）合成矩阵仍为合成**（`NewFaultError(kind)` 只验证 `classify()` 映射），登记 v1.1（`scripts/fault-synthetic-pending.txt`）。下游文案不得把四方法合成矩阵写成「真实故障注入已通过」。
- **B2 · 崩溃行为**：内核侧已由 ADR-0071 实现并经真机 `kill -9` E2E 验证；waf fault 套件仍缺重启 / 退避 / `failed` 断言，故 B2 只算**部分闭环**，不能据此把②升为字面口径。
- **B3 · 新能力面覆盖不完整**：P1 / L7 的故障语义已补进 `waf` 的 `tests/fault/`（回滚、通道断开、`nginx -t` / `-T` 失败、reload 失败等，测试不改变 dist），但 `tests/boundary/` 的四类判据仍未覆盖 L7 / P1，升级依据的「新能力」尚未被四类套件完整压住，B3 按部分闭环登记。
- **G02 残余**：多 IP / TLS / 生产负载未测；ModSecurity 不做；P1 只覆盖 site 管理的 vhost，手写 vhost 的 include 不计入 coverage。
- **`root_actions` 无余额**：waf 20/20 顶格，新增动作须先复审，不能默认继续抬限。
- **平台承诺**：v1.0 仅 Linux GA；macOS 12+ / Windows 10 1809+ 为 Tier B preview（无安装器、无签名、无全链路）。

## 6. 验证与证据

- `bash scripts/docs-check.sh`：5 pass / 1 warn / 0 fail（既有 WARN 为 11 份文档行数越界，与本版无关）；
- 低内存 `/invoke` 预算边界（64M→12.8 MiB、128M→16 MiB、无 cgroup→16 MiB、env 只降不升）与 64 MiB cgroup E2E 见 `.agents/verify/invoke-mem11.md`；
- `bash scripts/validate-index.sh`（kore-plugins）：schema 24 条、版本账本、预设 47 条引用、market 逐字节一致、ed25519 验签全部通过；
- `make dist` 两打 / 干净树复现：`waf 0.9.0` 与 `site 0.10.2` 从各自 HEAD 重新打包 sha 与仓库内 dist、索引记录逐字一致；
- `kill -9` 真机 E2E、WAF CC / P1 真机 E2E 的完整时间线与命令见 `.agents/verify/` 下对应报告。

## 7. 发布资产

| 资产 | 路径 | size (bytes) | sha256 |
| --- | --- | ---: | --- |
| kore 0.1.15 瘦包（仅 `kored` + `checksums.txt`） | `dist/kore-0.1.15.tar.gz` | 5194805 | `b525448f39e3a5a4929f383a0e43e980d269178838ed12cdecae63715c8f776b` |

- 包内 `checksums.txt`：`402454a7762a38cfb6631f0df98d06d9ff5fc6133287215199d108a23b2924c0  kored`；解包后 `sha256sum -c checksums.txt` = `kored: OK`，内嵌版本串 `kored 0.1.15`。
- 构建口径（与 `Makefile` 同源）：`CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" GOWORK=off go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.15"`；隔离 `GOCACHE` / `GOTMPDIR`，不覆盖运行中的 `bin/kored`（G-29）。
- 打包归一化：`tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner` + `gzip -9n`；同一 HEAD 两次构建 `kored` 与 `.tar.gz` sha 均逐字一致。
- sidecar `dist/kore-0.1.15.tar.gz.sha256`（90 B）内容为本行 sha，`sha256sum -c` = OK；`scripts/release.sh --dry-run` 会同时比对 sidecar 与本表 sha/size，不一致即 `exit 1`。

## 8. 相关文档

- [CHANGELOG](../CHANGELOG.md) · [RELEASE](RELEASE.md) · [PLUGIN-CATALOG](PLUGIN-CATALOG.md) · [PARITY-GAP](PARITY-GAP.md)
- [ADR-0062](DECISIONS/0062-nginx-waf-conf-d-category.md) · [ADR-0068](DECISIONS/0068-nginx-waf-v2-p1-rules.md) · [ADR-0070](DECISIONS/0070-waf-product-grade-18-2.md) · [ADR-0071](DECISIONS/0071-supervisor-backoff-retry.md)
- [PLUGIN-PROTOCOL](PLUGIN-PROTOCOL.md) · [COMPATIBILITY](COMPATIBILITY.md) · [RUNBOOK](RUNBOOK.md) · [SIGNING-KEY-SOP](SIGNING-KEY-SOP.md)
