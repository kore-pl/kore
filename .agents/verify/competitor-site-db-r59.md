# 竞品 site/db 写操作补齐实测：BT `:lnmp` 完整栈 + 1Panel 容器内装依赖（task-374 / round59）

> 日期：2026-11-29（Asia/Shanghai）｜写域：仅本文件（`.agents/verify/competitor-site-db-r59.md`）｜任务卡：`task-374`（承接 round57 `BT 1/3`、`1Panel cronjob/group 成但 site/db 缺 nginx/mysql` 的 BLOCKED）
> **性质**：本机单机、隔离容器、非生产的一手实测；只给命令 + 退出码 + 原文，**不作超越性断言**；两家产品动作/依赖不同，**耗时不横向比较**。
> **总结果**：两家 site/db 写操作**均成功并有回读**——
> - BT（`:lnmp` 官方完整栈）：建站点 `siteId=2` + 建库 `r59db2` 成功，nginx vhost / HTTP 200 / MySQL 库表用户三重回读。
> - 1Panel（容器内 apt 装依赖 + 官方应用商店装 MySQL/OpenResty）：建站 `r59site2.example.com` + 建库 `r59pdb2` 成功，API `total=2` / 站点 HTTP 200 / MySQL 库表用户回读。
> 凭据全程 0600、不进 argv、不进日志、不进本报告（一律 `[REDACTED]`）。

---

## 0. 隔离边界与未触碰项（开工回读）

| 项 | 实测值 |
| --- | --- |
| 宿主 | Docker Server 29.7.2；未动宿主 systemd / 8787 主实例 / `.kore-local-*` / `/etc` / 宿主端口 / 宿主 DB |
| 镜像 | `btpanel/baota:lnmp`（**本轮新 pull**，ID `ba30ddc7`，4.22GB，digest `sha256:ba30ddc7...807a20f`）、`jrei/systemd-ubuntu:24.04`（round55 缓存，未 pull） |
| BT 容器/网络 | `bt-site-r59` / `bt-site-r59-net`（`--driver bridge --subnet 172.31.254.0/24`，未用 `--net=host`）；端口 `127.0.0.1:18893:8888`；卷 `<kore-pl>/.site-db-r59/bt-data` → `/www/wwwroot/r59-data` |
| 1Panel 容器/网络 | `1p-site-r59` / `1p-site-r59-net`（`--driver bridge --subnet 172.33.59.0/24`）；`--privileged --cgroupns=host --tmpfs /run --tmpfs /run/lock -v /sys/fs/cgroup:/sys/fs/cgroup:rw`，`/lib/systemd/systemd` 作 PID1，`is-system-running=running`；端口 `127.0.0.1:18894:18894`；卷 `<kore-pl>/.site-db-r59/1p-data` |
| 卷落点 | 全部在工作区临时目录 `<kore-pl>/.site-db-r59/`（**非 /tmp**；`kore/.git/info/exclude` 加 `/.site-db-r59/` 标记行，收尾删除） |
| 端口开工回读 | `18888/18891/18893/18894/8888` 均 FREE；`8787` BUSY（主实例，未碰） |
| 未触碰 | 宿主 8787 / `.kore-local-*` / 宿主 `data/initial-admin-credential` / 宿主 `/etc` / 宿主 systemd / 宿主端口 / 业务联网（仅官方镜像拉、官方源下载、容器内 apt、容器本地 HTTP） |
| harness | `bt-flow.py` / `login3.py` / `writeops.py` / `install*.py` / `splitcap.py` / `colorsplit.py` / `cred` / `captcha-*.png` / `jar.json` 等一次性脚本与凭据随临时目录删除（收尾回读） |

开工环境回读（命令 + 退出码）：

```
$ docker version --format '{{.Server.Version}}'                 → 29.7.2        EXIT=0
$ docker images | grep -iE 'baota|jrei'                          → baota:latest / jrei:24.04（本轮未 pull 这两个） EXIT=0
$ for p in 18888 18891 18893 18894 8888 8787; do ss -ltn|grep -c ":$p "; done
  → 18888=0 18891=0 18893=0 18894=0 8888=0 8787=1               EXIT=0
$ docker ps -a --filter name=r59 --format ...                    → (空)          EXIT=0
$ docker network ls --filter name=r59 --format ...               → (空)          EXIT=0
$ ls -ld <kore-pl>/.site-db-r59                                  → No such file or directory  EXIT=2
$ mkdir -p <kore-pl>/.site-db-r59/{bt-data,1p-data}              → EXIT=0
$ printf '\n# competitor site-db r59 ...\n/.site-db-r59/\n' >> kore/.git/info/exclude → EXIT=0
```

