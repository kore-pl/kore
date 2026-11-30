# task-112 · 首屏 gzip 91,092 → 84,974 B 验收报告

> 任务：task-112（首屏 gzip ≤89,900 B）
> 执行：`[agent:firstscreen-90k]` · 2026-12-01
> 写域：`web/**`、`scripts/frontend-check.sh`（仅快照/注释）、`docs/DESIGN-REDUCTION.md`（§9.3）、本文件
> 结论：**首屏六件套 gzip 91,092 → 84,974 B（-6,118 B / -6.7%），低于 89,900 目标线 4,926 B，
> 漂移 WARN 清零；首屏渲染与交互不变（像素差仅时钟/状态点），模块加载失败降级正常。**

## 1. 方案：删死代码，不拆模块

### 1.1 根因

P1「首页减法 / KPI 下沉」（`482b3eb`，task-114）只删掉了 `buildOverviewInto()` 里对 KPI 卡 /
服务卡 / 系统信息折叠区的**挂载代码**，没有删实现。于是 `web/app.js` 里留下一整串
「定义存在、全仓零引用」的死函数，连同 `ensureAppCss()` 里只服务于它们的死 CSS，
每次首屏都要下载 + 解析 + gzip 压缩这些字节。

判定依据（三重）：

1. 符号在 `web/app.js` 内除自身定义外零调用（含 `KoreCtx` / `KoreUI` 导出表逐个核对）；
2. 全仓 `grep -r`（`web/*.js|*.html|*.css`）零命中；
3. `paintOvAlerts()` 的宿主 `#kore-ov-alert-body` 自 P1 起已不再创建，调用是空转。

### 1.2 为什么选择「删」而不是「拆成按需模块」

- 这些逻辑**没有任何执行路径**（不是「首次进入才算」，是彻底不跑），搬进 `/assets/*.js`
  只是把死代码换个文件躺着，首屏不多下载、但也没省出空间；
- 真正会跑的候选（`sectionView` / `HUB_DEFS`）是导航注册表，首屏 `KoreShell.mount()` 就要用，
  拆出去等于把首屏必需逻辑改成异步，收益为负、还多一层降级面；
- 任务口径允许「删重复/冗余文案」这一支；删除后单 app.js 一项就覆盖目标 5 倍以上余量，
  不需要为凑指标引入新的懒加载失败面（先删后拆，Musk Algorithm 的顺序）。

### 1.3 删除清单

| # | 符号 | 原用途 | 死因 |
| --- | --- | --- | --- |
| 1 | `paintOvMetrics` | 5 张 KPI 卡（CPU/内存/磁盘/负载/网络） | KPI 卡片已下沉监控 hub |
| 2 | `ovMetricCard` / `ovBar` | KPI 卡构件 | 仅被 `paintOvMetrics` 调用 |
| 3 | `ovTrend` / `ovSeries` / `ovPushSample` | KPI 卡迷你趋势 + 会话采样 | 趋势只有 KPI 卡消费；采样无消费者 |
| 4 | `ovNetCard` | 网络指标卡 | 仅被 `paintOvMetrics` 调用 |
| 5 | `paintOvStatus` / `ovCountRow` | 服务 / 插件计数卡 | 已下沉监控 hub |
| 6 | `buildOvSysDetails` | 折叠的系统信息键值表 | 设置页已有同源数据，首页不再铺开 |
| 7 | `paintOvAlerts` | 首页告警摘要面板 | 宿主节点 `#kore-ov-alert-body` 自 P1 起不再创建 |

连带删除的死数据链：

| 项 | 说明 |
| --- | --- |
| `OV_TREND_MAX` / `OV_SEV_TEXT` | 仅被上述死函数引用 |
| `ov.sess` / `ov.alertBusy` | 仅被死函数读写 |
| `ov.svc.sites` / `ov.svc.db` | 仅被 `paintOvStatus` 读取 |
| `OV_INVOKE.sites` / `OV_INVOKE.discover` | 唯一消费者是 `paintOvStatus` 的站点/数据库计数 |
| `ovLoadServices()` 中两次 `ovFetchInvoke` | 首屏不再空拉 `site.list` / `discover.services`，只保留 `ssl.list` |

死 CSS（`ensureAppCss()` 内约 50 条规则）：`.ov-metrics`、`.ov-card*`、`.ov-value/.ov-num/.ov-unit`、
`.ov-bar*`、`.ov-tone-*`、`.ov-status`、`.ov-panel*`、`.ov-row*`、`.ov-alert*`、`.ov-trend*`、
`.ov-net*`、`.ov-card-btn`、`.ov-sysinfo*` 及媒体查询中对应片段；`.ov-caption` / `.ov-actions` /
`.ov-hero*` / `.ov-todo*` 等在用规则原样保留。

