# 产品形态缺口审计 · site / backup / container / ssl

- 调研时间：2026-12-01（Asia/Shanghai）。
- 角色：`shape-audit-2`，只读调研；本报告不改任何产品代码，只写本文件。
- 方法：竞品能力只取宝塔 / 1Panel 官方文档（**声明级**，未运行实测）；我方能力只取源码事实（`kore-plugin-<id>/info.json`、`kore-plugin-<id>/internal/**/*.go`、`kore-plugin-<id>/*.go`、`kore/web/<id>.js`），不采信 README / CHANGELOG / ADR 的宣称。
- 判定口径：
  - `有` = 前端可见 + 后端真实现 + 用户能端到端完成；
  - `部分` = 有底层方法但产品流程缺环、只覆盖单一维度、或必须靠另一个插件/手工步骤才能闭环；
  - `无` = 源码未发现。
- 前置基线：用户 2026-12-01 纠偏「大量插件形态不对」；[db-parity-gap.md](./db-parity-gap.md) 已证实 db 是连接器而非管理产品；[shape-audit-1.md](./shape-audit-1.md) 覆盖 waf/monitor/firewall。本报告用同一方法覆盖 site/backup/container/ssl，为下一批功能轨备料。

---

## 1. 证据分级与来源

| 类别 | 含义 |
| --- | --- |
| 声明级（竞品） | 官方页面文档描述；**不是**我对宝塔、1Panel 的实机操作结果。 |
| 源码级（我方） | 逐行读 `info.json` / Go 后端 / JS 前端得到的事实；**不是**运行态实测。 |
| 实测 | 本报告未对任何竞品做实机操作；因此竞品条目全部为声明级，无竞品实测。 |

### 1.1 取数限制（必须写明，避免误读为“已验证竞品行为”）

- `docs.bt.cn` 与 `1panel.cn` / `1panel.pro` 在本机网络下被 SSRF 策略拦截（解析到私有地址），`web_fetch` / `research` 直连正文全部失败。
- 因此竞品证据来自**官方站点的搜索引擎摘要与页面元信息**（含页面自带的「更新于 YYYY年M月D日」标注）。这不是正文全文核对，属于**声明级次级证据**，条目标注了来源与页面标注日期，未标注日期者明写「未给精确日期」。
- 我方证据全部为一手源码，可逐行复核（给出文件:行号）。

### 1.2 竞品官方来源

