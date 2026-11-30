# WAF L7 CC 真实 nginx E2E 验收报告（task-34）

> owner：`waf-l7-e2e`（独立实测 agent）· 时间：2026-11-30 19:16–19:33 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；写域仅本文件。
> 被测：kore 当前 HEAD 构建的 `kored`（构建提交 `50b5ae2`）+ `waf` 0.7.0 快照包（`24b270f`）。
> 依据：`AGENTS.md` §0/G-29、ADR-0062 §3.3（三道门）、`kore-plugin-waf/internal/wafop/l7.go`、`info.json`、`.agents/verify/waf-l7-plugin-p0.md`。
> 边界：真容器全链路；宿主 8787 与主配置零改动；只提交本文件，不 push、不 amend、不 `git add .`。

## 0. 结论（先给结果）

| 验收项 | 结果 | 关键证据 |
| --- | --- | --- |
| 真限流生效 | **PASS** | `l7.enable(rate=2, burst=1, status=503)` → HTTP 200，`applied/verified/enabled=true`；串行 10 次 **2×200 + 8×503**；并发 10 次 **10×503**；nginx error.log 出现 `limiting requests ... zone "kore_waf_cc"` |
| `nginx -T` 含片段与 marker | **PASS** | `nginx -T` exit 0；dump 第 184–185 行为 `# configuration file /etc/nginx/conf.d/kore-waf-cc.conf:` 与 `# kore-waf-cc v1 ...` |
| `l7.disable` 清理与恢复 | **PASS** | 片段删除（`ls` exit 2）；`nginx -t` exit 0；`nginx -T` exit 0 且 marker 计数 0；旧 worker 排空后串行 10/10 200、并发 10/10 200 |
| 负例 A：移走 conf.d include | **PASS** | `l7.enable` → HTTP 501 `E_UNSUPPORTED`；`rolled_back=true`；片段不残留；`-t`/`-T` 均合法；错误可读 |
| 负例 B：写坏 conf.d 配置 | **PASS（无残留、不谎报）** | HTTP 502 `E_UPSTREAM`；片段已删；因注入的坏配置仍在，回滚后 `-t` 仍失败 → `rolled_back=false` + 指向 `changes.jsonl` 的 hint |
| 容器清理 | **PASS** | `docker rm -f` exit 0；`docker ps -a` 无残留 |
| 宿主 8787 / 主配置 | **零改动** | 全程无宿主运行态写操作；8787 仍在监听（未认证访问 401）；宿主 18992 未被占用；`.kore-local.yaml` mtime 仍为 2026-11-25 |

分级：**P0 = 0，P1 = 0，P2 = 3**（§7，均为提示/语义/文档口径，不阻断本次验收）。

## 1. 拓扑与快照

| 项 | 值 |
| --- | --- |
| 宿主 | `/home/pt/Work/GolandProjects/kore-pl/kore`，主实例仍监听 `127.0.0.1:8787`（本轮未登录、未改动） |
| 容器 | `kore-waf-l7-e2e`，ID `c0f1f574ed5b…`；镜像 `debian@sha256:1d04200c2ece…`（debian:12） |
| 容器内系统 | Debian 12 (bookworm)，`nginx/1.22.1`，`jq-1.6`，root 操作 |
| kored | 由 kore 构建提交 `50b5ae2100cd…` 构建；`kored version` = `kored 0.1.13 / 协议 kore.plugin.v1`；二进制 sha256 `7d132adf…` |
| waf 包 | 快照自 `kore-plugin-waf@e9cefa1` 的 `dist/waf-0.7.0.tar.gz`，复制到 `/tmp` 后使用；sha256 `24b270f13f8990493b71b76b5759af8349f45e2a1f61758ffeff52f281198ef8`，与仓库发布的 `.sha256` 文件一致 |
| 端口 | kored `127.0.0.1:18992`（容器内）；nginx `:80`（容器内访问 `127.0.0.1:80`）；**未做任何 `-p` 端口映射** |
| 路径 | kored state/run/log 均在容器 `/tmp/e2e/{state,run,log}`；片段 `/etc/nginx/conf.d/kore-waf-cc.conf`；nginx 主配置 `/etc/nginx/nginx.conf`（第 59 行 include conf.d） |
| 数据面 | 未接 nft / ModSecurity；本卡只测 L7 CC 片段链路 |