单文件规模：`web/app.js` raw 142,283 → 117,284 B（-24,999 B），`git diff` 12 insertions / 463 deletions。

## 2. 体积表（`gzip -9 -c`，脚本口径）

| 文件 | 清理前 | 清理后 | 变化 |
| --- | ---: | ---: | ---: |
| index.html | 1,006 | 1,006 | 0 |
| style.css | 23,111 | 23,111 | 0 |
| app.js | 43,766 | **37,648** | **-6,118** |
| shell.js | 20,268 | 20,268 | 0 |
| i18n.js | 1,594 | 1,594 | 0 |
| i18n-zh-CN.js | 1,347 | 1,347 | 0 |
| **合计** | **91,092** | **84,974** | **-6,118** |

- 300 KiB 预算：307,200 B（余量 222,226 B）
- 本任务目标线：89,900 B（余量 4,926 B）
- 漂移绝对线：90,000 B（余量 5,026 B）；基线+5%（89,222 B）也不再触发

## 3. 行为证据

### 3.1 静态验证

```
$ for f in web/*.js; do node --check "$f" || echo FAIL; done   # 59 个文件
NODE_CHECK_ALL_EXIT=0

$ grep -rn "paintOvMetrics|paintOvStatus|buildOvSysDetails|ovTrend|ovNetCard|ovCountRow|ovMetricCard|ovSeries|ovPushSample|paintOvAlerts" \
    --include='*.js' --include='*.html' --include='*.css' web/
0
```

### 3.2 首屏门禁

```
$ GOCACHE=/tmp/gocache-web13 GOTMPDIR=/tmp/gotmp-web13 make frontend
[INFO] app.js                   gzip -9:  37648 字节
[INFO] 首屏合计（gzip -9）: 84974 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：84974 字节 ≤ 307200 字节，余量 222226 字节
[OK] 首屏体积无漂移告警：84974 字节 ≤ 基线+5%（89222）
MAKE_EXIT=0
```

清理前同命令：`91092` + `[WARN] 首屏体积漂移`（app.js +5,763 / shell.js +1,253 / style.css +894），
exit 0（WARN 不阻断）。清理后 WARN 消失。

### 3.3 ui-shot dashboard 双端（验收项）

```
$ GOCACHE=/tmp/gocache-web13 GOTMPDIR=/tmp/gotmp-web13 \
  bash scripts/ui-shot.sh --scene firstscreen-90k-after-clean --route dashboard \
    --desktop --mobile --expect-text '7 项检查' --mock <onboarding=should_auto_open:false>
[OK] desktop 1440x900 86922B .agents/verify/screenshots/firstscreen-90k-after-clean-desktop-01.png
[OK] mobile 390x844 69997B .agents/verify/screenshots/firstscreen-90k-after-clean-mobile-01.png
[DONE] scene=firstscreen-90k-after-clean route=dashboard
UISHOT_DASH_EXIT=0
```

`--expect-text '7 项检查'` 断言的是概览焦点卡（健康分 + 七项检查）实文，防「截到空壳」；
`--mock` 只把 `/-/onboarding` 置为 `should_auto_open:false`，避免首次引导浮层遮住首屏内容
（不影响任何业务接口）。`identify` 复核尺寸：1440×900 full-page / 390×844 精确视口。

### 3.4 首屏行为不变（像素对比）

用改动前的 kored 二进制（`/tmp/kore-ui-shot-cache/kored-bc09f20a28edf490`，同一 mock、同一路由）
与改动后构建各截一次，逐像素比对：

| 端 | 差异像素 | 占比 | 差异 bbox | 差异位置 |
| --- | ---: | ---: | --- | --- |
| desktop 1440×900 | 185 | 0.0143% | (667,29)-(1364,194) | 顶栏状态点（x≈1355–1363, y 20–119）+「检查于 HH:MM:SS」（x 667–690, y 180–199） |
| mobile 390×844 | 219 | 0.0665% | (98,11)-(174,259) | 顶栏状态点 + 焦点卡「检查于」时钟行 |

全部差异落在**时钟秒数与运行时状态点**这类每次加载都会变的位置；布局、文案、控件位置零差异，
说明首屏渲染行为与改动前一致（截图见 §7）。

### 3.5 模块加载失败降级

懒加载视图失败路径未改动，但按验收要求实测一次：把 `**/assets/settings.js` 应答改为 500：

