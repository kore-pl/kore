> 状态: 验收报告 · 卡: task-190 · 归属: agent `site-rewrite-inline` · 更新: 2026-12-01
> 写域: `kore-plugin-site/**`、`kore/internal/core/httpapi/server.go`、
> `kore/internal/core/httpapi/handlers_site_rewrite.go`（+ 同族测试文件）、
> `kore/web/site-edit.js`、`kore/web/sites.js`、`kore/docs/{CORE.md,FEATURE-PARITY.md}`、
> `kore/.agents/verify/site-rewrite-inline.md`（本文件）

# site-rewrite 内联生效 · 真验证与遗留妥协收口（task-190）

## 0. 结论

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 规则唯一落点 = vhost 内联受管块 | ✅ | §1；`render.go` `writeCustomRewriteBlock`；§2 golden |
| 删除 `.inc` + include 方案（死代码清理） | ✅ | `rewrite_custom.go` −292 行；不再创建 `rewrite.d/`、不再返回 `inc_*` |
| 校验与内核 allowlist / tokenizer 同口径 | ✅ | §3（30 条拒绝面 + 4 条新词法边界） |
| 插件渲染出的 vhost 过内核校验器 | ✅ | §2 `ValidateNginxVHostV2Fragment` 三个 fixture 全过；旧 include 方案被拒 |
| 真 nginx E2E：内联规则生效 / remove 恢复 | ✅ | §4（301 + rewrite 命中真实文件 + 404 恢复） |
| 主壳接线 `registerSiteRewrite()` | ✅ | §5（`server.go:459`；路由注册断言） |
| 文档同步（端点 73→76、对标矩阵第 28 行） | ✅ | §6 |
| 前端 + 双端截图 | ✅ | §7（1440×3360 / 390×844） |
| 插件 `go test ./...` / e2e / kore `httpapi` 测试 | ✅ exit 0 | §8 |
| 两仓各一次提交 | ✅ | 插件 `ec14e1a`；kore sha 见汇报（本文件所在提交） |

**一句话**：0.11.0 的「`.inc` + include」是**假生效面**（内核 v2 拒一切非固定 include），
本卡把旁路产物整体删除，只留 vhost 内联块；并用**内核自己的校验器 + 真 nginx** 把
「渲染出来一定能过内核」和「部署后规则真的生效」两件事都钉成回归断言。

## 1. 内联方案（对卡面前提的一处事实修正）

卡面描述「把规则写成 `.inc` + vhost `include`」——**0.11.0 实际交付的代码里，vhost
从未 include 那个 `.inc`**（`render.go` 写的是内联受管块，`.inc` 是并列的旁路产物）。
也就是说：真正导致「真部署规则不生效」的风险不在渲染主路径，而在两处：

1. `.inc` 旁路产物给了人「规则有独立文件、会被加载」的错觉，实际无人读取；
2. 插件侧没有任何**内核校验器**证据，无法证明「插件放行的文本 → 内核也放行」。

本卡据此收口：

- **唯一落点**（不变）：vhost 受管块 `# >>> kore-site:rewrite-custom >>>`，位置在
  固定 WAF include 之后、`root` 之前（早于本 server 内任何 `return`/`rewrite`）。
- **删除**：`rewrite.d/` 目录、`.inc` 写入/快照/回滚、结果字段 `inc_path`/`inc_class`/
  `included`、以及只为「两处落点一致性」存在的 `rewriteIncMu`。回滚只剩
  `applyEditWith` 的 vhost 备份一处，不会再出现半完成态。
- `site.rewrite.set` 结果新增 `vhost_path`，前端状态行改为
  「落点 `<vhost>` 的内联受管块（WAF include 之后、root 之前）」。

## 2. 内核校验证据（关键）

### 2.1 fixture 与插件渲染同源

- 插件侧 `TestRenderVHostMatchesKernelGoldens`：`renderVHost(state)` 的输出必须
  **逐字节等于** `kore/internal/core/httpapi/testdata/site-rewrite-inline-vhost*.conf`；
  状态唯一来源是 `rewrite_custom_test.go` 的 `kernelGoldenStates()`（改状态 = 改两份产物）。
