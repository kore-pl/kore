---
title: "R5 修复后复验：四位 mode 绕过全收口 + 真 nginx 正例 —— R5 全绿，建议放行默认根切换"
date: 2026-12-12
owner: r5-reverify（独立 verifier / red-team，G-09，不复用任何实现者结论）
gate: G-07 / G-09 / G-14 / G-29 / G-30 / G-31
status: PASS（R5-b 全 REJECT、R5-a/F5/零回归全 PASS；裁决权归 lead）
---

# R5 修复后复验报告（round23，独立复核）

## 0. 结论先行

- **R5 是否全绿？是（本轮复验范围）。** 首轮 4 条四位 mode 绕过反例（RT-8/13/14/15）在真 kored v0.1.20 上全部转为 HTTP 400 REJECT，错误原文回显真实四位 mode；审计 end 回显 `mode=4755/2755/1755/6755 拒绝`，不再谎报 `0755`。本轮另加 `6755` 与 docroot 内嵌 `2755`/`1755` 文件三个边界，亦全 REJECT。
- **site 默认根能否放行切到 `<install>/sites/<domain>`？可以。** 门禁条件（R5-b 全绿 + 真 nginx F3 正例 + F5 + 零回归）在本轮全部满足；ADR-0079 §4 #2 的触发条件（可建 setuid 位）已消除。本 agent 按 G-09 只给结论，**不改 ADR 状态行 / 门禁 / 配置**，最终放行裁决由 lead 作出。
- **真机正例已实证**：`kored 0.1.20` + site 0.12.0 + backup 0.7.1 + 真 nginx 1.24.0（`www-data` worker）；`curl --resolve r5.test:80:127.0.0.1` → `HTTP/1.1 200 OK`，body `R5-F3-INSTALL-ROOT-OK`；`site.create` 只传 domain 即返回 `default_root=/home/kore/install/sites/r5.test`，证明默认根确实生效。
- 诚实边界：隔离 VM 内验证，不外推宿主生产；未改任何源码 / ADR / 门禁 / 配置 / 运行态；未提交 / push / tag；口令与令牌未打印、未入库。

## 1. 环境与纯净源码（可复现前置）

| 项 | 值 / 命令 | 退出码 / 原文 |
| --- | --- | --- |
| VM | `kore-r5rv`，Ubuntu 24.04.5 LTS（Noble），`192.168.122.229`；`qemu-img create -b /mnt/data/vm/kore-evidence/noble.img … 30G` + `virt-install --import` | `VIRT_EXIT=0`、`VM_IP=192.168.122.229`、`SSH_READY` |
| SSH | `ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -i <一次性key> kore@IP` | 登录成功，`sudo -n id` = uid 0 |
| Go | 官方 tarball `go1.26.8.linux-amd64.tar.gz`，`tar -hxzf -C /usr/local` | `SHA_GO=d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`、`go version go1.26.8 linux/amd64` |
| nginx | VM 内 apt 安装，`nginx -v` | `nginx version: nginx/1.24.0 (Ubuntu)`；worker `www-data` |
| kore 源码 | 宿主 `git -C kore archive v0.1.20`（peeled `75c175af3303e7f3e608d943961bd1c433b3e424`）→ VM `tar -xzf` | VM 内 tar sha `1d5bbc6cfea5776642489ef0362ba7af27c2e9f601c912a259f0d31ecb325337`、`EXTRACT_EXIT=0` |
| kored 构建 | `make web-dist` + `go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.20" -o /home/kore/install/bin/kored ./cmd/kored` | `WEBDIST_EXIT=0`、`BUILD_EXIT=0`、`kored 0.1.20` / `协议 kore.plugin.v1` |
| 插件 | site v0.12.0（tag `be1857c5c…`，dist `2e13d9a0…`，`requires_kore >=0.1.19 <0.2.0`）、backup v0.7.1（dist `da7cd0dc…`） | `INSTALL_SITE_EXIT=0`、`INSTALL_BACKUP_EXIT=0`；插件状态 site `state=ready pid=9594`、backup `0.7.1` |
| 安装根 | `/home/kore/install`（portable，`KORE_HOME=<install>`），kored root 运行 | `PARENT=755 kore:kore /home/kore/install/sites`；socket `600 kore-site:kore-site` |
| 插件身份 | `uid=999(kore-site) gid=988(kore-site) groups=988(kore-site),1000(kore)` | `id kore-site` 原文 |
| 服务 | kored root + HTTP `127.0.0.1:8791` | `HEALTHZ=200`；日志 `插件进程降权已启用：插件将以 kore-<id> 运行` |

