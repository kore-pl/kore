# WAF L7 P1 真机 E2E 验收报告（task-61 / P1-V1）

> owner：`waf-p1-e2e`（独立实测 agent）· 时间：2026-11-30 23:33–23:55 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（本报告写域）；被测插件仓：`kore-plugin-site`、`kore-plugin-waf`。
> 被测：kore HEAD `12747424df3e30ce45a09e3e09ad6c38ed8585e2` 构建的 `kored 0.1.15` + `site-0.10.0`（`034ccd2`）+ `waf-0.8.0`（`1e8096c`）。
> 依据：`AGENTS.md` §0 / G-29、ADR-0068 §3.9/§3.10、`.agents/verify/waf-l7-e2e.md`、`p1-s1.md`、`p1-w1.md`、`kore-plugin-waf/info.json`、`internal/wafop/p1*.go`。
> 执行契约：真容器全链路、真 nginx、真状态码；宿主 8787 与主配置零改动；只提交本文件，不 push、不 amend、不 `git add .`。

## 0. 结论（先给结果）

**P1-V1 不通过（BLOCKED）。** P1 的 nginx 规则表达式本身在真 nginx 上有效，但 **HEAD 0.1.15 的插件启用链路被两个 P0 卡死**：执行面 `.inc` 被内核受控写硬编码的 `.conf` 扩展名校验拒绝；即使修掉写入，覆盖度门也把 `nginx -T` 的单文件段数当成 include 次数，多 server 场景必然误判为覆盖不足。另有 2 条 P1、4 条 P2。

| 验收项 | 结果 | 关键证据 |
| --- | --- | --- |
| site 0.10.0 每个 server 固定 include | **PASS** | 2 个站点 vhost 各 1 行 `include /etc/nginx/conf.d/kore-waf-*.inc;`，位于 `server_name` 后、`root` 前 |
| `nginx -T` 两 marker | **PASS（手工 canonical）** | maps marker 1 次、server marker 1 次；`.inc` 文件段 1 段 |
| 每个 `$kore_waf_*` map 定义恰好 1 次 | **PASS（手工 canonical）** | `kore_waf_ua_block` / `kore_waf_scan_block` 定义各 1 次（dump 中引用各 1 次） |
| 覆盖度 == server 数 | **FAIL（P0-2）** | 2 个 site server → dump 里 2 行 include、但只有 1 个 `.inc` 文件段；`p1Status coverage={expected:2,actual:1,matched:false}` |
| `p1Enable` 成功 | **FAIL（P0-1）** | HTTP 400 `E_INVALID`：`只允许写 .conf 片段，拒绝扩展名 ".inc"`；执行面从未写盘 |
| 真流量 UA/Referer/扫描拦截 | **PASS（手工 canonical 隔离）** | sqlmap/nikto→403、evil referer→403、good/none→200、`/.git/`、`/.svn/`→444（curl 52/HTTP 000），8080/8081 双 server 均生效 |
| 第 1 道门（内容） | **PASS** | 非法 pattern / 全空参数→400 `E_INVALID`，两文件 sha 与 changes 账本行数均不变 |
| 第 2/3/4 道门事务负例 | **BLOCKED / 不可达** | 执行面写盘即失败，`E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 无法从 `p1Enable` 真机返回；仅用 `p1Status` 只读复现检测逻辑，**不记 PASS** |
| `p1Disable` 删除两文件 | **FAIL（P0-1）** | HTTP 400 `E_INVALID`：删除 `.inc` 同样被拒；两文件仍在 |
| `p1Disable` 幂等（两文件都不存在） | **PASS** | HTTP 200，`already_disabled=true`、`verified=true`、零提权动作、worker PID 不变 |
| 手工清理后恢复 200 / 无 marker | **PASS** | `rm` 两文件 + `nginx -t` exit 0 + reload；sqlmap→200、`/.git/config`→404、两 marker 计数 0 |
| 宿主零污染 / 容器清理 | **PASS** | 无 `-p` 映射；宿主 8787 仍 401、18995 无监听、`.kore-local.yaml` mtime 未变；容器已删除 |

分级：**P0 = 2，P1 = 2，P2 = 4**（§8）。

## 1. 拓扑与快照

| 项 | 值 |
| --- | --- |
| 宿主工作区 | `/home/pt/Work/GolandProjects/kore-pl/kore`；主实例 8787 仍在监听（本轮未登录、未改动） |
| 容器 | `kore-waf-p1-e2e`，ID `a3d177dafb00…`；镜像 `debian:12` digest `sha256:1d04200c2ece…` |
| 容器内系统 | Debian GNU/Linux 12 (bookworm)，`nginx/1.22.1`，`curl 7.88.1`，`jq-1.6`，root 操作 |
| kored | HEAD `12747424…` 构建；`kored 0.1.15 / 协议 kore.plugin.v1`；二进制 sha256 `a7f5eb07d96ae45da754e44f32bcb7e52ad952cdaf8c801a5832d1ea3251548a` |
| site 包 | `site-0.10.0.tar.gz` sha256 `712c51ab341ab492d9c240ec182368849f8be5420c3c953d23c4a400865d1c7d`，与 `dist/site-0.10.0.tar.gz.sha256` 逐字一致；size 2969166 |
| waf 包 | `waf-0.8.0.tar.gz` sha256 `667a86ea9421baac3eee0223e4e148c610de67fea440cf999c67ff73da53cf17`，与 `dist/waf-0.8.0.tar.gz.sha256` 逐字一致；size 3000297 |
| 端口 | kored `127.0.0.1:18995`（容器内）；nginx `:80`（默认站）+ 站点 `:8080` / `:8081`；**未做任何 `-p` 端口映射** |
| 路径 | kored state/run/log 均在容器 `/tmp/e2e/{state,run,log}`；插件安装目录由 `kored install` 落在 state 下；`/etc/nginx/conf.d` 为宿主配置目录 |
| 数据面 | 未接 nft / ModSecurity；本卡只测 nginx L7 片段链路 |

构建命令（宿主，exit 0）：

```text
CGO_ENABLED=0 GOAMD64=v1 GOFLAGS= \
  go build -trimpath -buildvcs=false \
  -ldflags="-s -w -X main.version=0.1.15" \
  -o /tmp/kore-p1e2e/kored ./cmd/kored
