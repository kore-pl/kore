# Round 13 最终门禁 · 独立验收报告（task-116 / final-gate-r13）

> 状态: verified（独立 verifier；非本轮任一 implementer）· 归属: final-gate-r13（verifier，task-116）· 更新: 2026-12-01 · 里程碑: M5
> 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD `7ece4b0951c618463c2ce340bc7c3c8ca11f12a8`（前后未变）· 不 push / 不 amend / 不 `git add .`
> 依据: `AGENTS.md` 硬门禁 G-01…G-33（本仓 `AGENTS.md` 无 §0 章节，DoD 以用户级 `AGENTS.md` §0 与本卡「只认命令 + 退出码」为准）+ 本轮 4 份报告（`firstscreen-90k.md` / `dbmysql-real.md` / `dbmysql-err.md` / `dbmysql-index.md`，只作对照、不替代复跑）
> 执行契约: 独立复跑；未修改 tests / evals / 门禁脚本 / 评分资产；只提交本文件。

## 0. 总评

**代码与回归面 PASS，门禁面 1 处 FAIL，发布面仍未闭环。**

- `make check` **21 段全部执行，20 段通过、第 1 段 `docs-check` 1 FAIL**；汇总退出码 **2**（`make` 对 recipe 失败的返回码；recipe 内部 exit 1），墙钟 **319.974s**。起止 HEAD 均为 `7ece4b0`，运行期间无他人提交。
- 唯一 FAIL 是**证据文件断链**：`.agents/verify/dbmysql-real.md:7` 的 ADR-0072 链接目标写成了 `docs/DECISIONS/0072-fault-gate-b.md`（少一层 `../../`），docs-check 以 `[FAIL] 相对链接断链 1 条（共检查 1725 条）` 阻断。属**本轮引入的回归**（Round 12 在同一 HEAD 基线 `6c5ddfb` 为 0 fail），引入提交 `2141fd9 [agent:dbmysql-real]`；修复只需改这一行链接，**不得删证据**。
- 独立门禁 **9 条 + 7 个 `--self-test`（16 次调用）**：**15 次 rc=0，`docs-check` 主跑 rc=1**（同一断链），其余全过。
- 回归复跑全过：首屏 **84,974 B**（verifier 独立逐文件 `gzip -9` 复算与 `make frontend` 一致；`BASE_FILES` 快照合计亦为 84,974，无漂移 WARN）；`ui-shot` dashboard 桌面端 **rc=0 / 1440×900 / expect-text '7 项检查'**；db-mysql **0.6.2** 默认 **9 PASS / 4 SKIP / 0 FAIL（rc=0）**、`KORE_REAL_FAULT=1` **13 PASS / 0 FAIL / 0 SKIP（rc=0，13.932s）**，真实 SIGKILL / 64 KiB tmpfs ENOSPC / mysql:8 停机三链均命中；索引↔dist↔预设一致（sha/size/version 逐字一致，`validate-index.sh` rc=0，ed25519 验签通过）。
- **发布面仍是空白**：9 个索引包的 tag 在本地与 origin 均缺失、对应 9 个 `download_url` 实测 **404**（本轮新增 `db-mysql@0.6.2`）；kore `v0.1.15` / `v0.1.14` 的 Gitea + GitHub release 均 **404**；checked-out 分支未推 **299** 条（另 kore develop 3 条）；SDK `pkg/pluginapi/v0.5.0` 仍未裁决。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 2 | ① `make check` 红：证据文件断链（`dbmysql-real.md:7`），§4.3；② 发布链未闭环：9 tag 缺失 + 9 `download_url` 404（含 db-mysql 0.6.2）+ kore release 404 + 302 条未推，§5.3 |
| P2 | 5 | 20 条合成故障债（db-mysql 仍 timeout/cgroup + 四方法级合成）；G14 真写宿主待授权；SDK `v0.5.0` 未打 tag；db-mysql `DOC_VERSION_DRIFT` ×4（README/CONTRIBUTING 仍 0.5.3，本轮新增）；logs `v0.5.5` 落后 HEAD 11 提交 |
| P3 | 3 | kore 49 untracked / 索引仓 2 untracked；既有 WARN（docs 行数 11 / case URL owner 2 / secret 5 / usability 502+195）；发布探测只验 HTTP 状态不验资产内容 |

**一句话结论**：**代码与回归面可签收，但 `make check` 因一条证据断链变红（一行可修），发布链 9 个包 404 + 302 条未推——本轮不能对外宣称已发布，也不能把 `make check` 记为绿。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `cd kore && GOCACHE=/tmp/gocache-r13final GOTMPDIR=/tmp/gotmp-r13final make check` |
| 最终退出码 | **2**（`make: *** [Makefile:522：check] 错误 1`；recipe 内 `fail=1` → exit 1，make 转 2） |
| 耗时 | **319.974s**（2026-12-01 07:05:25 – 07:10:45 +08；首行 `START` 到尾行 `MAKE_EXIT`） |
| 起始 HEAD | `7ece4b0951c618463c2ce340bc7c3c8ca11f12a8` |
| 结束 HEAD | `7ece4b0951c618463c2ce340bc7c3c8ca11f12a8`（未变） |
| 工具链 | `go version go1.26.8 linux/amd64`；GNU Make 4.4.1 |
| 工作树前后 | 前/后均 **0 个已跟踪改动、0 个暂存**；untracked 由 48（运行前）→ 50（本轮新增 1 张 ui-shot 截图 + 本报告；本报告提交后余 49） |
| 缓存口径 | `GOCACHE=/tmp/gocache-r13final`、`GOTMPDIR=/tmp/gotmp-r13final`；缓存目录为本轮新建（07:03 首次尝试预热、07:05 正式重跑复用），与 Round 12 的 `r12final` 是不同目录，319.974s 与 328s 的差异不可直接归因于缓存 |

