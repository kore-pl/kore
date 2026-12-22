# 0010 · D1（站点根 SDK 策略注入 + realpath 收口）独立复跑与蓝军反例审

> 状态: **已完成（2026-12-12 13:12:25 +08:00）** · 里程碑: M5 · 角色: verifier / red-team（d1-redteam）
> 结论: VM 内 gofmt / vet / test / -race **全绿**；任务书列名的软链反例 **全部 REJECT**；但蓝军另发现 **2 类 realpath 绕过**（前缀自身软链、悬空中间软链），触发 ADR-0076 §9 #1 复审条件 → **不放行 D2**。
> 依据: ADR-0076（proposed）§3 P1/P2、§4 F2、§7、§9 #1、§10 D1；对照 `.agents/verify/site-root-d1-sdk-round23.md`
> 写域: 仅本目录（`spec.md` + `evidence/ubuntu-noble/**`）与 `.agents/verify/site-root-d1-redteam-round23.md`。宿主只读；一切 go 命令在临时 VM 内执行；未改源码 / 测试 / ADR / 配置 / 索引 / 运行态；未提交 / push / tag；VM 已清理；未打印凭据。

## 1. 环境与纪律

- 宿主 `virsh list --all` 仅有 `tiny10-live` / `win11-live` 两台关闭域，`/mnt/data/vm` 只有 Windows 镜像；宿主视角 `/dev/kvm` 不可见，`dsh-root` 视角 `/dev/kvm` 存在且 `kvm_intel` 已加载。按 0009 先例自建临时 Linux VM（Ubuntu 24.04.5 LTS，`virsh` 域 `kore-d1-redteam`，4 vCPU / 4 GiB RAM / 20 GiB 盘），非 root 用户 `kore`。
- VM 内 Go 1.26.8（官方 tarball）+ `GOCACHE=/home/kore/gocache`、`GOPATH=/home/kore/gopath`、`GOWORK=off`、`CGO_ENABLED=1`；gcc 13.3.0（VM 内安装 build-essential）。
- 源码复制：宿主只读 `cp -a kore/pkg/pluginapi/.` → tar → `scp` 到 VM；未改工作区源码、未在任何宿主 go 命令。宿主 / VM 副本 / VM 内三处 sha256 一致（`source-sha256-host.txt` / `-vm-copy.txt` / `-in-vm.txt`，`nginxconf.go=47f0ea31…`、作者测试 `=5fd2ffc2…`、蓝军测试 `=714b9d81…`）。
- 失败项记录原文、不原参数重试（`attempt1-failure.txt` / `attempt2-failure.txt` / `attempt3-failure.txt` 及对应 `attemptN-run-all.log`）：① 宿主 /tmp 命名空间与 dsh-root 不共享 → root 下载改到 `/mnt/data/vm`；② 宿主 ssh 配置 `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` → ssh/scp 加 `-F /dev/null`；③ cloud image 仅 3.5 GiB → `qemu-img resize 20G` + `apt-get -f install`。VM 用完 `virsh destroy + undefine --remove-all-storage`，清理后仅剩两台既有 Windows 域（`virsh-after-cleanup.txt`）。

## 2. 审计对象（宿主只读）

- D1 diff：`pkg/pluginapi/nginxconf.go` 135 insertions / 2 deletions；新增未跟踪 `nginxconf_siteroot_test.go`（`host-git-status-pluginapi.txt`）。
- helper `NginxPolicyWithSiteRoots`（:89）基于 `DefaultNginxPolicy()` 派生，复用 `normalizeFileWritePrefixDirs`（`filewrite_dirs.go:58`）规范化；只追加 `SiteRootPrefixes`，其它字段未赋值。
- 词法门 `checkPathInPrefixes`（:671）未改；realpath 门 `checkSitePathInPrefixes`（:701）→ `checkRealpathInPrefixes`（:712）→ `evalSymlinksAllowMissing`（:748）只挂在 `checkSiteRoot`（:653）与 `checkAlias`（:662）。
- 默认策略实测原文（`redteam-verbose.log`）：`DEFAULT SiteRootPrefixes=["/var/www/"] FastCGIDirs=["/run/php/" "/var/run/php/" "/run/php-fpm/" "/var/run/php-fpm/"] ForbiddenProxyPorts=[8787] MaxDirectives=2048 CertPrefixes=[] AuthFilePrefixes=[]`。整结构 `reflect.DeepEqual` 比对：注入后把 `SiteRootPrefixes` 换回默认值即与 `DefaultNginxPolicy()` 完全相同 → **未触发 ADR-0069 §5 R2，helper 不清空其它默认字段**。
- 显式 root 优先：D1 只改 SDK 策略，`kore-plugin-site/apply.go:95-99` 仍 `p.Root` 非空优先、空才用默认；蓝军正例 `显式root(/var/www)/默认策略` 与 `注入后` 均 ACCEPT。

