# 发布侧索引收录验收报告（task-66 / p1-index）

> owner：`p1-index`（发布侧执行 agent）· 时间：2026-12-01
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`；写域：`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、本文件。
> 依据：`AGENTS.md` §0（G-14 / G-17 / G-18 / G-23）、`kore-plugins/scripts/{build-market,sign-index,validate-index,validate-presets}.sh`、ADR-0062 / ADR-0068、`.agents/verify/waf-l7-e2e.md`、`.agents/verify/waf-l7-p1-e2e.md` §10。
> 执行契约：先复核 dist sha/size 再收录；重签后全量验签必须过；不 push / 不 amend / 不 `git add .`。

## 0. 结论（先给结果）

**PASS。** site 0.10.1 与 waf 0.8.1 的 dist sha256 / size 自算值与任务卡、sidecar、包内 `info.json` 四项一致；索引两条目、`versions.lock.json`、5 个预设引用同轮对齐并重签；`validate-index`（全量 ed25519 验签）与 `validate-presets` 均 exit 0；kore 侧 `presets-check` / `store-check` / `market-check` 均 exit 0；索引 24 条 ↔ 24 仓 `info.json` 版本 24/24 一致；PARITY-GAP G02 转「已闭环（2026-12-01）」并重算 §2 计数。

| 验收项 | 结果 | 证据 |
| --- | --- | --- |
| dist sha/size 自算复核 | PASS | §1（实算值 = 任务卡 = sidecar = 包内 info.json） |
| entry↔dist（索引 sha/size/url ↔ 本地 dist） | PASS | §1.2（两条目 `sha_match=True` / `size_match=True`） |
| presets 精确版本对齐 | PASS | §2（5 个文件 6 处引用；validate-presets 8/8 OK） |
| kore-plugins 门禁 | PASS | §3.1（build-market / sign-index / validate-index / --check / validate-presets 全 exit 0） |
| kore 门禁 | PASS | §3.2（presets-check / store-check / market-check 全 exit 0） |
| 索引 24 条 ↔ 24 仓 info.json | PASS | §3.3（24/24 OK、MISMATCH=0） |
| G02 文档闭环 + §2 计数 | PASS | §4（G02 已闭环、已闭环 4→5、部分闭环 3→2） |
| 提交 | PASS | §5（kore-plugins `579c35c`；kore 见本文件所在提交） |

## 1. 制品复核（收录前，独立自算）

### 1.1 sha256 / size / 包内 info.json

| 插件 | 任务卡声明 | 实算 sha256 | 实算 size | sidecar | 包内 info.json |
| --- | --- | --- | --- | --- | --- |
| site | `aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217` / 2969481 | `aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217` | 2969481 | 逐字一致 | version 0.10.1、`requires_kore` `>=0.1.15 <0.2.0`、`size_bytes` 2969481、`lifecycle` resident、`depth_level` production |
| waf | `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb` / 3001674 | `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb` | 3001674 | 逐字一致 | version 0.8.1、`requires_kore` `>=0.1.15 <0.2.0`、`size_bytes` 3001674、`lifecycle` lazy、`depth_level` production |

复跑命令（工作区根）：

```text
sha256sum kore-plugin-site/dist/site-0.10.1.tar.gz kore-plugin-waf/dist/waf-0.8.1.tar.gz
stat -c '%s' kore-plugin-site/dist/site-0.10.1.tar.gz kore-plugin-waf/dist/waf-0.8.1.tar.gz
tar xzOf kore-plugin-site/dist/site-0.10.1.tar.gz info.json   # 同法读 waf
```

### 1.2 索引条目（收录后）↔ 本地 dist

