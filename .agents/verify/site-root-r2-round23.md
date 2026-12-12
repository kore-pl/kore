# R2 内核实现报告：ADR-0079 方案 A 的受控目录预置执行器 / 分派 / thin-shell 精确豁免（round23）

> 状态：**实现完成；VM 内 gofmt / vet / test / -race 门禁全绿，正反例逐条全 PASS/REJECT，thin-shell 精确豁免 + 反例自证成立**（证据见 §3）。角色：implementer（site-root-r2）。
> 写域仅 6 个文件：`kore/internal/core/privilege/dirprovision.go`（新）、`service.go`、`dirprovision_test.go`（新）、`kore/cmd/kored/serve_runtime.go`、`kore/scripts/thin-shell-check.sh`、本报告。未碰 `pkg/pluginapi/**`、site/backup 插件仓、docs/DECISIONS、LOG、web、Makefile、运行态（.kore-local*/data/run/logs/bin/kored/8787）与并发轨道文件；未提交 / push / tag。
> 依据：ADR-0079（accepted 分阶段）§2.1 / §2.3 / §2.4 / §3.2 R2；ADR-0028 / 0052 / 0053 受控写原语家族；G-01 / G-14 / G-16 / G-31。R1 SDK 报告：`.agents/verify/site-root-r1-sdk-round23.md`。

## 1. 改动内容

### 1.1 新执行器 `internal/core/privilege/dirprovision.go`

| 能力 | 实现 | 安全判据 |
| --- | --- | --- |
| 装配 | `DirProvisionOptions{InstallRoot, Identity, Access, VerifyOwner}`；`NewDirProvisionOptions(installRoot)` 默认注入 `platform.SystemIdentity()` / `platform.SystemAccess()` / `platform.VerifyOwner` | 空 InstallRoot / 任一依赖缺失 → fail-closed `E_UNSUPPORTED` / `E_INTERNAL`；内核不猜安装路径；平台专有 API（syscall/os/user）只在 `internal/platform`（G-16） |
| 目标展开 | `layoutDir = filepath.Clean(InstallRoot) + "/sites"`，`target = filepath.Join(layoutDir, args[0])`；与 R1 常量 `pluginapi.DirProvisionTargetTemplate` 同布局 | domain 经 `pluginapi.ValidateDirProvisionDomain` 只验形状（不透明参数，不进词表，G-01）；`filepath.Rel` 复核 target 仍在 layoutDir 内 |
| 逐段收口 | `checkProvisionAncestors` 从 `/` 到父目录逐段 `os.Lstat`：软链 / 非目录 / 未预置 / group-writable 一律 REJECT；`checkProvisionTarget` 对目标自身 Lstat 拒软链与非目录 | 父目录必须由安装流程预置 0755，本动作不创建、不接管父目录（F6 / TEST-6/8）；建前、建后各做一次 `filepath.EvalSymlinks(target) == target` realpath 收口 |
| 属主派生 | `kore-<plugin-id>`，经 `platform.Identity.Lookup` 查当前插件账户；`platform.Access.Own` 落属主 + 0755；`VerifyOwner` 落盘后复核 | 不接受插件/请求指定 uid（无 owner 字段）；账户不存在 / uid/gid 非法 → `E_INTERNAL`；建后复核失败清理本次新建目录后拒绝 |
| 幂等 / 冲突 | 已存在且 `mode == 0755` + 属主/属组 == 派生账户 + 目录内无软链且条目属主一致 → ACCEPT no-op（`created=false`）；其余 → REJECT | **绝不静默 chown**：冲突路径不调用 `Access.Own`（单测逐条断言 `calls == 0`）；`rm -rf <install>` 是唯一回滚 |
| 审计 | 审计 begin 由 `provisionDir` 的 `audit` 回调在**任何写盘前**调用，写不进去即不动文件系统；end 记 `target/owner/mode/created` | begin/end 均不带正文（mkdir 无内容）；end 写失败只 WARN，不谎称「没建」；`writes_host=false`，不写 `changes.jsonl` |
| 执行语义 | `executeDirProvision` 复用 confirm / root / schema / 审计通道；**不调用 os/exec** | 不开新提权端点，仍走 `POST /api/v1/plugins/{id}/root-action` 通用通道（ADR-0052 §3.2 A2） |

