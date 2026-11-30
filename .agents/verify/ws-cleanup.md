# ws-cleanup — 验证缓存清理 / integrity 边界用例 / echo 零参数回归（task-18）

> 状态：完成 · 角色：执行 agent `ws-cleanup` · 日期：2026-11-30 · 任务卡：task-18
> 范围：`kore`（缓存清理 + 口径回写 + 终验订正段）、`kore-plugin-integrity`（`tests/boundary/**`）、`kore-plugin-echo`（`zeroparam_test.go`）
> 纪律：未 push / 未 amend / 未 `git add .`；未改产品代码；未动索引仓与其它插件仓；未动运行态资产（`.kore-local-*`、`bin/kored`）。

## 0. 结论

- **P0-1 已消除**：`kore` 内三类验证缓存已删除并加 `.gitignore`，`bash scripts/oss-check.sh` 由 323 FAIL 恢复为 `8 pass / 0 fail`、exit 0。
- **P0-2 已修复**：`integrity/tests/boundary/` 编译失败已复现并修复，补齐四类共 **19 Test / 5 文件**，常态与 `-race` 均 exit 0；`bash scripts/race-gate-check.sh` 24/24 仓通过。
- **P1-1 已收编**：`echo/zeroparam_test.go` 断言真实，提交后 echo 工作树干净。
- **P1-2 已订正**：`PARITY-GAP` boundary 计数改为 HEAD 口径「24/24 且全部已跟踪」，G03 行与终验订正段同步。
- 未做项与既有失败均如实列在 §8，未用「本地通过」冒充全量门禁。

## 1. 清理清单（kore）

| 路径 | 性质 / 体积 | 处置 |
| --- | --- | --- |
| `.verify-modcache-sig/` | 未跟踪 GOMODCACHE，15 MiB（终验第 8 段 323 FAIL 根因） | 删除（Go module cache 子目录默认只读，先 `chmod -R u+w` 再 `rm -rf`） |
| `.verify-gocache-sig/` | 未跟踪 GOCACHE，164 MiB | 删除 |
| `.tmp-gotmp/` | 空 GOTMPDIR | 删除 |

命令与退出码（原文）：

```bash
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ ls -d .verify-gocache-* .verify-modcache-* .tmp-gotmp
.tmp-gotmp
.verify-gocache-sig
.verify-modcache-sig
$ chmod -R u+w .verify-modcache-sig && rm -rf .verify-modcache-sig .verify-gocache-sig .tmp-gotmp
$ echo $?
0
$ ls -d .verify-gocache-* .verify-modcache-* .tmp-gotmp
（无输出；exit 2 = 无匹配）
$ git status --short | grep -E '\.verify-(go|mod)cache|\.tmp-gotmp'
（无输出）
```

`.gitignore` 追加（只加这三类，位于第 91–93 行）：

```text
.verify-gocache-*/
.verify-modcache-*/
.tmp-gotmp/
```

`git check-ignore -v` 三条规则均命中（exit 0）。

未清理（不在本卡缓存范围 / 非缓存）：`.tmp/`（oss-check 已排除，非本卡三类）、`.kore-local-*` 与 `bin/kored`（G-29 运行态资产）、`data/`、`dist/*.tar.gz`、`.agents/verify/` 既有未跟踪证据文件。

## 2. integrity boundary

### 2.1 先复现（修复前原文）

```bash
$ cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-integrity
$ mkdir -p /home/pt/Work/GolandProjects/kore-pl/.verify-gocache-integ /tmp/gotmp-integ
$ GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-integ \
    GOTMPDIR=/tmp/gotmp-integ go test ./tests/boundary/ -count=1
# github.com/pengtang1024/kore-plugin-integrity/tests/boundary [github.com/pengtang1024/kore-plugin-integrity/tests/boundary.test]
tests/boundary/helper_test.go:12:2: "strings" imported and not used
tests/boundary/helper_test.go:136:6: undefined: contains
FAIL	github.com/pengtang1024/kore-plugin-integrity/tests/boundary [build failed]
FAIL
$ echo $?
1
```

### 2.2 修复内容（只改测试，不删断言、不放宽判据）

1. `helper_test.go`：`containsWarning` 内未定义的 `contains` 改为 `strings.Contains`，同时消除未使用的 `strings` 导入。
2. `invalid_input_test.go`：`TestInvalidInputScheduleBounds` 在 timeout 边界断言前补建基线——`schedule.set` 缺省 `baseline_id` 时要求已有基线，原用例恒被 `E_NOTFOUND（尚未建立完整性基线）` 提前拦截，测不到 timeout 分支；**断言与边界值不变**。
3. 新增 `permission_test.go` / `resource_test.go` / `concurrency_test.go`，与既有 `helper` + `invalid_input` 组成四类。

