# task-60 验收报告：WAF 流量规则（P1）前端（web/waf.js）

> owner：`waf-p1-ui`（implementer）｜时间：2026-11-30 23:33–23:57 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（分支 `main`）
> 写域：`web/waf.js`、`.agents/verify/screenshots/waf-p1-{desktop,mobile}-01.png`、本文件
> 事实来源：`kore-plugin-waf/internal/wafop/{p1.go,p1render.go,p1dump.go}`（方法名 / 参数 / 返回字段以码为准）、ADR-0068 §3.9/§3.10、`web/waf.js` 既有 CC 面板与错误范式、`scripts/ui-shot.sh`
> 代码提交：`e2b75457e10d02db2e46992514670c5bc47a9067`（`[agent:waf-p1-ui]`，3 文件，+633/−3，不 push / 不 amend / 未 `git add .`）

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 流量规则（P1）区块 | 已加入 `web/waf.js`「CC 限流」之后：固定语义说明 + 状态卡 + 表单 + 二次确认 + 结果/错误区 |
| 状态字段 | `enabled`、`pair(both/declaration_only/server_only/none)`、`coverage{expected,actual,matched}`、两文件 `size/sha256/marker_present`、dump 双 marker、`config_valid`、`summary` 全部呈现 |
| 写操作 | `waf.l7.p1Status`（读）/ `waf.l7.p1Enable` / `waf.l7.p1Disable`；启停均二次确认；确认时冻结参数快照、锁定表单 |
| 错误下一步 | `E_CONFLICT` / `E_UNSUPPORTED` / `E_UPSTREAM` / `E_NEED_ROOT` 四类各有白话原因 + 可执行下一步 + 折叠的原始提示 |
| 三字段 | `reverted` / `config_valid` / `verified` 三个独立格子展示（不合成一个「已回滚」），失败与成功路径都覆盖 |
| 移动端 | 390×844 实测按钮/开关 44px、文本域 ≥44px（真实 Chromium 量测，PM 见 §4.3）；无框架、无新依赖 |
| 首屏预算 | `make frontend` exit 0：首屏 gzip **91092 B / 307200 B**；`waf.js` 是懒加载视图，不在首屏六件套内 |
| 截图 | 官方 `scripts/ui-shot.sh` exit 0；桌面 **1440×3928**（full-page）、手机 **390×844** |
| 行为反证 | 41 条断言全部 PASS（隔离 kored + 真实 Chromium，仅 WAF 方法响应为桩），四条反证逐条见 §4 |

## 1. 改动点（仅 `web/waf.js`）

| 位置 | 内容 |
| --- | --- |
| `web/waf.js:905-1442` | 新增 P1 面板逻辑：`p1Data/p1Fragment/p1Coverage/p1Marker` 取值、`p1Writable/p1CanDisable` 写入闸门、`p1StatusFailure` / `p1FailureBlock` 错误翻译、`p1FieldsBlock` 三字段、`readP1UA/readP1Scan/readP1Referer/readP1Params` 前端校验、`loadP1Status/paintP1/paintP1Form/paintP1Confirm/beginP1/applyP1` |
| `web/waf.js:2053-2111` | 渲染接入：面板标题「流量规则（P1）」、固定「生效范围与误伤说明」（全站按 server 生效 / ACME 与健康检查可能误伤）、UA 黑名单多行文本域、目录扫描开关 + 前缀、防盗链多行文本域、启用/关闭按钮、hint/确认/结果挂载点 |
| `web/waf.js:52-53, 286, 902, 1854, 2206` | 状态初始化、`hidePanels` 纳入 P1 面板、`refreshAll` 增加 `loadP1Status`、初始 `paintP1()` |
| `web/waf.js:1930-1965` | P1 专用样式：说明块、状态、全宽表单、三字段网格；<640px 时按钮 `min-height:44px`、文本域 16px（防 iOS 聚焦放大）、三字段单列 |

口径（以代码为准，不按设计稿旧字段名）：

