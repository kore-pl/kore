# release-prep-r2 · kore 0.1.14 + kore-plugin-waf 0.7.1 发布侧预执行

> 执行者：`release-prep`（task-32，发版执行 worker）· 时间 2026-11-30 19:16–19:45 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`（多仓）；改动仓：`kore`（branch `main`）、`kore-plugin-waf`（branch `develop`）
> 边界：只做本地版本链 / 打包 / 精确提交；未 push、未打 tag、未建 release、未 amend、未 `git add .`；
> 未碰索引仓 `kore-plugins`、未碰运行态（G-29：未改 `.kore-local-*` / `bin/kored` / 宿主）；dist 产物不提交。
> 口径：命令 + 退出码 + 实测 sha/size + 包内回读，全部实跑，不伪造。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| kore 版本 | **0.1.14**（`Makefile` 与 `cmd/kored/main.go` 同步） |
| waf 版本 | **0.7.1**，`requires_kore` = `>=0.1.14 <0.5.0`（`info.json` / `manifest.json` 一致） |
| waf dist | `dist/waf-0.7.1.tar.gz` · sha256 `3e39f5a39b4880b763c49a544770e5b3546c2e8934de29b83970dd5ba4c2c88a` · **2,965,523 B** |
| 门禁 | `go build ./...` 0 · `make docs-check` 0 · `make version-check` 0 · waf `go test ./...` 0 · `make dist` 0（两次同 sha） |
| 提交 | kore `cdf41b4a75e6c859a8561e430b34778ec725273c`（3 files, +45/−2）· waf `e5623cce544f0a49496270afc746a1d92269b1ec`（3 files, +18/−5） |
| 一句话 | 版本链自洽、包内声明正确、两仓各一条精确提交；索引收录 / 重签 / 发布资产 / 真机 E2E 未做（另卡）。 |

## 1. 版本链自洽（G-14）

| 位置 | 改前 | 改后 |
| --- | --- | --- |
| `kore/Makefile:29` | `VERSION   ?= 0.1.13` | `VERSION   ?= 0.1.14` |
| `kore/cmd/kored/main.go:17` | `var version = "0.1.13"` | `var version = "0.1.14"` |
| `kore-plugin-waf/info.json` | `version 0.7.0` · `requires_kore >=0.1.1 <0.2.0` | `version 0.7.1` · `requires_kore >=0.1.14 <0.5.0` |
| `kore-plugin-waf/manifest.json` | `version 0.7.0` · `requires_kore >=0.1.1 <0.2.0` | `version 0.7.1` · `requires_kore >=0.1.14 <0.5.0` |

**`cmd/kored` 版本常量确需同步**（读码，不臆造）：`Makefile` 的 `version-check` 断言① 用
`sed -n 's/^var version = "\(.*\)"/\1/p' cmd/kored/main.go` 读内置默认值，与 `Makefile` 的
`VERSION ?=` 逐字比较；不一致直接 `[FAIL]` exit 1（理由：`go run` 与 `make build` 会报不同版本）。
故本次两处同步 bump。

`make version-check`（EXIT 0）关键输出：

```text
[ OK ] site                     >=0.1.1 <0.2.0        ← file_write  ← file_delete
[ OK ] waf                      >=0.1.14 <0.5.0       ← file_write  ← file_delete
[ OK ] version-check: 内核 VERSION=0.1.14 覆盖 24 个插件，全部落在 requires_kore 区间内
```

判读：0.1.14 落在其余 23 仓既有上界 `<0.2.0` 内；waf 新下界 = 0.1.14（ADR-0062 的
`nginx.waf.conf.d` / `nginx.waf.v1` 自 0.1.14 起提供），上界 `<0.5.0` 覆盖本轮发布窗口。

## 2. kore 改动与验证

`git show --stat cdf41b4`：

```text
 CHANGELOG.md      | 43 +++++++++++++++++++++++++++++++++++++++++++
 Makefile          |  2 +-
 cmd/kored/main.go |  2 +-
 3 files changed, 45 insertions(+), 2 deletions(-)
```

CHANGELOG 顶部新增 `## [0.1.14] - 2026-11-30`，覆盖卡面四项 + 同窗口实际合入项：

- ADR-0062 WAF L7 协议层（实现 `c8d6df2`，独立复验 `f0f278e` PASS）；
- ADR-0067 `--scenario` 包摘要 fail-closed（实现 `09f8f2c`，独立复验 `f0f278e` PASS）；
- G08 文案口径一致性门禁（实现 `ec1dbac`，独立反证 `a4bd8c2` PASS）；
- G06 Linux 兼容矩阵 R2 取证（证据 `aa4722f` / `ec5f57e`）；
- ADR-0063 B1/B3（同窗口合入，实现 `8684af9`，独立验收 `e0bbca1` PASS）——按
  `v0.1.13..HEAD` 实际提交补记，避免低估本版行为面。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go build ./...` | **0** | 无输出（全仓编译通过） |
| `make docs-check` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；唯一 WARN = `行数越界 11 份（WARN，不阻断）`，存量、非本卡引入 |
| `make version-check` | **0** | 见 §1；内核 0.1.14 覆盖 24 仓 |

## 3. waf 改动、dist 与验证

`git show --stat e5623cc`：

```text
 CHANGELOG.md  | 13 +++++++++++++
 info.json     |  6 +++---
 manifest.json |  4 ++--
 3 files changed, 18 insertions(+), 5 deletions(-)
