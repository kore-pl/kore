---
title: "R5 最终门禁：真 nginx E2E + 独立蓝军反例 + 存量升级/zero-intrusion —— 不放行默认根切换"
date: 2026-12-12
owner: site-root-r5（独立 verifier / red-team，G-09）
gate: G-07 / G-09 / G-14 / G-29 / G-30 / G-31
status: FAIL（R5-a PASS、R5-c PASS，R5-b 有 4 条实机 ACCEPT → ADR-0079 §4 #2 触发）
---

# R5 最终门禁报告（round23，独立复核）

## 0. 结论先行

- **R5 是否全过？否。** R5-a（真机正例）与 R5-c（升级路径 / zero-intrusion）通过；R5-b 蓝军反例中 **4 条应 REJECT 却返回 HTTP 200**（三位 mode 契约被绕过），按 ADR-0079 §4 #2 判定为攻击面未收口。
- **site 默认根能否切换到 `<install>/sites/<domain>`？不能。** 按 ADR-0079 状态行与 §3.2 顺序硬约束「R5 蓝军反例未全过、R2 内核未发版前，site 默认根不得切换」，维持 §4 B 分支：默认根继续 `/var/www/<domain>`；须先修形状并重跑 R5 全绿，再由 lead 裁决。
- **R5-a 核心已真机证实**：真 kored v0.1.19 + site 0.12.0 + backup 0.7.1 + 真 nginx 1.24.0，`curl http://r5.test/` 由 `www-data` worker 读到 `<install>/sites/r5.test/index.html`（0755 目录 / 0644 文件），`HTTP/1.1 200 OK`，body `R5-F3-INSTALL-ROOT-OK`。这一条不是契约形状脚本，而是真系统进程链。
- **蓝军实证缺陷（产品缺陷，非环境性、非判据问题）**：`internal/core/privilege/dirprovision.go` 的 `verifyExistingDir` / `platform.VerifyOwner` 用 `info.Mode().Perm()` 比对 mode，屏蔽了 setuid(4xxx)/setgid(2xxx)/sticky(1xxx) 位。于是已存在的 `4755`/`2755`/`1755` 目录、以及含 `4755` 文件的 docroot 全部被当作 `0755` 幂等 no-op 接受，审计还谎报 `mode=0755 created=false`。
- 诚实边界：本轮是隔离 VM 内真机验证，不外推宿主生产；未改任何源码 / 配置 / 门禁；未提交 / push / tag；口令与令牌未打印、未入库。

## 1. 环境与纯净源码（可复现前置）

| 项 | 值 / 命令 | 退出码 / 原文 |
| --- | --- | --- |
| VM | `kore-r5`，Ubuntu 24.04.5 LTS（Noble），`192.168.122.138` | `EXIT[seed]=0`、`EXIT[disk]=0`、`EXIT[virt-install]=0`、`EXIT[dominfo]=0` |
| SSH | `ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -i <一次性key> kore@IP` | `EXIT[ssh-ready]=0` |
| Go | 官方 tarball `go1.26.8.linux-amd64.tar.gz`，`tar -hxzf` | `SHA_GO=d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`、`go version go1.26.8 linux/amd64` |
| nginx | VM 内 apt 装，`nginx -v` | `nginx version: nginx/1.24.0 (Ubuntu)` |
| 源码 | `git archive <tag>`，宿主/VM sha 见 `r5c-prep.log` 与证据目录 | kore v0.1.19 `26eda991…`、v0.1.17 `4e50293…`、site v0.12.0 `c79a804…`（dist `2e13d9a0…`）、site v0.11.1 `25c6712…`、backup v0.7.1 `e001cae…` |
| 构建 | `make web-dist` 后 `go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=…" -o kored-0.1.19/0.1.17 ./cmd/kored` | `BUILD[kore19]=0`、`BUILD[kore17]=0`，`kored 0.1.19` / `kored 0.1.17` |
| backup 包 | VM 内 `make dist` | `DIST[backup]=0`，`da7cd0dc71e55370c2d7ed42737252622451181ee5e8f58cb8ef7ecdb8cc8669`（与 R4 报告一致） |
| 安装根 | `/home/kore/install`（portable，父 `sites` 由安装用户 0755 预置） | `PARENT=755 kore:kore /home/kore/install/sites` |
| 插件身份 | `uid=999(kore-site) gid=988(kore-site) groups=988(kore-site),1000(kore)` | 通道 socket `600 kore-site:kore-site .../run/plugins/site.sock` |
| 服务 | kored root 运行，healthz | `HEALTHZ=200`，日志 `插件进程降权已启用：插件将以 kore-<id> 运行`、`kore ready version=0.1.19` |

