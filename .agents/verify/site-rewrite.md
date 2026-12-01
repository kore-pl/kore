> 状态: 验收报告 · 卡: task-189 · 归属: agent `site-rewrite` · 更新: 2026-12-01
> 写域: `kore-plugin-site/**`、`kore/internal/core/httpapi/handlers_site_rewrite.go`（新）、
> `kore/web/site-edit.js` + `kore/web/sites.js`（见 §7「前端写域偏差」，`web/site.js` 不存在）、
> `kore/.agents/verify/site-rewrite.md`（本文件）

# site 插件 · 自定义伪静态（rewrite）管理面 — 验收报告

## 0. 结论（先说结果，再说保留）

| 项 | 结果 | 证据 |
| --- | --- | --- |
| 插件方法 `site.rewrite.get/set/remove` | ✅ 交付 | §2 契约 + §5 单测 |
| 受控 `.inc`（类目 `nginx.site.rewrite.d`） | ✅ 交付（落 plugin-data） | §3 落点 |
| vhost 渲染接入 + 位置契约 | ✅ 交付（受管块内联，**不是 include**，原因见 §3.2） | `render.go` / `parse.go` / §5 |
| 白名单（location/if/rewrite/return/try_files；拒 include/绝对路径/危险指令） | ✅ 交付 | §2.2 + 26 条拒绝面单测 |
| 四道门（写 → `nginx -t` → `nginx -T` marker → reload）+ 失败回滚 | ✅ 交付 | `edit.go` `applyEditWith` 的 `applyVerifier` + §5 两例回滚 |
| 隔离真 nginx E2E（set→curl→remove） | ✅ 真跑通过 | §5.2 |
| 主壳 handler（新文件）+ 测试 | ✅ 交付（**未接线**，需 1 行） | §6 |
| 站点详情「伪静态」面板（文本域 + 校验错误 + 保存/回滚） | ✅ 交付 | §7 + 双端截图 |
| `make frontend` | ✅ exit 0，首屏 84974 B ≤ 300 KiB 且无漂移告警 | §8 |
| ui-shot 双端 | ✅ 1440×3342 / 390×844 | §7.2 |
| **残余（必须知道）** | ⚠️ 生效面因内核策略限制只能内联；改用 `include` 需内核改策略（跨写域，本卡未做） | §9 |

**一句话**：能力可用、可迁移、可回滚、在真 nginx 上验过；唯一结构性妥协是「自定义规则内联进 vhost」而不是「vhost include 一个 `.inc`」——后者被内核内容策略无条件拒绝，需另开内核 ADR。

## 1. 变更清单

### 1.1 `kore-plugin-site`（一次提交）

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `rewrite_custom.go` | 新增 | 类目定义 / 白名单校验 / 原子写 / 三方法实现 |
| `rewrite_custom_test.go` | 新增 | 26 条拒绝面 + 迁移正例 + 幂等 + 两处回滚 + 槽位 + 上限 |
| `tests/e2e/site_rewrite_e2e_test.go` | 新增 | 隔离 `nginx:alpine` 端到端（`-tags e2e`） |
| `render.go` | 改 | `writeCustomRewriteBlock` + `writeContentBlock` 让位分支 |
| `parse.go` | 改 | `parseCustomRewriteBlock`（vhost 仍是唯一事实来源） |
| `state.go` | 改 | `blockKeyRewriteCustom` + `siteState.RewriteCustom` |
| `edit.go` | 改 | `applyEditWith(...)` + `applyVerifier`（可选第四道门；`applyEdit` 行为零变化） |
| `siteverbs.go` | 改 | 注册表加 3 行（点分方法名） |
| `info.json` / `manifest.json` | 改 | 版本 0.10.2 → **0.11.0**；`method_capabilities` 加 3 条（get=read、set/remove=admin） |
| `methodcaps_test.go` | 改 | 期望方法数 23 → 26，只读清单加 `rewrite.get`（**未放宽任何既有断言**） |
| `CHANGELOG.md` | 改 | 0.11.0 条目 |

### 1.2 `kore`（一次提交）

