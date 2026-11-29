# P2 文案修复 · G-28 双端截图与产品定位自评

> 2026-11-29 · 执行者 `kore-p2`（implementer）· 归属 task-367（内核 5 条 P2 合并一次 bump 0.1.8）。
> 覆盖两个 UI 改动：`web/monitor.js`（P2-6 监控空态死链 →「软件商店 → 插件管理」）、
> `web/sites.js`（P2-7 建站成功卡新增「复制本机 hosts 行」+ 白话 hosts/本机预览提示）。
> 隔离实例 `127.0.0.1:55131`，独立 config/state/run/log 全落 `.agents/verify/.tmp-korep2/`；
> 主实例 8787 / `.kore-local*` / `bin/kored` 未碰（仅 `ss` 只读观察，未参与取证）。收工已停实例、删临时目录。
> 浏览器 = Playwright headless（chromium 1255 headless-shell），两个 viewport 各开独立 context；
> 全程未联网业务。口令只以随机串写在隔离临时文件（0600），不进报告 / 截图 / 提交。

## 1. 截图清单与实测尺寸（identify + read_image 逐张目视）

| 场景 | 文件 | `identify -format '%f %wx%h %b'` | `read_image` 目视结论 |
| --- | --- | --- | --- |
| 监控空态面板（PC） | [kore-p2-monitor-desktop-01.png](screenshots/kore-p2-monitor-desktop-01.png) | `1440x2832 270182B`（宽 1440，full-page） | 系统监控页 → 历史曲线面板（今天/昨天/7天/自定义 + 日期框）→ 空态标题「监控数据还在收集中」→ 说明「还差采样点…」→ **新文案「离线安装后，请先到「软件商店 → 插件管理」启用监控插件，再回来建采样任务；直接建任务会失败。」** → 按钮「一键开启连续采样」；无 canvas、无白屏 |
| 监控空态面板（手机） | [kore-p2-monitor-mobile-01.png](screenshots/kore-p2-monitor-mobile-01.png) | `390x3956 247708B`（精确手机视口，非同图缩放） | 窄屏单列：范围按钮与日期框自适应换行；同一提示在按钮上方完整可读、无截断；底部 tab 固定导航为全页截图表现，未遮挡提示与按钮 |
| 建站成功面板（PC） | [kore-p2-site-created-desktop-01.png](screenshots/kore-p2-site-created-desktop-01.png) | `1440x900 141100B` | 站点已建好卡：访问地址 + 5 个按钮（在浏览器打开 / 复制访问地址 / **复制本机 hosts 行** / 管理这个站点 / 再建一个站点）→ **白话提示「域名还没解析到这台机器…本机预览请先点「复制本机 hosts 行」把「127.0.0.1 <域名>」贴到 /etc/hosts（Windows 为 C:\Windows\System32\drivers\etc\hosts）…」**；下方 nginx 缺失提示条独立存在 |
| 建站成功面板（手机） | [kore-p2-site-created-mobile-01.png](screenshots/kore-p2-site-created-mobile-01.png) | `390x1259 124629B`（精确手机视口） | 成功卡按钮自动折行成 2+2+1 排列，触摸目标未挤成一行；hosts 提示完整可读、无横向溢出；底部 tab 未遮挡内容 |

- `file` + `identify` 实测宽高：PC 均 **1440** 宽、手机均 **390** 宽；full-page 高度按内容增长（监控 2832/3956，建站 900/1259）。
- sha256 四张互异（非同图缩放冒充双端）：
  - monitor desktop `4faa50850281c1ee2b62e6c4aaea2d34e9bbc9eb0021601e81ca186e929e6bfb`
  - monitor mobile `041d2a5712ad91f7d49ec8feee25537c9e63a28e23ef2252fba770dc8e907518`
  - site-created desktop `d2f92e587ec2022edebfa80ed992885189c2493cfdf9ff50ad786733b82cbf0d`
  - site-created mobile `e19fa3d1f703d2883b8a8b42d77c802eafc58c16dbed57a86a0a09ed62fd0aeb`
