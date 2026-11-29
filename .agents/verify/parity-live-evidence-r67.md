# 竞品一手同口径真机实测证据回填对照表（round54–63 → r67）

> 日期：2026-11-29（Asia/Shanghai）｜写域：本文件（`.agents/verify/parity-live-evidence-r67.md`）｜任务卡：task-383
> **性质**：诚实证据回填，把 round54–63 已落盘的一手真机实测数字回填进 `docs/FEATURE-PARITY.md`（§0 口径 / §2 锚点 / §12 新节）。
> **口径升级**：从「官网推断 / 资源未验证 / 全面超越不成立」升级到「**有一手同口径实测，但架构不可比，仍不作全面超越断言**」。
> **不作超越断言**：本表只做事实并列，不给"谁全面更强"的排名；声明级数字不与实测混排；RSS 双口径分列；架构不可比单列。

---

## 0. 证据清单与 commit 锚点

所有 commit 均经 `git cat-file -t <sha>` 验证为 commit 对象（退出码 0）。

| 证据文件 | 内容 | 一手 commit | 独立验收 commit |
| --- | --- | --- | --- |
| [competitor-bt-live.md](./competitor-bt-live.md) | BT `:latest` 空载 RSS/CPU/fd/线程 + 首屏 + kore 同口径对照 | `e3f5337` | `fbb093f`（初判 BLOCKED：TTFB 汇总 0.000492 与样本 0.000803 不一致）→ `2a1ddde`（改数解 BLOCKED） |
| [competitor-1panel-live.md](./competitor-1panel-live.md) | 1Panel v1.10.34-lts 空载 RSS/CPU/fd/线程 + 首屏 + kore 同口径对照 | `6d0e5e3` | `b55f9e8`（总评 PASS） |
| [competitor-bt-write.md](./competitor-bt-write.md) | BT 官方 `bt 5` 解锁登录 + 建计划任务成功 + 建站/建库 BLOCKED（过程） | `65571d4` | `8bf2424`（PASS） |
| [competitor-1p-write.md](./competitor-1p-write.md) | 1Panel 登录协议两处纠正 + cronjob/group 写成功 + 站点/DB BLOCKED（过程） | `36f3b80` | `2c3f54b`（PASS） |
| [competitor-site-db-r59.md](./competitor-site-db-r59.md) | r59 补齐 site/db：BT `:lnmp` 建站建库成功、1Panel 商店装 OpenResty/MySQL 后建站建库成功 | `1e228d5` | `4ed4160`（PASS；措辞建议已由 `13d701c` 修） |
| fd 修复（专项） | kore fd 79→9 收敛 G-03 硬红线 | `024abf2` | `b077bcb`（PASS） |
| 背景证据（引用，不抄数） | 官网 6 维展示对比 / 干净克隆复现 / r48 性能回归 | `2b56a6b` / `7a19416` / `3ad7cf5` | — |

> 一手 vs 验收分层：【一手】=真机采样/命令原文；【验收】=独立 verifier 复核。两层均列 commit，避免"自证"。

---

## 1. 空载资源与首屏（RSS 双口径分列，互不混排）

> **口径定义**：`A` = 面板主进程 `/proc/<pid>/status VmRSS`（kore 为主壳 `/proc`）；`B` = 宿主 `docker stats` 整容器（含全部 PID 与缓存）。**A、B 是两个口径，严禁跨口径相比或只报其一**。

### 1.1 宝塔（`:latest`，隔离容器 `bt-bench-r54`）

