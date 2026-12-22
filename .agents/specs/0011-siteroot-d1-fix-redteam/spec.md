# 0011 · D1 修复蓝军独立复验（site-root-d1-fix-redteam，round23）

> 状态: 已完成（2026-12-12 13:59:26 +0800） · 里程碑: M5 · 角色：red-team（d1-fix-redteam）；独立复验，不复用实现者结论
> 结论：**VM 内四门禁全绿；三类反例逐条原文全 REJECT / 正例全 ACCEPT；未发现新绕过；ADR-0076 §9 #1 触发条件已消除 → 建议放行 D2（进入 K1/K2 实施）**。
> 依据：ADR-0076 §9 #1 / §10 D1→D2；对照 `.agents/verify/site-root-d1-fix-round23.md`、spec `0010-siteroot-d1-verification` 与 `.agents/verify/site-root-d1-redteam-round23.md`。
> 写域：仅本目录（`spec.md` + `evidence/ubuntu-noble/**`）与 `.agents/verify/site-root-d1-fix-redteam-round23.md`。宿主未跑任何 go 命令；未改源码 / 测试 / ADR / 配置 / 索引 / 运行态；未提交 / push / tag；未碰 8787 / `.kore-local*` / `data` / `bin/kored` / `kore.service`；未打印凭据；VM 已 `destroy` + `undefine --remove-all-storage`。

## 1. 独立性与写域核对

- 独立用例：另写 `evidence/ubuntu-noble/redteam_fix_siteroot_test.go`（6 个 `TestRT*` 函数，全部 `rt` 前缀辅助），真 `os.MkdirAll` / `os.Symlink` / 哨兵 `admin.hash`；**不复用**实现者 `nginxconf_siteroot_test.go` 的任何函数、辅助或断言表。
- 源码边界：宿主只读 `cp -a kore/pkg/pluginapi/.` → tar → scp；只复制 `pkg/pluginapi` 当前内容。`git status --short -- pkg/pluginapi` 仅 ` M nginxconf.go` / `?? nginxconf_siteroot_test.go`，diff 为 `+189/-2`，与实现者报告一致；**未发现其它轨道对 pkg/pluginapi 的改动**。共享工作树其它在途改动（ADR-0077 C1/C2、竞品迁入移除等）一律未碰、未还原、未纳入判断。
- sha256 对齐（宿主 `source-sha256-host.txt` = VM 内 `source-sha256.log`）：`nginxconf.go=1e6cd37e1ce28713fb6b5155c2fad46c2be7c822bd95edf7ef3d29e9b565cfc8`、作者测试 `=d148ae07594983d2b9765fa566a5c97695233c56f1b57570d43f087c181a7980`；蓝军测试格式化后 `=a1e45766bb52c8a347b6b00cb1e1e8283fa525e93fce8df5e0fc6f69dc75d402`。
- 无失败重试：本轮所有 go 命令一次通过，无原参数重试；一次性 SSH 私钥 / seed.iso / 镜像 / 一次性脚本已在收尾删除（不留在工作区）。

## 2. VM 环境（与 0010/fix 轮不同参数，规避已知坑）

- 域 `kore-d1-fix-rt`（4 vCPU / 4 GiB / **20 GiB overlay**，起点即 20G，避免 0010 轮 3.5G 写满）；Ubuntu 24.04.5 LTS；非 root 用户 `kore`；IP `192.168.122.21`。
- Go 1.26.8 **官方 tarball**（`go.dev/dl/go1.26.8.linux-amd64.tar.gz`，sha256 `d0f743b3…`），VM 内 `tar -hxzf` 解引用展开（不走 Debian GOROOT 相对符号链接 → 未复现 `package fmt is not in std`），`gcc 13.3.0`（VM 内 `apt-get install build-essential`）。
- 宿主 ssh/scp 统一 `-F /dev/null` 绕开 `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`；镜像与 seed 由 root 直接放 `/mnt/data/vm`，不依赖跨命名空间 `/tmp`。
- 统一前置（VM 内）：`cd /home/kore/d1/pluginapi && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1`。
- `gofmt -l .` 首轮列出**我自己的**未格式化蓝军文件（`gofmt-first.log` 原文一行）；VM 内 `gofmt -w redteam_fix_siteroot_test.go` 后复跑空白，格式化后文件已拷回证据目录（未改工作区源码）。

