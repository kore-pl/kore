> 状态: done · 归属: verifier（`repo-audit`，task-31） · 更新: 2026-11-30 · 里程碑: R2

# repo-audit-r2 · 24 个 kore-plugin-* 仓体检

- 任务卡：task-31。**执行契约：只做机械修复（README/CONTRIBUTING 自身版本号），其它问题只报告**（不改 dist、不 bump、不动代码/测试）。
- 时间窗：2026-11-30 19:16–19:24 +08:00（命令实际执行区间见 §1）。
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`（24 个 `kore-plugin-*` + `kore-plugins` 索引 + `kore`）。
- 写域（只碰这三处）：`kore-plugin-*/README.md`、`kore-plugin-*/CONTRIBUTING.md`（仅版本号）、本文件。
- 口径：命令 + 退出码 + 关键输出；环境导致的红必须复跑区分；WARN 不冒充 FAIL。
- 并发提示（lead 派单时告知）：`waf` 正被 release-prep 改 `info.json`/`CHANGELOG`（0.7.x 在途）→ **其 README/CONTRIBUTING 版本号修正跳过**；`integrity` 的 `go.mod` 正被升 pluginapi → 按快照记录并复跑。

## 0. 结论先行

| 维度 | 结果 |
| --- | --- |
| build | **24/24 绿**（`go build ./...` 全仓 exit 0） |
| test | **24/24 绿**；2 仓首轮红均为环境/负载（`dns` UDS 长路径、`logs` journalctl 超时），已复跑绿并给根因 |
| info.json version / depth ↔ 索引 | **23/24 一致**；`waf` 并发在途（info 0.7.1 / 索引 0.6.0） |
| README/CONTRIBUTING 自身版本号 | 修复前 **22/24 仓漂移**（README 19 仓、CONTRIBUTING 22 仓）；修复后**仅剩 waf**（按指令留给 release-prep） |
| 机械修复提交 | **22 仓 / 22 个 commit**，每仓精确路径、`-s` 签 DCO、**未 push / 未 amend** |
| G-17 门禁复核 | `bash scripts/store-check.sh` → **24 pass, 0 fail, 1 warn**（warn 仅 waf `README_VERSION_DRIFT`，已知在途） |

一句话：**24 仓的版本账已经能对上；剩下的是 waf 在途收口，以及三处"不是版本号"的文档漂移（depth_level、pluginapi 陈述）和两处测试环境脆弱点。**

## 1. 方法与证据（命令原文）

读取面：`AGENTS.md` §0 读前必知 / §2 硬门禁（G-12 精确提交、G-17 三件套 + README 版本一致、G-20 depth_level）；`kore-plugins/index/plugins.json`；`scripts/store-check.sh` 的 `README_VERSION_DRIFT` 判定（README **全文**所有 `dist/<id>-<ver>.tar.gz` 引用 ↔ `info.json.version`，带行号，WARN 级）。

逐仓构建/测试（24 仓 × 2 条，串行、单仓超时 300s / 600s）：

```bash
GOWORK=off GOCACHE=/tmp/gocache-repoaudit GOTMPDIR=/tmp/gotmp-repoaudit \
  go build ./...
GOWORK=off GOCACHE=/tmp/gocache-repoaudit GOTMPDIR=/tmp/gotmp-repoaudit \
  go test -count=1 -timeout 200s ./...
```

- 模块解析走本机 module cache（`pluginapi` 各版本已在 `/home/pt/go/pkg/mod`），未联网；`GOWORK=off` 保证不吃各仓本地 `go.work`。
- "版本一致"判据**沿用 store-check 的机械规则**（唯一可自动判定口径）；额外把 CONTRIBUTING 里 `打 tag \`vX.Y.Z\`` 的发布示例纳入同一机械替换（同属"自身版本号"，否则发版示例永远指向旧 tag）。
- 替换是**定向正则**，只动 `dist/<own-id>-<semver>.tar.gz` 与 `打 tag \`v<semver>\``；其它版本串（pluginapi 版本、runtime-node 的 `v18.19.0` Node 版本、runtime-python 的 `v3.12.3`、历史陈述"0.3.1 起"）一律不碰。逐仓 diff 已用「归一化后新旧行必须逐字相等」的脚本校验：**22/22 纯版本差异，无夹带**。

复跑证据（三个例外）：

