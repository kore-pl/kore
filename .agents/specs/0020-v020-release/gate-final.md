# v0.2.0 · 全量 `make check`（21 段）最终复验报告（gate-final / G-09）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁最终复验
- 执行者：`gate-final`（独立 verifier，G-09；只读源码，未改任何代码、未 commit/push、未碰宿主运行态、未装宿主包、未打印凭据）
- 执行时间：2026-12-24 14:57–15:15 CST；正式 `make check` 15:09:43–15:14:27 CST（4m44s）
- 结论：**`MAKE_CHECK_EXIT=0`，21/21 阻断段全绿**（第 20 段 G-33 usability 为 WARN 级不阻断；其中 A1 waf 因 VM userns 不可用报 WARN，属已知环境限制）
- 依据：[kore/AGENTS.md §2 硬门禁](../../../AGENTS.md)、[gate-full.md（上轮 18 PASS / 3 FAIL）](./gate-full.md)、[fix-v020-fixtures.md](./fix-v020-fixtures.md)、[fix-panel-g20-web.md](./fix-panel-g20-web.md)、[fix-panel-g20-desktop.md](./fix-panel-g20-desktop.md)、[fix-fw-logs.md](./fix-fw-logs.md)、[vm-prep.log](../0017-r5-fix-reverify/evidence/ubuntu-noble/vm-prep.log)

## 1. 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-24T15:08+08:00`，宿主 `/home/pt/Work/GolandProjects/kore-pl` 工作树（含 `kore/.git` + 29 个 `kore-plugin-*` 兄弟仓 + `kore-plugins`） |
| 快照包 | 943 MiB；sha256 `72f38d936a21bd29977f2c34c1ee24f62712b5ac390e2a72593a1feaca5757cb`（VM 内 `sha256sum` 逐字一致） |
| 排除规则 | **未使用 `*/config` 等通配**；仅按显式相对路径排除 `./.verify-gocache*`、`./.verify-gomodcache*`、`.gomodcache-pyext`、`./.tmp`、`./.tmp-*`、`./.screenshots`、`./cookies.txt`、`./kore/.tmp`、`./kore/web/node_modules`、`./kore/web/dist`、`./kore/dist-legacy`、`./kore/dist/*.tar.gz`、`./kore/data`、`./kore/config`、`./kore/logs`、`./kore/run`、`./kore/bin`、`./kore/.kore-local*`、`./kore/.screenshots`、`./kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/*/snapshot.tar.zst`、`./kore-plugin-*/dist/*.tar.gz`、`./kore-plugins/dist/*.tar.gz`（`kore/.agents/verify/screenshots` 保留；首轮曾误排一次，见下） |
| `internal/core/config` 核对 | 宿主 24 个文件 ↔ 快照 tar 成员 24 个文件逐名 `diff` 一致；VM 内 `find .../internal/core/config -type f` = **24**（完整） |
| VM | `kore-gfinal`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.240`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay + `cloud-localds` NoCloud seed（一次性 ed25519 key） |
| 工具链 | Node v24.21.0 · pnpm 12.30.1 · Go 1.26.8 · make 4.3 · gcc 13.3.0 · git 2.43.0 · Python 3.12.3 · xz 5.4.5（均 VM 内安装） |
| 网络 | `GOPROXY=https://goproxy.cn,direct`，`GOWORK=off`；VM 内 `goproxy.cn` 200/0.0195s、`proxy.golang.org` 200/0.1798s；全程无模块下载超时，未触发离线复跑 |

> 首轮试跑（15:02:33–15:08:39）误将 `./kore/.agents/verify/screenshots`（227 MiB，文档链接目标）加入排除，导致第 1 段 `docs-check` 出现 118 条断链（**快照构造失误，非代码问题**，见 `05-make-check-final.log`）。修正排除表并重新构建/传输完整快照（含 1,635 张截图）后跑出下表正式结果；首轮日志保留作归因证据。

## 2. 21 段结果表（正式复跑 `07-make-check-final.log`，1,051 行）

