# 0018 · 视图主流程标注（A7）改写报告
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 / G-33 · 写域: `kore/web/usability.yaml`
> 执行者: usability-flows（implementer）· 日期: 2026-12-23

## 1. 范围与做法

- 目标：把 `web/usability.yaml` 里占位期写的 42 条「打开 X 页 → 点「返回概览」」改成 45 个 `VIEW_KEYS` 的真实主流程，每条 1–3 步。
- 逐视图读 `web/src/views/<key>/index.tsx` 及其子组件（Wizard / Dialogs / Panel 等），按钮与提交文案一律抄代码里的 `tt('key', '默认中文')` 或 JSX 原文，不臆造。
- 保持受控 YAML 子集：两行结构 `views.<key>.main_flow: [..]`，行末保留 `# N 步`；步骤内只用中文标点，避免 ASCII 逗号被脚本当成分隔符。
- 未改其它文件；未 commit / push。

## 2. 逐条旧 → 新对照

| # | view key | 旧标注 | 新标注 |
|---|---|---|---|
| 1 | dashboard | 打开概览页 → 点「查看全部」看告警详情 | 打开概览页 → 点「告警中心」看告警详情 |
| 2 | sites | 打开「网站」页 → 点「返回概览」 | 打开「网站」页 → 填域名并点「一键创建站点」 |
| 3 | batch | 打开「批量操作」页 → 点「返回概览」 | 打开「批量操作」页 → 选场景并点「下一步 · 预览」 → 点「确认执行」（待向导合并） |
| 4 | runtimes | 打开「运行环境」页 → 点「返回概览」 | 打开「运行环境」页 → 点「添加应用」 → 填表并点「保存应用」 |
| 5 | appdeploy | 打开「应用部署」页 → 点「返回概览」 | 打开「应用部署」页 → 选一个模板 → 填参数并点「从模板一键部署」 |
| 6 | container | 打开「容器」页 → 点「返回概览」 | 打开「容器」页 → 在容器行点「启动」 |
| 7 | db | 打开「数据库」页 → 点「返回概览」 | 打开「数据库」页 → 点「一键连接」 → 点「保存并连接」 |
| 8 | db-tables | 打开「表数据」页 → 点「返回概览」 | 打开「表数据」页 → 选连接与数据库 → 点表名查看数据 |
| 9 | slowquery | 打开「慢查询分析」页 → 点「返回概览」 | 打开「慢查询分析」页 → 点「开始分析」 |
| 10 | redis | 打开「Redis」页 → 点「返回概览」 | 打开「Redis」页 → 点「一键连接」 → 点「保存并连接」 |
| 11 | files | 打开「文件管理」页 → 点「返回概览」 | 打开「文件管理」页 → 点「上传」 → 选文件并点「开始上传」 |
| 12 | backup | 打开「备份」页 → 点「返回概览」 | 打开「备份」页 → 填备份源并点「创建备份」 |
| 13 | store | 打开软件商店 → 点「一键安装」 | 打开软件商店 → 点「安装」 |
| 14 | plugins | 打开「插件管理」页 → 点「返回概览」 | 打开「插件管理」页 → 在插件行点「启用」 |
| 15 | monitor | 打开「监控」页 → 点「返回概览」 | 打开「监控」页 → 点「⚙ 阈值设置」 → 改阈值并点「保存」 |
| 16 | health | 打开「系统体检」页 → 点「返回概览」 | 打开「系统体检」页 → 点「开始体检」 |
| 17 | report | 打开「运行报告」页 → 点「返回概览」 | 打开「运行报告」页 → 点「生成报告」 → 点「下载 Markdown」 |
| 18 | topology | 打开「服务拓扑」页 → 点「返回概览」 | 打开「服务拓扑」页 → 点服务节点查看关系读数 |
| 19 | disk-analysis | 打开「磁盘分析」页 → 点「返回概览」 | 打开「磁盘分析」页 → 选目录类别 → 点「开始扫描」 |
| 20 | logs | 打开「日志」页 → 点「返回概览」 | 打开「日志」页 → 点「跟随」看实时输出 |
| 21 | process | 打开「进程」页 → 点「返回概览」 | 打开「进程」页 → 点进程行查看详情 |
| 22 | service | 打开「服务管理」页 → 点「返回概览」 | 打开「服务管理」页 → 找到服务并点「重启」 → 点「确认重启」 |
| 23 | alert-rules | 打开「告警规则」页 → 点「返回概览」 | 打开「告警规则」页 → 点「新建规则」 → 填阈值并点「添加规则」 |
| 24 | fault-drill | 打开「故障演练」页 → 点「返回概览」 | 打开「故障演练」页 → 选场景与目标插件 → 点「开始演练」（待向导合并） |
| 25 | log-alerts | 打开「日志告警」页 → 点「返回概览」 | 打开「日志告警」页 → 点「新增第一条规则」 → 填关键字并点「保存规则」 |
| 26 | tasks | 打开「计划任务」页 → 点「返回概览」 | 打开「计划任务」页 → 点「新建任务」 → 填表并点「新增任务」 |
| 27 | calendar | 打开「运维日历」页 → 点「返回概览」 | 打开「运维日历」页 → 点某天的任务 → 点「去对应页面」 |
| 28 | macros | 打开「操作宏」页 → 点「返回概览」 | 打开「操作宏」页 → 点「执行」 → 点「一键回放」 |
| 29 | firewall | 打开「防火墙」页 → 点「返回概览」 | 打开「防火墙」页 → 点「一键启用」 → 点「确认启用」 |
| 30 | waf | 打开「Web 防火墙」页 → 点「返回概览」 | 打开「Web 防火墙」页 → 点「直接拦截」 → 点「确认切换」 |
| 31 | sshguard | 打开「SSH 防护」页 → 点「返回概览」 | 打开「SSH 防护」页 → 切到「手动封禁」 → 填 IP 并点「封禁这些 IP」 |
| 32 | dns | 打开「DNS 解析」页 → 点「返回概览」 | 打开「DNS 解析」页 → 切到「增删记录」 → 填记录并点「新增记录」 |
| 33 | network | 打开「网络管理」页 → 点「返回概览」 | 打开「网络管理」页 → 点「重新自检」 |
| 34 | ssl | 打开「证书」页 → 点「返回概览」 | 打开「证书」页 → 填域名并点「创建自签证书」 |
| 35 | cert-lifecycle | 打开「证书看板」页 → 点「返回概览」 | 打开「证书看板」页 → 点「续期」 → 在确认框点「续期」 |
| 36 | integrity | 打开「完整性」页 → 点「返回概览」 | 打开「完整性」页 → 点「新建基线」 → 点「建立基线」 |
| 37 | discover | 打开「服务发现」页 → 点「返回概览」 | 打开「服务发现」页 → 点「重新探测」 |
| 38 | terminal | 打开「终端」页 → 点「返回概览」 | 打开「终端」页 → 点「新建会话」 → 输入命令并回车 |
| 39 | settings | 打开设置页 → 点「外观与语言」 → 切换语言（选完即生效） | 打开设置页 → 点「外观与语言」 → 切换界面语言（选完即生效） |
| 40 | webhook | 打开「通知通道」页 → 点「返回概览」 | 打开「通知通道」页 → 点「添加第一个通道」 → 填表并点「保存通道（默认不启用）」 |
| 41 | sysconfig | 打开「系统设置」页 → 点「返回概览」 | 打开「系统设置」页 → 填新主机名并点「修改主机名」 |
| 42 | user-center | 打开「账户中心」页 → 点「返回概览」 | 打开「账户中心」页 → 点「改口令」 → 填新口令并点「保存新口令」 |
| 43 | snapshot | 打开「配置快照」页 → 点「返回概览」 | 打开「配置快照」页 → 填名称并点「创建快照」 |
| 44 | migrate | 打开「配置迁移」页 → 点「返回概览」 | 打开「配置迁移」页 → 点「导出当前配置」 |
| 45 | config-drift | 打开「配置漂移」页 → 点「返回概览」 | 打开「配置漂移」页 → 选基线快照 → 点「检测漂移」 |