> **段级退出码口径**：`make check` 是单条 shell recipe 聚合 21 段，不逐段输出独立退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志仅 **2 行** `[FAIL]`——第 1 段 `相对链接断链 1 条` 与末尾聚合 `[FAIL] 门禁未通过`，故判定 20/21 段通过。段耗时由逐行到达时间戳差分（±0.1s）。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `4 pass, 1 warn, 1 fail`；**断链 `.agents/verify/dbmysql-real.md → docs/DECISIONS/0072-fault-gate-b.md`**（共检查 1,725 条链接，兄弟仓豁免 0）；WARN = 11 份文档行数越界（既有） | 11.2s | **FAIL（阻断）** |
| 2 | 依赖白名单 + 兼容基线 | 兼容基线通过（GOAMD64/GOARM64/-buildvcs 已钉死）；第三方依赖 **2/3**（bbolt、yaml.v3）；同仓 module `pkg/pluginapi` `replace => ./pkg/pluginapi`；`dep-check: 2 pass, 0 fail` | 0.1s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail`（扫描 211 个可执行 `.go`） | 0.3s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.1s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn`；DISPATCH 98 条、sessions 3/3 | 0.0s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1.4s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`（1 WARN = 2 个 GitHub URL owner 段含大写，既有） | 42.8s | 通过 |
| **10** | **frontend 首屏（阻断）** | **66 文件；首屏 gzip `84974 B / 307200 B`（余量 222226）；逐文件 1006/23111/37648/20268/1594/1347；`无漂移 WARN（≤89222 与 ≤90000）`；i18n 2941 ≤ 3072；dist 无 map/.vite/字体** | 0.0s | **通过** |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 状态文件 0600 / 账本回滚全过 | 5.9s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0.0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.5s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 4 warn`**；DIST **240 一致 / 0 缺件 / 27 索引未收录跳过**；4 WARN 全为 `DOC_VERSION_DRIFT db-mysql info=0.6.2 doc=0.5.3`（`README.md:159` / `:203`、`CONTRIBUTING.md:29` / `:47`）；无 `DIST_SHA_DIFF` | 0.3s | **通过（4 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 24 插件不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；**判据② 实跑 PASS 23 / 0（28.4s）、判据① 实跑 PASS 23 / 0（32.7s）**；20 WARN 全为已登记合成债（期限 v1.1） | 61.2s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.0s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过（**17,835ms**） | 17.8s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → `[SKIP]`；接线完整；**24 仓 `-race` 真跑全部通过** | 84.3s | 通过 |
| 19 | 全仓 `-race`（阻断） | `全仓 -race 通过（17 个包，80s，零 DATA RACE）` | 80.3s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） | 8.7s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` | 1.9s | 通过 |

**汇总：21/21 段执行完毕；20 段通过 + 第 1 段 FAIL；`[FAIL]` 实际 1 处（另 1 行为聚合提示）；总耗时 319.974s。**

### 2.1 重点段 10 / 14 / 15 展开

| 重点段 | 独立判读 |
| --- | --- |
| **10 frontend** | `[INFO] 首屏合计（gzip -9）: 84974 字节 / 预算 307200 字节`；`[OK] 首屏体积达标，余量 222226`；`[OK] 首屏体积无漂移告警：84974 ≤ 基线+5%（89222）`；`i18n 增量达标 2941 ≤ 3072`；dist 66 文件、无 source map / `.vite` / 全量字体。verifier 另用 `gzip -9 -c web/dist/<6 文件>` 独立复算，六项与合计**逐字一致**；`BASE_FILES` 六项 `1006/23111/37648/20268/1594/1347` 合计 **84,974**，与实测一致。 |
| **14 store-check** | `24 pass, 0 fail, 4 warn`；DIST 按 dist 文件计 **240 一致 / 0 缺件跳过 / 27 索引未收录跳过**。4 条 WARN 均来自 db-mysql 0.6.2 升版后 **README/CONTRIBUTING 未同步**（文档仍写 0.5.3），属本轮 `808df5e` 的既有残余（该任务报告 §7-1 已自述），非门禁放宽；`DOC_VERSION_DRIFT` 按设计 WARN 不阻断。 |
| **15 presets-check** | `8 pass, 20 warn, 0 fail`；`depth_level 核对: 24 个已收录插件 · 不一致 0 条`；`production 声明核对: 23 条 · 判据①②硬判据通过 23 条（合成登记 WARN 20 条）`；**判据② 23 仓实跑 PASS 23 / 不通过 0（28.4s）**、**判据① 23 仓实跑 PASS 23 / 0（32.7s）**；20 条 WARN 全部是 `fault-synthetic-pending.txt` 已登记合成债（v1.1 期限），不是放行。verifier 独立复跑同脚本：`rc=0`、`8 pass / 20 warn / 0 fail`、判据② 24.8s / 判据① 25.5s。 |

---

## 3. 独立门禁 9 条（16 次调用，逐条退出码）

全部在 `kore/` 下执行；Go 类命令复用 `GOCACHE=/tmp/gocache-r13final GOTMPDIR=/tmp/gotmp-r13final`。

| # | 门禁 | 命令 | 退出码 | 关键输出 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `bash scripts/docs-check.sh` | **1** | `4 pass, 1 warn, 1 fail`；断链 `.agents/verify/dbmysql-real.md → docs/DECISIONS/0072-fault-gate-b.md` |
| 1s | docs-check 自测 | `bash scripts/docs-check.sh --self-test` | **0** | `5 pass, 0 fail`（兄弟仓豁免 / 本仓不误判 / `my-kore-plugin-notes.md` 边界） |
| 2 | secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 49 处匹配 / 5 WARN` |
| 2s | secret-check 自测 | `bash scripts/secret-check.sh --self-test` | **0** | `6 pass, 0 fail` |
| 3 | canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| 4 | copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail`；规则 6 三处文案一致 |
| 4s | copy-consistency 自测 | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 干净副本 exit 0；漂移 / 真源缺失非 0；目标缺失 SKIP；历史文档排除仍 0 |
| 5 | store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 4 warn`；DIST 240 一致 |
| 5s | store-check 自测 | `bash scripts/store-check.sh --self-test` | **0** | `6 pass, 0 fail`（DOC_VERSION_DRIFT 正反例 + file:line） |
| 6 | oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| 6s | oss-check 自测 | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail`（10 类缓存/临时目录不触发） |
| 7 | case-check | `bash scripts/case-check.sh` | **0** | `27 pass, 1 warn, 0 fail`（既有 WARN） |
| 7s | case-check 自测 | `bash scripts/case-check.sh --self-test` | **0** | `7 pass, 0 fail`（5 个缓存目录 prune 生效） |
| 8 | presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；判据② 23/23（24.8s）、判据① 23/23（25.5s） |
| 8s | presets-check 自测 | `bash scripts/presets-check.sh --self-test` | **0** | `presets-check --self-test: 0 fail` |
| 9 | market-check | `make --no-print-directory market-check` | **0** | `market/plugins.js 与索引逐字节一致（24 个插件）` |
| 9+ | 索引自校验（补充） | `bash scripts/validate-index.sh`（kore-plugins） | **0** | schema/必填 24 条；账本单调递增 + 同版本唯一 sha；预设 47 条引用可解析；market 逐字节一致；**ed25519 签名验证通过（内置公钥）** |

> 16 次主/自测调用：**15 次 rc=0，1 次 rc=1（docs-check，同一断链）**；另补 1 次索引自校验 rc=0。

---

## 4. 回归复跑

### 4.1 首屏 84,974 / BASE_FILES / ui-shot

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 首屏门禁 | `make frontend`（`make check` 第 10 段） | rc=0；**84,974 B**；无漂移 WARN；i18n 2,941 ≤ 3,072 |
| 独立复算 | `for f in 6 件套; do gzip -9 -c web/dist/$f \| wc -c; done` | 1006 / 23111 / 37648 / 20268 / 1594 / 1347；**合计 84,974**，与门禁逐字一致 |
| 快照一致性 | `scripts/frontend-check.sh:74-77 BASE_FILES` | `index.html=1006 style.css=23111 app.js=37648 shell.js=20268 i18n.js=1594 i18n-zh-CN.js=1347`；合计 84,974，与实测一致；基线+5% 触发线 89,222 |
| ui-shot 回归 | `bash scripts/ui-shot.sh --scene r13-firstscreen --route dashboard --desktop --expect-text '7 项检查' --mock <onboarding=should_auto_open:false>` | **rc=0**；`[OK] desktop 1440x900 86878B`；`[DONE] scene=r13-firstscreen route=dashboard`；隔离实例 pid=3030434 / port=47813，未触碰主实例 |
| ui-shot 证据 | `identify` + `sha256sum` | 新图 `.agents/verify/screenshots/r13-firstscreen-desktop-01.png` 1440×900、86,878 B、sha256 前缀 `339ee5d1f7c7b27b`（**untracked，未入库**）；任务-112 的 5 张证据图 `identify` 复核仍为 1440×900 / 390×844 |

> 边界：本轮 ui-shot **只复跑桌面端**；手机端 390×844 只做既有证据尺寸复核，未重跑。

### 4.2 db-mysql 0.6.2：默认 skip + 真跑 + 索引/预设一致

cwd=`kore-plugin-db-mysql`；`GOWORK=off GOCACHE=/tmp/gocache-r13final GOTMPDIR=/tmp/gotmp-r13final`。

| 场景 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 默认（门控关闭） | `env -u KORE_REAL_FAULT go test -count=1 -v ./tests/fault/...` | **0** | **9 PASS / 4 SKIP / 0 FAIL**，`ok … 0.007s`；4 个真实用例全部 `--- SKIP` 且打印门控原因（`KORE_REAL_FAULT=""`），skip 未被当成通过 |
| 真跑 | `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | **13 PASS / 0 FAIL / 0 SKIP**，`ok … 13.932s` |

