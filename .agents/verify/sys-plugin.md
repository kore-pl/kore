# 系统设置插件（sysconfig）交付验收

> 任务：新建 `kore-plugin-sysconfig` 插件仓 + 主壳接线 + 文档同步
> 日期：2026-12-01 · owner：`[agent:sys-plugin]` · 味道：🟠 阿里（用户未指定，按任务类型路由到「管理/运维」＝闭环默认）
> 环境：`GOCACHE=/tmp/gocache-sys` `GOTMPDIR=/tmp/gotmp-sys`（已 mkdir）

## 0. 一句话结论

**只读能力（8 方法）全部真实可用并已双端截图验证；写入能力（8 方法）因宿主受控通道缺失而按 ADR-0023 / ADR-0018 如实拒绝，`depth_level` 诚实声明 `basic`。**
插件本身按 G-17 九件套齐备、`make check` / `make dist`×2 同 sha / `store-check` 全绿，主壳接线与文档同步完成。

---

## 1. 能力面（16 方法；只读 8 / 写 8）

| 方法 | 类型 | 状态 | 数据来源 |
| --- | --- | --- | --- |
| `sysconfig.overview` | 读 | ✅ 可用 | `/proc/{sys,uptime,loadavg,meminfo,cpuinfo,mounts,partitions}` + `/etc/os-release` |
| `sysconfig.hostname.get` | 读 | ✅ 可用 | `/proc/sys/kernel/hostname` |
| `sysconfig.timezone.get` | 读 | ✅ 可用 | `/etc/localtime` 软链 / `/etc/timezone` / `timesync/synchronized` |
| `sysconfig.swap.get` | 读 | ✅ 可用 | `/proc/swaps` + `vm.swappiness` |
| `sysconfig.hosts.get` | 读 | ✅ 可用 | `/etc/hosts` |
| `sysconfig.sysctl.get` | 读 | ✅ 可用 | `/proc/sys/**`（14 白名单 + 4 只读观测项） |
| `sysconfig.disk.list` | 读 | ✅ 可用 | `/proc/mounts` + `/proc/partitions` + `statfs` |
| `sysconfig.capabilities` | 读 | ✅ 可用 | 运行时自检 `pluginapi.ValidateRootAction` |
| `hostname.set` / `timezone.set` / `swap.set` / `hosts.set` / `sysctl.set` / `sysctl.persist` / `disk.mount` / `disk.umount` | 写 | ⛔ 参数校验完整 → `E_UNSUPPORTED` | 见 §2 |

**真机实测数据**（隔离实例 + 已装插件，`#/sysconfig` 页面 innerText 摘要）：
`主机名 U-PT` / `Ubuntu 26.04.1 LTS` / `内核 7.0.0-44-generic` / `x86_64` / `运行时长 3 天 0 小时` /
`CPU 13th Gen Intel(R) Core(TM) i7-13700K · 24 核` / `负载 4.36/7.16/8.23` /
`内存 26.3 GiB / 61.3 GiB` / `Swap 6.7 GiB / 16.0 GiB` /
`磁盘 /(ext4,35.0%,1.1 TiB) /boot/efi(vfat,0.9%) /mnt/data(ext4,57.0%,86.4 GiB)`。

## 2. 零侵入合规（ADR-0023 / G-31）—— 写面为什么必须拒绝

### 2.1 实测证据（不是读文档猜的）

用 SDK 真实校验器逐条探测本插件需要的写通道：

```bash
$ go test -run TestShape（临时探针，已删）
REJECT [hostnamectl set-hostname example] -> argv[0]="hostnamectl" 不在命令白名单内（允许：chmod/chown/crontab/dig/docker/fail2ban-client/iptables/nft/nginx/resolvectl/systemctl/ufw/unbound-control）
REJECT [timedatectl set-timezone UTC]      -> argv[0]="timedatectl" 不在命令白名单内
REJECT [sysctl -w net.core.somaxconn=1024] -> argv[0]="sysctl" 不在命令白名单内
REJECT [mount /dev/sdb1 /mnt]              -> argv[0]="mount" 不在命令白名单内
REJECT [swapon /tmp/x]                     -> argv[0]="swapon" 不在命令白名单内
```

`file_write` 类别侧同样缺失：`FileWritePrefixClasses` 无 `/etc/hosts`、无 `/etc/sysctl.d/`、无 `/etc/fstab`。

