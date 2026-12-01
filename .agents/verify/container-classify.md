# task-141 验收报告：container docker 连接失败分类补齐（0.6.3）

> 执行 agent：`[agent:container-classify]` · 日期：2026-12-01 · 类型：错误分类修正 + 单测 + fault 契约收紧 + 发版
> 写域：`kore-plugin-container/internal/containerop/**`、`info.json`、`manifest.json`、`CHANGELOG.md`、`tests/fault/**`、本报告
> 依据：task-141 执行契约「连接失败族 → `E_UNSUPPORTED` + `docker_missing`；其它仍 `E_UPSTREAM`」、[ADR-0018](../../docs/DECISIONS/0018-privilege-model.md)（docker.sock 无权 → `E_NEED_ROOT`）、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md)（fault 套件实跑与合成登记纪律）、task-138 验收报告 R1、Round 17 终验 §6.2
> 纪律：未 push、未 amend、未 `git add .`；未改 Makefile / README / 索引仓；fault 断言只收紧、未删用例、未跳过。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| docker 连接失败文案 | ✅ 3 条旧文案 → **5 类文案族** | `internal/containerop/docker.go` 的 `dockerConnectFailureSignatures` + `isDockerConnectFailure` |
| 映射 | ✅ 五族统一 `E_UNSUPPORTED` + `detail.reason=docker_missing` | `classify()` 既有 E_UNSUPPORTED 分支；单测断言 `Detail` 含 `docker_missing` |
| 可操作提示 | ✅ 启动 dockerd / 检查 `DOCKER_HOST` / 主机名解析 / `docker context` / 远程 TLS | `dockerConnectFailureMessage`；单测逐条断言 4 个提示片段 |
| 契约边界 | ✅ 权限 `E_NEED_ROOT` 优先；超时/业务错误/仓库 DNS/容器内应用错误仍 `E_UPSTREAM` | 正向 7 例 + 反向 4 例 + 权限优先级 1 例 |
| 单测 | ✅ `go test ./...` exit 0 | 见 §3.1 |
| 真实 fault | ✅ `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` exit 0（10.879s） | 见 §3.2；`unix_socket_missing` 已硬断言 |
| 静态检查 | ✅ `go vet ./...` exit 0；`gofmt -l .` 0 行 | 见 §3.1 |
| 版本 | ✅ 0.6.2 → 0.6.3（`info.json` + `manifest.json` + `CHANGELOG.md`） | 包内 `info.json.version=0.6.3` |
| dist | ✅ 两次 `make dist` 同 sha：`0a9da00b…ecf4b2`，size 1548504 B | 见 §4 |
| 提交 | `c4de0e51df428e1dcb4387cee2fa76512d80f506`（6 files） | 只含写域；未 push |

**一句话结论**：docker 29 的 `failed to connect to the docker API` 与旧版 `error during connect` 不再漏到 `E_UPSTREAM`，5 类连接失败统一为 `E_UNSUPPORTED` + `docker_missing` 且带可操作提示；fault 真实用例由「接受两种码」收紧为硬断言，正向/反向/优先级单测与真实 daemon 用例全部通过，0.6.3 两次打包字节一致。

## 1. before / after

### 1.1 代码 before（HEAD 31e1b18）

`internal/containerop/docker.go` 的 daemon 不可达分支只匹配 3 个子串，且提示只到「确认 dockerd 已启动」：

```go
case strings.Contains(lower, "cannot connect to the docker daemon"),
    strings.Contains(lower, "is the docker daemon running"),
    strings.Contains(lower, "docker daemon is not running"):
    return opErrorf(pluginapi.E_UNSUPPORTED,
        "Docker daemon 不可达：请确认 dockerd 已启动，且当前用户可访问 docker socket（%s）", truncateRunes(text, 300))
```

后果链（task-138 / Round 17 §6.2 已实测）：

- docker 29.7.2 在 socket 文件不存在时输出 `failed to connect to the docker API at unix://…`，不在上述 3 个子串内 → 落默认 `E_UPSTREAM`；
- `classify()` 只在 `E_UNSUPPORTED` 时补 `detail.reason=docker_missing`，所以前端拿不到判别字段，只看到通用上游错误；
- 旧版 docker CLI（≤28）的 `error during connect: …` 包装同样漏到 `E_UPSTREAM`；
- 当时 fault 用例 `unix_socket_missing` 如实接受 `E_UNSUPPORTED` 或 `E_UPSTREAM` 两种码，把生产缺口记录在验收报告 R1，而不是放宽成「有错就算过」。

### 1.2 代码 after（c4de0e5）