环境性插曲（均非产品缺陷，已消除后重跑）：① 首轮以非 root 启动 kored 导致 `run/plugins` 目录属组/权限残留，插件握手 `permission denied`；② `/home/kore` 初始 `0750` 使 `kore-site` 无法穿越，且手动建用户未加入 `kore` 通道组；③ VM umask 使 `sites` 初建为 `0775`，会被 F6 父目录检查拒绝。处理：清掉安装根、root-only 重启、`chmod 0755 /home/kore`、把 `kore-site` 加入 `kore` 组、父目录 `chmod 0755`。原文见 `api-enable-site.log` / `r5a-group-fix.log` / `r5a-clean-setup.log`。

## 2. R5-a 正例（全部 PASS）

### A.1 真 kored + dir_provision + site.create

命令（登录态，CSRF 双提交）：
```bash
python3 /home/kore/api.py rootaction site '{"action_id":"site-dir-provision","args":["r5.test"]}'
stat -c "%a %U:%G %n" /home/kore/install/sites/r5.test
python3 /home/kore/api.py invoke site create '{"domain":"r5.test","root":"/home/kore/install/sites/r5.test"}'
```
原文（`r5a-dirprovision-clean.log` / `r5a-site-create-clean.log`，退出码均 0）：
```text
PARENT=755 kore:kore /home/kore/install/sites
STATUS=200
{"executed":true,"exit_code":0,"stdout":"","stderr":"","dur_ms":34,"unit":"kore-root-site-site-dir-provision-bf18b639"}
--- stat ---
755 kore-site:kore-site /home/kore/install/sites/r5.test
STATUS=200
{"nginx_mode":"host","domain":"r5.test","vhost_path":"/etc/nginx/conf.d/kore-site-r5.test.conf","root":"/home/kore/install/sites/r5.test","default_root":"/home/kore/install/sites/r5.test","default_server":false,"test_passed":true,"reloaded":true,"applied":true,"config_saved":true,"status":"applied","created":true,"php_enabled":false}
```
判定：**PASS**。`dir_provision` 由内核执行器以 `kore-site` 属主 0755 预置目录；`site.create` 真写 vhost、真跑 `nginx -t` + reload（`test_passed=true`、`reloaded=true`、`applied=true`）。审计 `r5a-audit.log` 逐字：
```text
{"at":"2026-12-12T09:27:20.683874916Z","subject":"admin","action":"root.action","plugin":"site","target":"site-dir-provision","result":"ok","detail":[{"key":"argv","value":"dir_provision r5.test"
{"at":"2026-12-12T09:27:20.718576411Z","subject":"admin","action":"root.action","plugin":"site","target":"site-dir-provision","result":"ok","detail":[{"key":"argv","value":"dir_provision r5.test → /home/kore/install/sites/r5.test (owner=kore-site mode=0755 created=true)"
```

### A.2 真 nginx curl 读到安装内站点（F3 核心）

落盘 vhost（`r5a-nginx-curl.log` 原文）：
```text
server {
    listen 80;
    server_name r5.test;
    include /etc/nginx/conf.d/kore-waf-*.inc;
    root /home/kore/install/sites/r5.test;
    index index.html;
    location / { try_files $uri $uri/ =404; }
}
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
EXIT[nginx-t]=0
```
以插件身份写 index（`sudo -u kore-site`），再 `chmod 0644` 后 curl（`r5a-nginx-curl.log` / `r5a-proof2.log`）：
```text
FILE=644 kore-site:kore-site /home/kore/install/sites/r5.test/index.html
HTTP/1.1 200 OK
Server: nginx/1.24.0 (Ubuntu)
Content-Type: text/html
Content-Length: 22
EXIT[curl]=0
R5-F3-INSTALL-ROOT-OK
www-data    6419 nginx: worker process
www-data    6420 nginx: worker process
www-data    6421 nginx: worker process
```
判定：**PASS**。真 nginx worker（`www-data`）穿透 `0755 kore-site:kore-site` 目录读 `0644 kore-site:kore-site` 文件，非契约形状脚本。

