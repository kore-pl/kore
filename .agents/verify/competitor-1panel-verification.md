# 1Panel 隔离容器实测 · 独立 verifier 验收报告（G-09）

> 复核人：`competitor-1p-verifier`（G-09，非 competitor-1p、非 implementer）
> 日期：2026-11-29（Asia/Shanghai）｜任务卡：`task-359`（被验对象 `task-358` 产物）
> 被验对象：commit `6d0e5e3b3882aa2d2ca85257a12d10d3d39df06d`，单文件 `.agents/verify/competitor-1panel-live.md`（268 行）
> **硬纪律遵守**：全程只读复核（不改生产代码 / 不 pull / 不装包 / 不跑容器 / 不访问官方源 / 不碰 8787·`.kore-local-*`·宿主 systemd·`/etc`·宿主端口）；唯一写入 = 本报告；未 push。

## 总评：**PASS**

七个核心维度逐项坐实，一手数据内部自洽、跨文件旁证一致、诚实边界如实、清理物理回读全空；无不自洽、无夸大、无超越断言。按 task-359「任一不自洽/夸大/清理不全报 BLOCKED」判据，**不构成 BLOCKED，判 PASS**。

## 前置解锁判定：**三前置全部成立，不构成真实阻塞（UNLOCKED）**

| 前置 | 报告主张 | verifier 判定 | 依据 |
| --- | --- | --- | --- |
| `/dev/kvm` 缺失 | 走 privileged 容器 systemd 路径，不需 kvm | **UNLOCKED** | :16 `ls -l /dev/kvm` EXIT=2 如实记录；:54 容器以 `--privileged` 起 `/lib/systemd/systemd` 作 PID1；:6/:228 实测 `is-system-running=running`，systemd PID1 干净。路径自洽，确实不依赖 `/dev/kvm`。 |
| 无 guest 镜像 | `docker pull jrei/systemd-ubuntu:24.04` EXIT=0 / 11.5s，无需 ISO | **UNLOCKED** | :17 / :54 镜像名与 systemd 255 / Ubuntu 24.04.5 一致；:6 明示未走 nspawn / qemu TCG。 |
| DNS fake-IP 未确认 | 确认 fake-IP 但链路通，官方源实测可达 | **UNLOCKED** | :18 fake-IP `198.18.0.225` 经 Meta table 2022 出网、无 HTTP_PROXY（mirrors）；:23-25 `quick_start.sh` curl `http=200 bytes=2504 ip=2001:2::b3 ttfb=0.249064s EXIT=0`；:26-27 `stable/latest`=`v1.10.34-lts` EXIT=0；:28-32 安装包 1.142s / 47,176,637 B，sha256 期望=实测=`c22b1daf…a7d74a63c`；:37-44 容器内 urllib/curl 均 HTTP200 / 2504 B。一手命令+退出码齐备。 |

结论：推翻「必须 VM / privileged 容器 systemd 不干净 / fake-IP 不通」的预检预判，且证据是一手 curl/pull/is-system-running，非臆断。

---

## 1. git 提交元信息（PASS）

- `git show --stat 6d0e5e3`：单文件 `.agents/verify/competitor-1panel-live.md`，**268 insertions / 0 deletions**；`--name-status`=`A`；`--numstat`=`268 0`。与任务卡「精确单文件 268 行」一致。
- commit message 首行 `[agent:competitor-1p] docs(verify): 1Panel 隔离容器真机实测一手数据`，含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` → **DCO 具备**。
- `git status -sb`=`## main...origin/main [领先 1]`；`git branch -r --contains 6d0e5e3` 为空 → **未 push**（符合报告 :232「未 push」）。工作区另有他人未提交改动（`scripts/usability-pending.txt`、` .agents/.agents/`、两个 e2e 文件），本轮未触碰。

## 2. 版本纠错诚实性（PASS）

- :35 明示 round37 取证的 `v2.5.1` CDN 路径 `/stable/v2.5.1/release/...` 实测 404（112 B）、GitHub release 存在但 `assets=0`，故改用 current stable `v1.10.34-lts`；并声明「**两版本不可混排**，本节只报本轮实测版本」。
- 旁证：`benchmark-auth-design.md:4/22/98` 确以 1Panel `v2.5.1` 官方包为取证对象 → round37 确实用过 v2.5.1，纠错有真实来源。全仓无第二处 `assets=0`/该 404 的一手命令记录（属 round37 结论的继承引用），但报告明确标注为「实测」且不与本轮数据混排，**判诚实、非臆断**；未据此作任何跨版本性能排名。

## 3. 一手数据自洽（PASS）

逐项数字交叉核对，内部三处出现（原始块 / §4.4 表 / §9 结论）一致，无誊写冲突（对比 BT round54 曾因汇总表 0.000492 vs 原始 0.000803 判 BLOCKED 的先例，本轮未发现同类问题）：

