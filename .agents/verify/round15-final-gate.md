# Round 15 最终门禁 · 独立验收报告（task-124 / final-gate-r15）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: `[agent:final-gate-r15]`（task-124）· 更新: 2026-12-01 08:31 +08 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `05f6add02ad85f356746362aefb421c89217bf2a`（前后未变）
> 依据: 用户级 `AGENTS.md` §0（本仓 `AGENTS.md` 无 §0，DoD 以用户级 §0 为准）+ 本仓硬门禁 G-01…G-33 + 本轮 2 份报告（`kore-dist.md` / `pg-real.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；仓库 `git status --porcelain --untracked-files=no` 前后均为 0；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码、门禁与回归面全部 PASS；发布链仍未闭环（P1，与 Round 14 同项同证据面）。**

- `make check` **21/21 段全部执行、exit 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **329.8s**（08:20:37 – 08:26:07 +08）；起止 HEAD 均为 `05f6add`，期间 tracked 工作树 0 改动。
- 独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）全部 `rc=0`**；另补 1 次索引仓 `validate-index.sh`（`rc=0`，含 ed25519 验签）。
- `release.sh --dry-run` **rc=0 / 预检 26 项 / 规划 31 条 / 0 写操作 / 0 条构建 `[CMD ]`**，`[OK] kore dist 已就绪` 与 `[OK] kore 包已就绪` 双命中；两次 dry-run 紧贴快照前后 **四仓 HEAD / tag 集 / taghash / tracked / untracked / 目标 tag / dist·notes·sidecar sha 逐字一致（`IDENTICAL=YES`）**；3 个资产反例 **1 / 0 / 1**，跑后文件 sha 逐字还原。
- kore dist **双打逐字节一致**：两次独立构建 `kored` sha 同为 `402454a7…`、瘦包 sha 同为 `b525448f…`，且与仓库 `dist/kore-0.1.15.tar.gz` `cmp` 为 0；包内 3 条目、`checksums.txt` 校验 `kored: OK`、`kored version` = `kore 0.1.15`。
- db-postgres：默认门控 **7 PASS / 3 SKIP / 0 FAIL（rc=0）**，skip 原文打印门控原因；`KORE_REAL_FAULT=1` **10 PASS / 0 SKIP / 0 FAIL（rc=0，3.732s）**，SIGKILL / ENOSPC / 容器停机三类真实证据与报告一致；跑后无 `kore-pg-real-*` 容器残留、仓 0 tracked。
- 跨仓：本窗口 kore `002703a..HEAD` **5 条提交**、db-postgres **1 条**（`0a6a525`），其余 6 仓 0 条；工作树全部 0 tracked。**9 个 `download_url` 仍 404**（15×200 / 9×404），kore `v0.1.15`/`v0.1.14` Gitea + GitHub release 仍 404，checked-out 分支未推 **322 条**（另 kore develop 3 条，合计 325）。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：9 包 tag 缺失 + 9 个 `download_url` 404 + kore release 404 + 325 条未推 + `--yes` 真实链路未验证（§6.1） |
| P2 | 4 | 20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag；logs `v0.5.5` 落后 HEAD 11 提交 |
| P3 | 5 | kore 51 / 索引仓 2 个 untracked；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；404 探测只验 HTTP 状态；段级退出码为聚合推导；本轮未重跑 `--skip-push` 分段 |

**一句话结论**：**代码与门禁面可以签收（`make check` 21/21 全绿 + 零写入 dry-run + kore 瘦包双打可复现 + db-postgres 真实故障复跑通过），但发布链 9 个包 404 / kore release 404 / 325 条未推仍未闭环，本轮不能对外宣称已发布。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `cd kore && mkdir -p /tmp/gotmp-r15final /tmp/gocache-r15final && GOCACHE=/tmp/gocache-r15final GOTMPDIR=/tmp/gotmp-r15final make check` |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`） |
| 耗时 | **329.8s**（2026-12-01 08:20:37 – 08:26:07 +08；首行时间戳到末行时间戳差分） |
| 起始 HEAD | `05f6add02ad85f356746362aefb421c89217bf2a`（main） |
| 结束 HEAD | `05f6add02ad85f356746362aefb421c89217bf2a`（未变） |
| 工作树前后 | 前/后均 **0 个 tracked 改动、0 个暂存**；untracked **51 → 51**；tag 数 **22 → 22** |
| 工具链 | `go version go1.26.8 linux/amd64`；GNU Make；`/tmp` 下两个缓存目录在每次工具调用内重建并使用（本机 `/tmp` 不跨调用持久） |
| 并发状态 | `make check` 期间 HEAD 未移动；结束复核 tracked 0、tag 集未变 |