真跑三类物理故障证据（原文摘要）：

- 真实 SIGKILL：`pid=3029163 被 kill -9；方法返回 E_UPSTREAM（"进程被信号 9 终止（signal: killed）"）；结果体为空；kill(pid,0)=ESRCH`；归因面另证 `WaitStatus.Signaled=true`；
- 真实 ENOSPC：`tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；db-mysql.export 返回 E_INTERNAL（"磁盘空间不足（ENOSPC）：dd: IO error: No space left on device…"）；目标文件已删除、目录残留 0 项`；父进程校验子用例 exit 0 + 证据标记；
- mysql:8 容器停机：`127.0.0.1:40591 拒绝 TCP；db-mysql.query 返回 E_UPSTREAM（"ERROR 2002 … Can't connect to server"）`。

索引 / 预设一致性（verifier 独立核对，不采信任务报告）：

| 项 | 实测 | 判定 |
| --- | --- | --- |
| 插件 `info.json` | `id=db-mysql version=0.6.2 depth=production lifecycle=lazy requires_kore=>=0.1.0 <0.2.0` | ✅ |
| 索引条目 | `version=0.6.2`、`sha256=c7966d3e…371e`、`size_bytes=1583090`、`download_url=…/v0.6.2/db-mysql-0.6.2.tar.gz` | ✅ 与 dist 逐字一致 |
| 本地 dist | `sha256sum` 同值；`stat -c %s` = **1583090**；包内 `size_bytes=1583092`（自指估算 +2，索引按实测取 1583090） | ✅ |
| 预设定量 | `db-only.json:10`、`full.json:75`、`web-pro.json:35` 均为 `"version": "0.6.2"` | ✅ |
| `validate-index.sh` | rc=0：24 条 schema / 账本 / 预设 47 条 / market 一致 / ed25519 验签 | ✅ |
| `presets-check`（独立） | rc=0；`8 pass, 20 warn, 0 fail`；depth 不一致 0 | ✅ |

