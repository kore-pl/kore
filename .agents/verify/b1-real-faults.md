# B1 真实故障注入实测：ENOSPC / cgroup（task-85）

> 执行者：`[agent:b1-realfault]`（独立实测，不复用实现者/审计者的合成故障结论）· 2026-12-01 03:07–03:23 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；构建时 HEAD `dc86323b7af0`；二进制 `kored 0.1.15`、协议 `kore.plugin.v1`
> 被测对象：`internal/core/filewrite`（受控写 / 写前备份 / 原子替换）、`internal/core/supervisor`（ADR-0071 退避重启）、cgroup v2 限额
> 契约：真跑或 BLOCKED；不写脚本进仓库；只新增本文件；不 push / 不 amend / 不 `git add .`
> 判据来源：`.agents/verify/waf-grading-audit.md` §6-B1、`AGENTS.md` G-29、`docs/DECISIONS/0071-supervisor-backoff-retry.md`

## 0. 结论（先给结果）

| 项 | 结论 | 一句话证据 |
| --- | --- | --- |
| ENOSPC：可读错误 | **PASS** | HTTP 500 `E_INTERNAL` + `no space left on device`；strace `write(...) = -1 ENOSPC` |
| ENOSPC：无半写 | **PASS** | 目标 sha256 前后一致；`.kore-write-*` 临时文件 0 残留；释放空间后重试成功且 sha 与内容一致 |
| ENOSPC：errno=28 | **PASS** | 同一 tmpfs 控制探针 `OSError errno=28 ENOSPC`；kored 进程 strace 3 条 `ENOSPC` |
| 「>1 MiB 单片段」 | **按设计拒绝** | 1,227,843 B 单请求 → 400 `E_INVALID`「正文 1227843 字节超过本动作上限 262144」，未触盘 |
| cgroup 版本 / 限额 | **PASS** | `cgroup2fs`；scope `memory.max=67108864`、`memory.swap.max=0`、`pids.max=75223` |
| 插件崩溃可读 + ADR-0071 | **PASS** | `echo.crash` → 502 `E_UPSTREAM`；崩溃→就绪 **1003 ms**；审计 `attempts=1 next_delay=1s`、`plugin.retry ok` |
| kored 自身在 64M 下 | **FAIL（P1）** | 2 个并发 7.34 MB invoke → cgroup OOM，`Result=oom-kill`，客户端 curl 52 空响应；无应用层可读错误、scope 无重启 |
| 环境阻塞 | **无** | `unshare -Ur -m` 可用；tmpfs 真实挂载；未使用 dsh-root 兜底 |

**总判定：真跑通。** 环境没有 BLOCKED 项；ENOSPC 三条真实内核路径均可复现；cgroup 限额真实生效。cgroup 项同时暴露 1 个 P1（kored 自身 OOM）与 2 个 P2，见 §4。

> 与 B1 审计的关系：`waf-grading-audit.md` §7.1-B1 指出四类 fault 共用 `NewFaultError(kind)`、没有真实 ENOSPC/cgroup。本报告不复制该结论，而是对**内核受控写与 supervisor** 做真机注入。waf 插件自身的 `tests/fault` 是否要从合成标签改成真注入，不在本卡写域。

## 1. 环境与隔离（G-29）

