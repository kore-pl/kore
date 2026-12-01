# 索引收录 monitor 0.7.0 验收（index-mon-070）

> 执行者：`index-mon-070`（索引侧 worker）· 时间 2026-12-01 22:14–23:00 +08
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 对象：`kore-plugin-monitor v0.7.0`（commit `15e811a` 告警通知闭环 + 留存管理 + 10 个新方法）→ `kore-plugins` 索引 + `kore` 文档
> 口径：四方对照（自算 sha256 / stat 字节 / 包内 info.json / 包内 SHA256SUMS / 伴生 .sha256）+ 门禁命令与退出码 + commit sha，均为本机实跑，未伪造。

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| dist 自算 | ✅ sha256 = `bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278` · stat = **2860912** 字节 | §1 |
| 四方对齐 | ✅ 伴生 `.sha256` 逐字一致；包内 `SHA256SUMS` `sha256sum -c` 两项 `OK`（exit 0）；包内 `info.json` version 0.7.0 | §1 |
| size_bytes | ✅ 包内声明 2860912 == 实测 2860912（**精确相等，无自指偏差**，区别于 db-postgres/ssl 的 ±1） | §1.1 |
| 能力增量 | ✅ 方法面 7 → **17**（+10：notifyChannelList/Set/Test、alertRuleList/Set/Delete、alertEventList/Ack、retentionGet/Set） | §1.2 |
| 包内二进制 | ✅ `strings` 子串匹配 10 个新方法名全部 HIT；0.6.0 旧包对照全 MISS（证明 bin 非陈旧） | §1.3 |
| 索引条目 | ✅ version/sha256/size_bytes/download_url 与 dist 逐字一致 | §2 |
| 版本账本 | ✅ `versions.lock.json` 只追加 `monitor@0.7.0`，历史不删；门禁「版本单调递增」通过 | §2 |
| 预设 | ✅ `full.json` / `web-pro.json` 钉版本 0.6.0→0.7.0；8 预设 0 FAIL 0 WARN | §2 |
| 重签 | ✅ 长期私钥重签，`ed25519` 全量验签通过（公钥常量 `3e461a07…` 未变） | §4 |
| 门禁 | ✅ kore-plugins 5 道 + kore 5 道全部 exit 0（store-check 27 pass / 0 fail；presets-check 8 pass / 0 fail） | §4 |

**一句话**：monitor 0.7.0 按「实测 sha/size → 索引 + 账本 + 预设 → 市场页重建 → 长期钥重签 → 全量验签」闭环收录；kore 文档 monitor 行版本与能力同步 0.7.0；kore-plugins 一次提交（`e323508`）、kore 三次提交（`213daa2` 正文 + `60fcb26` 回填 sha + `2cdc09d` 报告订正），未 push、未 amend、未 `git add .`。

## 1. 四方对照（全部本机自算，不采信任务卡线索）

命令与实测输出（工作目录 `kore-plugin-monitor`）：

```
$ sha256sum dist/monitor-0.7.0.tar.gz
bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278  dist/monitor-0.7.0.tar.gz
$ stat -c '%s' dist/monitor-0.7.0.tar.gz
2860912
$ cat dist/monitor-0.7.0.tar.gz.sha256
bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278  monitor-0.7.0.tar.gz
$ tar -tzf dist/monitor-0.7.0.tar.gz
info.json
bin/
bin/monitor
SHA256SUMS
```

| 来源 | 实测值 | 判定 |
| --- | --- | --- |
| ① dist 实测 sha256（权威） | `bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278` | 基准 |
| ② dist 实测 stat | `2860912` | 基准 |
| ③ 伴生 `.sha256` | `bbcc42e3…809278  monitor-0.7.0.tar.gz` | ✅ 逐字一致 |
| ④ 包内 `info.json` | `version=0.7.0` · `size_bytes=2860912` · `methods` 17 条 · `method_capabilities` 17 条 · 源仓 `info.json` 与包内 `cmp` **byte-identical** | ✅ 一致 |
| ⑤ 包内 `SHA256SUMS` | `b4914be9…  info.json` / `b1bb2407…  bin/monitor`；解包后 `sha256sum -c SHA256SUMS` → `info.json: OK` + `bin/monitor: OK`（exit 0） | ✅ 一致 |