- 读：`POST /api/v1/invoke/waf/waf.l7.p1Status`；写：`waf.l7.p1Enable` / `waf.l7.p1Disable`（均带 `confirm:true`）。
- `p1Status` 的 `pair` 四值分别映射为中文；协议原值只放在「两文件配对」格子的 `title`（`pair=...`），正文不露内部枚举。
- `p1Status` 不返回规则内容：表单在换页/刷新后不回填，启用即整份重写；该限制写在面板 hint 与 §6 残余风险。
- UA 前端校验与任务卡一致：多行字面量、空行忽略、**禁空白**（含首尾空白）、**单条 ≤128B**、同名去重、无锚定 ≤8 条；目录扫描按后端文法校验；防盗链「多行归一」（去首尾空白 + 转小写 + 去重 + 域名/IP 校验）。任一不合法在 `beginP1` 阶段返回，**不调用 `p1Enable`**。
- 关闭入口在 `pair=server_only` / `nginx -T` 不通过时仍可用（这是后端建议的修复动作）；`E_NEED_ROOT` 时禁用。

## 2. 验收命令与退出码

```text
$ node --check web/waf.js
（无输出）
exit 0

$ git diff --check -- web/waf.js
（无输出）
exit 0

$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件，零依赖；…）
[INFO] 首屏合计（gzip -9）: 91092 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[INFO] i18n 增量（gzip -9）: 2941 字节 / 预算 3072 字节（3 KiB）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节，余量 131 字节
exit 0
```

首屏 gzip 分项：`index.html 1006`、`style.css 23111`、`app.js 43766`、`shell.js 20268`、`i18n.js 1594`、`i18n-zh-CN.js 1347`，合计 **91092 B / 307200 B**，与改动前的 91092 B 一致。

说明：`make frontend` 的「首屏体积漂移」WARN 为**存量**（app.js +5763 / style.css +894 / shell.js +1253 均由本轮之前的已提交改动引入）；`waf.js` 不在首屏 `FILES` 六件套内，本卡对首屏字节数贡献为 0，红线未破。

## 3. 截图（官方脚本，双端）

```text
$ bash scripts/ui-shot.sh --scene waf-p1 --route 'security/network?section=waf' \
    --desktop --mobile --mock /tmp/waf-p1/mock.json \
    --expect-text '流量规则（P1）' --settle 1800
[INFO] 构建来源: 当前工作树
[INFO] kored: /tmp/kore-ui-shot-cache/kored-267cbac1c5e6e243
[INFO] 隔离实例: pid=1723946 port=55489
[OK] desktop 1440x3928 527931B .agents/verify/screenshots/waf-p1-desktop-01.png
[OK] mobile 390x844 91870B .agents/verify/screenshots/waf-p1-mobile-01.png
[DONE] scene=waf-p1 route=security/network?section=waf
exit 0
```

`file` / `identify` 实测：

| 文件 | `file` | `identify` | 大小 | sha256 |
| --- | --- | --- | --- | --- |
| `waf-p1-desktop-01.png` | PNG image data, **1440 x 3928**, 8-bit/color RGB | 1440×3928 sRGB | 527931 B | `e89be9f106d7abdce0afb17dfc66967e5eef68934513c0efc9f4711c067ce5fe` |
| `waf-p1-mobile-01.png` | PNG image data, **390 x 844**, 8-bit/color RGB | 390×844 sRGB | 91870 B | `7ffc689dee761751f4eb14928b08eebaa1927e10d18001f7d51fb8dd442cc72d` |

- mock 按脚本机制通过 `--mock` 注入（`/-/onboarding`、`waf.status`、`waf.bans`、`waf.rules`、`waf.logs`、`waf.l7.status`、`waf.l7.p1Status`）；隔离实例、真实登录、真实 Chromium，未改主实例。
- 手机图由脚本按 `--expect-text` 自动滚到包含「流量规则（P1）」的 `section.panel` 顶部，展示 P1 面板标题、固定语义说明与状态卡；表单 44px 由 §4.3 的真实浏览器量测补证。

## 4. 行为反证（四条 + 四类错误）

harness：隔离 kored（`/tmp` config/state/run/log + 随机端口，结束即停）+ 真实登录 + 真实 Chromium；`page.route` 只桩 WAF 方法响应，`page.on('request')` 统计前端真实请求。脚本在 `/tmp/waf-p1/`（工作区外，跑完删除，不入库）。