- kore 侧 `TestSiteRewriteInlineVHostPassesKernelValidator`：同一批 fixture 必须过
  内核自己的 `pluginapi.ValidateNginxVHostV2Fragment`。

三个 fixture：

| 文件 | 覆盖 |
| --- | --- |
| `site-rewrite-inline-vhost.conf` | 常规迁移向：`location =` + 前缀 rewrite + 精确 redirect |
| `site-rewrite-inline-vhost-root.conf` | 自带 `location /`：`if (!-e $request_filename)` + rewrite + `try_files` |
| `site-rewrite-inline-vhost-tls.conf` | force_https：两个 server 块各一条固定 WAF include，自定义块仍在 `root` 之前 |

### 2.2 正例输出

```
$ cd kore && GOWORK=off GOCACHE=/tmp/gocache-sri GOTMPDIR=/tmp/gotmp-sri \
    go test -count=1 -v -run 'TestSiteRewriteInlineVHostPassesKernelValidator|TestSiteRewriteOldIncludeApproachRejected|TestSiteRewriteDangerousInlineRulesRejected|TestSiteRewriteRouteRegisteredByNew' ./internal/core/httpapi/
=== RUN   TestSiteRewriteInlineVHostPassesKernelValidator/site-rewrite-inline-vhost.conf
=== RUN   TestSiteRewriteInlineVHostPassesKernelValidator/site-rewrite-inline-vhost-root.conf
=== RUN   TestSiteRewriteInlineVHostPassesKernelValidator/site-rewrite-inline-vhost-tls.conf
--- PASS: TestSiteRewriteInlineVHostPassesKernelValidator (0.00s)
--- PASS: TestSiteRewriteOldIncludeApproachRejected (0.00s)
--- PASS: TestSiteRewriteDangerousInlineRulesRejected (0.00s)   # 6 子例
--- PASS: TestSiteRewriteRouteRegisteredByNew (0.00s)           # 3 条路由
ok  	github.com/pengtang1024/kore/internal/core/httpapi	0.013s
```

### 2.3 反例（旧方案与危险面被内核拒绝）

`TestSiteRewriteOldIncludeApproachRejected` 把内联块体换成
`include /etc/nginx/conf.d/kore-site-inline.example.com.rewrite.inc;` ——
`ValidateNginxVHostV2Fragment` 报错并点名 `include`。这就是 0.11.0 结构性妥协的根因证据。

`TestSiteRewriteDangerousInlineRulesRejected` 六个子例逐条被内核拒绝：
`include /etc/passwd` / `access_log /etc/cron.d/kore` / `load_module modules/x.so` /
`root /etc`（越界）/ `proxy_pass http://127.0.0.1:8787`（kore 控制面端口）/
`if ($arg_x)`（非白名单条件形态）。

## 3. 校验对齐（插件写入前 = 内核同口径）

白名单维持 5 条指令与上下文矩阵：`location`（server）/ `if`（location，仅
`(!-e` + `$request_filename)` 两 token）/ `rewrite`（location·if）/
`return`（server·location）/ `try_files`（location）。上限 32 KiB / 100 行 / 单行 512。

本卡新增 4 条**内核 tokenizer 同口径**的词法拒绝（`rewrite_custom.go`
`tokenizeCustomRewriteLine`），这四类以前会被插件放行、到内核/`nginx -t` 才报错：

| 形态 | 内核行为 | 插件现在 |
| --- | --- | --- |
| token 中间 `#`（如 `location /x/#frag`） | `#` 只能出现在 token 起点 | 写入前拒绝 |
| 未加引号 token 中出现的引号 | 内核直接报错 | 写入前拒绝 |
| `${name}` 复合变量 | 内核不支持 | 写入前拒绝 |
| token 中间 `{` / `}`（如正则量词 `{2,3}`） | 内核当块边界切碎 | 写入前拒绝 |

因此性质仍是「过插件校验 ⇒ 过内核策略」；插件只做更严格的前置校验与可读报错。

## 4. 真 nginx E2E