### 1.1 size_bytes 精确相等（无自指偏差）

包内 `info.json` 声明 `size_bytes: 2860912`，实测 stat 亦为 `2860912`——**精确相等**。区别于同仓先例（db-postgres 0.7.0 差 +1、ssl 0.9.0 差 −1、ssh-guard 0.3.0 差 +1）：本包恰好落在自指估算的不动点上，索引直接写实测值 `2860912`，与声明一致。

### 1.2 能力增量交叉核验（新旧 dist 方法面 diff）

从新旧 dist 的 `info.json` 实测 diff：

```
0.6.0 → 0.7.0 : 方法 7 → 17
  + monitor.notifyChannelList / notifyChannelSet / notifyTest
  + monitor.alertRuleList / alertRuleSet / alertRuleDelete
  + monitor.alertEventList / alertAck
  + monitor.retentionGet / retentionSet
removed: 无
requires_kore: >=0.1.0 <0.2.0（未变）
lifecycle: lazy（未变）· depth_level: production（未变）
capabilities: [system:read, system:admin]（未变）
```

→ 与任务卡「告警通知闭环 + 留存管理 + 10 个新方法」逐项对得上：通知通道 3、告警规则 3、告警事件 2、留存 2，合计 10。

### 1.3 包内二进制非陈旧（防「info.json 改了但 bin 没重打」的假完成）

```
$ strings -a <解包>/bin/monitor | grep -c <方法名>（子串匹配，Go 打包字符串无独立行）
notifyChannelList/Set/Test、alertRuleList/Set/Delete、alertEventList/Ack、retentionGet/Set → 10/10 HIT
0.6.0 旧包对照（notifyChannelList / alertRuleSet / retentionGet）→ 0/3 MISS
```

## 2. 索引改动（kore-plugins，一次提交）

commit：`e323508e850801b5f61cd2ba7555ab3c88c42870`（`[agent:index-mon-070] chore(index): 收录 monitor 0.7.0（告警规则/通知通道/事件历史/留存管理）并重签`，父提交 `7b2756e`）

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | monitor：`version 0.6.0→0.7.0`、`sha256 d3c8c154…→bbcc42e3…`、`size_bytes 1465861→2860912`、`download_url …/v0.6.0/…→…/v0.7.0/monitor-0.7.0.tar.gz` |
| `index/versions.lock.json` | **只追加** `monitor@0.7.0`（sha 同实测），历史 0.1.0–0.6.0 一条未删 |
| `index/plugins.json.sig` | `scripts/sign-index.sh` 长期 ed25519 私钥重签（公钥常量未变） |
| `market/plugins.js` | `scripts/build-market.sh` 重建（24 插件，逐字节与索引一致） |
| `presets/full.json` | monitor 钉版本 `0.6.0→0.7.0`（`desired: enabled`） |
| `presets/web-pro.json` | monitor 钉版本 `0.6.0→0.7.0`（`desired: enabled`） |

提交纪律：`git commit -s`（DCO）、精确 `git add` 6 个文件、无 amend、无 push、无 `git add .`。提交后工作树仅余两个既存未跟踪项（`.tmp-validate-out.txt`、`dist/`，非本次改动）。

## 3. kore 文档改动

| 文件 | monitor 行改动 | 落盘方式 |
| --- | --- | --- |
| `docs/PARITY-GAP.md` | `monitor 0.6.0 → 0.7.0`：能力补「告警规则 `alertRuleList/Set/Delete` + 通知通道 `notifyChannelList/Set`·`notifyTest` 5 类 + 事件历史 `alertEventList`·`alertAck` + 留存管理 `retentionGet/Set`」；17 方法；如实保留「留存仍有 720 点环形缓冲上限，超限钳到上限并给建议；按天 30 天长期留存仍不做（G12）」 | **本任务提交 `213daa2`**（临时索引，见 §5 R3） |
| `docs/FEATURE-PARITY.md` | 第 4 列 `monitor`（采样 + 告警规则 + 通知通道 + 事件历史 + 留存管理；当前 0.7.0：17 方法）；末列补「0.7.0 告警闭环已交付（commit `15e811a`，验收 index-mon-070.md）」 | **并发提交 `1a3d1fe` 吞并**（见 §5 R1，内容正确、不 revert） |
| `docs/PLUGIN-CATALOG.md` | `monitor` 行两处：①「对标」列补「告警规则/通知通道/事件历史/留存管理（当前 0.7.0：17 方法）」；②「capabilities」列由 0.6.0 时代的 `system:read` `net:write`(webhook) 改为与 `info.json` 一致的 `system:read` `system:admin`，并附注「`net:write` 未在 info.json 声明」（见 §5 R2） | **并发提交 `1a3d1fe` 吞并**（同上） |

