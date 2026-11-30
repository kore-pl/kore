# runtime-python 边界用例补齐 + production 0.5.1 验收（task-7 / rp-prod）

- 执行：`rp-prod`（implementer；本文件是**执行者自证**，独立复验仍需 verifier 按 G-09 另跑）
- 时间：2026-11-30 16:13–16:55（+0800）
- 写域：`kore-plugin-runtime-python` 本仓 + 本文件；**未碰**索引仓 `kore-plugins`、其它插件仓、`kore` 源码
- 判据真源：`docs/PLUGIN-CATALOG.md:90` 判据①（异常输入 / 并发 / 权限不足 / 资源耗尽各 ≥1 并进 CI）、判据②（故障注入）；`AGENTS.md` G-20 / G-17 / G-12

## 0. 结论（先给判断）

1. **判据① 四类齐备且真跑**：新增 `tests/boundary/` 5 文件、**19 个 Test、55 个子例**（`go test -v` 共 74 个 RUN），非 race 5.185s / `-race` 6.217s，**0 FAIL**。
2. **判据② 既有且真跑**：`tests/fault/` 9 个 Test 全 PASS（含 kill / timeout / disk / cgroup 四类 + pip 强杀恢复）。
3. **版本与深度**：`info.json` / `manifest.json` → `0.5.1`，`depth_level` `basic` → `production`；`dist/runtime-python-0.5.1.tar.gz` sha256 `651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439`、**1,606,393 B**；工作树两次打包 + `git archive HEAD` 干净树一次，**三次 sha 完全一致**。
4. **提交**：`76ac4c16a28acec87dd4567601e7cdc414aa8c79`（20 files, +1480/−19），提交后工作树干净（`bin/`、`dist/` 按 `.gitignore` 排除）；未 push（任务禁 push）。
5. 新用例**暴露并修复 2 处真实缺陷**（见 §4）：并发 `guard.add` 丢更新 / `rename apps.json.tmp` ENOENT；`venv.create` 默认路径软链逃逸。
6. **未做项**：索引仓未同步（硬约束）、venv/pip 120s 超时未真等、跨仓 `presets-check` 未跑（见 §5）。

## 1. 命令与退出码（原文）

环境（每次调用一致）：

```bash
export GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-rp GOTMPDIR=/tmp/gotmp-rp
mkdir -p "$GOCACHE" "$GOTMPDIR"
```

| # | 命令（在 `kore-plugin-runtime-python` 内） | 退出码 / 关键输出 |
| --- | --- | --- |
| 1 | `gofmt -l .` | 0（无输出；`make check` 打印 `gofmt: clean`） |
| 2 | `go vet ./...` | 0（`make check` 内真跑） |
| 3 | `go test -count=1 -timeout 300s ./...` | **0**；5 包 ok：main 0.639s / internal/pyop 0.665s / tests/boundary 5.185s / tests/e2e 0.891s / tests/fault 0.010s |
| 4 | `CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...` | **0**；6.217s；零 `WARNING: DATA RACE` |
| 5 | `make check`（gofmt → vet → test → race 段） | **0**（race 段即 #4，输出 `[RUN ] race: ...` + boundary ok） |
| 6 | `make dist`（连跑 2 次） | 0 / 0；两次 sha 均 `651eeb36…b01439`，`size_bytes=1606393 实际=1606393` |
| 7 | `git archive HEAD \| tar -x -C <临时目录> && make dist`（干净树复现） | 0；sha 同为 `651eeb36…b01439`，size 同 1,606,393 |
| 8 | `tar -xzf dist/… -C <tmp> && sha256sum -c SHA256SUMS` | **0**；`info.json: OK` / `bin/runtime-python: OK` |
| 9 | `tar -xOzf dist/… info.json` | version=`0.5.1`、depth_level=`production`、size_bytes=`1606393` |
| 10 | `go test -count=1 -run TestVenvCreateZeroParam -v ./internal/pyop/` | **0**；`--- PASS: TestVenvCreateZeroParam` |
| 11 | `git commit -s -m … -- <20 精确路径>` + `git show --stat` | 0；20 files changed, 1480 insertions(+), 19 deletions(-) |

`dist` 包成员：`info.json` / `bin/runtime-python` / `SHA256SUMS`；`SHA256SUMS` 内 `info.json 55adec23…`、`bin/runtime-python 27bd8cb5…`（解包后校验 OK）。

