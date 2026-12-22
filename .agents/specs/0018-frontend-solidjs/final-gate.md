# ADR-0080 阶段1 · 全量门禁最终验证（独立 verifier）

> 状态: 已执行（2026-12-23）· 结论：**全量 `make check` 未全绿；3 段 FAIL（1 docs-check / 15 presets-check / 18 race 门禁）+ 2 段 WARN（14 store-check / 20 usability），逐项已归因，无一项归因于本轮 SolidJS 前端代码（第 10 段 PASS、第 19 段 kore 全仓 -race PASS、第 21 段 pluginapi -race PASS、隔离实例冒烟 PASS）**。
> 里程碑: M0–M5 / R23 · 角色：final-gate（独立 verifier，G-09，未参与实现）
> 写域：`kore/.agents/specs/0018-frontend-solidjs/evidence/ubuntu-noble/final-gate/**` 与本报告；未改源码、未 commit / push、未装宿主系统包。
> Timeline：tree-55511702ab6ffe3f。宿主只做只读与快照，全部执行在临时 Ubuntu Noble VM `kore-final1` 内。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照时间 | 2026-12-23T03:07:55+08:00（宿主本地时间） |
| 来源 | `/home/pt/Work/GolandProjects/kore-pl` 工作树（非 `git archive`），布局保持 `kore/` 与 27 个 `kore-plugin-*` + `kore-plugins/` 同级 |
| 文件 | `kore-pl-snapshot-20261223T030755.tar`（1 438 566 400 B ≈ 1.44 GB） |
| sha256 | `6540dca442e2b3c5226c0be32a7ad5cd772ce9f7171ff1fd91ac6bad44149b68`（宿主与 VM 内 `sha256sum` 一致） |
| 排除项 | `.verify-gocache*` `.verify-gomodcache` `.gomodcache-pyext` `.tmp` `.tmp-build-check` `.screenshots` `.tmp-final-gate` `cookies.txt` `node_modules` `.pnpm-store` `web/dist` `dist-legacy` `kore/{data,logs,run,bin}` `.kore-local*` |
| 保留项 | 各仓 `.git`、源码、`kore-plugins/index` 与 `presets`、各插件 `info.json` 与 `dist/` |
| kore HEAD（快照内） | `d7c529a982261ca521b9ee73a8f0f8cdb8a0ad2d`（main，含工作树 107 项脏改动：`web/app.js` +1026 行、`web/shell.js`、`scripts/docs-check.sh`、`.agents/**` 等） |

## 2. 环境

