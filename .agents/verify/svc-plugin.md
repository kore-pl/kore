> 状态: 完成 · 归属: svc-plugin · 更新: 2026-12-01 · 里程碑: v1.0

# svc-plugin · 服务管理插件验收报告

## 一句话结论

新增 `kore-plugin-service` 插件仓（`depth_level: production`）交付 systemd 服务管理**读能力**
（列表/详情/日志/配置/开机自启/保护名单/环境探测），写能力（启停/自启/drop-in）因内核
`systemctl` 形状表只开放只读子命令、且 `pkg/pluginapi` 不在本卡写域，按 ADR-0018 返回
`E_UNSUPPORTED` + `available=false` + 可操作 hint，**不伪成功**；主壳 `web/service.js` 完成
双端接线与截图，全部门禁退出码 0，两仓各一提交 `[agent:svc-plugin]`。

## 能力面

| 能力 | 方法 | 状态 |
| --- | --- | --- |
| 服务列表（四档过滤 + 状态/自启/PID/内存） | `service.list` | ✅ |
| 单服务详情（状态/PID/内存/启动时间/重启次数/unit 文件/依赖/保护等级） | `service.status` | ✅ |
| 日志尾部（行数 ≤2000 + 时间窗白名单） | `service.logs` | ✅ |
| unit 配置只读（含 drop-in 来源） | `service.config.get` | ✅ |
| 开机启动项总览（enabled + 是否失败） | `service.startup.list` | ✅ |
| 危险单元保护名单 | `service.protected` | ✅ |
| 环境探测（systemd/journal/写能力） | `service.environment` | ✅ |
| 启动 / 停止 / 重启 / 重载 / 自启开关 / drop-in 写 | `start`/`stop`/`restart`/`reload`/`enable`/`disable`/`config.set` | ⛔ `E_UNSUPPORTED` |

## 权限口径（ADR-0018，写路径阻塞的根因）

三条事实叠成结构性阻塞，不是执行不到位：

1. **插件低权**（ADR-0018 §决策 1）：插件以 `kore-<id>` 降权运行，永不自行提权。
2. **root 动作只能经内核代理**（§决策 2）：插件只能声明 `root_actions` 固定 argv 由内核执行。
3. **`systemctl` 形状表只读**（ADR-0022 §决策 5 + `pkg/pluginapi/rootpolicy.go`）：受控形状只有
   `is-active`/`is-enabled`/`status`/`show`/`cat`/`list-units`/`list-unit-files`/`--version`；
   `rootpolicy_test.go` 有断言 `systemctl restart sshd` 必须被拒。`registry/validate.go` 会在
   **安装期**逐条 `ValidateRootAction` 拒绝 `start`/`stop`/`restart`/`enable`/`disable`/`daemon-reload`。

因此写动作连声明都过不了（`E_INVALID`），不存在可用的提权通道。写方法保留方法名只为前端稳定契约，
一律返回结构化 `E_UNSUPPORTED`。要开放写能力必须先在 `kore` 仓走 ADR 扩形状表（ADR-0022 复审条件
第 1 条原文即写明「出现 `systemctl restart` 的真实消费者 → 重评」），**不在本卡写域**。

读路径已实测可用（本机 uid=1000）：

```text
systemctl list-units --type=service --all --output=json → exit 0
systemctl show ssh.service -p ...                        → exit 0
journalctl -u ssh.service -n 2                           → exit 0
```

## 危险操作保护

- **unit 名白名单**：`^[a-zA-Z0-9:_.@-]+\.(service|timer|socket)$`、≤256 字符；拒绝 glob/路径/空白/`..`/`$()`/反引号/管道/换行/选项注入。
- **危险单元名单**：`kore.service`（面板自身）、`systemd-*`/`dbus*`/`polkit` 前缀族、`ssh`/`sshd`、`nginx`/`mysql`/`mariadb`/`postgresql`/`redis`、`docker`/`containerd`、`NetworkManager`/`networking`、`cron`/`crond`；模板实例按基础名再判（防 `getty@` 绕过）。
- **两级确认**：前端实现「确认意图 → 关键服务输入单元名」二次确认对话框；写按钮统一**禁用 + 原因**，不让用户白点。真正的安全边界是写动作本就不存在。
- **参数白名单**：`since` 只接受 5 个固定值、`limit` 有上限、`filter` 只接受 4 个值；命令 argv 直传不经 shell、固定绝对路径候选不读 PATH。