> 0.7.1 未使用：任务卡说明其可能在并发重建；本报告只对 0.7.0 快照包（sha 已记录）负责，避免混包。

构建命令（宿主，exit 0）：

```text
CGO_ENABLED=0 GOAMD64=v1 GOFLAGS= \
  go build -trimpath -buildvcs=false \
  -ldflags="-s -w -X main.version=0.1.13" \
  -o /tmp/kore-waf-l7-e2e/kored ./cmd/kored
# BUILD_EXIT=0
# kored version → kored 0.1.13 / 协议 kore.plugin.v1
```

> 版本漂移说明：任务开始首次读 HEAD 为 `b8d3838`，构建时 HEAD 已前移到 `50b5ae2`（并发 agent 提交）。本报告绑定构建提交 `50b5ae2`；不依赖后续提交。

## 2. 准备、安装与启动（命令 + 退出码）

| # | 命令（容器内除注明外） | 退出码 / HTTP | 关键输出 |
| --- | --- | --- | --- |
| 1 | `docker run -d --name kore-waf-l7-e2e --hostname kore-waf-l7 debian:12 sleep infinity` | 0 | 容器 ID `c0f1f574ed5b…` |
| 2 | `apt-get update -qq && apt-get install -y nginx curl procps ca-certificates passwd` | 0 | `nginx version: nginx/1.22.1`；`curl` 可用 |
| 3 | `apt-get install -y jq` | 0 | `jq-1.6` |
| 4 | `kored install --config /tmp/e2e/config.yaml --package /tmp/e2e/waf-0.7.0.tar.gz --sha256 24b270f…` | 0 | `installed waf 0.7.0`；`plugins/waf/current -> 0.7.0` |
| 5 | `nginx`（启动） | 0 | `curl http://127.0.0.1:80/` → **200**（启用前基线） |
| 6 | `kored serve --config /tmp/e2e/config.yaml`（后台） | — | `curl /-/healthz` → **200**；日志 `kore ready pid=3448 version=0.1.13` |
| 7 | `POST /api/v1/auth/login`（cookie jar） | **200** | `{"authenticated":true,"expires_at":"2026-11-30T23:23:11Z"}`；下发 `kore_session`（HttpOnly）与 `kore_csrf`（双提交用，值已脱敏） |
| 8 | `POST /api/v1/plugins/waf/enable`（带 CSRF） | **200** | `state:"stopped"→desired:"enabled"`；lazy 插件待首次调用冷启 |
| 9 | `POST /api/v1/invoke/waf/waf.l7.status` | **200** | `available=true`，`fragment.exists=false`，`dump.checked=true/ok=true/contains_marker=false`，`enabled=false` |

安装方式说明：`waf` 0.7.0 用停服 CLI 单包安装（`kored install`，ADR-0063 离线路径）。原因：`install` 与 `serve` 独占同一个 bbolt `state.db`，服务运行时会撞锁（工具自身也这样提示）；在线商店安装需要已验签索引与 `download_url`，本容器无索引仓。**登录后的启用、`l7.status/enable/disable` 全部走真实 HTTP API（cookie + CSRF 双提交）**。

插件冷启证据（kored 日志）：

```text
INFO 已创建插件系统用户 plugin_id=waf user=kore-waf uid=999 gid=998
INFO 以低权身份拉起插件进程 plugin_id=waf pid=3533 user=kore-waf(uid=999,gid=998)
INFO 插件就绪 plugin_id=waf socket=/tmp/e2e/run/plugins/waf.sock
```