## 2. 用例清单（19 Test / 55 子例）

| 文件 | Test 数 | 子例 | 覆盖 | 关键断言（全部真实执行） |
| --- | ---: | ---: | --- | --- |
| `helper_test.go` | —（TestMain + 基础设施） | — | — | 一次性构建真实插件二进制（`CGO_ENABLED=0` + `GOWORK=off` + trimpath）供权限用例验退出码；假执行面 `fakeRuntime` / `fakeExt`；`runConcurrently` 同闸门并发；包级清理不留临时产物 |
| `invalid_input_test.go` | 4 | 50 + 0 | 异常输入 | 非对象载荷 / `null` / 标量 / 尾随内容 / 未知字段 / 必填缺失 / 注入式包名（空格、分号、`--user`）/ 越权与穿越 root → 明确 `E_INVALID` + **nil 结果** + ≥8 字文案；20 个声明方法全部可分发（非 `E_NOTFOUND`）、未声明方法 `E_NOTFOUND`；零参数读方法空状态形状（空数组 + count=0 + hint）；`info.json`/`manifest.json`/`CHANGELOG` 版本三处一致 + production 必须有 `tests/fault/` 与 `tests/boundary/` |
| `permission_test.go` | 5 | 0 | 权限不足 | 真实 `chmod 000`：root 父目录不可搜索 → `projects` / `doctor` / `guard.add` 均 `E_INVALID` 且指明 root + `permission denied`；项目目录不可读 → 跳过 + `目录不可读` 告警、其余项目照常；清单不可读 → `读取 pyproject.toml 失败` 告警；venv 根不可读 → `E_INTERNAL`（不静默空列表）；UDS 目录不可搜索 → 二进制 **exit 1** + stderr `连接主壳 socket` |
| `resource_test.go` | 6 | 5 | 资源耗尽 | 真实 300 KB pip 输出 → 64 KiB 首尾截断（`HEAD-MARK-` / `-TAIL-MARK` 保留、`truncated=true`、长度 ≤ 上限+128、含截断标记）；真实 5s `CommandTimeout`（sleep 6 的慢解释器被跳过 + 快解释器在结果 + 实测耗时 ≥4s）；扫描 240 目录 → `扫描条目达到上限 200` 告警；>64 KiB 清单 → 跳过告警；路径逃逸 5 子例（白名单外 venv / `<state>/venvs` 软链 / 扩展前缀软链 / 白名单外 pip venv / 守护目录软链）全部 `E_INVALID`；120s 超时映射 `E_UPSTREAM` + 常量上界 |
| `concurrency_test.go` | 4 | 0 | 并发 | 6 goroutine × 4 轮并发**真实子进程**探测 → 结果逐字节一致且含假宿主 3.98.0；8 × 6 并发扫描 → 3 项目、零告警、排序稳定；12 并发 `guard.add` → 最终 12 条 + `apps.json` 落盘 12 条（`-race` 下验证）；4 × 2 并发 `pip.install` 洪泛 → 各自截断、首尾标记完整不串扰 |

`go test -v ./tests/boundary/`：`=== RUN` 74 行、`--- PASS` 19（顶层）、`--- FAIL` 0。

## 3. 元数据 / 产物

| 项 | 值 |
| --- | --- |
| `info.json.version` | `0.5.0` → **`0.5.1`** |
| `info.json.depth_level` | `basic` → **`production`** |
| `info.json.size_bytes` | `1606034` → **`1606393`**（`make dist` 迭代回填，与实测包体一致） |
| `manifest.json.version` | **`0.5.1`**（id / protocol / requires_kore / capabilities 与 info 一致，`make dist` 内置一致性检查通过） |
| `CHANGELOG.md` | 追加 `## [0.5.1] - 2026-11-30`：Added（边界集 + 元数据一致性用例）/ Changed（深度 + 版本）/ 修复（§4 两缺陷）/ 边界（120s 超时只做映射） |
| 文档同步（G-06） | README（深度、`method_capabilities` 17→20、dist 引用 0.5.1）、CONTRIBUTING、`docs/DETAIL.*` 7 语言深度等级同步 |
| dist | `dist/runtime-python-0.5.1.tar.gz`，**1,606,393 B**，sha256 `651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439` |
| 提交 | `76ac4c16a28acec87dd4567601e7cdc414aa8c79` `[agent:rp-prod] test(boundary): 补齐四类边界用例并升 production 0.5.1` |

