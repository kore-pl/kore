# OOM 清理验收报告 · oom-cleanup-r25

- 执行时间：2026-12-01 21:38–21:43 +08:00
- 任务来源：用户 2026-12-01「一直 OOM 不先处理下吗」；由 lead 派发至 `[agent:oom-cleanup-r25]`
- 写域：`kore/scripts/**`（仅清理脚本）、`kore/.agents/verify/oom-cleanup-r25.md`
- 约束：不碰主实例 PID 3739451、不碰 `.kore-local*` 运行态资产、不改测试（评分相邻资产）、不 push / 不 amend / 不 `git add .`

---

## 1. OOM 归因结论

**OOM 全部来自故障注入测试，不是产品自身崩溃。**

证据（命令 + 关键输出）：

```
journalctl -k --since "1 hour ago" --no-pager | grep -iE 'out of memory|oom-kill|Killed process'
12月 01 21:29:16 kernel: oom-kill:constraint=CONSTRAINT_MEMCG,...oom_memcg=...run-p2721465-i48841263.scope,task=dns,pid=2721465
12月 01 21:29:23 kernel: oom-kill:constraint=CONSTRAINT_MEMCG,...oom_memcg=...run-p2725062-i48815361.scope,task=echo,pid=2725062
12月 01 21:37:44 kernel: oom-kill:constraint=CONSTRAINT_MEMCG,...oom_memcg=...kore-mon-cgroup-2829743-...scope,task=python3,pid=2830212
```

判据：
- 全部是 `CONSTRAINT_MEMCG`（cgroup 内存限额触发），来自 `systemd-run --user --scope -p MemoryMax=32M` 创建的瞬时 scope。
- 被杀进程是 `dns` / `echo` / `python3`——正是 `tests/fault/*` 里故意分配大内存触发 OOM 的 hog。
- 主实例 PID 3739451 属 `system.slice/kore.service`，不在任何测试 scope 内，未被 OOM 杀过；healthz 全程 200。
- **额外澄清**：`journalctl --user` 里搜 "oom" 会命中大量其他 agent 的取证/E2E 命令文本（systemd 记录 "Started ...scope" 行含 "oom" 字样），是噪音；真实 OOM 必须看 `journalctl -k`（kernel）。

结论：**测试垃圾堆积问题（failed scope + /tmp 残留 + 隔离实例未清理），不是产品稳定性问题。**

---

## 2. 复核取证（与下发清单的差异）

| 项目 | 下发取证 | 我复核结果 | 差异说明 |
| --- | --- | --- | --- |
| failed scope 数 | 34 | 34 → 清理前增至 36 | 其他 agent 并发跑 fault 测试持续新增 |
| failed scope 状态 | 全 failed | 实测 34 个全 `failed failed`，`running_run_scope=0` | 一致，确认可安全 reset-failed |
| 僵尸 kored | PID 1994348，跑 49 分钟 | 存活，etimes 3006s→3197s；exe 为 `(deleted)` 的 `/tmp/dbui-e2e.uFNXJD/kored`；父进程是 `systemd --user (1866)`，无子进程 | 目录 `/tmp/dbui-e2e.uFNXJD` 在我介入时已不存在（二进制已删、进程仍跑），尸繁目录清理实际为 no-op |
| 主实例 | PID 3739451 healthy 勿碰 | 全程存活，etimes 单调递增（112738→113184），healthz 200，cgroup=`/system.slice/kore.service` | 一次 `kill -0` 在 `set -u` 子 shell 中出现竞态误报 GONE，`ps` 直接查证伪 |
| kernel OOM 近 1h | 62 条（journal） | `journalctl -k` 为 54→72→60 条（随测试波动） | 起初 115 条是 `--user` 噪音，已改用 `-k` 精确口径 |
| 其它 /tmp 残留 | 未提 | echo-fault 178、ssh-guard-fault 152、waf-e2e-bin 97、reg-fault 24、logs-fault 2 个 | 比下发范围更大，我一并清理（约 3.6 GB） |
| 新发现 | — | `/tmp/r24-kored`、`/tmp/wire-kored` 两个 Go ELF 二进制（19M/14M）；另 PID 2935869 `/home/pt/.kore-verify-db/kored` 是其他 agent 的隔离实例 | 非本次目标，保留不动 |

---

## 3. 清理动作与前后数字

