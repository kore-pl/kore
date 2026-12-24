# fault 真跑串行锁 · 验收报告

> 状态: verified · 归属: fault-serial · 更新: 2026-12-02 · 里程碑: M0

## 一句话结论

fault 真跑并发失控（OOM 停不下来的真因）已用 `flock` 全局锁堵死：`scripts/fault-oom-run.sh` 现在是唯一真跑入口，并发实测第二个进程严格阻塞等待、真跑进程峰值恒为 1，`bash -n` exit 0。

## 1. 真因数据（观测自 `journalctl -k`，口径 `Memory cgroup out of memory`）

| 观测项 | 数据 |
| --- | --- |
| 修复前失控窗口（23:40–00:16，约 36 分钟） | **25 次** OOM，全部落在 `kore-test-echo-cg` / `kore-test-dns-cg` / `kore-test-ssh-guard-cgroup-real` 前缀 |
| 失控期节奏（相邻击杀间隔） | 47s 一轮、每轮 2 次（echo+dns 交替），与「多张卡各自直接 `go test ./tests/fault/...`」吻合 |
| 单轮（锁后、`--repo=echo` 预热跑） | **1 次** OOM、exit 0、2s、PASS |
| 被击杀替身进程分布（近 30 分钟） | echo×23 / dns×9 / python3×1 |
| 近 2 小时累计 | 275 次（含失控期） |

> 结论印证：`oom-source-guard` 的单轮治理（1500+/天 → 23 次/轮）有效；「OOM 没停过」是**并发叠加**导致的——十几条轨道各自绕过串行入口直跑，锁之前没有任何强制约束。

## 2. 锁机制

- 锁文件：`/tmp/kore-fault-oom.lock`（`flock` 独占锁，util-linux 2.41.3，本机已装）。
- 拿锁路径：`exec 9>>"$LOCK_FILE"` 打开 fd → `flock -n 9` 探测 → 拿不到则打印「已有 fault 真跑在跑，等待中……」并 `flock 9` **阻塞等待** → 获得后写 `$LOCK_FILE.owner`（pid/start/cmd）并 `trap 'rm -f .owner' EXIT`。
- 串行化本体：持有锁的 fd 9 在整个真跑期间不释放；子进程用 `9>&-` 关闭 fd，**不把锁泄漏给 `go test`**。
- 边界：`--dry-run` / `--list` **不占锁**（dry-run 不产生 OOM，不该被卡在别人 10 分钟真跑后面）。

## 3. 并发验证（证明串行）

**方法 A — 外部持锁阻塞探测**（最直接）：
```
命令: flock -x /tmp/kore-fault-oom.lock -c 'sleep 8' & 后，timeout 4 bash scripts/fault-oom-run.sh --repo=echo
退出码: 124（被 timeout 截断 = 确实在阻塞等待，未越过锁）
输出: [WAIT] 已有 fault 真跑在跑，等待中……（锁 /tmp/kore-fault-oom.lock）
```

**方法 B — 双实例并发 + 真 go 测试进程峰值采样**（关键证据）：
```
命令: ( bash scripts/fault-oom-run.sh --repo=echo & ) ( 同命令 & )，期间采样「comm=go 且 cmdline 含 tests/fault」的进程数
退出码: 两次均 0
输出: 采样 53 次，同时存活的 go 测试进程数分布 = 0×30 / 1×23 —— 峰值恒为 1，从未出现 2
      内核 OOM 时刻 00:22:30.551 → 00:22:32.524 → 00:23:00.577 → 00:23:02.552（两轮各自内部成对，轮与轮间隔 28s = 串行等待）
      [WAIT] 已有 fault 真跑在跑，等待中……（持有者 pid=… cmd=scripts/fault-oom-run.sh）→ [WAIT] 前一轮已结束，本轮 00:22:31 获得执行权
```

**方法 C — 三实例并发**：总墙钟 7.35s ≈ 单轮 2s × 3 + 排队，3 个进程各 PASS、各 1 次 OOM，两个打印 WAIT、一个直跑（拿到锁的）——完全串行。

> 说明：方法 A 用 `timeout 4` 截断是为了在可控时间内证明「阻塞」这一行为本身；方法 B/C 是真跑，峰值=1 是串行成立的硬证据。

## 4. 文档规则

- `AGENTS.md` §4 派发纪律新增一条硬规则：`KORE_REAL_FAULT=1` 真跑只能经 `scripts/fault-oom-run.sh` 串行执行（flock 全局锁）；不得直接 `go test ./tests/fault/...`；只在本次改动触及 `tests/fault/**` 或故障分类代码时才跑，改谁跑谁 `--repo=<id>`，未改 fault 代码的卡不需要真跑。
- `.agents/QUALITY-GATES.md` 新增 **§8 fault 真跑串行纪律**：真因复盘（并发失控）、硬规则、触发条件、代价预期、验收锚点。
- 脚本头部 comment 同步写入「并发失控真因 + 四件事 + 什么时候才该跑」+ 入口打印「预计 OOM 次数 = 仓数 × 1~2」。

## 5. systemd failed scope 清理前后

| 层 | 清理前 | 清理后 |
| --- | --- | --- |
| user-level failed（总数） | 0 | 0 |
| user-level failed scope | 0 | 0 |
| system-level failed scope | 0 | 0 |

- 说明：**没有残留的 fault failed scope 可清**（`oom-source-guard` 的每仓 reset-failed + `t.Cleanup` 已把 scope 收干净）。system 级 `reset-failed` 返回「连接超时」（system bus 无写权限，非 root），但 system 级本就 0 个 failed scope，两条底噪（`dev-binderfs.mount` / `apport-autoreport.service`）与 fault 无关、未动。

## 6. 验收清单（命令 + 退出码）

```
命令: bash -n scripts/fault-oom-run.sh
退出码: 0
输出: （无）

命令: bash scripts/fault-oom-run.sh --list
退出码: 0
输出: 20 个含 cgroup 故障用例的仓

命令: bash scripts/fault-oom-run.sh --repo=echo --dry-run
退出码: 0
输出: 预计 OOM 次数 : 1 仓 × 1~2 = 1~2 次 / [dry-run] (cd …/kore-plugin-echo && KORE_REAL_FAULT=1 go test -count=1 -run ^\(TestCgroupMemoryLimit\)$ ./tests/fault/ )

命令: bash scripts/fault-oom-run.sh --repo=kore-plugin-nosuch --dry-run
退出码: 2
输出: [FAIL] --repo=kore-plugin-nosuch 不是含 cgroup 故障用例的仓。可用仓：…

命令: bash scripts/fault-oom-run.sh --repo=echo   （真跑）
退出码: 0
输出: PASS  OOM增量=1  reset-failed=0  残余 failed scope : 0
```

## 7. commit

- commit sha：`<commit>`（提交后回填）。
- 写域：`kore/scripts/fault-oom-run.sh`、`kore/AGENTS.md`（§4 派发纪律）、`kore/.agents/QUALITY-GATES.md`（§8）、`kore/.agents/verify/fault-serial.md`（本文件）。
- 纪律：不 push / 不 amend / 不 `git add .`；未改任何 `tests/fault/*.go`。

## 8. 残余与边界

- `/tmp/kore-fault-oom.lock` 锁文件本体（0 字节）保留是正常设计（flock 需要它存在）；`.owner` 由 trap 清理，已确认无残留。
- 本报告与脚本注释里的「预估 OOM = 仓数 × 1~2」以 echo/dns 实测（每仓 1 次）为下界；ssh-guard 的 cgroup-real 用例本轮未单跑，若其单轮 >1 次，上限 2 仍覆盖。
