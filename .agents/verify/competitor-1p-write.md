# 1Panel 写操作实测解锁（task-362 · round56 · 本地合法 vision 路径）

> 日期：2026-11-29（Asia/Shanghai）｜任务卡：`task-362`（承接 `task-358` round55 `competitor-1panel-live.md` §6 写操作 NOT VERIFIED）
> 写域：仅本文件。性质：**本机单机、单 privileged 容器、非生产的一手实测**；只给数据，不作「全面超越/可比排名」断言。
> 硬纪律：未改生产代码 / 未 bump / 未发版 / 未 push / 未联网业务（仅官方源下载 + 本地容器 HTTP 访问）；一次性 harness 与 0600 凭据随临时目录删除；全文口令 `[REDACTED]`。

---

## 0. 结论先行

| 目标 | 结果 |
| --- | --- |
| 解锁登录（round55 卡点） | **UNLOCKED**：本地 vision（`read_image` 工具，非 modlens）读验证码 + 修正两处加密/头部细节，登录 `CODE=200` 拿到 session |
| ①建站点 | **API 抵达但后端失败**：`HTTP 200 / CODE 500 / Service internal error: record not found`（容器内无 nginx/运行时，未装 app） |
| ②建数据库 | **API 抵达但后端失败**：`HTTP 200 / CODE 500 / record not found`（容器内无 MySQL/MariaDB） |
| ③建计划任务 | **成功 + HTTP/API 回读确认**：2 次 create `CODE=200`，search 回读 `total=2` 且名称匹配 |
| ④错误文案/鉴权默认 | 无 cookie → `HTTP 200` + JSON `code=401 / User is not Login`；错误文案多为中文服务端原文，逐条见 §4 |

按任务卡「成功才做计时；不伪造」：**站点/数据库两项不计成功耗时、不冒充已建成**；计划任务与附加的分组写入给出真实墙钟 + 回读。

---

## 1. round55 卡点的真实根因（两处，非 OCR 单点）

round55 报告把失败归因为「无 vision provider 致 OCR 失败」，本轮实证**至少还有两处协议复现偏差**，且它们才是主因：在修正这两处之前，vision 读出正确验证码也一律 `CODE=406 ErrCaptchaCode`（见 §2 的失败序列）。

| 项 | round55/本轮初版（错） | 官方前端 `frontend/src/utils/auth.ts`（本轮核对后正确） |
| --- | --- | --- |
| AES 密钥 | `bytes.fromhex(token_hex(16))` = **16 字节 raw key**（AES-128） | `generateAESKey()` 生成 16 随机字节后 **toString(16) 拼成 32 个十六进制「字符」**；`aesEncrypt` 用 `CryptoJS.enc.Utf8.parse(key)` → **32 字节 UTF-8 key（AES-256）**。RSA 加密的也是这 32 字符 ASCII 串 |
| 登录头 | 未带 `EntranceCode` header | axios 拦截器：`o.url==="/auth/login"` 时 `o.headers.EntranceCode = base64(entrance)`；缺此头即使口令/验证码全对也报 `安全入口信息错误，请检查后重试！`（本轮实测 `CODE=500`） |

修正 AES 后：验证码+口令被服务端接受（错误从 `ErrCaptchaCode` 跳到 `安全入口信息错误`）；补上 `EntranceCode` 后：`CODE=200`。官方算法来源（只读核对，未提交任何业务代码）：
`https://raw.githubusercontent.com/1Panel-dev/1Panel/master/frontend/src/utils/auth.ts`（`generateAESKey` / `aesEncrypt` / `encryptPassword`）；`EntranceCode` 头由前端内置 JS bundle 中 axios request interceptor 原文 `o.headers.EntranceCode=te.encode(a.entrance)` 坐实（从容器 `/usr/bin/1panel` 内嵌前端资源提取）。

### vision 解锁路径（用户授权「本机实际使用和测试」）

`modlens_read_image` → `Error: No vision provider is set up on this machine`（与 round55 一致）。改用 DSH 内置 `read_image` 工具（本机可读图片），对 captcha PNG 放大 6–8× 后逐张目视读取；每轮验证码 120×50 PNG 4 字符扭曲干扰。示例读值（原文，仅作 vision 记录，非凭据）：`V2EZ` / `RUDS` / `nU3S` / `MDUA`（放大后逐字符复核 M/D/U/A）/ `47CA` / `N0YV`（**登录成功那次**）/ `B9kC` / `Ga3L` / `5yJW` / `OEuR`。
诚实边界：**vision 读验证码非 100% 准确**，多次首读错误（如 `MDUA` 读对但对版仍 406，因 AES 根因未修）；未爆磅、未绕过鉴权、未伪造验证码；每个 captchaID 只按视觉读取结果提交，失败即换新验证码，不重试同一错误值。