| 项 | 实测值 / 命令 |
| --- | --- |
| cgroup | `stat -fc %T /sys/fs/cgroup` → `cgroup2fs`；user manager 控制器 `cpu memory pids`；`memory.max` 可由 `systemd-run --user --scope -p MemoryMax=64M` 落地 |
| 用户命名空间 | `unshare -Ur -m true` → exit 0；`mount -t tmpfs -o size=1M tmpfs /etc/nginx/conf.d` 在命名空间内成功，`findmnt` 显示 `tmpfs 1M`；宿主命名空间看不到该挂载 |
| 构建 | `GOCACHE=/tmp/b1e2e/gocache GOTMPDIR=/tmp/b1e2e/gotmp go build -trimpath -buildvcs=false -o /tmp/b1e2e/bin/kored ./cmd/kored` → exit 0 |
| 插件 | `site 0.10.2`（包 sha256 `5a8e3aa9…f5a8d4`，与 dist 旁 `.sha256` 一致）、`echo 0.1.7`；安装到 `/tmp/b1e2e/state`，未启用 resident 插件 |
| 隔离实例 | `--config /tmp/b1e2e/cfg/config.yaml`，state/run/log 全在 `/tmp/b1e2e`，监听 `127.0.0.1:18955`（cgroup 组 `:18956/:18957`） |
| 主实例 | 8787 的 kored **pid 3739451 全程未变**，`/-/healthz` 200；本轮未读写 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` |
| 临时目录 | `/tmp/b1e2e`（证据、配置、二进制）；完成后整体删除，工作区不留脚本 |

**用户命名空间的一个真实限制（已绕过，未改宿主）**：kored 启动时要把通道 socket `chgrp` 到组 `kore`（宿主 gid 971），但 `unshare -Ur` 只映射 uid/gid 0，971 未映射 → `chown ... invalid argument`，kored 退出。处理方式：在命名空间内把 `/tmp/b1e2e/ns-etc/group`（拷贝 `/etc/group` 后把 `kore` 行 gid 改为 0）bind-mount 到 `/etc/group`，仅在命名空间内生效；宿主 `/etc/group` 实测仍为 `kore:x:971:…`。此后 kored 以命名空间 root（宿主 uid 1000）运行，`Root()==true`，`OwnerCheck` 在命名空间内看到 `root:root`，受控写路径成立。该绕行只影响测试环境，不落宿主配置。

## 2. ENOSPC 实测

### 2.1 挂载与触发命令（骨架）

```bash
# 在 unshare -Ur -m 的命名空间内
mount -t tmpfs -o size=1M tmpfs /etc/nginx/conf.d
findmnt -no TARGET,FSTYPE,SIZE,OPTIONS /etc/nginx/conf.d
# → /etc/nginx/conf.d tmpfs 1M rw,relatime,size=1024k,uid=1000,gid=1000,inode64

/tmp/b1e2e/bin/kored serve --config /tmp/b1e2e/cfg/config.yaml   # 隔离实例
# 登录后经真实 HTTP root-action 入口触发受控写（site 插件 action 声明原文）
curl -sS -b cookies -H "X-Kore-CSRF: $CSRF" -H 'Content-Type: application/json' \
  --data-binary @req.json \
  http://127.0.0.1:18955/api/v1/plugins/site/root-action
# req.json = {"action_id":"vhost-write-v1","args":["kore-site-<name>.conf"],"content":"<vhost 片段>"}
```

内容由合法 vhost（`server { listen 80; server_name …; root /var/www/…; }`）加注释填充构成，`vhost-write-v1` 的类目为 `nginx.conf.d`（`/etc/nginx/conf.d/`，文件前缀必须是 `kore-site-`）。

### 2.2 结果（全部为真实 HTTP + 真实文件系统）

| 步骤 | 操作 | 实测输出 | 结果 |
| --- | --- | --- | --- |
| A 基线 | 写 76 B vhost | 200 / `executed:true`；文件 `root:root 0644`，sha256 `0bc8f2bdd527…` | 通 |
| E1 单片段 1.2 MB | 写 1,227,843 B | **400 `E_INVALID`**，`受控写请求非法：正文 1227843 字节超过本动作上限 262144`；目标文件不存在 | 按设计拒绝，未触盘 |
| E2 累计超 1 MB | 连续写 5 × 255,660 B 片段 | 前 4 次 200，累计落盘 **1,022,640 B**；第 5 次（累计将达 1,278,300 B）→ **500 `E_INTERNAL`**，`原子写失败：write /etc/nginx/conf.d/.kore-write-878743202: no space left on device`；`df` 1012/1024 KB（99%）；第 5 个目标不存在 | 真实 ENOSPC |
| E3 原子性 | 目标 76 B 已存在，tmpfs 填满后写 204,546 B | **500 `E_INTERNAL`**，`原子写失败：write /etc/nginx/conf.d/.kore-write-2577852794: no space left on device`；目标 sha256 前后 **相同**（`0bc8f2bd…`，size 76）；`.kore-write-*` 残留 **0**；删除 filler 后重试 **200**，目标 sha256 `33b34b22…` 与内容 sha256 一致 | 无半写 + 可恢复 |
| E4 备份 ENOSPC | `state/backups` 挂 1M tmpfs 并填满；写 82 B 到 81,671 B 已存在目标 | **500 `E_INTERNAL`**，`备份原文件失败（已中止）：write /tmp/b1e2e/state/backups/site/…/kore-site-b1backup.example.conf: no space left on device`；目标 sha256 前后相同（`0797388a…`） | 写前中止，目标未动 |

### 2.3 errno=28 的证明链

kored 的错误文本来自 Go `*PathError`，只含 `no space left on device`，不含数字；数字由两层证据交叉确认：

1. 对 kored 进程 `strace -f -e trace=write` 捕获 3 条真实失败系统调用：

```text
write(11, "xxx…", 243372) = -1 ENOSPC (设备上没有空间)     # E2 第 5 个片段
write(11, "# xxx…", 204546) = -1 ENOSPC (设备上没有空间)   # E3 原子写
write(12, "# xxx…", 32768)  = -1 ENOSPC (设备上没有空间)   # E4 备份复制
```

2. 同一挂载命名空间、同一 tmpfs 的文件系统控制探针（非 kored）：

```text
python_write_exc errno=28 name=ENOSPC strerror=No space left on device
```

即：kored 的失败 `write` 返回 `ENOSPC`，该 errno 在本机/本文件系统上数值为 **28**。验收若要求「错误 JSON 文本里出现 28」，当前实现不满足；本报告按「底层 errno=28 + API 可读文本」判定。

### 2.4 判定

**ENOSPC 真跑通**：可读错误、无半写、errno=28 三项均成立；`filewrite` 的「备份失败即中止」先于审计/写盘（`internal/core/filewrite/filewrite.go:355-365`），原子替换用同目录临时文件 + `fsync` + `rename`（`:400-430`），失败时清理临时文件——与实测一致。

## 3. cgroup 实测

### 3.1 版本与限额

```bash
systemd-run --user --scope -p MemoryMax=64M -p MemorySwapMax=0 --unit=<unit> \
  /tmp/b1e2e/bin/kored serve --config /tmp/b1e2e/cfg/config2.yaml