### 4.3 `dbmysql-real.md` 断链：docs-check 可见性与修复建议

**可见且阻断**：`make check` 第 1 段与独立门禁均报

```text
[FAIL] 相对链接断链 1 条（共检查 1725 条；兄弟仓缺失豁免 0 条）
       断链: .agents/verify/dbmysql-real.md → docs/DECISIONS/0072-fault-gate-b.md
```

- 位置：`.agents/verify/dbmysql-real.md:7`，链接目标 `docs/DECISIONS/0072-fault-gate-b.md`（原文写作 ADR-0072 的 Markdown 相对链接形式）。
- 根因：链接相对 `文件所在目录` 解析，`.agents/verify/` 下应为 `../../docs/DECISIONS/0072-fault-gate-b.md`；该文件确实存在（14,975 B）。
- docs-check 对 `.agents/verify/` 的口径是「冻结证据**只参与链接检查**、不参与行数/元信息」——所以证据不会因冻结而豁免断链。
- **修复建议（一行，不删证据）**：把该行链接目标改为 `../../docs/DECISIONS/0072-fault-gate-b.md`（相对 `.agents/verify/` 上跳两级即仓库根），或在文件头加同义绝对仓库路径引用；改后重跑 `bash scripts/docs-check.sh` 应为 0 fail。归属本轮 `2141fd9 [agent:dbmysql-real]`，不在 verifier 写域，本轮**未改**。
- 防再犯建议：新增证据文件在提交前跑一次 `bash scripts/docs-check.sh`（成本 ~11s），或在 `docs-check` 输出里把「证据断链」单列一条提示（不改判据强度）。

---

## 5. 跨仓对账

### 5.1 本轮提交（kore 自 `1cd0932`（Round 12 报告提交）起算；其余仓自 Round 12 报告时点 06:20 起算）

| 仓 | 分支 / HEAD | 本轮提交数 | 提交清单 |
| --- | --- | ---: | --- |
| `kore` | `main` / `7ece4b0` | **8** | `0a13619` 首屏 91092→84974；`2141fd9` db-mysql 转真报告；`a5e4be8` task-112 报告；`5460cda` 转真报告补 sha；`28fd05d` db-mysql 错误契约报告；`01d234e` 补记契约报告 sha；`ad115a5` 补记 presets 实跑；`7ece4b0` 回写 0.6.2 + 索引报告 |
| `kore-plugins` | `main` / `2215031` | **1** | `2215031 [agent:dbmysql-index] chore(index): 收录 db-mysql 0.6.2 并重签（task-115）` |
| `kore-plugin-db-mysql` | `develop` / `808df5e` | **2** | `851d2c5 [agent:dbmysql-real] test(db-mysql): 补真实故障注入（SIGKILL/ENOSPC/容器停机）`；`808df5e [agent:dbmysql-err] fix(mysqlop): 统一错误契约（信号号 / ENOSPC→E_INTERNAL）` |
| 其余 23 个插件仓 | 各自分支 | **0** | Round 12 报告（06:28）后无新提交；工作树全部干净（0 tracked） |

### 5.2 工作树与未推送（`origin/<branch>` 跟踪引用口径）

