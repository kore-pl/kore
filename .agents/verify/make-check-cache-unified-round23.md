# make check 统一可写 Go 缓存回退 · 全量转绿验收（round23 · implementer）

- 执行者：check-cache-unify（implementer 子 agent；自跑全量门禁）
- 时间：2026-12-11T23:25:48 → 23:39:02 +08:00（两次全量：首次 6m32s 得结论，第二次 5m20s 落完整证据日志）
- 被测 HEAD：`c0f69f57d4837405a883bc434f3f816bee53e970`（`[agent:race-cache] fix(gates): race 门禁在只读缓存下回退可写 GOMODCACHE`）
- 写域：仅 `Makefile`（check recipe 首行）、新增 `scripts/cache-fallback.sh`、本报告；未改其它脚本 / 文档 / Go 代码 / go.sum / 配置 / 版本 / 索引 / 运行态；提交前未 commit、未 push。
- 证据日志：`kore/.tmp/cache-unify-verify/make-check.log`（828 行 / 103818 字节）、`exit.txt`（`0`）、`gosum-post.sha`；基线图 `kore/.tmp/cache-unify-gosum-pre.sha`。均在 gitignore 的 `.tmp/` 内。

## 0. 命令与退出码（原文）

```
$ cd /home/pt/Work/GolandProjects/kore-pl/kore && bash -n scripts/cache-fallback.sh
BASH_N_EXIT=0

$ cd /home/pt/Work/GolandProjects/kore-pl/kore && make -n check | head -1
fail=0; source scripts/cache-fallback.sh; \

$ cd /home/pt/Work/GolandProjects/kore-pl/kore && make check          # 未显式设置 GOCACHE / GOPATH / GOMODCACHE
EXIT_CODE=0（第 1 次，23:32:20 结束）
末两行：[OK] 门禁全部通过 / === MAKE CHECK END 2026-12-11T23:32:20+08:00 EXIT=0 ===

$ cd /home/pt/Work/GolandProjects/kore-pl/kore && make check          # 第 2 次，tee 落完整日志
EXIT_CODE=0（exit.txt = 0，23:39:02 结束）
```

跑前 `env | grep -E '^(GOCACHE|GOPATH|GOMODCACHE)='` → `ALL_UNSET`；三次 go env 默认目录 `/home/pt/.cache/go-build`、`/home/pt/go`、`/home/pt/go/pkg/mod` 均为 `READONLY`。**两次全量 make check 均退出 0，21 段无阻断 FAIL。**

## 1. 结论先行

| 问题 | 结论 |
| --- | --- |
| 默认只读缓存下全量 make check 是否转绿 | **是，退出码 0，21 段无阻断 FAIL**（`[OK] 门禁全部通过`） |
| 修前 4 个 FAIL 段（11/17/19/21） | **全部转 OK**：零侵入 17 pass/0 fail；交叉编译 exit 0/3092ms；全仓 -race 17 包/81s/零 DATA RACE；pluginapi -race 2 包/2s/零 DATA RACE |
| 只读缓存报错是否消失 | **是**：全日志 `read-only file system` 0 行、`setup failed` 0 行、`WARNING: DATA RACE` 0 行 |
| 回退是否触发 | **是**：日志第 1–2 行两条 INFO（GOCACHE / GOPATH）；GOMODCACHE 由已可写的 GOPATH 派生，无需第三条（与 race-gate-check.sh 同型） |
| 判据是否放宽 / 段是否跳过 | **否 / 否**：21 段仍按原命令逐段真跑；WARN 段判据原文未动，段数不变 |

## 2. diff（精确两文件）

```diff
--- a/Makefile
+++ b/Makefile
@@ -527,7 +527,7 @@ release-dry-run: ## 发布链预演
-	@fail=0; \
+	@fail=0; source scripts/cache-fallback.sh; \
 	echo "[RUN ] 1/21 docs-check"; \
 	if ! bash scripts/docs-check.sh; then fail=1; fi; \

new file: scripts/cache-fallback.sh
```

