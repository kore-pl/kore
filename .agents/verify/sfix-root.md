# sfix-root 验收报告（site 默认根回归 /var/www；ADR-0069）

> owner：`sfix-root`（task-64）· 时间：2026-12-01 00:00–00:25 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（本报告写域）+ 被测插件仓 `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site`。
> 依据：WAF P1 E2E `.agents/verify/waf-l7-p1-e2e.md` §8 P1-1、`kore-plugin-site/roots.go`、`kore/pkg/pluginapi/nginxconf.go` 的 `SiteRootPrefixes`、ADR-0023 §2/§3.4、ADR-0068 §3.2、任务卡 task-64。
> 边界：只改任务卡写域；不改内核策略、不改其它插件仓、不碰运行实例；不 push、不 amend、不 `git add .`。

## 0. 结论

**PASS（候选完成）**：未显式 `root` 的默认站点根已回归 `/var/www/<domain>`，与 `nginx.vhost.v2` 的 `SiteRootPrefixes = ["/var/www/"]` 一致；显式 `root` 仍优先；`KORE_PLUGIN_DATA` 检测保留为一次性提示、不再作默认根；既有站点不迁移。插件全量测试 exit 0，dist 连打两次 sha 一致，`docs-check` exit 0。残余风险见 §6（含一处本卡写域之外的文档漂移）。

## 1. 默认根改动（`kore-plugin-site/roots.go`）

| 项 | 改前（0.10.0） | 改后（0.10.1） |
| --- | --- | --- |
| `defaultSiteRoot`（未显式 root） | 注入 `KORE_PLUGIN_DATA` → `<data>/sites/<domain>`；未注入才 `/var/www/<domain>` | **恒为 `/var/www/<domain>`**，与 v2 策略同源 |
| 显式 `root` | 优先 | 优先（未改动，`vhost.go:330-336` / `apply.go:95-98` 逻辑不变） |
| `KORE_PLUGIN_DATA` | 决定默认根 | 只触发一次 WARN（`pluginDataNotice`），注明零侵入默认根待单独策略评审（ADR-0069），不改变落点、不迁移既有站点 |
| `defaultSiteRootBase` | 注入时 `<data>/sites`，否则 `/var/www` | **恒为 `/var/www`**（从 `defaultRoot` 模板推导，不写第二份字面量） |
| `outsideInstallHint` | 提示可用 `site.move` 迁入安装目录 | 说明 v2 策略只允许 `/var/www/`、零侵入默认根待 ADR-0069 复审、不自动搬迁（`site.move` 并未实现，且迁入安装目录会被 v2 拒绝） |
| 既有站点 | 不迁移 | 不迁移（保持） |

契约出处：ADR-0069 §2（本条为 accepted 裁决）；零侵入目标仍以 [ADR-0023](../../docs/DECISIONS/0023-zero-intrusion.md) §3.4 为准，本卡只裁决「默认值」，不放宽内核安全策略。

## 2. 测试

新增/更新用例（`kore-plugin-site/roots_test.go`、`clean_p1_test.go`）：

| 用例 | 断言 |
| --- | --- |
| `TestDefaultSiteRootIgnoresPluginData` | 注入 `KORE_PLUGIN_DATA` 时默认根仍是 `/var/www/<domain>`，`inData=false` |
| `TestDefaultSiteRootWithoutEnv` | 未注入时同样 `/var/www/<domain>` |
| `TestDefaultSiteRootBaseIsVarWww` | `default_root_base == /var/www`（注入 env 时也是） |
| `TestPluginDataNoticeMentionsPolicyReview` | 提示含 env、零侵入默认根完整形态、实际默认根、`策略评审`、`ADR-0069` |
| `TestCreateUsesDefaultRoot` | 未指定 root 的 vhost 渲染 `root /var/www/<domain>;` |
| `TestExplicitRootWins` | 显式 root 原样保留（注入 env 也不覆盖） |
| `TestDefaultRootPassesV2Policy` | 默认根落在 `DefaultNginxPolicy().SiteRootPrefixes` 内；反例（插件数据根形态）被同一判据拒掉；渲染内容每个 `server` 恰好一条固定 include，剥掉后通过 v1 校验（v2 = v1 + 固定 include，等价覆盖两半） |
| `TestExistingSiteRootNotMigrated` | 默认值变化后既有站点 root 不被搬走 |
| `TestOutsideInstallMarked` | `outside_install` 标记保留；hint 含 ADR-0069/不自动搬迁，且不再出现未实现的 `site.move` |
| `TestCreateOffModeReportsSavedNotApplied` / `TestListReturnsDefaultRootBase` | `default_root` / `default_root_base` 同步 `/var/www` |

> 说明：本仓钉住的 `pluginapi v0.3.0` 尚未导出 `ValidateNginxVHostV2Fragment`（P1-K2 提交未发 SDK tag），`TestDefaultRootPassesV2Policy` 因此用内核同源的 `SiteRootPrefixes` 判根 + 剥 include 后走 v1；SDK 发版后应改为直接调用 v2 校验器（与 `render.go:9-16` 的既有说明一致）。这不是降低判据——旧默认根会在前缀判据处立即失败。

