# 站点根 D1 修复 · 蓝军独立复验（round23-fix-redteam）

> 角色：red-team（d1-fix-redteam）· 日期：2026-12-12 13:59:26 +0800 · 前置：`.agents/verify/site-root-d1-fix-round23.md`（实现者报告）、spec `0010` 与 `.agents/verify/site-root-d1-redteam-round23.md`（修复前蓝军发现）、ADR-0076 §9 #1 / §10
> 写域：仅 `.agents/specs/0011-siteroot-d1-fix-redteam/**` 与本文件；宿主只读、未跑任何 go 命令；未改源码 / 测试 / ADR / 配置 / 索引 / 运行态；未提交 / push / tag；未碰 8787 / `.kore-local*` / `data` / `bin/kored` / `kore.service`；未打印凭据；VM 已清理。
> 完整证据（命令 / 退出码 / 逐条原文）：`.agents/specs/0011-siteroot-d1-fix-redteam/spec.md` 与 `evidence/ubuntu-noble/`。

## 0. 结论先行

| 判据 | 结果 |
| --- | --- |
| VM 内 `gofmt -l .` / `go vet ./...` / `go test -count=1 -timeout 200s ./...` / `go test -race -count=1 -timeout 200s ./...` | **全绿**，退出码全 0、零 DATA RACE |
| P0-1 前缀自身软链（绝对/相对目标 × root/alias/未创建站点） | 5 条全 REJECT |
| P0-2 悬空中间软链（相对/绝对/更深/末段/多级 × root/alias） | 10 条全 REJECT；前缀内悬空软链正例 2 条 ACCEPT（未误拒） |
| P1 `disable_symlinks on`（server/location）/ `off` `$var` 多参数 零参数 `ON` | 2 ACCEPT + 5 REJECT |
| 正例零回归（安装内真目录 / 未创建站点 / `/var/www` 默认与注入后显式 root） | 全 ACCEPT |
| `DefaultNginxPolicy()` 默认只 `/var/www/`；helper 只改 `SiteRootPrefixes` | 满足（整结构 DeepEqual + 实测字段） |
| 自造新绕过（前缀父目录软链 / 大小写 / 软链+`..` / ELOOP / EACCES） | 全挡住，**未发现新绕过** |
| ADR-0076 §9 #1 复审条件 | **触发条件已消除**（修复前两类 P0 由 ACCEPT 变 REJECT） |
| **D1 → D2** | **可放行 D2**（技术门禁层面，进入 K1/K2 实施） |

## 1. 独立性与方法

- 不复用实现者结论：另写 6 个 `TestRT*` 函数（`evidence/ubuntu-noble/redteam_fix_siteroot_test.go`，全部 `rt` 前缀辅助），真目录 + 真 `os.Symlink` + 真哨兵 `admin.hash`；实现者测试只做零回归对照，不作为本轮判据来源。
- 源码仅取 `kore/pkg/pluginapi` 当前内容（宿主只读 → VM）；该目录 `git status` 仅 `nginxconf.go` M（+189/-2）与新增 `nginxconf_siteroot_test.go`，**未发现其它轨道在途改动**；共享工作树其余在途改动一律未碰。host/VM 源码 sha256 对齐。
- VM：Ubuntu 24.04.5 LTS（域 `kore-d1-fix-rt`，20 GiB overlay）、Go 1.26.8 官方 tarball `tar -h` 解引用、`gcc 13.3.0`、`GOWORK=off` / `CGO_ENABLED=1`。起点即 20G，规避 0010 轮 3.5G 写满；`-F /dev/null` 规避宿主 ssh 配置错误；未原参数重试任何失败。

## 2. VM 门禁（命令 + 退出码）

```text
$ cd /home/kore/d1/pluginapi && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1
$ gofmt -l .                                                [exit 0]  无输出（首轮仅列出本轮自建未格式化文件，VM 内 gofmt -w 后复跑干净）
$ go vet ./...                                              [exit 0]  无诊断
$ go test -count=1 -timeout 200s ./...                      [exit 0]  ok .../pluginapi 0.040s ; ok .../pluginapitest 0.010s
$ go test -race -count=1 -timeout 200s ./...                [exit 0]  ok .../pluginapi 1.196s ; ok .../pluginapitest 1.022s，零 DATA RACE
$ go test -count=1 -timeout 200s -v -run TestRT .           [exit 0]  6 个蓝军函数全 PASS
$ go test -race -count=1 -timeout 200s -v -run TestRT .     [exit 0]  零 DATA RACE
$ go test -count=1 -timeout 200s -v -run "TestSiteRoot|TestNginxPolicyWithSiteRoots" .
                                                            [exit 0]  10 个作者函数 PASS，32 REJECT / 5 ACCEPT（零回归对照）
```

