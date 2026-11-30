# task-65 验收报告：P1 文档口径同步（p1-doc-sync）

> owner：`p1-doc-sync` · 时间：2026-12-01 · 工作区：`/home/pt/Work/GolandProjects/kore-pl`
> 基线 HEAD：`kore` `bf881fb` · `kore-plugin-waf` `f7f84c8` · `kore-plugin-site` `68949ca`
> 执行契约：历史 ADR 正文不重写（append 注记）；只改口径不改行为；不 push / 不 amend / 不 `git add .`。
> 写域扩展依据：lead 2026-12-01 裁决（task-65），授权增加 `kore-plugin-waf/docs/DETAIL*.md`，仅同步 `root_actions` 计数。

## 0. 结论

**PASS（本卡 6 项 + 写域扩展）**：ADR-0028 §11 / ADR-0068 §3.9 以 append 注记同步；waf DESIGN 覆盖度口径改为 include 行计数；DESIGN-CLEAN-SITE 默认根改为 `/var/www/<domain>` + ADR-0069；`root_actions` 旧上限残留清零；waf 0.8.1 的 README/CONTRIBUTING 版本与 dist 示例同步（site 0.10.1 已在此前同步，本轮核验无改动）。`docs-check` / `copy-consistency-check` 均 exit 0。

## 1. 逐项 before / after

### 1.1 ADR-0028 §11 append：类目后缀 + 备份目录

文件：[`docs/DECISIONS/0028-controlled-file-write.md`](../../docs/DECISIONS/0028-controlled-file-write.md)

| 项 | before（基线 `bf881fb`） | after（追加后，L266–L275） |
| --- | --- | --- |
| 后缀 | §2「逐项实现实况」表 L140：`仅 `.conf`（拒 `.sh`）` | 追加表 L272：后缀由协议类目声明——未声明默认 `.conf`；`nginx.waf.server.d` 声明 `.inc`；其余类目仍 `.conf`；声明写入口按 `FileWritePrefixClasses[class].Suffix` 精确匹配，`.sh` 等非声明后缀仍拒；直接 `Write` / `Delete` / `ValidatePath` 仍只认 `.conf` |
| 备份目录 | §2 表 L143：`<CopyRoot>/<plugin>/<UTC 20060102T150405Z>/<basename>` | 追加表 L273：`<UTC 20060102T150405Z>-<纳秒 9 位>-<进程内序号>`（示例 `20261130T154719Z-123456789-1`）；写 / 删共用，修同秒两次写同一文件的备份目录 `O_EXCL` 碰撞 |

依据：commit `850b913`（task-62）、[`kfix-inc.md`](./kfix-inc.md) §2–§3、ADR-0068 §15.4；代码核对 `internal/core/filewrite/filewrite.go:50,145-148,190-197,456-464`、`pkg/pluginapi/filewrite.go:96-99,171-174`。历史正文未重写，仅 append。

### 1.2 ADR-0068 §3.9 同口径注：覆盖度按 include 行计数

文件：[`docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md`](../../docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md)

- **before**：§3.9 表门 3 ③（L270）为「`.inc` 的 dump 段数 == site vhost 的 `server {` 块数」。
- **after**：L273 追加 2026-12-01 口径注——`nginx -T` 对同一被 include 文件只输出 1 段（§15.1）；覆盖度改为 **site 管理的 vhost（`kore-site-*.conf`）段内 `include .../kore-waf-*.inc;` 行数 == 这些 vhost 的 `server {` 块数**；`.inc` 文件段数仅作辅助字段 `coverage.inc_sections`，不参与 `matched`；手写 vhost 的 include 不计入。上表原文保留作历史证据，§15 未改。

### 1.3 waf DESIGN-L7-P1.md：105/115 及相邻覆盖度口径

文件：[`kore-plugin-waf/docs/DESIGN-L7-P1.md`](../../../kore-plugin-waf/docs/DESIGN-L7-P1.md)

| 位置 | before | after |
| --- | --- | --- |
| L105（门 3 c） | `.inc 段数 == site vhost 的 server { 块数` | `site 段内 include 行数 == site vhost 的 server { 块数`，并注明 `.inc` 文件段数仅辅助、不参与判据 |
| L115（实现细节） | 统计 `kore-waf-p1-server.inc` 段数 | 统计 site vhost（`kore-site-*.conf`）段内 `include .../kore-waf-p1-server.inc;` 行数；`.inc` 文件段数只作辅助字段 `inc_sections` |
| L130（status 字段） | `coverage.includes` = dump 中执行面被 include 的次数 | `coverage.includes` = site vhost 段内执行面 include 行数；新增辅助字段 `coverage.inc_sections` |

