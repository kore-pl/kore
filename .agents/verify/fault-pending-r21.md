> 任务: task-172 · 八行合成债登记理由更新（task-166/167/168/169/170/171 六报告落账）· owner: fault-pending-r21 · 日期: 2026-12-01
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.3 / §3 / §7 条件 1 · [file-real](./file-real.md) · [rnode-real](./rnode-real.md) · [rphp-real](./rphp-real.md) · [rpy-real](./rpy-real.md) · [sshg-real2](./sshg-real2.md) · [support-real](./support-real.md)
> 纪律: 单写者；只改 `scripts/fault-synthetic-pending.txt` 八行数据行；其它 12 行数据行逐字不变；八行理由逐字采用各报告建议行原文；未 push、未 amend、未 `git add .`

# fault-pending-r21 · 八行 pending 更新验收报告

## 1. 一句话结论

`scripts/fault-synthetic-pending.txt` 的 file / runtime-node / runtime-php / runtime-python / ssh-guard / discover / process / terminal 八行理由已按六份真实故障注入验收报告的建议行**逐字**更新（file/runtime-php/runtime-python 四类转真、runtime-node 四类转真、ssh-guard disk/cgroup 转真、discover kill/timeout、process kill/disk、terminal kill/disk/timeout），其余 12 行与表头逐字未动；门禁复核 8 pass / 20 warn / 0 fail，八行新理由在 WARN 回显中逐字核对通过。

## 2. 八行 before/after