错误映射：输入/契约冲突 → `E_INVALID`（带可操作 hint）；装配/查询账户/IO/审计 → `E_INTERNAL`，不伪装成用户输入非法。

### 1.2 分派与装配（最小改动）

- `service.go`：`Options` 增 `DirProvision *DirProvisionOptions`（nil fail-closed）；`Execute` 在 FileWrite / FileDelete / FileBlockWrite 之后按声明分派 `DirProvision` 到 `executeDirProvision`，旧分支顺序与文案一字未改（零回归）。
- `serve_runtime.go`：`privilege.Options` 增加一行 `DirProvision: privilege.NewDirProvisionOptions(installDir)`，`installDir` 与 supervisor 的 `KORE_INSTALL_DIR` / K1 站点根策略**同源**（同一处 `coreconfig.InstallRoot()`）。没有新增配置键、端点或第二份安装根解析。

### 1.3 thin-shell 精确豁免

门禁在 `internal/core/privilege/dirprovision.go:19` 命中唯一 token `const dirProvisionLayoutSubdir = "/sites"`（词首 `site`）。按 ADR-0028 一期 `neutralize()` 模式，只对**该文件 + 该精确 token** 中性化：

```awk
if (f == "./internal/core/privilege/dirprovision.go") {
  gsub(/\"\/sites\"/, "\"/layoutdirs\"", line)
}
```

边界：①只认精确文件路径；②只替换 `"/sites"` 这一个 token；③红线 1/2 独立扫描不在豁免范围；④其它业务词（nginx/ssl/backup/...）与其它文件强度不变；⑤本文件若出现 create/restart/deploy 或 nginx 等仍照常 FAIL——§3.3 逐条自证。除 `"/sites"` 外，新代码没有其它门禁词（审计/错误串都用 `%s` 引用变量，不内联业务词）。

## 2. 正反例与审计（VM 内 `go test -v` 原文见 §3.2）

### 2.1 正例（期望 ACCEPT）

| 用例 | 结果 |
| --- | --- |
| 合法预置：建出 `0755 kore-<id>` 目录 | PASS |
| 幂等：目录内已有站点内容且属主一致 → no-op，不再 chown/chmod（`Access.Own` 调用数仍为 1） | PASS |
| 审计 begin/end 各一对；end 记 target/owner/mode/created；无正文 | PASS |
| 零回归：不写 changes.jsonl、不调用 exec、旧 file_write/file_delete/block_write 分支与全仓库测试不变 | PASS |
| 门控：执行面未装配 → `E_UNSUPPORTED`；非 root → `E_NEED_ROOT`；审计失败 → `E_INTERNAL` 且不建目录；`writes_host=true` 声明 → `E_INVALID` | PASS |

### 2.2 反例（期望 REJECT，全部逐条见 §3.2 原文）

`a..b`、`a/../b`（含 `..//`）、`a\b`、空 domain、非单元素 args、请求带正文、目标软链到兄弟目录 `sites-evil`、目标软链到 `config`、父目录软链到 `data`、父目录缺失、父目录 group-writable(0775)、属主不符（`kore-other`）、非 0755(0777)、目录内嵌软链到 `config`（未知内容）——14 条全部 REJECT，且每一条都断言 `Access.Own` 调用数为 0（绝不静默 chown）、Runner 未调用、changes.jsonl 未写。

## 3. VM 验证（宿主只读）

### 3.1 环境与前置

