# repo-prep · 三仓「基础级升生产级」收尾验收报告

- 任务卡：task-4（implementer: `repo-prep`）
- 时间：2026-11-30
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`
- 范围：`kore-plugin-dns`、`kore-plugin-container`、`kore-plugin-db-postgres`（三仓各自独立 git 仓库，分支均为 `develop`）
- 明确未触碰：`kore-plugins/`（索引收录由另一张卡负责）、`kore/docs/`、其它插件仓

## 0. 执行环境（三仓统一）

```bash
mkdir -p /tmp/gotmp-repoprep
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-repoprep
export GOTMPDIR=/tmp/gotmp-repoprep
export GOWORK=off
```

判据：只认命令 + 退出码 + 关键输出；未跑的命令不写成通过。

## 1. kore-plugin-dns（0.5.3 basic → 0.5.4 production）

### 1.1 改动摘要

- 基线 HEAD：`597ac30`（merge: main into develop）
- `info.json`：`version 0.5.3 → 0.5.4`，`depth_level basic → production`，`size_bytes 2973705 → 2972423`（`make dist` 按设计回填包体大小）
- `manifest.json`：`version 0.5.3 → 0.5.4`（与 `info.json` 一致）
- `CHANGELOG.md`：新增 `0.5.4 — 2026-11-30` 条目（新增边界用例 / depth_level 变更 / patch bump 理由）
- `tests/boundary/`：5 个新文件、共 802 行（原为未跟踪）

| 文件 | 行数 | 覆盖类别 | 关键断言 |
| --- | ---: | --- | --- |
| `tests/boundary/helper_test.go` | 216 | 公共设施 | 内存 `fakeHost` 实现 `dnsop.Host`（Run/RunInput/ReadFile/ListDir/LookPath/Sockets）+ bind9 区域夹具 + 精确错误码断言助手；不触真实文件系统 / 命令 / 网络 |
| `tests/boundary/concurrency_test.go` | 149 | 并发 | `t.Parallel` + `go func` + `sync.WaitGroup`：12 goroutine 并发读同一区域结果一致；24 goroutine 并发非法查询全部 `E_INVALID` 且宿主零触达；3 个 `t.Parallel` 子用例压白名单/类型/长度 |
| `tests/boundary/invalid_input_test.go` | 193 | 异常输入 | 方法名域 6 例 `E_NOTFOUND`；params 非对象/字段类型 6 例；查询名 253/63 边界放行、255/64/空标签/控制字符/路径穿越 11 例拒绝；类型白名单 12 放行 + 6 拒绝；`records` 区域名 6 例；写入参数 12 子用例；`reload` 未声明字段 fail-closed 并点名 `engine` |
| `tests/boundary/permission_test.go` | 122 | 权限 | 只读白名单 7 例放行、8 例拒绝（`/etc/shadow`、`../` 逃逸、前缀伪装 `/etc/bindx`、白名单内互跳）；TSIG 密钥路径 3 放行 / 6 拒绝；配置读不到与区域文件读不到两处均断言 `E_NEED_ROOT` + 路径/hint |
| `tests/boundary/resource_test.go` | 122 | 资源耗尽 | 单区域 520 条截断到 `MaxRecords=500` 且 `Truncated=true`；60 个 dnsmasq 片段扫描路径截断到 50、声明数仍 60；TTL 86400 放行 / 86401 拒绝；TXT 255 字节放行 / 256 拒绝；区域名 253 放行 / 254 拒绝 |

- 审计结论：非空壳。19 个顶层 `Test` + 15 个子用例，0 个 `t.Skip`，每个用例均含具体 `t.Fatalf` 断言；四类证据（并发/异常输入/权限/资源）齐备；被调符号（`dnsop.Detector`、`ValidateReadPath`、`MaxRecords`、`CodeNeedRoot` 等）在 `internal/dnsop/` 中真实存在。
- 吸收来源：上述 `info.json` / `manifest.json` / `CHANGELOG.md` 的 `M` 与 `tests/boundary/` 的 `??` 均为 `[agent:basic-to-prod]` 的未提交在途改动；提交信息已注明「吸收 [agent:basic-to-prod] 未提交在途改动」。

### 1.2 命令与退出码

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 ./tests/boundary/` | 0 | `ok .../tests/boundary 0.005s` |
| `go test -count=1 ./...` | 0 | 5 个测试包 ok + `internal/plugincfg` 无测试文件（`tests/fault` 2.827s、`tests/live` 0.983s） |
| `go test -count=1 -v ./tests/boundary/` | 0 | 19 个顶层用例 PASS、0 SKIP（含 12 个写入参数子用例 + 3 个并发子用例） |
| `gofmt -l .` | 0 | 无输出（干净） |
| `go vet ./...` | 0 | 无输出 |
| `make race`（`CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...`） | 0 | `ok .../tests/boundary 1.027s`，零 DATA RACE |
| `make dist`（第一次） | 0 | `打包完成: dist/dns-0.5.4.tar.gz sha256=027c8072… size_bytes=2972423 实际=2972424` |
| `make dist`（第二次，复现校验） | 0 | 同 sha、同 size；`git status --short` 干净 |