```bash
# dns 首轮：tests/fault FAIL（listen unix .../kore.sock: bind: invalid argument）
# 根因：GOTMPDIR=/tmp/gotmp-repoaudit 拼出的 UDS 路径 > 108 字节上限
cd kore-plugin-dns && GOWORK=off GOCACHE=/tmp/gocache-repoaudit GOTMPDIR=/tmp/g \
  go test -count=1 -timeout 200s ./...      # exit 0（6 包全 ok）

# logs 首轮：TestJournalSource FAIL —— E_UPSTREAM: journalctl 查询超时（15.03s 触顶）
cd kore-plugin-logs && GOWORK=off ... GOTMPDIR=/tmp/g go test -count=1 ./...   # exit 0

# integrity 首轮（19:19）按 go.mod pluginapi v0.1.3 构建；19:21 复核为 v0.4.0
cd kore-plugin-integrity && GOWORK=off ... go build ./... && go test -count=1 ./...  # 双 exit 0
```

## 2. 24 行矩阵

`status` 为审计后 `git status --porcelain`（全部 clean，仅 waf 有 release-prep 的在途改动）；`版本一致` = `info.json.version` / `depth_level` ↔ 索引条目；`README 漂移` 列为**修复前**取值，箭头后为本次机械替换结果。

| 仓 | status | 版本一致 | README 漂移（修复前 → 后） | pluginapi | build+test | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| app-deploy | clean | 0.4.2 = 0.4.2 · prod = prod | README 0.4.0×2 / CONTRIB 0.4.0×2 → 0.4.2 | v0.1.3 | ✅ / ✅ (5 包) | — |
| backup | clean | 0.6.0 = 0.6.0 · prod = prod | README 0.5.0 + 0.5.2 / CONTRIB 0.5.2×2 → 0.6.0 | v0.1.3 | ✅ / ✅ (5) | README 同一文件两个不同旧版本 |
| container | clean | 0.6.2 = 0.6.2 · prod = prod | README 0.6.0×2 / CONTRIB 0.6.0×2 → 0.6.2 | v0.1.3 | ✅ / ✅ (5) | 文档仍写 `depth_level=basic`（P1-2） |
| cron | clean | 0.9.1 = 0.9.1 · prod = prod | README 0.9.0 / CONTRIB 0.9.0×2 → 0.9.1 | v0.1.3 | ✅ / ✅ (5) | — |
| db-mysql | clean | 0.5.3 = 0.5.3 · prod = prod | README 0.5.0 + 0.5.2 / CONTRIB 0.5.2×2 → 0.5.3 | v0.1.3 | ✅ / ✅ (6) | — |
| db-postgres | clean | 0.6.1 = 0.6.1 · prod = prod | README 0.4.0 / CONTRIB 0.4.0×2 → 0.6.1 | v0.1.3 | ✅ / ✅ (6) | 文档仍写 `depth_level=basic`（P1-2）；版本落后 2 个 minor |
| discover | clean | 0.3.2 = 0.3.2 · prod = prod | README 0.3.1 / CONTRIB 0.3.1×2 → 0.3.2 | v0.1.3 | ✅ / ✅ (5) | — |
| dns | clean | 0.5.4 = 0.5.4 · prod = prod | 无漂移（README/CONTRIB 均 0.5.4） | v0.1.3（README 陈述同版本，一致） | ✅ / 首轮 ❌ → 复跑 ✅ (4) | tests/fault UDS 长路径越界（P2-3） |
| echo | clean | 0.1.7 = 0.1.7 · prod = prod | README 已一致；CONTRIB 0.1.5×2 → 0.1.7 | v0.1.3 | ✅ / ✅ (3) | CONTRIBUTING 写 `深度等级 basic`（P1-2） |
| file | clean | 0.3.7 = 0.3.7 · prod = prod | README 0.3.4×2 + 0.3.5 / CONTRIB 0.3.5×2 → 0.3.7 | v0.1.3 | ✅ / ✅ (5) | 旧版本最多（3 处不同行） |
| firewall | clean | 0.3.2 = 0.3.2 · prod = prod | README 0.3.0 / CONTRIB 0.3.0×2 → 0.3.2 | **v0.1.4** | ✅ / ✅ (5) | pluginapi 落后最新 1 个 minor |
| integrity | clean | 0.6.1 = 0.6.1 · **basic = basic** | README 0.5.1 + 0.6.0 / CONTRIB 0.6.0×2 → 0.6.1 | **v0.1.3 → v0.4.0**（并发在途，见 §4） | ✅ / ✅ (5，按 v0.4.0 复跑) | README 写 `pluginapi v0.1.1`（P2-2）；CONTRIBUTING:77 的 production 是 G-20 规则原文，非断言 |
| logs | clean | 0.5.5 = 0.5.5 · prod = prod | README 0.5.4 / CONTRIB 0.5.4×2 → 0.5.5 | v0.1.3 | ✅ / 首轮 ❌ → 复跑 ✅ (5) | `TestJournalSource` 15s journalctl 超时抖动（P2-4） |
| monitor | clean | 0.6.0 = 0.6.0 · prod = prod | README 0.5.0 / CONTRIB 0.5.0×2 → 0.6.0 | v0.1.3 | ✅ / ✅ (5) | README:79 用 `<version>` 占位，是唯一不漂移写法 |
| process | clean | 0.3.1 = 0.3.1 · prod = prod | README 0.3.0 / CONTRIB 0.3.0×2 → 0.3.1 | v0.1.3 | ✅ / ✅ (5) | — |
| redis | clean | 0.6.1 = 0.6.1 · prod = prod | README 0.6.0 / CONTRIB 0.6.0×2 → 0.6.1 | v0.1.3 | ✅ / ✅ (6) | — |
| runtime-node | clean | 0.4.2 = 0.4.2 · prod = prod | README 0.2.5 + 0.3.0 / CONTRIB 0.3.0×2 → 0.4.2 | v0.1.3 | ✅ / ✅ (5) | 文档仍写 `depth_level=basic`（P1-2）；README 另有 Node 版本 `v18.19.0`，未碰 |
| runtime-php | clean | 0.4.0 = 0.4.0 · prod = prod | README 0.2.2 + 0.3.0 / CONTRIB 0.3.0×2 → 0.4.0 | v0.1.3 | ✅ / ✅ (5) | 版本落后 2 个 minor |
| runtime-python | clean | 0.5.1 = 0.5.1 · prod = prod | README 已一致；CONTRIB 0.4.0×2 → 0.5.1 | v0.1.3 | ✅ / ✅ (5) | — |
| site | clean | 0.9.0 = 0.9.0 · prod = prod | README 已一致；CONTRIB 0.8.1×2 → 0.9.0 | **v0.3.0** | ✅ / ✅ (3) | README 写 `pluginapi v0.1.1`（P2-2） |
| ssh-guard | clean | 0.6.0 = 0.6.0 · prod = prod | README 已一致；CONTRIB 0.4.0×2 → 0.6.0 | **v0.4.0** | ✅ / ✅ (3) | 文档仍写 `depth_level=basic`（P1-2） |
| ssl | clean | 0.8.1 = 0.8.1 · prod = prod | README 0.7.0 + 0.8.0 / CONTRIB 0.8.0×2 → 0.8.1 | v0.1.3 | ✅ / ✅ (6) | README:304 写 `pluginapi v0.1.1`（P2-2） |
| terminal | clean | 0.2.2 = 0.2.2 · prod = prod | README 0.2.1 / CONTRIB 0.2.1×2 → 0.2.2 | v0.1.3 | ✅ / ✅ (5) | — |
| **waf** | **在途**（M CHANGELOG / info / manifest） | **0.7.1 ≠ 索引 0.6.0** · prod = prod | README 0.5.1 / CONTRIB 0.5.1 → **未改**（留给 release-prep） | **v0.1.5** | ✅ / ✅ (6，19:20 快照) | **并发在途，快照 19:23**；`requires_kore` info `>=0.1.14 <0.5.0` vs 索引 `>=0.1.0 <0.2.0` 亦不一致 |

