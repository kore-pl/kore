# ssh-guard 失实声明订正 + cgroup 用例验收（task-98）

> 执行 agent：`[agent:sshg-fix]` · 日期：2026-12-01 · 类型：文档订正 + 测试补强（未 push / 未 amend）
> 写域：`kore-plugin-ssh-guard/{README.md,CHANGELOG.md,tests/fault/cgroup_test.go}`、`kore/docs/{PARITY-GAP,PLUGIN-MATURITY}.md`、`kore/.agents/verify/sshg-fix.md`
> 依据：`kore/.agents/verify/ssh-guard-grading-audit.md`（task-96）§7.1 文档同步清单、§7.3 T1/T3；产品分级口径按 `kore/docs/PLUGIN-CATALOG.md:81-90` 与 ADR-0064 §2.4 / ADR-0070 §6F，**本轮不升级**。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 失实表述 | 已订正为「三类已测 + cgroup 待补」「产品分级仍基础级（`depth_level` 是元数据轴）」 | README:227-236、CHANGELOG:6-21 |
| cgroup 用例 | 已补 `tests/fault/cgroup_test.go`：真 cgroup v2 `pids.max` 限制 + 显式标注的 OOM 合成桩 | 本报告 §2 |
| fault 套件 | `go test -count=1 ./tests/fault/...` **exit 0**，RUN 37（原 34）/ top-level 20（原 19）/ FAIL 0 | §3 |
| 仓门禁 | `make check` **exit 0**（gofmt / vet / test / boundary race） | §3 |
| 文档门禁 | `bash scripts/docs-check.sh` **exit 0**（5 pass / 1 warn / 0 fail） | §3 |
| 失实串 grep | 活文档与代码 `四类故障注入` **零命中**（仅历史 verify 报告保留原文） | §3 |
| 产品分级 | **不升级**：维持 18 生产级 / 2 基础级，`ssh-guard` 仍基础级 | 未改 CATALOG / 计数 / 名单 |

## 1. 失实表述：before → after

| 文件:行（提交前） | before | after |
| --- | --- | --- |
| `kore-plugin-ssh-guard/README.md:227-229` | 「0.6.0 起补齐受控写失败、非法输入、权限与内核账本错误类，**G-20 判据②（故障注入）达标**」 | 「**故障类已测三类**：`kill -9`、hello 超时、磁盘满（**合成故障**：UDS 桩回 507，非真实 `ENOSPC`）；另有垃圾帧 / 超帧 / 受控写失败 / 非法输入 / 权限 / 内核账本错误类用例」 |
| `kore-plugin-ssh-guard/README.md:230-232` | 「深度等级 `production`：**已升生产级**……`tests/fault/` 覆盖**四类故障注入**」 | 拆成两条：①「**cgroup 超限仍待补**」——只有 `pids.max` 真限制 + SIGKILL 合成桩，真实 `memory.max` OOM 与 §8 DoD「四类各 1 次」**未验证，不得据此称四类齐备**；②「**产品分级仍为基础级，不是生产级**」——`depth_level=production` 只是元数据轴，故障四类未达标 + G14 未执行，名录维持 18 生产级 / 2 基础级 |
| `kore-plugin-ssh-guard/CHANGELOG.md:8` | `### 变更（深度等级 basic → production）` | `### 变更（元数据 `depth_level` basic → production；产品分级不变）` |
| `kore-plugin-ssh-guard/CHANGELOG.md:10` | `depth_level` 由 `basic` 升为 `production` | 补「（**元数据轴**，不等于产品分级）」 |
| `kore-plugin-ssh-guard/CHANGELOG.md:11` | 「`tests/fault/` **补齐四类故障注入（G-20 判据②）**」 | 「故障用例补齐（G-20 **存在性**门禁可过，**不等于** `PLUGIN-CATALOG §6.1 ②` 故障四类判据达标）……**cgroup 超限仍待补**；真实 `memory.max` OOM 与「四类各 1 次、行为符合 §8 DoD」未验证」 |
| `kore-plugin-ssh-guard/CHANGELOG.md:13` | 「本次仅为**质量等级晋升**与门禁测试补齐」 | 「本次仅为**元数据轴调整**与门禁测试补齐，不是产品分级升级」 |
| `kore-plugin-ssh-guard/CHANGELOG.md`（新增 `[未发布]`） | 无 | 记录本次订正 + 新增 cgroup 用例，明确「合成桩不等于真实 cgroup 限制」 |
| `kore/docs/PARITY-GAP.md:40` | `ssh-guard 0.5.3` | `ssh-guard 0.6.0`（G15 版本漂移；等级列维持「基础级」） |
| `kore/docs/PLUGIN-MATURITY.md:95` | 「`sshd_config` 写路径**依赖 ADR-0028（未实施，挂 v1.1）**」 | 「写路径**已于 0.5.x 交付**（ADR-0028 受控写/删原语 + `sshd.dropin.v1`，C12 隔离验收 PASS）；**真写宿主 `/etc/ssh` + reload 待 G14 授权**（HEAD 0.6.0）；产品分级仍基础级，`depth_level=production` 只是元数据轴」 |

