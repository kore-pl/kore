# fw-040-dist · task-191 发布侧验收（kore-plugin-firewall 0.3.2 → 0.4.0）

- 执行 agent：`fw-040-dist`（发布侧）
- 执行时间：2026-12-01（Asia/Shanghai）
- 仓库：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-firewall`（分支 `main`）
- 前置提交：`8746a7c` `[agent:fw-ipv6] feat(iplist): IPv6 黑/白名单（allow6/deny6 + ip6 saddr，root_actions 19 条）`

## 1. 版本变更

| 文件 | 字段 | 变更前 | 变更后 |
| --- | --- | --- | --- |
| `info.json` | `version` | `0.3.2` | `0.4.0` |
| `info.json` | `size_bytes` | `2883884` | `2886343`（`make dist` 从包内回填） |
| `manifest.json` | `version` | `0.3.2` | `0.4.0` |

- bump 依据：新增 IPv6 黑白名单（新功能）→ semver **minor** `0.3.2 → 0.4.0`。
- 版本一致性：`make dist` 内置校验（`id/version/protocol/requires_kore/capabilities` 五项 `manifest.json` 与 `info.json` 必须一致）通过。
- 未变项（核对过，非遗漏）：`root_actions` 仍为 **19** 条（前置提交已由 13 → 19，本卡不新增动作）；`method_capabilities` 仍为 **15** 条（IPv6 复用既有 `ipList/ipAllow/ipDeny/ipRemove/recordFail`，无新方法）。

## 2. CHANGELOG

`CHANGELOG.md` 顶部新增 `## 0.4.0 (2026-12-01)` 段，内容与实现对齐：

- `feat(iplist)`：IPv6 与 IPv4 同权（单地址 + CIDR），`allow6`/`deny6` 集合 + `ip6 saddr` 规则（v4 `ip saddr` 独立，两族互不误伤；`policy accept` 只丢命中包）。
- `feat(root-action)`：`root_actions` 13 → 19（新增 `nft-init6`、`nft-init6-rules`、`nft-add|del-allow6`、`nft-add|del-deny6`），未超内核协议上限 20；集合与规则拆两个动作，避免合批时单步已存在导致整批失败。
- `feat(upgrade)`：`nft-list` 探活同时判定 v4 表 + v6 集合/规则；0.3.x 的 v4-only 旧表首次写操作自动补 v6，不重建已有 v4 规则。
- `feat(validate)`：v6 归一化与非法规避（zone id、IPv4-mapped 网段、前缀越界）。
- `feat(main-shell)`：主壳只读端点 `POST /api/v1/firewall/ip/validate`（`kore` 仓 task-188），**并明确写出路由接线待主壳 owner 补齐**（不谎报已可用）。
- `test` 与 `边界（未验证项）` 两条显式标注真机 nft 下发未验证。

## 3. README 同步

- `发布产物`：`dist/firewall-0.3.2.tar.gz` → `dist/firewall-0.4.0.tar.gz`。
- `已知边界（0.4.0 方向）` → `已知边界（0.4.0 起）`（IPv6 同权已是既成能力，不再是 roadmap）。
- 新增「地址校验」条目：主壳 validate 端点 + 404 回退本地校验 + 插件写路径不依赖该端点。
- 保留 `0.3.x 建出的「只有 v4」旧表…` 表述（历史升级路径事实，不是当前版本号）。

## 4. 验收命令与退出码

环境：`mkdir -p /tmp/gocache-fwd /tmp/gotmp-fwd`，`GOWORK=off GOCACHE=/tmp/gocache-fwd GOTMPDIR=/tmp/gotmp-fwd`。

| # | 命令 | 结果 | 退出码 |
| --- | --- | --- | --- |
| 1 | `go test ./...` | 6 个包全 ok（含 `tests/boundary`、`tests/e2e`、`tests/fault`） | **0** |
| 2 | `make check`（gofmt → vet → test → race） | `gofmt: clean`、vet 无输出、test 全 ok、`-race ./tests/boundary/...` ok | **0** |
| 3 | `make dist`（第 1 次） | `打包完成: dist/firewall-0.4.0.tar.gz` | **0** |
| 4 | `make dist`（第 2 次） | 同上，sha 一致 | **0** |