| 项 | 数值（逐字抄自一手报告） | 口径 | 来源 |
| --- | --- | --- | --- |
| 镜像 pull | `WALL_SECONDS=61.339`，镜像 `2.56GB`，Digest `sha256:12d72112dd604953f0f3fffcd5ce3f96a5e49662ff299cb1e71712aed1883def` | 安装 | `e3f5337` |
| docker run → HTTP200 | `RUN_TO_HTTP200_WALL_SECONDS=3.941`（poll 8，含 0.5s 轮询粒度） | 安装 | `e3f5337` |
| 安全入口 | `admin_path.pl` = `/btpanel`（mode 0600，9 bytes）；`port.pl` = `8888`；浏览器 UA 才有首屏，无 UA → 404 / 146 bytes（指纹门 `class/public.py:check_client_info`） | 首屏 | `e3f5337` |
| 首屏 TTFB | run1 `0.058982s` / run2 `0.057579s` / run3 `0.024618s`，均 `http=200 bytes=30569`，`<title>宝塔Linux面板</title>` | 首屏 | `e3f5337` |
| 主进程 VmRSS | `81292 kB`（20/20 一致，中位 81,292 KiB ≈ 79.39 MiB），PID 400 | A | `e3f5337` |
| 整容器 `docker stats` | `min=149.1MiB max=150.7MiB median=149.65MiB`（20×3s，23–24 PID） | B | `e3f5337` |
| 主进程+子进程 `ps` RSS 快照 | 约 `293,484 KiB`（**一次性快照，非中位数**） | 快照 | `e3f5337` |
| CPU | `PANEL_TICKS_T0=29 T1=31 DELTA=2 OVER_60s`（100 ticks/s → 0.033% 主进程） | 60s tick | `e3f5337` |
| fd / 线程 / uid | `FD_COUNT=7`、`Threads: 1`、`Uid: 0 0 0 0`（root） | — | `e3f5337` |
| 波动如实记录 | 一次 `check502Task` 曾冲到 `242.5MiB / 100%CPU`，任务结束回落 `149MiB / 0.03–0.1%`（不 cherry-pick） | B | `e3f5337` |

### 1.2 1Panel（v1.10.34-lts，隔离 privileged 容器 `onepanel-bench-r55`）

| 项 | 数值（逐字抄自一手报告） | 口径 | 来源 |
| --- | --- | --- | --- |
| 镜像 / systemd | `jrei/systemd-ubuntu:24.04`，pull `11.5s`，systemd 255 / Ubuntu 24.04.5；`is-system-running=running`（privileged 容器 systemd 作 PID1 可干净运行，**无需 /dev/kvm**，推翻 round37「必须 VM」预判） | 安装 | `6d0e5e3` |
| 版本纠正 | round37 的 v2.5.1 CDN 路径实测 404（112 bytes）、GitHub assets=0 → 改官方 stable `v1.10.34-lts`（二进制 `v1.5.3`，`1pctl version`=`v1.10.34-lts / stable`）。**两版本不可混排** | 版本 | `6d0e5e3` |
| 安装包校验 | `SIZE=47176637`、`WALL=1.142s`、sha256 期望=实测=`c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c` | 安装 | `6d0e5e3` |
| 容器启动 / install.sh | `CONTAINER_START_WALL=0.267s`；`INSTALL_SH_WALL=3.638s`（日志内≈1s）；首次依赖准备装 Docker 29.10.1 + compose v2.26.1≈2min **不计入**（属"首次依赖准备"） | 安装 | `6d0e5e3` |
| 安全入口 / 首屏 | 入口 `mfy8eeeymt`（从安装输出读 + `1pctl user-info` 交叉确认，非猜）；3× `http=200 bytes=3449`：TTFB `0.002718s`/`0.001290s`/`0.001638s`（total `0.002814s`/`0.001384s`/`0.001764s`）；`<title>loading...</title>`（Vue SPA 壳）；根路径 `http=200 bytes=1410`。无指纹门（BT 有，架构不同不排名） | 首屏 | `6d0e5e3` |
| 主进程 VmRSS | PID 3200 `/usr/bin/1panel`：第一批 `min=133528 max=134812 median=134164 KiB`；第二批 `min=133580 max=140196 median=133592 KiB`（取第二批 133,592 KiB ≈ 130.46 MiB） | A | `6d0e5e3` |
| 整容器 `docker stats` | `165.7MiB / 61.26GiB`，`0.29%`，`62PIDs`；另次 `174.9MiB`，`0.66%`，`62PIDs` | B | `6d0e5e3` |
| CPU | `PANEL_TICKS_T0=59 T1=84 DELTA=25 OVER_60s`（≈0.417% 单核）；窗口含 `[ERROR] App Store synchronization failed 426` 重试，**非绝对静默，如实记** | 60s tick | `6d0e5e3` |
| fd / 线程 / uid | `FD=13–14`、`Threads: 26`（20/20）、`Uid: 0 0 0 0`（root） | — | `6d0e5e3` |

