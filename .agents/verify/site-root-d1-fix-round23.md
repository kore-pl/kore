> 状态: D1 修复实现完成，待 lead 裁决 + 蓝军复验（不放行 D2）· 归属: implementer（site-root-d1）· 日期: 2026-12-12 · 前置: 蓝军报告 `.agents/verify/site-root-d1-redteam-round23.md` / spec `0010-siteroot-d1-verification`
> 写域: 仅 `kore/pkg/pluginapi/nginxconf.go`、`kore/pkg/pluginapi/nginxconf_siteroot_test.go`、本报告。未改 cmd/internal、未改插件仓、未改 ADR/协议文档/索引/版本/门禁脚本、未碰运行态、未提交、未 push、未打 tag。
> 验证纪律: 宿主只读、未跑任何 go 命令；一切 gofmt / vet / test / -race 在临时 Ubuntu 24.04.5 VM（域 `kore-d1-fix`）内完成，VM 已 destroy + undefine --remove-all-storage，清理后 `virsh list --all` 仅剩 `tiny10-live` / `win11-live` 两台既有域；一次性 scratch 目录已删除。

# 站点根 D1 修复：蓝军 2×P0 + 1×P1 收口（round23-fix）

## 1. 结论先行

- 三类问题全部修复并在 VM 内实证：前缀自身软链、悬空中间软链由 ACCEPT 变 REJECT；`disable_symlinks on` 可写、`off`/变量/多余参数/空参数/大写 ON 全 REJECT。
- 原正例零回归：安装内真目录与尚未创建的新站点 root/alias 全 ACCEPT；`/var/www/d.example.com` 在未注入与注入后都 ACCEPT（显式 root 优先仍成立）。
- VM 内 `gofmt -l .`、`go vet ./...`、`go test -count=1 -timeout 200s ./...`、`go test -race -count=1 -timeout 200s ./...` 全部 exit 0，零 DATA RACE；源码宿主/VM 副本 sha256 一致。
- **放行建议：仍不放行 D2。** 本轮只闭合 SDK 校验层的三个技术缺口；蓝军报告 §5 的 D2 K2（`<install>` / `<install>/sites` 属主与不可改写）与 lead 对 ADR-0076 §9 #1 的裁决尚未完成，须蓝军独立复验后再定。

## 2. 修复前后对照（蓝军原文 vs 本轮 VM 原文）

`<tmp>` = 当轮 `t.TempDir()` 实例；除路径缩写外错误正文逐字引用。

| # | 蓝军修复前（0010 spec §4.4） | 本轮修复后（VM `fix_verbose.log`） |
| --- | --- | --- |
| P0-1 前缀自身软链 | `REDTEAM-FINDING prefix-symlink/root|alias: ACCEPT <install>/sites→<install>/config；原文 "<tmp>/sites/d.example.com" → 真实路径 "<tmp>/config/d.example.com"` | `REJECT 前缀自身软链/root|alias: 站点根/alias 目标 允许前缀自身是符号链接（fail-closed）："/tmp/<…>/sites" → "/tmp/<…>/config"` |
| P0-2 悬空中间软链 | `REDTEAM-FINDING dangling-intermediate/root|alias: ACCEPT 原文 "<tmp>/sites/link/sub" → 真实路径 <install>/config-missing/sub（当前尚不存在）` | `REJECT 相对悬空链/root|alias: 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/mid-0/sub" → 真实路径 "<tmp>/config-missing/sub"` |
| P1 disable_symlinks | allowlist 与拒绝表均无该指令，vhost 写不进 | `ACCEPT disable_symlinks on`（server / location 两处）；`REJECT off / $flag / on extra / 零参数 / ON` |

## 3. 修复设计与取舍

### 3.1 P0-1：前缀自身软链（`nginxconf.go:731` 新增 `validateSiteRootPrefixes`，:761 去掉 carve-out）

- 采用 lead 倾向的方案 (a)：**删除**「前缀解析后落点也算允许」的 carve-out；校验期对每个字面允许前缀 `os.Lstat`，末段是软链即 `fail-closed` 拒绝，错误带前缀与软链目标。前缀不存在（新建安装）不拒绝，形状已由词法门限定。
- 取舍说明：方案 (b) 需改公开 API（调用方注入 resolvedPrefix），本卡不改协议形状故不选；方案 (a) 的代价是 **macOS `/tmp → /private/tmp` 这类祖先软链路径也会被拒**（fail-closed，不再为跨平台兼容放宽安全边界）。D2 K2 负责预置 `sites` 真实目录且不可被插件/同组用户改写，SDK 侧不再以解析前缀的方式替调用方担保。
- 双重保险：即使 prefix Lstat 被绕过，`checkRealpathInPrefixes` 只比字面前缀（:761-778），整条前缀软链解析出的落点仍不在允许前缀内，同样 REJECT。

