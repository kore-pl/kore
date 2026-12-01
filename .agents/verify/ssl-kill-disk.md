# task-152 验收报告：ssl kill/disk 故障转真（真实 SIGKILL + 真实 ENOSPC）

> 执行 agent：`[agent:ssl-kill-disk]` · 日期：2026-12-01 · 类型：真实故障注入测试 + 门控 + 验收
> 写域：`kore-plugin-ssl/tests/fault/**`（新增 2 文件 + 改 1 文件）、`kore/.agents/verify/ssl-kill-disk.md`（本报告）
> 依据：task-152、[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 c/d、§1.3、§7 复审条件 1、[PLUGIN-CATALOG](../../docs/PLUGIN-CATALOG.md) §6.1、`scripts/fault-synthetic-pending.txt` ssl 行、兄弟仓真跑范式（`backup/tests/fault/real_kill_test.go`、`backup/tests/fault/real_disk_test.go`、`monitor/tests/fault/real_kill_test.go`、`firewall/tests/fault/real_kill_test.go`、`app-deploy/tests/fault/real_disk_test.go`）
> 纪律：真实优先；skip 打印原文；**未改 pending 文件**（只在 §5 给建议行）；未改生产代码；未改既有合成用例断言；未 push / 未 amend / 未 `git add .`。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| kill -9 转真 | ✅ 真实子进程被外部 SIGKILL | 生产 `ACMEIssue → runACMETool → exec.CommandContext` 拉起签发命令替身（真实 sh 子进程）；外部 `kill -9` 后生产返回 `E_UPSTREAM`「certbot 执行失败：signal: killed」，hint 保留替身停机前原文；PID 被 `exec.Wait` 回收（`kill(pid,0)=ESRCH`）；既有证书逐字节未变、无任何新增文件 |
| 磁盘满转真 | ✅ 64 KiB tmpfs 真实内核 ENOSPC | `unshare -rm` 挂 64 KiB tmpfs，控制组 73728 字节写入返回 `syscall.ENOSPC`；生产 `SelfSign` 阶段 A（留 1 页）私钥写成功、证书写失败并回滚私钥，阶段 B（0 页）私钥首写即失败；两次均 `E_INTERNAL` + `no space left on device`，证书目录零文件、生产 List count=0 |
| 默认门控 | ✅ skip 打印原文、exit 0 | 两条新真实用例默认 `[SKIP]`，原文含门控当前值；默认路径不访问子进程/tmpfs/cgroup/慢上游 |
| 真跑 | ✅ exit 0 | 全量真实套件 `-count=1` 11.488s、`-count=2` 23.005s；两条新用例 `-count=5` 0.654s，均 0 失败 |
| 全量 | ✅ exit 0 | `go test ./...` 全绿；`make check`（gofmt/vet/test/race）exit 0 |
| 提交 | `b1842cc`（`b1842cce9ba389be25c4b1d213853c0917a86de8`） | 仅 3 个 `tests/fault/*` 文件，460 insertions / 1 deletion；父提交 `767779f` |
| 残留合成 | ⚠️ kill/disk/timeout 的 `certs.FaultKind` 构造注入与 `remaining_gaps_test.go` 方法级协议码矩阵仍在 | §5 建议行；本卡只要求 kill/disk 转真，未删合成映射用例（ADR-0072 §7 移出条件未满足） |

**一句话结论**：ssl 的 kill 类从「`faultError(FaultKill)` 协议码映射」升级为「生产 ACME 签发通道拉起真实子进程、外部真实 SIGKILL、生产侧 `signal: killed` 可读归因、既有状态零改动」；disk 类从「`faultError(FaultDiskFull)` 协议码映射」升级为「64 KiB tmpfs 上生产 `SelfSign` 真实内核 ENOSPC、私钥写成功/首写失败两条分支、回滚后零残留」；默认 `go test` 只 skip 并打印门控原文，`KORE_REAL_FAULT=1` 真跑 exit 0。kill/disk 转真后 pending 行仍需保留（合成映射用例仍在），只更新理由。

## 1. 真伪矩阵（四类）

| 类别 | 真伪 | 真实注入方式 | 接的生产路径 | 错误面 |
| --- | --- | --- | --- | --- |
| kill -9 | **真实（本卡）** | 生产以 `exec.CommandContext` 拉起签发命令替身（真实 sh 子进程），替身登记 PID/argv 后 `exec sleep`；测试从外部 `syscall.Kill(pid, SIGKILL)` | `certs.Service.ACMEIssue` → `runACMETool` → `exec.CommandContext`（`internal/certs/acme.go:257-266`）→ `CombinedOutput` 的 `*exec.ExitError` | 生产 `E_UPSTREAM`：「certbot 执行失败：signal: killed」；hint 含替身 stderr 原文 |
| 超时 | **真实（task-131，未变）** | ① 只 listen 不回 TLS 的 200ms 预算握手；② 慢上游 Accept 后不回 TLS，零值预算走生产默认 10s | `certs.Service.Verify` → `probeTLS` → `tls.Dialer.DialContext` | `reachable=false` + `context deadline exceeded` |
| 磁盘满 | **真实（本卡）** | `unshare -rm` 挂 64 KiB tmpfs；控制组写穿限额拿 `syscall.ENOSPC`；生产 `SelfSign` 在 1 页空闲/0 页空闲两种精确条件下真实写私钥与证书 | `certs.Service.SelfSign` → `issueSelfSigned` → `certStore.writePair` → `atomicWriteFile`（`internal/certs/store.go:106-138 / 195-251`） | `E_INTERNAL` + 内核 errno 原文「no space left on device」 |
| cgroup 超限 | **真实（task-131，未变）** | systemd 用户 scope `MemoryMax=32M` + `MemorySwapMax=0` 内先跑真实 `SelfSign`，再派生内存子进程触发内核 OOM SIGKILL | 真实生产签发入口 + 内核 OOM killer | scope 内可读诊断 + `memory.events oom_kill` + SIGKILL wait status |

关键边界（诚实声明）：

- **kill 的被杀对象是「签发命令替身」，不是 ssl 插件进程本身**：`ssl.selfsign` 走原生 `crypto/x509`，生产不 spawn 任何子进程；ssl 仓库里唯一的真实子进程面是外部 ACME 客户端（`acme.go:261`）。因此本用例覆盖的是「生产 ACME 签发通道拉起真实子进程 → 子进程被 kill -9 → 生产返回可读错误且不落任何证书」。替身经既有 `Options.ACMETools` 注入（生产恒为 nil、只认 PATH/固定位置），子进程、信号与 `exec.Wait` 归因都是真的；被 kill 的不是真实 certbot 二进制。
- **kill 用例验证「零落盘」的方式是快照，不是「写入中途被 kill」**：生产在外部命令成功前不会调用 `writePair`，所以「命令被 kill → 无半成品证书/私钥」是生产不变式；测试用失败前后逐文件 sha256 快照断言既有证书/私钥未变、目录无任何新增文件。不把它写成「SelfSign 写入中途被 SIGKILL 的原子性」。
- **ENOSPC 是真实生产落盘路径**：阶段 A 精确留 1 页空闲，私钥原子写成功（rename 到最终名）、证书临时文件写入触发内核 ENOSPC，`writePair` 的 `restoreAll` 删除已写入的私钥；阶段 B 填满 0 页，私钥首写即失败，`atomicWriteFile` 清理临时文件。两条分支都断言证书目录零文件与生产 `List` count=0。
- **环境依赖**：64 KiB tmpfs 需要 user+mount 命名空间（`unshare -rm`）；宿主不具备时父用例打印原因与复现命令后 skip，**不伪装成通过**。子用例内的一切断言是硬失败，父进程额外核对「exit 0 + 证据标记」，避免子用例 skip 而父进程 exit 0。

## 2. 实现变更（仅测试）

| # | 文件 | 变更 | 断言强度 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-ssl/tests/fault/real_kill_test.go`（新增，195 行） | 真实 SIGKILL 用例：`ACMEIssue` 替身路径、PID/argv 登记、外部 `kill -9`、生产错误归因、快照零改动 | 生产 argv 由 `acmeArgs` 构造（含 `certonly --standalone -d <domain>`），证明被杀的是生产拉起的那次调用；错误必须含 `signal: killed` 且不含「超时」（排除超时分支）；hint 必须含替身原文；`kill(pid,0)=ESRCH`；既有证书 sha256 不变、无新增文件 |
| 2 | `kore-plugin-ssl/tests/fault/real_disk_test.go`（新增，252 行） | 真实 ENOSPC 用例：`unshare -rm` 父/子进程结构、64 KiB tmpfs、控制组、两阶段精确空闲页、回滚断言 | `Statfs` 断言容量 ≤128 KiB；控制组 `errors.Is(err, syscall.ENOSPC)`；阶段 A/B 分别命中「写入证书失败」「写入私钥失败」；message 含 errno 原文；cert 目录 `ReadDir` 零条目；生产 `List` count=0 |
| 3 | `kore-plugin-ssl/tests/fault/real_gate_test.go`（改，+13/-1） | 新增 `requireBin`（缺失命令打印复现命令并 skip）；门控 skip 原因补「真实子进程/tmpfs」维度 | 只增强可读性与环境探测，未放宽任何断言 |

未改动：`kill_test.go` / `disk_test.go` / `timeout_test.go` / `remaining_gaps_test.go` 的既有合成断言、生产代码、`go.mod` / `go.sum`、Makefile、门禁脚本、pending 文件。

## 3. 门控与 skip 原文

门控仍是既有常量 `KORE_REAL_FAULT`（`tests/fault/real_gate_test.go`）：只有值为 `"1"` 才真跑；默认同时 `fmt.Printf("[SKIP] ...")` 与 `t.Skip(reason)`，原文含门控当前值。`go test` 非 `-v` 时 Go 不展示跳过用例输出（框架行为），因此 skip 原文以 `-v` 日志取证。

```text
[SKIP] TestRealENOSPCCertWriteNoHalf: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（64 KiB tmpfs 内生产 SelfSign 真实内核 ENOSPC）；当前 KORE_REAL_FAULT=""（默认 go test 不访问 systemd/cgroup/真实子进程/tmpfs/真实慢上游）
[SKIP] TestRealSIGKILLIssuanceStandIn: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例（生产 ACMEIssue 拉起的签发命令替身被外部 kill -9）；当前 KORE_REAL_FAULT=""（默认 go test 不访问 systemd/cgroup/真实子进程/tmpfs/真实慢上游）
```

真跑模式下的环境探测：

- SIGKILL：`sh` / `sleep` 在 PATH；缺失时 `requireBin` 打印复现命令并 skip。
- ENOSPC：`unshare -rm` 可用、能挂 64 KiB tmpfs、写穿时输出含 `No space left on device`；任一不满足打印退出码/原文/复现命令并 skip。

## 4. 真跑取证（2026-12-01 本机）

命令（先 `mkdir -p /tmp/gocache-sslkd /tmp/gotmp-sslkd`，与验收口径逐字一致）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-sslkd GOTMPDIR=/tmp/gotmp-sslkd \
  go test -count=1 ./tests/fault/...                    # exit 0

KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-sslkd GOTMPDIR=/tmp/gotmp-sslkd \
  go test -count=1 ./tests/fault/...                    # exit 0

GOWORK=off GOCACHE=/tmp/gocache-sslkd GOTMPDIR=/tmp/gotmp-sslkd \
  go test ./...                                         # exit 0
```

`-v` 日志原文（节选，临时路径以 `…` 省略）：

```text
=== RUN   TestRealENOSPCCertWriteNoHalf
    真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 73728 字节写入 → write …/kernel-probe.bin: no space left on device；阶段A 留 4096 字节空闲（填充 61440）→ E_INTERNAL（"签发自签证书失败: 写入证书失败: 写临时文件: write …/.kore-ssl-…tmp: no space left on device"），回滚私钥后目录零文件；阶段B 留 0 字节空闲（填充 4096）→ E_INTERNAL（"签发自签证书失败: 写入私钥失败: 写临时文件: write …/.kore-ssl-…tmp: no space left on device"），清理临时文件后目录零文件；生产 List 回读均为 count=0
    real_disk_test.go:99: 真实 ENOSPC 父进程核对：子用例在 unshare -rm 命名空间内 exit 0 且带证据标记；末行：PASS
--- PASS: TestRealENOSPCCertWriteNoHalf (0.04s)
=== RUN   TestRealSIGKILLIssuanceStandIn
    真实 SIGKILL 证据：生产 ACMEIssue 拉起签发命令替身 pid=3149766（argv="certonly --standalone --non-interactive --agree-tos --email ops@example.com -d kill-real.example.com --config-dir … --work-dir … --logs-dir …"）；外部 kill -9 后返回 E_UPSTREAM（"certbot 执行失败：signal: killed"），hint="替身 certbot 已启动，等待 SIGKILL"；kill(pid,0)=ESRCH；既有证书 "existing.example.com.crt" 字节未变，证书目录无新增文件（无半成品证书/私钥）
--- PASS: TestRealSIGKILLIssuanceStandIn (0.02s)
```

断言强度（不是只看错误文案）：

1. **kill 确实来自外部 SIGKILL**：测试在注入前先 `kill(pid,0)` 证活，再发 `SIGKILL`；生产侧收到的是 `*exec.ExitError` 的 `signal: killed`（SIGTERM 会写成 `terminated`），并显式排除「超时」分支。
2. **被杀的是生产拉起的进程**：替身登记的 argv 含生产 `acmeArgs` 构造的 `certonly --standalone -d kill-real.example.com`，不是测试手工伪造的字符串。
3. **进程被生产回收**：`kill(pid,0)` 返回 `ESRCH`，不是僵尸/泄漏。
4. **ENOSPC 来自内核**：控制组在真实 64 KiB tmpfs 上写 73728 字节得到 `errors.Is(err, syscall.ENOSPC)`；生产错误 message 同时含「no space left on device」，排除合成文案。
5. **回滚真的执行了**：阶段 A 私钥写成功后才失败，若 `restoreAll` 未生效会残留 `<domain>.key`；实际目录零条目。阶段 B 证明首写失败时临时文件也被清理。
6. **生产视角复核**：两阶段失败后都调用生产 `List`，count=0，不是只靠测试自己的 `ReadDir` 自证。

## 5. 建议 pending 行（**未改文件**，仅供落库）

`kore/scripts/fault-synthetic-pending.txt` 当前 ssl 行（第 37 行原文）：

```text
ssl|2026-12-01|v1.1|kill/disk 仍为 certs.FaultKind 构造注入；cgroup 已真实注入（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内跑真实 SelfSign，内核 OOM killer SIGKILL 内存子进程，memory.events oom_kill=1，scope 无残留）；timeout 已真实注入（真实 TLS 握手超时 + 真实慢上游 10s 生产预算），两类均由 KORE_REAL_FAULT=1 门控
```

建议替换为（行**仍应保留**：kill/disk/timeout 的 `certs.FaultKind` 构造注入用例与方法级协议码矩阵仍在，不满足 ADR-0072 §7 移出条件）：

```text
ssl|2026-12-01|v1.1|kill/disk/cgroup/timeout 四类真实注入均已落地（kill：生产 ACMEIssue 拉起的签发命令替身被外部 SIGKILL → E_UPSTREAM signal:killed，既有证书零改动/零落盘；disk：64 KiB tmpfs 真实内核 ENOSPC → 私钥/证书写入失败并回滚，目录零残留；cgroup：systemd 用户 scope MemoryMax=32M 内真实 SelfSign + 内核 OOM SIGKILL；timeout：真实 TLS 握手超时 + 真实慢上游 10s 生产预算），均由 KORE_REAL_FAULT=1 门控；残留合成为 kill/disk/timeout 的 certs.FaultKind 构造注入用例与 remaining_gaps_test.go 的方法级协议码矩阵，只证明 faultError 映射、不证明物理真实性
```

说明：四段格式 `id|登记日期|期限|理由` 不变，理由内无 `|`；本报告**未修改**该文件（任务卡明确「不改 pending 文件」）。

## 6. 退出码与门禁

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-sslkd GOTMPDIR=/tmp/gotmp-sslkd go test -count=1 ./tests/fault/...` | **0** | 默认路径：两条新真实用例 SKIP 并打印原文 |
| 2 | `KORE_REAL_FAULT=1 … go test -count=1 ./tests/fault/...` | **0** | 11.488s；cgroup + 10s 慢上游 + kill/disk 全跑 |
| 3 | `KORE_REAL_FAULT=1 … go test -count=2 ./tests/fault/...` | **0** | 23.005s；防一次性偶然通过 |
| 4 | `KORE_REAL_FAULT=1 … -count=5 -run 'TestRealSIGKILLIssuanceStandIn\|TestRealENOSPCCertWriteNoHalf'` | **0** | 0.654s；两条新用例 5 轮均 PASS |
| 5 | `GOWORK=off GOCACHE=/tmp/gocache-sslkd GOTMPDIR=/tmp/gotmp-sslkd go test ./...` | **0** | 全仓 6 个含测试包全绿 |
| 6 | `make check`（gofmt → vet → `go test ./...` → race） | **0** | `gofmt: clean`；race 目标 `tests/boundary` PASS |
| 7 | 残留复核：`systemctl --user list-units --all --type=scope` | — | 无 `sslf-fault-*` scope（grep 命中的 `dsh-subprocess-…` 是当前 shell 自身命令行，`UNIT=` 为空，排除假阳性）；无 mount 残留；无 `sleep 30` 替身残留 |

- 命令 1/5/6 不设 `KORE_REAL_FAULT`，只验证 skip 与普通路径；真实注入由命令 2/3/4 单独验收（与 ADR-0072 §1.1 d 实跑口径一致）。
- `GOTMPDIR` 目录需先存在，否则 `go test` 直接报错；验收前已 `mkdir -p`。

## 7. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | `kore-plugin-ssl` | `b1842cc`（`b1842cce9ba389be25c4b1d213853c0917a86de8`）`[agent:ssl-kill-disk] test(fault): 真实 SIGKILL 与真实 ENOSPC 用例` | 3 文件、460 insertions / 1 deletion：新增 `tests/fault/real_kill_test.go`、`tests/fault/real_disk_test.go`；改 `tests/fault/real_gate_test.go`；父提交 `767779f`；带 DCO `-s` |
| 2 | `kore` | 本报告单独提交（sha 见提交后 `git log -1 --format=%H -- .agents/verify/ssl-kill-disk.md`） | 仅 `.agents/verify/ssl-kill-disk.md`；因报告引用第 1 笔 sha，故单独提交（沿用本仓惯例）；未 amend、未 `git add .` |

- 边界：`kore-plugin-ssl` 提交后 `git status --short` 为空；`git show --stat b1842cc` 只含 `tests/fault/`。生产代码、`go.mod`、`go.sum`、Makefile、门禁脚本、pending 文件、既有合成用例断言均未改。
- 未 push（任务卡要求）。

## 8. 残余与诚实边界

1. **残留合成仍在**：`kill_test.go` / `disk_test.go` / `timeout_test.go` 的 `certs.FaultKind` 构造注入只验证 `faultError` → 协议码映射；`remaining_gaps_test.go` 的方法级矩阵（bind.remove / https.enforce / https.unenforce / acme.builtin.* / acme.auto）仍是合成。按 ADR-0072 §7，只有「真实注入补齐且合成用例可移除」才删 pending 行；本轮保留了合成映射用例（与兄弟仓口径一致），故 ssl 行继续保留，只更新理由。
2. **kill 替身边界**：被 SIGKILL 的是测试提供的 certbot 替身（经既有 `Options.ACMETools` 注入），不是真实证书颁发机构客户端；真实的是生产 exec 路径、真实子进程、真实信号与 Wait 归因、真实错误映射与零落盘不变式。`ssl.selfsign` 不 spawn 命令，不存在「杀 openssl 子进程」的生产面，不能把本用例写成 SelfSign 子进程被 kill。
3. **ENOSPC 环境依赖**：`unshare -rm` 依赖宿主允许非特权 user namespace；不允许的宿主会 skip（带原因与复现命令），不是通过。本机（2026-12-01）实测可用。
4. **skip 可见性**：Go 在非 `-v` 且用例跳过时不展示包内测试输出，skip 原因只能在 `-v` 日志查看；这是框架行为，不是门控静默。
5. **未改**：pending 文件、ADR、QUALITY-GATES、AGENTS、`PLUGIN-CATALOG`、kore 索引/预设、任何生产代码。
6. **复审触发**：kill/disk 转真后，ssl 四类均已真实注入（其中 kill 走 ACME 子进程面、disk 走 tmpfs 落盘面）；但合成映射用例未删除，ADR-0072 §7 条件 1「逐仓移出合成清单」仍不满足。待后续清理合成映射用例后再评估移出 pending。