### 1.3 dist 产物

| 字段 | 值 |
| --- | --- |
| 包路径 | `dist/dns-0.5.4.tar.gz` |
| sha256 | `027c80727e4858c0d9eaee054bcad6c846161663345f94cf50175a20faa98602` |
| 包体大小 | `2972424` 字节 |
| 包内 `size_bytes` | `2972423`（与包体差 1 字节，在 Makefile 设计的 ±2 收敛窗口内） |
| `tar tzf` 条目 | `info.json`、`bin/`、`bin/dns`、`SHA256SUMS`（仅此四项） |
| 包内 `info.json` | `version=0.5.4`、`depth_level=production`、`size_bytes=2972423` |
| `.sha256` 校验 | `sha256sum dist/dns-0.5.4.tar.gz` 与 `.sha256` 首字段一致 |
| 复现性 | 连续两次 `make dist` sha 相同；包体被 `.gitignore` 的 `dist/` 忽略，未提交 |

### 1.4 提交

- `69cd03b23f17666887811b1b062ba1c335d1c1ed` — `[agent:repo-prep] test(dns): 升 production 0.5.4 — 补边界用例（吸收 [agent:basic-to-prod] 未提交在途改动）`
- `git show --stat`：8 files changed, 820 insertions(+), 4 deletions(-)；5 个 boundary 文件均以 create 记录；无夹带其它文件
- 提交方式：精确 `git add info.json manifest.json CHANGELOG.md tests/boundary/` 后立即 `git commit -s -m "..." -- <同四路径>`（未跟踪目录无法被 `commit --` 直接带入，按 AGENTS §3② 两步纪律执行并即时核对）
- 提交后 `git status --short`：空

### 1.5 残余风险

1. **README 版本漂移（WARN，非阻断）**：`README.md:204` 与 `README.md:273` 仍写 `dist/dns-0.5.2.tar.gz`，`info.json.version=0.5.4`；`store-check` 报 `README_VERSION_DRIFT dns info=0.5.4 readme=0.5.2`。同类漂移在 15+ 插件仓普遍存在，判据本身为 WARN；建议由文档/发版卡统一同步，本卡未扩大写域。
2. **索引尚未收录 0.5.4**：`kore-plugins` 由另一张卡负责；收录时必须使用 sha256 `027c8072…`，不要用 `size_bytes` 做精确等值（包内声明值与包体实际差 1 字节，属设计允许）。
3. **边界测试是内存假宿主**：不覆盖真实 bind9 / nsupdate 系统调用面；该面由 `tests/fault`（2.827s）与 `tests/live`（0.983s）覆盖，本轮已真跑通过。
4. **包体未入库**：`dist/` 被 `.gitignore` 忽略，属既定策略；索引卡需从本报告或本地重建获取 sha。

## 2. kore-plugin-container（zeroparam_test.go）

### 2.1 改动摘要

- 基线 HEAD：`2b96840`（`[agent:basic-to-prod] test(container): 升 production — 补边界用例 + bump 0.6.2`）
- 新增 `zeroparam_test.go`（101 行，原未跟踪）：G-33 判据 A1（写操作零参数不得返回 `E_INVALID`）的 in-process 回归。
- 断言真实性：
  - `recordingStartExecutor` 包装既有 `fakeExecutor`，记录执行面收到的 `Start(id)`；
  - `dispatch(container.start, {"id":"web"})` 后断言执行面收到 1 次 `Start` 且目标为 `Resolve` 解析出的 ID（证明未被参数校验挡回后假成功）；
  - 断言响应非 `E_INVALID`、无错误；
  - 断言结果为 `ActionResult{id, action:"start", ok:true}`。
- 与既有用例的关系（非重复）：`tests/boundary/invalid_input_test.go:159` 仅 `callOK` 断言 start 不报错，未证明执行面被触达；`internal/containerop/call_test.go:225` 的 `TestStartNeedsNoConfirm` 是 call 层用例。新用例补的是「dispatch → Resolve → Start → 结构化结果」整链证据，保留。
- 全程 in-process：不连 docker daemon、不执行命令、不读写宿主文件、不需要 root（G-29）。

### 2.2 命令与退出码

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 -run '^TestStartZeroParamUsesFakeExecutor$' -v .` | 0 | `--- PASS: TestStartZeroParamUsesFakeExecutor (0.00s)` |
| `go test -count=1 ./...` | 0 | 5 个测试包 ok + `internal/plugincfg` 无测试文件（根包 0.029s） |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...` | 0 | 无输出 |