# BUILD_EXIT=0
# /tmp/kore-p1e2e/kored version → kored 0.1.15 / 协议 kore.plugin.v1
# sha256=a7f5eb07d96ae45da754e44f32bcb7e52ad952cdaf8c801a5832d1ea3251548a
```

> 版本绑定：本报告只对 HEAD `12747424…` 与上述两个 dist sha 负责。任务期间仓库有其它 agent 的未提交改动（`web/waf.js`），本轮未读、未改、未提交。

## 2. 准备、安装与启动

| # | 命令（容器内除注明外） | 退出码 / HTTP | 关键输出 |
| --- | --- | --- | --- |
| 1 | `docker run -d --name kore-waf-p1-e2e --hostname kore-p1-e2e debian:12 sleep infinity` | 0 | 容器 `a3d177dafb00…` |
| 2 | `apt-get update -qq && apt-get install -y -qq nginx curl passwd procps jq ca-certificates` | 0 | `nginx/1.22.1`、`curl 7.88.1`、`useradd` 可用、`jq-1.6` |
| 3 | `kored install --config … --package /pkg/site-0.10.0.tar.gz --sha256 712c…` | 0 | `installed site 0.10.0` |
| 4 | `kored install --config … --package /pkg/waf-0.8.0.tar.gz --sha256 667a…` | 0 | `installed waf 0.8.0` |
| 5 | `nginx`（容器内启动） | 0 | `GET /`→200（默认站基线） |
| 6 | `kored serve --config /tmp/e2e/config.yaml`（`docker exec -d`） | — | `kore ready pid=3490 version=0.1.15 addr=127.0.0.1:18995`；`/-/healthz`→200 |
| 7 | `POST /api/v1/auth/login`（cookie jar；口令从 `<state>/initial-admin-credential` 读取，值不落本报告） | **200** | `{"authenticated":true,...}`；下发 `kore_session` / `kore_csrf`（值已脱敏） |
| 8 | `POST /api/v1/plugins/site/enable` + `waf/enable`（带 CSRF） | **200 / 200** | site `state=ready pid=3562`；waf lazy 待首次调用冷启 |
| 9 | `POST /api/v1/invoke/site/site.create` × 2 | **200 / 200** | `applied=true,test_passed=true,reloaded=true` |

环境说明（不是任务失败）：Debian 12 没有名为 `shadow` 的 apt 包，`useradd/groupadd` 由 `passwd` 包提供；安装 `passwd` 后 kored 成功创建 `kore-site` / `kore-waf` 低权用户。安装完成后 `kored install` 首次生成一次性凭据文件 `<state>/initial-admin-credential`（0600），served 时直接复用。

站点创建（显式指定 `/var/www/…`；默认根问题见 §8 P1-1）：

```json
{"domain":"p1e2e.test","root":"/var/www/p1e2e","port":8080}
{"domain":"p1e2e2.test","root":"/var/www/p1e2e2","port":8081}
```

## 3. site 0.10.0 的 v2 渲染与固定 include

两个 vhost 均由 `site.create` 真实落盘，内容（节选）：

```nginx
# /etc/nginx/conf.d/kore-site-p1e2e.test.conf
server {
    listen 8080;
    server_name p1e2e.test;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /var/www/p1e2e;
    index index.html;
    location / {
        try_files $uri $uri/ =404;
    }
}
```

第二个站点同构（8081 / p1e2e2.test）。逐文件计数：

```text
/etc/nginx/conf.d/kore-site-p1e2e.test.conf  include=1 server=1
/etc/nginx/conf.d/kore-site-p1e2e2.test.conf include=1 server=1
```

`nginx -T`（exit 0）中两个 server 各有一行 include，`.inc` 尚未创建时两行都指向 glob（零匹配不报错）：

```text
190:    include /etc/nginx/conf.d/kore-waf-*.inc;
217:    include /etc/nginx/conf.d/kore-waf-*.inc;
```

结论：**site 0.10.0 固定 include 契约在真 nginx 上成立**；每个 server 恰好一次，位置在 `server_name` 之后、`root` 之前。

## 4. 正向 `p1Enable`：P0-1，执行面写盘被内核拒绝

请求（与任务卡一致）：

```http
POST /api/v1/invoke/waf/waf.l7.p1Enable
Cookie: kore_session=***; kore_csrf=***
X-Kore-CSRF: ***
{"uaPatterns":["sqlmap","nikto"],"blockScanners":["/.git/","/.svn/"],
 "refererAllow":["good.example.com"],"confirm":true}
```

响应：**HTTP 400 `E_INVALID`**

```json
{"code":"E_INVALID",
 "message":"写入执行面失败（内容策略 nginx.waf.server.v1 拒绝或内核通道不可用）：受控写被拒绝：只允许写 .conf 片段，拒绝扩展名 \".inc\"（如 .sh 可执行脚本）"}