汇总：45 条全部有 `main_flow`；步数分布 2 步 / 3 步，最大 3；无裸键；无 4 步以上条目（两条真实超 3 步的流程在条目行末标了「待向导合并」）。

## 3. 文案取证（按钮原文出处，节选）

- `sites/Wizard.tsx`「一键创建站点」；`batch/TargetPicker.tsx`「下一步 · 预览」、`batch/index.tsx` 确认框「确认执行」。
- `runtimes/GuardPanel.tsx`「添加应用」「保存应用」；`appdeploy/TemplatesPanel.tsx`「从模板一键部署」；`container/ContainersTab.tsx`「启动」。
- `db/AutoBanner.tsx`「一键连接」、`db/ConnectionConfig.tsx`「保存并连接」；`db-tables/index.tsx`「连接」「数据库」选择与表名按钮；`slowquery/index.tsx`「开始分析」。
- `redis/ConnectionSection.tsx`「一键连接」、`redis/ConnectionConfig.tsx`「保存并连接」；`files/Toolbar.tsx`「上传」、`files/UploadDialog.tsx`「开始上传」；`backup/CreatePanel.tsx`「创建备份」。
- `store/StoreCard.tsx`「安装」；`plugins/PluginRow.tsx`「启用」；`monitor/index.tsx`「⚙ 阈值设置」、`monitor/config.tsx`「保存」。
- `health/index.tsx`「开始体检」；`report/index.tsx`「生成报告」「下载 Markdown」；`topology/index.tsx` 节点读数面板（只读页无按钮，标注写节点点击）。
- `disk-analysis/index.tsx`「开始扫描」；`logs/LogToolbar.tsx`「跟随」；`process/DetailDrawer.tsx` 详情行；`service/WriteConfirm.tsx`「确认{label}」→「确认重启」。
- `alert-rules/RuleForm.tsx`「添加规则」；`fault-drill/index.tsx`「开始演练」；`log-alerts/RuleForm.tsx`「保存规则」；`tasks/TaskForm.tsx`「新增任务」。
- `calendar/index.tsx`「去对应页面」；`macros/index.tsx`「执行」「一键回放」；`firewall/StatusPanel.tsx`「一键启用」「确认启用」。
- `waf/OverviewPanel.tsx`「直接拦截」「确认切换」；`sshguard/index.tsx` tab「手动封禁」、`sshguard/BanPanel.tsx`「封禁这些 IP」；`dns/index.tsx` tab「增删记录」、`dns/WritePanel.tsx`「新增记录」。
- `network/StatusPanel.tsx`「重新自检」；`ssl/CreatePanels.tsx`「创建自签证书」；`cert-lifecycle/index.tsx`「续期」；`integrity/Dialogs.tsx`「建立基线」；`discover/index.tsx`「重新探测」。
- `terminal/index.tsx`「新建会话」；`settings/index.tsx` 分区「外观与语言」；`webhook/ChannelForm.tsx`「保存通道（默认不启用）」；`sysconfig/HostPanel.tsx`「修改主机名」；`user-center/PasswordDialog.tsx`「保存新口令」；`snapshot/index.tsx`「创建快照」；`migrate/index.tsx`「导出当前配置」；`config-drift/index.tsx`「检测漂移」。