- 域 `kore-r2`（4 vCPU / 4 GiB / 20 GiB overlay）；Ubuntu 24.04.5 LTS（Noble，x86_64），IP 192.168.122.74；SSH 统一 `-F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null`，私钥在会话工作区临时目录，用完删除。
- Go 1.26.8 官方 tarball（VM 内 `curl -fL` 下载，sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`），`tar -hxzf` 解引用展开；gcc 13.3.0（VM 内 apt 安装 build-essential）。
- 宿主只读：仅 `tar -czf` 打包未提交源码 → scp 入 VM。宿主/VM 源码 sha256 对齐：`go.mod=904ca148d0c59cc45f82704a2dfff94492bb9f2e96a1ae9fe57f676cf1ae67ee`、`dirprovision.go=0e7d50cca9669805e7ec20fa808771cea8c7911609a98e36bcdd9ed2244b682f`、`dirprovision_test.go=004a3e09a4e8112d616a710e345f16e3a4adc29ecb621f0c2c43d1b259ab51ee`、`service.go=0a4e83f56bcc242b81742cbd3480a62c636898235806edb73ef02a7d4f733ecc`、`serve_runtime.go=56be07ee8a1f38c18e2d0d74247db5f79c204528b3a46a27174936af1ee66463`、`thin-shell-check.sh=84cb5ea3609e64b3e6bf2233b3c944f64335a6ef41fbf69bcd05d40f73eff55c`。
- 统一前置：`cd /home/kore/r2 && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1`。
- 前置退出码：`EXIT[prepare]=0`、`EXIT[vm-images]=0`、`EXIT[ssh-ready]=0`、`EXIT[scp-extract]=0`、`EXIT[toolchain]=0`、`APT_OK`（gcc 13.3.0）、`go version go1.26.8 linux/amd64`。base 镜像复用 `/mnt/data/vm/kore-evidence/noble.img`（R1 已下载），overlay/seed 由 `dsh-root` 创建于同一目录。
- 失败尝试如实留痕：①首次取 VM IP 的 awk 列号写错（用了 `$4=="ipv4"`，正确是 `$3`），命令在等待循环里超时，VM 已启动但脚本未继续（已用正确列号取到 IP，无门禁误报）；②首轮 `go test` 两处 FAIL：`internal/core/httpapi/error_contract_test.go` 读 `docs/PLUGIN-PROTOCOL.md` 失败——本卡源码包最初未带 docs（打包疏漏，非代码缺陷），补 docs 后全绿；本卡 `TestDirProvisionServiceGates` 最后一段误用「审计失败」的服务实例导致 `E_INTERNAL` 而非 `E_INVALID`，已改用正常审计实例后全绿；③thin-shell 反例 C 首版 fixture 把 `import "plugin"` 写在同一行，不匹配门禁整行正则，改用独立 import 行后正确 FAIL。以上均已重跑固化，不重写历史。

### 3.2 门禁命令 + 退出码 + 原文

| VM 内命令 | 退出码 | 原文（关键行） |
| --- | --- | --- |
| `gofmt -l <本卡 4 个 .go>` | 0 | 无输出 |
| `gofmt -l .` | 0 | 4 个并发轨道既有文件：`internal/core/auth/auth_test.go`、`auth/session.go`、`auth/username_test.go`、`internal/core/httpapi/handlers_alerts_test.go`——均不在本卡写域，未触碰 |
| `go vet ./...` | 0 | 无诊断 |
| `go test -count=1 -timeout 200s ./...` | 0 | 17 包 `ok` + 1 包 `[no test files]`，其中 `internal/core/privilege 2.635s`、`internal/core/httpapi 12.540s`、`cmd/kored 15.635s` |
| `go test -count=1 -timeout 200s ./internal/core/privilege/` | 0 | `ok  	github.com/pengtang1024/kore/internal/core/privilege	2.550s` |
| `go test -count=1 -timeout 200s -v -run "TestDirProvisionProvisionAndIdempotent\|TestDirProvisionRejects\|TestDirProvisionServiceGates" ./internal/core/privilege/` | 0 | 见下方逐条原文；三函数全 PASS |
| `go test -race -count=1 -timeout 200s ./...` | 0 | 17 包 `ok` + 1 包 `[no test files]`；`internal/core/privilege 3.576s`、`cmd/kored 85.830s`、`internal/core/httpapi 65.203s`；`DATA RACE` / `WARNING: DATA RACE` 零命中 |
| `go test -race -count=1 -timeout 200s -v -run "TestDirProvision" ./internal/core/privilege/` | 0 | 三个测试函数 + 14 子用例全 PASS，`ok  	github.com/pengtang1024/kore/internal/core/privilege	1.028s`，零 DATA RACE |
| `(cd pkg/pluginapi && go test -race -count=1 -timeout 200s ./...)` | 0 | `ok  	github.com/pengtang1024/kore/pkg/pluginapi	1.150s` / `ok  	github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest	1.021s`（R1 SDK 零回归） |
| `bash scripts/thin-shell-check.sh` | 0 | `thin-shell-check: 4 pass, 0 fail（扫描 220 个可执行 .go 文件）`；四项全 `[OK]` |

逐条正反例原文（VM 内 `go test -v`，未删改，临时路径是 Go 的 `t.TempDir()`，不涉及工作区/运行态）：

```text
=== RUN   TestDirProvisionProvisionAndIdempotent
--- PASS: TestDirProvisionProvisionAndIdempotent (0.00s)
=== RUN   TestDirProvisionRejects
    dirprovision_test.go:333: REJECT domain 含 .. 拒绝: 目录预置 domain 非法：domain（args[0]）"a..b" 不得为 . / .. 或含 ..
    dirprovision_test.go:333: REJECT domain 含 ..// 逃逸拒绝: 目录预置 domain 非法：domain（args[0]）"a/../b" 必须是单层段，不得含斜杠
    dirprovision_test.go:333: REJECT domain 含反斜杠拒绝: 目录预置 domain 非法：domain（args[0]）"a\\b" 必须是单层段，不得含斜杠
    dirprovision_test.go:333: REJECT domain 为空拒绝: 目录预置 domain 非法：domain（args[0]）不能为空
    dirprovision_test.go:333: REJECT args 数量不为 1 拒绝: dir_provision 动作必须且只能提供 args[0]（单层 domain 段），当前 2 个
    dirprovision_test.go:333: REJECT 请求带正文拒绝: dir_provision 动作不得携带正文（目录预置无内容）
    dirprovision_test.go:333: REJECT 软链目标逃逸到兄弟目录拒绝: 受控目录预置被拒绝：目标是符号链接（拒绝逃逸）：<tmp>/001/sites/evil
    dirprovision_test.go:333: REJECT 软链目标逃逸到 config 拒绝: 受控目录预置被拒绝：目标是符号链接（拒绝逃逸）：<tmp>/001/sites/cfg
    dirprovision_test.go:333: REJECT 父目录是软链拒绝: 受控目录预置被拒绝：父目录是符号链接（拒绝逃逸）：<tmp>/001/sites
    dirprovision_test.go:333: REJECT 父目录缺失拒绝: 受控目录预置被拒绝：父目录未预置（本动作不创建父目录）：<tmp>/001/sites
    dirprovision_test.go:333: REJECT 父目录 group-writable 拒绝: 受控目录预置被拒绝：父目录可被同组/其他人写（拒绝劫持）：<tmp>/001/sites
    dirprovision_test.go:333: REJECT 属主不符冲突 REJECT: 受控目录预置被拒绝：目录已存在但属主/权限不符（属主/属组 "kore-other"/"kore-site" 不符（期望 "kore-site"）），拒绝静默 chown
    dirprovision_test.go:333: REJECT 非 0755 冲突 REJECT: 受控目录预置被拒绝：目录已存在但权限是 0777（要求 0755），拒绝静默 chown
    dirprovision_test.go:333: REJECT 含未知内容（内嵌软链）REJECT: 受控目录预置被拒绝：目录含符号链接（拒绝软链逃逸）：<tmp>/001/sites/example.com/leak
