> 状态: 供用户拍板 · 里程碑: M5 · 依据 ADR-0081 §6
> 归属: scribe（panel-oq-brief）· 更新: 2026-12-24 · 只整理不替用户拍板

# ADR-0081 剩余 OQ-4…OQ-12 简明决策材料

## 结论先行

- **已拍板不再问**：OQ-1 必须 L3 协议插件 / OQ-2 与内嵌主壳并存 / OQ-3 桌面声明子集 / OQ-13 GUI 由用户启动 + `kore-panel://`（A+B）。
- **真正需要您做选择或确认补做的只有 2 项**：**OQ-6**（钥匙串未接，当前仅 0600 文件兜底，是否接受为 v1 终态）、**OQ-8**（三种桌面包已落地，但 `panel-clients.json` 登记未做，确认登记真源）。
- **其余 7 项（OQ-4/5/7/9/10/11/12）已按推荐落地或已既成事实**，只需追认，不必重新评审；其中 OQ-9、OQ-12 尤其不要重复拍板。
- 源口径：[ADR-0081 §6](../../../docs/DECISIONS/0081-panel-ui-contract.md)、[Slint Spike](slint-spike.md)、[S4 HTTP](../0018-frontend-solidjs/s4-gui-http.md)、[S4 Pages](../0018-frontend-solidjs/s4-gui-pages.md)、[S4 tar.gz](../0018-frontend-solidjs/s4-packaging.md)、[S4 deb](../0018-frontend-solidjs/s4-deb.md)、[S4 AppImage](../0018-frontend-solidjs/s4-appimage.md)。

## 逐项四栏（OQ-4…OQ-12）

