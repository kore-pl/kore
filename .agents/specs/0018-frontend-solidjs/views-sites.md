# 0018 主壳 SolidJS 重构 · 网站视图（sites）迁移报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准

> 状态：已实现，**构建与双端截图未验证**（统一由 verifier 在 VM 内验证）· 里程碑 M5 · 依据 [ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 任务：views-batch2（Timeline `tree-55511702ab6ffe3f` / `views-batch2`）· 实现者：view-sites2
> 写域：`web/src/views/sites/**`（本报告另计）。未改 registry.tsx / Shell.tsx / App.tsx / 其它 views / components / i18n / api/client.ts / store / styles / Makefile / 旧 `web/*.js`。

## 1. 结论

网站（含站点编辑）已按旧版 `web/sites.js`（1273 行）+ `web/site-edit.js`（765 行）忠实迁移为 SolidJS：

- 默认导出 `web/src/views/sites/index.tsx`（`SitesView`），子组件全部在 `views/sites/` 内。
- 契约逐项对照 `kore-plugin-site/info.json` 的 `method_capabilities` 与插件源码里的 `verbRegistry`（26 个业务动词 + `config.get/set`），不臆造方法。
- 插件未安装 / 未启用 / nginx 不可用三种情况都有可操作出口；空态、错误态、加载态齐全。
- 所有请求走共享 `api/client.ts`；未新增任何 npm 依赖；颜色只走 `--kore-*`。

## 2. 文件清单

全部位于 `web/src/views/sites/`（行数为本次交付时实测）：

| 文件 | 行数 | 职责 |
| --- | ---: | --- |
| `index.tsx` | 524 | `SitesView`：插件探测、`site.list`、搜索/筛选、概况带、状态栏、结果卡、安装卡 / 向导 / nginx 提示 / 连接配置的编排、详情宿主、深链 |
| `types.ts` | 515 | 接口契约类型（逐字段对照 Go json tag），含插件/商店/内核响应 |
| `api.ts` | 162 | 数据访问：`site()`、`sslList()`、`fileWrite()`、插件与商店 API、错误正文与「怎么办」映射 |
| `copy.ts` | 9 | i18n 取词 `tt()`：统一 `sites.` 前缀，缺 key 回退中文，绝不显示 key 名 |
| `format.ts` | 78 | 纯函数：模板枚举、PHP 模板判定、目录三态、字节格式化、域名正则、`applyInfo` 等 |
| `shared.tsx` | 344 | 面板壳、提示行、错误态、状态徽标、三态 Flag、键值表、结果卡、动作状态机、剪贴板 |
| `InstallCard.tsx` | 149 | 插件缺失的一键安装（索引 → 安装 → 启用）、未启用的跳转空态 |
| `Wizard.tsx` | 622 | 一键建站：域名/目录自动推断/建目录/SSL/伪静态/PHP/端口 + 分步回显 |
| `CreatedCard.tsx` | 172 | 建站结果卡：已生效给浏览器出口；`saved_not_applied` 不给 CTA 只给恢复动作 |
| `RecoveryActions.tsx` | 82 | nginx 不可用三选一：复制安装命令 / 连接已检测容器 / 仅保存配置 / 打开连接配置 |
| `NginxNotice.tsx` | 53 | `nginx_mode=off` 的提示条（配置能写但不生效） |
| `ConfigPanel.tsx` | 189 | `site.config.get/set` 动态表单（select/bool/int/string） |
| `Detail.tsx` | 370 | 站点详情：`site.get` 摘要、`site.status` 运行状态、子面板挂载 |
| `SiteRow.tsx` | 180 | 列表行：状态徽标、行内状态检查、启停、二次确认删除 |
| `ClonePanel.tsx` | 196 | `site.clone`（新域名预填、可选复制目录） |
| `TrafficPanel.tsx` | 192 | `site.traffic` 只读解析访问日志，不可用时如实说明原因 |
| `AccessPanel.tsx` | 177 | `site.setPassword` / `clearPassword` |
| `Editor.tsx` | 87 | 配置编辑器外壳：伪静态模板信号、PHP 面板可见性、启停 |
| `EditorSsl.tsx` | 263 | `bindSSL` / `unbindSSL`（证书列表、手动路径降级、强制 HTTPS、TLS 端口） |
| `EditorRewrite.tsx` | 248 | 固定模板 `setRewrite/getRewrite` + 手写规则 `rewrite.get/set/remove` |
| `EditorPhp.tsx` | 162 | `getPHP/setPHP/unsetPHP`（版本来自 `available`，不硬编码） |
| `EditorProxyIndex.tsx` | 179 | `setProxy/unsetProxy` 与 `setIndex` |
| `EditorRedirects.tsx` | 163 | `setRedirect/unsetRedirect` 列表与新增表单 |
| `sites.css` | 686 | 视图样式：`.sites-*` 前缀，令牌取色，640 / 1024 断点，移动端 44px |

> 旧 `site-edit.js` 不再懒加载：向导与编辑器是同 bundle 内的 Solid 组件。

## 3. 功能对照（旧版 → 新版）

| 能力 | 插件方法 | 旧位置 | 新位置 |
| --- | --- | --- | --- |
| 站点列表 / 搜索 / 状态筛选 | `site.list` | `sites.js` `load/paintList` | `index.tsx` + `SiteRow.tsx`（搜索与筛选为新增） |
| 站点配置摘要 | `site.get` | `openDetail/paintDetail` | `Detail.tsx` |
| 运行状态（配置/校验/目录/加载） | `site.status` | `loadStatus/paintStatus` | `Detail.tsx` `StatusPanel`、`SiteRow` 行内 |
| 新建站点向导 | `site.create` | `site-edit.js renderWizard` | `Wizard.tsx` |
| 建站目录 + 默认首页 | 跨插件 `file.write` | 同上 | `Wizard.tsx`（尽力而为，失败只记跳过） |
| 删除（二次确认） | `site.delete` | `removeSite` | `SiteRow.tsx` + 共享 `ConfirmDialog` |
| 停用 / 启用 | `site.disable` / `site.enable` | `toggleSite` | `index.tsx` 行内、`Editor.tsx` 启停区 |
| SSL 绑定 / 解绑 | `site.bindSSL` / `site.unbindSSL` | `site-edit.js` SSL 面板 | `EditorSsl.tsx`；证书来自 `ssl.list` |
| 伪静态模板 | `site.setRewrite` / `site.getRewrite` | 伪静态面板 | `EditorRewrite.tsx` |
| 自定义伪静态 | `site.rewrite.get/set/remove` | 自定义伪静态面板 | `EditorRewrite.tsx` |
| 反向代理 | `site.setProxy` / `site.unsetProxy` | 反向代理面板 | `EditorProxyIndex.tsx` |
| 重定向 | `site.setRedirect` / `site.unsetRedirect` | 重定向面板 | `EditorRedirects.tsx` |
| 默认文档 | `site.setIndex` | 默认文档面板 | `EditorProxyIndex.tsx` |
| PHP-FPM | `site.getPHP` / `site.setPHP` / `site.unsetPHP` | PHP-FPM 面板 | `EditorPhp.tsx` |
| 克隆站点 | `site.clone` | `buildClonePanel` | `ClonePanel.tsx` |
| 访问保护 | `site.setPassword` / `site.clearPassword` | `buildAccessPanel` | `AccessPanel.tsx` |
| 流量统计 | `site.traffic` | `buildTrafficPanel` | `TrafficPanel.tsx` |
| 连接配置 | `site.config.get` / `site.config.set` | `paintConfig/loadConfig` | `ConfigPanel.tsx` |
| 缺插件一键安装 | 内核 `GET /store/plugins`、`POST /store/install`、`POST /plugins/{id}/enable` | `paintMissingPlugin/installMissingPlugin` | `InstallCard.tsx` |
| 无 nginx 三选一 | `site.config.set` + 本地提示 | `paintNginxNotice/appendRecoveryActions` | `NginxNotice.tsx` + `RecoveryActions.tsx` + `index.tsx connectContainer` |
| 深链 `#/sites?domain=<域名>` / `#/sites/<域名>` | `site.get` | `deepLinkDomain/openDeepLinkDetail` | `index.tsx deepLinkDomain` |

## 4. 契约引用

真源（字段名逐项对照，不凭记忆）：

- `kore-plugin-site/info.json`：`method_capabilities`（28 项，含 `site.rewrite.*`）、`root_actions`、`requires_root`。
- `kore-plugin-site/siteverbs.go`：`verbRegistry` 是业务方法唯一注册表（`list/create/delete/status/get/bindSSL/unbindSSL/setRewrite/getRewrite/setProxy/unsetProxy/setRedirect/unsetRedirect/disable/enable/setIndex/clone/setPassword/clearPassword/traffic/setPHP/unsetPHP/getPHP/rewrite.get/rewrite.set/rewrite.remove`）。
- `kore-plugin-site/methods.go`：`<id>.config.get/set` 分发、域名校验（`domainRE`、253 上限、禁止 `default_server`）。
- 入参 / 结果结构：`sites.go`（`siteInfo/siteListResult/siteCreateResult/siteDeleteResult/siteStatusResult/siteParams`）、`get.go`（`siteGetResult` 与四个子摘要）、`edit.go`（`applyResult`）、`ssl.go`、`rewrite.go`、`rewrite_custom.go`、`proxy.go`、`redirect.go`、`index.go`、`php.go`、`traffic.go`、`toggle.go`、`clone.go`、`password.go`、`configapi.go`、`settings.go`。
- 内核：`internal/core/httpapi/handlers_store.go`（`storeInstallRequest/Response`）、`handlers_plugins.go`（`GET /plugins/{id}`、`enable/disable`）、`handlers.go`（端点注册）。
- 跨插件：`ssl.list`（SSL 页证书下拉）、`file.write`（`{path, content, create_if_missing}`，建站目录）。
- 统一请求封装：`web/src/api/client.ts`（`invoke/apiGet/apiPost/ApiError`）。

关键契约口径已在 UI 中保留：

- `test_skipped` / `reload_skipped` 三态：显示「未检测」而不是「失败」。
- `status=saved_not_applied` 或 `applied=false`：不渲染「站点已建好」，不给浏览器 CTA。
- `site_dir_state ∈ present/absent/unknown`：unknown 显示原因，不当作不存在。
- `force_https`、`tls_port`、`ssl_bound`、`proxy_cleared`、`rewrite_cleared`、`php_auto_enabled`、`php_socket_verified`、`changed` 等只回显插件真实返回。

## 5. 设计与可用性

- 视觉：Apple / Linear / Vercel 方向的克制工作台——概况带用 32px Display 数字 + 状态徽标，面板统一 1px 边框与令牌圆角，行 hover 120ms，`prefers-reduced-motion` 关闭动画。
- 深浅主题：全部 `var(--kore-*)`，未写任何 hex / rgb（`sites.css` 已自查零裸色值）。
- 移动端：640px 以下表单单列、按钮与筛选/域名入口 ≥44px、输入 16px 防 iOS 放大、键值表单列、无整页横向滚动；宽表用 `.sites-table-wrap` 横向滚动。
- 键盘 / 无障碍：原生 button/input/select、`aria-label`、`aria-pressed`、`aria-expanded`、`aria-live` 状态区、错误 `role="alert"`、`Show` 只在需要时渲染。
- 异步清理：无定时器 / 轮询 / SSE；`invoke` 不支持 AbortSignal，用 `disposed` 标志让卸载后的响应失效（`onSettled` 返回清理函数）。
- 空态四件套：缺插件有按钮与商店出口；没有站点有「创建第一个站点」并聚焦域名输入；筛选无结果给「清除筛选」。
- 预设优先：向导只填域名即可建站，SSL / 伪静态 / PHP / 端口在「高级选项」折叠区内。

### G-28 产品定位自评（截图未产出）

1. **本页解决什么用户问题**：在一个页面里完成建站、确认「到底生效了没有」，并管理 PHP / 伪静态 / 反代 / 重定向 / SSL / 默认文档 / 访问保护 / 流量 / 启停删除，避免在多页之间跳转。
2. **与宝塔、1Panel 同类功能的差距**：已覆盖建站主流程与常用站点级配置；差距是无一键部署源码 / 数据库联动 / FTP / 证书签发（分别属其它视图或 ssl 插件）、无批量操作、站点目录文件浏览需跳「文件」。相对优势是 test / reload / applied 分离披露，不谎报成功。
3. **当前状态**：**功能已实现、可用性待验证**——构建、类型检查、VM E2E 与双端截图尚未执行（由 verifier 统一验证），因此不声明完成。

## 6. i18n

视图内不擅自改 `web/src/i18n/**`，全部经 `tt(key, 中文兜底, params)` 取词，key 统一 `sites.` 前缀。新增 key 按区域分组（示例）：

- `sites.page.*`：页面标题 / 副标题 / 列表 / 筛选 / 空态 / 状态。
- `sites.row.*`：列表行徽标与操作。
- `sites.wizard.*`：建站向导与步骤。
- `sites.created.*`：建站结果卡。
- `sites.detail.*` / `sites.status.*`：详情与运行状态。
- `sites.ssl.*` / `sites.rewrite.*` / `sites.php.*` / `sites.proxy.*` / `sites.redirect.*` / `sites.index.*`：编辑器各面板。
- `sites.clone.*` / `sites.traffic.*` / `sites.access.*` / `sites.config.*` / `sites.install.*` / `sites.recovery.*` / `sites.nginx.*`：子面板。

中文兜底即当前可用文案；英文表补齐后自动生效。

## 7. 未验证项（必须由 verifier 复核）

1. **构建未验证**：未运行 `pnpm -C web run build`（含 `tsc -b`）、`bash scripts/frontend-check.sh`、`make web-build`。本机验证统一交由 verifier 在 VM 内执行。
2. **类型检查未验证**：TSX 是按 Solid 2.0 CHEATSHEET 手写并做了人工核对（JSX 标签配平与括号配平自查通过），但没有编译器输出。
3. **VM E2E 未验证**：未在隔离 VM 上登录后走「网站 → 建站 → 详情 → 编辑 → 启停 → 删除」，也未验证缺插件 / nginx off 两条分支。
4. **G-28 双端截图未产出**：PC 1440×900 与手机 390×844 截图、`file/identify` 宽高证据均未生成；任务不得据此记 PASS。
5. **依赖插件运行态未验证**：`site`、`ssl`、`file` 三个插件在真实实例上的返回字段（尤其是 `ssl.list` 的 `certs[]` 与 `file.write` 的 `created`）只按旧版消费口径与源码类型声明对接。
6. **可访问性未实测**：键盘顺序、屏幕阅读器、44px 命中区只有代码与 CSS 层保证，未在浏览器里量测。

## 8. 已知取舍与差异

1. **`?domain=` 深链的归一化风险**：主壳 `Shell.tsx` 首帧 `replaceHash` 只保留 `section`，会丢掉未知 query，因此 `#/sites?domain=<域名>` 在视图懒加载慢时可能读不到；`#/sites/<域名>` 形式不受影响。视图已在组件创建时抓一份原始 hash 尽量兜住。彻底修复需 core-shell 保留未知 query 参数（不在本卡写域）。
2. **搜索 / 状态筛选是新增**：旧 `sites.js` 只有列表与刷新；新列表提供域名搜索与全部 / 运行中 / 已停用筛选，纯前端过滤，不发请求。
3. **删除确认改用共享 `ConfirmDialog`**：旧版自绘 `kore-modal`；交互（Esc / 遮罩 / 取消 / 确认）与文案口径不变。
4. **不再懒加载 `site-edit.js`**：向导与编辑器是同 bundle 的 Solid 组件，减少一次脚本注入与全局 `KoreSiteEdit` 依赖。
5. **多暴露两个契约字段**：建站向导新增「监听端口」（`site.create.port`），SSL 面板新增「TLS 端口」（`site.bindSSL.tls_port`，可留空）；旧版不暴露但插件已支持。
6. **`site.move` 未接入**：插件注释提到它可用于把安装目录外的站点迁入，但 `verbRegistry` 未注册该方法，按「不臆造」原则不调。
7. **访问保护状态只能是「未确认」**：插件没有读取 Basic 认证是否开启的接口，重新打开详情时不猜状态。
8. **无轮询**：nginx / 站点状态只在挂载、显式「状态 / 重新检查 / 刷新」时读取，卸载即失效，无定时器。
