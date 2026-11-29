---
title: Round 73 · 当前版本资源证据守护实测（v0.1.11 / HEAD e262f4c）
owner: resource-guard
date: 2026-11-30
gate: G-03 / G-19 / G-29 / G-22（只测不改）
status: PASS
---

# Round 73 · 当前版本资源证据守护实测（v0.1.11）

## 0. 结论先行

**当前版本无资源回归。** 五项硬红线（CPU / goroutine / fd / 出站 / ticker）全部 PASS；RSS 的干净对照读数与 v0.1.4 基线齐平（误差 ≤ +1.1 MiB）。

主采一次经宿主 `bin/kored` 启动读到 VmRSS 中位 **17352 KiB**（超 16 MiB 红线、超基线 +2.63 MiB），但**对照实验证明这是共享文件页的计入假象，不是代码回归**：
- 同一份字节完全一致的二进制（sha256 `21c0a5f5…`），从宿主路径跑 = 17352 KiB，从其私有副本跑 = **14744 KiB**，差 2608 KiB 纯粹来自启动路径。
- 现场隔离重编译的 v0.1.11 = **14560 KiB**，同环境 v0.1.4 对照 = **14508 KiB**，与历史基线 14656 KiB 齐平。
- smaps 直接证据：宿主路径的二进制映射 `Rss 4872 / Pss 2436 / Shared_Clean 4872 / Private_Clean 0`；私有副本同一映射 `Rss 4488 / Pss 4488 / Shared_Clean 0 / Private_Clean 4488`。宿主路径把页缓存里的共享页算进了 VmRSS，进程**私有匿名内存（RssAnon）在各版本间基本不变**（4944–5264 KiB）。

按 G-22 未改任何生产代码 / 参数、未调 GC、未改 ADR。按 G-07 贴全部命令 + 退出码 + 原文。

## 1. 被测对象与隔离环境（G-29）

| 项 | 值 |
| --- | --- |
| git HEAD | `e262f4c`（`git rev-parse --short HEAD` exit 0） |
| 版本常量 | `cmd/kored/main.go:17: var version = "0.1.11"`；`./bin/kored version` → `kored 0.1.11` exit 0 |
| 主采二进制 | `/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored`，13,496,482 B，sha256 `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（与 `dist/kore-0.1.11.tar.gz` 内二进制 sha 一致） |
| 构建参数 | `go version -m bin/kored`：go1.26.8 / CGO_ENABLED=0 / GOAMD64=v1 / -trimpath / -buildvcs=false / -ldflags -s -w；deps bbolt v1.5.0、x/sys v0.45.0、yaml.v3 v3.0.1（exit 0） |
| 隔离实例 | `127.0.0.1:51989`（随机高位端口，非 8787）；`--config` + state/run/log/index 全落一次性目录 `.tmp-r73-B6DRNZ/`；沙箱 PID namespace 内 pid=13 |
| 口令 | 随机内存口令经 `admin-password --set --stdin` 写入隔离 0600 配置，argv/报告无明文；`must_change_password: false` 仅设在隔离配置（基线同口径） |
| 启动 | Python `subprocess.Popen([...serve,--config], close_fds=True, start_new_session=True, stdin=DEVNULL, env={PATH,HOME,KORE_HOME,LANG})`——干净 fd 表 |
| 主实例保护 | 全程未碰 8787 / `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `data` / 宿主 `bin/kored`；收尾只读 `ss -ltnp | grep ':8787'` 仍见 LISTEN（exit 0） |

启动与配置关键命令（原文节选，`<pw>` 为口令占位）：

```
$ printf '<pw>' | .../bin/kored admin-password --set --stdin --config <iso>/config.yaml
exit=0  已将口令哈希写入 <iso>/config.yaml（权限 0600）
$ stat -c '%a %n' <iso>/config.yaml
exit=0  600 <iso>/config.yaml
$ Popen(bin/kored serve --config <iso>/config.yaml, close_fds=True, start_new_session=True)
exit=0  pid=13 addr=127.0.0.1:51989
$ getconf CLK_TCK
exit=0  100
$ GET http://127.0.0.1:51989/-/healthz
exit=0  status=200 body={"status":"ok"}
```

## 2. 采集表（每项命令 + 退出码 + 原文；基线 = `.agents/verify/g19-idle-live.md:36-47` v0.1.4）