### 2.3 用例清单（19 Test / 5 文件 / 832 行）

| 文件 | Test 数 | 覆盖点 |
| --- | ---: | --- |
| `helper_test.go` | 0 | 隔离 fixture（state / root / outside）、`Call` 精确错误码断言、结果类型断言、warning 断言、摘要计算 |
| `invalid_input_test.go` | 7 | 方法名域、params 形状、baseline 的 paths/note/keep 上下限、verify_file 路径与摘要、schedule cron/timeout 边界、restore id 形状、无基线 check |
| `permission_test.go` | 4 | 白名单外/非规范/控制字符路径在落盘前拒绝；符号链接逃逸拒绝且整根扫描只留 warning；符号链接目录不跟随；无 state 目录统一 `E_INTERNAL` |
| `resource_test.go` | 5 | 条目上限截断且 check 显式报 `Truncated`、递归深度上限、单文件体积上限、exclude 生效、零值 Limits 回退默认 |
| `concurrency_test.go` | 3 | 同一 Service 12 goroutine 并发只读一致；24 goroutine 并发非法输入全 `E_INVALID` 且无基线落盘；6 个独立实例并发写各自 state 不串 |

并发证据：`t.Parallel`、`go func`、`sync.WaitGroup` 三者均出现；`-race` 零报告。

### 2.4 验证（命令 + 退出码）

```bash
$ GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-integ \
    GOTMPDIR=/tmp/gotmp-integ go test ./tests/boundary/ -count=1
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/boundary	0.081s
$ echo $?
0

$ GOWORK=off CGO_ENABLED=1 GOCACHE=... GOTMPDIR=/tmp/gotmp-integ \
    go test -race -count=1 -timeout 300s ./tests/boundary/
ok  	github.com/pengtang1024/kore-plugin-integrity/tests/boundary	1.120s
$ echo $?
0

$ gofmt -l tests/boundary/
（无输出）
$ echo $?
0
```

跨仓 race 门禁（在 `kore` 仓，覆盖 24 仓边界用例）：

```bash
$ bash scripts/race-gate-check.sh
...
[INFO] race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓
[OK] race 门禁通过（接线完整 + -race 真跑全绿）
$ echo $?
0
```

### 2.5 提交与不 bump 依据

- 提交：`4462883329e0031823d508b91d13cd16de862156`（`[agent:ws-cleanup] test(boundary): 补齐 integrity 四类边界用例并修复未编译状态`，5 files / +832）。
- 只提交 `tests/boundary/**`；提交后 `git ls-files tests/boundary` = 5。
- **不 bump / 不重打 dist 依据**：改动为纯测试文件；`Makefile` 的 `dist` 目标显式只打包 `info.json + bin/integrity + SHA256SUMS`（`tar ... info.json bin SHA256SUMS`），`*_test.go` 不进入包体，dist sha 不变；故不改 `info.json.version`、不重打 dist。

## 3. echo zeroparam

- 文件：`kore-plugin-echo/zeroparam_test.go`（91 行，新增）。
- 断言真实性：`kore.reload` 零参数断言精确结果字面量 `{"ok":true,"config_digest":""}`（执行面命中才可能回显）；`kore.shutdown` 零参数断言 `shutdown=true` 且 fake logger 记录执行；任何 `E_INVALID` 直接失败。不是「只断言非 E_INVALID」的弱断言。
- 命令与退出码：

```bash
$ cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-echo
$ GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-echo \
    go test ./... -run ZeroParam -count=1
ok  	.../kore-plugin-echo	0.004s
ok  	.../kore-plugin-echo/tests/boundary	0.154s [no tests to run]
ok  	.../kore-plugin-echo/tests/fault	0.319s [no tests to run]
$ echo $?
0

$ GOWORK=off GOCACHE=... go test ./... -count=1
ok  	.../kore-plugin-echo	0.003s
ok  	.../kore-plugin-echo/tests/boundary	0.175s
ok  	.../kore-plugin-echo/tests/fault	7.367s
$ echo $?
0
```

- 提交：`a403f60012ef2fbc57840902a6e42169f4cd07f1`（`[agent:ws-cleanup] test(zeroparam): 收编零参数写操作 A1 回归用例`，1 file / +91）。
- 依据同 §2.5：纯测试单文件，不入 dist，不 bump；提交后 `git status --short` 空。

## 4. 口径回写

### 4.1 `kore/docs/PARITY-GAP.md`