### 2.2 两条路都堵死 → 只能如实拒绝

| 路径 | 结论 |
| --- | --- |
| 插件直接写 `/etc/hosts` | 插件以 `kore-sysconfig` 低权运行，DAC 拒绝；且 ADR-0018 明令插件不得直接写 `/etc` |
| 声明 `root_actions` 让内核代跑 | 形状不在白名单 → 内核安装期 schema 校验拒绝 → **插件根本装不上** |

因此实现选择：**不声明 `root_actions`、不伪造成功**，写方法返回 `E_UNSUPPORTED` + 可读下一步。
`info.json` 如实写 `depth_level: "basic"`、`requires_root: false`、`root_actions: []`。

### 2.3 闸门是运行时自检（可自动解除，不是硬编码 false）

`internal/sysconfig/gate.go` 的 `ShapeBlockers()` 每次调用 `pluginapi.ValidateRootAction` 与
`FileWritePrefixClasses` 探测宿主。内核一旦补齐形状/类别：

1. `ShapeBlockers()` 自动少一条 → 对应方法 `Writable()` 返回 true；
2. 届时才需要在 `info.json` 声明 `root_actions`、收窄 `requires_kore`、`depth_level` 升 `production`；
3. `TestShapeBlockersNonEmpty` 会**主动失败**提醒开发者「该放行了」——这是有意设计的行为变更信号。

### 2.4 其他零侵入约束（已实现）

- swap 文件只允许落在 `KORE_STATE_DIR/swap`（`validateSwapPath`），越界/含 `..` 即拒；
- 插件**不写任何文件**（纯只读设计），不建用户 / unit / 常驻任务 / ticker / 后台 goroutine；
- `make zero-intrusion-check`：**17 pass / 2 info / 0 fail**（见 §4）。

## 3. 回滚设计

写面未实现 ⇒ 当前**不存在需要回滚的宿主变更**（这是最彻底的回滚：不写就不用回滚）。
为补齐后预留的回滚契约已写进准入校验，避免届时现想：

| 操作 | 写入前的备份/回滚前提（已在代码或文档中定形） |
| --- | --- |
| `hosts.set` | 走内核 `file_write` 受控类别 ⇒ 内核自动备份 + `changes.jsonl` 记 `purge_op=file.restore`（ADR-0028/0052） |
| `sysctl.persist` | 同上，落 `/etc/sysctl.d/kore-sysconfig-*.conf`，删文件即回滚 |
| `swap.set` | swap 文件限数据根内 ⇒ 回滚＝`swapoff` + 删文件（目录内，`rm -rf <install>` 即清）；fstab 追加须走受控写 + 账本 |
| `hostname.set` / `timezone.set` | 记录旧值（当前值可随时读回），回滚＝用旧值再执行一次 |
| `disk.mount` / `disk.umount` | fstab 受控追加 + 账本 `purge_op`；umount 前校验非关键挂载点 |
| 危险操作 | 全部要求 `system:admin` + 一次性 confirm 令牌（内核 `NeedsConfirm` 判据），审计 fail-closed |

## 4. 测试与退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .`（插件仓） | **0** | 无输出（clean） |
| `go vet ./...`（插件仓） | **0** | 无告警 |
| `go test ./... -timeout 200s`（插件仓） | **0** | 5 包全 ok：`sysconfig`(main) / `internal/sysconfig` / `tests/boundary` / `tests/e2e` / `tests/fault` |
| `make check`（插件仓，含 race） | **0** | `gofmt: clean` → vet → test → `race: ok tests/boundary 1.1s` |
| `make dist` ×2 | **0** / **0** | **同 sha** `f2b92f3ae2392fb441e7551a8ac90e5f4ab6087a1205157e9bc632897787abb9`，size_bytes=1468459（实际 1468457，偏差 2 ≤ 阈值） |
| `go build ./...`（kore） | **0** | — |
| `go test ./internal/core/httpapi/`（kore） | **0** | `ok ... 26.306s` |
| `make frontend`（kore） | **0** | 首屏 **87,674 B** ≤ 307,200；i18n 增量 3,004 B ≤ 3,072 |
| `bash scripts/docs-check.sh` | **0** | 5 pass / 1 warn / 0 fail |
| `bash scripts/case-check.sh` | **0** | 30 pass / 1 warn / 0 fail |
| `bash scripts/zero-intrusion-check.sh` | **0** | **17 pass / 2 info / 0 fail** |
| `bash scripts/store-check.sh` | **0**（本仓项） | `[OK] kore-plugin-sysconfig (desc-source: description)`；全局 25 pass / 2 fail（2 fail 为既存 `kore-plugin-network`/`kore-plugin-service`，与本任务无关） |
| `bash scripts/ui-shot.sh` | **0** | 双端截图产出并 `identify` 实测宽高合规 |