```
$ bash scripts/ui-shot.sh --scene firstscreen-90k-degrade --route settings/settings \
    --desktop --expect-text '设置不可用' --mock <settings.js=500, onboarding=off>
[OK] desktop 1440x900 54926B .agents/verify/screenshots/firstscreen-90k-degrade-desktop-01.png
[DONE] scene=firstscreen-90k-degrade route=settings/settings
UISHOT_DEGRADE_EXIT=0
```

页面实文：`设置不可用：/assets/settings.js 加载失败（HTTP 错误或网络中断）` —— 壳导航、tab
分区完整可用，只有失败模块的位置显示明确 stub，无白屏、无静默失败（与 `moduleView` 的
错误契约一致）。

## 4. 退出码汇总

| 命令 | 退出码 | 关键输出 |
| --- | :---: | --- |
| `make frontend`（清理前基线） | 0 | 91,092 B + `[WARN]` 漂移 |
| `make frontend`（清理后） | 0 | **84,974 B**，无 WARN |
| `node --check` × 59 个 `web/*.js` | 0 | 全绿 |
| `bash -n scripts/frontend-check.sh` | 0 | 语法 OK |
| `ui-shot dashboard --desktop --mobile` | 0 | 1440×900 / 390×844 |
| `ui-shot settings/settings`（settings.js 500） | 0 | 「设置不可用」降级 |

## 5. 快照与文档同步

- `scripts/frontend-check.sh`：`BASE_FILES` 六个数更新为本次实测快照
  （`1006 / 23111 / 37648 / 20268 / 1594 / 1347`，合计 84,974），基线+5% 触发线相应为 89,222；
  注释逐文件写清来源（app.js=本任务；shell.js=`dccecd7`/`482b3eb`；style.css=`ead8908`/`565cb1e`；
  其余不变），并保留原有「漂移必须签字」的语义。
- `docs/DESIGN-REDUCTION.md` §9.3：该行改为**已闭环**，记录根因、11 个死函数、前后数字与证据路径；
  §10.4 同一项补一句「已由 task-112 闭环」，避免同一文档两处数字自相矛盾（仅此一句，未改 §10 其他内容）。

## 6. 残余与风险

1. **无 web 单测**：主壳 `web/app.js` 没有单元测试，本次靠「全仓引用 grep + node --check +
   运行时截图 + 降级实测」四层证据；后续若要防再犯，可在 `scripts/frontend-check.sh` 加一条
   「首屏文件内不得出现零引用函数」的粗检（本次未加，避免超写域）。
2. **动态差异仍在**：像素差全部来自时钟/状态点，属预期；不引入新的不确定性。
3. **首屏请求数减少**：概览不再发 `site.list` / `discover.services` 两次 invoke（只保留
   `ssl.list`），渲染结果经像素对比确认无变化；若后续有视图想复用站点计数，需重新接线。
4. **截图未入库**：本任务写域只含 `.agents/verify/firstscreen-90k.md`，因此
   `.agents/verify/screenshots/firstscreen-90k-*.png` 保留在工作区、未纳入提交；
   如需随仓库留档，由 lead 决定是否追加提交（文件与 sha256 见 §7）。
5. 其他 agent 在途改动（如 `scripts/fault-synthetic-pending.txt`）未触碰、未提交。

## 7. 证据文件

| 文件 | 尺寸 | sha256（前 16 位） |
| --- | --- | --- |
| `screenshots/firstscreen-90k-before-clean-desktop-01.png` | 1440×900 · 86,891 B | `543b06dcb80bb49e` |
| `screenshots/firstscreen-90k-before-clean-mobile-01.png` | 390×844 · 70,136 B | `3876e73a644f4556` |
| `screenshots/firstscreen-90k-after-clean-desktop-01.png` | 1440×900 · 86,922 B | `ad97b154a1976acf` |
| `screenshots/firstscreen-90k-after-clean-mobile-01.png` | 390×844 · 69,997 B | `f3f4d2e7e6ff4ccd` |
| `screenshots/firstscreen-90k-degrade-desktop-01.png` | 1440×900 · 54,926 B | `79b5394473040e7a` |

## 8. 提交

| 提交 | 内容 |
| --- | --- |
| `0a13619` | `[agent:firstscreen-90k] perf(web): 首屏 gzip 91092→84974 B，删除 P1 KPI 下沉遗留死代码`（web/app.js + scripts/frontend-check.sh + docs/DESIGN-REDUCTION.md，3 files / +28 / -472） |

本报告随同 agent 的 `docs(verify)` 提交落库；未 push、未 amend、未 `git add .`。
