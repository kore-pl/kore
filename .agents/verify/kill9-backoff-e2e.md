# kill -9 崩溃退避重试 · 真机 E2E 验收报告（task-78 / B2）

> 状态: verified（独立实测；非 implementer）· 归属: kill9-e2e（verifier）· 更新: 2026-12-01 · 里程碑: M5
> 分支 main · 构建时 HEAD `b9b2a4d2f29270590da8319a02879e437b1e63bc` · 不 push / 不 amend / 不 `git add .`
> 依据: [ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md)、[task-74 单测验收](supervisor-backoff.md)、[backoff_test.go](../../internal/core/supervisor/backoff_test.go)。
> 执行契约：**真 `kill -9`、隔离实例、时间线以实测为准**；不碰主实例（8787）运行态配置。

## 1. 结论

**真机主管线成立**：`kill -9` 后确有新进程自动拉起（kill→ready 实测 1018.6–1023.8 ms，审计 crash→retry 1004.2–1012.8 ms）；注入启动失败后按 **1s/2s/4s** 三次重试并 `plugin.retry_exhausted`（`attempts=3`、`next_delay=0s`），保持 `failed`、pid=0、无子进程；显式 enable 在 **24.2 ms** 内立即重启并清零计数；主动 disable（Stop）在「ready 态」与「崩溃后 1s 退避窗口内」都不会被自动重试复活。

**但任务卡 B2 第 3 条文字与 ADR-0071 语义冲突（详见 §7）**：任务卡写「连续三次 kill -9（每次 ready 后再杀）→ 1s/2s 退避、第三次失败耗尽」，实测三次「ready 后再杀」全部是 **1s**（1010.4/1004.2/1009.8 ms）且**不会耗尽**——因为 `markReady` 成功即清零连续失败计数（ADR-0071 §1.1/§1.3）。耗尽只能由「连续 3 次启动失败」触发，实测该路径为 1s/2s/4s（不是 1s/2s）。

## 2. 环境与对象

| 项 | 实测值 |
| --- | --- |
| 源码 | 构建时 `HEAD=b9b2a4d`；实测期间并发文档提交使 HEAD 前进到 `f500c6b`，`git diff --name-only b9b2a4d..f500c6b -- internal cmd` **为空**，被测代码与当前 HEAD 一致 |
| 二进制 | `/tmp/b2e2e/bin/kored`，`kored 0.1.15`，协议 `kore.plugin.v1`，`go build` exit 0 |
| 插件 | `site 0.10.2`（`lifecycle=resident`），包 sha256 `5a8e3aa9…f5a8d4`，与 dist 旁 `.sha256` 一致；安装到 `/tmp/b2e2e/state/plugins/site` |
| 隔离实例 | `--config /tmp/b2e2e/config.yaml`，state/run/log 全在 `/tmp/b2e2e`，监听 `127.0.0.1:18997`，kored pid 3206597（uid=1000，非 root） |
| 主实例 | 8787 的 kored pid 3739451（root）全程未变；本轮**未改动**主实例运行态配置 |
| 时间窗口 | 2026-11-30T18:30:38Z ~ 18:32:12Z（UTC）= 2026-12-01 02:30–02:32（+08:00） |
| 测量口径 | 状态 5 ms 轮询 + 本地 HTTP；`kill→ready` 含轮询与本地 HTTP 往返（故比 1s 多约 18–24 ms）；退避间隔以审计服务端 `at` 计算 |

> 运行形态边界：kored 以 uid=1000 运行，日志明确 `kored 非 root：插件降权未生效`；`site` 声明 `requires_root:true`，本轮只验证 supervisor 生命周期与只读 `site.list`，**不验证 nginx 写/重载等需 root 动作**。本机无 nginx，`site.list` 返回 `nginx_mode=off`、`count=0`。

## 3. 时间线（真机实测）