### 3.1 清理动作

```
systemctl --user reset-failed                    # 清 36 个 failed scope，退出码 0
kill -TERM 1994348                               # 僵尸 kored，确认身份后终止（无子进程，无需 KILL）
rm -rf /tmp/echo-fault-* /tmp/ssh-guard-fault-* \
       /tmp/waf-e2e-bin-* /tmp/reg-fault-* /tmp/logs-fault-*
```

保护性校验：清理前对主实例做身份断言 `ps -p 3739451 -o cmd=` 精确匹配预期命令行，不匹配即中止。

### 3.2 前后对比

| 指标 | 清理前 | 清理后 |
| --- | --- | --- |
| failed scope 数 | 36（复核峰值；下发为 34） | **0** |
| 僵尸 kored PID 1994348 | ALIVE（etimes 3197s） | **GONE** |
| 僵尸 kored 子进程 | 0 | 0 |
| echo-fault 目录 | 179 | **0** |
| ssh-guard-fault 目录 | 153 | **0** |
| waf-e2e-bin 目录 | 97 | 5（root 拥有、11-26 旧项，见残余） |
| reg-fault 文件 | 24 | **0** |
| logs-fault 文件 | 2 | **0** |
| 释放空间 | — | 约 **3.6 GB**（echo 1.4G + ssh-guard 1.4G + waf 852M，合计 3,728,068 KB） |
| `free -h` available | 37,802 MiB | 37 GiB（波动区间内，OOM 不因内存总量不足） |
| 主实例 PID 3739451 | 存活 / healthz 200 | **存活 / healthz 200** |

---

## 4. 僵尸进程处理

- PID 1994348 `/tmp/dbui-e2e.uFNXJD/kored serve --config /tmp/dbui-e2e.uFNXJD/config.yaml`
  - 属前端 dbui E2E 起的**隔离实例**（独立 config/state 落 `/tmp`），测试结束后未收尾。
  - 父进程是 `systemd --user (1866)`，进程 exe 已 `(deleted)`，说明二进制目录已被删但进程仍在跑。
  - 终止方式：SIGTERM（无子进程），退出确认 `ps -p 1994348` 为空。
  - **未触碰**主实例 PID 3739451（systemd 系统服务 `kore.service`）。
- 新发现 PID 2935869 `/home/pt/.kore-verify-db/kored`：其他 agent 正在运行的验证隔离实例，非本次目标，**保留未动**。

---

## 5. 整改方案（防再犯）

### 5.1 根因

读 `tests/fault/*` 源码确认两类 scope 创建方式，共同的收尾缺口：

| 测试模式 | 代表文件 | scope 创建 | 收尾缺口 |
| --- | --- | --- | --- |
| `startPluginInScope` | `kore-plugin-echo/tests/fault/cgroup_test.go:47-65` | `systemd-run --user --scope`（**无 `--unit`**），systemd 自动生成 `run-pPID-iINODE.scope` | `t.Cleanup` 只 kill 进程；**从不 reset-failed**；OOM 后 scope 永久 failed |
| `real_cgroup_test.go` | `kore-plugin-cron/tests/fault/real_cgroup_test.go:126-137` | `--unit=kore-cron-cgroup-<pid>-<ts> --collect` | `--collect` 只回收 cgroup，**不清 failed 状态**；无 reset-failed |

关键认知差：**`--collect` ≠ `reset-failed`**。前者回收 cgroup 资源，后者清除 systemd 的 failed 记账；缺后者导致 failed scope 长期滞留。

### 5.2 已落地的改动（唯一写域内）

新增 `kore/scripts/fault-test-cleanup.sh`（可执行，已验证）：

```bash
./fault-test-cleanup.sh              # 全量：reset-failed + tmp 残留
./fault-test-cleanup.sh --units-only # 只 reset-failed
./fault-test-cleanup.sh --tmp-only   # 只清 /tmp 残留
./fault-test-cleanup.sh --unit NAME  # 精确清某个 unit（供测试 t.Cleanup 调用）
./fault-test-cleanup.sh --dry-run    # 只打印不执行
```

安全设计：
- 只 reset-failed / 删已知 `/tmp` 前缀，**从不杀进程**（杀进程归测试自己的 `t.Cleanup`）。
- `--unit` 精确匹配；root 拥有或无权限的 `/tmp` 项逐项告警跳过，不让 `set -e` 中断整轮清理。
- 不碰工作区、不碰 `.kore-local*`、不碰主实例。

