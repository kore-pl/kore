# panel-desktop G-20 缺口修复报告（fix-panel-g20-desktop）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁第15段 G-20 修复

- 执行者：`fix-panel-g20`；依据 [gate-full.md §3.1②](gate-full.md)、[kore/AGENTS.md §2 G-20](../../../AGENTS.md)、[.agents/QUALITY-GATES.md §8](../../QUALITY-GATES.md)、[scripts/presets-check.sh](../../../scripts/presets-check.sh)。
- 口径：**不改判据、不放宽门禁**；保留 `info.json.depth_level=production`，不降 `basic`、不重签索引、不 bump 版本、不重建 dist；仅新增真实最小 `tests/fault/` 与 `tests/boundary/` 用例。

## 1. 提交与写域

| 项 | 值 |
| --- | --- |
| 仓库 | `kore-plugin-panel-desktop` |
| 提交 | `c64b20c` `[agent:fix-panel-g20] test(panel-desktop): 补 G-20 fault/boundary 用例`（`-s` DCO，未 push） |
| 改动 | 仅 `tests/boundary/*.go`（7 文件）+ `tests/fault/*.go`（5 文件），12 文件 / 1802 行 |
| 未改动 | `info.json` / `manifest.json` / `CHANGELOG.md` / `dist/` / `go.mod` / `Makefile` / 索引 / kore 主仓 / 运行态 |
| dist sha | `dist/panel-desktop-0.1.1.tar.gz.sha256` 与已发布索引一致，未重建、未变 |

## 2. 用例覆盖

全部用例为**黑盒真进程**：`TestMain` 从当前源码构建真二进制，走真实 UDS + `kore.plugin.v1` 帧协议，不 mock、不恒真断言。

### 2.1 tests/boundary/（9 个顶层用例 + 13 个子用例 = 22 例，全部 PASS）

| 文件 | 用例 | 断言要点 |
| --- | --- | --- |
| `info_contract_test.go` | `TestBoundaryInfoJSONContract` | `info.json` 契约形状：`id/version=0.1.1/protocol/depth_level=production`；`requires_kore` 精确 `>=0.1.20 <0.3.0`（接受 0.2.0、拒绝 0.3.0）；`capabilities` 仅 `["panel-desktop:ui"]`（不含 `system:`/`net:`/`proc:` 或 `panel-web:`）；`manifest.json` 五握手键一致；真实 `kore.hello` 参数一致且带审计令牌；`triggers` 含 `client.info` 共 7 个方法与方法面逐条可调用 |
| `invalid_input_test.go`（异常输入） | `TestBoundaryConfigSetZeroParams` | 写方法零参数 `""`/`null`/`{}` 走默认偏好（含 `servers=[]`）、不返回 `E_INVALID`、空对象不覆盖已有偏好；未知方法 `E_NOTFOUND` |
| `invalid_input_test.go`（异常输入） | `TestBoundaryConfigSetInvalidShape` | 数组 / 裸字符串 / `theme` 类型错 / 未知 `theme`、`density`、`default_page` / 不支持页 `sites` / 登录活动 `login` / 未知字段 `password`、`token` / `servers` 带口令、非 http、重复 id 共 13 子用例均回 `E_INVALID` + 可读中文提示；错误响应不携带 result；偏好文件不被污染、无 `.tmp` 残留 |
| `result_invariants_test.go` | `TestBoundaryResultInvariants` | `manifest`/`tokens`/`messages`/`health`/`client.info` 返回 `ui_contract=panel.ui.v1`、`api_contract=kore.http.v1`；`tokens_hash`/`messages_hash`/`ia_hash`/`unsupported_hash` 等于内嵌契约原始字节 sha256；页面按 order、文案按 key 升序；桌面支持页与 `unsupported` 不冲突且原因/人话/Web 路径齐备；`client.info` 含 `requires_kore=<0.3.0`、`channel=stable`、`artifacts` 非空数组形态（当前空表）；`health.data_dir_ready` 如实；响应与 stderr 不含 `KORE_PLUGIN_TOKEN` 或凭据字段，不回显数据目录路径 |
| `concurrency_test.go`（并发） | `TestBoundaryConcurrencyParallelInstances` | `t.Parallel` + `go func` + `sync.WaitGroup/Mutex`；6 个 `-race` 插桩真进程 × 每实例 8 轮交替写偏好 + 读 health；断言无状态串扰、无 `DATA RACE`、无 `.tmp` 残留、优雅退出 |
| `permission_test.go`（权限） | `TestBoundaryPermissionReadOnlyDataDir` | `KORE_PLUGIN_DATA` chmod 0500 → `E_INTERNAL` + 可操作文案、既有偏好不破坏、进程仍服务 `kore.ping`、权限恢复后可写（root 时显式 Skip 说明 DAC 不可造） |
| `permission_test.go`（权限） | `TestBoundaryPermissionMissingDataDir` | 未注入 `KORE_PLUGIN_DATA` → `config.get`/`config.set` 回 `E_UNSUPPORTED` + 可操作提示，`health.data_dir_ready=false`，不落宿主路径 |
| `exhaust_test.go`（资源耗尽） | `TestBoundaryExhaustDataDirNotDirectory` | 数据目录指向普通文件 → `E_INTERNAL`、占位文件内容未变、`health.data_dir_ready=false` |
| `exhaust_test.go`（资源耗尽） | `TestBoundaryExhaustAddressSpace` | `ulimit -v 32768`（地址空间耗尽）→ 预算内失败退出、不静默成功；对照组正常握手 |