### 登录成功命令 + 退出码

```
$ # 官方登录 API：POST /api/v1/auth/login；字段 name/password/authMethod/language/captcha/captchaID
$ python3 login-ops.py submit   # CAPTCHA_TEXT 由 env 传入，口令从 0600 凭据文件读，不入 argv
  CAPTCHA_ID=Ugq0q09MGhjVN8vgBhxO PNG=captcha-Ugq0q09MGhjVN8vgBhxO.png BYTES=2558 TEXT=[REDACTED]
  LOGIN_STATUS=200 CODE=200 MSG=                       EXIT=0
  SESSION_SAVED=1
$ # Set-Cookie: psession=<uuid>; SecurityEntrance=MTg4OTE%3D（= base64("18891")）
```

失败序列原文（证明两处根因，非臆断）：

```
空 captcha 探测：    LOGIN_STATUS=200 CODE=406 MSG=ErrAuth           EXIT=0
初版加密+vision 文本：LOGIN_STATUS=200 CODE=406 MSG=ErrCaptchaCode   EXIT=0（多轮）
修正 AES 后：        LOGIN_STATUS=200 CODE=500 MSG=安全入口信息错误，请检查后重试！ EXIT=0
补 EntranceCode 后：  LOGIN_STATUS=200 CODE=200 MSG=                  EXIT=0
```

---

## 2. 隔离边界与未触碰项（开工/收尾双回读）

| 项 | 实测值 |
| --- | --- |
| 宿主 | 24C / 61.26 GiB；uid=1000 |
| 容器名 / 镜像 | `1p-write-r56` / `jrei/systemd-ubuntu:24.04`（round55 已缓存镜像，**本轮未 docker pull 任何镜像**） |
| systemd | `--privileged --cgroupns=host --tmpfs /run --tmpfs /run/lock -v /sys/fs/cgroup:/sys/fs/cgroup:rw`，`/lib/systemd/systemd` 作 PID1，`is-system-running=running`（poll1 即 running） |
| 网络 / 端口 | `docker network create --driver bridge --subnet 172.33.56.0/24 1p-write-r56-net`；`-p 127.0.0.1:18891:18891`（18891 开工前 `ss -ltn` 回读 FREE；未用宿主 80/443/8888/22/8787） |
| 卷 / 临时目录 | `/home/pt/Work/GolandProjects/kore-pl/.1p-write-r56/`（非 /tmp；`kore/.git/info/exclude` 加 `/.1p-write-r56/` 标记行，收尾已删） |
| 安装 | 官方 `quick_start.sh` curl `http=200 bytes=2504 ip=2001:2::b3 ttfb=0.034712s EXIT=0`；包 curl `EXIT=0`，sha256 `c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c` 与期望一致；容器内 `/root/1panel-v1.10.34-lts-linux-amd64/install.sh`（v1.10.34-lts） |
| 未触碰 | 8787 主实例、`.kore-local-*`、宿主 `data/initial-admin-credential`、宿主 `/etc`、宿主 systemd、宿主 Docker daemon、任何业务联网；兄弟容器 `bt-write-r56`（他人写卡）未动 |
| 凭据 | 生成于 harness 内，`panel-credential` mode **0600**，口令不进 argv/报告；`1pctl user-info` 输出脱敏后才显示；报告内一律 `[REDACTED]` |
| harness | `install-driver.py` / `update-cred.py` / `login-ops.py` / `full-flow.py` / `session-probe.py` / `auth-matrix.py` / `write-ops.py` 及 captcha PNG / zoom / jar / session 文件均随临时目录删除（§7 回读） |

安装耗时（如实分列）：容器启动 `CONTAINER_START_WALL=0.326s`；install.sh 首次因容器缺 curl 需 apt 装 curl（ENTRY 内 `DEBIAN_FRONTEND=noninteractive apt-get install -y curl`，`INSTALL_EXIT=0`）且 install.sh 自装 Docker/compose，`DRIVER_WALL=157.248s`（含首次依赖准备，非稳态 install.sh 耗时，不与 round55 稳态 3.638s 横向比）。

安装期 pexpect 驱动因提示词重叠导致 entrance/username 被填错位（`SecurityEntrance=18891`、`UserName=aun0ufg16h`），改用官方 CLI `1panel update username/password`（pexpect 驱动）重置为本 harness 已知值；入口 `18891` 保留并使用（其 base64 cookie 为 `MTg4OTE=`）。口令落 DB 为加密串（非明文），`1pctl` 内 `ORIGINAL_PASSWORD=**********`。

---

## 3. 写操作计时 + 回读（命令 / 退出码 / 原文）

