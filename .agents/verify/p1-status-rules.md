# task-76 验收报告：P1 状态规则回读（rules / rules_error）+ 前端回填

> owner：`p1-status-rules`（implementer）｜时间：2026-12-01 01:56–02:15 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl`（waf 插件仓 + kore 前端）
> 写域：`kore-plugin-waf/internal/wafop/**`、`info.json`、`manifest.json`、`CHANGELOG.md`、`dist`（不提交）、`kore/web/waf.js`、本文件
> 事实来源：`internal/wafop/{p1.go,p1render.go,p1dump.go}`、`web/waf.js` 的 P1 区块、`.agents/verify/waf-l7-p1-e2e.md` §8 P2 / `waf-p1-ui.md` §6、ADR-0068 §3.9/§3.10

## 0. 结论

| 项 | 结果 |
| --- | --- |
| `p1Status.rules` | 已新增：`uaPatterns` / `blockScanners` / `refererAllow`，从已落盘两份 canonical 片段**纯只读**反解，与 `p1Enable` 入参逐字一致 |
| 解析失败 | 只降级：`rules` 空数组 + `rules_error`，`status` 仍 200，不返回协议错误 |
| 文件缺失 / 只有一份 | `rules` 为空数组（JSON `[]` 非 `null`），`pair` 正确表达，不误报 `rules_error` |
| 版本 | 0.8.2 → **0.9.0**（info / manifest / CHANGELOG 同步） |
| dist | 连跑两次 sha256 一致：`5dc7bca404d51693e8ad6f1ea9d006bc853a36745117a79980b261adb8784fc8`，size **3012615 B** |
| 前端回填 | 加载 P1 状态时按 rules 回填三类表单；用户改过（input/change）则不覆盖；`rules_error` 显示白话提示且不回填 |
| 门禁 | gofmt clean / go vet 0 / go test 0 / make race 0 / node --check 0 / make frontend 0 / ui-shot 0 / 行为反证 12 断言 0 失败 |
| 提交 | waf：`8511970bd2e5d64bc438b2da4f3cf1b587b32e49`；kore：`web/waf.js` 与本文件同一次提交（sha 见 `git log -1 --format=%H -- web/waf.js .agents/verify/p1-status-rules.md`） |

## 1. 字段契约（`l7.p1Status` / `waf.l7.p1Status`，向后兼容新增）

```json
{
  "rules": {
    "uaPatterns": ["sqlmap", "^nikto"],
    "blockScanners": ["/.git/", "/wp-admin/"],
    "refererAllow": ["example.com", "*.example.com"]
  },
  "rules_error": "执行面解析失败：首行不是 \"# kore-waf-p1-server v1\"（文件可能被手工改动）"
}
```

- `rules` **始终存在**，三个列表始终是数组（`[]` 而不是 `null`，UI 可无条件遍历）。
- 只有两份片段都存在、都能按 canonical 形状反解、且两文件规则互相一致时，`rules` 才可能有值；
  任何一项不满足 → 三个列表为空数组，原因进 `rules_error`（`omitempty`，成功或文件缺失时省略）。
- 读取失败（权限 / 目录 / 超限）也进 `rules_error`；文件缺失不算解析失败（`pair` 已表达状态）。
- `rules` 是**磁盘事实**，与 root 通道 / `nginx -T` / `enabled` 解耦：通道缺失时仍能回读；
  `enabled` 判据不变（仍是四道门），不因 `rules_error` 改写。
- 顺序与字面量逐字保留：UA pattern 原样；目录扫描前缀从 `~*^/\.git/ 1;` 这类转义 pattern 反解后
  与入参逐字一致；防盗链域名原样。没有隐式 trim / 大小写转换。

## 2. 解析实现（`internal/wafop/p1rules.go`，只读）

| 片段 | 反解规则 |
| --- | --- |
| 声明面 `kore-waf-p1-maps.conf` | 首行必须以 `# kore-waf-p1-maps v1` 开头；0..2 个 map 块（`$kore_waf_ua_block` / `$kore_waf_scan_block`，各至多一次）；块内第一条必须 `default 0;`，其余必须 `~*<pattern> 1;`；不允许其它指令 |
| 执行面 `kore-waf-p1-server.inc` | 首行必须以 `# kore-waf-p1-server v1` 开头；可选 `valid_referers none blocked server_names <域名…>;`（固定前缀 + ≤32 域名 + 逐个走 `validateP1RefererDomain`）；`if ($布尔) { return 403|444; }` 块；`valid_referers` 与 `if ($invalid_referer)` 必须成对；至少一条拦截 |

- UA pattern 复用 `validateP1Pattern`（K-RE）；扫描 pattern 先按 `p1ScannerPattern` 的转义白名单反解，
  再 `validateP1ScannerPrefix`，最后用 `p1ScannerPattern` 回渲染并**逐字比对**——不做近似反解。
- **交叉校验**：声明面的 UA / 扫描 map 与执行面对应 `if` 必须同时出现或同时缺席；
  「规则只落一半」→ `rules_error`（两文件不一致），避免把半份规则当成生效配置回填。
- 解析失败统一返回空规则 + 原因；`p1Status` 把原因写进 `rules_error`，不升级成协议错误。

## 3. 测试（waf 仓）

新增 `internal/wafop/p1rules_test.go`：

| 用例 | 断言 |
| --- | --- |
| `TestParseP1RulesRoundTrip` | 渲染 → 解析无损，三类规则与入参逐字一致 |
| `TestParseP1RulesOnlyOneRuleSet` | 未配置的列表为空数组而非 `nil` |
| `TestParseP1RulesErrors`（9 子例） | marker 缺失、非 canonical 指令、条目缺分号、坏 K-RE、执行面返回码被改、防盗链不成对、两文件不一致等均报错且返回空规则 |
| `TestP1StatusRulesAfterEnable` | 启用写入后 `p1Status.rules` 与入参逐字一致（含顺序），原始 JSON 带 `rules` 对象 |
| `TestP1StatusRulesWhenFilesMissingOrPartial` | pair = none / declaration_only / server_only 时 rules 空数组、`rules_error` 为空、pair 正确 |
| `TestP1StatusRulesParseFailureIsNotProtocolError` | 执行面被改坏：status 200、rules 空、`rules_error` 含「执行面解析失败」 |
| `TestP1StatusRulesWithoutChannel` | 无 root 通道时仍从磁盘回读规则（`E_NEED_ROOT` 不影响 rules） |

## 4. 版本与 dist

- `info.json` / `manifest.json`：`0.8.2` → `0.9.0`（新增返回字段，向后兼容 → minor）。
- `CHANGELOG.md`：新增 0.9.0 条目（字段、降级口径、交叉校验、版本 bump 原因、测试）。
- `make dist` 连跑两次：

```text
打包完成: dist/waf-0.9.0.tar.gz sha256=5dc7bca404d51693e8ad6f1ea9d006bc853a36745117a79980b261adb8784fc8 size_bytes=3012615 实际=3012615
打包完成: dist/waf-0.9.0.tar.gz sha256=5dc7bca404d51693e8ad6f1ea9d006bc853a36745117a79980b261adb8784fc8 size_bytes=3012615 实际=3012615
```

- 包内 `info.json`：`"version": "0.9.0"`、`"size_bytes": 3012615`；`dist/` 按仓库 `.gitignore` **不提交**。

## 5. 前端回填（`kore/web/waf.js`）

| 位置 | 改动 |
| --- | --- |
| `web/waf.js:54` | 新增 `p1Touched`（用户是否改过）与 `p1Backfilled`（是否已回填，仅用于提示） |
| `web/waf.js:1205-1209` | `p1RulesOf`：把 `st.rules` 归一成三个数组；旧版插件无 `rules` 时返回 `null`（不回填） |
| `web/waf.js:1214-1233` | `syncP1Inputs`：`p1Touched` 为真直接返回；三个列表全空也不回填（保留用户输入 / 不把关闭态写成空表单）；否则写入 UA / 扫描 / 防盗链并同步开关 |
| `web/waf.js:1266` | `paintP1` 已加载分支调用 `syncP1Inputs()` |
| `web/waf.js:1296-1299` | `st.rules_error` → 红条「已落盘规则解析失败，表单未回填：<原因>」；已回填且用户未改 → 一句回填说明 |
| `web/waf.js:1469` | 启停成功（HTTP 200 / verified）后清 `p1Touched`，下一次状态刷新以磁盘回读为准 |
| `web/waf.js:2148-2152` | 三个文本域 `input`、扫描开关 `change` 置 `p1Touched = true`（程序赋值不触发 `input`，不会误判） |

兼容性：0.8.x 插件不返回 `rules` → 不回填、不报错；0.9.0 插件 + 旧前端忽略新增字段，互不破坏。

## 6. 验收命令与退出码

```text
$ cd kore-plugin-waf && gofmt -l .                     # 无输出
EXIT=0
$ GOWORK=off go vet ./...
EXIT=0
$ GOWORK=off go test -count=1 ./...
ok  github.com/pengtang1024/kore-plugin-waf
ok  .../internal/plugincfg
ok  .../internal/wafop
ok  .../tests/boundary
ok  .../tests/e2e
ok  .../tests/fault
EXIT=0
$ make race
ok  .../tests/boundary  1.043s
EXIT=0

$ cd kore && node --check web/waf.js                    # 无输出
EXIT=0
$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件，零依赖；…）
[INFO] 首屏合计（gzip -9）: 91092 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节，余量 131 字节
EXIT=0
```

`waf.js` 是懒加载视图，不在首屏六件套内；首屏 gzip 与改动前一致（91092 B）。

截图（官方 `scripts/ui-shot.sh`，`--out-dir /tmp`）：

```text
$ bash scripts/ui-shot.sh --scene waf-p1 --route 'security/network?section=waf' \
    --desktop --mobile --binary /tmp/p1-rules-build/kored \
    --mock /tmp/p1-rules-shot/mock.json --expect-text '流量规则（P1）' --settle 1800 --out-dir /tmp
[OK] desktop 1440x4267 623656B /tmp/waf-p1-desktop-01.png
[OK] mobile 390x844 89066B /tmp/waf-p1-mobile-01.png
[DONE] scene=waf-p1 route=security/network?section=waf
EXIT=0
```

`file` / `identify`：桌面 `1440 x 4267`（full-page，sha256 `f8bb59e0…`）、手机 `390 x 844`（sha256 `18e985be…`）。
桌面图可见 P1 面板「P1 已生效」+「表单已按当前落盘规则回填…」+ UA `sqlmap/^nikto`、目录扫描勾选 `/ .git/ /wp-admin/`、防盗链 `example.com/*.example.com`。

**构建来源诚实声明**：跑 ui-shot 时共享工作树里存在**其它 agent 未完成的** `internal/core/supervisor`
改动（`instance.go` / `manager.go` / `options.go` / `start.go` 已改 + 未跟踪 `backoff.go` 引用未定义
符号），脚本的「当前工作树」构建失败并自动回退 HEAD——那会截到**不含本次前端改动**的 HEAD 页面。
因此改用 `git archive HEAD` + 覆盖当前 `web/waf.js` 的隔离树构建 kored（`/tmp/p1-rules-build/kored`），
再以 `--binary` 截图：截图内容 = HEAD + 本次前端改动，未触碰其它 agent 的在途文件。

## 7. 行为反证（两条，隔离 kored + 真实 Chromium，脚本在 `/tmp`，跑完不入库）

harness：隔离 kored（HEAD + 本次 `web/waf.js`，config/state/run/log 全落 `/tmp`，随机端口）+
真实登录 + 真实 Chromium；`page.route` 只桩 WAF 方法响应（`p1Status` 可在 normal / error 间切换）。

```text
[PASS] rules 回填：uaPatterns 与状态逐字一致 — "sqlmap\n^nikto"
[PASS] rules 回填：blockScanners — "/.git/\n/wp-admin/"
[PASS] rules 回填：目录扫描开关按 rules 勾选
[PASS] rules 回填：refererAllow — "example.com\n*.example.com"
[PASS] 回填提示可见（未改状态）
[PASS] 状态刷新按钮真的触发了 p1Status 请求 — clicked=clicked before=1 after=2
[PASS] 反证1：用户改过的表单不被状态刷新覆盖 — "user-edited-token"
[PASS] 反证1：刷新后仍无 p1Enable 请求（只读） — enableCalls=0
[PASS] 反证2：rules_error 显示解析失败提示 — 已落盘规则解析失败，表单未回填：执行面解析失败：首行不是 "# kore-waf-p1-server v1"（文件可能被手工改动）
[PASS] 反证2：rules_error 时不回填表单 — ""
[PASS] 反证2：rules_error 时目录扫描不勾选
[PASS] 页面无 JS 异常
[SUMMARY] 12 passed, 0 failed
HARNESS exit 0
```

- **反证 1**：先把 UA 改成 `user-edited-token`（触发 `input` → `p1Touched=true`），再点 P1 面板「刷新」
  触发 `p1Status` 重新请求（请求计数 1→2）；UA 仍为 `user-edited-token`，没有被 rules 覆盖；全程
  `p1Enable` 请求数 0（状态页只读）。
- **反证 2**：把 `p1Status` 桩切到 `rules=[] + rules_error=执行面解析失败…` 后整页重载（`p1Touched` 归零）：
  页面显示「已落盘规则解析失败，表单未回填：…」，UA 文本域为空、目录扫描未勾选——解析失败时**不回填**，
  也不把不可信内容写回表单。

## 8. 提交

```text
waf 仓（develop） 8511970bd2e5d64bc438b2da4f3cf1b587b32e49
  [agent:p1-status-rules] feat(waf): p1Status 回读已落盘规则（rules/rules_error）并版本 0.9.0（task-76）
  6 files changed, 766 insertions(+), 5 deletions(-)
  CHANGELOG.md / info.json / manifest.json / internal/wafop/p1.go /
  internal/wafop/p1rules.go / internal/wafop/p1rules_test.go
  不 push、不 amend、未 git add .；dist/ 未提交
kore 仓（main）
  [agent:p1-status-rules] feat(web): WAF P1 状态按 rules 回填表单 + rules_error 提示（task-76）
  web/waf.js + 本文件（同一次提交；sha 见 git log -1 --format=%H -- web/waf.js）
  不 push、不 amend、未 git add .；未触碰其它 agent 在途文件
```

## 9. 残余风险

1. **文档版本漂移**：`README.md:237`、`CONTRIBUTING.md:29/46/47` 仍写 `waf-0.8.2.tar.gz` / `v0.8.2`；
   本卡写域不含这两个文件，G-17 的 `DOC_VERSION_DRIFT` 会 WARN。建议随发布任务同步到 0.9.0。
2. **索引未同步**：`kore-plugins` 的 `index/plugins.json` / `versions.lock.json` 未更新到 0.9.0（写域与推送均不在本卡）。
3. **截图未入库**：任务指定 `--out-dir /tmp`，双端图在 `/tmp/waf-p1-{desktop,mobile}-01.png`，
   未放 `.agents/verify/screenshots/`（G-28 归档口径偏离，属任务卡显式指定）。
4. **ui-shot 默认工作树构建暂不可用**：共享工作树有其它 agent 未完成的 `internal/core/supervisor`
   改动导致 `go build ./cmd/kored` 失败，脚本回退 HEAD 且不报错；本卡用隔离树 + `--binary` 规避。
   该问题与本卡改动无关，后续 agent 需自行确认其改动可编译。
5. **`rules_error` 与 `enabled` 正交**：手工改成 nginx 合法但非 canonical 的片段可能 `enabled=true`
   同时 `rules_error` 非空；UI 会显示「解析失败、未回填」，不会用猜测值覆盖表单。
6. **严格 canonical 解析**：手工等价改写（如调整缩进以外的结构、加注释后仍合法）会判解析失败——
   这是刻意取舍：宁可不回填，也不做可能误导的近似反解。
7. **单文件状态**：只有一份片段时 rules 为空（pair 已表达不完整），不做半份回填。
8. **旧版本互操作**：0.8.x 插件无 `rules` → 前端不回填也不报错；0.9.0 插件对旧前端无破坏性字段变更。

## 10. 一句话结论

`p1Status` 已能把「磁盘上真实落盘的 P1 规则」以与入参逐字一致的 `rules` 回读给前端，解析失败只降级为
`rules_error`；前端据此回填且不覆盖用户已改内容，0.9.0 dist 两次同 sha；门禁与行为反证全部有退出码与断言证据。