### 3.2 P0-2：悬空中间软链（`nginxconf.go:794` 重写 `evalSymlinksAllowMissing`）

- ENOENT 回退从 value 向上**逐段 `os.Lstat`**：段不存在 → 记入 tail 继续向上；段存在且是软链（含悬空）→ `Readlink` 后递归解析真实目标，再拼接 tail；段存在且非软链 → `EvalSymlinks` 解析后拼接 tail。
- 不再把任何含软链组件的未存在路径洗成字面量。相对软链目标按软链所在目录解析，`filepath.Join` 消解 `..` 后仍由外层复核允许前缀。
- `EACCES` / `ELOOP` / `Readlink` 失败等非 ENOENT 错误原样返回 → `realpath 解析失败（fail-closed）`，不静默放行。

### 3.3 P1：`disable_symlinks`（`nginxconf.go:555` allowlist、:675 `checkDisableSymlinks`）

- 指令入 allowlist，上下文限于 server / location；窄校验只接受**恰好一个参数且逐字等于 `on`**，错误文案 `只允许 disable_symlinks on（拒绝 off / 变量 / 多余参数）`。
- 未加入 `DeniedNginxDirectives`（那是无条件拒绝表，与 allowlist 语义冲突）；`off`/变量/多参数由窄校验拒绝。作为 nginx 层纵深防御，与 SDK realpath 收口互补，不替代 D2 属主契约。
- 未改协议字段形状与指令白名单之外的策略；无第三方依赖、无 goroutine / ticker / 定时器。

## 4. 测试覆盖

新增 4 个测试函数（`nginxconf_siteroot_test.go:276 / 303 / 356 / 393`）：

| 函数 | 覆盖 | 结果 |
| --- | --- | --- |
| `TestSiteRootPrefixItselfSymlinkRejected` | 真软链 `<install>/sites → <install>/config` + 哨兵 `admin.hash`；root/alias/未创建站点 | 3 条 REJECT |
| `TestSiteRootDanglingIntermediateSymlinkRejected` | 相对/绝对/更深目标三类悬空中间软链 × root/alias | 6 条 REJECT |
| `TestDisableSymlinksNarrowValidation` | `on` 在 server/location 两处 ACCEPT；off/$flag/on extra/零参数/ON 五类 REJECT | 2 ACCEPT + 5 REJECT |
| `TestSiteRootFixPositivesKept` | 安装内真目录、未创建站点、默认/注入后显式 root | 5 条 ACCEPT |

原 7 个作者测试函数与全部既有 nginxconf 用例复跑零回归：`TestSiteRootSymlinkEscapeRejected`（12 条软链 REJECT）、`TestSiteRootRealpathResolveErrorFailClosed`、`TestSiteRootLexicalRejects`（9 条）、`TestSiteRootEmptyPrefixesFailClosed`、`TestNginxPolicyWithSiteRootsKeepsDefaults`、`TestSiteRootInstallDirRootAndAliasAccepted`、`TestSiteRootDefaultVarWWWStillAccepted` 全 PASS。

## 5. VM 证据（命令 + 退出码 + 原文）

环境：Ubuntu 24.04.5 LTS（临时域 `kore-d1-fix`，4 vCPU / 4 GiB / 20 GiB）、Go 1.26.8（宿主 GOROOT 用 `tar -h` 解引用打包后拷入 VM，规避 Debian 符号链接布局）、`gcc 13.3.0`、`GOWORK=off`、`CGO_ENABLED=1`、`GOCACHE=/home/kore/gocache`。宿主/VM 源码 sha256：`nginxconf.go=1e6cd37e…`、`nginxconf_siteroot_test.go=d148ae07…`（格式化后）一致。

失败与纠正如实记录：首轮 `run.sh` 因 Debian GOROOT 的 `src/lib/api` 为相对符号链接，拷入 VM 后报 `package fmt is not in std (/home/kore/toolchain/go/src/fmt)` 等编译错误（所有 go 命令 exit 1，**未原参数重试**）；改用 `tar -hczf` 解引用重打包并放入 `go2` 后重跑全绿。第二轮 `gofmt -l .` 列出 `nginxconf_siteroot_test.go`（未格式化）；在 VM 内 `gofmt -w` 并把格式化后文件拷回工作区，再跑第三轮全绿。

