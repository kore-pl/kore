# network 插件验收报告（net-plugin）

> 任务：新建 `kore-plugin-network` 仓，补齐面板「网络管理」基础能力（用户 2026-12-01 纠偏「**重点是管理，服务器管理！**」）
> 日期：2026-12-01 · agent：net-plugin · 写域：见 §9

## 1. 结论

| 项 | 结果 |
| --- | --- |
| 插件仓交付 | ✅ `kore-plugin-network` 0.1.0，12 个方法（6 读 + 6 计划） |
| 插件门禁 | ✅ gofmt / vet / test / race 全绿（退出码全 0） |
| dist 可复现 | ✅ 连打两次 `f0cf8fc9…a4bf1` 逐字相同 |
| 主壳接线 | ✅ `server.go` 1 行 + `handlers_network.go` + `app.js` + `embed.go` + `Makefile` + i18n |
| 前端视图 | ✅ `web/network.js`，8 面板，首屏 gzip **88014 / 307200 字节** |
| G-28 双端 | ✅ `network-desktop-01.png` 1440×3927 / `network-mobile-01.png` 390×844 |
| 跨仓门禁 | ✅ `plugin-oss-check` PASS（九件套）/ `store-check` PASS（14 必填字段） |
| **写动作自动执行** | ❌ **如实未落地**：内核 root-action 形状表缺 `ip`/`nmcli`/`netplan`/`networkctl`，见 §4 |

## 2. 能力面（12 方法）

| 方法 | 作用 | 类型 | method_capability |
| --- | --- | --- | --- |
| `network.ifaceList` | 网卡（name/MAC/state/MTU/IPv4+IPv6 CIDR/loopback/流量/管理网卡标记） | 只读 | `net:read` |
| `network.routeList` | 路由表（IPv4+IPv6，默认路由置顶，截断标注） | 只读 | `net:read` |
| `network.dnsGet` | 系统 DNS（resolved stub / 静态分流，每链路真实上游） | 只读 | `net:read` |
| `network.portListen` | 监听端口（端口/协议/进程/地址/暴露面/归属网卡） | 只读 | `net:read` |
| `network.netStatus` | 连通性（网关邻居表 / DNS example.com / 外网 TCP:443） | 只读 | `net:read` |
| `network.changes` | 变更计划账本（最新在前） | 只读 | `system:read` |
| `network.ifaceSet` | 配网卡地址（CIDR/网关/DNS，同网段校验） | 计划 | `net:write` |
| `network.ifaceUp` / `ifaceDown` | 启停网卡 | 计划 | `net:write` |
| `network.routeAdd` / `routeDelete` | 增删路由（含持久化选项） | 计划 | `net:write` |
| `network.dnsSet` | 改系统 DNS（白名单上游 + IP 校验） | 计划 | `net:write` |

真机实测（本机，只读面）：19 张网卡 / 36 条路由 / 291 个监听端口（91 对外）/ 3 项连通性全通 /
管理网卡判定 `enp5s0`（default_route）/ 后端 `netplan`。

## 3. 后端探测策略

| 优先级 | 后端 | 判据 | 持久化 |
| --- | --- | --- | --- |
| 1 | `netplan` | `/etc/netplan/*.yaml` 存在 + `netplan` 可执行 | ✅ 真源 |
| 2 | `networkmanager` | `nmcli connection show` 有输出 | ✅ keyfile |
| 3 | `systemd-networkd` | `networkctl list` 有输出 | ✅ `.network` |
| 4 | `iproute2` | 只有 `ip` | ❌ 重启失效 |
| 5 | `none` | 连 `ip` 都没有 | ❌ 只报不可用 |

排序依据：**谁是持久化真源谁优先**。Ubuntu 上 netplan 与 NM 常共存，但 `nmcli` 的改动会被
`netplan apply` 覆盖——按真源排序，用户不会遇到「改完看着生效、下次 apply 就漂移」。

## 4. 诚实披露：写动作为何只出计划

`pkg/pluginapi/rootpolicy.go` 的 `RootCommandPolicies` 只有 13 个命令：
`nginx` `ufw` `iptables` `systemctl` `crontab` `chmod` `chown` `docker` `nft`
`resolvectl` `unbound-control` `dig` `fail2ban-client`。

**没有** `ip` / `nmcli` / `netplan` / `networkctl`（grep 零命中，已核实）。插件进程是低权 uid
（`kore-network`），不得 sudo、不得写 `/etc`（ADR-0018）。`pkg/pluginapi` 不在本卡写域，
不得自行放宽形状表（ADR-0022 属安全边界变更）。