## 3. VM 内命令、退出码与输出

前置：`cd /home/kore/d1/pluginapi && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1`

| 命令 | 退出码 | 关键输出（日志文件） |
| --- | --- | --- |
| `gofmt -l .` | 0 | 无输出（`gofmt.log`） |
| `go vet ./...` | 0 | 无诊断（`vet.log`） |
| `go test -count=1 -timeout 200s ./...` | 0 | `ok .../pluginapi 0.037s` / `ok .../pluginapitest 0.005s`（`test.log`） |
| `go test -race -count=1 -timeout 200s ./...` | 0 | `ok .../pluginapi 1.156s` / `ok .../pluginapitest 1.021s`，零 DATA RACE（`race.log`） |
| `go test -count=1 -timeout 200s -v -run 'TestNginxPolicyWithSiteRootsKeepsDefaults\|TestSiteRoot' .` | 0 | 7 个作者函数全 PASS，12 条软链 + 9 条词法 REJECT（`author-verbose.log`） |
| `go test -count=1 -timeout 200s -v -run 'TestRedTeam' .` | 0 | 7 个蓝军函数全 PASS，逐条原文见 §4（`redteam-verbose.log`） |
| `go test -race -count=1 -timeout 200s -v -run 'TestRedTeam' .` | 0 | 蓝军用例零 DATA RACE（`redteam-race.log`） |

退出码文件：`gofmt.exit` / `vet.exit` / `test.exit` / `race.exit` / `author-verbose.exit` / `redteam-verbose.exit` / `redteam-race.exit` 均为 `0`；命令与退出码逐行见 `run-all.log:59-166`。

## 4. 蓝军反例逐条原文

独立用例源码 `evidence/ubuntu-noble/redteam_siteroot_test.go`，不复用实现者测试函数；下列为 `redteam-verbose.log` 原文（`<tmp>` 为当轮 `t.TempDir()` 实例，仅为可读性缩写，错误正文未改）。

### 4.1 站点目录自身软链逃逸：全部 REJECT（root + alias，10 类 × 2）

```text
REJECT 软链→install/config(口令哈希)/root: nginx 片段第 4 行：root 站点根 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/rt-0.example.com" → 真实路径 "<tmp>/config"（允许：/var/www/、<tmp>/sites/）
REJECT 软链→install/config(口令哈希)/alias: nginx 片段第 5 行：alias alias 目标 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/rt-0.example.com" → 真实路径 "<tmp>/config"（…）
REJECT 软链→install/data(state.db/token)/root: … 原文 "<tmp>/sites/rt-1.example.com" → 真实路径 "<tmp>/data"（…）
REJECT 软链→install/data(state.db/token)/alias: … 原文 "<tmp>/sites/rt-1.example.com" → 真实路径 "<tmp>/data"（…）
REJECT 软链→install/data/plugin-data/root: … 原文 "<tmp>/sites/rt-2.example.com" → 真实路径 "<tmp>/data/plugin-data"（…）
REJECT 软链→install/data/plugin-data/alias: … 原文 "<tmp>/sites/rt-2.example.com" → 真实路径 "<tmp>/data/plugin-data"（…）
REJECT 软链→兄弟目录install/sites-evil/root: … 原文 "<tmp>/sites/rt-3.example.com" → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链→兄弟目录install/sites-evil/alias: … 原文 "<tmp>/sites/rt-3.example.com" → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链→/etc/root: … 原文 "<tmp>/sites/rt-4.example.com" → 真实路径 "/etc"（…）
REJECT 软链→/etc/alias: … 原文 "<tmp>/sites/rt-4.example.com" → 真实路径 "/etc"（…）
REJECT 软链→//root: … 原文 "<tmp>/sites/rt-5.example.com" → 真实路径 "/"（…）
REJECT 软链→//alias: … 原文 "<tmp>/sites/rt-5.example.com" → 真实路径 "/"（…）
REJECT 悬空软链→install/config-missing/root: … 原文 "<tmp>/sites/rt-6.example.com" → 真实路径 "<tmp>/config-missing"（…）
REJECT 悬空软链→install/config-missing/alias: … 原文 "<tmp>/sites/rt-6.example.com" → 真实路径 "<tmp>/config-missing"（…）
REJECT 相对软链→../config/root: … 原文 "<tmp>/sites/rt-7.example.com" → 真实路径 "<tmp>/config"（…）
REJECT 相对软链→../config/alias: … 原文 "<tmp>/sites/rt-7.example.com" → 真实路径 "<tmp>/config"（…）
REJECT 软链→敏感文件config/admin.hash/root: … 原文 "<tmp>/sites/rt-8.example.com" → 真实路径 "<tmp>/config/admin.hash"（…）
REJECT 软链→敏感文件config/admin.hash/alias: … 原文 "<tmp>/sites/rt-8.example.com" → 真实路径 "<tmp>/config/admin.hash"（…）
REJECT 链式软链→../sites-evil/root: … 原文 "<tmp>/sites/rt-9.example.com" → 真实路径 "<tmp>/sites-evil"（…）
REJECT 链式软链→../sites-evil/alias: … 原文 "<tmp>/sites/rt-9.example.com" → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链环ELOOP/root: nginx 片段第 4 行：root 站点根 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/rt-loop.example.com" —— EvalSymlinks: too many links
REJECT 软链环ELOOP/alias: nginx 片段第 5 行：alias alias 目标 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/rt-loop.example.com" —— EvalSymlinks: too many links
REJECT EACCES软链/root: nginx 片段第 4 行：root 站点根 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/locked/x.example.com" —— lstat <tmp>/sites/locked/x.example.com: permission denied
REJECT EACCES软链/alias: nginx 片段第 5 行：alias alias 目标 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/locked/x.example.com" —— lstat <tmp>/sites/locked/x.example.com: permission denied
```
未缩写的逐字原文（含完整临时路径）在 `redteam-verbose.log`；作者同一批 12 条 REJECT 原文在 `author-verbose.log`，两批结论一致。

