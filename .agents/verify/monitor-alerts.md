# monitor 告警工作流（task-199）· 验收报告

- 日期：2026-12-01 20:43–21:45（Asia/Shanghai）
- 角色：`monitor-alerts`（单 owner，串行；按任务卡要求**未开任何并行子任务**，`subagent` / `subagent_fork` 深度均为 0）
- 写域：`kore-plugin-monitor/{internal,info.json,manifest.json,CHANGELOG.md,README.md,tests}`、`kore/web/monitor.js`、`kore/.agents/verify/{monitor-alerts.md,screenshots}`
- 前置结论来源：[shape-audit-1.md](./shape-audit-1.md) §3.2 判定「monitor 已有采集/阈值告警/history 环形落盘，缺留存管理 + 通知闭环 + 告警工作流」

---

## 0. 结论先行

补齐 shape-audit-1 判定的 monitor P0 三缺口，**新增 10 个业务方法**（插件方法面 7 → 17，含既有 config.get/set 为 17 条路径；本次净增 10）。去抖、重试上限、凭据脱敏、留存容量估算全部按硬要求落地，且**回归护栏先证红、后证绿**。

四道门禁全绿：`go build/vet/test`（含 fault 默认 + 真跑）、`make dist` ×2 同 sha `bbcc42e3…`、`node --check` + `make frontend`（首屏 86134 B ≤ 307200）、`ui-shot` 双端 exit 0。

**过程中发现并修掉两个只有跑全量才暴露的真缺陷**（不是自测通过就收工）：
1. `normalizeMethod` 漏登记新动词 → 方法在 `info.json` 声明了、`Call` 也能过，但**经内核 dispatch 一律 E_NOTFOUND**（「声明了但调不到」）。已补 + 加回归护栏。
2. `acknowledgeEvent` 两条早退路径拿了 `eventMu` 没解锁 → 单测单跑绿、全量跑 5 秒超时（后续任何事件操作永久阻塞）。已改为 `defer` 释放的独立函数 + `-race` 并发验证。

---

## 1. 新增方法清单（10 个）

| # | 方法 | 能力 | 作用 |
| --- | --- | --- | --- |
| 1 | `monitor.notifyChannelList` | `system:read` | 通道列表（`masked_url` 只留 scheme://host + `has_credential` 布尔）+ 各类型必填字段 |
| 2 | `monitor.notifyChannelSet` | `system:admin` | 新建/更新通道；未提供的字段沿用旧值；更新时可只改 `enabled` |
| 3 | `monitor.notifyTest` | `system:admin` | 发测试消息；失败给可读原因；**邮件通道显式 skip** |
| 4 | `monitor.alertRuleList` | `system:read` | 规则列表 |
| 5 | `monitor.alertRuleSet` | `system:admin` | 规则增改：指标 / 比较符 / 阈值 / 持续时长 / 静默期 / 启用 / 通知绑定 |
| 6 | `monitor.alertRuleDelete` | `system:admin` | 按 id 删除规则 |
| 7 | `monitor.alertEventList` | `system:read` | 历史事件（触发值/时间/状态/处置），环形保留最近 200 条，支持状态与规则过滤 |
| 8 | `monitor.alertAck` | `system:admin` | 确认/静默：firing → acked 并同步规则状态 |
| 9 | `monitor.retentionGet` | `system:read` | 留存设置 + 容量估算 + 真实占用 |
| 10 | `monitor.retentionSet` | `system:admin` | 采样间隔 + 保留天数；超 720 点上限给可执行建议 |

`info.json` 同步：`methods` 17 条、`method_capabilities` 17 条，与「采集 5 + 工作流 10 + 配置契约 2」一一对齐（`method_capabilities_test.go` 双向断言，漏一条即红）。
显式 schema 纪律：全部请求/响应都是具名结构体，**零 `any` / 零 `map[string]any`**（第三类机器人 payload 也改成 `wecomPayload` / `dingTalkPayload` / `feishuPayload` / `genericWebhookPayload` 四个显式形状）。

---

## 2. 去抖设计（告警不重复触发）

状态机随 `rules.json`（0600）落盘，主壳重启后接续：

```
pending --(持续命中满 duration_s)--> firing  → 落 1 条事件 + 通知一次
firing  --(本跳不再命中)--> pending           → 恢复，清零计时
firing  --(alertAck 确认)--> acked            → 静默期内不再提醒
acked   --(不再命中)--> pending
```