## 4. A7 自测

命令（宿主静态解析，不跑项目构建）：

```
cd kore && bash scripts/usability-check.sh --no-run-tests
```

- 退出码：**1**（不是我的改动导致；见下）。
- A7 输出：**零 FAIL / 零 WARN**（脚本输出里没有任何 `A7` 行）。
- 独立复核脚本同一解析口径：`entries: 45 unique: 45 bare keys: []`，`step counts: [2, 3] max: 3`。
- 汇总行：`usability-check: 0 pass, 280 warn, 6 fail, 274 unverified（27 插件 / 10 一级菜单 / 45 视图）`。
- 6 个 FAIL 与改动前基线**完全一致**，且都不是 A7：
  - `A4 web/src/views/db/api.ts:155` 用户可见字符串含「实例」；
  - `A5 web/src/views/batch|network|user-center|webhook/index.tsx` 无空状态 / 空状态无跳转。
  这些文件不在本卡写域，未改动。

## 5. 仍不确定 / 需要 owner 复核的条目

1. **batch**（3 步 · 待向导合并）：真实路径是「场景 → 操作与目标 → 预览 → 执行 → 确认」约 5 次点击；标注是压缩后的最短描述，产品侧需要向导化。
2. **fault-drill**（3 步 · 待向导合并）：「选场景 + 选目标插件 + 开始演练 + 强确认」实际 4 段以上，同上需合并。
3. **db / redis**：「一键连接」只在检测到本机服务时出现；没有服务时入口是「手动配置」，第二步仍是「保存并连接」。
4. **db-tables**：「选连接与数据库」是两个下拉，按「一次表单动作算一步」的口径合并为一步；若按单控件计则是 4 步。
5. **container / plugins**：行内动作（启动 / 启用）没有二次确认，标注假定用户已在列表里找到目标行。
6. **process**：只读详情 2 步；结束进程真实路径是「详情 → 结束进程 → 确认结束」4 步，未塞进标注。
7. **macros**：标注的是回放路径（执行 → 一键回放）；录制路径是「开始录制 → 停止并保存 → 保存名称」4 步。
8. **store**：标注单插件「安装」；预设安装是「一键安装 → 开始安装」3 步。
9. **tasks**：标注的是系统 cron 任务（新增任务）；内核任务按钮是「创建内核任务」。
10. **sites / backup**：假定对应插件已就绪；插件缺失时第一步变成安装卡。backup 的「去创建第一个备份」空态按钮只聚焦输入框，所以直接从常驻表单起算。
11. **monitor**：按钮原文带齿轮图标「⚙ 阈值设置」，标注按原文抄。