会话要点：登录后服务端下发 `psession` + `SecurityEntrance` cookie。**后续 API 必须带 `Cookie: psession=<uuid>; SecurityEntrance=MTg4OTE=`（原始 base64，不能 URL 编码成 `%3D`，否则 Go `base64.StdEncoding.DecodeString` 失败触发「暂时无法访问」页）**；所有业务端点为 POST，GET 落到 SPA 壳。

### ③建计划任务（成功）

```
$ python3 - <<'PY'   # 会话内计时，body={"name":"r56cron2","type":"shell","spec":"*/10 * * * *","command":"printf r56-check","retainCopies":5}
    POST /api/v1/cronjobs
  HTTP=200 WALL=0.0081s CODE=200 MSG=                       EXIT=0
$ # 回读
    POST /api/v1/cronjobs/search {"page":1,"pageSize":20,"orderBy":"name","order":"ascending"}
  HTTP=200 WALL=0.0033s CODE=200  →  {"total":2,"items":[
     {"id":1,"name":"r56cron","type":"shell","spec":"0 3 * * *","command":"echo r56"},
     {"id":2,"name":"r56cron2","type":"shell","spec":"*/10 * * * *","command":"printf r56-check"}]}
```

另有首次 create `r56cron`：`HTTP 200 / WALL=0.0051s / CODE=200`（探测阶段首条成功写入，EXIT=0）。两次写入均 API 回读命中，**VERIFIED**。

### 附加写：建网站分组（成功，非任务三项但补强写证据）

```
    POST /api/v1/groups {"name":"r56-group","type":"website"}
  HTTP=200 WALL=0.0083s CODE=200 MSG=                       EXIT=0
    POST /api/v1/groups/search {"page":1,"pageSize":20,"type":"website"}
  HTTP=200 WALL=0.0009s CODE=200  →  [{"id":2,"name":"Default","isDefault":true},
     {"id":4,"name":"r56-group","isDefault":false}]          VERIFIED
```

### ①建站点（API 抵达、后端失败，不计成功）

```
    POST /api/v1/websites {"primaryDomain":"r56-test.example.com","type":"static","alias":"r56site",
                           "webSiteGroupID":2,"appType":"new","domains":[{"domain":"r56-test.example.com"}]}
  HTTP=200 WALL=0.0080s CODE=500 MSG=Service internal error: record not found   EXIT=0
    POST /api/v1/websites/search {"page":1,"pageSize":10,"orderBy":"created_at","order":"descending"}
  HTTP=200 WALL=0.0008s CODE=200 → {"total":0}   # 未建成，如实记
```

原因（一手）：容器 `which nginx` → `NO NGINX`；`GET /api/v1/apps/installed/search` → `total=0`；`GET /api/v1/runtimes/search` → `total=0`。**无 web server/运行时，安装应用需 app-store 下载（业务联网），超出本卡「仅官方源 + 本地容器访问」边界，未做**。参数校验已过（空 body 时 `CODE=400` 列出 `PrimaryDomain/Type/Alias/WebsiteGroupID/AppType` required，带值后不再报 400）。

### ②建数据库（API 抵达、后端失败，不计成功）

```
    POST /api/v1/databases {"name":"r56db","from":"local","database":"r56db","format":"utf8mb4",
                            "username":"r56user","password":"********","permission":"%","description":"r56 test"}
  HTTP=200 WALL=0.0060s CODE=500 MSG=Service internal error: record not found   EXIT=0
```

原因（一手）：`systemctl list-units --type=service --all | grep -iE "mysql|mariadb"` → `NO MYSQL SERVICE`；`which mysql` → `NO MYSQL CLI`。口令字段按官方 `agent/app/api/v2/database_mysql.go:28` `base64.StdEncoding.DecodeString(req.Password)` 传 base64（错误 `illegal base64 data` 已通过此修法消除）。未建库、不计成功耗时。

---

## 4. 错误文案 / 鉴权默认观察

| 场景 | 一手结果 |
| --- | --- |
| 无 Cookie 调业务 API | `POST /api/v1/cronjobs/search` → `HTTP 200`、`Content-Type: application/json`、`{"code":401,"message":"User is not Login","data":null}`（EXIT=0） |
| 参数缺失 | `POST /api/v1/websites {} → CODE=400 Request parameter error: Key: 'WebsiteCreate.PrimaryDomain' ... failed on the 'required' tag`；`databases {}` → `MysqlDBCreate.Name/From/Database/Format/Username/Password/Permission` required；`cronjobs {}` → `CronjobCreate.Name/Type/Spec` required + `RetainCopies min` |
| 口令/验证码错 | 空 captcha → `CODE=406 ErrAuth`；错 captcha → `CODE=406 ErrCaptchaCode`；加密链错但验证码对 → `CODE=500 安全入口信息错误，请检查后重试！`（三项区分清晰，便于定位） |
| 后端缺依赖 | `CODE=500 Service internal error: record not found`（站点/数据库），前端原文文案未做友好化 |
| 验证码默认 | `GET /api/v1/auth/setting` → `{"code":200,"data":{"needCaptcha":true,"language":"en"}}`——**本实例默认强制验证码**，无合法免验证码路径；未尝试绕过 |
| 运行身份 | 面板主进程 root（继承 round55 口径；容器内 `1panel.service` 无 `User=`） |