> **段级退出码口径**：`make check` 是单条 shell recipe 聚合 21 段，不逐段输出独立退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数为 **0**，故 21/21 段通过。段耗时由逐行到达时间戳差分（±0.2s）。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1728 条相对链接全部可达**（兄弟仓豁免 SKIP 0 条）；WARN = 11 份文档行数越界（既有，2 份登记豁免） | 11.4s | 通过 |
| 2 | 依赖白名单 + 兼容基线 | 兼容基线通过（GOAMD64/GOARM64/-buildvcs 已钉死）；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./pkg/pluginapi`；`dep-check` 全过 | 0.0s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail` | 0.3s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.2s | 通过 |
| **5** | **canonical-check** | **`15 pass, 0 warn, 0 fail`**；规则 1/1b/1c/2/2b/3/4/5 全过；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.2s | **通过** |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DISPATCH/sessions 台账齐备 | 0.0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1.4s | 通过 |
| **9** | **case-check** | **`27 pass, 1 warn, 0 fail`**；5/5 子检查全过；1 WARN = 2 个 GitHub URL owner 段含大写（既有） | 44.1s | **通过（1 WARN）** |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；无漂移（≤89222）；dist 无 map/.vite/字体 | 0.1s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过（临时目录已清理） | 10.0s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0.0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.5s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；DIST **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**；0 条 `DOC_VERSION_DRIFT` | 0.3s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 24 插件不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **PASS 23 / 0（32.6s）**、判据① 实跑 **PASS 23 / 0（33.9s）**；20 WARN 全为已登记合成债（期限 v1.1） | 66.6s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.0s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64 | 16.6s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑通过 24 仓** | 83.8s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80.2s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 10.2s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1.0s | 通过 |

**汇总：21/21 段执行完毕；0 行 `[FAIL]`；总耗时 329.8s。**

### 2.1 重点段 5 / 9 / 14 / 15 展开