| 维度 | 报告值（行号） | 自洽核验 |
| --- | --- | --- |
| 容器启动 / install.sh 稳态 | 0.267s（:81）/ 3.638s（:87） | 驱动日志 `01:50:56→01:51:00`≈4s 墙钟含 PTY 收尾；安装日志 :89-90 `17:50:56→17:50:57`≈1s。**强佐证**：驱动 01:50:56 CST 与安装日志 17:50:56 UTC 恰差 8h，同一时刻，解释自洽。pull 11.5s / 包下载 1.142s 明确不计入（:94，合 BT"pull 不算"口径）。首次依赖准备≈2min 如实单列、取稳态值。 |
| 首屏 | 3×HTTP200 / 3449 B / TTFB 0.002718/0.001290/0.001638 s（:105-107） | 区间 1.29–2.72ms 与 :162/:229 一致；bytes 3449 三处一致；根路径 200/1410B 如实记录（:110-111）。 |
| 安全入口 | `mfy8eeeymt`（:100/:206/:229） | 明示从安装输出 `Internal address` 读 + `1pctl user-info` 交叉确认，**非猜**（与 BT 从 `admin_path.pl` 读同口径）。10 位 hex 与脚本 `md5|head -c 10` 一致。 |
| 空载 VmRSS 双口径 | 主进程 `/proc/3200/status` 第二批中位 133,592 KiB≈130.46 MiB（:127-128）；容器 `docker stats` 165.7–174.9 MiB / 62 PIDs（:139-140） | 两口径**单列不混**（:143/:162-163/:219-220）。133,592/1024=130.46 MiB 换算正确；第一批 134,164 KiB 亦如实保留（:126/:162）。宿主 ps 看不到容器 PID namespace 进程已解释。 |
| CPU | 25 ticks/60s，25/60/100≈0.417%（:149-154） | 算式正确（100 ticks/s）。含后台同步失败重试（:156 `[ERROR] App Store synchronization failed 426`）如实记录、未 cherry-pick 低值。 |
| fd / 线程 / root | fd 13–14、Threads 26（:129-131）；Uid 0 0 0 0（:132/:204） | :162 表与正文一致；root 与 `1panel.service` 无 `User=` 解释一致。 |
| kore round54 复用值 | 1551B / 0.78–2.72ms区间口径 / 14460 KiB / 0 ticks / fd79 / 线程14（:164-165） | 与 `competitor-bt-live.md:98-104/132/139` 逐值一致；kore `0.1.6`（:221）与 BT-live:190 一致；明确「同硬件不同日」（:167/:221）。 |

## 4. 写操作 NOT VERIFIED 判定（PASS）

- :171-196 明列建站点 / 建数据库 / 建计划任务三项 **NOT VERIFIED**，给出登录链路取证原文：`POST /api/v1/auth/login` 字段（:178）、口令客户端 RSA+AES-CBC 加密链（:180-181）、`login-ops.py probe` 得 `PROBE_STATUS=200 CODE=406 MSG=ErrCaptchaCode`（:183，证明加密链正确仅缺验证码）、captcha 120×50 扭曲图、三次提交仍 `CODE=406`（:186-187）。
- 失败原因归为**本机无 vision provider**（`modlens` No vision provider、`read_image` 目视多次不匹配），属验证码 OCR 不可靠、非面板缺陷；不继续爆破避免锁定（:190）。
- 与 `competitor-bt-live.md:157/167` 三项写操作 NOT VERIFIED 同口径；:196/:217 明确「差异是可脚本化路径差异，不是功能有无结论」，判**诚实、非伪造**，无「BT 未做而 1Panel 做了」的不对称夸大。

## 5. 诚实边界（PASS）

§8 八条 + §9 逐条核对，均如实、无超越断言：
架构不可比（:215，kore 薄壳 vs 1Panel 单体 web+DB+调度）、kore 不内置 web server（:216，裁决37）、BT/1Panel 写操作同 NOT VERIFIED（:217）、官方「188→94MB」声明级不与实测混排（:5/:218）、隔离开销单列（:219）、RSS 双口径（:220）、同硬件不同日 / 版本对齐（:221）、非生产测试环境不作超越结论（:222）。§0 与 §9 多处显式「不作全面超越断言」、只给数据。**未发现任何超越性断言**。

## 6. 清理物理回读（PASS，verifier 独立只读复跑）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| 容器残留 | `docker ps -a --filter name=onepanel-bench-r55` | 空，EXIT=0 |
| 网络残留 | `docker network ls --filter name=onepanel-bench-r55-net` | 空，EXIT=0 |
| 临时目录 | `ls -ld .../kore-pl/.bench1p-r55` | No such file or directory（EXIT=2，即已删） |
| 端口 | `ss -ltn \| grep ':18881 '` | 空 → 18881 FREE |
| exclude 标记 | `tail -8 kore/.git/info/exclude` + grep bench1p/competitor-bt-r55 | 末段仅 `/.tmp-rss-quant-*/`、`.deploy-tmp/`（他人标记），本轮两行标记消失、NO_MATCH |
| harness/凭据 | `find ... -name install-driver.py/login-ops.py/login-interactive.py/pw-probe.py/panel-credential` | 空 |
| `.bench1p*` 家族 | `find ... -maxdepth 2 -name '.bench1p*'` | 空 |
| 明文凭据 | `make secret-check` | EXIT=0，0 FAIL / 35 匹配（占位与 grep 正则片段合规）/ 1 WARN —— WARN 为**他人文件** `backup-download-verification.md:125`，与本轮无关（报告 :60/:207 口令均 `[REDACTED]`/`**********`） |

未触碰宿主 systemd / 8787 / `.kore-local-*` / `/etc` / 宿主端口；未执行任何删除或容器操作（仅只读查询）。

## 7. 唯一写入与提交

本轮仅新增本报告 `kore/.agents/verify/competitor-1panel-verification.md`，将按纪律精确 `git add` + `git commit -s`（署 `[agent:competitor-1p-verifier]`）、**不 push**。

## 结论

- **总评：PASS**
- **前置解锁判定：三前置全部 UNLOCKED（/dev/kvm 缺失无碍 privileged 容器 systemd；systemd 镜像 11.5s 拉起且 `is-system-running=running`；fake-IP 链路实测通、官方源 curl HTTP200/2504B、包下载 sha256 一致）**
- 版本纠错诚实、一手数据自洽、写操作 NOT VERIFIED 判定诚实（与 BT round54 同口径）、诚实边界如实、清理物理回读全空、commit 6d0e5e3 单文件 268 行 + DCO + 未 push 全部坐实。
- 无 BLOCKED 项。
