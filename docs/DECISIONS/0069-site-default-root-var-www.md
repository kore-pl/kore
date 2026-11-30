> 状态: accepted · 归属: sfix-root（task-64；随 site 0.10.1 修复同批落盘）· 更新: 2026-12-01 · 里程碑: M5
> ADR 状态: accepted（2026-12-01 task-64 裁决：site 默认根回归 `/var/www/<domain>`；零侵入默认根不作本卡默认值，待单独策略评审）· 关联: [ADR-0023](./0023-zero-intrusion.md) §3.4（C 优先：站点根默认 `<install>/sites/<domain>`）、[ADR-0068](./0068-nginx-waf-v2-p1-rules.md) §3.2（`nginx.vhost.v2`）、[ADR-0052](./0052-nginx-vhost-controlled-write.md) §3.3、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3.2、[WAF P1 E2E](../../.agents/verify/waf-l7-p1-e2e.md) §8 P1-1
> 纪律: 只登记问题、裁决、被否项、复审条件与可核对证据；不改内核 `SiteRootPrefixes`、不改 site 之外的插件、不碰运行态、不迁移既有站点；`file:line` 相对 `kore` 仓根。

# ADR-0069：site 默认根回归 `/var/www`，零侵入默认根待策略评审

## 0. 结论

**accepted**：`kore-plugin-site` 未显式指定 `root` 时的默认站点根回归 `/var/www/<domain>`——与内核 `nginx.vhost.v2` 策略的 `SiteRootPrefixes` 同源；`KORE_PLUGIN_DATA` 检测保留但**只打一条提示、不作默认根**；显式 `root` 永远优先；既有站点不迁移。零侵入默认根（`<plugin-data>/sites/<domain>`）不在本卡落地，待单独策略评审，触发条件见 §5。内核策略一行未改。

## 1. 问题（2026-11-30 真机证伪）

### 1.1 事实

| # | 事实 | 证据 |
| --- | --- | --- |
| F1 | 0.10.0 的 `kore-plugin-site/roots.go:24-26`：注入 `KORE_PLUGIN_DATA` 时默认根 = `<plugin-data>/sites/<domain>`；未注入才回退 `/var/www/<domain>` | `kore-plugin-site` 提交 `034ccd2` 的 `roots.go`；`roots_test.go:12-27` 当时把该行为钉成用例 |
| F2 | 0.10.0 起 vhost 写盘走 `nginx.site.v2.conf.d` / `nginx.vhost.v2`；v2 委托 v1 后只多一条固定 WAF include 契约 | `kore-plugin-site/info.json` 的 `vhost-write`；`pkg/pluginapi/nginxconf_v2.go:88` |
| F3 | v1/v2 的站点根判据是 `DefaultNginxPolicy().SiteRootPrefixes = ["/var/www/"]`，**不是**「凡不以 / 开头即可」 | `pkg/pluginapi/nginxconf.go:61-63`；`nginxconf.go:621` 的 `checkPathInPrefixes` |
| F4 | 真机 `site.create` 不传 `root` → `HTTP 400 E_INVALID`：`root 站点根 不在允许前缀内：.../plugin-data/site/sites/defaultroot.test`（允许：`/var/www/`） | [WAF P1 E2E](../../.agents/verify/waf-l7-p1-e2e.md) §8 P1-1（真 nginx + 真 kored 0.1.15） |
| F5 | 用内核 HEAD 的 `pluginapi.ValidateNginxVHostV2Fragment` 复跑同构片段：插件数据默认根 → `REJECT`（第 6 行 `root`）；`/var/www/<domain>` → `PASS` | 本卡 §6 复现命令与输出 |

### 1.2 影响