```go
var dockerConnectFailureSignatures = []string{
    "cannot connect to the docker daemon", // A 经典 CLI：陈旧 unix socket / TCP 端点拒绝
    "is the docker daemon running",        // B 经典问句：部分包装输出只保留问句
    "docker daemon is not running",        // C Docker Desktop / docker context 文案
    "failed to connect to the docker api", // D docker 29+：socket 路径不存在 / 主机名解析失败
    "error during connect",                // E 旧版 HTTP 客户端包装：dial unix/tcp 失败
}
```

- `execError` 的 daemon 分支改为 `case isDockerConnectFailure(lower):`，五族共用同一出口；
- 文案改为可操作提示：启动 dockerd（含 rootless 变体）、检查 `DOCKER_HOST` 端点 / 主机名解析 / `docker context`、远程 daemon 检查网络与 TLS，并保留 CLI 原文（300 rune 截断）；
- 分支顺序不变：`permission denied` + docker.sock 仍先命中 `E_NEED_ROOT`（ADR-0018）；
- `classify()` 未改：`E_UNSUPPORTED` 的 `OpError` 继续补 `detail.reason=docker_missing`，协议面不变。

## 2. 5 类映射表（真实原文取证）

本机 `docker --version` / daemon 均为 **29.7.2**。表中 A 族与 D 族原文由 `DOCKER_HOST` 注入实测（`docker ps`，2026-12-01）；B/C 为既有兼容签名（B 是经典问句的兜底匹配，C 是 Docker Desktop / context 文案，本机 CLI 不单独输出，作为兼容面保留）；E 为旧版客户端库源码里的包装前缀（本机 CLI 无法复现，单测固定该原文）。

| # | 文案族（小写子串） | 代表原文 | 触发形态 | 协议映射 |
| --- | --- | --- | --- | --- |
| A | `cannot connect to the docker daemon` | `Cannot connect to the Docker daemon at unix:///tmp/…/docker.sock. Is the docker daemon running?` | 陈旧 unix socket（文件在、无监听） | `E_UNSUPPORTED` + `docker_missing` |
| A | 同上 | `Cannot connect to the Docker daemon at tcp://127.0.0.1:1. Is the docker daemon running?` | TCP 端点拒绝 | 同上 |
| B | `is the docker daemon running` | `Is the docker daemon running?`（兼容签名，构造用例） | 包装输出只保留问句的兜底 | 同上 |
| C | `docker daemon is not running` | `docker daemon is not running` | Docker Desktop / `docker context` | 同上 |
| D | `failed to connect to the docker api` | `failed to connect to the docker API at unix:///tmp/…/missing.sock; check if the path is correct and if the daemon is running: dial unix /tmp/…/missing.sock: connect: no such file or directory` | socket 文件不存在（docker 29+） | 同上 |
| D | 同上 | `failed to connect to the docker API at tcp://no-such-host.invalid:2375: lookup no-such-host.invalid on 127.0.0.53:53: no such host` | 主机名解析失败（docker 29+） | 同上 |
| E | `error during connect` | `error during connect: Get "http://%2Fvar%2Frun%2Fdocker.sock/v1.24/containers/json": dial unix /var/run/docker.sock: connect: connection refused` | 旧版 HTTP 客户端包装（docker ≤28） | 同上 |

### 2.1 明确排除（保持原契约）

| 文案 / 场景 | 处理 | 理由 |
| --- | --- | --- |
| `permission denied … docker.sock` | `E_NEED_ROOT` + `detail.reason=need_root` | ADR-0018 降级矩阵；分支排在连接失败族之前，单测覆盖「同时含经典问句」时仍不被吞 |
| `docker 命令超时（…）` | `E_UPSTREAM` | 超时是 daemon 慢/不可达之外的独立族；误标 `docker_missing` 会误导「去装 docker」 |
| `signal: killed` | `E_UPSTREAM` | 子进程被信号终止，不是连接失败 |
| `docker: Error response from daemon: …` | `E_UPSTREAM`（或更具体的 `E_NOTFOUND` 等） | daemon 已连通，业务错误 |
| 镜像仓库 DNS 失败 `Get https://registry-1.docker.io/v2/: … no such host` | `E_UPSTREAM` | 仓库不可达 ≠ daemon 不可达 |
| 容器内应用 `dial tcp 10.0.0.5:5432: connect: connection refused` | `E_UPSTREAM` | `container.exec` 会透传容器 stderr，裸 `connection refused` / `no such host` 刻意不入表，避免误判 |

## 3. 测试

### 3.1 单测与静态检查

新增 `internal/containerop/docker_connect_test.go`：

