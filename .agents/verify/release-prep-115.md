# task-58 · kore 0.1.15 发布侧预执行（版本链 / 门禁 / 本地就绪）

> owner：`release-prep-115`（执行 agent）· 时间：2026-11-30 22:59–23:20 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（branch `main`）
> 写域：`Makefile`、`cmd/kored/main.go`（仅版本常量）、`CHANGELOG.md`、`README.md`、`docs/CORE.md`、本文件
> 边界：**未打 tag、未 push、未 amend、未 `git add .`**；发布动作等用户授权。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 版本链 | `Makefile` / `cmd/kored/main.go` / `README.md` / `docs/CORE.md` 全部 **0.1.15**，无 0.1.14 残留（写域内） |
| CHANGELOG | 顶部新增 `## [0.1.15] - 2026-11-30`（ADR-0068 K1/K2 三类目三策略 + WAF P1 内核侧 + 门禁/机制改进） |
| `make version-check` | **exit 0**：内核 VERSION=0.1.15 覆盖 **24 个插件**，全部落在 `requires_kore` 区间内 |
| `go build ./...` | **exit 0**（无输出） |
| `make docs-check` | **exit 0**：5 pass / 1 warn / 0 fail（WARN 为既有文档行数越界，不阻断） |
| 运行时版本 | `go run ./cmd/kored version` → `kored 0.1.15` / `协议 kore.plugin.v1`（exit 0） |
| 版本提交 | `0aea424c0c603a25a4011e953fd667bb1c4ab7bc`（5 文件，+51/−4） |
| tag / push | **无**：`git tag --list 'v0.1.15*'` 为空；`main` 领先 `origin/main` 87 个提交，未 push |

一句话：**本地 0.1.15 版本链就绪、三条验收门禁全绿，待用户授权 tag/release。**

## 1. 版本链（改动明细）

| 文件 | 改前 | 改后 | 判据 |
| --- | --- | --- | --- |
| `Makefile:29` | `VERSION   ?= 0.1.14` | `VERSION   ?= 0.1.15` | 内核唯一版本真源（`make build` 经 `-X main.version` 注入） |
| `cmd/kored/main.go:17` | `var version = "0.1.14"` | `var version = "0.1.15"` | G-14 断言①：`go run` 与 `make build` 必须同版本 |
| `README.md:146` | `**当前版本（v0.1.14）...**` | `**当前版本（v0.1.15）...**` | 只改版本串 |
| `docs/CORE.md:13` | `当前 MVP 版本 0.1.14（...` | `当前 MVP 版本 0.1.15（...` | 只改版本串 |
| `CHANGELOG.md` 顶部 | 首条 `## [0.1.14]` | 新增 `## [0.1.15] - 2026-11-30` | Keep a Changelog 格式 |

写域外零改动：`git diff 0aea424^ 0aea424 --stat` 仅上述 5 文件（+51/−4）。
全仓 `0.1.14` 残留检查（排除 `.agents/verify/` 冻结证据）：仅历史 CHANGELOG 条目与 ADR 引用，
当前版本声明位无残留。

### 1.1 24 仓 `requires_kore` 覆盖判读

`make version-check` 从 `../kore-plugin-*/info.json` 读取 24 个插件区间，0.1.15 全部落在区间内：

- 22 仓 `>=0.1.0 <0.2.0`（含 `site` 的 `>=0.1.1 <0.2.0`、`ssh-guard` 的 `>=0.1.12 <0.2.0`）；
- `waf`：`>=0.1.14 <0.2.0`——0.1.15 在区间内，且满足 ADR-0068 对 site 0.10.0
  `requires_kore >=0.1.15` 的内核前置（内核先发类目/策略，site → waf 按序发）。

## 2. 门禁输出（原文）

### 2.1 `make version-check` — exit 0

