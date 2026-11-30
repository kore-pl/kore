> 状态: final · 归属: delivery-closeout · 采集: 2026-11-30 · 任务: task-461 · 里程碑: D2/D4 全链落地后统一收口

# DELIVERY-FINAL-R80 — D2/D4 全链落地后统一交付清单现状对账

## 0. 取样口径与纪律（先验干净）

**本文所有数字均为 2026-11-30 现场重新采集，禁止沿用旧快照。**

`.agents/verify/delivery-gap-audit.md`（2026-11-23 老快照）**仅作章节结构模板**，其数字（187 卡 / 178 completed / 285 提交 / 159 报告 / 24 仓）**全部作废、一个不引用**。

```
命令: cd /home/pt/Work/GolandProjects/kore-pl/kore
      ls .agents/verify/*.md | wc -l
      ls .agents/verify/screenshots/ | wc -l
退出码: 0
关键输出: md=473  screenshots=1410
```

> 说明：任务卡写"471 份报告 / 1410 张截图"是派发时的近似值；现场 `*.md` 实数 **473**（含本轮新增报告），截图 **1410** 一致。以现场实测为准。

采集性质：**纯只读采集 + 只写本报告一个文件**。未改生产代码 / 版本 / 索引，未碰 8787 / `.kore-local-*` / 宿主 / 宿主 DB / 真实 sshd / 外网 / `/etc/ssh`。命令失败如实报原文。一次性脚本全部 inline（`python3 - <<'PY'`）或 `mktemp -d` 且同调用内清理，工作区零残留临时脚本。

前置回读（动手前先确认两卡 completed）：

```
命令: team_task_get("task-458")  /  team_task_get("task-460")
结果: 两卡均 status=completed  → 前置满足
命令: team_task_get("task-461") + team_task_update(claim)
结果: task-461 revision=2, owner=delivery-closeout, status=in_progress
```

当前 git 基线（写前回读）：`HEAD=dcc61319ee63604da1ed823d9a41f7947cf134f8`，branch=`main`。工作区另有他人改动 ` M scripts/usability-pending.txt` 与大量 `??`（历次报告 / dist tar.gz / data / screenshots），**均未触碰**；本报告精确 add 单一路径提交。

---

## 1. 三仓最终版本与发布态

### 1.1 kore（内核）

```
命令: grep -n 'VERSION' Makefile | head -3
      grep -n 'version' cmd/kored/main.go | head -3
      git describe --tags --abbrev=0
退出码: 0
关键输出: Makefile:29: VERSION   ?= 0.1.13
          cmd/kored/main.go:17: var version = "0.1.13"
          latest tag = v0.1.13
```

```
命令: git rev-parse v0.1.13                 # tag object
      git rev-list -n 1 v0.1.13             # peeled commit
      git verify-tag v0.1.13
退出码: 0
关键输出: tag   = 63c840e4095817b5422e881218d5dd5868055896
          peeled= dcc61319ee63604da1ed823d9a41f7947cf134f8   (== HEAD)
          Good "git" signature for pengtang1024@qq.com with ED25519 key
          SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I
```

```
命令: git remote -v
关键输出: origin = https://gitea.iouf.cn/kore-pl/kore.git
          github = git@github.com:kore-pl/kore.git
          gitee  = git@gitee.com:pengtang1024/kore.git
```

```
命令: for r in origin github gitee; do git ls-remote https://... refs/heads/main refs/tags/v0.1.13 refs/tags/v0.1.13^{}; done
退出码: 0
关键输出: 三端 main   = dcc61319ee63604da1ed823d9a41f7947cf134f8
          三端 tag    = 63c840e4095817b5422e881218d5dd5868055896
          三端 peeled = dcc61319ee63604da1ed823d9a41f7947cf134f8
```

```
命令: for r in origin github gitee; do git rev-list --left-right --count HEAD...<remote>/main; done
退出码: 0
关键输出: origin 0  0
          github 0  0
          gitee  0  0        # 三仓 ahead/behind 全 0/0
```

```
命令: sha256sum dist/kore-0.1.13.tar.gz
退出码: 0
关键输出: 929b2bd19286df6aecb0a7961ab8b0501dccad77c44c7823fd88b4ace57f1eac
          (dist/kore-0.1.13.tar.gz.sha256 逐字一致)
```

### 1.2 ssh-guard（插件仓）

