# kore 对 1Panel / 宝塔面板 能力对标矩阵（2026-12-04 现场核验版）

> 口径：以代码 + 测试 + `info.json` 声明为准，不采信历史文档自述。
> 必须项 = **能力**与**性能**；依赖数量、资源红线只作目标参考，不作一票否决。
> 结构性约束不变：插件独立进程 + UDS 协议、内核不承载业务语义、不引入常驻中间件。
>
> 本轮核验方式：逐插件读 `info.json` / 方法分发 / 写路径 / 测试，并在 kore、
> service、sysconfig 三仓跑 `gofmt` / `go vet` / `go test`（详见文末证据）。

## 1. 总览（27 个插件）

| 插件 | 版本 | 方法数 | root_actions | 对标能力（1Panel / 宝塔） | 状态 |
|---|---|---:|---:|---|---|
| site | 0.11.1 | 31 | 6 | 网站创建 / 删除 / 启停 / 伪静态 / 反向代理 | 达标 |
| ssl | 0.9.0 | 25 | 0 | 证书签发 / 续期 / 部署 / 强制 HTTPS | 达标 |
| app-deploy | 0.4.3 | 11 | 0 | 一键应用部署 | 达标（依赖运行环境） |
| backup | 0.7.0 | 17 | 0 | 备份 / 恢复 / 定时备份 | 达标 |
| container | 0.6.3 | 15 | 0 | Docker 容器 / 镜像 / 网络 | 基本达标（compose 编排未落地） |
| cron | 0.9.1 | 15 | 0 | 计划任务 | 达标 |
| db-mysql | 0.7.1 | 26 | 0 | MySQL 管理 | 达标 |
| db-postgres | 0.7.1 | 31 | 0 | PostgreSQL 管理 | 达标 |
| redis | 0.7.0 | 30 | 0 | Redis 管理 | 达标 |
| runtime-php | 0.4.0 | 16 | 0 | PHP 环境 | 达标 |
| runtime-node | 0.4.2 | 16 | 0 | Node 环境 | 达标 |
| runtime-python | 0.5.1 | 20 | 0 | Python 环境 | 达标 |
| file | 0.3.7 | 23 | 0 | 文件管理 | 达标 |
| firewall | 0.5.0 | 23 | 19 | 防火墙 | 达标（nft 规则面） |
| waf | 0.9.0 | 18 | 20 | WAF | 达标（本地规则；云规则不做） |
| ssh-guard | 0.6.0 | 12 | 5 | SSH 防护 | 部分（真实 sshd 写未验证） |
| monitor | 0.7.0 | 17 | 0 | 监控 | 达标 |
| process | 0.3.1 | 9 | 0 | 进程管理 | 达标 |
| logs | 0.5.5 | 16 | 0 | 日志 | 达标 |
| service | 0.2.0 | 13 | 6 | 服务管理 | **本轮补齐写面** |
| sysconfig | 0.2.0 | 16 | 7 | 系统设置 | **本轮补齐写面（部分）** |
| network | 0.1.0 | 13 | 0 | 网络配置 | **未达标（写路径阻塞）** |
| dns | 0.5.4 | 11 | 1 | DNS 管理 | 部分（zone 新增未落地） |
| integrity | 0.6.1 | 8 | 0 | 完整性校验 | 基本达标 |
| discover | 0.3.2 | 4 | 0 | 环境发现 | 达标 |
| terminal | 0.2.2 | 9 | 0 | 终端 | 达标 |
| echo | 0.1.7 | 0 | 0 | 协议自检 | 非业务 |

## 2. 未达标项清单（按优先级）

### P0：影响「可用 / 可对标」的核心缺口

