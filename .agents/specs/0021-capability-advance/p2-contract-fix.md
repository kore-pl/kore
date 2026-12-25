> 状态: 已完成 · 里程碑: M5 · 依据 0021 能力盘点 P2

# 0021 · P2 panel.ui.v1 契约纠偏报告

> 执行者：p2-contract-fix · 时间：2026-12-26 +08:00
> 写域：`spec/panel-ui/v1/{ia.json,api-map.json,validate.sh,messages/zh-CN.json,messages/en-US.json}` + 本报告
> 授权扩展：lead 裁决①允许同步 `messages/*.json` 3 个 `nav.panel*` 键（源 `web/src/i18n/{zh-CN,en-US}.ts`，commit `8776fac`），不放宽既有校验。
> 纪律：未改 `web/src/**`、未改任何插件仓、未改 kore 其它文件、未碰运行态、未装包、未 push。

## 1. 结论

- 逐条对照 29 个兄弟插件仓的 Go 方法白名单（`verbRegistry` / `methodTable` / `dottedMethods` / `lifecycleMethods` / `businessVerb` / `cronVerb` / `normalizeMethod` / `businessVerbs` / `Methods()` 与 `<id>.config.get|set` 契约），**ia.json 全部 invoke 声明已 0 虚假**：335 条 `(plugin, method)` 全命中 Go 白名单，另 1 条 `plugins` 页无候选插件的动态探测跳过。
- `api-map.json` 补登前端已调的 `PUT /api/v1/security/tokens/{id}`，总数 73 → **74**，74/74 方法+路径命中真实 `HandleFunc` 注册。
- `validate.sh` 最小增强「ia invoke 方法必须在对应插件 Go 源码存在」校验，正例 exit 0 / 注入虚假方法反例 exit 1 / 还原正例 exit 0 三连自证。
- **盘点口径纠偏（重要）**：inventory §3.1 把 `ssh-guard.apply-hardening` / `rollback-hardening` 列为虚假，但 `../kore-plugin-ssh-guard/methods.go:86-91` 的 `businessVerb` 白名单**确实包含**这两个动词，且 `web/src/views/sshguard/api.ts:53,55` 真在调用 → **本轮保留未删**；它们只在 `../kore-plugin-ssh-guard/info.json` 的 11 条 `method_capabilities` 中漏声明（属插件仓写域，本卡不改，见 §4 未验证/越界项）。

## 2. ia.json 逐条旧 → 新对照

| # | 页面 | 旧声明 | 新声明 | Go / 前端依据 |
|---|---|---|---|---|
| 1 | `sites` | `POST /api/v1/invoke/site/site.write`，`plugin=site`，`methods=["write"]` | `POST /api/v1/invoke/file/file.write`，`plugin=file`，`methods=["write"]`，`source=web/src/views/sites/api.ts` | `../kore-plugin-site/siteverbs.go:14-44` 无 `write`；`../kore-plugin-file/internal/fileop/call.go:25,80` 有 `write`；前端 `web/src/views/sites/api.ts:47` `fileWrite()` 调 `file.write` |
| 2 | `redis` | `redis` 页 `methods` 含 `services` | 移除 `services`；新增 `POST /api/v1/invoke/discover/discover.services`（`plugin=discover`，`methods=["services"]`，`source=web/src/views/redis/api.ts`） | `../kore-plugin-redis/internal/redisop/call.go:23,54` + `server.go:77` 无 `services`；`../kore-plugin-discover/methods.go:46` 有；前端 `web/src/views/redis/api.ts:23` 调 `discover.services` |
| 3 | `tasks` | `cron` 页 `methods` 含 `cron` | 移除 `cron`（13 → 12） | `../kore-plugin-cron/methods.go:113` 12 动词无 `cron`；前端 `web/src/views/tasks/api.ts` 不调 `cron.cron` |
| 4 | `discover` | `POST /api/v1/invoke/discover/discover.{method}`，`methods=["container","process"]` | 同路径改 `methods=["config.get","ports","services","summary"]`；并新增 `POST /api/v1/invoke/process/process.{method}`（`["detail","list","ports"]`）与 `POST /api/v1/invoke/container/container.list`（`["list"]`） | `../kore-plugin-discover/methods.go:46` 仅四动词；前端 `web/src/views/discover/api.ts:44-65` 主面调四动词、增强面调 `process.{ports,list,detail}` 与 `container.list` |
| 5 | `runtimes` | 单条 3 候选 `[runtime-node,runtime-php,runtime-python]`，`methods` 混列 `pip.install`/`pip.list`/`venv.create`/`venv.list`（这 4 个仅 python 具备，对 node/php 为 8 条虚假 `(plugin,method)` 关联） | 拆为两条：通用 3 候选 11 动词（`versions,info,use,doctor,ext.install,ext.list,ext.remove,guard.add,guard.list,guard.logs,projects`）+ 仅 `["runtime-python"]` 4 动词（`pip.install,pip.list,venv.create,venv.list`） | `../kore-plugin-runtime-python/internal/pyop/call.go:135` 含 pip/venv；`../kore-plugin-runtime-node/internal/nodeop/call.go:100-102`、`../kore-plugin-runtime-php/internal/phpop/call.go:100-101` 均无 |
| 6 | `ssl` | `methods` 含 5 个家族前缀 `acme`/`bind`/`config`/`deploy`/`https` | 按 Go 白名单与前端实调展开为 23 个具体方法：`acme.auto, acme.builtin.issue, acme.builtin.status, acme.issue, acme.status, bind.list, bind.remove, bind.set, config.get, config.set, deploy.apply, deploy.retry, deploy.status, expiring, https.enforce, https.status, https.unenforce, import, list, renew, renew.set, selfsign, verify` | `../kore-plugin-ssl/methods.go:54-62` 白名单；`web/src/views/ssl/**` 与 `useSsl.ts:476,579` 的实际方法名 |
| — | `sshguard` | `apply-hardening` / `rollback-hardening` | **保留**（盘点 §3.1 判假有误） | `../kore-plugin-ssh-guard/methods.go:90` `businessVerb` 含两动词，前端 `web/src/views/sshguard/api.ts:53,55` 调用 |