```

`detail` 中的步骤（干净状态首次尝试，此前无 P1 文件）：

| 步骤 | ok | 观测 |
| --- | --- | --- |
| `waf-p1-maps-write` | true | 已写入 `kore-waf-p1-maps.conf`（264 字节，`nginx.waf.v2`） |
| `waf-p1-server-write` | **false** | `E_INVALID: 受控写被拒绝：只允许写 .conf 片段，拒绝扩展名 ".inc"` |
| `waf-p1-server-delete`（回滚） | **false** | `E_INVALID: 受控删除被拒绝：…拒绝扩展名 ".inc"` |
| `waf-p1-maps-delete`（回滚） | true | 已删除新写入的声明面 |
| `nginx-test`（回滚后） | true | 回滚后 `nginx -t` 通过（exit 0） |

结果字段：`reverted=false`、`config_valid=true`、`verified=false`、`pair=none`。失败后 `ls /etc/nginx/conf.d/kore-waf-p1-*` → exit 2（无残留）；`nginx -t` exit 0；**未发生 reload**（步骤里没有 `nginx-reload`，worker PID 未变）。

根因（源码事实）：

- `kore/internal/core/filewrite/filewrite.go:168-170`：`ext := strings.ToLower(filepath.Ext(base)); if ext != ".conf" { return … }` —— 通用路径校验硬编码只收 `.conf`。
- `kore/pkg/pluginapi/filewrite.go:169-178`：`nginx.waf.server.d` 类目声明 `Suffix: ".inc"`。
- 因此该 `.inc` 类目在真实写路径上不可达；`pkg/pluginapi/nginxwafserver_test.go` 只调用 `ValidateFileWriteRequest`（类目/策略校验），没有走 `internal/core/filewrite` 的扩展名校验，单测覆盖不到这条集成裂缝。

> 这就是 P1-V1 要抓的“真跑”缺口：`p1-w1.md` §8.4 明说“本卡无真机 E2E”，假 runner 不会触发内核扩展名校验。

**二次尝试（已有手工 P1 文件时）**暴露了回滚备份命名问题（§8 P1-2）：maps 写成功后被回滚写回，内核在同一个秒级时间戳目录里再次备份同名文件，返回 `open …/20261130T154719Z/kore-waf-p1-maps.conf: file exists`；`reverted=false`。本次因为渲染内容与旧内容逐字相同，sha 未漂移；若内容不同，回滚会失败并留下新声明面。

## 5. 规则语义隔离验证（手工 canonical 落盘）

**口径**：由于 P0-1 使插件写通道不可用，本节把 `p1render.go` 的 canonical 内容按原样手工写入容器 `/etc/nginx/conf.d/`，再用真 nginx 验证三条规则的**语义**。这证明“规则表达式/固定 include 设计”是否成立，**不等于 `p1Enable` 通过**。

落盘内容（maps 来自失败回滚备份的逐字内容；server 与 `TestRenderP1Canonical` 同构）：

```nginx
# kore-waf-p1-maps v1 - generated by kore-plugin-waf (nginx.waf.v2); do not edit
map $http_user_agent $kore_waf_ua_block {
    default 0;
    ~*sqlmap 1;
    ~*nikto 1;
}
map $request_uri $kore_waf_scan_block {
    default 0;
    ~*^/\.git/ 1;
    ~*^/\.svn/ 1;
}
```

```nginx
# kore-waf-p1-server v1 - generated by kore-plugin-waf (nginx.waf.server.v1); do not edit
valid_referers none blocked server_names good.example.com;
if ($kore_waf_ua_block) { return 403; }
if ($kore_waf_scan_block) { return 444; }
if ($invalid_referer) { return 403; }
```

（为节省篇幅，上面把 if 体压成一行；实际落盘为 `if (...) {\n    return 403;\n}` 的 canonical 形态，`nginx -t` 通过。）

### 5.1 marker / 唯一性 / 覆盖度

`nginx -T` exit 0；真实 dump 统计（`/tmp/e2e/dump-manual-p1.txt`）：

| 指标 | 实测 |
| --- | --- |
| maps marker `# kore-waf-p1-maps v1` | 1 次 |
| server marker `# kore-waf-p1-server v1` | 1 次 |
| `kore_waf_ua_block` map 定义 | 1 次（dump 中变量总出现 2 次：定义 1 + `.inc` 引用 1） |
| `kore_waf_scan_block` map 定义 | 1 次（同上） |
| site vhost 的 `server {` 块 | 2 |
| `.inc` 文件段（`# configuration file …/kore-waf-p1-server.inc:`） | **1** |
| vhost 内 include 行 | **2** |

`p1Status`（真实 HTTP API）：

```json
{"pair":"both","enabled":false,"marker":{"maps":true,"server":true},
 "coverage":{"expected":2,"actual":1,"matched":false},"config_valid":true,
 "summary":"P1 覆盖不完整：期望 2 个 server 块，实际只有 1 个执行面 include"}
```

**P0-2**：`nginx -T` 对同一被 include 文件只输出一次文件段（不按 include 次数重复），而 `p1dump.go:65-66` 把“文件段数”当 include 次数。两个 server 时必然是 2 行 include / 1 个 `.inc` 段 → 覆盖度 1/2。把第二个 vhost 移出后单 server 复测：`coverage={expected:1,actual:1,matched:true}`、`enabled=true`，证明判据本身会随 server 数变化，而不是 include 真的缺失。

### 5.2 真流量矩阵（8080 / 8081）

启用前基线（无 P1 片段）：normal 200、sqlmap 200、`/.git/config` 404 —— 未启用时不误伤。
手工 canonical + `nginx -s reload` 后（同一客户端 127.0.0.1）：

| 场景 | 命令要点 | 8080 | 8081 |
| --- | --- | --- | --- |
| 正常 UA | `-A "Mozilla/5.0" /` | **200** | **200** |
| sqlmap UA | `-A "sqlmap/1.7" /` | **403** | **403** |
| nikto UA | `-A "Nikto/2.5" /` | **403** | — |
| 恶意 Referer | `-A Mozilla -e "http://evil.example.net/x"` | **403** | **403** |
| 白名单 Referer | `-A Mozilla -e "http://good.example.com/page"` | **200** | — |
| 无 Referer | `-A Mozilla /` | **200** | — |
| `server_names` Referer | `-e "http://p1e2e.test/page"` | **200** | — |
| `.git` 扫描 | `GET /.git/config` | **444**（curl exit 52，HTTP 000） | **444** |
| `.svn` 扫描 | `GET /.svn/entries` | **444**（curl exit 52） | — |
| 正常静态文件 | `GET /index.html` | **200** | — |