| 文件 | 性质 | 说明 |
| --- | --- | --- |
| `internal/core/httpapi/handlers_site_rewrite.go` | 新增 | `registerSiteRewrite()` + GET/PUT/DELETE（**不改既有 `handlers_site*.go`、不改 `handlers.go` 路由段**） |
| `internal/core/httpapi/handlers_site_rewrite_test.go` | 新增 | 转发/边界/鉴权/CSRF/错误透传 |
| `web/site-edit.js` | 改 | 站点详情「自定义规则」子面板 |
| `web/sites.js` | 改 | 深链 `#/sites?domain=<域名>`（供文档直达与 ui-shot 定点截图） |
| `.agents/verify/site-rewrite.md` | 新增 | 本文件 |

## 2. 方法契约

### 2.1 三个方法

| 方法 | 能力 | 入参 | 结果关键字段 |
| --- | --- | --- | --- |
| `site.rewrite.get` | `system:read` | `{domain}` | `text` `lines` `bytes` `present` `enabled` `root_location` `inc_path` `inc_class` `included` |
| `site.rewrite.set` | `system:admin` | `{domain, text}` | `applyResult`（`changed`/`applied`/`test_passed`/`reloaded`/`test_skipped`/`reload_skipped`/`backup_path`）+ `lines` `bytes` `root_location` `proxy_cleared` `inc_path` `inc_class` |
| `site.rewrite.remove` | `system:admin` | `{domain}` | `applyResult` + `removed` `inc_path` `inc_class` |

- 方法名走内核 `methodPattern` 的多段口径（`internal/core/httpapi/handlers_invoke.go:32`）：`site.rewrite.set` 的域段 `site` 必须等于插件 id。
- 与固定模板方法并存：`site.getRewrite`/`site.setRewrite` 管模板枚举，本组管手写规则。**互不替代**。
- 空文本：`set` 明确拒绝并提示走 `remove`（避免「悄悄删规则」与「静默无操作」两种歧义）；`remove` 幂等（重复调用不报错、不改 vhost）。
- 上限：正文 ≤ 32 KiB、≤ 100 行、单行 ≤ 512 字符（类目上限 + 解析成本双口径）。

### 2.2 白名单（唯一放行面）

| 指令 | 允许上下文 | 参数形状 |
| --- | --- | --- |
| `location` | server | `[= \| ^~ \| ~ \| ~*] <path\|regex>`（前缀必须 `/` 开头且过 URI 字符集） |
| `if` | location | 只允许两个 token：`(!-e` + `$request_filename)` |
| `rewrite` | location、if | `<regex> <replacement> [last\|break\|redirect\|permanent]` |
| `return` | server、location | `<code> [target]`；单参数只 4xx/5xx，带目标只 301/302/303/307/308 |
| `try_files` | location | 1–16 个候选：`$uri` 形态 / `/URI` / `=4xx\|5xx` |

逐条**无条件拒绝**（措辞与内核 `DeniedNginxDirectives` 同源）：
`include` `js_include` `load_module` `root` `alias` `proxy_pass` `fastcgi_pass` `fastcgi_param`
`auth_basic` `auth_basic_user_file` `ssl_certificate(_key)` `access_log` `error_log`
`server` `listen` `server_name` `index` `user` `worker_processes` `env` `http` `stream`
`upstream` `map` `types` `resolver` `mirror` `dav_methods` `perl` + 前缀族 `lua_` `perl_` `js_` `njs_`。
另有两条**结构级**红线：参数含 `..` → 拒；参数命中文件系统根字典
（`/etc` `/var` `/proc` `/root` `/home` `/usr` `/tmp` `/run` …）→ 拒（`/index.php` 这类 URI 不受影响）。

上下文与参数形状与内核 `nginx.vhost.v1` **逐条对齐**（`pkg/pluginapi/nginxconf.go:515-537/701-787/940-1000`），
因此维持「过插件校验 ⇒ 过内核策略」；插件侧只给更可读的错误，内核仍是最终闸门，`nginx -t` 是第四道门。

## 3. 落点与位置契约

### 3.1 两处落点

```
<plugin-data>/rewrite.d/kore-site-<domain>.rewrite.inc   ← 类目 nginx.site.rewrite.d（0640，32 KiB）
/etc/nginx/conf.d/kore-site-<domain>.conf                ← vhost 内联受管块
```

vhost 里的顺序（逐字）：