| 仓 | HEAD | 未推送 | 工作树 |
| --- | --- | ---: | --- |
| `kore` | `7ece4b0`（main） | **193**（另 develop **3**） | 0 tracked / **50 untracked**（24 `.agents/verify`（含本次 1 张截图 + 本报告）、24 `dist/`、1 `data/`、1 `.agents/.agents/`；均非本卡写域，提交本报告后 49） |
| `kore-plugins` | `2215031`（main） | **10** | 0 tracked / 2 untracked（`dist/`、`.tmp-validate-out.txt`） |
| `kore-plugin-waf` | `0032c41`（develop） | 20 | 干净 |
| `kore-plugin-logs` | `5e47348`（develop） | 8 | 干净 |
| `kore-plugin-ssh-guard` | `1555bd8`（develop） | 8 | 干净 |
| `kore-plugin-site` | `f324352`（develop） | 7 | 干净 |
| `kore-plugin-echo` | `cf5a2ca`（main） | 5 | 干净 |
| `kore-plugin-db-mysql` | `808df5e`（develop） | 4 | 干净 |
| `kore-plugin-db-postgres` | `666ae6b`（develop） | 4 | 干净 |
| `kore-plugin-dns` | `1a0aa7b`（develop） | 4 | 干净 |
| `kore-plugin-container` | `1bde146`（develop） | 4 | 干净 |
| `kore-plugin-integrity` | `351e89d`（develop） | 4 | 干净 |
| `kore-plugin-runtime-node` | `a526b7b`（develop） | 3 | 干净 |
| `kore-plugin-ssl` | `52f5280`（develop） | 3 | 干净 |
| 其余 12 仓 | 各自分支 | 各 1–2 | 干净 |

> checked-out 分支合计 **299** 条未推（另 kore develop 3 条 → **302**）。Round 12 为 287+3；本轮增量来自 kore 8 条、索引 1 条、db-mysql 2 条。**本轮未做任何 push / tag / release**（不在 verifier 授权内），只取证。

### 5.3 tag / release / download_url 现状

| 包 | 索引版本 | 本地最高 tag | origin 最高 tag | 目标 tag | `download_url` |
| --- | --- | --- | --- | --- | --- |
| site | 0.10.2 | v0.9.0 | v0.9.0 | **缺失** | **404** |
| waf | 0.9.0 | v0.6.0 | v0.6.0 | **缺失** | **404** |
| dns | 0.5.4 | v0.5.3 | v0.5.3 | **缺失** | **404** |
| ssh-guard | 0.6.0 | v0.5.3 | v0.5.3 | **缺失** | **404** |
| container | 0.6.2 | v0.6.1 | v0.6.1 | **缺失** | **404** |
| db-postgres | 0.6.1 | v0.6.0 | v0.6.0 | **缺失** | **404** |
| runtime-node | 0.4.2 | v0.4.1 | v0.4.1 | **缺失** | **404** |
| runtime-python | 0.5.1 | v0.5.0 | v0.5.0 | **缺失** | **404** |
| **db-mysql** | **0.6.2** | **v0.5.3** | **v0.5.3** | **缺失（本轮新增）** | **404（本轮新增）** |
| kore | `VERSION=0.1.15`（v0.1.14 亦无） | v0.1.13 | v0.1.13 | **缺失** | Gitea + GitHub release **404** |

- 索引 24 个 `download_url` 全量实测：**15×200 / 9×404**（404 清单即上表 9 个包，含本轮新收录的 `db-mysql@0.6.2`）。
- 索引 ↔ 资产错位：`index/plugins.json` 已收录 9 个包的 sha256 与 download_url，但对应 tag / release / 资产均不存在；`store-check` / `presets-check` / `validate-index.sh` 只校验索引内部一致（sha、账本、签名、预设引用），**不校验资产存在性**，所以门禁全绿仍可能 404。
- SDK：`pkg/pluginapi` 本地 / origin tag 最高均为 `v0.4.0`，`v0.5.0` 未打 tag（`E_LIMIT`、WAF P1 校验器、`MaxRootActions=20` 等导出面新增仍未裁决）。

---

## 6. 未闭环项

### 6.1 P1 · `make check` 红（本轮回归）

- 唯一原因：`.agents/verify/dbmysql-real.md:7` 断链（§4.3）。第 1 段 `docs-check` FAIL → 聚合 `fail=1` → `make check` 退出码 2。
- 影响：CI / 发布前「全绿」结论不再成立；Round 12 在同一基线为 exit 0，故这是**本轮新增回归**（引入提交 `2141fd9`）。
- 建议：改链接 → 重跑 `bash scripts/docs-check.sh`（应为 0 fail）→ 重跑 `make check` 或至少第 1 段；修复属 `dbmysql-real` 证据文件写域。

### 6.2 P1 · 发布链未闭环（与 Round 12 同一项，证据面扩大）

- 9 个索引包 tag 缺失（§5.3），9 个 `download_url` 404（新增 db-mysql 0.6.2）。
- kore `v0.1.15` / `v0.1.14` 的 Gitea、GitHub release 均 404；本地与 origin tag 最高 v0.1.13。
- checked-out 分支 299 条未推（另 kore develop 3 条）。
- 建议：按 `docs/RELEASE-NOTES-0.1.15.md` 顺序执行内核 tag → 各包 tag/dist/release → 索引收口；本轮 verifier 不代打 tag、不 push。

### 6.3 P2 · 20 条合成故障债（v1.1 期限）

- `scripts/fault-synthetic-pending.txt` **20 条**（19 条非 waf + waf 1 条），格式合法、无未登记、无陈旧；门禁如实记 WARN。
- db-mysql 已把 kill / disk / 容器停机转为真实（`KORE_REAL_FAULT=1`），但 timeout / cgroup 与四方法级注入仍为 `mysqlop.NewFaultError(kind)`；db-postgres / ssh-guard 为部分真实；其余 17 仓全合成。
- 对外文案必须保持「按仓部分真实 + 方法级合成」，不得称「四类全部真实」。

### 6.4 P2 · G14 真写宿主未执行