| 重点段 | 独立判读 |
| --- | --- |
| **5 canonical** | `15 pass, 0 warn, 0 fail`：48 MiB 红线命中行全部与「红线」同行；目标语境未把 24 MiB 写成红线；GOGC / GOMEMLIMIT / GOMAXPROCS 与 ADR-0015 一致；旧字段与幽灵 id 零命中；预算声明一致。规则 6 的 `copy-consistency-check` 23 pass / 0 skip / 0 fail（真源 CATALOG 18 生产 / 2 基础 / 20 产品 + 22 能力域 + 8 预设 + 24 仓）。 |
| **9 case** | `27 pass, 1 warn, 0 fail`；5 个子检查：module 全小写、无同目录大小写冲突、旧仓库名零残留、24 个插件 id 全合法、文档 GitHub URL owner 仅 2 处大写 WARN（`1Panel-dev` / `Microsoft`，既有）。 |
| **14 store** | `24 pass, 0 fail, 0 warn`；DIST 按文件计 **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**；三件套 + 14 必填字段 + id/目录一致 + info/manifest 版本一致 + 跨仓 replace 拦截全过；**0 条 `DOC_VERSION_DRIFT`**。 |
| **15 presets** | `8 pass, 20 warn, 0 fail`；`depth_level 核对: 24 个已收录插件 · 不一致 0`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条（合成登记 WARN 20）`；判据② 23 仓实跑 PASS 23 / 0（32.6s）、判据① 23 仓实跑 PASS 23 / 0（33.9s）。20 WARN **全部**是 `fault-synthetic-pending.txt` 已登记合成债（v1.1 期限），不是放行；db-postgres 理由已按 task-123 真实覆盖更新。独立复跑同脚本：`rc=0`、`8 pass / 20 warn / 0 fail`，判据② **24.7s**、判据① **25.1s**（热缓存）。 |

---

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r15final GOTMPDIR=/tmp/gotmp-r15final`。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；**1728 链接全部可达** |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `docs-check self-test: 5 pass, 0 fail` |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN` |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `secret-check self-test: 6 pass, 0 fail` |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移 / 真源缺失均非 0；目标缺失 SKIP；历史文档排除仍 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST 240 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `store-check self-test: 6 pass, 0 fail` |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | `oss-check self-test: 1 pass, 0 fail` |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `case-check self-test: 7 pass, 0 fail` |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；判据② 23/23（24.7s）、判据① 23/23（25.1s） |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `presets-check --self-test: 0 fail`（含 9 类非法版本写法拒绝） |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |
| 9+ | 索引自校验（补充） | `bash ../kore-plugins/scripts/validate-index.sh` | **0** | 24 条 schema/必填；账本单调递增 + 同版本唯一 sha；预设 47 条引用可解析；market 逐字节一致；**ed25519 验签通过** |

> 16 次主/自测调用：**16/16 `rc=0`**；另补 1 次索引自校验 `rc=0`。

---

## 4. 回归复跑

### 4.1 `release.sh`：dry-run 26/31/0 + 资产就绪无构建 + 3 反例 + 零写入

| 项 | 命令 | 退出码 | 关键结果 |
| --- | --- | ---: | --- |
| 语法 | `bash -n scripts/release.sh` | **0** | 无输出 |
| dry-run #1 | `bash scripts/release.sh --dry-run` | **0** | `[RESULT] dry-run 完成：预检 26 项通过，规划 31 条命令，0 个写操作。` |
| dry-run #2 | 同 #1（紧贴快照窗口） | **0** | 同上；PRE/POST 快照 `diff` 输出 `IDENTICAL=YES` |
| 反例 T1 | notes 资产表 sha 改 1 位 | **1** | `[FAIL] kore dist sha 与 release notes 资产表不一致（dist=b525448f… notes=b525448f…e2a5…）` |
| 反例 T2 | 临时移走 sidecar | **0** | `[WARN] kore 包缺失或 sidecar 不一致 → 走构建分支`；打印 4 条 `[CMD ]`（build / checksums / 归一化 tar / sidecar）；`预检 24 项，规划 32 条` |
| 反例 T3 | sidecar 首列 sha 改 1 位 | **1** | `[FAIL] kore dist sha 与 sidecar 不一致（dist=b525448f… sidecar=b525448f…e2a5…）` |

**26 项预检的关键命中**（原文摘要）：

- `[ OK ] kore dist 已就绪 sha=b525448f size=5194805（sidecar + release notes 资产表逐字一致）`
- `[ OK ] kore 包已就绪: dist/kore-0.1.15.tar.gz sha=b525448f size=5194805 B`
- `[ OK ] 9 个 target URL 预检通过（kore/waf/site × gitea|origin/github|gitee）`
- `[ OK ] 索引待推送 10 个提交`
- **`[CMD ]` 构建行 = 0**（资产就绪时不规划任何 `make build` / `tar` / `sha256sum` 构建命令）
- 规划 31 条 = **25 `git` + 6 `gh`**；无写操作自述，并由独立快照复核

**零写入独立核对**（不采信脚本自述，按四仓 + 资产状态逐字比对；PRE 在 dry-run #2 前、POST 在之后紧贴采集）：

| 项 | PRE | POST | 判定 |
| --- | --- | --- | --- |
| kore | HEAD `05f6add` · tags 22 · taghash `f4bf1b0f2d1e` · tracked 0 · untracked 51 | 同左 | 不变 |
| kore-plugins | HEAD `2215031` · tags 2 · taghash `4eae31cab0f1` · tracked 0 · untracked 2 | 同左 | 不变 |
| kore-plugin-waf | HEAD `0032c41` · tags 15 · taghash `3c6c7b7102b9` · tracked 0 · untracked 0 | 同左 | 不变 |
| kore-plugin-site | HEAD `f324352` · tags 17 · taghash `58ec0198fb2e` · tracked 0 · untracked 0 | 同左 | 不变 |
| 目标 tag 本地存在数 | kore `v0.1.15`=0 / waf `v0.9.0`=0 / site `v0.10.2`=0 | 同左 | 未创建 |
| kore dist sha | `b525448f…` | 同左 | 不变 |
| release notes sha | `73ca580e…` | 同左 | 不变 |
| sidecar sha | `05f3e9b0…` | 同左 | 不变 |
| kore-plugins `.validate-pub.der` 残留 | 无（untracked 仍 2：`dist/`、`.tmp-validate-out.txt`） | 同左 | 无残留 |

- 三反例跑完后 `docs/RELEASE-NOTES-0.1.15.md`（`73ca580e…`）与 `dist/kore-0.1.15.tar.gz.sha256`（`05f3e9b0…`）**逐字还原**，`git status --porcelain --untracked-files=no` = 0。
- **零写入结论成立**：四仓 HEAD、tag 集合哈希、tracked/untracked、目标 tag、dist/notes/sidecar sha 在 dry-run 前后逐字一致。

### 4.2 kore dist：双打同 sha / 包内容 / checksums / version

固定 recipe：`CGO_ENABLED=0 GOAMD64=v1 -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.15"`，两次独立目录构建；瘦包按 `--sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX'` + `gzip -9n` 归一化。