| 测试 | 覆盖 |
| --- | --- |
| `TestExecErrorDockerConnectFailureFamilies` | 5 族 7 个原文子用例（经典 stale/TCP、问句、Desktop、docker 29 缺失 socket、docker 29 DNS、旧版包装）；逐个断言 `E_UNSUPPORTED`、可操作提示 4 片段、原文保留、非超时、协议层 `detail.reason=docker_missing` |
| `TestExecErrorNonConnectionFailuresStayUpstream` | 3 个反向原文（仓库 DNS、容器内应用拒绝、daemon 业务错误）必须 `E_UPSTREAM`；`timeoutError` 必须 `E_UPSTREAM` 且不带 `docker_missing` |
| `TestExecErrorSocketPermissionWinsOverConnectSignature` | 权限原文同时含 `Is the docker daemon running?` 时仍为 `E_NEED_ROOT` + `need_root`，不被连接失败族吞 |

既有 `TestExecErrorSocketPermissionDeniedMapping` / `TestExecErrorDaemonDownKeepsUnsupported` 未改，全部 PASS。

| 命令（`GOWORK=off GOCACHE=/tmp/gocache-cnt2 GOTMPDIR=/tmp/gotmp-cnt2`） | 退出码 | 关键输出 |
| --- | --- | --- |
| `go test -count=1 ./...` | **0** | 5 个测试包全 `ok`（根 / containerop / boundary / e2e / fault），`internal/plugincfg` 无测试文件 |
| `go vet ./...` | **0** | 无输出 |
| `gofmt -l .` | **0** | 0 行 |

### 3.2 真实 fault 套件（KORE_REAL_FAULT=1）

```text
KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-cnt2 GOTMPDIR=/tmp/gotmp-cnt2 \
  go test -count=1 -v ./tests/fault/...
ok github.com/pengtang1024/kore-plugin-container/tests/fault  10.760s   exit 0
```

契约收紧后的真实证据（同一用例三种形态全部硬断言）：

```text
TestRealDockerDaemonUnavailable/tcp_unreachable
  返回 E_UNSUPPORTED（"Docker daemon 不可达：请启动 dockerd（…systemctl start docker…rootless…），
  并确认 `DOCKER_HOST` 指向的端点可连通、主机名可解析、`docker context` 选择正确；远程 daemon 还需
  检查网络与 TLS 配置（Cannot connect to the Docker daemon at tcp://127.0.0.1:37209. Is the docker
  daemon running?）"），结果体为空
TestRealDockerDaemonUnavailable/unix_socket_stale
  同上，原文保留陈旧 socket 路径
TestRealDockerDaemonUnavailable/unix_socket_missing
  E_UNSUPPORTED（…failed to connect to the docker API at unix:///tmp/gotmp-cnt2/…/docker.sock;
  check if the path is correct and if the daemon is running: dial unix …: no such file or directory…）
TestRealContainerStopOutage / TestRealDockerCLIKilled 均 PASS
```

最终复跑（去掉 `-v`，按卡面命令）：`ok …/tests/fault 10.879s`，exit **0**。

### 3.3 fault 契约修正说明（评分邻近资产，如实披露）

- **改了什么**：`tests/fault/real_daemon_test.go` 的 `unix_socket_missing` 从「接受 `E_UNSUPPORTED` 或 `E_UPSTREAM`」改为调用 `requireDaemonUnavailable(..., E_UNSUPPORTED, socket)` + 硬断言 `detail.reason=docker_missing` + 断言 docker 29 新文案原文被保留。
- **为什么不是放宽**：原口径是生产分类器缺口的**如实披露**（task-138 R1 明确写「具体码差异记入报告，不静默放宽」），不是契约。本卡修复生产分类后，测试按原契约收紧；断言只增不减——`requireDaemonUnavailable` 本身还检查「无结果体、保留端点、非超时」，加上新原文断言，实际检查项比旧 switch 更多。
- **没有做的事**：未删用例、未 skip、未改 `KORE_REAL_FAULT` 门控、未改 `fault-synthetic-pending.txt`（合成登记与真实注入是另一轴，四类方法级注入用例仍在，移出条件不满足）。
- **门禁含义**：`KORE_REAL_FAULT=1` 下若未来回归到 `E_UPSTREAM`，该用例立即 FAIL，不再有「两种码都算过」的模糊地带。

## 4. 版本与 dist

### 4.1 版本链

- `info.json` / `manifest.json`：`0.6.2` → `0.6.3`（两文件版本一致，`make dist` 前置校验通过）；
- 包内 `info.json` 回读：`version=0.6.3`、`depth_level=production`、`size_bytes=1548506`；
- `CHANGELOG.md` 新增 0.6.3 条目（fix(errors) / test(fault) / chore(release)）。

### 4.2 两次 dist 同 sha