## 3. 正向：`l7.enable` 与真实限流

请求：

```http
POST /api/v1/invoke/waf/waf.l7.enable
Cookie: kore_session=***; kore_csrf=***
X-Kore-CSRF: ***
{"rate":2,"burst":1,"status":503,"confirm":true}
```

响应：**HTTP 200**

```json
{"applied":true,"verified":true,"enabled":true,
 "fragment":{"path":"/etc/nginx/conf.d/kore-waf-cc.conf","exists":true,"size":209,
   "sha256":"85d80bb64b16ca3516ef7ea7f2c8aaf3c524641a118eff7bf6a0aec3aaf26f80",
   "marker_present":true,"rate":2,"burst":1,"status":503},
 "rate":2,"burst":1,"status":503,
 "steps":[
   {"action":"waf-conf-write","ok":true,"detail":"已写入 /etc/nginx/conf.d/kore-waf-cc.conf（209 字节，内容策略 nginx.waf.v1）"},
   {"action":"nginx-test","ok":true,"detail":"nginx -t 通过"},
   {"action":"nginx-dump","ok":true,"detail":"nginx -T 通过"},
   {"action":"nginx-reload","ok":true,"detail":"nginx -s reload 成功"}]}
```

落盘片段（209 字节，属主 root:root，mode 0644）：

```nginx
# kore-waf-cc v1 - generated by kore-plugin-waf (nginx.waf.v1); do not edit
limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=2r/s;
limit_req zone=kore_waf_cc burst=1 nodelay;
limit_req_status 503;
```

`nginx -t` / `nginx -T`（均 exit 0）与 dump 片段：

```text
$ nginx -t
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
NGINX_T_EXIT=0

$ nginx -T > nginx-T-after-enable.txt ; echo $?
NGINX_T_DUMP_EXIT=0

60:	include /etc/nginx/conf.d/*.conf;
184:# configuration file /etc/nginx/conf.d/kore-waf-cc.conf:
185:# kore-waf-cc v1 - generated by kore-plugin-waf (nginx.waf.v1); do not edit
186:limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=2r/s;
187:limit_req zone=kore_waf_cc burst=1 nodelay;
188:limit_req_status 503;
```

### 3.1 状态码分布（同一客户端 127.0.0.1）

| 场景 | 命令 | 分布 |
| --- | --- | --- |
| 串行 10 次 | `for i in $(seq 1 10); do curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:80/; done` | **200 ×2，503 ×8** |
| 并发 10 次 | `seq 1 10 \| xargs -P10 -I{} sh -c 'curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:80/'` | **503 ×10** |

串行明细：`1 200 / 2 200 / 3 503 / 4 503 / 5 503 / 6 503 / 7 503 / 8 503 / 9 503 / 10 503`。

nginx error.log 直接证明是 `limit_req` 在工作（节选，容器 UTC 时间）：

```text
2026/11/30 11:23:47 [error] 3570#3570: *18 limiting requests, excess: 1.900 by zone "kore_waf_cc", client: 127.0.0.1, server: _, request: "GET / HTTP/1.1", host: "127.0.0.1"
2026/11/30 11:23:47 [error] 3569#3569: *17 limiting requests, excess: 1.900 by zone "kore_waf_cc", client: 127.0.0.1, ...
2026/11/30 11:23:47 [error] 3571#3571: *19 limiting requests, excess: 1.900 by zone "kore_waf_cc", client: 127.0.0.1, ...
```

判读：`rate=2r/s + burst=1 nodelay` 下，同一 IP 瞬时 10 连发只有前 2 个立刻放行，其余立即 503（`nodelay` 不排队）；并发 10 个几乎同一瞬间到达，令牌被最先生效的请求取走，其余全部 503。**不是"应返回 200 却 503"**——超速请求本就是 503，未超速的前 2 个是 200。

## 4. `l7.disable`：清理、`-T` 与请求恢复