结论：**三条规则的 nginx 表达式与 server 级 include 在真机上确实生效**；UA/Referer 返回 403，扫描返回 444（连接被 nginx 关闭，curl 看到 000/52）。这不是 P0-1 的替代通过，只用于把“规则语义”与“插件写盘/门禁”分开归因。

## 6. 四道门与负例：可达性必须如实记录

| 门 | 期望 | 本轮实测 | 结论 |
| --- | --- | --- | --- |
| 1 内容门 | 非法参数→`E_INVALID`，不碰宿主 | `(a+)+` / 全空参数→HTTP 400 `E_INVALID`；两文件 sha 不变；`changes.jsonl` 4→4 行 | **PASS** |
| 1 写盘（执行面） | 两文件落盘 | `.inc` 被内核拒；声明面已回滚 | **FAIL（P0-1）** |
| 2 语法门 | 坏 conf.d→`E_UPSTREAM`+还原+不 reload | **不可达**：执行面写盘先失败。只读 `p1Status` 在注入坏配置时给出 `config_valid=false`，但这不是 `p1Enable` 的 `E_UPSTREAM` 证据 | **BLOCKED / 不记 PASS** |
| 3 生效+唯一+覆盖 | 重复 map→`E_CONFLICT`；部分渲染→`E_UNSUPPORTED` | **不可达**：同上。只读 `p1Status` 能识别重复 map（`ua` 定义 2 次）与 include 缺失（`server` marker false、coverage 0/1）；但 `p1Enable` 没有返回 `E_CONFLICT`/`E_UNSUPPORTED` | **BLOCKED / 不记 PASS** |
| 4 重载门 | reload 失败→`E_UPSTREAM`+还原+不重复 reload | **未执行**：前三道未到达；未做替换 nginx 二进制等破坏性注入 | **NOT EXERCISED** |

`p1Status` 只读注入实验（用于证明“检测逻辑”而非“事务门”）：

| 注入 | 观测 |
| --- | --- |
| 重复 map（`zz-kore-dup.conf` + `map … $kore_waf_ua_block`） | `nginx -t` exit 0；dump 中 `ua` map 定义 2 次；`p1Status` `enabled=false`，summary 明确“存在重复的 map 定义” |
| 单 server + 删 include | `coverage={1,0,false}`、`marker.server=false`，summary“执行面没有被任何 server include” |
| 两 server + 只保留一边 include | `coverage={2,1,false}`，summary“覆盖不完整” |
| 写坏 `conf.d`（`this_is_invalid_directive on;`） | `nginx -t` exit 1；`p1Status` `config_valid=false`、summary“nginx -T 未通过（配置本身不合法）” |

**四道门事务负例在本 HEAD 上无法完成**，因为第一道门的写盘阶段就把链路截断。任何把 `p1Status` 的检测结果写成 `E_CONFLICT`/`E_UNSUPPORTED` 真机返回的做法都是伪造证据。

## 7. 回滚与 disable

### 7.1 失败回滚

| 场景 | 观测 | 判定 |
| --- | --- | --- |
| 干净状态首次 `p1Enable` | maps 写→server 写失败→server 回滚删除也失败→maps 删除成功→`nginx -t` 通过；`reverted=false`、`verified=false`、`pair=none`；最终无 P1 文件、无 reload | 状态净空，但 `reverted` 字段为 false（P2-4） |
| 已有 P1 文件时再次 `p1Enable` | maps 写成功；server 写失败；server 回滚写失败；maps 回滚写因备份文件同名 `file exists` 失败；`reverted=false`；两文件 sha 恰好未变；无 reload | **P1-2** 回滚可靠性缺陷（§8） |

### 7.2 `p1Disable`

两文件存在时：

```json
{"code":"E_INVALID",
 "message":"删除执行面失败：受控删除被拒绝：只允许写 .conf 片段，拒绝扩展名 \".inc\"…"}
```

步骤：`waf-p1-server-delete` false（`E_INVALID`）→ 回滚 `waf-p1-server-write` false（`E_INVALID`）→ `waf-p1-maps-write` true → `nginx-test` true。`reverted=false`、`verified=false`、`pair=both`；两文件仍在；**未 reload**（worker PID `3780…3803` 前后一致）。

两文件都不存在时：

```json
{"applied":false,"enabled":false,"verified":true,"reverted":true,
 "config_valid":true,"already_disabled":true,"pair":"none",
 "steps":[{"action":"p1-disable","ok":true,
   "detail":"两份片段都不存在：P1 本已关闭，未执行任何提权动作"}]}
```

`p1Disable` 幂等路径 **PASS**：HTTP 200、零提权动作、worker PID 不变。

### 7.3 手工清理与流量恢复

为恢复环境，容器内手工 `rm` 两文件 → `nginx -t` exit 0 → `nginx -s reload` exit 0（worker PID 4003…4026）：

| 探针 | 结果 |
| --- | --- |
| `-A "Mozilla/5.0" /` | 200 |
| `-A "sqlmap/1.7" /` | 200（规则已移除） |
| `GET /.git/config` | 404（不再 444） |
| `nginx -T` 两 marker | 0 / 0 |

这证明“disable 后的最终稳态”可恢复；但**不是 `p1Disable` 的通过证据**——插件无法删除 `.inc`（P0-1）。

## 8. 问题分级（P0–P2）

### P0-1（发布阻断）执行面 `.inc` 被内核受控写/删硬编码拒绝

**事实**：`internal/core/filewrite/filewrite.go:168-170` 对所有路径只允许 `.conf`；`pkg/pluginapi/filewrite.go:169-178` 为 `nginx.waf.server.d` 声明 `Suffix: ".inc"`。`p1Enable` 写执行面 → 400 `E_INVALID`；`p1Disable` 删执行面 → 同样 400。声明面回滚成功，执行面从未落盘。
**影响**：ADR-0068 的 P1 在 HEAD 0.1.15 上**完全不可启用/不可关闭**；所有 UA/扫描/防盗链规则都无法通过插件上线。
**证据**：§4 首次 `p1Enable` 响应与步骤、§7.2 `p1Disable` 响应、`filewrite.go:168-170` / `filewrite.go` 类目定义。
**建议修复**：让通用 `ValidatePath` 按 `FileWritePrefixClasses[class].Suffix` 校验（或为 `file_write`/`file_delete` 的声明路径提供受控的“类目后缀”分支）；为 `.inc` 增加从 `p1Enable` 到真实 `internal/core/filewrite` 的集成测试，而不是只测 `ValidateFileWriteRequest`。