- **持续时长内不重复触发**：`firing` / `acked` 期间即使每跳都命中也不发事件（关键分支 `if state == firing || acked { continue }`）。
- **只有「先恢复、再重新满足持续时长」才会二次触发**——这是「一次告警一条事件」的判据，不是靠时间去重。
- `silence_s` 是额外抑制窗口：距上次触发不足 `silence_s` 秒时，命中也不推进到 firing。
- **评估发生在 `monitor.system` 采样点内**：插件内仍是零 ticker / 零常驻 goroutine（G-19 静态门禁 `TestNoBackgroundTimers` 通过）。
- 关键参数变更（`alertRuleSet`）会重置 `pending` / `firstHitMS`，避免旧 pending 残留导致误触发。

单测 `TestAlertRuleDebounce` 断言四段：刚命中不触发 → 满 10s 触发一次 → firing 期间连续命中 5 次不再触发 → 恢复后重新计时再触发（累计 2 条事件）。

## 3. 通知失败重试与失败事件

- 单次投递最多 **3 次**（`maxNotifyTries`）；重试间隔随尝试次数线性增长，单次硬超时 3s。
- **可重试**：HTTP 5xx / 429 / 网络错误。**不重试**：4xx 与 IM 网关 `HTTP 200 + errcode≠0`（配置错，重试只会打风暴）。
- 失败后落一条 `status=failed` 事件，`reason` 给可读原因（含重试次数与最后一次原因），前端「告警事件」面板可见。
- 证据：`TestNotifyTestHTTPSSuccessAndRetry`（httptest，500×2 → 200，attempts=3）、`TestNotifyRetryLimitAndFailureEvent`（全 500，attempts=3 后停 + 落 failed 事件含 `HTTP 500`）。

## 4. 凭据不落日志不回显

- 磁盘 `<KORE_STATE_DIR>/alerts/channels.json` **0600**，凭据只在此文件。
- 对外结果只有 `masked_url`（`scheme://host`，路径与 `access_token=` 全丢）与 `has_credential` 布尔。
- 错误消息与网络错误经 `sanitizeNetworkError` 洗过，不含完整 URL；日志不打印通道内容。
- 证据：`TestNotifyChannelMaskAndNoSecret` 断言对外 JSON **搜不到裸密钥与 `access_token=`**、文件权限 0600、磁盘确实存了凭据（三件事同时成立才通过）。

## 5. 不碰真实邮件服务器

`notifyTest` 对邮件通道返回 `skipped=true` / `attempts=0`，`reason` 明写「本机验证不连接真实邮件服务器」并给常见失败原因与处置（端口被墙→465/587、认证失败→查授权码、拒收→查 SPF）。**整个过程零出站**。证据：`TestEmailTestSkipsRealSMTP`。

---

## 6. 门禁退出码（隔离环境）

环境：`mkdir -p /tmp/gotmp-mon2`；`GOWORK=off GOCACHE=/tmp/gocache-mon2 GOTMPDIR=/tmp/gotmp-mon2`

```text
$ gofmt -l .              → 空输出                      exit=0
$ go build ./...                                        exit=0
$ go vet ./...                                          exit=0
$ go test -count=1 -timeout 250s ./...
  ok  kore-plugin-monitor            0.687s
  ok  internal/monitor               0.338s
  ?   internal/plugincfg             [no test files]
  ok  tests/boundary                 2.482s
  ok  tests/e2e                      4.019s
  ok  tests/fault                    1.784s              exit=0
$ go test -count=1 ./tests/fault/                       exit=0   (默认)
$ KORE_REAL_FAULT=1 go test -count=1 -run TestReal ./tests/fault/   exit=0   (真跑)
$ go test -run ZeroParam -count=1 ./...                 exit=0   (G-33 A1)
$ CGO_ENABLED=1 go test -race -run TestConcurrentEvaluateAndAck ./internal/monitor/   exit=0
```

kore 侧：

```text
$ node --check web/monitor.js                           exit=0
$ make frontend
  [OK] dist 无 source map / .vite / 全量字体
  [INFO] 首屏合计（gzip -9）: 86134 字节 / 预算 307200 字节
  [OK] 首屏体积达标：86134 ≤ 307200，余量 221066        exit=0
$ bash scripts/ui-shot.sh --scene monitor-alerts --route monitor \
    --desktop --mobile --port 18896 --mock … --expect-text '通知通道'
  [OK] desktop 1440x3648 488016B  [OK] mobile 390x844 74411B   exit=0
```

## 7. dist sha（两次一致）

```text
$ make dist   → dist/monitor-0.7.0.tar.gz sha256=bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278 size_bytes=2860912
$ make dist   → 同上
$ diff <(sha1) <(sha2)   → 无差异（SHA_IDENTICAL exit=0）
```