```
命令: cd ../kore-plugin-ssh-guard
      git rev-parse --abbrev-ref HEAD
      grep version info.json / grep version manifest.json
      git describe --tags --abbrev=0
退出码: 0
关键输出: branch = develop        # 注意：该仓当前在 develop，非 main
          info.json.version = 0.5.3
          manifest.json.version = 0.5.3
          latest tag = v0.5.3
```

```
命令: git rev-parse v0.5.3                 # tag object
      git rev-list -n 1 v0.5.3             # peeled commit
      git verify-tag v0.5.3
退出码: 0
关键输出: tag    = b5d8e93a0ec303796c626c492f37171b07f41d49
          peeled = e809284fda525fc68fb94de461d90f3298b09802  (== HEAD)
          Good "git" signature for pengtang1024@qq.com with ED25519 key
          SHA256:rmD48/4QMXSKhsVWi85ks7TMYDXTwSVInMW2ioP3r/I
```

```
命令: 三端 HTTPS ls-remote main / tag / peeled + ahead/behind
退出码: 0
关键输出: 三端 main=e809284  tag=b5d8e93  peeled=e809284
          三端 ahead/behind = 0 0
          dist/ssh-guard-0.5.3.tar.gz sha256 =
          068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4
```

### 1.3 kore-plugins（静态索引仓）

```
命令: cd ../kore-plugins
      git rev-parse HEAD; git rev-parse --abbrev-ref HEAD
      三端 ls-remote refs/heads/main + ahead/behind
退出码: 0
关键输出: HEAD = b4741b38eb596ce727f36d03415e997d12b35969
          branch = main
          三端 main = b4741b38eb596ce727f36d03415e997d12b35969
          三端 ahead/behind = 0 0
```

### 1.4 双 Release 回读

```
命令: gh release view v0.1.13 --repo kore-pl/kore
      gh release view v0.5.3 --repo kore-pl/kore-plugin-ssh-guard
退出码: 0
关键输出: kore v0.1.13      — "kore v0.1.13 — D2/D4 回滚链路收口"
                            asset: kore-0.1.13.tar.gz + .sha256
          ssh-guard v0.5.3  — "ssh-guard v0.5.3 — D4 回滚 target_prefix 规范化"
                            asset: ssh-guard-0.5.3.tar.gz + .sha256
          both published 2026-11-30T06:08Z
```

> Gitee 双 Release 在 `release-d2-r80.md` §5 有完整一手记录；本轮未独立复跑 Gitee Release API，作为证据链引用而非本轮新测数字。

**项 1 结论**：三仓最终版本 kore `0.1.13`（ peeled `dcc6131` = HEAD）/ ssh-guard `0.5.3`（ peeled `e809284` = HEAD）/ plugins HEAD `b4741b3`，三端 main/tag/peeled 全一致、三仓 ahead/behind 全 `0/0`，双 Release 已发布、签名验签通过。现状为**已发版、已对齐**。

---

## 2. 24 插件仓 version 一致性

```
命令: python3 inline（无临时文件）扫 ../kore-plugin-* 24 仓：
      比对 info.json.version vs index/plugins.json version、
      tag=v<version> 存在性、git rev-list --count <tag>..HEAD、requires_kore
退出码: 0
关键输出: info.version==index.version 不一致数 = 0  (24/24 一致)
          tag 缺失数 = 0  (24/24 tag 存在)
          requires_kore 全含 <0.2.0  (24/24，异常 0)
```

逐仓明细（id / version / HEAD 领先 tag 数）：

| 插件 id | version | tag→HEAD 领先 | 插件 id | version | tag→HEAD 领先 |
| --- | --- | --- | --- | --- | --- |
| app-deploy | 0.4.2 | 0 | logs | 0.5.5 | 3 |
| backup | 0.6.0 | 1 | monitor | 0.6.0 | 0 |
| container | 0.6.1 | 8 | process | 0.3.1 | 3 |
| cron | 0.9.1 | 3 | redis | 0.6.1 | 3 |
| db-mysql | 0.5.3 | 3 | runtime-node | 0.4.1 | 0 |
| db-postgres | 0.6.0 | 0 | runtime-php | 0.4.0 | 0 |
| discover | 0.3.2 | 3 | runtime-python | 0.5.0 | 0 |
| dns | 0.5.3 | 8 | site | 0.9.0 | 0 |
| echo | 0.1.7 | 0 | ssh-guard | 0.5.3 | 0 |
| file | 0.3.7 | 0 | ssl | 0.8.1 | 3 |
| firewall | 0.3.2 | 0 | terminal | 0.2.2 | 3 |
| integrity | 0.6.1 | 3 | waf | 0.6.0 | 0 |

