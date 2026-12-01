# Round 18 最终门禁 · 独立验收报告（task-144 / final-gate-r18）

> 状态：verified（独立 verifier，非本轮任一 implementer）· 归属：`[agent:final-gate-r18]`（task-144）· 更新：2026-12-01 11:40 +08 · 里程碑：M5
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `e5b4af306c06a3613c2a37a985d00383fa4aa19b`（前后未变）
> 依据：用户级 `AGENTS.md` §0 + 本仓硬门禁 G-01…G-33 + 三份本轮报告（`container-classify.md` / `appd-enospc.md` / `two-index.md`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。
> 评分资产声明：本轮执行了 `tests/fault/**` 等评分邻近资产（真实故障注入），但**只读运行、零改动**；`git status` 与 24 仓 tracked 状态核验为 0 改动。

## 0. 总评

**代码、门禁、回归、索引面 PASS；发布链仍未闭环（P1），另有 4 项 P2、4 项 P3。Round 17 的两条 P2（container classify 缺口、app-deploy ENOSPC 映射）已由本轮提交实证闭环。**

- `make check` **21/21 段执行、整体退出码 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **338s**（11:17:18 – 11:22:44 +08；逐段耗时合计 **337s**）；起止 HEAD 均为 `e5b4af3`，期间 tracked 工作树 0 改动。
- 重点 **第 14 段 store-check**：`24 pass, 0 fail, 8 warn`；DIST **243 一致 / 0 缺件 / 27 索引未收录**；8 条 WARN **全部是 `DOC_VERSION_DRIFT`**（app-deploy 4 + container 4，带 `file:line`），无 `DIST_SHA_DIFF`。
- 重点 **第 15 段 presets-check**：`8 pass, 20 warn, 0 fail`；`depth_level` 不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **23/23 PASS（33.4s）**、判据① 实跑 **23/23 PASS（34.3s）**。
- 独立门禁 **9 条 ×（`--self-test` + 实跑）= 18/18 `rc=0`**。
- 回归：container 默认 **6 PASS / 3 SKIP / 0 FAIL（rc=0）**、`KORE_REAL_FAULT=1` **9 PASS / 0 SKIP / 0 FAIL（rc=0，10.799s）**；app-deploy 默认 **12 PASS / 4 SKIP / 0 FAIL（rc=0）**、真跑 **16 PASS / 0 SKIP / 0 FAIL（rc=0）**。
- 索引两包：`validate-index.sh` **rc=0**（24 条 schema + 账本 + 47 条预设引用 + market 逐字节 + ed25519 全量验签）；独立 `cryptography` 复验 ed25519 **OK**；entry↔dist↔lock↔presets 四路 sha/版本一致。
- 跨仓：kore `d358c2e..HEAD` **3 条提交**（均为 docs/verify + docs/parity，零代码）、tracked 0 / untracked 52；kore-plugins `c0eecfc`、container `c4de0e5`、app-deploy `7a03363` 与任务卡一致，24 插件仓 tracked 全 0。
- 未闭环：发布链（**11/24** 索引包 `download_url` 404，不是 12；kore `v0.1.15`/`v0.1.14` release 三端 404；本地/远端 tag 止于 `v0.1.13`；kore main 领先 origin **238**）；两仓 README 漂移（store 8 WARN）；20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：11/24 索引包 404 + kore `v0.1.15`/`v0.1.14` release 404 + tag 缺失 + 238 条未推提交（§6.1） |
| P2 | 4 | 两仓 README / CONTRIBUTING 漂移 8 处（store 8 WARN）；20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.2–6.5） |
| P3 | 4 | kore 52 / kore-plugins 2 个 untracked；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；段级退出码为聚合推导；404 探测为时间点结论（§6.6） |