请求 `{"confirm":true}` → **HTTP 200**：

```json
{"applied":true,"verified":true,"enabled":false,
 "fragment":{"path":"/etc/nginx/conf.d/kore-waf-cc.conf","exists":false,"size":0,"marker_present":false},
 "steps":[{"action":"waf-conf-delete","ok":true,"detail":"已删除 /etc/nginx/conf.d/kore-waf-cc.conf（内核已先备份）"},
          {"action":"nginx-test","ok":true,"detail":"nginx -t 通过"},
          {"action":"nginx-reload","ok":true,"detail":"nginx -s reload 成功"}]}
```

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 片段消失 | `ls -l /etc/nginx/conf.d/kore-waf-cc.conf` | exit 2（No such file） |
| 语法仍合法 | `nginx -t` | exit 0 |
| dump 仍合法且无 marker | `nginx -T`；`grep -c kore-waf-cc` | exit 0；**marker 计数 0** |
| 请求恢复 | 排空后串行 10 次 | **10/10 200** |
| 请求恢复（并发） | 排空后并发 10 次 | **10/10 200** |
| 状态接口 | `waf.l7.status` | HTTP 200，`enabled=false`、`dump.ok=true`、`contains_marker=false` |

### 4.1 reload 排空窗口（实测，P2-1）

`l7.disable` 返回后**立即**发 25 个快速请求（不 sleep），再隔 2s 复测：

| 探针序列 | 结果 |
| --- | --- |
| 第 1–2 个 | 200（旧 worker 中该 IP 的令牌桶已被前面请求打空，仍按旧配置计数） |
| 第 3–15 个 | 503（旧 worker 仍按旧 `limit_req` 配置处理） |
| 第 16–25 个 | 200（新 worker 接管，配置中已无 `limit_req`） |
| 整段耗时 | 约 132 ms（首个 200 到末个 200）；最后一个 503 在第 15 个、约 78 ms 处 |
| 2s 后复测 10 次 | **10/10 200** |

结论：**"配置级恢复"是即时的**（片段、`-T`、reload 全部成功）；**"所有旧 worker 完全停止按旧配置限流"有一个毫秒级排空窗口**（本次约 80 ms，实测未超过 1s）。这是 nginx graceful reload 的固有语义，不是片段残留或回滚失败。见 §7 P2-1。

## 5. 负例：失败必须回滚、不许假成功

### 5.1 负例 A：把 conf.d include 临时移走（生效性门，第 3 道门）

```text
sed -i 's|^\(\s*\)include /etc/nginx/conf.d/\*.conf;|\1# [negative-test] include /etc/nginx/conf.d/*.conf;|' /etc/nginx/nginx.conf
nginx -t        → exit 0（移走 include 后宿主配置仍合法）
nginx -s reload → exit 0
nginx -T | grep -c kore-waf-cc → 0（dump 已不含片段）
```

调用 `l7.enable`（同参数）→ **HTTP 501 `E_UNSUPPORTED`**：

```json
{"code":"E_UNSUPPORTED",
 "message":"片段已写入，但 nginx -T 的配置 dump 里没有 kore-waf-cc（写了但没生效）：nginx: the configuration file /etc/nginx/nginx.conf syntax is ok",
 "detail":"{\"hint\":\"宿主 /etc/nginx/conf.d 可能没有被 include 在 http 上下文（例：确认 nginx.conf 含 include /etc/nginx/conf.d/*.conf;）\",\"rolled_back\":true,\"steps\":[{\"action\":\"waf-conf-delete\",\"ok\":true,\"detail\":\"已删除新写入的片段\"},{\"action\":\"nginx-test\",\"ok\":true,\"detail\":\"回滚后 nginx -t 通过\"}]}",
 "hint":"宿主 /etc/nginx/conf.d 可能没有被 include 在 http 上下文（例：确认 nginx.conf 含 include /etc/nginx/conf.d/*.conf;）"}
```