| OQ | 问题 | 当前推荐值与依据 | 选另一项的代价 | 现状是否已默认按推荐实现 |
| --- | --- | --- | --- | --- |
| **OQ-4** | v1 是否支持远程连接服务器？ | **本机优先，远程走 HTTPS 反代 / SSH 隧道**；内核不终结 TLS，`server.addr` 仅 `127.0.0.1`（ADR-0081 §4 Q4 / F12；[S4 HTTP](../0018-frontend-solidjs/s4-gui-http.md) 只验 `http://127.0.0.1`） | 「v1 直接远程」需接受反代部署，或另开内核 TLS ADR（F12） | **是（本机路径）**。GUI 用 `ureq`+rustls 支持 https，但反代/隧道/证书 pin 未真机验证 |
| **OQ-5** | Web 面板与 API 同源可接受？ | **同源（v1）**；`/plugin-assets/panel-web@<ver>/web/index.html` 由内核托管，沿用会话 cookie + CSRF 双提交（ADR-0040 / F9/F10） | 独立 origin 需补 CORS、token 桥与跨站会话策略，偏离主壳 realm 模型 | **是**。S3 并存入口与主壳同 origin，未引入第二 origin |
| **OQ-6** | 桌面凭据存哪里？ | **OS 钥匙串，0600 文件兜底**；只存 `kore_session` + `kore_csrf`，按 origin 分区、登出即删（ADR-0081 §4 Q4） | 仅文件降低本地同 uid 安全性；不记住则每次重登（含验证码/2FA） | **部分**。已落地 0600 `session.json`（权限过宽即拒读、不存口令）；**钥匙串未接**（VM 无 secret service），登录屏明示「钥匙串未接入」——需您确认是否接受 0600 为 v1 终态 |
| **OQ-7** | 面板禁用后 `/` 与入口如何表现？ | **入口隐藏 + 404**；S3 `panel.default_entry=shell`（默认）下禁用面板则不渲染入口，该插件 `/plugin-assets/` 404，主壳不受影响 | 最小登录页 / 回退旧壳的语义不同，影响 `/` 的 200 vs 404 断言 | **基本是**。入口隐藏与资产 404 已实现；但 `/` 在入口不可用时**回退 200 主壳（非 404）**，与推荐表字面略有出入，追认时请一并确认以主壳回退为准 |
| **OQ-8** | 桌面 GUI 产物走 `panel-clients.json` 还是独立官网？ | **同目录 `kore-plugins/index/panel-clients.json` 登记**（ADR-0081 §4 Q2）；GUI 二进制不入插件包（F17） | 独立渠道需要另一套版本真源、签名与 sha 发布链 | **否（仅登记未做）**。**已实际落地 tar.gz / deb / AppImage 三种包**（见下方既成事实），但 `client.info.artifacts[]` 与 `panel-clients.json` 未登记；索引 29 条仅含两个插件 tar.gz |
| **OQ-9** | 桌面视觉：Material 3 还是 kore 令牌重做？ | **kore 令牌重做**；`tokens.json` → `tokens.slint` 单一真源，不引 Material vendor ZIP（ADR-0081 §6；[Slint Spike](slint-spike.md) 的 Material 1.1.0 只用于可行性验证） | 引 Material 会影响工期与审美一致性，且组件库无数据表格、升级靠手工替换 ZIP | **是，已既成事实**。GUI 为纯 Slint 组件 + `gui/ui/tokens.slint`（`tokens.json` 手工投影），**未引 Material**；图标色亦取自 `tokens.json`。勿重复拍板 |
| **OQ-10** | 是否提供只读模式（read token）？ | **不提供（v1）**；桌面 GUI 统一复用 Web 登录会话（ADR-0081 §4 Q4，F11）；内核 API token 的 read/admin scope 仅供自动化 | 多一套连接形态、只读态 UI 与权限错误分支 | **是**。GUI 不接 read token、无只读模式；内核既有 read token 语义不变 |
| **OQ-11** | 是否允许第三方开发面板插件？ | **官方（v1）**；`panel.web_plugin_ids` 显式允许列表，安装面板时由管理员确认写入（ADR-0081 §4 Q2） | 第三方引入信任边界、签名策略与 `/plugin-assets/` XSS 面 | **是**。索引 29 条仅 `panel-web` / `panel-desktop` 两官方面板，允许列表默认受控 |
| **OQ-12** | 是否需要面板离线安装包？ | **需要**；桌面 GUI 独立发布可离线安装产物，商店另支持 `package_path` 本地包安装（ADR-0081 §6；[S4 Pages](../0018-frontend-solidjs/s4-gui-pages.md)） | 无离线包则无网环境无法安装桌面面板 | **是，已既成事实**。三种离线包均已 VM 验证落地（见下），勿重复拍板 |

## 已落地既成事实（避免重复拍板）

- **OQ-8 / OQ-12 的三种桌面 GUI 产物**（[S4 tar.gz](../0018-frontend-solidjs/s4-packaging.md) / [S4 deb](../0018-frontend-solidjs/s4-deb.md) / [S4 AppImage](../0018-frontend-solidjs/s4-appimage.md)）：
  `kore-panel-0.1.0-linux-x86_64.tar.gz`（6.63 MiB，用户级 `install.sh` + `kore-panel://` scheme）、
  `kore-panel_0.1.0_amd64.deb`（5.16 MiB，`dpkg -i/-r`）、`kore-panel-0.1.0-x86_64.AppImage`（7.15 MiB）；
  两次构建 sha256 逐字一致，均跑通 `--render-frame`。**仅剩登记真源（OQ-8）与 arm64 / 签名 / 真实双击待验**。
- **OQ-9 的视觉事实**：[S4 HTTP](../0018-frontend-solidjs/s4-gui-http.md) / [S4 Pages](../0018-frontend-solidjs/s4-gui-pages.md) 已交付 7 页真实 API 桌面 GUI（1180×760 / 390×844 双尺寸帧），全部走 kore 令牌，无 Material 依赖。
- **未验证、需真机补验（与 OQ 拍板独立）**：中文 IME、Orca/AT-SPI a11y、交互式 Wayland 窗口、钥匙串、远程 HTTPS、TOTP 成功路径（[Slint Spike](slint-spike.md) §7；[S4 Pages](../0018-frontend-solidjs/s4-gui-pages.md) §6）。