| 产物 | build 1 | build 2 | 比对 |
| --- | --- | --- | --- |
| `kored` sha256 | `402454a7762a38cfb6631f0df98d06d9ff5fc6133287215199d108a23b2924c0` | 同左 | `cmp` **0** |
| `kored` size | 13,705,378 B | 同左 | 一致 |
| `kore-0.1.15.tar.gz` sha256 | `b525448f39e3a5a4929f383a0e43e980d269178838ed12cdecae63715c8f776b` | 同左 | `cmp` **0** |
| `kore-0.1.15.tar.gz` size | 5,194,805 B | 同左 | 一致 |
| 与仓库 `dist/kore-0.1.15.tar.gz` | — | — | `cmp` **0**（逐字节复现既有资产） |

| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 包内容 | `tar -tzf` | 0 | `kore-0.1.15/` + `kore-0.1.15/checksums.txt` + `kore-0.1.15/kored` |
| 包内自校验 | 解包后 `sha256sum -c checksums.txt` | 0 | `kored: OK`（`402454a7…  kored`） |
| 压缩流 | `gzip -t` | 0 | 完整 |
| 版本串 | `./kored version` | 0 | `kored 0.1.15` + `协议 kore.plugin.v1` |
| sidecar | `sha256sum -c dist/kore-0.1.15.tar.gz.sha256` | 0 | `dist/kore-0.1.15.tar.gz: OK` |

### 4.3 db-postgres：默认 skip + `KORE_REAL_FAULT=1` 真跑 + pending

cwd=`kore-plugin-db-postgres`；`GOWORK=off GOCACHE=/tmp/gocache-r15final GOTMPDIR=/tmp/gotmp-r15final`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **7 PASS / 3 SKIP / 0 FAIL**，`ok … 2.016s`；3 个 SKIP 为 kill / ENOSPC / 容器停机，并打印 `KORE_REAL_FAULT=""` 门控原因（**skip 未被当成通过**） |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | **10 PASS / 0 SKIP / 0 FAIL**，`ok … 3.732s`；三类真实用例全 PASS（容器 1.70s / ENOSPC 0.01s / kill 0.00s） |

真实故障证据（原文摘要，独立复跑现场）：

- **真实 SIGKILL**：`真实子进程 pid=119779 被 kill -9；db-postgres.query 返回 E_UPSTREAM（"psql 失败: psql 无错误输出"）；结果体为空；kill(pid,0)=ESRCH`；
- **真实 ENOSPC**：`tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；db-postgres.backup 返回 E_UPSTREAM（"psql 失败: dd: IO error: No space left on device"）；目标文件已删除、目录残留 0 项`；父进程核对子用例 `exit 0` 且带证据标记；
- **真实容器停机**：`postgres:16` 容器停机前 `SELECT 1` 行数=1、停机后返回 `E_UPSTREAM`（container … is not running）。

- 跑后 `docker ps -a` 无 `kore-pg-real-*` 残留（0 行）；db-postgres 仓 `git status` **0 tracked / 0 untracked**。
- pending：`scripts/fault-synthetic-pending.txt` **数据行 20 条**（总 39 行，含 19 行注释/空行），逐行 `id|日期|期限|理由` 4 字段全部合法（日期 `2026-12-01`、期限 `v1.1`、理由非空且无 `|`）；db-postgres 行**保留**且理由已按真实覆盖更新（kill/disk/容器停机真实、cgroup 与四方法级仍合成）。

### 4.4 presets：8 / 20 / 0 + pending 20

