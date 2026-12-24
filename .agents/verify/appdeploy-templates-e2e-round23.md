# app-deploy 多模板与生命周期写动作受控端到端验证（round 23）

- 日期：2026-12-08
- 验证者：appdeploy-tpl-e2e（verifier 子 agent，受控验证）
- 工作区：/home/pt/Work/GolandProjects/kore-pl
- 目标：在隔离实例里补验「其它模板」与 upload / upgrade / start / stop 生命周期写动作（round 22 只验了 nginx-static 的 deploy→remove）。
- 隔离实例：127.0.0.1:18893，config/state/run/log 全在 `.tmp/kore-appdeploy-tpl-e2e/`
- 主实例 8787 未触碰；未改代码/文档；未提交、未 push。
- 依据：`kore/.agents/verify/appdeploy-write-e2e-round22.md`（隔离实例做法）与 `kore-plugin-app-deploy/info.json` / `internal/apop/` 源码。

## 0. 版本与输入

| 项 | 值 |
|---|---|
| kored | 0.1.16（`kore/bin/kored`，`kored version`） |
| app-deploy 插件 | 0.4.3，sha256 `2af00245…20b6` |
| container 插件 | 0.6.7，sha256 `34db2bed…6b85` |
| Docker | 29.7.2 |
| 隔离端口 | 18893（部署前 `ss -ltn` 无监听） |
| 平台 | linux（app-deploy 的真实部署路径） |

```bash
sha256sum kore-plugin-app-deploy/dist/app-deploy-0.4.3.tar.gz kore-plugin-container/dist/container-0.6.7.tar.gz
# 2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6  app-deploy-0.4.3.tar.gz
# 34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85  container-0.6.7.tar.gz
```

## 1. 隔离实例

- 配置：`server.addr=127.0.0.1:18893`；`paths.state_dir/run_dir/log_dir` 指向 `.tmp/kore-appdeploy-tpl-e2e/`；
  `paths.index_dir=kore-plugins/index`；配置文件 0600。
- 管理员口令：`/dev/urandom` 生成 24 字符，写入 0600 的 `secret.env`，经
  `kored admin-password --set --stdin --config …` 生成 pbkdf2 哈希；**全程未打印明文**（收尾时已删除 secret）。
- 启动：`KORE_APP_DEPLOY_ROOT=<inst>/appdeploy-root KORE_APP_DEPLOY_STATE=<inst>/appdeploy-state kored serve --config …`
  （后台 job；避免写 `/var/lib/kore`）。
- `GET /-/healthz`：**HTTP 200** `{"status":"ok",…}`；`ss -ltn` 显示 127.0.0.1:18893 LISTEN。
- 登录：`POST /api/v1/auth/login` → **HTTP 200** `{"authenticated":true,"expires_at":"…"}`；cookie jar 内
  `kore_session`（HttpOnly）与 `kore_csrf`；写操作带 `X-Kore-CSRF`。

离线安装 / 启用：

| 动作 | HTTP | 关键响应 |
|---|---|---|
| install container 0.6.7 | 200 | `state:succeeded`，`reload:reloaded`，`enabled:false` |
| install app-deploy 0.4.3 | 200 | `state:succeeded`，`reload:reloaded`，`enabled:false` |
| enable container | 200 | `enabled:true`，`granted_capabilities:["system:read","system:admin"]` |
| enable app-deploy | 200 | `enabled:true`，`granted_capabilities:["system:admin"]` |

调用入口：`POST /api/v1/invoke/app-deploy/app-deploy.<method>`（方法名必须带 `app-deploy.` 前缀）。
`info.json` 声明 11 个方法：templates / deploy / list / remove / upload / deployFromArtifact / upgrade / jobs / stop / start / logs。

## 2. 模板目录与镜像

`app-deploy.templates` → **HTTP 200，count=9**。`docker images` 核对：