### P0-2（发布阻断）覆盖度门把 `.inc` 文件段数当 include 次数

**事实**：`kore-plugin-waf/internal/wafop/p1dump.go:65-66` 每遇到一个 `# configuration file …/kore-waf-p1-server.inc:` 段就 `IncSections++`；真实 nginx 1.22.1 对同一被 include 文件只输出 **1 段**，即使两个 server 各 include 一次。2 个 site server → `coverage={2,1,false}`，`p1Status` 报“覆盖不完整”。
**影响**：任何有 ≥2 个 site vhost 的部署，即使 P0-1 修复、两文件都正确落盘，`p1Enable` 也会在第 3 道门返回 `E_UNSUPPORTED`，P1 仍不可启用；单 server 场景才 1/1 通过。
**证据**：§5.1 dump 中 2 行 include / 1 个 `.inc` 段；§5.1 `p1Status` 2/1；单 server 1/1 `enabled=true`；ADR-0068 §3.9 / §9 T15 的“同一文件 include 多次就出现多段”假设与真机不符。
**建议修复**：覆盖度改数 site vhost 段内的 `include /etc/nginx/conf.d/kore-waf-*.inc;` 行数（或数每个 site server 的 include），而不是数 `.inc` 文件段；E2E 必须覆盖 ≥2 个 server。

### P1-1（功能可用性）site 默认根落在 `/var/www/` 之外，默认建站必失败

**事实**：`kore-plugin-site/roots.go:24-26` 在注入 `KORE_PLUGIN_DATA` 时把默认根设为 `<plugin-data>/sites/<domain>`；内核 `pkg/pluginapi/nginxconf.go:61-63` 的 `nginx.vhost.v2` 策略只允许 `SiteRootPrefixes: ["/var/www/"]`。实测 `site.create` 不传 `root`：

```json
{"code":"E_INVALID",
 "message":"受控写请求非法：nginx 片段第 7 行：root 站点根 不在允许前缀内：
   \"/tmp/e2e/state/plugin-data/site/sites/defaultroot.test\"（允许：/var/www/）"}
```

**影响**：产品默认路径（预设优先、用户不填 root）在真内核上 100% 失败；必须显式指定 `/var/www/...` 才能建站。与 ADR-0023 阶段 C 的“站点根落安装目录”目标直接冲突。
**建议**：二选一并补 ADR/测试——(a) 把 site 默认根改回 `/var/www/<domain>`（与 v2 策略一致）；或 (b) 在 v2 策略中受控放行 `<plugin-data>/sites/`（需安全评审，且要同步 `siteRootOutsideInstall` / 零侵入口径）。

### P1-2（回滚可靠性）备份文件名秒级时间戳，同秒两次写同一文件会碰撞

**事实**：`internal/core/filewrite/filewrite.go:314-320` 用 `opts.Now().UTC().Format("20060102T150405Z")` 建备份目录，文件名沿用原名。`p1Enable` 的“写 maps（备份旧文件）→ 执行面失败 → 回滚写 maps（再次备份当前文件）”如果落在同一秒，第二次备份命中同一路径：

```text
回滚写回失败：E_INTERNAL: 受控写失败：备份原文件失败（已中止）：
open /tmp/e2e/state/backups/waf/20261130T154719Z/kore-waf-p1-maps.conf: file exists
```

**影响**：`reverted=false`；如果本次渲染的 maps 内容与旧内容不同，回滚写不会执行，失败启用会留下**新的声明面内容**（无 `.inc` 时惰性，但违反 §3.10“任一门失败还原”的承诺，且审计字段会误导）。
**建议**：备份路径加入纳秒/随机后缀，或对 `file.restore` 的备份写入做幂等/跳过；补“同一秒内两次写同一路径再回滚”的内核测试。

### P2

| 编号 | 事实 | 影响 / 建议 |
| --- | --- | --- |
| P2-1 | `p1Status` 检测到重复 map 时 `summary` 明确，但 `error_code` 为 `null`（§5.1 注入实验） | UI 无法按错误码渲染冲突；建议只读状态也给出 `E_CONFLICT`（或新增 `problem` 字段） |
| P2-2 | `.inc` 被拒时内核 hint 仍是“检查文件名（`kore-<插件>-<标识>.conf`）”，与 `.inc` 类目自相矛盾 | 排障会被引向错误方向；建议 hint 按 `prefix_class` 的 `Suffix` 生成，或明确“类目声明的 `.inc` 与通用 `.conf` 校验冲突” |
| P2-3 | 坏配置下 `p1Status` 返回 `error_code:"E_UNSUPPORTED"`，而 `p1Enable` 的第 2 道门语义是 `E_UPSTREAM` | 同一故障两种码，调用方难以区分“宿主配置坏”与“site 未升级”；建议统一或补 detail 区分 |
| P2-4 | 干净状态首次 `p1Enable` 最终无 P1 文件，但 `reverted=false`（因为对从未存在的 `.inc` 执行回滚删除也被扩展名校验拒绝） | 字段语义会让人误判“残留未还原”；P0-1 修复后应自然消失，建议同时让 `p1RestoreFile` 对“从未存在 + 扩展名校验拒绝”给出更准确的原因 |

## 9. 诚实边界（本报告不覆盖什么）