| 阶段 | 本地动作时刻 (UTC) | 关键实测 | 结果 |
| --- | --- | --- | --- |
| baseline | 18:30:38.609 | enable 后 `state=ready` | pid 3207785 |
| P1 | 18:30:38.616 | crash 38.617793807 `attempts=1 next_delay=1s`；retry 39.628216516（+1010.4 ms）；**kill→ready 1022.0 ms** | 新 pid 3215509 ready；`site.list` HTTP 200 |
| P2 | 18:30:39.743 | crash 39.745006524 `attempts=1 1s`；crash→retry 1004.2 ms；**kill→ready 1018.6 ms** | 新 pid 3215606 ready；invoke 200 |
| P2b | 18:30:40.884 | crash 40.885050071 `attempts=1 1s`；crash→retry 1009.8 ms；**kill→ready 1020.4 ms** | 新 pid 3215670 ready；invoke 200 |
| P3 | 18:30:41.998 | crash 41.999845044 `attempts=1 1s`；retry 相对 crash 偏移 **[1000.3, 3009.7, 7019.1] ms**，相邻间隔 **[1000.3, 2009.3, 4009.4] ms** | `plugin.retry_exhausted` 49.027615456（crash 后 7027.8 ms）；`state=failed` pid=0 |
| P4 | 18:30:54.094 | 耗尽后 `POST enable` HTTP 200，**响应 24.2 ms**，响应内 `state=ready pid=3216334` | 立即重启，无 1s 等待 |
| P4b | 18:30:54.096 | crash 54.096925023 `attempts=1 1s`；**kill→ready 1023.8 ms** | 新 pid 3216394；证明 enable 后计数已清零 |
| P5a | 18:30:55.216438313 | ready 态 disable → `stopped` pid=0；再 `kill -9` 旧 pid 3216394 → **ESRCH(errno=3)** | 2 s 后仍 `stopped` pid=0；disable 后 crash/retry 事件 0/0 |
| P5b | 18:30:57.258 | crash 57.259880569 `attempts=1 1s`；**kill→disable 22.6 ms**（1s 退避窗口内） | disable 事件 57.272026592；3 s 后 `stopped` pid=0；disable 后 retry 事件 0、crash 事件 0、无子进程 |

补充探针（goroutine 生命周期，弱证据）：ready 时 `/system/metrics` goroutines=10；kill 后 1s 退避窗口首采样 11、随后 10；重拉 ready 后 10；disable 后 9。**Go runtime 定时器无法从外部枚举**，该数据只作辅助（见 §10）。

## 4. 审计事件（`GET /api/v1/audit?since=…`，服务端时间 UTC）

| # | 时间 (UTC) | 动作 | 结果 | detail |
| --- | --- | --- | --- | --- |
| 1 | 18:30:38.617793807 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3207785`, `err=signal: killed` |
| 2 | 18:30:39.628216516 | `plugin.retry` | ok | `from=failed`, `restarts=0` |
| 3 | 18:30:39.745006524 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3215509` |
| 4 | 18:30:40.749176921 | `plugin.retry` | ok | `from=failed`, `restarts=0` |
| 5 | 18:30:40.885050071 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3215606` |
| 6 | 18:30:41.894830488 | `plugin.retry` | ok | `from=failed`, `restarts=0` |
| 7 | 18:30:41.999845044 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3215670` |
| 8 | 18:30:43.000188896 | `plugin.retry` | error | `err=E_UPSTREAM: 拉起插件 site 失败：fork/exec …/site: permission denied` |
| 9 | 18:30:45.009503217 | `plugin.retry` | error | 同上（第 2 次失败） |
| 10 | 18:30:49.018937353 | `plugin.retry` | error | 同上（第 3 次失败） |
| 11 | 18:30:49.027615456 | `plugin.retry_exhausted` | error | `attempts=3`, `next_delay=0s`, 同 err |
| 12 | 18:30:54.074489105 | `plugin.retry` | ok | `from=failed`, `restarts=3`（显式 enable 恢复） |
| 13 | 18:30:54.096925023 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3216334` |
| 14 | 18:30:55.109689737 | `plugin.retry` | ok | `from=failed`, `restarts=3` |
| 15 | 18:30:55.216438313 | `plugin.disable` | ok | `state=ready` |
| 16 | 18:30:57.24454914 | `plugin.enable` | ok | `state=ready` |
| 17 | 18:30:57.259880569 | `plugin.crash` | error | `attempts=1`, `next_delay=1s`, `pid=3216468` |
| 18 | 18:30:57.272026592 | `plugin.disable` | ok | `state=failed`（退避窗口内主动 Stop） |

关键被判据：

- `plugin.crash` 的 `attempts`/`next_delay`：4 次崩溃全部 `attempts=1`、`next_delay=1s`（成功 ready 后清零）。
- 耗尽：`plugin.retry_exhausted attempts=3 next_delay=0s`，与 ADR-0071 §1.6 一致。
- 重试成功：`plugin.retry ok from=failed`；失败重试 detail 只有 `err`（见 P2-1）。

## 5. PID 序列与状态机核对

PID 序列（主链）：

```
3207785 (baseline ready)
  → 3215509  (P1: kill -9 → 1s → ready)
  → 3215606  (P2: 再 kill → 1s → ready；清零)
  → 3215670  (P2b: 第三次 ready 后 kill → 仍 1s → ready；仍不耗尽)
  → [P3: 入口去执行位 → 3 次启动失败 → 无新 pid，failed]
  → 3216334  (P4: 显式 enable，24.2 ms 内 ready)
  → 3216394  (P4b: kill → 1s → ready)
  → 3216468  (P5b: enable → ready → kill)
  → [P5b: 22.6 ms 内 disable → stopped，无重拉]
