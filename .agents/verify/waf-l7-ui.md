# WAF CC 限流（L7）前端交付 · 自评与双端证据（task-39 / G-28）

> 执行者：`waf-l7-ui`（task-39）· 2026-11-30 · 写域：`web/waf.js`、`.agents/verify/screenshots/waf-l7-{desktop,mobile}-01.png`、本文件。
> 代码提交：`58508b6` `[agent:waf-l7-ui] feat(web): 新增 WAF CC 限流（waf.l7.*）状态卡、表单与错误映射`（3 files, +364/−3；未 push / 未 amend）。
> 插件方法真名严格按 `POST /api/v1/invoke/waf/waf.l7.status|enable|disable` 调用；裸 `l7.*` 会 400，本页未使用裸名。

## 0. 交付摘要

`web/waf.js` 新增「CC 限流」面板（状态卡 + 表单 + 二次确认 + 结果区），消费 WAF 插件 0.7.x 已交付的 `waf.l7.status / enable / disable`：

| 能力 | 实现要点 |
| --- | --- |
| 状态卡 | `enabled`、`rate`（请求/秒/IP）、`burst`（个请求）、`status`（429/503）、片段大小 `fragment.size`、片段摘要 `fragment.sha256` 前 12 位、生效性 `dump.checked/ok/contains_marker`、片段路径与 marker 状态 |
| 表单 | `rate` 1–1000 必填、`burst` 1–1000 可选（留空=不加突发）、`status` 429/503；前端先校验，非法不发起请求 |
| 二次确认 | 启用 / 更新 / 关闭都先出 `.waf-confirm`（复用本视图既有 confirm 模式与样式），确认后才调用 `waf.l7.enable` / `waf.l7.disable`，均带 `confirm:true` |
| 成功后刷新 | `applied && verified` 后重新 `waf.l7.status`；`applied && !verified` 单独提示「未通过最终校验」，不谎报成功 |
| 错误映射 | `E_NEED_ROOT` → root 服务 + nginx 安装命令；`E_UNSUPPORTED` → nginx / conf.d include 指引；`E_UPSTREAM` → nginx 首行 + 是否已回滚；`E_NOTFOUND` → 插件升级指引 + 去商店；其余回退统一 `KoreUI.failureOf` |
| 移动端 | 表单 / 按钮沿用壳的 44px 触摸目标；新增 `.waf-l7-form .btn{min-height:var(--kore-touch)}`（<640px），状态格单列（复用 `.waf-grid` 既有媒体查询） |
| 降级一致性 | 无 root 通道 / nginx 缺失 / 方法缺失时写按钮禁用并给出原因，不出现「能填、点提交才报错」 |

## 1. 双端截图证据（G-28）

| 文件 | `identify` 实测 | 观察（`read_image` 实读，不是 DOM 断言） |
| --- | --- | --- |
| `.agents/verify/screenshots/waf-l7-desktop-01.png` | `1440x2926 371701B`；`file` = PNG 8-bit RGB non-interlaced | 安全 → 网络边界 → Web 防火墙；「CC 限流」面板完整可见：绿标「CC 限流已生效」「nginx 已就绪」；六个状态格（限速速率 10 请求/秒/IP、突发额度 20 个请求、超限返回 503 服务不可用、片段大小 196 B、片段摘要 9f2c4d1a6b8e…、生效性检查 nginx -T 已包含片段）；片段路径 + marker 正常；表单 rate=10 / burst=20 / 503；按钮「更新限流参数」「关闭 CC 限流」与二次确认说明 |
| `.agents/verify/screenshots/waf-l7-mobile-01.png` | `390x844 58131B`；`file` = PNG 8-bit RGB non-interlaced | 390×844 视口滚到「CC 限流」面板：标题单行、双 chip、状态格单列全宽、片段路径不横向溢出、输入框 44px 高；`rate/burst/status` 三个字段可读，超限返回码选择器在首屏下缘（继续滚动可见操作按钮，壳的底部 tab bar 为统一行为） |

`sha256sum`（exit 0）：desktop `6fe3801e7c0d632de7b4df85c206c7c00977e1144183c9309460f03fa5854ad0`；mobile `bca1337fa5e35bf957d9cb5458c490e4379be78fba31ca5716ffccb3a960f568` —— 两图尺寸与 sha 互异，非同图缩放冒充双端。

## 2. 命令与退出码

