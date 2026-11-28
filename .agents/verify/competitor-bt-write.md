# 宝塔面板写操作实测：官方口令重置解锁 + 同口径写操作（隔离 Docker 一手数据）

> 日期：2026-11-29（Asia/Shanghai）｜写域：本文件（`.agents/verify/competitor-bt-write.md`）｜任务卡：task-361（承接 round54 `competitor-bt-live.md`）
> **性质**：本机单机、单容器、非生产的一手实测；只给数据，**不作"全面超越竞品"断言**；动作不同，**不横向比较耗时**。
> **承接问题**：round54 中 BT 写操作标 NOT VERIFIED——脚本登录用预置 `default.pl` 口令 + `admin` 用户名被拒（`用户名或密码错误…[4]/[3]次`）。本卡走**官方合法重置路径**（`bt 5` 修改面板密码）解锁，非爆磅、非彩虹表、非绕过鉴权。
> **总结果**：解锁成功（登录 `status:true`）；三项写操作中 **计划任务成功并回读确认**，**建站点/建数据库遇硬上限 BLOCKED**（镜像未装 Web 服务 / MySQL，安装需外部联网，本卡禁止）。凭据全程 0600、不进 argv、不进日志、不进本报告（`[REDACTED]`）。

---

## 0. 隔离边界与未触碰项（开工回读）

| 项 | 实测值 |
| --- | --- |
| 镜像 | `btpanel/baota:latest`（round54 已缓存，ID `12d72112dd60`，2.56GB；**本轮未 pull**） |
| 容器 / 网络 | `bt-write-r56` / `bt-write-r56-net`（`--driver bridge --subnet 172.31.253.0/24`，**未用 `--net=host`**） |
| 端口映射 | `-p 127.0.0.1:18888:8888`（宿主高位端口；未碰 80/443/8888/22） |
| 卷 | `/home/pt/Work/GolandProjects/kore-pl/.bt-write-r56/bt-data` → `/www/wwwroot/write-r56-data`（工作区临时目录，**非 /tmp**；`kore/.git/info/exclude` 加标记行，收尾删除） |
| 未触碰 | 宿主 systemd、8787 主实例、`.kore-local-*`、宿主 `data/initial-admin-credential`、`/etc`、宿主端口、任何业务联网（仅本地 `127.0.0.1:18888`） |
| 凭据 | 新口令由本地 `secrets` 生成落入 0600 文件，经 **stdin** 喂给 `bt 5`，从命令**自身输出**读取用户名与新口令（非猜、非爆磅）；报告内均 `[REDACTED]` |
| harness | 一次性脚本 `bt-login.py` / `bt-writeops.py` + `cred` / `cookies.json` / `csrf.txt` / `bt5.out` 用完即删（收尾回读确认不存在） |

开工环境回读（命令 + 退出码）：

```
$ docker version --format '{{.Server.Version}}'          → 29.7.2        EXIT=0
$ docker images | grep btpanel                           → btpanel/baota:latest 12d72112dd60 2.56GB  EXIT=0
$ docker ps -a --filter name=bt-write-r56 ...            → (空)          EXIT=0
$ docker network ls --filter name=bt-write-r56-net ...   → (空)          EXIT=0
$ for p in 18888 8888 8787; do ss -ltn|grep ...; done    → 18888 FREE / 8888 FREE / 8787 BUSY
$ ls -ld <kore-pl>/.bt-write-r56                         → No such file or directory  EXIT=2
```

容器拉起（一次 bash 调用内完成，凭据无关）：

```
$ mkdir -p <kore-pl>/.bt-write-r56/bt-data                                    EXIT=0
$ printf '\n# competitor-bt-r56 temporary write-test assets (removed at cleanup)\n/.bt-write-r56/\n' >> kore/.git/info/exclude   EXIT=0
$ docker network create --driver bridge --subnet 172.31.253.0/24 bt-write-r56-net
  → dec2009545136d05fd45f3197878a70ee3b3f735dd2cf8781bea3237b2caf299       EXIT=0
$ T0=$(date +%s.%N); docker run -d --name bt-write-r56 --network bt-write-r56-net \
    -p 127.0.0.1:18888:8888 -v <kore-pl>/.bt-write-r56/bt-data:/www/wwwroot/write-r56-data \
    btpanel/baota:latest; T1=...                                             EXIT=0
  DOCKER_RUN_WALL_SECONDS=0.135913198
$ 轮询 UA=browser GET /btpanel 至 HTTP200：poll=8 命中，FINAL_HTTP=200
$ docker ps --filter name=bt-write-r56 → Up ... 127.0.0.1:18888->8888/tcp
```