| 回滚验收项 | 结果 |
| --- | --- |
| 片段不残留 | `ls /etc/nginx/conf.d/kore-waf-cc.conf` → exit 2（不存在） |
| 回滚后 `nginx -t` 合法 | exit 0 |
| 回滚后 `nginx -T` 合法 | exit 0 |
| 回滚后 dump 无 marker | `grep -c kore-waf-cc` → 0 |
| 错误可读 | `rolled_back=true` + 中文 hint + 失败步骤（delete 成功、`-t` 通过） |

恢复 include（`cp nginx.conf.orig /etc/nginx/nginx.conf`）后 `nginx -t` exit 0；后续正常。

### 5.2 负例 B：写坏一个 conf.d 配置（语法门，第 2 道门）

```text
printf 'this_is_invalid_directive on;\n' > /etc/nginx/conf.d/broken-kore-e2e.conf
nginx -t → exit 1：unknown directive "this_is_invalid_directive" in /etc/nginx/conf.d/broken-kore-e2e.conf:1
```

调用 `l7.enable` → **HTTP 502 `E_UPSTREAM`**：

```json
{"code":"E_UPSTREAM",
 "message":"nginx -t 未通过，CC 防护未生效：... unknown directive \"this_is_invalid_directive\" in /etc/nginx/conf.d/broken-kore-e2e.conf:1",
 "detail":"{\"hint\":\"回滚未完成：回滚后 nginx -t 仍未通过；请用内核 changes.jsonl 里本次动作的备份恢复 /etc/nginx/conf.d/kore-waf-cc.conf\",\"rolled_back\":false,\"steps\":[{\"action\":\"waf-conf-delete\",\"ok\":true,\"detail\":\"已删除新写入的片段\"},{\"action\":\"nginx-test\",\"ok\":false,\"detail\":\"... unknown directive ...\"}]}",
 "hint":"回滚未完成：回滚后 nginx -t 仍未通过；请用内核 changes.jsonl 里本次动作的备份恢复 /etc/nginx/conf.d/kore-waf-cc.conf"}
```

实测判读（**如实记录，不把它包装成 `rolled_back=true`**）：

| 检查 | 结果 |
| --- | --- |
| 片段是否残留 | **不残留**：`/etc/nginx/conf.d/kore-waf-cc.conf` 不存在 |
| 回滚步骤 | 步骤 1 `waf-conf-delete` ok=true；步骤 2 `nginx-test` ok=false（失败原因是注入的 `broken-kore-e2e.conf`，不是片段） |
| `rolled_back` 字段 | **false**——语义是"回滚后 `-t` 仍未通过"，不是"片段没删" |
| 宿主配置修复后 | 删除注入的坏文件 → `nginx -t` exit 0；`nginx -T` exit 0；marker 计数 0 |
| 备份账本 | `/tmp/e2e/state/changes.jsonl` 有本次 `waf-conf-write` 与紧随的 `waf-conf-delete` 记录（删前备份到 `state/backups/waf/<ts>/kore-waf-cc.conf`） |

负例 B 的价值：证明插件在"宿主本来就坏"时**不谎报成功**，且片段确实被删除；同时也暴露了提示文案问题（§7 P2-2）。

## 6. 命令、退出码与 HTTP 汇总