| 项 | 值 |
| --- | --- |
| VM | `kore-final1`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29 G 根分区，`192.168.122.6` |
| 基础 | `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay，cloud-init NoCloud seed（用户 `kore` + sudo NOPASSWD + 一次性 ed25519 key），`virt-install --import`（`VIRT_INSTALL_EXIT=0`） |
| 工具链 | Node `v24.24.0`（官方 tarball + SHASUMS256 校验）、pnpm `12.30.1`、Go `1.26.12`（官方 tarball + 官方 sha256 校验）、gcc `13.3.0`、GNU Make `4.3`、git `2.43.0`、python3 `3.12.3`、xz/jq/curl 齐备 |
| 预置 | 先 `make web-build && make build`（exit 0，产出 `web/dist` 与 `bin/kored`），使第 14 段安装期校验可覆盖；随后 `make check` 原样执行 |
| `make check` | 2026-12-22T19:10:37Z → 19:16:26Z（UTC），耗时 5m49s，`MAKE_CHECK_EXIT=2`（Makefile 内 fail=1 后 `exit 1`，GNU make 报 Error 1） |

## 3. 逐段结果（21 段）

| 段 | 名称 | 判定 | 关键输出 |
| --- | --- | --- | --- |
| 1 | docs-check | **FAIL** | 元信息不合规 18 处 + 相对链接断链 5 条（全部在 0018 文档，见 §4.1） |
| 2 | 依赖白名单 + 兼容基线 | PASS | 第三方 2/3（yaml.v3、bbolt）；同仓 pluginapi `replace => ./`；基线参数已钉死 |
| 3 | 薄壳边界 | PASS | thin-shell-check 4 pass / 0 fail（220 个 .go） |
| 4 | repo-check | PASS | 5 pass / 0 fail；`kore-plugin-` 引用均在允许清单内（`0ef3419` 的清单机制生效） |
| 5 | canonical-check | PASS | 15 pass / 0 warn / 0 fail；copy-consistency 23 pass（27 仓真源全部解析成功） |
| 6 | log-check | PASS | 8 pass；DECISIONS 146 / DISPATCH 108 条 |
| 7 | wt-check | PASS | 4 pass；工作树 1、无 wt-*/tmp-* 分支 |
| 8 | oss-check | PASS | 8 pass / 0 fail |
| 9 | case-check | PASS | 27 个插件 id 合法；3 个 URL owner 大写 WARN |
| 10 | frontend 首屏体积 | **PASS** | 首屏 gzip 合计 **94 646 B** ≤ 307 200 B；无漂移（基线+5% = 99 378）；dist 无 map/.vite/字体 |
| 11 | 零侵入 | PASS | 17 pass / 1 info / 0 fail |
| 12 | secret-check | PASS | 5 条 WARN 均为 grep 正则片段（非凭据） |
| 13 | 插件仓开源资产 | PASS | 28 pass / 0 warn / 0 fail |
| 14 | store-check（WARN 级） | **WARN** | 27 pass / 0 fail / **32 warn**（均为 DOC_VERSION_DRIFT 等既有项）；`DIST 检查: 275 一致 / 0 缺件 / 29 索引未收录`；安装期校验 27 个 dist 包全 OK |
| 15 | presets-check | **FAIL** | 3 pass / 21 warn / **8 fail**（见 §4.2） |
| 16 | 公钥单一真源 + market | PASS | 两端公钥一致；`market/plugins.js` 与索引逐字节一致（27 插件） |
| 17 | 交叉编译（G-16） | PASS | 五目标全仓 `go build ./...` + kored 五产物，exit 0，26 480 ms |
| 18 | race 门禁 | **FAIL** | 有边界用例 27 仓 · -race 真跑通过 24 仓；firewall / site / ssh-guard 红（见 §4.3） |
| 19 | 全仓 -race（kore） | **PASS** | 17 个包，86s，零 DATA RACE |
| 20 | usability-check（WARN 级） | **WARN** | A1 site / A1 waf 两条 FAIL（见 §4.4）；A2/A3 均为存量豁免 WARN |
| 21 | 嵌套 module pluginapi -race | **PASS** | 2 个包，2s，零 DATA RACE |

总计：**16 段 PASS / 2 段 WARN / 3 段 FAIL**。整体门禁未通过。

## 4. 失败归因

判定口径：**本轮 SolidJS 改动引入** / **既有问题** / **环境（网络、缺工具、VM 限制）**。以下无一项属于第一类。

### 4.1 第 1 段 docs-check（FAIL，阻断）

原文：`[FAIL] 元信息不合规 18 处`、`[FAIL] 相对链接断链 5 条（共检查 2079 条；兄弟仓缺失豁免 0 条）`。

- 元信息缺失（状态/里程碑）9 份文件，全部在 `kore/.agents/specs/0018-frontend-solidjs/`：`build-check.md`、`e2e-browser.md`、`integration-build.md`、`integration-build2.md`、`evidence/ubuntu-noble/auth-slice/00-summary.md`、`evidence/ubuntu-noble/e2e-browser/10-console-network-errors.md`、`evidence/ubuntu-noble/integration-build/10-tsc-errors-by-file.md`、`evidence/ubuntu-noble/integration-build/11-error-stats.md`、`evidence/ubuntu-noble/integration-build2/10-remaining-errors.md`。
  证据：`build-check.md` 用的是 YAML frontmatter（title/date/owner/gate/status），首 5 行没有判据要求的 `> 状态:` 与 `> 里程碑: M0–M5 / R<序号>`。
- 断链 5 条：`build-check.md → ../conventions.md`、`e2e-browser.md → ../conventions.md`（`conventions.md` 与它们在**同一目录**，应为 `conventions.md`）；`views-runtimes.md → ../../../../internal/core/httpapi/{handlers_invoke.go,handlers_plugins.go,types.go}`（从 `.agents/specs/0018-frontend-solidjs/` 出发 `../../../` 才到 kore 根，多写了一级）。
- **归因：本轮改动引入（文档层，非代码）**。涉及文件全部是本批 0018 的 spec/evidence 文档；与 SolidJS 运行时无关，但确实由本批产出。

### 4.2 第 15 段 presets-check（FAIL，阻断，8 条）

| # | 失败原文（节选） | 归因 | 证据 |
| --- | --- | --- | --- |
| 1 | `firewall: 判据①不满足：go test ./tests/boundary/ 未通过：--- FAIL: TestResourceExhaustion` → `resource_test.go:61: ... "signal: segmentation fault"` | **环境（VM）** | `05-firewall-boundary.log`；VM 内纯 shell 复现：`bash -c 'ulimit -v 8192; exec python3 -c "x=bytearray(64*1024*1024)"'` → `Segmentation fault`，RC=139（`07-diag.log`）。RLIMIT_AS=8 MiB 下 python3 直接段错误而非 MemoryError，与 kore / SolidJS 无关 |
| 2 | `site: 判据②/①不满足：reading github.com/pengtang1024/kore/pkg/pluginapi/go.mod at revision pkg/pluginapi/v0.6.3: unknown revision` | **既有问题（仓库/发布状态）** | `07-diag.log`：`GOPROXY=https://goproxy.cn,direct go mod download ...@v0.6.3` → `invalid version: unknown revision pkg/pluginapi/v0.6.3`；kore 仓本地有 tag `pkg/pluginapi/v0.6.3`，远端无该 tag（网络本身正常，git ls-remote 成功）。非本批引入 |
| 3 | `ssh-guard: 判据①不满足：--- FAIL: TestEnvironmentRealHostProcess` → `sshd -T 失败：/etc/ssh/sshd_config.d/50-cloud-init.conf: Permission denied` | **环境（VM 镜像）** | `06-sshguard-env.log`：该文件 `-rw------- root root`；`sudo sshd -T` 正常、非 root 失败。`08-sshguard-recheck.log`：`chmod 644` 后同用例 **PASS**（`sshd=OpenSSH_9.6p1 ... effective=map[...]`） |
| 4–8 | `db-only/full/gateway/web-lite/web-pro.json`：`site 区间 '0.11.1' 不被索引实际版本 0.12.1 满足`、`backup 区间 '0.7.0' 不被索引实际版本 0.7.1 满足` | **既有问题（数据不一致）** | `kore-plugins/presets/*.json` 仍钉旧版本，而 `index/plugins.json` 已是 site 0.12.1 / backup 0.7.1；与 kore 源码无关 |