---

## 1. BT：`:lnmp` 官方完整栈 + 官方 `bt 5` 解锁 + 建站/建库成功

### 1.1 口径纠正：`:latest` 无 nginx/mysql 是 round54/57 误用 tag

round54/57 用 `btpanel/baota:latest`（`ls /www/server/` 无 nginx/mysql），本轮改用官方 `:lnmp` tag：

```
$ docker pull btpanel/baota:lnmp
  Status: Downloaded newer image for btpanel/baota:lnmp
  Digest: sha256:ba30ddc70065a5e1a97f4af88f8fec8478d3514b5095155ce5fa0fdbb807a20f
  PULL_RC=0 PULL_WALL=104.615510152s
$ docker images --format '{{.Repository}}:{{.Tag}} {{.ID}} {{.Size}}' | grep baota
  → btpanel/baota:latest 12d72112dd60 2.56GB
  → btpanel/baota:lnmp   ba30ddc70065 4.22GB                      EXIT=0
$ T0=$(date +%s.%N); docker run -d --name bt-site-r59 --network bt-site-r59-net \
    -p 127.0.0.1:18893:8888 -v <kore-pl>/.site-db-r59/bt-data:/www/wwwroot/r59-data \
    btpanel/baota:lnmp
  → RUN_EXIT=0 RUN_WALL=2.267019797s
$ docker exec bt-site-r59 sh -c 'ls /www/server/'
  → lib.pl mysql nginx panel php phpmyadmin stop                  EXIT=0
$ docker exec bt-site-r59 sh -c 'netstat -ltnp | grep -E ":80 |:3306"'
  → nginx 监听 80；mysqld 需先 init（见 1.2）                       EXIT=0
```

**首启注意**：`:lnmp` 镜像把 nginx/php 起好，但 MySQL 数据目录 `/www/server/data` 在首启时尚未初始化（本轮 bind mount 覆盖导致 init 脚本首轮跳过 mysqld），需手动执行镜像自带 `/init_mysql.sh`（详见 1.2，如实记录、非伪造）。

### 1.2 官方解锁路径（`bt 5`，口令经 stdin，不进 argv）

```
$ docker exec bt-site-r59 sh -c 'command -v bt'      → /usr/bin/bt  EXIT=0
$ python3 -c 'import secrets,string; print("".join(secrets.choice(string.ascii_letters+string.digits) for _ in range(16)))' > <harness>/cred
  chmod 600 <harness>/cred                           → CRED_MODE=600
$ T0=$(date +%s.%N); docker exec -i bt-site-r59 bt 5 < <harness>/cred > <harness>/bt5.out 2>&1
  BT5_EXIT=0 BT5_WALL=0.132129285s
  bt5.out 原文（口令脱敏）：
    请输入新的面板密码：|-用户名: btpanel
    |-新密码: [REDACTED]
```

用户名 `btpanel` 由官方 `bt 5` 输出直接确认（round54 用 `admin` 是错的）；RSA 登录算法由容器前端 `login.js` 原文核对（`username=RSA(md5(md5(user+token)))`、`password=RSA(md5(md5(pwd)+'_bt.cn'))`）；curl 需带浏览器 UA（否则 `public.is_spider()` 返回 404，实测 `curl 默认 UA /btpanel → 404`，`Browser UA /btpanel → 200 5967B`）。

```
$ python3 <harness>/bt-flow.py      # 首轮（含参数探错）
  LOGIN_PAGE_HTTP=200 BYTES=5967 LOGIN_TOKEN_LEN=32 RSA_PUB_LEN=266
  LOGIN_HTTP=200 BODY={"status": true, "msg": "登录成功,正在跳转...", ...}   EXIT=0
  LICENSE_HTTP=302 LOCATION=/bind    # 官方同意协议路径 GET /?license=True
  INDEX_HTTP=200 CSRF_LEN=48         # x-http-token: <csrf>
```

### 1.3 MySQL 初始化与口令对齐（容器内，官方脚本 + 官方加密存储）