| 项 | 结果 |
| --- | --- |
| `bash scripts/presets-check.sh`（独立门禁） | **rc=0**；`8 pass, 20 warn, 0 fail`；depth 不一致 0；production 23 条硬判据通过 23；判据② 23/23（24.7s）、判据① 23/23（25.1s） |
| `make check` 第 15 段（同脚本） | 通过；`8 pass, 20 warn, 0 fail`；判据② 23/23（32.6s）、判据① 23/23（33.9s） |
| `scripts/fault-synthetic-pending.txt` | **数据行 20 条**，格式全部合法；无未登记、无陈旧条目 |
| `scripts/depth-level-pending.txt` | 9 行（注释 + 空清单），当前 0 条不一致 |
| `scripts/boundary-pending.txt` | 0 条数据行（清单为空） |

---

## 5. 跨仓对账

### 5.1 本轮提交清单

窗口定义：kore 按任务卡指定 `002703a..HEAD`（`002703a` 为 Round 14 收口提交，08:07:22）；其余仓同一时点 `--since='2026-12-01 08:05:00 +0800'`。

| 仓 | 分支 / HEAD | 窗口提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `05f6add` | **5** | `963008e` pg-real 报告与 pending 理由；`0c33ddc` pg-real 回填 sha；`21145b0` release.sh 资产预检 + 0.1.15 notes（task-122）；`253f169` kore-dist 回填 sha；`05f6add` kore-dist 并发基线表述修正 |
| `kore-plugin-db-postgres` | `develop` / `0a6a525` | **1** | `0a6a525` test(fault): 补真实故障注入（SIGKILL/ENOSPC/容器停机，task-123） |
| `kore-plugins` | `main` / `2215031` | **0** | HEAD 仍为 `2215031`（07:02，窗口前） |
| `kore-plugin-redis` | `develop` / `71156f2` | **0** | `71156f2`（Round 14 窗口内） |
| `kore-plugin-db-mysql` | `develop` / `b5d7c73` | **0** | `b5d7c73`（Round 13/14 窗口内） |
| `kore-plugin-waf` | `develop` / `0032c41` | **0** | `0032c41`（Round 14 前） |
| `kore-plugin-site` | `develop` / `f324352` | **0** | `f324352`（Round 14 前） |
| `kore-plugin-logs` | `develop` / `5e47348` | **0** | `5e47348`（Round 14 前） |

> 除 kore 与 db-postgres 外，其余 6 仓在本窗口无新提交；工作树全部 **0 tracked**。

### 5.2 工作树与未推送