主采实例：宿主 `bin/kored`，pid=13，端口 51989，启动后 sleep 5 → T0，60s 空闲窗口（无业务流量）→ T1(+65s)，窗口后登录取 metrics。

| # | 指标 | 判据（硬红线） | 主采实测（命令 / exit / 原文） | v0.1.4 基线 | 判定 |
| --- | --- | --- | --- | --- | --- |
| ① | VmRSS（≥5 点中位/min/max） | ≤16 MiB（目标 8 MiB） | 7 点 [17376,17376,17376,17328,17328,17328,17352] KiB → 中位 **17352** / min 17328 / max 17376；RssAnon 中位 5240、RssFile 12112。命令：`for t in 0..60 step10 grep VmRSS/RssAnon/RssFile /proc/13/status`，exit 0 | 14656 KiB（metrics 单点）；VmRSS 多点未记 | 见 §3：主采超线系共享页假象，干净对照 PASS |
| ② | fd（`/proc/<pid>/fd` 计数） | ≤64 | T0=**9** / T1=**9**（`ls /proc/13/fd \| wc -l` exit 0）；鉴权采样 metrics `fds=11` | T0/T1=10、采样 12 | **PASS** |
| ③ | goroutine（真实 `NumGoroutine()`） | ≤20 | `POST /api/v1/auth/login` 200 → `GET /api/v1/system/metrics` 200 → `"goroutines":9`（`internal/core/metrics/metrics.go:58` 调 `runtime.NumGoroutine()`）；旁记 Threads=14。命令 exit 0 | 9，Threads 14 | **PASS** |
| ④ | CPU（utime+stime，60s 差） | ≤60 ms/60s | `awk '{print $14+$15}' /proc/13/stat` T0=3 → T1=4 ticks，Δ=1，×1000/100 → **10 ms/60s**（exit 0） | 0 ms/60s | **PASS** |
| ⑤ | 出站连接 | =0 | `ss -Htnp \| grep 'pid=13' \| grep -v LISTEN`：T0=0 行、T1=0 行（exit 1 = grep 无匹配） | 0 行 | **PASS** |
| ⑥ | ticker 去白名单 | 0 命中 | 全量 `grep -rnE 'time\.NewTicker\|time\.AfterFunc' internal/ cmd/ --include='*.go'` exit 0，仅 1 行 `internal/core/scheduler/loop.go:18: ticker := time.NewTicker(s.tick)`；去 `cert_renew` 与 `^internal/core/scheduler/` 后 exit 1、**0 行** | 同 1 行 / 0 行 | **PASS** |
| ⑦ | healthz | 200 | 就绪 + 收尾两次 `GET /-/healthz` 均 200 `{"status":"ok"}`（exit 0） | 200 | **PASS** |

metrics 原文（主采，exit 0，口令/会话已脱敏）：

```
$ POST /api/v1/auth/login
exit=0  status=200 body={"authenticated":true,"expires_at":"2026-11-29T20:23:46Z"} set_cookie_names=kore_session,kore_csrf
$ GET /api/v1/system/metrics (Cookie: kore_session=<redacted>)
exit=0  status=200 body={"cpu_pct":0,"rss_kib":17488,"disk_used_kib":625495448,"disk_total_kib":1966847136,"load1":2.95,"goroutines":9,"fds":11,"uptime_sec":65}
```

## 3. RSS 偏高根因：共享文件页计入假象（关键判定依据）

主采 VmRSS 17352 KiB 表面超线，但四组对照把原因钉死在「启动路径 / 页缓存共享」，而非代码：

| 对照（同一 60s 空闲协议、同环境、隔离实例） | sha256 前缀 | VmRSS 中位 / min / max (KiB) | RssAnon 中位 | RssFile | metrics rss_kib | CPU |
| --- | --- | --- | --- | --- | --- | --- |
| A. 主采：宿主 `bin/kored`（0.1.11） | `21c0a5f5` | **17352** / 17328 / 17376 | 5240 | 12112 | 17488 | 10 ms |
| B. 宿主二进制的**字节一致私有副本**（0.1.11） | `21c0a5f5`（与 A 完全相同） | **14744** / 14720 / 14792 | 5128 | 9616 | 14864 | 0 ms |
| C. 现场隔离重编译 HEAD（0.1.11，GOPROXY=off） | `47134693`¹ | **14560** / 14548 / 14564 | 4944 | 9616 | 14712 | 10 ms |
| D. v0.1.4 对照（从 dist 解出，同环境） | `3de48562` | **14508** / 14504 / 14536 | 5064 | 9444 | 14720 | 0 ms |
| 历史基线 v0.1.4（g19-idle-live.md:36） | — | —（metrics 单点 14656） | — | — | 14656 | 0 ms |