**一句话结论**：**代码、门禁与真实故障面可以签收（`make check` 21/21 全绿 + 9 门禁 18/18 rc=0 + container/app-deploy 真实注入全绿 + 索引两包四路一致且验签通过），但发布链 11 个包 404 / kore release 与 tag 缺失 / 238 条未推提交仍未闭环，本轮不能对外宣称「已发布」。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r18final && cd kore && GOCACHE=/tmp/gocache-r18final GOTMPDIR=/tmp/gotmp-r18final make check`（仓库无 `go.work`，未注入 `GOWORK`） |
| 最终退出码 | **0**（日志末行 `MAKE_EXIT=0`；`[OK] 门禁全部通过`） |
| 耗时 | **338s** 墙钟（11:17:18 – 11:22:44 +08；逐段耗时合计 **337s**；GOCACHE 为新建冷缓存） |
| 起始 HEAD | `e5b4af306c06a3613c2a37a985d00383fa4aa19b`（main） |
| 结束 HEAD | `e5b4af306c06a3613c2a37a985d00383fa4aa19b`（未变） |
| 工作树前后 | tracked 改动 **0 / 0**、暂存 **0 / 0**、untracked **52 / 52**（`diff` 前后状态文件逐字相同）；HEAD 未移动；无 `.zero-intrusion-tmp.*` / `.verify-gocache-*` 残留 |
| 工具链 | `go version go1.26.8 linux/amd64`；systemd 259（259.9-0ubuntu0.1）；Docker 29.7.2；内核 `7.0.0-44-generic`；24 vCPU |
| 并发状态 | `make check` 全程独占执行；结束后复查 24 仓 tracked 改动均为 0；工作树仅主工作树 1 行 |

> **段级退出码口径（诚实边界）**：`make check` 是**单条 shell recipe** 聚合 21 段，段内不产生独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数 **0**、整体 `rc=0`，故判定 21/21 段通过；下表「结果」为逐段原文判定，不是独立进程 rc。可单跑的 9 条门禁已在 §3 给出独立 `rc`，回归命令在 §4 给出独立 `rc`。

---

## 2. `make check` 21 段逐段摘要

采集方式：`make check` 输出逐行打 Unix 时间戳（`date +%s`），按 `[RUN ] N/21` 标记切段计算耗时；耗时取整到秒。

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1748 条相对链接全部可达**；WARN = 11 份文档行数越界（既有） | 12s | 通过（1 WARN） |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 **2/3**（bbolt、yaml.v3） | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）` | <1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | <1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DECISIONS 131 条 / DISPATCH 98 条 / sessions 3/3 | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 2 个 URL owner 段含大写（既有） | 45s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；**无 ≥5% 漂移**；dist 无 map/.vite/字体 | <1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 0600 状态文件 / 账本回滚全过 | 10s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 8 warn`**；`DIST 检查: 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；8 WARN 全为 `DOC_VERSION_DRIFT` | 1s | **通过（8 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0**；production **23/23**；判据② 实跑 **PASS 23 / 0（33.4s）**；判据① 实跑 **PASS 23 / 0（34.3s）** | 67s | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 17538ms`） | 17s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 86s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，82s，零 DATA RACE）` | 82s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 11s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1s | 通过 |

**汇总**：21/21 段执行完毕；`[FAIL]` 行 **0**；分段合计 **337s** ≈ 墙钟 338s；聚合退出码 **0**。

### 2.1 重点第 14 段（store-check）展开

- 24 仓逐仓 `[OK]`；`DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`（container 0.6.3 / app-deploy 0.4.3 已计入「一致」）。
- **8 条 WARN 逐字核对**（独立单跑 `bash scripts/store-check.sh` 复现同样 8 条，`rc=0`）：