| 仓 | HEAD | 未推送（`origin/<branch>..HEAD`） | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `05f6add`（main） | **213**（另 develop **3**） | 0 tracked / **51 untracked**（26 `dist/`、23 `.agents/verify/`、1 `.agents/.agents/`、1 `data/`） |
| `kore-plugins` | `2215031`（main） | **10** | 0 tracked / 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-db-postgres` | `0a6a525`（develop） | **5** | 干净（0/0） |
| `kore-plugin-redis` | `71156f2`（develop） | **3** | 干净（0/0） |
| `kore-plugin-db-mysql` | `b5d7c73`（develop） | **5** | 干净（0/0） |
| `kore-plugin-waf` | `0032c41`（develop） | **20** | 干净（0/0） |
| `kore-plugin-site` | `f324352`（develop） | **7** | 干净（0/0） |
| `kore-plugin-logs` | `5e47348`（develop） | **8** | 干净（0/0） |
| 其余 16 个插件仓 | 各自分支 | **51**（逐仓 1–8） | 干净（0/0） |

> checked-out 分支合计 **322** 条未推（kore main 213 + kore-plugins 10 + 24 个插件仓 99），另 kore develop **3** 条 → **325**。Round 14 为 314+3；本轮增量 **+8**（kore main +7 即本窗口 7 个提交、db-postgres +1），其余仓未变。**本轮未做任何 push / tag / release**。

### 5.3 tag / release / `download_url` 现状（独立探测）

索引 24 个 `download_url` 全量实测：**15×200 / 9×404**，与 9 条本地缺 tag 精确对应：

| 包 | 索引版本 | 本地 tag | origin tag | `download_url` |
| --- | --- | --- | --- | --- |
| site | 0.10.2 | **缺失** | **缺失** | **404** |
| waf | 0.9.0 | **缺失** | **缺失** | **404** |
| dns | 0.5.4 | **缺失** | **缺失** | **404** |
| ssh-guard | 0.6.0 | **缺失** | **缺失** | **404** |
| container | 0.6.2 | **缺失** | **缺失** | **404** |
| db-postgres | 0.6.1 | **缺失** | **缺失** | **404** |
| runtime-node | 0.4.2 | **缺失** | **缺失** | **404** |
| runtime-python | 0.5.1 | **缺失** | **缺失** | **404** |
| db-mysql | 0.6.2 | **缺失** | **缺失** | **404** |
| kore | `VERSION=0.1.15`（最高 tag `v0.1.13`） | `v0.1.15`/`v0.1.14` **缺失** | **缺失** | Gitea + GitHub release **404** |

- 索引 ↔ 资产错位口径不变：索引已收录 9 个包的 sha256 / `download_url`，但对应 tag / release / 资产不存在；`store-check` / `presets-check` / `validate-index.sh` 只校验索引内部一致与签名，**不校验资产存在性**，因此门禁全绿仍可能 404。
- **kore 自身资产已就绪**（本轮 task-122 成果）：`dist/kore-0.1.15.tar.gz` 5,194,805 B / `b525448f…`，sidecar `sha256sum -c` OK，release notes 资产表与 sidecar 双向一致；缺的是 tag / push / release 动作，不是资产。
- SDK：`pkg/pluginapi` 本地 9 个 tag、最高 **`v0.4.0`**；origin 最高同为 `v0.4.0`；`v0.5.0` 本地/远端均未打 tag。

---

## 6. 未闭环项

### 6.1 P1 · 发布链未闭环（与 Round 14 同项，未扩大）

- 9 个索引包 tag 本地/远端均缺失，9 个 `download_url` 404（§5.3）；kore `v0.1.15`/`v0.1.14` 的 Gitea + GitHub release 均 404；kore 本地 tag 最高仍为 `v0.1.13`。
- checked-out 分支 **322** 条未推 + kore develop **3** 条（合计 **325**）。
- `--yes` 真实执行链路（`git tag -a` / 三端 push / `gh release create` / 资产回读 / 推索引）**本轮仍未实跑**，只有 dry-run 与失败路径证据；kore 包构建分支已在等价环境独立复现（§4.2），但未通过 `release.sh --yes` 触发。
- 建议：发布窗口冻结后按 `docs/RELEASE-NOTES-0.1.15.md` 顺序执行内核 tag → 各包 tag/dist/release → 索引收口；verifier 不代打 tag、不 push。

### 6.2 P2 · 20 条合成故障债（v1.1 期限）

- `scripts/fault-synthetic-pending.txt` **20 条**、格式合法、无未登记 / 无陈旧；门禁如实记 WARN（§4.4）。
- 本轮 db-postgres 把 kill / ENOSPC / 容器停机转为真实（`KORE_REAL_FAULT=1`，§4.3），redis / db-mysql / waf / ssh-guard 等为部分真实；cgroup 与四方法级 `NewFaultError` 矩阵仍为合成。对外文案必须保持「按仓部分真实 + 方法级合成」。

### 6.3 P2 · G14 真写宿主未执行

- `docs/PARITY-GAP.md:88` G14：ssh-guard `apply-hardening` / `rollback-hardening` 已有隔离验收（C12），真写宿主 `/etc/ssh` + reload **未执行**，状态「受阻：等用户授权后跑一次，不自动执行」。本轮未改。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未裁决

- tag 最高 `v0.4.0`；`docs/RELEASE-NOTES-0.1.15.md` 明写由发版人裁决是否补 `v0.5.0` 并做干净目录消费验证；仍未裁决。

### 6.5 P2 · logs `v0.5.5` 落后 HEAD 11 提交

- `v0.5.5` tag / release 存在且下载 200，但 `since` 入参与默认 168h 窗口等 11 个提交（`v0.5.5..HEAD` = 11）不在该 release 资产内；索引 `logs@0.5.5` 安装到的是旧行为包。需下一版 bump / tag / release。

### 6.6 P3 · 取证与卫生

- kore 51 / 索引仓 2 个 untracked（非本卡写域）；既有 WARN：docs 行数 11、case URL owner 2、secret 5（正则模式）、usability 502 warn + 195 unverified。
- 404 探测只验 HTTP 状态（HEAD/GET 跟随重定向），不验 200 资产内容与 sha。
- `make check` 段级退出码不单列（§1 口径）；本轮未重跑 `--skip-push` 分段（非本卡要求，Round 13 已验）。
- `.agents/verify/round14-final-gate.md` 中「规划 31 条 vs 字面 32」的口径差在本轮资产就绪态下已消失：`[PLAN]` 字面 **31** 条（25 git + 6 gh）= 摘要 31。

---

## 7. 诚实边界与残余风险

1. **段级退出码**：`make check` 不逐段输出独立退出码，本报告的「21/21 通过」由「全日志 0 行 `[FAIL]` + 聚合 exit 0 + 每段 `[OK]`/汇总行」三重证据判定；未把段内 WARN 当失败，也未把 WARN 当通过。
2. **未修改评分资产**：db-postgres `tests/fault/`、各仓 `tests/`、门禁脚本与 `scripts/` 本轮**只读/只执行**；db-postgres 仓提交 `0a6a525` 与本轮验证批次无关，验证后 `git status` 0 tracked。所有证据来自复跑，不复用 implementer 自述。
3. **零写入证据窗口**：dry-run #2 的前后快照在数秒内紧贴采集（PRE/POST 逐字一致），覆盖四仓 HEAD / tag 集哈希 / tracked / untracked / 目标 tag / dist·notes·sidecar sha；可排除「dry-run 暗中写入」。若其他 agent 在窗口外写入，不在本结论范围内。
4. **反例的可逆性**：T1/T3 临时改动 notes/sidecar、T2 临时移走 sidecar，均在同一个 shell 调用内 trap 还原，并以 sha256 逐字复核；还原后 tracked 树 0 改动。未改测试、未改门禁、未放宽断言。
5. **缓存口径**：`/tmp/gocache-r15final`、`/tmp/gotmp-r15final` 在每次工具调用内重建与使用（本机 `/tmp` 不跨调用持久），gates 与 make check 复用同一缓存目录；热缓存时间（presets 24.7/25.1s）与 make check 内（32.6/33.9s）不可直接横比。
6. **网络探测**：404 / 200 判定基于 HTTP 状态码，受镜像与限流影响；只证明「当前时刻不可下载 / 可下载」，不证明资产内容与 sha 一致。
7. **自引用**：本报告不写自身 commit sha（提交后无法在文件内自引用且不改写历史）；落库提交由 `[agent:final-gate-r15]` 在汇报中给出，未 amend / 未 push。
8. **发布面**：本轮 verifier 无 push / tag / release 授权，未执行任何发布动作；P1 的关闭需要发版人按 RELEASE-NOTES 执行并另开验收。

---

## 8. 附：全部命令与退出码

| 命令 | 退出码 |
| --- | ---: |
| `GOCACHE=/tmp/gocache-r15final GOTMPDIR=/tmp/gotmp-r15final make check` | **0**（21/21 段，329.8s） |
| `bash scripts/docs-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/secret-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/canonical-check.sh` | 0 |
| `bash scripts/copy-consistency-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/store-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/oss-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/case-check.sh` / `--self-test` | 0 / 0 |
| `bash scripts/presets-check.sh` / `--self-test` | 0 / 0 |
| `make --no-print-directory market-check` | 0 |
| `bash ../kore-plugins/scripts/validate-index.sh` | 0 |
| `bash -n scripts/release.sh` | 0 |
| `bash scripts/release.sh --dry-run`（×2） | 0 / 0 |
| `bash scripts/release.sh --dry-run`（notes sha 反例 T1） | 1（预期） |
| `bash scripts/release.sh --dry-run`（sidecar 缺失反例 T2） | 0（预期构建分支） |
| `bash scripts/release.sh --dry-run`（sidecar sha 反例 T3） | 1（预期） |
| 两次 `go build` + `cmp kored` / `cmp tar.gz` / `cmp dist` | 0 / 0 / 0 |
| `tar -tzf` / `sha256sum -c checksums.txt` / `gzip -t` / `./kored version` | 0 / 0 / 0 / 0 |
| `sha256sum -c dist/kore-0.1.15.tar.gz.sha256` | 0 |
| `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...`（db-postgres） | 0（7 PASS / 3 SKIP / 0 FAIL） |
| `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`（db-postgres） | 0（10 PASS / 0 SKIP / 0 FAIL） |