```
$ cd kore-plugin-site && GOWORK=off GOCACHE=/tmp/gocache-sri GOTMPDIR=/tmp/gotmp-sri \
    go test -tags e2e -run TestDockerNginxCustomRewrite -count=1 -v ./tests/e2e/
容器就绪: nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
基线: curl -H Host:rw-e2e.kore.test http://127.0.0.1:18891/ -> 200 kore-rewrite-e2e-home
set: changed=true applied=true test=true reload=true lines=6（内联进 vhost）
重写生效: curl /old-path/ -> 301 Location=http://rw-e2e.kore.test/new-path/
rewrite 生效: curl /news/x -> 200 body=kore-rewrite-e2e-article
remove: /news/x -> 404，vhost 逐字节回到建站形态，无 rewrite.d/.inc 残留
--- PASS: TestDockerNginxCustomRewrite (1.35s)
ok  	github.com/pengtang1024/kore-plugin-site/tests/e2e	1.353s
```

E2E 新增的两条断言直接对应本卡主题：

1. 容器内 `nginx -T` 里必须出现**内联 rewrite 规则原文**
   （`rewrite ^/news/(.*)$ /articles/$1.html last;`），证明加载的是 vhost 内联块，
   不是某个 include 的旁路文件；
2. `stateDir/rewrite.d` 在 set 期间与 remove 之后都**不存在**，证明 `.inc` 方案已删除。

## 5. 接线

`kore/internal/core/httpapi/server.go:459`（`New()` 内、`registerSiteImportRoutes()` 之后）：

```go
	// 站点自定义伪静态（task-190）：同策略独立注册，不写 handlers.go 的 routes()。
	server.registerSiteRewrite()
```

回归断言 `TestSiteRewriteRouteRegisteredByNew` 用 `ServeMux.Handler` 取匹配 pattern，
三条均为空则说明未接线：

- `GET /api/v1/sites/{domain}/rewrite`
- `PUT /api/v1/sites/{domain}/rewrite`
- `DELETE /api/v1/sites/{domain}/rewrite`

接线的连带修正：`handlers_site_rewrite_test.go` 原来自行 `srv.registerSiteRewrite()`，
接线后同 pattern 重复注册会让 `ServeMux` panic；改为只依赖 `New()` 内的那一次注册
（这是行为变更导致的测试适配，没有放宽任何断言）。

## 6. 文档

- `docs/CORE.md`：端点计数 **73 → 76（66 → 69 业务 + 7 store）**；独立注册端点段补
  `registerSiteRewrite` 与三条站点伪静态路由；§12.2 计数链补 `73 → 76`。
  `README.md` / 根 `AGENTS.md` 仍写 73，属本卡写域之外，见 §10 残余。
- `docs/FEATURE-PARITY.md` 第 28 行（域名与伪静态）按本卡事实更新：自定义规则已交付、
  **唯一生效面是 vhost 内联块**、`.inc`+include 方案已删除、内核校验器与 E2E 证据。

## 7. 前端与双端截图

`web/site-edit.js`：删除 `inc_path`/`inc_class` 展示与透传；状态行改为
「已启用 N 行 · 落点 `<vhost_path>` 的内联受管块（WAF include 之后、root 之前）」；
失败文案改为「vhost 已回滚到改动前」；清空文案改为「已从 vhost 受管块移除自定义规则」。

```
$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件…）
[OK] 首屏体积达标：84974 字节 ≤ 307200 字节
[OK] 首屏体积无漂移告警：84974 字节 ≤ 基线+5%（89222）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节
exit=0

$ bash scripts/ui-shot.sh --scene site-rewrite-inline --route 'sites?domain=demo.example.com' \
    --desktop --mobile --mock .tmp/site-rewrite-mock.json \
    --expect-text '内联受管块' --scroll-to '.site-rewrite-custom'
[OK] desktop 1440x3360 438504B .agents/verify/screenshots/site-rewrite-inline-desktop-01.png
[OK] mobile 390x844 68196B .agents/verify/screenshots/site-rewrite-inline-mobile-01.png
[DONE] scene=site-rewrite-inline route=sites?domain=demo.example.com
```

