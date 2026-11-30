# task-100 验收报告：dns / echo 故障注入四类补齐（cgroup 超限 + 磁盘满）

> 执行 agent：`[agent:fault-fix2]` · 日期：2026-12-01 · 类型：测试补齐（未 push / 未 amend / 未 `git add .`）
> 写域：`kore-plugin-dns/tests/fault/**`、`kore-plugin-echo/tests/fault/**`、`kore/.agents/verify/fault-fix2.md`
> 依据：ADR-0072（[0072-fault-gate-b](../../docs/DECISIONS/0072-fault-gate-b.md)）、`scripts/presets-check.sh` 的 `FAULT_CATEGORIES` / `FAULT_SYNTHETIC_RE`、task-99 报告 [fault-gate.md](fault-gate.md)
> 纪律：判据未改（`scripts/presets-check.sh` 零 diff）；合成登记清单未改（本轮无合成用例）；只新增测试 + 包注释，未删/弱化任何既有断言。

## 0. 结论先行

| 项 | 结果 | 证据 |
| --- | --- | --- |
| `dns` cgroup 类 | **已补真实用例**（systemd user scope + cgroup v2 `memory.max` 收紧，OOM killer SIGKILL） | `tests/fault/cgroup_test.go` `TestCgroupMemoryLimit`；本机实跑 0.05s PASS |
| `echo` 磁盘满类 | **已补真实用例**（`/dev/full` 真实 `ENOSPC`，命中日志写路径） | `tests/fault/diskfull_test.go` `TestDiskFullWriteFailure` |
| `echo` cgroup 类 | **已补真实用例**（同 dns：systemd scope + `memory.max`） | `tests/fault/cgroup_test.go` `TestCgroupMemoryLimit` |
| dns fault 实跑 | **exit 0**：17 RUN / 0 FAIL | §3.1 |
| echo fault 实跑 | **exit 0**：20 RUN / 0 FAIL | §3.1 |
| `presets-check` | **exit 0**：8 pass / 20 warn / **0 fail**；判据② 实跑 23/23 PASS | §3.2 |
| 提交 | `kore-plugin-dns` **`1a0aa7b`**、`kore-plugin-echo` **`cf5a2ca`**、本报告随 `kore` docs 提交 | §4 |
| 判据 | 未改：不在脚本/ADR/清单里开口子；`dns` / `echo` 不再出现在 FAIL 或 WARN 清单 | §3.2 |

**一句话结论**：dns 补上真实 cgroup 内存超限、echo 补上真实 `/dev/full` ENOSPC 与真实 cgroup 超限；两仓 fault 实跑 exit 0，门禁由 2 fail 收敛到 **0 fail**，且没有靠改判据或登记清单放行。

## 1. dns：cgroup 超限（真实 systemd scope）

新增 `kore-plugin-dns/tests/fault/cgroup_test.go`，唯一用例 `TestCgroupMemoryLimit`，全程黑盒拉起真实 `bin/dns`：

1. 前置探测：`/sys/fs/cgroup/cgroup.controllers` 存在 + `systemd-run --user --scope -p MemoryMax=1G /bin/true` 成功，才算具备真实验证条件；
2. `systemd-run --user --scope --quiet -p MemoryMax=1G <bin/dns>` 起插件（`--scope` 直接 exec，`cmd.Process.Pid` 即插件 pid）；
3. 读 `/proc/<pid>/cgroup` 得到插件 cgroup v2 目录，`memory.swap.max=0` 后把 `memory.max` 收紧为 **`memory.current` + 4 MiB**，并回读校验写入生效；
4. 收紧后先发一次轻量 `kore.ping` 证明限制高于当前用量、插件仍健康；
5. 发 7 MiB `params` 的 `dns.query`（低于 8 MiB 单帧上限，解码时载荷缓冲 + `params` 拷贝约 14 MiB）；
6. 断言：读不到响应帧（连接断开）且进程退出状态为 **SIGKILL**（cgroup OOM killer），5s 预算内退出。

**真伪标注：真实**（本机 cgroup v2 + systemd user scope 实跑，`memory.max` 回读生效，SIGKILL 由内核 cgroup OOM killer 发出）。
**环境降级：显式 `t.Skip`**（无 cgroup v2 / 无 `systemd-run` / `--user --scope` 不可用 / `memory.max` 不可写时），Skip 原因写进测试日志，不冒充真实注入，也没有进程内桩代码——因此 `scripts/fault-synthetic-pending.txt` **不需要、也没有**新增 dns 条目（清单只登记合成注入；加一条无合成命中的条目只会变成陈旧 WARN，属伪造债务）。
另：`helpers_test.go` / `degrade_test.go` / `fault_test.go` 只改包注释（去掉“不 t.Skip”旧口径、补 cgroup 说明），**断言零改动**。

## 2. echo：磁盘满 + cgroup 超限（均为真实）

新增两个文件：

- `tests/fault/diskfull_test.go` · `TestDiskFullWriteFailure`（磁盘满）
  1. 打开 `/dev/full` 并**先自证**写入返回 `ENOSPC`（真实字符设备语义，不是模拟错误）；
  2. 以该文件作为插件 `stderr` 启动真实二进制，读 `/proc/<pid>/fd/2` 断言指向 `/dev/full`；
  3. 断言握手成功、`kore.ping` 返回 `status=ready`、`echo.ping` 返回 `pong`、`kore.shutdown` 后退出码 0——日志写失败不得让插件崩溃或 hang。
  **真伪标注：真实**（真实 `ENOSPC`）。**诚实边界**：echo 没有数据落盘路径，本用例覆盖的是 **stderr 日志写路径**；不是 ENOSPC 数据写。