---

## 1. 官方解锁路径（合法重置，非爆磅）

### 1.1 `bt` 命令确认（只读探测）

```
$ docker exec bt-write-r56 sh -c 'command -v bt'            → /usr/bin/bt   EXIT=0
$ docker exec bt-write-r56 sh -c 'bt 2>&1 | head -80'       → 官方菜单：(5) 修改面板密码   EXIT=0
$ docker exec bt-write-r56 sh -c 'ls -l /etc/init.d/bt'     → /usr/bin/bt 符号链接到 /etc/init.d/bt（497 行）
$ docker exec bt-write-r56 sh -c 'sed -n "1513,1518p" /www/server/panel/tools.py'
  elif u_input == 5:
      input_pwd = input("请输入新的面板密码：")
      set_panel_pwd(input_pwd.strip(), True)
  # set_panel_pwd() 用 public.password_salt(public.md5(password), uid=1) 写 users 表
  # ncli=True 时打印 "|-用户名: <u>" 与 "|-新密码: <pwd>"
```

安全入口从容器内读取（非猜测）：`data/admin_path.pl` = `/btpanel`（mode 0600，9 bytes）；`data/port.pl` = `8888`。

### 1.2 执行官方重置 `bt 5`（口令经 stdin，不进 argv）

```
$ python3 -c 'import secrets,string; print("".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(16)))' > <harness>/cred
  chmod 600 <harness>/cred                         → CRED_FILE_MODE=600
$ T0=$(date +%s.%N)
  docker exec -i bt-write-r56 bt 5 < <harness>/cred > <harness>/bt5.out 2>&1
  RC=$?; T1=$(date +%s.%N)
  BT5_EXIT=0
  BT5_WALL_SECONDS=0.191811351
  <harness>/bt5.out 原文（口令已脱敏）：
    ===============================================
    正在执行(5)...
    ===============================================
    请输入新的面板密码：|-用户名: btpanel
    |-新密码: [REDACTED]
```

**关键发现**：官方 `bt 5` 输出的用户名是 **`btpanel`**，而 round54 脚本用的是 `admin`（`users.password` 前缀 `21232f297a57` = md5("admin") 只是历史残留哈希，不是当前用户名）。这解释了 round54 的 `用户名或密码错误`——用户名本身就不对，与"预置 default.pl 与 users 表哈希不一致"的猜测相比，本卡以官方命令输出为准，不臆断。

### 1.3 脚本化登录（RSA 走官方前端同款流程）

登录页前端（`login.js`）加密规则：`username=RSA_PKCS1v15(md5(md5(user+login_token)))`，`password=RSA_PKCS1v15(md5(md5(pwd)+"_bt.cn"))`；`login_token` 与 RSA 公钥从 `GET /btpanel` 页面 `window.vite_public_login_token` / `window.vite_public_encryption` 读取（新口令从 0600 文件读，全程不进 argv）。

```
$ python3 <harness>/bt-login.py <harness>/cred
  GET /btpanel http=200 bytes=30569 cookies=['0af02c6753bba07adf6443471c606896']
  vite_public_login_token FOUND len=32
  vite_public_encryption FOUND len=266 (含 -----BEGIN PUBLIC KEY-----)
  LOGIN_HTTP=200
  LOGIN_BODY_RAW={"status": true, "msg": "登录成功,正在跳转...", "login_time": ...,
                  "ip_info":{"info":"内网地址","local":true,"ip":"172.31.253.1"},...}
  LOGIN_PREP_SECONDS=0.017701    # 读登录页+取 token/公钥+RSA 加密
  LOGIN_POST_SECONDS=0.07235     # POST /login 拿到 status:true
  COOKIES_AFTER=['0af02c6753bba07adf6443471c606896']
```

**登录门后还有两道正常 UI 门**（如实记录，均走官方路径，非绕过）：
1. 首次登录落地 `宝塔用户协议` 页（`data/licenes.pl` 不存在）。按页面按钮官方 URL `GET /?license=True` 接受 → 落地 `请先绑定宝塔帐号` 页；同时 index 页渲染 `window.vite_public_request_token`（len=48，CSRF）。
2. 业务 API 必须带 `x-http-token: <csrf>` 头；否则返回 `权限认证失败，请尝试刷新页面，若多次出现请重新登录面板`（真实观察，属默认鉴权行为）。带正确头后鉴权通过。

---

## 2. 写操作同口径（成功才做；命令 + 退出码 + 原文）

写操作统一经 `POST http://127.0.0.1:18888/<route>` + `x-http-token` 头，逐项计时并 HTTP/API 回读。 harness：`<harness>/bt-writeops.py`（一次性，已删）。