## 3. 修复清单（22 仓精确提交）

每仓一个 commit，`[agent:repo-audit]` 前缀、`-s` 签 DCO、`git commit -- <精确路径>`（未 `git add .`、未 amend、未 push）。提交后逐仓 `git show --stat` 核对：只含 README.md / CONTRIBUTING.md 的版本行。

| 仓 | 分支 | commit | 改动面 |
| --- | --- | --- | --- |
| app-deploy | main | `b1a6e0b` | 2 files, +5/−5 |
| backup | main | `60f9e08` | 2 files, +5/−5 |
| container | develop | `404ee13` | 2 files, +5/−5 |
| cron | develop | `7305ee3` | 2 files, +4/−4 |
| db-mysql | develop | `6566658` | 2 files, +5/−5 |
| db-postgres | develop | `b3c3586` | 2 files, +4/−4 |
| discover | develop | `c06da79` | 2 files, +4/−4 |
| echo | main | `ad85b7a` | 1 file（CONTRIBUTING）, +3/−3 |
| file | develop | `6bec464` | 2 files, +6/−6 |
| firewall | main | `7614bd3` | 2 files, +4/−4 |
| integrity | develop | `351e89d` | 2 files, +5/−5 |
| logs | develop | `514f6ab` | 2 files, +4/−4 |
| monitor | develop | `633ec11` | 2 files, +4/−4 |
| process | develop | `c50b8e9` | 2 files, +4/−4 |
| redis | develop | `2138242` | 2 files, +4/−4 |
| runtime-node | develop | `ae5c49b` | 2 files, +5/−5 |
| runtime-php | develop | `ae38b11` | 2 files, +5/−5 |
| runtime-python | main | `37e35c3` | 1 file（CONTRIBUTING）, +3/−3 |
| site | develop | `50ae0e4` | 1 file（CONTRIBUTING）, +3/−3 |
| ssh-guard | develop | `8bb84d2` | 1 file（CONTRIBUTING）, +3/−3 |
| ssl | develop | `8d5ff5e` | 2 files, +5/−5 |
| terminal | develop | `11db053` | 2 files, +4/−4 |