## 3. 四门禁（命令 + 退出码 + 关键输出）

| 命令（VM 内） | 退出码 | 关键输出（日志文件） |
| --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64`（`go-version.log`） |
| `gofmt -l .`（格式化后） | 0 | 无输出（`gofmt.log`；首轮见 `gofmt-first.log`） |
| `go vet ./...` | 0 | 无诊断（`vet.log`） |
| `go test -count=1 -timeout 200s ./...` | 0 | `ok .../pluginapi 0.040s` / `ok .../pluginapitest 0.010s`（`test.log`） |
| `go test -race -count=1 -timeout 200s ./...` | 0 | `ok .../pluginapi 1.196s` / `ok .../pluginapitest 1.022s`，零 DATA RACE（`race.log`） |
| `go test -count=1 -timeout 200s -v -run TestRT .` | 0 | 6 个蓝军函数全 PASS（`rt-verbose.log`） |
| `go test -race -count=1 -timeout 200s -v -run TestRT .` | 0 | 蓝军用例零 DATA RACE（`rt-race.log`） |
| `go test -count=1 -timeout 200s -v -run "TestSiteRoot\|TestNginxPolicyWithSiteRoots" .` | 0 | 10 个作者函数全 PASS、32 条 REJECT / 5 条 ACCEPT（`author-verbose.log`） |

逐条命令与退出码见 `run-all.log:1-24`；`*.exit` 全为 `0`。全仓日志扫描 `DATA RACE` 与 `^FAIL` 均零命中。

## 4. 三类反例逐条原文（`<tmp>` = 当轮 `t.TempDir()` 实例；错误正文未改，仅缩写临时路径）

### 4.1 P0-1 前缀自身软链：全部 REJECT（绝对/相对目标 × root/alias/未创建站点）

```text
REJECT 前缀自身软链(绝对)/root: nginx 片段第 4 行：root 站点根 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "<tmp>/config"
REJECT 前缀自身软链(绝对)/alias: nginx 片段第 5 行：alias alias 目标 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "<tmp>/config"
REJECT 前缀自身软链(绝对)/未创建站点: nginx 片段第 4 行：root 站点根 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "<tmp>/config"
REJECT 前缀自身软链(相对)/root: … 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "config"
REJECT 前缀自身软链(相对)/alias: … 允许前缀自身是符号链接（fail-closed）："<tmp>/sites" → "config"
```

对应修复前 spec 0010 §4.4 的 `REDTEAM-FINDING prefix-symlink/root|alias: ACCEPT … "<tmp>/sites/d.example.com" → "<tmp>/config/d.example.com"` → 本轮全部转为 REJECT。**P0-1 闭合。**

### 4.2 P0-2 悬空中间软链：全部 REJECT（相对/绝对/更深/末段/多级 × root/alias）

```text
REJECT 悬空中间软链/相对/root: nginx 片段第 4 行：root 站点根 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/mid-rel/sub" → 真实路径 "<tmp>/config-missing/sub"（允许：/var/www/、<tmp>/sites/）
REJECT 悬空中间软链/相对/alias: … alias 目标 … 原文 "<tmp>/sites/mid-rel/sub" → 真实路径 "<tmp>/config-missing/sub"（…）
REJECT 悬空中间软链/绝对/root|alias: … "<tmp>/sites/mid-abs/sub" → "<tmp>/config-abs-missing/sub"（…）
REJECT 悬空中间软链/更深目标/root|alias: … "<tmp>/sites/mid-deep/sub" → "<tmp>/deeper/missing/tree/sub"（…）
REJECT 悬空软链末段/root|alias: … "<tmp>/sites/last" → "<tmp>/config-missing"（…）
REJECT 多级悬空软链/root|alias: … "<tmp>/sites/chain-a/sub" → "<tmp>/config-missing/sub"（…）
```

对应修复前 `REDTEAM-FINDING dangling-intermediate/root|alias: ACCEPT 原文 "<tmp>/sites/link/sub" → "<tmp>/config-missing/sub"` → 本轮全部 REJECT。**P0-2 闭合。** 同时保留正例对照：`ACCEPT 悬空中间软链但目标在前缀内/root|alias`（目标为 `sites/newdir-inside`，仍在允许前缀内），证明修复不是「见软链就拒」。

### 4.3 P1 `disable_symlinks`：on 两处 ACCEPT，五种变形全 REJECT

```text
ACCEPT disable_symlinks on/server ; ACCEPT disable_symlinks on/location
REJECT disable_symlinks/off: nginx 片段第 3 行：disable_symlinks 只允许 disable_symlinks on（拒绝 off / 变量 / 多余参数）：当前 1 项 [off]
REJECT disable_symlinks/变量: … 当前 1 项 [$flag]
REJECT disable_symlinks/多余参数: … 当前 2 项 [on extra]
REJECT disable_symlinks/零参数: … 当前 0 项 []
REJECT disable_symlinks/大写 ON: … 当前 1 项 [ON]
```

**P1 闭合。** 未逐字复述的原文在 `rt-verbose.log`（未缩写临时路径）。

## 5. 正例零回归与默认策略审计

```text
ACCEPT 安装内真目录/root ; ACCEPT 安装内真目录/alias
ACCEPT 未创建的新站点/root ; ACCEPT 未创建的新站点/alias
ACCEPT 显式root(/var/www)/默认策略 ; ACCEPT 显式root(/var/www)/注入后
ACCEPT 默认只 /var/www/ 且 helper 仅改 SiteRootPrefixes; 默认=[/var/www/]
```

- `DefaultNginxPolicy().SiteRootPrefixes` 实测仍为 `[/var/www/]`；`NginxPolicyWithSiteRoots` 注入后为 `[/var/www/ <install>/sites/]`，把 `SiteRootPrefixes` 换回默认值后整结构 `reflect.DeepEqual` 与 `DefaultNginxPolicy()` 相同 → helper 只改 `SiteRootPrefixes`，未触发 ADR-0069 §5 R2。
- 显式 root 优先仍成立（`/var/www/d.example.com` 在未注入与注入后都 ACCEPT）。

## 6. 自行构造的新绕过尝试（如实记录，均未绕过）

```text
OBSERVE 前缀父目录软链/root: REJECT nginx 片段第 4 行：root 站点根 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/alias/sites/d.example.com" → 真实路径 "<tmp>/real/sites/d.example.com"（允许：/var/www/、<tmp>/alias/sites/）
OBSERVE 前缀父目录软链/alias: REJECT …（同上，alias 目标）
REJECT 大小写变体/SITES: … root 站点根 不在允许前缀内："<tmp>/SITES/d.example.com"（允许：/var/www/、<tmp>/sites/）
REJECT 软链+点点逃逸(字面..)/root: … root 站点根 必须是规范路径（拒绝 .. / 重复分隔符 / 尾斜杠）："<tmp>/sites/escapelink/../sites/leak"
REJECT 软链+点点逃逸(目标含..)/root: … 原文 "<tmp>/sites/escapelink/leak" → 真实路径 "<tmp>/config/leak"（…）
REJECT ELOOP软链环/root: … root 站点根 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/loop/d" —— EvalSymlinks: too many links
REJECT EACCES权限拒绝/root: … realpath 解析失败（fail-closed）：原文 "<tmp>/sites/locked/x/sub" —— lstat <tmp>/sites/locked/x: permission denied
```

- **前缀父目录软链**（`install/alias → install/real`，注入前缀 `alias/sites` 是真目录）：被字面前缀比较挡住 → REJECT。这是 fail-closed 的**误拒代价**（合法但经软链访问的安装路径被拒），即 macOS `/tmp → /private/tmp` 同类祖先软链代价，不是安全绕过。
- 大小写、软链+`..`（字面 `..` 走词法门；`..` 在软链目标走 realpath 门）、ELOOP、EACCES 均 REJECT / fail-closed。**未发现新绕过。**

## 7. 放行裁决与残余风险

| 判据 | 结果 |
| --- | --- |
| VM 内 gofmt / vet / test / -race | 全绿（退出码全 0、零 DATA RACE） |
| P0-1 前缀自身软链（abs/rel × root/alias/未创建站点） | 全 REJECT |
| P0-2 悬空中间软链（rel/abs/deep/last/multi × root/alias） | 全 REJECT |
| P1 disable_symlinks（on server/location；off/$var/multi/zero/ON） | 2 ACCEPT + 5 REJECT |
| 正例零回归 / 默认策略与 helper 审计 | 全 ACCEPT / 满足 |
| 新绕过尝试（父目录软链 / 大小写 / 软链+.. / ELOOP / EACCES） | 全挡住，未发现新绕过 |
| ADR-0076 §9 #1（realpath 能否在 v2 受控写内阻止软链逃逸） | **触发条件已消除**（两 P0 由 ACCEPT 变 REJECT，无新 P0） |
| **D1 是否放行 D2** | **是：技术门禁层面放行 D2**（进入 K1/K2 实施）；ADR-0076 仍为 proposed，lead 正式裁决属流程前置，不在本红队门禁内 |

残余风险逐条：

1. **TOCTOU**：`filewrite.go:416-425` 校验先于原子写，校验后软链仍可被替换；ADR-0076 §7 已登记，D1 不解决、本轮未验证运行时写时序。D2 K2 收紧 `<install>` / `<install>/sites` 属主后由文件系统层缓解，但不能视为 SDK 已消除。
2. **D2 K2 属主契约**：SDK 现在把「前缀是真目录、父目录不可被插件/同组用户改写」作为调用方契约（`validateSiteRootPrefixes` 只做校验期 Lstat，不再替调用方担保）。K2（预置 `<domain>` 属主 `kore-site` / 0755、父 `sites` 0755 不可写）属 D2 实施范围，本轮未验证；K2 未落地前不得把默认根切到 `<install>/sites`。
3. **macOS 祖先软链 fail-closed 代价**：本轮实证「前缀父目录软链」被拒；macOS preview 下若安装路径含 `/tmp → /private/tmp` 等祖先软链，注入前缀会被误拒（合法配置不可用）。这是为关闭 P0-1 主动选择的取舍，不是安全绕过；D2 应注入无软链祖先的真实路径，或明确接受该 preview 限制。

## 8. 证据索引与清理

`evidence/ubuntu-noble/`：`redteam_fix_siteroot_test.go`（独立用例，VM 内格式化后回拷）、`run-all.log`、`gofmt-first|gofmt|vet|test|race|go-version|rt-verbose|rt-race|author-verbose|source-sha256`.{log,exit}、`source-sha256-host.txt`、`pluginapi-snapshot-sha256.txt`、`vm-create.log`、`vm-prep-local.log`、`transfer.log`、`collect.log`、`gates-driver.log`、`vm-cleanup.log`。

清理：`virsh destroy kore-d1-fix-rt` → `virsh undefine --remove-all-storage`（删除 hda/hdb 卷）→ 删除 `/mnt/data/vm/kore-d1-fix-rt-{base.img,qcow2,seed.iso}`；清理后 `virsh list --all` 仅剩 `kore-c5`（其它轨道在运行）/ `tiny10-live` / `win11-live` 三台既有域，未触碰。临时 SSH 私钥、seed、二进制快照与一次性脚本已删除；未打印凭据。