```
    listen 80;
    server_name <domain>;
    include /etc/nginx/conf.d/kore-waf-*.inc;      ← 固定 WAF include
    # >>> kore-site:rewrite-custom >>>             ← 自定义伪静态（本卡新增）
    <用户规则>
    # <<< kore-site:rewrite-custom <<<
    root <root>;
    index ...;
    location / { try_files $uri $uri/ =404; }      ← 规则自带 location / 时这一块让位
```

- 「早于任何 `return`/`rewrite`」成立：块位置在 `root` 与所有 location/redirect 之前（nginx 的 rewrite 模块按配置顺序执行）。
- 「不与 WAF include 冲突」成立：块在固定 include **之后**，因此 WAF 不会被子句跳转短路（ADR-0068 §3.2 第 2 条同向）。
- 幂等：同文本重设 `changed=false` 且不跑 nginx；`remove` 后 vhost 逐字节回到建站形态（单测 + E2E 各验一次）。

### 3.2 为什么生效面不是 `include`（结构性妥协，必须记录）

| 事实 | 证据 |
| --- | --- |
| 内核内容策略**无条件拒绝** `include` | `kore/pkg/pluginapi/nginxconf.go:96` `{"include", "可读取任意 root 可读文件…"}` |
| `nginx.vhost.v2` 只剥离**唯一固定**的 WAF include，其余 include 一律交 v1 拒掉 | `kore/pkg/pluginapi/nginxconf.go:112-...` `nginxconf_v2.go` `isNginxWAFP1FixedInclude` 分支 |
| 新增受控写类目 = 扩内核写面，必须先改 ADR-0028 §8 并新增 ADR | `kore/pkg/pluginapi/filedelete.go:20` / `filewrite.go:96` 类目定义处注释 |

本卡写域只到 `kore/internal/core/httpapi/handlers_site_rewrite.go`，**不含 `pkg/pluginapi`**，
所以「新 filewrite 类目 `nginx.site.rewrite.d` + vhost include」这一层只能留在残余（§9.1 给了补丁文本）。

### 3.3 四道门与回滚

| 门 | 实现 | 失败表现 |
| --- | --- | --- |
| 1 写 | 受控 `.inc` 原子写（先快照）→ vhost 重渲染（`applyEditWith` 内 backup + 原子写/受控写通道） | `.inc` 写失败直接 `E_INTERNAL`，vhost 一个字节不动 |
| 2 `nginx -t` | `runner.runTest()` | 回滚 vhost（`snap.restore()`）+ 回滚 `.inc` → `E_INVALID`，带 `nginx -t` 原文 |
| 3 `nginx -T` marker | `applyVerifier` → `verifyCustomRewriteLoaded`：dump 里必须同时有 `# >>> kore-site:rewrite-custom >>>` 与 `server_name <domain>;` | 回滚 vhost + `.inc` → `E_CONFLICT`（文案点明「配置已写入但未被加载」）。dump 不可用/空输出按**不可判定**处理（不据此回滚，也不当通过） |
| 4 reload | `runner.runReload()` | 回滚 vhost + `.inc` → `E_UPSTREAM` |

`applyEdit` 的既有三段式（create/bindSSL/setProxy/… 全体 L2 方法）**行为零变化**：第四道门是新增的
可选参数（`applyVerifier`），只有本卡的 `set` 传入。

## 4. 插件侧实现要点（给下一位维护者）

- `validateCustomRewrite` 是行级结构解析：块栈只允许 `server → location → if` 三层，`}` 必须独占一行，
  `{`/`}` 只在 token 起始处算块符号（正则量词 `{2}` 因此不会被误判）。
- 落盘正文保留用户缩进（只去行尾空白），渲染统一加 4 空格；`parseCustomRewriteBlock` 反向剥 4 空格 →
  `get` 回读与用户输入逐字一致，重渲染逐字节稳定。
- `rewriteIncMu`（.inc 事务）→ `editMu`（vhost 事务）是**唯一加锁顺序**；`applyEdit` 内不碰 `.inc`，不会死锁。
- 类目目录跟 `store.stateDir()`：生产 = `KORE_STATE_DIR`（`data/plugin-data/site`），单测/本地回落 conf.d。

## 5. 测试与证据

### 5.1 插件单测

```
$ cd kore-plugin-site && GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw go test -count=1 ./...
ok  github.com/pengtang1024/kore-plugin-site            1.174s
ok  github.com/pengtang1024/kore-plugin-site/tests/boundary  7.983s
ok  github.com/pengtang1024/kore-plugin-site/tests/fault     2.700s
exit=0
```

