# task-77 验收报告：site TLS 监听端口配置 + 重渲染保持（0.10.2）

> owner：`site-tlsport`（执行 agent）· 时间：2026-12-01 02:11–02:25 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（本报告唯一写域）· 被测仓：`kore-plugin-site`
> 依据：`.agents/verify/waf-l7-p1-tls-multiip.md` §9 P2-1/P2-2、ADR-0068 §3.2（v2 固定 include 契约）、ADR-0069（默认站点根裁决）、`kore-plugin-site/{ssl,parse,render,state,vhost,edit,get}.go`
> 执行契约：端口配置必须持久化且 create/edit/list 触发的所有重渲染路径不覆盖；默认 443 向后兼容。不 push、不 amend、不 `git add .`。

## 0. 结论（先给结果）

**task-77 全部验收项 PASS。** `site.bindSSL` 新增 `tls_port`（默认 443，1–65535，禁止与站点 HTTP 端口相同）；端口以 vhost 的 `listen <port> ssl;` 为唯一事实来源，create 覆盖、`applyEdit` 编辑与 `list` 触发的 v2 全量重渲染都走「解析 → 改状态 → 整体重渲染」，8443 在三类路径后仍是 8443。`force_https` 的 301 目标在非 443 时带 `:<port>`，避免跳回未监听的 443。版本 0.10.1 → 0.10.2，`make dist` 两次逐字节同 sha。

| 验收项 | 结果 | 关键证据 |
| --- | --- | --- |
| 端口默认 443 向后兼容 | **PASS** | 不传 `tls_port` 渲染 `listen 443 ssl;`，与 0.10.1 逐字一致；既有测试全绿 |
| 自定义 8443 渲染 | **PASS** | `bindSSL {tls_port:8443, force_https:false}` → `listen 80;` + `listen 8443 ssl;`，无 `listen 443 ssl` |
| create/edit/list 重渲染保持 8443 | **PASS** | `setIndex` / `create` / `list`（含 v1→v2 升级）后仍 8443；`render(parse(vhost))` 逐字节幂等 |
| 非法端口拒绝 | **PASS** | 0 / -1 / -443 / 65536 / 70000 → `E_INVALID`「tls_port 必须在 1..65535」 |
| HTTP 端口冲突拒绝 | **PASS** | 站点 port=8443 + tls_port=8443 → `E_INVALID`「不能与站点 HTTP 监听端口相同」 |
| v2 策略校验通过 | **PASS** | 8443 片段：每 server 恰好一条固定 include，剥 include 后过 `pluginapi.ValidateNginxVHostFragment`（v1 全量） |
| 权限错误可操作 | **PASS** | 443 绑定权限被拒 → `E_NEED_ROOT`，message 点名特权端口，hint 含 `CAP_NET_BIND_SERVICE` / `8443` |
| 版本 / 文档 / dist | **PASS** | 0.10.2（info/manifest/CHANGELOG/README/CONTRIBUTING）；dist 两次 sha 相同 |

## 1. 问题与契约

`waf-l7-p1-tls-multiip.md` 的两条实证是本卡的输入：

| 编号 | 事实 | 本卡处置 |
| --- | --- | --- |
| P2-1 | `site.bindSSL` 的 TLS 监听硬编码 `listen 443 ssl`（0.10.1 `render.go:66`；`parse.go:144` 同口径），`site.create {port:8443}` + `bindSSL` 只能得到「8443 明文 + 443 TLS」 | 新增受控参数 `tls_port`，渲染 `listen <port> ssl` |
| P2-2 | 任何 site 业务方法都会触发 v2 幂等重渲染；手工把 `listen 443 ssl` 改成 8443 后，一次 `site.list` 即被覆盖 | 端口写入 vhost 自身并新增 `parseSSLListenPort`，重渲染时从文件解析；禁止用「手工改文件」作为产品能力 |

ADR-0068 §3.2 的硬约束一行未动：每个 `server {}` 仍恰好一条固定 `include /etc/nginx/conf.d/kore-waf-*.inc;`，位置在 listen/server_name/TLS 之后、root 之前，且 301 跳转 server 的 include 仍在 `return` 之前。ADR-0069 的默认根 `/var/www/<domain>` 未改动。

## 2. 端口方案（状态模型）

**唯一事实来源 = vhost 文件**（本仓既有设计，README「L2 配置的唯一事实来源就是 vhost 文件本身」）：