`requires_kore`：site 为 `>=0.1.1 <0.2.0`、ssh-guard 为 `>=0.1.12 <0.2.0`，其余 22 仓均 `>=0.1.0 <0.2.0`。

**"未发版内容"仓（HEAD 领先 tag，共 12）**：`backup(1) / container(8) / cron(3) / db-mysql(3) / discover(3) / dns(8) / integrity(3) / logs(3) / process(3) / redis(3) / ssl(3) / terminal(3)`。

> 判读：索引锁的是已发版 tag 产物，HEAD 领先部分属**未发版内容**，是正常滚动状态，**不是版本一致性缺陷**。不将其误判为问题。

**项 2 结论**：24/24 仓 `info.json.version == 索引 version`、tag 全存在、`requires_kore <0.2.0`；12 仓 HEAD 领先 tag 属未发版内容（如实标注、非缺陷）。

---

## 3. 索引 / 市场 / Preset 门禁现状

工作目录 `../kore-plugins`：

```
命令: bash scripts/validate-index.sh
退出码: 0
关键输出: [INFO] 签名校验开启 ed25519 全量验签
          [OK] schema 必填/id 唯一/sha256 格式 (24 条)
          [OK] 版本单调递增 / 同 id@version 唯一 sha
          [OK] 预设引用可解析 (47 条)
          [OK] market 逐字节一致 (24)
          [OK] ed25519 签名验证通过
          [OK] 索引校验全部通过
```

```
命令: bash scripts/build-market.sh --check
退出码: 0
关键输出: [OK] market/plugins.js 与索引逐字节一致（24 个插件）
```

```
命令: bash scripts/validate-presets.sh
退出码: 0
关键输出: 8 预设 db-only/dev/full/gateway/minimal/security/web-lite/web-pro
          [OK] 校验通过：8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN
```

```
命令: cd ../kore && make version-check
退出码: 0
关键输出: [ OK ] version-check: 内核 VERSION=0.1.13 覆盖 24 个插件，
          全部落在 requires_kore 区间内
```

### 3.1 24 条 download_url 全量实探

```
命令: python3 inline + curl -sL，逐条下载到 mktemp -d /tmp/deliv-r80-dl.XXXXXX，
      比对 sha256 与索引，同调用内 rm -rf 清理
退出码: 0
关键输出: SUMMARY total=24  http200=24  non200=0  sha_match=24  mismatch=0
          cleanup 后 TMP existed? NO
```

逐条 `got==want`（sha256 前 12 位，全 24 条一致）：`app-deploy 9cb53ea2a7fc / backup a5043d36d951 / container 9923c35d58d8 / cron 28e235134878 / db-mysql ad2cf520054b / db-postgres eaee8be25b02 / discover 6a4614fe4449 / dns 7faca6684808 / echo 1d6478fbe019 / file f5920acd1c51 / firewall 0459006143c8 / integrity 23d1a5d06678 / logs a648f118df26 / monitor d3c8c1542540 / process 31b6b1b86d14 / redis f5fa0dc7727b / runtime-node d9e7d17029ff / runtime-php 8e500b28cae4 / runtime-python cc9d8712575f / site 781ffe8b9976 / ssh-guard 068bd62741ff / ssl 76f08d12fb21 / terminal 7b9013f42df1 / waf 5728a3d83049`。

**项 3 结论**：4 项门禁（validate-index 含 ed25519 全量验签 / build-market --check / validate-presets / version-check）全 `exit=0`；24 条 download_url 全 `200` 且 sha 全一致。索引—市场—预设—内核版本四层自洽。

---

## 4. 竞品对标证据链现状（引用，不重复数字）

来源：`docs/FEATURE-PARITY.md` §12「一手同口径真机实测回填（round54–63）」L174–213。完整数字 / 命令 / 退出码 / commit 锚点见一手报告 `.agents/verify/parity-live-evidence-r67.md`（118 行），本文只回填结论性锚点，**不复制具体数字**。