1. **单容器、非真机**：debian:12 单容器；kored 以 root 直接 exec 特权动作，无 systemd / cgroup / SELinux/AppArmor；systemd 宿主路径未验。
2. **版本绑定**：只对 HEAD `12747424…`、site `712c51ab…`、waf `667a86ea…` 负责；任务期间仓库有其它 agent 的 `web/waf.js` 未提交改动，与本报告无关。
3. **插件包未重建**：site 0.10.0 / waf 0.8.0 使用仓库现有 dist，实算 sha 与 sidecar 逐字一致；本轮未重新打包插件（kored 是 HEAD 现场构建）。
4. **规则语义用手工 canonical**：§5 的拦截矩阵是手工落盘后的结果，**不是 `p1Enable` 的通过**；插件写盘链路被 P0-1 阻断，不能用它替代插件验收。
5. **四道门事务负例不可达**：第 2/3/4 道门没有从 `p1Enable` 真机返回 `E_UPSTREAM`/`E_CONFLICT`/`E_UNSUPPORTED`；只用 `p1Status` 只读复现了检测逻辑。第 4 道门（reload 失败）未注入、未执行。
6. **覆盖面**：只建 2 个 HTTP 站点（8080/8081），未测 TLS/force_https、PHP-FPM、反代、重定向、停用站点副本、v1→v2 升级重渲染；未测 IPv6、代理头、多客户端 IP、并发/长稳。
7. **数据面**：未接 nft / ModSecurity/Coraza；本卡只验 nginx 片段链路。
8. **观测口径**：444 在 curl 侧表现为 `http_code=000` + `exit 52`；表里同时记录两者，避免把“连接被关闭”误读成“没请求”。
9. **未做**：未跑 `make check` 全量门禁；本报告是运行态 E2E，不是代码质量门禁报告。

## 10. 收尾与 G-29 声明

- **本轮是否改动主实例运行态配置：否。** 未对宿主 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 做任何写操作；只在宿主构建 kored 到 `/tmp/kore-p1e2e` 并只读 `stat`/`curl` 宿主 8787（返回 401）。
- 宿主 8787 仍在监听；宿主无 18995 监听；容器未做 `-p` 映射；`.kore-local.yaml` mtime 仍为 `2026-11-25 20:15:44 +08`（早于本任务）。
- 容器内所有写都在 `kore-waf-p1-e2e` 内；已执行 `docker rm -f kore-waf-p1-e2e`（exit 0），`docker ps -a` 无残留；`/tmp/e2e` 随容器销毁，宿主 `/tmp/kore-p1e2e` 证据快照已删除。
- 提交：仅 `git add .agents/verify/waf-l7-p1-e2e.md` → `git commit -m "[agent:waf-p1-e2e] docs(verify): task-61 WAF P1 真机 E2E（P0×2 阻断）" -- .agents/verify/waf-l7-p1-e2e.md`；不 push、不 amend、不 `git add .`。

---

**一句话结论**：P1 的 nginx 规则语义在真机上成立（sqlmap/nikto→403、evil referer→403、good/none→200、目录扫描→444），site 0.10.0 的固定 include 也成立；但 HEAD 0.1.15 上 `p1Enable`/`p1Disable` 被内核 `.inc` 扩展名校验直接拒绝（P0-1），且覆盖度门把 `nginx -T` 的单文件段数当 include 次数导致多 server 必然误判（P0-2），P1-V1 判 **BLOCKED / 不通过**。

---

## §10 修复后复跑（2026-12-01，task-61 R2）

> 本节为修复后复跑，覆盖 §0–§9 的 BLOCKED 结论；§0–§9 原文保留，作为修复前证据。
> 被测：`kore` 当前 HEAD `bf881fb`（代码与 `850b913` 相同，唯一 diff 是 `.agents/verify/kfix-inc.md` 一行）+ `kored 0.1.15`；`site 0.10.1`；`waf 0.8.1`。
> 执行契约：全新 debian:12 容器、真 nginx、真 HTTP API；宿主 8787 与主配置零改动；只提交本文件，不 push、不 amend、不 `git add .`。

### §10.1 新制品与拓扑

| 项 | 值 |
| --- | --- |
| kore 代码提交 | `850b913`（修复提交）；当前 HEAD `bf881fb`，`git diff --stat 850b913 HEAD` 仅 `.agents/verify/kfix-inc.md` 一行 |
| kored | HEAD `bf881fb` 构建；`kored 0.1.15 / 协议 kore.plugin.v1`；sha256 `8b77203479c303a9a195aa548759d66a9bbd410a698d2f83661f390db5386338` |
| site 包 | `site-0.10.1.tar.gz` sha256 `aa594e9a8af8841851affbb85e6d31fe6066d660c22b5ef0f90d686e33958217`（与 sidecar 一致），size 2969481；包内 `info.json` version 0.10.1、`size_bytes` 2969481 |
| waf 包 | `waf-0.8.1.tar.gz` sha256 `d7daad67b90831cb0d6011b4342e2704d9c73066a41e30dd7fcde908ca1617bb`（与 sidecar 一致），size 3001674；包内 `info.json` version 0.8.1、20 条 root_actions、`size_bytes` 3001674 |
| 容器 | `kore-waf-p1-r2`，ID `91587f6c7f14…`；`debian:12` digest `sha256:1d04200c2ece…`；`nginx/1.22.1` |
| 端口 | kored `127.0.0.1:18995`；nginx 默认 `:80` + 站点 `:8080` / `:8081`；**无 `-p` 映射** |
| 隔离 | state/run/log 均在容器 `/tmp/e2e`；宿主只构建到 `/tmp/kore-p1e2e-r2`，验收后删除 |

关键命令与退出码：

