# 全量 make check 复跑 · 第18段 race 阻断是否转绿（round23 独立 verifier）

- 执行者：make-check-green（verifier 子 agent，**不复用** race-cache-fix 实现者结论）
- 时间：2026-12-11T23:14:55 → 23:18:47 +08:00（墙钟 232 s）
- 被测 HEAD：`c0f69f57d4837405a883bc434f3f816bee53e970`（`[agent:race-cache] fix(gates): race 门禁在只读缓存下回退可写 GOMODCACHE`）
- `git merge-base --is-ancestor c0f69f5 HEAD` → **YES**（c0f69f5 即 HEAD 本体）
- 写域：仅本报告 + `kore/.tmp/make-check-green/**`（日志与基线）；未改代码 / 文档 / 配置 / go.sum / 版本 / 索引；未提交、未 push。

## 0. 命令与退出码（原文）

```
$ cd /home/pt/Work/GolandProjects/kore-pl/kore && make check
# 未显式设置 GOCACHE / GOPATH / GOMODCACHE（实测三者均 UNSET）
EXIT_CODE=2
```

- 完整日志：`kore/.tmp/make-check-green/make-check.log`（872 行 / 110464 字节）；退出码文件 `make-check.exit` = `EXIT_CODE=2`；环境/时间 `run-meta.txt`。
- 21 段 **全部执行完毕**；末两行原文：
```
[FAIL] 门禁未通过 — 见上方明细
make: *** [Makefile:530：check] 错误 1
```
- make 聚合语义：单条 shell recipe 聚合 21 段，段内 `exit 1` → make 返回 2；下表「结果」为逐段标记判定，非独立进程退出码。

## 1. 结论先行

| 问题 | 结论 |
| --- | --- |
| 第 18 段 race 阻断是否转绿 | **是，明确转绿**（`[OK] race 门禁通过（接线完整 + -race 真跑全绿）`，日志第 490 行） |
| 全量 `make check` 是否转绿 | **否，仍 exit 2**——第 11 / 17 / 19 / 21 段因默认 `GOCACHE=/home/pt/.cache/go-build` 只读而 FAIL（环境性，非代码断言红） |
| c0f69f5 修复是否有效 | 有效，但作用域仅 `scripts/race-gate-check.sh` 进程内；其 `export GOCACHE/GOPATH` 不外溢到同条 recipe 的其它段，故其它使用默认只读缓存的段仍红 |

## 2. 第 18 段专证（转绿）

日志第 399–490 行，回退分支**确实触发**：

```
[RUN ] 18/21 race 门禁（-race 只跑 ./tests/boundary/：跨仓接线静态核对 + 有边界用例的仓 make race 真跑；阻断级）
[INFO] 默认 GOCACHE 不可写，race 门禁回退工作区缓存: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-race
[INFO] 默认 GOPATH 不可写，race 门禁回退工作区 GOPATH: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-race
[INFO] race 门禁：-race 只跑 ./tests/boundary/（并发断言面），不做全仓 -race
[SKIP] 本仓无 tests/boundary：race 门禁无目标（新增后自动生效）
[OK] kore: 全仓 -race 接线完整（race-full 目标 / check 独立段 / ci.yml 跑 make check）
[OK] kore: 嵌套 module pkg/pluginapi 接线完整（pluginapi-race 目标 / check 独立段）
[INFO] 跨仓 boundary: fd 预算扫描 136 个文件 · 绝对预算 0 命中 · 待查 0
...
[INFO] race 门禁：有边界用例 27 仓 · -race 真跑通过 27 仓
[OK] race 门禁通过（接线完整 + -race 真跑全绿）
```

- 27 个兄弟仓逐个 `[RUN ] kore-plugin-<id>: make race（N 个边界测试文件，-race 真跑）` + `ok .../tests/boundary`（含曾失败的 `kore-plugin-container`，日志 413–415 行 `ok ...`）。
- 第 18 段区块内 **0 行** `[FAIL]`、**0 行** `read-only file system`、**0 行** `setup failed`（只读报错集中在本段前 394 行与本段后 495/553/862 行）。
- GOMODCACHE 未单独打印回退，符合实现者报告所述顺序：GOPATH 先被导出到可写 `.tmp/gopath-race`，Go 的 GOMODCACHE 随之派生到可写目录。

## 3. 21 段逐段结果

