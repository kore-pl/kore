# v1.0 gate 真机证据采集报告（host-evidence）

> 采集时间：2026-12-08 16:17–16:21 CST（Asia/Shanghai） · 采集者：host-evidence（lead 子任务） · 工作区：`/home/pt/Work/GolandProjects/kore-pl`（内核仓在 `kore/`）
> **全程只读**：未改宿主配置、未重启/停止任何服务、未装包、未删除。root 只读命令一律经 `dsh-root`。
> `dsh-root` 审计日志 `~/.local/state/dsh/root-exec.log` 写入失败（`只读文件系统`）是沙箱限制，所有 `dsh-root` 命令退出码透传、不受影响；下文不再重复该警告行。
> 本文按惯例**不提交**（保持 untracked）。不含任何明文口令。
> 判据来源：`docs/V1-GOALS.md:87`（§2 第 5 类「兼容」）、`docs/PARITY-GAP.md:81`（G06）、`docs/COMPATIBILITY.md:91,114`。

## 0. 本次要回答的缺口

PARITY-GAP G06（`docs/PARITY-GAP.md:81`）原文保留边界：**真机 / arm64 真机 / systemd / 开机自启 / cgroup 硬限额 / SELinux·AppArmor / CI** 均未验证。
本次只在本机做只读真机取证：能证的落原文，不能证的明确写**未验证**，不外推容器冒烟/arm64 仿真结果。

---

## 1. systemd（已证）

### 1.1 命令原文 + 退出码 + 关键输出

```
$ dsh-root systemctl status kore --no-pager
exit 0
● kore.service - kore 内核（kored，root 服务；特权动作零交互）
     Loaded: loaded (/etc/systemd/system/kore.service; enabled; preset: enabled)
     Active: active (running) since Tue 2026-12-08 15:53:59 CST; 24min ago
 Invocation: 862b2de68edb4d68ade3c1ededc4fd09
   Main PID: 3571072 (kored)
      Tasks: 25 (limit: 75223)
     Memory: 15.4M (peak: 19.1M)
     CGroup: /system.slice/kore.service
             ├─3571072 /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml
             ├─3571103 /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state/plugins/site/0.9.0/bin/site
             └─3571107 /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state/plugins/terminal/0.2.3/bin/terminal
```

同一命令 journal 段的关键启动日志（原文，仅摘相关行）：

```
{"level":"WARN","msg":"环境降级","detail":"SELinux 未强制（disabled），策略拦截不可依赖"}
{"level":"INFO","msg":"插件进程降权已启用：插件将以 kore-<id> 运行","kernel_uid":0}
{"level":"INFO","msg":"以低权身份拉起插件进程","plugin_id":"site","pid":3571103,"user":"kore-site(uid=994,gid=969)"}
{"level":"INFO","msg":"以低权身份拉起插件进程","plugin_id":"terminal","pid":3571107,"user":"kore-terminal(uid=993,gid=968)"}
{"level":"INFO","msg":"invoke 在途字节预算","budget_bytes":16777216,"budget_source":"default(无 cgroup 限额，16 MiB)","charge_factor":2,"memory_limit_bytes":0,"memory_hint":"未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 16 MiB 运行，无额外内存限制建议"}
{"level":"INFO","msg":"kore ready","pid":3571072,"version":"0.1.16","socket":"/home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-run/kore.sock","addr":"127.0.0.1:8787"}
```

```
$ dsh-root systemctl show kore -p Id -p ActiveState -p SubState -p MainPID -p ExecStart -p User -p FragmentPath -p Restart -p KillMode
exit 0
Id=kore.service
ActiveState=active
SubState=running
FragmentPath=/etc/systemd/system/kore.service
Restart=on-failure
MainPID=3571072
ExecStart={ path=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored ; argv[]=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml ; ignore_errors=no ; start_time=[Tue 2026-12-08 15:53:59 CST] ; stop_time=[n/a] ; pid=3571072 ; code=(null) ; status=0/0 }
User=root
KillMode=mixed
```

```
$ dsh-root systemctl is-enabled kore
exit 0
enabled

$ systemctl list-unit-files kore.service
exit 0
UNIT FILE    STATE   PRESET
kore.service enabled enabled

1 unit files listed.
```

