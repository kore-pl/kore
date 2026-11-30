# 发布侧索引收录验收报告（task-80 / p1-status-index）

> owner：`p1-status-index`（发布侧执行 agent）· 时间：2026-12-01 02:37–02:50 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`；写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、`kore/README.md`、本文件。
> 依据：`kore-plugins/scripts/{build-market,sign-index,validate-index,validate-presets}.sh` 头部、`kore/AGENTS.md` §0（G-14 / G-17 / G-18 / G-20）、`kore-plugins/AGENTS.md`、ADR-0068 / ADR-0070、`.agents/verify/p1-index.md` 先例。
> 执行契约：先复核 dist sha/size 再收录；重签后全量验签必须过；不 push / 不 amend / 不 `git add .`。

## 0. 结论（先给结果）

**PASS。** waf 0.9.0 与 site 0.10.2 的 dist sha256 / size / 包内 `info.json` / 包内 `SHA256SUMS` 四项自算一致，与任务卡期望逐字一致；索引两条目、`versions.lock.json` 追加、5 个预设 6 处引用同轮对齐并重签；kore-plugins 五项门禁与 kore 三项门禁全部 exit 0；索引 24 条 ↔ 24 仓 `info.json` 版本 / depth 24/24 一致；活文档 waf/site 版本残留回写新版本，分级未动。

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| dist sha/size 自算复核 | PASS | §1.1（实算 = 任务卡 = sidecar = 包内 info.json） |
| entry↔dist（索引 sha/size/url ↔ 本地 dist） | PASS | §1.2（两条目 `sha_match=True` / `size_match=True`） |
| presets 精确版本对齐 | PASS | §2（5 个文件 6 处引用；validate-presets 8/8 OK） |
| kore-plugins 门禁 | PASS | §3.1（build-market / sign-index / validate-index / --check / validate-presets 全 exit 0） |
| kore 门禁 | PASS | §3.2（store-check / presets-check / market-check 全 exit 0） |
| 索引 24 条 ↔ 24 仓 info.json | PASS | §3.3（24/24 OK、mismatch=0） |
| 活文档版本残留 | PASS | §4（PARITY-GAP 5 行、FEATURE-PARITY 1 行；PLUGIN-CATALOG / README 无版本残留，未改） |
| 提交 | PASS | §5（kore-plugins `eae9c9f`；kore 见本文件所在提交） |

## 1. 制品复核（收录前，独立自算）

### 1.1 sha256 / size / 包内 info.json / 包内 SHA256SUMS

| 插件 | 任务卡期望 | 实算 sha256 | 实算 size | sidecar | 包内 info.json |
| --- | --- | --- | --- | --- | --- |
| waf | `5dc7bca4…` / 3012615 | `5dc7bca404d51693e8ad6f1ea9d006bc853a36745117a79980b261adb8784fc8` | 3012615 | 逐字一致 | version 0.9.0、`id` waf、`size_bytes` 3012615、`lifecycle` lazy、`depth_level` production、`requires_kore` `>=0.1.15 <0.2.0` |
| site | `5a8e3aa9…` / 2973597 | `5a8e3aa9055de2cb9f9d32cc1f3674839a66879d4cf1a707152e3edbfff5a8d4` | 2973597 | 逐字一致 | version 0.10.2、`id` site、`size_bytes` 2973598、`lifecycle` resident、`depth_level` production、`requires_kore` `>=0.1.15 <0.2.0` |

- 包内 `SHA256SUMS` 在临时目录解包后逐条校验：waf `info.json: OK` / `bin/waf: OK`，site `info.json: OK` / `bin/site: OK`，均 exit 0；临时目录已删除，无残留。
- 两仓 `info.json` / `manifest.json` 版本分别为 0.9.0 / 0.10.2，与包内一致；两仓工作树干净（dist 构建后无在途改动）。
- **size_bytes 口径注记**：site 包内 `info.json.size_bytes=2973598` 是自指估算值，实测包体 2973597；按 `scripts/validate-index.sh` 头部权威说明，索引 `size_bytes` 取 **release 资产实测 size**，故写 2973597（与既有 site 0.10.1 口径一致）。waf 本次包内声明与实测精确相等（3012615），属“精确点存在但不保证”的正常情况。

复跑命令（工作区根）：

```text
sha256sum kore-plugin-waf/dist/waf-0.9.0.tar.gz kore-plugin-site/dist/site-0.10.2.tar.gz
stat -c '%s' kore-plugin-waf/dist/waf-0.9.0.tar.gz kore-plugin-site/dist/site-0.10.2.tar.gz
tar xzOf kore-plugin-waf/dist/waf-0.9.0.tar.gz info.json   # site 同法
```

### 1.2 索引条目（收录后）↔ 本地 dist

| 索引字段 | site | waf |
| --- | --- | --- |
| version | 0.10.2 | 0.9.0 |
| sha256 | `5a8e3aa9…`（= 本地 dist 实测） | `5dc7bca4…`（= 本地 dist 实测） |
| size_bytes | 2973597（= 实测） | 3012615（= 实测） |
| download_url | `.../kore-plugin-site/releases/download/v0.10.2/site-0.10.2.tar.gz` | `.../kore-plugin-waf/releases/download/v0.9.0/waf-0.9.0.tar.gz` |
| requires_kore | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.2.0` |