截图内容：移动端一屏内可见「自定义规则」文本域（6 行规则）、新状态行
「已启用 6 行 · 落点 …/kore-site-demo.example.com.conf 的内联受管块（WAF include
之后、root 之前）」与三个按钮（触摸目标 ≥44px）；桌面端为 1440 宽 full-page。
`.tmp/site-rewrite-mock.json` 为一次性桩数据，截图后已删除。

产品自评（G-28 三问）：

1. **解决什么用户问题**：迁移站点的手写伪静态不再有「文件写了但没生效」的错觉——
   面板直接告诉你规则落在 vhost 哪一段，保存失败会回滚并给行号。
2. **与宝塔 / 1Panel 差距**：能力面对齐（自定义规则可写/可清/失败可回滚）；差距仍在
   可视化模板库与语法高亮，kore 用固定模板枚举 + 保存时服务端校验覆盖。
3. **可用还是占位**：可用。判据是真 nginx 上 `curl /old-path/` 得 301、
   `curl /news/x` 命中被 rewrite 的真实文件、`remove` 后 404 且 vhost 逐字节复原。

## 8. 门禁退出码

| 命令 | 退出码 |
| --- | --- |
| `cd kore-plugin-site && GOWORK=off GOCACHE=/tmp/gocache-sri GOTMPDIR=/tmp/gotmp-sri go test -count=1 ./...` | 0（`ok` 1.255s / boundary 8.859s / fault 2.642s） |
| `cd kore-plugin-site && … go test -tags e2e -run TestDockerNginxCustomRewrite -count=1 ./tests/e2e/` | 0（1.353s，真跑不 skip） |
| `cd kore && … go test -count=1 ./internal/core/httpapi/...` | 0（19.712s） |
| `cd kore && make frontend` | 0 |
| `cd kore && make docs-check` | 0（5 pass / 1 warn（既有文档行数 WARN）/ 0 fail） |
| `bash scripts/ui-shot.sh …` | 0（双端产出并通过 `identify` 宽高校验） |
| `gofmt`（两仓改动文件） + `go vet ./...`（插件）/ `go vet ./internal/core/httpapi/` | 0 |

## 9. 提交

| 仓库 | 分支 | 提交 |
| --- | --- | --- |
| `kore-plugin-site` | develop | `ec14e1a80d139829c9b41b8e33da7eb975461745` `[agent:site-rewrite-inline] fix(site): 伪静态唯一落点改为 vhost 内联块，删除 .inc 旁路产物（0.11.1，task-190）` |
| `kore` | main | 本报告所在提交（sha 见 agent 汇报；报告自引用导致无法内嵌自身 sha） |

未 push、未 amend、未 `git add .`；两仓均按精确路径提交。插件提交带 DCO sign-off。

## 10. 残余（必须知道）

| # | 事项 | 影响 | 建议 |
| --- | --- | --- | --- |
| 1 | `README.md` / 根 `AGENTS.md` 仍写「73 个端点（66 + 7）」 | 文档双源漂移（CORE.md 已是 76） | 两文件不在本卡写域；下一张文档卡按 CORE.md §2.4/§12.2 同步 |
| 2 | 插件 `go.mod` 钉 `pluginapi v0.3.0`，该版本未导出 `ValidateNginxVHostV2Fragment` | 插件侧只能「同口径复制」规则，不能直接调内核校验器 | SDK 发 `pkg/pluginapi` 新 tag 后，把插件跨仓 golden 测试升级为直接调用内核校验器 |
| 3 | E2E 走本地落盘通道（无内核 root-action） | 未覆盖 root-action 写通道下的四道门组合 | 有 root 的真机流水线补一条；插件单测已用假 writer 覆盖通道分支 |
| 4 | 未跑 `make dist` / `make store-check` | `dist/` 未重建、`info.json.size_bytes` 仍是上一版 gzip 包体 | 本卡非发版卡；发版卡按 G-17 统一重建 dist / sha / 索引 |
| 5 | 正则量词 `{2,3}`、URI 里未加引号的 `#` 不再被接受 | 极少数迁移规则需手工加引号/改写 | 这是与内核 tokenizer 对齐的必然结果（nginx 本身也要求引号）；错误消息已直说 |
| 6 | 主实例运行态未改动 | — | 本卡只用隔离实例（ui-shot / e2e 容器），未动 `.kore-local-*` |