- `docs/PARITY-GAP.md:88` G14：ssh-guard `apply-hardening` / `rollback-hardening` 只有隔离容器验收（C12），真写宿主 `/etc/ssh` + reload 未执行，状态「受阻：等用户授权后跑一次，不自动执行」；本轮未改。

### 6.5 P2 · SDK `pkg/pluginapi/v0.5.0` 未裁决

- tag 最高 `v0.4.0`；`docs/RELEASE-NOTES-0.1.15.md:98` 明写由发版人裁决是否补 `v0.5.0` 并做干净目录消费验证；仍未裁决。

### 6.6 P2 · db-mysql `DOC_VERSION_DRIFT` ×4（本轮新增）

- `README.md:159`、`README.md:203`、`CONTRIBUTING.md:29`、`CONTRIBUTING.md:47` 仍引用 `dist/db-mysql-0.5.3.tar.gz` / tag 示例 0.5.3，而 `info.json` 已 0.6.2；`store-check` WARN 不阻断。
- 建议：随 db-mysql 下一提交对齐 README/CONTRIBUTING 版本示例（改文档不改 dist，不需重新 bump）。

### 6.7 P2 · logs `v0.5.5` 落后 HEAD 11 提交

- `v0.5.5` tag / release 存在且 download 200，但 `since` 入参与默认 168h 窗口两个提交不在该 release 资产内；索引 `logs@0.5.5` 安装到的是旧行为包。需下一版 bump / tag / release。

---

## 7. P0 / P1 / P2 / P3 汇总

| 级别 | 条目 | 证据 | 建议 |
| --- | --- | --- | --- |
| **P0** | 无 | 20/21 段通过；无越权、无数据损坏、无红线命中；测试资产只执行未修改 | — |
| **P1** | `make check` 红（证据断链） | §2 第 1 段、§3 第 1 条、§4.3 | 一行改 `.agents/verify/dbmysql-real.md:7` 为 `../../docs/DECISIONS/0072-fault-gate-b.md`，重跑 docs-check |
| **P1** | 发布链未闭环 | §5.3：9 tag 缺失 + 9×404 + kore release 404 + 302 未推 | 由发版人按 RELEASE-NOTES 顺序补齐 tag → dist → release → 索引；verifier 只复验 |
| **P2** | 20 条合成故障债 | §2 第 15 段、§6.3 | v1.1 前逐仓补真实注入并删行；db-mysql 余 timeout/cgroup + 四方法级 |
| **P2** | G14 真写宿主未执行 | §6.4；`docs/PARITY-GAP.md:88` | 等用户授权后跑一次真机 `/etc/ssh` + reload |
| **P2** | SDK `v0.5.0` 未裁决 | §6.5 | 发版人裁决 + 干净目录 `go get` 消费验证 |
| **P2** | db-mysql `DOC_VERSION_DRIFT` ×4 | §2 第 14 段、§6.6 | 文档版本示例对齐 0.6.2 |
| **P2** | logs `v0.5.5` 落后 HEAD 11 提交 | §6.7 | 下一版 bump + tag + release |
| **P3** | 工作区 / 既有 WARN 卫生 | §5.2；docs 11 / case 2 / secret 5 / usability 502+195 | 下轮收口清理，不阻断 |
| **P3** | 发布探测只验状态码 | §8.6 | 需要时补资产 sha / 解包核对 |

---

## 8. 诚实边界

1. **段级退出码不可得**：`make check` 单进程聚合，无逐段独立退出码；本报告以每段 `[FAIL]` 标记 + 聚合 exit 2 判定「20 通过 / 1 失败」。段耗时由逐行到达时间戳差分，±0.1s。
2. **`make check` 只失败 1 处**：全日志 `[FAIL]` 2 行 = 第 1 段断链 + 末尾聚合提示；无其他段失败。
3. **缓存口径**：`GOCACHE=/tmp/gocache-r13final`、`GOTMPDIR=/tmp/gotmp-r13final` 为实际生效值；缓存目录为本轮新建（首次尝试预热后正式重跑复用），与 Round 12 的 `r12final` 是不同目录，319.974s 与 328s 的差异不可直接归因于缓存。
4. **ui-shot 只复跑桌面端**：桌面 1440×900 rc=0 且 expect-text 通过；手机 390×844 只复核任务-112 既有证据尺寸，未重跑；新截图 untracked、未入库。
5. **db-mysql 真跑依赖宿主**：需要 `unshare -rm`、`/bin/sh`、`sleep`、本机 `mysql:8` 镜像与 docker；本机五类前提均满足，真实用例 13 PASS；换环境不具备时用例显式 SKIP 并打印原因，不伪装通过。
6. **release / download 探测只验 HTTP 状态**：`curl -sL -o /dev/null -w '%{http_code}'`（25s 超时，一次全量 + 关键 URL 重复），未下载资产、未核对 sha / 内容；200 的包未解包。
7. **跨仓只读**：本轮未对任何插件仓/索引仓做写操作；fault 套件只执行不改动；pending 清单只校验不增删；未 push / tag / release；未 rebase / amend。
8. **测试资产零修改**：`tests/fault`、`tests/boundary`、门禁脚本、评分资产全部只读执行；遵守本轮完整性守卫提示（scoring-adjacent 资产只执行不篡改）。
9. **未触碰运行态**：未改 `.kore-local*`、未重启 8787 主实例；ui-shot 用隔离 `--config` + `/tmp` state/run/log 的独立实例（pid=3030434，端口 47813，退出后清理）。
10. **报告只提交本文件**：精确路径 `git commit -- .agents/verify/round13-final-gate.md`，前缀 `[agent:final-gate-r13]`；未 push、未 amend、未 `git add .`；自引用无法预写本次提交 sha（见回报）。工作区其余 **49 项**未跟踪文件（48 项既有 + 本轮 1 张 ui-shot 截图）保持原状。
11. **G-29 声明**：本轮是否改动主实例运行态配置 —— **否**。