¹ C 的 sha 与宿主不同是构建环境差异（隔离 GOCACHE / GOMODCACHE），版本同为 0.1.11、体积同为 13,496,482 B、指标与 A/B 一致；被测权威对象仍是 A（与发布 tarball 一致）。

- **A vs B**：同一 sha（字节完全一致），仅启动路径不同，RSS 差 **2608 KiB** → 代码完全相同，排除代码回归。
- **B / C vs D vs 历史基线**：v0.1.11 干净读数 14560/14744 与 v0.1.4 的 14508/14656 齐平（≤ +1.1 MiB 抖动）→ 版本间无内存增长。
- **RssAnon**（进程真正私有的堆）四组 4944–5264 KiB，无版本性增长；差异全在 **RssFile**（文件映射页）。

smaps 直接证据（`Rss / Pss / Shared_Clean / Private_Clean`，同一 `r-xp` 二进制段）：

```
$ python3 <smaps probe> bin/kored            # 宿主路径
MAP 00400000-008d2000 r-xp ... .../kore/bin/kored
   Rss:  4872 kB   Pss:  2436 kB   Shared_Clean: 4872 kB   Private_Clean: 0 kB
$ python3 <smaps probe> .tmp-r73-build-.../kored   # 私有副本
MAP 00400000-008d2000 r-xp ... .../kored
   Rss:  4488 kB   Pss:  4488 kB   Shared_Clean:    0 kB   Private_Clean: 4488 kB
```

宿主路径的二进制代码页被页缓存共享（Pss≈Rss 的一半），VmRSS 把共享页全额计入，才推高到 17352 KiB；进程实际独占内存（Pss / RssAnon）并未增长。相关读数入口：`internal/core/metrics/metrics.go:134-154`（`readRSSKiB()` 读 `/proc/self/status` 的 VmRSS，与本次 /proc 采样同一口径）。

## 4. 判定

- 五项硬红线：**全部 PASS**（CPU 10 ms ≤60、goroutine 9 ≤20、fd 9/11 ≤64、出站 0、ticker 白名单外 0）；healthz 200。
- RSS：干净对照（字节一致私有副本 14744、隔离重编译 14560）与基线 14656 齐平（≤ +1.1 MiB），**PASS**；主采宿主路径 17352 KiB 的超线读数经 A/B 对照 + smaps 证明为共享文件页计入假象，**不构成资源回归**。
- 综合：**当前版本（v0.1.11 / HEAD e262f4c）无资源回归**；不回派优化卡，不调参（G-22）。
- 不作超越竞品断言：本测只做同版本跨路径 / 跨版本同环境对照，无竞品同口径数据。

## 5. 诚实边界

- 单机单实例隔离实例，127.0.0.1:51989（非 8787）；沙箱 PID namespace 内 pid=13，`/proc/<pid>` 采样与进程同 namespace，读数有效。
- CPU 主采 10 ms（1 tick）：基线为 0 ms，属纳秒级抖动内差异，仍远低于 60 ms 红线；对照 D 复现 0 ms。0 tick 不代表零指令，是分辨率内无可测增量。
- goroutine=9 采于 60s 空闲窗口结束后、一次登录 + metrics 请求之后（uptime 65s），与基线口径一致（g19-idle-live.md:45 同）。
- 所有一次性 harness（`.tmp-r73-probe.py` / `.tmp-r73-maps.py` / `.tmp-r73-smaps.py`）、隔离目录（`.tmp-r73-*`）、对照二进制与原始日志（raw txt）在报告落盘后**已全部删除**，工作区不留临时脚本。
- 口令全程内存态，`--stdin` 注入并写入隔离 0600 配置；报告无明文凭据（G-30）。
- verifier 独立复跑由 lead 另派（G-09），本卡不兼任。