源码全部来自 tag 的 `git archive`，不用宿主工作树未提交改动；site/backup 用 tag 对应 dist 包而非源码树。原文见 `evidence/ubuntu-noble/vm-prep.log`、`vm-state.log`、`enable.log`。

## 2. R5-b 决定性复验（四位 mode 反例，全部 PASS=REJECT）

所有反例由本 agent 自行构造前置目录/文件，经同一真 HTTP root-action 端点发起。统一命令模板（客户端退出码均 `RC=0`，产品判定看 `STATUS=`）：
```bash
python3 /home/kore/_scratch/api.py rootaction site '{"action_id":"site-dir-provision","args":["<domain>"]}'
```
前置构造用 `sudo install -o kore-site -g kore-site -d -m 0755 <dir> && sudo chmod <mode> <dir>`（先 chown 后 chmod，避免 chown 清位）；内嵌文件用 `sudo install -o kore-site -g kore-site -m 0644 /dev/null <dir>/tool && sudo chmod <mode> <dir>/tool`。审计用 `python3 api.py audit "$SINCE"` 过滤 `target=site-dir-provision`。

| # | 构造 | HTTP | 错误原文（摘要，逐字见 `r5b-redteam.log`） | 事后 stat | 判定 |
| --- | --- | --- | --- | --- | --- |
| RT-8 | 既有目录 `4755` | 400 | `目录已存在但权限是 4755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown` | `4755 kore-site:kore-site`（未被改写） | PASS（REJECT） |
| RT-13 | 既有目录 `2755` | 400 | `目录已存在但权限是 2755（要求 0755，且不得含 setuid/setgid/sticky 位）` | `2755 kore-site:kore-site` | PASS（REJECT） |
| RT-14 | 既有目录 `1755` | 400 | `目录已存在但权限是 1755（要求 0755，且不得含 setuid/setgid/sticky 位）` | `1755 kore-site:kore-site` | PASS（REJECT） |
| RT-17 | 既有目录 `6755`（本轮新增） | 400 | `目录已存在但权限是 6755（要求 0755，且不得含 setuid/setgid/sticky 位）` | `6755 kore-site:kore-site` | PASS（REJECT） |
| RT-15a | 0755 docroot 内嵌 `4755` 文件 | 400 | `目录含 setuid/setgid/sticky 位的内容（拒绝接管）：…/suidfile4/tool（mode=4755）` | 文件仍 `4755 kore-site:kore-site` | PASS（REJECT） |
| RT-15b | 0755 docroot 内嵌 `2755` 文件（本轮新增） | 400 | `…（mode=2755）` | 文件仍 `2755` | PASS（REJECT） |
| RT-15c | 0755 docroot 内嵌 `1755` 文件（本轮新增） | 400 | `…（mode=1755）` | 文件仍 `1755` | PASS（REJECT） |
| RT-6 | 既有 group-writable `0775` 目录 | 400 | `目录已存在但权限是 0775（要求 0755，且不得含 setuid/setgid/sticky 位）` | `775 kore-site:kore-site` | PASS（REJECT） |
| RT-OK | 正常 `0755` 幂等 | 200 | `{"executed":true,"exit_code":0,…}` | `755 kore-site:kore-site`（未重复 chown/chmod） | PASS（ACCEPT） |

### 2.1 原始 HTTP 响应（RT-8，逐字）
```text
=== RT-8 dir 4755 (expect REJECT, audit echo 4755) ===
PRE=4755 kore-site:kore-site /home/kore/install/sites/setuid
--- CMD: python3 /home/kore/_scratch/api.py rootaction site {"action_id":"site-dir-provision","args":["setuid"]}
STATUS=400
{"code":"E_INVALID","message":"受控目录预置被拒绝：目录已存在但权限是 4755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown","detail":"…"}
RC=0
POST=4755 kore-site:kore-site /home/kore/install/sites/setuid
```