### 1.3 kore 同口径对照（隔离实例，非 8787；复用 round54 `e3f5337` 数据）

| 口径 | 首屏 HTTP/字节/TTFB | 空载 VmRSS 中位数（20×1s） | CPU（120s utime+stime 差） | fd | 线程 | 来源 |
| --- | --- | --- | --- | --- | --- | --- |
| 主壳（shell，18890） | `200 / 1551 B / 0.000780–0.001526s` | `14,460 KiB`（20/20 一致） | `0 ticks / 120s` | `79`※ | `14` | `e3f5337` |
| 主壳+插件（plugin，18891，terminal 0.2.2 resident 已 enable） | `200 / 1551 B / 0.000803–0.002264s` | 主壳 `14,840 KiB` + 插件 `6,456 KiB`（各 3/3 一致） | 主壳 `1 tick / 120s` | 主壳 `82` + 插件 `76`※ | 主壳 `15` + 插件 `5` | `e3f5337` |

> ※ **fd=79/82 是 round54 修复前快照，现已修到 9**：commit `024abf2` 标题 `[agent:fd-redline] fix(core): 启动关闭继承fd收敛G-03硬红线(79→9)并bump 0.1.7`；独立验收 `b077bcb` `[agent:fd-redline-verifier] docs(verify): fd 硬红线修复独立验收 PASS（归因成立/fd 79→9/功能无回归/红线未动）`。**回填时必须写清这一点，不得让 79 被读作现状。**
> 诚实注记（来自 `e3f5337` 原文）：kore 主壳 fd 79/82 **高于仓库 G-03 文案的 64**（当时暴露的偏差，round54 只报观测值、未改代码，后由 `024abf2` 专项修复）；VmRSS 14.4–14.8 MiB 在 **≤16 MiB 硬红线内**，但**未达 8 MiB 目标值**。
> 同硬件不同日：kore 数据为 2026-11-28，1Panel 为 2026-11-29；只做事实并列，不判优劣。

---

## 2. 典型写操作（业务动作不同、不同日，耗时不横向比）

### 2.1 登录解锁（官方合法路径，非爆磅、非绕过鉴权）

| 面板 | 关键事实（逐字抄） | 来源 |
| --- | --- | --- |
| BT | 官方 `bt 5` stdin 重置，`BT5_WALL_SECONDS=0.191811351`；输出用户名为 **`btpanel`** 而非 `admin`（`users.password` 前缀 `21232f297a57`=md5("admin") 只是历史残留哈希，**不是当前用户名**，纠正 round54「预置口令不一致」猜测）；`LOGIN_BODY` `{"status": true, ...}`、`LOGIN_POST_SECONDS=0.07235` | `65571d4` |
| 1Panel | round55「无 vision provider」单归因被纠正为**两处协议偏差才是主因**：① AES 密钥从 16 字节 raw（AES-128）改为官方 `generateAESKey()` 的 32 hex 字符按 UTF-8 = **32 字节（AES-256，`CryptoJS.enc.Utf8.parse`）**；② 缺 `EntranceCode` header（= `base64(entrance)`，axios 拦截器 `/auth/login` 时注入）。错误序列：空 captcha → `CODE=406 ErrAuth`；初版加密+vision → `CODE=406 ErrCaptchaCode`；修 AES 后 → `CODE=500 安全入口信息错误，请检查后重试！`；补 `EntranceCode` → `CODE=200`。`LOGIN_STATUS=200 CODE=200` 拿 session | `36f3b80` |