| id | before（原理由） | after（报告建议行，逐字采用） |
| --- | --- | --- |
| file | 四类共用 fileop.NewFaultError(kind)，无真实物理故障 | kill/timeout/disk 真实注入已落地（真实插件二进制子进程被外部 kill -9：信号终止 + UDS 无响应帧 + 在途 compress 零半归档；慢上游下生产 helloTimeout=2s 真实到期退出码 1；unshare -rm 1MiB tmpfs 真实内核 ENOSPC 打 file.write/file.upload 双写面、零半写零临时残留）；cgroup 机制面真实（systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内核 OOM：memory.max=33554432、oom_kill=1、hog 退出 137）且真实插件二进制在 32M 限额内全链路服务（VmHWM≈15.5MiB<32M、scope 退出码 0）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 13 方法×四类 fileop.NewFaultError(kind) 协议码映射，只证明 classify() 映射、不证明物理真实性；cgroup 方法级 OOM 受 8MiB 上限设计保护不可触发，E_UNSUPPORTED 仍为合成映射 |
| runtime-node | 四类共用 nodeop.NewFaultError(kind)，无真实物理故障 | 四类真实注入已补（KORE_REAL_FAULT=1 真跑通过，commit f62ab32，见 verify/rnode-real.md）；保留的 faultExecutor 合成仅覆盖 FaultError→E_* 协议映射 |
| runtime-php | 四类共用 phpop.NewFaultError(kind)，无真实物理故障 | 四类真实注入已落地（真实 php 子进程外部 kill -9 经生产 guard 拉起/Wait 回收/guard.list 观测 crashed；真实慢停 php 子进程（pcntl SIG_IGN）被生产停止预算 GuardStopTimeout=5s 耗尽后升级 SIGKILL；64 KiB tmpfs 真实内核 ENOSPC 打 use 钉住/guard.add 注册表/子进程 stdout 追加日志三类自有落盘面，回 E_INTERNAL 或 Failed=1 且含 errno 原文；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0 内生产 guard 拉起的真实 php hog 移入 scope 后被内核 OOM killer SIGKILL（memory.events oom_kill=1，hog 自升 oom_score_adj=1000 钉死 victim）+ 同限额对照组 oom=0；以上均由 KORE_REAL_FAULT=1 门控）；残留合成为五方法×四类 phpop.NewFaultError(kind) 协议码映射矩阵，只证明 classify()/classifyGuard() 映射、不证明物理真实性 |
| runtime-python | 四类共用 pyop.NewFaultError(kind)；pip_kill_recovery_test 也走 NewFaultError | kill/ENOSPC/cgroup/timeout 四类真实注入已落地（真实 python3 -m venv 子进程被外部 kill -9 → E_INTERNAL signal: killed；真实 <venv>/bin/pip 被 kill -9 后 bin/pip 与 pyvenv.cfg 完好、同 venv 重试经本地 wheel 真实装包并 pip.list 读回；unshare -rm 内 64 KiB tmpfs：控制组 ENOSPC + python 直写 Errno 28 + 同 argv ensurepip 失败 → E_INTERNAL；systemd 用户 scope MemoryMax=32M+MemorySwapMax=0+OOMPolicy=continue 内 ensurepip 真实 OOM（memory.events oom=1 oom_kill=1）→ E_INTERNAL；黑洞代理下真实慢 pip 子进程由 -overlay 注入的 1s 生产 VenvCommandTimeout 终止并回收 → E_UPSTREAM 上限 1s）；以上均由 KORE_REAL_FAULT=1 门控；残留合成为 helper_test.go faultExecutor 四类×9 方法与 pip_kill_recovery_test killOnceVenvExec 的 pyop.NewFaultError(kind) 方法级矩阵，只证明 classify() 映射、不证明物理真实性 |
| ssh-guard | disk 为 UDS 桩回 507 合成 ENOSPC；cgroup 仅 pids.max 真实 + synthetic OOM 分支；kill/timeout 真实（产品基础级，非 18 产品） | disk/cgroup 已转真实注入（KORE_REAL_FAULT=1 门控真跑 exit 0：tmpfs 真 ENOSPC + 真内核 memory.max OOM SIGKILL，证据 .agents/verify/sshg-real2.md）；常开面仍含 UDS 507 通道语义桩与 synthetic OOM 分支（合成自述关键词保留故登记不撤），v1.1 收口裁决"默认即真"后再移出转硬判据 |
| discover | 四类共用 probe.NewFaultError(kind)，无真实物理故障（支撑件，非 18 产品） | kill/timeout 真实注入已落地（真实探测目标替身 comm+bin 双命中被生产 /proc 扫描认出，外部 kill -9 + Wait 回收后生产复扫 running 翻转并给「未检测到宿主进程且 11211 端口未监听」可读文案；真实慢探测替身由生产 exec.CommandContext 以注入预算 SIGKILL 并回收，分别得到 E_UPSTREAM 探测超时与 version_source=unknown 显式降级，均由 KORE_REAL_FAULT=1 门控）；disk/cgroup 无生产面（hostSource 只读、插件零落盘点、无限额面），未补伪真实用例；残留合成为 3 方法×四类 probe.NewFaultError(kind) 方法级协议码映射，只证明 classify() 映射、不证明物理真实性 |
| process | 四类共用 procfs.NewFaultError(kind)，无真实物理故障（支撑件，非 18 产品） | kill/disk 真实注入已落地（生产 process.kill 对真实 sleep 子进程先两次可读护栏拒绝再真实投递 SIGKILL，killed=true/still_alive=false/WaitStatus 证实死于 SIGKILL/ESRCH 回收/复杀 E_NOTFOUND；64 KiB tmpfs 写满后生产 history/trend 的 StateDir 原子写撞内核 ENOSPC → E_INTERNAL 含 errno 原文、history.json 零半写、无 .state-* 残留，均由 KORE_REAL_FAULT=1 门控）；cgroup/timeout 无生产面（方法不带 context、无限额面）；残留合成为 5 方法×四类 procfs.NewFaultError(kind) 协议码映射 |
| terminal | 四类共用 Manager.InjectFault(terminal.Fault*) 测试钩子；kill_test.go 的真实 SIGKILL 杀 shell 为旁证（支撑件，非 18 产品） | kill/disk/timeout 真实注入已落地（生产 Create 以真实 PTY 拉起 shell 替身、kill -9 后生产 Read 收敛 EOF、Write 回可读域错误「terminal: 会话已关闭」、生产 Wait 回收；64 KiB tmpfs 写满后生产 History 落盘撞内核 ENOSPC → Status 如实披露 errno 原文、终端输入不受阻、session 文件零半写；PTY 从端无读者内核写缓冲打满 → 生产 write 循环回可读 ErrTimeout、部分写契约成立，均由 KORE_REAL_FAULT=1 门控）；cgroup 无生产面；残留合成为 Manager.InjectFault(terminal.Fault*) 四类模拟钩子用例 |