```
命令: for f in parity-live-evidence-r67.md parity-evidence-r27.md
      competitor-bt-live.md competitor-1panel-live.md
      competitor-bt-write.md competitor-1p-write.md
      competitor-site-db-r59.md site-connect-container-live.md; do
        test -f .agents/verify/$f && echo OK $f; done
退出码: 0
关键输出: 8 份一手报告全部 OK（行数 118/115/239/268/246/195/299/153）
```

```
命令: for c in e3f5337 6d0e5e3 65571d4 36f3b80 1e228d5 30467da 7b2e0c5 024abf2 b077bcb 3fb0754; do git show -s --format='%h %s' $c; done
退出码: 0
关键输出: e3f5337 BT 资源一手 / 6d0e5e3 1Panel 资源一手 /
          65571d4 BT 写 / 36f3b80 1P 写 / 1e228d5 site-db-r59 /
          30467da site 连接一手 / 7b2e0c5 独立验收 PASS /
          024abf2 fd 修复 / b077bcb fd 验收 / 3fb0754 token IP 绑定
          —— 10 个 commit 锚点全部可解析
```

现状（引自 §12，均为**已 VERIFIED**）：

- 空载 RSS（双口径分列）/ 首屏 / 计划任务：宝塔、1Panel、kore 三家均有一手同口径实测（§12.1–12.2）。
- 建站 / 建库：三家均 **VERIFIED**——早前 BLOCKED 是"隔离镜像缺依赖 + 禁网口径"的过程记录，r59 补齐依赖后已全部 VERIFIED（§12.2）。kore 侧建站另有隔离真机 `applied=true` + 三重回读全绿（锚点 `30467da` / 独立验收 `7b2e0c5`）。
- fd=79 是 round54 **修复前快照**，已由 `024abf2` 修到 9、独立验收 `b077bcb` PASS。

诚实口径（§12.3–12.4）：**架构不可比单列**（kore 薄壳 + 独立插件、无内置 web server〔裁决37〕 vs BT/1Panel 单体自带 nginx/MySQL/PHP；RSS 比的是各自主进程，非 kore 主壳 vs 竞品整容器）；官方声明级数字不混排；写操作不同业务动作/不同日，耗时不可横比；结论仅事实并列，**不作"全面超越竞品"断言**（历史结论：功能全面对标=中、全面超越=弱〔不成立〕、资源全面超越=弱）。

**项 4 结论**：证据链完整（8 份一手报告 + 10 个可解析 commit 锚点）；三家空载 RSS/首屏/建站/建库/计划任务均 VERIFIED；架构不可比单列、不作超越断言——如实呈现现状。

---

## 5. 已交付能力域盘点（22 项）

来源：`docs/FEATURE-PARITY.md` §0 L13（口径）与 §2 矩阵 L27–49；产品分级真源为 `docs/PLUGIN-MATURITY.md` §0 引用的 `PLUGIN-CATALOG.md` §6.1。

```
命令: python3 inline 扫 FEATURE-PARITY.md §2 矩阵行，统计等级列
退出码: 0
关键输出: 矩阵能力行 23  →  生产级 14 / 基础级 8 / 不做 1
          §0 口径：覆盖 22 项能力域 = 14 生产级 + 8 基础级 + 6 明确不做
```

**§0 口径 22 项 = 14 生产级 + 8 基础级 + 6 明确不做**（"对标"指能力覆盖，不指界面逐像素一致）。§2 矩阵落表 22 项能力域 + 1 行"多用户权限=不做"（合计 23 行）：

- **生产级 14（已交付）**：网站/站点管理、域名与伪静态、反向代理、SSL 证书与自动续期、PHP 运行时、MySQL/MariaDB 管理、Redis、文件管理、计划任务 cron、系统监控与告警、防火墙/端口、备份（本地）、日志查看分析、一键部署应用。
- **基础级 8（已交付，边界用例延 v1.1）**：Node 运行时、Python 运行时、PostgreSQL 管理、WAF、SSH 加固、木马/文件完整性、DNS、容器管理。
- **明确不做**：多用户权限（对应 G-11）。