```text
命令: GOWORK=off GOCACHE=/tmp/gocache-cnt2 GOTMPDIR=/tmp/gotmp-cnt2 make dist（连续两次）
第 1 次: rc=0  sha256=0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2
第 2 次: rc=0  sha256=0a9da00b2141929d90d240133e3c6f381e1baedf14802a7ae877e7a120ecf4b2
size: 1548504 B（两次一致）· tar 成员: info.json / bin/ / bin/container / SHA256SUMS
(cd dist && sha256sum -c container-0.6.3.tar.gz.sha256) → container-0.6.3.tar.gz: OK
```

`size_bytes` 自指说明（诚实边界）：本次二进制/文案变化把自指不动点移出了 Makefile 的 ±64 搜索窗；在精确口径（含 0644/0755 chmod）下扫 1548450–1548570 无 `size_bytes == 实际包长` 的精确点，最近候选 `1548506` 的偏差为 -2，命中 Makefile **内建的 ±2 回退**（打包日志有 `[WARN] 无精确不动点，回退 ±2 估算值`，非本卡放宽）。`size_bytes` 按 Makefile 注释仅作预检，权威尺寸以 release 资产实测 `1548504` 为准；两次打包声明值与实际值完全一致，sha 可复现。

## 5. 提交与写域

| 仓 | 提交 | 文件 |
| --- | --- | --- |
| `kore-plugin-container` | `c4de0e51df428e1dcb4387cee2fa76512d80f506` `[agent:container-classify] fix(container): 补齐 docker 连接失败 5 类文案并收紧 fault 断言（0.6.3）` | 6 files / +238 −36：`internal/containerop/docker.go`、`internal/containerop/docker_connect_test.go`（新）、`tests/fault/real_daemon_test.go`、`info.json`、`manifest.json`、`CHANGELOG.md` |
| `kore` | 本报告单独提交 | `.agents/verify/container-classify.md` |

- `git status --short` 提交后为空；`git diff --check` exit 0；
- 未 push、未 amend、未 `git add .`；`dist/`、`bin/` 被 `.gitignore` 忽略，未入库；
- 未改 Makefile / README / docs / 索引仓 / `fault-synthetic-pending.txt`。

## 6. 残余与复审条件

| # | 残余 | 影响 | 建议 |
| --- | --- | --- | --- |
| R1 | docker 29 的 DNS 变体只在单测固定（本机实测原文），未进 `KORE_REAL_FAULT` 真实套件 | 真实套件已有 stale socket / TCP / 缺失 socket 三形态；DNS 断言依赖解析器，`.invalid` 在劫持 DNS 或解析挂起的宿主上可能变慢/变码，故未加 | 若需真实覆盖，可在用例内起受控 DNS 或直接对 `DOCKER_HOST=tcp://<保留域名>` 加短超时 + skip 条件；不得用会 flake 的裸 `.invalid` 硬断言 |
| R2 | 旧版 `error during connect` 族只有单测固定原文 | 本机 docker 29.7.2 不再输出该前缀，无法真实复现；单测按 docker ≤28 客户端库源码措辞 | 若要真跑，需在 CI 里装旧版 CLI 或替身；当前分类器对这族已可判别 |
| R3 | `ssh://` DOCKER_HOST 的 ssh 传输错误（`Could not resolve hostname` / `Permission denied (publickey)`）不在本族 | 这些是 ssh 通道错误，映射 `docker_missing` 会误导「装 docker」；当前仍 `E_UPSTREAM` | 如产品要求单独区分，另开契约（新 reason，不复用 `docker_missing`） |
| R4 | `size_bytes` 用 ±2 回退（声明 1548506 / 实际 1548504） | Makefile 明确允许，误差 ≤2；不影响 sha 复现与安装 | 若坚持精确不动点，需改 Makefile 搜索半径或重排包内容，属另一写域 |
| R5 | 0.6.3 未收录索引/预设，README/wiki 未改版本号 | 本卡写域不含索引仓与 README；安装面板仍显示 0.6.2 直到索引批处理 | 索引收录另开卡；README 版本号若需同步按 store-check 口径另卡处理 |
| R6 | 容器内应用 stderr 若恰好包含 `error during connect` / `failed to connect to the docker API` 等强特征，仍可能误判 | 概率极低（这些是 docker 专有措辞），且 `container.exec` 失败时通常同时有容器业务上下文 | 若出现真实误判，再把「daemon 连接失败」限定到 `stderr` 首行或退出码 125；当前不做过度防御 |

复审条件：docker CLI 新增连接失败文案 / 用户报告 `docker_missing` 误判 / R1 落地受控 DNS 真跑 / 索引收录 0.6.3 时，重跑本报告 §3 全套并更新映射表。