程序比对输出：`waf index_version=0.9.0 sha_match=True size_match=True`、`site index_version=0.10.2 sha_match=True size_match=True`（sha 同时等于任务卡期望值）。`versions.lock.json` 同轮追加 `site@0.10.2` 与 `waf@0.9.0`，历史版本未改动——`validate-index` 的“版本单调递增 / 同 id@version 唯一 sha”校验通过。

## 2. presets 版本对齐

| 文件 | 引用 | before | after |
| --- | --- | --- | --- |
| `presets/full.json` | site / waf | 0.10.1 / 0.8.2 | 0.10.2 / 0.9.0 |
| `presets/gateway.json` | site | 0.10.1 | 0.10.2 |
| `presets/web-lite.json` | site | 0.10.1 | 0.10.2 |
| `presets/web-pro.json` | site | 0.10.1 | 0.10.2 |
| `presets/security.json` | waf | 0.8.2 | 0.9.0 |

共 5 个文件 6 处引用。`desired` / `out_of_box` / 产品分级未改；`validate-presets.sh` 输出 8 个预设全 OK（`8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN`），常驻数最高 1/3、合计体积最高 `security` 12.85 MiB（红线 48 / 目标 24）。

## 3. 门禁退出码

### 3.1 kore-plugins（发布侧，cwd=`kore-plugins`）

| 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 市场页重建 | `bash scripts/build-market.sh` | 0 | `[OK] 生成 .../market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 重签 | `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 全量校验 | `bash scripts/validate-index.sh` | 0 | `[INFO] 签名校验：开启（ed25519 全量验签）`；schema 24 条 OK；版本账本 OK；预设引用 47 条 OK；market 逐字节一致；**ed25519 签名验证通过**；`索引校验全部通过` |
| 市场页只读比对 | `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 预设校验 | `bash scripts/validate-presets.sh` | 0 | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

> 未使用 `KORE_INDEX_SKIP_SIG`：本次是发布侧收录，按脚本文件头的禁止场景执行**全量验签**；公钥常量 `3e461a07…`（`kore/internal/core/market/verify.go:16`）未变，无需 `make build` / 重启 kored。market diff 仅 site/waf 两个版本字段（3805 → 3806 字节）。

### 3.2 kore（消费侧，cwd=`kore`）

| 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 插件仓规范（G-17） | `make store-check` | 0 | 24 仓全 `[OK]`；`DIST 检查(按 dist 文件计): 239 一致 / 0 缺件跳过 / 27 索引未收录跳过`；`store-check: 24 pass, 0 fail, 0 warn`（无 `DIST_SHA_DIFF` / `DOC_VERSION_DRIFT`） |
| 预设一致性（G-18 / G-20） | `GOCACHE=<workspace>/.gocache-p1-status-index make presets-check` | 0 | depth 一致性 24 条 0 不一致；production 23 条判据①②全满足；判据① 23 仓真跑 `PASS 23 / 0`（44.6s）；`presets-check: 8 pass, 0 warn, 0 fail` |
| 索引↔市场页（第 16 段） | `make market-check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 文档门禁（G-06，附加） | `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`（WARN 为既有 11 份文档行数越界，与本卡无关） |
| 明文凭据（G-30，附加） | `bash scripts/secret-check.sh` | 0 | `secret-check: 0 FAIL / 49 处匹配`（5 处既有 WARN 均为 grep 正则片段） |