| 段 | 门禁 | 结果 | 段内退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | PASS（WARN） | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；278 份文档元信息合规，2,243 条相对链接全部可达；15 份行数越界 WARN |
| 2 | 依赖白名单 + 兼容基线 | PASS | 0 | `dep-check: 2 pass, 0 fail`；第三方 2/3，同仓 module `replace => ./pkg/pluginapi` |
| 3 | 薄壳边界 | PASS | 0 | `thin-shell-check: 4 pass, 0 fail`（222 个 .go 文件） |
| 4 | repo-check | PASS | 0 | `repo-check: 5 pass, 0 fail` |
| 5 | canonical-check | PASS | 0 | `canonical-check: 15 pass, 0 warn, 0 fail`（含 `copy-consistency-check: 20 pass`） |
| 6 | log-check | PASS | 0 | 8 项 `[OK]`（DECISIONS 147 条 / DISPATCH 108 条），无 WARN |
| 7 | wt-check | PASS | 0 | 4 项 `[OK]`（仅主工作树，无 `wt-*`/`tmp-*` 分支） |
| 8 | oss-check | PASS | 0 | `oss-check: 8 pass, 0 warn, 0 fail` |
| 9 | case-check | PASS（WARN） | 0 | `case-check: 32 pass, 1 warn, 0 fail`（文档 URL owner 大写） |
| 10 | frontend 首屏体积 | PASS | 0 | 首屏 gzip 合计 70,261 B ≤ 307,200 B（index.js 52,955 / index.css 17,047 / index.html 259），无 `.map`/`.vite`/全量字体 |
| 11 | 零侵入门禁 | PASS | 0 | `zero-intrusion-check: 17 pass, 1 info, 0 fail` |
| 12 | secret-check | PASS（WARN） | 0 | `0 FAIL / 56 处匹配`，5 WARN 均为 grep 正则模式片段 |
| 13 | 插件仓开源资产（G-26） | PASS | 0 | `汇总: 30 pass / 0 warn / 0 fail` |
| 14 | store-check（G-17） | PASS（WARN） | 0 | `store-check: 29 pass, 0 fail, 100 warn`（100 条 `DOC_VERSION_DRIFT`，WARN 级） |
| 15 | presets-check（G-18/G-20） | **PASS（WARN）** | 0 | `presets-check: 8 pass, 21 warn, 0 fail`；判据② 28 仓实跑 PASS 28/0、判据① 28 仓实跑 PASS 28/0 |
| 16 | 公钥单一真源 + market | PASS | 0 | 公钥 `3e461a07…` 两端一致；`market/plugins.js` 与索引逐字节一致（29 插件） |
| 17 | 交叉编译五目标（G-16） | PASS | 0 | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 1731ms）` |
| 18 | race 门禁（跨仓） | **PASS** | 0 | `[INFO] race 门禁：有边界用例 29 仓 · -race 真跑通过 29 仓`；`[OK] race 门禁通过` |
| 19 | 全仓 `-race` | **PASS** | 0 | `[OK] 全仓 -race 通过（17 个包，79s，零 DATA RACE）` |
| 20 | usability-check（G-33） | WARN（不阻断） | 1（段内收敛为 WARN） | `0 pass, 280 warn, 1 fail, 282 unverified`；A1 waf 因 VM userns 不可用失败；`[WARN] usability-check 有 2 处新违规` |
| 21 | `pkg/pluginapi` `-race` | PASS | 0 | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` |

汇总：**20 段 PASS（含 6 段带 WARN）、0 段阻断 FAIL、1 段 WARN 非阻断（20）**。
`MAKE_CHECK_EXIT=0`（脚本末行 `[OK] 门禁全部通过`）；上轮 `MAKE_CHECK_EXIT=2` 已收敛为 0。

## 3. 上轮 3 段复核结论

### 3.1 第 15 段 · `presets-check`（上轮 3 FAIL / 5 条 → 0 FAIL）

`presets-check: 8 pass, 21 warn, 0 fail`；`depth_level 核对: 29 个已收录插件 · 不一致 0 条`；`production 声明核对: 28 条 · 判据①②硬判据通过 28 条`；判据② 实跑 `go test PASS 28 / 不通过 0`（34.9s），判据① 实跑 `go test PASS 28 / 不通过 0`（29.8s）。

- **firewall**：`kore-plugin-firewall/tests/boundary/resource_test.go:48-49` 采用 `ulimit -v 65536` + `bytearray(512 * 1024 * 1024)`，稳定触发真实 `MemoryError`（不再 SIGSEGV）；`presets-check` 与 `make race` 内 `TestResourceExhaustion` 均通过，无 `t.Skipf`、未放宽 `memorySignals` 断言。
- **panel-web / panel-desktop**：两仓补齐真实最小 `tests/fault/`（5 文件，四类取证面 kill/超时/磁盘写失败/cgroup 等价面，默认 `KORE_REAL_FAULT=1` skip 路径）与 `tests/boundary/`（7 文件，四类覆盖 + 并发），`info.json.depth_level=production` 与 dist sha 均保持不变；第 15 段两仓判据①②均通过。

### 3.2 第 18 段 · race 门禁（上轮 2 仓 FAIL → 29 仓全过）

`[INFO] race 门禁：有边界用例 29 仓 · -race 真跑通过 29 仓`；`[OK] race 门禁通过（接线完整 + -race 真跑全绿）`。
`firewall` 同 §3.1 的 64 MiB `RLIMIT_AS` 修复后 `make race` 通过；`logs` 的 `internal/logic/lock_unix.go:16` `lockWaitTimeout` 5s→15s（超时文案同步）消除 `-race` 全链负载下的文件锁等待超时，`retention_test.go` 与并发轮次一字未改；`panel-desktop`/`panel-web` 新增 `tests/boundary` 后从 SKIP 转为真跑通过。无 `WARNING: DATA RACE`。

### 3.3 第 19 段 · 全仓 `-race`（上轮 `cmd/kored` 6 个顶层用例 FAIL → 全绿）