- `sslState` 新增 `TLSPort int`（`state.go`）。0 表示旧 vhost 未记录/手工片段缺失，渲染时回退默认 443；解析与渲染都只认该字段。
- `parseSSLListenPort`（`parse.go`）从 ssl 块内只取带 `ssl` 选项的 `listen <port> ssl[ ...];`；明文 `listen` 仍由 `parseListenPort` 处理。旧 vhost（固定 443）解析为 443。
- `writeSSLBlock`（`render.go`）输出 `listen <tlsPort> ssl;`，默认值仍是 443。
- `site.bindSSL` 新增 `tls_port` 入参（`*int`，`omitempty`）：省略时已绑定 SSL 的站点保持原端口（编辑不重置），未绑定的站点用 443；显式传 0/负数/越界按非法端口拒绝，不静默回退。
- `site.get` 的 `ssl` 子视图新增 `tls_port`，回读实际生效端口。
- `force_https` 的跳转：默认 443 保持 `return 301 https://$host$request_uri;` 逐字不变；非 443 写 `return 301 https://$host:<port>$request_uri;`。

**为什么不加第二份状态文件**：`create`（`vhost.go:createLocked`）、全部 L2 编辑（`edit.go:applyEdit`）、`list` 触发的 v2 全量重渲染（`vhost.go:runV2UpgradeFromManifest`）都是 `renderVHost(parseSiteState(...))`。把端口放进这个既有逆运算，三类路径自动一致；加状态文件反而会制造「文件 A 说 8443、vhost 说 443」的分叉。

## 3. 端口状态表（实测）

| 场景 | 请求 | vhost 关键行 | `site.get.ssl.tls_port` |
| --- | --- | --- | --- |
| 默认（0.10.1 兼容） | `bindSSL` 不传 `tls_port` | `listen 443 ssl;`（恰好 1 次） | 443 |
| 自定义 + 双协议 | `tls_port=8443, force_https=false` | `listen 80;` + `listen 8443 ssl;`，无 443 ssl | 8443 |
| 省略参数再绑定 | 已有 8443，第二次 `bindSSL` 只改 `force_https` | `listen 8443 ssl;`（保留） | 8443 |
| force_https 跳转（8443） | `tls_port=8443`（默认 force_https） | `return 301 https://$host:8443$request_uri;` | 8443 |
| force_https 跳转（443） | 默认 | `return 301 https://$host$request_uri;`（逐字不变） | 443 |
| 非法端口 | `tls_port` = 0/-1/-443/65536/70000 | 不落盘（vhost 字节不变） | —（`E_INVALID`） |
| HTTP 端口冲突 | 站点 port=8443 + `tls_port=8443` | 不落盘（vhost 字节不变） | —（`E_INVALID`） |

## 4. 重渲染保持证据

新增 `l2_tlsport_test.go`，`TestTLSPortSurvivesAllRerenderPaths` 在每次操作后同时断言：`listen 8443 ssl;` 在位、无 `listen 443 ssl`、`parseSiteState` 得 8443、且 `renderVHost(parseSiteState(content))` 与原文件**逐字节相等**（证明端口不是被某条路径「碰巧保留」，而是解析/渲染互逆）：

| 阶段 | 触发的重渲染路径 | 结果 |
| --- | --- | --- |
| `site.setIndex` | `applyEdit`：读 → parse → mutate → render | 8443（PASS） |
| `site.create`（同域名再覆盖） | `createLocked`：解析旧 vhost → 改 root/port → render | 8443（PASS） |
| `site.list` | `newSiteService → newVHostStore → runV2UpgradeFromManifest` | 8443（PASS） |
| v1 形态 vhost + `site.list` | `runV2UpgradeFromManifest` 真实写盘（`rewritten=1`） | 升级为 v2 且保留 8443（PASS） |

v1→v2 升级用例的运行日志（`TestV2UpgradePreservesCustomTLSPort`）：

```text
2026/12/01 02:23:09 INFO site vhost 已按 nginx.vhost.v2 重渲染 total=1 rewritten=1
  already_current=0 disabled=0 server_blocks=1 test_passed=true reloaded=true verified=true
--- PASS: TestV2UpgradePreservesCustomTLSPort
```