版本：`info.json` / `manifest.json` 0.6.0 → **0.7.0**（feat → minor，两处同版本，`Test…` 断言一致）。

## 8. 双端截图（G-28）

| 项 | 值 |
| --- | --- |
| 桌面 | `monitor-alerts-desktop-01.png` · 1440×3648 · md5 `eafafadd35404bd87c6fe047059db3c2` |
| 手机 | `monitor-alerts-mobile-01.png` · 390×844 · md5 `af829698da460630cff46768e63ca2c2` |
| 去重计数 | 2（全异，非同图缩放） |

**如实披露证据强度**：本机视觉引擎不可用（`read_image` 与 `modlens` 均报无可用 vision provider，`modlens doctor` 建议先配置 provider）。因此我**没有**用「目视确认」充当证据，而是改用**真实浏览器渲染后导出的 DOM 文本**作为可核对证据（同一隔离实例、同一路由、同一 mock）：

```text
title: Kore · 控制台 | route: monitor | nav: true
panels: 阈值告警 | 历史曲线 | 磁盘容量 | 网络累计收发 |
        告警规则 | 告警事件 | 通知通道 | 留存设置 | 温度 | 进程 Top10
触摸目标 <44px（.mon-wf-body 内 button/input/select 实测）: (none)
```

四块新面板的真实渲染文本（节选自 DOM 导出）：

- **告警规则**：表头「名称 条件 持续/静默 状态 操作」，两行真实数据「CPU 持续偏高 · CPU >= 90 · 60s/300s · 已启用」「磁盘将满 · 磁盘 >= 85 · 0s/3600s · 已停用」，每行带「停用/启用」+「删除」，表单含 5 个监控项下拉与 5 个比较符。
- **告警事件**：表头「时间 规则 / 通道 触发值 状态 处置 操作」，firing 行有「确认」按钮；acked 行显示「已确认于 …，静默 300 秒」；failed 行显示「重试 3 次仍失败：服务端返回 HTTP 500」。
- **通知通道**：表头「名称 类型 地址 状态 凭据 操作」，「运维群机器人 · wecom · https://qyapi.weixin.qq.com · 已启用 · 已配置凭据」，每行有「发送测试」；邮件行显示 `smtp.example.com:465`。
- **留存设置**：「按当前设置：每 60 秒采样，保留 1 天，环形缓冲 720 点，约 67.5 KiB，实际可回看约 12.0 小时。当前已占用：历史 40.0 KiB（360 点）、告警文件 8.0 KiB（3 条事件），合计 48.0 KiB。」+ 截断建议「要真保留 1 天，请把采样间隔改成不少于 120 秒」。

mock 数据仅用于截图（隔离实例内 `page.route` 拦截 `/api/v1/invoke/monitor/*`），**未写入任何运行态状态目录**；主实例 8787 全程未重启、未改配置。

## 9. 自评三问（G-28）

**问 1：这批功能解决什么用户问题？**
过去 monitor 只能「看曲线 + 三个硬编码阈值」，超限了只是页面标红，用户既收不到通知、也不知道「上次炸过几次、谁处理了」，历史也只能留 60 个点。现在用户可以：配一条「CPU ≥ 90 持续 60 秒」的规则 → 绑一个企业微信/钉钉/飞书/Webhook 通道 → 触发时收到一条消息，并在「告警事件」里看到触发值、时间、状态，点「确认」标记已处理；同时能用「留存设置」把历史窗口从 1 小时调到 12 小时，页面会诚实告诉他「720 点上限只够 12 小时，想留 1 天就得把间隔改成 120 秒」。

**问 2：与宝塔 / 1Panel 的差距？**
对齐的：通道类型（Webhook/邮件/企业微信/钉钉/飞书）、规则增删改启停、事件列表与确认、留存天数与容量。仍差的：①**日报/报表**（宝塔 M4 有日报，本轮未做，属明确后续范围）；②**磁盘 IO / 网络 IO 历史曲线**（两家都有五曲线，我方仍只有四列）；③**告警自动评估依赖用户刷新触发**——评估发生在 `monitor.system` 调用内，没有常驻评估器，用户不打开页面/不配 scheduler 任务就不会自动评估。这是**有意的 G-19 取舍**（插件内禁 ticker），但必须如实标注：它是「可用但需接线」的边界，不是「零配置全自动」。