## 3. 执行证据

### 3.1 插件仓（`kore-plugin-site`）

```text
$ gofmt -l .
（无输出）

$ GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go vet ./...
（无输出，exit 0）

$ GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go test ./...
ok      github.com/pengtang1024/kore-plugin-site            1.015s
ok      github.com/pengtang1024/kore-plugin-site/tests/boundary  18.137s
?       github.com/pengtang1024/kore-plugin-site/tests/e2e  [no test files]
ok      github.com/pengtang1024/kore-plugin-site/tests/fault 2.715s
# exit 0

$ make dist   # 第 1 次
打包完成: dist/site-0.10.1.tar.gz sha256=aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217 size_bytes=2969481 实际=2969481
$ make dist   # 第 2 次（复现性）
打包完成: dist/site-0.10.1.tar.gz sha256=aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217 size_bytes=2969481 实际=2969481
```

### 3.2 内核仓（`kore`）

```text
$ bash scripts/docs-check.sh
...
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
# exit 0
```

WARN 为既有 11 份 docs 行数越界（CORE/DATA-MODEL/SECURITY 等），非本次引入。

### 3.3 v2 策略复跑（改前/改后判据，内核 HEAD）

```text
root=/tmp/plugin-data/site/sites/x.test -> REJECT: nginx 片段第 6 行：root 站点根 不在允许前缀内：
  "/tmp/plugin-data/site/sites/x.test"（允许：/var/www/）
root=/var/www/x.test -> PASS
```

方法：在 `kore` 仓内用一次性 `go run` 调用 `pluginapi.ValidateNginxVHostV2Fragment`（`DefaultNginxPolicy()`），片段与 site 0.10.x 渲染同构；脚本运行后即删除，未落库。

## 4. 退出码汇总

| 命令 | 退出码 |
| --- | --- |
| `gofmt -l .` | 0（无输出） |
| `GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go vet ./...` | 0 |
| `GOWORK=off GOCACHE=/tmp/gocache-sfix GOTMPDIR=/tmp/gotmp-sfix go test ./...` | 0 |
| `make dist`（两次） | 0 / 0，sha 一致 |
| `bash scripts/docs-check.sh`（kore） | 0 |
| v2 策略一次性复跑 | 0（输出见 §3.3） |

## 5. 提交

| 仓 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-site` | `68949ca37ab66b6b7a0a3def9060365d5149e92c` | `[agent:sfix-root] fix(site): 默认站点根回归 /var/www（0.10.1）`；8 文件 +168/−60 |
| `kore` | 随本报告同批：`[agent:sfix-root] docs(adr): ADR-0069 站点默认根回归 /var/www` | 本报告无法自引用自身 commit sha；完整 sha 见本卡最终回报 |

两仓各一次精确提交（`git commit -- <精确路径>`），未 push、未 amend、未 `git add .`。`dist/` 被仓库 `.gitignore` 忽略，`site-0.10.1.tar.gz` 为本地产物（sha/size 见 §3.1），不入库。

## 6. 残余风险

1. **`docs/DESIGN-CLEAN-SITE.md` 仍是旧口径**：其 §0 表格 / §5 第 5 条写着「默认根 `<data>/sites/<domain>`，不再强制 `/var/www`」，与本裁决相反；该文件不在 task-64 写域，未修改，需其 owner 收口（否则设计文档与实现再次漂移）。
2. **`kore/web/site-edit.js` 顶部注释**仍描述「注入 `KORE_PLUGIN_DATA` 时为 `<data>/sites`」；仅为注释，运行逻辑（未手改 root 时不提交 root、展示后端 `default_root_base`）与新默认值兼容，未在写域内修改。
3. **v2 校验为代理断言**：`TestDefaultRootPassesV2Policy` 用 `SiteRootPrefixes` + v1 覆盖 v2 两半（SDK 未导出 v2 校验器）；内核 v2 实现变更时该用例不会自动同步，需 SDK 发版后切换为直接调用。
4. **真机 E2E 未在本卡复跑**：本卡只做默认值修复与单测；WAF P1 E2E 的 P0-1/P0-2 与 P1-1 仍需后续真机卡复验。默认根修复只解除 P1-1 的「默认建站必失败」，不代表 P1 可用。
5. **`outside_install` 对默认站点恒为 true**：这是「默认根在 `/var/www`、安装在自定义目录」场景下的预期结果；前端若把该标记渲染成强告警，属展示口径问题（不在本卡写域）。
6. **显式 root 不受本卡约束**：用户显式传 `/var/www/` 之外的路径仍会被内核 v2 拒绝——这是策略的既定行为（fail-closed），不是回归。

## 7. 不做/边界

- 不放宽 `SiteRootPrefixes`、不新增 v3 策略、不改 `nginx.vhost.v1`/`v2`（ADR-0069 §3 被否方案 A/E）。
- 不迁移既有站点、不自动搬迁、不实现 `site.move`。
- 不 bump `requires_kore`（仍 `>=0.1.15 <0.2.0`），协议零变更。
- 不 push、不打 tag、不更新索引仓/预设（发版链不在本卡）。