G-20 判据①静态面：四类覆盖（异常输入 / 并发 / 权限 / 资源耗尽）全命中；并发证据 `t.Parallel` / `go func` / `sync.` 全命中。

### 2.2 tests/fault/（4 个顶层用例，默认 skip 路径）

| 文件 | 用例 | 注入与失败可见性 |
| --- | --- | --- |
| `kill_test.go` | `TestFaultKill` | 真实 `SIGKILL` 插件进程 → 信号终止（-1/137）、UDS 读不到响应帧 → `E_UPSTREAM` 语义；对照组证明二进制健康 |
| `timeout_test.go` | `TestFaultTimeout` | 内核接受连接不回 `kore.hello` → 2s 握手预算内退出码 1，不挂起、不静默成功 |
| `diskfull_test.go` | `TestFaultDiskFullReadOnlyDataDir` | 只读数据目录（真实 EACCES 写失败物理旁证，非 ENOSPC；按 G-20 磁盘写失败计入）→ `config.set` 回 `E_INTERNAL`、无 `config.json` 半写、进程仍可优雅 shutdown |
| `cgroup_test.go` | `TestFaultCgroupMemoryLimit` | `ulimit -v 32 MiB`（等价 cgroup 内存超限的进程侧表现，不写 `/sys/fs/cgroup`）→ 预算内失败退出、不静默成功；对照组正常 |

四类取证面（kill / 超时 / 磁盘满 / cgroup 超限）全命中；无合成注入标识命中，未登记 `fault-synthetic-pending.txt`。按 [kore/AGENTS.md §4](../../../AGENTS.md) 串行纪律，四类均由 `KORE_REAL_FAULT=1` 门控并打印显式 `[SKIP]` 原因，**本轮未设置 `KORE_REAL_FAULT=1`、未直跑串行真故障入口**，不产生 OOM。

## 3. VM 验证证据

照 [vm-prep.log](../../0017-r5-fix-reverify/evidence/ubuntu-noble/vm-prep.log) 流程与 `panel-web` 共用一次性 Ubuntu 24.04.5 LTS VM `kore-pg20`（4 vCPU / 4 GiB，base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay，cloud-localds NoCloud seed + 一次性 ed25519 key）；VM 内装 Go 1.26.8 / make 4.3 / gcc 13.3.0；`GOPROXY=https://goproxy.cn,direct`（探测 http=200 / 0.024s）。仓库外临时 modfile `/tmp/panel-desktop.mod`（追加 `replace github.com/pengtang1024/kore/pkg/pluginapi => /home/kore/work/kore/pkg/pluginapi`）仅 VM 内使用、不入库。

| 命令（VM 内 `/home/kore/work/kore-plugin-panel-desktop`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `gofmt -l .` | 0 | 空 |
| `GOFLAGS=-modfile=/tmp/panel-desktop.mod GOWORK=off go vet ./...` | 0 | 无输出 |
| `GOFLAGS=-modfile=/tmp/panel-desktop.mod GOWORK=off go test ./tests/boundary/... ./tests/fault/... -count=1` | 0 | `ok .../tests/boundary 2.497s`；`ok .../tests/fault 0.140s` |
| `GOFLAGS=-modfile=/tmp/panel-desktop.mod GOWORK=off go test ./... -count=1` | 0 | 3 包全 `ok` |
| `GOFLAGS=-modfile=/tmp/panel-desktop.mod make check` | 0 | `gofmt: clean`；`go vet ./...`；`go test -timeout 200s ./...` 3 包全 `ok`；`[RUN ] race: CGO_ENABLED=1 go test -race ... ./tests/boundary/...` → `ok 2.456s` |

`go test -v`：boundary 9 顶层 + 13 子用例全 PASS；fault 4 用例按默认 skip 路径打印 `[SKIP]`。

VM 清理：`virsh destroy kore-pg20` exit 0、`virsh undefine kore-pg20 --remove-all-storage` exit 0（删除 `hda` qcow2 与 `hdb` seed.iso）、`/mnt/data/vm/kore-pg20-seed.iso` 与本地一次性 key/seed/tarball 已删除；未碰在跑 VM。

## 4. 未验证项

- `KORE_REAL_FAULT=1` 真实故障注入未跑（按 §4 串行纪律，本轮仅新增测试，默认 skip 路径）；
- `make check` 全量 21 段（kore 主仓）未在本任务内重跑，需由 lead 统一验收第 15 段 `presets-check` 由 3 FAIL 收敛。