改动前后各跑一次 `go test ./...`，两次均 exit 0（排除「改前就是红的」）。

## 5. dist 产物

| 项 | 值 |
| --- | --- |
| 文件 | `dist/firewall-0.4.0.tar.gz` |
| sha256 | `88ecf7d534d8864c5be936d7cadb678fe5c13c610d638a52d0d727c24fe9d3af` |
| 字节数 | `2886342` |
| 第 2 次重打包 sha | `88ecf7d534d8864c5be936d7cadb678fe5c13c610d638a52d0d727c24fe9d3af`（**同 sha，可复现**） |
| 包内 `info.json` 声明 `size_bytes` | `2886343`（与实测 2886342 差 1 字节，在 Makefile 既定 ≤2 容差内） |
| 包内 `info.json` `version` | `0.4.0` |
| 包内 `info.json` `root_actions` / `method_capabilities` | 19 / 15 |

包内条目与完整性（`tar -tzvf` + 解包 `sha256sum -c SHA256SUMS`）：

```
-rw-r--r-- 0/0      6992 1970-01-01 08:00 info.json
drwxr-xr-x 0/0         0 1970-01-01 08:00 bin/
-rwxr-xr-x 0/0   6955170 1970-01-01 08:00 bin/firewall
-rw-r--r-- 0/0       155 1970-01-01 08:00 SHA256SUMS
info.json: OK
bin/firewall: OK
```

`dist/` 与 `bin/` 均在 `.gitignore`（`/bin/`、`/dist/`），产物不入库；本卡未 push、未打 tag、未建 release。

## 6. 提交

| 仓库 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-firewall` | `a54b09bbf3493c84f5950efb09a82a48d9ed4b39` | `[agent:fw-040-dist] chore(release): 0.4.0 版本与 IPv6 黑白名单 CHANGELOG/dist`（`-s` 已签 DCO） |

- 提交内容（`git diff --stat`）：`CHANGELOG.md`、`README.md`、`info.json`、`manifest.json` —— 共 4 文件 19 insertions / 5 deletions，**未越出写域**。
- 未使用 `git add .`；未 amend；未 push。

## 7. 残余风险 / 未闭环项（如实标注）

1. **真 nft 下发未验证（主要残余）**：本仓 CI/开发机为非 root，`allow6`/`deny6` 与 `ip6 saddr` 只验证到 dry-run 与 `E_NEED_ROOT` 降级，**未在 root 环境实证内核接受这 6 条新 v6 动作**。root 复验口径：`kore-root` 下 `nft list table inet kore_fw` 应见 `allow6`/`deny6` 集合与两条 `ip6 saddr` 规则；`ipAllow {ip:"2001:db8::1"}` 后 `nft list set inet kore_fw allow6` 含该元素且无 timeout；`ipDeny` 后 `deny6` 含元素；`recordFail` 达阈值后元素带 timeout 且到期自动消失。
2. **主壳 validate 路由未接线**：`kore/internal/core/httpapi/handlers_firewall_v6.go` 已提交（commit `0b9fdba`），但 `handlers.go` 尚无 `s.registerFirewallV6()` 调用，端点当前 404；`kore/web/firewall.js` 已按 404 回退本地校验（不阻塞 UI）。需主壳 owner 补一行后复测。
3. **`CONTRIBUTING.md` 仍引用 0.3.2**（29/63/64 行：`dist/firewall-0.3.2.tar.gz`、tag `v0.3.2`）。该文件不在本卡写域，未改动——建议随后续 docs 卡一并同步，避免发版指引与实际产物名不一致。
4. **版本未发布**：0.4.0 无 tag / 无 release（本卡不 push）。Gitea Actions 按 `v*` tag 触发，打 tag 后才能产出官方 release 附件。
5. **包体较 0.3.2 增大 2458 字节**（2883884 → 2886342）：来自 6 条新 v6 动作的 `info.json` 声明 + 插件内 v6 集合/探活/归一化逻辑；属预期，非异常项。