新增用例（`rewrite_custom_test.go`，全绿）：

| 用例 | 断言的可观察行为 |
| --- | --- |
| `TestValidateCustomRewriteRejectsDangerous` | 26 个子例：include / js_include / load_module / root / alias / proxy_pass / fastcgi_pass / server / listen / lua 族 / map / access_log / 绝对文件系统路径 / 路径穿越 / `rewrite` 在 server / `if` 在 server / `return` 在 if / `try_files` 在 server / 白名单外 / 未闭合 / 多余 `}` / 缺分号 / if 条件形态 / rewrite flag / return 码 / location 路径 |
| `TestValidateCustomRewriteAcceptsMigrationShapes` | 迁移正例 4 组（含捕获组 `$1`、注释、`if (!-e …)` 形态），且归一化后文本与输入逐字相等 |
| `TestCustomRewriteSetRendersManagedBlock` | vhost 块存在 + **位置**（WAF include < 块 < root）+ `.inc` 类目头 + **0640** + `get` 逐字回读 |
| `TestCustomRewriteSetIsIdempotent` | 同文本重设 `changed=false`/`test_skipped`/`reload_skipped`，vhost 逐字节相同，块只出现 1 次 |
| `TestCustomRewriteRollbackOnTestFailure` | `nginx -t` 失败 → vhost **逐字节**回到改动前 + `.inc` 回到上一版 |
| `TestCustomRewriteFourthGateRollsBack` | dump 非空但缺 marker → `E_CONFLICT`（消息含「未被加载」）+ vhost 回滚 + `.inc` 撤销 |
| `TestCustomRewriteRemoveRestoresDefault` | `remove` 后 vhost 与建站时逐字节一致、`.inc` 删除、`get` 为空；重复 `remove` 幂等 |
| `TestCustomRewriteRootLocationOwnsContentSlot` | 自带 `location /` 时默认块让位（`location /` 只出现 1 次，`=404` 不再生成） |
| `TestCustomRewriteClearsProxyAndRejectsTemplateConflict` | 自带 `location /` 自动清反代（`proxy_cleared`）；与模板同占槽位时 `E_INVALID` 含「冲突」 |
| `TestCustomRewriteLimits` | 超行数 / 超单行字符 / 空文本（提示改走 remove）各回 `E_INVALID` |

### 5.2 隔离真 nginx E2E（真跑，不是 skip）

```
$ cd kore-plugin-site && GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw \
    go test -tags e2e -run TestDockerNginxCustomRewrite -count=1 ./tests/e2e/
ok  github.com/pengtang1024/kore-plugin-site/tests/e2e  1.979s
exit=0
```

关键日志（`-v` 原文摘录）：

```
容器就绪: nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
基线: curl -H Host:rw-e2e.kore.test http://127.0.0.1:18891/ -> 200 kore-rewrite-e2e-home
set: changed=true applied=true test=true reload=true class=nginx.site.rewrite.d lines=6
     inc=…/state/rewrite.d/kore-site-rw-e2e.kore.test.inc
重写生效: curl /old-path/ -> 301 Location=http://rw-e2e.kore.test/new-path/
rewrite 生效: curl /news/x -> 200 body=kore-rewrite-e2e-article
remove: /news/x -> 404，vhost 逐字节回到建站形态，.inc 已删除
```

E2E 覆盖的四件事：① 重写**真的生效**（301 + 前缀 rewrite 命中真实文件，不是 404 兜底）；
② 危险文本（`include /etc/passwd`）被拒且 vhost/`.inc` 零残留；③ 四道门第三道在容器里真跑
（`docker exec … nginx -T` 里能看到受管块标记）；④ remove 后站点主体仍 200。
docker 不可用 / 无 nginx 的场景整体 `t.Skip`（`requireDocker`），不伪造通过。

### 5.3 主壳 handler 测试

```
$ cd kore && GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw \
    go test -count=1 ./internal/core/httpapi/...
ok  github.com/pengtang1024/kore/internal/core/httpapi  9.558s
exit=0
```

