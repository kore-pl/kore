# 1Panel 真机实测（隔离 privileged 容器 + 官方安装脚本，同口径一手数据）

> 日期：2026-11-29（Asia/Shanghai）｜写域：本文件（`.agents/verify/competitor-1panel-live.md`）｜任务卡：task-358（承接 task-357 预检）
> **性质**：本机单机、单 privileged 容器、非生产的一手实测；只给数据，**不作"全面超越竞品"断言**。
> **口径提醒**：官方装机量／1Panel "188→94MB" 等数字属声明级，**不与本文真机数据混排**。
> **预检纠错**：task-357 预判"必须 VM / privileged 容器 systemd 未必干净"——本轮实证 **privileged 容器 systemd 作 PID1 可干净运行**（`systemctl is-system-running = running`），故未走 nspawn / qemu TCG 路径；无需 `/dev/kvm`、无需 GB 级 ISO。

---

## 0. 前置解锁：官方源可达性实测（关键线索：不能想当然不通）

预检三前置 supposed blockers 逐一内嵌解锁：

| 预检前置 | 实测结论 | 命令 + 证据 |
| --- | --- | --- |
| `/dev/kvm` 缺失 | **不构成阻塞** | `ls -l /dev/kvm` → `No such file or directory` (EXIT=2)；但走 privileged 容器 systemd 路径，不需要 kvm |
| 无 guest 镜像 | **不构成阻塞** | `docker pull jrei/systemd-ubuntu:24.04` → EXIT=0，11.5s（systemd 255，Ubuntu 24.04.5）；无需 ISO |
| DNS fake-IP 未确认 | **确认 fake-IP 但链路通** | `getent ahostsv4 resource.fit2cloud.com` → `198.18.0.225`；宿主 `ip route get 198.18.0.225` → `via 198.18.0.2 dev Meta table 2022`（fake-IP 经 Meta 接口出网）；`env | grep -i proxy` 无 HTTP_PROXY（docker 靠 registry-mirrors：`docker.1ms.run` / `docker.xuanyuan.me` / `hub.rat.dev`） |

官方源可达性实测（**curl 直连，非猜测**）：

```
$ curl -sS -m 25 -o ... -w 'http=%{http_code} bytes=%{size_download} ip=%{remote_ip} ttfb=%{time_starttransfer}s\n' \
    https://resource.fit2cloud.com/1panel/package/quick_start.sh
  http=200 bytes=2504 ip=2001:2::b3 ttfb=0.249064s   EXIT=0
$ curl -sS https://resource.fit2cloud.com/1panel/package/stable/latest
  v1.10.34-lts   EXIT=0
$ curl -sfL -o 1panel-v1.10.34-lts-linux-amd64.tar.gz \
    https://resource.fit2cloud.com/1panel/package/stable/v1.10.34-lts/release/1panel-v1.10.34-lts-linux-amd64.tar.gz
  EXIT=0 WALL=1.142s SIZE=47176637
  期望 sha256=c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c
  实测 sha256=c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c（一致）
```

版本说明：round37 取证的是 v2.5.1 发行包，其 CDN 路径 `/stable/v2.5.1/release/...` 实测 **404**（112 bytes）；GitHub release v2.5.1 存在但 **assets=0**。故本轮改为官方 current stable `v1.10.34-lts`（1panel 二进制 `v1.5.3` 内核，`1pctl version` = `v1.10.34-lts / stable`）。**两版本不可混排**，本节只报本轮实测版本。

容器内网络同样通（docker bridge → Meta fake-IP 路径）：

```
$ docker exec <probe> python3 -c 'urllib.request.urlopen("https://resource.fit2cloud.com/1panel/package/quick_start.sh")'
  HTTP 200 BYTES 2504   EXIT=0
$ docker exec <probe> curl ... quick_start.sh
  http=200 ip=198.18.0.225   EXIT=0
```

---

## 1. 隔离边界与未触碰项（开工/收尾双回读）