- **产品默认路径 100% 失败**：预设/新用户不填 `root` 是主路径，0.10.0 在真内核上必然被受控写拒绝；必须知道「显式传 `/var/www/...`」才能建站——这不是可用性缺陷的边角，是默认值直接撞安全门。
- **与 ADR-0023 §3.4 的 C 目标冲突**：该条要求「站点根默认 `<install>/sites/<domain>`、能用自管目录表达的一律不写宿主路径」；但 ADR-0068 的 v2 策略同时把 site 的写盘通道收紧为「只接受 `/var/www/` 站点根」。两条已 accepted 的裁决在 site 默认值上互斥，必须显式裁决一方让步，不能沉默漂移。
- **反向冲突不成立**：站点根不是 Kore 自身残留（`rm -rf <install>` 删不到 `/var/www`），而是「用户用 Kore 做过的事」——与 nginx vhost 写 `/etc/nginx/conf.d` 同属 ADR-0023 §2 的 C 圈「用户授权变更」；把它当 A 圈「核心状态必须零侵入」来要求，是把两圈混为一谈。

## 2. 裁决

1. **默认根 = `/var/www/<domain>`**（唯一默认）。`defaultSiteRoot(domain)` 不再读 `KORE_PLUGIN_DATA` 决定落点；`defaultSiteRootBase()` 同步返回 `/var/www`，前端 `site.list.default_root_base` 与后端同源。
2. **显式 `root` 永远优先**：`site.create` / `site.clone` 传入的 root 原样保留，本 ADR 只决定「未指定时的默认值」；既有站点不迁移、不重写。
3. **`KORE_PLUGIN_DATA` 检测保留、降级为提示**：检测到该变量时打一条一次性 WARN，写明「零侵入默认根 `<data>/sites/<domain>` 待单独策略评审（ADR-0069），当前 v2 策略只允许 `/var/www/`，本版本不迁移既有站点」。提示与落盘行为解耦（`pluginDataNotice` 可单测），不静默、不假装已支持。
4. **`outside_install` 语义保持、hint 更新**：默认站点根落在安装目录外是**本裁决的预期结果**（策略决定），只读标记保留；hint 不再提示未实现的 `site.move`（该迁入路径本身会被 v2 策略拒绝），改为说明当前策略与 ADR-0069 复审入口，明确「不自动搬迁」。
5. **内核策略一行不改**：不放宽 `SiteRootPrefixes`、不新增类目/策略版本、不改 `nginx.vhost.v1` / `v2` 接受面。
6. **版本与兼容**：`kore-plugin-site` 0.10.0 → 0.10.1（patch，行为修复）；`requires_kore` 保持 `>=0.1.15 <0.2.0`；协议零变更。

## 3. 被否方案

| # | 方案 | 否决理由 |
| --- | --- | --- |
| A | **放宽 `SiteRootPrefixes`**，把 `<plugin-data>/sites/`（或 `<install>`）加入 v2 允许前缀 | `root` / `alias` 是 nginx worker 实际提供的文件面，allowlist 是 ADR-0052/0068 的承重安全门，不是路径美化。放宽必须重新论证：worker 对插件数据面的读权限与属主模型、符号链接/挂载绕过、备份与配置是否会被一并暴露、`checkPathInPrefixes` 前缀匹配的边界（如 `<install>/data/plugin-data/site-evil/`）、以及「受控写策略开始接受安装目录内路径」对 ADR-0023 §3.5 清单外写入口径的影响。这需要独立 ADR + 安全评审 + 红队反例，不能借「默认根不匹配」顺手放宽（ADR-0068 §7#2 / §13.5#3 的同类驳回先例）。 |
| B | 维持现状，文档要求用户显式传 `root` | 默认路径 100% 失败；把安全策略的内部细节转嫁给用户，且预设/前端默认流程必踩。违反「默认值必须可用」，且 WAF P1 E2E 已证伪。 |
| C | 默认值改变后自动把既有站点从插件数据目录迁到 `/var/www` | 破坏性、跨盘/跨属主不可控，用户可能已在该路径放内容或被外部引用；ADR-0023 既有无迁移原则，迁移应走独立工具与显式授权。 |
| D | 插件侧绕过策略（默认仍写插件数据根，再用 alias/软链/相对路径让 v2 通过） | 等于把 allowlist 变成装饰：策略校验的是写入内容，绕过只会在运行期制造「配置合法但服务面在安装目录」的暗门，审计与回滚都失真；同时违反 ADR-0052 §3.3「`nginx -t` 不是安全门」的同一逻辑。 |
| E | 本卡立即新增 `nginx.vhost.v3` 零侵入站点根策略 | 协议变更 + 跨仓（内核 / site / SDK 发版）+ 安全评审，超出 task-64 写域与 patch 语义；列为 §5 复审条件 R1，条件满足才重开。 |

