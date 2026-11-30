# waf 0.7.2 索引收录 + G02 回写 + waf 文档残留（task-37）

> owner：`waf-index` · 时间：2026-11-30 19:35–19:50 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`；写域：索引仓 6 文件 + kore 3 份文档 + waf 2 份文档 + 本报告。
> 依据：AGENTS.md §0/G-14/G-17/G-18/G-23、`kore-plugins/scripts/{validate-index,sign-index,build-market,validate-presets}.sh` 头部、`kore/docs/PARITY-GAP.md` G02/§2、`docs/FEATURE-PARITY.md` WAF 行、`.agents/verify/waf-l7-e2e.md`。
> 边界：不 push / 不 amend / 不 `git add .`；未改动主实例 8787 与 `.kore-local-*`（G-29）。

## 0. 结论（先给结果）

| 项 | 结果 |
| --- | --- |
| waf 0.7.2 复核 | **PASS**：sha256 / size / 包内 info.json 四项与任务卡逐字一致，包内 `SHA256SUMS` 校验 exit 0 |
| 索引收录 | **PASS**：`index/plugins.json` 仅改 waf 四字段；`versions.lock.json` 追加 0.7.2；market 重建；长期私钥重签；全量验签 exit 0 |
| 预设对齐 | **PASS**：`security.json` / `full.json` 的 waf 精确版本 0.6.0 → 0.7.2；`validate-presets.sh` 8 / 0 / 0，`presets-check` 8 pass / 0 warn / 0 fail |
| 24 仓对账 | **PASS**：索引 24 条 ↔ 24 仓 `info.json` 版本 / depth 全一致，mismatch 0 |
| 文档回写 | **PASS**：G02 改「部分闭环 + 剩余项」并重算 §2 计数；FEATURE-PARITY / PLUGIN-CATALOG 补 L7 CC 事实；waf README/CONTRIBUTING 深度等级与 tag 示例修正 |
| 提交 | kore-plugins `6430111`、kore-plugin-waf `50f1fc3`、kore 本报告所在提交（回读 `git log -1 -- .agents/verify/waf-index.md`） |

## 1. dist 独立复核（先复核再收录）

| 项 | 实测 | 期望 / 说明 |
| --- | --- | --- |
| 文件 | `kore-plugin-waf/dist/waf-0.7.2.tar.gz` | 任务卡指定产物 |
| `stat` size | **2,965,518 B** | 2,965,518 ✅ |
| 自算 sha256 | **`1a65e5801a705238e3673067a50e161c1808284599c4b510b055eb34dec82543`** | 任务卡期望值逐字一致 ✅ |
| `.sha256` sidecar | 同值 | 与自算一致 |
| tar 首条目 | `info.json` | G-17 打包约定 |
| 包内 `info.json` | `id=waf`、`version=0.7.2`、`requires_kore=">=0.1.14 <0.2.0"`、`depth_level=production`、`lifecycle=lazy` | 四项与任务卡一致 ✅ |
| 包内 `SHA256SUMS` | `sha256sum -c` → `info.json: OK` / `bin/waf: OK`，exit 0 | 包内自洽 ✅ |
| 仓库 HEAD | `70a4ef7 [agent:waf-072] chore(release): waf 0.7.2 requires_kore 上界对齐生态 <0.2.0` | 任务卡 commit 70a4ef7 ✅ |
| 工作树 | `git status --short` 空 | 打包含当前 HEAD，无在途改动 ✅ |

口径注记：包内 `info.json.size_bytes=2965519` 是自指估算值，实测包体 2,965,518 B；按 `validate-index.sh` 头部权威说明，索引 `size_bytes` 取 **release 资产实测 size**，故写 2,965,518。

## 2. entry ↔ dist 对照

| 字段 | before（0.6.0） | after（0.7.2） |
| --- | --- | --- |
| `version` | 0.6.0 | **0.7.2** |
| `sha256` | `5728a3d8…087e81` | **`1a65e580…dec82543`**（= dist 实测） |
| `size_bytes` | 2,947,692 | **2,965,518**（= `stat` 实测） |
| `download_url` | `.../download/v0.6.0/waf-0.6.0.tar.gz` | **`.../download/v0.7.2/waf-0.7.2.tar.gz`** |

- `depth_level=production` / `lifecycle=lazy` / `scenario_tags` / `depends_on` / `conflicts` 未动，索引仍 24 条、23 production / 1 basic（仅 integrity）。
- `versions.lock.json`：waf 历史保留 0.1.0–0.6.0，追加 `{"version":"0.7.2","sha256":"1a65e580…"}`；无重复、无回退、无同版本换 sha。
- **残留（P2，按卡面「其余字段不动」未改）**：索引 waf 的 `requires_kore` 仍为 `>=0.1.0 <0.2.0`，而包内为 `>=0.1.14 <0.2.0`。23/24 条索引与仓库该字段一致，waf 现为唯一例外。内核安装时校验包内 `manifest.RequiresKore`（`internal/core/installer/manifest.go:30`），索引字段无生产消费者，故不阻断；建议下一张索引卡把该字段对齐到 `>=0.1.14 <0.2.0`。

## 3. presets 改动（精确版本）

| 文件 | waf 引用 before | after |
| --- | --- | --- |
| `presets/security.json` | `{"id":"waf","version":"0.6.0","desired":"enabled"}` | `0.7.2` |
| `presets/full.json` | `{"id":"waf","version":"0.6.0","desired":"disabled"}` | `0.7.2` |

其余字段（id / desired / out_of_box）未动；`grep -rn '"waf"' presets/` 仅这两处。

## 4. 门禁退出码（命令 + exit）

| # | 命令（cwd） | exit | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/build-market.sh`（kore-plugins） | **0** | 24 插件 / 3805 B / 六字段齐全、无外链 |
| 2 | `bash scripts/sign-index.sh` | **0** | 长期密钥签名成功，公钥常量不变 |
| 3 | `bash scripts/validate-index.sh` | **0** | schema 24 条 / 版本账本 24 条 / 预设 47 引用 / market 逐字节一致 / **ed25519 全量验签通过** |
| 4 | `bash scripts/build-market.sh --check` | **0** | market 与索引逐字节一致（24 插件） |
| 5 | `bash scripts/validate-presets.sh` | **0** | 8 个预设 / 24 插件 / **0 FAIL / 0 WARN** |
| 6 | `GOCACHE=/tmp/gocache-idxw bash scripts/presets-check.sh`（kore） | **0** | depth 一致性 24 条不一致 0；production 23 条判据①②全满足；判据① 23 仓真跑 PASS（46.0s）；**8 pass / 0 warn / 0 fail** |
| 7 | `bash scripts/docs-check.sh`（kore，文档改动后） | **0** | 5 pass / 1 warn / 0 fail；WARN 为既有 11 份文档行数越界，与本卡无关 |
| 8 | `bash scripts/secret-check.sh`（kore，报告落盘后） | **0** | 0 FAIL（G-30） |

