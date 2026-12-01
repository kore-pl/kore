# Round 20 最终门禁 · 独立验收报告（task-164 / final-gate-r20）

> 状态：**PASS（代码与门禁面）** · 归属：`[agent:final-gate-r20]`（task-164）· 完成时间：2026-12-01 14:0x +08 · 里程碑：M5
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main`
> 依据：AGENTS.md §0 / §2 硬门禁、`.agents/QUALITY-GATES.md`、任务卡 task-164、八份本轮报告（`store-stale` / `logs-timeout` / `fw-cgroup` / `mon-timeout` / `appd-timeout` / `cnt-tcg` / `cron-real` / `fault-pending-r20b`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产（`tests/fault/**` 只运行、零改动，六仓复跑后 `git status --porcelain` 均为 0 行）；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码与门禁面 PASS：`make check` 三次全量实跑（1 冷 2 暖）21/21 段全过、整体退出码 0、全日志 `[FAIL]` 计数 0；9 条独立门禁 ×（`--self-test` + 实跑）= 18 次调用全部 rc=0；回归全绿**——store 修复三件套（node --check / make frontend / ui-shot store/plugins 双端）rc=0 且双端截图与 store-stale 报告同源同尺寸；六仓 fault 套件默认 skip + `KORE_REAL_FAULT=1` 真跑 12 条命令全 rc=0，`-v` 计数与八份报告逐仓一致；pending 20 行六行新理由与报告建议行**逐字一致**、其余 14 行逐字不变；presets 8 pass / 20 warn / 0 fail。跨仓 26 仓 tracked 全 0、HEAD 与任务卡/报告逐一对应。

**不可签收的部分只剩发布链**（P1 顺延）：11/24 索引包 404、kore `v0.1.15` / `v0.1.14` release 三端 404、tag 止于 `v0.1.13`、kore main 领先 origin **263**；加上 3 项 P2（20 条方法级合成矩阵、G14 真写宿主待授权、SDK `pkg/pluginapi/v0.5.0` 未打 tag）。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：11/24 索引包 404 + kore `v0.1.15`/`v0.1.14` release 404 + tag 缺失 + 263 条未推（§6.1） |
| P2 | 3 | 20 条方法级合成矩阵（v1.1 债务，§6.2）；G14 ssh-guard 真写宿主待授权（§6.3）；SDK `pkg/pluginapi/v0.5.0` 未打 tag（§6.4） |
| P3 | 6 | `cnt-tcg.md` / `cron-real.md` 两份验收报告未入库（untracked）；CHANGELOG 无 store 修复条目（`530e171`）；kore 54 / kore-plugins 2 个 untracked；既有 WARN 面；404/耗时为时间点口径；`make check` 期间并发提交 `0ed0070` 说明（§8） |

**一句话结论**：本轮 store 修复（`530e171`）、六仓真实注入补齐（logs/firewall/monitor/app-deploy/container/cron）与两笔 pending 理由更新（`1d959d4` / `c74a858`）全部通过独立复跑，kore 聚合门禁与 9 条独立门禁全绿——**代码面可签收；"可发布"仍卡在整条发布链与三项技术债，与 R19 相同、无新增回归。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令（主判） | `mkdir -p /tmp/gotmp-r20final && cd kore && GOCACHE=/tmp/gocache-r20final GOTMPDIR=/tmp/gotmp-r20final make check`（`/tmp/gocache-r20final` 事先不存在，Run A 为冷缓存；仓库无 `go.work`） |
| 工具链 | `go1.26.8 linux/amd64` · 内核 `7.0.0-44-generic` · 24 vCPU · mawk 1.3.4 |
| Run A（冷，主判） | 13:35:04 – 13:40:49，**345.4s**，EXIT=0，21/21，`[FAIL]`=0；起止 HEAD 均 `a43b8ad` |
| Run B（暖，复核） | 13:41:49 – 13:46:35，**285.9s**，EXIT=0，`[FAIL]`=0（pty 复跑；mawk 时间戳失效，仅作整体复核） |
| Run C（暖，逐段耗时） | 13:47:44 – 13:52:51，**306.8s**（含逐行打戳开销），EXIT=0，`[FAIL]`=0，逐段耗时合计 **307s** = 墙钟 |
| Run C 起 HEAD | `a43b8adf9618b91e8e046e00c2123433a428e16e` |
| Run C 结束时 HEAD | `0ed0070`（**并发提交**：`[agent:oom-scope-cleanup]` task-165 docs-only 报告 13:48:39 落库，仅 `.agents/verify/oom-scope-cleanup.md` 一个文件；落在 Run C 第 8→9 段之间，docs-check 已于 13:48:07 通过，21 段判定不受影响；本卡未触碰该提交） |
| 工作树 | 全程 tracked=0 / staged=0；untracked 54（26 dist 归档 + 26 `.agents/verify` 项 + `data/` + `.agents/.agents/`）；六仓复跑后 `git status --porcelain` 均 0 行 |
| 角色独立性 | verifier = `final-gate-r20`，非本轮任一 implementer（G-09）；八份报告只作对照，结论以本轮复跑输出为准 |

> **三次跑的说明（诚实边界）**：Run A/B 的逐行时间戳由 mawk `strftime()` 打出，实测全部聚在收口时刻（惰性取时），**段级耗时不可信**——整体退出码、21 段标记与 `[FAIL]` 计数仍有效；Run C 改用 `while read + date +%H:%M:%S` 逐行打戳（2s 间隔最小实验验证时间戳正确），段级耗时以 Run C 为准。三次跑汇总行逐段一致。

> **段级退出码口径**：`make check` 是单条 shell recipe 聚合 21 段，段内不产生独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志 + 整体 `EXIT=0` 承载。可单跑的 9 条门禁在 §3 给出独立 rc，回归命令在 §4 给出独立 rc。

---

## 2. `make check` 21 段逐段摘要（Run C，2026-12-01 13:47:44 起）

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）` | 23s | 通过（1 WARN 既有） |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 2/3（bbolt / yaml.v3）+ 同仓 module `pkg/pluginapi`（replace => ./） | <1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）`；业务域/动作词 0 命中 | 1s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | <1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | <1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn` | <1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | <1s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail` | 2s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 2 个文档 URL owner 段含大写（既有） | 58s | 通过（1 WARN） |
| **10** | **frontend 首屏（阻断）** | **首屏 gzip 84974 B / 307200 B（余量 222226）**；无 ≥5% 漂移；i18n 增量 2941 / 3072 B（余量 131）；`dist 无 source map / .vite / 全量字体` | <1s | **通过** |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`（隔离根 `.zero-intrusion-tmp.08mm5E`，跑完已清理） | 7s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` | <1s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 4s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 0 warn`**；`DIST 检查(按 dist 文件计): 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`；**`DOC_VERSION_DRIFT` / `DIST_SHA_DIFF` 发现 0 条**（关键词仅出现在"检查范围"说明行） | 1s | **通过（0 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0 条（已知待裁决 0 / 新增 0）**；production **23 条 · 判据①②硬判据通过 23**；判据② 实跑 **PASS 23 / 0（25.9s）**；判据① 实跑 **PASS 23 / 0（26.4s）**；**六行新理由在 WARN 回显中原样出现**（§2.3） | 53s | **通过（20 WARN）** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | <1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 2767ms`） | 2s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` | 70s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，79s，零 DATA RACE）` | 79s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified（24 插件 / 10 一级菜单 / 3 视图）`（与 R18/R19 基线一致） | 6s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1s | 通过 |

**汇总（Run A/B/C 三跑一致）**：21/21 段执行完毕、21 段通过、`[FAIL]` 计数 **0**、整体 `EXIT=0`、末行 `[OK] 门禁全部通过`；分段合计 307s（Run C）= 墙钟 306.8s；冷缓存总墙钟 345.4s（Run A）。

### 2.1 重点第 10 段（frontend 首屏）展开

- `make frontend` 独立复跑 rc=0（§4.1）；段内数字与独立复跑一致：首屏六件套（index.html 1006 + style.css 23111 + app.js 37648 + shell.js 20268 + i18n.js 1594 + i18n-zh-CN.js 1347）= **84974 B**，预算 307200 B，余量 222226 B；基线+5% 无漂移告警；i18n 增量 2941 / 3072 B。
- `web/dist` 66 文件、零 map/.vite/字体——`530e171`（plugins-view +282/−44）是懒加载视图，**首屏六件套零新增字节**（84974 与 R19 相同），符合本卡"无新增首屏负担"口径。

### 2.2 重点第 14 段（store-check）展开

- 24 仓逐仓 `[OK]`；`DIST 检查: 243 一致 / 0 缺件跳过 / 27 索引未收录跳过`（与 R19 相同）；**`grep -c '^\[WARN\]'` = 0**，`DOC_VERSION_DRIFT` / `DIST_SHA_DIFF` 各 1 次命中均为"检查范围"说明行、非发现项。
- 判读：本轮无插件仓发版动作（六仓只加 `tests/fault/**` 测试文件、不改 `info.json` / README / dist），0 WARN 与 R19 基线持平为预期。

### 2.3 重点第 15 段（presets-check）展开

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；20 WARN = 20 条带期限债务登记（数据行 20 ↔ WARN 20 一一对应） |
| 预设解析 | 8 个预设逐项通过；depth 不一致 0 | G-20 无新增不一致 |
| production | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 20 条债务仍登记在 `scripts/fault-synthetic-pending.txt` |
| 判据② 实跑 | `go test PASS 23 / 不通过 0 · 累计 25.9s` | 真跑，不是静态 |
| 判据① 实跑 | `go test PASS 23 / 不通过 0 · 累计 26.4s` | 真跑，不是静态 |
| 六行新理由回显 | app-deploy / container / cron / firewall / logs / monitor 六条 `[WARN] production 判据② 合成故障登记` 回显理由与 pending 六行**逐字一致**（§4.3 独立比对 6/6 True） | 六行新理由已生效 |

---

## 3. 独立门禁 9 条（×2 = 18 次调用，逐条退出码）

口径与 R19 一致：本仓 10 个支持 `--self-test` 的脚本中除 `install-root-once.sh`（安装器非门禁）外 9 条逐一跑自测与实跑，独立进程取 rc；Go 类命令复用 `GOCACHE=/tmp/gocache-r20reg GOTMPDIR=/tmp/gotmp-r20reg`。

| # | 门禁 | `--self-test` rc | 耗时 | 实跑 rc | 耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | docs-check | **0** | 16ms | **0** | 14.8s | `5 pass, 1 warn, 0 fail`（1 WARN 既有） |
| 2 | oss-check | **0** | 26ms | **0** | 1.5s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | **0** | 51ms | **0** | 46.4s | `27 pass, 1 warn, 0 fail`（既有 1 WARN） |
| 4 | pubkey-sync-check | **0** | 35ms | **0** | 16ms | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | **0** | 61ms | **0** | 35ms | `0 FAIL / 49 处匹配 / 5 WARN`（正则模式片段） |
| 6 | store-check | **0** | 142ms | **0** | 276ms | `24 pass, 0 fail, 0 warn`；DIST 243 一致 |
| 7 | copy-consistency-check | **0** | 1.1s | **0** | 73ms | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | **0** | 19ms | **0** | 51.7s | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 |
| 9 | usability-check | **0** | 40ms | **0** | 6.2s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**统计：18/18 次调用 rc=0**（R19 为 17/18，唯一失败项 docs-check 实跑已被 `r19-reverify` 修复，本轮闭环）。9 个自测全绿 = 门禁脚本自身逻辑无退化。

---

## 4. 回归面

### 4.1 store 修复三件套（`530e171`，web/plugins-view.js）

| # | 命令（cwd=kore） | rc | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `node --check web/plugins-view.js` | **0** | 无输出（语法层通过） |
| 2 | `GOCACHE=/tmp/gocache-r20reg GOTMPDIR=/tmp/gotmp-r20reg make frontend` | **0** | 首屏 84974 B ≤ 307200 B（余量 222226）；i18n 增量 2941 ≤ 3072；无 map/.vite/字体 |
| 3 | `bash scripts/ui-shot.sh --scene r20-store-reg --route store/plugins --desktop --mobile --out-dir /tmp/store20-reg` | **0** | `[OK] desktop 1440x900 120663B` / `[OK] mobile 390x844 23857B`；隔离实例 pid=209228 port=34039 |

- 双端 PNG 实测（`file`）：desktop `1440 x 900`（sha256 `15a2b9de10733697…`）、mobile `390 x 844`（sha256 `4b9d07a4c58bc584…`）。
- **与 store-stale 报告同源核对**：desktop 字节数（120663B）与 sha256 前 16（`15a2b9de10733697`）与该报告 §4 `store-live-desktop-01.png` **完全一致**（真实隔离空态确定性渲染）；mobile 字节 23857 vs 报告 23919（62B 渲染非确定性，宽高与路由一致）。
- 代码提交核对：`git show --stat 530e171` 仅 `web/plugins-view.js`（282+/44−）；工作区该文件与 HEAD 零 diff；任务卡里 `--route plugins` 路由号写错的问题已在 store-stale 报告 §7-1 如实登记（真实路由 `store/plugins`，本轮即用真实路由）。

### 4.2 六仓 fault 套件：默认 skip + `KORE_REAL_FAULT=1` 真跑（12 条命令）

环境：`GOWORK=off GOCACHE=/tmp/gocache-r20reg GOTMPDIR=/tmp/gotmp-r20reg`；每仓两模式各跑两遍（无 `-v` 取 rc/耗时、`-v` 取计数）。

| 仓 | HEAD | 默认 rc / PASS / SKIP | 真跑 rc / PASS / SKIP | 真跑耗时 | 与报告对照 |
| --- | --- | --- | --- | ---: | --- |
| logs | `18c3484` | 0 / 15 / 9 | **0 / 24 / 0** | 35.3s | 报告 `24 RUN / 15 PASS / 9 SKIP` ↔ `24/0` ✅ |
| firewall | `4753935` | 0 / 7 / 7 | **0 / 14 / 0** | 12.2s | 报告 7 合成 PASS + 7 真实 SKIP ↔ 真跑 7+7=14/0 ✅ |
| monitor | `3f4cd41` | 0 / 8 / 4 | **0 / 12 / 0** | 6.5s | 报告 合成 8 + 4 real SKIP ↔ 真跑 12/0 ✅ |
| app-deploy | `f9ee28b` | 0 / 12 / 6 | **0 / 17 / 1**（设计内） | 1.6s | 报告：真跑 1.257s；真跑唯一 SKIP = `TestRealTimeoutDeployMinimalBudgetChild`（父用例已以 -overlay 拉起子用例并 PASS，直接实跑按防递归设计 SKIP，`[SKIP]` 原文在 §4.2 注）✅ |
| container | `f395d2e` | 0 / 6 / 5 | **0 / 11 / 0** | 12.1s | 报告 11/11 全 PASS、零 skip ✅ |
| cron | `9c8d81c` | 0 / 26 / 6 | **0 / 32 / 0** | 1.8s | 报告 26 合成 + 6 真实 ↔ 真跑 32/0 ✅ |

- **默认 skip 不是静默通过**：`-v` 下六仓 SKIP 原文均为 `[SKIP] <Test>: 环境门控未开启：只有 KORE_REAL_FAULT=1 才运行真实故障用例；当前 KORE_REAL_FAULT=""…`（六仓逐仓核对）。
- **真跑证据行（本轮 -v 实捕，节选）**：
  - logs：`真实 cgroup OOM 证据（journal tail）：scope=/user.slice/…/kore-logs-cgroup-journal-…`（journalctl 真实慢替身 15s/10s 生产预算两条证据行同轮在册）；
  - firewall：`真实 cgroup OOM 证据：工作负载 pid=… 在 …/run-p….scope 内（父进程直读 memory.max=33554432 字节）`；
  - monitor：`真实超时证据（monitor.system）：预算 100ms 于等待真实慢上游时耗尽；拒绝耗时 24.103µs；文案：执行面故障: 调用在采样窗口内到达 deadline（剩余 -508.302338ms）`；
  - app-deploy：`真实超时证据：生产 runner 拉起真实子进程 pid=239137（docker ps 成功后 exec sleep 5），生产最小预算 1s 到点后由 os/exec 终止并由生产 Wait 回收；app-deploy.deploy 返回 E_UPSTREAM（"docker 命令超时（1s），已终止：docker run"）；耗时 1.002s（< 4s）；kill(pid,0)=ESRCH`；
  - container：`真实超时证据：生产预算 1s 到点后 container.list 返回 E_UPSTREAM（"docker 命令超时（1s），已终止"），结果体为空；调用耗时 1.00141692s（替身 sleep 30s 未耗尽）；替身进程 … 已从 /proc 回收`；
  - cron：`真实 cgroup OOM 证据：scope=kore-cron-cgroup-… memory.max=33554432 memory.swap.max=0；hog（py_pid=…）…`。
- 真跑耗时与八份报告自述一致（logs 35.3↔35.26s；firewall 12.2s；monitor 6.5↔6.374s；app-deploy 1.6↔1.257s；container 12.1↔11.9s）；六仓提交后工作树 `git status --porcelain` 均 0 行（评分邻近资产零改动）。

### 4.3 pending 20 行（`1d959d4` + `c74a858`，基线 `267807d`）

独立 python 复算（before = `git show 267807d:scripts/fault-synthetic-pending.txt`，after = 工作区）：

```text
file_lines_before_after: 39 39
rows: 20 unique: 20
diff_file_lines: [20, 22, 23, 28, 29, 30]
changed_ids: ['app-deploy', 'container', 'cron', 'firewall', 'logs', 'monitor']
other14_identical: True | compared: 14
fields4_all: True
date_deadline_ok: True
line_numbers_unchanged: True
workdir_vs_HEAD_clean: True
```

- 仅第 20/22/23/28/29/30 行变化（六目标 id），**其余 14 行逐字不变**（含行号）；四段格式 `id|日期|v1.1|理由` 全合规、理由内无 `|`；工作区与 HEAD 零 diff。
- **六行新理由 vs 六份报告建议行逐字比对：6/6 True**（app-deploy↔appd-timeout §6 / container↔cnt-tcg §5 / cron↔cron-real §5 / firewall↔fw-cgroup §5 / logs↔logs-timeout §4 / monitor↔mon-timeout §4）。
- 六行新理由在 §2.3 presets WARN 回显中原样出现（本轮日志逐条 grep 6/6 命中）。

### 4.4 presets 8 / 20 / 0（期望达成）

独立实跑 `bash scripts/presets-check.sh` → **rc=0**、`presets-check: 8 pass, 20 warn, 0 fail`；depth 不一致 0；判据② 23/23 PASS（51.7s 含全量解析）、判据① 23/23 PASS；WARN 数 = pending 数据行数 = 20，无未登记合成命中（无 FAIL）。与 make check 第 15 段（8/20/0，53s）一致。

---

## 5. 跨仓对账

### 5.1 kore（基线 `140d659` = r19-reverify 收口）

- `git rev-list --count 140d659..HEAD` = **15**（任务卡发出时为 14；第 15 条为验收期间并发落库的 `0ed0070`）。分类：**code=1 / data=2 / docs=12，零门禁脚本、零测试改动**：

| sha | 提交 | 改动文件 |
| --- | --- | --- |
| `80921de` | logs-real 报告 | `.agents/verify/logs-real.md`（+151） |
| `4299692` | ssl-kill-disk 报告 | `.agents/verify/ssl-kill-disk.md`（+146） |
| `0d4533b` | backup-timeout 报告 | `.agents/verify/backup-timeout.md`（+126） |
| `1d959d4` | pending 数据（ssl/logs/backup 三行） | `scripts/fault-synthetic-pending.txt`（3+/3−） |
| `6b6003b` / `26cfbf9` | fault-pending-r20 报告 ×2 | `.agents/verify/fault-pending-r20.md`（+198 / +2−2） |
| `aab72b3` / `a78242d` / `79bf037` | logs/monitor/app-deploy 超时转真报告 ×3 | 各自 `.agents/verify/*.md`（+123 / +99 / +116） |
| **`530e171`** | **store-stale 代码（本轮唯一代码提交）** | `web/plugins-view.js`（282+/44−，仅此一文件） |
| `0e3029e` | store-stale 报告 | `.agents/verify/store-stale.md`（+102） |
| `267807d` | fw-cgroup 报告 | `.agents/verify/fw-cgroup.md`（+128） |
| `c74a858` | pending 数据（六行） | `scripts/fault-synthetic-pending.txt`（6+/6−） |
| `a43b8ad` | fault-pending-r20b 报告 | `.agents/verify/fault-pending-r20b.md`（+248） |
| `0ed0070` | （并发）oom-scope-cleanup 报告 | `.agents/verify/oom-scope-cleanup.md`（+43） |

- `git status`：tracked **0**、staged **0**、untracked **54**（26 dist 归档 + 26 `.agents/verify` 项 + `data/` + `.agents/.agents/`；较 R19 的 52 多出 `cnt-tcg.md` / `cron-real.md` 两个未入库报告，见 P3）。
- 推送：`main...origin/main` = behind 0 / **ahead 263**（R19 为 244）。

### 5.2 六仓 HEAD（本轮目标仓）

| 仓 | HEAD | 期望 | 一致 | 分支 | tracked | 上游差值 |
| --- | --- | --- | :---: | --- | ---: | --- |
| kore-plugin-logs | `18c3484` | `18c3484`（logs-timeout 报告） | ✅ | `develop` | 0 | origin/develop **+10** |
| kore-plugin-firewall | `4753935` | `4753935`（fw-cgroup 报告） | ✅ | `main` | 0 | origin/main **+3** |
| kore-plugin-monitor | `3f4cd41` | `3f4cd41`（mon-timeout 报告） | ✅ | `develop` | 0 | origin/develop **+4** |
| kore-plugin-app-deploy | `f9ee28b` | `f9ee28b`（appd-timeout 报告） | ✅ | `main` | 0 | origin/main **+6** |
| kore-plugin-container | `f395d2e` | `f395d2e`（cnt-tcg 报告） | ✅ | `develop` | 0 | origin/develop **+8** |
| kore-plugin-cron | `9c8d81c` | `9c8d81c`（cron-real 报告） | ✅ | `develop` | 0 | origin/develop **+3** |

- 六仓提交内容与报告逐一核对（`git show --stat HEAD`）：logs 1 文件 186+；firewall 3 文件 315+/2−；monitor 1 文件 217+；app-deploy 1 文件 258+；container 4 文件 428+/3−；cron 5 文件 1203+——**全部只含 `tests/fault/`，生产代码 / `info.json` / dist 零改动**。全部 behind=0；未 push（任务卡要求）。

### 5.3 其余 18 仓

全部 tracked=0 / untracked=0 / behind=0；HEAD 与 R19 基线逐一相同（backup 因 backup-timeout、ssl 因 ssl-kill-disk 各前移 1，属 r20 前段已入账提交）：

| 仓 | HEAD | ahead | 仓 | HEAD | ahead |
| --- | --- | ---: | --- | --- | ---: |
| backup | `83b81e1` | +3 | process | `c50b8e9` | +2 |
| db-mysql | `b5870c2` | +6 | redis | `1f5a59a` | +6 |
| db-postgres | `e743fe4` | +6 | runtime-node | `a526b7b` | +3 |
| discover | `c06da79` | +2 | runtime-php | `ae38b11` | +2 |
| dns | `1a0aa7b` | +4 | runtime-python | `37e35c3` | +2 |
| echo | `cf5a2ca` | +5 | site | `f324352` | +7 |
| file | `6bec464` | +2 | ssh-guard | `1555bd8` | +8 |
| integrity | `351e89d` | +4 | ssl | `b1842cc` | +5 |
| kore-plugins | `c0eecfc` | +12 | terminal | `11db053` | +2 |
| | | | waf | `0032c41` | +20 |

（kore-plugins untracked 2：`.tmp-validate-out.txt`、`dist/`，既有。）

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1 · 发布链未闭环（11 个 404，顺延 R19）

- 索引 24 条 `download_url` 探测（HEAD 后时间点）：**13×200 / 11×404**，404 对象与 R19 完全相同：site 0.10.2、ssh-guard 0.6.0、dns 0.5.4、runtime-node 0.4.2、runtime-python 0.5.1、db-mysql 0.6.2、db-postgres 0.6.1、redis 0.6.2、waf 0.9.0、container 0.6.3、app-deploy 0.4.3。
- kore release：`v0.1.15` / `v0.1.14` GitHub **404**、Gitee **404**；对照 GitHub `v0.1.13` **200**。
- tag：本地与 origin 均 `v0.1.1…v0.1.13` 存在、`v0.1.14` / `v0.1.15` **0**；kore main 领先 origin/main **263**。
- **判定**：本轮无发版动作，P1 结构与 R19 相同、顺延；需发版人执行，本卡不代推。

### 6.2 P2 · 20 条方法级合成矩阵（v1.1 债务）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**、presets WARN **20**，一一对应；六行理由本轮已更新（§4.3），但**行不能删**——各仓方法级 `NewFaultError` / `InjectFault` / `logic.Fault*` 合成矩阵用例仍在（presets 检测面持续命中），移出清单须 lead 裁决 + 合成用例退役后按 ADR-0072 §7 同轮处理。
- 本轮真实注入面已到"六仓四类全真（container 缺 disk、dns 缺 cgroup、echo 缺磁盘/cgroup 为已知缺类）"，**残留债务全部集中在方法级协议码映射矩阵**。

### 6.3 P2 · G14 ssh-guard 真写宿主待授权

`docs/PARITY-GAP.md:88` 原文：`apply-hardening` / `rollback-hardening` 已交付并有隔离验收；真写宿主 `/etc/ssh` + reload **未执行**；状态「**受阻：等用户授权后跑一次，不自动执行**」。本轮未执行任何宿主写操作、未改该台账行。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

本地 `git tag -l 'pkg/pluginapi/*'` 最高 **v0.4.0**；`git ls-remote --tags origin` 同项最高 **v0.4.0**——v0.5.0 本地/远端均 0。是否补 tag 由发版人裁决。

---

## 7. 分级汇总与 R19 闭环核对

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 1 | 发布链未闭环（11/24 404；kore `v0.1.15`/`v0.1.14` release 404；tag 止于 `v0.1.13`；263 条未推） | 需发版人执行，本卡不代推 |
| P2 | 3 | 20 条方法级合成矩阵（v1.1）；G14 真写宿主待授权；SDK v0.5.0 未打 tag | 只记录；本卡写域不含插件仓测试 / 发版 / 宿主写 |
| P3 | 6 | 见下 | 记录，不阻断 |

P3 明细：① `.agents/verify/cnt-tcg.md`（task-161）与 `.agents/verify/cron-real.md`（task-162）**未入库**（untracked；内容完整、插件仓提交已核对，但 kore 仓报告未提交——与「报告单独提交」惯例不符，建议补两笔 docs(verify) 提交）；② CHANGELOG 无 store 修复条目（`530e171` 属已发布 0.1.15 之后的 main 改动，随下一版本 bump 收录）；③ kore 54 / kore-plugins 2 个 untracked（既有 + 2 新增报告）；④ 既有 WARN 面：docs 1 / case 1（2 URL owner 大写）/ secret 5（正则片段）/ usability 502+195（与 R18/R19 基线一致）；⑤ 404 / release / 耗时均为本轮时间点结论，不对未来发布状态作推断；⑥ `make check` Run C 期间并发提交 `0ed0070` 的边界说明（§1）。

**Round 19 P1/P2 闭环核对**：

- R19 P1「docs-check 断链（`monitor-real.md:5`）」→ 已由 r19-reverify 修复，本轮 docs-check `5 pass, 1 warn, 0 fail`，**闭环**。
- R19 P1「发布链」→ 仍 11 个 404，**未闭环**（顺延）。
- R19 P2「20 条合成债」→ 本轮六行理由更新、行数仍 20、矩阵仍在，**未闭环**（按设计顺延 v1.1）。
- R19 P2「G14」「SDK v0.5.0」→ 均未动，**未闭环**。
- R18 P2「两仓 README/CONTRIBUTING 漂移 8 处」→ R19 已闭环，本轮 store-check 维持 0 WARN 复核通过。

---

## 8. 诚实边界

1. **段级退出码与时间戳**：`make check` 单 recipe 聚合，段内无独立 rc；段耗时取自 Run C 的 `while read + date` 打戳（最小实验验证正确）；Run A/B 的 mawk `strftime()` 时间戳失效（惰性取时），仅整体退出码 / 段标记 / `[FAIL]` 计数有效——三次跑的段级汇总行逐段一致，判读不受影响。
2. **并发提交边界**：Run C 起止 HEAD 不同（`a43b8ad` → `0ed0070`），差值来自并发 agent 的 docs-only 报告提交（13:48:39，docs-check 已过、21 段判定不含该文件）；本卡全程未改 HEAD、未触碰他人提交。
3. **评分邻近资产只读**：`tests/fault/**` 只运行、零改动；六仓 `git status --porcelain` 复跑后均 0 行；未改 tests / evals / 门禁脚本 / 评分资产 / pending 文件（§4.3 校验为只读比对）。
4. **真跑 SKIP 口径**：app-deploy 真跑的 1 个 SKIP 是防递归设计（`-overlay` 子用例由父用例拉起并 PASS），不是门控未开；其余五仓真跑零 SKIP。
5. **未运行项**：`make cross-vet`（信息入口，不入第 17 段）、`make budget-check` / `make mem` / `make idle`（资源收口项，不在 21 段口径）、`make release-dry-run`、六仓 `-count=2/3` 重复性复跑（报告各自已给 -count=2/3 证据，本卡以单轮复跑 + 报告对照为准）、`docs/DETAIL.*` 等非门禁面——均未跑，不据此下结论。
6. **对照而非采信**：八份报告只用于核对"声称 vs 实测"，逐项对上（六仓 HEAD/提交范围/计数/真跑耗时、pending 六行逐字、presets 8/20/0、store 三件套）；唯一新增事实是 `cnt-tcg.md` / `cron-real.md` 未入库（P3-①），属交付卫生而非门禁失败。
7. **本文件的提交**：仅新增本文件；提交会令 kore HEAD 前移 1，内容只含本文件（§9）；本文件无法写入自身提交 sha，sha 由任务回报给出。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round20-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r20] docs(verify): round20 最终门禁独立验收（task-164）` |
| 暂存方式 | 实际为 G-12 规则② 两步：`git add .agents/verify/round20-final-gate.md && git commit -m "…"`（同一次 bash 调用内连续执行、中间无命令；未 `git add .`）。首报本行误写为"`git commit -- <路径>` 一步到位"——untracked 文件不被 `git commit -- <路径>` 接受（实测 rc=1「未匹配任何 Git 已知文件」），故按规则②执行，特此修正 |
| 提交后核对 | 暂存区提交前为空（`git diff --cached --stat` 0 行）；提交后 `git show --name-only` 仅本文件 |
| 推送 | **未 push**（按任务卡） |
| 提交后复核 | `git show --stat` 仅含本文件；HEAD 前移 1；未 amend、未 reset/rebase |
