# 0017 R5 修复后复验（独立 verifier / red-team，G-09）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0079 · 结论以正文为准

> 状态：已执行（2026-12-12）· 里程碑 M5 · 结论：**R5 在本轮复验范围内全绿；site 默认根可放行切到 `<install>/sites/<domain>`，最终裁决权归 lead**。
> 角色：独立 verifier / red-team（r5-reverify），不复用任何实现者结论；宿主只读，全部执行在临时 Ubuntu Noble VM 内。
> 写域：`kore/.agents/specs/0017-r5-fix-reverify/`（本 spec + `evidence/ubuntu-noble/**`）与 `kore/.agents/verify/site-root-r5-reverify-round23.md`。未改源码 / 测试 / ADR / 门禁 / 配置 / 索引 / 运行态；未提交 / push / tag。
> 依据：首轮 `.agents/verify/site-root-r5-round23.md` + spec 0016；修复树 `f16fcfb` / tag `v0.1.20`（peeled `75c175a`）；ADR-0079 §4 #2 / §9 #1（经 ADR-0076 §9 #1）；G-07 / G-09 / G-29 / G-30。

## 1. 目标与判据

- R5-b 决定性：以登录态经 HTTP root-action 通道构造四位 mode 反例——目录 `4755`/`2755`/`1755`/`6755`、docroot 内嵌 `4755`/`2755`/`1755` 文件、既有 `0775` 目录；逐条必须 HTTP 4xx 且错误含真实四位 mode，审计 end 必须回显真实 mode（不是谎报 `0755`）；正常 `0755` 幂等仍 ACCEPT。
- R5-a 正例：真 kored v0.1.20（从 tag `git archive` 源码构建）+ site 0.12.0 + backup 0.7.1 + 真 nginx，`dir_provision` → `site.create` → `nginx -t`/reload → `curl --resolve` 读到安装内站点内容（F3）。
- F5：backup 对安装内站点建计划成功；`<install>/config`、`<install>/data/state.db`、`<install>/sites-evil` 仍 `E_INVALID`。
- 零回归：首轮 11 条已 REJECT 的反例（`../`、软链、兄弟目录、`0777`、属主不符、父目录 group-writable、绝对路径等）仍 REJECT。
- 完成判据：四条四位 mode 反例全 REJECT（原文 + 审计回显）+ 真 nginx 正例 PASS + 明确放行结论 + spec/报告落盘。

## 2. 方法（纯净源码 + 隔离环境）

- VM：`cloud-localds` seed + `qemu-img create -b noble.img`（30G overlay）+ `virt-install --import`，Ubuntu 24.04.5 LTS，`kore-r5rv`，`192.168.122.229`，一次性 ed25519 key；SSH 登录态操作。
- 源码：宿主 `git archive v0.1.20` → VM 内 `tar -xzf`；Go 官方 tarball `go1.26.8.linux-amd64.tar.gz`（sha `d0f743b3…`，`tar -hxzf` 解引用）；nginx 1.24.0 由 VM 内 apt 安装；site/backup 用各自 tag 的 dist 包（`2e13d9a0…` / `da7cd0dc…`）。
- 构建：`make web-dist`（exit 0）+ `go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.20" -o /home/kore/install/bin/kored ./cmd/kored`（exit 0），`kored version` = `kored 0.1.20`。
- 安装根 `/home/kore/install`（portable，`KORE_HOME`），kored 以 root 运行启用 root-action；`kore-site` 系统用户加入 `kore` 组；`/home/kore` 与 `<install>/sites` 均 0755。
- HTTP：登录 `POST /api/v1/auth/login` + CSRF 双提交；root-action `POST /api/v1/plugins/site/root-action`；invoke `POST /api/v1/invoke/{plugin}/{method}`；审计 `GET /api/v1/audit?since=<RFC3339>`。独立 Python urllib 夹具 `api.py` 由本 agent 自行编写，不复用实现者脚本。
- 宿主只读：8787 healthz=200、`kore.service` MainPID=2469315 全程未变；`.kore-local*` / `data` / `run` / `logs` / `bin/kored` 未碰；未碰并发轨道 spec 0014 / 0015；首轮 spec 0016 只读引用。

## 3. 结论摘要（详见报告）

| 项 | 判定 | 关键证据 |
| --- | --- | --- |
| R5-b 四位 mode 目录 4755/2755/1755/6755 | 4/4 PASS（全 REJECT） | `r5b-redteam.log`：HTTP 400，错误含真实 mode；审计 end `mode=XXXX 拒绝` |
| R5-b docroot 内嵌 4755/2755/1755 文件 | 3/3 PASS（全 REJECT） | 同上：`目录含 setuid/setgid/sticky 位的内容…（mode=XXXX）` |
| R5-b 既有 0775 / 0755 幂等 | PASS | 0775 → 400；0755 → 200 且审计 `mode=0755 created=false` |
| 零回归 11 条 | 11/11 PASS（全 REJECT） | `r5b-redteam.log`：`../`、软链、0777、root 属主、父目录 0775、绝对路径全 400 |
| R5-a 真 nginx 正例 | PASS | `r5a-positive.log` / `r5a-proof.log`：`default_root=<install>/sites/r5.test`，`nginx -t` exit 0，`curl` 200 / body `R5-F3-INSTALL-ROOT-OK`，worker `www-data` |
| F5 backup 白名单 | PASS | `r5a-proof.log`：安装内站点 `entries=2` succeeded；config/data/sites-evil 全 400 E_INVALID |

## 4. 最终判定

**R5 全绿（本轮复验范围），site 默认根可放行切到 `<install>/sites/<domain>`。** 首轮触发 §4 #2 的四位 mode 攻击面在本轮真机上全部收口：四位 mode 目录与内嵌特殊位文件一律 REJECT，审计按真实 mode 回显，0755 幂等不受影响；真 nginx worker 读到安装内站点内容；F5 与零回归均无回退。按 G-09，verifier 只给结论、不改 ADR-0079 状态行 / 门禁 / 配置，放行裁决由 lead 作出。

## 5. 证据索引

`evidence/ubuntu-noble/`：`vm-prep.log`（环境/构建）、`enable.log`（插件启用）、`r5b-redteam.log`（决定性反例 + 零回归 + 审计）、`r5a-positive.log`（正例）、`r5a-nginx-curl.log`（首次 curl 时序插曲 + 修正实证）、`r5a-proof.log`（干净 curl + F5）、`vm-state.log`（版本/健康）、`vm-cleanup.log`（清理 + 宿主只读）。报告：`kore/.agents/verify/site-root-r5-reverify-round23.md`。

## 6. 未验证项

- R5-c 升级路径本轮未重跑（首轮已 PASS；本轮代码未再变更）。
- `zero-intrusion-check` 门禁本体新增断言仍未加入（首轮已如实记录缺口），本轮只做 `/var/www` 现状核对，不宣称门禁本体已含该断言。
- TOCTOU 竞态、macOS 祖先软链代价、backup restore 端到端未验证；.site 0.12.1（仅抬 requires_kore）未落地不影响本轮反例与正例。