| 段 | 门禁 | 结果 | 判据原文 / 关键输出 |
| --- | --- | --- | --- |
| 1 | docs-check | **WARN** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`；`[WARN] 行数越界 11 份` |
| 2 | 依赖白名单 + 兼容基线 | **OK** | `dep-check: 2 pass, 0 fail`；`[OK] 第三方依赖 2/3` |
| 3 | 薄壳边界 | **OK** | `[OK] 薄壳边界通过` |
| 4 | repo-check 跨仓边界 | **OK** | `[OK] 无 submodule 化插件` 等 5 项 |
| 5 | canonical-check | **OK** | `canonical-check: 15 pass, 0 warn, 0 fail` |
| 6 | log-check | **OK** | `log-check: 8 pass, 0 warn` |
| 7 | wt-check | **OK** | `wt-check: 4 pass, 0 warn` |
| 8 | oss-check | **OK** | `oss-check: 8 pass, 0 warn, 0 fail` / `结果: 门禁通过` |
| 9 | case-check | **WARN** | `case-check: 30 pass, 1 warn, 0 fail`；`[WARN] 发现 2 个 URL 的 owner 段含大写` |
| 10 | frontend 首屏体积 | **OK** | `[OK] 首屏体积达标：88385 字节 ≤ 307200 字节`；`[OK] i18n 增量达标：3028 ≤ 3072` |
| 11 | 零侵入 | **FAIL** | `[FAIL] 构建 kored 失败（见 .../.zero-intrusion-tmp.HKuUsx/build.log）` |
| 12 | secret-check | **WARN** | `secret-check: 0 FAIL / 56 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |
| 13 | 插件仓开源资产 | **OK** | `汇总: 28 pass / 0 warn / 0 fail` |
| 14 | store-check | **WARN** | 27 个 `[OK]` / 28 个 `[WARN]` / 2 个 `[SKIP]`（WARN 级段，不阻断） |
| 15 | presets-check | **WARN** | `presets-check: 8 pass, 21 warn, 0 fail` |
| 16 | 公钥单一真源 + market | **OK** | `[OK] 两端公钥一致...`；`[OK] market/plugins.js 与索引逐字节一致（27 个插件）` |
| 17 | 交叉编译 | **FAIL** | `[FAIL] 交叉编译失败（exit 2，耗时 69ms）：平台专有符号必须收进 internal/platform 或按 build tag 收口` |
| 18 | race 门禁 | **OK**（含 1 子项 SKIP） | `[OK] race 门禁通过（接线完整 + -race 真跑全绿）`；`[SKIP] 本仓无 tests/boundary` |
| 19 | 全仓 -race | **FAIL** | `[FAIL] 全仓 -race 未通过（exit=1，2s）—— 数据竞争 / 测试失败 / 编译失败均阻断` |
| 20 | usability-check | **WARN**（非阻断） | `[FAIL] G-33 有新违规...` + `[WARN] usability-check 有 13 处新违规（WARN 级不阻断：判据未放宽，单跑 bash scripts/usability-check.sh 为 exit 1）` |
| 21 | pkg/pluginapi -race | **FAIL** | `[FAIL] pkg/pluginapi 全量 -race 未通过（exit=1，0s）—— 数据竞争 / 测试失败 / 编译失败均阻断` |

汇总：**OK 11 段 / WARN 6 段 / FAIL 4 段**（第 18 段内含 1 个 SKIP 子项，第 14 段含 2 个 SKIP 子项）。

## 4. FAIL 逐条定性（不重试同一命令）

共性根因：本轮刻意不设缓存变量以触发第 18 段回退；回退的 `export` 只作用于 `race-gate-check.sh` 子进程，其余段仍读默认 `/home/pt/.cache/go-build`（只读），因此编译/测试在依赖解析阶段即 `setup failed`。**全部为环境性，未发现代码断言红、数据竞争或缺类。**

1. **第 11 段 零侵入 — 环境性**
```
[FAIL] 构建 kored 失败（见 /home/pt/Work/GolandProjects/kore-pl/kore/.zero-intrusion-tmp.HKuUsx/build.log）
```
隔离构建同样走默认 GOCACHE；脚本已自动清理 `.zero-intrusion-tmp.*`，build.log 不复存在，故本条**未能逐字引用其底层报错**（诚实边界）。结合第 17/19/21 段同批同症状，定性为只读缓存导致的编译失败，非代码问题。

2. **第 17 段 交叉编译 — 环境性（提示文案有误导性）**
```
       pattern ./...: open /home/pt/.cache/go-build/ed/ed575380fb88a9c06794993e95cbd27a363ac4f4da00fdcd0181d1d5affebb97-d: read-only file system
       make[2]: *** [Makefile:114：cross] 错误 1
[FAIL] 交叉编译失败（exit 2，耗时 69ms）：平台专有符号必须收进 internal/platform 或按 build tag 收口
```
`[FAIL]` 行的「平台专有符号」是 Makefile 的固定兜底文案；紧邻上一行才是真实原因（只读缓存）。日志中**没有任何**平台符号违规证据。耗时 69 ms 也说明未进入真编译。