> 更正说明：本报告初版曾写「`capabilities` 列原样未改」，与事实不符——该列**确被我改过**（改成与 `info.json` 一致），并被 `1a3d1fe` 一并带走。已按 `git show 1a3d1fe -U0 -- docs/PLUGIN-CATALOG.md` 实测订正。

## 4. 门禁退出码（全部本机实跑）

### 4.1 kore-plugins（索引仓，commit `e323508` 后）

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| build-market | `bash scripts/build-market.sh` | **0** | `[OK] 生成 market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| sign-index | `bash scripts/sign-index.sh` | **0** | `[OK] 已用长期密钥签名（公钥常量不变）` |
| validate-index（全量验签） | `bash scripts/validate-index.sh` | **0** | `签名校验：开启（ed25519 全量验签）` / schema 24 条 / 版本单调递增 24 条 / 预设引用 47 条 / market 逐字节一致 / `ed25519 签名验证通过（内置公钥）` / `索引校验全部通过` |
| build-market --check | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| validate-presets | `bash scripts/validate-presets.sh` | **0** | `8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

提交后复跑只读门禁（validate-index / build-market --check / validate-presets / kore market-check）仍 `0 / 0 / 0 / 0`，防「签完又改」假绿。

### 4.2 kore（主仓，本任务文档改动后）

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| store-check | `bash scripts/store-check.sh` | **0** | `kore-plugin-monitor (desc-source: name)` 无 FAIL；`DIST 检查: 252 一致 / 0 缺件跳过 / 31 索引未收录跳过`；`store-check: 27 pass, 0 fail, 0 warn` |
| presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 20 warn, 0 fail`；`full.json 21 引用 · 常驻 1 = 8 MiB`；判据①/② 真跑通过 |
| market-check | `make --no-print-directory market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）`（首次曾 exit 2，为并发 agent 提交 backup 索引的瞬态，复跑 0，见 §5 R3） |
| docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（1 WARN 为既有行数越界，非断链） |
| secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 56 处匹配（占位/正则模式均合规，5 WARN）` |

## 5. 并发事故与残余（不掩盖）

### R1 — `1a3d1fe` 吞并 FEATURE-PARITY / PLUGIN-CATALOG 的 monitor 行

`[agent:sys-plugin]` 在 22:39 提交 `1a3d1fe feat(sysconfig): 主壳系统设置视图接线 + 文档同步` 时，用文件级 add 把**我尚未提交**的两处 monitor 行一起带走：
- `docs/FEATURE-PARITY.md:41`（monitor 0.7.0 能力 + 告警闭环描述）
- `docs/PLUGIN-CATALOG.md:42`（monitor 行「对标」列 17 方法）

已核对 HEAD 内容：两处**正文是我的改动且正确**（17 方法 / alertRule* / notifyChannel* / retention* 全在），故**不 revert、不追认归属**，仅在本文档留痕。教训同仓内 `index-ssl-090` 的 `671cb15` 订正：并发仓内共享文档行，改完应立即提交，不要等。

### R2 — `capabilities` 列的 `net:write` 是 0.6.0 起的既存漂移，本轮改为与 `info.json` 一致