--- PASS: TestDirProvisionRejects (0.00s)  （14 个子用例全 PASS）
=== RUN   TestDirProvisionServiceGates
--- PASS: TestDirProvisionServiceGates (0.00s)
PASS
ok  	github.com/pengtang1024/kore/internal/core/privilege	0.006s
```

> 说明：上表 `<tmp>` 为逐条实际输出的 `/tmp/TestDirProvisionRejects.../<n>/001` 缩写，原文见 VM 日志 `evidence/test_verbose.log`；其它行逐字复制。

### 3.3 thin-shell 精确豁免反例自证（VM 内，`/tmp/ts-counter`）

| 场景 | 退出码 | 判定 |
| --- | --- | --- |
| BASE：只在目标文件里放 `"/sites"` token | 0 | `thin-shell-check: 4 pass, 0 fail` —— 精确豁免生效 |
| 反例 A：其它文件 `cmd/x.go` 出现 `site` 词 | 1 | `[FAIL] 可执行代码出现业务域词` —— 其它文件强度不变 |
| 反例 B：目标文件新增 `nginx` 词 | 1 | `[FAIL] 可执行代码出现业务域词` —— 其它词强度不变 |
| 反例 C：独立行 `import "plugin"` | 1 | `[FAIL] 发现同进程动态库 plugin 使用（红线 1）` —— 红线 1 不碰 |
| 反例 D：`"kore/plugins/site"` import | 1 | `[FAIL] 主壳 import 业务插件包（红线 3）` —— 红线 2 不碰 |
| 反例 E：目标文件新增 `create` 动词 | 1 | `[FAIL] 可执行代码出现业务动作词` —— 动词门禁强度不变 |

注：VM 的 gawk 对 EXEMPT_AWK 既有的正则写法输出 `warning: regexp escape sequence` 警告；用删除新增豁免段的旧脚本复跑同样输出 2 条该警告（且因无豁免而 FAIL），证明警告为门禁既有行为、非本卡引入，且不影响判定。

### 3.4 清理

VM 验证完成后执行：

```text
域 'kore-r2' 已销毁                         EXIT[destroy]=0
domain 'kore-r2' 已被解除定义              EXIT[undefine]=0
已删除卷 'hda'(/mnt/data/vm/kore-evidence/r2.qcow2)。
已删除卷 'hdb'(/mnt/data/vm/kore-evidence/r2-seed.iso)。  EXIT[rm-vm-files]=0
工作区一次性目录删除                        EXIT[rm-scratch]=0
virsh list --all 仅剩 tiny10-live / win11-live（既有域，未触碰）
ls /mnt/data/vm/kore-evidence/r2* → No such file or directory
```

## 4. 与 R1 SDK 的接线

| R1 产物 | R2 使用点 |
| --- | --- |
| `RootAction.DirProvision`（JSON `dir_provision`） | `Service.Execute` 第五分支；与 argv / file_write / file_delete / block_write 互斥由 R1 `ValidateRootAction` 保证，R2 不重复实现词表 |
| `ValidateDirProvision` / `validateDirProvisionAction` | `validateDirProvisionRequest` 经 `ValidateAction` 复用；writes_host=false、禁 purge_op/kind 由 SDK 守门 |
| `ValidateDirProvisionDomain` | 执行器入口直接调用；domain 只验形状、不查词表、不缓存（G-01） |
| `DirProvisionTargetTemplate` / `DirProvisionMode` / `DirProvisionOwnerSourcePluginIdentity` | 模板布局对应 `<install>/sites` + domain；mode 字符串从声明解析为 `os.FileMode(0755)`；owner 由 `plugin_identity` 语义派生 `kore-<id>` |
| 无 owner 字段 / 无 changes.jsonl | 属主只从 `req.PluginID` + 平台账户派生；执行路径不调用 `ChangeRecorder`（单测断言 changes 为空） |

## 5. 未验证项与 R3 放行结论

- 未验证（属 R3–R5，本卡不越界）：site 插件 `info.json` 新动作声明 + `requires_kore >= 0.1.19` + `defaultRoot` 动态化与 0.12.0 版本；backup 插件允许根；真 nginx + `curl` 属主契约 E2E（F3，含真实 `kore-site` 系统账户的 chown 全链路——本卡单测用注入替身建模属主，未做真实系统账户落盘）；蓝军独立反例与存量升级路径；`pkg/pluginapi` / 内核 tag 与 G-15 变更集收口。
- 已验证项边界：`platform.SystemIdentity()` / `SystemAccess()` / `VerifyOwner` 的真实实现在 VM 内随 `go test ./...` 编译通过，但目录预置单测走注入替身，没有以 root 在真系统账户上跑过 `Own`（属 R5 E2E）。
- 放行结论：**R2 门禁全绿，技术层面可放行 R3（site 插件声明与抬版）**；但按 ADR-0079 §3.2 顺序硬约束，R5 蓝军反例未全过、R2 内核未发版前 site 默认根不得切换（ADR-0069 accepted 原文不动）。本报告不代表发版或跨仓变更集完成。
