# 产品形态缺口审计 · waf / monitor / firewall

- 调研时间：2026-12-01（Asia/Shanghai）。
- 角色：`shape-audit-1`，只读调研；本报告不改任何产品代码，只写本文件。
- 方法：竞品能力只取宝塔 / 1Panel 官方文档与官方产品公告（声明级，**未运行实测**）；我方能力只取源码事实（`kore-plugin-<id>/info.json`、`kore-plugin-<id>/internal/**/*.go`、`kore/web/<id>.js`），不采信 README / ADR / 文档宣称。
- 判定口径：`有` = 前端可见 + 后端真实现 + 用户能端到端完成；`部分` = 有底层方法但产品流程缺环、只有单一维度、或依赖别的插件/内核才成立；`无` = 源码未发现。
- 前置基线：用户 2026-12-01 纠偏「功能都不全，产品形态不对」；[db-parity-gap.md](./db-parity-gap.md) 已证实 db 是连接器而非管理产品。本报告用同一方法复制到 waf / monitor / firewall。

---

## 1. 证据分级与来源

| 类别 | 含义 |
| --- | --- |
| 声明级（竞品） | 官方页面文档描述 / 官方产品公告；不是我对宝塔、1Panel 的实机操作结果。 |
| 源码级（我方） | 逐行读 `info.json` / Go 后端 / JS 前端得到的事实；不是运行态实测。 |
| 实测 | 本报告未对任何竞品做实机操作；因此本报告不含竞品实测条目。 |

### 1.1 竞品官方来源（每项能力在 §2 表中逐条带链接与日期）