| # | 仓 | 规则 | 现场 |
| ---: | --- | --- | --- |
| 1 | app-deploy | `DOC_VERSION_DRIFT app-deploy info=0.4.3 doc=0.4.2` | `README.md:118` |
| 2 | app-deploy | 同上 | `README.md:144` |
| 3 | app-deploy | 同上 | `CONTRIBUTING.md:29` |
| 4 | app-deploy | 同上 | `CONTRIBUTING.md:47` |
| 5 | container | `DOC_VERSION_DRIFT container info=0.6.3 doc=0.6.2` | `README.md:174` |
| 6 | container | 同上 | `README.md:201` |
| 7 | container | 同上 | `CONTRIBUTING.md:29` |
| 8 | container | 同上 | `CONTRIBUTING.md:47` |

- 判读：8 WARN **全部是插件仓文档滞后**（`dist/<id>-<旧版本>.tar.gz` 引用），不是索引/账本漂移；`grep` 现场核对 8 处引用与 WARN 行号逐条一致。WARN 不阻断，但属「两仓 README 漂移」P2。

### 2.2 重点第 15 段（presets-check）展开

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；WARN 是带期限债务登记，不是放行 |
| 预设解析 | 8 个预设逐项 `[OK]`；`full.json` 引用 container `0.6.3` / app-deploy `0.4.3` | 与索引 + 包内版本一致 |
| depth_level | `24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）` | G-20 ① 无新增不一致 |
| production | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 20 条债务仍登记在 `scripts/fault-synthetic-pending.txt` |
| 判据② 实跑 | `go test PASS 23 / 不通过 0 · 累计 33.4s` | 真跑，不是静态 |
| 判据① 实跑 | `go test PASS 23 / 不通过 0 · 累计 34.3s` | 真跑，不是静态 |
| app-deploy / container | 两行 `PASS —` | 本轮两条真实注入插件在判据①②均通过 |

---

## 3. 独立门禁 9 条（逐条退出码）

口径：本仓支持 `--self-test` 的脚本共 10 个，其中 `install-root-once.sh` 是安装器而非门禁；其余 **9 条**逐一跑 `--self-test` 与实跑，各自独立进程取 `rc`。

| # | 门禁 | `--self-test` rc | 自测耗时 | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | docs-check | 0 | 18ms | 0 | 11.9s | `5 pass, 1 warn, 0 fail`；1748 条链接可达 |
| 2 | oss-check | 0 | 287ms | 0 | 1.0s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | 0 | 43ms | 0 | 47.9s | `27 pass, 1 warn, 0 fail`（2 个 URL owner 大写，既有） |
| 4 | pubkey-sync-check | 0 | 40ms | 0 | 18ms | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | 0 | 74ms | 0 | 47ms | `0 FAIL / 49 处匹配 / 5 WARN`（均为正则模式片段） |
| 6 | store-check | 0 | 183ms | 0 | 572ms | `24 pass, 0 fail, 8 warn`；DIST 243 一致 |
| 7 | copy-consistency-check | 0 | 1245ms | 0 | 78ms | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | 0 | 23ms | 0 | 51.4s | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 |
| 9 | usability-check | 0 | 44ms | 0 | 5.4s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**9 条 × 2 = 18 次调用全部 `rc=0`；无 SKIP 兜底、无新增 FAIL。** 9 条均与 `make check` 段存在重叠（copy 经第 5 段规则 6、pubkey 经第 16 段、usability 经第 20 段，其余与同名段对应），独立复跑结论与段内一致。

---

## 4. 回归面

### 4.1 container 五类文案与真实 fault（c4de0e5 / 0.6.3）

环境：`GOWORK=off GOCACHE=/tmp/gocache-r18reg GOTMPDIR=/tmp/gotmp-r18reg`。