24 仓对账（脚本见 PARITY-GAP §4）：`index_total=24 repos=24 mismatch=0`，索引 `waf 0.7.2 / production` ↔ 仓库 `0.7.2 / production`。

## 5. 文档 before / after

| 文件 | before | after |
| --- | --- | --- |
| `docs/PARITY-GAP.md` §1.1 WAF 行 | `waf 0.6.0`；`HTTP 层（CC / UA / URL 白名单）未做（G02）`；证据 `call.go:101` | `waf 0.7.2`；L7 CC（`l7.enable/disable/status`，真 nginx E2E）已交付；剩余 CC 前端面板 / UA / 目录扫描 / 防盗链；证据 `call.go:99` + `waf-l7-e2e.md` |
| `docs/PARITY-GAP.md` G02 行 | `WAF 无 L7 流量层规则`；`不排期` | `WAF 流量层规则不全（CC 已闭环）`；**部分闭环（2026-11-30）**，列 E2E 数据与三项剩余；`部分推进：CC 后端已闭环；CC 前端面板与 UA/目录扫描/防盗链另卡` |
| `docs/PARITY-GAP.md` §2 头部 | 部分闭环或部分取证 **2**（G06 / G10）；不排期或不做 **3**（G02 / G12 / G13） | 部分闭环或部分取证 **3**（G02 / G06 / G10）；不排期或不做 **2**（G12 / G13）；总数仍 14 |
| `docs/FEATURE-PARITY.md` WAF 行 | `waf`（规则集 + 拦截日志） | 增「+ L7 CC 限流」；备注补 E2E（`92b6db1`）、四道门、回滚、剩余缺口；**产品分级仍基础级**（升级需另卡） |
| `docs/PLUGIN-CATALOG.md` waf 行 | 对标 `WAF/拦截日志` | 对标 `WAF/拦截日志 + L7 CC 限流`；等级 `基础级` 未动 |
| `kore-plugin-waf/README.md` | 深度等级 `basic` | 深度等级 `production`（与 `info.json` 0.7.2 一致） |
| `kore-plugin-waf/CONTRIBUTING.md` | 深度等级 `basic`；tag 示例 `v0.5.1` | 深度等级 `production`；tag 示例 `v0.7.2` |