| 阶段 | 命令（容器内除注明外） | 退出码 / HTTP |
| --- | --- | --- |
| 宿主构建 | `CGO_ENABLED=0 GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.15" -o /tmp/kore-p1e2e-r2/kored ./cmd/kored` | 0 |
| 建容器 | `docker run -d --name kore-waf-p1-r2 … debian:12 sleep infinity` | 0 |
| 装依赖 | `apt-get install -y nginx curl passwd procps jq ca-certificates` | 0 |
| 装插件 | `kored install --package site-0.10.1.tar.gz --sha256 aa594e…`；`--package waf-0.8.1.tar.gz --sha256 d7daad…` | 0 / 0 |
| 起服务 | `nginx`；`kored serve --config /tmp/e2e/config.yaml`；`/-/healthz` | 0；`kore ready pid=3353 version=0.1.15`；200 |
| 登录 | `POST /api/v1/auth/login`（口令从 `<state>/initial-admin-credential` 读取，值不落本报告） | 200 |
| 启用插件 | `POST /api/v1/plugins/site/enable`；`waf/enable` | 200 / 200 |

### §10.2 两站点 v2 渲染（含 P1-1 默认根修复验证）

两个站点均**不传 `root`**，直接验证默认根：

```json
{"domain":"p1e2e.test","port":8080}
{"domain":"p1e2e2.test","port":8081}
```

响应均为 HTTP 200、`applied=true,test_passed=true,reloaded=true`，实际根：

```text
p1e2e.test  → root=/var/www/p1e2e.test  vhost=/etc/nginx/conf.d/kore-site-p1e2e.test.conf
p1e2e2.test → root=/var/www/p1e2e2.test vhost=/etc/nginx/conf.d/kore-site-p1e2e2.test.conf
```

逐文件计数：两个 vhost 均 `include=1` / `server=1`；`nginx -T` exit 0，dump 中固定 include 共 2 行：

```text
190:    include /etc/nginx/conf.d/kore-waf-*.inc;
204:    include /etc/nginx/conf.d/kore-waf-*.inc;
```

结论：**P1-1 关闭**——默认根回归 `/var/www/<domain>`，默认建站不再触发 `root 不在允许前缀内`。

### §10.3 四道门负例（全部真返回，非只读推断）

| 门 / 夹具 | HTTP + code | 结果字段 | 残留 / reload |
| --- | --- | --- | --- |
| gate1 非法 pattern `(a+)+` | **400 `E_INVALID`** | 未碰宿主 | 0 文件；0 reload；changes 账本不变 |
| gate2 坏 conf.d：http 上下文 `include /etc/nginx/conf.d/kore-waf-*.inc;` | **502 `E_UPSTREAM`** | `reverted=true`、`config_valid=true`、`verified=false` | 0 文件；0 reload；rollback `-t` exit 0 |
| gate3 重复 map（P1 未启用） | **409 `E_CONFLICT`** | `reverted=true`、`config_valid=true`、`verified=false` | 0 文件；0 reload |
| gate3 覆盖度 2/1（P1 未启用） | **501 `E_UNSUPPORTED`** | `reverted=true`、`config_valid=true`、`verified=false`、coverage `{2,1,1,false}` | 0 文件；0 reload |
| gate4 reload 失败（wrapper 只让 `-s reload` exit 1） | **502 `E_UPSTREAM`** | `reverted=true`、`config_valid=true`、`verified=false` | 0 文件；**恰好 1 次 reload 尝试**；worker PID 不变 |
| gate3 重复 map（P1 已启用） | **409 `E_CONFLICT`** | `reverted=true`、`config_valid=true`、`verified=false`、`pair=both` | 两文件 sha 与失败前逐字相同；0 reload |
| gate3 覆盖度 2/1（P1 已启用） | **501 `E_UNSUPPORTED`** | `reverted=true`、`config_valid=true`、`verified=false`、`pair=both`、coverage `{2,1,1,false}` | 两文件 sha 不变；0 reload |

gate2 夹具说明（避免误读）：坏 conf.d 不是“永久坏指令”，而是把 P1 执行面的 glob include 放进 **http 上下文**——`.inc` 不存在时零匹配合法，写入后 `valid_referers` 在 http 非法，`nginx -t` 失败；回滚删除 `.inc` 后 `-t` 自然恢复。因此本项同时满足“E_UPSTREAM + 无残留 + 回滚后 `-t` 通过”。若注入的是永久坏指令，宿主在操作前就坏，回滚后 `config_valid=false` 才是正确语义（不作为本项判据）。

gate4 wrapper 证据（`/tmp/e2e/nginx-wrapper.log`）：

```text
-t
-t
-T
-s reload
RELOAD_BLOCKED
-t
```

`reload_calls=1`，无第二次 reload；`WORKERS_BEFORE == WORKERS_AFTER`（3470…3495）；移除 wrapper 后 `command -v nginx` 回到 `/usr/sbin/nginx`，`nginx -t` exit 0。

### §10.4 正向 `p1Enable`（HTTP 200，P0-1 / P0-2 关闭）

请求（与任务卡一致）：

```json
{"uaPatterns":["sqlmap","nikto"],"blockScanners":["/.git/","/.svn/"],
 "refererAllow":["good.example.com"],"confirm":true}
```

响应：**HTTP 200**

```json
{"applied":true,"enabled":true,"verified":true,"reverted":false,
 "config_valid":true,"pair":"both",
 "coverage":{"expected":2,"actual":2,"inc_sections":1,"matched":true},
 "steps":[
   {"action":"waf-p1-maps-write","ok":true},
   {"action":"waf-p1-server-write","ok":true},
   {"action":"nginx-test","ok":true},
   {"action":"nginx-dump","ok":true},
   {"action":"nginx-reload","ok":true}]}
```

落盘两文件：`kore-waf-p1-maps.conf` 264 B、`kore-waf-p1-server.inc` 281 B，均 root:root 0644。`p1Status`：

```json
{"pair":"both","enabled":true,"marker":{"maps":true,"server":true},
 "coverage":{"expected":2,"actual":2,"inc_sections":1,"matched":true},
 "config_valid":true,"summary":"P1 已生效：声明面 + 执行面均在位，覆盖 2 个 server 块"}
```

`nginx -T` 复核：maps marker 1 次、server marker 1 次、固定 include 2 行、`.inc` 文件段 1 段（辅助字段 `inc_sections=1`）；map 定义各 1 次：