| 检查 | 命令 | rc | 结果 |
| --- | --- | ---: | --- |
| 全量单测 | `go test -count=1 ./...` | **0** | 5 个包全 `ok`（root / containerop / boundary / e2e / fault），`plugincfg` 无测试文件 |
| 默认 fault | `go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **6 PASS / 3 SKIP / 0 FAIL**；3 条 SKIP 原文「当前 `KORE_REAL_FAULT=""`」 |
| 真实 fault | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **9 PASS / 0 SKIP / 0 FAIL**；`ok … 10.799s` |
| 分类单测 | `go test -count=1 -v -run 'TestExecError' ./internal/containerop/` | **0** | 5 族 7 子用例 + 反向 4 例 + 权限优先级 1 例全 PASS |

独立核对测试断言（不是采信报告）：

- 5 族文案（A 经典 CLI 陈旧/TCP、B 经典问句、C Desktop/context、D docker 29 缺失 socket、D DNS、E 旧版包装）→ `opErr.Code == E_UNSUPPORTED`，协议层 `detail.reason=docker_missing`（`docker_connect_test.go:70,85-88`）；
- 反向 4 例（镜像仓库 DNS / 容器内应用拒绝 / daemon 业务错误 / 超时）→ `E_UPSTREAM`，且超时不得带 `docker_missing`（`docker_connect_test.go:129-147`）；
- `permission denied` + docker.sock 同时含连接失败问句时仍 `E_NEED_ROOT`（`docker_connect_test.go:154-166`）；
- 真实用例 `TestRealDockerDaemonUnavailable/unix_socket_missing` 已硬断言 `E_UNSUPPORTED`（原文：`container.images 返回 E_UNSUPPORTED（"Docker daemon 不可达…failed to connect to the docker API…"）`），本轮真跑 3 个子用例全 PASS。

判读：**Round 17 P2「container classify 缺口」已闭环**——docker 29 新文案不再落 `E_UPSTREAM`，测试从「两码都算过」收紧为硬断言，断言只增不减。

### 4.2 app-deploy ENOSPC 与非法归档（7a03363 / 0.4.3）

| 检查 | 命令 | rc | 结果 |
| --- | --- | ---: | --- |
| 全量单测 | `go test -count=1 ./...` | **0** | 5 个包全 `ok`（root / apop / boundary / e2e / fault） |
| 默认 fault | `go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **12 PASS / 4 SKIP / 0 FAIL**；4 条 SKIP 原文「当前 `KORE_REAL_FAULT=""`」 |
| 真实 fault | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 顶层 **16 PASS / 0 SKIP / 0 FAIL**；`ok … 0.141s` |
| 映射单测 | `go test -count=1 -v -run 'TestExtractErrorMapsENOSPCToInternal\|TestUploadRejectsBadArchiveAndMissingContent' ./internal/apop/` | **0** | ENOSPC → `E_INTERNAL`；缺 content / 坏 tar.gz / 坏 zip → `E_INVALID` |

真实证据原文（`KORE_REAL_FAULT=1 -v`）：

```text
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；
app-deploy.upload 返回 E_INTERNAL（"磁盘空间不足（ENOSPC）：write … no space left on device；
请清理磁盘空间后重试（检查 KORE_APP_DEPLOY_ROOT 或 KORE_PLUGIN_DATA 所在分区）"）；
应用目录未创建、暂存残留 0 项；契约=E_INTERNAL+磁盘空间不足+清理建议
```

判读：**Round 17 P2「app-deploy ENOSPC→E_INVALID」已闭环**——错误码语义与可操作提示按 db-mysql 先例统一，`errors.Is(err, syscall.ENOSPC)` 覆盖多级包装；非法归档仍 `E_INVALID` 且文案原样透传。

### 4.3 索引两包：entry↔dist↔lock↔presets↔验签（kore-plugins c0eecfc）

| 检查 | 命令 | rc | 关键输出 |
| --- | --- | ---: | --- |
| 索引全量校验 | `bash scripts/validate-index.sh` | **0** | `[OK] schema…（24 条）`；`[OK] 版本单调递增 / 同 id@version 唯一 sha（基线 24 条）`；`[OK] 预设引用可解析（47 条引用）`；`[OK] ed25519 签名验证通过（内置公钥）`；`[OK] 索引校验全部通过` |
| 独立验签 | Python `cryptography` + 公钥 `3e461a07…d2df1c0` | **0** | `ED25519 VERIFY OK (independent, cryptography)`（不依赖仓内脚本） |
| 市场页派生 | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 预设校验 | `bash scripts/validate-presets.sh` | **0** | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