未改：`dns`（0 漂移，无需提交）、`waf`（并发在途，按 lead 指令跳过 → 见 §4/§5）。

修复后复核（同一判据复扫 24 仓）：README 漂移 **1 仓**（waf 0.5.1 vs info 0.7.1）、CONTRIBUTING 漂移 **1 仓**（同 waf）。

## 4. 并发在途与快照

| 仓 | 快照 | 观察 |
| --- | --- | --- |
| waf | 19:18 → 19:23 | 19:18 `info.json` 0.7.0（索引 0.6.0）；19:21 仍 0.7.0；**19:23 变 0.7.1**，`requires_kore` 改 `>=0.1.14 <0.5.0`，工作树 `M CHANGELOG.md / info.json / manifest.json`（release-prep 未提交），HEAD `e9cefa1`。**其 README/CONTRIBUTING 未做任何修改**。 |
| integrity | 19:18 → 19:21 | 19:18 `go.mod` `pluginapi v0.1.3`（首轮 build/test 用它，绿）；**19:21 复核为 v0.4.0**（他轨已升），按 v0.4.0 复跑 build+test 双 exit 0。本次提交 `351e89d` 只含 README/CONTRIBUTING，不涉 `go.mod`。 |

因此 waf 的 build/test 结论（19:20 绿）属于**快照结论**，不代表 0.7.1 定稿；0.7.1 收口后需重跑一次。

## 5. 问题与建议（非版本号，按契约只报告）

**P1-1 · waf 三处版本账要一起收口（在途，交 release-prep）**
`info.json` 0.7.1 + `requires_kore >=0.1.14 <0.5.0` 已改，但索引仍 `0.6.0`（`download_url` 还指向 `v0.6.0`），README/CONTRIBUTING 还写 0.5.1。收口清单：`info.json`+`manifest.json` 同步 → `CHANGELOG` 条目 → `make dist` 两打核对 sha → `index/plugins.json`（version / requires_kore / sha256 / size_bytes / download_url）+ `versions.lock.json` + `presets/*.json` → README/CONTRIBUTING 版本号（本次刻意留给同批，避免两次提交之间的半漂移）。注意 `requires_kore` 上界从 `<0.2.0` 变 `<0.5.0` 属兼容性声明变更，presets 与商店过滤需一并复核（G-14/G-18）。