### 1.2 结论

- **已证**：`kore.service` 由 systemd 以系统服务（非 `--user`）管理；Active=running；MainPID=3571072；启动时间 2026-12-08 15:53:59 CST；User=root；ExecStart 指向工作区 `kore/bin/kored serve --config .../kore/.kore-local.yaml`；FragmentPath=`/etc/systemd/system/kore.service`；Restart=on-failure；KillMode=mixed。
- **已证（开机自启）**：`is-enabled`=`enabled`、`list-unit-files` STATE/PRESET 均 `enabled`；unit 文件 `[Install] WantedBy=multi-user.target`。
- 与既有证据一致：`.agents/verify/deploy-d2.md:27,35`（旧 PID 1100765、2026-11-30 02:40:52 CST，同为系统服务非 `--user`）。本次为当前时刻的新采样，非重复造证据。

---

## 2. cgroup v2（文件系统已证；生产硬限额未证）

### 2.1 命令原文 + 退出码 + 关键输出

```
$ stat -fc %T /sys/fs/cgroup
exit 0
cgroup2fs

$ cat /proc/3571072/cgroup
exit 1
cat: /proc/3571072/cgroup: No such file or directory

$ dsh-root cat /proc/3571072/cgroup
exit 0
0::/system.slice/kore.service

$ cat /proc/3571103/cgroup
exit 1
cat: /proc/3571103/cgroup: No such file or directory

$ dsh-root cat /proc/3571103/cgroup
exit 0
0::/system.slice/kore.service
```

普通用户读不到 `/proc/<pid>/cgroup`（沙箱隐藏），已按任务要求用 `dsh-root` 取到真实值。

```
$ dsh-root sh -c 'for f in memory.max memory.high memory.current memory.low; do echo -n "$f="; cat /sys/fs/cgroup/system.slice/kore.service/$f 2>&1; done'
exit 0
memory.max=max
memory.high=max
memory.current=16216064
memory.low=0

$ dsh-root ls -la /sys/fs/cgroup/system.slice/kore.service/
exit 0
（cgroup.controllers / cgroup.events / cgroup.procs / cpu.max / memory.max / memory.high / pids.max 等控制文件均存在；此处仅摘目录首 40 行）

$ dsh-root ls -ld /sys/fs/cgroup/kore
exit 2
ls: cannot access '/sys/fs/cgroup/kore': No such file or directory
```

```
$ dsh-root cat /etc/systemd/system/kore.service
exit 0
User=root
NoNewPrivileges=false
ExecStart=/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml
Restart=on-failure
RestartSec=2
KillMode=mixed
Delegate=yes
LimitNOFILE=65536
UMask=0022
WantedBy=multi-user.target
```

```
$ curl -s http://127.0.0.1:8787/-/healthz
exit 0
{"status":"ok","invoke_budget":"16 MiB","invoke_budget_source":"default(无 cgroup 限额，16 MiB)","memory_limit":"unknown","memory_advice":"未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 16 MiB 运行，无额外内存限制建议"}
```

### 2.2 kore 是否用 transient unit / cgroup 给插件设限额（只读 grep）

```
$ grep -rnE "systemd-run|transient|MemoryHigh|MemoryMax|memory.high|memory.max|cgroup" docs internal cmd scripts Makefile --include="*.go" --include="*.md" --include="Makefile" | head -80
（exit 2 来自 head 导致的 SIGPIPE「写入错误: 断开的管道」，grep 本身有命中）
```

关键命中（原文 file:line）：