- `cache-fallback.sh`：把 `writable_dir()` 与三段「变量未显式指定（`[ -z "${VAR+x}" ]`）且默认目录不可写才回退」逐字同构搬过来，落到 `.tmp/gocache-check` / `.tmp/gopath-check` / `.tmp/gomodcache-check`，打印 `[INFO]`；末尾 `return 0 2>/dev/null || true` 保证被 source 时恒返回 0，不扰动 `fail` 聚合。
- `ROOT` 由 `BASH_SOURCE[0]` 推出；`export` 发生在同一条 check recipe shell 内，对后续 20 段及 `$(MAKE)` 子进程可见。其它 recipe（build / cross / race-full 等）零改动。
- 显式设置尊重的旁证：`env GOCACHE=/home/pt/.cache/go-build bash -eu -o pipefail -c 'source scripts/cache-fallback.sh; ...'` → GOCACHE 保持外部值、无 GOCACHE 回退行，仅 GOPATH 回退（exit 0）。

## 3. 回退触发证据（日志首两行原文）

```
[INFO] 默认 GOCACHE 不可写，make check 回退工作区缓存: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-check
[INFO] 默认 GOPATH 不可写，make check 回退工作区 GOPATH: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-check
[RUN ] 1/21 docs-check
```

source 后 shell 内实测：`GOCACHE=<repo>/.tmp/gocache-check`、`GOPATH=<repo>/.tmp/gopath-check`、`go env GOMODCACHE=<repo>/.tmp/gopath-check/pkg/mod`（可写）。三段源码里 `GOMODCACHE` 的 `-z "${GOMODCACHE+x}"` 判断仍存在，只是因派生目录已可写而不打印第三条 INFO。

## 4. 21 段逐段结果（取自 828 行日志）

| 段 | 门禁 | 结果 | 关键输出（原文摘录） |
| --- | --- | --- | --- |
| 1 | docs-check | WARN | `docs-check: 5 pass, 1 warn, 0 fail` / `[WARN] 行数越界 11 份` |
| 2 | 依赖白名单 + 兼容基线 | OK | `[OK] 兼容基线通过（构建参数已钉死）` / `[OK] 第三方依赖 2/3` |
| 3 | 薄壳边界 | OK | `[OK] 薄壳边界通过` |
| 4 | repo-check 跨仓边界 | OK | `[OK] 无 submodule 化插件` 等 5 项 |
| 5 | canonical-check | OK | `canonical-check: 15 pass, 0 warn, 0 fail` |
| 6 | log-check | OK | `log-check: 8 pass, 0 warn` |
| 7 | wt-check | OK | `wt-check: 4 pass, 0 warn` |
| 8 | oss-check | OK | `oss-check: 8 pass, 0 warn, 0 fail` / `结果: 门禁通过` |
| 9 | case-check | WARN | `case-check: 30 pass, 1 warn, 0 fail` / `[WARN] 发现 2 个 URL 的 owner 段含大写` |
| 10 | frontend 首屏体积 | OK | `[OK] 首屏体积达标：88385 字节 ≤ 307200 字节` / `[OK] i18n 增量达标：3028 ≤ 3072` |
| 11 | 零侵入 | **OK（修前 FAIL）** | `zero-intrusion-check: 17 pass, 2 info, 0 fail` / `结果: 门禁通过（零侵入：安装目录外零新增）` |
| 12 | secret-check | WARN | `secret-check: 0 FAIL / 56 处匹配（5 WARN）` |
| 13 | 插件仓开源资产 | OK | `汇总: 28 pass / 0 warn / 0 fail` |
| 14 | store-check | WARN | `store-check: 27 pass, 0 fail, 28 warn`；`[ OK ] 27 个本地 dist 包通过安装期校验` |
| 15 | presets-check | WARN | `presets-check: 8 pass, 21 warn, 0 fail` |
| 16 | 公钥 + market | OK | `[OK] 两端公钥一致 ...3e461a07...` / `[OK] market/plugins.js 与索引逐字节一致（27 个插件）` |
| 17 | 交叉编译 | **OK（修前 FAIL）** | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 3092ms）` |
| 18 | race 门禁 | OK（含 1 子项 SKIP） | `[SKIP] 本仓无 tests/boundary` / `race 门禁通过（接线完整 + -race 真跑全绿）`，27 仓逐仓真跑 |
| 19 | 全仓 -race | **OK（修前 FAIL）** | `[OK] 全仓 -race 通过（17 个包，81s，零 DATA RACE）` |
| 20 | usability-check | WARN（非阻断） | `usability-check: 0 pass, 279 warn, 1 fail, 274 unverified` + `[WARN] usability-check 有 2 处新违规（WARN 级不阻断）` |
| 21 | pkg/pluginapi -race | **OK（修前 FAIL）** | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` |