| 项 | 实测值 |
| --- | --- |
| 宿主 | 24C / 61.26 GiB；uid=1000 |
| 容器名 / 镜像 | `onepanel-bench-r55` / `jrei/systemd-ubuntu:24.04`（仅 `docker pull` 此 systemd 镜像 + 官方源下载 1Panel 包） |
| systemd | `jrei/systemd-ubuntu:24.04` 内 `/lib/systemd/systemd` 255；`docker run --privileged --cgroupns=host --tmpfs /run --tmpfs /run/lock -v /sys/fs/cgroup:/sys/fs/cgroup:rw`，systemd 作 PID1 |
| 网络 | `docker network create --driver bridge --subnet 172.33.55.0/24 onepanel-bench-r55-net`（**未用 `--net=host`**） |
| 端口映射 | `-p 127.0.0.1:18881:18881`（宿主高位端口，未碰 80/443/8888/22） |
| 卷 / 临时目录 | `/home/pt/Work/GolandProjects/kore-pl/.bench1p-r55/`（**非 /tmp**；`kore/.git/info/exclude` 加 `/.bench1p-r55/` 标记行，收尾已删） |
| 安装目标 | 容器内 `/opt/1panel`（**容器文件系统，非宿主**） |
| 未触碰 | 8787 主实例、`.kore-local-*`、宿主 `data/initial-admin-credential`、宿主 `/etc`、宿主 systemd、宿主 80/443/8888/22/8787、宿主 Docker daemon、任何业务联网 |
| 凭据 | 生成于 harness 进程内，临时文件 `panel-credential` mode **0600**，不进 argv、不进日志明文、不进本报告；报告内口令一律 `[REDACTED]`；`1pctl user-info` 输出在管道中脱敏后才显示 |
| harness | 一次性脚本 `install-driver.py` / `login-ops.py` / `login-interactive.py` / `pw-probe.py` 均随临时目录删除（已回读确认不存在） |

开工端口回读（命令 + 退出码）：

```
$ for p in 18881 18882 18883; do ss -ltn | grep -q ":$p " && echo "$p BUSY" || echo "$p FREE"; done
  18881 FREE / 18882 FREE / 18883 FREE   EXIT=0
$ docker ps -a --filter name=onepanel-bench-r55 --format '{{.Names}} {{.Status}}'
  (空)  EXIT=0
```

---

## 2. 安装耗时（容器启动 与 install.sh 墙钟分列；无 pull 阶段混入）

```
$ T0=$(date +%s.%N); docker run -d --name onepanel-bench-r55 --privileged \
    --cgroupns=host --tmpfs /run --tmpfs /run/lock \
    -v /sys/fs/cgroup:/sys/fs/cgroup:rw --network onepanel-bench-r55-net \
    -p 127.0.0.1:18881:18881 jrei/systemd-ubuntu:24.04 /lib/systemd/systemd
  EXIT=0  CONTAINER_START_WALL=0.267s
  输出容器 ID：8ba4d213a8b7...
$ # systemd 就绪轮询：poll1 "Failed to connect to bus"，poll2 "running"
  SYSTEMD_READY≈1–2s；`systemctl list-units --state=running` 仅 journald，确认 systemd 干净（无失败单元）
$ # install.sh 通过 pexpect PTY 驱动官方 install.sh（非修改脚本；只回答交互提示）
$ T0=$(date +%s.%N); timeout 200 python3 install-driver.py; T1=$(date +%s.%N)
  EXIT=0  INSTALL_SH_WALL=3.638s（驱动日志 DRIVER_START 01:50:56 → DRIVER_END 01:51:00）
  安装日志原文时间戳：
    [1Panel 2026-11-28 17:50:56 install Log]: ======================= Starting Installation =======================
    [1Panel 2026-11-28 17:50:57 install Log]: =================Thank you for your patience, installation is complete==================
  → 日志内安装墙钟 ≈1s；驱动额外含 PTY 建连/收尾 ≈2.6s
```

说明：镜像 pull（11.5s）与 1Panel 包下载（1.142s）**均不计入** install.sh 墙钟，符合 BT 卡"pull 不算"口径。本轮二次安装前已预置 container 内 docker/compose（首次 run 时 install.sh 自行在线装了 Docker 29.10.1 + compose v2.26.1，耗时约 2 分钟，属"首次依赖准备"不是 install.sh 稳态耗时；如实记，取稳态 run 的数字）。

---

## 3. 首屏可达（HTTP200/字节/TTFB；安全入口从安装输出读，非猜）

安全入口 `mfy8eeeymt` 从安装输出末尾读：`Internal address: http://172.33.55.2:18881/mfy8eeeymt`；并用 `1pctl user-info` 兜底交叉确认（`Panel address: http://$LOCAL_IP:18881/mfy8eeeymt`）。未猜路径。