---

## §修复后复跑 · 最终总评：修复后 PASS（代码与门禁面）

> 追加于 2026-12-01 07:36（task-118 / `[agent:r13-reverify]`，独立 verifier，非 task-116/117 任一执行方）。**原文 §0–§8 一字未改**，保留修前结论以备追溯；**自本段起，最终总评以本段为准：修复后 PASS（代码与门禁面）**。
> 范围声明：本段只就「代码与门禁面」给结论；发布面（原 §5.3 / §6.2）不在本卡复验范围，仍按原文口径为未闭环。

### A. 修前 → 修后对照

| 项 | 修前（task-116，HEAD `7ece4b0`） | 修后（task-118，HEAD `d07f4eb`） |
| --- | --- | --- |
| `make check` | **exit 2**（recipe 内 exit 1）；第 1 段 FAIL | **exit 0**；21/21 段执行；全日志 **0 行 `[FAIL]`** |
| docs-check | `4 pass, 1 warn, 1 fail`；断链 1 条（1,725 条中 1 条） | **`5 pass, 1 warn, 0 fail`**；`[PASS] 检查 1725 条相对链接，全部可达`，**断链 0** |
| store-check | `24 pass, 0 fail, 4 warn`（db-mysql `DOC_VERSION_DRIFT` ×4） | **`24 pass, 0 fail, 0 warn`**；DIST `240 一致 / 0 缺件跳过 / 27 索引未收录跳过` |
| copy-consistency | exit 0（`23 pass, 0 warn, 0 skip, 0 fail`） | exit 0，同值（未漂移） |
| 断链源 | `.agents/verify/dbmysql-real.md:7` → `docs/DECISIONS/0072-fault-gate-b.md`（少一层 `../../`） | 同文件 `:7` → `../../docs/DECISIONS/0072-fault-gate-b.md` |

**相关 commit**（kore `65e7276..d07f4eb` 共 4 条；另跨仓 1 条）：

| 仓 | commit | 作用 |
| --- | --- | --- |
| kore | `ff29b06` | **修复 `dbmysql-real.md` ADR-0072 断链（补 `../../`）** + 落 r13 修补报告；断链由 `2141fd9` 引入（原 §4.3），本提交为修复 |
| kore | `2989fb7` | r13-fix 报告 before/after 改纯路径，避免行内代码被 docs-check 当活链接（当时 1,727 条中 1 条） |
| kore | `e80fc14` | r13-fix 报告提交口径与 §6 披露对齐 |
| kore | `d07f4eb` | r13-fix 报告提交清单改可复核形式并披露单提交未达成 |
| `kore-plugin-db-mysql` | `b5d7c73` | README / CONTRIBUTING 版本示例 0.5.3 → 0.6.2；store-check 4 WARN → **0 WARN**（判据未放宽，只改文档文本） |

### B. `make check` 修复后独立复跑

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r13b`；`cd kore && GOCACHE=/tmp/gocache-r13b GOTMPDIR=/tmp/gotmp-r13b make check` |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`） |
| 耗时 | **329.990s**（2026-12-01 07:29:35.853 – 07:35:05.844 +08） |
| 起始 / 结束 HEAD | `d07f4eb56ba9d889c6a37466ee1d9c4caf8dedcf` / **同值未变** |
| 缓存口径 | `GOCACHE=/tmp/gocache-r13b`、`GOTMPDIR=/tmp/gotmp-r13b`（本卡新建，**冷缓存**；与 task-116 的 `r13final` 不是同一目录，耗时不可直接横比） |
| 工具链 | `go version go1.26.8 linux/amd64`；GNU Make 4.4.1；GNU bash 5.3.9 |
| 工作树 | 运行前后均 **0 个已跟踪改动 / 0 暂存**；未跟踪 49 项，无一项 mtime ≥ 07:29:35（本次 check 未产生未跟踪残留） |
| `[FAIL]` 计数 | 全日志 **0 行**（口径同原文 §8-2：段结果由段内 `[FAIL]` 标记 + 聚合退出码判定） |

**21 段逐段摘要**（耗时按 `[RUN ]` 行到达时间差分，±0.1s）：