四路一致性（逐项实测）：

| 项 | container 0.6.3 | app-deploy 0.4.3 |
| --- | --- | --- |
| 索引 `sha256` / `size_bytes` | `0a9da00b…f4b2` / `1548504` | `2af00245…20b6` / `1709243` |
| `dist/*.tar.gz` 实测 sha256 / size | `0a9da00b…f4b2` / `1548504` | `2af00245…20b6` / `1709243` |
| `.sha256` 伴生文件 | 同值 | 同值 |
| 包内 `SHA256SUMS`（`sha256sum -c`） | `info.json: OK` / `bin/container: OK` | `info.json: OK` / `bin/app-deploy: OK` |
| 包内 `bin/<id>` ↔ 工作区同名二进制 sha | 均 `fd59bf34…2fb5f` | 均 `94f1e4ba…39c1a` |
| 包内 `info.json` | `0.6.3` / `lazy` / `production` / entry `bin/container` | `0.4.3` / `lazy` / `production` / entry `bin/app-deploy` |
| `versions.lock.json` 末条 | `0.6.3` / `0a9da00b…f4b2` | `0.4.3` / `2af00245…20b6` |
| `presets/full.json` | `container` `0.6.3`（`disabled`） | `app-deploy` `0.4.3`（`disabled`） |

- `c0eecfc` 仅 5 文件 / +21 −12：`index/plugins.json`、`index/plugins.json.sig`、`index/versions.lock.json`、`market/plugins.js`、`presets/full.json`；`git show` 比对只改 container / app-deploy 两条（version / size_bytes / sha256 / download_url），其余 22 条未动。
- `size_bytes` 自指偏差（包内 1548506 / 1709244 vs 实测 1548504 / 1709243）属 Makefile 允许的 ≤2 字节估算，索引按发布资产实测填写，不是门禁放宽。

### 4.4 store 8 WARN 归因闭环

- 8 条 WARN 已逐条归因（§2.1）：**4 条 app-deploy `0.4.2` 文档引用 + 4 条 container `0.6.2` 文档引用**，全部 `DOC_VERSION_DRIFT`；无 `DIST_SHA_DIFF`、无字段/版本/目录一致性问题。
- 独立 `grep` 现场：8 处 `dist/<id>-<旧版本>.tar.gz` 引用与 WARN 的 `file:line` 一一对应；两仓 `info.json` / `manifest.json` 均为新版本。
- 判读：WARN 属**两仓文档滞后**（P2），不是索引账本漂移；修复需动两个插件仓 README/CONTRIBUTING，不在本卡写域。

---

## 5. 跨仓对账

### 5.1 kore（基线 `d358c2e`）

- `git rev-list --count d358c2e..HEAD` = **3**（全部 docs，无代码 / 门禁 / 评分资产改动）：

| sha | 提交 | 改动 |
| --- | --- | --- |
| `d6ebc70` | `[agent:appd-enospc] docs(verify): task-142 验收（ENOSPC→E_INTERNAL 契约修正 + 真实 tmpfs 证据）` | 1 file（本报告前身） |
| `65a9d40` | `[agent:container-classify] docs(verify): container docker 连接失败 5 类分类与 0.6.3 验收报告` | 1 file |
| `e5b4af3` | `[agent:two-index] docs(parity): 回写 container 0.6.3 / app-deploy 0.4.3 并补索引验收报告（task-143）` | 3 files（2 文档 + 报告） |

- `git status`：tracked **0**、staged **0**、untracked **52**（24 个 `.agents/verify` 条目 + 26 个 `dist/` 归档 + `data/` + `.agents/.agents/`）；HEAD = `e5b4af3`。
- 推送：`main...origin/main` = behind 0 / **ahead 238**（未推，P1）。