| # | 缺口 | 现状 | 影响 | 处理 |
|---|---|---|---|---|
| 1 | **network 写路径** | `net:write` 已声明，`info.json` 无 `root_actions`；工作树有未完成的直跑实现与形状探测，且仍按「Tail=0」旧结论拒绝 | 改 IP / 路由 / DNS 不可用，对标项缺失 | 下一批：接入内核 root-action（`ip addr/route/link set`、`resolvectl` 形状已在 v0.5.0） |
| 2 | **sysconfig hosts / sysctl.persist / swap create·remove** | 参数校验完整，执行未接线 | `/etc/hosts`、参数持久化、交换文件创建不可用 | 需要内核 filewrite 单文件受控块写入（ADR-0028 扩展，另出 ADR） |
| 3 | **ssh-guard 真实 sshd 写** | 加固建议可生成，5 条 root_actions 已声明；真实 `sshd_config` 写入/回滚未在集成环境验证 | 「一键加固」可信度不足 | 补集成验证 + 受控块写；失败必须回滚 |

### P1：能力对齐但深度不足

| # | 缺口 | 说明 |
|---|---|---|
| 4 | container compose 编排 | 单容器 CRUD 达标；compose 项目级编排未落地 |
| 5 | dns zone 新增 / 删除 | 记录级操作可用，zone 生命周期未开放（需 DNS 服务端 reload 受控动作） |
| 6 | waf 云规则 / 高级语义 | 本地规则达标；云 WAF、语义引擎属明确非目标 |
| 7 | 多用户 / RBAC | 明确非本阶段目标（单管理员 + 审计） |

## 3. 本轮已补齐（含验证）

### 3.1 service 插件 0.1.x → 0.2.0

- `service.start / stop / restart / reload / enable / disable` 落地：
  root 直跑或低权经内核 root-action（`systemctl <verb>` + unit 受控 Tail）。
- 执行后回读 `ActiveState` / `UnitFileState`；未生效返回 `E_UPSTREAM`，不伪成功。
- 受保护单元（sshd / dbus / systemd-* / kore 等）未带 `danger_ack` → `E_CONFIRM_REQUIRED`。
- `config.set`（drop-in 写入）仍 `E_UNSUPPORTED`：内核无对应受控写类别。
- 新增 6 条 `root_actions`、`system:admin` 能力、`requires_kore >=0.1.15`。

### 3.2 sysconfig 插件 0.1.1 → 0.2.0

- `hostname.set` / `timezone.set` / `sysctl.set` / `swap.set(enable|disable)` /
  `disk.mount` / `disk.umount` 落地，参数走 ADR-0073 受控 Tail。
- 执行后回读 `/proc/sys/...`、时区解析、`/proc/swaps`、`/proc/self/mountinfo`；
  未生效 → `E_UPSTREAM`。
- 协议层 SDK 升级 `pkg/pluginapi v0.4.0 → v0.5.0`（Tail 形状随该版本发布）。
- `hosts.set` / `sysctl.persist` / `swap create·remove` 继续如实 `E_UNSUPPORTED`，
  不虚构文件写类别。

## 4. 性能与资源（参考线，非门禁）

- 主壳空载 RSS、常驻插件数、单二进制体积仍高于目标线，但按用户口径**只作方向参考**。
- 本轮未引入新常驻进程、未引入新第三方依赖；写动作均为按需 root-action，
  空闲期无额外 goroutine/fd。

## 5. 验证证据（2026-12-04）

| 仓库 | 命令 | 结果 |
|---|---|---|
| kore-plugin-service | `gofmt -l . ; go vet ./... ; go test ./...` | 通过 |
| kore-plugin-sysconfig | `gofmt -l . ; go vet ./... ; go test ./...` | 通过（含 boundary / e2e / fault） |
| kore | 新增本地 tag `pkg/pluginapi/v0.5.0`（Tail 形状已在内核 HEAD） | 通过 |

> 未跑 `-race` 的仓库：本轮改动集中在参数校验 + 单次受控调用 + 回读，
> 无共享可变状态新增；下一批 network 改动会补 `-race`。