## 4. 实现与影响文件

- `kore-plugin-site/roots.go`：默认根与父目录回归 `/var/www`；`KORE_PLUGIN_DATA` 提示（`pluginDataNotice`）；`outsideInstallHint` 更新。
- `kore-plugin-site/roots_test.go`：默认根（含注入 env 与未注入）、`default_root_base`、提示文案、显式 root 优先、既有站点不迁移、**默认根通过 v2 策略判据**（站点根前缀 + 剥掉固定 include 后过 v1，等价覆盖 v2 两半）。
- `kore-plugin-site/clean_p1_test.go`：`default_root` / `default_root_base` 断言同步 `/var/www`。
- `kore-plugin-site/{info.json,manifest.json,CHANGELOG.md,README.md,CONTRIBUTING.md}`：0.10.1 版本与文档同步。
- 产物：`dist/site-0.10.1.tar.gz` + `.sha256`（sha/size 见 §6）。
- **明确不改**：`pkg/pluginapi/**`（策略）、其它插件仓、运行实例、`docs/DESIGN-CLEAN-SITE.md`（其 §0/§5 仍写旧默认根，不在本卡写域，已在 `.agents/verify/sfix-root.md` 登记为残余文档漂移）。

## 5. 复审条件（任一触发即重开，不静默改默认值）

1. **R1 策略评审通过**：内核给出受控放行的新策略/版本（例如在 `SiteRootPrefixes` 中限定加入 `<install>/data/plugin-data/site/sites/`，或新增独立 v3 策略），且完成安全评审（属主/权限/符号链接/暴露面/清单外写入口径）并新开 ADR。
2. **R2 策略变化**：`DefaultNginxPolicy().SiteRootPrefixes` 或 v2 接受面变化，使 `/var/www/` 不再是 site 的合法默认根。
3. **R3 产品口径变化**：产品明确要求「默认站点根必须零侵入」并接受策略、权限与升级改造（含既有站点迁移方案）。
4. **R4 环境证伪**：真机/发行版（只读 `/var/www`、容器化宿主、无 `/var/www` 写权限的部署形态）证明 `/var/www` 默认根不可用。

## 6. 证据

### 6.1 v2 策略复跑（内核 HEAD，2026-12-01）

```text
root=/tmp/plugin-data/site/sites/x.test -> REJECT: nginx 片段第 6 行：root 站点根 不在允许前缀内：
  "/tmp/plugin-data/site/sites/x.test"（允许：/var/www/）
root=/var/www/x.test -> PASS
```

命令：在 `kore` 仓内用一次性 `go run` 调用 `pluginapi.ValidateNginxVHostV2Fragment`（`DefaultNginxPolicy()`），片段与 site 0.10.x 渲染同构（`server { listen/server_name/include/root/index/location }`）；一次性脚本运行后删除，不落库。

### 6.2 插件仓验收（`kore-plugin-site`）

```text
gofmt -l .                                        → 无输出
GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go vet ./...   → exit 0
GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go test ./...  → exit 0
make dist（连跑两次）→ dist/site-0.10.1.tar.gz
  sha256=aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217
  size=2969481（包内 size_bytes 与实际一致）
```

### 6.3 关联证据

- [WAF P1 E2E](../../.agents/verify/waf-l7-p1-e2e.md) §8 P1-1（真机复现、错误原文）。
- 本卡验收报告：[`.agents/verify/sfix-root.md`](../../.agents/verify/sfix-root.md)（命令、退出码、commit sha、残余风险）。