| 模板 | 需要的镜像 | 本地 |
|---|---|---|
| nginx-static | nginx:alpine | **缺失**（本机只有 nginx:1.27.5-alpine，模板钉的是 nginx:alpine） |
| wordpress | wordpress:6, mysql:8 | **wordpress:6 缺失**（mysql:8 有） |
| redis | redis:7-alpine | 有 |
| postgres | postgres:16-alpine | 有 |
| node-app | node:20-alpine | 有 |
| python-app | python:3.12-alpine | **缺失** |
| php-site | php:8.3-apache | **缺失** |
| mysql-phpmyadmin | mysql:8, phpmyadmin:5 | **phpmyadmin:5 缺失** |
| uptime-kuma | louislam/uptime-kuma:1 | **缺失** |

选中的 3 个模板：**redis / node-app / postgres**（镜像都在本地，无需外网下载）。未擅自拉取缺失镜像。

## 3. 矩阵表

图例：PASS = 实测成功；NOT-SUPPORTED = 方法不适用于该类对象（附运行期原文）；NOT-VERIFIED = 未验证（附原因）；N/A = 不适用，见备注。

| 模板 | deploy | upload | start | stop | upgrade | remove |
|---|---|---|---|---|---|---|
| redis | PASS | N/A¹ | PASS | PASS | NOT-SUPPORTED² | PASS |
| node-app | PASS | N/A¹ | PASS | PASS | NOT-SUPPORTED² | PASS |
| postgres | PASS | N/A¹ | PASS | PASS | NOT-SUPPORTED² | PASS |
| nginx-static | NOT-VERIFIED（镜像缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| wordpress | NOT-VERIFIED（wordpress:6 缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| python-app | NOT-VERIFIED（镜像缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| php-site | NOT-VERIFIED（镜像缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| mysql-phpmyadmin | NOT-VERIFIED（phpmyadmin:5 缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| uptime-kuma | NOT-VERIFIED（镜像缺失） | N/A¹ | NOT-VERIFIED | NOT-VERIFIED | NOT-SUPPORTED² | NOT-VERIFIED |
| artifact（upload 产生的包） | deployFromArtifact PASS³ | **PASS** | N/A⁴ | N/A⁴ | **PASS** | PASS |

1. `upload` 是应用包（artifact）方法，入参 `name/format/content_base64`，解压到 `<root>/<name>`，与模板部署无关；
   模板文件是直接放进 bind 挂载目录（`templates.go` 的 `VolumeSpec`）。artifact 面的 upload 已实测 PASS（§5）。
2. 对**运行中的模板部署**调用 upgrade：**HTTP 404** `{"code":"E_NOTFOUND","message":"应用包不存在: kore-app-e2e-r23-redis2（首次部署请用 app-deploy.upload）"}`
   —— upgrade 只操作 upload 落下的应用包目录，没有模板升级语义。
3. `deployFromArtifact` 只登记部署记录与站点/建库提示，**不启动容器**（源码注释与实测一致）；list 里 status=`missing`。
4. artifact 部署没有容器（`containers:[]`），start/stop 没有可操作对象；容器生命周期只在模板部署上验证。

## 4. 模板逐个验证（实测证据）

每个动作前取 `docker ps` / `ss` 基线，动作后对照。

### 4.1 redis（命名卷 + 非 HTTP 协议）

| 步骤 | HTTP / 结果 | 关键字段与核对 |
|---|---|---|
| deploy | 200 | `access_url=redis://127.0.0.1:16379/`；容器 `kore-app-e2e-r23-redis` Up，`127.0.0.1:16379->6379/tcp`；`HostConfig.Memory=268435456`（256 MiB）；标签 managed/deployment/template 齐全；命名卷 `kore-app-e2e-r23-redis-data`→`/data`；TCP PING → `+PONG`；`ss` LISTEN 16379；list `status=running` |
| stop | 200 | `{"action":"stop","status":"exited","containers":["kore-app-e2e-r23-redis"]}`；docker `exited running=false exit=0`；**16379 已释放**；list `status=exited` |
| start | 200 | `{"action":"start","status":"running"}`；docker `running`；16379 LISTEN；list `status=running` |
| remove(confirm) | 200 | `{"removed":true,"containers":["kore-app-e2e-r23-redis"],"volumes":["kore-app-e2e-r23-redis-data"]}`；残留容器 0、卷 0；端口无监听；list count=0 |

### 4.2 node-app（bind 挂载 + HTTP）