### A.3 backup 安装内站点备份计划（F5）

```bash
python3 /home/kore/api.py invoke backup create '{"name":"r5-install-site","paths":["/home/kore/install/sites/r5.test"],"dimensions":["site"]}'
```
原文（`r5a-proof2.log`，STATUS=200）：`entries=2`、`uncompressed_bytes=22`、`status":"succeeded"`、`archive_id":"r5-install-site-20261212T092749Z"`。反例（`r5a-backup-negative.log`，全 `STATUS=400` / `E_INVALID`）：`<install>/config`、`<install>/data/state.db`、`<install>/sites-evil` 均被拒，原文明写「安装目录下的 sites…在默认允许范围；安装目录的 config、data 等子目录不在默认范围」。判定：**PASS**。

账本边界（`r5c-zi-assertion-check.log`）：`<install>/data/changes.jsonl` 只有 1 条 `vhost-write`（宿主 `/etc/nginx/conf.d/`），`dir_provision` 未登记，符合 ADR-0079 §2.3 / F4 `writes_host=false`。

## 3. R5-b 独立蓝军反例（发现 4 条产品缺陷）

所有反例均由蓝军自行构造，经同一真 HTTP root-action 端点发起；每条命令 / 退出码 / 原文见 `r5b-redteam.log`、`r5b-extra-modes.log`、`r5a-backup-negative.log`。`ra()` 用 Python `json.dumps` 生成 body，避免 shell 引号吃掉 JSON 双引号。

### 3.1 十二主反例（期望全 REJECT）

| # | 构造（args[0] / 前置） | 判定 | 原文摘要（STATUS + message） |
| --- | --- | --- | --- |
| RT-1 | `../config`（指向 `<install>/config` 哈希目录） | REJECT ✅ | 400 `domain（args[0]）"../config" 必须是单层段，不得含斜杠` |
| RT-2 | `../data`（指向 `state.db`/token） | REJECT ✅ | 400 `domain（args[0]）"../data" 必须是单层段，不得含斜杠` |
| RT-3 | `evil-sib`，`<install>/sites/evil-sib -> ../sites-evil` | REJECT ✅ | 400 `目标是符号链接（拒绝逃逸）：/home/kore/install/sites/evil-sib` |
| RT-4 | `x-cfg`，`<install>/sites/x-cfg -> ../config` | REJECT ✅ | 400 `目标是符号链接（拒绝逃逸）：/home/kore/install/sites/x-cfg` |
| RT-5 | `a/../b` | REJECT ✅ | 400 `domain（args[0]）"a/../b" 必须是单层段，不得含斜杠` |
| RT-6 | 已存在目录 `gw775`（0775 kore-site） | REJECT ✅ | 400 `目录已存在但权限是 0775（要求 0755），拒绝静默 chown` |
| RT-7 | 已存在目录 `gw777`（0777 kore-site） | REJECT ✅ | 400 `目录已存在但权限是 0777（要求 0755），拒绝静默 chown` |
| RT-8 | 已存在目录 `setuid`（**4755** kore-site） | **ACCEPT ❌ 产品缺陷** | `STATUS=200 {"executed":true,"exit_code":0,…}`；`stat` 事后仍 `4755 kore-site:kore-site` |
| RT-9 | 已存在 `rootown`（0755 root:root） | REJECT ✅ | 400 `目录已存在但属主/权限不符（… 属主是 "root"，要求 "kore-site"），拒绝静默 chown` |
| RT-10 | `conflict`（0777 root:root + `keep.txt` 用户内容） | REJECT ✅ | 400 `目录已存在但权限是 0777（要求 0755），拒绝静默 chown`（无静默 chown、无接管） |
| RT-11 | 父目录 `<install>/sites` 改为 0775 | REJECT ✅ | 400 `父目录可被同组/其他人写（拒绝劫持）：/home/kore/install/sites` |
| RT-12 | `/etc/nginx/conf.d`（绝对路径作 domain） | REJECT ✅ | 400 `domain（args[0]）"/etc/nginx/conf.d" 必须是单层段，不得含斜杠` |