> `presets-check` 用工作区内可写 `GOCACHE` 覆盖（沙箱下 `~/.cache/go-build` 可能只读）；这是环境参数，不改仓库文件、不进提交。

### 3.3 索引 24 条 ↔ 24 仓 info.json

程序对账输出：`index_total=24 repos=24 mismatch=0`；`site` 索引 0.10.2 / 仓库 0.10.2 / production，`waf` 索引 0.9.0 / 仓库 0.9.0 / production。分级计数未动（仍 23 production / 1 basic，basic 仅 `integrity`）。

## 4. 活文档版本残留回写

| 文件 / 位置 | before | after |
| --- | --- | --- |
| `docs/PARITY-GAP.md` §1.1 站点管理 / 域名与伪静态 / 反向代理 3 行 | `site 0.10.1` | `site 0.10.2` |
| `docs/PARITY-GAP.md` §1.1 WAF 行 | `waf 0.8.2` | `waf 0.9.0` |
| `docs/PARITY-GAP.md` §2 G02 行 | `waf 0.8.2 + site 0.10.1 已收录` | `waf 0.9.0 + site 0.10.2 已收录` |
| `docs/FEATURE-PARITY.md` WAF 行 | `waf 0.8.2 + site 0.10.1` | `waf 0.9.0 + site 0.10.2` |

- **分级未改**：PARITY-GAP / FEATURE-PARITY / PLUGIN-CATALOG 的“生产级 / 基础级”判定与 G02 闭环状态均未动；`waf` 仍按 ADR-0070 为生产级、`site` 仍生产级。
- `docs/PLUGIN-CATALOG.md` 与 `kore/README.md` 经 `grep` 核验**无** waf/site 版本残留（目录只列等级 / 生命周期 / 能力，不列版本），未做无依据改动。
- 纯文档行修改，未改文档头元信息；`docs-check` exit 0 复核。

## 5. 提交

| 仓库 | commit | 内容 | 方式 |
| --- | --- | --- | --- |
| `kore-plugins` | `eae9c9f56f8ac3ffdc57f6d2e4ab7b3229c084d3` | index 两条目 + 重签 + lock 追加 + 5 预设 + market/plugins.js（9 files, +24/−16） | 一次提交，`git commit -s -- <9 精确路径>`；未 push / 未 amend / 未 `git add .` |
| `kore` | 本文件所在提交（`git log -1 -- .agents/verify/p1-status-index.md`） | 两份活文档 + 本报告（精确路径一次提交） | 同上；未 push / 未 amend |

提交前核对：`kore-plugins` 该 9 文件仅本任务修改，其余 `?? .tmp-validate-out.txt` / `?? dist/` 为开工前既有未跟踪物，原样未碰；`kore` 仅 `docs/PARITY-GAP.md` / `docs/FEATURE-PARITY.md` / 本报告进入提交，其余 untracked 验据文件未纳入。

## 6. 诚实边界（本报告不覆盖什么）

- **只做静态索引与文档**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`（G-29），未重启主实例 8787，未对运行中商店做端到端拉取复测；“索引可发布”以 `validate-index` 全量验签 + 两仓门禁绿为准。
- **下载 URL 未实测 200**：本轮不联网，`download_url` 只做格式 / 版本一致性核对；release 资产是否已发布需推送侧复核。
- **未 push / 未打 tag**：按任务卡只提交；kore-plugins 本地 main ahead，由发布流程统一推送。
- **包体不再二次解包验证运行**：只验证 sha/size/包内 info 与包内 `SHA256SUMS`，未对 waf/site 二进制做装载 / 行为测试（属插件仓验收与真机 E2E 范围）。