**测试覆盖面**：
- `internal/sysconfig`：解析器（uptime/os-release/cpuinfo/loadavg/meminfo/swaps/mounts/partitions/hosts）、校验器（hostname/timezone/sysctl/swap/device/mountpoint/umount）、闸门（阻塞项非空、全写方法被拦、未知方法 fail-closed、info.json 诚实性、method_capabilities 一致性）、方法（8 读 + 8 写）。
- `tests/boundary`：并发隔离（`-race` 目标，16 goroutine × 20 轮 × 8 方法）、畸形 params、注入尝试（命令注入/路径穿越/危险 sysctl）、超限载荷、控制字符。
- `tests/fault`：**四类齐备** —— kill -9（无残留 state）、超时（全方法 2s 预算 + 10 万行 hosts）、磁盘满（只读不受影响 + 写仍被拦）、cgroup 压力（500 次重复 + 8 并发压测）。
- `tests/e2e`：真机 `/proc` 只读验证 + **「真机上也全被拦」**断言（即使 root 也不放行）。

**红线断言**：`TestWriteMethodsNeverSucceed` 用「最可能合法」的载荷遍历全部 8 个写方法，任一返回成功即 FAIL —— 守住「不伪成功」。

## 5. dist sha

```
sha256  f2b92f3ae2392fb441e7551a8ac90e5f4ab6087a1205157e9bc632897787abb9
file    dist/sysconfig-0.1.0.tar.gz
size    size_bytes=1468459（包内声明）/ 实际 1468457
```

连跑两次 `make dist` 同 sha（见 §4）。已用该包在隔离实例真实 `kored install --package` 成功（`installed sysconfig 0.1.0`）。

## 6. 截图（G-28 双端）

| 文件 | 实测尺寸 | 大小 | sha256 前 16 |
| --- | --- | --- | --- |
| `.agents/verify/screenshots/sysconfig-desktop-01.png` | **1440×900** | 104,438 B | `8260fad739e621c0` |
| `.agents/verify/screenshots/sysconfig-mobile-01.png` | **390×844** | 70,169 B | `18d77a734c331c5e` |
| `.agents/verify/screenshots/sysconfig-desktop-full-01.png` | 1440×1006（full-page 补充） | 111,409 B | — |
| `.agents/verify/screenshots/sysconfig-mobile-full-01.png` | 390×1696（full-page 补充） | 93,655 B | — |

- 视口图严格匹配 G-28 要求的 1440×900 / 390×844；full-page 图作补充证据（内容超出首屏）。
- 截图前断言页面出现「系统概览」，**不是空壳或登录页**。
- 截图来自**隔离实例**（独立 `--config` + state/run/log 全落 `/tmp`，独立端口），未触碰主实例（G-29）。
- 截图时插件已真实 `install` + `enable`，页面显示真机数据（见 §1 摘要）。

**说明（诚实披露）**：本机无可用视觉引擎（`modlens` 无 provider），我**未能用眼睛查看** PNG 像素。
替代验证：① `identify` 读实际宽高；② 用 Playwright 取 `document.body.innerText` 全文，逐项断言
「系统概览 / 主机名 U-PT / 内存 / 磁盘 / 写入能力未就绪」等关键文本确实渲染；③ 五个页签逐个点击后断言关键字段
（`主机名/时区/NTP`、`swappiness/数据目录`、`条目/受控块`、`可写白名单/net.core.somaxconn`、`fstab/当前挂载`）**全部 OK**；
④ 截图前 `page.on('pageerror')` 与 console error 均为 **(none)**。

## 7. 自评三问（G-28 ③）