### 4.3 第 18 段 race 门禁（FAIL，阻断）

`[INFO] race 门禁：有边界用例 27 仓 · -race 真跑通过 24 仓`，失败三仓与 §4.2 #1/#2/#3 同源：

- `kore-plugin-firewall`：`TestResourceExhaustion/内存耗尽-ulimit-v` → `signal: segmentation fault`（环境，VM RLIMIT_AS 行为）。
- `kore-plugin-site`：`tests/boundary/exhaust_test.go:17:2: ... unknown revision pkg/pluginapi/v0.6.3`（既有，未发布依赖）。
- `kore-plugin-ssh-guard`：`TestEnvironmentRealHostProcess` → sshd 配置权限（环境，VM 镜像）。

其余 24 仓 `-race` 全绿（含 waf / file / logs / monitor / redis / runtimes / terminal 等）。

### 4.4 第 20 段 usability-check（WARN 级，不阻断）

- `[FAIL] A1 site: ZeroParam 真跑失败: ... unknown revision pkg/pluginapi/v0.6.3` → 同 §4.2 #2（既有）。
- `[FAIL] A1 waf: ZeroParam 真跑失败: FAIL github.com/pengtang1024/kore-plugin-waf/tests/e2e` → 手跑原文 `unshare: write failed /proc/self/uid_map: Operation not permitted`（`07-diag.log`）→ **环境**：VM 内 unprivileged user namespace 受限，非产品缺陷。

### 4.5 其它 WARN（非失败）

- 第 14 段 32 条 WARN：插件仓 README/CONTRIBUTING 版本漂移等**既有**项，判据未放宽、WARN 级。
- 第 9 段 3 条 URL owner 大写 WARN、第 12 段 5 条正则片段 WARN：既有。

## 5. 隔离实例冒烟（第 6 步）

全量门禁非全绿但只剩已归因的既有/环境项，故按任务卡在同一 VM 内起隔离实例（`KORE_HOME=/tmp/kore-final1-smoke`，`127.0.0.1:18891`，非 root `kore` 用户，`bin/kored` 为本快照构建产物），结果（`09-smoke.log`）：