```text
227:map $http_user_agent $kore_waf_ua_block {
232:map $request_uri $kore_waf_scan_block {
```

结论：**P0-1 关闭**（`.inc` 写入/删除均成功）；**P0-2 关闭**（覆盖度 actual 已按 include 行数计为 2/2，`.inc` 段数只作 `inc_sections` 辅助）。gate3 负例 `coverage={2,1,1,false}` 同时证明覆盖度 2/1 会被正确拒绝。

### §10.5 真流量矩阵（两个 server 都测）

启用前基线：normal 200、sqlmap 200、`/.git/config` 404（未启用不误伤）；8081 首个 normal 探针遇 reload 排空窗口一次 000，随后稳定 200。

启用后：

| 场景 | 8080 | 8081 |
| --- | --- | --- |
| 正常 UA `Mozilla/5.0` | 200 | 200 |
| `-A sqlmap/1.7` | **403** | **403** |
| `-A Nikto/2.5` | **403** | **403** |
| 恶意 Referer `evil.example.net` | **403** | **403** |
| 白名单 Referer `good.example.com` | 200 | 200 |
| 无 Referer | 200 | 200 |
| `server_names` Referer `p1e2e.test` | 200 | — |
| `GET /.git/config` | **444**（curl exit 52 / HTTP 000） | **444**（curl exit 52） |
| `GET /.svn/entries` | **444**（curl exit 52） | **444**（curl exit 52） |
| `GET /index.html` | 200 | 200 |

### §10.6 `p1Disable` 清理与幂等

请求 `{"confirm":true}` → **HTTP 200**：

```json
{"applied":true,"enabled":false,"verified":true,"reverted":false,
 "config_valid":true,"pair":"none",
 "coverage":{"expected":2,"actual":2,"inc_sections":0,"matched":true},
 "steps":[
   {"action":"waf-p1-server-delete","ok":true},
   {"action":"waf-p1-maps-delete","ok":true},
   {"action":"nginx-test","ok":true},
   {"action":"nginx-dump","ok":true},
   {"action":"nginx-reload","ok":true}]}
```

| 检查 | 结果 |
| --- | --- |
| 两文件 | `ls /etc/nginx/conf.d/kore-waf-p1-*` → 0 个 |
| `nginx -T` | exit 0；maps marker 0、server marker 0、`.inc` 段 0；两 vhost 的 include 行仍在（glob 零匹配） |
| 请求恢复 | 8080/8081 normal 200、sqlmap 200、`/.git/config` 404 |
| 幂等二次调用 | HTTP 200，`already_disabled=true`、`verified=true`、`applied=false`、步骤仅 `p1-disable`“两份片段都不存在” |
| `p1Status` | `pair=none`、`enabled=false`、`marker` 均 false、`config_valid=true`；`coverage={2,2,0,true}` 是“include 行仍在、执行面段 0”的辅助读数，不表示仍启用 |

worker PID：disable reload 由 3702…3726 变为 3845…3869（预期）；幂等二次调用 PID 不变。

### §10.7 P0 / P1 修复结论

| 旧问题 | 复跑验证 | 结论 |
| --- | --- | --- |
| **P0-1** 内核 `.inc` 被硬编码 `.conf` 拒绝 | `waf-p1-server-write` 成功写 281 B；`p1Enable` HTTP 200；`p1Disable` 成功删除；源码 `internal/core/filewrite/declared.go:109` 已把 `class.Suffix` 注入，`filewrite.go:190-197` 按 `wantSuffix` 校验并生成提示 | **关闭** |
| **P0-2** 覆盖度把 `.inc` 文件段当 include 次数 | `coverage={2,2,inc_sections:1,matched:true}`；gate3 覆盖度 2/1 真返回 `E_UNSUPPORTED`；源码 `p1dump.go` 已改为数 site vhost 段内 include 行 | **关闭** |
| **P1-1** site 默认根落在 `/var/www` 外 | 两个 `site.create` 不传 `root`，实际根 `/var/www/p1e2e.test` / `/var/www/p1e2e2.test`，HTTP 200/applied | **关闭** |
| **P1-2** 备份目录秒级时间戳碰撞 | 备份目录实际为 `20261130T163303Z-804928093-15`、`…-810913728-16`、`…-831814689-17` 等（秒+纳秒+序号）；同秒内启用→失败→回滚两次写 maps，`reverted=true`、`config_valid=true`、两文件 sha 与失败前逐字相同 | **关闭** |

P2：本轮以 P0/P1 复跑为主；gate2 已返回 `E_UPSTREAM`，gate3 失败 detail 三字段齐全，`.inc` 成功写入后 P2-2 的 `.conf` 误提示不再触发；P2-1、P2-3 的 `p1Status` 只读分支、P2-4 未逐条独立复跑，保留为不阻断的观察项。

### §10.8 收尾与 G-29

- **宿主运行态零改动**：8787 仍返回 401；宿主无 18995 监听；`.kore-local.yaml` mtime 仍为 `2026-11-25 20:15:44 +08`；容器无 `-p` 映射。
- 容器 `kore-waf-p1-r2` 已 `docker rm -f`（exit 0），`docker ps -a` 无残留；宿主 `/tmp/kore-p1e2e-r2` 证据快照验收后删除。
- 提交：仅追加本报告文件，首行 `[agent:waf-p1-e2e]`；不 push、不 amend、不 `git add .`。具体追加提交 sha 见本轮回报 / `git log -- .agents/verify/waf-l7-p1-e2e.md`。

---

**§10 一句话结论**：修复后复跑 **PASS**——`p1Enable` HTTP 200 / coverage 2/2（`inc_sections=1` 辅助）、两个 server 的 UA/Referer/扫描矩阵全部符合预期、四道门负例均真返回 `E_INVALID` / `E_UPSTREAM` / `E_CONFLICT` / `E_UNSUPPORTED` 且无残留、`p1Disable` 删除两文件并恢复 200、幂等成立；P0-1/P0-2/P1-1/P1-2 全部关闭，无剩余 P0/P1。