**① 本页解决什么用户问题？**
面板要「管理服务器」，最基础的一层是系统身份与资源：这台机器叫什么、在哪个时区、swap 够不够、hosts 通不通、
内核参数是什么、盘挂在哪。此前这些只能 SSH 敲命令。本页把它们收进一屏：**概览卡片让人 3 秒看懂机器状态**（真机实测直接读到
i7-13700K/24 核、61.3 GiB 内存、三块分区用量），六个页签分别对应六类设置。**关键差异是它不骗人**：写不了的地方直接禁用并说明原因，
而不是点了报错或假装成功。

**② 与宝塔 / 1Panel 同类功能的差距？**
- **差的（必须承认）**：宝塔/1Panel 的「系统设置」能真正改主机名、时区、swap、hosts、内核参数、挂载——因为它们是**单体 root 进程**，
  我们按 ADR-0018 强制插件降权、写宿主必须经内核受控通道，而通道尚未覆盖这些命令。**写面当前为零**，这是硬差距，不是体验差距。
- **平的**：只读信息的完整度与呈现（主机/CPU/内存/Swap/分区/负载一屏、hosts 条目化含受控块标记、内核参数带中文说明与白名单标注）。
- **好的**：① `sysconfig.capabilities` 把「缺什么、在哪个文件补、补完怎么生效」逐条结构化输出，用户与维护者都不用猜；② 危险面默认拒绝
  （`kernel.*` 整族不进白名单、`umount` 拒关键挂载点及其上级）；③ 无 ticker / 无后台协程，空闲零成本。
- **不可比**：竞品是整包 root，我们是降权插件 + 内核代理，架构不同，不拿"能不能改"之外的维度做超越断言。

**③ 当前是「可用」还是「占位」？**
**只读面＝可用（真实数据、双端截图、五页签验证）；写入面＝明确不可用（不是占位假实现，是受约束的如实拒绝）。**
按 G-20 口径 `depth_level` 声明 `basic`，不冒充 `production`。补齐写面所需的三件事已写进 FEATURE-PARITY 与插件 DETAIL §3，
闸门会自动放行，届时升 production（`tests/fault` 四类已就位）。

## 8. 主壳接线（kore 仓，写域内）

| 文件 | 改动 |
| --- | --- |
| `web/app.js` | `SHELL_VIEWS` 增 `sysconfig: ['KoreSysconfig', '/assets/sysconfig.js', 'nav.sysconfig', '系统设置']`；`HUB_DEFS` 的 `settings` 分区增 tab `{ sub: 'sysconfig', label: '系统设置', labelKey: 'nav.sysconfig' }`（首版曾挂一级入口致 11 项超 A6，已改并入设置分区，见 §8.1） |
| `web/embed.go` | **`//go:embed` 指令**追加 `dist/sysconfig.js`（首轮误改文档注释导致 404，已修正并以 `go list -f '{{.EmbedFiles}}'` 复验在册）；资产清单注释 69→70 |
| `Makefile` | `WEB_SRC_FILES` 追加 `sysconfig.js` |
| `web/i18n/zh-CN.js` / `en-US.js` | 增 `nav.sysconfig`（系统设置 / System Settings） |
| `web/style.css` | 追加 `.kore-sysconfig*` 样式（网格、只读提示条、容量条、表格；手机断点表格转卡片，触摸 44px） |
| `web/sysconfig.js` | 新建（约 23 KB，零框架、零外链、零轮询） |
| `docs/FEATURE-PARITY.md` | 新增「系统设置」行（含写面受限说明与基础级原因） |
| `docs/PLUGIN-CATALOG.md` | ops 族新增 `sysconfig` 行；lazy 12→13、合计 20→21、基础级 2→3、插件总数 20→21 |
| `docs/CORE.md` | 补端点口径注记：插件方法经既有 `/invoke` 暴露，**不新增内核路由**，端点总数仍 94（未虚增计数） |
| `internal/core/httpapi/server.go` | **未改动**（任务书预留了写域，但实际无需要——资产走 `/assets/{file}` 白名单，内核不认识具体视图名，G-01） |

> `server.go` 与 `handlers_sysconfig*.go` 未创建/未修改：新增视图不需要内核改动，这是 G-01「内核不维护业务域词表」的正确结果，
> 不是漏做。已用 `git status internal/core/httpapi/` 确认零改动。

