# panel.ui.v1 · 每页验收清单模板

> 契约版本 `panel.ui.v1` · 覆盖 45 个页面 id（与 `ia.json` 一致）· 证据口径 G-28

## 通用验收项（每页都做）

- [ ] PC 截图：1440×900 或 1280×800，full-page，存 `.agents/verify/screenshots/<page>-desktop-*.png`
- [ ] 手机截图：390×844，同一场景同一状态，存 `.agents/verify/screenshots/<page>-mobile-*.png`
- [ ] `file` / `identify` 读到的 PNG 实际宽高与命名一致；禁止同图缩放冒充双端
- [ ] 手机会话：390×844 下无整页横向滚动；表格内滚动或卡片化；所有可点元素命中区 ≥44×44px
- [ ] 键盘可达：Tab 到每个可操作元素、Enter/Space 激活、Esc 关闭弹层、焦点环可见且关闭后回到触发元素
- [ ] 五态：loading / empty / error / denied / success 均按 `page-states.json` 呈现（默认 + 本页特例）
- [ ] API：只调用 `ia.json` 本页 `apis` 列出的 method+path；未列的调用必须回填契约
- [ ] 文案：用户可见字符串全部来自 `messages/zh-CN.json` 的 key；缺键回退中文而不是显示键名
- [ ] 产品定位自评三问：本页解决什么用户问题 / 与宝塔、1Panel 同类功能的差距 / 当前「可用」还是「占位」

## 页面清单

| # | page id | hub | PC | 手机 | 键盘 | 五态 | API |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `dashboard` | `dashboard` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 2 | `sites` | `sites` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 3 | `batch` | `sites` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 4 | `runtimes` | `sites` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 5 | `appdeploy` | `sites` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 6 | `container` | `sites` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 7 | `db` | `db` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 8 | `db-tables` | `db` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 9 | `slowquery` | `db` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 10 | `redis` | `db` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 11 | `files` | `files` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 12 | `backup` | `files` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 13 | `store` | `store` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 14 | `plugins` | `store` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 15 | `monitor` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 16 | `health` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 17 | `report` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 18 | `topology` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 19 | `disk-analysis` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 20 | `logs` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 21 | `process` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 22 | `service` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 23 | `alert-rules` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 24 | `fault-drill` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 25 | `log-alerts` | `monitor` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 26 | `tasks` | `tasks` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 27 | `calendar` | `tasks` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 28 | `macros` | `tasks` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 29 | `firewall` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 30 | `waf` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 31 | `sshguard` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 32 | `dns` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 33 | `network` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 34 | `ssl` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 35 | `cert-lifecycle` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 36 | `integrity` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 37 | `discover` | `security` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 38 | `terminal` | `terminal` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 39 | `settings` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 40 | `webhook` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 41 | `sysconfig` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 42 | `user-center` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 43 | `snapshot` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 44 | `migrate` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |
| 45 | `config-drift` | `settings` | [ ] | [ ] | [ ] | [ ] | [ ] |

## 专项验收

- [ ] 登录 / 会话过期：401 显示登录页，不静默重试；验证码挑战 428 时取图并可换一张；2FA 428 时输入 OTP；429 显示 `Retry-After` 倒计时。
- [ ] CSRF：写请求带 `X-Kore-CSRF` 且与 `kore_csrf` cookie 一致；缺令牌显示可操作错误，不静默失败。
- [ ] 插件缺席：插件未安装/未启用时显示可操作空态（去商店或启用），不发无意义 invoke。
- [ ] 根动作：`sshguard` 等页面先取 confirm-token 再执行，取消/过期有明确提示。
- [ ] 桌面声明子集：`unsupported.json` 列出的页面在桌面端显示原因与「在 Web 面板中打开」链接，不静默隐藏。

## 证据记录模板

```text
页面: <page id>
启动: <命令 + 退出码>
PC:   .agents/verify/screenshots/<page>-desktop-*.png  (宽x高)
手机: .agents/verify/screenshots/<page>-mobile-*.png   (宽x高)
键盘: <Tab/Enter/Esc 实测记录>
状态: loading=<> empty=<> error=<> denied=<> success=<>
API:  <method path 列表，与 ia.json 对照>
自评: 问题=<> 差距=<> 结论=可用|占位(缺什么)
```