3. **第 19 段 全仓 -race — 环境性**
```
internal/core/bus/bus.go:21:2: open /home/pt/.cache/go-build/52/52897708ddef4ceb1794566689f24bdb5cf5f374a3c1f50c56e5f0309e79480c-a: read-only file system
FAIL  github.com/pengtang1024/kore/internal/core/auth [setup failed]
...（auth/bus/credential/filewrite/httpapi/market/privilege/registry/scheduler/store/supervisor 共 11 包 [setup failed]）...
ok   github.com/pengtang1024/kore/internal/core/config    1.029s
ok   github.com/pengtang1024/kore/internal/core/envprobe  1.011s
ok   github.com/pengtang1024/kore/internal/core/metrics   1.210s
ok   github.com/pengtang1024/kore/internal/platform       1.016s
FAIL
[FAIL] 全仓 -race 未通过（exit=1，2s）
```
全部失败均为 `[setup failed]`（读缓存失败），**0 行 `WARNING: DATA RACE`**；4 个已缓存包 `ok`，进一步反证是缓存写权限而非测试断言。

4. **第 21 段 pkg/pluginapi -race — 环境性**
```
open /home/pt/.cache/go-build/52/52897708ddef4ceb1794566689f24bdb5cf5f374a3c1f50c56e5f0309e79480c-a: read-only file system
FAIL  github.com/pengtang1024/kore/pkg/pluginapi [setup failed]
FAIL  github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest [setup failed]
[FAIL] pkg/pluginapi 全量 -race 未通过（exit=1，0s）
```
同上，`setup failed` 于依赖解析阶段，0 DATA RACE、0 测试失败。

5. **第 20 段 usability-check — WARN 级（不阻断，含真问题 + 环境噪声）**
```
[FAIL] A1 backup/container/db-mysql/db-postgres/firewall/network/redis/runtime-node/runtime-php/runtime-python/sysconfig/waf: ZeroParam 真跑失败 ... read-only file system（12 条，日志 553–564 行）
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
[WARN] usability-check 有 13 处新违规（WARN 级不阻断：判据未放宽，单跑 bash scripts/usability-check.sh 为 exit 1；转阻断条件见 .agents/QUALITY-GATES.md 第 G-33）
```
A1 失败原文均为 `read-only file system`（环境性）；13 处 G-33 新违规属**存量可用性问题**（非本轮 c0f69f5 引入，也不在本次写域内），按 G-33 现行口径 WARN 不阻断。未放宽判据、未改 pending 清单。

**缺类**：本轮没有任何「缺类 FAIL」判据被触发（第 14/15 段 WARN 均为既有存量清单口径）。

## 5. 跑后核对与清理

| 项 | 结果 |
| --- | --- |
| go.sum（kore + 27 兄弟仓，共 28 份） | `GOSUM_UNCHANGED=YES (28/28)`：基线 vs 现值 `diff -u` 为空；各仓 `git status --porcelain --untracked-files=no -- go.sum` 全空 |
| kore tracked 工作树 | `git status --porcelain --untracked-files=no` 与 `git diff --name-only` 均空；HEAD 仍 `c0f69f5` |
| 8787 `/-/healthz` | 跑前 **200**，跑后 **200** |
| `kore.service` MainPID | 跑前 **1885**，跑后 **1885**（未变；未碰 `.kore-local*` / `kore.service` / `bin/kored`） |
| 一次性脚本 | **无**：本轮未创建任何脚本；`.tmp/make-check-green/` 仅留证据文件（baseline/base-clean/current/log/exit/meta），全部在授权写域 |
| `.zero-intrusion-tmp.*` 残留 | 无（门禁脚本自行清理） |
| `KORE_REAL_FAULT` | 未设置、未跑 |
| 凭据 | 未打印；`secret-check` 0 FAIL |

## 6. 诚实边界

- 本轮**只跑一次** `make check`（命令与退出码如上），失败段未重试同一命令；第 18 段也不单独重跑补绿，结论完全取自这一次全量日志。
- 未修改 `scripts/race-gate-check.sh`，未给第 11/17/19/21 段加回退；这些段的修复不在本卡写域与授权内，仅定性上报。
- 「全量 make check 转绿」**不成立**；本报告的绿仅指第 18 段。若要全量转绿，需另行授权对其它 Go 调用统一处理只读 GOCACHE，或由执行环境提供可写缓存。