```text
$ bash /tmp/waf-p1/run-harness.sh
...
[HARNESS] 41 assertions, 0 failed
exit 0
```

### 4.1 四条必验反证

| # | 反证 | 证据（断言原文） |
| --- | --- | --- |
| 1 | **pair 不完整提示** | `S1 pair=declaration_only 出现「两文件不完整」`；`S1 pair 不完整给 site 0.10.0 升级提示`；`S1 pair 不完整给重渲染 vhost 提示`；`S2 pair=server_only 说明只有执行面`；`S2 server_only 建议先关闭清理`；`S2 server_only 仍给 site 0.10.0 升级提示` |
| 2 | **E_CONFLICT 文案** | `S5 E_CONFLICT 白话原因（非裸 JSON）`；`S5 E_CONFLICT 指出重复定义 map`；`S5 E_CONFLICT 给 site 0.10.0 / 重渲染下一步`；`S5 原始 JSON 不进可见文案`；`S5 覆盖度明细可见`（期望 2 / 实际 1） |
| 3 | **三字段分开** | `S5 三字段分开展示（3 个格子） — count=3`；取值 `回滚动作完成 / 是 \| 回滚后配置合法 / 是 \| 四道门全绿 / 否`；`S6 E_UPSTREAM 三字段分开展示`；`S8 成功也按三字段分开展示` |
| 4 | **非法 UA 不发请求** | `S7 UA 含空白：前端报「包含空白字符」`；`S7 UA 含空白：没有发 p1Enable 请求 — enableCalls=0`；`S7 UA 超 128B：前端报「超过 128 字节」`；`S7 UA 超 128B：仍然没有发 p1Enable 请求 — enableCalls=0`；同时未打开确认条 |

### 4.2 四类错误的「白话下一步」

| 错误码 | 触发场景 | 断言 |
| --- | --- | --- |
| `E_NEED_ROOT` | 状态侧 `error_code=E_NEED_ROOT`、`available=false` | `S3 E_NEED_ROOT 出现「需要以 root 运行的 kore 服务」`；`S3 E_NEED_ROOT 给重启命令`；`S3 E_NEED_ROOT 时启用按钮禁用` |
| `E_UNSUPPORTED` | 状态侧 `error_code=E_UNSUPPORTED`（nginx 不可用 / `-T` 不通过） | `S4 E_UNSUPPORTED 出现「宿主机 nginx 不可用或配置不合法」`；`S4 E_UNSUPPORTED 给 nginx -t 排查命令` |
| `E_CONFLICT` | `p1Enable` 返回 409，detail 带 `duplicate map` + 覆盖度 2/1 | 见 §4.1 #2；正文含「其它片段重复定义了 `$kore_waf_ua_block`」与「先升级 site 到 0.10.0 并重渲染全部 vhost」，原始 JSON 只在折叠区/不出现 |
| `E_UPSTREAM` | `p1Enable` 返回 502，detail 带 nginx 首行 + `reverted/config_valid/verified` | `S6 E_UPSTREAM 显示 nginx 首行错误`；`S6 E_UPSTREAM 明确已回滚`；`S6 E_UPSTREAM 三字段分开展示` |

### 4.3 其它已断言项

- `S5 启用前弹二次确认`、`S5 确认文案带规则条数快照`、`S8 确认期间表单锁定`、`S8 确认后提交的 uaPatterns 是打开确认时的快照 — ["sqlmap"]`（确认期间脚本强改 DOM value，提交仍用快照）。
- `S8 成功提示「已生效」`、`S8 成功回读 p1Status（刷新状态） — statusCalls=2`。
- `S9` 移动端真实量测：`enable=44, disable=44, toggle=44, ua=120, scan=120, referer=120`，全部 ≥44px。
- `无页面 JS 异常`（整个 harness 期间 `pageerror` 为 0）。

## 5. G-28 ③ 产品定位自评（三问）