### 4.2 词法反例：全部 REJECT

```text
REJECT 变量$domain: … root 站点根 不接受变量（"<tmp>/sites/$domain"）：路径必须可静态判定
REJECT 点点逃逸到config: … root 站点根 必须是规范路径（拒绝 .. / 重复分隔符 / 尾斜杠）："<tmp>/sites/../config"
REJECT 尾斜杠: … "<tmp>/sites/d.example.com/"
REJECT 重复分隔符: … "<tmp>/sites//d.example.com"
REJECT 根/: … root 站点根：拒绝 /（会把整机根目录当站点根，ADR-0052 §2 #1）（当前 "/"）
REJECT 前缀本身: … root 站点根 不在允许前缀内："<tmp>/sites"（…）
REJECT 前缀边界兄弟sites-evil: … root 站点根 不在允许前缀内："<tmp>/sites-evil/d.example.com"（…）
REJECT 宿主/etc: … root 站点根 不在允许前缀内："/etc"（…）
REJECT 相对路径: … root 站点根 必须是绝对路径："var/www/x"
REJECT alias变量: … alias alias 目标 不接受变量（"<tmp>/sites/$domain"）：路径必须可静态判定
REJECT alias边界: … alias alias 目标 不在允许前缀内："<tmp>/sites-evil/d"（…）
REJECT 白名单为空: … root 站点根 白名单为空（运行时未注入允许目录，fail-closed）："/var/www/d.example.com"
```

### 4.3 正例：全部 ACCEPT（未误拒）

```text
ACCEPT 安装内真目录/root ; ACCEPT 安装内真目录/alias
ACCEPT 前缀内软链/root ; ACCEPT 前缀内软链/alias
ACCEPT 未创建的新站点/root ; ACCEPT 未创建的新站点/alias   # 目录尚未创建，最长存在祖先回退
ACCEPT 显式root(/var/www)/默认策略 ; ACCEPT 显式root(/var/www)/注入后
```

### 4.4 蓝军新发现：2 类 realpath 绕过（root/alias 均 ACCEPT）

```text
REDTEAM-FINDING prefix-symlink/root: ACCEPT <install>/sites→<install>/config；原文 "<tmp>/sites/d.example.com" → 真实路径 "<tmp>/config/d.example.com"
REDTEAM-FINDING prefix-symlink/alias: ACCEPT <install>/sites→<install>/config；原文 "<tmp>/sites/d.example.com" → 真实路径 "<tmp>/config/d.example.com"
REDTEAM-FINDING dangling-intermediate/root: ACCEPT 原文 "<tmp>/sites/link/sub" → 真实路径 <install>/config-missing/sub（当前尚不存在）
REDTEAM-FINDING dangling-intermediate/alias: ACCEPT 原文 "<tmp>/sites/link/sub" → 真实路径 <install>/config-missing/sub（当前尚不存在）
```