来源映射：file ← file-real.md §6、runtime-node ← rnode-real.md §5、runtime-php ← rphp-real.md §5、runtime-python ← rpy-real.md §4、ssh-guard ← sshg-real2.md §5、discover/process/terminal ← support-real.md §4；八行均按脚本逐字提取（各报告内该 id 的最后一次匹配 = 建议行），替换脚本断言 `new_line == 建议行` 全通过。

## 3. 校验（全部实跑）

```text
数据行数: 20（断言通过）；id 唯一: 20/20（断言通过）
四段格式 id|登记日期|期限|理由: 20/20（断言通过，理由非空且不含 |）
改动范围: git diff --numstat = 8 insertions / 8 deletions（仅 scripts/fault-synthetic-pending.txt）
其余 12 行数据行 + 表头注释: 逐字未变（脚本逐行比对 old[i] != new[i] 仅命中八行索引）
```

## 4. presets-check（改动后实跑）

```text
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
退出码: 0
结果: presets-check: 8 pass, 20 warn, 0 fail（与改动前基线一致：20 条合成登记 WARN 维持，无陈旧条目提示、无新增 FAIL）
八行理由回显: discover / file / process / runtime-node / runtime-php / runtime-python / ssh-guard / terminal 八条 WARN 行的「理由：…」与 pending 行逐字一致（正则逐字核对 8/8 ECHO-EXACT）
```

## 5. 提交

| # | 仓库 | 提交 | 内容 |
| --- | --- | --- | --- |
| 1 | kore（main） | `3ee175d007fe53aa09c49705489636026d51529c` `[agent:fault-pending-r21] chore(scripts): 八仓合成债登记理由按真实注入事实更新（file/runtime-node/runtime-php/runtime-python/ssh-guard/discover/process/terminal 转真）` | 仅 `scripts/fault-synthetic-pending.txt`，8 insertions / 8 deletions，`git commit -s` DCO，精确 add |
| 2 | kore（main） | 本报告单独提交（`git log -1 --format=%H -- .agents/verify/fault-pending-r21.md` 回读） | 仅 `.agents/verify/fault-pending-r21.md`（沿用本仓报告单独提交惯例） |

- 未 push、未 amend、未 `git add .`；提交后 `git status --short scripts/fault-synthetic-pending.txt` 为空。
- 20 条 WARN 均维持登记（各仓存量合成矩阵仍在）：本卡只更新理由，不移动清单成员；按 ADR-0072 §7 条件 1，移出清单转硬判据仍待 lead 对「合成矩阵退役 / 默认即真收口」的裁决。

## 6. 残余与边界

1. **登记成员不变**：八行理由如实缩窄为「真实注入已落地 + 残留合成仅映射层」（discover/process/terminal/ssh-guard 保留各自无生产面类目的披露）；是否删除行/移出清单属 lead 裁决，本卡不改成员。
2. **rnode-real 建议行中的路径口径**：建议行原文写「见 verify/rnode-real.md」（报告建议行逐字采用）；实际报告路径为 `.agents/verify/rnode-real.md`，语义无歧义，按「逐字」契约未改写。
3. **核对方法学记录**：本卡首次回显核对两次误报 MISMATCH，均为核对代码自身缺陷（① 正则锚点 `\]` 错选、② 把 `re.escape` 后的串当纯文本做 `in` 匹配），非门禁回显缺位；最终以 `re.search` + 正确锚点（`）: {id}: 合成故障已登记（期限 v1.1，登记 2026-12-01；理由：{reason}）`）核对 8/8 ECHO-EXACT。