覆盖度契约未回归：`TestCustomTLSPortPassesV2Policy` 断言 8443 片段 `server {` 数 == 固定 include 行数，剥掉 include 后过内核 v1 策略（`pluginapi.DefaultNginxPolicy()`，测试布局仅追加临时目录的站点根/证书前缀）；既有 `v2upgrade_test.go` 的 include 位置/计数/回退用例全绿。

## 5. 校验与可操作错误文案

| 类别 | 触发 | 错误码 / 文案要点 |
| --- | --- | --- |
| 端口范围 | `tls_port` ∉ [1,65535]（含显式 0/负数） | `E_INVALID`「tls_port 必须在 1..65535（当前 N）：443 是默认 HTTPS 端口，自定义 HTTPS 常用 8443」 |
| 端口冲突 | `tls_port` == 站点 HTTP `port` | `E_INVALID`「tls_port 不能与站点 HTTP 监听端口相同（当前都是 N）：同一地址:端口不能同时以明文和 ssl 监听。请把 tls_port 改为其他端口（例如 8443/9443），或先调整站点 port 后再绑定证书」 |
| 权限（特权端口） | TLS 端口 <1024 且 nginx 校验/重载输出命中权限被拒（`permission denied` / `operation not permitted` / `failed (13`） | `E_NEED_ROOT`；message「nginx 绑定 TLS 端口失败（TLS 端口 N 是特权端口：<1024 需要 root 或 CAP_NET_BIND_SERVICE）」；`detail.hint` 给出「以 root 启动 Kore / 让 nginx master 持 CAP_NET_BIND_SERVICE / 改用 ≥1024 端口（如 8443）」 |
| 权限（非特权端口） | 8443 同样权限被拒 | 保持通用 `E_NEED_ROOT`，**不**误归因为「特权端口」（反例用例 `non_privileged_not_misattributed`） |

权限文案只在命令真实失败且输出确含权限标记时接管（`applyOption` 钩子，仅 `bindSSL` 注册）；写通道需要 root、语法错误等其它失败保持原错误语义，不做错误归因。

## 6. 测试与退出码（HEAD `031a528` 上执行）