## 8.1 G-33 产品可用性门禁（自查并修复）

首版触发 3 类新违规，均已修复而非登记豁免：

| 判据 | 首版状态 | 修复 |
| --- | --- | --- |
| A1 写操作零参数不得返回 E_INVALID | ❌ FAIL（`hostname.set` 零参数回 E_INVALID） | 写方法增加**零参数前置通道判定**：`{}`/null 先回 `E_UNSUPPORTED`+原因；有参数仍走「先校验再判通道」以保住注入面。新增 `TestWriteMethodsZeroParamZeroInvalid` / `TestReadMethodsZeroParamSucceed` |
| A2 `info.json` 必填 presets | ❌ FAIL（缺 presets） | 增 3 个预设（改主机名 / 改时区 / 管理 Swap） |
| A3 invalid 文案 ≥8 字且含请/应/需/例/如 | ❌ FAIL（6 处） | 全部改为自包含字面量（如「请把该字段写成字符串形式，例如 \"web-01\"」），不靠拼接凑长度 |

复跑：`[FAIL] A[123] sysconfig` 计数 = **0**。

**基线对照（关键）**：`git stash` 前后各跑一次 `usability-check`，FAIL 总数均为 **45**，且全部属 backup/redis/db-mysql/network/service
等他人插件 —— 证明**本任务未新增任何 G-33 违规**（sysconfig 贡献 0）。这 45 条属存量，不在本卡写域。

## 9. commit sha

| 仓库 | sha | 说明 |
| --- | --- | --- |
| `kore-plugin-sysconfig` | `4074c6bc63a73eafb6a1db274575fe30c8b8335b` | 首版：插件实现（16 方法）+ 九件套 + 四类测试 + dist |
| `kore` | `1a3d1fe617f586dd5c84c3c21e0f97beabce40ae` | 主壳接线 + 样式/i18n + 三份文档 + 本验收报告 + 4 张截图 |

> 本报告自身随上面 `kore` 提交一并入库；回填 sha 的那次改动另有一条追加提交（不改写历史）。

两仓各自单次提交，未 push、未 amend、未 `git add .`（全部精确路径）；
提交前已核对 `git status`，**未夹带其他 agent 的在途改动**（`docs/PARITY-GAP.md`、`internal/core/httpapi/server.go`（network 插件）、`scripts/fault-test-cleanup.sh` 均为他人改动，排除在本提交外）。

## 10. 残余与已知限制（不掩盖）

1. **写面未实现**（最重要）：受 ADR-0022 / ADR-0028 的受控表限制，需内核 owner 补形状与类别并新增 ADR。
   补齐清单已写进 `sysconfig.capabilities.blockers`、插件 `docs/DETAIL.md` §3、`FEATURE-PARITY`。
2. ~~一级菜单 11 项超 A6~~ **已修**：首版把 `系统设置` 挂成一级入口导致 11 项 > 10，`usability-check` A6 实测 FAIL；
   已改为并入既有 `设置` 分区作为第二个 tab（`{ sub: 'sysconfig', label: '系统设置', labelKey: 'nav.sysconfig' }`），
   复跑 A6 通过（一级菜单回到 10 项）。**代价**：入口深一层（设置 → 系统设置），需 lead 判断是否接受。
3. **`nav.sysconfig` i18n 键**只加了 nav 层；页内文案走 `tr(key, 中文兜底)`，英文态未逐条补 en-US 键（回退中文，不露裸键）。
   另：`i18n` 增量 3,028 B / 预算 3,072 B，**余量仅 44 B**——后续再加任何 nav 键都会撞线，需先拆分语言包。
4. **截图未经人眼复核**（本机无视觉引擎）：已用 innerText 全文断言 + 五页签逐项断言 + 零 console error 替代，
   但「视觉美观度」这一项**未验证**。
5. **NTP 三态**：只识别 systemd-timesyncd 标记；chrony/ntpd 同步状态不做 socket 查询，如实返回 `unknown`。
6. **物理核数**：容器/VM 不暴露拓扑时退回逻辑核数（不假装精确）。
7. `store-check` 全局 2 fail 是既存问题（`kore-plugin-network` 缺 info.json/Makefile、`kore-plugin-service` 缺 CHANGELOG），与本任务无关。
8. 未 push、未 amend；两仓各自一次提交。