| 阶段 | 命令 | 退出码 / HTTP |
| --- | --- | --- |
| 构建 | `go build ... -o /tmp/kore-waf-l7-e2e/kored ./cmd/kored`（宿主） | 0 |
| 建容器 | `docker run … debian:12 sleep infinity` | 0 |
| 装依赖 | `apt-get install … nginx curl …` | 0 |
| 装插件 | `kored install --package … --sha256 24b270f…` | 0（`installed waf 0.7.0`） |
| 起 nginx | `nginx` | 0；`GET /` 200 |
| 起 kored | `kored serve --config …` | 后台；`/-/healthz` 200 |
| 登录 | `POST /api/v1/auth/login` | 200 |
| 启用插件 | `POST /api/v1/plugins/waf/enable` | 200 |
| 裸方法名（对照） | `POST /api/v1/invoke/waf/l7.status` | **400 `E_INVALID`**（"方法 l7.status 的域与插件 waf 不一致"） |
| 状态（域限定） | `POST /api/v1/invoke/waf/waf.l7.status` | 200 |
| 启用 CC | `POST /api/v1/invoke/waf/waf.l7.enable` | 200（`applied/verified/enabled=true`） |
| 语法门 | `nginx -t` | 0 |
| 生效性门 | `nginx -T`（保存 dump） | 0；含 `kore-waf-cc` 与 marker |
| 限流串行 | 10 × `curl` | 200×2，503×8 |
| 限流并发 | `xargs -P10` 10 × `curl` | 503×10 |
| 关闭 CC | `POST /api/v1/invoke/waf/waf.l7.disable` | 200（`applied/verified=true`） |
| 关闭后片段 | `ls /etc/nginx/conf.d/kore-waf-cc.conf` | 2（不存在） |
| 关闭后语法 | `nginx -t` / `nginx -T` | 0 / 0；marker 0 |
| 关闭后请求 | 10 串行（排空后） | **10×200** |
| 负例 A | `l7.enable`（include 已移走） | **501 `E_UNSUPPORTED`**；`rolled_back=true` |
| 负例 A 回滚后 | `ls` 片段 / `nginx -t` / `nginx -T` | 2 / 0 / 0；marker 0 |
| 负例 B | `l7.enable`（conf.d 已写坏） | **502 `E_UPSTREAM`**；片段已删；`rolled_back=false`（宿主预坏） |
| 负例 B 清理后 | `nginx -t` / `nginx -T` | 0 / 0；marker 0 |
| 最终状态 | `waf.l7.status` / 10 请求 | 200（`enabled=false`）/ 10×200 |
| 删容器 | `docker rm -f kore-waf-l7-e2e` | 0；`docker ps -a` 无残留 |

## 7. 问题分级（P0–P2）

### P0（安全 / 数据 / 核心功能失效）
无。

### P1（功能不可用或误导会造成错误操作）
无。

### P2

**P2-1（语义/文档）：`l7.disable` 的 `verified` 是"配置级已生效"，不是"所有旧 worker 已停止按旧配置限流"。**
实测 disable 返回后立即发 25 个快速请求，仍有 13 个 503（约 78 ms 内），新 worker 接管后恢复 200（2s 后 10/10 200）。这是 nginx graceful reload 的排空窗口，不是片段残留；但用户按"请求应立刻恢复 200"验收会误判失败。建议在 `l7.disable` 的 hint 或 README 加一句"reload 后旧 worker 排空通常 <1s，立即探针可能仍命中旧限流"，或让 E2E/验收脚本先等待排空。

**P2-2（提示文案）：负例 B 的回滚提示会把"宿主配置预先损坏"误指为"回滚未完成，请恢复片段"。**
`l7Failure` 在 `rollbackErr != nil` 时统一输出"回滚未完成：…；请用内核 changes.jsonl 里本次动作的备份恢复 /etc/nginx/conf.d/kore-waf-cc.conf"。但本次启用前片段**本不存在**，回滚是"删除新片段"且已成功；按提示去恢复备份反而会把不该存在的片段写回。建议：`rollbackAfterEnable` 返回"已删除"时，hint 区分"片段已回滚删除，宿主 nginx 配置在本次操作前已非法，请先修复宿主配置（例如 `nginx -t` 指向的坏文件）"；仅在"原来有片段、写回失败"时才提示用 `changes.jsonl` 恢复。

**P2-3（字段语义）：`rolled_back=false` 与 `steps` 中"删除成功"并列时容易被读成"片段没回滚"。**
`rolled_back` 当前表示"回滚后 `nginx -t` 仍通过（完整回滚成功）"，不是"已执行回滚动作"。负例 B 里删除动作成功但 -t 因宿主坏而失败，字段为 false。建议拆成 `reverted`（回滚动作是否完成）与 `config_valid`（回滚后 -t 是否通过），或在文档/hint 中显式定义。