### 1.4 DESIGN-CLEAN-SITE.md：默认根 → `/var/www/<domain>` + ADR-0069

文件：[`docs/DESIGN-CLEAN-SITE.md`](../../docs/DESIGN-CLEAN-SITE.md)

| 位置 | before | after |
| --- | --- | --- |
| §0 L12 | 无默认根结论（3 条） | 新增第 4 条：默认站点根按 ADR-0069 回归 `/var/www/<domain>`，与内核 `nginx.vhost.v2` 的 `SiteRootPrefixes` 同源；`KORE_PLUGIN_DATA` 仅提示；零侵入默认根待单独策略评审 |
| §1.1 表后 L27 | 表内「零侵入后端默认根」为当时现状 | 追加 2026-12-01 订正：上表是 2026-11-29 实证快照，默认根已由 ADR-0069 裁决回归 `/var/www/<domain>`（site 0.10.1） |
| §1.3 L42 | ③默认根 `/var/www` 未改 | ③默认根已由 ADR-0069 裁决回归 `/var/www/<domain>`（site 0.10.1）；干净机器建目录仍受 `/var/www` 权限约束 |
| §3.1 L84 | 前端不提交 root，让后端走 `<data>/sites/<domain>` 零侵入默认 | 前端不提交 root，让后端走 `/var/www/<domain>` 默认（ADR-0069） |
| §4 P1 判据 5 L117 | 新站点落在 `<data>/sites/<domain>`，不再强制 `/var/www` | 落在 `/var/www/<domain>`（与内核 `SiteRootPrefixes` 同源；ADR-0069） |
| §5 涟漪表 L139 | 现 `0.8.3` → 估 `0.9.0` | 0.10.0 已交付 P1；0.10.1 默认根回归 `/var/www/<domain>`（ADR-0069） |
| §8 开放项 4 L183 | 前端不提交 root 还是后端返回 `default_root`（待定） | 已裁决（ADR-0069）：默认 `/var/www/<domain>`；前端未手改不提交 root，后端 `site.list.default_root_base` 回报 `/var/www` |

说明：任务卡写「§0/§5」，实际旧口径还分布在 §1.1/§1.3/§3.1/§4/§8；为避免同一文档内自相矛盾，按同一口径一并订正，§1.1 保留为历史实证并加订正注。

### 1.5 `root_actions` 16→20 活文档残留

| 文件 | before | after |
| --- | --- | --- |
| [`docs/PLUGIN-PROTOCOL.md`](../../docs/PLUGIN-PROTOCOL.md) L72 / L162 | 已写「上限 20 条」，但解释句含「由 16 抬高 / 16 条以内的既有清单 / >16 条实际使用」 | 改为「ADR-0068 §14 抬限 / 旧上限」；20 条上限与 17–20 条旧内核拒绝语义不变，历史数值回到 ADR-0068 §14 查 |
| 同上 L248 | 覆盖度门「`.inc` dump 段数 == `server {` 块数」 | 「site vhost 段内 include 行数 == `server {` 块数」 |
| [`kore-plugin-waf/README.md`](../../../kore-plugin-waf/README.md) L15 / L128 / L192 | 16 个 `root_actions` / 协议最多 16 条 / info.json 的 12 条 `root_actions` | 20 个 / 最多 20 条（本仓已用满 20/20）/ 20 条 |
| [`kore-plugin-waf/docs/DETAIL.md`](../../../kore-plugin-waf/docs/DETAIL.md) L14 | 16 个 `root_actions`；受协议 16 条上限约束 | 20 个；受协议 20 条上限约束（lead 授权写域扩展） |
| `kore-plugin-waf/docs/DETAIL.{de,en,es,fr,pt,ru}.md` L14/15 | 12 `root_actions` | 20 `root_actions`（lead 授权，仅改计数） |

说明：`kore` 的 `docs/PLUGIN-SDK.md` / `docs/RELEASE.md` 已是 20，无需改；`CORE.md` 无 `root_actions` 条数断言。历史 ADR / CHANGELOG / `.agents/verify/` 冻结证据保留旧值，不改写。

### 1.6 waf 0.8.1 / site 0.10.1 版本与 dist 示例