- `docs/DECISIONS/0049-privilege-direct-execution.md:73`：cgroup 资源限额 `MemoryMax/CPUQuota/TasksMax` —— **否**；`BuildSystemdRunArgv` 只设 `StandardOutput`/`StandardError`，一条限额都没设；需要就上 cgroup v2。
- `docs/DECISIONS/0018-privilege-model.md:283`：`systemd-run` 曾提供的 cgroup 限额**从未启用**；ADR-0049 起 root 动作改为内核直接 `exec`。
- `docs/RESOURCE-MODEL.md:181,183,193`：理想态要求 `Delegate=yes` + `/sys/fs/cgroup/kore` 可写，探测方式为读 `kore.slice/memory.high` 原值并写回同值；无委派则降级纯监控 + WARN。
- `docs/COMPATIBILITY.md:130`：委派可写性探测 = 试写 `/sys/fs/cgroup/kore/.probe` 的 `memory.high` 并回滚。
- `internal/core/envprobe/{probe.go:71-74,report.go:38-64,collect.go:27}`：只有 cgroup 形态 / 委派 / 降级的**探测与上报**，未见生产代码向 `<id>.slice` 写限额。
- `internal/core/filewrite/realfault_integration_test.go:57,480-492`：64 MiB `memory.max` 真跑仅存在于**测试用例**（`systemd-run --user --scope -p MemoryMax=64M` 起隔离 kored 并核对 scope 的 `memory.max`），不是生产 unit 形态。

### 2.3 结论（不编造）

- **已证**：cgroup v2 已挂载（`cgroup2fs`）；kored 与插件 site 均在 `0::/system.slice/kore.service`；unit 设 `Delegate=yes`；`memory.max`/`memory.high` 控制文件存在但值为 `max`。
- **未验证（明确）**：本机**不能**实测生产形态的 `memory.high`/`memory.max` 硬限额——`/sys/fs/cgroup/kore` 委派子树不存在、`kore.service` cgroup `memory.max=max`/`memory.high=max`、`memory.current≈15.4 MiB`、`healthz.memory_limit=unknown`、启动日志明示「无 cgroup 限额」。要实测须创建委派子树 / 写 cgroup 控制文件 / 起受控隔离实例，均超出本次只读边界。
- 已有 cgroup OOM 真跑证据（`.agents/verify/sslf-real.md:12,84`、`.agents/verify/pg-cgroup.md:57`、`.agents/verify/real-fault-suite.md:103`、`.agents/verify/invoke-budget.md:66` 等）全部是 `systemd-run --user --scope -p MemoryMax=…` 的**隔离测试实例**，不能外推为生产 unit 形态限额已证；`.agents/verify/b1-real-faults.md:156` 已明确留白「生产形态插件 cgroup 限额 未验证」。

---

## 3. MAC：AppArmor / SELinux（真实状态）

```
$ cat /sys/module/apparmor/parameters/enabled
exit 0
Y

$ command -v aa-status
exit 0
/usr/sbin/aa-status

$ dsh-root aa-status --enabled
exit 0
（该开关只用退出码表示状态，无 stdout；exit 0 = AppArmor 已启用）

$ dsh-root aa-status
exit 0
apparmor module is loaded.
220 profiles are loaded.
128 profiles are in enforce mode.

$ dsh-root aa-status | grep -i kore
exit 1
（无 kore 相关 profile）
```

```
$ command -v getenforce
exit 1
（无输出：未安装）

$ getenforce
exit 127
bash: getenforce: 未找到命令

$ dsh-root getenforce
exit 1
sudo: 'getenforce': command not found

$ ls -ld /sys/fs/selinux
exit 2
ls: cannot access '/sys/fs/selinux': No such file or directory
（`/sys/fs/selinux/enforce` 亦不存在）
```

**结论**：AppArmor 内核模块已启用（真实状态，220 profile / 128 enforce），但**没有 kore 专用 profile**，kored 与插件未被 AppArmor 约束；SELinux 未安装/未强制（无 `getenforce`/`sestatus`，无 `/sys/fs/selinux`，且 kored 启动日志 WARN「SELinux 未强制（disabled）」）。
**未验证**：MAC 策略拦截用例（被拦时 kored 给出可读错误）——本机既无 kore AppArmor profile 又无 SELinux enforcing，无法触发；只证到**降级告警路径**（启动 WARN），不证拦截效果。全程未开/关任何安全模块。

---

## 4. 已有证据盘点（避免重复造证据）

