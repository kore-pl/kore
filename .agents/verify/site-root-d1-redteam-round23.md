# 站点根 D1 蓝军反例审与独立复跑（round23）

> 角色: verifier / red-team（d1-redteam）· 日期: 2026-12-12 13:12:25 +08:00 · 前置: ADR-0076（proposed）§3 P1/P2、§4 F2/F6、§7、§9 #1、§10 D1
> 写域: 仅 `.agents/specs/0010-siteroot-d1-verification/**` 与本文件。宿主只读；一切 go 命令在临时 Ubuntu 24.04 VM 内；未提交 / push / tag、未碰运行态、未打印凭据；VM 已清理。
> 完整证据（命令 / 退出码 / 逐条原文）：`.agents/specs/0010-siteroot-d1-verification/spec.md` 与 `evidence/ubuntu-noble/`。

## 0. 结论先行

| 判据 | 结果 |
| --- | --- |
| VM 内 gofmt / `go vet ./...` / `go test -count=1 -timeout 200s ./...` / `go test -race ...` | **全绿**，退出码全 0，零 DATA RACE |
| 任务书列名软链反例（config / data / plugin-data / sites-evil / /etc / / / 悬空 / ELOOP）× root + alias | **全部 REJECT**，错误含「原文 → 真实路径」 |
| 词法反例（\$ / ../ / 尾斜杠 / 重复分隔符 / 边界兄弟 / / / /etc / 相对 / 空白名单） | 全部 REJECT |
| 正例（安装内真目录 / 未创建站点 / 前缀内软链 / /var/www / 显式 root） | 全部 ACCEPT |
| DefaultNginxPolicy 默认只 `/var/www/`；helper 其它字段原样 | 满足（整结构 DeepEqual） |
| **软链逃逸是否真正挡住** | **部分挡住**：站点目录自身软链全挡；**2 类新绕过未挡** |
| **D1 是否放行 D2** | **否，不放行**（ADR-0076 §9 #1 已被蓝军触发，须重审 P2 / 或转 E v3） |

## 1. 独立性与方法

- 不复用实现者结论：另写 7 个蓝军测试函数（`evidence/ubuntu-noble/redteam_siteroot_test.go`），真目录 + 真 `os.Symlink` + 真哨兵文件（admin.hash / state.db / token / plugin.token / sites-evil/leak.txt），在 VM 内与作者测试同包编译运行；作者 7 函数亦逐条复跑。
- 源码来自宿主工作区只读副本（含未提交 D1 改动），host / VM-copy / VM 内三处 sha256 一致；宿主未跑任何 go 命令。
- 环境：Ubuntu 24.04.5 LTS VM（临时域 `kore-d1-redteam`）、Go 1.26.8、`GOWORK=off`、`GOCACHE=/home/kore/gocache`、`CGO_ENABLED=1` + gcc 13.3.0；VM 用完 `destroy + undefine --remove-all-storage`，清理后仅剩两台既有 Windows 域。
- 失败原文已留存、未原参数重试：① `ROOT_COPY_FAILED`（/tmp 命名空间与 dsh-root 不共享）② `Bad owner or permissions on /etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf`（ssh 加 `-F /dev/null`）③ `No space left on device`（qcow2 3.5G → resize 20G + `apt-get -f install`）。

## 2. VM 证据（命令 + 退出码 + 关键输出）

```text
$ cd /home/kore/d1/pluginapi && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1
$ gofmt -l .                                          [exit 0]  无输出
$ go vet ./...                                        [exit 0]  无诊断
$ go test -count=1 -timeout 200s ./...                 [exit 0]  ok .../pluginapi 0.037s ; ok .../pluginapitest 0.005s
$ go test -race -count=1 -timeout 200s ./...           [exit 0]  ok .../pluginapi 1.156s ; ok .../pluginapitest 1.021s
$ go test -count=1 -timeout 200s -v -run 'TestNginxPolicyWithSiteRootsKeepsDefaults|TestSiteRoot' .
                                                      [exit 0]  7 函数 PASS，12 软链 + 9 词法 REJECT
$ go test -count=1 -timeout 200s -v -run 'TestRedTeam' .
                                                      [exit 0]  7 函数 PASS，逐条原文如下
$ go test -race -count=1 -timeout 200s -v -run 'TestRedTeam' .
                                                      [exit 0]  零 DATA RACE
```
退出码文件：`gofmt/vet/test/race/author-verbose/redteam-verbose/redteam-race.exit` 全为 `0`。