汇总：**OK 15 段 / WARN 6 段 / FAIL 0 段**（第 18 段内含 1 个 SKIP 子项）。`.tmp/cache-unify-verify/make-check.log` 的 `[FAIL]` 仅 2 行，均在 WARN 级第 20 段内部（A1 waf 真跑失败 + G-33 新违规），按 G-33 现行口径不阻断；判据未放宽、pending 清单未改。

## 5. 与修前 4 FAIL 对照

| 段 | 修前（make-check-green-round23.md，HEAD c0f69f5） | 修后（本轮） | 根因消除方式 |
| --- | --- | --- | --- |
| 11 零侵入 | `[FAIL] 构建 kored 失败（...zero-intrusion-tmp.HKuUsx/build.log）` | `17 pass, 2 info, 0 fail` / 门禁通过 | check recipe 内 export 的可写 GOCACHE 继承进隔离构建子进程 |
| 17 交叉编译 | `open /home/pt/.cache/go-build/ed/...: read-only file system` → `[FAIL] 交叉编译失败（exit 2，69ms）` | `全仓交叉编译五目标全通过（exit 0，3092ms）` | `$(MAKE) cross-build` 继承 GOCACHE/GOPATH，真编译不再读只读缓存 |
| 19 全仓 -race | 11 包 `[setup failed]`：`open /home/pt/.cache/go-build/52/...: read-only file system` | `17 个包，81s，零 DATA RACE` | 同上；`race-full-check.sh` 子进程继承 export |
| 21 pluginapi -race | `FAIL .../pkg/pluginapi [setup failed]` | `2 个包，2s，零 DATA RACE` | `$(MAKE) pluginapi-race` 继承 export |

共性根因：c0f69f5 的回退只在 `race-gate-check.sh` 子进程内 export，不外溢到同一条 check recipe 的其它段。本轮把回退提到 recipe 首位 source，一次 export 覆盖全部 21 段与其 `make` 子进程；未改任何门禁判据。附带收益：第 20 段 A1 由修前 12 条 `read-only file system` 真跑失败降到 1 条（waf，属存量 G-33 问题），佐证回退作用域确实外溢。

## 6. 跑后核对与清理

| 项 | 结果 |
| --- | --- |
| go.sum（kore + 27 兄弟仓 + 索引仓，共 28 份） | `GOSUM_UNCHANGED=YES (28/28)`：基线 vs 现值 `diff -u` 为空 |
| kore tracked 工作树 | 仅 ` M Makefile`（本次写域内，提交前）；其它 tracked 改动 0；HEAD 仍 c0f69f5 |
| 兄弟仓 tracked 状态 | 全空（27 仓 + kore-plugins 逐仓 `git status --porcelain --untracked-files=no`） |
| 8787 `/-/healthz` | 跑前 **200**，跑后 **200** |
| `kore.service` MainPID | 跑前 **1885**，跑后 **1885**（未变；未碰 `.kore-local*` / `bin/kored` / 8787） |
| 一次性脚本 | **无**：未创建任何一次性诊断 / A-B / 采样脚本；`.tmp/cache-unify-verify/` 只有证据文件（log / exit / gosum） |
| `.zero-intrusion-tmp.*` 残留 | 无（门禁脚本自行清理） |
| KORE_REAL_FAULT | 未设置、未跑 |

## 7. 诚实边界

- 全量 `make check` 共跑两次：第一次直接得 exit 0 结论，第二次仅因工具输出已被消费、需落完整 21 段证据日志而重跑；两次命令相同、无缓存变量、均 exit 0，失败段未重试补绿。
- 未改 `scripts/race-gate-check.sh`、`scripts/presets-check.sh` 或其它任何脚本；回退目录使用新的 `-check` 后缀，与既有 `-race` / `-presets` 缓存互不覆盖。
- 第 1/9/12/14/15/20 段 WARN 均为存量口径（行数越界 / URL owner 大写 / 占位写法 / 已知版本漂移 / 已登记待裁决），非本轮引入，也未放宽判据。
- 提交已完成：`git add -- scripts/cache-fallback.sh && git commit -m '[agent:check-cache] fix(gates): make check 统一回退可写 Go 缓存' -- Makefile scripts/cache-fallback.sh`（从 kore 仓根执行，无 `git add .`）；HEAD = `2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4`，`git show --stat` 仅 `Makefile`（2 +-/1）与 `scripts/cache-fallback.sh`（50 行新增），共 `2 files changed, 51 insertions(+), 1 deletion(-)`；**未 push**（本地 ahead 1）。本报告未入提交。
