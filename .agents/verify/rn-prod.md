# runtime-node 0.4.2 · 边界用例与 production 升级验收（task-6）

> 执行者：implementer `rn-prod`｜日期：2026-11-30｜仓库：`kore-plugin-runtime-node`（独立 git 仓）
> 结论：**PASS（候选完成）** —— 判据① 四类边界用例齐备并真跑，`info.json` / `manifest.json` 升至 0.4.2 + `production`，`make check` 与 `make dist` 均 exit 0，提交 `9b44aa9`，dist 可复现。

## 1. 交付摘要

| 项 | 值 |
| --- | --- |
| 提交 | `9b44aa9336774d2e5acadb219bc3d32a28a5004f`（`[agent:rn-prod] test(runtime-node): 补边界用例并升 production 0.4.2`） |
| 版本 | `info.json` / `manifest.json` = **0.4.2**（同步字段 id / version / protocol / requires_kore / capabilities 一致） |
| 深度等级 | `depth_level`: `basic` → **`production`** |
| 边界用例 | **22 个测试函数 / 221 个子用例 / 243 次 RUN**（`tests/boundary/` 5 个文件：helper + 四类） |
| dist | `dist/runtime-node-0.4.2.tar.gz`，**sha256 `75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5`**，**size 1,574,105 B** |
| 包内成员 | `info.json`、`bin/runtime-node`、`SHA256SUMS`（无根 `./`、无多余文件） |
| 工作区 | 提交后 `git status --short` = 0 行（干净树复跑 dist 后仍 0 行） |

## 2. 命令与退出码（本机 Linux，uid=1000）

环境变量（按任务卡）：

```text
export GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-rn GOTMPDIR=/tmp/gotmp-rn
```

### 2.1 全量测试（任务卡硬门禁）

```text
$ go test -count=1 ./...
ok  	github.com/pengtang1024/kore-plugin-runtime-node	0.695s
ok  	github.com/pengtang1024/kore-plugin-runtime-node/internal/nodeop	0.647s
ok  	github.com/pengtang1024/kore-plugin-runtime-node/tests/boundary	5.037s
ok  	github.com/pengtang1024/kore-plugin-runtime-node/tests/e2e	3.128s
ok  	github.com/pengtang1024/kore-plugin-runtime-node/tests/fault	1.843s
exit=0
```

boundary 真跑（非 SKIP、非空包），含 22 个测试函数全部 PASS（`go test -v`：`--- PASS` 22 条，`=== RUN` 243 条 = 22 顶层 + 221 子用例）。

### 2.2 仓库门禁（gofmt → vet → test → race）

```text
$ make check
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...
ok  .../tests/boundary	5.053s（其余 4 包同 2.1）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  	github.com/pengtang1024/kore-plugin-runtime-node/tests/boundary	6.098s
exit=0
```

`-race` 零 `DATA RACE`；`make race` 不再 SKIP（此前本仓无 `tests/boundary/`）。

### 2.3 打包与产物核对

```text
$ make dist
CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w" -o bin/runtime-node .
打包完成: dist/runtime-node-0.4.2.tar.gz sha256=75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5 size_bytes=1574105 实际=1574105
exit=0

$ tar -tzf dist/runtime-node-0.4.2.tar.gz
info.json
bin/
bin/runtime-node
SHA256SUMS

$ tar -xOzf dist/runtime-node-0.4.2.tar.gz info.json | python3 -c ...
{'id': 'runtime-node', 'version': '0.4.2', 'depth_level': 'production', 'entry': 'bin/runtime-node', 'size_bytes': 1574105}

$ sha256sum dist/runtime-node-0.4.2.tar.gz
75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5  dist/runtime-node-0.4.2.tar.gz
$ stat -c '%s' dist/runtime-node-0.4.2.tar.gz
1574105
$ (cd dist && sha256sum -c runtime-node-0.4.2.tar.gz.sha256)
runtime-node-0.4.2.tar.gz: OK
```

复现：提交后在干净树（`git status --short` 0 行）**再次 `make dist`**，前后 sha 同为 `75f31b39…62f5`，`REPRODUCIBLE=yes`，且 `info.json` 的 `size_bytes` 固定点未被改写（工作区仍 0 行）。

## 3. 用例清单（tests/boundary/）

测试口径：`tests/boundary` 在 module 内，直接 import `internal/nodeop`，用假宿主（`Executor` / `ExtManager` / `GuardIO` / `BinResolver`）走**真实分发入口 `nodeop.Call`**（二进制 `serve` 循环调用的同一函数），不读真实 PATH、不拉真实子进程、不写宿主目录。所有断言均为行为断言（错误码 + 文案 + 执行面调用次数 + 落盘内容/权限 + 截断字节数 + 耗时），无「只检查不 panic」的空壳。