**P1-2 · `depth_level` 文档与 `info.json`/索引相反（5 仓，需裁决改哪边）**
文档写 `basic`，而 `info.json` 与索引都是 `production`：`container`（README:15、README:199、CONTRIBUTING:3）、`db-postgres`（README:7、README:146、CONTRIBUTING:3）、`echo`（CONTRIBUTING:3）、`runtime-node`（README:13、README:240、CONTRIBUTING:3）、`ssh-guard`（README:5、README:230、CONTRIBUTING:3）。
证据：这 5 仓 `tests/fault/` 与 `tests/boundary/` **均存在**，与 G-20「production 必须有 tests/fault + tests/boundary」以及索引/`presets-check` 的 `production` 一致 → 判断是**文档侧陈旧**（早期 basic 时代的描述没随升级改），建议按 G-20 改文档，而不是把 info/索引降级。本卡不改（非版本号）。

**P2-1 · pluginapi 版本五档分散（最新 tag `pkg/pluginapi/v0.4.0`）**
v0.1.3 ×20 仓、`firewall` v0.1.4、`waf` v0.1.5、`site` v0.3.0、`integrity`/`ssh-guard` v0.4.0。20 仓停在 v0.1.3 意味着用了近三个 minor 的旧 SDK；建议开一条「SDK 对齐」批：先确认 v0.4.0 的契约变更，再逐仓 bump（会改 `go.sum` 与 dist sha → **必须 bump 版本 + 重建 dist + 同步索引**，属发版动作，不属本次机械修复）。

**P2-2 · README 的依赖版本陈述漂移（3 仓）**
`integrity` README 写 `pluginapi v0.1.1`（实测 go.mod v0.4.0）、`site` 写 `v0.1.1`（go.mod v0.3.0）、`ssl` 写 `v0.1.1`（go.mod v0.1.3）。不是"自身版本号"，故只报告；建议下次 README 触碰时顺手对齐，或直接改为"见 go.mod"。

**P2-3 · `dns` tests/fault 的 UDS 路径由 `GOTMPDIR` 直拼，长路径即失败**
`listen unix /tmp/gotmp-repoaudit/TestReloadDegradesExplicitlybind9_…/002/kore.sock: bind: invalid argument` —— Unix socket 路径上限 108 字节，本机 `GOTMPDIR=/tmp/gotmp-repoaudit` 已超。同一类问题 `echo` 已在 `4789e23`（`test(boundary): 修复并发边界用例在长 GOTMPDIR 下的 UDS 路径越界`）修过，`dns` 未修。建议抽一个 `shortSockPath(t)` 辅助（`t.TempDir()` + 超长时回落 `/tmp/k-<short>`），避免 CI 与本地一律按短 TMPDIR 才能绿。

**P2-4 · `logs` 的 `TestJournalSource` 在负载下会触顶 15s**
`E_UPSTREAM: journalctl 查询超时`；单跑 4.67s、全套 8.64s 通过。属被测环境（journal 体积/系统负载）敏感，不是产品回归。建议把 journalctl 查询超时做成可配置或按环境放宽，并在不可读时按已有 Tier B 逻辑 `t.Skip`。

**P2-5 · 版本号漂移是系统性问题（本轮 22/24 仓、README 19 仓）**
根因：README/CONTRIBUTING 里手写 `dist/<id>-<ver>.tar.gz` 与 `打 tag \`v<ver>\``，每次 bump 靠人记着改。两个改进方向：① 发版脚本在 `make dist` 成功后自动回写 README/CONTRIBUTING 的旧版本串（幂等、可 diff 复核）；② `store-check` 的 `README_VERSION_DRIFT` **目前只扫 README**，本轮 CONTRIBUTING 漂移 22 仓却全程无告警 —— 建议把 CONTRIBUTING 纳入同一检查（同一正则、同一 WARN 口径），否则下一轮还是会漏。`monitor` README:79 的 `dist/monitor-<version>.tar.gz` 占位写法是本轮唯一"零维护"样本，可作为文档模板范式。

## 6. 边界与未验证

- 未跑 `-race`、`make check` 全量、`presets-check`（不在本卡验收面；`store-check` 已跑，见 §0）。
- 未 push、未建 PR、未改索引/`versions.lock.json`/`presets`、未动 `dist/`、未 bump 任何版本。
- 未修非版本号问题：`depth_level` 文档（P1-2）、README 依赖版本陈述（P2-2）、测试环境脆弱点（P2-3/P2-4）——按契约只报告。
- `waf` 0.7.1 未验（在途，见 §4）；其 build/test 是 19:20 快照结论。
- 环境事实：本机 `go 1.26`、module cache 已含 `pluginapi` v0.1.0–v0.4.0，全程无联网。