两份 kore 文档头 `更新:` 同步为 `2026-12-01`；未改 CATALOG / ADR / V1-GOALS / ROADMAP 等计数与名单文件（维持 18/2）。

## 2. cgroup 用例（`tests/fault/cgroup_test.go`，221 行）

设计取向：**真限制优先、合成桩兜底、两者都写清边界**，不允许"跑绿了就等于四类齐备"。

### 2.1 `TestCgroupLimitFault/real_pids_max`（真实 cgroup v2）

- 路径：`systemd-run --user --scope --quiet --unit=sshg-cgroup-real-<pid>-<seq>.scope --property=TasksMax=1 -- <插件二进制>`；`--scope` 把调用进程本身移入新 scope 后原地 exec，故 `cmd.Process` 就是插件进程，退出码即插件退出码。
- 实测生效：scope 内 `pids.max=1`，Go runtime 建线程被 cgroup 拒绝（EAGAIN）。
- 断言（任一不满足即失败）：
  1. 15s 内退出（挂住 = 静默失败）；
  2. 非 0 退出（`exit 0` = 静默成功，直接判失败）；
  3. stderr 命中可读原因 `failed to create new OS thread` / `fatal error: newosproc` / `cannot allocate memory` / `out of memory`。
- 环境自适应：先用 `systemd-run --user --scope -p TasksMax=1 -- true` 探测；探测失败（无 systemd 用户总线 / 无委托）时 `t.Skip` 并写明原因，**不伪造通过**。

### 2.2 `TestCgroupLimitFault/synthetic_oom_kill`（显式合成桩）

- 为什么需要：真实 OOM 是 SIGKILL，进程内无 stderr；必须验证"监控侧仍能把这类故障与优雅退出/业务失败区分开"。
- 构造：内核 root-action 桩对 `ledger-rollback-execute` 延迟 3s 响应 → 发 `ssh-guard.rollback-hardening` → **等桩确实记录到该调用**（证明请求真在途）→ `SIGKILL` 插件。
- 断言：
  1. 3s 内退出且 `waitErr` 为 `*exec.ExitError`；
  2. `WaitStatus.Signaled() && Signal()==SIGKILL`（不是 exit 0）；
  3. 在途请求**不得**返回成功响应——实测连接读为 `EOF`（无任何帧）。
- 用例内 `t.Log` 首行明确写「合成桩：SIGKILL 模拟 cgroup OOM kill（非真实 cgroup 限制），只证明失败可观测、不静默」；文件头注释同样声明三条诚实边界。

### 2.3 明确的未覆盖项（见 §5）

- 真实 `memory.max` OOM 未覆盖；只有 `pids.max` 控制器。
- 合成桩不能证明真实 cgroup 行为，也不能作为 §6.1 ② 或产品级升级证据。

## 3. 命令、退出码与关键输出

环境：`go version go1.26.8 linux/amd64`，内核 `7.0.0-44-generic`（cgroup v2，当前 systemd 用户 scope 目录属 `pt` 可写，`systemd-run --user --scope` 可用）。

```text
# 1) 验收命令（fault 套件）
$ cd kore-plugin-ssh-guard
$ GOWORK=off GOCACHE=/tmp/gocache-sshg2 GOTMPDIR=/tmp/gotmp-sshg2 go test -count=1 ./tests/fault/...
EXIT=0
ok  github.com/pengtang1024/kore-plugin-ssh-guard/tests/fault  2.583s

# 2) 计数（-v）
RUN=37   TOP_LEVEL_PASS=20   FAIL=0        # 提交前为 RUN=34 / 19
=== RUN   TestCgroupLimitFault
=== RUN   TestCgroupLimitFault/real_pids_max
    cgroup_test.go:156: real cgroup pids.max=1：非 0 退出 + 可读原因 · err=exit status 2 · stderr 首行="runtime: failed to create new OS thread (have 2 already; errno=11)"
=== RUN   TestCgroupLimitFault/synthetic_oom_kill
    cgroup_test.go:164: 合成桩：SIGKILL 模拟 cgroup OOM kill（非真实 cgroup 限制），只证明失败可观测、不静默
    cgroup_test.go:206: synthetic oom kill：在途请求无响应帧（读取失败=EOF）· 进程 SIGKILL 退出
--- PASS: TestCgroupLimitFault (0.52s)
    --- PASS: TestCgroupLimitFault/real_pids_max (0.50s)
    --- PASS: TestCgroupLimitFault/synthetic_oom_kill (0.02s)

# 3) 仓门禁
$ make check
EXIT=0
gofmt: clean
GOWORK=off go vet ./...
ok  .../kore-plugin-ssh-guard               (cached)
ok  .../kore-plugin-ssh-guard/tests/boundary  0.407s
ok  .../kore-plugin-ssh-guard/tests/fault     2.603s
ok  .../kore-plugin-ssh-guard/tests/boundary  1.391s   # race

# 4) kore 文档门禁
$ cd ../kore && bash scripts/docs-check.sh
EXIT=0
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
# 说明：唯一 WARN 是既有 docs/DETAIL*.md 与 docs/SECURITY.md 行数越界，与本次改动无关。

# 5) 失实串 grep
$ grep -rn "四类故障注入" kore-plugin-ssh-guard --include='*.md' --include='*.go' --include='*.json'
EXIT=1（零命中）
$ grep -rn "四类故障注入" kore/docs kore/README.md kore/AGENTS.md --include='*.md'
EXIT=1（零命中）
# 历史 `.agents/verify/ssh-guard-grading-audit.md` 保留原文引用，按验收口径豁免。
```