### 观察（P3，仅文档口径）
- HTTP 调用名必须带插件域：`POST /api/v1/invoke/waf/waf.l7.status` 成功；`POST /api/v1/invoke/waf/l7.status` 返回 400 `E_INVALID`。P0 报告写的"分派层同时接受裸 `l7.*`"只在插件内部分派成立；对外 HTTP 入口遵循协议 `<plugin-id>.<action>`。建议 README/验收脚本统一写域限定名，避免调用方踩空。

## 8. 诚实边界（本报告不覆盖什么）

1. **单容器、非真机**：debian:12 单容器；kored 以 root 在容器内运行；无 systemd（kored 日志明确降级 `未检测到 systemd`），cgroup 限额不生效（`cgroup 委派不可写`），SELinux/AppArmor 不可用。真机 systemd/cgroup/降权路径未在本轮验证。
2. **单一客户端 IP**：所有限流请求来自 `127.0.0.1`；未验证多 IP 隔离、IPv6、代理 `X-Forwarded-For` 场景。
3. **单一参数档**：只测 `rate=2, burst=1, status=503`，10 个串行/并发探针；未做 429、超大 rate、burst=0、长时间稳定性/压测。
4. **nginx 版本与布局**：Debian 包 `nginx/1.22.1`，标准 `include /etc/nginx/conf.d/*.conf;`（http 上下文）；未测非标准 include 布局、容器外 nginx、reload 信号权限差异。容器内 80 端口未映射到宿主，宿主无法访问该 nginx。
5. **包与版本**：只用 `waf` 0.7.0 快照（sha `24b270f…`）；0.7.1 并发重建中，未使用，本报告不对其负责。kored 构建提交 `50b5ae2`（任务期间主线从 `b8d3838` 前移）。
6. **未覆盖的能力面**：nft 数据面（`nft-init`/封禁/规则）未执行（容器无 nft，本卡只验 L7 CC）；ModSecurity/Coraza 引擎未接；TLS/HTTP2 未测。
7. **未做的校验**：未跑 `make check` 全量门禁；本报告是运行态 E2E，不是代码质量门禁报告。插件 `l7.disable` 的幂等路径（片段本不存在时 `already_disabled=true`）未单独实测。

## 9. 收尾与 G-29 声明

- **本轮是否改动主实例运行态配置：否。** 未执行任何指向宿主 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 的写操作；宿主只做了只读 `stat`、`ss`、`curl`（8787 返回 401，未登录）。`.kore-local.yaml` mtime 仍为 `2026-11-25 20:15:44 +08`，早于本任务。
- 宿主 8787 仍在监听；宿主 18992 空闲（容器未发布端口）。
- 容器 `kore-waf-l7-e2e` 已删除（`docker rm -f` exit 0，`docker ps -a` 无残留）；容器内 `/tmp/e2e` 随容器销毁。
- 宿主临时构建产物与证据快照在 `/tmp/kore-waf-l7-e2e`，提交前删除；工作区只新增本报告文件。
- 提交：仅 `git add .agents/verify/waf-l7-e2e.md` → `git commit -- .agents/verify/waf-l7-e2e.md`，首行 `[agent:waf-l7-e2e]`；不 push、不 amend、不 `git add .`。

---

**一句话结论**：WAF L7 CC 在真实 nginx 上按 `rate=2/burst=1/status=503` 生效（串行 2×200+8×503，并发 10×503），`-T` 可见片段与 marker；`disable` 后片段与 marker 消失、排空后请求恢复 200；负例 A 回滚完整（`rolled_back=true`），负例 B 片段不残留且如实报告宿主预坏（`rolled_back=false`）；P0/P1 为 0，P2 为 3 条提示/语义问题。