```
$ for i in 1 2 3; do curl -sS -o ... -w 'http=%{http_code} bytes=%{size_download} ttfb=%{time_starttransfer}s total=%{time_total}s\n' \
    http://127.0.0.1:18881/<安全入口>; done
  run1 http=200 bytes=3449 ttfb=0.002718s total=0.002814s
  run2 http=200 bytes=3449 ttfb=0.001290s total=0.001384s
  run3 http=200 bytes=3449 ttfb=0.001638s total=0.001764s
  EXIT=0
$ 首屏 HTML <title> 原文：<title>loading...</title>（Vue SPA 壳，应用 JS 加载后才出标题）
$ curl http://127.0.0.1:18881/   # 无安全入口根路径
  http=200 bytes=1410（返回同一 SPA 壳；实际登录页由前端路由 /<entrance> 决定）
```

对照 BT（round54）：BT 安全入口 404↔200 受客户端指纹门影响；1Panel 根路径与入口路径均 200，无指纹门。**架构不同，不做横向排名**。

---

## 4–5. 空载 VmRSS / CPU / fd / 线程（60s 稳定后；RSS 双口径并列）

### 4.1 隔离环境内读 `/proc/<panel-pid>/status`（面板主进程口径）

面板主进程 PID 3200（`/usr/bin/1panel`，systemd Main PID）：

```
$ docker exec onepanel-bench-r55 sh -c 'grep -E "^(VmRSS|Threads):" /proc/3200/status'   # 20×1s
  第一批：n=20 min=133528 kB max=134812 kB median=134164 KiB
  第二批：n=20 min=133580 kB max=140196 kB median=133592 KiB（60s CPU 采样同期）
  取第二批稳定中位数 133,592 KiB ≈ 130.46 MiB
  Threads: 26（20/20 一致）
$ docker exec onepanel-bench-r55 sh -c 'echo FD=$(ls /proc/3200/fd|wc -l)'
  FD=13–14（不同时刻两次快照；Threads=26）
$ grep ^Uid: /proc/3200/status → Uid: 0 0 0 0（root）
```

### 4.2 宿主侧口径（≠ 面板 RSS，单列）

```
$ docker stats --no-stream --format '{{.MemUsage}}|{{.CPUPerc}}|{{.PIDs}}' onepanel-bench-r55
  首次采样：165.7MiB / 61.26GiB | 0.29% | 62 PIDs
  另一次：174.9MiB / 61.26GiB | 0.66% | 62 PIDs
```

**RSS 双口径不可混**：容器 cgroup 口径 165.7–174.9 MiB（含 systemd/journald/dockerd/1panel 全部 ~62 个 PID 与缓存）；面板主进程 `/proc/3200/status VmRSS` 中位数 **133,592 KiB ≈ 130.46 MiB**。宿主 `ps` 看不到容器 PID namespace 内进程（正常），故宿主 RSS 一律以 `docker stats` 表示，不冒充面板 RSS。

### 4.3 CPU 60s tick 差

```
$ docker exec onepanel-bench-r55 sh -c 'awk "{print $14+$15}" /proc/3200/stat'  # T0=01:51:55
  PANEL_TICKS_T0=59
$ sleep 60
$ docker exec onepanel-bench-r55 sh -c 'awk "{print $14+$15}" /proc/3200/stat'  # T1=01:52:55
  PANEL_TICKS_T1=84
  CPU_DELTA_TICKS_60s=25（100 ticks/s → 25/60/100 ≈ 0.417% 单核）
```

注：此 60s 窗口含应用商店同步失败重试等后台任务（日志 `[ERROR] App Store synchronization failed 426`），非绝对静默；如实记录，不 cherry-pick 低值。

### 4.4 kore 同口径对照（复用 round54 `competitor-bt-live.md` 数据）

| 口径 | 首屏 HTTP/字节/TTFB | 空载 VmRSS 中位数 | CPU | fd | 线程 |
| --- | --- | --- | --- | --- | --- |
| 1Panel v1.10.34-lts 主进程（隔离容器内 /proc） | 200 / 3449 B / 1.29–2.72ms | 133,592 KiB（20×1s，第二批；第一批 134,164 KiB） | 25 ticks/60s | 13–14 | 26 |
| 1Panel 容器整体（宿主 docker stats） | — | 165.7–174.9 MiB | 0.29–0.66% | — | 62 PIDs |
| kore 主壳（round54，同硬件不同日） | 200 / 1551 B / 0.78–1.53ms | 14,460 KiB | 0 ticks/120s | 79 | 14 |
| kore 主壳+resident 插件（round54） | 200 / 1551 B / 0.80–2.26ms | 14,840 + 6,456 KiB | 1 tick/120s | 82 + 76 | 15 + 5 |

对照仅事实并列，**不可比项见 §8**；kore 数据为 round54（2026-11-28）实测，本轮 1Panel 为 2026-11-29，同硬件不同日。

---

## 6. 典型操作（建站点 / 建数据库 / 建计划任务）：**NOT VERIFIED**