## 4. 提交

| 仓 | commit | 内容 | push |
| --- | --- | --- | --- |
| `kore-plugin-ssh-guard` | `1555bd819afd2560c7d2eb6c1061f9bb8221b5ab`（`develop`） | 3 文件 / +245 −10：`README.md`、`CHANGELOG.md`、`tests/fault/cgroup_test.go`；`-s` 签 DCO | 未 push |
| `kore` | `[agent:sshg-fix] docs(parity): 修正 ssh-guard 版本漂移与写路径旧述，附 task-98 验收报告`（sha 见 `git log -1 -- .agents/verify/sshg-fix.md`） | 3 文件：`docs/PARITY-GAP.md`、`docs/PLUGIN-MATURITY.md`、本报告 | 未 push |

未 amend / 未 rebase / 未 `git add .`；两仓提交均为精确路径。ssh-guard 提交后 `git status --short` 为空。

## 5. 残余与未验证（不掩盖）

| ID | 级别 | 残余 | 证据 | 处置 |
| --- | --- | --- | --- | --- |
| G14 | **P0（阻断产品升级）** | 真写宿主 `/etc/ssh` + reload 仍未执行；所有 apply/rollback 证据均为隔离容器 | `kore/docs/PARITY-GAP.md:40` 与 §G14 行；task-96 审计 §4.3 | 等用户授权后短窗口执行一次（apply → `sshd -t` → reload → 回滚，记前后 sha / mode / 连通性），再新开 ADR；本轮**不升级** |
| cgroup `memory.max` | P1（覆盖） | 真实内存 OOM 未覆盖；只有 `pids.max` 真限制 + SIGKILL 合成桩 | `tests/fault/cgroup_test.go` | 需要可写 memory 控制器且能稳定制造 OOM 的宿主再补；覆盖前不得称四类齐备 |
| 磁盘满 | P1（披露） | 仍是 UDS 507 合成故障，非真实 `ENOSPC` / 只读盘 | `tests/fault/diskfull_test.go:5-6,24` | 文档已按 B1 口径披露（README / CHANGELOG）；真实 ENOSPC 待补 |
| kill 用例深度 | P1 | 只断言进程退出，未断言 supervisor 退避重启 / `failed` 不无限重拉 | `tests/fault/fault_test.go:171-186`；`PLUGIN-CATALOG.md:114` | 属 §8 DoD 补充项，本轮未动 |
| `presets-check` 判据② | P1（门禁盲区） | 只查 `tests/fault/` 存在 + 至少一个 `func Test`，不查四类、不真跑 | `kore/scripts/presets-check.sh:560-565` | 不在本卡写域；23/23 绿灯不能当四类证明 |
| 0.6.0 包体 E2E 时效 | P2 | 0.6.0 未在容器重跑 c12 全链 | task-96 审计 T6 | 逻辑等同 0.5.3，发布如需包体 E2E 另跑 |

## 6. 诚实边界

1. 本轮**没有**升级产品分级：CATALOG 计数、名单、ADR 均未改；`depth_level=production` 是 0.6.0 已有的元数据轴取值，本轮只把它与产品分级区分清楚。
2. 本轮**没有**真实的 `memory.max` OOM、真实 `ENOSPC`、真机宿主写入；这些仍是缺口，不是被隐藏的通过项。
3. `real_pids_max` 的"真"仅指 cgroup v2 `pids` 控制器真限制成立且真跑；不把 `pids.max` 扩写成"cgroup 超限全场景已过"。
4. 未改任何既有测试、评分脚本、`presets-check` 判据或索引；只新增一个测试文件并订正文档。
5. 本报告中的命令均为本轮真实执行；日志未提交，报告保留命令、退出码与关键输出。