E2E 事实来源：`.agents/verify/waf-l7-e2e.md`（commit `92b6db1`）——真 nginx 限流 rate=2/burst=1 串行 2×200+8×503、并发 10×503、disable 恢复 200、两负例无残留、P0/P1=0。**E2E 快照为 waf 0.7.0**（sha `24b270f…`）；0.7.1/0.7.2 按 CHANGELOG 仅改 `requires_kore` / 版本 / 文档，L7 代码与能力面未变，本轮未重跑 E2E。

## 6. 提交

| 仓库 | commit | 内容 |
| --- | --- | --- |
| `kore-plugins` | `6430111` | index/plugins.json、versions.lock.json、plugins.json.sig、market/plugins.js、presets/{security,full}.json |
| `kore-plugin-waf` | `50f1fc3` | README.md、CONTRIBUTING.md（`-s` 签 DCO） |
| `kore` | 本报告所在提交 | docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md + 本文件 |

提交纪律：三仓各一次精确提交（`git commit -- <精确路径>`），未 push、未 amend、未 `git add .`；索引仓工作树仅余既有未跟踪 `.tmp-validate-out.txt` / `dist/`（未纳入）。

## 7. 诚实边界

1. **E2E 版本差**：真实 nginx E2E 只对 waf 0.7.0 快照负责；0.7.2 未再跑 E2E，依据是 CHANGELOG 明示「无代码 / 能力面变化」。若要求「0.7.2 包体本身 E2E」，需另卡。
2. **索引 `requires_kore` 未对齐**：见 §2 残留，按卡面「其余字段不动」保留，已在建议中标注。
3. **WAF 剩余缺口**：CC 前端面板未接（`kore/web/waf.js` 的 L7 命中数为 0）；UA / 目录扫描 / 防盗链（P1）未做；URL 路径 / UA 拦截仍依赖宿主 ModSecurity / Naxsi（`web/waf.js:1140-1143` 既有提示）。
4. **E2E 自身边界**：单容器 debian:12 + nginx 1.22.1、单客户端 IP、单一参数档（rate=2/burst=1/status=503）；多 IP、TLS/HTTP2、生产负载、systemd/cgroup 未测；P2 3 条语义/提示问题未修。
5. **未改运行态**：本轮未改主实例 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`，未触碰 8787；索引仓的 build-market / sign 只写仓库内文件。
6. **同文件外的既有漂移**：`PARITY-GAP` §1.1 ssh-guard 仍是 0.5.3（仓库 0.6.0）、`FEATURE-PARITY` §4 仍有「基础级 8」旧计数——均为本卡写域外的既有 G15 长尾，不在本轮顺手改，避免扩大写域。

---

**一句话结论**：waf 0.7.2 的 sha/size/包内清单四项全部对得上，索引四字段 + 账本 + 两个预设已对齐并全量验签通过，G02 按「CC 已闭环 + 前端/UA/目录扫描/防盗链剩余」回写且 §2 计数重算无遗漏；产品分级仍为基础级，未越权改结论。