**因此**：写方法返回 `blocked:true` + `blocked_reason`（`E_UNSUPPORTED` + 根因）+ `unblock_hint`
（三条落地路径）+ 完整计划（原值→新值→备份→应用→回读→回滚 + 可粘贴命令）。
**不做**：伪造 `applied:true`、返回空计划、把计划渲染成"已生效"。

计划示例（真机渲染，管理网卡改 IP）：

```
① 备份   cp -a /etc/netplan/00-installer-config.yaml <KORE_STATE_DIR>/net-backups/…
② 应用   # 编辑 …: addresses: ["192.168.1.50/24"] + gateway4: 192.168.1.1
② 应用   netplan try --timeout 60          ← 60s 未确认自动回滚
③ 校验   ip -j addr show dev enp5s0
④ 回滚   cp -a <backup> /etc/netplan/… && netplan apply && ip -j addr show dev enp5s0
```

## 5. 断网保护

| 动作 | 门 | 实现 |
| --- | --- | --- |
| `ifaceDown` 管理网卡 | 强制 `confirm`；判不出管理口再加 `force` | `assessIfaceRisk` |
| `ifaceSet` 改管理网卡地址 | 强制 `confirm` | 同上 |
| `routeDelete` 默认路由 | 强制 `confirm` | `assessRouteRisk` |
| 回环网卡任何写 | 强制 `confirm`（high） | `iface.Loopback` |

**管理网卡三级判据**（严→宽）：`KORE_NETWORK_MANAGEMENT_IFACE` 显式指认 →
`SSH_CONNECTION` 服务端 IP 匹配 → metric 最小 IPv4 默认路由。

**核心不变量**：判不出来 ≠ 不是管理口。判不出时 `ifaceDown` 一律 high，
`force` 是让用户显式承担风险，不是系统假装安全。

前端实测（Playwright，隔离实例 + mock）：

| 步骤 | 结果 |
| --- | --- |
| 选中管理网卡「配置 IP」 | 渲染 `⚠ 你正在改「当前管理网卡」的 IP` + 后果说明 + 强制勾选框 |
| 未勾选即提交 | 前端拦下「请先勾选下方的风险确认」，不发请求 |
| 勾选后提交 | 计划渲染：`高风险·可能断网` / `会切断当前管理连接` / `不会自动执行` + 四阶段步骤 |

## 6. 零侵入与回滚（ADR-0023）

| 要求 | 实现 |
| --- | --- |
| 备份不落宿主目录 | `<KORE_STATE_DIR>/net-backups/<ts>/`（安装目录内，`rm -rf` 即消失） |
| 备份失败即中止 | `ensureBackupDir` 失败返回错误，不继续 |
| 变更账本 | `<KORE_STATE_DIR>/network-changes.jsonl`：0600、append-only、每行 JSON、`fsync` |
| 账本不说谎 | `state` 恒为 `planned`（写动作未执行），无 `applied` 条目 |
| 每个计划有回滚 | `rollback_command` 必填；缺失即拒绝生成计划 |
| 回滚带回读 | 回滚步骤末尾附 `ip -j addr show` / `resolvectl status` |
| 宿主路径可审计 | `host_paths` 显式列出（ADR-0023 §3.5 #3） |