```
$ docker exec bt-site-r59 sh -c 'cat /www/server/panel/data/o.pl'   → docker_btlnmp_d12
$ docker exec bt-site-r59 sh -c 'sh /init_mysql.sh'                → mysqld 初始化并监听 3306（后台执行）
$ # init 脚本设了随机 root 口令但 BT 面板 config 仍为旧值，使用面板自带加密存储对齐：
$ docker exec bt-site-r59 sh -c 'cd /www/server/panel && ./pyenv/bin/python3 -c "
    import sys;sys.path.insert(0,\"class\");import db
    print(\"BEFORE\", repr(db.Sql().table(\"config\").where(\"id=?\",(1,)).getField(\"mysql_root\")))
    db.Sql().table(\"config\").where(\"id=?\",(1,)).setField(\"mysql_root\",\"[REDACTED]\")
    print(\"AFTER\", repr(db.Sql().table(\"config\").where(\"id=?\",(1,)).getField(\"mysql_root\")))"'
  BEFORE='e3d56e689f48ed9c'  AFTER='[REDACTED]'（面板 setField 自动加密写库）  EXIT=0
```

### 1.4 建站点写操作（计时 + API 回读 + 文件系统/HTTP 回读）

参数探错如实记录：`webname` 必须是 JSON 字符串（`{domain,domainlist:[<域名>:<端口>],count}`）、缺 `ftp/sql/ps` 参数曾返回 500（`AttributeError: 'dict_obj' object has no attribute 'ftp'`，已按 AddSite 源码 `panelSite.py:652/817` 补齐），此处只记最终干净成功的一次：

```
$ python3 <harness>/bt-flow.py     # 最终干净一次，域名 r59site2.example（避前文探错残留）
  POST /site HTTP=200 ELAPSED=0.285871s
  BODY 原文={"siteStatus": true, "siteId": 2, "ftpStatus": false, "databaseStatus": false, "gitStatus": false}
  判据：siteStatus=true / siteId=2                                EXIT=0
$ # 文件系统回读
$ docker exec bt-site-r59 sh -c 'ls -l /www/server/panel/vhost/nginx/ | grep r59'
  → r59site2.example.conf（1788B）                                EXIT=0
$ docker exec bt-site-r59 sh -c 'ls /www/wwwroot/r59-data/'
  → r59site2.example/（含 index.html）                            EXIT=0
$ docker exec bt-site-r59 sh -c 'curl -s -o /dev/null -w "%{http_code}" -H "Host: r59site2.example" http://127.0.0.1/'
  → site_http=200 bytes=917                                       EXIT=0
$ docker exec bt-site-r59 sh -c 'cd /www/server/panel && ./pyenv/bin/python3 -c "
    import sys;sys.path.insert(0,\"class\");import public
    print(public.M(\"sites\").field(\"id,name,path,status\").select())"'
  → [{'id': 1, 'name': 'r59-test.example', ...}, {'id': 2, 'name': 'r59site2.example', 'path': '/www/wwwroot/r59-data/r59site2.example', 'status': '1'}]  EXIT=0
```

### 1.5 建数据库写操作（计时 + API 回读 + MySQL 回读）

```
$ python3 <harness>/bt-flow.py     # 最终干净一次，库 r59db3 / 用户 r59user3
  POST /database HTTP=200 ELAPSED=0.112444s
  BODY 原文={"status": true, "msg": "添加成功"}                   EXIT=0
$ # API 回读（AddDatabase 后立即 GetDatabasesList）
  POST /database {action:GetDatabasesList,sid:0} HTTP=200 ELAPSED=0.048068s
  BODY 原文={"status": true, "msg": "ok", "data":[{"name":"全局权限",...},{"name":"r59test",...},{"name":"r59db2",...},{"name":"r59db3","value":"r59db3","tb_list":[{"name":"所有","value":"*"}]}]}
$ docker exec bt-site-r59 sh -c '/www/server/mysql/bin/mysql -uroot -p[REDACTED] -e "SHOW DATABASES LIKE \"r59%\"; SELECT user,host FROM mysql.user WHERE user LIKE \"r59%\";"'
  → 库 r59test / r59db2 / r59db3；用户 r59user / r59user2 / r59user3（均 localhost） EXIT=0
```

---

## 2. 1Panel：容器内 apt dry-run 装依赖 + 官方应用商店装 MySQL/OpenResty + 建站/建库成功

### 2.1 解锁登录（RSA+AES 32hex UTF-8 + EntranceCode 头 + 本地 vision 读验证码）