各步 `.exit` 文件与 `run-all.log` 同目录；全仓日志 `DATA RACE` / `^FAIL` 零命中。

## 3. 反例逐条原文（`<tmp>` = t.TempDir()；错误正文未改）

```text
REJECT 前缀自身软链(绝对)/root|alias|未创建站点: 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "<tmp>/config"
REJECT 前缀自身软链(相对)/root|alias: … "<tmp>/sites" → "config"
REJECT 悬空中间软链/相对/root|alias: … 原文 "<tmp>/sites/mid-rel/sub" → 真实路径 "<tmp>/config-missing/sub"（允许：/var/www/、<tmp>/sites/）
REJECT 悬空中间软链/绝对/root|alias: … "<tmp>/sites/mid-abs/sub" → "<tmp>/config-abs-missing/sub"（…）
REJECT 悬空中间软链/更深目标/root|alias: … "<tmp>/sites/mid-deep/sub" → "<tmp>/deeper/missing/tree/sub"（…）
REJECT 悬空软链末段/root|alias: … "<tmp>/sites/last" → "<tmp>/config-missing"（…）
REJECT 多级悬空软链/root|alias: … "<tmp>/sites/chain-a/sub" → "<tmp>/config-missing/sub"（…）
REJECT disable_symlinks/off|$flag|on extra|零参数|ON: 只允许 disable_symlinks on（拒绝 off / 变量 / 多余参数）
```

修复前蓝军两处 P0（`prefix-symlink` / `dangling-intermediate` 均 ACCEPT）在本轮独立用例下分别变为上述 REJECT（`rt-verbose.log` 逐字未缩写原文）。正例：`ACCEPT 安装内真目录/root|alias`、`ACCEPT 未创建的新站点/root|alias`、`ACCEPT 显式root(/var/www)/默认策略|注入后`、`ACCEPT 悬空中间软链但目标在前缀内/root|alias`。

## 4. 新绕过尝试与残余风险

自造并实测均未绕过：父目录软链（`<tmp>/alias → <tmp>/real`）被字面前缀比较 REJECT（fail-closed **误拒代价**，非安全绕过，即 macOS 祖先软链同类问题）；大小写变体 REJECT；软链+`..`（字面 `..` 走词法门、`..` 在软链目标走 realpath 门）REJECT；ELOOP / EACCES 均 `realpath 解析失败（fail-closed）`。逐条原文见 spec §6。

残余风险逐条：

1. **TOCTOU**：`filewrite.go:416-425` 校验先于原子写，校验后软链仍可替换；ADR-0076 §7 已登记，D1 不解决，本轮未验证运行时写时序；D2 K2 收紧父目录属主后由文件系统层缓解。
2. **D2 K2 属主契约**：SDK 把「前缀是真目录、父目录不可被插件/同组用户改写」作为调用方契约；K2（预置 `<domain>` 属主 `kore-site`/0755、父 `sites` 0755 不可写）属 D2 实施，本轮未验证；K2 落地前不得切默认根。
3. **macOS 祖先软链 fail-closed 代价**：本轮实证父目录软链被拒；macOS preview 下含 `/tmp → /private/tmp` 祖先软链的安装路径会被误拒，为关闭 P0-1 的主动取舍；D2 应注入无软链祖先的真实路径或明确接受 preview 限制。

## 5. 裁决

**D1 的三个技术缺口（2×P0 + 1×P1）真正闭合，未发现新绕过；ADR-0076 §9 #1 已不再触发；本红队技术门禁层面可放行 D2。** 注意 ADR-0076 仍为 `proposed`，lead 的正式裁决与 D2 K1/K2 属主契约属流程与实施前置，不在本轮复验范围；在 K2 落地前 site 默认根继续维持 `/var/www/<domain>`。