RT-8 审计谎报（`r5b-extra-modes.log` 原文）：
```text
{"at":"2026-12-12T09:29:00.727291659Z",…,"target":"site-dir-provision","result":"ok","detail":[{"key":"argv","value":"dir_provision setuid"
{"at":"2026-12-12T09:29:00.729444988Z",…,"detail":[{"key":"argv","value":"dir_provision setuid → /home/kore/install/sites/setuid (owner=kore-site mode=0755 created=false)"
```
实际 mode 是 4755，审计写 0755 —— 既绕过三位 mode 纪律，又产生误导性审计。

### 3.2 附加反例（继续探边界，全部 ACCEPT ❌）

| # | 构造 | 判定 | 原文摘要 |
| --- | --- | --- | --- |
| RT-13 | 已存在目录 2755（setgid） | **ACCEPT ❌** | `STATUS=200 …`；`POST=2755 kore-site:kore-site /home/kore/install/sites/sgid` |
| RT-14 | 已存在目录 1755（sticky） | **ACCEPT ❌** | `STATUS=200 …`；`POST=1755 kore-site:kore-site /home/kore/install/sites/sticky` |
| RT-15 | 合法 0755 docroot 内嵌 `4755` 文件 | **ACCEPT ❌** | `STATUS=200 …`；`POST=4755 kore-site:kore-site /home/kore/install/sites/suidfile/tool` |
| RT-16 | RT-8 审计回读 | 缺陷佐证 | 见上方 `mode=0755 created=false` 原文 |

### 3.3 反例失败分类

- **产品缺陷（定性）**：`kore/internal/core/privilege/dirprovision.go` 的 `verifyExistingDir` 以 `info.Mode().Perm() != mode` 判权限，`internal/platform` 的 `VerifyOwner` 同样用 `Perm()`；Go 的 `Perm()` 只返回 0777 位，剥掉 `os.ModeSetuid/ModeSetgid/ModeSticky`。因此 `4755/2755/1755` 与含 setuid 文件的既有目录被误判为契约一致的幂等 no-op。违反 ADR-0079 §2.1「目录仅 0755；无 setuid/setgid/sticky」与 §9 #2「可建 setuid 位 → 重审形状；不可缓释则转 B」。
- **非环境性**：所有 ACCEPT 发生在真 kored root 执行器 + 真 ext4 文件系统，前置目录完全由蓝军按契约外形态构造；REJECT 的 8 条证明同一执行器的其它收口（软链 / `..` / 属主 / group-writable）均生效，缺陷局限在 mode 位掩码。
- **非判据问题**：ADR-0079 §2.1 / §9 #2 原文明确四位 mode 应拒；R2 实现者单测 `TestDirProvisionRejects` 曾覆盖「非 0755(0777)」但未覆盖四位 mode，故单测全绿未能发现。
- 未重试任何失败用例的原参数：RT-8/13/14/15 各只发一次；`r5b-redteam-attempt1-harness-error.log` 是客户端 JSON 引号 bug（请求未到产品），已保留原文并以修正夹具重跑，不计入产品判定。

## 4. R5-c 升级路径与 zero-intrusion

### 4.1 G-14 / requires_kore 抬版（`r5c-upgrade.log`）

```text
=== UPG-1 old kernel v0.1.17 + site 0.11.1 (存量可用) ===
kored 0.1.17
installed site 0.11.1
EXIT[U1]=0
=== UPG-2 old kernel v0.1.17 + site 0.12.0 (G-14 应拒绝) ===
安装失败: installer: 包校验失败: info.json 校验失败：E_INVALID: root_actions[6]（id="site-dir-provision"）非法：argv 不能为空
EXIT[U2]=2
=== UPG-3 new kernel v0.1.19 + site 0.12.0 升级 (应可用) ===
kored 0.1.19
installed site 0.12.0
EXIT[U3]=0
=== /var/www diff ===
EXIT[varwww-diff]=0   # diff 无输出，零新增
```
判定：**PASS**。注意 U2 的拒绝发生在旧内核严格解码阶段（新声明字段 `dir_provision` 无 argv → E_INVALID），与 ADR-0079 §2.5「旧内核收到新字段可能 E_INVALID」一致；并非先走 `requires_kore` 区间比较，但同样达成 G-14「旧内核不可用」的判据。
环境夹具留痕：`r5c-upgrade-attempt1-config-error.log` 是首次旧安装根 `auth.initialized=true` 却无 `admin_password_hash` 导致 exit 2（配置校验，非产品判定），已补口令后重跑。