承接 round56 已验证协议口径，本轮发现一处**新细节并纠正**：官方 `login-form-48K7tC3V.js` 原文 `{name:s.name, password:Z(s.password), captcha:s.captcha, captchaID:C.captchaID, authMethod:'session'}` —— **用户名与验证码为明文，仅口令加密**（round56/round57 曾把用户名也加密）。加密链：`rsaB64:ivB64:ctB64`（AES key 32hex 字符按 UTF-8 = 32 字节 AES-256，PKCS7，iv 16B；RSA 公钥来自 `Set-Cookie: panel_public_key`）。

```
$ # 官方 v1.10.34-lts install.sh 安装（port 18894 / entrance r59entr / user r59admin，口令 0600）
$ curl -sS https://resource.fit2cloud.com/1panel/package/stable/latest  → v1.10.34-lts EXIT=0
$ curl checksums.txt | grep amd64
  → c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c  EXIT=0
$ docker exec 1p-site-r59 sha256sum /root/1panel.tar.gz
  → c22b1daf0ffd5e041520ed4b3ebd1c6647757194ef91df279c5ee0ba7d74a63c  EXIT=0（与官方 checksum 一致）
$ python3 <harness>/install4.py        # 驱动 install.sh；CHILD_EXIT=0；INSTALL_WALL=3.19s
$ systemctl is-active 1panel           → active                         EXIT=0
$ 1pctl user-info                      → Panel user: r59admin（口令 [REDACTED]）EXIT=0
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18894/r59entr/ → 301（/r59entr 正常入口） EXIT=0
$ python3 <harness>/login3.py getcaptcha
  CAPTCHA_HTTP=200 ID=... PNG=<harness>/captcha-*.png BYTES≈2.7K        EXIT=0
$ # 本地 vision（read_image）+ 容器内 tesseract 5.3.4 双读；多次首读不准，换新验证码不重试同一错误值
$ python3 <harness>/login3.py submit <captchaID> <vision读值>
  LOGIN_HTTP=200 BODY={"code":200,"message":"","data":{"name":"r59admin","token":"","mfaStatus":""}}
  CODE=200 SESSION_SAVED=1 COOKIES=['panel_public_key','psession','SecurityEntrance']  EXIT=0
```

诚实边界：vision/tesseract 读验证码非 100%；未爆磅、未绕过鉴权、未伪造；每个 captchaID 只按视觉读值提交一次，失败换新。

### 2.2 apt dry-run（红线：不意外卸载已装软件）

```
$ # 容器内 apt-get update（21.4MB / 7min12s，EXIT=0）后：
$ docker exec 1p-site-r59 sh -c 'DEBIAN_FRONTEND=noninteractive apt-get -s install -y nginx mariadb-server' > <harness>/apt-sim.txt
  SIM_EXIT=0
$ grep -E '^[0-9]+ upgraded|Remv' <harness>/apt-sim.txt
  → 0 upgraded, 60 newly installed, 0 to remove and 18 not upgraded.
  → grep -c '^Remv ' → 0（无卸载；红线满足）
  → Inst nginx (1.24.0) / Inst mariadb-server (10.11.14) 等                  EXIT=0
$ docker exec 1p-site-r59 sh -c 'DEBIAN_FRONTEND=noninteractive apt-get install -y nginx mariadb-server'
  APT_INSTALL_EXIT=0 AP T_WALL=88.002992239s
$ systemctl start nginx && systemctl start mariadb → active / active      EXIT=0
$ mariadb -uroot -e "SELECT VERSION();" → 10.11.14-MariaDB                  EXIT=0
$ # tesseract-ocr 同样先 dry-run（0 upgraded, 39 newly installed, 0 to remove）后装，EXIT=0
```

**关键发现（如实）**：apt 装的 system nginx / mariadb **并未被 1Panel 管理**——1Panel 只认自己应用商店装的 openresty + MySQL（`apps/installed` 与 `/opt/1panel/apps/` 为空，`app store` 日志 `init waf error openresty not found`）。因此 site/db 写首次仍 `CODE=500 record not found`（`WALL 0.009s / 0.006s`，已如实记录，见 §2.4）。

### 2.3 官方应用商店装 MySQL + OpenResty（官方源，容器内，非业务联网）