### 2.3 提交

- `7bc61e1a084e2f440d8ec21c35d6ea6920da7ca3` — `[agent:repo-prep] test(container): 补 container.start 零参数写回归（G-33 A1）`
- `git show --stat`：1 file changed, 101 insertions(+)；提交后 `git status --short` 为空。

### 2.4 残余风险

1. `fakeExecutor` 是 in-process 替身，不验证真实 docker 行为（真实面由 `tests/e2e` 覆盖）。
2. A1 只证明 `container.start` 一个写方法；其余写方法（stop/restart/pull/rmi/update/exec）因目标不可约，空参返回 `E_INVALID` 是正确护栏（用例注释已写明，不伪造零参数成功）。
3. `README.md:174/201` 存在 `0.6.0` vs `0.6.2` 的既有 README_VERSION_DRIFT（WARN，与本卡改动无关）。

## 3. kore-plugin-db-postgres（zeroparam_test.go）

### 3.1 改动摘要

- 基线 HEAD：`ba181d7`（`[agent:basic-to-prod] test(db-postgres): 升 production — 补边界用例 + bump 0.6.1`）
- 新增 `zeroparam_test.go`（95 行，原未跟踪）：G-33 判据 A1 的 in-process 回归，覆盖 `db-postgres.config.set` 与别名 `config.set` 两条路径。
- 断言真实性：
  - `dispatch(config.set, {"values":{}})` 返回非 `E_INVALID` 且无错误；
  - 结果 `plugincfg.SetResult` 满足 `saved=true` / `applied=true`；
  - 证明执行面真的落盘：隔离 `KORE_STATE_DIR` 下 `config.json` 存在、权限 `0600`、内容可被 `strictDecode` 解析且保留默认连接参数（host/port/user/passwordEnv）；
  - 内存态 `cfg.source` 从 `default` 切到 `file`。
- 与既有用例的关系（非重复）：仓内无 `config.set` 零参数单测；`tests/e2e/*` 只用显式 `setParams` 做端到端，不覆盖空 patch 语义。保留。
- 全程 in-process：`testConfig(t)` 用 `t.TempDir()` 隔离，不连 PostgreSQL、不执行 psql/docker、不联网、不需要 root。

### 3.2 命令与退出码

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go test -count=1 -run '^TestConfigSetZeroParamWrite$' -v .` | 0 | `--- PASS: TestConfigSetZeroParamWrite (0.01s)`；两个子用例均 PASS |
| `go test -count=1 ./...` | 0 | 6 包全 ok（`tests/fault` 2.026s） |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...` | 0 | 无输出 |

### 3.3 提交

- `d41485dfaf6256ac30cae0325e8b383b1a8aca20` — `[agent:repo-prep] test(db-postgres): 补 config.set 零参数写回归（G-33 A1）`
- `git show --stat`：1 file changed, 95 insertions(+)；提交后 `git status --short` 为空。

### 3.4 残余风险

1. 零 patch 的 `config.set` 仍会执行一次原子写盘（设计即幂等写，不是空操作）；用例已用文件存在 + 0600 + 默认值保留证明写路径真实。
2. `README.md:148` 存在 `0.4.0` vs `0.6.1` 的既有 README_VERSION_DRIFT（WARN，与本卡改动无关）。

## 4. 跨仓校验

| 命令（在 `kore` 仓） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `bash scripts/store-check.sh` | 0 | `store-check: 24 pass, 0 fail, 33 warn`；三仓均 `[OK]` 三件套 + 14 字段；dns/container/db-postgres 的 README drift 均为 WARN |

## 5. 未做项与原因

1. **未改 `kore-plugins/`**：任务卡明确索引收录由另一张卡负责。
2. **未动 `kore/docs/`**：任务卡硬约束。
3. **未提交本报告到 kore 仓**：任务卡只要求产出文件；`kore` 工作区当前有其它 agent 的大量未提交 `docs/*` 修改与 `.agents/verify/*` 产物，本报告按同目录既有惯例留为未跟踪文件，由 lead 验收/归档。
4. **未 push**：任务卡禁止 push；三仓提交均在本地 `develop`。
5. **未跑 `kore` 的 21 段 `make check`**：其跨仓/索引/预设段超出本卡三仓收尾范围；三插件仓的 gofmt / vet / test（dns 另含 `-race`）已逐项真跑。

## 6. 一句话结论

三仓均达可发布状态：dns 0.5.4 production 边界用例 802 行 / 19 用例全绿（含 `-race` 零竞争），dist `027c8072…` 两次打包同 sha；container / db-postgres 的 G-33 A1 零参数回归用例断言真实、全量测试 exit 0，分别提交 `7bc61e1` / `d41485d`。唯一非阻断遗留是 README 版本漂移（WARN）与索引尚未收录（另一张卡）。