- DOM 断言（Playwright，两端一致）：监控空态 `hintVisible=true`、`hasNewText=true`（含「软件商店 → 插件管理」）、`canvases=0`（真无采样点）；建站卡 `createdCard=true`、`hostsButton=true`、`hint=true`；四个 context 的 `pageerror` 均为 `[]`。

## 2. 取证口径与诚实边界

- **监控空态**：真实隔离实例离线安装并启用 `monitor-0.6.0`，history 仅 1 个采样点（<2 → 真空态），走生产 `web/monitor.js` 的 `KoreUI.emptyBlock` hint 槽位渲染；提示是通用操作说明，不伪造报错。
- **建站成功卡**：隔离实例离线安装并启用 `site-0.8.3`、真实登录、真实填域名并提交建站表单。沙箱 `/etc/nginx/conf.d` 为只读 FS，真实 `site.create` 在 vhost 写入处失败（如实记录），故仅对 `POST /api/v1/invoke/site/site.create` 注入**符合真实响应形状的成功结果**（`created/applied/test_passed/reloaded/vhost_path`），其余调用（登录 / CSRF / site.list / 页面装配 / 步骤条）全走真实实例。DOM/CSS 由生产 `web/sites.js` + `web/site-edit.js` 真实渲染，非设计稿 / 拼接图；**这正是「站点建站面板」的成功出口态**，与首领裁决「CTA 行为正确、只增强提示」一致。
- 截图命名符合 G-28：`<场景>-desktop-*.png` / `<场景>-mobile-*.png`，落在 `.agents/verify/screenshots/`。
- 本轮未改主实例运行态配置；无需回切。临时脚本 / 二进制 / 口令文件收工已删净，不留工作区垃圾。

## 3. 产品定位自评（三问）

**问 1：本页解决什么用户问题？**
监控空态此前把用户导向不存在的「插件」页，离线安装后按提示找不到启用入口、直接建采样任务必然失败；本次把入口改成真实存在的「软件商店 → 插件管理」，并前置说明「离线安装后先启用、再回来建任务」，空态从「给一个会失败的按钮」变成「给一条能走通的路径」。建站成功卡此前只对已解析域名可用，未解析域名点「在浏览器打开」必然打不开；本次在既有 CTA 旁增「复制本机 hosts 行」一键复制 `127.0.0.1 <域名>` + 白话说明（含 Windows hosts 路径、正式访问改解析），小白不用懂 DNS / 反向代理也能在本机按域名预览。两处都只改文案与既有槽位，不增复杂逻辑。

**问 2：与宝塔 / 1Panel 同类功能的差距？**
宝塔 / 1Panel 监控开箱即有采集、建站自动处理本地解析预览；Kore 是薄壳 + 插件形态：监控由用户自建周期采样任务驱动（G-19 禁轮询、默认无任务），离线安装插件需显式启用，站点域名解析不在内核职责内（G-31 零侵入）。本次把这两条真实前置条件讲清楚，缩小「看起来能点、点了却失败」的体验差距；仍有差距——无服务端时序库、无自动 hosts 写入、需用户自己粘一行 hosts，这是明确设计边界，不在本卡扩大。

**问 3：当前是「可用」还是「占位」？**
**可用（受控范围）。** 判据：①两个面板在隔离实例真浏览器双端均渲染出新增文案，DOM 断言全真、无横向溢出、无 JS 错误；②监控为真实空态（canvas=0、1 个采样点），提示复用 `emptyBlock.hint` 既有槽位；建站卡由生产 `sites.js`/`site-edit.js` 渲染，仅 vhost 写入因沙箱只读被 mock（已在 §2 如实标注），CTA 行为与成功出口逻辑零改动；③A3 新文案含「请」且 ≥8 字、A4 无内部术语新增，后端逻辑 / 插件版本 / 索引 / 主实例均未改；④全量门禁（go test / node --check / make frontend / usability-check / docs-check / secret-check / version-check）见 task-367 交付贴出的命令 + 退出码。诚实边界：本卡只证 UI 文案与引导可达，真实跨天采样曲线与真实 nginx 建站落盘分别由既有 P3 / e2e 报告覆盖，不冒充已验。