| 位置 | 修改 |
| --- | --- |
| §1.1 合计行 | 「边界用例 24/24 仓齐备且全部已跟踪」——注明 integrity `tests/boundary/` 已由提交 `4462883` 入库，不再依赖工作树未跟踪目录 |
| §1.2 G-20 判据物 | `tests/boundary/` 24/24 且均已入库；补「判据①只约束 production 23 仓，integrity 仍 basic，其边界用例属额外覆盖，不改变 23/23 口径」 |
| §2 G03 行 | 补 integrity 0.6.1 的 19 Test 构成（invalid_input 7 / permission 4 / resource 5 / concurrency 3）与提交 sha；明确「此前 24/24 为工作树口径（含未跟踪）、按 HEAD 只有 23/24，本轮订正为 HEAD 24/24」 |
| §4 复跑注释 | 注明 integrity boundary 已入库、HEAD 口径同为 24/24 |

### 4.2 `kore/.agents/verify/round1-final-gate.md`

末尾追加 §10「订正段」（不改原文），逐条记录 P0-1 / P0-2 / P1-1 / P1-2 的处置与复跑证据。

## 5. 三仓收口快照

| 仓 | HEAD | `git status --short` |
| --- | --- | --- |
| `kore` | `d4577d5`（本卡主提交，提交前 `7d6d598`） | 本卡提交后仅剩既有未跟踪资产（`.agents/verify/` 历史报告、`dist/`、`data/`）与既有未暂存的 `M scripts/usability-pending.txt`（他人在途，未动） |
| `kore-plugin-integrity` | `4462883` | `?? zeroparam_test.go`（既有未跟踪，属 G-33 A1 另一轨道；任务限定只提交 `tests/boundary/**`，未动） |
| `kore-plugin-echo` | `a403f60` | 空 |

## 6. 验证汇总（本卡复跑）

| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| integrity boundary | `GOWORK=off go test ./tests/boundary/ -count=1` | 0 | 19 Test PASS |
| integrity boundary race | `GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/` | 0 | 零 DATA RACE |
| echo ZeroParam | `GOWORK=off go test ./... -run ZeroParam -count=1` | 0 | 3 包 ok |
| echo 全量 | `GOWORK=off go test ./... -count=1` | 0 | 3 包 ok |
| 跨仓 race 门禁 | `bash scripts/race-gate-check.sh` | 0 | 24/24 仓 -race 通过 |
| usability | `bash scripts/usability-check.sh` | 0 | 0 fail（A1 integrity 失败消除） |
| oss-check | `bash scripts/oss-check.sh` | 0 | 8 pass / 0 warn / 0 fail |
| 文档门禁 | `bash scripts/docs-check.sh` | 0 | 5 pass / 1 warn / 0 fail（WARN 为既有行数越界） |

## 7. 提交列表

| 仓 | 提交 | 内容 |
| --- | --- | --- |
| `kore-plugin-integrity` | `4462883329e0031823d508b91d13cd16de862156` | `tests/boundary/**` 四类 19 Test |
| `kore-plugin-echo` | `a403f60012ef2fbc57840902a6e42169f4cd07f1` | `zeroparam_test.go` |
| `kore` | `d4577d53ea426a6ba9cb8be3011b4a00ab3c61a9`（主提交） | `.gitignore` + `docs/PARITY-GAP.md` + 终验订正段 + 本报告；本报告 sha 回填提交见 `git log -1 -- .agents/verify/ws-cleanup.md` |

## 8. 未做项 / 边界（不掩盖）

1. **未复跑 `make check` 全 21 段**（跨 24 仓、耗时数分钟，超出本卡验收口径）；按验收要求复跑了直接相关的 docs-check、oss-check、race-gate（24 仓）与 usability。
2. **integrity 仓既有失败未修**：根包 `TestInfoJSONPluginSDKCheck` 在干净 HEAD（`git archive HEAD`）同样失败——`info.json` 的 `method_capabilities` 键 `integrity.verify_file` 的动作段含下划线，SDK 校验要求点分小写标识符。属产品元数据命名，超出「只提交 tests/boundary/**」与「不改产品代码」范围，未越界修改。
3. **integrity 仓 `zeroparam_test.go` 未提交**：既有未跟踪文件，属 G-33 A1 另一轨道；本卡未动。
4. **kore 既有未跟踪证据/产物未清理**：`.agents/verify/` 历史报告、`dist/`、`data/` 等非本卡缓存范围；`.tmp/` 保留（oss-check 排除名单内）。
5. 未 push / 未 amend / 未改索引仓 / 未动其它插件仓 / 未动运行态资产（`.kore-local-*`、`bin/kored`）。