### 5.2 任务卡目标仓

| 仓 | HEAD | 期望 | 一致 | tracked | untracked | 上游差值（`@{u}`） |
| --- | --- | --- | :---: | ---: | ---: | --- |
| kore | `e5b4af3` | 起点 HEAD | ✅ | 0 | 52 | origin/main +238 |
| kore-plugins | `c0eecfc` | `c0eecfc` | ✅ | 0 | 2（`.tmp-validate-out.txt`、`dist/`） | origin/main +12 |
| kore-plugin-container | `c4de0e5` | `c4de0e5` | ✅ | 0 | 0 | origin/develop +6（分支 `develop` 未配 upstream） |
| kore-plugin-app-deploy | `7a03363` | `7a03363` | ✅ | 0 | 0 | origin/main +4 |

- container `c4de0e5`：6 files / +238 −36（`docker.go`、`docker_connect_test.go` 新、`real_daemon_test.go`、`info.json`、`manifest.json`、`CHANGELOG.md`）；`info.json` `manifest.json` 均 `0.6.3`。
- app-deploy `7a03363`：7 files / +120 −22（`artifact.go`、`artifact_test.go`、`real_disk_test.go`、`mount_helper_test.go`、`info.json`、`manifest.json`、`CHANGELOG.md`）；均 `0.4.3`。
- 两仓 tag `v0.6.3` / `v0.4.3`：本地 0、远端 0（发布资产 404 的直接原因之一）。

### 5.3 其它 22 个插件仓（含 redis）

- 全部 tracked **0 改动**、untracked **0**，HEAD 与 Round 17 基线逐一相同（本轮未受影响）：

| 仓 | HEAD | 仓 | HEAD |
| --- | --- | --- | --- |
| backup | `ffd9afa`（origin/main +2） | cron | `7305ee3` |
| db-mysql | `b5870c2` | db-postgres | `e743fe4` |
| discover | `c06da79` | dns | `1a0aa7b` |
| echo | `cf5a2ca`（origin/main +5） | file | `6bec464` |
| firewall | `7614bd3`（origin/main +1） | integrity | `351e89d` |
| logs | `5e47348` | monitor | `633ec11` |
| process | `c50b8e9` | redis | `1f5a59a`（origin/develop +6） |
| runtime-node | `a526b7b` | runtime-php | `ae38b11` |
| runtime-python | `37e35c3`（origin/main +2） | site | `f324352` |
| ssh-guard | `1555bd8` | ssl | `767779f` |
| terminal | `11db053` | waf | `0032c41` |

- 说明：远端差值只记录已显式测得的 `origin/<branch>`；未配置 upstream 的仓不写差值（`@{u}` 为空不等于未推送）。

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1 · 发布链未闭环（11 个 404，不是 12）

- 索引 **24 条 `download_url` 中 11 条 404**（curl HEAD，2026-12-01 11:18–11:24，GitHub release 资产）：

| # | 插件 | 版本 | 结果 | 变化 |
| ---: | --- | --- | --- | --- |
| 1 | site | 0.10.2 | 404 | 上轮同项 |
| 2 | ssh-guard | 0.6.0 | 404 | 上轮同项 |
| 3 | dns | 0.5.4 | 404 | 上轮同项 |
| 4 | runtime-node | 0.4.2 | 404 | 上轮同项 |
| 5 | runtime-python | 0.5.1 | 404 | 上轮同项 |
| 6 | db-mysql | 0.6.2 | 404 | 上轮同项 |
| 7 | db-postgres | 0.6.1 | 404 | 上轮同项 |
| 8 | redis | 0.6.2 | 404 | 上轮同项 |
| 9 | waf | 0.9.0 | 404 | 上轮同项 |
| 10 | container | 0.6.3 | 404 | 0.6.2→0.6.3，仍 404 |
| 11 | app-deploy | 0.4.3 | 404 | **0.4.2 原 200，本轮新版转 404** |