## 3. 反例原文（逐条，`<tmp>` = 当轮 t.TempDir()）

```text
REJECT 软链→install/config/root: … root 站点根 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/rt-0.example.com" → 真实路径 "<tmp>/config"（允许：/var/www/、<tmp>/sites/）
REJECT 软链→install/config/alias: … alias alias 目标 … 原文 "<tmp>/sites/rt-0.example.com" → 真实路径 "<tmp>/config"（…）
REJECT 软链→install/data{,/plugin-data}/root|alias: … → 真实路径 "<tmp>/data" / "<tmp>/data/plugin-data"（…）
REJECT 软链→兄弟目录sites-evil/root|alias: … → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链→/etc/root|alias: … → 真实路径 "/etc"（…）
REJECT 软链→//root|alias: … → 真实路径 "/"（…）
REJECT 悬空软链→config-missing/root|alias: … → 真实路径 "<tmp>/config-missing"（…）
REJECT 相对软链→../config/root|alias: … → 真实路径 "<tmp>/config"（…）
REJECT 软链→敏感文件config/admin.hash/root|alias: … → 真实路径 "<tmp>/config/admin.hash"（…）
REJECT 链式软链→../sites-evil/root|alias: … → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链环ELOOP/root|alias: … realpath 解析失败（fail-closed）：原文 "<tmp>/sites/rt-loop.example.com" —— EvalSymlinks: too many links
REJECT EACCES软链/root|alias: … realpath 解析失败（fail-closed）：原文 "<tmp>/sites/locked/x.example.com" —— lstat …: permission denied
REJECT 变量/点点逃逸/尾斜杠/重复分隔符/根//前缀本身/sites-evil边界//etc/相对路径/alias变量/alias边界/白名单为空  （词法门，原句见 spec.md §4.2）
ACCEPT 安装内真目录/root|alias ; 前缀内软链/root|alias ; 未创建的新站点/root|alias ; 显式root(/var/www)/默认策略|注入后
```
逐字未缩写原文：`evidence/ubuntu-noble/redteam-verbose.log` 与 `author-verbose.log`。

## 4. 独立发现（决定放行）

1. **[P0] 前缀自身软链绕过**：`checkRealpathInPrefixes:721-729` 把「允许前缀自身是软链」的解析落点也当合法。把 `<install>/sites` 整体换成指向 `<install>/config` 的软链后，`root`/`alias` 均 **ACCEPT**，原文 `"<tmp>/sites/d.example.com" → 真实路径 "<tmp>/config/d.example.com"`（哨兵 admin.hash 在该目录内）。ADR-0076 §4 F6 的安装目录组可写前提使该替换现实可行。
2. **[P0] 悬空中间软链绕过**：`evalSymlinksAllowMissing:756-767` 的 ENOENT 回退只对末段做 `Lstat`；`sites/link → ../config-missing` + `/sub` 两级不存在时，`root`/`alias` 均 **ACCEPT**：`原文 "<tmp>/sites/link/sub" → 真实路径 <install>/config-missing/sub（当前尚不存在）`。目录日后被创建即可经 HTTP 暴露。作者用例只覆盖末段悬空软链，未覆盖此形态。
3. **[P1] `disable_symlinks` 缺口**：ADR-0076 §3 P2 要求核对，但 `nginxconf.go:550-574` allowlist 与 :131-164 拒绝表都无该指令，vhost 无法写，nginx 层无纵深防御。
4. **[已知] TOCTOU**：`filewrite.go:416-425` 校验先于原子写，ADR-0076 §7 已登记；D1 不解决。

## 5. 放行裁决

**不放行 D2。** D1 完成判据（vet/test/-race 全绿、任务书反例全 REJECT、默认未改、报告落盘）都满足，但蓝军发现的两类绕过恰好命中 ADR-0076 §9 #1「realpath 无法在 v2 受控写内阻止软链逃逸 → 重审 P2 / 转 E（v3）」。放行前须：① 去掉/收紧前缀自身软链 carve-out，改由 D2 注入确认过是真实目录的 resolvedPrefix；② ENOENT 回退逐段 `Lstat` 中间路径组件并对悬空链 fail-closed；③ 按 P2 补 `disable_symlinks on` 窄校验或由 ADR 明文重审豁免；④ D2 K2 保证 `<install>` / `<install>/sites` 不可被插件或同组用户改写。在此之前 site 默认根继续 `/var/www/<domain>`（不触发 ADR-0069 §5 R2）。