---

## 5. 与 kore / BT 的口径说明（不做横向排名）

1. **与 BT 的不对称口径**：round54 `competitor-bt-live.md` 三项写操作均 NOT VERIFIED（登录未成功）；本轮 1Panel **计划任务写入成功、站点/数据库 API 抵达但后端失败**。因此出现「BT 未做成而 1Panel 部分做成」的不对称——这是**可脚本化解锁路径差异 + 容器内已装依赖差异**，不是功能有无的结论，不构成「1Panel 全面超越 BT」。
2. **kore 对照（round54，同硬件不同日）**：kore 侧登录 + 插件启用已验证；本轮 1Panel 写的是 cronjob/group，业务动作不同，**耗时不可横向比**（0.008s 的 cronjob create 与 kore 的站点/DB 写不是同一动作）。
3. **架构不可比**：kore = 薄壳 + 独立插件进程（≤16 MiB 主壳红线）；1Panel = 单体自带 web server + SQLite + 调度 + 应用商店同步。
4. **环境边界**：单机单 privileged 容器非生产；容器内无 nginx/MySQL，站点/DB 写不成立；不作超越性断言，只给一手数据。
5. **vision 非 100%**：验证码读值多次首读错误；成功那次为 `N0YV`（vision 读值，放大后复核 N/0/Y/V）；未爆磅、未绕过、未伪造。
6. **不对称来自安装前状态**：1Panel install.sh 默认不装 nginx/MySQL（需后续在面板里装 app），本卡边界不允许业务联网装 app，故站点/DB 无法完成。
7. **同硬件不同日**：kore round54=2026-11-28，本轮 1Panel=2026-11-29；不强求等价。

---

## 6. 结论（只给数据）

- round55 登录卡点已解锁：**AES-256 密钥形态（32 hex 字符 UTF-8）+ EntranceCode 头**两处修正 + 本地 vision 读验证码，`LOGIN_STATUS=200 CODE=200` 拿 session。
- 三类写操作实测：**计划任务 2 次 create 成功（WALL 0.0051s / 0.0081s，CODE=200）+ API 回读 total=2 命中**；附加分组写入成功（0.0083s，回读 id=4）；**站点/数据库 API 抵达但 `CODE=500 record not found`（容器无 nginx/MySQL），未建成、不计成功耗时**。
- 鉴权默认：无 cookie → JSON `401 User is not Login`；`needCaptcha=true`。
- 未改生产代码 / 未 bump / 未发版 / 未 push / 未联网业务；一次性 harness 与 0600 凭据全删。

---

## 7. 收尾清理（回读）

```
$ docker rm -f 1p-write-r56            EXIT=0  # 输出 1p-write-r56
$ docker network rm 1p-write-r56-net   EXIT=0  # 输出 1p-write-r56-net
$ # 精确删除 kore/.git/info/exclude 中两行标记（含前导空行）   EXIT=0
$ rm -rf /home/pt/Work/GolandProjects/kore-pl/.1p-write-r56    EXIT=0
```

回读（收尾后实测）：

```
$ docker ps -a --filter name=1p-write-r56 --format '{{.Names}} {{.Status}}'
  (空)  EXIT=0                                  → 容器已删
$ docker network ls --filter name=1p-write-r56-net --format '{{.Name}}'
  (空)  EXIT=0                                  → 网络已删
$ ls -ld .1p-write-r56
  No such file or directory   LS_EXIT=2          → 临时目录（harness / 0600 凭据 / captcha PNG / session）已删
$ ss -ltn | grep ':18891 '
  18891 FREE (NO_MATCH)                         → 宿主端口已释放
$ grep -n '1p-write-r56\|competitor-1p-write' kore/.git/info/exclude
  NO_MATCH                                      → exclude 标记已删
$ find <kore-pl> -maxdepth 2 \( -name panel-credential -o -name install-driver.py -o -name login-ops.py -o -name write-ops.py -o -name auth-matrix.py -o -name full-flow.py \)
  NO_MATCH                                      → 一次性 harness / 凭据全删
```

镜像 `jrei/systemd-ubuntu:24.04` 为 round55 缓存基础镜像（非本轮临时资产，未 `docker rmi`）；本轮容器内下载的 1Panel 包、安装的 nginx 缺失状态下的 app 数据随容器删除清除。`git status --short` 中本轮仅 `?? .agents/verify/competitor-1p-write.md`（他人未提交改动未触碰）。