```

`info.json` 的 `size_bytes` 由 `make dist` 按包体回填为 `2965524`（与 `version` / `requires_kore`
同一提交，符合 RELEASE §1.2）。dist 未提交（`.gitignore` 已忽略 `/dist/`）。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `GOWORK=off GOCACHE=/tmp/gocache-relprep GOTMPDIR=/tmp/gotmp-relprep go test ./...` | **0** | 6 包全 `ok`：根包 / `internal/plugincfg` / `internal/wafop` / `tests/boundary` / `tests/e2e` / `tests/fault`（dist 后复跑同为 0） |
| `make dist`（第 1 次，环境同上） | **0** | `打包完成: dist/waf-0.7.1.tar.gz sha256=3e39f5a3…c88a size_bytes=2965524 实际=2965523` |
| `make dist`（第 2 次，同树幂等） | **0** | sha 相同 `3e39f5a3…c88a`，size 相同 `2965523` |
| `cd dist && sha256sum -c waf-0.7.1.tar.gz.sha256` | **0** | `waf-0.7.1.tar.gz: OK` |

dist 实测：

| 项 | 值 |
| --- | --- |
| 路径 | `kore-plugin-waf/dist/waf-0.7.1.tar.gz` |
| sha256 | `3e39f5a39b4880b763c49a544770e5b3546c2e8934de29b83970dd5ba4c2c88a` |
| 字节数（实测） | `2965523` |
| `info.json` 声明 `size_bytes` | `2965524`（Δ = −1，属 RELEASE §1.3 自指偏差，非缺陷） |
| `.sha256` 文件 | 内容 `3e39f5a3…c88a  waf-0.7.1.tar.gz`，校验 OK |

`tar -tzf dist/waf-0.7.1.tar.gz` 条目：`info.json` / `bin/` / `bin/waf` / `SHA256SUMS`。
`tar -xOzf dist/waf-0.7.1.tar.gz info.json` 回读（EXIT 0）：

```text
{'id': 'waf', 'version': '0.7.1', 'requires_kore': '>=0.1.14 <0.5.0', 'size_bytes': 2965524}
```

工作区 `info.json` 同值，包 ↔ 树一致。

## 4. 提交（两仓各一条，精确路径）

| 仓 | branch | commit | 提交信息 | 文件 | 统计 |
| --- | --- | --- | --- | --- | --- |
| `kore` | main | `cdf41b4a75e6c859a8561e430b34778ec725273c` | `[agent:release-prep] chore(release): 内核 0.1.14 版本元数据与变更记录` | `Makefile` / `CHANGELOG.md` / `cmd/kored/main.go` | +45 / −2 |
| `kore-plugin-waf` | develop | `e5623cce544f0a49496270afc746a1d92269b1ec` | `[agent:release-prep] chore(release): waf 0.7.1 订正 requires_kore 下界为 0.1.14` | `info.json` / `manifest.json` / `CHANGELOG.md` | +18 / −5 |

两条均带 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（`git commit -s`，两仓 AGENTS 约定）。
未 `git add .`、未 amend / reset / rebase、未 push；提交后 `git show --stat` 核对只含上表文件。
提交后 tracked 工作树干净：waf `git status --short` 为空；kore 仅保留开工前既有的 untracked
（`dist/kore-*`、`data/`、`.agents/verify/*.md` 等），未被本卡改动或提交。

报告落盘后另有并发 agent 的 docs-only 提交推进 kore HEAD（`be2416c` repo-audit、`4bb170a`
waf L7 独立验收）；`git diff --stat cdf41b4..HEAD` 仅新增
`.agents/verify/repo-audit-r2.md` 与 `.agents/verify/waf-l7-plugin-verification.md`，
本卡三文件与 dist 均未被改动，`Makefile` / `cmd/kored/main.go` 回读仍为 0.1.14。

## 5. 未做项 / 残余（另卡，不在本卡写域）

1. **索引收录**：`kore-plugins` 的 `index/plugins.json` / `index/versions.lock.json` / `presets/*.json`
   与 `market/plugins.js` 未改（本卡明确不碰索引仓）。
2. **重签**：索引签名（长期密钥）未执行。
3. **发布资产**：annotated tag / 三端 push / GitHub-Gitee release / 下载回读未做。
4. **真机 E2E**：真实 nft / nginx / 宿主权限链路未跑（本卡只做本地构建与包校验）。
5. **文档现值口径漂移（不在本卡写域，建议发布前补文档同步卡）**：
   - `kore/README.md:146` 仍写「当前版本（v0.1.13）」；`kore/docs/CORE.md:13` 版本基线仍写 0.1.13。
   - `kore-plugin-waf/README.md:235` 与 `kore-plugin-waf/CONTRIBUTING.md:3` 仍写
     `requires_kore: >=0.1.0 <0.2.0`（与本次 `>=0.1.14 <0.5.0` 不一致，G-06 漂移）。
   - `kore-plugin-waf/README.md:237` 的发布产物示例仍引用 `dist/waf-0.5.1.tar.gz`
     （G-17 `README_VERSION_DRIFT` WARN，存量）。
6. **G06 矩阵证据的版本边界**：R2 矩阵证据绑定的是 bump 前二进制
   （`kored 0.1.13`，amd64 sha `7c63b70a…` / arm64 sha `ebdc8f4c…`）；0.1.14 新增代码
   已过 `go build ./...`，但未重跑六发行版矩阵。若发布口径要求矩阵版本与 0.1.14 制品对齐，
   需另卡复跑。
7. **kore 发布 tar.gz**：本卡只要求 `go build ./...` + `docs-check`，未打 kore dist 资产；
   最小化运行时覆盖检查见 `.agents/verify/kore-012-prep-verification.md` 先例，属发布卡。