| # | 段 | 结果 | 耗时 | 关键输出（原文摘要） |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | 通过 | 12.0s | `docs-check: 5 pass, 1 warn, 0 fail`；**1,725 条链接全部可达 / 断链 0**；1 WARN = 11 份文档行数越界（既有） |
| 2 | 依赖白名单 + 兼容基线 | 通过 | 0.0s | `dep-check: 2 pass, 0 fail`；第三方 2/3（bbolt、yaml.v3）；兼容基线已钉死 |
| 3 | 薄壳边界 | 通过 | 0.4s | `thin-shell-check: 4 pass, 0 fail`（扫描 211 个 `.go`） |
| 4 | repo-check | 通过 | 0.2s | `repo-check: 5 pass, 0 fail` |
| 5 | canonical-check | 通过 | 0.1s | `15 pass, 0 warn, 0 fail`；规则 6 `copy-consistency-check exit 0` |
| 6 | log-check（WARN） | 通过 | 0.0s | `log-check: 8 pass, 0 warn`；DECISIONS 131 / DISPATCH 98 / sessions 3/3 |
| 7 | wt-check（WARN） | 通过 | 0.0s | `wt-check: 4 pass, 0 warn` |
| 8 | oss-check | 通过 | 1.5s | `8 pass, 0 warn, 0 fail` |
| 9 | case-check | 通过 | 44.8s | `27 pass, 1 warn, 0 fail`（2 个 URL owner 段含大写，既有） |
| **10** | **frontend 首屏（阻断）** | 通过 | 0.0s | **`84,974 B / 307,200 B`（余量 222,226）**；66 文件；无漂移（≤89,222）；i18n `2,941 ≤ 3,072` |
| 11 | 零侵入（ADR-0023） | 通过 | 9.5s | `17 pass, 2 info, 0 fail` |
| 12 | secret-check | 通过 | 0.0s | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则片段） |
| 13 | 插件仓开源资产（25 仓） | 通过 | 3.3s | `汇总: 25 pass / 0 warn / 0 fail` |
| **14** | **store-check（WARN 级）** | 通过 | 0.2s | **`24 pass, 0 fail, 0 warn`**；DIST `240 一致 / 0 缺件 / 27 索引未收录`；**无 `DOC_VERSION_DRIFT` / 无 `DIST_SHA_DIFF`** |
| 15 | presets-check（阻断） | 通过 | 66.5s | `8 pass, 20 warn, 0 fail`；depth 不一致 **0**；production 23 条硬判据通过 23；判据②实跑 23/23（32.4s）、判据①实跑 23/23（34.1s）；20 WARN = 已登记合成债（v1.1） |
| 16 | 公钥真源 + market | 通过 | 0.0s | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js` 与索引逐字节一致（24 插件） |
| 17 | 交叉编译（阻断） | 通过 | 16.5s | 五目标全仓 `go build` + kored 五产物全过（`16,534ms`） |
| 18 | race 门禁（阻断） | 通过 | 83.7s | 本仓无 `tests/boundary` → 本仓 `[SKIP]`；**有边界用例 24 仓 · -race 真跑通过 24 仓** |
| 19 | 全仓 `-race`（阻断） | 通过 | 80.3s | `全仓 -race 通过（17 个包，81s，零 DATA RACE）` |
| 20 | usability（WARN） | 通过 | 8.7s | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致） |
| 21 | `pkg/pluginapi` `-race`（阻断） | 通过 | 1.9s | `2 个包，2s，零 DATA RACE` |

**汇总：21/21 段执行；21/21 通过；`[FAIL]` 0 行；最终退出码 0。**

重点段判读：

- **第 1 段 docs**：`[PASS] 检查 1725 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）`——修前那 1 条断链已消失；`结果: 门禁通过（1 WARN 不阻断）`，1 条 WARN 为 11 份 `docs/*.md` 行数越界（修前既有，未新增）。
- **第 10 段 frontend**：`[OK] 首屏体积达标：84974 字节 ≤ 307200 字节，余量 222226 字节`，与 task-116 的 84,974 **逐字一致**（本轮前端零改动，体积无漂移）。
- **第 14 段 store**：修前 4 条 `DOC_VERSION_DRIFT`（db-mysql `info=0.6.2 / doc=0.5.3`）**清零**，故 0 warn；判据未放宽（`scripts/store-check.sh` 未改，改动在 db-mysql 文档文本 `b5d7c73`）。

### C. 三条独立门禁（独立 shell 真跑，不复用 `make check` 段内调用）

| 门禁 | 命令（cwd=`kore/`） | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`；`[PASS] 检查 1725 条相对链接，全部可达`；`结果: 门禁通过（1 WARN 不阻断）` |
| store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；`DIST 检查(按 dist 文件计): 240 一致 / 0 缺件跳过 / 27 索引未收录跳过` |
| copy-consistency | `bash scripts/copy-consistency-check.sh` | **0** | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |

> 调用口径：三次均 `bash scripts/<gate>.sh > <临时文件> 2>&1` 后直接取 `$?`（不经管道，避免取到 `tail` 的退出码）；临时文件用后即删。

### D. 结论、边界与残余

- **最终总评：修复后 PASS（代码与门禁面）**。修前唯一阻断项（证据断链）已由 `ff29b06` 修复，并被本次全量冷缓存复跑证实：`make check` 由 exit 2 → **exit 0**，三条独立门禁全部 exit 0。
- **P1-①（`make check` 红）关闭**；**P1-②（发布链未闭环）不在本卡范围**，仍按原 §5.3 / §6.2 记录（本卡未 push / 未打 tag / 未建 release）。P2/P3（合成故障债、G14 真写宿主、SDK `v0.5.0`、logs 落后、工作区既有 WARN）**维持原文**，本卡未处置。
- 本轮只执行门禁与只读核对：未改 tests / 门禁脚本 / 评分资产 / 产品代码；未改 `.kore-local*` 运行态；未 push / 未 amend / 未 `git add .`。
- 本卡唯一提交文件：`.agents/verify/round13-final-gate.md`（本段），提交前缀 `[agent:r13-reverify]`；审计日志留痕 `kore/.tmp/r13b-make-check.log`（`.tmp/` 已在 `.gitignore`，不入库）。