| 索引字段 | site | waf |
| --- | --- | --- |
| version | 0.10.1 | 0.8.1 |
| sha256 | `aa594e9a…`（= 本地 dist 实测） | `d7daad67…`（= 本地 dist 实测） |
| size_bytes | 2969481（= 实测） | 3001674（= 实测） |
| download_url | `.../kore-plugin-site/releases/download/v0.10.1/site-0.10.1.tar.gz` | `.../kore-plugin-waf/releases/download/v0.8.1/waf-0.8.1.tar.gz` |
| requires_kore | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.2.0` |

索引 sha / size 与 dist 实测逐值比对：`sha_match=True`、`size_match=True`（两条目）。`versions.lock.json` 同轮追加 `site@0.10.1` 与 `waf@0.8.1`，历史版本未改动——`validate-index` 的「版本单调递增 / 同 id@version 唯一 sha」校验通过。

## 2. presets 版本对齐

| 文件 | 引用 | before | after |
| --- | --- | --- | --- |
| `presets/full.json` | site / waf | 0.9.0 / 0.7.2 | 0.10.1 / 0.8.1 |
| `presets/gateway.json` | site | 0.9.0 | 0.10.1 |
| `presets/web-lite.json` | site | 0.9.0 | 0.10.1 |
| `presets/web-pro.json` | site | 0.9.0 | 0.10.1 |
| `presets/security.json` | waf | 0.7.2 | 0.8.1 |

`bash scripts/validate-presets.sh` 输出：8 个预设全 OK（`8 pass / 0 WARN / 0 FAIL`），常驻数与合计 RSS 均在红线内（最高 `security` 12.84 MiB，红线 48 / 目标 24）。`desired`、`out_of_box` 与产品分级未改。

## 3. 门禁退出码

### 3.1 kore-plugins（发布侧）

| 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 市场页重建 | `bash scripts/build-market.sh` | 0 | `[OK] 生成 .../market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| 重签 | `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名（公钥常量不变…）` |
| 全量校验 | `bash scripts/validate-index.sh` | 0 | `[INFO] 签名校验：开启（ed25519 全量验签）`；schema 24 条 OK；版本账本 OK；预设引用 47 条 OK；market 逐字节一致；**ed25519 签名验证通过**；`索引校验全部通过` |
| 市场页只读比对 | `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 预设校验 | `bash scripts/validate-presets.sh` | 0 | `[OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN` |

> 验签未使用 `KORE_INDEX_SKIP_SIG`：本次是发布侧收录，按脚本文件头的禁止场景执行**全量验签**，公钥常量 `3e461a07…`（`kore/internal/core/market/verify.go:16`）未变、无需 `make build` / 重启 kored。

### 3.2 kore（消费侧）

| 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 预设一致性（G-18） | `make presets-check` | 0 | depth 一致性 24 条 0 不一致；判据① 23 仓真跑 PASS 23 / 0；`presets-check: 8 pass, 0 warn, 0 fail` |
| 插件仓规范（G-17） | `make store-check` | 0 | 24 仓全 `[OK]`；`DIST 检查(按 dist 文件计): 236 一致 / 0 缺件跳过 / 27 索引未收录跳过`；`store-check: 24 pass, 0 fail, 0 warn` |
| 索引↔市场页（第 16 段） | `make market-check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| 文档门禁（G-06） | `make docs-check` | 0 | 见 §3.4 |

### 3.3 索引 24 条 ↔ 24 仓 info.json

复跑 PARITY-GAP §4 的对账脚本（`kore-plugins/index/plugins.json` vs `kore-plugin-*/info.json`）：**24 行全部 OK，version 与 depth_level 两侧一致，MISMATCH=0**。其中 `site repo=0.10.1/idx=0.10.1`、`waf repo=0.8.1/idx=0.8.1`；basic 仍仅 `integrity` 一仓（产品分级未动）。

### 3.4 文档门禁

`make docs-check` exit 0：`docs-check: 5 pass, 1 warn, 0 fail`（WARN 为 11 份 `docs/*.md` 行数越界存量，本轮未新增；相对链接 1623 条全部可达）。本轮文档只改事实行，未改任何文档头元信息。

## 4. PARITY-GAP G02 前后

### 4.1 G02 行

| | 内容 |
| --- | --- |
| before | **部分闭环（2026-11-30）**：CC 后端已交付；P1 仅设计裁决（ADR-0068），代码尚未实现；剩余 = CC 前端面板未接 / P1 四卡未落 / 多 IP·TLS·生产负载未测 |
| after | **已闭环（2026-12-01）**：CC（ADR-0062 + waf `l7.enable/disable/status` + E2E `92b6db1`）+ P1（ADR-0068 方案 A：`nginx.waf.v2` + `nginx.waf.server.v1` + `nginx.vhost.v2`，waf 0.8.1 + site 0.10.1 收录，E2E `85ba5a9` R2：sqlmap / Nikto / evil referer 403、`/.git/`·`/.svn/` 扫描 444、good / 无 Referer 200、四道门负例 `E_INVALID`/`E_UPSTREAM`/`E_CONFLICT`/`E_UNSUPPORTED` 真返回零残留、disable 恢复 200、幂等）；剩余非阻断 = 多 IP/TLS/生产负载未测、ModSecurity 不做；产品分级仍基础级 |

### 4.2 §2 计数重算

| 分类 | before | after |
| --- | --- | --- |
| 总数 | 14 | 14（不变） |
| 待推进 | 1（G09） | 1（G09） |
| 部分闭环或部分取证 | 3（G02 / G06 / G10） | 2（G06 / G10） |
| 已闭环 | 4（G03 / G04 / G07 / G08） | 5（**G02** / G03 / G04 / G07 / G08） |

### 4.3 同轮文档回写

- `PARITY-GAP.md` §1.1：WAF 行 → waf 0.8.1 已交付（CC 后端 + 前端面板 `58508b6` + P1 流量层规则；E2E `92b6db1` / `85ba5a9`；剩余非阻断同 G02）；site 三行版本 0.9.0 → 0.10.1，站点管理行补「每个 server 固定 WAF include（`nginx.vhost.v2`）」。
- `FEATURE-PARITY.md` WAF 行：能力列补 `+ UA / 目录扫描 / 防盗链`；P1 由「设计已裁决 / 代码未实现」改为「已交付（waf 0.8.1 + site 0.10.1，E2E `85ba5a9`）」；剩余非阻断改写。
- `PLUGIN-CATALOG.md` waf 行：能力描述补 `+ UA/目录扫描/防盗链`；产品分级（基础级）与其它列未改。

## 5. 提交

| 仓库 | commit | 内容 | 方式 |
| --- | --- | --- | --- |
| `kore-plugins` | `579c35c92382a94234f19854d95d5f357e2fc45a` | 索引两条目 + 重签 + lock 追加 + 5 预设 + market/plugins.js（9 files, +27/−18） | 一次提交，`git commit -- <9 精确路径>`；未 push / 未 amend / 未 `git add .` |
| `kore` | 本文件所在提交（`git log -1 -- .agents/verify/p1-index.md`） | 三份文档 + 本报告（精确路径一次提交） | 同上 |

提交前对写域做过 `git status --short <path>` 核对：`kore-plugins` 该 9 文件仅本任务修改；`kore` 三份文档仅本任务修改，其它 untracked 验据文件未纳入（不夹带他人未完成改动）。

## 6. 诚实边界（本报告不覆盖什么）

- **只做静态索引与文档**：未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`（G-29），未重启主实例 8787，未对运行中商店做端到端拉取复测；「索引可发布」以 `validate-index` 全量验签 + 三仓门禁绿为准。
- **下载 URL 未实测 200**：本轮不联网，`download_url` 只做格式与版本一致性校验；release 资产是否存在需发布推送后复核（历史 `delivery-final-r80.md` 快照早于本轮收录）。
- **未 push / 未打 tag**：按任务卡只提交，本地 ahead 由发布流程统一推送。
- **P2 观察项不代偿**：WAF E2E §10 明确 P2-1 / P2-3 / P2-4 未逐条独立复跑，属不阻断观察项，本章不将其转写为已修复。