| 步骤 | HTTP / 结果 | 关键字段与核对 |
|---|---|---|
| deploy | 200 | `access_url=http://127.0.0.1:18092/`；容器 Up `127.0.0.1:18092->3000/tcp`；mem=268435456；bind `appdeploy-state/volumes/kore-app-e2e-r23-node/app`→`/app`；`curl / ` → **HTTP 200**（100 字节，示例页）；list running |
| stop | 200 | `status=exited`；docker exited；`curl` → **000**；18092 已释放 |
| start | 200 | `status=running`；docker running；`curl` → **200** |
| remove | 200 | `removed:true`，无卷字段；容器 0；18092 已释放；bind 目录**按设计保留**（含 server.js），本轮手工删除 |

### 4.3 postgres（必填 env + 命名卷）

- 口令在 shell 内用 `/dev/urandom` 生成、经 `jq --arg` 注入请求体，**未打印、未落盘**。
- deploy **200**：`access_url=postgres://127.0.0.1:15432/`；容器 Up `127.0.0.1:15432->5432/tcp`；
  `HostConfig.Memory=536870912`（512 MiB）；标签齐全；命名卷 `kore-app-e2e-r23-pg-data`→`/var/lib/postgresql/data`；
  `POSTGRES_PASSWORD` 环境项存在（只核对条数=1，未输出值）。
- 可用性：`pg_isready` → `accepting connections`；容器内 `psql -U postgres -d appdb -c 'select 1'` → `ok / 1`。
- stop **200** → docker exited、15432 释放；start **200** → running、15432 LISTEN、`pg_isready` 通过。
- remove **200**：`volumes:["kore-app-e2e-r23-pg-data"]`；容器 0、卷 0、15432 释放。

### 4.4 错误面（不制造故障）

| 调用 | HTTP | 原文 |
|---|---|---|
| stop 不存在的名字 | 404 | `E_NOTFOUND 应用不存在: kore-app-e2e-r23-ghost（先「从模板部署」创建，再管理它）` |
| start 不存在的名字 | 404 | 同上 |
| remove 不存在的名字 | 404 | `E_NOTFOUND 部署不存在: kore-app-e2e-r23-ghost` |

## 5. upload / upgrade（artifact 面）

用小文本包：`index.html` + `assets/a.txt`（tar.gz，base64 传入）。名字 `kore-app-e2e-r23-up`。

| 步骤 | HTTP | 关键字段 |
|---|---|---|
| upload（首次，含 `./` 目录条目） | **400** | `E_INVALID 空目录条目被拒绝: ./`（入口护栏，未落盘） |
| upload（重打包，无 `./`） | **200** | `path=<inst>/appdeploy-root/kore-app-e2e-r23-up`，`files=2`，`bytes=28`，`sha256` 与本地 `sha256sum pkg-v1.tar.gz` 一致，`job=job-20041ca1fece`，`outside_install=false` |
| 落盘核对 | — | `index.html`(18) 内容 `round23 upload v1`；`assets/a.txt`(10) |
| jobs | 200 | 该 job `status=succeeded`，`artifact_dir` 指向上述目录；失败的首次也留一条 `failed` 记录 |
| deployFromArtifact | 200 | `deployed:true`，`template:"artifact"`，`path` 同上，`job.status=succeeded`；hints 说明 vhost 属 site 插件 |
| upgrade（v2 包） | 200 | `upgraded:true`，`snapshot=<state>/snapshots/kore-app-e2e-r23-up/20261208T132220Z`，`files=2`，`bytes=36`，`rolled_back=false` |
| upgrade 后落盘 | — | `index.html`(26) = `round23 upload v2 CHANGED`；`assets/b.txt` 出现；旧 `assets/a.txt` 不在新目录 |
| 快照内容 | — | 快照内仍是 v1：`index.html`(18)=`round23 upload v1` 与 `assets/a.txt` |
| upgrade 不存在的包 | 404 | `E_NOTFOUND 应用包不存在: kore-app-e2e-r23-nope（首次部署请用 app-deploy.upload）` |
| remove 部署记录 | 200 | `{"removed":true,"name":"kore-app-e2e-r23-up","containers":[]}`；list count=0 |