> 注：§0 写"6 项明确不做"是产品级 G-11 六项（见项 6）；§2 矩阵只对"多用户权限"逐行落"不做"，其余 5 项是"无能力域行"的非目标，二者口径不同、不矛盾。
> 插件成熟度：`PLUGIN-MATURITY.md` §0 当前为 **L0 0 / L1 0 / L1.5 2 / L2 21 / L3 0**（23 个可分级仓）；产品分级以 §6.1 的 **12 生产级 / 8 基础级** 为真源；仓库 `info.json` `depth_level` 当前 23 `production` / 1 `basic`（ssh-guard 已 basic），偏差按 ADR-0045 随各仓自然发版收敛。索引版本对齐 **24/24 已同步**（本轮项 2 再次实证）。

**项 5 结论**：22 项能力域按"14 生产级 / 8 基础级 / 6 明确不做"口径归档；已交付能力由插件承载（24/24 索引对齐），"已交付 vs 占位 vs 明确不做"如实标注，占位/边界用例按 v1.1 延后，不作超额宣称。

---

## 6. 诚实边界汇总

| # | 边界 | 现状（如实） | 证据 |
| --- | --- | --- | --- |
| 1 | C2 生产 CA 真签发 | **未做**。本地回环独立 mock CA 真签发已验（`c4c7f30` / `7a8d8b6` PASS），但 Let's Encrypt 生产 CA 真签发 / 真实可信链 / CA 风控 / 公网域名 HTTP-01 / EAB / 8787 UI 截图**均未做**。只读探测裁决 b)「资源不全」=真实域名+DNS 控制权 / DNS provider token / 公网 IPv4 + 80 入站 / 真实公网出网四类外部资源缺口（非代码缺口）。可重开判据：用户给真实域名或 EAB 凭据且确认非 198.18.x 代理层。 | `FEATURE-GAP-BACKLOG.md` §2 L47–60 |
| 2 | G-11 六项非目标 | **明确不做**：多用户 RBAC、集群/多机、模板市场、厂商云存储深度集成、拖拽建站、多语言全量框架 i18n（中文为主 + 英文可选骨架例外）；另不做容器编排 / 多租户 SaaS / 移动 App / 重型主题。 | `AGENTS.md:47`（G-11） |
| 3 | "全面超越竞品" | **无终局证据、不成立**。有一手同口径实测，但架构不可比（薄壳 vs 单体）、RSS 双口径分列、写操作不同日不可横比；历史结论功能全面对标=中、全面超越=弱（不成立）、资源全面超越=弱。本报告只陈述现状，不作超越断言。 | `FEATURE-PARITY.md` §0 证据等级 / §12.3–12.4 |
| 4 | D4 修复 ≠ D2 已发版 | 两件独立事实：D4 = ssh-guard `0.5.3` 回滚 `target_prefix` 规范化修复（peeled `e809284`，已发版）；D2 = kore `0.1.13` 回滚链路收口（peeled `dcc6131`，已发版）。二者分别签 tag、分别发布，**不互相替代**；"D4 修好"不能读作"D2 全链无剩余边界"。 | 本文 §1.1/§1.2 |
| 5 | 真机容器 ≠ 宿主 | 竞品与 kore 建站等一手实测均在**隔离容器 + 高位端口**进行（非 8787 主实例 / 非 `.kore-local-*` / 非宿主端口 / 非宿主凭据）；kore 建站 VERIFIED 属本机隔离环境（`nginx:alpine` + 隔离 kored），不代表所有发行版 / 容器形态。 | `FEATURE-PARITY.md` §12.4 第 1、6 条 |
| 6 | D2/D4 运行态（deploy-d2 回读） | kore `0.1.13` + ssh-guard `0.5.3` 在 8787 运行、`/-/healthz` 200、`ledger-rollback-execute` live 计数 0→1、live sshguard.js sha 由异变同（=web/dist，cmp exit0）、`.kore-local.yaml` 未变（mtime 2026-11-25 20:15:44 +0800 / size 1734）。8787 由系统服务 `/etc/systemd/system/kore.service` 提供（非 `systemctl --user`）。本轮仅只读回读报告，未再连 8787。 | `deploy-d2.md`（证据链引用） |

---

## 7. 额外核实：`sites copy-hosts` 计数 0→0 的归因（deploy-d2 遗留疑点）

deploy-d2 报告记 `sites copy-hosts` before→after 均 `0`，标为"部署前 live 就是 0，非退化"。本轮只读核实该功能是否真的没进当前二进制。