新增用例：`TestSiteRewriteRoutesProxyToPlugin`（三个方法名/参数逐字断言、`rewrite` 别名等价）、
`TestSiteRewriteRejectsBadShapeBeforePlugin`（域名穿越/大写/空正文/裸文本/非法 JSON/空体/超 64 KiB，
**插件调用 0 次**）、`TestSiteRewritePassesPluginErrorThrough`（`E_INVALID` → 400 且消息原样）、
`TestSiteRewriteRequiresSessionAndAdmin`（未登录 401；缺 CSRF 被拦；会话+CSRF 放行；
只读令牌走写路径 401 且点名 `system:admin`，插件调用 0 次）、`TestSiteRewriteBackendMissing`（500）。

## 6. 接线行（需要写域外的人加）

**调用点在 `kore/internal/core/httpapi/server.go`（不是 `handlers.go`）**：

```go
// server.go  New() 内，registerSiteImportRoutes() 之后
server.registerSiteRewrite()
```

理由与既有同族一致（`server.go:452-460` 注释：`registerRestartRoutes` / `registerLogAlertRoutes` /
`registerSiteImportRoutes` / `registerSecurityCenterRoutes` 都是「不写 handlers.go 的 routes()（并行写域）」）。

未接线时的影响：**前端与外部消费者仍可用**（面板走 `POST /api/v1/invoke/site/site.rewrite.set`，
与其它站点方法同一条通道），只有 REST 形状（`PUT/DELETE /api/v1/sites/{domain}/rewrite`）暂不可达；
handler 单测已直接调用 `registerSiteRewrite()` 覆盖这三条路由。

接线那行落地时**同轮必须**做的文档同步（G-06）：

- `docs/CORE.md` §2.4 端点计数 **73 → 76**（三条：`GET/PUT/DELETE /api/v1/sites/{domain}/rewrite`）；
- `docs/FEATURE-PARITY.md` 第 28 行「域名与伪静态」的「差异说明」按 §6.2 文本替换。

### 6.1 建议文本 — `docs/FEATURE-PARITY.md` 第 28 行（本卡**未改**该文件）

```markdown
| 域名与伪静态 | 有（模板库 + 自定义规则） | 有（自定义规则） | `site`（域名绑定 + 伪静态模板 + 自定义规则） | 生产级 | M2 | 8 个内置模板（WP/Laravel/ThinkPHP 等）+ **自定义规则已交付（2026-12-01，site 0.11.0）**：`site.rewrite.get/set/remove` 维护手写 `location/if/rewrite/return/try_files`，白名单由内核策略同口径校验（`include`/绝对路径/危险指令一律拒），落 `<plugin-data>/rewrite.d/kore-site-<domain>.rewrite.inc`（类目 `nginx.site.rewrite.d`）并在 vhost 内联受管块（WAF include 之后、`root` 之前），四道门（写 → `nginx -t` → `nginx -T` marker → reload）+ 失败整体回滚；真 nginx E2E 断言 301 / rewrite 命中 / remove 恢复。剩余：vhost 侧未改用 `include`（内核 v2 策略只允许唯一固定 WAF include，见 §9） |
```

### 6.2 建议文本 — `docs/PLUGIN-CATALOG.md` 的 site 方法清单（如该文件列了方法表）

追加三行：`site.rewrite.get`（read）/ `site.rewrite.set`（admin）/ `site.rewrite.remove`（admin）。

## 7. 前端

### 7.1 面板与交互（`web/site-edit.js`，站点详情「伪静态」面板内新增子块）

- 文本域（10 行、`data-field="rewrite-custom"`）+ 占位示例（301 与 rewrite 各一条）。
- 状态行：`已启用 N 行 · 规则文件 <inc_path>（class nginx.site.rewrite.d）`；自带 `location /` 时额外提示「默认静态处理已让位」；站点停用时提示「规则仍可编辑」。
- 三个动作：**保存规则**（`site.rewrite.set`）、**撤销未保存修改**（回到上次 `get` 的值）、**清空规则**（`site.rewrite.remove`）。
- 校验错误：插件消息**原样**显示在文本域下方（带行号），失败时**不清空**用户输入，并明确提示「vhost 与规则文件已回滚到改动前」——不把失败说成成功。
- 成功回显沿用既有 `info()`：`已写盘 / nginx -t 通过 / 已 reload / 已备份`，`proxy_cleared` 额外一句。

### 7.2 双端截图（G-28）

命令（隔离实例 + 桩数据，跑完即删 mock）：