| 文件 | before | after |
| --- | --- | --- |
| `kore-plugin-waf/README.md` L235 / L237 | `requires_kore: >=0.1.14 <0.2.0`；`dist/waf-0.7.2.tar.gz` | `>=0.1.15 <0.2.0`（与 `info.json` 同源）；`dist/waf-0.8.1.tar.gz` |
| `kore-plugin-waf/CONTRIBUTING.md` L3 / L29 / L46 / L47 | `>=0.1.14`；dist 0.7.2；tag `v0.7.2`；dist 0.7.2 | `>=0.1.15`；dist 0.8.1；tag `v0.8.1`；dist 0.8.1 |
| `kore-plugin-site/README.md`、`CONTRIBUTING.md` | 已是 0.10.1（README L206/L250；CONTRIBUTING L29/L46/L47） | **无改动**（本轮 grep 核验，before = after） |

版本真源：`kore-plugin-waf/{info,manifest}.json` = 0.8.1；`kore-plugin-site/{info,manifest}.json` = 0.10.1。

## 2. 旧口径 grep（活文档）

命令与结果（工作区根）：

```text
$ grep -rn --include='*.md' '\.inc 段数' kore/docs kore-plugin-waf kore-plugin-site | grep -v '/DECISIONS/' | grep -v '/verify/' | grep -v 'CHANGELOG'
（无输出，exit 1）
$ grep -rnF --include='*.md' '只允许 .conf' kore/docs kore-plugin-waf kore-plugin-site | grep -v '/DECISIONS/' | grep -v '/verify/' | grep -v 'CHANGELOG'
（无输出，exit 1）
$ grep -rn --include='*.md' 'root_actions' kore/docs kore-plugin-waf kore-plugin-site | grep -v '/DECISIONS/' | grep -v '/verify/' | grep -v 'CHANGELOG' | grep -E '16|12 `'
（无输出，exit 1）
```

补充说明：

- 历史 ADR（`docs/DECISIONS/*.md`）、`CHANGELOG.md`、`RELEASE-EVIDENCE.md`、`.agents/verify/` 按冻结证据保留旧值（ADR-0028/0068 用 append 注记更正，不改正文）。
- `kore/docs/DESIGN-TOKEN-IP-BIND.md` 的「最多 16 条」是 API token 的 CIDR 上限，与 `root_actions` 无关。
- `kore-plugin-waf/docs/DETAIL*.md` 的「16 pids」是资源预算，与 `root_actions` 无关。
- 其它语种 DETAIL 的 grep：更新前 6 个语种均为 `12 root_actions`，更新后均为 `20 root_actions`；无 `16` 计数残留。

## 3. 门禁与退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh`（`kore`） | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；WARN 为既有 11 份行数越界（非本轮引入） |
| `bash scripts/copy-consistency-check.sh`（`kore`） | **0** | `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` |
| `git diff --check`（两仓） | **0 / 0** | 无输出 |

## 4. 提交

| 仓 | 提交 sha | 内容 |
| --- | --- | --- |
| `kore` | **`c87e59f`** | `[agent:p1-doc-sync] docs: 同步类目后缀/覆盖度/默认根口径（task-65）`；4 文件 +24/−8 |
| `kore-plugin-waf` | **`5d395ec`** | `[agent:p1-doc-sync] docs: 同步 0.8.1 版本与 root_actions 20 口径（task-65）`；10 文件 +22/−20，DCO 签名 |
| `kore-plugin-site` | 无 | README/CONTRIBUTING 已是 0.10.1，无改动 |

均未 push / 未 amend / 未 `git add .`；提交使用精确路径。本报告随 `kore` 仓单独提交（`[agent:p1-doc-sync] docs(verify): task-65 验收报告`）。

## 5. 残余风险与边界

1. **ADR 原文保留旧值**：ADR-0028 §2 的「仅 `.conf`」与秒级备份落点、ADR-0068 §3.9 的 `.inc 段数` 判据仍在原文中；按 append-only 契约由注记覆盖，阅读时以注记 / §15 为准。
2. **site README 权限模型表**列 5 条 root action（`vhost-write-v1` 未列入），与 `info.json` 的 6 条存在文档漂移；不在本卡 6 项口径内，未改，建议另卡收口。
3. **waf README「版本历史」**仍只回溯到 0.4.x，未补 0.5–0.8；本卡仅同步版本号与 dist 示例，未扩写历史。
4. 未改任何代码、运行态、索引或 dist 产物；未 push。