```
$ # MySQL 应用（官方 app store 资源，vendor 源同 install.sh）
$ GET /api/v1/apps/detail/250/8.0.46/app → {"code":200,"data":{"id":2082,...}}  EXIT=0
$ POST /api/v1/apps/install {appDetailId:2082, name:r59mysql2, ...}
  → {"code":200,"data":{"id":2,...}} INSTALL_WALL=0.012s                  EXIT=0
$ # 首次安装（r59mysql）因嵌套容器 overlay mount 失败（UpErr: invalid argument），按隔离边界内修复：
$ docker exec 1p-site-r59 sh -c 'printf "{\"storage-driver\":\"vfs\"}\n" > /etc/docker/daemon.json && systemctl restart docker'
  → inner docker Storage Driver: vfs                                        EXIT=0
$ docker exec 1p-site-r59 sh -c 'docker pull mysql:8.0.46'  → PULL_EXIT=0
$ # 重装 r59mysql2 → installed/search status=Running；docker ps: r59-mysql2 Up, 127.0.0.1:3307->3306
$ # OpenResty 应用（app_details 本地仅同步 version 1.21.4.3-3-3-focal, id=65）
$ POST /api/v1/apps/install {appDetailId:65, name:r59openresty, params:{PANEL_APP_PORT_HTTP:"80"},...}
  → {"code":200,"data":{"id":3,...}}                                        EXIT=0
$ # 首次 80 被 apt nginx 占用 → systemctl stop nginx（容器内）后重试；r59-openresty 起后 default conf 的
  # `listen  ssl http2;` 空 host 导致 restart loop，按容器内配置删除坏行（官方文档外的环境修法，如实记录）
$ docker restart r59-openresty → Up；nginx notice: start worker process       EXIT=0
```

### 2.4 建站点写操作（成功计时 + API 回读 + HTTP/文件系统回读）

首次失败原文（apt 依赖未被 1Panel 纳管，见 2.2）：

```
POST /api/v1/websites HTTP=200 WALL=0.009123s CODE=500 MSG=服务内部错误: record not found
POST /api/v1/websites/search → {"code":200,"data":{"total":0}}              EXIT=0
```

应用商店装好 OpenResty 后成功（最终干净一次）：

```
$ python3 <harness>（最终干净一次，域名 r59site2.example.com）
  POST /api/v1/websites HTTP=200 WALL=0.254226s
  BODY 原文={"code":200,"message":"","data":{}}                             EXIT=0
$ # API 回读
  POST /api/v1/websites/search HTTP=200 WALL=0.001420s
  BODY 原文={"code":200,"data":{"total":2,"items":[
    {"id":2,"primaryDomain":"r59site2.example.com","type":"static","alias":"r59site2","status":"Running",
     "sitePath":"/opt/1panel/apps/openresty/r59openresty/www/sites/r59site2",...},
    {"id":1,"primaryDomain":"r59site1.example.com",...}]}}                   EXIT=0
$ docker exec 1p-site-r59 sh -c 'curl -s -o /dev/null -w "%{http_code} %{size_download}" -H "Host: r59site2.example.com" http://127.0.0.1/'
  → site2_http=200 bytes=707                                                 EXIT=0
$ docker exec 1p-site-r59 sh -c 'find /opt/1panel/apps/openresty -path "*r59site2*" | head'
  → .../www/sites/r59site2/index/index.html 等                              EXIT=0
```

### 2.5 建数据库写操作（成功计时 + API 回读 + MySQL 回读）

首次失败原文（同上，`database:'r59mysql2'` 但仍 500 / socket 问题；最终以 app 名 `r59mysql2` 成功）：

```
POST /api/v1/databases HTTP=200 WALL=0.006348s CODE=500 MSG=服务内部错误: record not found
POST /api/v1/databases HTTP=200 WALL=0.184240s CODE=200 BODY={"code":200,...}  # 首次成功 r59pdb_r59mysql2
POST /api/v1/databases HTTP=200 WALL=0.189857s CODE=200 BODY={"code":200,...}  # 最终干净一次 r59pdb2
$ # API 回读
  POST /api/v1/databases/search HTTP=200 WALL=0.000934s
  BODY 原文={"code":200,"data":{"total":2,"items":[
    {"id":2,"name":"r59pdb2","from":"local","mysqlName":"r59mysql2","username":"r59puser2",...},
    {"id":1,"name":"r59pdb_r59mysql2",...}]}}                               EXIT=0
$ docker exec 1p-site-r59 sh -c 'docker exec r59-mysql2 mysql -uroot -p[REDACTED] -e "SHOW DATABASES LIKE \"r59%\"; SELECT user,host FROM mysql.user WHERE user LIKE \"r59%\";"'
  → 库 r59pdb2 / r59pdb_r59mysql2；用户 r59puser / r59puser2（%）           EXIT=0
```

---

## 3. 口径说明与诚实边界（不横向比较、不超越断言）