```
scripts/ui-shot.sh --scene site-rewrite --route 'sites?domain=demo.example.com' --desktop --mobile \
  --mock <mock.json> --expect-text '规则文件' --scroll-to '.site-rewrite-custom'
```

`file/identify` 实测宽高：

| 文件 | 实测 | 大小 |
| --- | --- | --- |
| `.agents/verify/screenshots/site-rewrite-desktop-01.png` | PNG **1440×3342** | 417951 B |
| `.agents/verify/screenshots/site-rewrite-mobile-01.png` | PNG **390×844** | 66860 B |

截图内容：移动端一屏内可见「自定义规则」标签、装着 6 行规则的文本域、`规则文件 …/rewrite.d/…inc（class nginx.site.rewrite.d）`
状态行与三个按钮（触摸目标 ≥44px）；桌面端为 full-page，同一面板可见。
（说明：全页截图中左侧导航条会按 fixed 定位重复出现在页面中部，这是 ui-shot full-page 的既有呈现方式，不是布局缺陷。）

### 7.3 前端写域偏差（必须知道）

任务卡写域是 `kore/web/site.js`，**该文件不存在**（`git log --all -- web/site.js` 零命中；
`Makefile:85` 的 `WEB_SRC_FILES` 里也没有它）。站点详情前端实际是：

- `web/site-edit.js` — 站点详情编辑器（懒加载子模块，伪静态面板就在这里）→ 本卡在此加面板；
- `web/sites.js` — 站点列表/详情容器（`openDetail`）→ 本卡加 6 行深链，供文档直达与 ui-shot 定点截图。

两个文件都属「站点详情前端」这一写域，且 `git status` 确认改动前它们无他人的在途改动。
**如需严格按卡面文件执行，请把这行偏差记入任务板 scope 变更**。

## 8. 前端产物与预算

```
$ make frontend
[OK] 首屏体积达标：84974 字节 ≤ 307200 字节，余量 222226 字节
[OK] 首屏体积无漂移告警：84974 字节 ≤ 基线+5%（89222）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节
exit=0
```

伪静态面板在 `site-edit.js`（按需懒加载），**不进首屏六件套**，首屏 gzip 无变化。

## 9. 残余与后续

### 9.1 vhost 侧未改用 `include`（唯一结构性妥协）

现状：自定义规则**内联**进 vhost 受管块；`.inc` 落在 plugin-data，是「受控产物 + 迁移/导出载体」。
要改成 `include /etc/nginx/conf.d/kore-site-<domain>.rewrite.inc;`，需要**内核侧三步**（不在本卡写域）：

1. `kore/pkg/pluginapi/filewrite.go` 加类目（目录 `/etc/nginx/conf.d/`、后缀 `.inc`、0644、`PluginNamePrefix: true`、
   `MaxBytes: 32 KiB`）：

```go
"nginx.site.rewrite.d": {
    PrefixClass:      "nginx.site.rewrite.d",
    Dir:              "/etc/nginx/conf.d/",
    Suffix:           ".inc",
    Mode:             FileWriteModeRoot0644,
    ContentPolicy:    ContentPolicyNginxSiteRewrite,
    MaxBytes:         32 * 1024,
    Owner:            "root:root",
    PluginNamePrefix: true,
},
```

2. 新增内容策略 `nginx.site.rewrite.v1`（= 本卡 §2.2 白名单的服务端实现；语义是「server 级 location/return +
   location 内 if/rewrite/return/try_files」）。
3. `nginx.vhost.v2` 允许**第二条固定形态 include**：`include /etc/nginx/conf.d/kore-site-*.rewrite.inc;`
   （逐字固定、每 server 一次、位置在 WAF include 之后、`root` 之前），或新开 `nginx.vhost.v3`。
   按 ADR-0052 §7#2 / ADR-0068 §13.5#3 的口径，这是**扩内容安全边界**，必须新 ADR。

完成后插件侧改动很小：`render.go` 把 `writeCustomRewriteBlock` 换成一行固定 include、`rewrite_custom.go`
把 `.inc` 写通道换成 root action filewrite（`inc_class` 已是 `nginx.site.rewrite.d`，字段不用改）。

### 9.2 其他残余