```

| 迁移 | ADR-0071 期望 | 实测证据 |
| --- | --- | --- |
| ready → failed | 记 crash（attempts/next_delay），调度第 1 次 1s | #1/#3/#5/#7/#13/#17；`state=failed`、pid=0 |
| failed → starting → ready | 到期重拉，成功清零 | #2/#4/#6/#14；新 pid 与 kill→ready ~1s |
| starting → failed | 失败累加，未达 3 次继续退避 | #8/#9/#10；间隔 1s→2s→4s |
| failed（耗尽） | `attempts=3`、`next_delay=0s`、不再调度 | #11；之后 5 s 无新事件、pid=0、无子进程、`restarts=3` |
| failed → starting（显式 enable） | 取消重试、清零、立即尝试 | P4：24.2 ms 内 ready；随后 P4b crash 仍 `attempts=1/1s` |
| ready / failed → stopped（Stop） | 取消待执行重试，不得被复活 | P5a（ESRCH、0 事件）；P5b（退避窗口内 disable，3 s 后 0 retry） |

状态机**未新增状态**：实测只出现 `ready / starting / failed / stopped`，退避等待期保持 `failed`，与 ADR-0071 §1.3 一致。

## 6. 判据逐项

| # | 判据 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | 真 `kill -9` 后自动重启 | ✅ | P1/P2/P2b/P4b 均换新 pid 并 ready；`site.list` HTTP 200 |
| 2 | 约 1 s 后新 pid ready | ✅ | crash→retry 1004.2–1012.8 ms；kill→ready 1018.6–1023.8 ms |
| 3 | 连续 3 次 ready 后 kill → 1s/2s 耗尽 | ❌ 不成立 | 实测 3×1s、不耗尽（见 §7）；成功即清零是 ADR 语义 |
| 4 | 连续 3 次启动失败 → 1s/2s/4s 耗尽 | ✅ | 间隔 1000.3 / 2009.3 / 4009.4 ms；`retry_exhausted` |
| 5 | 耗尽后 `failed` 不再拉起 | ✅ | 5 s 后仍 failed/pid=0；事件数不增；无子进程 |
| 6 | 显式 enable 清零并立即重启 | ✅ | 24.2 ms 响应内 ready；下次崩溃 `attempts=1/1s` |
| 7 | 主动 Stop 后 kill 不触发重启 | ✅ | ready 态 disable 后 kill 旧 pid=ESRCH，0 事件；退避窗口内 disable 后 3 s 0 retry |
| 8 | 主实例 8787 零改动 | ✅ | pid 3739451 未变、healthz 200、运行态文件 mtime 未变（见 §11） |

## 7. 与任务卡 B2 第 3 条的偏差（必须先对齐）

任务卡原文：「连续三次 `kill -9`（每次 ready 后再杀）：1s/2s 退避、第三次失败耗尽 → failed 不再拉起」。

实测与 ADR-0071 都表明该表述不成立，且**两处偏差**：

1. **成功 ready 即清零**（[backoff.go](../../internal/core/supervisor/backoff.go) `markReady` 清零 `retryAttempts`，ADR-0071 §1.1「计数清零：启动成功（markReady）」）。因此「每次 ready 后再杀」永远从 1s 起算：P1/P2/P2b 三次实测 crash→retry 分别 1010.4/1004.2/1009.8 ms，`plugin.crash` 三次全部 `attempts=1 next_delay=1s`，**不会累计到耗尽**。
2. **耗尽序列是 1s/2s/4s，不是 1s/2s**（ADR-0071 §1.1 `RetryMax=3`、`RetryBase=1s`、`RetryMaxDelay=4s`）。实测间隔 1000.3/2009.3/4009.4 ms，第三次尝试后 `retry_exhausted`。

**裁定建议**：任务卡改为两条可验收判据——①「ready 后连续 3 次 `kill -9`：每次约 1 s 重拉、不耗尽（复位语义）」；②「注入插件入口不可执行等启动失败：1s/2s/4s 三次后 `failed` + `plugin.retry_exhausted`，不再拉起」。不要按原文字判实现失败，否则会把符合 ADR 的行为判成缺陷。

## 8. P0 / P1 / P2

**P0：无。** 未观察到内核崩溃、数据损坏、越权、无限重启或资源失控。

**P1（验收口径风险，需改任务卡）**：B2 第 3 条「每次 ready 后再杀会耗尽 + 1s/2s」与 ADR-0071 的复位语义和 4s 封顶冲突（§7）。若按卡字面验收会误判；本条是文档/验收卡缺陷，不是代码缺陷。

**P2（观测/计量口径，不阻断）**：

1. **失败重试事件 detail 缺 `from`/`restarts`**：ADR-0071 §1.6 规定 `plugin.retry` detail 含 `from`、`restarts`（失败尝试数），但实测 #8/#9/#10 只有 `err`（[start.go](../../internal/core/supervisor/start.go) `startGuarded` 失败分支用 `detail("err", …)` 整体替换 detail）。单条失败事件无法自证是第几次尝试，只能靠 `retry_exhausted attempts=3` 补齐。
2. **耗尽后显式 enable 不产生 `plugin.enable`**：P4 中 `POST /plugins/site/enable` 的审计只有 `system` 主体 `plugin.retry ok from=failed`，无 `admin` 主体 `plugin.enable`（`manager.Start` 的 recovering 分支有意去重，见 [manager.go](../../internal/core/supervisor/manager.go):121–131）。用户主动恢复在审计里不可归因到 admin；建议 ADR-0071 §1.4 注记该口径，或补一条 admin 审计。
3. **对外 `restarts` 与「启动失败累计」不完全等价**：`View.Restarts` 是启动失败计数（[view.go](../../internal/core/supervisor/view.go):30），但 daemon 在崩溃对账时也 `state.Restarts++`（[serve_daemon.go](../../cmd/kored/serve_daemon.go):232–263）。P1 只有一次成功重拉、无启动失败，API `restarts` 已为 1；P3 耗尽后为 max(崩溃 1, 启动失败 3)=3。告警阈值解释需知道这是两种计数的合并值；建议在 ADR/文档中写清，或拆字段。
4. **「无定时器」只能给行为等价证据**：Go runtime 定时器无法从 HTTP/进程外部枚举；本轮以「超过最大退避窗口（5 s）无新 pid、无新审计、无子进程，goroutine 不增长」+ 单测假时钟 `pendingTimers()==0`（[backoff_test.go](../../internal/core/supervisor/backoff_test.go)）作为等价证据，不宣称直接观测到 timer 对象。

## 9. 命令与退出码（本机实跑）

| 命令 | 关键输出 | 退出码/HTTP |
| --- | --- | --- |
| `GOCACHE=/tmp/gocache-b2e2e GOTMPDIR=/tmp/gotmp-b2e2e go build -trimpath -buildvcs=false -o /tmp/b2e2e/bin/kored ./cmd/kored` | 无输出 | 0 |
| `/tmp/b2e2e/bin/kored version` | `kored 0.1.15` / 协议 `kore.plugin.v1` | 0 |
| `kored install --config /tmp/b2e2e/config.yaml --package …/site-0.10.2.tar.gz --sha256 5a8e…` | `installed site 0.10.2` | 0 |
| `nohup kored serve --config /tmp/b2e2e/config.yaml …` | `kore ready pid=3206597 addr=127.0.0.1:18997` | 后台启动 |
| `GET /-/healthz` | `{"status":"ok"}` | 200 |
| `POST /api/v1/auth/login` | `{"authenticated":true}` | 200 |
| `POST /api/v1/plugins/site/enable` | `state=ready pid=3207785` | 200 |
| `POST /api/v1/invoke/site/site.list` | `nginx_mode=off, count=0` | 200 |
| `GET /api/v1/audit?since=…` | 18 条 `plugin.*` 事件（§4） | 200 |
| `kill -9 <plugin pid>`（Python `os.kill(SIGKILL)`） | kored 日志 `插件进程意外退出 err="signal: killed"` | 无异常 |
| `POST /api/v1/plugins/site/disable` | `state=stopped pid=0` | 200 |
| `kill -TERM <isolated kored pid>` | 100 ms 内退出，18997 关闭 | 0 |

## 10. 诚实边界

1. **非 root 实例**：kored uid=1000，插件降权未生效（同 uid），`site` 的 `requires_root` 动作（nginx-test/reload/dump、vhost 受控写）本轮**不可用也未验证**；`site.list` 因本机无 nginx 返回 `nginx_mode=off`，只能证明「方法调用 200 + 协议结果返回」，不等于站点业务成功。
2. **耗尽用启动失败注入**：P3 通过 `chmod 0644` 去掉 `state/plugins/site/0.10.2/bin/site` 执行位，使后续 3 次重试在 `fork/exec` 阶段失败（审计原文 `permission denied`）；这是为了让计数器连续累计，**不是**「每次杀掉新进程」。
3. **未覆盖**：lazy / oneshot（由 `backoff_test.go` 单测覆盖）；kored 重启后计数清零；跨 kored 重启的崩溃风暴；槽位占满时重试被 `E_RATELIMIT` 消耗预算；root 实例的降权形态；waf fault 套件（ADR-0070 复审条件 #2 仍属 waf 侧，本报告不虚报已闭环）。
4. **时间精度**：kill→ready 为本地 monotonic，含 5 ms 轮询与本地 HTTP 往返（18–24 ms 偏差）；退避序列以审计服务端 `at` 计算，同机时钟。
5. **HEAD 漂移**：构建时 `b9b2a4d`；实测期间并发文档提交把 HEAD 推到 `f500c6b`，`internal/` 与 `cmd/` 无 diff，故被测二进制与当前 HEAD 代码一致；提交基于提交时的 HEAD。

## 11. 清理与 8787 零改动

- 隔离实例：SIGTERM 后 100 ms 退出，`127.0.0.1:18997` 关闭；`/tmp/b2e2e`、`/tmp/gocache-b2e2e`、`/tmp/gotmp-b2e2e` 已删除；无残留 `kored` 或 `site` 子进程。
- 隔离证据：kored `cwd=/tmp/b2e2e`、打开的文件仅 `/tmp/b2e2e/state/state.db` 与 UDS/日志；未读主实例 `state.db`。
- 主实例 8787：pid **3739451 未变**，`/-/healthz` 200；`.kore-local.yaml`、`.kore-local-state/state.db`、`bin/kored` 的 mtime **前后 diff 为空**；本轮**未改动主实例运行态配置**。
- 工作区：本轮只新增本报告；未碰 `.kore-local*`、`bin/kored`、插件仓、索引仓；未 push、未 amend。

## 12. 证据定位

- 策略与状态机：[ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md)；
- 实现：`internal/core/supervisor/{backoff.go,start.go,manager.go,stop.go,instance.go}`；
- 单测口径：[backoff_test.go](../../internal/core/supervisor/backoff_test.go)（假时钟精确断言 1s/2s/4s 与 `pendingTimers()==0`）；
- 本轮原始证据：一次性的 `/tmp/b2e2e/evidence.json` 与 `/tmp/b2e2e/kored.log`，已随隔离实例按 G-29 清理；关键行已逐条转录进 §3/§4，工作区不留临时脚本。