| 域 | 来源 | 日期 / 版本 | 级别 |
| --- | --- | --- | --- |
| WAF | [宝塔 WAF 总览](https://docs.bt.cn/user-guide/waf/) | 页面标注「更新于 2026 年 11 月 24 日」 | 声明级 |
| WAF | [宝塔 WAF 概览与防护大屏](https://docs.bt.cn/user-guide/waf/overview-and-screen/) | 2026-11-24 | 声明级 |
| WAF | [宝塔 WAF 网站防护与单站点规则](https://docs.bt.cn/user-guide/waf/site-protection/) | 2026-11-24 | 声明级 |
| WAF | [宝塔 WAF 黑白名单/地区/流量/自定义/专属规则](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | 2026-11-24 | 声明级 |
| WAF | [宝塔 WAF 防护事件、攻击报表与全局设置](https://docs.bt.cn/user-guide/waf/events-reports-settings/) | 2026-11-24 | 声明级 |
| WAF | [1Panel WAF Overview](https://1panel.pro/docs/v2/user_manual/xpack/waf/waf/) / [Dashboard](https://1panel.pro/docs/v2/user_manual/xpack/waf/dashboard/) / [Block Logs](https://1panel.pro/docs/v2/user_manual/xpack/waf/log/) / [Block Records](https://1panel.pro/docs/v2/user_manual/xpack/waf/block/) / [Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) / [Website Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/site/) | 文档页面版权 2026；未给精确更新日期 | 声明级 |
| Monitor | [宝塔监控](https://docs.bt.cn/user-guide/control/) | 页面标注「更新于 2026 年 11 月 25 日」 | 声明级 |
| Monitor | [宝塔告警设置](https://docs.bt.cn/user-guide/config/alarm/alarm-settings/) | 2026-11-24 | 声明级 |
| Monitor | [1Panel Monitor](https://1panel.pro/docs/v2/user_manual/system/monitor/) / [1Panel Settings → Panel Alerts](https://1panel.pro/docs/v2/user_manual/settings/) | 文档页面版权 2026；未给精确更新日期 | 声明级 |
| Firewall | [宝塔系统防火墙 v13.1+](https://docs.bt.cn/user-guide/system/firewall/) | 页面标注「更新于 2026 年 11 月 24 日」 | 声明级 |
| Firewall | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) / [1Panel v2.3.0 官方发布公告](https://1panel.cn/blog/1panel-v2-3-0-release.html) | 文档版权 2026；公告 2026-09-14 | 声明级 |

---

## 2. 竞品能力面（逐项：官方链接 + 准确转述 + 日期 + 分级）

### 2.1 WAF 能力清单

| # | 能力 | 宝塔官方链接 | 1Panel 官方链接 | 准确转述（声明级） | 日期 |
| --- | --- | --- | --- | --- | --- |
| W1 | 概览 / 防护大屏 | [BT WAF 概览与防护大屏](https://docs.bt.cn/user-guide/waf/overview-and-screen/) | [1Panel Dashboard](https://1panel.pro/docs/v2/user_manual/xpack/waf/dashboard/) | BT：时间范围切换、请求/恶意请求总量、QPS/流量/回源三联图、2D/3D 攻击地图、Top10 排行、AI 总结；防护大屏给 7 天拦截趋势、实时事件流、攻击来源排行。1Panel：Overview 页可看今日状态、攻击地图、请求趋势与拦截趋势。 | BT 2026-11-24；1Panel 2026 版权、无精确日 |
| W2 | 网站级防护 / 单站规则 | [BT 网站防护](https://docs.bt.cn/user-guide/waf/site-protection/) | [1Panel Website Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/site/) | BT：站点列表按行一键启停禁国外/假蜘蛛/CDN/禁 IDC/智能 CC/等待室等 9 项；单站「常用设置」可覆盖 CC 阈值、CDN 可信头；「高级规则」按站点精细开关 SQLi/XSS/文件上传等并配 6 张限制列表。1Panel：单站配置限流、默认规则、自定义规则、地区访问、CDN。 | BT 2026-11-24；1Panel 2026 版权 |
| W3 | 黑白名单（IP/UA/URL） | [BT 规则与名单](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：6 个子标签（IP/UA/URL × 白/黑），支持 IPv4/IPv6、IP 范围与 CIDR、导入/导出/清空/检索；误拦截可把回调 IP 或 URL 加白。1Panel：IP/URL/UA 黑白名单与 IP Group，白名单跳过 WAF 检查。 | BT 2026-11-24；1Panel 2026 版权 |
| W4 | 地区限制 | [BT 规则与名单](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：按洲/国家/地区及中国省市拦截或放行，支持全站或单站，优先级为禁止海外>禁止国内>地区限制。1Panel：地区访问控制（Pro）。 | BT 2026-11-24；1Panel 2026 版权 |
| W5 | 流量限制 / CC | [BT 规则与名单](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：按指定 URL、单 IP/IP+UA/所有 IP 粒度，按每秒或时间窗次数限频，触发返回 503 等，可启停/编辑。1Panel：Access Rate Limit（全局/单 URL）、Attack Rate Limit（重复触发规则）、404 Rate Limit。 | BT 2026-11-24；1Panel 2026 版权 |
| W6 | 自定义规则 | [BT 规则与名单](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：16 维度（IP/地区/省市/URI/参数/Header/POST Body/UA/Referer 等）And/Or 组合，指定站点、动作与响应页。1Panel：按 URL/IP/Header/Host 匹配并执行动作（如 /login 要求验证码，Pro）。 | BT 2026-11-24；1Panel 2026 版权 |
| W7 | CMS 专属 / 虚拟补丁 | [BT 规则与名单](https://docs.bt.cn/user-guide/waf/rules-and-lists/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：内置 26+ 条 CMS 高危 CVE 虚拟补丁规则（WordPress 等），逐条开关。1Panel：默认规则含参数/URL/HTTP/Cookie/Header/UA/SQLi/XSS 分类与恶意 IP 组。 | BT 2026-11-24；1Panel 2026 版权 |
| W8 | 防护事件 / 拦截审计 | [BT 防护事件](https://docs.bt.cn/user-guide/waf/events-reports-settings/) | [1Panel Block Logs](https://1panel.pro/docs/v2/user_manual/xpack/waf/log/) / [Block Records](https://1panel.pro/docs/v2/user_manual/xpack/waf/block/) | BT：拦截记录按时间/域名/IP/URL/UA/归属地筛选搜索、行尾拉黑 IP/加白 URL/看原始报文；临时拉黑记录可单条解封或解封所有；规则命中记录审计。1Panel：Block Logs 可看被拦请求、封 IP、URL 加白、看详情；Block Records 管临时黑名单与手工封/解。 | BT 2026-11-24；1Panel 2026 版权 |
| W9 | 攻击报表 | [BT 防护事件与报表](https://docs.bt.cn/user-guide/waf/events-reports-settings/) | [1Panel Dashboard](https://1panel.pro/docs/v2/user_manual/xpack/waf/dashboard/) | BT：按昨天/今天/自定义生成 IP 报表（次数、归属地、占比、一键拉黑）与 URI 报表，拦截搜索与 AI 安全简报。1Panel：趋势图与攻击地图（文档未列 IP/URI 明细报表）。 | BT 2026-11-24；1Panel 2026 版权 |
| W10 | 全局设置 / 规则导入导出 / 模拟攻击 | [BT 全局设置](https://docs.bt.cn/user-guide/waf/events-reports-settings/) | [1Panel Global Settings](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：总开关、一键模拟攻击验证拦截链路、配置导入/导出/恢复默认、四大规则分区（防 CC/访问过滤/漏洞防御/敏感词）。1Panel：全局开关、名单/限流/默认/自定义规则集中配置、拦截页与恶意 IP 组。 | BT 2026-11-24；1Panel 2026 版权 |

> 竞品 WAF 核心能力：W1–W10 共 10 项；两家都覆盖 W1/W2/W3/W5/W6/W8，BT 在 W4/W7/W9/W10 更强。

### 2.2 Monitor 能力清单

| # | 能力 | 宝塔官方链接 | 1Panel 官方链接 | 准确转述（声明级） | 日期 |
| --- | --- | --- | --- | --- | --- |
| M1 | 监控开关 / 保存天数 / 清空 | [BT 监控](https://docs.bt.cn/user-guide/control/) | [1Panel Monitor](https://1panel.pro/docs/v2/user_manual/system/monitor/) | BT：系统监控默认关，开启后按分钟持续采集；保存天数默认 30 天可改；显示监控日志大小并可清空记录。1Panel：设置页可开/关监控、改保存时长与采集间隔、手动清空记录。 | BT 2026-11-25；1Panel 2026 版权 |
| M2 | 五类历史资源曲线 | [BT 监控](https://docs.bt.cn/user-guide/control/) | [1Panel Monitor](https://1panel.pro/docs/v2/user_manual/system/monitor/) | BT：平均负载（1/5/15 分钟）、CPU、内存、磁盘 IO、网络 IO（可按网卡/单位切换）五类曲线，附异常排障指引。1Panel：负载、CPU、内存、磁盘 IO、网络 IO 五类监控。 | BT 2026-11-25；1Panel 2026 版权 |
| M3 | 时间范围 / 放大 / 缩放 | [BT 监控](https://docs.bt.cn/user-guide/control/) | [1Panel Monitor](https://1panel.pro/docs/v2/user_manual/system/monitor/) | BT：每图独立切昨天/今天/最近七天/自定义，支持全屏放大与底部时间轴拖拽缩放。1Panel：图表上方时间选择器调整范围。 | BT 2026-11-25；1Panel 2026 版权 |
| M4 | 面板日报 | [BT 监控](https://docs.bt.cn/user-guide/control/) | — | BT：开启日报后每日自动汇总资源趋势、网站访问、异常日志与安全风险，支持历史日报按日期回溯（专业版/企业版）。 | BT 2026-11-25 |
| M5 | 告警通道 | [BT 告警设置](https://docs.bt.cn/user-guide/config/alarm/alarm-settings/) | [1Panel Settings → Panel Alerts](https://1panel.pro/docs/v2/user_manual/settings/) | BT：微信/邮箱/钉钉/飞书/企业微信/短信/Webhook 共 7 类通道，告警列表与安全/登录/网站日志告警复用。1Panel：Email、WeCom、DingTalk、Feishu、SMS，按资源/网站/应用/备份/登录等触发，可设级别与模块。 | BT 2026-11-24；1Panel 2026 版权 |
| M6 | 告警规则 / 通知配置 | [BT 告警设置](https://docs.bt.cn/user-guide/config/alarm/alarm-settings/) | [1Panel Settings → Panel Alerts](https://1panel.pro/docs/v2/user_manual/settings/) | BT：通道集中配置 + 告警列表；阈值类配置分散在各模块。1Panel：Panel Alerts 可启停告警、配通道、默认收件人、严重级别与模块（主机/网站/数据库/容器/计划任务等），SMTP 可测试。 | BT 2026-11-24；1Panel 2026 版权 |

> 竞品 Monitor 核心能力：M1–M6 共 6 项；日报为 BT Pro/企业版能力，1Panel 对应的是 Panel Alerts 通知闭环。

### 2.3 Firewall 能力清单

| # | 能力 | 宝塔官方链接 | 1Panel 官方链接 | 准确转述（声明级） | 日期 |
| --- | --- | --- | --- | --- | --- |
| F1 | 防火墙总开关 / 禁 Ping | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | BT：开启后规则立即生效，首次启用自动保留常用端口防误锁；禁 Ping 丢弃外部 ICMP Echo。1Panel：防火墙开关 + Ping Disable 按钮。 | BT 2026-11-24；1Panel 2026 版权 |
| F2 | 端口规则（协议/端口/来源/策略/备注） | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | BT：TCP/UDP/TCP+UDP，单端口/逗号多端口/连续范围，来源默认所有 IP 可指定，策略放行/拦截、方向、备注，行尾「检测」验证连通；支持导入/导出/同步底层规则。1Panel：协议 TCP/UDP/TCP+UDP、0–65535 端口、来源所有/指定 IP、策略放行/拒绝。 | BT 2026-11-24；1Panel 2026 版权 |
| F3 | IP 规则（放行/屏蔽） | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | BT：单 IP/多 IP/CIDR/起止范围、策略与方向、备注，列表含归属地与过期时间；临时封禁可由安全插件自动写入。1Panel：指定 IP + 放行/屏蔽策略。 | BT 2026-11-24；1Panel 2026 版权 |
| F4 | 端口转发 | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | BT/1Panel：添加转发规则（协议/源端口/目标 IP/目标端口/备注），不用手写 NAT 命令。 | BT 2026-11-24；1Panel 2026 版权 |
| F5 | 地区规则（网络层） | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Global Settings（WAF 应用层）](https://1panel.pro/docs/v2/user_manual/xpack/waf/global/) | BT：按国家/地区对所有端口屏蔽/放行，带 IP 归属地池更新时间。1Panel：地区访问控制出现在 WAF 的应用层配置（Pro），系统防火墙文档未列网络层地区规则。 | BT 2026-11-24；1Panel 2026 版权 |
| F6 | 规则导入导出 / 同步 / 端口防扫描联动 | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel v2.3.0 官方公告](https://1panel.cn/blog/1panel-v2-3-0-release.html) | BT：导入/导出全部规则、同步终端手动改过的底层规则、端口防扫描联动 Fail2ban 自动封 IP。1Panel：v2.3.0 重构防火墙管理并完善主机/容器端口访问控制（公告声明级；防火墙文档未逐项列导入导出）。 | BT 2026-11-24；1Panel 公告 2026-09-14 |
| F7 | Docker 端口防护 | [1Panel v2.3.0 官方公告](https://1panel.cn/blog/1panel-v2-3-0-release.html) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | 1Panel：v2.3.0 起防火墙管理包含 Docker 已发布端口的来源访问控制；BT 系统防火墙文档未列对应页。 | 1Panel 公告 2026-09-14；文档 2026 版权 |
| F8 | 服务模板 / 常用端口预设 | [BT 系统防火墙](https://docs.bt.cn/user-guide/system/firewall/) | [1Panel Firewall](https://1panel.pro/docs/v2/user_manual/system/firewall/) | 两家 v2/v13.1 官方文档都未单列「服务模板」页；BT 提供端口范围 + 备注 + 导入导出作为迁移便捷性，1Panel 提供协议/端口/来源表单。**不列为核心共同能力**，但用户侧高频。 | BT 2026-11-24；1Panel 2026 版权 |

> 竞品 Firewall 核心能力：F1–F5 共 5 项两家都有（F5 的 1Panel 在 WAF 层）；F6/F7 为单家强项；F8 是高频体验项而非官方共同核心。

---

## 3. 我方能力面（源码事实，不采信文档宣称）

### 3.1 WAF：方法面与前端实现

- 元数据：[kore-plugin-waf/info.json:13-32](../../../kore-plugin-waf/info.json#L13-L32)，18 个业务方法：`status / rules / logs / bans / ban / unban / toggle / config.get/set / rule.add/remove/toggle / l7.status/enable/disable / l7.p1Status/p1Enable/p1Disable`。
- 后端分发：[internal/wafop/call.go:73-131](../../../kore-plugin-waf/internal/wafop/call.go#L73-L131) 逐项实现；网络层数据面为 kore 自有 nft 表（封禁集合、SYN 扫描限速、单 IP 并发上限），[info.json:47-280](../../../kore-plugin-waf/info.json#L47-L280) 列 root actions。
- 前端：[web/waf.js](../../web/waf.js) 2252 行，主要面板：模式与等级（209–565）、封禁名单（381–483）、CC 限流（557–905）、P1 流量规则（906–1486）、命中分析（1487–1624）、自定义规则与日志（1626–1820）。

| 竞品能力 | 我方判定 | 源码证据 | 缺口说明 |
| --- | --- | --- | --- |
| W1 概览 / 大屏 | 无 | [web/waf.js:1487-1624](../../web/waf.js#L1487-L1624) 只有命中分析 Top8 | 无攻击地图、无 QPS/流量趋势、无 KPI 大屏、无 7 天趋势、无实时事件流。 |
| W2 网站级防护 | 部分 | [internal/wafop/p1.go:20-27](../../../kore-plugin-waf/internal/wafop/p1.go#L20-L27)、[web/waf.js:906-1486](../../web/waf.js#L906-L1486) | P1 覆盖 site 管理的 vhost，但无「按站点开关/阈值/规则」列表与单站表单；CC 是全站单片段。 |
| W3 黑白名单 | 部分 | [internal/wafop/call.go:300-370](../../../kore-plugin-waf/internal/wafop/call.go#L300-L370)、[web/waf.js:381-483](../../web/waf.js#L381-L483) | 只有 IP/CIDR 封禁/解封；无 URL/UA 名单、无导入导出、无「加白 URL」误报处置。 |
| W4 地区限制 | 无 | `grep -rni "region\|地区" kore-plugin-waf/internal` 零命中 | 源码无国家/省市维度。 |
| W5 流量限制 / CC | 部分 | [internal/wafop/l7.go:15-56](../../../kore-plugin-waf/internal/wafop/l7.go#L15-L56) | 仅全站单片段 rate/burst/status；无按 URL、按 IP+UA 维度，无 Attack/404 rate limit。 |
| W6 自定义规则 | 部分 | [web/waf.js:1630-1644](../../web/waf.js#L1630-L1644) | nft 6 个匹配器（IP/端口/连接状态/SYN）；非 HTTP 16 维度 And/Or 编排。 |
| W7 CMS 专属规则 | 部分 | [web/waf.js:906-1486](../../web/waf.js#L906-L1486) | P1 有 UA/目录扫描/防盗链，但不是 CMS CVE 虚拟补丁清单。 |
| W8 防护事件 | 部分 | [web/waf.js:1793-1820](../../web/waf.js#L1793-L1820) | 日志列表与 Top 聚合；无多条件筛选、原始报文详情、临时拉黑记录视图、规则命中审计页。 |
| W9 攻击报表 | 部分 | [web/waf.js:1499-1524](../../web/waf.js#L1499-L1524) | 仅有 Top8 IP / Top8 规则条形图；无 IP/URI 时间范围报表、无导出、无 AI 分析。 |
| W10 全局设置 | 部分 | [internal/wafop/call.go:278-298](../../../kore-plugin-waf/internal/wafop/call.go#L278-L298) | 有 observe/enforce/off 与等级；无模拟攻击、无配置导入导出/恢复默认。 |

**结论**：风险假设「waf 只是规则开关」**不完全成立**——它有 nft 数据面、CC 限流、P1 UA/扫描/防盗链、命中分析；但按「用户能不能完成竞品那套 Web 防护运营」看，缺大屏、站点规则组、报表、白名单工作流，产品形态仍不对。

### 3.2 Monitor：方法面与前端实现

- 元数据：[kore-plugin-monitor/info.json:13-21](../../../kore-plugin-monitor/info.json#L13-L21)，7 个方法：`system / sample / processes / disks / temperature / config.get/set`。
- 后端：[internal/monitor/call.go:20-79](../../../kore-plugin-monitor/internal/monitor/call.go#L20-L79)；历史：[internal/monitor/history.go:12-25](../../../kore-plugin-monitor/internal/monitor/history.go#L12-L25) 默认 60 点 / 60 秒、上限 720 点、落盘 `<KORE_STATE_DIR>/history.json`，**只在 system/sample 被调用时追加点**，无后台定时器（G-19）。
- 告警：[internal/monitor/alerts.go:5-70](../../../kore-plugin-monitor/internal/monitor/alerts.go#L5-L70) CPU/内存/磁盘三指标阈值，warning/critical 两级；前端 [web/monitor.js:194-223](../../web/monitor.js#L194-L223) 把告警 POST 到内核 `/api/v1/alerts` 站内告警中心。
- 前端：[web/monitor.js](../../web/monitor.js) 1219 行，含历史时间范围（395–449）、Canvas 曲线（464–985）、阈值告警面板（995–1023）、阈值设置齿轮（1186–1190）。

| 竞品能力 | 我方判定 | 源码证据 | 缺口说明 |
| --- | --- | --- | --- |
| M1 开关/保存天数/清空 | 部分 | [kore-plugin-monitor/config.go:240-265](../../../kore-plugin-monitor/config.go#L240-L265)、[web/monitor.js:1183-1190](../../web/monitor.js#L1183-L1190) | 有 history_points / history_interval_s 配置与齿轮；无「开启监控」总开关、无按天保存期、无清空历史按钮。 |
| M2 五类历史曲线 | 部分 | [internal/monitor/history.go:30-60](../../../kore-plugin-monitor/internal/monitor/history.go#L30-L60)、[web/monitor.js:410-447](../../web/monitor.js#L410-L447) | 历史只有 cpu/memory/load1/disk_percent 四列；无网络 IO、磁盘 IO 历史曲线；磁盘只有百分比。 |
| M3 时间范围 | 有 | [web/monitor.js:395-407](../../web/monitor.js#L395-L407)、[web/monitor.js:905-963](../../web/monitor.js#L905-L963) | 昨天/今天/最近七天/自定义 + LTTB + hover/tap 读数已实现；但默认 60 点可使「最近七天」多数时间无数据。 |
| M4 面板日报 | 无 | `grep -rni "日报\|daily\|report" kore-plugin-monitor/internal web/monitor.js` 零命中 | 无每日汇总、无历史日报回溯。 |
| M5 告警通道 | 部分 | [internal/monitor/alerts.go:5-6](../../../kore-plugin-monitor/internal/monitor/alerts.go#L5-L6)、[web/monitor.js:202-223](../../web/monitor.js#L202-L223) | 插件不直接发邮件/Webhook；只写站内告警中心，通道由内核通知配置决定，monitor 页无通道测试/选择。 |
| M6 告警规则配置 | 部分 | [kore-plugin-monitor/config.go:199-207](../../../kore-plugin-monitor/config.go#L199-L207)、[web/monitor.js:305-333](../../web/monitor.js#L305-L333) | 仅 CPU/内存/磁盘三个全局百分比阈值；无多规则、无按站点/进程/磁盘挂载点阈值、无严重级别映射配置。 |

**结论**：风险假设「monitor 只有即时采样、缺阈值告警/历史留存」**被源码证伪**；但「缺告警通道闭环 / 报表 / 长期留存管理」**属实**，形态仍是「短期环形曲线 + 三阈值标注」，不是竞品的监控产品。

### 3.3 Firewall：方法面与前端实现

- 元数据：[kore-plugin-firewall/info.json](../../../kore-plugin-firewall/info.json)，15 个方法：`status / rules / allowPort / denyPort / deleteRule / enable / disable / ipList / recordFail / bruteSet / ipAllow / ipDeny / ipRemove / config.get/set`。
- 后端：[internal/fwop/call.go:13-57](../../../kore-plugin-firewall/internal/fwop/call.go#L13-L57) 逐项实现；默认后端 auto（ufw > iptables > none），写操作带 SSH 护栏与 dry_run。
- 前端：[web/firewall.js](../../web/firewall.js) 825 行：状态与规则（129–443）、IP 名单与防爆破（445–725）、表单（726–825）。
- 明确边界：[internal/fwop/switch.go:6](../../../kore-plugin-firewall/internal/fwop/switch.go#L6) 注释「fail2ban/sshguard 归 kore-plugin-ssh-guard」，本插件不做入侵防御联动。

| 竞品能力 | 我方判定 | 源码证据 | 缺口说明 |
| --- | --- | --- | --- |
| F1 总开关 / 禁 Ping | 部分 | [web/firewall.js:150-170](../../web/firewall.js#L150-L170)、[internal/fwop/call.go:262-285](../../../kore-plugin-firewall/internal/fwop/call.go#L262-L285) | enable/disable 有；无禁 Ping、无首次启用自动保留常用端口。 |
| F2 端口规则 | 部分 | [web/firewall.js:280-329](../../web/firewall.js#L280-L329)、[internal/fwop/call.go:90-148](../../../kore-plugin-firewall/internal/fwop/call.go#L90-L148) | 单端口 + TCP/UDP + 来源 + 备注，dry_run 预览命令；无多端口/端口范围、无方向字段、无导入导出、无行尾连通性检测。 |
| F3 IP 规则 | 有 | [internal/fwop/call.go:287-338](../../../kore-plugin-firewall/internal/fwop/call.go#L287-L338)、[web/firewall.js:445-725](../../web/firewall.js#L445-L725) | IPv4/IPv6、CIDR、白/黑/临时封禁、过期、备注、预设与预览齐全。 |
| F4 端口转发 | 无 | `grep -rni "forward\|portforward" kore-plugin-firewall/internal` 无业务方法命中 | 无转发方法、无前端面板。 |
| F5 地区规则 | 无 | `grep -rni "region\|地区" kore-plugin-firewall/internal web/firewall.js` 零命中 | 无国家/地区维度。 |
| F6 导入导出 / 同步 / 防扫描联动 | 无 | [internal/fwop/call.go:49-58](../../../kore-plugin-firewall/internal/fwop/call.go#L49-L58) | 方法面未列；dry_run 是命令预览，不等于竞品「检测连通 / 同步底层规则 / Fail2ban 联动」。 |
| F7 Docker 端口防护 | 无 | 仓库内无相关方法 | 1Panel v2.3.0 有；我方无。 |
| F8 服务模板 / 常用端口预设 | 无 | [web/firewall.js:693-706](../../web/firewall.js#L693-L706) 只有 IP 预设，端口无预设 | 官方未共同核心，但用户侧高频。 |

**结论**：风险假设「firewall 缺区域 / 服务模板 / 规则测试 / 入侵防御事件联动」**属实**：区域无、服务模板无、规则测试只有 dry_run 预览而非连通性检测、事件联动明确划给 ssh-guard 且无事件源接线。

---

## 4. 差距分级（用户高频 × 竞品都有 × 我方缺/弱）

排序原则：日常运维高频先补（看攻击/看历史/开通端口），再补进阶策略，最后补差异化与合规。每项给「新插件方法 + 前端面板 + 复杂度」。

### 4.1 WAF

| 级别 | 缺口 | 为什么补 | 补齐形态 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 站点维度防护与规则组 | W2 两家都有；我方只有全站 nft/CC/P1，多站点场景用户无法按站开关。 | 新方法 `waf.sites`、`waf.site.get/set`、`waf.site.rules.apply`、`waf.site.test`；前端「网站防护」列表（每站开关 + 常用设置/高级规则 tabs），复用 site 插件 vhost 列表；后端按站点渲染受控片段 + `nginx -t/-T` 回读。 | 大 |
| **P0-2** | 防护大屏 + 攻击报表 | W1/W9 竞品核心；我方只有 Top8 聚合，没有态势与 URI/IP 报表。 | 新方法 `waf.overview(range)`、`waf.report(kind,range,limit)`、`waf.attackMap(range)`；前端概览页（QPS/拦截趋势/地图/Top10）与独立报表页（IP/URI 时间范围 + CSV 导出）；后端结构化日志索引（沿用 logs 读取，新增按时间/维度聚合）。 | 大 |
| **P0-3** | 黑白名单与误报处置工作流 | W3/W8 竞品都有；我方只有 IP ban/unban，回调/后台误拦无法自助放行。 | 新方法 `waf.allowlist.add/remove/list`（IP/URL/UA）、`waf.falsePositive.report`（关联事件 id → 加白）、`waf.bans.listTemporary/unbanAll`；前端名单管理页 + 事件行「加白 URL / 解除误封」按钮；后端受控 nft 集合 + nginx 片段，复用现有二次确认。 | 中–大 |
| P1-1 | 16 维度自定义规则与 CMS 虚拟补丁 | W6/W7 BT 明确有，1Panel 有默认/自定义规则分类；我方 6 个 nft matcher。 | 新方法 `waf.rule.http.add/remove/list`（HTTP 维度白名单）、`waf.cmsRules.list/toggle`；前端规则编排器（条件 And/Or + 动作）；后端受控表达式编译，不接自由文本。 | 大 |
| P1-2 | 全局设置：模拟攻击 / 配置导入导出 | W10 BT 有；我方无自测链路。 | 新方法 `waf.simulate(target,payload)`、`waf.config.export/import`；前端「一键模拟攻击」按钮 + 结果校验（拦截日志新增计数）；后端只发本地无害载荷、不对外网。 | 中 |
| P2-1 | AI 总结 / 威胁情报 | BT 有 AI 总结与情报库，1Panel 有恶意 IP 组；非两家共同必选。 | 新方法 `waf.threatIntel.status`、`waf.ai.summary(range)`；前端报表侧摘要卡；后端本地规则化摘要，不引外部遥测（G-10）。 | 中 |

### 4.2 Monitor

| 级别 | 缺口 | 为什么补 | 补齐形态 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 持续采集与历史留存管理 | M1/M2 两家都有「开启监控 + 保存时长 + 清空 + 多日曲线」；我方只在访问时追加点、默认 60 点。 | 新方法 `monitor.history.query(range)`、`monitor.history.clear`、`monitor.retention.set(days)`；前端保留天数/采集间隔/清空按钮 + 「最近七天」真实数据；后端沿用 history.json 环形文件，由 scheduler 预设任务周期调 `monitor.sample`（G-19 唯一 ticker 白名单）。 | 中 |
| **P0-2** | 告警规则 + 通知通道闭环 | M5/M6 两家都有通道与规则；我方只有三阈值 + 站内桥接。 | 新方法 `monitor.alertRules.list/add/update/remove`、`monitor.alertChannels.test`（或复用内核通知 API）；前端告警规则表（指标/条件/级别/通道）+ 通道测试；后端把 alerts 与规则绑定，通道配置归内核，避免插件出网。 | 大 |
| **P0-3** | 日报 / 报表 | M4 BT 明确有日报；我方无。 | 新方法 `monitor.report.daily(date)`、`monitor.report.export(range,format)`；前端日报页（资源摘要 + 告警摘要 + 可回溯日期）；后端从 history.json 聚合，落 `.kore-local-state` .report。 | 中 |
| P1-1 | 磁盘 IO / 网络 IO 历史曲线 | M2 两家都有五曲线；我方历史只有四列且无 IO 速率。 | 扩展 `monitor.system.history` 字段：`disk_read_bps/disk_write_bps/net_rx_bps/net_tx_bps`；前端 SERIES 增四项 + 网卡选择；后端采集已有 disks/net 数据补入 history 采样点。 | 中 |
| P1-2 | 阈值粒度不足 | 竞品可按模块/严重级别配置；我方三个全局百分比。 | 扩展 `monitor.alertRules` 到进程/挂载点/网卡维度；前端规则表单；后端阈值与 alerts 生成解耦。 | 中 |
| P2-1 | 告警历史与导出 | 竞品告警列表可回溯；我方只在页面显示当前批次。 | 新方法 `monitor.alertHistory(range)`；前端告警历史表 + CSV 导出；后端从内核告警中心读取（需内核 API 支持）。 | 中 |

### 4.3 Firewall

| 级别 | 缺口 | 为什么补 | 补齐形态 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 端口转发 | F4 两家都有；我方完全没有。 | 新方法 `firewall.forward.add/list/remove`；前端「端口转发」面板（协议/源端口/目标 IP/目标端口/备注 + 预览确认）；后端 ufw 走 `iptables/nft` NAT 受控规则，需评估零侵入与 root-action 白名单。 | 大 |
| **P0-2** | 规则测试 / 检测 / 导入导出 / 同步 | F2/F6 BT 明确有行尾检测、导入导出、同步底层规则；我方 dry_run 只预览命令。 | 新方法 `firewall.rule.test(port,proto,from)`、`firewall.rules.import/export`、`firewall.rules.sync`；前端规则行「检测」按钮 + 工具栏导入/导出/同步；后端本机拨测（不对外扫）+ 规则文件受控解析。 | 中–大 |
| **P0-3** | 地区规则（网络层） | F5 BT 明确有全端口地区屏蔽；1Panel 在 WAF 层也有，安全场景高频。 | 新方法 `firewall.region.add/list/remove`；前端地区规则面板（策略/端口/地区/IP 池更新时间）；后端依赖 IP 归属地库，先评估零侵入与包体积，必要时只做受控 nft set 导入。 | 大 |
| P1-1 | 禁 Ping + 端口服务模板 | F1 两家都有禁 Ping；F8 高频体验项。 | 新方法 `firewall.ping.set(block)`、`firewall.portPresets.list`；前端总控区禁 Ping 开关 + 添加规则页服务预设（Web/SSH/数据库）；后端受控 sysctl/nft/ufw 动作。 | 小–中 |
| P1-2 | 入侵防御事件联动 | F6 BT 端口防扫描联动 Fail2ban；我方 ssh-guard 独立且无事件接线。 | 新方法 `firewall.events.list`、`firewall.events.link(source)`；前端事件流 + 一键封禁；后端定义事件 schema，接 ssh-guard/waf 的封禁事件，不重复实现 fail2ban。 | 中–大 |
| P2-1 | Docker 端口防护 | F7 1Panel v2.3.0 有；非两家共同核心。 | 新方法 `firewall.dockerPorts.list/protect`；前端 Docker 端口页；后端读容器发布端口并与主机规则对账。 | 大 |

### 4.4 P0 缺口 Top 3（三域各三条）

| 域 | P0-1 | P0-2 | P0-3 |
| --- | --- | --- | --- |
| waf | 站点维度防护与规则组 | 防护大屏 + 攻击报表 | 黑白名单与误报处置工作流 |
| monitor | 持续采集与历史留存管理 | 告警规则 + 通知通道闭环 | 日报 / 报表 |
| firewall | 端口转发 | 规则测试 / 检测 / 导入导出 / 同步 | 地区规则（网络层） |

---

## 5. 风险假设判定

| # | 原假设 | 判定 | 证据 |
| --- | --- | --- | --- |
| W-RISK | waf 是否只是规则开关（缺防护大屏/规则组/报表/误报处置/白名单工作流） | **部分属实**：「只是规则开关」被证伪（有 nft 数据面 + CC + P1 + 命中分析）；「缺防护大屏/站点规则组/报表/白名单/误报处置工作流」全部属实。 | [web/waf.js:1487-1624](../../web/waf.js#L1487-L1624)、[internal/wafop/l7.go:15-56](../../../kore-plugin-waf/internal/wafop/l7.go#L15-L56)、[internal/wafop/p1.go:20-27](../../../kore-plugin-waf/internal/wafop/p1.go#L20-L27)、[web/waf.js:1630-1644](../../web/waf.js#L1630-L1644) |
| M-RISK | monitor 是否只有即时采样（缺阈值告警/历史留存/告警通道/报表） | **部分属实**：「只有即时采样 / 缺阈值告警 / 缺历史留存」被源码证伪（三指标阈值 + history.json 环形落盘 + 历史曲线）；「缺完整告警通道配置 / 报表 / 长期留存管理」属实。 | [internal/monitor/alerts.go:5-70](../../../kore-plugin-monitor/internal/monitor/alerts.go#L5-L70)、[internal/monitor/history.go:12-25](../../../kore-plugin-monitor/internal/monitor/history.go#L12-L25)、[web/monitor.js:194-223](../../web/monitor.js#L194-L223) |
| F-RISK | firewall 是否缺区域/服务模板/规则测试/入侵防御事件联动 | **属实**：区域无、服务模板无；dry_run 只是命令预览不是连通性测试；入侵防御明确归 ssh-guard 且未接线。 | [internal/fwop/call.go:49-58](../../../kore-plugin-firewall/internal/fwop/call.go#L49-L58)、[internal/fwop/switch.go:6](../../../kore-plugin-firewall/internal/fwop/switch.go#L6)、[web/firewall.js:280-329](../../web/firewall.js#L280-L329)、[web/firewall.js:693-706](../../web/firewall.js#L693-L706) |

---

## 6. 结论

1. 三域都不是「方法数不够」，而是「方法覆盖了底层动作，没覆盖用户任务」：WAF 有 nft/CC/P1 却无站点运营与态势；Monitor 有阈值与历史环形缓冲却无长期留存/通道/日报；Firewall 有端口/IP 写操作却无转发/地区/检测/联动。
2. 风险假设中，firewall 全属实；waf 与 monitor 都是「部分属实」——用户的方向对了，但「只有 X」的绝对表述被源码证伪；补齐重点应从「加几个 method」改为「补完整用户工作流与前端面板」。
3. 下一批功能轨应按 §4.4 的 9 个 P0 备料；每个 P0 的验收单位是「用户三步内完成一个竞品有的真实任务」，不是方法数量或门禁绿灯。

> 边界：本报告是静态源码审计 + 官方声明级调研；不声称运行过 kore / 宝塔 / 1Panel，也不声称任何竞品能力经过实测。