- `.agents/verify/deploy-d2.md:27,35`：先前 systemd 状态证据（系统服务 `kore.service`，非 `--user`；旧 MainPID 1100765；Start 2026-11-30 02:40:52 CST）。
- `.agents/verify/b1-real-faults.md:143,156`：生产 unit `Restart=on-failure` + `RestartSec=2`、未设 `MemoryMax`、`:26` 有 `Delegate=yes`；并明确「生产形态插件 cgroup 限额 未验证」。
- `.agents/verify/oom-cleanup-r25.md:26,40,84`：主实例属 `system.slice/kore.service`、全程未触碰。
- `.agents/verify/privilege-critical-path.md:103`：S2 判据 `systemctl show -p User == root` 为设计级提案；本次由 §1.1 真机命令补齐。
- `docs/VERIFY-ROOT.md:5,69,87`：配套脚本说明——当时 `NoNewPrivs=1`、只能交付脚本 + `--dry-run`，真跑须用户在有 root 的机器上执行；其 STEP 判据 `is-active/is-enabled`、`show -p User` 已由本次只读命令取证。
- `.agents/verify/selfupdate-final-gate.md`：对 `systemd|cgroup|apparmor|selinux|systemctl|aa-status` 全零命中，**未覆盖**这些项。
- 容器边界已被反复声明：`.agents/verify/compat-matrix-smoke.md:209`、`.agents/verify/compat-matrix-smoke-r2.md:410,413`、`.agents/verify/compat-doc.md:41`、`.agents/verify/round2-doc-sync.md:62,147`（systemd / 开机自启 / cgroup 硬限额 / SELinux·AppArmor 未验证）。
- MAC 降级告警已多处记录：`.agents/verify/restart-activate.md:229`、`.agents/verify/final-restart.md:38`、`.agents/verify/ops-restart-verify.md:115`、`.agents/verify/m1-final-acceptance.md:97`、`.agents/verify/ui-review-shots.md:14`。
- `.agents/verify/root-manageability.md:15,306`：LSM 列表含 apparmor、无 selinux；AppArmor 对 euid 0 的约束**未实测**。`.agents/verify/r5-plugin-demotion.md:316,443`：SELinux/AppArmor enforcing 全链路未实测。
- `make compat-info` 已有效据：`.agents/verify/m0-consistency-r5.md:25`（exit 0）、`.agents/verify/m1-core-acceptance.md:30`（五目标交叉产物全出）。本次不重跑。

结论：本次新增的是**当前时刻生产 unit 的 systemd 状态 + 自启 + 本机 MAC 真实状态 + 生产形态 cgroup 无限额**；与上述既有证据不重叠，且未把容器/隔离 scope 结果冒充真机。

---

## 5. 网络与审计（快照）

```
$ ss -tnp
exit 0
（普通用户 Process 列为空，无法归因）

$ dsh-root ss -tnp | grep -i kored
exit 1
（无 kored 相关 TCP 行）

$ dsh-root ss -tnp | grep -iE "kored|kore-|site|terminal"
exit 1
（kored / kore-site / kore-terminal 均无 ESTAB 连接）

$ dsh-root ss -tnp | grep -c users:
exit 0
450   ← 宿主全部 ESTAB（含进程归因）

$ dsh-root ss -tlnp | grep 8787
exit 0
LISTEN 0 4096 127.0.0.1:8787 0.0.0.0:* users:(("kored",pid=3571072,fd=12))
```

**结论**：快照时刻（16:20 CST）kored 及其插件的 ESTAB TCP 连接数 = **0**；`ss -p` 归因有效性由 8787 LISTEN 归属 kored 反证。注意这是**瞬时快照**，不是 60 s 采样；严格 G-19 `make idle` 口径本次未跑，不声称。宿主其余 450 条 ESTAB 分属 docker-proxy / nats-server / live-* / verge-mihomo 等，与 kore 无关。

### 5.1 kored 只读 audit 子命令（存在，但本机取不到数）

```
$ dsh-root ./bin/kored --help
exit 1
sudo: './bin/kored': command not found   ← dsh-root 需绝对路径

$ dsh-root /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored --help
exit 0
... audit     查询审计记录（--since 必填，--action 过滤，--csv 导出） ...

$ dsh-root /home/pt/Work/GolandProjects/kore-pl/kore/bin/kored audit --help
exit 2
用法: kored audit --since <RFC3339> [--action <action>] [--csv] [--limit N]

$ dsh-root /home/pt/.../bin/kored audit --since 2026-12-08T00:00:00+08:00 --limit 5
exit 4
audit: 状态库打开失败（state-dir=）: store: 状态目录不可用: 路径为空

$ dsh-root /home/pt/.../bin/kored audit --config <cfg> --since ...
exit 2
flag provided but not defined: -config

$ dsh-root env KORE_STATE_DIR=/home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state /home/pt/.../bin/kored audit --since 2026-12-08T00:00:00+08:00 --limit 5
exit 4
audit: 状态库打开失败（state-dir=/home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state）: store: 状态库已被占用: /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state/state.db（持有者 pid=3571072）
```