## 测试 / 退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...`（GOWORK=off） | 0 | — |
| `go test -timeout 200s ./...` | 0 | 4 包 ok（main / svcop / boundary / fault） |
| `KORE_REAL_FAULT=1 go test ./tests/fault/...` | 0 | 四类真实：kill -9（SIGKILL 退出 137）/ 超时（ctx deadline）/ 磁盘满（/dev/full 真实 ENOSPC）/ cgroup（systemd user scope MemoryMax=32M 真实内核 OOM） |
| `make build` | 0 | 产出 `bin/service`（3.4 MiB 静态） |
| `make dist` ×2 | 0 | sha 一致（见下） |
| kore `go build ./...` | 0 | — |
| kore `go vet ./...` | 0 | — |
| kore `go test ./internal/core/httpapi/...` | 0 | ok 19.3s |
| kore `make frontend` | 0 | 首屏 gzip 87953 字节 ≤ 307200 |
| `ui-shot` 双端 | 0 | 截图 + `file` 实测宽高（见下） |

### 测试断言覆盖（不是只看 go test 绿）

- `TestWriteVerbsRejected`（main）：7 个写动词逐一断言 `E_UNSUPPORTED` + `available=false` + 非空 hint，**绝不允许伪成功**。
- `TestUnitNameInjectionMatrix`（boundary）：12 种注入形态（glob/命令拼接/`$()`/反引号/路径穿越/选项注入等）逐一拒绝。
- `TestPermissionUnavailableIsStructured`（boundary）：无 systemctl 时 `available=false` + 非空 reason/hint，不返回空列表冒充。
- `TestResourceExhaustionLogLimit`（boundary）：日志行数上限挡住（资源耗尽类）。
- `TestCgroupMemoryLimit`（fault）：32M 上限下分配 256M 真实触发内核 OOM。
- DOM 验收（真实浏览器）：10 行渲染、只读口径条、写按钮全禁用（`enabledWriteButtons=0`）、触摸目标 44.0px、详情抽屉 + 受保护提示 + PID 字段。

## dist sha

```
64c8bf3853d9c02607fb7530b56ce9e835d34c79ddb6cb13cb5d0bfe85a3ee2c  dist/service-0.1.0.tar.gz
```

连续两次 `make dist` sha 一致；`info.json.size_bytes=1490979`（包体实际 1490980，收敛 ≤2 字节）。

## 截图（G-28 双端）

| 文件 | 实测 | 场景 |
| --- | --- | --- |
| `.agents/verify/screenshots/service-desktop-01.png` | 1440×1148 full-page | PC 服务列表（状态色标 + 只读口径条 + 写按钮禁用） |
| `.agents/verify/screenshots/service-mobile-01.png` | 390×844 | 手机服务列表（表格转卡片 + 触摸目标 ≥44px） |

截图用 `--mock` 桩 7 段只读响应（隔离实例全新 state 默认无已装插件，真实数据下该页空态，无法
呈现列表/详情）。**mock 数据如实声明**，非设计稿、非同图缩放；`file` 实测宽高已核对。首登引导
backdrop 在 DOM 验收脚本里被移除（`shot.mjs` 官方路径已处理登录门，本脚本只补 DOM 断言）。

## 产品自评三问（G-28）

1. **本页解决什么用户问题**：让运维一眼看到宿主 systemd 服务「谁在跑、谁自启、谁失败了、最近
   日志是什么、配置从哪来」，并明确告知哪些关键服务不可随便停——对标宝塔/1Panel 的「软件商店 +
   服务管理 + 开机自启」三件套里的「服务管理」。