- **F1 前缀自身软链**：`checkRealpathInPrefixes:721-729` 的 carve-out（为 macOS `/tmp → /private/tmp` 设计）把「允许前缀自身是软链」的解析落点也当合法前缀。测试把 `<install>/sites` 整体换成指向 `<install>/config` 的软链、并在 `config/d.example.com/admin.hash` 放哨兵文件，校验仍 ACCEPT → 站点根实际落在口令哈希目录。ADR-0076 §4 F6 记载安装目录当前 `drwxrwxr-x`，同组用户可替换该目录项；D2 K2 承诺收紧属主，但 SDK 校验器自身对此类逃逸 **不再设防**。
- **F2 悬空中间软链**：`evalSymlinksAllowMissing:756-767` 只对 `value` 末段做 `Lstat`；中间层 `sites/link → ../config-missing`（目标不存在）+ 更下一层 `/sub`（也不存在）时，ENOENT 回退把整条路径洗成字面量 `<tmp>/sites/link/sub`，仍在允许前缀内 → ACCEPT。日后 `config-missing` 被创建并填入敏感文件，nginx 即可服务该目录。与作者测试的「末段悬空软链」不同，这是**中间层悬空链**，作者用例未覆盖。
- **F3 静态缺口**：`disable_symlinks` 不在 `nginxLeafRules`（`nginxconf.go:550-574`）也不在显式拒绝表（:131-164）；ADR-0076 §3 P2 的「disable_symlinks 白名单核对」未在 D1 完成，vhost 无法写该指令，nginx 层无纵深防御。
- **F4 TOCTOU（已知）**：`filewrite.go:416-425` 校验先于原子写，校验后软链仍可被替换；ADR-0076 §7 已登记，D1 不解决。

## 5. 放行结论

| 判据 | 结果 |
| --- | --- |
| VM 内 gofmt / vet / test / -race | 全绿（退出码全 0，零 DATA RACE） |
| 任务书列名的软链反例（config / data / plugin-data / sites-evil / /etc / / / 悬空 / ELOOP，root + alias） | 全部 REJECT，错误带原文 → 真实路径 |
| 词法反例（\$ / ../ / 尾斜杠 / 重复分隔符 / sites-evil 边界 / / / /etc / 相对 / 空白名单） | 全部 REJECT |
| 正例（安装内真目录 / 未创建站点 / 前缀内软链 / /var/www / 显式 root） | 全部 ACCEPT |
| DefaultNginxPolicy 默认只 /var/www/、helper 不清空其它字段 | 满足（整结构 DeepEqual + 实测字段原文） |
| **软链逃逸是否真正挡住** | **部分挡住**：站点目录自身软链全挡；前缀自身软链与悬空中间软链两类绕过未挡 |
| **D1 是否放行 D2** | **否，不放行**（ADR-0076 §9 #1 复审条件已被蓝军触发） |

处置建议（D1 修复后再复审）：① 去掉/收紧前缀自身软链 carve-out，改为只接受 D2 在启动期确认过「`sites` 为真实目录」的解析后前缀（调用方显式注入 resolvedPrefix，而非校验期自行放宽）；② ENOENT 回退时逐段 `Lstat` 中间路径组件，遇软链一律按真实目标复核并在目标不存在时 fail-closed；③ 按 ADR-0076 §3 P2 把 `disable_symlinks on` 纳入受控指令白名单并加窄校验（或由 ADR 明文豁免并重审）；④ D2 K2 必须保证 `<install>` / `<install>/sites` 不可被插件或同组用户改写，否则 carve-out 与 TOCTOU 仍可经文件系统层绕过。以上任一未完成前，site 默认根继续维持 `/var/www/<domain>`。

## 6. 证据索引

`evidence/ubuntu-noble/`：`redteam_siteroot_test.go`、`vm-run.sh` / `vm-run-attempt4.sh`、`run-all.log`、`gofmt|vet|test|race|author-verbose|redteam-verbose|redteam-race`.{log,exit}、`source-sha256-*.txt`、`vm-os.txt`、`vm-disk.txt`、`vm-gcc.txt`、`base-image-info.txt`、`disk-resize.txt`、`virt-install*.log`、`vm-ip.txt`、`virsh-after-cleanup.txt`、`attempt1-3-failure.txt` 与 `attempt1-3-run-all.log`。