其余 30 条 invoke 声明逐条核对后均与 Go 白名单一致，未改动。`methods` 中 `config.get`/`config.set` 对应各插件 `methods.go` 的 `<id>.config.get|set` 配置契约；`firewall.ipValidate` 对应 `../kore-plugin-firewall/methods.go:51`；`plugins` 页 `config.get/config.set/ping` 为无候选插件的跨插件动态探测（`web/src/views/plugins/data.ts:80-95`）。

## 3. api-map.json 旧 → 新对照

| 位置 | 旧 | 新 |
|---|---|---|
| `api-map.json:1184` 之前 | 只登记 `DELETE /api/v1/security/tokens/{id}`（`handleTokenRevoke`） | 新增 `PUT /api/v1/security/tokens/{id}`：`handler=handleTokenUpdate`、`requestType=tokenUpdateRequest`、`responseType=auth.TokenView`、`errorCodes=["E_UNAUTHORIZED","E_INVALID"]`、`csrf=true`、`auth=session`、`usedBy=["user-center"]` |

依据：`internal/core/httpapi/handlers.go:133`、`internal/core/httpapi/handlers_security.go:63-65,283-302`（`tokenUpdateRequest{password,allowed_cidrs}` → `auth.TokenView`）、`web/src/views/user-center/api.ts:226-236`（`updateTokenCIDRs` 走 `apiPut`）。

## 4. validate.sh 最小增强与校验输出

在 `ia.json` 校验段落末尾新增只读 Go 白名单核对：从 `../kore-plugin-<id>/**/*.go`（排除 `web`/`tests`/`dist`/`_test.go`）抽取白名单声明与 `case cfg.id + ".<verb>"` 配置契约，检查每条 invoke `(plugin,method)` 至少命中一个候选插件；无候选插件的动态探测计入跳过提示；既有 7 项校验一处未放宽。

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash spec/panel-ui/v1/validate.sh
```

正例（还原后，exit 0）：

```text
[OK]   7 个 JSON 可解析且 contract=panel.ui.v1
[OK]   ia.json invoke：335 条 (plugin,method) 声明全部命中插件仓 Go 方法白名单（另 1 条无候选插件的动态探测跳过）
[OK]   ia.json：10 个一级导航 / 45 页 / 156 条 API 引用 / 全部页面 id ⊆ registry VIEW_KEYS
[OK]   tokens.json：颜色 17×2 套 / 间距 5 / 字号 7 / 层级 7 / 动效 6
[OK]   api-map.json：74 个端点，74/74 方法+路径可在 server.go + httpapi/*.go 的真实注册中对上
[OK]   messages：104 个键与 web/src/i18n/zh-CN.ts 完全一致（en-US 同键集合）
[OK]   page-states.json：五态默认 + 12 条页面特例，覆盖 45 页
[OK]   unsupported.json：桌面支持 7 页 / 不支持 38 页（有原因 + Web 回退链接）
[OK]   acceptance.md：45 页清单模板，含 G-28 双端截图 / 手机会话 / 键盘可达
[OK]   README.md：契约版本 / 字段 / 生成规则 / 版本策略 / 校验方式

[OK] panel.ui.v1 契约校验全部通过
```

反例（把 `sites` 页 invoke 还原注入旧的 `/api/v1/invoke/site/site.write` + `plugin=site` + `methods=["write"]`）：

```text
[FAIL] ia.json page sites invoke 方法不在插件 Go 白名单: /api/v1/invoke/site/site.write method=write candidates=['site']
[FAIL] panel.ui.v1 校验失败：1 项
```

退出码三连：**正例 0 → 反例 1 → 还原正例 0**（反例在同一 bash 调用内 `try/finally` 精确还原，无残留）。

附：同步 `messages/{zh-CN,en-US}.json` 的 3 个键，消除 `8776fac` 引入的既有 HEAD 漂移：
`nav.panel` / `nav.panelHint` / `nav.panelFallback`（值逐字取自 `web/src/i18n/{zh-CN,en-US}.ts:45-47`）。

## 5. 未验证项 / 越界声明

- **未跑** `go build` / `go test` / `make check` / HTTP 端到端：本卡只改 spec JSON 与静态校验脚本，按项目规范测试与验证在 VM 内执行；未碰 `8787` 运行态，未改 `.kore-local*` / `bin/kored`。
- **插件仓侧声明缺口（越界，未改）**：`../kore-plugin-ssh-guard/info.json` 的 `method_capabilities` 只有 11 条，漏声明 Go `businessVerb` 已实现的 `ssh-guard.apply-hardening` 与 `ssh-guard.rollback-hardening`（及 `environment`）。本卡遵守写域边界未改插件仓，需在 ssh-guard 仓另行补齐并过其能力一致性测试。
- `api-map.json` 74 条相对 Go 82 条具体主 mux 仍差 8 条（5 条 `credentials` + `POST /plugins` 501 占位 + `POST /plugins/{id}/root-action` 等内核内部/占位端点），按盘点 §3.1 口径不属前端已调漏登记，未补。
- `ia.json` 中 `plugins` 页 1 条无候选插件的动态探测（`config.get/config.set/ping`）未强制逐插件核对，运行期仍按各插件真实支持情况返回 E_NOTFOUND 并由前端降级处理。