2. **与宝塔/1Panel 同类功能的差距**：**写能力缺失**是本页最大差距——宝塔/1Panel 以 root 跑面板、
   点按钮就能启停；kore 走「插件低权 + 内核代理」，而内核 `systemctl` 形状表尚未开放写动词，
   所以本页是**只读视图**。列表/详情/日志/配置/开机自启总览/保护名单这些读面已对齐，启停/自启开关
   待内核扩形状表后补。这是架构取舍（安全优先），不是实现偷懒。
3. **当前「可用」还是「占位」**：**读能力可用，写能力是诚实的占位**——读面真实调用 systemd 并已
   实测，写按钮是禁用态 + 显式原因 + 二次确认对话框（为未来通道开放预留交互），绝不把「没执行」
   渲染成「已执行」。

## 主壳接线

- `web/service.js`（874 行，懒加载模块，gzip 12258 字节，不进首屏六件套）。
- `web/app.js`：`SHELL_VIEWS` 加 `service` 条目；`HUB_DEFS` 的「监控」hub 加第 5 个 tab `service`。
- `web/embed.go`：doc 注释 + `go:embed` 列表加 `dist/service.js`。
- `Makefile`：`WEB_SRC_FILES` 加 `service.js`。
- `web/i18n/zh-CN.js` + `en-US.js`：`nav.service` 词条。

## 残余（诚实披露）

1. **写能力缺失**：见上，属权限模型直接后果，UI 已显式说明。
2. **内存读数精度**：`MemoryCurrent` 对部分单元回报 `[not set]`，返回 `-1`（UI 显示「—」）。
3. **日志行数**：详情页 `log_lines` 是最近 24h 统计（上限 1 万行），非全量。
4. **模板单元自启**：`list-unit-files` 报模板本身状态，未做实例级展开。
5. **cgroup 真实注入**：无 cgroup v2 委派时 skip（已显式声明复现条件，不伪装通过）。

## 写域核对

- 新建 `kore-plugin-service/**`（完整插件仓，未 push）。
- `kore/internal/core/httpapi/`：**本卡未改动**（服务管理走插件 invoke 通道，无内核端点，故 server.go
  注册 0 行、CORE.md 端点计数不变——特此说明，避免误判「接线遗漏」）。
- `kore/web/{service.js,app.js,embed.go}`、`kore/Makefile`、`kore/web/i18n/{zh-CN,en-US}.js`、
  `kore/.agents/verify/{svc-plugin.md,screenshots}`。
- 共享文件（`Makefile`/`app.js`/`i18n`）上存在另一 agent 的 `sysconfig` 未提交改动，本卡用临时索引
  只提交自己的 hunk（G-12 §3 文件共享走 `GIT_INDEX_FILE`），未夹带他人改动。

## commit sha

| 仓库 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-service` | `ba26160b4bf49333e307665ad24d9aaddd4f4605` | 插件仓首个提交（45 文件：实现 + 测试 + OSS 九件套 + CI + 文档） |
| `kore` | `7814c745d0d482c95e85f617169ec4282817b71d` | 主壳 `web/service.js` + 验收报告 + G-28 双端截图 |

**并发事故留痕（G-12 §3）**：本卡对 `Makefile` / `web/app.js` / `web/embed.go` /
`web/i18n/{zh-CN,en-US}.js` 的改动被 `[agent:sys-plugin]` 的 `1a3d1fe`（一条 sysconfig 提交）
连带带入——共享工作树里他人 `git commit` 卷走了本卡暂存内容（AGENTS.md §3 记载的竞态）。
按规矩**不改写历史**（禁 amend/reset），以上述提交为准；内容已逐项核对正确
（`git show HEAD:web/embed.go | grep -c service.js` = 2，`dist/service.js` 可由
`make web-dist` 从已提交的 `WEB_SRC_FILES` 生成）。

**P0 修复留痕**：`1a3d1fe` 带入了 `embed.go` 对 `dist/service.js` 的引用，但 `web/service.js`
当时仍是未跟踪文件——干净检出会因 `//go:embed` 缺文件而编译失败。已由本卡补交
`web/service.js` 修复，并以 `git archive HEAD` 干净树验证 `go build ./...` exit 0。