### 2.1 建站点（域名 / 路径）→ **BLOCKED（硬上限）**

```
POST /site  data={action:AddSite, webname:{"domain":"r56-test.example",...},
                   path:/www/wwwroot/write-r56-data/r56-test.example, port:80, version:00}
  HTTP=200  SECONDS=0.008402
  BODY原文={"status": false, "msg": "未安装任意Web服务，请安装Nginx或Apache后再操作"}
回读（正确列表 action=list）：
  POST /site {action:list} → HTTP=200 SECONDS=0.004362
  BODY原文={"info": [], "time": 0, "loophole_num": 0, "site_num": 0}
容器内只读回读：`/www/server/panel/vhost/nginx/` 无 r56 站点配置；站点目录无新增。
```

判据：`panelSite.py:7439 check_webserver()` 要求 `/www/server/{nginx/apache/openlitespeed}` 三选一存在；官方镜像三者均未安装（`ls /www/server/` 无 nginx/apache/lsws）。安装 Web 服务需访问外部软件源，**本卡明令禁止联网业务**，认定为硬上限，**不伪造成功**、如实 BLOCKED。

### 2.2 建数据库（库名 / 用户）→ **BLOCKED（硬上限）**

```
POST /database data={action:AddDatabase, name:r56test, db_user:r56user,
                     password:[REDACTED], address:localhost, codeing:utf8mb4, sid:0}
  HTTP=200  SECONDS=0.096938
  BODY原文={"status": false, "msg": "数据库服务器连接失败！请检查mysql是否正常运行！<pre>Can't connect to MySQL server on 'localhost' ([Errno 111] Connection refused)</pre>"}
回读：
  POST /database {action:GetDatabasesList, sid:0} → HTTP=200 SECONDS=0.050326
  BODY原文同上（MySQL 连接失败，无法列出库）
容器内只读回读：`ls /www/server/mysql` → No such file or directory（未安装 MySQL）。
```

判据：`database.AddDatabase` 走 `get_mysql_obj_by_sid()` 真连 MySQL 后 `CREATE DATABASE`；镜像无 MySQL。安装 MySQL 需外部软件源，禁止联网，认定硬上限 BLOCKED。

### 2.3 建计划任务（shell 任务）→ **成功 + 双重回读确认**

```
POST /crontab data={action:AddCrontab, name:r56-shell-task, type:minute-n, where1:5,
                    sType:toShell, sBody:"echo r56-write-test >> /www/wwwroot/write-r56-data/r56-cron.log",
                    minute:5, hour:0, day:0, month:0, week:0, flock:0, user:root}
  HTTP=200  SECONDS=0.141979
  BODY原文={"status": true, "msg": "添加成功", "id": 1}
```

HTTP/API 回读（两次独立调用）：

```
$ POST /crontab {action:GetCrontab, table:crontab} → HTTP=200 SECONDS=0.062003
$ POST /crontab {action:GetCrontab}               → HTTP=200 SECONDS=0.048961
  BODY原文（节选）:
  [{"id": 1, "name": "r56-shell-task", "type": "minute-n", "where1": "5",
    "sBody": "echo r56-write-test >> /www/wwwroot/write-r56-data/r56-cron.log",
    "sType": "toShell", "type_zh": "每5分钟", "user": "root", "status": 1, ...}]
```

容器内二次回读（不只信 HTTP，落盘确证）：

```
$ docker exec bt-write-r56 sh -c 'cat /www/server/cron/7d8e0b2063fde411d7cd754124193000'
  #!/bin/bash
  ...
  echo r56-write-test >> /www/wwwroot/write-r56-data/r56-cron.log
  ...                                                              EXIT=0
$ docker exec bt-write-r56 <pyenv>/python3 -c \
  'import sqlite3; c=sqlite3.connect("/www/server/panel/data/db/crontab.db");
   print(c.execute("SELECT id,name,sType,sBody FROM crontab").fetchall())'
  [(1, 'r56-shell-task', 'toShell',
    'echo r56-write-test >> /www/wwwroot/write-r56-data/r56-cron.log')]   EXIT=0
```

计时小结（墙钟，单机单容器，仅一手数据）：建站点 0.008402s（失败返回）/ 建库 0.096938s（失败返回）/ **建计划任务 0.141979s（真实成功）**；登录 PREP 0.017701s + POST 0.07235s。

### 2.4 错误文案 / 鉴权默认观察

