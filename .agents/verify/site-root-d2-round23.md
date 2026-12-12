> 状态: K1 已实现并经 VM 全绿验证；K2 经 G-22 设计层判定后**不硬做**，触发 ADR-0076 §9 复审；site 默认根继续 /var/www（ADR-0069 accepted 不替代）· 归属: implementer（site-root-d2，round23）· 日期: 2026-12-12 · 前置: ADR-0076 条件性 accepted、D1 SDK + 独立蓝军复验（spec 0011）
> 写域: cmd/kored/filewrite.go、cmd/kored/filewrite_test.go、cmd/kored/serve_runtime.go（仅 K1 签名）、scripts/thin-shell-check.sh（lead 扩展授权的精确豁免）、internal/core/supervisor/**（本卡未落生产代码，理由见 §3）、本报告 + .agents/specs/0012-site-root-d2/evidence/ubuntu-noble/**。未改 pkg/pluginapi（D1 锁定）、kore-plugin-site/backup、docs/DECISIONS、LOG、web、Makefile、运行态；未提交 / push / tag。
> 验证纪律: 宿主只读（仅读源码 / 回读证据 / 跑 thin-shell-check 这一纯 grep 门禁）；gofmt / vet / test / -race 全部在临时 Ubuntu 24.04.5 VM（域 kore-d2）内执行；VM 已 destroy + undefine --remove-all-storage。

# 站点根 D2：内核装配（K1）与属主契约 G-22 判定（round23）

## 1. 结论先行

| 判据 | 结果 |
| --- | --- |
| K1：newFileWriteOptions 在 InstallRoot 存在时注入 `<install>/sites/` | **完成**：单测 + VM 全绿；未注入时仍只 `/var/www/`（默认未变）；证书/口令白名单与策略其余字段原样保留 |
| D1 helper 接线 | 复用 `pluginapi.NginxPolicyWithSiteRoots`，未改 SDK；realpath / `disable_symlinks` 校验能力随策略继承 |
| G-01 精确豁免 | 改前 exit 1 → 改后 exit 0；两条反例仍 FAIL（原文见 §5） |
| K2：F1/F6 属主契约全量落地 | **不可在本卡合法落地**：触发 ADR-0076 §9 复审，site 默认根继续 `/var/www`，不硬做（§3） |
| VM gofmt / vet / test / -race | 全绿，退出码全 0，零 DATA RACE（§4） |
| D3 是否放行 | **不放行**：K2 属主契约未闭环，且缺新 ADR + G-14 协议动作 + requires_kore 抬版（§6） |

## 2. K1：注入 `<install>/sites/` 前缀

### 2.1 改动

- `cmd/kored/filewrite.go`：`newFileWriteOptions(stateDir)` → `newFileWriteOptions(stateDir, installDir string)`。
- `cmd/kored/serve_runtime.go`：`installDir := coreconfig.InstallRoot()` 只解析一次，同时供 supervisor 的 `InstallDir`（注入插件 `KORE_INSTALL_DIR`）与 K1 策略注入，消除两个来源漂移。
- `cmd/kored/filewrite_test.go`：7 处既有调用补 `""`（保持原语义）；新增 2 个 K1 用例 + 1 个 vhost 片段辅助。

**为何显式传参而不是函数内部调 `coreconfig.InstallRoot()`**：装配层本来就有这个值（原 serve_runtime.go:126）；内部再读全局会让「策略注入的安装根」与「插件环境变量的安装根」可能来自不同时点/不同环境覆盖，且不可单测。显式传参使 K1 只依赖入参，测试可注入临时目录。

### 2.2 组合口径（G-01）

```go
policy := pluginapi.FileWriteOptionsWithDirs(certDirs, authDirs) // 证书/口令白名单只由 helper 计算
if installDir != "" {
    policy.Nginx.SiteRootPrefixes = pluginapi.NginxPolicyWithSiteRoots(
        []string{installDir + installRootSitesSubdir}).SiteRootPrefixes
}
```

- 唯一赋值点是 `SiteRootPrefixes`，**取值全部来自 D1 helper**；`cmd` 不计算任何路径白名单、不维护域名词表，证书/口令/FPM 目录、禁止端口、MaxDirectives 原样保留（lead 2026-12-12 裁决口径）。
- D1 helper 基于 `DefaultNginxPolicy()` 派生并把注入目录与 `/var/www/` **合并**：未注入安装根时策略仍是 `["/var/www/"]`，既有站点不迁移，ADR-0069 §5 R2 不触发。
- helper 的规范化（`normalizeFileWritePrefixDirs`）拒绝 `$` / `..` / 控制字符、补尾斜杠；两个前缀都带尾斜杠，挡住 `sites-evil` 兄弟目录前缀边界。D1 校验期的 realpath / 前缀自身软链 fail-closed / `disable_symlinks on` 窄校验随策略自动生效，本卡不重复实现。
- 证明「未越权放宽」的单测：注入后 `<install>/sites/example.com` 过受控写策略，`<install>/config` 被拒（§4 K1 verbose）。

### 2.3 thin-shell-check 精确豁免（lead 扩展写域）

生产代码必须写字面量 `"/sites"` 与 D1 SDK 符号，`scripts/thin-shell-check.sh` 的业务词表会命中（改前原文见 §5、evidence/gate-exemption-evidence.txt）。按 ADR-0028 / task-196 先例，在 `EXEMPT_AWK.neutralize()` 中只对 `./cmd/kored/filewrite.go` 中性化 5 个**精确 token**（扫描副本，源码不动）：`installRootSitesSubdir`、`"/sites"`、`policy.Nginx.SiteRootPrefixes`、`pluginapi.NginxPolicyWithSiteRoots`、独立出现的 `SiteRootPrefixes`。依据：ADR-0023 §3.4 C 的 portable 安装布局路径 + pluginapi 公开策略构造器符号，内核只做通用策略装配，不是 site/nginx 插件业务动作。其它业务词、其它文件、红线 1/2 扫描强度一字不动；反例①（其它文件 `/sites`）与反例②（本文件 `site.create`）仍 FAIL。

> 说明：lead 第二次裁决列了 4 个 token；源码实际写法是 `policy.Nginx.SiteRootPrefixes = pluginapi.NginxPolicyWithSiteRoots(...)`，左侧的 `Nginx.` 也命中词表，因此第 5 条是必要的精确覆盖（已先行同步 lead），未扩大到词根级 gsub。

## 3. K2：G-22 设计层判定 —— 全量 F1 不可落地，触发 §9 复审

### 3.1 契约与架构张力

ADR-0076 §4 F1/F6 要求：docroot `<install>/sites/<domain>` 属主 `kore-site`、0755、文件 0644；父 `<install>/sites` 由安装用户 0755 且不可被 `kore-site` 或同组用户改写；拒绝 0777/group-writable docroot；复用 `handOverDataDir` 范式。G-01 要求内核不维护业务域名词表——`domain` 是 site 插件的能力概念。矛盾点：**F1 让内核预置 domain 目录，但内核不能知道 domain**。

### 3.2 G-22 设计层选项穷尽（先判定，未做代码调参）

| 路径 | 设计层判定 | 依据 |
| --- | --- | --- |
| A. 内核枚举/维护 domain 列表并预置目录 | **否决：G-01** | 等于把 site 插件的业务域名词表搬进内核；PLUGIN-PROTOCOL 明确内核只认 6 个特权能力与 `<plugin-id>:<action>` 语法 |
| B. 内核只收紧父 `<install>/sites`（0755、安装用户、不可写），domain 由 kore-site 自建 | **否决：生产形态不可达** | root 内核下插件降权以 `kore-site` 运行；VM 实测 TEST-1：0755 安装用户父目录下 `mkdir <domain>` → `Permission denied`；`internal/core/filewrite` 无 MkdirAll（只有受控写单文件），现有 `chown`/`chmod` root-action 的 `shapeKorePath` 只覆盖 `/etc` / `/var/lib` / `/var/log` / `/run/kore`，无 `<install>/sites`、无 mkdir 动作 |
| C. 把父 `<install>/sites` 交给 kore-site 或改成 group-writable「让插件写进去」 | **否决：F6 明令拒绝** | VM 实测 TEST-8：group-writable 父目录可被 kore-site 建子目录劫持；同组用户还可重命名/删除整个 `sites` 目录（TEST-6 对照：0755 父目录不可被改写） |
| D. 新增受控 root-action（domain 作为运行时不透明参数）由内核预置 domain 目录 | **设计层唯一可行方向，但本卡不可落地** | 须改 `pkg/pluginapi/rootpolicy.go`（已锁定）+ site `info.json` 声明新动作（G-14 协议变更、requires_kore 抬版、site 版本 minor、dist/sha 重打），属 D3/D4 且需新 ADR；D2 写域与顺序不允许 |

**G-22 结论**：设计层尚未穷尽到「无需改协议即可落地」的方案；任何落到 D2 的实现要么是 G-01 违规（A）、要么在生产 root 形态不可用（B）、要么违反 F6（C）。因此**不写 K2 生产代码**、不做半测量（例如只建空父目录冒充 K2），按 ADR-0076 §9 触发复审，回退分支保持 `/var/www`。

### 3.3 需新 ADR 前置与代价（供后续裁决）

1. **受控写闭集扩展**：新增一个 domain-agnostic 的目录预置 root-action，target 形状限 `^<install>/sites/[A-Za-z0-9._-]+$`（单段、拒绝 `..`、尾斜杠、软链），mode 窄校验 0755（docroot）/ 0644（普通文件），owner = `kore-<plugin-id>`；`chmod`/`chown` 现有闭集不得顺手放宽。
2. **内核预置合法路径**：domain 只能作为插件请求的**运行时不透明数据**流入，内核不解释、不缓存域名表；每次动作保留 root-action begin/end 审计；目录在安装内属 A 圈，不进 `changes.jsonl`（ADR-0023 §3.4 C）。
3. **G-14 协议动作**：site `info.json` 声明新动作 + `requires_kore` 抬到含该 root-action 的内核版本 + site minor bump + dist/sha 同步（D3）。
4. **配套**：backup 允许根同步 `<install>/sites`（D4，F5），真 nginx + curl 读权限 E2E（F3），`zero-intrusion-check` 断言新站点内容在安装根内（D5）。
5. **代价**：跨 pkg/pluginapi + 内核 + site + backup 四仓变更与发版；本地用户信任边界收紧（install 目录不再组可写）；requires_kore 抬版影响存量 site 升级路径（ADR-0076 §7）。任一前置不可达 → 转 §5 D 回退分支，维持 `/var/www`。

### 3.4 K2 VM 实测（真实系统用户，evidence/k2-contract.log）

`<install>` = `/tmp/k2-install`（世界可穿越），安装用户 `kore`；`kore-site` / `kore-nginx-ro` 为 VM 内真实系统用户。原文：

```text
parent=755 kore:kore /tmp/k2-install/sites
TEST-1 kore-site mkdir under install-owned 0755 parent
REJECT mkdir: cannot create directory ‘/tmp/k2-install/sites/example.com’: Permission denied
TEST-2 install user provisions domain dir for kore-site
docroot=755 kore-site:kore-site /tmp/k2-install/sites/example.com
index=644 kore-site:kore-site /tmp/k2-install/sites/example.com/index.html
TEST-3 kore-site writes inside own domain dir
ACCEPT kore-site write in own docroot
TEST-4 nginx-equivalent user reads 0644 file through 0755 dirs
read=hello
TEST-5 nginx-equivalent user cannot write docroot
REJECT touch: cannot touch '/tmp/k2-install/sites/example.com/nope.txt': Permission denied
TEST-6 kore-site cannot rename/delete parent sites dir
REJECT mv: cannot move '/tmp/k2-install/sites' to '/tmp/k2-install/sites-stolen': Permission denied
TEST-7 group-writable docroot rejected by contract check
ACCEPT mode=/tmp/k2-install/sites/example.com 755
REJECT group/other-writable /tmp/k2-install/sites/example.com mode=775
TEST-8 group-writable parent hijack observation (why F6 forbids)
OBSERVE group-writable parent hijackable: kore-site created child
```

判读：契约本身（0755 + kore-site 属主 + 0644 文件）WORKS（TEST-2/3/4/5），父目录 0755 不可被插件改写（TEST-6），group-writable 被拒且有真实劫持风险（TEST-7/8）；**但 kore-site 自己建不进 domain 目录（TEST-1）**，印证 §3.2 B 否决、必须走 D（新 ADR + 协议）。

## 4. VM 验证：命令 + 退出码 + 原文

环境：Ubuntu 24.04.5 LTS（临时域 `kore-d2`，4 vCPU / 4 GiB / 20 GiB overlay，IP 192.168.122.202），Go 1.26.8 官方 tarball（`tar -hxzf` 解引用，规避 Debian GOROOT 相对符号链接坑，sha256 `d0f743b3…`），gcc 13.3.0（VM 内 `apt-get install build-essential`）。宿主只读 tar 快照源码入 VM；宿主/VM 四处 sha256 一致（`source-sha256-host.txt` = `source-sha256.log`）：`filewrite.go=a8157f2f…`、`filewrite_test.go=ab9726ab…`、`serve_runtime.go=f793d105…`、`thin-shell-check.sh=a2235285…`。`gofmt -w` 只作用于我的三个 Go 文件并拷回工作区（顺带把 serve_runtime.go 既有字段对齐归一，语义不变）。

统一前置（VM 内）：

```bash
cd /home/kore/d2/src
export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1
```

| 命令（VM 内，逐条退出码见 `*.exit`） | 退出码 | 关键输出（`*.log`） |
| --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64`（go-version.log） |
| `gofmt -l cmd/kored/filewrite.go cmd/kored/filewrite_test.go cmd/kored/serve_runtime.go` | 0 | 无输出（gofmt-mine.log） |
| `gofmt -l .` | 0 | 无输出（gofmt-all.log） |
| `go vet ./...` | 0 | 无诊断（vet.log） |
| `go test -count=1 -timeout 200s ./...` | 0 | 16 包 `ok`：`cmd/kored 21.263s`、`supervisor 11.736s`、`httpapi 9.811s` 等（test.log） |
| `go test -race -count=1 -timeout 600s ./...` | 0 | 全包 `ok`，`grep -c DATA RACE` 三份日志均 0（race.log） |
| `go test -count=1 -timeout 200s -v -run 'TestNewFileWriteOptionsSiteRoot' ./cmd/kored` | 0 | 两个新用例 `--- PASS`（k1only.log） |
| `go test -race -count=1 -timeout 600s -v -run 'TestNewFileWriteOptionsSiteRoot' ./cmd/kored` | 0 | 同上，零 DATA RACE（k1race.log） |
| `cd pkg/pluginapi && go test -race -count=1 -timeout 600s ./...` | 0 | D1 helper 所在 module 零回归（pluginapi-race.log） |
| `bash scripts/thin-shell-check.sh`（宿主，纯 grep 门禁） | 0 | `4 pass, 0 fail（扫描 219 个可执行 .go 文件）` |

K1 verbose 原文：

```text
=== RUN   TestNewFileWriteOptionsSiteRootInjection
--- PASS: TestNewFileWriteOptionsSiteRootInjection (0.00s)
=== RUN   TestNewFileWriteOptionsSiteRootKeepsCertAuth
--- PASS: TestNewFileWriteOptionsSiteRootKeepsCertAuth (0.00s)
PASS
ok  github.com/pengtang1024/kore/cmd/kored 0.007s
```

失败与纠偏（如实记录，未原参数重试）：① 首轮源码快照误用 `--exclude='dist'` 把 `web/dist` 一起排除 → `web/embed.go:107:944: pattern dist/alert-rules.js: no matching files found`，vet/test/-race 全挂；改为锚定 `--exclude='./dist'` 重打包并重传后全绿。② 首轮 `gofmt -l .` 列出我的 `serve_runtime.go`（加注释后字段对齐需归一）；VM 内 `gofmt -w` 三个文件并拷回。③ 首轮 K1 单测把整策略与 `DefaultNginxPolicy()` 全字段比对，忽略 class auth 目录必然存在 → FAIL（`want AuthFilePrefixes:[]` vs got `[/etc/sysctl.d/ /etc/nginx/conf.d/ /etc/ssh/sshd_config.d/]`）；改为「未注入基线策略 + 只替换 SiteRootPrefixes」后 PASS。

## 5. 精确豁免自证（命令 + 退出码 + 原文）

改前 / 改后 / 两条反例的逐字原文见 `.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gate-exemption-evidence.txt`。摘要：

```text
# 改前
[FAIL] 可执行代码出现业务域词（词首匹配）
       ./cmd/kored/filewrite.go:26:const installRootSitesSubdir = "/sites"
       ./cmd/kored/filewrite.go:70:  policy.Nginx.SiteRootPrefixes = pluginapi.NginxPolicyWithSiteRoots(
       ./cmd/kored/filewrite.go:71:   []string{installDir + installRootSitesSubdir}).SiteRootPrefixes
thin-shell-check: 3 pass, 1 fail（扫描 219 个可执行 .go 文件）  exit=1
# 改后
thin-shell-check: 4 pass, 0 fail（扫描 219 个可执行 .go 文件）  exit=0
# 反例①（其它文件 /sites）
./cmd/kored/zz-d2-gate-neg.go:3:var d2Neg = []string{installDir + "/sites"}   NEG1_exit=1
# 反例②（本文件 site.create）
./cmd/kored/filewrite.go:134:var d2GateNeg = "site.create"   NEG2_exit=1
```

临时反例文件与追加行均在同一次执行内删除/还原；工作区无残留。

## 6. 未验证项 / D3 放行判定

- **K2 属主契约未落地**：§3 判定触发复审；本报告的真实用户/权限实测是**契约形状验证**，不是某个 K2 生产代码路径的测试（本卡刻意不写 K2 生产代码）。site 默认根继续 `/var/www/<domain>`（ADR-0069 accepted 原文不替代）。
- **未做真 nginx E2E**：F3「0755/0644 下 worker 可读」只用 `cat` 等价用户验证（TEST-4），未跑真 nginx + curl；未验证 `disable_symlinks on` 在实际 vhost 渲染中的落位（D1 只验 SDK）。
- **未验证 backup 允许根**（F5）与 requires_kore 抬版后的存量升级路径（ADR-0076 §9 #3/#4）。
- **TOCTOU**：D1 SDK 校验先于原子写、校验后软链可替换的残余风险仍在；K2 文件系统属主契约未落地，不能声称已由内核消除。
- **macOS 祖先软链 fail-closed 代价**（D1 spec 0011 §5）：注入前缀若经 `/tmp → /private/tmp` 等祖先软链会被误拒；本卡未做 macOS 验证。
- **未跑 `make check` 全量 21 段**：本卡只跑 gofmt/vet/test/-race + thin-shell-check（完成判据所列）；其它门禁由 lead 统一处理。
- **D3 放行：否**。前置为：lead/architect 对 §9 复审给出新 ADR（§3.3）→ 协议动作与 requires_kore 抬版 → K2 代码与实测 → 才允许 site 默认根切换。在此之前不得改 site 默认根。

## 7. 证据索引与清理

- 本报告：`kore/.agents/verify/site-root-d2-round23.md`。
- VM 证据：`kore/.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/`：`k2-contract.log`、`gates-driver.log`、`gofmt-mine|gofmt-all|vet|test|race|k1only|k1race|pluginapi-race`.{`log,exit`}、`gate-exemption-evidence.txt`、`source-sha256{,-host}.txt`、`source-snapshot-sha256.txt`、`go-tarball-sha256.txt`、`go-version.log`、`vm-os.txt`、`vm-ifaddr.log`、`virt-install.log`、`vm-disk-create.log`、`vm-state.log`、`transfer.log`。
- 清理：`virsh destroy kore-d2` → `virsh undefine kore-d2 --remove-all-storage` → 删除 `/mnt/data/vm/kore-d2-{base.img,qcow2,seed.iso}`；一次性 ssh 私钥 / seed / user-data / meta-data / 快照包与 VM 内一次性脚本已删除；未打印凭据。
- 未提交、未 push、未打 tag；运行态（`.kore-local*` / `data` / `run` / `logs` / `bin/kored` / 8787）零改动。
