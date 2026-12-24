# race 门禁只读共享 Go 缓存回退（round23 验证报告）

- 执行者：race-cache-fix（implementer 子 agent）
- 日期：2026-12-11
- 写域：`scripts/race-gate-check.sh` + 本报告；未改其它文件

## 1. 问题与定性

全量 `make check` 第 18 段（race 门禁）exit 2 的唯一阻断失败在 `kore-plugin-container` 的 `make race`，发生在依赖解析阶段（`[setup failed]`，未编译执行）：

```
go: writing go.mod cache: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/pkg/pluginapi/@v/v0.6.2.mod…tmp: read-only file system
internal/containerop/call.go:13:2: open …/@v/v0.6.2.lock: read-only file system
FAIL github.com/pengtang1024/kore-plugin-container/tests/boundary [setup failed]
```

同段 27 仓中 26 仓 `-race` 真跑通过。定性：共享 `GOCACHE` / `GOPATH` / `GOMODCACHE` 默认目录（`~/.cache/go-build`、`~/go`）是只读挂载，写缓存失败被误记成 make race 失败，并非测试断言红。**环境性问题，不是代码失败。**

## 2. 改动（diff）

仅 `scripts/race-gate-check.sh` 一处纯新增 40 行，插在 `ROOT` 定义之后、任何 go/make 调用之前（原第 19 行后）。逐字同构照搬 `scripts/presets-check.sh:84-119` 的 `writable_dir()` + 三缓存回退模式：

- `writable_dir()`：`mkdir -p` + 写 `.race-gate-check-probe.$$` 探针判可写，成功删探针返回 0，失败返回 1。
- 只在 `command -v go` 时执行。
- 三个回退，全部只在 `[ -z "${VAR+x}" ]`（变量未被显式指定，显式空值也算外部意图）**且**默认目录不可写时触发：
  - `GOCACHE` → `$ROOT/.tmp/gocache-race`
  - `GOPATH` → `$ROOT/.tmp/gopath-race`
  - `GOMODCACHE` → `$ROOT/.tmp/gomodcache-race`
- 回退分支打印 `[INFO]`。外部显式设置一律原样尊重；`.tmp/` 已在 `.gitignore:19` 忽略。

`set -euo pipefail` 安全：`writable_dir` 内 `|| return 1` / `if ( : > probe ) 2>/dev/null` / `rm ... || true` 以及调用处 `if [ -z ... ] && ! writable_dir ...; then` 均处于条件上下文，返回码不会触发 errexit 误退出。

**其余逻辑零改动**：fd 预算扫描、`--fd-budget-self-test`、三件静态接线、逐仓 `make race` 全部原样，git diff 只有这一段新增。

## 3. 验收（命令 + 退出码 + 关键输出）

### 3.1 语法检查
```
$ cd kore && bash -n scripts/race-gate-check.sh
EXIT=0
```

### 3.2 默认环境全量单跑（不显式设置缓存变量）
```
$ cd kore && bash scripts/race-gate-check.sh
EXIT=0
```
关键输出：
```
[INFO] 默认 GOCACHE 不可写，race 门禁回退工作区缓存: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-race
[INFO] 默认 GOPATH 不可写，race 门禁回退工作区 GOPATH: /home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-race
[INFO] race 门禁：-race 只跑 ./tests/boundary/（并发断言面），不做全仓 -race
[SKIP] 本仓无 tests/boundary：race 门禁无目标（新增后自动生效）
[OK] kore: 全仓 -race 接线完整（race-full 目标 / check 独立段 / ci.yml 跑 make check）
[OK] kore: 嵌套 module pkg/pluginapi 接线完整（pluginapi-race 目标 / check 独立段）
[INFO] 跨仓 boundary: fd 预算扫描 136 个文件 · 绝对预算 0 命中 · 待查 0
[RUN ] kore-plugin-<...>: make race（...，-race 真跑）   × 27
[INFO] race 门禁：有边界用例 27 仓 · -race 真跑通过 27 仓
[OK] race 门禁通过（接线完整 + -race 真跑全绿）
```
- 27 仓逐仓 `[RUN]` + `ok .../tests/boundary`（`go test -race` 真跑）；**无 `[FAIL]` / 无 `[setup failed]` / 无 `read-only file system`**。
- 失败回放的 `kore-plugin-container` 本轮：5 个边界测试文件，`-race` 真跑通过。
- 原 **26/27 通过 + container setup failed** → 本轮 **27/27 全通过**。

**回退触发实际情况**：GOCACHE、GOPATH 两条 `[INFO]` 触发；GOMODCACHE 未单独触发——因为 GOPATH 先被导出为 `$ROOT/.tmp/gopath-race`，Go 的 `GOMODCACHE` 默认派生于 `$GOPATH/pkg/mod`，此时已落在工作区可写目录：
```
$ go env GOMODCACHE
/home/pt/go/pkg/mod
$ GOPATH="$PWD/.tmp/gopath-race" go env GOMODCACHE
/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-race/pkg/mod
```
故第三条回退无需触发（与 presets-check.sh 同样的顺序与行为）。三条回退代码均在，外部显式指定的变量仍原样尊重。

### 3.3 go.sum 核对
```
$ git -C kore status --short --untracked-files=no
 M scripts/race-gate-check.sh          # 仅此一处，无任何 go.sum
$ sha256sum kore/go.sum
2d0af33f92ff6297f0e187827e5b85e032c60bee4c13a4e2197bb576713ffebe  go.sum   # 与跑前基线逐字相同
$ git -C kore diff -- go.sum
(空)
```
27 个兄弟仓逐个 `git status --short --untracked-files=no -- go.sum`：全部为空，无 plugins 仓 go.sum 改动。新空缓存下载了 pluginapi v0.6.0 / v0.1.5 等版本，均按既有 go.sum 校验通过；全程未改共享缓存里的包、未改 go.sum、未禁用任何校验、未跳过任何测试。

### 3.4 self-test
```
$ cd kore && bash scripts/race-gate-check.sh --fd-budget-self-test
[OK] fd 预算门禁自证：反例 3 命中（ulimit / prlimit 字面量 + Rlimit{Cur:字面量}），正例 0 命中（含注释里的历史写法）
EXIT=0
```

## 4. 提交

```
$ git -C kore commit -m "[agent:race-cache] fix(gates): race 门禁在只读缓存下回退可写 GOMODCACHE" -- scripts/race-gate-check.sh
[main c0f69f5] ... 1 file changed, 40 insertions(+)
COMMIT_EXIT=0
$ git show --stat --format='%H%n%h %s' HEAD
c0f69f57d4837405a883bc434f3f816bee53e970
c0f69f5 [agent:race-cache] fix(gates): race 门禁在只读缓存下回退可写 GOMODCACHE
 scripts/race-gate-check.sh | 40 ++++++++++++++++++++++++++++++++++++++++
 1 file changed, 40 insertions(+)
```
提交后 `git status --short --untracked-files=no` 为空；**未 push**。

## 5. 结论

第 18 段脚本单独跑 exit 0，27/27 仓 `-race` 真跑全绿；go.sum 零改动；self-test exit 0；精确提交 `c0f69f5` 完成、只含 `scripts/race-gate-check.sh`、未推送。完成判据全满足。