## 4. 用例暴露并修复的真实缺陷（含实现改动）

| # | 缺陷（边界用例实测复现） | 修复 | 锁定用例 |
| --- | --- | --- | --- |
| 1 | `Call` 每次请求新建 `Guard`，`Guard.mu` 保护不到「读注册表 → 改 → 原子写」：并发 `guard.add` 出现**丢更新**与 `rename …/apps.json.tmp …: no such file or directory`（12 路并发实测 6 路 `E_INTERNAL`） | `internal/pyop/call.go`：按状态根缓存**共享 Guard**（进程级单例），互斥锁覆盖并发写 | `TestConcurrentGuardAddNoLostUpdate`（12 并发 → 12 条 + apps.json 12 条） |
| 2 | `venv.create` 的 **默认 path 分支**（空 `path`）直接返回 `<state>/venvs/venv`，跳过 `ensureRealWithinRoots`：`<state>/venvs` 被换成指向状态目录外的软链时，真实 `python3 -m venv` 会把 venv **建到状态目录之外**（实测 1.29s 成功越界） | `internal/pyop/venv.go`：默认分支补真实层软链校验（状态根尚不存在时跳过，兼容首次创建） | `TestPathEscapeRejected/venv-create-symlink-escape` |

两处修复均在本次提交内，回归：`go test ./...` 与 `-race` 全绿。

## 5. 诚实边界（未做 / 不成立项）

1. **索引仓未同步**：`kore-plugins/index/plugins.json` 仍是 `version 0.5.0` / `depth_level basic` / 旧 sha（本卡硬约束「不碰索引仓」）。后续索引同步卡需更新 index/versions.lock/presets/market；在此之前 `make presets-check`（G-18）会按「索引 basic vs 仓库 production 新增不一致」FAIL（`scripts/depth-level-pending.txt` 已清空，无存量豁免）。本卡未跑 `presets-check`（跨 15 仓且索引未同步必红）。
2. **venv/pip 120s 超时未真等**（会击穿判据① 单仓 120s 门禁预算）：只断言哨兵错误映射 `E_UPSTREAM` + 上限文案 + 常量上界；**真实超时证据**是 5s `CommandTimeout`（慢解释器被跳过，实测等待 ≥4s）。
3. **权限用例在 root 身份下自动 skip**（DAC 权限位对 root 无效）；本机 `id -u`=1000，实际全部真跑。
4. **并发面**：版本探测 / 项目扫描 / pip 子进程 / `guard.add` 做真并发；`guard.start/stop/restart` 未做并发（会真起宿主进程；生产 `serve.go` 单连接串行读帧）。
5. **未 push**（任务禁 push）；未跑 kore 仓 `make check` / `make presets-check` / 跨仓变更集登记（G-15）——按任务卡写域留给 lead / 后续卡。
6. **dist 复现范围**：同一工作树两次 + `git archive HEAD` 干净树一次，三次 sha 一致；未在另一台机器 / 另一 umask 下复验。
7. 新增的共享 Guard 是进程级缓存：同一进程若用不同 `BinResolver` 指向同一 state 根，resolver 以首次构造为准（生产恒为真实 `Runtime`；`WithGuard` 注入路径不受影响）。

## 6. 关键文件（相对 `kore-plugin-runtime-python`）

- `tests/boundary/helper_test.go`、`invalid_input_test.go`、`permission_test.go`、`resource_test.go`、`concurrency_test.go`
- `internal/pyop/call.go`、`internal/pyop/venv.go`、`internal/pyop/zeroparam_test.go`（**吸收前人未提交**的 G-33 A1 零参数用例，已复核断言真实并随本卡提交）
- `info.json`、`manifest.json`、`CHANGELOG.md`、`README.md`、`CONTRIBUTING.md`、`docs/DETAIL.*.md`

## 7. 复跑方法

```bash
cd kore-plugin-runtime-python
export GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-rp GOTMPDIR=/tmp/gotmp-rp
mkdir -p "$GOCACHE" "$GOTMPDIR"
go test -count=1 -timeout 300s ./...
make check    # gofmt → vet → test → CGO_ENABLED=1 -race ./tests/boundary/...
make dist && sha256sum dist/runtime-python-0.5.1.tar.gz
# 期望 sha256=651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439
```