`docs/PLUGIN-CATALOG.md` monitor 行的 `capabilities` 列写 `system:read` `net:write`(webhook)，而 `info.json` 的 `capabilities` 是 `[system:read, system:admin]`。核对结论：
- monitor **0.6.0 起**就有 webhook 出站（0.6.0 二进制 `strings` 已含 `notify/webhook` 路径），且 `capabilities` 从 0.6.0 至今**一直是** `system:read, system:admin`、从未声明 `net:write`；
- 0.7.0 只是把通知通道做成 CRUD 管理（`notifyChannelList/Set/Test`），出站仍是同一 `alerts_notify.go` 的 `http.Client`。

因此该「文档列能力 vs info.json 声明」的差异是**既存口径**（0.6.0 至今一直在），不是 0.7.0 引入。

本轮处置：`capabilities` 列已改为与 `info.json` 一致的 `system:read` `system:admin`（`1a3d1fe` 带走），**但 `info.json` 本身未动**——是否给 monitor 正式声明 `net:write` 属插件仓协议层调整，需单独裁决，不在本任务写域。

**遗留不一致（未修，如实披露）**：`docs/PLUGIN-CATALOG.md` §10「能力使用统计」仍把 `monitor` 列在 `net:write` 行、且整表计数为旧值（`system:read` 记 10，按 25 仓 `info.json` 实测应为 15）。该表是**全表口径**（涉及 network / service / sysconfig 等多仓），重算属另一张卡，不在本轮 monitor 版本同步范围内，故未动。复跑命令：`for f in ../kore-plugin-*/info.json; do python3 -c "import json,sys;d=json.load(open(sys.argv[1]));print(d['id'],d['capabilities'])" $f; done`。

### R3 — 临时索引提交（pg 改动未卷入）

本任务提交 `docs/PARITY-GAP.md`（`213daa2`）时，工作区该文件已同时含 `index-pg-071` 的 db-postgres 0.7.0→0.7.1 改动。为不把他人改动卷进我的提交，用 `GIT_INDEX_FILE` 临时索引只 stage「当前 HEAD 版 + 我的 monitor 37 行」这一个 hunk（`git diff --cached -U0 HEAD` 核对恰好 1 hunk / 2 行）。

后续事实：pg 自己的改动随后由 `50c6dcb [agent:index-pg-071]` 提交，`git status --short docs/PARITY-GAP.md` 现为空——两边都没丢改动，也未互相吞并。

**临时索引的副作用（已处理）**：`GIT_INDEX_FILE` 提交只写临时索引，真实 `.git/index` 会停在 `git read-tree HEAD` 的旧快照上，表现为 `D .agents/verify/index-mon-070.md` 的**反相暂存**（文件在工作树完好）。已用 `git reset -q HEAD -- .agents/verify/index-mon-070.md` 仅复位索引、不动工作树，之后 `git diff --cached --name-status` 为空。教训：用临时索引提交后必须复跑一次真实暂存区核对。

`market-check` 首次 exit 2 同为并发窗口（`index-bk-070` 刚提交 backup 索引 `010a4b3`、市场页待重建），复跑即 0。

### R4 — 未 push

两仓均只本地提交，未 push、未 amend、未 `git add .`。

## 6. commit sha

```
上游产物：  kore-plugin-monitor  15e811a47bb6f39006c88f7f3c70bf203940a745
             [agent:monitor-alerts] feat(monitor): 通知通道/告警规则/告警事件/留存管理四组方法（0.7.0）

kore-plugins：e323508e850801b5f61cd2ba7555ab3c88c42870
             [agent:index-mon-070] chore(index): 收录 monitor 0.7.0（告警规则/通知通道/事件历史/留存管理）并重签
             6 files changed, 11 insertions(+), 7 deletions(-)

kore 正文提交：213daa248ca02bbd758922e8ddd29bf63f0b7da3
             [agent:index-mon-070] docs(parity): monitor 0.7.0 版本与能力同步 + 索引收录验收报告
             2 files changed, 168 insertions(+), 1 deletion(-)（PARITY-GAP 37 行 + 本报告）

kore sha 回填：60fcb26（[agent:index-mon-070] docs(verify)）
kore 报告订正：2cdc09d（[agent:index-mon-070] docs(verify)：订正 §3 capabilities / §5 R2 §10 / §5 R3）
```