`[OK] 全仓 -race 通过（17 个包，79s，零 DATA RACE）`。
三处 `cmd/kored` 夹具 `requires_kore` 上界抬至 `<0.3.0`（`install_test.go:198`、`serve_fixture_test.go:19`、`testdata/echoplugin/main.go:19`），`install_scenario_test.go:284-285` 的纯版本区间比较单测保留；原 7 条 `--- FAIL:` 全部消失，零 `WARNING: DATA RACE`。第 21 段 `pkg/pluginapi` 2 包 2s 亦零 DATA RACE。

### 3.4 附加校验（VM 内）

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `pnpm -C web test` | 0 | `tests 100 / suites 21 / pass 100 / fail 0 / duration_ms 200.5` |
| `bash ../kore-plugins/scripts/validate-index.sh` | 0 | `[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（29 条）`；`版本单调递增 / 同 id@version 唯一 sha`；`预设引用可解析（53 条）`；`market/plugins.js 与索引逐字节一致（29 个插件）`；`ed25519 签名验证通过（内置公钥）`；`索引校验全部通过` |

## 4. FAIL / WARN 归因

- **阻断段 FAIL：无。** 首轮 118 条 `docs-check` 断链系本 verifier 快照误排除 `kore/.agents/verify/screenshots` 所致，修正快照后复跑为 0 FAIL（`docs-check: 5 pass, 1 warn, 0 fail`），非代码真问题。
- **第 20 段 A1 waf（WARN，已知 VM 环境限制）**：`[FAIL] A1 waf: ZeroParam 真跑失败: FAIL github.com/pengtang1024/kore-plugin-waf/tests/e2e 0.190s`；VM 内独立复现 `unshare -Urm` → `unshare: write failed /proc/self/uid_map: Operation not permitted`（exit 1），`go test -run ZeroParam ./tests/e2e/...` 因同一原因 exit 1。VM 未提供可用 user namespace，与 waf 代码及 v0.2.0 发版无关；按 G-33 现行口径段内收敛为 WARN，不阻断 `make check`。
- 其余 WARN 均为存量/判据设计级：1 段 15 份行数越界、9 段 4 个 URL owner 大写、12 段 5 处正则模式片段、14 段 100 条 `DOC_VERSION_DRIFT`、15 段 20 条 `fault-synthetic-pending.txt` 合成登记（期限 v1.1）+ 1 条 `ssh-guard` 陈旧登记提示、20 段 280 条存量可用性豁免。

## 5. 未验证项

- `KORE_REAL_FAULT=1` 真故障注入未跑（按 [kore/AGENTS.md §4](../../../AGENTS.md) 串行纪律，本轮只读复验、不直跑 `scripts/fault-oom-run.sh`；20 条合成登记按 `fault-synthetic-pending.txt` 保持 WARN，期限 v1.1）；
- `make check` 之外的信息入口未跑：`make cross-vet`、`make compat-info`、`make idle`、`make budget-check`、`make mem`；
- 宿主 Gitea/GitHub/Gitee 三端 CI 未跑（仅本地 VM 21 段）；
- 离线复跑未触发（本轮 `goproxy.cn` 全程可达，无模块下载超时）；
- 宿主运行态与仓库 `git status` 未改动；未做 commit/push。

## 6. 证据索引与 VM 清理

证据目录：`kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/gate-final/`

| 文件 | 内容 |
| --- | --- |
| `00-keygen.log` / `00-seed.log` / `00-seed-copy.log` / `00-qcow.log` / `00-virt-install.log` / `01-vm-ip.log` / `01-ssh.log` | VM 创建与登录 |
| `02-vm-toolchain.log` / `02-vm-toolchain2.log` | VM 工具链安装（Node 24.21.0 / pnpm 12.30.1 / Go 1.26.8 / make 4.3 / gcc 13.3.0 / git 2.43.0 / Python 3.12.3 / xz 5.4.5） |
| `02-snapshot-sha256.txt` / `03-excludes.txt` / `03-excludes-final.txt` / `03-tar-command-final.txt` / `03-transfer.log` / `03-transfer-final.log` / `03-extract-final.log` | 精确排除规则、快照 sha256、传输与 `internal/core/config` 24 文件核对 |
| **`07-make-check-final.log`** / **`07-make-check-wrap.log`** | 正式 21 段完整输出（1,051 行）与 `MAKE_CHECK_EXIT=0` |
| `05-make-check-final.log` / `05-make-check-wrap.log` / `03-tar-stderr.log` | 首轮误排截图的作废试跑与 118 条断链归因证据 |
| `08-web-test.log` / `08-web-test-wrap.log` / `08-validate-index.log` / `08-waf-a1-repro.log` | 100 例前端单测、29 条索引 + 签名 + market 校验、waf A1 `unshare` 限制复现 |
| `11-vm-cleanup.log` | VM 清理 |

VM 清理：`virsh destroy kore-gfinal` exit 0、`virsh undefine kore-gfinal --remove-all-storage` exit 0（删除 `vda` qcow2 与 `hda` seed.iso）；`/mnt/data/vm/kore-gfinal-seed.iso`、本地一次性 key / seed / 快照 tarball 已删除；`virsh list --all` 仅余原有 `tiny10-live`、`win11-live`（均关闭），未碰在跑 VM。