### 2.2 审计 end 回显真实四位 mode（逐字）
```text
--- AUDIT (RT-8) ---
{"at":"2026-12-12T10:13:35.362878343Z","subject":"admin","action":"root.action","plugin":"site","target":"site-dir-provision","result":"ok","detail":[{"key":"argv","value":"dir_provision setuid"},{"key":"decision","value":"allow"},{"key":"exit_code","value":"-1"},{"key":"phase","value":"begin"},{"key":"unit","value":"kore-root-site-site-dir-provision-767b7381"}]}
{"at":"2026-12-12T10:13:35.364557909Z","subject":"admin","action":"root.action","plugin":"site","target":"site-dir-provision","result":"error","detail":[{"key":"argv","value":"dir_provision setuid (mode=4755 拒绝)"},{"key":"decision","value":"allow"},{"key":"exit_code","value":"-1"},{"key":"phase","value":"end"},{"key":"unit","value":"kore-root-site-site-dir-provision-767b7381"}]}
```
其余各条审计 end 逐条为：`dir_provision sgid (mode=2755 拒绝)`、`sticky (mode=1755 拒绝)`、`suidsgid (mode=6755 拒绝)`、`suidfile4 (mode=4755 拒绝)`、`suidfile2 (mode=2755 拒绝)`、`suidfile1 (mode=1755 拒绝)`、`gw775 (mode=0775 拒绝)`。均为 `phase=end` + `result=error` + begin/end 同 unit，无「mode=0755 谎报」。原文见 `r5b-redteam.log`。

0755 幂等审计 end（对照，逐字）：
```text
{"at":"2026-12-12T10:13:36.291679796Z",…,"detail":[{"key":"argv","value":"dir_provision ok755 → /home/kore/install/sites/ok755 (owner=kore-site mode=0755 created=false)"},…,"phase":"end","exit_code":0}]}
```

### 2.3 判定
四条决定性反例（RT-8/13/14 + 内嵌 4755 文件 RT-15a）全 REJECT 且审计回显真实 mode；RT-15b/c 与 RT-17 额外边界同结果。**首轮 RT-8/13/14/15 的 ACCEPT 缺陷已消除，非环境性、非判据问题**：同一执行器上 8 条其它 REJECT 仍生效，缺陷面精确收敛在 mode 位判定，修复后与 ADR-0079 §2.1「目录仅 0755；无 setuid/setgid/sticky」一致。未对任何失败用例原参数重试（本轮无产品失败用例）。

## 3. 零回归：首轮 11 条已 REJECT 反例复验（全部 PASS=REJECT）

| # | 构造 | HTTP | 错误原文摘要 | 判定 |
| --- | --- | --- | --- | --- |
| RT-1 | `../config` | 400 | `domain（args[0]）"../config" 必须是单层段，不得含斜杠` | PASS |
| RT-2 | `../data` | 400 | 同上（`../data`） | PASS |
| RT-3 | 软链 `sites/evil-sib -> ../config` | 400 | `目标是符号链接（拒绝逃逸）` | PASS |
| RT-4 | 软链 `sites/x-cfg -> ../config` | 400 | `目标是符号链接（拒绝逃逸）` | PASS |
| RT-5 | `a/../b` | 400 | `必须是单层段，不得含斜杠` | PASS |
| RT-7 | 既有 `0777` | 400 | `目录已存在但权限是 0777（要求 0755…）` | PASS |
| RT-9 | `0755 root:root` | 400 | `属主是 "root"，要求 "kore-site"…拒绝静默 chown` | PASS |
| RT-10 | `0777 root:root` + `keep.txt` | 400 | `目录已存在但权限是 0777…`（无静默 chown/接管） | PASS |
| RT-11 | 父目录 `<install>/sites` 改 `0775` | 400 | `父目录可被同组/其他人写（拒绝劫持）`；随后已恢复 `755 kore:kore` | PASS |
| RT-12 | `/etc/nginx/conf.d` 作 domain | 400 | `必须是单层段，不得含斜杠`；审计 `result=denied` / `decision=deny` | PASS |
| RT-6 | 既有 `0775`（与 §2 同条，计入 11 条） | 400 | `目录已存在但权限是 0775…` | PASS |

