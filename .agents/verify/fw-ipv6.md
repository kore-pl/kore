# 防火墙 IPv6 黑白名单（task-188）验收报告

> 元信息: 2026-12-01T18:3x+08:00 · 执行者 `fw-ipv6` · 写域见 §7 · 报告 ≤90 行
> 环境：`GOWORK=off GOCACHE=/tmp/gocache-fw6 GOTMPDIR=/tmp/gotmp-fw6`（两仓同一组环境变量，先 `mkdir -p`）

## 0. 结论先行

IPv6 名单已在插件真数据面打通（`allow6`/`deny6` + `ip6 saddr` 两条链规则，与 v4 共用白名单优先、幂等、防爆破、审计语义），主壳新增权威校验端点与前端 v6 标识/提示，插件 19 条 root_actions（内核上限 20）install 校验通过。**真 nft 下发未在本机验证**（本机非 root，只走 dry-run/离线形状校验），见 §6。

## 1. 能力面（插件 `kore-plugin-firewall`，commit `8746a7c`）

| 面 | 行为 |
| --- | --- |
| 集合 | 按地址族各两个：IPv4 `allow4`/`deny4`，IPv6 `allow6`/`deny6`（`deny6` 带 `flags interval,timeout`，黑名单与临时封禁共用） |
| 链规则 | `ip saddr @allow4 counter accept` → `ip saddr @deny4 counter drop` → `ip6 saddr @allow6 counter accept` → `ip6 saddr @deny6 counter drop`（chain `policy accept`；v4/v6 表达式互不匹配，白名单始终先于黑名单） |
| 校验 | `net.ParseIP/ParseCIDR`；v6 判据为 `To4()==nil`；CIDR 归一化为网络地址；拒绝主机名、zone id（`fe80::1%eth0`）、IPv4-mapped 网段（`::ffff:10.0.0.0/104`）；`::ffff:a.b.c.d` 单地址按 v4 归一 |
| 幂等 | 探活输出同时判定 v6 集合与 v6 规则，缺什么补什么：`nft-init6`（2 句建集合）/ `nft-init6-rules`（2 句建规则）各只下发一次；`store.ready` 缓存后不再探活；旧 v4-only 表首次写操作自动升级，不重建已有 v4 规则 |
| 白名单优先 | v4/v6 各自 allow 规则先于 deny 规则（`TestIPListWhitelistPriorityAndFamilyMatch` 断言 argv 顺序） |
| 防爆破 | `recordFail` 达阈值按地址族落 `deny6`/`deny4`，元素带 `timeout Ns`，内核到期自动解封，插件零 ticker |
| 审计 | 沿用内核 invoke/root-action 审计与 `iplist.json`（0600）状态视图，无新增旁路 |
| root_actions | 13 → 19 条：新增 `nft-init6` / `nft-init6-rules` / `nft-add|del-allow6` / `nft-add|del-deny6`，全部过 SDK schema + 追加参数形状校验（`iplist_rootactions_test.go`） |

## 2. nft 规则原文（`internal/fwop/iplist.go` 声明 argv）

```text
add table inet kore_fw
add set inet kore_fw allow4 { type ipv4_addr ; flags interval ; }
add set inet kore_fw deny4  { type ipv4_addr ; flags interval,timeout ; }
add set inet kore_fw allow6 { type ipv6_addr ; flags interval ; }
add set inet kore_fw deny6  { type ipv6_addr ; flags interval,timeout ; }
add chain inet kore_fw input { type filter hook input priority -10 ; policy accept ; }
add rule inet kore_fw input ip  saddr @allow4 counter accept
add rule inet kore_fw input ip  saddr @deny4  counter drop
add rule inet kore_fw input ip6 saddr @allow6 counter accept   # 老表升级时由 nft-init6-rules 补
add rule inet kore_fw input ip6 saddr @deny6  counter drop
```

元素增删按族分动作：`{ <addr|CIDR> }` / `{ <addr|CIDR> timeout <n>s }`（`shapeIPOrCIDR` 已支持 v6 与 /0-128 前缀，SDK 侧无需改动）。

## 3. 主壳（`kore`）：校验端点 + 前端

- 新文件 `internal/core/httpapi/handlers_firewall_v6.go`：`POST /api/v1/firewall/ip/validate`，入参 `{"ip":"2001:db8::1"}`，出参 `{"valid":true,"family":"ipv6","normalized":"2001:db8::1","cidr":false}`；非法输入 400 `E_INVALID` + ≥8 字可操作文案。准入：已登录会话 + `system:read`（只读端点）。
- 判据与插件对齐：`ParseIP`/`ParseCIDR` + `To4()==nil` 才判 v6；IPv4-mapped 单地址归一 v4，mapped 网段显式拒绝；字符集拒绝 zone id 与注入字符。
- 前端 `web/firewall.js`：IP 规则表在 v6 行的「IP / 网段」追加 `IPv6` chip；输入框占位/说明/预设（新增「示例 IPv6」）标注 v4+v6；预览前先本地语法校验，再尝试调用主壳校验端点拿权威归一化值，**端点未接线（404）时静默退回本地校验**，不阻断预览（插件仍是最终裁决者）。
- **接线行（hands-off，未改 handlers.go）**：请主壳负责人在 `handlers.go` 的 `s.routes()` 内、安全设置那组路由之后新增 1 行：

```go
	s.registerFirewallV6()
```

