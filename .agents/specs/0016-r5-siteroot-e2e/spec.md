# 0016 R5 站点默认根切换最终门禁（独立 verifier / red-team，G-09）
> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0079 · 结论以正文为准

> 状态：已执行（2026-12-12）· 里程碑 M5 · 结论：**R5 未全过，不放行 site 默认根切换到 `<install>/sites/<domain>`**（ADR-0079 §4 #2 触发）。
> 角色：独立 verifier / red-team（site-root-r5），不复用任何实现者结论；只读宿主，全部执行在临时 Ubuntu VM 内。
> 写域：`kore/.agents/specs/0016-r5-siteroot-e2e/`（本 spec + `evidence/ubuntu-noble/**`）与 `kore/.agents/verify/site-root-r5-round23.md`。未改源码 / 测试 / ADR / 门禁 / 配置 / 索引 / 运行态；未提交 / push / tag。
> 依据：ADR-0079（accepted 分阶段）§3.2 R5-a/b/c、§4 F3/F5、§9 五条复审条件；ADR-0069 §2；G-09 / G-29 / G-30。

## 1. 目标与判据

- R5-a 正例：真 kored（portable，`KORE_HOME=<install>`）+ 真 nginx，经登录态 HTTP 完成 `dir_provision` → `site.create` → `nginx -t` / reload → `curl` 读到安装内站点内容（F3）；backup 对安装内站点建备份计划成功（F5）。
- R5-b 反例：蓝军自构 12 条主反例 + 4 条附加反例 + 3 条 backup 反例，逐条贴命令 / 退出码 / 原文，期望全 REJECT。
- R5-c：存量 site 0.11.1→0.12.0 在旧内核 v0.1.17 被 G-14 拒绝、在新内核 v0.1.19 可用；`make zero-intrusion-check` + 独立断言「新站点在安装根内、/var/www 无新增」。
- 最终判据：真 nginx curl 读到安装内站点内容 + 反例逐条原文 + 明确放行/回退结论 + 本报告落盘。

## 2. 方法（纯净源码 + 隔离环境）

- 源码一律 `git archive` 自 tag：`kore v0.1.19`（`26eda991…`）、`kore v0.1.17`（`4e50293…`）、`kore-plugin-site v0.12.0`（`c79a804…`，dist 包 `2e13d9a0…`）、`kore-plugin-site v0.11.1`（`25c6712…`）、`kore-plugin-backup v0.7.1`（`e001cae…`）；不用宿主工作树未提交改动。
- VM：`cloud-localds` seed + `qemu-img create -b /mnt/data/vm/kore-evidence/noble.img` + `virt-install --import`；Ubuntu 24.04.5 LTS（Noble）；Go 1.26.8 官方 tarball（`tar -hxzf` 解引用，sha `d0f743b3…`）；nginx 1.24.0 由 VM 内 apt 安装。
- 安装根 `/home/kore/install`（portable），kored 以 root 运行以启用 root-action 通道；`kore-site` 系统用户加入 `kore` 通道组；`KORE_INSTALL_DIR` 由 supervisor 注入插件。
- HTTP 登录态经 `POST /api/v1/auth/login`，写请求双提交 `X-Kore-CSRF`；root-action 走 `POST /api/v1/plugins/site/root-action`，插件方法走 `POST /api/v1/invoke/{plugin}/{method}`。
- 宿主只读：8787 healthz=200、`kore.service` MainPID=2469315 全程未变；`.kore-local*` / `data` / `run` / `logs` / `bin/kored` 未碰；未碰并发轨道 0014 / 0015。

## 3. 结论摘要（详见报告）

| 项 | 判定 | 关键证据 |
| --- | --- | --- |
| R5-a.1 dir_provision + site.create | PASS | `r5a-dirprovision-clean.log`、`r5a-site-create-clean.log`：HTTP 200；目录 `755 kore-site:kore-site`；`applied=true` |
| R5-a.2 真 nginx curl（F3） | PASS | `r5a-nginx-curl.log`、`r5a-proof2.log`：`www-data` worker、`HTTP/1.1 200 OK`、body `R5-F3-INSTALL-ROOT-OK`、文件 `0644 kore-site:kore-site` |
| R5-a.3 backup 白名单（F5） | PASS | `r5a-proof2.log`：安装内站点备份 `entries=2`；`r5a-backup-negative.log`：config/data/sites-evil 全 400 E_INVALID |
| R5-b 12 条主反例 | 11 REJECT / **1 ACCEPT（缺陷）** | `r5b-redteam.log`：RT-8 四位 mode `4755` 返回 200 |
| R5-b 附加反例 | **3 ACCEPT（缺陷）** | `r5b-extra-modes.log`：`2755`、`1755`、含 4755 文件的 docroot 均 200 |
| R5-c 升级路径 | PASS | `r5c-upgrade.log`：0.1.17+0.11.1 exit 0；0.1.17+0.12.0 exit 2；0.1.19 升级 0.12.0 exit 0 |
| R5-c zero-intrusion | PASS（门禁本体）/ 断言缺口 | `r5c-prep.log`：17 pass 0 fail；`r5c-zi-assertion-check.log`：tag 源码未含新断言，独立文件系统断言通过 |

## 4. 最终判定

**R5 未全过 → 不放行默认根切换。** 蓝军证实既有目录的四位 mode（setuid / setgid / sticky）与 docroot 内 setuid 文件可被 `dir_provision` 静默接受，违反 ADR-0079 §2.1 的三位八进制纪律并命中 §4 #2「可建 setuid 位 → 重审形状；不可缓释则转 B」。按 ADR-0079 状态行与 §3.2 顺序硬约束，site 默认根继续 `/var/www/<domain>`（§4 B 分支），待形状修复并重跑 R5 后再裁决。

## 5. 证据索引

`evidence/ubuntu-noble/` 下：`vm-os.txt`、`virt-install.log`、`vm-disk-create.log`、`vm-state.log`、`vm-cleanup.log`、`vm-build.log`、`r5a-*.log`、`r5b-*.log`、`r5c-*.log`（含两次环境/夹具失败的留痕 attempt1）。报告：`kore/.agents/verify/site-root-r5-round23.md`。