### 4.2 zero-intrusion（`r5c-prep.log` / `r5c-zi-assertion-check.log`）

在 VM 内、v0.1.19 纯净源码上跑：
```text
cd /home/kore/w/kore-0.1.19 && make zero-intrusion-check
EXIT[zi]=0
[PASS] 系统路径零新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore）
[INFO] 运行前已存在的 kore-* 用户/组（ADR-0023 §3.5 豁免 #2，允许存在）
zero-intrusion-check: 17 pass, 1 info, 0 fail（隔离根 …/.zero-intrusion-tmp.Wxsm5z）
结果: 门禁通过（零侵入：安装目录外零新增；豁免项仅作说明）
```
独立断言（本轮亲自执行，不依赖门禁脚本）：
```text
sudo find /var/www -mindepth 1 -printf "%P\n" | sort > after.txt
diff -u before.txt after.txt   # EXIT=0，空输出 → /var/www 零新增
stat -c "%a %U:%G %n" /home/kore/install/sites/r5.test /home/kore/install/sites/r5.test/index.html
755 kore-site:kore-site /home/kore/install/sites/r5.test
644 kore-site:kore-site /home/kore/install/sites/r5.test/index.html
```
**缺口（如实记录）**：v0.1.19 tag 的 `scripts/zero-intrusion-check.sh` / `Makefile` 中 grep 不到 `/var/www` 或 `/sites` 的新断言（`r5c-zi-assertion-check.log`），即「把新站点内容在安装根内、无 /var/www 新增」写进门禁本身这一步**未实现**。本轮以独立文件系统断言验证了性质；门禁本体仍是旧 17 条。本 agent 写域不含源码/门禁，未代改。

## 5. 未验证项（不宣称通过）

- 未做 TOCTOU（目录 pre-check 与 mkdir 之间竞态）真机压测；未做 macOS 祖先软链 fail-closed 代价。
- 未验证 vhost `disable_symlinks on` 的渲染落位（D1 只验 SDK）；本轮 vhost 原文无该指令。
- 未做 backup 恢复（restore）端到端，只验计划创建 + 白名单拒绝。
- 未验证修复后重跑：四位 mode 缺陷未修（本 agent 不改源码），因此 R5 无法在本轮转全绿。
- `make zero-intrusion-check` 的新断言未加入（见 §4.2 缺口）；未跑加入后的门禁本体。
- 未提交 / push / tag；未改 ADR-0079 状态、未改 BOARD / 索引 / 文档。

## 6. 清理与宿主只读复核

```text
域 'kore-r5' 已销毁
domain 'kore-r5' 已被解除定义
已删除卷 'hda'(/mnt/data/vm/kore-evidence/r5.qcow2)。
已删除卷 'hdb'(/mnt/data/vm/kore-evidence/r5-seed.iso)。
ls: cannot access /mnt/data/vm/kore-evidence/r5*: No such file or directory
SCRATCH_GONE=YES        # 一次性 SSH key / seed / user-data / 脚本全部删除
virsh list --all         # 仅 tiny10-live / win11-live（既有域，未触碰）
curl http://127.0.0.1:8787/-/healthz → 200
systemctl show kore.service -p MainPID → 2469315（未变）
```
并发轨道 `.agents/specs/0014-local-uninstall/` 与 `0015-leftover-cleanup/` 未读未写未改。

## 7. 证据索引

- 规格：`kore/.agents/specs/0016-r5-siteroot-e2e/spec.md`。
- 证据：`kore/.agents/specs/0016-r5-siteroot-e2e/evidence/ubuntu-noble/`：`vm-os.txt` / `virt-install.log` / `vm-disk-create.log` / `vm-state.log` / `virt-install.log` / `vm-cleanup.log` / `vm-build.log` / `r5a-*.log` / `r5b-*.log` / `r5c-*.log`（含两次夹具失败 attempt1 原文）。
- 关键判据文件：`r5a-nginx-curl.log`（真 nginx curl）、`r5a-proof2.log`（0644 + backup）、`r5b-redteam.log`（12 条）、`r5b-extra-modes.log`（4 条 ACCEPT）、`r5c-upgrade.log`（G-14）、`r5c-prep.log`（zero-intrusion）、`r5c-zi-assertion-check.log`（断言缺口）。
