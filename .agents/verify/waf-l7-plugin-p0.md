# WAF L7（CC 防护）插件后端 P0 验收报告

> 执行者：`waf-l7-plugin`（implementer）· 时间 2026-11-30 18:38–19:05 +08 · 任务卡 `task-27`
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf`（独立仓库，分支 develop）
> 实现提交：`e9cefa1d10dd03fdd84694b0fa532302978b0803`（16 files changed, +1724/-143）
> 设计依据：`kore-plugin-waf/docs/DESIGN-L7-CC.md` §3.2/§4.1 + `kore/docs/DECISIONS/0062-nginx-waf-conf-d-category.md`
> 边界：只做插件后端 P0；不碰 `kore/web/**`、kore 内核代码、索引仓 `kore-plugins/index`、其它插件仓；未 push、未 amend、未 `git add .`。
> 报告提交：本文件在 kore 仓单独提交；报告中引用的 `e9cefa1` 是实现提交 sha，不是本报告自身所在提交。

## 0. 交付清单

| 文件 | 变更 | 内容 |
| --- | --- | --- |
| `internal/wafop/l7.go`（新，706 行） | 新增 | L7 渲染器 + 参数校验 + `l7.status/enable/disable` 编排 + 四道门 + 失败回滚 + 结构化步骤 |
| `internal/wafop/l7_test.go`（新，611 行） | 新增 | 19 个用例覆盖渲染正/反例、四步顺序、三类失败回滚、参数/确认拒绝、状态降级 |
| `internal/wafop/call.go` | +16 | `Options.L7` / `Runtime.l7` 注入 + 方法分派 + `businessVerb` 识别 `l7.*` |
| `rootaction_client.go` | +59 | 请求体加 `content`；`WriteFile` / `DeleteFile`；`l7Channel()` 组装 L7 宿主通道 |
| `config.go` | +1 | 启动时把 L7 通道注入 Runtime |
| `info.json` | 改 | 版本 0.7.0、`requires_kore >=0.1.1`、16 条 root action、method_capabilities +3 |
| `manifest.json` | 改 | 版本 / requires_kore 同步（`make dist` 逐字段一致性检查通过） |
| `internal/wafop/nft.go` + 测试 | 改 | 4 条 nft 初始化动作合并为 1 条 `nft-init` 批处理（root action 预算，见 §2.2） |
| `capability_test.go` / `rootactions_schema_test.go` / `tests/e2e/rule_e2e_test.go` | 改 | 能力表 +3；file_write/file_delete 本地镜像校验；e2e 声明方法数 12→15 并补 L7 调用 |
| `README.md` / `docs/DETAIL.md` / `CHANGELOG.md` | 改 | 方法表、门顺序、回滚口径、预算与版本记录 |

## 1. 方法面（新增 3 个，均同时接受 `waf.l7.*` 与裸 `l7.*`）

| 方法 | 能力（info.json 键） | 入参 | 结果要点 |
| --- | --- | --- | --- |
| `l7.status` | `waf.l7.status` = `system:read` | `{}` | `fragment{path,exists,size,sha256,marker_present,rate,burst,status}` + `dump{checked,ok,contains_marker,detail}` + `enabled`（片段存在且 `nginx -T` dump 含 `kore-waf-cc`）+ `available/error_code/hint`；无通道时结构化降级，**不报协议错误** |
| `l7.enable` | `waf.l7.enable` = `system:admin` + 方法内强制 `confirm=true` | `{rate:1..1000, burst?:1..1000, status?:429\|503(默认503), confirm:true}` | 渲染 → 受控写 → `nginx -t` → `nginx -T` 查 marker → `nginx -s reload`；结果 `applied/verified/enabled/fragment/rate/burst/status/steps[]`；失败回滚并在错误 `detail` 带 `hint/rolled_back/steps[]` |
| `l7.disable` | `waf.l7.disable` = `system:admin` + 方法内强制 `confirm=true` | `{confirm:true}` | 受控删片段 → `nginx -t` → `nginx -s reload`；失败写回；片段本不存在时 `already_disabled=true` 幂等成功、不执行任何提权动作 |

- 能力键必须带插件 id 域（协议 §3.1.2.1：`<id>.<action>`），因此写 `waf.l7.*`；分派层同时接受裸 `l7.*`（与既有 `waf.<verb>`/裸 `<verb>` 口径一致）。内核 `effectiveInvokeRequirement` 先用 `fullMethodName(plugin, method)` 把裸 `l7.status` 归一成 `waf.l7.status` 再查表（`internal/core/httpapi/invoke_capability.go`），所以两种调用形式都命中同一条方法级能力，**不会**回退成插件级 `system:admin`。
- 参数对象严格解码（未知字段 `E_INVALID`）；`confirm` 缺失返回 `E_UNAUTHORIZED` + 可操作 hint；密码/凭据零涉及。

## 2. 门顺序与失败路径

### 2.1 `l7.enable`（四道门，顺序不可换）

```
参数/confirm/通道检查（不碰宿主）
  → 读取现有片段（内存备份：原文 + 是否存在）
  → file_write（受控写 nginx.waf.conf.d / nginx.waf.v1，内核先备份）
  → nginx -t           语法门
  → nginx -T           生效性门：dump 必须含 kore-waf-cc
  → nginx -s reload    仅前三道全绿后执行一次
  → 回读片段（exists/sha256/marker/参数）→ applied+verified
```

| 失败点 | 行为 | 返回 |
| --- | --- | --- |
| 参数越界 / 缺 confirm / 未知字段 | 不碰宿主（无任何 root action / 文件调用） | `E_INVALID` / `E_UNAUTHORIZED`，中文可操作文案 |
| 无通道 / 无 nginx | 不碰宿主 | `E_NEED_ROOT` + `rootActionHint` / `E_UNSUPPORTED` + 安装示例 |
| `file_write` 被内核拒绝 | 无 nginx 动作；内核写是原子的，不会留下半写状态 | 内核错误码原样透传（`E_UNAUTHORIZED` / `E_NEED_ROOT` / …） |
| `nginx -t` 失败 | 回滚：原来有片段→写回原文；原来没有→受控删除；再跑一次 `nginx -t` 确认；**不 reload** | `E_UPSTREAM` + `nginx` 首行错误 + `detail{rolled_back,steps,hint}` |
| `nginx -T` 执行失败/退出非 0 | 同上回滚，不 reload | `E_UPSTREAM` |
| `nginx -T` dump 不含 marker | 同上回滚（写了但没生效不算成功） | `E_UNSUPPORTED` + 「conf.d 未在 http 上下文 include」提示 |
| `nginx -s reload` 失败 | 同上回滚；运行中的 nginx 保持旧配置 | `E_UPSTREAM` + hint |

### 2.2 `l7.disable`

```
confirm/通道检查 → 读取现有片段（内存备份）→ 片段不存在则幂等成功
  → file_delete（删前内核强制备份）→ nginx -t → nginx -s reload → 回读确认不存在
```

| 失败点 | 行为 | 返回 |
| --- | --- | --- |
| 缺 confirm / 未知字段 | 不碰宿主 | `E_UNAUTHORIZED` / `E_INVALID` |
| `file_delete` 被拒 | 文件未变 | 内核错误码透传；`E_NOTFOUND` 按幂等成功处理 |
| 删除后 `nginx -t` 失败 | 写回删除前原文 + 再 `nginx -t` 确认；不 reload | `E_UPSTREAM` + `detail` |
| `nginx -s reload` 失败 | 写回原文（运行中 nginx 仍是旧配置，磁盘与运行态一致） | `E_UPSTREAM` + `detail` |
| 片段本不存在 | 不执行任何提权动作 | `applied=false / already_disabled=true / verified=true` |

**回滚语义**：插件侧内存备份 = 操作前片段原文（`l7.enable` 原来没有则走受控删除）；内核侧每次写/删另有 `changes.jsonl` 备份作第二道恢复。回滚后的 `nginx -t` 若仍失败（说明宿主配置在操作前已坏），返回 `E_INTERNAL` 级 hint 指向 `changes.jsonl` 备份，不谎报回滚成功。

## 3. root action 清单与预算（16/16）

协议 `root_actions` 上限 16 条。原 14 条 + L7 需要的 5 条 = 19 条会超限；本卡把 **4 条 nft 初始化动作合并为 1 条 `nft-init` 批处理**（nft 语句逐字不变，只改调用粒度），腾出 3 个名额：

| 类别 | 动作 | 数量 |
| --- | --- | --- |
| nft 执行 | `nft-init`（表+集合+链一条批处理）、`nft-mode-observe`、`nft-mode-enforce`、`nft-flush`、`nft-ban4/6`、`nft-unban4/6`、`nft-list`、`nft-add-rule`、`nft-delete-rule` | 11 |
| 受控文件 | `waf-conf-write`（file_write / `nginx.waf.conf.d` / target `/etc/nginx/conf.d/`）、`waf-conf-delete`（file_delete 同类别） | 2 |
| nginx 执行 | `nginx-test`（`nginx -t`）、`nginx-dump`（`nginx -T`）、`nginx-reload`（`nginx -s reload`） | 3 |
| **合计** | | **16** |

- 全部 `irreversible:false`（本插件没有可自签 confirm 令牌的路径；写/删的可回滚性由内核写前备份 + 运行时 purge_op 保证）。
- `nft-init` 合并的语义证据：nft 1.1.6 在本机私有 netns（`unshare -rn`）内对**同定义** `add table` / `add chain` / `add set` 连做两次均 exit 0（幂等）；4 条语句与 0.6.0 逐字一致，仅由 4 次 systemd-run 变为 1 次 nft 批处理。nft 规则、集合、阈值、模式逻辑**零改动**。
- `nft-init` 的残余风险见 §7#5（旧版 nft + 部分对象已存在的事务性边界）。

## 4. 测试矩阵（新增 19 个 L7 用例 + 7 处涟漪）

| 场景 | 用例 | 断言 |
| --- | --- | --- |
| 渲染正例 | `TestRenderL7Fragment` | 逐字 4 行（marker + 3 指令）、无块、每条恰一个行尾分号；`rate=1/burst=0/status=0` 缺省 → 503 且不写 burst |
| 渲染反例 | 同上 | rate 0/1001、burst -1/1001、status 200/404 全部拒绝 |
| 启用四步顺序 | `TestL7EnableSequence` | 调用序列 = `write:waf-conf-write` → `run:nginx-test` → `run:nginx-dump` → `run:nginx-reload`；落盘内容 == 渲染结果；回读参数一致 |
| 首次启用 `-t` 失败 | `TestL7EnableNginxTestFailureRollsBackNoPrevious` | 无 reload；受控删除回滚；文件不存在；`detail.rolled_back=true` |
| 已有片段再启用 `-t` 失败 | `TestL7EnableTestFailureRestoresPrevious` | 写回启用前原文；无 reload；`rolled_back=true` |
| 生效性门失败 | `TestL7EnableMarkerMissingRollsBack` | dump 无 marker → 回滚 + `E_UNSUPPORTED`；无 reload |
| reload 失败 | `TestL7EnableReloadFailureRollsBack` | 回滚删除 + 回滚 `-t`；`E_UPSTREAM` |
| 参数/确认拒绝（7 子例） | `TestL7EnableRejectsParams` | rate 缺失/越界、burst 越界/负数、status 非法、缺 confirm、未知字段；**零宿主调用** |
| 通道缺失 / 无 nginx | `TestL7EnableChannelUnavailable` | `E_NEED_ROOT` / `E_UNSUPPORTED` + 可操作提示；零宿主调用 |
| 关闭三步顺序 | `TestL7DisableSequence` | `delete` → `nginx -t` → `reload`；结果 `enabled=false`；文件不存在 |
| 关闭幂等 | `TestL7DisableAbsentIdempotent` | `already_disabled=true`；零宿主调用 |
| 删除后 `-t` 失败 | `TestL7DisableTestFailureRollsBack` | 写回删除前原文；无 reload |
| 关闭 reload 失败 | `TestL7DisableReloadFailureRollsBack` | 写回原文；`E_UPSTREAM` |
| 关闭拒绝（3 例） | `TestL7DisableRejects` | 缺 confirm / false / 未知字段；零宿主调用 |
| 状态已生效 | `TestL7StatusEnabled` | available/enabled/sha256/marker/参数解析/dump 全对上 |
| 状态未配置 | `TestL7StatusNotConfigured` | enabled=false + hint 指向 `l7.enable` |
| 状态无通道 | `TestL7StatusNoChannel` | `available=false + E_NEED_ROOT`，无协议错误 |
| 状态 dump 失败 | `TestL7StatusDumpFailed` | enabled=false + 保留 nginx 首行错误 |
| 方法别名 | `TestL7MethodAliases` | `waf.l7.status` 与 `l7.status` 都落到实现 |
| 写被拒透传 | `TestL7WriteRejectedMapsChannelError` | `E_UNAUTHORIZED` 原样透传；写失败后不再执行 nginx 动作 |

涟漪（更新既有断言，覆盖只增不减）：`TestMethodCapabilitiesCoverBusinessVerbs`（+3 能力键）、`TestInfoJSONRootActionsLocalSchema`（file_write/file_delete 本地镜像校验）、`TestInfoJSONL7RootActions`（5 条 L7 动作 + 16 条预算）、`TestInfoJSONRootActionsSchema`（SDK v0.1.5 只校验 exec 动作）、`TestNftEnsureIdempotent` / `TestNftApplyModeEnforceObserveOff` / `TestToggleZeroParamWriteReachesExecutionPlane`（`nft-init`）、`tests/e2e` 声明方法数 12→15 并补 L7 空参数调用（不制造副作用）。

**测试不启真实 nginx / 不写宿主**：全部用 `fakeEnv`（内存文件系统）+ `fakeL7`（记录调用、可控退出码/输出）；`root-action` 通道是替身。真实 `file_write` / `nginx -t/-T/-s reload` 的执行属隔离环境 E2E，不在本卡（卡片要求「单测不启真 nginx」）。

## 5. 命令与退出码（本机实跑）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-wafp2 GOTMPDIR=/tmp/gotmp-wafp2 go test -count=1 ./...` | **0** | 6 个包全 `ok`（main / plugincfg / wafop / boundary / e2e / fault） |
| 2 | 同上环境 `go vet ./...` | **0** | 无输出 |
| 3 | `gofmt -l .` | **0** | 无输出（clean） |
| 4 | `make check`（gofmt → vet → test → race） | **0** | gofmt clean；race 段 `tests/boundary` `ok` |
| 5 | `go test -count=1 -run ZeroParam ./...`（G-33 A1） | **0** | main 包 1 个 ZeroParam 用例通过 |
| 6 | `GOCACHE=… GOTMPDIR=… make dist` | **0** | 见 §6 |
| 7 | 跨仓 SDK 校验（临时 module `replace` 到本机 `kore/pkg/pluginapi`，**不改任何仓库**，用后删除） | **0** | 16/16 root action 通过 `ValidateRootAction`；`waf-conf-write` 的 `target`/文件名/`nginx.waf.v1` 正文通过 `ValidateFileWriteTarget` / `ValidateFileWriteName` / `ValidateFileWriteContent` |
| 8 | 私有 netns nft 幂等（`unshare -rn`，nft 1.1.6） | **0** | `add table/chain/set` 同定义第二次均 exit 0（`nft-init` 合并依据） |

## 6. dist 产物

```
$ GOCACHE=… GOTMPDIR=… make dist
打包完成: dist/waf-0.7.0.tar.gz sha256=24b270f13f8990493b71b76b5759af8349f45e2a1f61758ffeff52f281198ef8 size_bytes=2965511 实际=2965509
```

| 项 | 值 |
| --- | --- |
| 产物 | `dist/waf-0.7.0.tar.gz` |
| sha256 | `24b270f13f8990493b71b76b5759af8349f45e2a1f61758ffeff52f281198ef8` |
| 实际字节 | `2,965,509` |
| 包内声明 `size_bytes` | `2,965,511`（差 2 字节，在 Makefile ±2 收敛契约内） |
| 版本一致性 | `info.json` == `manifest.json` == 0.7.0（`make dist` 逐字段检查通过） |
| 实现提交 | `e9cefa1d10dd03fdd84694b0fa532302978b0803` |

## 7. 残余风险（必须披露，不宣称消灭）

1. **内核尚未切带 ADR-0062 的 tag，这是上线前置**：`nginx.waf.conf.d` / `nginx.waf.v1` 的协议实现是 kore `c8d6df2`（`git describe` = `v0.1.13-39-gc8d6df2`，无 tag）。已发布的 kore（≤ v0.1.13）会用**旧类目表**校验 `info.json`，把 `waf-conf-write` 判 `E_INVALID` → 安装被拒（fail-closed，不会写坏宿主）。因此 waf 0.7.0 必须在「内核 pluginapi 带 ADR-0062 的版本 tag + 内核发布」之后才能安装；`requires_kore >=0.1.1` 覆盖 file_write/file_delete 通道（v0.1.1 起），但**无法表达未发布的类目**，内核 tag 切出后应把下界抬到该版本。
2. **索引仓未同步（按卡不碰）**：`kore-plugins/index/plugins.json`、`versions.lock.json`、`presets/*.json` 仍指向 0.6.0 旧 sha；需 lead 在 G-17/G-18 变更集里同步并重签，否则商店安装不到 0.7.0（G-15 跨仓变更集）。
3. **无真实 nginx / 宿主 E2E**：按卡片「单测不启真 nginx」，本卡只证明插件后端逻辑与协议形状；真实 `file_write` 落盘、`nginx -t`/`-T`/`-s reload`、容器模式下 conf.d 是否挂载，需隔离实例/VM 的 E2E 验收（`-T` 生效性门会在未 include 时显式失败并回滚，不会静默）。
4. **SDK 钉 v0.1.5 的校验口径**：本仓 `go.mod` 未升级（避免依赖未发布常量）；`file_write`/`file_delete` 的清单校验用本地镜像结构，内核侧用**当前 SDK** 的临时 module 复验（§5#7）。升级 SDK 后可删本地镜像、直接 `pluginapi.ValidateRootAction`，属后续维护项。
5. **`nft-init` 合并的旧版 nft 边界**：4 条语句在一条 nft 事务里；nft 1.1.6 同定义重复 `add` 幂等（实测）。若旧版 nft 遇到「表已存在但某个集合/链缺失」的部分状态，事务可能在第一个 `File exists` 处整体回滚，`Ensure` 的写后回读只校验表存在 → 后续 `flush/apply` 会显式报错（不会静默假成功）。升级/手工删对象属罕见路径，恢复方式：用 `nft` 手工补齐缺失对象或删表重建（既有 `nft-*` 动作）。
6. **全站阈值误伤**：CC 限速按客户端 IP 全站生效，无 URL/站点级豁免（那需要 server 级注入，属 P1 跨仓契约）；ACME 挑战路径没有豁免。`rate` 必填、缺省无；高流量站点需自行评估阈值。
7. **文档翻译滞后**：README / `docs/DETAIL.md`（中文）已同步 L7；`DETAIL.{en,es,fr,de,ru,pt}.md` 未跟改（且其 `depth_level=basic` 自 0.6.0 起已陈旧）。非运行时风险，后续翻译卡处理。
8. **零参数写语义**：`l7.enable` 的 `rate` 是必填参数，零参数返回 `E_INVALID`（提示「应在 1–1000」）而不是 `E_UNAUTHORIZED`；G-33 A1 的自动判据只要求存在 `Test.*ZeroParam` 用例且 `-run ZeroParam` 通过（本仓 `TestToggleZeroParamWriteReachesExecutionPlane` 仍绿），不影响门禁；人工评审若按「写操作零参数优先提示 confirm」口径要求，可把 confirm 检查前移（一行改动，需重打 dist）。

## 8. 一句话结论

**waf 0.7.0 后端 P0 完成：`nginx.waf.conf.d` + `nginx.waf.v1` 真正被用起来（16 条 root action 内），四道门 + 三类失败回滚 + 幂等关闭全部有单测与实跑证据；`go test`/`go vet`/`make check`/`make dist` 均 exit 0，dist sha `24b270f1…`。上线前置是内核切带 ADR-0062 的 tag 与索引仓同步（均不在本卡范围）。**