| # | 事项 | 影响 | 建议 |
| --- | --- | --- | --- |
| 1 | handler 未接线（`server.registerSiteRewrite()`） | REST 形状暂不可达（面板不受影响） | 由持有 `server.go` 写域的人加 1 行 + 同步 `docs/CORE.md` 端点计数 |
| 2 | `pluginapi` 钉在 v0.3.0，无 `nginx.vhost.v2` 校验器可导出 | 插件侧白名单只能「同口径复制」内核规则，不能直接复用 | SDK 发版后改为直接调用内核校验器（`render.go` 已有同类 TODO 注释先例）；`go.mod` 属跨仓依赖变更，未动 |
| 3 | E2E 走「无内核通道」的本地落盘路径 | 未覆盖 root-action 写通道下的四门组合（单测用假 writer 覆盖了通道分支） | 有内核 root 通道的真机流水线里补一条（需 root，当前环境不具备） |
| 4 | `info.json.size_bytes` 未改（= 2973598，是 **gzip 包体**尺寸） | 保持「上一版包体」的事实值，不伪造 | 发版走 `make dist`，该值由 Makefile 自动收敛（`Makefile:30-60`） |
| 5 | 未跑 `make dist` / `make store-check` | 本卡不是发版卡，`dist/` 未重建 | 发版卡按 G-17 一次做：dist 两打 + sha 一致 + 索引 `versions.lock.json` 同步 |
| 6 | 规则单行内不允许写多条指令（`location /x/ { return 404; }` 会报「一行只允许一条指令」） | 迁移粘贴**单行压缩**的规则需要先手工换行 | 已在错误消息里直说；如需支持单行多指令，得换成完整 token 流解析（成本高，v1.1 再评估） |
| 7 | `location` 正则上限 256 字符 / 单行 512 字符 | 极长规则会被拒 | 与内核 `maxNginxRegexRunes` 同量级；真需要时调类目上限即可 |

## 10. 产品自评（G-28 三问）

1. **本页解决什么用户问题**：迁移到 kore 时，站点自带的伪静态（WP 之外的商城/CMS/自研路由）以前只能
   选固定模板或手改 vhost 文件；现在在站点详情里粘贴规则即可保存，失败会回滚且告诉你第几行错在哪。
2. **与宝塔 / 1Panel 同类功能的差距**：能力面对齐（都能写自定义规则、都能保存/清空）；差距在两处——
   ① 宝塔/1Panel 的可视化「规则模板库 + 一键套用」没有（kore 用固定模板枚举 + 自定义文本两条路覆盖）；
   ② 语法高亮/实时校验没有（kore 是保存时服务端校验，错误按行号回显）。**当前状态：可用，不是占位**。
3. **可用 / 占位**：**可用**。判定依据不是"接口返回 200"，而是 §5.2 真 nginx 上 `curl /old-path/` 得 301、
   `curl /news/x` 命中被 rewrite 的真实文件、`remove` 后回到 404 且 vhost 逐字节复原。

## 11. 复现命令（一条不落）

```bash
mkdir -p /tmp/gocache-site-rw /tmp/gotmp-site-rw

# 插件
cd kore-plugin-site
GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw go vet ./...                 # exit 0
GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw go test -count=1 ./...        # exit 0
GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw \
  go test -tags e2e -run TestDockerNginxCustomRewrite -count=1 ./tests/e2e/                       # exit 0

# 主壳
cd ../kore
GOWORK=off GOCACHE=/tmp/gocache-site-rw GOTMPDIR=/tmp/gotmp-site-rw go test -count=1 ./internal/core/httpapi/...   # exit 0
make frontend                                                                                     # exit 0
scripts/ui-shot.sh --scene site-rewrite --route 'sites?domain=demo.example.com' \
  --desktop --mobile --mock <mock.json> --expect-text '规则文件' --scroll-to '.site-rewrite-custom'  # exit 0
```

## 12. 提交

| 仓库 | 提交 |
| --- | --- |
| `kore-plugin-site`（develop） | `[agent:site-rewrite] feat(site): 自定义伪静态（rewrite）管理面 0.11.0（task-189）` — sha 见回报 |
| `kore`（main） | `[agent:site-rewrite] feat(core/httpapi): 站点伪静态 REST 面 + 站点详情自定义规则面板（task-189）` — sha 见回报 |

未 push、未 amend、未 `git add .`；两仓各一次提交，只含本卡写域（他人未完成文件未进提交）。