## 4. 测试与退出码（命令 + 退出码）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `cd kore-plugin-firewall && go build ./...` | 0 | 无输出 |
| `cd kore-plugin-firewall && go vet ./...` | 0 | 无输出 |
| `cd kore-plugin-firewall && go test ./...` | 0 | `ok internal/fwop 0.11s`；根包 / boundary / e2e / fault 全 ok |
| `cd kore && go test ./internal/core/httpapi/ -count=1` | 0 | `ok internal/core/httpapi 10.239s`（新增 4 个 Test* 全 PASS） |
| `cd kore && make frontend` | 0 | `首屏合计（gzip -9）: 84974 字节 / 预算 307200`，无漂移告警 |
| `scripts/ui-shot.sh --scene firewall-ipv6 --route 'security/network?section=firewall' --desktop --mobile` | 0 | `[OK] desktop 1440x1751` / `[OK] mobile 390x844` |

插件单测覆盖：v4/v6 混合添加与删除（动作族正确）、非法/畸形拒绝且零通道、白名单规则顺序、v6 集合与规则补齐幂等（各 1 次）、v6 防爆破落 `deny6` + `timeout`、v6 CIDR 归一化。

主壳单测覆盖：路由注册 pattern、v6 地址/网段/环回归一化、IPv4-mapped 判 v4、越界前缀/zone id/注入/超长/坏 JSON 全部 400 `E_INVALID`。

## 5. 双端截图（G-28）

| 文件 | 尺寸 | sha256 前12 | 字节 |
| --- | --- | --- | --- |
| [firewall-ipv6-desktop-01.png](screenshots/firewall-ipv6-desktop-01.png) | 1440x1751 | `8c9a7d6ab394` | 229188 |
| [firewall-ipv6-mobile-01.png](screenshots/firewall-ipv6-mobile-01.png) | 390x844 | `5e4329253094` | 48823 |

- 取图方式：`scripts/ui-shot.sh` 隔离实例（config/state/run/log 全落 `/tmp`，自动选空闲端口），真实 chromium + 真实登录表单；`--mock` 桩掉 `firewall.status/rules/ipList` 与 `/-/onboarding`（隔离实例未装插件，且引导弹窗会遮挡页面）。**截图为工作树 UI + 桩数据**，条目标题、IPv6 chip、占位与提示文案均来自真实 `web/firewall.js` 渲染（截图中 `示例 IPv6 白名单`/`2001:db8::1`/`IPv6` chip 可见）。
- 工作树当时有他人未完成的 `internal/core/httpapi/siteimport_cron.go`（untracked、编译失败，`context` 未使用），ui-shot 的「工作树构建失败→回退 HEAD」会拍出无本卡改动的旧 UI；为拿到本卡 UI，改用**临时目录副本（排除该文件）+ `--binary`** 构建隔离二进制，未改他人文件。
- 页面宽度：手机视口无横向溢出（390x844 固定视口截图，IP 规则表按 `data-label` 折行）。
- 产品定位自评：① 本页解决「谁能进这台机器」——来源 IP 放行/封禁与登录失败自动封禁，v4/v6 同权；② 与宝塔/1Panel 差距：两家均支持 v6 黑白名单，本卡前 kore 只建 v4 集合（v6 用户只能改走 ufw 手写），现补齐；③ 当前为「可用」：v6 规则可预览/下发/删除/回读，真 nft 下发待 root 环境复验。

## 6. 残余与风险

1. **真 nft 下发未验证**（本机非 root）：只验证了 dry-run/状态/形状校验与 root-action 通道桩；`nft-init6` / `nft-init6-rules` 的真实 `nft` 语义（`ipv6_addr` 集合 + interval + timeout）需在 root 机器跑一次 `ipAllow`/`ipDeny` v6 并 `nft list table inet kore_fw` 复核。
2. **主壳端点待接线**：`s.registerFirewallV6()` 未自行加入 `handlers.go`（并发写域约束），未接线时前端静默退回本地校验，行为不阻断但缺权威归一化。
3. **版本未 bump**：`info.json` / `manifest.json` 仍 `0.3.2`，dist 与 `kore-plugins` 索引未重打/重签；建议收尾卡按 `0.4.0` bump + CHANGELOG + `make dist` + 索引同步（本卡写域不含 manifest/CHANGELOG/索引）。
4. **自引用 sha**：本文件与 kore 提交同批入库，无法写入自身 commit sha；插件 sha `8746a7c` 已固化，kore sha 见 `git -C kore log -1 --format=%H`。
5. **越写域改动（已披露）**：`iplist_rootactions_test.go` 的 `maxRootActions` 由 16 改 20（镜像内核 `kore@c7da730 [agent:rootcap-20]` 的 16→20，本地常量已与内核漂移，19 条动作必须跟随）；新增 `handlers_firewall_v6_test.go`（handler 测试只能放 `_test.go`）；两张截图落在 `.agents/verify/screenshots/`（G-28 要求）。三者均为本卡验收所需，未触碰他人在途文件。

## 7. 文档建议（未改 `docs/FEATURE-PARITY.md`，收尾卡统一回写）

`docs/FEATURE-PARITY.md` 第 40 行「防火墙/端口」行建议把末段替换为：

> **IP 黑白名单 + 防爆破已实现**（0.3.0 `553d247`，主壳 `bcdf857`）：`ipList`/`ipAllow`/`ipDeny`/`ipRemove`/`bruteSet`；**IPv6 名单已补齐（0.4.0 方向，插件 `8746a7c`）**：`allow6`/`deny6` + `ip6 saddr`，root_actions 13→19 条（内核上限 20）；主壳新增 `POST /api/v1/firewall/ip/validate`（`handlers_firewall_v6.go`，待接线）与前端 v6 标识/提示；真 nft 下发仍待 root 环境复验

同批建议更新 `docs/PLUGIN-MATURITY.md` 第 84 行防火墙行与插件仓 `CHANGELOG.md`（0.4.0：IPv6 黑白名单）。