```text
[RUN ] version-check（G-14：内核 VERSION=0.1.15 ↔ 插件 requires_kore）
[ OK ] app-deploy               >=0.1.0 <0.2.0
[ OK ] backup                   >=0.1.0 <0.2.0
[ OK ] container                >=0.1.0 <0.2.0
[ OK ] cron                     >=0.1.0 <0.2.0
[ OK ] db-mysql                 >=0.1.0 <0.2.0
[ OK ] db-postgres              >=0.1.0 <0.2.0
[ OK ] discover                 >=0.1.0 <0.2.0
[ OK ] dns                      >=0.1.0 <0.2.0
[ OK ] echo                     >=0.1.0 <0.2.0
[ OK ] file                     >=0.1.0 <0.2.0
[ OK ] firewall                 >=0.1.0 <0.2.0
[ OK ] integrity                >=0.1.0 <0.2.0
[ OK ] logs                     >=0.1.0 <0.2.0
[ OK ] monitor                  >=0.1.0 <0.2.0
[ OK ] process                  >=0.1.0 <0.2.0
[ OK ] redis                    >=0.1.0 <0.2.0
[ OK ] runtime-node             >=0.1.0 <0.2.0
[ OK ] runtime-php              >=0.1.0 <0.2.0
[ OK ] runtime-python           >=0.1.0 <0.2.0
[ OK ] site                     >=0.1.1 <0.2.0        ← file_write  ← file_delete
[ OK ] ssh-guard                >=0.1.12 <0.2.0       ← file_write  ← file_delete
[ OK ] ssl                      >=0.1.0 <0.2.0
[ OK ] terminal                 >=0.1.0 <0.2.0
[ OK ] waf                      >=0.1.14 <0.2.0       ← file_write  ← file_delete
[ OK ] version-check: 内核 VERSION=0.1.15 覆盖 24 个插件，全部落在 requires_kore 区间内
```

### 2.2 `go build ./...` — exit 0

```text
$ go build ./...
（无输出，exit 0）
```

### 2.3 `make docs-check` — exit 0

```text
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
```

WARN 为既有文档行数越界（`docs/DESIGN-REDUCTION.md:461`、`docs/DETAIL*.md:58`、
`docs/SECURITY.md:550` 等），非本次改动引入、不阻断。

### 2.4 运行时版本自证

```text
$ go run ./cmd/kored version
kored 0.1.15
协议 kore.plugin.v1
EXIT=0
```

## 3. 退出码汇总

| 命令 | 退出码 | 备注 |
| --- | --- | --- |
| `make version-check` | **0** | 24/24 插件区间覆盖 |
| `go build ./...` | **0** | 全仓编译通过 |
| `make docs-check` | **0** | 5 pass / 1 warn / 0 fail |
| `go run ./cmd/kored version` | **0** | 输出 `kored 0.1.15` |

## 4. 提交与边界

| 项 | 值 |
| --- | --- |
| 版本提交 | `0aea424c0c603a25a4011e953fd667bb1c4ab7bc` |
| 提交信息 | `[agent:release-prep-115] chore(release): 内核 0.1.15 版本元数据与变更记录` |
| 提交范围 | `Makefile` / `cmd/kored/main.go` / `CHANGELOG.md` / `README.md` / `docs/CORE.md`（精确路径，未 `git add .`） |
| 本报告提交 | 独立 docs 提交（`[agent:release-prep-115] docs(verify): task-58 0.1.15 版本链预执行报告`） |
| tag | 未创建；`git tag --list 'v0.1.15*'` 输出为空 |
| push | 未推送；`main` 领先 `origin/main` 87 个提交（含本提交） |
| amend | 未使用；未改写任何历史 |

## 5. 待办（需用户授权，本卡不执行）

1. **打 annotated tag**：`git tag -a v0.1.15 <0.1.15 发布提交 sha>`（显式钉住提交，不钉 HEAD）→
   `git push origin v0.1.15`。
2. **三端推送**：`origin`（Gitea，权威源）先推，再推 `github` / `gitee`（镜像失败只 WARN）。
3. **Release**：GitHub `gh release create v0.1.15 ...`；Gitee release 按镜像流程补建。
4. **跨仓发布顺序（ADR-0068 硬约束）**：内核 0.1.15 → site 0.10.0（`requires_kore >=0.1.15`，
   vhost 切 `nginx.site.v2.conf.d` / `nginx.vhost.v2`）→ waf P1（两文件事务 + 四道门）→
   独立 verifier E2E；顺序颠倒会得到 `E_INVALID` / fail-closed。
5. **本卡未跑**：`make check` 全量 21 段（本卡验收只要求三条命令）；`make build` 未产出
   `bin/kored`（`go build ./...` 已证明编译通过）；`make dist` / 六发行版矩阵不在本卡写域，
   若发布口径要求制品矩阵与 0.1.15 对齐，需另卡执行。

## 6. 一句话结论

**kore 0.1.15 本地版本链已就绪（Makefile/main.go/README/CORE 同步 + CHANGELOG 条目），
`make version-check` / `go build ./...` / `make docs-check` 全部 exit 0，24 仓 `requires_kore`
全覆盖；未打 tag、未 push——待用户授权后进入 tag/release 流程。**
