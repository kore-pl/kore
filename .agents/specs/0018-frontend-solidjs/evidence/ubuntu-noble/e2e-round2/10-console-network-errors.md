> 状态: 证据 · 里程碑: M5 · 归属: e2e-round2（独立 verifier）· 依据 ADR-0080

# console / 网络错误明细（e2e-round2）

判据：`pageerror`（未捕获 JS 异常）才是前端缺陷信号；console error 多为 Chromium 对预期 API 401/404 响应的统一日志。
本轮已登录会话，无未登录 401；所有 HTTP ≥400 都是「插件未安装」的 API 404，无静态资源 404、无 requestfailed。

| 视图 | pageerror | console error 原文 | HTTP 状态 | 分类 |
| --- | ---: | --- | --- | --- |
| mobile/dashboard | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/monitor/monitor.system | 预期：插件未安装（API 404） |
| mobile/sites | 0 | – | – | – |
| mobile/batch | 0 | – | – | – |
| mobile/runtimes | 0 | – | – | – |
| mobile/appdeploy | 0 | – | – | – |
| mobile/container | 0 | – | – | – |
| mobile/db | 0 | – | – | – |
| mobile/db-tables | 0 | – | – | – |
| mobile/slowquery | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/db-mysql/db-mysql.instances<br>404 /api/v1/invoke/db-postgres/db-postgres.instances | 预期：插件未安装（API 404） |
| mobile/redis | 0 | – | – | – |
| mobile/files | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/file/file.list<br>404 /api/v1/invoke/file/file.trash.list | 预期：插件未安装（API 404） |
| mobile/backup | 0 | – | – | – |
| mobile/store | 0 | – | – | – |
| mobile/plugins | 0 | – | – | – |
| mobile/monitor | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/monitor/monitor.config.get<br>404 /api/v1/invoke/monitor/monitor.system | 预期：插件未安装（API 404） |
| mobile/health | 0 | – | – | – |
| mobile/report | 0 | – | – | – |
| mobile/topology | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/container/container.list<br>404 /api/v1/invoke/site/site.list<br>404 /api/v1/invoke/discover/discover.ports | 预期：插件未安装（API 404） |
| mobile/disk-analysis | 0 | – | – | – |
| mobile/logs | 0 | – | – | – |
| mobile/process | 0 | – | – | – |
| mobile/service | 0 | – | – | – |
| mobile/alert-rules | 0 | – | – | – |
| mobile/fault-drill | 0 | – | – | – |
| mobile/log-alerts | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/logs/logs.sources | 预期：插件未安装（API 404） |
| mobile/tasks | 0 | – | – | – |
| mobile/calendar | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/cron/cron.list | 预期：插件未安装（API 404） |
| mobile/macros | 0 | – | – | – |
| mobile/firewall | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/firewall/firewall.status | 预期：插件未安装（API 404） |
| mobile/waf | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/waf/waf.status | 预期：插件未安装（API 404） |
| mobile/sshguard | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/ssh-guard/ssh-guard.status | 预期：插件未安装（API 404） |
| mobile/dns | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/dns/dns.status | 预期：插件未安装（API 404） |
| mobile/network | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus | 预期：插件未安装（API 404） |
| mobile/ssl | 0 | – | – | – |
| mobile/cert-lifecycle | 0 | – | – | – |
| mobile/integrity | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/integrity/integrity.status<br>404 /api/v1/invoke/integrity/integrity.schedule.get<br>404 /api/v1/invoke/integrity/integrity.baseline.list | 预期：插件未安装（API 404） |
| mobile/discover | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/discover/discover.ports<br>404 /api/v1/invoke/discover/discover.summary<br>404 /api/v1/invoke/discover/discover.services<br>404 /api/v1/invoke/discover/discover.config.get | 预期：插件未安装（API 404） |
| mobile/terminal | 0 | – | – | – |
| mobile/settings | 0 | – | – | – |
| mobile/webhook | 0 | – | – | – |
| mobile/sysconfig | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/sysconfig/sysconfig.capabilities | 预期：插件未安装（API 404） |
| mobile/user-center | 0 | – | – | – |
| mobile/snapshot | 0 | – | – | – |
| mobile/migrate | 0 | – | – | – |
| mobile/config-drift | 0 | – | – | – |
| desktop/dashboard | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/monitor/monitor.system | 预期：插件未安装（API 404） |
| desktop/sites | 0 | – | – | – |
| desktop/batch | 0 | – | – | – |
| desktop/runtimes | 0 | – | – | – |
| desktop/appdeploy | 0 | – | – | – |
| desktop/container | 0 | – | – | – |
| desktop/db | 0 | – | – | – |
| desktop/db-tables | 0 | – | – | – |
| desktop/slowquery | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/db-postgres/db-postgres.instances<br>404 /api/v1/invoke/db-mysql/db-mysql.instances | 预期：插件未安装（API 404） |
| desktop/redis | 0 | – | – | – |
| desktop/files | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/file/file.list<br>404 /api/v1/invoke/file/file.trash.list | 预期：插件未安装（API 404） |
| desktop/backup | 0 | – | – | – |
| desktop/store | 0 | – | – | – |
| desktop/plugins | 0 | – | – | – |
| desktop/monitor | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/monitor/monitor.config.get<br>404 /api/v1/invoke/monitor/monitor.system | 预期：插件未安装（API 404） |
| desktop/health | 0 | – | – | – |
| desktop/report | 0 | – | – | – |
| desktop/topology | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/container/container.list<br>404 /api/v1/invoke/site/site.list<br>404 /api/v1/invoke/discover/discover.ports | 预期：插件未安装（API 404） |
| desktop/disk-analysis | 0 | – | – | – |
| desktop/logs | 0 | – | – | – |
| desktop/process | 0 | – | – | – |
| desktop/service | 0 | – | – | – |
| desktop/alert-rules | 0 | – | – | – |
| desktop/fault-drill | 0 | – | – | – |
| desktop/log-alerts | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/logs/logs.sources | 预期：插件未安装（API 404） |
| desktop/tasks | 0 | – | – | – |
| desktop/calendar | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/cron/cron.list | 预期：插件未安装（API 404） |
| desktop/macros | 0 | – | – | – |
| desktop/firewall | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/firewall/firewall.status | 预期：插件未安装（API 404） |
| desktop/waf | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/waf/waf.status | 预期：插件未安装（API 404） |
| desktop/sshguard | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/ssh-guard/ssh-guard.status | 预期：插件未安装（API 404） |
| desktop/dns | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/dns/dns.status | 预期：插件未安装（API 404） |
| desktop/network | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus<br>404 /api/v1/invoke/network/network.netStatus | 预期：插件未安装（API 404） |
| desktop/ssl | 0 | – | – | – |
| desktop/cert-lifecycle | 0 | – | – | – |
| desktop/integrity | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/integrity/integrity.status<br>404 /api/v1/invoke/integrity/integrity.baseline.list<br>404 /api/v1/invoke/integrity/integrity.schedule.get | 预期：插件未安装（API 404） |
| desktop/discover | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/discover/discover.summary<br>404 /api/v1/invoke/discover/discover.services<br>404 /api/v1/invoke/discover/discover.ports<br>404 /api/v1/invoke/discover/discover.config.get | 预期：插件未安装（API 404） |
| desktop/terminal | 0 | – | – | – |
| desktop/settings | 0 | – | – | – |
| desktop/webhook | 0 | – | – | – |
| desktop/sysconfig | 0 | Failed to load resource: the server responded with a status of 404 (Not Found) | 404 /api/v1/invoke/sysconfig/sysconfig.capabilities | 预期：插件未安装（API 404） |
| desktop/user-center | 0 | – | – | – |
| desktop/snapshot | 0 | – | – | – |
| desktop/migrate | 0 | – | – | – |
| desktop/config-drift | 0 | – | – | – |

合计：API 404 64 条，静态资源 404 0 条，其它 0 条；pageerror 0 条。

## 判定

- 32 条 API 404（每端）全部来自未安装插件的 `POST /api/v1/invoke/<plugin>/<method>`（23 个不同方法），视图均降级为空态/提示，不是白屏。
- 无静态资源 404：`index.js` / `index.css` / 全部懒加载 chunk 均可取。
- 无 `requestfailed`：本轮未进入会中止 SSE 的往返场景（每视图独立页面加载）。
- 设置页出现的 `login.success` 等字符串是**后端审计动作名/模块文件名/协议串/URL**（来自真实审计记录与「关于」信息），不是未翻译的 i18n 裸键；i18n 裸键检查（导航 + 标题）为 0。