**结论**：`audit` 只读子命令**存在**（不是「不存在」）；但主实例的 `state.db` 被运行中的 pid=3571072 独占，未停机/未改配置的前提下取不到审计记录 → **本机审计取证未验证**。

---

## 6. 已证 / 未证 对照表

| 判据（出处） | 本机已证 | 未证 / 边界 |
| --- | --- | --- |
| V1-GOALS §2#5 CI 10 发行版矩阵（`V1-GOALS.md:87`） | 容器冒烟 10/10 + arm64 仿真 PASS（既有证据，非本次） | 10 发行版**真机** + **arm64 真机** + **CI 接入** 未证 |
| `make compat-info`（`V1-GOALS.md:87`） | 既有 exit 0 证据（`m0-consistency-r5.md:25`、`m1-core-acceptance.md:30`） | 本次未重跑（不重复造证据） |
| systemd 管理 kore.service（G06 边界） | Active=running / MainPID=3571072 / ExecStart / 启动时间 / User=root / Restart=on-failure / KillMode=mixed / FragmentPath | — |
| 开机自启（G06 边界） | is-enabled=enabled；list-unit-files enabled/enabled；WantedBy=multi-user.target | — |
| cgroup v2 存在 | cgroup2fs；进程在 `0::/system.slice/kore.service`；unit `Delegate=yes` | — |
| cgroup 硬限额（G06 边界） | 控制文件存在 | **未验证**：memory.max/high=max，无 `/sys/fs/cgroup/kore`，healthz memory_limit=unknown；已有 OOM 证据均为隔离 scope |
| AppArmor 真实状态（G06 边界） | enabled=Y；220 profiles / 128 enforce | kore 无专用 profile；拦截用例未验证 |
| SELinux（G06 边界） | 本机未安装/未强制（无 getenforce、无 `/sys/fs/selinux`、kored WARN disabled） | enforcing 真机拦截用例未验证 |
| 空载出站 0（V1-GOALS §2#6 / G-19） | 快照 ESTAB kored=0；8787 LISTEN 归属 kored | 60s `make idle` 口径未跑 |
| 审计只读子命令 | 子命令存在（`kored audit --since …`） | 主实例 state.db 独占 → 审计记录未取证（exit 4） |

## 7. 只能靠跨发行版真机 / CI 补的

1. **10 发行版真机**：每发行版自带内核 + systemd + 真实文件系统；容器共享宿主内核 `7.0.0-44-generic` 不能外推（`COMPATIBILITY.md:114`）。
2. **arm64 真机**：现有 PASS 是 QEMU 用户态仿真（`PARITY-GAP.md:81`），不代表真机性能/systemd/cgroup 行为。
3. **CI 接入**：手动容器冒烟未接 CI；act_runner 服务端前置未验证（`COMPATIBILITY.md:114`）。
4. **MAC 拦截**：SELinux enforcing 真机 + AppArmor profile 下发 + kored 可读错误用例；本机两个条件都不具备。
5. **生产形态 cgroup 限额**：需受委派环境创建 `kore.slice/<id>.slice` 并实测 `memory.max/high`，不能用测试 scope 代替。
6. **完整 60s idle / 审计取证**：需在允许起隔离实例或不占用主实例 state.db 的环境执行。

## 8. 本机边界

- 全程只读；未改宿主配置、未重启/停服、未装包、未删除；未开/关任何安全模块；未写 cgroup 控制文件。
- `dsh-root` 审计日志写告警属沙箱限制，退出码透传；PID / cgroup / 连接数均为 16:17–16:21 CST 的瞬时快照。
- 未跑 `make compat-info` / `make idle` / `make check` / 故障注入真跑（耗时或触及运行态；已有独立证据，见 §4）。
- 本文未提交（untracked），不含明文凭据。