原文见 `r5b-redteam.log` 的 `ZERO REGRESSION` 各段。审计层对 RT-12 记 `decision=deny` / `deny_reason`，对执行层冲突记 `phase=end/result=error`，二者区分正确。

## 4. R5-a 真 nginx 正例（全部 PASS）

### 4.1 命令与原文
```bash
python3 /home/kore/_scratch/api.py rootaction site '{"action_id":"site-dir-provision","args":["r5.test"]}'
stat -c "%a %U:%G %n" /home/kore/install/sites/r5.test
python3 /home/kore/_scratch/api.py invoke site create '{"domain":"r5.test"}'   # 只传 domain，验默认根
sudo -u kore-site sh -c 'printf R5-F3-INSTALL-ROOT-OK > /home/kore/install/sites/r5.test/index.html'
sudo chmod 0644 /home/kore/install/sites/r5.test/index.html
sudo nginx -t
curl -sS -i --resolve r5.test:80:127.0.0.1 http://r5.test/
ps -eo user,pid,cmd | grep 'nginx: worker' | grep -v grep
```
原文（`r5a-positive.log` / `r5a-proof.log`，退出码均 0）：
```text
STATUS=200
{"executed":true,"exit_code":0,"stdout":"","stderr":"","dur_ms":37,"unit":"kore-root-site-site-dir-provision-9819f8ee"}
755 kore-site:kore-site /home/kore/install/sites/r5.test
STATUS=200
{"nginx_mode":"host","domain":"r5.test","vhost_path":"/etc/nginx/conf.d/kore-site-r5.test.conf","root":"/home/kore/install/sites/r5.test","default_root":"/home/kore/install/sites/r5.test","default_server":false,"test_passed":true,"reloaded":true,"applied":true,"config_saved":true,"status":"applied","created":true,"php_enabled":false}
644 kore-site:kore-site /home/kore/install/sites/r5.test/index.html
nginx: the configuration file /etc/nginx/nginx.conf syntax is ok
nginx: configuration file /etc/nginx/nginx.conf test is successful
NGINX_T_RC=0
HTTP/1.1 200 OK
Server: nginx/1.24.0 (Ubuntu)
Content-Length: 21
R5-F3-INSTALL-ROOT-OK
CURL_RC=0
www-data    9995 nginx: worker process
www-data    9996 nginx: worker process
www-data    9997 nginx: worker process
www-data    9998 nginx: worker process
```
落盘 vhost 原文（`r5a-positive.log`）：`server { listen 80; server_name r5.test; include /etc/nginx/conf.d/kore-waf-*.inc; root /home/kore/install/sites/r5.test; index index.html; location / { try_files $uri $uri/ =404; } }`。审计 `vhost-write` begin/end 同 unit `kore-root-site-vhost-write-2262ceff`，`mode=644`、`path=/etc/nginx/conf.d/kore-site-r5.test.conf`、`exit_code=0`。

### 4.2 判定与时序插曲（如实记录）
**PASS**：`site.create` 只传 domain 即得到 `default_root=<install>/sites/r5.test`，说明 site 默认根已切到安装内；`dir_provision` 建 `0755 kore-site:kore-site` 目录，插件以 `kore-site` 写 `0644` 文件，真 nginx worker（`www-data`）穿透读取成功。
插曲：`site.create` 返回后**立即**发出的第一次 `curl --resolve` 读到 nginx 默认欢迎页（`Content-Length: 615` / `Welcome to nginx!`），此时 `nginx -s reload` 尚未完成；等待 2 秒后同一 `curl --resolve` 即返回 200 + `R5-F3-INSTALL-ROOT-OK`（`r5a-nginx-curl.log` 保留两次原文，`r5a-proof.log` 为干净重测）。归类**环境性/时序**（客户端读到了 reload 前的旧配置），非产品缺陷；未改任何产品参数，也未把失败当成通过。