```
$ node --check web/waf.js
exit 0

$ make frontend
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节
exit 0
（体积漂移 WARN 来自 app.js/shell.js/style.css 等他人首屏改动，本卡 waf.js 是懒加载视图，不计首屏六件套）

$ WAF_L7_BEHAVIOR=confirm bash .tmp/waf-l7-ui/ui-shot-check.sh \
    --scene waf-l7-check-confirm --route 'security/network?section=waf' --desktop \
    --mock .tmp/waf-l7-ui/mock.json --expect-text 'CC 限流' --out-dir .tmp/waf-l7-ui/check
[BEHAVIOR] confirm+validation OK
[OK] desktop 1440x3000 376949B
exit 0

$ ... --behavior upstream / needroot / unsupported / notfound / success（同一脚本副本）
[BEHAVIOR] upstream+rollback OK     exit 0
[BEHAVIOR] needroot OK              exit 0
[BEHAVIOR] unsupported OK           exit 0
[BEHAVIOR] notfound OK              exit 0
[BEHAVIOR] success+refresh OK       exit 0

$ identify -format '%f %wx%h %b\n' .agents/verify/screenshots/waf-l7-*.png
exit 0（1440x2926 / 390x844）

$ file .agents/verify/screenshots/waf-l7-*.png
exit 0（均 PNG image data, 8-bit/color RGB, non-interlaced）
```

行为断言覆盖（真实 Chromium + 真实前端代码，后端响应为桩）：启用确认条文案与取消收起、关闭确认条文案、`rate=0` 客户端拒绝、`E_UPSTREAM` 显示 nginx 首行 + 「已按操作前的片段内容回滚」、`E_NEED_ROOT` 显示 root/安装命令且写按钮禁用、`E_UNSUPPORTED` 显示 conf.d include 指引、`E_NOTFOUND` 显示升级与「打开软件商店」、`applied=true` 后重新请求 `waf.l7.status`（`page.on('request')` 计数 ≥1）。

## 3. 截图工具现状与补位（诚实披露）

**官方 `scripts/ui-shot.sh` 当前对本卡场景 exit 5，阻塞点在登录步骤，不在 UI：**

```
$ bash scripts/ui-shot.sh --scene waf-l7-pre --route 'security/network?section=waf' --desktop --mobile \
    --mock .tmp/waf-l7-ui/mock.json --expect-text 'CC 限流' --out-dir .tmp/waf-l7-ui/pre
curl: (22) The requested URL returned error: 400
[FAIL] step=login 登录接口失败（实例是否进入登录门？）
exit 5

$ bash scripts/ui-shot.sh --scene probe-drift --route dashboard --desktop --out-dir .tmp/waf-l7-ui/pre
curl: (22) The requested URL returned error: 400
[FAIL] step=login 登录接口失败
exit 5
```

根因（读码 + 提交史）：`7af792f`（2026-11-25，ADR-0057 T4）起 `handlers_auth.go` 要求登录体带 `username`（缺失直接 400「请输入账号」）；而 `scripts/ui-shot.sh` 最后一次改动是 `e60bb72`（2026-11-24），登录体仍只有 `password`。因此官方脚本对**任何**场景都在 login 步失败，与本次路由/UI 无关。

补位方式：使用**官方脚本的逐字副本** `.tmp/waf-l7-ui/ui-shot.sh`，只做 3 处最小修改（副本跑完即删，未改仓库内脚本）：

1. 登录体补 `"username":"admin"`（当前内核 ADR-0057 的必填字段）；
2. 路由断言改为 `KoreShell.current() === String(r).split('?')[0]`（`current()` 返回 `security/network`，不含 `?section=waf`；官方断言严格相等，无法表达分区深链）；
3. 手机 390×844 视口截图前把 `.waf-l7-status` 所在面板滚入可视区（官方移动端 `fullPage=false`，新增块在首屏之下）。

```
$ bash .tmp/waf-l7-ui/ui-shot.sh --scene waf-l7 --route 'security/network?section=waf' \
    --desktop --mobile --mock .tmp/waf-l7-ui/mock.json --expect-text 'CC 限流'
[OK] desktop 1440x2926 371701B .../waf-l7-desktop-01.png
[OK] mobile  390x844  58131B .../waf-l7-mobile-01.png
exit 0
```

**建议（写域外，未在本卡修）**：另开工具卡修 `scripts/ui-shot.sh`，至少补 login 的 `username`，并评估把 `--route` 断言放宽到「含 `?section=` 时按一级/二级路由比较」+ 可选的移动端滚动目标参数；修好后本卡两张图可直接用官方脚本复现。

## 4. Mock 注入方式（可复现）

隔离实例是全新 state、没有安装 WAF 插件，也不具备 root nginx，故 `--mock` 注入只读/写方法响应（真实 kored + 真实登录 + 真实 Chromium，后端响应为桩）：