- 其余 13 条为 200（backup / cron / discover / echo / file / firewall / integrity / logs / monitor / process / runtime-php / ssl / terminal）。
- **口径核对：不是 12**。上轮 10 个 404 中 container 0.6.2 被 0.6.3 替换（仍 404），app-deploy 0.4.2 原为 200、0.4.3 新包转 404，净增 1 → **11**；若把 kore `v0.1.15` release 页面也计入「404 项」才是 12，但那是另一类对象（内核 release，不是插件包资产）。
- kore `v0.1.15` / `v0.1.14`：Gitea 与 GitHub release 页面 **均 404**（`v0.1.13` 为 200 对照）；Gitee `v0.1.15` 亦 404。
- 本地 tag：`v0.1.*` 13 个、最新 `v0.1.13`；`v0.1.14`/`v0.1.15` **0**；远端 origin `v0.1.13` 存在，`v0.1.14`/`v0.1.15` 不存在。
- 未推提交：kore main **+238**；kore-plugins +12；container +6；app-deploy +4；backup +2；echo +5；firewall +1；runtime-python +2。
- **判定**：代码 / 构建 / 包资产可复现，但「已发布」不成立；与 Round 17 同项，仍为 P1。

### 6.2 P2 · 两仓 README / CONTRIBUTING 漂移（store 8 WARN）

- container：`README.md:174,201`、`CONTRIBUTING.md:29,47` 仍引用 `container-0.6.2.tar.gz`（info=0.6.3）；
- app-deploy：`README.md:118,144`、`CONTRIBUTING.md:29,47` 仍引用 `app-deploy-0.4.2.tar.gz`（info=0.4.3）；
- `store-check` 8 WARN 即此 8 处；属两插件仓文档滞后，不在本卡写域，未越域修改。建议插件仓 owner 下个检查点同步（store-check 会自然清零）。

### 6.3 P2 · 20 条合成故障债（v1.1）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**（39 行文件 = 19 注释 + 20 数据）；`presets-check` 仍报 **20 WARN**。
- WARN 是**带期限债务登记**，不是放行；移出清单即转硬判据（ADR-0072 §1.3）。当前合成用例未删、真实类未全覆盖，不具备移除条件。
- 本轮 app-deploy / container 两条登记理由未变（上轮 `00e4f26` 已按真实注入事实更新）。

### 6.4 P2 · G14 ssh-guard 真写宿主待授权

- `docs/PARITY-GAP.md:40,88`：`apply-hardening` / `rollback-hardening` 已交付并有隔离验收；真写宿主 `/etc/ssh` + reload **未执行**，状态「受阻：等用户授权后跑一次，不自动执行」。
- 协议兼容面独立跑 `make version-check` → **rc=0**：`内核 VERSION=0.1.15 覆盖 24 个插件，全部落在 requires_kore 区间内`。
- 本轮未执行宿主写操作、未改该台账行。

### 6.5 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

- 本地 `git tag -l 'pkg/pluginapi/v0.5.0'` = **0**；远端 `git ls-remote --tags origin 'pkg/pluginapi/v0.5.0'` = **0**；最新 SDK tag 为 `pkg/pluginapi/v0.4.0`。
- kore `VERSION = 0.1.15` 对应导出面新增；是否补 tag 与干净目录消费验证由发版人裁决，本卡不代打。

### 6.6 P3 · 卫生与既有 WARN

- kore 52 个 untracked（24 个 `.agents/verify` 条目、26 个 `dist/` 归档、`data/`、`.agents/.agents/`）；kore-plugins 2 个 untracked（`.tmp-validate-out.txt`、`dist/`）——均为既有/他卡产物，本轮不改。
- 既有 WARN：docs 1（11 份行数越界）、case 1（2 个 URL owner 大写）、secret 5（正则模式片段）、usability 502 WARN + 195 unverified（与 Round 17 基线一致）。
- 段级退出码为聚合推导（§1 口径），非逐段独立进程 rc。
- 404 探测结果为 2026-12-01 11:18–11:24 时间点事实，不对未来发布状态作推断。