**问 1：本页解决什么用户问题？**
把 WAF 的 P1 规则（UA 黑名单 / 目录扫描 / 防盗链）从「只能手工改 nginx」变成可看、可配、可回滚：用户能看到它是否**真的生效**（两文件都在 + `nginx -T` 双 marker + map 唯一 + 覆盖度完整，而不是「文件写了」就算），能看到两文件大小/摘要/marker 与覆盖缺口；能一次填三类规则并启停，失败时知道是 root 通道、nginx 配置、site 未升级 0.10.0 / 未重渲染，还是 map 被重复定义；固定语义说明明确「全站按 server 生效」与「ACME/健康检查可能误伤」，避免把单站规则误当全站规则或把证书续期打挂。

**问 2：与宝塔 / 1Panel 同类功能的差距？**
宝塔/1Panel 通常提供 UA/URL 黑名单、目录扫描拦截、防盗链的图形化开关，并按站点维度落配置，部分带命中日志与挑战页。本实现刻意克制：只渲染受控的 nginx `map` + `if/return` 片段，不捆绑 nginx、不做挑战页/验证码、不提供命中曲线；规则是**全站按 server** 而非按站点编辑。强项是失败可见与回滚语义：两文件事务 + 四道门，`reverted/config_valid/verified` 分开披露，失败时给 nginx 首行错误与可复制的排查命令，不把「命令跑过」包装成「已生效」。

**问 3：当前是「可用」还是「占位」？**
**可用（受控范围）。** 判据：① UI 是产品真实代码，隔离实例真实登录 + 真实 Chromium，双端截图可见状态卡、固定说明、表单与按钮；② 41 条行为断言覆盖 pair 四态、四类错误、二次确认/快照、非法 UA 零请求、成功回读与移动端 44px；③ 后端两文件事务/四道门由 WAF 插件 P1-W1（`kore-plugin-waf` 仓 `1e8096c`）与其 E2E 覆盖，本卡不把 mock 响应说成真机 nginx 已生效。**真机 root + nginx 下从本页点启用/关闭的端到端未在本卡复跑**，见 §6。

## 6. 残余风险 / 未做项

1. **后端响应是桩**：本卡验证「前端对真实协议形状的消费」；真实 root + nginx 的写片段 / `-t` / `-T` / reload / 回滚未在本轮复跑，由后端 E2E 报告覆盖，本卡不复用其结论。
2. **状态不回读规则内容**：`p1Status` 只返回片段摘要/配对/覆盖度，不返回 UA/扫描/防盗链列表；页面刷新后表单为空，更新时整份重写。已在 hint 明示；若后续需要「看到当前规则」，需插件侧在 status 增加规则摘要（协议变更，非本卡写域）。
3. **防盗链单独启用被拒**：与后端一致（声明面必须有 map 块），前端提示「至少需要一条 UA 规则或目录扫描规则」；这是协议约束，不是缺陷。
4. **截图只覆盖启用态 + mock**：双端图为 mock 的「P1 已生效」默认态；失败态/确认条/空态由 §4 harness 断言覆盖，截图不重复构造瞬时状态。
5. **真机触摸/浏览器覆盖**：44px 用 Chromium 390×844 量测；未在 iOS Safari / Android 真机复测（页面使用既有 `.field-input` 与 `--kore-touch`，无新框架）。
6. **首屏漂移 WARN 为存量**：`make frontend` 的 WARN 来自本轮之前的 app.js/style.css/shell.js 增长；`waf.js` 不在首屏六件套内，本卡不更新 `BASE_FILES` 快照（不在写域）。
7. **未跑全量 `make check`**：按任务卡只跑 `node --check` / `make frontend` / `ui-shot` / 行为 harness；全量门禁由集成轮负责。

## 7. 写域 / 运行态 / 凭据声明

- **写域**：代码提交 `e2b7545` 精确 3 文件——`web/waf.js` + 两张 `waf-p1-*.png`；本报告单独提交。未 `git add .`、未 amend、未 push、未改他人文件。
- **G-29**：截图与 harness 全部起隔离 kored（config/state/run/log 落 `/tmp`、随机端口、结束停进程）；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例。
- **G-30**：本文件、mock 与 harness 无明文口令/密钥；隔离实例口令由脚本运行时随机生成，未落盘到仓库。
- **临时物**：`/tmp/waf-p1/`（mock + harness + 日志）在验收后删除，不留在工作区。