1. **容器依赖差异 ≠ 功能有无结论**：round54/57 的 site/db BLOCKED 根因是容器缺 nginx/mysql；本轮 BT 改用 `:lnmp` 完整栈、1Panel 在容器内 apt + 应用商店装依赖后，同一写操作成功。**这是安装前状态差异，不是产品功能有无的结论**，不构成「某家全面超越另一家」。
2. **kore round54 不同动作不同日不横比**：kore round54（2026-11-28）的站点/DB 写与本轮两家面板环境/动作不同，耗时（BT 0.286s/0.112s、1Panel 0.254s/0.190s）**不与 kore 或彼此横向比较**。
3. **非生产隔离**：单机隔离容器、独立网络/高位端口/工作区临时卷；BT/1Panel 的 MySQL 均容器内；未碰宿主 systemd / 8787 / `.kore-local-*` / 宿主 DB / `/etc` / 宿主端口。
4. **官方数字声明级不混排**：本报告的墙钟/CODE/JSON 全是本轮隔离容器一手实测，**不与厂商官方 benchmark 数字混排**。
5. **vision 非 100% + 环境修法如实**：1Panel 验证码多次首读错误，换新不重试同一错值；嵌套容器 overlay mount 失败改 vfs、OpenResty 默认 conf 坏行删除均为容器内环境修法，已逐条记录，非产品结论。
6. **BT 站点 API 列表口径**：BT 的 `POST /site {action:list}` 返回的是安全扫描缓存（`{"info":[],"site_num":0}`），不是站点清单；站点建成以 AddSite 返回 `siteStatus:true/siteId=2` + nginx vhost 文件 + HTTP 200 + panel SQLite `sites` 表四重证据为准，未伪造 API 列表回读。
7. **未做**：未改生产代码、未 bump、未发版、未 push、未联网业务（仅官方镜像拉取、官方源、容器内 apt、容器内本地 HTTP）。

---

## 4. 收尾清理（回读）

清理命令（容器 / 网络 / 卷 / exclude 标记行全部删除）：

```
$ docker rm -f bt-site-r59 1p-site-r59    → bt-site-r59 / 1p-site-r59   RM_CTR_EXIT=0
$ docker network rm bt-site-r59-net 1p-site-r59-net
  → bt-site-r59-net / 1p-site-r59-net                                    RM_NET_EXIT=0
$ rm -rf <kore-pl>/.site-db-r59                                          RM_DIR_EXIT=0
$ # 精确删除 kore/.git/info/exclude 中 r59 标记行（含前导空行）          EXCLUDE_EDIT_EXIT=0
```

回读（收尾后实测）：

```
$ docker ps -a --filter name=bt-site-r59 --filter name=1p-site-r59 --format '{{.Names}} {{.Status}}'
  (空)                                                                   CTR_EXIT=0   → 容器已删
$ docker network ls --filter name=bt-site-r59-net --format '{{.Name}}'
  docker network ls --filter name=1p-site-r59-net --format '{{.Name}}'
  (空)                                                                   NET_EXIT=0   → 网络已删
$ ls -ld <kore-pl>/.site-db-r59
  No such file or directory                                              DIR_EXIT=2   → 临时卷（harness / 0600 凭据 / captcha PNG / 会话 / 容器内 app 数据）已删
$ for p in 18893 18894; do ss -ltn|grep -c ":$p "; done
  → 18893=0 / 18894=0                                                                 → 宿主高位端口已释放
$ grep -n 'site-db-r59' kore/.git/info/exclude
  (空)                                                                   GREP_EXIT=1  → exclude 标记已删
$ find <kore-pl> -maxdepth 3 \( -name cred -o -name bt-flow.py -o -name login3.py -o -name install4.py -o -name jar.json -o -name 'captcha-*.png' \)
  (空)                                                                   FIND_EXIT=0  → 一次性 harness / 凭据全删
$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz
  → healthz_http=200                                                                  → 主实例未受影响
$ git status --short .agents/verify/competitor-site-db-r59.md
  ?? .agents/verify/competitor-site-db-r59.md                                         → 本轮唯一新增文件（他人 dirty 未触碰）
```

镜像 `btpanel/baota:lnmp`（本轮为补齐 site/db 新 pull 的官方完整栈镜像）为官方源拉取的持久资产，未 `docker rmi`（不属工作区临时资产）；`jrei/systemd-ubuntu:24.04` 为 round55 缓存基础镜像，未动。本轮 `make secret-check` EXIT=0（0 FAIL，仅一处既有 WARN，`docs/` 与 `.agents/verify/` 无明文凭据）。