| 观察 | 原文 |
| --- | --- |
| 未带 CSRF 头 | `权限认证失败，请尝试刷新页面，若多次出现请重新登录面板` |
| 用错 action（如 GetSites） | `指定参数无效!`（正确为 `list`） |
| 未装 Web 服务建站 | `未安装任意Web服务，请安装Nginx或Apache后再操作` |
| 无 MySQL 建库 | `数据库服务器连接失败！请检查mysql是否正常运行！<pre>Can't connect to MySQL server on 'localhost' ([Errno 111] Connection refused)</pre>` |
| round54 登录失败对比 | round54 用 `admin` + 预置口令 → `用户名或密码错误…[4]/[3]次`；本卡官方 `bt 5` 输出用户名为 `btpanel` |

---

## 3. 与 kore / 1Panel 的口径关系（不作横向排名）

- **kore 侧对照（round54 已实测）**：登录 `0.084s`、enable resident 插件 `0.022s`。本轮 BT 写操作是"建站点/建库/计划任务"，与 kore 的"登录/启用插件"**不是同一业务动作**，且**同硬件不同日**，**不强求等价、不横向比较耗时**。
- **BT 三项写操作状态**：建计划任务 VERIFIED（成功 + 回读）；建站点 / 建数据库 BLOCKED（硬上限：镜像未装 Web 服务 / MySQL，安装需外部联网，本卡禁止）。**不是"BT 不能建站/建库"的功能结论**，只是本隔离镜像 + 禁网口径下无法完成。
- **1Panel**：本轮与 round54 均**未安装 1Panel**，其写操作口径维持 **NOT VERIFIED**。因此"BT 写操作部分做成（1/3，另 2 项 BLOCKED）"与"1Panel NOT VERIFIED"仍是**非对称口径**，不构成谁强谁弱的判断。
- 不作"全面超越竞品"断言；架构、软件栈、声明级数字（BT 装机量 / 1Panel 94MB 等）不与本真机数据混排。

---

## 4. 诚实边界

1. 单机、单容器、非生产；所有数字仅代表本机 `btpanel/baota:latest` + 隔离容器的这一次运行。
2. 动作不同（建站/建库/计划任务 vs 登录/enable）、非同日同负载，**耗时不可横向比较**。
3. 凭据走官方 `bt 5` 重置，从命令输出读取，非猜非爆磅；0600 落盘、不进 argv / 日志 / 报告。
4. 建站/建库 BLOCKED 的原因是镜像未装依赖且禁止联网安装，**不推断 BT 功能有无**。
5. 计划任务成功仅证明"该 API 路径 + 回读"可用，不等于生产级稳定性结论。
6. 本卡只交付一手数据，不改生产代码、不 bump、不发版、不 push。

---

## 5. 收尾清理（回读）

```
$ docker rm -f bt-write-r56
  → bt-write-r56                                              EXIT=0
$ docker network rm bt-write-r56-net
  → bt-write-r56-net                                          EXIT=0
$ python3 -c 'p=.../.git/info/exclude; s=open(p).read();
  print("MARKER_PRESENT=", marker in s); s=s.replace(marker,""); open(p,"w").write(s)'
  → MARKER_PRESENT= True                                       EXIT=0   （精确字符串删除，未动他人行）
$ rm -rf <kore-pl>/.bt-write-r56                              EXIT=0   （卷目录 + harness 一次删除）
```

回读（清理确实落地，非仅自述）：

```
$ docker ps -a --filter name=bt-write-r56 --format '{{.Names}} {{.Status}}'
  (空)                                                        → 容器已删
$ docker network ls --filter name=bt-write-r56-net --format '{{.Name}}'
  (空)                                                        → 网络已删
$ ls -ld <kore-pl>/.bt-write-r56
  No such file or directory                                   → 临时卷目录已删
$ grep -n 'competitor-bt-r56\|\.bt-write-r56' kore/.git/info/exclude
  (无输出) GREP_EXIT=1                                        → exclude 标记已删
$ find <kore-pl> -maxdepth 4 \( -name 'bt-login.py' -o -name 'bt-writeops.py' \
    -o -name 'cred' -o -name 'cookies.json' -o -name 'csrf.txt' -o -name 'bt5.out' \) -print
  (空)                                                        → 一次性 harness 全删
$ for p in 18888 8787; do ss -ltn|grep ...; done
  18888 FREE / 8787 BUSY（8787 为宿主主实例，本轮未触碰）
```

镜像 `btpanel/baota:latest` 保留在宿主 Docker 缓存（非本轮临时资产、round54 已缓存；未 `docker rmi`，避免影响其他使用者）；容器 / 网络 / 卷 / exclude 标记 / harness 均已清除。
