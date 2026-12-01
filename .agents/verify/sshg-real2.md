> task-170 · ssh-guard disk/cgroup 转真（KORE_REAL_FAULT=1）· 执行 agent: sshg-real2 · 2026-12-01
> 仓：`kore-plugin-ssh-guard`（仅 tests/fault）· 关联：[ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §5 被否方案 C 的 v1.1 落地路径、G-20 判据②
> 纪律：真实优先；skip 打印原文；**不改 pending**；不碰宿主 /etc/ssh；commit 仅 tests/fault。

# sshg-real2 · 磁盘/cgroup 真实故障注入验收报告

## 0. 一句话结论

disk 与 cgroup 两类真实注入已落地并通过真跑：默认（无 `KORE_REAL_FAULT`）全部 skip 且 skip 原文打印、套件 exit 0；`KORE_REAL_FAULT=1` 真跑 exit 0，磁盘拿到**内核真 ENOSPC**（tmpfs 数据页耗尽 + `no space left on device` errno 原文 + 落盘无半写），cgroup 拿到**真内核 OOM killer SIGKILL**（journal `kernel OOM killer` 记录硬断言 + 零信号注入）。commit `ef8deb3`，diff 仅 tests/fault 两文件。

## 1. 真伪分类（改造前 → 改造后）

| 类 | 改造前（ADR-0072 登记口径） | 默认运行面（无门控） | 真跑面（KORE_REAL_FAULT=1） | 真伪判定 |
| --- | --- | --- | --- | --- |
| 磁盘满 | UDS 507 桩合成 ENOSPC（通道语义） | 原样保留 4 用例 | `TestDiskFullRealTmpfsENOSPC`：非特权 user+mount 命名空间内 64K tmpfs 挂**插件自有写路径**，数据页耗尽至内核真 ENOSPC | **真实**（内核 ENOSPC，非桩回包、非权限压制） |
| cgroup 超限 | pids.max 真实 + synthetic OOM 分支（SIGKILL 模拟） | 原样保留 | `real_memory_oom`：`systemd-run --user --scope -p MemoryMax=32M -p MemorySwapMax=0 -p OOMPolicy=continue`，内核 OOM killer SIGKILL | **真实**（memory.max + 内核 OOM killer，测试全程零信号注入） |
| kill -9 / 超时 | 真实（TestKillFault / TestTimeoutFault） | 原样保留 | 不变 | 真实（本卡未动） |

诚实边界：

- 磁盘真跑填的是 64K tmpfs 的**数据页**。tmpfs 的 size 上限只管数据页（空文件/目录创建不占页，实测 200 次建空文件不触发 ENOSPC），因此真耗尽判据 = **新文件首次写入即 ENOSPC**；生产语义等价点 = `KORE_PLUGIN_DATA`（= `KORE_STATE_DIR/plugin-data/<id>`，supervisor 注入的插件数据目录），**不碰 /etc/ssh**、不碰内核 root-action 通道——sshd drop-in 受控写走的内核侧真实 ENOSPC 属内核仓 harness 范畴，本卡不越界。
- OOM 驱动方式 = `GOGC=off`（收集器关闭，分配单调累积）+ 6 MiB 白名单载荷持续请求；**kill 语义本身 100% 内核决定**（memory.max 硬限 + OOM killer），测试代码没有任何一处向进程发信号。
- 默认 skip 意味着常开运行面仍是既有合成/旁证面；门控真跑是 ADR-0072 §5 否决方案 C 的**v1.1 路径**（该否决理由是"先要有四类静态面与实跑面"——ssh-guard 两者已具备：37 RUN 实跑 PASS + 四类关键词齐，故门控真实套件成立）。

## 2. 门控设计

- `KORE_REAL_FAULT≠1` → 两个真实用例 `t.Skipf` 打印原文：
  - 磁盘：`KORE_REAL_FAULT≠1：真实磁盘 ENOSPC 注入默认跳过；通道语义注入（UDS 507 桩）见本文件 TestDiskFull* 各用例`
  - cgroup：`KORE_REAL_FAULT≠1：真实 cgroup memory.max OOM 默认跳过（默认口径=合成可观测性，见 synthetic_oom_kill）；置 KORE_REAL_FAULT=1 后运行`
- `KORE_REAL_FAULT=1` → 实跑；宿主能力缺失时**同样如实 skip 并打印探测失败原因**（磁盘：`unshare --user --map-root-user --mount` 挂 tmpfs 探测；cgroup：用户 scope 带 MemoryMax/OOMPolicy 属性探测，probe 命令 `-- true`）。
- 磁盘内层防递归：外层在命名空间内自重执行同一测试二进制（`-test.run=^TestDiskFullRealTmpfsENOSPC$` + 内层标记 env），并断言内层输出含 `--- PASS: TestDiskFullRealTmpfsENOSPC`——**内层若被静默跳过按失败处理**，杜绝"跳过被当成已覆盖"。
- 短 socket 目录：两个真实用例的 UDS 监听都用 `os.MkdirTemp("", "sshg-*")` 短前缀，隔离宿主长 GOTMPDIR（ADR-0072 §2.3 dns 教训）。
- 插件子进程环境：剔除宿主残留 `GOMEMLIMIT`（实测其与 `GOGC=off` 组合会让收集器提前介入、掩盖真实 OOM），再追加 `GOGC=off`。

## 3. 真跑证据（2026-12-01 本机：kernel 7.0.0-44-generic · systemd 259.9 · go1.26.8 · cgroup v2）

### 3.1 磁盘（TestDiskFullRealTmpfsENOSPC，0.24s PASS）

```
diskfull_test.go:242: 内层 user+mount 命名空间真实 ENOSPC 用例通过：tmpfs 64K 完全填满 + fail-closed + 落盘无半写
```

- 受控写 fail-closed，note 实测原文（插件自己拼的 errno 字面值，内核真返回）：
  `白名单已在本次运行内生效，但保存到磁盘失败：write /tmp/sshg-disk-…/plugin-data/.whitelist-2748521679.tmp: no space left on device；插件重启后会丢失，请检查插件数据目录权限`
- 断言链：`added=true`（内存生效）+ note 含 `保存到磁盘失败` / `no space left on device` / `本次运行内生效` / `插件重启后会丢失`；count=1。
- **无半写**：耗尽的 tmpfs 上 `os.ReadDir` 逐项核对，只允许 `.fill-*` 填充文件——无 `whitelist.json`、无任何 `.whitelist-*.tmp` 残留（插件原子写盘 CreateTemp 成功→Write ENOSPC→自动清理临时文件，实测命中该路径）。
- 移除路径同口径：`removed=true`、count=0、note 含 `写盘失败` + `no space left on device`（断言 PASS）。
- 磁盘满不崩插件：`kore.shutdown` 优雅退出 exit 0。
- 自证耗尽：填充后探测文件首次写入必须 ENOSPC（`assertDirExhausted`），非 ENOSPC 即判"注入态不真实"。

### 3.2 cgroup（TestCgroupLimitFault/real_memory_oom，0.14s PASS）

```
cgroup_test.go:390: 真实 memory.max OOM：内核 OOM killer SIGKILL 命中 · err=signal: killed · stderr 首行=""
cgroup_test.go:397: 真实 oom kill：在途请求无响应帧（读取失败=EOF）· 进程 SIGKILL 退出
cgroup_test.go:414: 内核侧证据：用户 journal 记录 kernel OOM killer 命中该单元 sshg-cgroup-oom-806568-4.scope
```

- 判定：`exec.Wait` 得 `Signaled()==SIGKILL`（实测 `err=signal: killed`；systemd-run --scope 下 OOM 被杀进程即 scope 内唯一进程=插件，`exec.WaitStatus` 直接给信号而非 exit 137）。
- **零信号注入**：测试代码无任何 `Process.Signal`；SIGKILL 只可能来自内核 OOM killer。
- 内核侧后验证据：`journalctl --user -u <unit>` 命中 `The kernel OOM killer killed some processes in this unit.`（systemd 259 用户管理器记录；journaling 可用时**硬断言**——有单元记录但缺 OOM 行即 FAIL；journaling 不可用时降级为日志说明，判据仍以 SIGKILL+零信号注入为准）。
- 可观测性（与合成分支同口径）：kill 后在途请求无成功响应帧（读 EOF/错误）；收到成功响应帧即 FAIL。

### 3.3 同套件既有真实用例（对照，未改动）

```
cgroup_test.go:162: real cgroup pids.max=1：非 0 退出 + 可读原因 · err=exit status 2 · stderr 首行="runtime: failed to create new OS thread (have 2 already; errno=11)"
```

## 4. 验收命令与退出码（全部真跑）

| # | 命令 | 退出码 | 耗时 |
| --- | --- | --- | --- |
| ① | `cd kore-plugin-ssh-guard && GOWORK=off GOCACHE=/tmp/gocache-sg2 GOTMPDIR=/tmp/gotmp-sg2 go test -count=1 ./tests/fault/...` | **0** | 2.604s（真实用例 SKIP：`--- SKIP: TestDiskFullRealTmpfsENOSPC`） |
| ② | `KORE_REAL_FAULT=1 GOWORK=off GOCACHE=/tmp/gocache-sg2 GOTMPDIR=/tmp/gotmp-sg2 go test -count=1 ./tests/fault/...` | **0** | 3.197s（真实用例实跑 PASS） |
| ③ | `GOWORK=off GOCACHE=/tmp/gocache-sg2 GOTMPDIR=/tmp/gotmp-sg2 go test ./...` | **0** | 根 0.083s + boundary 0.316s + fault 2.590s |

辅助门禁：`gofmt -l .` 无输出（exit 0）；`GOWORK=off go vet ./...` exit 0。
diff 范围：`git status --short` 仅 `M tests/fault/cgroup_test.go`、`M tests/fault/diskfull_test.go`（521 insertions / 1 deletion，无既有用例删除——`git diff | grep "^-func Test"` 零命中）。

## 5. 建议 pending 行（**本卡未改清单**，`kore/scripts/fault-synthetic-pending.txt:36` 现行原文）

```
ssh-guard|2026-12-01|v1.1|disk 为 UDS 桩回 507 合成 ENOSPC；cgroup 仅 pids.max 真实 + synthetic OOM 分支；kill/timeout 真实（产品基础级，非 18 产品）
```

建议更新为（lead/ADR owner 裁决后由 scribe 落账）：

```
ssh-guard|2026-12-01|v1.1|disk/cgroup 已转真实注入（KORE_REAL_FAULT=1 门控真跑 exit 0：tmpfs 真 ENOSPC + 真内核 memory.max OOM SIGKILL，证据 .agents/verify/sshg-real2.md）；常开面仍含 UDS 507 通道语义桩与 synthetic OOM 分支（合成自述关键词保留故登记不撤），v1.1 收口裁决"默认即真"后再移出转硬判据
```

理由：ADR-0072 §1.1c 合成检测按关键词命中——`cgroup_test.go` 的 `synthetic_oom_kill` 分支及其"合成桩，不是真实 cgroup 限制"自述**原样保留**（它是常开降级面），检测仍会命中；**保留登记 + 更新理由**是唯一自洽选项，直接移出清单会让门禁判据② c 在常开面上 FAIL。若后续裁决"门控真跑即满足 v1.1 真实注入"（§7.1），应连同一并退役合成分支的自述措辞后再移出。

## 6. 残余与边界

1. **内核侧**：sshd drop-in 受控写的真实 ENOSPC（内核 root-action harness）不在本卡范围（不碰 /etc、不改内核仓）；UDS 507 通道语义用例继续覆盖"内核报 ENOSPC 时插件的错误形状"。
2. **清单**：`fault-synthetic-pending.txt` 按任务卡未改；建议行见 §5，落账归 lead/scribe。
3. **宿主依赖**：门控真跑依赖非特权 userns（AppArmor 限制放开时才可用）+ systemd 用户 scope 的 MemoryMax/OOMPolicy + memory 控制器委托 + 用户 journal；不可用宿主如实 skip 并打印原因，不影响默认模式门禁（默认 skip 模式 exit 0）。
4. **实施中的两处实验修正**（已在最终代码收敛，不影响结论）：①`GOMEMLIMIT=math.MaxInt64` 不是合法 env 语法（runtime 直接 fatal）→ 改为剔除该变量只设 `GOGC=off`；②tmpfs size 上限不管 inode/空文件 → 耗尽判据从"创建失败"改为"首次写入失败"，并删除与既有 chmod 用例口径不一致的 `whitelist.Persisted` 断言（`Persisted()` 在 path 非空时恒为 true，落盘失败信号在 note 里）。
5. **OOM 驱动的确定性**：GOGC=off 下分配单调累积，实测 1 轮 6 MiB 载荷即触发（0.14s）；若未来 Go runtime/内核行为变化导致挂住，测试以"挂住=静默失败"FAIL 并保留现场 stderr，不会静默通过。

## 7. 交付物

- commit：`ef8deb3`（`[agent:sshg-real2] test(fault): 磁盘/cgroup 转真实故障注入（KORE_REAL_FAULT=1 门控）`，`git commit -s` 签 DCO，精确路径两文件，未 push / 未 amend / 未 `git add .`）
- 改动文件：`tests/fault/diskfull_test.go`（+300：真实 ENOSPC 用例 + 探测/填充/自证辅助）、`tests/fault/cgroup_test.go`（+222/-1：real_memory_oom 子用例 + scope 探测/环境覆盖/journal 证据辅助）
- 生产代码、helpers_test.go、fault_test.go、既有断言、pending 清单：零改动