| 文件 | 类别 | 主要用例与判据 |
| --- | --- | --- |
| `helper_test.go` | 假宿主 | 并发安全假执行面（计数/入参）、假扩展管理面、假 GuardIO（Spawn/Signal/Probe）、假版本解析、JSON/落盘/权限断言工具 |
| `invalid_input_test.go` | 异常输入 | 16 个已声明方法逐一断言落到正确执行面（计数器/入参/落盘）；15 个非声明方法名（空串、裸动词、`runtime-node.`、大小写、域不符、未声明动词、首尾空白）→ `E_NOTFOUND` 且执行面零调用；9 种畸形形状（空载荷/null/数组/标量/多对象/坏 JSON/未知字段）× 16 方法 → `E_INVALID` 且零执行面、零落盘；13 条必填参数缺失（projects root、guard 名称/目录/入口脚本、ext 包列表、info 版本格式、use 未安装版本）→ 字段级文案；未知字段对 16 方法一律拒绝 |
| `permission_test.go` | 权限 / 特权通道拒绝 | root 白名单 8 类越权（`/etc`、`/root`、`/tmp`、`..`、相对路径、首尾空白、NUL、反斜杠）+ doctor 可选 root 同门禁 → 均在触达执行面**之前**拒绝；软链逃逸被 `EvalSymlinks` 二次校验拒绝、同目录真实子目录可通过；入口脚本 `..`/绝对路径/不存在拒绝且不落注册表、不 Spawn；运行中应用拒绝删除（不产生无主进程），停止后可删；隔离扩展前缀软链逃逸拒绝，删除软链后恢复；未安装版本不能钉为默认、缺状态目录 `E_INTERNAL`；状态目录 0555 只读时 `E_INTERNAL`、恢复后成功；apps.json/guard 目录/pin 文件不向 other 开放 |
| `resource_test.go` | 资源上限 | 日志尾部 64 KiB + 500 行双上限、默认 100 行、丢弃被截断首行、末行完整；npm 输出 3×上限 → 首尾保留 + `[输出截断]` + `truncated=true`；单次包数 50 接受 / 51 拒绝、`-g`/`@scope`/空格分号/`../`/空包名拒绝、`chalk==5.0.0` 接受；package.json 恰好 64 KiB 可解析、+1 字节跳过并告警；扫描深度 3 命中 / 深度 4 不命中；目录条目 >200 告警；跳过 `node_modules`/隐藏目录、读取 engines/依赖数/锁文件；守护 32 应用 / 16 参数 / 256 字符边界接受，+1 拒绝；外部命令 5s 硬超时——假 node 先输出 `v99.0.0` 再 `exec /bin/sleep 12`，断言耗时 ∈ [4.5s, 10s) 且 `99.0.0` 未被采信 |
| `concurrency_test.go` | 并发 | 共享 Guard：16 写者 × 2 次 `guard.add` 与 4 读者并发 `guard.list`，终态 32 条、无重复、按名称排序、无 `.tmp`、零 Spawn；原子可见性：写者 200 次替换同一应用声明，4 读者直读 `apps.json`，6047 次观察全部是完整合法 JSON 且 dir ∈ {A,B}；pin 文件：写者交替 100 次 `use`，4 读者并发读，全部为两个合法版本之一，终态=末次写入；32 worker × 25 次只读 `versions` 并发全部成功且 800 次执行面调用计数吻合 |

## 4. 元数据 / 变更记录

- `info.json`：`version` 0.4.1→0.4.2，`depth_level` basic→production，`size_bytes` 由 `make dist` 收敛为 1,574,105（与包体实际字节相等）。
- `manifest.json`：`version` 0.4.2；与 `info.json` 的 `id/version/protocol/requires_kore/capabilities` 五项一致（`make dist` 内置校验通过）。
- `CHANGELOG.md`：新增 `[0.4.2] - 2026-11-30`，写清四类边界用例、吸收 G-33 A1 用例与升 production 理由（0.2.5 因缺 `tests/boundary/` 降级的理由已消除；判据② `tests/fault` 原本已具备）。
- 提交内容：`tests/boundary/`（5 文件）、`internal/nodeop/zeroparam_test.go`（吸收前人未提交的 G-33 A1 用例，内容真实且有断言：零参数 `versions` 到达执行面、不返回 `E_INVALID`、结果透传 fake）、`info.json`、`manifest.json`、`CHANGELOG.md`；`git show --stat` 9 files / +2243 / -4，无夹带。
- 未 push（任务卡明令禁 push）、未 amend/reset、未 `git add .`；提交带 DCO `Signed-off-by`。

## 5. 诚实边界（未做 / 限制）

1. **索引仓未同步**：本轮只改插件仓与本报；`kore-plugins` 的 `plugins.json` / `versions.lock.json` / presets 仍是旧 `0.4.1 + basic`，需索引侧单独同步后商店才会显示新等级（任务卡硬约束：不碰索引仓，故未读也未改）。
2. **测试是 in-process 假宿主，不是黑盒真进程**：与兄弟仓 site 的黑盒口径不同，本仓 boundary 直接走 `nodeop.Call`（真实分发入口）+ 假宿主，以获得确定、可并发的四类断言；协议帧/握手/优雅退出仍由 `tests/e2e/binary_test.go` 覆盖。若验收要求「四类也必须是真二进制黑盒」，需另立套件（本轮未做）。
3. **并发面是库级**：插件 `serve` 为单连接顺序循环，进程内不会真正并发分发；并发用例验证的是共享 `Guard` 的互斥与 `apps.json` / `default-version.json` 的原子写可见性，不是「多连接打一个插件」。
4. **平台**：本轮仅在 Linux（uid=1000）真跑。Windows 下软链/chmod/`/bin/sleep` 用例会 Skip；macOS 未跑。`go test ./...` 在非 Linux 的通过性未验证。
5. **超时用例耗时**：每次约 5s（真实等待 `CommandTimeout`）；`make check` 与 `make race` 各多 ~5s，属预期成本。
6. **dist 复现范围**：只验证了本机同环境「提交后干净树重打 sha 一致」；未做跨机器 / 跨 umask / 跨 tar 版本的位级复现验证。
7. **压力等级**：本会话无失败实验（首次实现后仅修正一处用例状态隔离，非产品失败），按 L0 交付。