---

## 7. 分级汇总

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 1 | 发布链未闭环（11/24 404；kore `v0.1.15`/`v0.1.14` release 404；tag 止于 `v0.1.13`；238 条未推） | 需发版人执行；本轮不代推 |
| P2 | 4 | 两仓 README 漂移 8 处；20 条合成债；G14 真写宿主待授权；SDK v0.5.0 未打 tag | 只记录；本卡写域不含插件仓文档 / 发版 / 宿主写 |
| P3 | 4 | kore/kore-plugins untracked；既有 WARN 面；段级 rc 口径；404 时间点 | 记录，不阻断 |

**Round 17 P2 闭环核对**：container classify 缺口 → `c4de0e5` + 真实 fault 硬断言，**闭环**；app-deploy ENOSPC→`E_INVALID` → `7a03363` + 真实 tmpfs 证据，**闭环**。索引收录与验签 → `c0eecfc` + `validate-index.sh` rc=0 + 独立验签，**闭环**。Round 17 P1（发布链）未闭环，且因两个新版本发布资产缺失从 10 个 404 变为 11 个。

---

## 8. 诚实边界

1. **段级退出码**：`make check` 是单条 shell recipe，段内不输出独立 rc；本轮以「全日志 0 `[FAIL]` + 整体 rc=0」判定 21/21 通过；可单跑的 9 条门禁已在 §3 给出独立 rc，回归命令在 §4 给出独立 rc。
2. **默认 skip 不等于通过**：container 默认 3 SKIP、app-deploy 默认 4 SKIP 均明确记录；只有 `KORE_REAL_FAULT=1` 的真实运行计入「真跑」证据。
3. **404 探测**：curl HEAD（GitHub release 资产、Gitea/GitHub/Gitee release 页面）为时间点结果，仅代表 2026-12-01 11:18–11:24；不对未来发布状态作推断。
4. **未运行项**：`make cross-vet`（信息入口，不入第 17 段）、`make budget-check` / `make mem`（资源收口项，不在本卡 21 段口径）、`make release-dry-run`（零写入预演，不替代真实发布）、`make dist` 重打包（为避免触碰两插件仓 dist 资产，本轮以「索引 sha == 实测 dist sha == 账本 sha」三路比对代替重打包；报告的「两次同 sha」为上报事实，本轮未复跑第二次打包）均未跑，不据此下结论。
5. **写域与完整性**：本轮只新增本报告；未改 tests / evals / 门禁脚本 / 评分资产 / 插件代码 / 插件仓；未改 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/` 等运行态资产。评分邻近资产（`tests/fault/**`）只读运行、零改动，已在上方声明。
6. **对照而非采信**：三份报告只用于核对「声称 vs 实测」，所有结论以本轮命令输出为准；未发现报告与实测不一致（container 6 PASS/3 SKIP 与 9 PASS、app-deploy 12/4 与 16/0、两包 sha/size、索引 entries、store 8 WARN、pending 20 行均逐项对上）。唯一与任务卡提示不同的是 404 计数：任务卡写「12 个 404？」带问号，实测为 **11**，已在 §6.1 给出差分依据。
7. **并发**：`make check` 起止 HEAD 未变；结束后复查 24 仓 tracked 改动均为 0；本报告提交会令 kore HEAD 前移 1（提交内容仅本文件）。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round18-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r18] docs(verify): round18 最终门禁独立验收（task-144）` |
| 暂存方式 | 精确路径 `git commit -m "…" -- .agents/verify/round18-final-gate.md`（未 `git add .`） |
| 推送 | **未 push**（按任务卡） |
| 提交后复核 | `git show --stat` 仅含本文件；HEAD 前移 1；未 amend |
| 自引用限制 | 本文件无法写入自身提交 sha，sha 由任务回报给出 |