诚实边界：本轮脚本化登录未成功，故**未执行任何写操作**，不伪造计时。

已完成的登录链路取证：

```
$ # 官方登录 API：POST /api/v1/auth/login，字段 name/password/authMethod/language/captcha/captchaID
  校验原文：AuthMethod validate:"required,oneof=jwt session"；前端用 authMethod:"session"
  口令走客户端 RSA+AES-CBC 加密（RSA 公钥从首屏 Set-Cookie: panel_public_key 读；
  AES key 32 hex + RSA PKCS1v15 + AES-CBC/PKCS7，iv 16B，拼接 rsaB64:ivB64:ctB64）
$ python3 login-ops.py probe   # 用上述加密，空 captcha
  PROBE_STATUS=200 CODE=406 MSG=ErrCaptchaCode   → 证明加密链路正确，仅缺验证码
$ # GET /api/v1/auth/captcha → {"code":200,"data":{"captchaID":...,"imagePath":"data:image/png;base64,..."}}
  captcha PNG 120×50，4 字符扭曲干扰
$ # 三次脚本化读取验证码 + 同 session 提交：3EHN / FCYX 等
  LOGIN_STATUS=200 CODE=406 MSG=ErrCaptchaCode（EXIT=0，code=406）
```

失败原因：本机未配置 vision provider（`modlens` 报 *No vision provider is set up*；`read_image` 放大目视识别 4 字符多次不匹配），属**验证码 OCR 不可靠**，非面板功能缺陷。按任务卡纪律：**失败标 NOT VERIFIED 不伪造**，不继续爆破解码（避免账户锁定）。

- 建站点：**NOT VERIFIED**
- 建数据库：**NOT VERIFIED**
- 建计划任务：**NOT VERIFIED**

对照 round54：BT 三项写操作同为 NOT VERIFIED（登录未成功）；kore 侧登录 + 插件启用已验证。**此差异是可脚本化路径差异，不是功能有无的结论**；本轮 1Panel 未做成，故不存在"BT 未做而 1Panel 做了"的不对称口径问题。

---

## 7. 安全默认（一手观察）

| 项 | 1Panel v1.10.34-lts 真机观察 |
| --- | --- |
| 运行身份 | `grep ^Uid: /proc/3200/status` = `0 0 0 0`（**root**）；`1panel.service` 无 `User=`，systemd 默认 root |
| 默认端口 | 本轮安装期人工指定 **18881**（非默认；脚本 `DEFAULT_PORT=$(RANDOM%55535+10000)` 随机）；容器 `ss -lntp` 见 `*:18881`，设置落 DB `ServerPort=18881`；**未用宿主 80/443/8888/22** |
| 随机安全入口 | 安装输出末尾 `mfy8eeeymt`（10 位 hex，脚本 `DEFAULT_ENTRANCE=urandom|md5|head -c 10`；本轮由 harness 在提示处填入随机值，等价于默认值）；落 DB `SecurityEntrance=mfy8eeeymt`；`1pctl user-info` 可回查 |
| 口令落盘 | DB `settings.Password` 为 bcrypt/加密串（非明文，`C4x58X...`，**全文未打印**）；`install.log` 中口令 `sed` 成 `**********`；`1pctl` 中 `ORIGINAL_PASSWORD=**********`；临时凭据文件 mode 0600 随临时目录删除 |
| 首启强制改密 | `install.sh` 输出 `For your server security, you will not be able to see your password again after leaving this screen`；**未见强制改密流程**（与 round37 取证一致） |
| 单管理员 / 会话 | 单用户（安装期 harness 填入随机用户名 `vkgd9lrp47`）；DB `SessionTimeout=86400`、`MFAStatus=disable`、`ComplexityVerification=enable`；登录 406 失败记录落 `login_logs`（实测 UA=curl/8.18.0） |

---

## 8. 不可比项（单列，严禁横向排名）