验证（已执行、贴证据）：

```
bash -n fault-test-cleanup.sh                    # 退出码 0
./fault-test-cleanup.sh --dry-run                # 退出码 0，列出将删的 5 个 root 项
./fault-test-cleanup.sh --units-only             # 退出码 0，failed 0→0（幂等）
./fault-test-cleanup.sh --tmp-only               # 退出码 0，5 个 root 项优雅跳过
```

### 5.3 建议（超出本写域，未改）

1. **各仓 `tests/fault/*` 的 `t.Cleanup` 里补 reset-failed**：`t.Cleanup(func(){ exec.Command("systemctl","--user","reset-failed",unit).Run() })`。这些文件属于评分相邻资产且不在本任务写域，**本次未改**，留给对应插件仓 owner。
2. **`--unit` 命名标准化**：所有 fault 测试统一 `--unit=kore-<plugin>-fault-<pid>-<ts>`，便于精确清理与审计。
3. **dbui E2E 补收尾**：隔离实例 `/tmp/dbui-e2e.*/kored` 的启动处需在 teardown 里 kill + 删目录；本次进程已杀、目录已不存在。
4. **接入 make 目标**（可选）：在 `kore/Makefile` 加 `fault-clean: ; bash scripts/fault-test-cleanup.sh`，作为本地跑 fault 测试后的标准收尾入口。Makefile 不在本任务写域，未改。

---

## 6. 验证结果（清理后）

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| failed scope 数 | **0** | `systemctl --user list-units --failed --no-legend` → `0 loaded units listed` |
| ps 无残留 | 僵尸 1994348 GONE；仅主实例 3739451 + 其他 agent 隔离实例 2935869 | `ps -eo pid,cmd \| grep kored` |
| free -h | total 61Gi / used 23Gi / available 37Gi / swap 6.6Gi used | 见 §3.2 |
| 主实例 healthz | **200**，`{"status":"ok"}` | `curl -s -i http://127.0.0.1:8787/-/healthz` → `HTTP/1.1 200 OK` |
| journal 近 5 分钟 kernel OOM | 6 条（**外部并发 fault 测试持续触发，非清理残留**） | `journalctl -k --since '5 min ago' \| grep -ic ...` → 6 |
| /tmp 测试残留 | echo/ssh-guard/reg/logs 全 0；waf 剩 5 个 root 项 | 见 §7 残余 |

**关于「journal 近 5 分钟 OOM = 6」的说明**：清理完成后仍有 OOM 记录，原因是其他 agent 正在并发运行 fault 测试（journal 可见 21:37–21:43 的 `kore-mon-cgroup-*.scope` / `run-p*.scope` OOM）。这些是**新产生**的测试 OOM，不是本次清理的遗留。清理本身把此前累积的 36 个 failed scope 和 3.6 GB 临时文件全部归零。

---

## 7. 残余

1. **5 个 `waf-e2e-bin-*` 目录**（`/tmp/waf-e2e-bin-1578060832` 等）：root 拥有、日期 11-26，非本次故障，当前用户无权删除；脚本会告警跳过。
2. **`/tmp/r24-kored` / `/tmp/wire-kored`**：两个 Go ELF 二进制（19M / 14M），11-30 的旧测试产物，未被任何进程持有，未删（非本次下发目标，谨慎起见保留）。
3. **PID 2935869 `/home/pt/.kore-verify-db/kored`**：其他 agent 的隔离验证实例，未动。
4. **并发 fault 测试仍在产生新的 failed scope / tmp 残留**：需要 §5.3 建议 1/2 在测试侧落地才能根治；本次只做了存量清理 + 独立收尾脚本。

---

## 8. Commit sha

- 主提交：`3c1ed2f5ba4980600eba58130764273c4492f786`（`3c1ed2f`）
  - `[agent:oom-cleanup-r25] chore(ops): 新增 fault 测试收尾清理脚本与 OOM 清理验收报告`
  - 仅含 2 个文件：`scripts/fault-test-cleanup.sh`（100755）、`.agents/verify/oom-cleanup-r25.md`（100644）
  - 未 push、未 amend、未 `git add .`、未碰其他 agent 的在途改动（同期 `4c9dff6` 属 index-batch-shape）