**问 3：当前是「可用」还是「占位」？**
**可用（后端闭环真实，评估触发依赖刷新/调度接线）。** 判据：10 个方法全部有真实实现与出口，不是返回固定值的占位；去抖/重试/脱敏/留存四条硬要求各有对应单测且**先证红后证绿**（`normalizeMethod` 回归护栏做过「删掉登记必须 FAIL」的反证）；双端截图来自真浏览器渲染的真实 DOM。诚实边界：①未接 scheduler 周期任务，评估靠页面刷新驱动；②邮件只做配置与校验，`notifyTest` 按设计 skip（不碰真实 SMTP）；③IO 曲线与日报未做。

## 10. 已证明 / 未证明

| 项 | 已证明 | 未证明（如实列出） |
| --- | --- | --- |
| 方法面 | 10 方法经 `monitor.Call` 与 dispatch 双路径可达（含裸动词），`info.json` 17 条双向对齐 | 未在真实内核 8787 实例上逐个 invoke 验证（隔离实例 + mock 截图，未装新版插件到运行态） |
| 去抖 | 四段状态机单测 + 连续命中 5 次不重复触发 + 恢复后可再触发 | 未做跨进程重启后的接续实测（状态落盘逻辑有单测，但没有 kill/restart 端到端） |
| 重试 | httptest 验 500×2→200 attempts=3；全 500 时 attempts=3 后停并落 failed 事件 | 未对真实企业微信/钉钉/飞书网关验证加签（三家算法方向不同，代码分开写，但无真实凭据） |
| 凭据 | 对外 JSON 搜不到密钥与 `access_token=`；文件 0600；日志无凭据 | 未做内存 dump / panic 栈层面的凭据泄漏扫描 |
| 留存 | 估算/截断建议/真实占用单测 + UI 真实渲染 | `retention.json` 覆盖 `history_*` 的单一真源逻辑未做「改完立刻看曲线容量变化」的端到端点击验证 |
| 并发 | `-race` 下 evaluateRules × acknowledgeEvent 8×2 并发通过 | 未做长时间压测 |
| 截图 | 双端 PNG + `file` 实测尺寸 + md5 全异 + DOM 文本导出 | **视觉目视确认未做**（本机无 vision provider），仅以 DOM 文本作为替代证据 |

## 11. 残余风险与后续

1. **评估触发依赖刷新**（P1）：不接 scheduler 时规则只在用户打开监控页刷新时评估。建议后续加「一键创建 `monitor.sample` 周期任务」引导（`web/monitor.js` 已有 `SAMPLE_DRAFT` 预填，可复用）。
2. **邮件只配不发**（P1）：`notifyTest` 按硬要求 skip；生产启用前需真实 SMTP 环境自测，且 ADR-0054 要求「配置变更前先解决密钥加密」——本轮凭据是 0600 明文文件，未做加密。
3. **IO 历史曲线 + 日报**（P2）：shape-audit-1 的 P1-1 / P0-3，未在本卡范围。
4. **`retention.json` 与 `config.json` 两处都可表达 history 容量**（P2）：已用 `effectiveHistoryBudget` 让留存文件优先，但 UI 上「⚙ 阈值设置」里仍有 `history_points`，存在两处入口的表达重叠，建议后续把该字段从 config schema 隐藏或标注「被留存设置覆盖」。
5. **未安装到运行态实例验证**（P2）：本轮只做到「隔离实例 + mock 截图」，未把 0.7.0 装进 8787 的 plugin-data 做真实 invoke 冒烟。

## 12. 提交（两仓各一个 commit，均未 push / 未 amend / 未 `git add .`）

| 仓 | commit | 内容 |
| --- | --- | --- |
| `kore-plugin-monitor` | `15e811a47bb6f39006c88f7f3c70bf203940a745` | 10 个新方法 + 6 个新源文件 + 2 个新测试文件 + info.json/manifest/CHANGELOG/README（0.7.0） |
| `kore` | `6f39494e39dd5922b828cf329d72e577b0d83ac8` | `web/monitor.js` 四面板 + 本报告 + 2 张双端截图 |

两仓提交信息均带 `[agent:monitor-alerts]` 前缀与 `-s` 签核。`dist/` 与 `bin/` 在插件仓 `.gitignore` 内，未入库（保持 HEAD==tag 的可复现前提）。

## 13. 临时文件清理

`/tmp/monshot/` 下的一次性脚本（`dom.mjs` / `ui-shot-dom.sh` / `race_test.go` / `methods.go.bak` / `mock.json`）在报告落盘后删除；`internal/monitor/zz_race_local_test.go` 已在同一次 bash 调用内删除（`ls` 确认不存在）。工作区内不残留任何诊断脚本。