- **web 可访问性：NOT-VERIFIED**。`deployFromArtifact` 只登记记录、不启动容器、不写 nginx（源码注释与 list `status=missing` 实测一致），
  隔离实例也没有 site / 站点插件；因此无法给出「upload 的内容经 web 访问」的证据。落盘位置与内容已逐字节核对。
- upgrade 的失败回滚路径（rename 失败）未注入故障，属 NOT-VERIFIED。

## 6. 基线 vs 结束（容器数）

| 时点 | `docker ps -a` 数量 | 与基线 |
|---|---|---|
| 开始（部署前） | **32** | 基线 |
| 结束（全部 remove 后） | **32** | `diff` 名字集合 **IDENTICAL** |

本次所有容器都带 `kore-app-*` 前缀；结束后 `kore-app-*` 容器 / 卷 / 网络均为 **0**。

## 7. 清理复核

| 复核项 | 命令 | 结果 |
|---|---|---|
| 停隔离实例 | `job_kill` 后台 job | `cancellation-requested` → stopped |
| 18893 | `ss -ltn \| grep 18893` / curl | **NO_LISTEN**；curl healthz **000** |
| 容器数/名字 | `docker ps -a` 与 `docker-baseline.txt` diff | **32 → 32，IDENTICAL** |
| kore-app-* 残留 | `docker ps -a --filter name=kore-app- -q \| wc -l` | 0 |
| kore-app-* 卷 | `docker volume ls --filter name=kore-app- -q \| wc -l` | 0 |
| kore-app-* 网络 | `docker network ls --filter name=kore-app- -q \| wc -l` | 0 |
| bind 挂载目录 | 手工 `rm -rf appdeploy-state/volumes/kore-app-e2e-r23-*` | 已删除（按设计 remove 不删 bind） |
| artifact 目录 | 手工 `rm -rf appdeploy-root/kore-app-e2e-r23-up` | 已删除 |
| secret / cookie / 脚本体 | `rm -f secret.env cookies.txt adminpw.out pkg-*.tar.gz` | 已删除（`ls` 报 No such file） |
| 主实例 | `curl http://127.0.0.1:8787/-/healthz` | **HTTP 200** |
| git（kore） | `git -C kore status --short --untracked-files=no` | 空（exit 0） |
| git（app-deploy） | `git -C kore-plugin-app-deploy status --short --untracked-files=no` | 空（exit 0） |

隔离实例的 config（只含哈希）/state/log/响应 JSON 保留在 `.tmp/kore-appdeploy-tpl-e2e/` 作为审计痕迹，不含明文口令与 cookie。

## 8. 未验证项与原因

- **6 个模板未部署**：nginx-static / wordpress / python-app / php-site / mysql-phpmyadmin / uptime-kuma —— 本地缺镜像，未擅自拉取。
- **upload 内容的 web 可访问性**：没有启动容器的部署面（`deployFromArtifact` 只登记），隔离实例无 site 插件。
- **artifact 部署的 start/stop**：没有容器，无对象可操作。
- **upgrade 的失败回滚**：未注入 rename 失败（不制造真实故障）。
- **upload 的 zip 格式**：只测了 tar.gz。
- **端口冲突顺延**：默认端口全部空闲，未触发递补分支。
- **多容器模板的卷/网络清理**：wordpress / mysql-phpmyadmin 未部署。
- **logs 方法与 Web 页面点击**：不在本轮要求内；本轮全部走 HTTP API。

## 9. 结论

- 选中且有镜像的 3 个模板（redis / node-app / postgres）的 **deploy → stop → start → remove** 全部实测 PASS：
  容器真实运行、端口绑定正确、内存限额与模板声明一致、管理标签齐全、卷/挂载正确、stop 后端口释放、start 后恢复、remove 后容器与命名卷清空。
- **upload / upgrade 实测 PASS**：包解压位置正确、sha256 与本地一致、upgrade 换入新内容并保留旧目录快照、不存在的包返回 E_NOTFOUND。
- **upgrade 不适用于模板部署**（运行期 E_NOTFOUND 原文为证），不是本轮漏测。
- 清理彻底：容器集合与基线逐名一致、无 kore-app-* 残留、18893 无监听、8787 正常、两个仓库无 tracked 改动。