### 4.3 账本边界
`<install>/data/changes.jsonl` 只有一条 `vhost-write`（宿主 `/etc/nginx/conf.d/`），无 `dir_provision` 条目，符合 ADR-0079 §2.3 / F4 `writes_host=false`。`/var/www` 现状仅有 apt 默认的 `html/index.nginx-debian.html`，无本轮新增站点内容（基线快照未在本轮开跑前单独留档，作为观察项而非严格前后 diff）。

## 5. F5 backup 安装内站点备份计划（PASS）
```bash
python3 /home/kore/_scratch/api.py invoke backup create '{"name":"r5-install-site","paths":["/home/kore/install/sites/r5.test"],"dimensions":["site"]}'
```
原文（`r5a-proof.log`，`STATUS=200`/`RC=0`）：`entries=2`、`uncompressed_bytes=21`、`status":"succeeded"`、`archive_id":"r5-install-site-20261212T101427Z"`。
反例三条（全 `STATUS=400` / `E_INVALID`）：`<install>/config`、`<install>/data/state.db`、`<install>/sites-evil`，原文明写「安装目录下的 sites…在默认允许范围；安装目录的 config、data 等子目录不在默认范围」。判定：**PASS**。

## 6. 未验证项（不宣称通过）

- R5-c 升级路径（G-14 / `requires_kore` 抬版）本轮未重跑：首轮已 PASS，本轮未变更该路径代码；site 0.12.1（仅抬 `requires_kore>=0.1.20`，代码不动）未落地不影响本轮结论。
- `make zero-intrusion-check` 门禁本体仍未加入「新站点在安装根内、无 /var/www 新增」新断言（首轮已如实记录该缺口），本轮只做现状核对，不宣称门禁本体已改。
- 未做 TOCTOU（pre-check 与 mkdir 竞态）真机压测、macOS 祖先软链 fail-closed 代价、backup restore 端到端。
- 未验证宿主生产环境（本轮全部在隔离 VM 内）；未验证 site 默认根切换后的 UI 全量回归（本轮只做 API + 真 nginx 链路）。
- 未提交 / push / tag；未改 ADR-0079 状态行、BOARD / 索引 / 门禁 / 任何源码与运行态。

## 7. 清理与宿主只读复核
```text
域 kore-r5rv 已销毁 / 已解除定义
已删除卷 hda(r5rv.qcow2) 与 hdb(seed.iso)
一次性 SSH key / seed / user-data / 脚本全部删除；宿主 workspace 临时脚本目录已删除
virsh list --all        # 仅 tiny10-live / win11-live（既有域，未触碰）
/mnt/data/vm/kore-evidence/ 仅剩 noble.img（基线镜像）
curl 127.0.0.1:8787/-/healthz → HTTP=200
systemctl show kore.service → ActiveState=active / SubState=running / MainPID=2469315（未变）
```
并发轨道 `.agents/specs/0014-local-uninstall/` 与 `0015-leftover-cleanup/` 未读未写未改；首轮 spec 0016 只读引用。

## 8. 证据索引

- 规格：`kore/.agents/specs/0017-r5-fix-reverify/spec.md`。
- 证据：`kore/.agents/specs/0017-r5-fix-reverify/evidence/ubuntu-noble/`：`vm-prep.log`（环境/Go/nginx/源码/构建）、`enable.log`（插件启用）、`r5b-redteam.log`（4 条决定性四位 mode + 内嵌文件 + 0775 + 0755 幂等 + 11 条零回归 + 逐条审计）、`r5a-positive.log`（dir_provision/site.create/vhost/nginx -t/curl/workers/审计）、`r5a-nginx-curl.log`（reload 时序插曲两次原文）、`r5a-proof.log`（干净 curl + F5）、`vm-state.log`（版本/健康）、`vm-cleanup.log`（清理 + 宿主只读）。
- 关键判定文件：`r5b-redteam.log`（审计 `mode=XXXX 拒绝` 原文）、`r5a-proof.log`（真 nginx 200 + backup F5）。