- `**/-/onboarding` → `{"data":{"should_auto_open":false}}`（避免首次引导遮罩挡住页面）；
- `**/api/v1/invoke/waf/waf.status` → `available=true`、`mode=enforce`、`backend{channel:true,present:true,...}`；
- `**/api/v1/invoke/waf/waf.bans`、`waf.rules`、`waf.logs` → 让页面上其余面板正常渲染；
- `**/api/v1/invoke/waf/waf.l7.status` → `available=true`、`fragment{exists:true,size:196,rate:10,burst:20,status:503,sha256:…,marker_present:true}`、`dump{checked:true,ok:true,contains_marker:true}`、`enabled:true`；
- 错误态另用 4 份 mock：`E_NEED_ROOT`（200 结构化降级）、`E_UNSUPPORTED`（200 + dump 失败）、`E_UPSTREAM`（enable 返回 502 + `detail` JSON 含 `rolled_back=true`/`steps`）、`E_NOTFOUND`（l7.status 返回 404）。

## 5. G-28 ③ 产品定位自评

**问 1：本页解决什么用户问题？**
把「CC 限流」从只有后端方法变成可看、可调、可回滚：用户能看到当前是否**真正生效**（片段存在 + `nginx -T` 含 marker，而不是文件写了就算），看到速率/突发/返回码/片段摘要与大小；能改参数或一键关闭；失败时知道是 root、nginx 还是 conf.d include 的问题，并能照着命令修。二次确认避免「点一下就把全站限速改了」。

**问 2：与宝塔 / 1Panel 同类功能的差距？**
宝塔/1Panel 的 CC 防护通常是面板内一键开启 + 图表/日志 + URL/UA 级规则 + 人机验证/挑战页。本实现刻意克制：只写一个受控 nginx 片段（全站按客户端 IP 的 `limit_req` 漏桶，rate/burst/status 三个参数），不捆绑 nginx、不做 URL/路径级规则、没有挑战页或验证码、没有限速命中曲线（`limit_req` 只写日志计数，未接审计）。强项是失败可见：写 → `nginx -t` → `nginx -T` marker → reload 四道门，失败按操作前内容回滚，并把 nginx 首行错误与回滚状态显式展示。

**问 3：当前是「可用」还是「占位」？**
**可用（受控范围），真实 root + nginx 的 UI 往返未在本卡验证。** 判据：① UI 是产品真实代码，隔离实例真实登录 + 真实浏览器渲染，双端截图可见状态卡/表单/确认文案；② 行为断言覆盖启用/关闭确认、参数校验、四类错误码与成功刷新；③ 后端四步门与真实 nginx E2E 由 `.agents/verify/waf-l7-e2e.md`（`92b6db1`）覆盖。本卡不把 mock 响应说成真机 nginx 已生效；真机 root+nginx 下从本页点启用/关闭的端到端，需要宿主具备 root 服务与 nginx 时另行验证。

## 6. 未做项 / 已知边界

1. **官方 `scripts/ui-shot.sh` 未修**（写域外）：见 §3，当前任何场景 exit 5；本卡用逐字副本 + 3 处最小修改取证，仓库内脚本保持原样。
2. **真实 root + nginx 的 UI 端到端未验证**：本卡验证的是前端对真实协议形状（`waf.l7.*` 成功/四类错误）的消费；真机 `l7.enable` 写 `/etc/nginx/conf.d` 并 reload 的行为由后端 E2E 报告覆盖，不在本卡重复。
3. **429 分支**：UI 只提供 429/503 选项与文案；真实 nginx 下 429 的请求行为未在本卡复测（后端 E2E 使用 503）。
4. **无前端单测框架**：行为断言用一次性 Playwright 副本（`.tmp/waf-l7-ui/`，跑完删除），不新增测试目录或依赖。
5. 截图与行为断言的后端响应均为 mock；未在 mock 之外修改任何接口/协议。

## 7. 运行态与写域声明

- **G-29**：未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例；所有截图与行为断言均起隔离 kored（config/state/run/log 全落 `/tmp`，随机端口，trap 停进程删目录）。
- **写域**：`git show --stat 58508b6` 仅 `web/waf.js` + 两张 `waf-l7-*.png`；本文件为同卡验收报告。未 `git add .`、未 amend、未 push。
- **G-30**：本文件与 mock 中无明文口令/密钥（登录口令由 `ui-shot.sh` 随机生成，未落盘到仓库）。
- **G-32**：本块无图表，未引入图表库/实例/定时器；页面仍无轮询（刷新由按钮/操作触发）。