- `tests/fault/cgroup_test.go` · `TestCgroupMemoryLimit`（cgroup 超限）
  与 dns 同机制：systemd user scope 起真实二进制 → 收紧 `memory.max = memory.current + 4 MiB`（swap 置 0）→ 先 `kore.ping` 证明健康 → 发 7 MiB `echo.echo` 参数 → 断言无响应帧 + SIGKILL。
  **真伪标注：真实**；**环境降级**：无 cgroup v2 / 非特权 systemd scope 时显式 Skip 并标注，不落合成桩。
- `helper_test.go` 只改包注释（补两类覆盖），断言零改动。

## 3. 复跑证据

### 3.1 两仓 fault 实跑（验收指定环境）

```text
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-dns
GOWORK=off GOCACHE=/tmp/gocache-fix2 GOTMPDIR=/tmp/gotmp-fix2 go test -count=1 ./tests/fault/...
退出码: 0 · ok github.com/pengtang1024/kore-plugin-dns/tests/fault 2.789s

cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-echo
GOWORK=off GOCACHE=/tmp/gocache-fix2 GOTMPDIR=/tmp/gotmp-fix2 go test -count=1 ./tests/fault/...
退出码: 0 · ok github.com/pengtang1024/kore-plugin-echo/tests/fault 7.491s
```

`-v` 计数（同一命令，仅供 RUN/FAIL 计数）：

| 仓 | RUN | FAIL | 退出码 |
| --- | --- | --- | --- |
| `kore-plugin-dns` | 17 | 0 | 0 |
| `kore-plugin-echo` | 20 | 0 | 0 |

（dns 原 16 RUN，+1；echo 原 18 RUN，+2。）

静态检查：`gofmt -l tests/fault/` 两仓空输出；`GOWORK=off go vet ./tests/fault/` 两仓 exit 0；两仓 `git status --short` 提交后为空。

### 3.2 `presets-check`（复跑，exit 0 / 0 fail）

```text
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/presets-check.sh
退出码: 0
[INFO] production 声明核对: 23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 23 个仓 → go test PASS 23 / 不通过 0 · 累计 24.5s（单仓上限 180s）
presets-check: 8 pass, 20 warn, 0 fail
```

- `[FAIL]` 行数：**0**；`dns` / `echo` 已不在 FAIL 清单，也不在 WARN 清单（无合成命中）。
- 20 条 WARN 全部是其他仓的既有合成登记（本卡未触碰、未改判据）。
- 判据② 对两仓的新用例同样真跑：23 仓 PASS / 0 不通过。

### 3.3 真伪/合成取证

```text
grep -rniE "NewFaultError|InjectFault|KORE_FAULT|FaultKind|faultError\(|certs\.Fault|logic\.Fault|FaultKilled|合成故障|合成桩|不是真实" \
  kore-plugin-{dns,echo}/tests/fault/
结果: 两仓均 0 命中（无合成注入，故无登记义务）
```

## 4. 提交（均未 push / 未 amend / 未 `git add .`）

| 仓库 | commit | 内容 |
| --- | --- | --- |
| `kore-plugin-dns` | `1a0aa7b` `[agent:fault-fix2] test(fault): 补真实 cgroup v2 内存超限用例（systemd scope）` | `tests/fault/cgroup_test.go`（新）+ 3 个包注释文件 |
| `kore-plugin-echo` | `cf5a2ca` `[agent:fault-fix2] test(fault): 补磁盘满与真实 cgroup v2 内存超限用例` | `tests/fault/{cgroup,diskfull}_test.go`（新）+ `helper_test.go` 包注释 |
| `kore` | 随本次提交（`git log -1 -- .agents/verify/fault-fix2.md`） | 本报告 |

`git show --stat` 核对：dns 4 files / echo 3 files，全部落在 `tests/fault/**`；未夹带他人改动（两仓提交前 `git status --short` 只有本卡文件、暂存区为空）。

## 5. 残余与诚实边界

| 级别 | 项 | 证据 | 建议 |
| --- | --- | --- | --- |
| P2 | cgroup 用例依赖宿主能力 | 本机 cgroup v2 + `systemd-run --user --scope` 可用、`memory.max` 可写；无这些条件的宿主显式 Skip | 若 CI 容器无 systemd，cgroup 类只有静态覆盖、不算真实注入；v1.1 真实 harness 可在带 systemd 的 runner 上补 |
| P2 | echo 磁盘满只覆盖日志写路径 | echo 无数据落盘路径；`stderr=/dev/full` 命中真实 ENOSPC | 若未来 echo 增加持久化，应补数据路径 ENOSPC 用例 |
| P3 | dns 磁盘类仍是 EACCES 旁证 | task-99 既有 `TestStateDirUnwritable`（`chmod 0500`，非 ENOSPC） | 与 v1.1 真实 ENOSPC 一起升级；本轮未动 |
| P3 | cgroup 用例对 `memory.max` 委托敏感 | 用户 manager 未委托写入时 Skip | 与上一行同一升级路径 |

**没有做的事**：未改 `scripts/presets-check.sh` 判据；未改 ADR-0072；未加 `fault-synthetic-pending.txt` 条目（无合成用例）；未删/弱化既有断言；未 push / 未 amend / 未 `git add .`。

## 6. 复现命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-dns
GOWORK=off GOCACHE=/tmp/gocache-fix2 GOTMPDIR=/tmp/gotmp-fix2 go test -count=1 -v ./tests/fault/...; echo "dns=$?"

cd ../kore-plugin-echo
GOWORK=off GOCACHE=/tmp/gocache-fix2 GOTMPDIR=/tmp/gotmp-fix2 go test -count=1 -v ./tests/fault/...; echo "echo=$?"

cd ../kore
bash scripts/presets-check.sh; echo "presets=$?"   # 期望 exit 0 / 0 fail
```