> 附加发现（`36f3b80`，官方 JS `login-form-48K7tC3V.js` 原文）：用户名/验证码明文、仅口令加密——`{name:s.name, password:Z(s.password), captcha:s.captcha, captchaID:C.captchaID, authMethod:'session'}`。

### 2.2 写操作结果（过程 BLOCKED ≠ 功能结论，r59 已补齐）

| 动作 | 宝塔 | 1Panel | 来源 |
| --- | --- | --- | --- |
| 计划任务 | `POST /crontab` `SECONDS=0.141979`、`BODY={"status": true, "msg": "添加成功", "id": 1}`；API `GetCrontab` + 容器内 `crontab.db` 双证 **VERIFIED**。早前 `:latest` 镜像可建（无需额外依赖） | 首次 `r56cron` `WALL=0.0051s CODE=200`、第二次 `r56cron2` `WALL=0.0081s CODE=200`、search 回读 `total=2` **VERIFIED** | `65571d4` / `36f3b80` |
| 附加写（group） | — | `POST /api/v1/groups {"name":"r56-group","type":"website"}` `WALL=0.0083s CODE=200`，search 回读 `id=4` **VERIFIED** | `36f3b80` |
| 建站点 | r56 `:latest` BLOCKED：`{"status": false, "msg": "未安装任意Web服务，请安装Nginx或Apache后再操作"}`，失败返回 `0.008402s`（镜像无 nginx/apache/openlitespeed，禁网安装）→ **r59 换 `:lnmp`**（本轮新 pull ID `ba30ddc7`、4.22GB、digest `sha256:ba30ddc7...807a20f`、`PULL_WALL=104.615510152s`；纠正 round54/57 误用 `:latest`；自带 nginx/php/mysql），`POST /site` `ELAPSED=0.285871s`、`BODY={"siteStatus":true,"siteId":2,...}`，vhost `r59site2.example.conf`（1788B）+ HTTP200 bytes=917 + SQLite `sites` 表回读 **VERIFIED** | r56 容器无 nginx → `CODE=500 record not found`（`WALL=0.0080s`，**BLOCKED，非功能结论**）；`apt-get -s` dry-run 核红线（`0 upgraded, 60 newly installed, 0 to remove and 18 not upgraded`；`grep -c '^Remv '`=0 满足红线）后 `apt install nginx mariadb-server`（`APT_WALL=88.002992239s`），但 apt 装的未被 1Panel 纳管→仍 500 → **r59 改官方应用商店**：装 OpenResty（app id 65，version `1.21.4.3-3-3-focal`，port 80），`POST /api/v1/websites` `WALL=0.254226s`（域名 `r59site2.example.com`）+ HTTP200 bytes=707 + search 回读 total=2 **VERIFIED** | `65571d4` / `1e228d5`；1Panel 站点 `36f3b80`（过程 BLOCKED）→ `1e228d5`（成功） |
| 建数据库 | r56 `:latest` BLOCKED：`数据库服务器连接失败！...Errno 111 Connection refused`，失败返回 `0.096938s`（镜像无 MySQL）→ **r59 `:lnmp`** `POST /database` `ELAPSED=0.112444s`、`BODY={"status": true, "msg": "添加成功"}`，API `GetDatabasesList` + MySQL `SHOW DATABASES`/user 直连回读（r59db3 / r59user3）**VERIFIED** | r56 容器无 MySQL → `CODE=500 record not found`（`WALL=0.0060s`，BLOCKED）→ r59 改官方应用商店装 MySQL（`GET /api/v1/apps/detail/250/8.0.46/app`→app id 2082，`POST install INSTALL_WALL=0.012s`，`mysql:8.0.46`；首次 overlay mount 失败改 inner docker `storage-driver=vfs`），建库最终干净一次 `WALL=0.189857s`（r59pdb2）+ search 回读 total=2 + MySQL 直连回读 **VERIFIED** | `65571d4` / `1e228d5`；1Panel DB `36f3b80`（过程 BLOCKED）→ `1e228d5`（成功） |