统一前置（VM 内）：

```
cd /home/kore/d1/pluginapi
export PATH=/home/kore/toolchain/go2/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1
```

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64` |
| `gofmt -l .`（第三轮） | 0 | 无输出 |
| `go vet ./...` | 0 | 无诊断 |
| `go test -count=1 -timeout 200s ./...` | 0 | `ok github.com/pengtang1024/kore/pkg/pluginapi 0.031s` / `ok .../pluginapitest 0.005s` |
| `go test -race -count=1 -timeout 200s ./...` | 0 | `ok .../pluginapi 1.162s` / `ok .../pluginapitest 1.021s`，零 DATA RACE |
| `go test -count=1 -timeout 200s -v -run 'TestSiteRootPrefixItselfSymlinkRejected\|TestSiteRootDanglingIntermediateSymlinkRejected\|TestDisableSymlinksNarrowValidation\|TestSiteRootFixPositivesKept' .` | 0 | 4 个新增函数 PASS |
| `go test -count=1 -timeout 200s -v -run 'TestNginxPolicyWithSiteRootsKeepsDefaults\|TestSiteRoot' .` | 0 | 原 7 函数 PASS，12 软链 + 9 词法 REJECT |

反例逐条原文（`fix_verbose.log`）：

```
REJECT 前缀自身软链/root: nginx 片段第 4 行：root 站点根 允许前缀自身是符号链接（fail-closed）："/tmp/<…>/sites" → "/tmp/<…>/config"
REJECT 前缀自身软链/alias: nginx 片段第 5 行：alias alias 目标 允许前缀自身是符号链接（fail-closed）："/tmp/<…>/sites" → "/tmp/<…>/config"
REJECT 前缀自身软链/未创建站点: nginx 片段第 4 行：root 站点根 允许前缀自身是符号链接（fail-closed）："/tmp/<…>/sites" → "/tmp/<…>/config"
REJECT 相对悬空链/root: … 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/mid-0/sub" → 真实路径 "<tmp>/config-missing/sub"（允许：/var/www/、<tmp>/sites/）
REJECT 相对悬空链/alias: … → 真实路径 "<tmp>/config-missing/sub"（…）
REJECT 相对悬空链+更深目标/root: … 原文 "<tmp>/sites/mid-1/sub" → 真实路径 "<tmp>/config-missing/deep/sub"（…）
REJECT 相对悬空链+更深目标/alias: … → 真实路径 "<tmp>/config-missing/deep/sub"（…）
REJECT 绝对悬空链/root: … 原文 "<tmp>/sites/mid-2/sub" → 真实路径 "<tmp>/config-missing/sub"（…）
REJECT 绝对悬空链/alias: … → 真实路径 "<tmp>/config-missing/sub"（…）
REJECT off: nginx 片段第 3 行：disable_symlinks 只允许 disable_symlinks on（拒绝 off / 变量 / 多余参数）：当前 1 项 [off]
REJECT 变量: … 当前 1 项 [$flag]
REJECT 多余参数: … 当前 2 项 [on extra]
REJECT 零参数: … 当前 0 项 []
REJECT 大写 ON: … 当前 1 项 [ON]
```

正例逐条（`fix_verbose.log`）：

```
ACCEPT 安装内真目录/root ; ACCEPT 安装内真目录/alias ; ACCEPT 未创建的新站点
ACCEPT 显式 root 默认策略: /var/www/d.example.com ; ACCEPT 显式 root 注入后: /var/www/d.example.com
ACCEPT disable_symlinks on（server 上下文与 location 上下文各一例）
```

## 6. 写域与放行

- `git diff --stat -- pkg/pluginapi/`：`nginxconf.go` +189/-2；`nginxconf_siteroot_test.go` 为新增未跟踪文件；`git diff --name-only` 排除 `nginxconf.go` 后为空。**写域外零改动**，未提交、未 push、未打 tag。
- VM 清理证据：`virsh destroy` → `virsh undefine --remove-all-storage`（删除 `hda`/`hdb` 卷）→ 删除 `/mnt/data/vm/kore-d1-fix`；`virsh list --all` 清理后仅两台既有 Windows 域。
- **放行判定：仍不放行 D2，仅「修复完成待复验」。** 待 lead 裁决 + 蓝军按 ADR-0076 §9 #1 独立复跑三类反例；D2 K2 的安装目录属主/不可改写契约仍须在内核装配侧落地，否则文件系统层仍可替换 `sites` 目录项。在此之前 site 默认根继续维持 `/var/www/<domain>`。