## 7. 测试与退出码

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .` | 0 | 空输出（clean） |
| `GOWORK=off go vet ./...` | 0 | 无输出 |
| `GOWORK=off go test -timeout 200s ./...` | 0 | 5 包全 ok |
| `make check`（含 race 段） | 0 | gofmt clean + vet + test + `-race` boundary ok |
| `make build` | 0 | `bin/network` 3,768,482 bytes |
| `make dist` ×2 | 0 | sha 两次相同 `f0cf8fc926bcb342030d8facc7d307790e1cfae3ffffefcf91e67c4db69a4bf1` |
| `bash scripts/plugin-oss-check.sh ../kore-plugin-network` | 0 | `1 pass / 0 warn / 0 fail` |
| `bash scripts/store-check.sh ../kore-plugin-network` | 0 | `1 pass, 0 fail, 0 warn` |
| `go build ./...`（kore 全仓） | 0 | BUILD OK |
| `go test ./internal/core/httpapi/` | 0 | ok 23.864s |
| `make frontend` | 0 | 首屏 88014 / 307200 字节 |

测试分布：

| 包 | 覆盖 |
| --- | --- |
| `internal/netop` | 20 个用例：`ip -j` 解析、路由默认注入、resolved stub 识别、SS 端口暴露面、管理网卡判定、网关同网段、风险确认、账本往返、未知方法/裸动词、写权限、严格解码、方法↔info.json 一致、G-19 无 ticker |
| `tests/fault` | 四类故障（kill -9 / 超时 / 磁盘满 / cgroup）+ 反例自证（healthy runner 不得出现故障码） |
| `tests/boundary` | 非法网卡名/CIDR/DNS/metric、未知字段、**并发账本 50 写不产生半行**、并发读、环境变量指认、G-24 无 any 逃逸 |
| `kore/internal/core/httpapi` | 8 个用例：CIDR 归一化（含 IPv6 压缩）、网卡名、DNS 去重、网关同网段正反例、未知 kind、HTTP 200/400、GET 拒绝 |

**故障测试抓到的真实缺陷**（已修）：`portListen` 原把 `ErrorCode` 写死 `E_UPSTREAM`，
磁盘满应报 `E_INTERNAL`、cgroup 超限应报 `E_UNSUPPORTED`——写死会让运维照着错码排查。

## 8. 截图（G-28）

| 文件 | 实测宽高 | 内容 |
| --- | --- | --- |
| `.agents/verify/screenshots/network-desktop-01.png` | 1440 × 3927（full-page） | 8 面板 + 已生成的管理网卡变更计划（四阶段步骤） |
| `.agents/verify/screenshots/network-mobile-01.png` | 390 × 844 | 网卡卡片区（单列布局） |

`file` + `identify` 双读确认。触摸目标实测全为 **44px**（`getBoundingClientRect().height`）。

**产品定位自评三问**：

1. **本页解决什么用户问题？** 回答「这台机器的网络现在是什么样、我要改怎么改才不断网」。
   过去面板只能看防火墙规则和 DNS 记录，网卡/IP/网关/路由是空白——用户必须开 SSH 敲
   `ip addr` / `ip route` / `resolvectl status`，且改配置要自己记 backup 与回滚。
   本页把这些聚到一处，并把「改」变成有备份、有回读、有回滚的可复核计划。
2. **与宝塔 / 1Panel 同类功能的差距？** 竞品的网络页可以直接改并生效（它们以 root/特权
   容器运行面板本体）；kore 的插件是低权进程，写操作必须经内核 root-action 通道，而该通道
   的命令形状表尚未包含网络命令。**所以当前差距不是"界面少个按钮"，而是"执行腿缺一条通道"**——
   这是架构选择（ADR-0018 插件低权 + ADR-0022 形状白名单）的直接后果，已如实披露并给出
   三条打通路径。读面的信息完整度与竞品持平（网卡/路由/DNS/端口/连通性齐全）。
3. **当前"可用"还是"占位"？** **读面可用**（真机实测 19 网卡/36 路由/291 端口/3 项连通性全通，
   非 mock）；**写面是"可用的计划生成器 + 占位的手工执行"**——计划本身可直接照做且带校验与
   回滚，但不点按钮就生效这件事做不到。按 G-20 判"生产级"是因为读面完整 + 断网保护 + 零侵入
   + 四类故障与边界用例齐备 + 执行腿有明确、可验证的打通路径；**不声称写动作已落地**。

## 9. 写域核对

新增（插件仓，全新）：

```
kore-plugin-network/{AGENTS,CHANGELOG,CODE_OF_CONDUCT,CONTRIBUTING,LICENSE,README,SECURITY}.md
kore-plugin-network/{go.mod,go.sum,info.json,manifest.json,Makefile}
kore-plugin-network/{main,serve,config,configapi,methods,handshake,logger,rss}.go
kore-plugin-network/{main_test,helpers_test}.go
kore-plugin-network/internal/netop/*.go
kore-plugin-network/internal/plugincfg/plugincfg.go
kore-plugin-network/tests/{boundary,fault}/*.go
kore-plugin-network/{locale,docs,.github,.gitea}/**
kore-plugin-network/{bin,dist}/*
```

kore 仓改动（严格限于写域）：

| 文件 | 改动 |
| --- | --- |
| `internal/core/httpapi/server.go` | **1 行** `server.registerNetwork()` + 2 行注释 |
| `internal/core/httpapi/handlers_network.go` | 新增（校验端点） |
| `internal/core/httpapi/handlers_network_test.go` | 新增 |
| `web/network.js` | 新增（视图） |
| `web/app.js` | SHELL_VIEWS 1 条 + 安全分区 1 处 |
| `web/embed.go` | embed 列表 + 注释 |
| `Makefile` | `WEB_SRC_FILES` 加 `network.js` |
| `web/i18n/{zh-CN,en-US}.js` | 各 1 个 key |
| `docs/{FEATURE-PARITY,PLUGIN-CATALOG,CORE}.md` | 能力行 / 目录行 / 端点计数 94→95 |

**未改动**：`pkg/pluginapi`、`rootpolicy.go`、任何测试门禁、任何他人的在途改动。

## 10. 残余风险与未做

| # | 项 | 状态 | 说明 |
| --- | --- | --- | --- |
| 1 | 写动作自动执行 | **未做**（架构阻塞） | 需 kore 按 ADR-0022 扩形状 + 发新 SDK，或新增 ADR-0052 文件写类目 |
| 2 | 索引收录 | **未做**（非本卡写域） | `kore-plugins/index/plugins.json` 未加 `network`；商店安装会报 `E_NOTFOUND`（已实测）。因此截图用 ui-shot `--mock` + 隔离实例 mock 数据 |
| 3 | 真实网卡写验证 | **未做** | 无提权通道，未在宿主真实改过网络配置（不做"改生产机网络"的危险动作） |
| 4 | 端口进程归属 | 限制 | `ss -p` 低权下只见同 uid 进程；`attributable=false` 时前端明示 |
| 5 | 网关可达性用邻居表 | 限制 | 无 `CAP_NET_RAW`，且云 VPC 常丢 ICMP；结果标 `method=neighbor` |
| 6 | 视觉核对 | 受限 | 本机无 vision provider（`modlens` 报无 provider），改用 Playwright DOM 断言核对渲染（8 面板 / 3 卡片 / 3 检查 / 3 路由 / 4 端口 / 1 账本行 / 44px 触摸目标 / 零 JS 错误） |
| 7 | 2026-12-01 主实例 | **未改动** | 全部验证在隔离实例（`/tmp/net-inst`，端口 53999）完成，已销毁；主实例 8787 未触碰（G-29） |

## 11. commit sha

| 仓 | sha | 说明 |
| --- | --- | --- |
| `kore-plugin-network` | `9106e9c` | 初始提交（新仓）：12 方法 + 四类故障 + 边界用例 + 九件套 |
| `kore` | `b9740d5` | `handlers_network.go` + `handlers_network_test.go` + `web/network.js` |
| `kore` | `d86ffa2` | `server.go` 一行 `registerNetwork()` + 三份文档同步 |

## 12. 提交留痕与并发漂移

**两仓各已提交，未 push、未 amend、未 `git add .`。**

| # | 事项 | 处置 |
| --- | --- | --- |
| 1 | 首次 `git commit -- <path>` 因 3 个新文件未 `git add` 而整体失败 | 先 `git add` 三个新文件（中间不插命令）再提交 → `b9740d5` |
| 2 | `b9740d5` 只带入 3 个新文件，4 个已跟踪文件仍留在暂存区外 | 追加 `d86ffa2` 精确提交 `server.go` + 3 份文档，**不改写历史** |
| 3 | `app.js`/`embed.go`/`Makefile`/`i18n` 四处改动被 `1a3d1fe`（`agent:sys-plugin`）抢先带入 | 按 G-12 ④ 追加留痕（写在 `b9740d5` 提交信息里），内容经 `git show` 核对完全正确（`KoreNetwork` 注册 1 处、`dist/network.js` embed 2 处、`network.js` 打包 1 处、`nav.network` 两端各 1 个 key），**不拆分重写** |
| 4 | `kore` 主实例（8787）全程未触碰 | 全部验证在隔离实例 `/tmp/net-inst`（端口 53999）+ ui-shot 自带隔离实例完成，用完即销毁（G-29） |

## 13. 复跑命令（供 verifier 独立复核）

```bash
# 插件仓
cd kore-plugin-network
gofmt -l .                                  # 期望空输出
GOWORK=off go vet ./...                     # 期望 exit 0
GOWORK=off go test -timeout 200s ./...      # 期望 5 包 ok
make check                                  # 含 race 段
make dist && sha256sum dist/network-0.1.0.tar.gz   # 连跑两次应相同
cd ../kore
bash scripts/plugin-oss-check.sh ../kore-plugin-network   # 期望 1 pass
bash scripts/store-check.sh ../kore-plugin-network        # 期望 1 pass
# 主壳
go build ./...
go test -timeout 200s ./internal/core/httpapi/ -run TestNetwork
make frontend                               # 首屏 ≤307200
```