| 域 | 来源 | 日期 / 版本 | 级别 |
| --- | --- | --- | --- |
| site | [宝塔·添加网站（创建 PHP 站点）](http://docs.bt.cn/user-guide/site/php/create-web) | 页面标注「更新于 2026年7月7日」 | 声明级 |
| site | [宝塔·PHP 项目（含 21 项单站点配置）](http://docs.bt.cn/user-guide/site/php) | 「更新于 2026年11月24日」 | 声明级 |
| site | [宝塔·站点配置索引](http://docs.bt.cn/user-guide/site/php/site-config) | 「更新于 2026年9月28日」 | 声明级 |
| site | [宝塔·网站目录与运行目录](https://docs.bt.cn/user-guide/site/php/site-config/website-directory) | 「更新于 2026年7月7日」 | 声明级 |
| site | [宝塔·网站响应/错误日志与安全分析](http://docs.bt.cn/user-guide/site/php/site-config/log) | 「更新于 2026年7月7日」 | 声明级 |
| site | [宝塔·反向代理配置](https://docs.bt.cn/user-guide/site/php/site-config/reverse-proxy) | 页面未给精确日期 | 声明级 |
| site | [宝塔·网站 SSL 证书部署](https://docs.bt.cn/user-guide/site/php/site-config/ssl) | 「更新于 2026年9月30日」 | 声明级 |
| site | [1Panel·网站配置使用说明](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/) | 文档版权 2026，未给精确日期 | 声明级 |
| site | [1Panel·Website Management Overview](https://1panel.pro/docs/v2/user_manual/websites/websites/) | 版权 2026，未给精确日期 | 声明级 |
| site | [1Panel·网站分组](https://1panel.cn/docs/v2/user_manual/websites/website_group) | 版权 2026 | 声明级 |
| site | [1Panel·OpenResty 设置](https://1panel.cn/docs/v2/user_manual/websites/openresty) | 版权 2026 | 声明级 |
| backup | [宝塔·创建数据备份](https://docs.bt.cn/user-guide/config/backup/create-backup) | 「更新于 2026年9月30日」 | 声明级 |
| backup | [宝塔·备份管理与数据还原](https://docs.bt.cn/user-guide/config/backup/backup-management) | 「更新于 2026年11月24日」 | 声明级 |
| backup | [宝塔·备份还原模块导航](http://docs.bt.cn/user-guide/config/backup) | 「更新于 2026年11月24日」 | 声明级 |
| backup | [1Panel·Website Backup](https://1panel.pro/docs/v2/user_manual/websites/website_backup) | 版权 2026 | 声明级 |
| backup | [1Panel·面板设置（含备份账户/计划任务）](https://1panel.cn/docs/v2/user_manual/settings) | 版权 2026 | 声明级 |
| container | [宝塔·Docker 模块（11 项核心能力）](http://docs.bt.cn/user-guide/docker) | 「更新于 2026年11月24日」 | 声明级 |
| container | [宝塔·容器](http://docs.bt.cn/user-guide/docker/container) | 「更新于 2026年11月24日」 | 声明级 |
| container | [宝塔·容器编排](http://docs.bt.cn/user-guide/docker/compose) | 「更新于 2026年11月24日」 | 声明级 |
| container | [宝塔·容器编排备份与还原](http://docs.bt.cn/user-guide/docker/compose/backup-restore) | 「更新于 2026年4月28日」 | 声明级 |
| container | [1Panel·Overview](https://1panel.pro/docs/v2/user_manual/containers/overview/) | 版权 2026 | 声明级 |
| container | [1Panel·Containers](https://1panel.pro/docs/v2/user_manual/containers/container/) | 版权 2026 | 声明级 |
| container | [1Panel·Composes](https://1panel.pro/docs/v2/user_manual/containers/composes/) | 版权 2026 | 声明级 |
| container | [1Panel·镜像](https://1panel.cn/docs/v2/user_manual/containers/image) | 版权 2026 | 声明级 |
| container | [1Panel·网络](https://1panel.cn/docs/v2/user_manual/containers/network) | 版权 2026 | 声明级 |
| container | [1Panel·存储卷](https://1panel.cn/docs/v2/user_manual/containers/volume) | 版权 2026 | 声明级 |
| ssl | [宝塔·SSL 模块导航](https://docs.bt.cn/user-guide/ssl/) | 「更新于 2026年11月25日」 | 声明级 |
| ssl | [宝塔·SSL 证书申请与管理](http://docs.bt.cn/user-guide/ssl/certificate) | 「更新于 2026年11月25日」 | 声明级 |
| ssl | [宝塔·SSL 证书自动部署](https://docs.bt.cn/user-guide/ssl/auto-deploy) | 页面未给精确日期 | 声明级 |
| ssl | [宝塔·SSL 部署授权](http://docs.bt.cn/user-guide/ssl/deploy-auth) | 「更新于 2026年11月25日」 | 声明级 |
| ssl | [宝塔·SSL 域名与 DNS 接口管理](https://docs.bt.cn/user-guide/ssl/domain/) | 页面未给精确日期 | 声明级 |
| ssl | [1Panel·Renew Certificate](https://1panel.pro/docs/v2/user_manual/websites/certificate_renew/) | 版权 2026 | 声明级 |
| ssl | [1Panel·Upload Certificate](https://1panel.pro/docs/v2/user_manual/websites/certificate_upload) | 版权 2026 | 声明级 |
| ssl | [1Panel·SSL 证书（概览/申请/Acme 账户/DNS 账户）](https://1panel.pro/docs/v2/user_manual/websites/certificate/) | 版权 2026 | 声明级 |

---

## 2. 竞品能力面（逐项：官方链接 + 准确转述 + 日期）

### 2.1 site（网站管理）

| # | 能力 | 宝塔（链接 / 日期 / 转述） | 1Panel（链接 / 日期 / 转述） | 覆盖 |
| --- | --- | --- | --- | --- |
| S1 | 建站向导（域名/根目录/PHP/数据库/FTP） | [create-web](http://docs.bt.cn/user-guide/site/php/create-web) · 2026-07-07 · 添加站点时绑定域名、设根目录、选 PHP 版本、建数据库与 FTP 账号 | [websites](https://1panel.pro/docs/v2/user_manual/websites/websites/) · 2026 · 创建网站填主域名与站点目录，面板建议默认路径（如 `/opt/1panel/apps/openresty/...`） | 两家都有 |
| S2 | 站点目录与运行目录 | [website-directory](https://docs.bt.cn/user-guide/site/php/site-config/website-directory) · 2026-07-07 · 可设站点目录、**运行目录**（ThinkPHP/Laravel）、防跨站、网站配额、Nginx WebDAV | [website_config_basic](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/) · 2026 · 网站配置页含基本设置 | 两家都有；BT 更细 |
| S3 | 站点内文件管理入口 | 站点配置页提供目录操作入口（[site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 列站点访问限制/防盗链/配置文件/默认文档/域名绑定/日志/其他设置/PHP 环境/伪静态/重定向/反向代理） | 1Panel 站点页与文件管理联动（[website_config_basic](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/)） | 两家都有 |
| S4 | 站点日志（响应/错误日志 + 安全分析） | [log](http://docs.bt.cn/user-guide/site/php/site-config/log) · 2026-07-07 · 查看响应日志、错误日志与日志安全分析，含 **IP 归属地、UA、状态码、Referer、响应字节数**与**关键字告警配置** | [website_config_basic](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/) · 2026 · 网站配置含日志相关入口（文档未逐项列举字段） | BT 明确且更深；1Panel 有入口 |
| S5 | 伪静态 | [site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 含「站点伪静态规则配置」 | [website_config_basic](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/) 2026 | 两家都有 |
| S6 | 反向代理 | [reverse-proxy](https://docs.bt.cn/user-guide/site/php/site-config/reverse-proxy) · 无精确日期 · 面板配置反向代理 | [OpenResty 设置](https://1panel.cn/docs/v2/user_manual/websites/openresty) · 2026 | 两家都有 |
| S7 | 重定向（301/302） | [site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 含「网站 301/302 重定向配置」 | 同 1Panel 站点配置 | 两家都有 |
| S8 | 默认文档 | [site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 含「站点默认文档设置」 | 同 1Panel 站点配置 | 两家都有 |
| S9 | 域名绑定管理 | [site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 含「站点域名绑定管理」 | 同 1Panel 站点配置 | 两家都有 |
| S10 | 多 PHP 版本切换 | [PHP 项目](http://docs.bt.cn/user-guide/site/php) · 2026-11-24 · 「支持**多 PHP 版本切换**、SSL 部署、伪静态、防篡改与全局安全策略」，并称 21 项单站点配置 | [website_config_basic](https://1panel.cn/docs/v2/user_manual/websites/website_config_basic/) · 2026（PHP 运行环境随应用商店安装） | 两家都有 |
| S11 | 访问限制 / 防盗链 / 安全请求头 | [site-config](http://docs.bt.cn/user-guide/site/php/site-config) 2026-09-28 列「站点访问限制配置」「网站防盗链配置」「站点其他设置·Composer/Tomcat/安全请求头」 | 1Panel 站点配置（文档未逐项列名） | BT 明确 |
| S12 | 站点级备份 | [create-backup](https://docs.bt.cn/user-guide/config/backup/create-backup) · 2026-09-30 · 备份向导可选「网站文件」数据类型 | [website_backup](https://1panel.pro/docs/v2/user_manual/websites/website_backup) · 2026 · 独立的网站备份页 | 两家都有 |
| S13 | 网站分组 | 未见官方页 | [website_group](https://1panel.cn/docs/v2/user_manual/websites/website_group) · 2026 | 1Panel 有 |
| S14 | 站点部署（拉代码/发布） | BT 文档站内站点配置未列 Git 部署页（站点目录页提到 **Git 同步**：[website-directory](https://docs.bt.cn/user-guide/site/php/site-config/website-directory) 2026-07-07） | 1Panel 站点配置未列 Git 部署 | BT 有 Git 同步声明；1Panel 无明确声明 |

> site 竞品核心能力：S1–S12 共 12 项两家都覆盖或 BT 明确覆盖；S13/S14 为单边能力。

### 2.2 backup（备份还原）

| # | 能力 | 宝塔（链接 / 日期 / 转述） | 1Panel（链接 / 日期 / 转述） | 覆盖 |
| --- | --- | --- | --- | --- |
| B1 | 一键创建备份（网站/数据库/配置） | [create-backup](https://docs.bt.cn/user-guide/config/backup/create-backup) · 2026-09-30 · 「一键备份**网站文件、数据库与配置文件**，支持自定义备份名称、本地或云存储、即时执行或按计划定时备份」 | [website_backup](https://1panel.pro/docs/v2/user_manual/websites/website_backup) · 2026；[settings](https://1panel.cn/docs/v2/user_manual/settings) 2026 计计划任务可备应用/网站/数据库/目录/日志（第三方综述亦如此描述，仅作旁证） | 两家都有 |
| B2 | 备份类型分维度 | 同上：网站文件 / 数据库 / 配置文件 | 1Panel 计划任务覆盖应用/网站/数据库/目录/日志（[settings](https://1panel.cn/docs/v2/user_manual/settings)） | 两家都有 |
| B3 | 本地 / 云存储目标 | [create-backup](https://docs.bt.cn/user-guide/config/backup/create-backup) · 「本地或**云存储**」 | [settings](https://1panel.cn/docs/v2/user_manual/settings) · 备份账户连接 S3 兼容/OneDrive/Google Drive/WebDAV/SFTP/MinIO 及多家国内云（第三方综述，官方 settings 页为入口） | 两家都有 |
| B4 | 定时 / 计划备份 | 同上「按计划定时备份」 | [settings](https://1panel.cn/docs/v2/user_manual/settings) · 计划任务 | 两家都有 |
| B5 | 备份列表与状态 | [backup-management](https://docs.bt.cn/user-guide/config/backup/backup-management) · 2026-11-24 · 列表展示 `备份名称/状态（成功/进行中/失败）/备份文件/备份大小/备份时间/创建时间` | [website_backup](https://1panel.pro/docs/v2/user_manual/websites/website_backup) · 2026 | 两家都有 |
| B6 | 下载备份 | [backup-management](https://docs.bt.cn/user-guide/config/backup/backup-management) · 「查看、下载与还原面板备份」 | 1Panel 备份页（文档未逐项列，页面存在下载入口） | 两家都有 |
| B7 | 上传本地备份还原 | 同上 · 「上传本地 `.tar`/`.gz` 备份文件还原」 | 1Panel 备份/恢复（[website_backup](https://1panel.pro/docs/v2/user_manual/websites/website_backup)） | 两家都有 |
| B8 | 全量数据恢复 | 同上 · 「执行全量数据恢复」 | 1Panel 备份恢复 | 两家都有 |
| B9 | 其他面板迁移导入 | 同上 · 「导入 **1Panel / AMH** 备份完成其他面板迁移」 | — | BT 独有 |
| B10 | 完整性校验 | BT 备份页文档未明确列校验/哈希（声明级未见） | 1Panel 文档未列 | 两家官方页均未明确声明（**不作为竞品核心**） |

> backup 竞品核心能力：B1–B8 共 8 项两家都覆盖；B9 为 BT 独有；B10 两家官方页都未明确声明。

### 2.3 container（容器管理）

| # | 能力 | 宝塔（链接 / 日期 / 转述） | 1Panel（链接 / 日期 / 转述） | 覆盖 |
| --- | --- | --- | --- | --- |
| C1 | 模块总览/容器总览 | [docker](http://docs.bt.cn/user-guide/docker) · 2026-11-24 · 「Docker 模块的 **11 项核心管理功能**，覆盖应用商店、总览、网站、容器、线上与本地镜像、容器编排、网络、存储卷、镜像仓库与 Docker 全局设置」 | [Overview](https://1panel.pro/docs/v2/user_manual/containers/overview/) · 2026 · 总览页显示容器/编排/镜像/网络/存储卷数量与服务基本信息 | 两家都有 |
| C2 | 容器创建（含端口/卷/重启策略） | [container](http://docs.bt.cn/user-guide/docker/container) · 2026-11-24 · 「**创建**、管理与排查容器，涵盖手动/命令/编排创建、**端口映射、挂载卷、重启规则**、容器详情 13 项管理面板、实时容器日志与安全检测」 | [Containers](https://1panel.pro/docs/v2/user_manual/containers/container/) · 2026 · 「1 Add Container」 | 两家都有 |
| C3 | 容器详情/终端/日志 | [container](http://docs.bt.cn/user-guide/docker/container) · 容器详情 13 项面板 + 实时日志 + 进入终端 | [Containers](https://1panel.pro/docs/v2/user_manual/containers/container/) · 2026 | 两家都有 |
| C4 | 容器编排（Compose） | [compose](http://docs.bt.cn/user-guide/docker/compose) · 2026-11-24 · 「基于 Docker Compose 创建**多容器项目**、管理**编排模板**、**在线编辑 YAML 与 .env**、查看编排日志及执行**备份还原**」 | [Composes](https://1panel.pro/docs/v2/user_manual/containers/composes/) · 2026 · 「1 Create Orchestration」 | 两家都有 |
| C5 | 编排备份/跨机迁移 | [compose/backup-restore](http://docs.bt.cn/user-guide/docker/compose/backup-restore) · 2026-04-28 · 「Docker Compose 容器编排**备份与跨服务器迁移**」 | 1Panel 编排页（文档未列独立迁移页） | BT 明确 |
| C6 | 镜像管理（线上/本地/拉取/删除） | [docker](http://docs.bt.cn/user-guide/docker) 2026-11-24 · 「线上与本地镜像」 | [image](https://1panel.cn/docs/v2/user_manual/containers/image) · 2026 | 两家都有 |
| C7 | 镜像构建 | BT docker 模块 11 项清单未列「构建」，列的是「线上与本地镜像」「镜像仓库」（[docker](http://docs.bt.cn/user-guide/docker) 2026-11-24） | 1Panel image 页文档摘要未出现构建（[image](https://1panel.cn/docs/v2/user_manual/containers/image) 2026） | **官方页均未明确声明**（不作为竞品核心；需实测才能定性） |
| C8 | 网络管理 | [docker](http://docs.bt.cn/user-guide/docker) 2026-11-24 · 「网络」 | [network](https://1panel.cn/docs/v2/user_manual/containers/network) · 2026 | 两家都有 |
| C9 | 存储卷管理 | [docker](http://docs.bt.cn/user-guide/docker) 2026-11-24 · 「存储卷」 | [volume](https://1panel.cn/docs/v2/user_manual/containers/volume) · 2026 | 两家都有 |
| C10 | 镜像仓库 / 私有仓库登录 | [docker](http://docs.bt.cn/user-guide/docker) 2026-11-24 · 「镜像仓库」 | 1Panel image 页（2026） | 两家都有（BT 明确列名） |
| C11 | Docker 全局设置（安装/加速器/daemon） | [docker](http://docs.bt.cn/user-guide/docker) 2026-11-24 · 「Docker 全局设置」+「一键安装 Docker 与 Docker Compose」 | [settings](https://1panel.cn/docs/v2/user_manual/settings) 2026（面板级设置） | BT 明确 |
| C12 | 资源限制/治理（CPU/内存） | BT 容器文档未单列「资源限额」页（[container](http://docs.bt.cn/user-guide/docker/container) 2026-11-24 提端口/卷/重启规则，未提 CPU/内存限额） | 1Panel 容器创建页含资源项（[Containers](https://1panel.pro/docs/v2/user_manual/containers/container/) 2026） | 1Panel 有；BT 文档未明确 |

> container 竞品核心能力：C1/C2/C3/C4/C6/C8/C9/C10 共 8 项两家都明确覆盖；C5/C11 为 BT 明确；C7/C12 官方页声明不足，**不下结论**。

### 2.4 ssl（TLS 证书）

| # | 能力 | 宝塔（链接 / 日期 / 转述） | 1Panel（链接 / 日期 / 转述） | 覆盖 |
| --- | --- | --- | --- | --- |
| L1 | 证书统一管理/到期提醒 | [certificate](http://docs.bt.cn/user-guide/ssl/certificate) · 2026-11-25 · 「统一管理服务器上的所有 HTTPS 证书，页面顶部实时汇总**即将到期证书与已过期证书数量提醒**」，分「商用 SSL / 免费证书 / 其他证书 / 活动证书」4 个子页签 | [certificate](https://1panel.pro/docs/v2/user_manual/websites/certificate/) · 2026 | 两家都有 |
| L2 | 免费证书 + 自动续签 | 同上 · 「免费证书（**支持自动续签**）」 | [certificate_renew](https://1panel.pro/docs/v2/user_manual/websites/certificate_renew/) · 2026 · 「Certificates issued via DNS account or HTTP mode support **automatic renewal**. 1Panel will automatically renew certificates before they expire.」 | 两家都有 |
| L3 | 申请 Let's Encrypt / HTTP-01 | [site-config/ssl](https://docs.bt.cn/user-guide/site/php/site-config/ssl) · 2026-09-30 · 「生成 Let's Encrypt 免费证书与导入 PEM/KEY，启用 HTTPS 加密与**强制跳转**」 | [certificate](https://1panel.pro/docs/v2/user_manual/websites/certificate/) · 2026 | 两家都有 |
| L4 | 泛域名 / DNS-01 验证 | [domain](https://docs.bt.cn/user-guide/ssl/domain/) · 无精确日期 · 「维护域名列表与 **DNS 服务商 API 接口**，为 Let's Encrypt、**泛域名证书**与 **DNS-01 验证**提供自动认证能力」 | [certificate](https://1panel.pro/docs/v2/user_manual/websites/certificate/) · 2026 含 DNS Account | 两家都有 |
| L5 | 上传第三方证书 | [site-config/ssl](https://docs.bt.cn/user-guide/site/php/site-config/ssl) 2026-09-30 · 「部署第三方 SSL 证书…导入 PEM/KEY」 | [certificate_upload](https://1panel.pro/docs/v2/user_manual/websites/certificate_upload) · 2026 · 「1 Upload Certificate」+ Self-signed Certificate | 两家都有 |
| L6 | 自签证书 | BT 文档未单列自签页（声明级未见） | [certificate_upload](https://1panel.pro/docs/v2/user_manual/websites/certificate_upload) 2026 · 「Self-signed Certificate」 | 1Panel 明确 |
| L7 | 强制 HTTPS 跳转 | [site-config/ssl](https://docs.bt.cn/user-guide/site/php/site-config/ssl) 2026-09-30 · 「启用 HTTPS 加密与**强制跳转**」 | 1Panel 站点 HTTPS 设置 | 两家都有 |
| L8 | 部署到站点（自动下发） | [ssl/auto-deploy](https://docs.bt.cn/user-guide/ssl/auto-deploy) · 无精确日期 · 「SSL 证书**自动部署**」 | [certificate_renew](https://1panel.pro/docs/v2/user_manual/websites/certificate_renew/) 2026 · 续期后证书由 1Panel 自动用于站点 | 两家都有 |
| L9 | 多云/CDN 证书推送 | [deploy-auth](http://docs.bt.cn/user-guide/ssl/deploy-auth) · 2026-11-25 · 「添加云平台 API 授权接口并绑定部署目标，将面板签发或续签的 SSL 证书**一键自动推送至 CDN、对象存储、负载均衡或云防火墙**」 | 1Panel 证书页（文档未列多云推送） | BT 独有 |
| L10 | 续期失败重试/告警 | 官方页声明「自动续签」与到期汇总提醒；**未声明失败重试策略**（声明级未见） | [certificate_renew](https://1panel.pro/docs/v2/user_manual/websites/certificate_renew/) 2026 · 声明自动续期，未声明重试策略 | 两家官方页均未明确声明重试（**不下结论**） |

> ssl 竞品核心能力：L1–L5、L7、L8 共 7 项两家都覆盖；L6 为 1Panel 明确；L9 为 BT 独有；L10 官方页未明确。

---

## 3. 我方能力面（源码事实，不采信文档宣称）

### 3.1 site（`kore-plugin-site` 0.11.1 + `kore/web/sites.js` / `site-edit.js` / `site-migrate.js`）

`info.json:76-105` 声明 28 个方法；`siteverbs.go:14-43` 的 `verbRegistry` 逐条落地，无“声明了但没实现”。

| 能力 | 源码位置 | 判定 | 说明 |
| --- | --- | --- | --- |
| 站点列表 / 详情 | `web/sites.js:1181`、`:245-254`、`kore-plugin-site/get.go` | 有 | 列表 + `site.get` 完整摘要（启用状态/访问地址/根目录/端口/默认文档/SSL/伪静态/反代/重定向/vhost 路径/目录判定） |
| 一键建站向导 | `web/site-edit.js:73-160`、`:218-311` | 有 | 域名 → 目录自动推断 → 建目录 → `site.create` → 可选 `bindSSL` / `setRewrite` / `setPHP`，逐步回显成败 |
| 启停 / 删除 | `web/sites.js:216-244`、`toggle.go`、`vhost.go` | 有 | 停用保留配置；删除前插件先备份 vhost |
| 克隆站点 | `web/sites.js:769-861`、`clone.go` | 有 | 可只克隆配置或连文件一起复制（`copy_root`），回显 SSL/伪静态/反代/重定向复制结果 |
| 伪静态模板 | `web/site-edit.js:479-498`、`rewrite.go` | 有 | 固定枚举 `none/wordpress/laravel/thinkphp/discuz/nextjs`，不接受自定义片段 |
| 自定义伪静态规则 | `web/site-edit.js:503-571`、`rewrite_custom.go` | 有 | 手写规则白名单（location/if/rewrite/return/try_files），保存失败回滚 vhost |
| 反向代理 | `web/site-edit.js:661-690`、`proxy.go` | 有 | 与伪静态互斥，自动清除；upstream 只接受 `http://host:port` |
| 重定向 | `web/site-edit.js:707-755`、`redirect.go` | 有 | 301/302 + 来源路径，可增删 |
| 默认文档 | `web/site-edit.js:693-704`、`index.go` | 有 | |
| PHP-FPM 绑定与多版本切换 | `web/site-edit.js:575-657`、`php.go:157-236` | 有 | 扫描 FPM socket 目录、解析 `X.Y` 版本、高版本优先、`auto` 自动选最高；`isUnixSocket` 拒绝占位文件 |
| SSL 绑定 / 解绑 | `web/site-edit.js:400-476`、`ssl.go:56-80` | 有 | 写 TLS 监听端口 + 证书路径 + 固定套件 + 默认 80→443 |
| 访问保护（Basic Auth） | `web/sites.js:948-1020`、`password` 相关 handler | 有 | 加盐哈希，密码不回传 |
| 流量统计 | `web/sites.js:866-931`、`traffic.go:335` | 部分 | 只读解析 nginx access_log（默认 500 行，上限 5000 行 / 4 MiB），给出 Top 路径 / Top IP / 状态码分布；**不是日志查看器**，无搜索、无时间段查询、无 follow |
| 站点内文件浏览/编辑 | — | 无 | site 插件无文件方法；前端只在空态给「去文件管理建目录」跳转（`web/sites.js:597-600`） |
| 站点日志查看（响应/错误日志分析） | — | 无 | 只有 `traffic` 的访问日志聚合；无错误日志、无按 IP 归属地/UA/关键字告警（对比 BT S4） |
| 运行目录（ThinkPHP/Laravel 二级目录） | — | 无 | 只有 `root`（站点根）；BT 有独立「运行目录」概念（S2） |
| 防盗链 / 访问限制 / 安全请求头 | — | 无 | `verbRegistry` 无对应动词 |
| 网站分组 | — | 无 | 无 group 概念 |
| Git 同步 / 部署 | — | 无 | `kore-plugin-site` 全仓 grep `git` 只命中注释与 import 路径，无部署动词 |
| 站点级备份入口 | — | 无 | 备份在 backup 插件，站点页无「备份此站点」按钮（对比 BT S12 / 1Panel S12） |
| SSL 续期后自动 reload 站点 | — | 无 | `site.bindSSL` 只写路径（`ssl.go`）；证书文件被 ssl 插件覆盖后，**nginx 需人工 reload 才加载新证书**（详见 §4.4、§5.4） |

### 3.2 backup（`kore-plugin-backup` 0.6.0 + `kore/web/backups.js`）

`info.json:12-29` 声明 16 个方法；`internal/backupop/call.go:27-56` 逐条分发。

| 能力 | 源码位置 | 判定 | 说明 |
| --- | --- | --- | --- |
| 目录打包（多路径 + 排除 + 压缩） | `internal/backupop/create.go:80-120`、`archive.go` | 有 | 路径必须落在 `allow_roots` 白名单（`ResolveBackupPath`） |
| MySQL 单库导出 | `internal/backupop/dbdump.go:99-130`、`preset.go:73-79` | 有 | `mysqldump` 单库，密码只经 `MYSQL_PWD`，30 min 超时，库名白名单 |
| 备份预设（site-full/config/db/full） | `internal/backupop/preset.go:55-88`、`web/backups.js:355-500` | 有 | 零参数 `backup.create` 走默认预设；预设只补空字段，不静默改范围 |
| 备份源自动探测 | `internal/backupop/detect.go:35-114`、`web/backups.js:507-671` | 有 | 只读 Lstat/ReadDir，站点/应用/配置/数据四类，白名单内才预填 |
| 定时备份 | `internal/backupop/schedule.go`、`web/backups.js:145-330` | 有 | 插件不建 ticker（G-19），只产出 `recommended_task`，由前端 POST 内核 `/api/v1/scheduler/tasks` 建两条任务（打包 + 1 分钟后保留清理） |
| 保留策略（预览 + 执行） | `internal/backupop/retention.go`、`web/backups.js:815-876` | 有 | 先 dry-run 预览再执行；最新一份与无 sidecar 的外来包受保护 |
| 完整性校验 | `internal/backupop/verify.go`、`web/backups.js:1195-1240` | 有 | 校验 SHA256，旧包无哈希时降级为「仅检查可读性」并如实标注 |
| 下载 / 分块上传导入 | `internal/backupop/download.go`、`upload.go`、`web/backups.js:695-717,983-1145` | 有 | 下载分块；上传 ≤512 MiB，仅 `.tar`/`.tar.gz` |
| 恢复 | `internal/backupop/restore.go:29-64`、`web/backups.js:1015-1055` | 部分 | **只还原文件条目**：`restoreParams` 只有 `id/target_dir/paths`，实现是「解包 → rename」；`grep -n "db\|sql\|mysql" restore.go` 零命中 → **备份里的 `db/<name>.sql` 不会被导入数据库** |
| 备份作业进度 | `internal/backupop/jobs.go`、`web/backups.js:719-760` | 有 | pending → running → succeeded/failed，进度按真实条目/字节 |
| 面向「某个站点/某个数据库实例」的语义备份 | — | 无 | 只有「路径集合」与「库名」；不读 site 插件清单，也不读 db-mysql 实例（`grep -rn "site\." kore-plugin-backup` 零命中） |
| PostgreSQL / Redis 备份 | — | 无 | 仅 `mysqldump`；`/var/lib/postgresql` 与 `/var/lib/redis` 只作为「数据目录」被探测并**明确不预填**（`detect.go:44-46, 23-24` 注释） |
| 云存储 / 远程目标 | `config.go:38-44` | 无 | 配置只有 `dir` / `allow_roots` / `db_*`；无 endpoint/bucket/凭据字段，无上传到对象存储的方法 |
| 其他面板备份导入（BT/1Panel 迁移） | — | 无 | 只有自有 `.tar`/`.tar.gz` 格式 |
| 备份加密 / 异地副本 | — | 无 | 无加密参数、无远端同步 |

### 3.3 container（`kore-plugin-container` 0.6.3 + `kore/web/container.js`）

`info.json:26-42` 声明 15 个方法；`internal/containerop/methodset.go:12-26` 是方法面唯一事实源，`call.go:53-73` 逐条实现。

| 能力 | 源码位置 | 判定 | 说明 |
| --- | --- | --- | --- |
| 容器列表（含已停止） | `web/container.js:670`、`call.go:100` | 有 | 分页 20 行 + 加载更多 |
| 容器详情 | `web/container.js:446`、`call.go:121`、`parse.go` | 有 | 镜像/状态/健康/重启策略/重启次数/启动时间/网络 IP/资源限额 |
| 容器日志 | `web/container.js:461`、`call.go:140` | 有 | 支持 `since` 游标「重新拉取」 |
| 容器统计（CPU/内存） | `web/container.js:404-414`、`call.go:220` | 有 | `docker stats --no-stream` 串行采样，只为可见行补 |
| 健康检查 | `web/container.js:455`、`call.go:321` | 有 | 只投影 `inspect` 的 state/health，不额外起子进程 |
| 启停 / 重启 | `web/container.js:651`、`call.go:175-215` | 有 | 手输容器名解锁确认；保护名单（`KORE_PROTECTED_CONTAINERS`）行锁并禁用 |
| 一次性 exec（固定 argv） | `web/container.js:512-575`、`exec.go:58-84` | 有 | 不经 shell；`execDenylist` 拒绝 docker/podman/nsenter/mount/mkfs/shutdown 等；root 需确认 |
| 镜像列表 / 拉取 / 删除 | `web/container.js:285-351`、`call.go:236-286` | 有 | 悬空镜像按 ID 删除；`rmi` 可 force |
| 资源限额更新 | `web/container.js:355-400`、`call.go:286-320` | 有 | `memory_bytes`（6 MiB–1 TiB）或 `cpus`（0.01–1024） |
| **容器创建** | — | 无 | `methodset.go` 无 create/run；`execDenylist` 也拒绝 `docker`（防借 exec 绕过） |
| **容器编排（Compose）** | `methodset.go:28-32`、`exec.go:67` | 无 | 源码明写「容器编排属 G-11 不做项」；`docker-compose` 在 exec 拒绝清单里 |
| **网络管理（创建/删除/连接）** | — | 无 | 只在 `inspect` 里读网络 IP 与端口（`parse.go:238-290`），无增删改 |
| **存储卷管理** | — | 无 | 无 volume 方法；`--volume` 只出现在 exec 拒绝清单/参数校验（`exec.go:254`） |
| **镜像构建（build）** | — | 无 | 无 build 方法；`methodset.go` 只有 pull/rmi |
| **私有仓库登录（login）** | — | 无 | 无 login 方法；`pull` 只接受镜像引用 |
| **Docker 安装/daemon 全局设置** | `web/container.js:135-140` | 无 | 只在错误提示里给安装命令，不做安装/改 daemon.json |
| **容器内交互式终端（attach/shell）** | `methodset.go:32` | 无 | 明写 `deniedMethods = ["attach", "shell"]`，理由：无 PTY 转发，交互式归 terminal 插件 |

### 3.4 ssl（`kore-plugin-ssl` 0.8.1 + `kore/web/ssl.js` / `cert-lifecycle.js`）

`info.json:12-34` 声明 22 个方法 + `event:cert.renew_due` 触发器；`internal/certs/**` 逐条实现。

| 能力 | 源码位置 | 判定 | 说明 |
| --- | --- | --- | --- |
| 证书列表 / 解析 / 到期天数 | `internal/certs/parse.go:81-175`、`web/ssl.js:136-185` | 有 | 域名/签发者/到期/剩余天/自签/链长/指纹 |
| 到期分级与临期提醒 | `internal/certs/expiring.go:54-115`、`web/ssl.js:330-380` | 有 | 7/30 天分级；「为临期证书设置自动续期」一键入口 |
| 验证（真实 TLS 握手） | `internal/certs/verify.go`、`web/ssl.js:745-756` | 有 | 真实握手 + 证书匹配判定，不改文件 |
| 自签证书 | `internal/certs/selfsign`（`web/ssl.js:962-972`） | 有 | 默认 365 天 |
| 导入证书（PEM + key + 链） | `internal/certs/import.go:21-104`、`web/ssl.js:974-991` | 有 | 拒绝加密 PEM；链解析 |
| 内置 ACME（RFC8555，零外部依赖） | `internal/acme/*`、`internal/certs/acme_issue.go:208-262`、`web/ssl.js:889-935` | 有 | 支持 staging/letsencrypt/litessl、EAB、HTTP-01、`confirm` 硬门 |
| 外部 ACME 客户端（certbot/acme.sh） | `internal/certs/acme.go:172-290`、`web/ssl.js:941-957` | 有 | 探测已装客户端并调用，需勾选确认 |
| 自动续期（scheduler 每日回调） | `internal/certs/acme_auto.go:149-282`、`acme_issue.go:346-467`、`renewal_task.go:66+` | 有 | `ssl.acme.auto` 写配置并返回 task；内核每日 03:00 调 `ssl.acme.builtin.renew`；到期前 `days_before` 天才重签 |
| 续期安全（备份旧证书 + 验证 + 审计） | `acme_issue.go:126-174, 422-467` | 有 | 覆盖前备份；`verifyACMEIssued` + `tlsSelfCheck`；失败**保留旧证书不覆盖**；`acme/audit.jsonl` 留痕 |
| 证书→站点归属登记 | `internal/certs/binding.go:193-447`、`web/ssl.js:186-307` | 部分 | 只在本插件记账并给出 `site.bindSSL` 载荷（`binding.go:134-135`）；**不写站点配置、不 reload** |
| 强制 HTTPS | `internal/certs/https_state.go:134-237`、`web/ssl.js:446-520` | 部分 | 只登记期望状态 + 返回 `apply_hint`；真正跳转要 `site.bindSSL` 的 `force_https`（源码注释 `https_state.go:15-21` 明确此取舍） |
| **续期后自动部署到站点（写入站点并 reload）** | — | 无 | ssl 全仓 grep `reload/nginx` 只命中「归 site 插件」的说明性注释（`https_state.go:21`、`binding.go:19-20`、`acme_issue.go:268`）；无任何调用 site 或 reload 的代码 |
| **续期失败自动重试/告警** | — | 无 | `ACMEBuiltinRenew` 失败只返回 `codeUpstream` + hint 与审计条目（`acme_issue.go:413-417`）；重试依赖下一次每日调度（24h 后），无退避、无告警推送 |
| 泛域名 / DNS-01 | `internal/acme`（`web/ssl.js` 未见 DNS 账户 UI） | 无 | 源码未见 DNS-01 challenge 与 DNS 服务商 API 管理；`certRenewDomains` 明确**拒通配符**（`acme_issue.go:470` `certRenewDomains`，说明 HTTP-01 不支持通配符） |
| 多云 / CDN 证书推送 | — | 无 | 无云平台授权与推送方法 |
| 证书吊销 / 一键替换 | — | 无 | 无 revoke 方法 |

---

## 4. 差距分级（用户日常高频 × 竞品都有 × 我方缺/弱）

排序原则：先补「用户建完站/存完数据后立刻要做、且竞品一点就有」的闭环断点；再补运维高频；最后补差异化。

### 4.1 site

| 级别 | 缺口 | 为什么是这级 | 补齐形态建议（新插件方法 + 前端面板） | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 站点内没有文件浏览/编辑入口（只有跳到独立 files 视图） | 建站后第一件事就是放代码/改配置；BT/1Panel 站点页内即可达（S3）。当前用户要自己切视图再自己找路径，形态断裂 | `site.files.list`（限定在 `site.root` 之下，复用 file 插件的只读列出语义）+ 前端在站点详情加「文件」页签，面包屑固定在站点根；写操作仍走 file 插件但由站点页携带 root 白名单 | 中 |
| **P0-2** | 站点日志只有访问日志聚合，没有错误日志/按站点看日志 | BT 有响应+错误日志与 IP 归属地/UA/状态码/关键字告警（S4）；我方 `traffic` 只解析 access_log 最近 500 行 | `site.logs.sources`（返回该站点 access/error 日志路径与可读性）+ 前端「日志」页签内嵌 logs 视图（按 source 过滤），并给「日志不可读」时的原因与下一步 | 中 |
| **P0-3** | SSL 续期后站点不生效（无自动 reload 的编排） | 竞品续期即自动部署到站点（L8）；我方 ssl 续期覆盖证书文件后 nginx 未 reload，用户以为续好了其实还在用旧证书 | 新增编排契约：`site.reload`（已有 root_action `nginx-reload` 可直接暴露）+ ssl 侧在 `ACMEBuiltinRenew` 成功项里产出 `follow_up: [{plugin:"site", method:"site.reload", reason}]`，前端「证书」页一键执行并回显 `reloaded` | 小 |
| P1-1 | 无运行目录（ThinkPHP/Laravel 二级目录） | BT 有独立运行目录（S2）；我方只有 root，Laravel 用户必须把 root 指到 `public` 并失去站点根语义 | `site.setRunDir` / `site.getRunDir`（在 vhost 写 `root <root>/<rundir>`）+ 站点详情展示 | 小 |
| P1-2 | 无防盗链/访问限制/安全请求头 | BT 站点配置明确有（S11）；高频安全诉求 | `site.setAccessRules`（referer 白名单 + IP 黑白名单 + 安全头开关），前端「访问控制」卡片 | 中 |
| P1-3 | 无网站分组 | 1Panel 有（S13）；站点多了以后列表不可管理 | `site.setGroup` + 列表按组折叠；分组存插件 state，不写 nginx | 小 |
| P1-4 | 站点页无「备份此站点」入口 | 两家都在站点语境提供备份（S12）；我方要用户自己去 backup 页手填路径 | 复用 `backup.create`（`presets: site-full` 带 `paths:[site.root]`），站点详情加一个按钮，回显备份 id | 小 |
| P2-1 | 无 Git 同步/部署 | BT 站点目录页提到 Git 同步（S14）；属于增强项 | `site.git.pull`（固定 remote/branch，白名单目录）或交给 app-deploy 轨道 | 大 |
| P2-2 | 站点日志无告警联动 | BT 有关键字告警（S4） | 复用内核 alert 规则，站点日志命中关键字触发 | 中 |

### 4.2 backup

| 级别 | 缺口 | 为什么是这级 | 补齐形态建议 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 恢复不还原数据库（备份含 `db/*.sql`，restore 只解文件） | 备份的产品承诺是「能恢复」；竞品恢复覆盖数据库（B8）。当前用户备份了库却恢复不回来，这是**假闭环** | `backup.restore` 增加 `db` 维度分支：解包后对 `db/<name>.sql` 走 `mysql` 导入（连接信息复用现有 `db_*` 配置），返回每库导入结果；前端恢复确认面板增加「同时还原数据库」勾选 + 目标库名确认 | 中 |
| **P0-2** | 备份对象是「路径 + 库名」，不是「站点/数据库实例」 | 用户心智是「备份我的站点 A / 数据库 B」；BT/1Panel 都按站点与数据库实体组织（B1/B2）。当前要用户自己知道 `/var/www/a` 与库名 | 新增 `backup.targets`（调用 site.list + db-mysql.databases 聚合出可选实体）+ `backup.create` 接受 `targets:[{kind:"site",id:"a.com"}]`；前端把「路径/库名」折叠进高级选项，默认展示实体多选 | 中 |
| **P0-3** | 无云端/远程存储目标 | 两家都以云存储为标配（B3）；本地盘备份在磁盘故障时等于没备份 | `backup.config.set` 增加 `remote:{kind:s3|webdav|sftp, endpoint, bucket, access_key, secret_key(加密存储)}` + `backup.upload.remote`/`backup.restore.fromRemote`；前端「存储目标」卡片 + 连通性测试按钮 | 大 |
| P1-1 | 只支持 MySQL，PG/Redis 无备份 | 我方有 db-postgres 插件，但 backup 不认；`detect.go` 只把 PG 数据目录标为「不要直接拷」 | 抽象 dump 策略表（mysql→mysqldump，pg→pg_dump，redis→RDB/BGSAVE），`dimensions` 扩展 `db-postgres`/`redis` | 中 |
| P1-2 | 无加密与异地副本 | 备份包含配置与业务数据，落盘明文 | 归档层加 age/gpg 或 AES-GCM（密钥来自插件配置，0600），元数据记录 `encrypted:true`；与 P0-3 合并做 | 中 |
| P1-3 | 无其他面板备份导入（迁移） | BT 明确支持导入 1Panel/AMH（B9）；我方只有自有格式 | 新方法 `backup.import.foreign`（识别 BT/1Panel 包结构，映射到路径与库），前端迁移向导 | 大 |
| P2-1 | 无备份校验的定期自动复核 | 竞品也未明确（B10）；但恢复演练价值高 | `backup.verify.all` 定时任务 + 报告 | 小 |

### 4.3 container

| 级别 | 缺口 | 为什么是这级 | 补齐形态建议 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 不能创建容器 | 竞品核心第一项就是创建（C2）；我方只能管已有容器，用户装完 Docker 无事可做 | `container.create`（镜像引用 + 端口映射 + 卷 + 环境变量 + 重启策略 + 资源限额，全部走 argv 白名单不经 shell）+ 前端「新建容器」向导（预设镜像优先） | 大 |
| **P0-2** | 无网络/存储卷管理 | 两家都有（C8/C9）；建容器必然要选网络与卷，缺了就只能命令行 | `container.networks`/`container.volumes`（list/create/remove）+ 前端两个页签；与 P0-1 的创建向导串联（可现场新建卷） | 中 |
| **P0-3** | 无私有仓库登录 | 拉私有镜像必失败（C10）；`pull` 无凭据通道 | `container.login`（registry/user/password，凭据只落 0600 配置且不回显）→ `pull` 复用；前端镜像页「仓库登录」 | 小 |
| P1-1 | 无镜像构建 | 官方页声明不足（C7），先不定 P0；但自建镜像是我方 app-deploy 轨道的刚需 | 若要做：`container.build`（Dockerfile 路径白名单 + 构建上下文限制 + 超时），否则交由 app-deploy | 大 |
| P1-2 | 无 Compose 编排 | **源码明确列为 G-11 不做项**（`methodset.go:28-32`、`exec.go:67`）。这是范围裁决不是遗漏，动它要先改 ADR/G-11 | 若要改判：`container.compose.list/up/down/logs`（YAML 存储受限、禁止 `privileged`/宿主网络）+ 编排页 | 大 |
| P1-3 | 无容器资源治理视图（超限/接近限额告警） | 我方有 `update` 改限额，但没有「谁在超用」的治理面 | 复用 `stats` 做聚合视图 + 与 monitor/alert 联动（超 80% 限额告警） | 中 |
| P1-4 | 无 Docker 安装/daemon 配置 | BT 有一键安装与全局设置（C11） | 交给 system/安装轨道，或 `container.daemon.get/set`（受限字段白名单） | 中 |
| P2-1 | 无 attach/shell 交互终端 | 源码明确不做（归 terminal 插件） | 保持不做，但在容器详情给「打开终端（跳 terminal 并预填 docker exec）」的跳转 | 小 |

### 4.4 ssl

| 级别 | 缺口 | 为什么是这级 | 补齐形态建议 | 复杂度 |
| --- | --- | --- | --- | --- |
| **P0-1** | 续期成功后不部署到站点、不 reload | 竞品续期即自动生效（L8）；我方续期只换文件，nginx 仍持旧证书 → 用户看到「续期成功」但浏览器仍报过期 | ssl 续期结果增加 `affected_bindings`（读 `binding.go` 账本），并产出 `follow_up: site.bindSSL(cert_path,key_path)` + `site.reload`；前端「证书」页显示「已续期 · 待部署到 N 个站点」一键执行 | 中 |
| **P0-2** | 无失败自动重试与告警 | 续期失败只在下一日 24h 后重试（`acme_issue.go:413-417`），无退避、无通知；临期证书可能静默过期 | `ssl.renew.retry` 策略（失败后 1h/6h/12h 三次退避）+ 失败写 `event:cert.renew_failed` 触发器，前端与 alert 通道联动；证书页展示「上次续期失败原因 + 下次重试时间」 | 中 |
| **P0-3** | 缺泛域名/DNS-01（含 DNS 服务商 API 管理） | 两家都有（L4）；当前 `certRenewDomains` 明确拒通配符，泛域名站点无法用 | 内置 ACME 加 `dns-01`：`ssl.dns.providers`（CRUD DNS API 凭据，密钥加密落盘）+ `acme.builtin.issue` 支持 `challenge:"dns-01"` 与 `*.domain`；前端「DNS 账户」卡片 | 大 |
| P1-1 | 证书→站点绑定是两处账本，易漂移 | `binding.go` 记一份、site vhost 记一份；一处改了另一处不知道（源码注释已承认此设计取舍） | 把 binding 升级为「读 site 实际 vhost 反查」的对账视图：`ssl.bind.list` 返回 `drift:true/false` + 前端「不一致」角标与一键修复 | 中 |
| P1-2 | 强制 HTTPS 只是登记，不是生效 | `https_state.go` 明确「只登记期望状态」；用户点了「开启」但浏览器不跳 | 前端在登记后直接给出 `site.bindSSL(force_https=true)` 一键执行（已有载荷），并把结果回写到状态 | 小 |
| P1-3 | 无证书吊销 | 私钥泄露时无法处置 | `ssl.revoke`（内置 ACME revoke + 本地标记） | 小 |
| P2-1 | 无多云/CDN 证书推送 | BT 独有（L9），差异化能力 | `ssl.deploy.targets`（云厂商 API 授权 + 推送），按需 | 大 |

---

## 5. 风险假设判定（逐条给源码证据）

### 5.1 「site 是否只是配置对象 CRUD？」

**判定：部分成立，但比“纯 CRUD”强，真正的缺口在“站点工作台”而非配置项。**

- 不成立的部分（源码证明不是纯 CRUD）：
  - 有真实的多步产品流程：一键建站向导串行 `create → bindSSL → setRewrite → setPHP` 并逐步回显（`web/site-edit.js:218-311`）；
  - 有文件系统副作用与幂等：建目录、克隆站点可复制文件（`clone.go`、`web/sites.js:769-861`）；
  - 有 PHP 环境真实探测（socket 扫描 + 版本解析 + `isUnixSocket` 拒绝占位文件，`php.go:147-236`）；
  - 有回滚语义：配置未过 `nginx -t` 会回滚，页面区分「已保存配置 / 未生效 / 已生效」（`web/sites.js:176-188`）。
- 成立的部分（用户纠偏的实质）：
  - **缺站点文件浏览/编辑**（无 site 侧文件方法，只跳 files 视图）；
  - **缺站点日志查看**（只有 access_log 500 行聚合，无 error.log、无搜索/follow）；
  - **缺部署流程**（无 git/上传发布动词）；
  - **缺 SSL 续期→站点生效的编排**（`site.bindSSL` 写路径，续期后无 reload）；
  - 多 PHP 版本切换**有**（`getPHP.available` 动态填版本，`site.setPHP`），但只是 socket 绑定切换，无「PHP 版本安装/扩展管理」——那属于 runtime-php 插件边界。
- 结论：把 site 定性为「配置对象 CRUD」不准确；准确表述是**「配置面齐全、工作台面缺失」**：配置项覆盖度高，但缺文件/日志/部署/续期编排这四类“日常要在站点语境里完成”的动作。

### 5.2 「backup 是否只是文件打包（未对接各插件的库/站点备份）？」

**判定：不成立（比假设强），但闭环断在“恢复”和“实体语义”两处。**

- “只是文件打包”不成立：
  - 有 MySQL 单库 `mysqldump` 维度（`dbdump.go`），密码只走 `MYSQL_PWD`，库名白名单，30 min 超时；
  - 有预设体系（site-full/config/db/full）与零参数默认预设（`preset.go:55-88`，`create.go:86-99`）；
  - 有只读自动探测（站点/应用/配置/数据四类，白名单内才预填，`detect.go`）；
  - 有定时（产 task 交内核 scheduler，不自起 ticker，`schedule.go`）、保留策略（dry-run 预览）、SHA256 校验、分块下载、分块上传导入、作业进度。
- 真正的断点（源码证据）：
  1. **恢复不还库**：`restore.go` 只有 `id/target_dir/paths`，「解包 → rename」，`grep db|sql|mysql` 零命中 → `db/<name>.sql` 不会被导入；
  2. **不是实体语义**：`grep -rn "site\." kore-plugin-backup` 零命中，不读 site 清单也不读 db-mysql 实例；用户必须自己知道路径与库名；
  3. **单引擎**：只有 MySQL，PG/Redis 无 dump 路径；
  4. **无云存储**：`config.go` 无 endpoint/bucket/凭据字段。
- 结论：backup 已经是「能打包能定时能校验」的备份工具，但**不是「能恢复业务」的备份产品**——恢复面与实体面是 P0。

### 5.3 「container 是否缺 compose 编排/镜像构建/资源治理？」

**判定：成立，但性质不同：compose 是“明确裁决不做”，构建是“未实现”，资源治理是“有单点无治理面”。**

- compose：**明确不做**。`methodset.go:28-32` 注释「容器编排属 G-11 不做项」；`exec.go:67` 把 `docker-compose` 放进拒绝清单，连借 exec 绕进来都堵死。这不是遗漏，是产品范围裁决——要动必须先改 G-11/ADR。
- 镜像构建：**确实没有**。`methodset.go` 只有 `pull`/`rmi`，无 `build`；`call.go` 分发无 build 分支。
- 资源治理：**有单容器改限额（`update`），无治理面**。缺「谁在超用」「接近限额告警」「按项目/组配额」，也没有 Docker daemon 级全局设置。
- 另外两个真实缺口（原假设未提但同级重要）：**不能创建容器**、**无网络/卷/仓库登录**——这三项直接决定“装完 Docker 之后能不能用面板干活”。
- 结论：原假设成立且需补一条——container 目前是**「存量容器的运维面板」**，不是「容器平台」；最小可用闭环还差 create + network/volume + login。

### 5.4 「ssl 证书生命周期是否闭环（自动续期回调/部署到站点/失败重试）？」

**判定：审计与续期闭环良好，部署与重试未闭环 → 整体“半闭环”。**

| 环节 | 是否闭环 | 源码证据 |
| --- | --- | --- |
| 申请（内置 ACME / 外部客户端） | 闭环 | `acme_issue.go:208-262`、`acme.go:172-290` |
| 存储与解析 | 闭环 | `storage.go`、`parse.go:81-175` |
| 到期监测 | 闭环 | `expiring.go:54-115`（7/30 天分级） |
| 自动续期回调 | 闭环 | `acme_auto.go:149-282` 产出 task；`acme_issue.go:346-419` 由 scheduler 每日调用 |
| 续期安全 | 闭环 | 覆盖前备份（`persistIssued`）、`verifyACMEIssued` + `tlsSelfCheck`、失败保留旧证书、`audit.jsonl` |
| **部署到站点** | **未闭环** | ssl 全仓无 reload/写站点配置；`https_state.go:15-21`、`binding.go:19-20`、`acme_issue.go:268` 均把「写配置 + reload」归给 site 插件；site 侧 `bindSSL` 只写路径，**续期换文件后不会自动 reload** |
| **失败重试** | **未闭环** | `acme_issue.go:413-417` 失败只返回 `codeUpstream` + hint + 审计；重试依赖下一次每日调度（约 24h），无退避、无告警推送 |
| 吊销 | 未闭环 | 无 revoke 方法 |
| 泛域名/DNS-01 | 未闭环 | 无 DNS-01 与 DNS 账户管理；`certRenewDomains` 拒通配符 |

- 结论：把 ssl 说成“证书生命周期已闭环”不成立；准确表述是**「签发-续期-审计闭环，部署-重试-吊销未闭环」**。用户最容易踩的是：续期显示成功但浏览器仍用旧证书（因为 nginx 没 reload）。

---

## 6. 四域 P0 缺口 Top 3 与一句话结论

| 域 | P0 Top 3 | 一句话结论 |
| --- | --- | --- |
| site | ① 站点内文件浏览/编辑 ② 站点日志（error/access + 搜索） ③ 续期后站点 reload 编排 | 配置面已接近竞品，缺的是「站点工作台」——文件、日志、部署、续期生效这四类动作目前都要用户跳出站点语境自己拼。 |
| backup | ① 恢复要还库 ② 按站点/数据库实体备份 ③ 云端存储目标 | 备份的“打包-定时-校验”已达标，但“恢复业务”和“按实体选对象”没闭环，属于会误导用户的半成品形态。 |
| container | ① 创建容器 ② 网络/存储卷管理 ③ 私有仓库登录 | 目前是存量容器的运维面板；compose 是 G-11 明确不做（要动先改裁决），但 create/network/volume/login 缺失让“装完 Docker 无事可做”。 |
| ssl | ① 续期后部署到站点并 reload ② 失败退避重试 + 告警 ③ 泛域名/DNS-01 | 签发与续期审计做得扎实，但“续期成功 ≠ 站点生效”这个断点会让用户误判，必须补部署编排。 |

---

## 7. 结论

1. 四域都不是「完全没做」，而是**能力点密度不低、产品闭环断在不同位置**：site 断在“站点语境”，backup 断在“恢复与实体”，container 断在“创建与基础设施对象”，ssl 断在“部署与重试”。
2. 用户 2026-12-01 的纠偏在四域上都成立，但**风险假设需要修正两条**：
   - site 不是“只是配置 CRUD”，而是“配置齐全、工作台缺失”；
   - backup 不是“只是文件打包”，而是“备份齐全、恢复与实体语义缺失”。
3. container 与 ssl 的原假设基本成立：compose 是**明确裁决不做**（改需走 ADR/G-11），ssl 是**半闭环**（部署与重试未闭环）。
4. 下一批功能轨建议优先级：`ssl 续期部署编排`（小，立刻消除“假成功”）→ `backup 恢复还库`（中，消除假闭环）→ `site 文件/日志页签`（中，补齐工作台）→ `container create + network/volume + login`（大，决定容器域是否可用）。
5. 本报告全部为**只读源码 + 官方文档声明级**证据；未启动任何实例、未对竞品做实测，凡“竞品行为”均为文档声明，不能当作运行验证结论。

---

## 8. 证据清单（可复核）

| 结论 | 证据位置 |
| --- | --- |
| site 28 方法落地 | `kore-plugin-site/info.json:76-105`；`kore-plugin-site/siteverbs.go:14-43` |
| site 建站串行流程 | `kore/web/site-edit.js:218-311` |
| site 无文件/日志/部署动词 | `kore-plugin-site/siteverbs.go` 全表；`kore/web/sites.js:866-931` 仅 traffic |
| site bindSSL 只写路径 | `kore-plugin-site/ssl.go:56-80` |
| PHP 版本自动探测 | `kore-plugin-site/php.go:147-236` |
| backup 16 方法 | `kore-plugin-backup/info.json:12-29`；`internal/backupop/call.go:27-56` |
| backup MySQL dump | `internal/backupop/dbdump.go:99-130` |
| backup 预设与默认预设 | `internal/backupop/preset.go:55-88`；`create.go:86-99` |
| backup 定时不自起 ticker | `internal/backupop/schedule.go:24-48` |
| **backup 恢复不还库** | `internal/backupop/restore.go:29-64`（无 db 分支） |
| **backup 不认 site/db 实例** | `grep -rn "site\." kore-plugin-backup` 零命中；`config.go:38-44` 仅本地 dir |
| container 15 方法 | `kore-plugin-container/info.json:26-42`；`internal/containerop/methodset.go:12-26` |
| **container 编排明确不做** | `internal/containerop/methodset.go:28-32`；`internal/containerop/exec.go:67` |
| container 无 build/network/volume/login | `internal/containerop/methodset.go:12-26`；`call.go:53-73` |
| container exec 拒绝清单 | `internal/containerop/exec.go:58-84` |
| ssl 22 方法 + 触发器 | `kore-plugin-ssl/info.json:12-38` |
| ssl 自动续期任务 | `internal/certs/acme_auto.go:149-282`；`renewal_task.go:14-24` |
| ssl 续期安全（备份/验证/审计/失败保留） | `internal/certs/acme_issue.go:126-174, 346-467` |
| **ssl 不写站点配置不 reload** | `internal/certs/https_state.go:15-21`；`binding.go:19-20, 134-135`；`acme_issue.go:268` |
| **ssl 无重试退避无告警** | `internal/certs/acme_issue.go:413-417` |
| ssl 拒通配符 | `internal/certs/acme_issue.go:470`（`certRenewDomains` 注释） |