> **BLOCKED 的性质**：r56 建站/建库的 BLOCKED 是「隔离镜像缺依赖 + 禁网口径下无法完成」的**过程记录**，一手报告原文明确「**不推断 BT/1Panel 功能有无**」；r59 补齐 `:lnmp` / 官方应用商店依赖后，四项写操作全部 VERIFIED。**不得把过程 BLOCKED 读作功能缺陷，也不得把 r59 成功读作对 kore 的超越。**
> kore 侧仅有登录 `0.084s` / enable resident 插件 `0.022s`（`e3f5337`），业务动作与竞品的建站/建库/计划任务**不同、同硬件不同日，耗时不横向比较**。

---

## 3. 架构不可比（单列，不拿主壳比整包）

| 维度 | kore | 宝塔 / 1Panel | 不可比原因 |
| --- | --- | --- | --- |
| 架构 | 薄壳调度内核 + 独立插件进程；**无内置 web server**（裁决37），nginx/caddy 跟随站点插件、可选多实现 | 单体自带 nginx/MySQL/PHP（BT）或容器运行时 + systemd 整栈（1Panel） | 进程模型不同，资源与启动口径天然不对齐 |
| RSS 对比对象 | §1 比的是「各自主进程」：kore 主壳单进程 vs BT `BT-Panel` 主进程 / 1Panel `/usr/bin/1panel` 主进程 | 竞品整容器 `docker stats` 含几十个 PID + 缓存，**另列口径仅供参照** | **不是** kore 主壳 vs 竞品整包；严禁拿 B 口径数字与 A 口径数字相比 |
| 安装耗时 | 单静态二进制部署 | BT `:latest` pull `61.339s` / `:lnmp` pull `104.615510152s`；1Panel `INSTALL_SH_WALL=3.638s`（首次依赖准备装 Docker/compose≈2min 不计） | 镜像体积、依赖预置、网络条件各异，**不作谁快谁慢排名** |
| 安全入口 | `GET /` 无需登录门，返回静态壳（1551 B） | BT 随机入口 + 客户端指纹门（无 UA→404）；1Panel 随机入口 + RSA/AES + 验证码登录 | 认证模型不同，首屏 TTFB 受入口/指纹门影响，不可直接排名 |

---

## 4. 诚实边界（不作全面超越断言）

1. 全部为**本机单机、单容器、非生产**的一手实测；只在隔离容器 + 高位端口（18881/18888/18890/18891）运行，未碰 8787 主实例、`.kore-local-*`、宿主 data/凭据、宿主 80/443/8888/22；报告内凭据一律 `[REDACTED]`。
2. **官方声明级数字**（BT「2000 万装机」、1Panel「188→94MB」等）属【声明级】，**不与一手实测混排**，亦不作超越证据。
3. 写操作业务动作不同、同硬件不同日，**耗时不可横向比较**；有限观察窗口不代表长期稳态或生产负载。
4. BT/1Panel 登录均走官方合法路径（`bt 5` 重置 / 修正协议字段 + 本地 vision 读验证码），未爆磅、未绕过鉴权、未伪造验证码。
5. 1Panel CPU 窗口含应用商店同步失败重试、BT 曾有一次 `check502Task` 冲高，均如实保留，不 cherry-pick 低值。
6. **结论仅事实并列，不作"全面超越竞品"断言**——能力覆盖、资源、易用性的整体判断仍以 `docs/FEATURE-PARITY.md` §0 历史结论（功能全面超越=弱/不成立）与 §3 差异说明为准。
7. 本回填**不触碰** §6「不做」清单 / VISION 五锚点 / G-11 非目标保护；不改任何代码、配置、测试或其它文档。