```

实测（从 kored pid 的 `/proc/<pid>/cgroup` 定位 cgroup）：

| 文件 | 值 |
| --- | --- |
| `memory.max` | `67108864`（64 MiB） |
| `memory.swap.max` | `0` |
| `pids.max` | `75223`（继承 user slice） |
| 初始 `memory.events` | `low=0 high=0 max=0 oom=0 oom_kill=0 oom_group_kill=0` |
| cgroup 形态 | `cgroup2fs` |

### 3.2 插件崩溃：可读错误 + ADR-0071 退避重启（同一 64M scope 内）

- 触发：`POST /api/v1/invoke/echo/crash`（echo 插件按约定 `os.Exit(7)`）。
- 客户端：**502 `E_UPSTREAM`**，`{"code":"E_UPSTREAM","message":"插件 echo 连接已断开"}`——可读。
- kored 日志：`插件进程意外退出 plugin_id=echo err="exit status 7"`（03:19:43.570）→ `插件就绪 plugin_id=echo`（03:19:44.573）。
- 状态轮询：`failed pid=0 restarts=1` → `ready pid=3869992 restarts=1`；crash→ready **1091 ms**（含 50 ms 轮询），日志两点差 **1003.5 ms**，与 ADR-0071 的 1s 首次退避一致。
- 审计（`GET /api/v1/audit?since=…`，时间为 UTC）：
  - `2026-11-30T19:19:43.570295276Z plugin.crash error`，detail `attempts=1 crashes=1 err="exit status 7" next_delay=1s pid=3869837`；
  - `2026-11-30T19:19:44.573769299Z plugin.retry ok`，detail `from=failed restarts=0 crashes=1`。

### 3.3 内存压力：kored 自身被 OOM

| 压力 | 结果 |
| --- | --- |
| 1 个并发 7.34 MB `echo.echo`（body 7,340,044 B） | **200**，0.206 s；`memory.peak=65,282,048`（62.26 MiB，**97.3%** of 64 MiB）；`oom_kill=0` |
| 2 个并发同尺寸请求 | kored 被内核 OOM kill；`systemctl --user show <unit>.scope` → `ActiveState=failed`、**`Result=oom-kill`**、`MemoryPeak=67108864`；两个 curl 均为 **52（Empty reply from server）**，HTTP 状态停在 `100`；kored 日志里没有自身 OOM 的可读错误行；scope 无 `Restart`，进程没有回来 |

结论：64 MiB 外部限额下，单个协议上限级请求已占满 97.3% 限额，第二个并发请求即触发 OOM；**kored 自身的「不静默死 / 错误可读 / 自动重启」三条均不成立**（系统层有 `oom-kill` 记录，但应用层无结构化错误；ADR-0071 只覆盖插件进程，不覆盖 kored 自身）。

## 4. 发现（P0–P2）

### P0

无。未发现数据损坏、越权写入或宿主配置被改：ENOSPC 下目标文件保持原内容，临时文件被清理。

### P1：64M 限额下 kored 自身无内存自适应，2 个并发大请求即 OOM，客户端只看到连接中断

- 证据：§3.3；`memory.peak=67,108,864` 精确等于 `memory.max`；scope `Result=oom-kill`；curl exit 52。
- 条件：kored 运行在 `MemoryMax=64M` 的 cgroup 内；请求体为协议允许的 8 MiB 级 invoke（`maxInvokeBody = 8 << 20`，`internal/core/httpapi/handlers_invoke.go:18-19`）。
- 影响：限额被打满时没有 413/503/排队/背压，客户端拿到的是无结构空响应；`plugin.retry` 不会发生（kored 已死）；scope 场景没有 systemd 服务级 `Restart`。
- 边界：生产 unit `/etc/systemd/system/kore.service:21-22` 有 `Restart=on-failure` + `RestartSec=2`，且未设 `MemoryMax`；所以这是「外部强加 64M 或宿主内存紧张」时的边界缺陷，不是默认部署必现。若 64M 不是受支持运行点，可降级为 P2（加固/可观测性）；若产品宣称支持 64M，则按 P1 处理。
- 建议：对 invoke 请求做基于 cgroup 余量的准入/背压（或把 8 MiB body 改为流式转发、限制并发缓冲），并在 README/RUNBOOK 写明 `MemoryMax` 最低建议值；kored 自身 OOM 交给 systemd 服务 `Restart=on-failure` 兜底时，客户端应看到 502/连接拒绝的明确文档口径。

### P2：备份 ENOSPC 会留下 0 字节孤儿备份文件与目录

- 证据：E4 失败后，在 `state/backups` 的 tmpfs 内（卸载前）实测残留：
  `d 60 …/backups/site`、`d 60 …/backups/site/20261130T191738Z-157900833-3/`、`f 0 …/kore-site-b1bkp2.example.conf`。
- 代码：`copyFile`（`internal/core/filewrite/filewrite.go:477-500`）在 `io.Copy`/`Sync`/`Chmod` 失败时直接返回，没有删除已创建的目标；`Write` 把该错误映射为 `E_BACKUP_FAILED`（`:363`），但不会清理半成品。
- 影响：在已经写满的磁盘上，每次失败额外留下一个目录 + 0 字节文件（inode/目录项）；账本没有记录该备份，`purge_op` 不会引用它，但会累积垃圾并干扰人工恢复判断。建议失败路径 `os.Remove(copyPath)` + 必要时清理空目录。

### P2：`systemd --user --scope` 模式下 cgroup 委派不可写，插件级资源限额不生效

- 证据：kored 启动日志 `环境探测完成 summary=… cgroup=v2 delegation=false …`、`环境降级 cgroup 委派不可写，限额不生效`（ENOSPC 命名空间实例与 cgroup scope 实例均出现）。
- 影响：`resources.memory_mb` / `cpu_quota` 等插件级限额在该运行形态下仅是声明；实际只有外层 scope 的 `memory.max` 生效。生产 root unit `/etc/systemd/system/kore.service:26` 有 `Delegate=yes`，但本轮未以生产 unit 形态复跑（会触碰 8787 主实例），因此「生产形态插件 cgroup 限额」未验证。
- 口径：这是运行形态差异，不是本轮 cgroup 限额失效——外层 64M 限额已被内核真实执行（`Result=oom-kill`）。

### 观察（不计 P）

- API 对 ENOSPC 统一回 `E_INTERNAL`（备份失败与原子写失败同码），可读性足够（消息含 `no space left on device`），但程序化区分只能靠文本；与 WAF fault 对「磁盘满 → `E_INTERNAL`」的既有期望一致。
- 审计：E3（原子写失败）在备份与审计 begin 之后失败，应有 begin/end 配对；E4（备份失败）在审计 begin 之前返回，实测路径下不会产生该次失败的审计事件。若验收要求「所有失败写都有审计」，需补 `s.deny` 或等价事件；本轮未把它列为 P2，因为 ADR-0028 的审计语义是「写盘前 fail-closed」，未写盘本身不构成已执行动作。

## 5. 诚实边界

1. **64M 是任务指定的压力值，不是生产默认**：生产 unit 无 `MemoryMax`，并有 `Restart=on-failure` + `RestartSec=2`；该服务级重启未验证（会操作 8787 主实例，超出本卡写域）。scope 是无重启的临时单元，因此 §3.3 的「没有回来」只代表 scope 形态。
2. **用户命名空间的权限形态**：kored 在命名空间内是 root、在宿主是 uid 1000；`kore` 组通过命名空间内 `/etc/group` bind-mount 重映射到 gid 0。宿主 `/etc/group`、`/etc/nginx/conf.d` 的挂载状态均未被持久修改（§6 有核对）。`filewrite` 的 `OwnerCheck` 在本环境看到 `root:root`，受控写语义成立；但这不等于验证了真实 root 服务的 setuid/降权路径。
3. **「>1 MB 单片段」按字面不可达**：协议硬顶 256 KiB（`pluginapi.MaxFileWriteContentBytes`，动作上限 262144），单请求超过它会在触盘前被 `E_INVALID` 拒绝（E1 实测）。因此本报告的「写超 1 MB」采用**累计写入**口径（4 × 255,660 B = 1,022,640 B 已落盘，第 5 次跨过 1 MiB 容量触发 ENOSPC）；若验收要求「单文件 >1 MB」，则当前设计本身不支持。
4. **插件级 OOM 未被直接构造**：64M 下 kored 先于插件被 OOM kill，无法把「cgroup 超限 → 插件进程死 → ADR-0071 重启」这条链单独跑出来；§3.2 用 `echo.crash`（exit 7）在同限额 scope 内验证了 supervisor 的重启行为，OOM 作为插件死因未验证。
5. **cgroup 委派**：user scope 下 `delegation=false`，未验证生产 `Delegate=yes` 时 kored 对插件 cgroup 的写限额能力。
6. **一次测试台事故（如实记录）**：首轮 ENOSPC 脚本用 `strace` 包裹 kored，trap 只杀了 strace 父进程，被跟踪的 kored 存活并继续占用 18955；随后一次重跑因此打到了这个旧实例，向宿主 `/etc/nginx/conf.d` 落了两份测试片段（`kore-site-b1recover.example.conf` 204,546 B、`kore-site-b1bkp2.example.conf` 82 B，均与测试内容 sha256 一致）。发现后已按 sha256 核对并精确删除，未动该目录下 11 月的既有文件；随后杀掉孤儿进程、确认端口空闲，重跑得到本报告采用的 E3b/E4b 结果。事故轮次的输出已丢弃，不作为证据。这是测试脚本清理逻辑的缺陷，不是 kored 行为。
7. **未覆盖**：多租户/多管理员、真实 root systemd unit 的 OOM 重启、宿主 ext4 真实写满（本轮用 tmpfs 1M，避免影响宿主磁盘）、waf 插件自身的真实 fault 改造、SIGKILL 路径（由 `kill9-backoff-e2e.md` 另行覆盖）。

## 6. 清理与 G-29 核对

| 项 | 核对结果 |
| --- | --- |
| 主实例 8787 | kored pid **3739451** 未变，`/-/healthz` 200；未写 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` |
| 宿主挂载 | `/etc/nginx/conf.d` 在宿主命名空间**不是** tmpfs；`/etc/group` 未被 overmount，`kore` 组仍为 gid 971 |
| 宿主测试残留 | 事故轮次写入的两份片段已按 sha256 核对删除；目录内仅剩 11 月既有文件；目录 mtime 因删除变化（不可避免） |
| 临时资产 | `/tmp/b1e2e`、`/tmp/b1probe` 在报告完成后整体删除；工作区不新增脚本 |
| 工作区 | 本文件是唯一新增；不 push、不 amend、不 `git add .` |

## 7. 一句话结论

**真跑通**：ENOSPC 在 1M tmpfs 上真实触发，API 返回可读 `no space left on device`、目标零半写、strace/控制探针确认 errno=28；cgroup v2 的 64M 限额真实生效，插件崩溃按 ADR-0071 在 1003 ms 内 1s 退避重启且客户端拿到 502，但 kored 自身在 2 个并发 7.34 MB 请求下被 OOM kill（P1），备份失败还会留下 0 字节孤儿备份（P2）。