| # | 命令 | 退出码 / 观测 |
| --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/tmp/gocache-siteport GOTMPDIR=/tmp/gotmp-siteport go test -count=1 ./...` | **0**；`ok github.com/pengtang1024/kore-plugin-site 1.085s`、`tests/boundary 7.721s`、`tests/fault 2.633s`、`tests/e2e [no test files]` |
| 2 | `... go vet ./...` | **0**（无输出） |
| 3 | `gofmt -l .` | 无输出（0 行） |
| 4 | 定向用例（默认/8443/重渲染/冲突/非法/v2/权限/跳转）`go test -count=1 -run '...' -v .` | **0**，全部 PASS（含 v1→v2 升级用例 `rewritten=1`） |
| 5 | `git status --short` | 0 行（工作树干净；`dist/`、`bin/` 均被 `.gitignore` 忽略） |

新增用例清单：`l2_tlsport_test.go` 共 9 个测试函数（含范围/冲突/权限子用例）；未修改任何既有测试文件、未放宽任何断言。

## 7. 版本与文档

- `info.json` / `manifest.json`：`0.10.1` → `0.10.2`；`requires_kore` 不变（`>=0.1.15 <0.2.0`），协议与方法能力表零变更（`bindSSL` 增可选入参、结果增字段属兼容扩展）。
- `CHANGELOG.md`：新增 `[0.10.2]`（新增 / 修复 / 测试三节）。
- `README.md`：`site.get`、`site.bindSSL`、`site.unbindSSL` 行与 L2 SSL 段落更新；构建/发布产物版本号同步 0.10.2。
- `CONTRIBUTING.md`：`make dist` 产物名与发版 tag 示例同步 0.10.2。
- 明确未改：`info.json` 的 root_actions / 文件写策略、`go.mod`、内核 `pkg/pluginapi`、其它插件仓、运行实例。

## 8. dist（位级可复现）

`GOWORK=off GOCACHE=/tmp/gocache-siteport GOTMPDIR=/tmp/gotmp-siteport make dist` 连跑两次（均 exit 0），第二次与第一次 `cmp` 逐字节相同：

```text
sha256=5a8e3aa9055de2cb9f9d32cc1f3674839a66879d4cf1a707152e3edbfff5a8d4
file=dist/site-0.10.2.tar.gz
size=2973597（包内 info.json size_bytes=2973598，偏差 1 ≤ 2 的收口口径）
sidecar=dist/site-0.10.2.tar.gz.sha256 内容与实算一致
items=info.json / bin/site / SHA256SUMS（顺序与 Makefile 契约一致）
包内 version=0.10.2、size_bytes=2973598
```

> 说明：第一次提交（`23238d9`）后的 dist sha 为 `9a3e93b2…`；补上「force_https 跳转带端口」修复后重新出包，最终 sha 以本节的 `5a8e3aa9…` 为准。同一 `id@version` 只允许一个 sha——本卡未推送、未发版，最终产物即本节值。

## 9. 提交（不 push / 不 amend / 不 `git add .`）

`kore-plugin-site`（分支 `develop`，基线 `68949ca`）：

| 提交 | 内容 |
| --- | --- |
| `23238d9` `[agent:site-tlsport] feat(site): bindSSL 支持自定义 TLS 端口且重渲染不覆盖（0.10.2）` | 端口状态/解析/渲染/校验/权限文案 + 新增 `l2_tlsport_test.go` + 版本与文档 |
| `031a528cfecd7d9130f47ad3e15ed051b877a5fd` `[agent:site-tlsport] fix(site): force_https 跳转目标使用实际 TLS 端口（0.10.2）` | 301 目标带实际端口 + 用例 + 文档 + 重打 dist |

`git diff --name-only 68949ca..HEAD` 仅含本卡写域：`CHANGELOG.md CONTRIBUTING.md README.md edit.go get.go info.json l2_tlsport_test.go manifest.json parse.go render.go sites.go ssl.go state.go`；`dist/` 未提交（`.gitignore` 忽略）。

本报告文件的 kore 提交 sha 在提交后产生，见 task-77 回报；为遵守「不 amend」，本文件内容不包含该 sha 本身。

## 10. 残余风险（诚实边界）

1. **未在真 nginx 容器重跑 8443 TLS 握手**：本卡验证为单测（`nginx -t/-s reload/-T` 用 fake 命令）与策略等价校验；真机 TLS 行为在 task-75 报告中是「产品渲染 + 手工 2 行适配」，本版本消除了该适配需求，但真容器 8443 TLS 往返未在本卡复测。建议后续用 `waf-l7-p1-tls-multiip.md` 同构容器做一次 `bindSSL {tls_port:8443}` 直出验证。
2. **权限错误依赖 nginx 输出标记**：若 nginx 把 bind 失败只写 error_log、`-s reload` stderr 为空，则插件拿到不到权限标记，会走通用 `E_UPSTREAM`（不会误报特权端口）。这是「不把未知归因为权限」的取舍。
3. **同端口多站点未做冲突拦截**：不同站点使用相同 TLS 端口（不同 `server_name`/SNI）是合法 nginx 配置，本卡不将其判为冲突；跨站点端口占用（如两个站点都想抢同一 IP 的同一端口且无 SNI 区分）不在本卡判据内。
4. **旧 vhost 的手工破坏未自动修复**：若 ssl 块内被人为删掉 `listen ... ssl`，解析回退 443 并在下次重渲染写出 443（不猜端口）。属「配置被改坏」而非升级路径，按既有 fail-safe 口径处理。
5. **`docs/DETAIL.*.md` 未同步**：任务卡只要求 info/manifest/CHANGELOG/README/CONTRIBUTING；7 语 DETAIL 文档仍写「默认附 80→443 跳转」（默认值仍成立，但未提及自定义端口），登记为文档漂移，待文档批次统一更新。
6. **未跑 `make check` 全目标**：验收命令为任务卡指定的 `go test ./...` + `go vet`；`make check` 还包含 race 段（未在本卡要求内），未作为门禁结论。
7. **测试资产说明**：新增 `l2_tlsport_test.go` 是本卡第 3 项明确要求的用例；未修改既有测试、未调整任何评分/门禁阈值，不存在以改尺子换通过的行为。

## 11. 一句话结论

`site.bindSSL` 现在可按 `tls_port` 渲染 `listen <port> ssl`（默认 443 逐字兼容），端口写在 vhost 里并被 create/edit/list（含 v1→v2 全量重渲染）从同一逆运算原样保留，范围/冲突/特权端口权限错误都可操作；0.10.2 的 `make dist` 两次同 sha `5a8e3aa9…`，全量测试与 vet exit 0。