| 请求 | 结果 | 判据 |
| --- | --- | --- |
| `GET /` | `200`，373 B，`<!doctype html><html lang="zh-CN">` | 主壳页面可达 |
| `GET /assets/index.js` | `200`，233 207 B | 入口 JS 可达 |
| `GET /assets/index.css` | `200`，121 668 B | 入口 CSS 可达 |
| `GET /-/healthz` | `200`，`{"status":"ok",...}` | 健康检查 |
| `GET /api/v1/system/info`（未登录） | `401`，`{"code":"E_UNAUTHORIZED","message":"未授权","detail":""}` | 鉴权生效 |

实例启动日志显示 `kore ready`（version 0.1.20，socket `/tmp/kore-final1-smoke/run/kore.sock`），测试后已停止。

## 6. 总结

1. 把**整个工作区根**带入 VM 后，上一轮 4 段 SKIP 的原因消失：第 4/5/9/13/14/15/16/18/20 段都真正读到了 27 个插件仓与索引仓。canonical-check 由「无法判定」变为 **PASS**（15 pass），market 派生一致也 PASS。
2. 全量门禁**未全绿**：3 段 FAIL。按归因，**0 项来自本轮 SolidJS 前端改动**：
   - 第 1 段：本批 0018 **文档**的元信息与相对链接问题（文档层，可修）。
   - 第 15/18 段：2 类**环境**项（VM 的 `ulimit -v` 段错误、VM 镜像 sshd 配置 0600）+ 2 类**既有**项（site 依赖未发布的 `pkg/pluginapi v0.6.3`、presets 钉旧版本）。
   - 第 20 段（WARN）：同上 site 依赖 + waf 的 unshare 环境限制。
3. 直接覆盖 SolidJS 改动的门禁全部 PASS：第 10 段前端首屏 94 646 B（预算 307 200，无漂移）、第 19 段 kore 全仓 `-race`（17 包 / 零 DATA RACE）、第 21 段 pluginapi `-race`、第 17 段五目标交叉编译；冒烟矩阵（/、JS、CSS、healthz、401）全符合。
4. 建议（供 lead）：① 修 0018 文档元信息与 5 条断链；② site 仓的 `pkg/pluginapi v0.6.3` 依赖需发布 tag 或改 go.work/版本；③ 同步 `kore-plugins` presets 到索引版本；④ VM 层：sshd cloud-init 配置权限与 `ulimit -v` 行为属镜像差异，真机/宿主不复现。

## 7. 未验证项与说明

- **未在 root / systemd 服务形态验证**：冒烟实例以普通用户 `kore` 运行，插件降权与 cgroup 限额显示为「环境降级」，未覆盖 root 下 root-action / cgroup 委派路径。
- **浏览器端 E2E 不在本卡范围**：本卡只做门禁 + HTTP 冒烟；双端截图证据见本批 `e2e-browser` / `e2e-round2`。
- **宿主侧说明（如实记录）**：本轮一次 `./bin/kored` 误在宿主前台启动（本意是看 CLI 用法），已立即终止且无残留进程；它更新了 `kore/data/state.db`、`data/state.lock` 的 mtime 并生成 `run/kore-selfupdate.sock`（已删除）。未改源码 / 配置 / 索引，宿主无 kored 残留。后续所有执行均在 VM 内。
- VM 与全部 scratch 已在完成后清理（见 `10-vm-cleanup.log`）。

## 8. 证据索引（`evidence/ubuntu-noble/final-gate/`）

| 文件 | 内容 |
| --- | --- |
| `00-vm-create.log` / `00-vm-state.log` / `00a-vm-info.log` | VM 创建、域状态、guest 系统与工具链版本 |
| `00b-git-state-vm.txt` | 快照内 kore HEAD / 分支 / `git status` / diff stat |
| `01-snapshot.txt` / `01-transfer.log` | 快照大小 / sha256 / 排除项；传输与解压（sha 两端一致） |
| `02-toolchain.log` / `02b-toolchain-go-pnpm.log` | apt、Node 24、Go 1.26.12、pnpm 安装 |
| `03-web-build-build.log` | `make web-build && make build`（Vite 产物 + `bin/kored`） |
| `04-make-check.log` / `04-make-check.meta` | 21 段完整输出与起止时间 |
| `05-firewall-boundary.log` / `06-sshguard-env.log` / `07-diag.log` / `08-sshguard-recheck.log` | 失败复现与归因实验（ulimit 段错误、sshd 权限、v0.6.3 不可解析、unshare 受限、chmod 后 PASS） |
| `09-smoke.log` | 隔离实例冒烟矩阵 |
| `10-vm-cleanup.log` | VM / overlay / seed / scratch 清理与宿主复核 |