```
命令: cd kore
      grep -c 'copy-hosts' web/dist/sites.js
      grep -rn 'copy-hosts' .agents/ docs/ web/ scripts/
退出码: grep -c 返回 1（0 次命中）；grep -rn 返回 0
关键输出: web/dist/sites.js 中 'copy-hosts' 命中 0 次
          全仓仅命中 .agents/verify/deploy-d2.md:100（即判据名本身，非代码符号）
```

```
命令: sha256sum web/sites.js web/dist/sites.js
退出码: 0
关键输出: 两者逐字节一致 = db36afa73147b4ebfe8c77a763dd01b1f31196a86e930c2c7e160aaf99a1f4b0
```

真实符号（源码 `web/sites.js`，dist 同内容）：

```
web/sites.js:582  var hostsLine = '127.0.0.1 ' + domain;
web/sites.js:583  var copyHosts = add(ops, el('button', 'btn btn-ghost', '复制本机 hosts 行'));
web/sites.js:584  copyHosts.type = 'button';
web/sites.js:585  on(copyHosts, function () {
web/sites.js:586-587  copyText(... 'hosts 行已复制' ...)  # 复制 + 成功提示
web/sites.js:590-592  field-hint 文案（"复制本机 hosts 行"用途说明）

命令: grep -c '复制本机 hosts 行' web/dist/sites.js
      grep -c 'copyHosts' web/dist/sites.js
      grep -c 'hostsLine' web/dist/sites.js
退出码: 0（三者）
关键输出: '复制本机 hosts 行'=2 次  /  copyHosts=3 次  /  hostsLine=3 次
```

**结论（如实、不臆断）**：P2-7「复制本机 hosts 行」功能**确实进了当前二进制**（源码与 dist 逐字节一致，按钮/变量/文案均在）。DOM 实现为 `class="btn btn-ghost"` + 文案「复制本机 hosts 行」的按钮，**没有 id、也没有 `copy-hosts` class 或同名 JS 符号**。deploy-d2 的 `before→after = 0` 是**用字面串 `copy-hosts` 计数导致的选择器名不匹配误报**，不是"功能没进当前二进制"。

> 说明：本轮**不改代码、不改 deploy-d2 报告**；只在本清单如实记录核实结论与 grep 行号证据。若后续要修正该判据，应把计数选择器由字面串 `copy-hosts` 改为文案「复制本机 hosts 行」或变量 `copyHosts`——属后续动作，不在本任务范围。

---

## 8. 总览（现状一句话）

D2/D4 全链已落地并对齐：三仓版本/发布态三端一致、ahead/behind 全 0/0、双 Release 与签名在案；24 插件仓版本/索引/依赖一致（12 仓 HEAD 领先 tag 为未发版内容、非缺陷）；4 项门禁全绿、24 下载 URL 全 200 且 sha 一致；竞品对标与 22 能力域盘点证据链完整；诚实边界（C2 生产 CA 未做 / G-11 六项不做 / 不作超越断言 / D4≠D2 / 容器非宿主）如实列明。

**本文只陈述现状，不作"全面超越"断言。** 交付清单统一收口完成。

---

## 附：采集命令索引（逐项可复算）

| 项 | 关键命令 | 退出码 |
| --- | --- | --- |
| 0 | `ls .agents/verify/*.md \| wc -l`、`ls .agents/verify/screenshots/ \| wc -l` | 0 |
| 1 | `grep VERSION Makefile`、`grep version cmd/kored/main.go`、`git describe --tags`、`git rev-parse/rev-list/verify-tag`、`git ls-remote` 三端、`git rev-list --left-right --count`、`sha256sum dist/*.tar.gz`、`gh release view` | 全 0 |
| 2 | `python3 inline` 扫 24 仓 info.json/index/tag/requires_kore | 0 |
| 3 | `bash scripts/validate-index.sh`、`build-market.sh --check`、`validate-presets.sh`、`make version-check`、`curl -sL`+sha256×24 | 全 0 |
| 4 | `test -f` ×8 报告、`git show -s --format` ×10 锚点 | 全 0 |
| 5 | `python3 inline` 统计 FEATURE-PARITY §2 矩阵等级分布 | 0 |
| 6 | 只读回读 `FEATURE-GAP-BACKLOG.md` §2 / `AGENTS.md:47` / `deploy-d2.md` | 0 |
| 7 | `grep -c 'copy-hosts'`、`grep -rn`、`sha256sum web/sites.js web/dist/sites.js`、`grep -c` 真实符号 | grep -c 返回 1（0 命中，符合预期）；其余 0 |