1. **架构不同**：kore = 薄壳 + 独立插件进程（≤16 MiB 主壳红线）；1Panel = 单体自带 web server + SQLite DB + 调度 + 应用商店同步。资源数字只作各自口径事实记录，**不构成谁"全面超越"谁**。
2. **kore 不内置 web server**（裁决37）；1Panel 二进制自带 HTTP server（`[GIN-debug]` 路由 + `listen at http://[::]:18881`），首屏背后软件栈不同。
3. **BT 写操作 NOT VERIFIED / 1Panel 写操作 NOT VERIFIED**：两家都未做成脚本化写操作，**不存在不对称口径**；kore 的登录 + 插件启用验证是不同业务动作，不横向比较耗时。
4. **官方声明数字不混排**：`"188→94MB"` 等为官方页面声明级；本文真机数字为隔离容器实测，声明级与实测级不混排。
5. **隔离环境开销单列**：容器口径 165.7–174.9 MiB 含 systemd/journald/dockerd 等 ~62 PID，是隔离环境开销，**不能当作面板 RSS**；面板主进程口径单独列 133,592 KiB。
6. **RSS 双口径**：宿主 `docker stats`（cgroup）≠ 容器内 `/proc/<pid>/status VmRSS`（单进程常驻集）；本文两口径并列，取中位数，不以单一数字代表整体。
7. **版本 / 硬件对齐**：1Panel 本轮 `v1.10.34-lts`（sha256 见 §0，2026-11-29）；kore round54 `bin/kored 0.1.6`，同硬件但不同日；同为单机隔离非生产负载。
8. **非生产断言边界**：本轮 privileged 容器 systemd 属测试环境（容器内还运行 dockerd 作安装依赖），不等价生产 VM/裸机，不作超越性结论。

---

## 9. 结论（只给数据，不给"超越"判定）

- 预检三前置在本机均**不构成真实阻塞**：`/dev/kvm` 缺失无碍 privileged 容器 systemd（实测 `is-system-running=running`）；systemd 镜像 11.5s 拉起；DNS fake-IP 实际可达官方源（quick_start.sh HTTP200、安装包 sha256 一致）；推翻"必须 VM / privileged 容器 systemd 不干净"的预判。
- 1Panel v1.10.34-lts 官方 install.sh 在本机隔离容器内**装成、起服、首屏可达**：install.sh 稳态墙钟 3.638s（日志内 ≈1s）、首屏 200 / 3,449 B / TTFB 1.29–2.72ms；安全入口从安装输出读 `mfy8eeeymt` 并经 `1pctl user-info` 交叉确认。
- 空载稳定后面板主进程 VmRSS 中位数 **133,592 KiB ≈130.46 MiB**（容器整体 165.7–174.9 MiB），CPU 25 ticks/60s（≈0.417% 单核，含后台同步失败重试），fd 13–14、线程 26、root 运行。
- 三项典型写操作**未验证**（登录被客户端加密 + 验证码门槛挡住，vision provider 缺失导致 OCR 失败），按纪律标 NOT VERIFIED，未伪造；与 BT round54 同口径（亦 NOT VERIFIED）。
- 本轮未改生产代码、未 bump、未发版、未 push、未联网业务（仅官方源 + 镜像拉取）。

---

## 10. 收尾清理（回读）

```
$ docker rm -f onepanel-bench-r55
  EXIT=0  输出：onepanel-bench-r55
$ docker network rm onepanel-bench-r55-net
  EXIT=0  输出：onepanel-bench-r55-net
$ python3 - <<'PY'   # 精确字符串删除 .git/info/exclude 中本轮两行标记
  MARKER_FOUND=True; s=s.replace("# competitor-bt-r55 temporary bench assets (removed at cleanup)\n/.bench1p-r55/\n","")
PY
  EXIT=0
$ rm -rf /home/pt/Work/GolandProjects/kore-pl/.bench1p-r55
  EXIT=0
```

回读：

```
$ docker ps -a --filter name=onepanel-bench-r55 --format '{{.Names}} {{.Status}}'
  (空)  EXIT=0                         → 容器已删
$ docker network ls --filter name=onepanel-bench-r55-net --format '{{.Name}}'
  (空)                                  → 网络已删
$ ls -ld /home/pt/Work/GolandProjects/kore-pl/.bench1p-r55
  No such file or directory            → 临时目录（含 harness / 0600 凭据 / 安装包）已删
$ tail -6 kore/.git/info/exclude
  （末段 /.tmp-rss-quant-*/、/.deploy-tmp/，本轮两行标记已消失）
$ find ... -name 'install-driver.py' -o -name 'login-ops.py' -o -name 'login-interactive.py' -o -name 'pw-probe.py' -o -name 'panel-credential'
  (空)                                  → 一次性 harness / 凭据全删
$ ss -ltn | grep ':18881 '
  (空) → 18881 FREE                     → 宿主端口已释放
```

镜像 `jrei/systemd-ubuntu:24.04` 与容器内下载的 1Panel 包随容器删除而清除；宿主 Docker 镜像缓存中的 systemd 基础镜像保留（非本轮临时资产、可能影响其他使用者，未 `docker rmi`）；容器 / 网络 / 数据 / 脚本 / 凭据 / exclude 标记均已清除。
