# app-deploy 写动作受控端到端验证（round 22）

- 日期：2026-12-08
- 验证者：appdeploy-write-e2e（子 agent，受控验证）
- 工作区：/home/pt/Work/GolandProjects/kore-pl
- 目标：验证 app-deploy 的 deploy / remove 真实写动作与清理，不验证其它模板与失败回滚。
- 隔离实例：127.0.0.1:18892，全部 config/state/run/log 在 `.tmp/kore-appdeploy-e2e/`
- 主实例 8787 未触碰；未改任何代码/文档；未提交、未 push。

## 0. 版本与输入

| 项 | 值 |
|---|---|
| kored | 0.1.16（`kore/bin/kored`） |
| app-deploy 插件 | 0.4.3，sha256 `2af00245…20b6`（与 `kore-plugins/index/plugins.json` 一致） |
| container 插件 | 0.6.7，sha256 `34db2bed…6b85`（与索引一致） |
| Docker | 29.7.2 |

```bash
sha256sum kore-plugin-app-deploy/dist/app-deploy-0.4.3.tar.gz kore-plugin-container/dist/container-0.6.7.tar.gz
# 2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6  app-deploy-0.4.3.tar.gz
# 34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85  container-0.6.7.tar.gz
```

## 1. 起隔离实例（端口 18892）

- `ss -ltn | grep 18892`：部署前无监听（exit 1），端口空闲。
- 配置：`server.addr=127.0.0.1:18892`；`state/run/log` 指向 `.tmp/kore-appdeploy-e2e/`；`index_dir` 指向 `kore-plugins/index`；配置文件 0600。
- 管理员口令：`head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24`，仅写入 0600 的 `secret.env`，通过
  `printf '%s' "$PW" | kore/bin/kored admin-password --set --stdin --config …` 生成 pbkdf2 哈希；**全程未打印明文**。
  - 注意：`admin-password --set` 会把 `must_change_password` 强制写回 true；本隔离实例手工改回 false 以便直接调 API（仅改本实例 .tmp 配置）。
- 启动：`kore/bin/kored serve --config .tmp/kore-appdeploy-e2e/config.yaml`（作为后台 job，因环境变量
  `KORE_APP_DEPLOY_ROOT` / `KORE_APP_DEPLOY_STATE` 指向实例内 appdeploy 目录，避免写 /var/lib/kore）。
- `curl /-/healthz`：**HTTP 200**，`{"status":"ok",…}`；`ss -ltn` 显示 `127.0.0.1:18892` LISTEN。
- 登录：`POST /api/v1/auth/login` → **HTTP 200** `{"authenticated":true,"expires_at":"2026-12-08T23:39:27Z"}`，cookie 存 jar，未打印口令。
- 写操作需要 CSRF：从 cookie jar 取 `kore_csrf`，请求头 `X-Kore-CSRF`（首次不带时返回 401「CSRF 校验失败」）。

### 离线安装 + 启用

```bash
curl -b cookies.txt -H 'Content-Type: application/json' -H "X-Kore-CSRF: $CSRF" \
  -X POST http://127.0.0.1:18892/api/v1/store/install \
  --data-binary '{"id":"container","version":"0.6.7","package_path":"…/container-0.6.7.tar.gz"}'
```

| 动作 | 退出码 (HTTP) | 关键响应 |
|---|---|---|
| install container 0.6.7 | 200 | `state:succeeded`，`reload:reloaded`，`enabled:false` |
| install app-deploy 0.4.3 | 200 | `state:succeeded`，`reload:reloaded`，`enabled:false` |
| enable container | 200 | `enabled:true`，`granted_capabilities:["system:read","system:admin"]` |
| enable app-deploy | 200 | `enabled:true`，`granted_capabilities:["system:admin"]` |

`GET /api/v1/plugins` 中 app-deploy `state:ready`、container `state:stopped`（懒启动，均 enabled）。

调用入口：`POST /api/v1/invoke/{plugin}/{method}`，method 必须带域前缀（`app-deploy.deploy`），否则插件返回
`E_NOTFOUND 未知方法: templates`（已实测 404）。

## 2. 部署前基线

- `docker ps -a`：**32 个容器**（全部为原有 live-* / kore-pg-* / mysql 等，无 kore-app-*）。
- `ss -ltn`：18090 空闲；8080 已被占用；18892 为本实例。
- `docker images`：有 `nginx:1.27.5-alpine`，**没有 `nginx:alpine`**。

## 3. 受控真部署

`app-deploy.templates`（HTTP 200，9 个模板）：nginx-static 镜像 `nginx:alpine`，容器端口 80，默认宿主端口 18090，
`suggested_host_port=18090`（自动探测为可用）。

```bash
curl -b cookies.txt -H 'Content-Type: application/json' -H "X-Kore-CSRF: $CSRF" \
  -X POST http://127.0.0.1:18892/api/v1/invoke/app-deploy/app-deploy.deploy \
  --data-binary '{"template":"nginx-static","name":"kore-app-e2e-r22"}'
```

- 首次用 `kore-e2e-r22`：**HTTP 400 E_INVALID**「name 非法 … 必须以 kore-app- 开头」→ 改用 `kore-app-e2e-r22`
  （插件强制前缀；任务里给的 `kore-e2e-r22` 只是示例名，无法直接通过校验）。
- 正式部署：**HTTP 200，耗时 8s**，响应摘要：

```json
{"deployed":true,"id":"1c01e4852c638e45","template":"nginx-static","name":"kore-app-e2e-r22",
 "container_id":"ac6f3e638326e5761d6523d7d47b4c4c28fa25439888f67cf52a88a80005288b",
 "access_url":"http://127.0.0.1:18090/",
 "ports":[{"service":"web","container_port":80,"host_port":18090,"protocol":"tcp","access_url":"http://127.0.0.1:18090/"}],
 "containers":[{"service":"web","name":"kore-app-e2e-r22","id":"ac6f3e63…288b"}],
 "created_at":"2026-12-08T11:43:15Z"}
```

部署后核对（全部实测）：

| 核对项 | 结果 |
|---|---|
| `docker ps --filter name=kore-app-e2e-r22` | `kore-app-e2e-r22  nginx:alpine  Up …  127.0.0.1:18090->80/tcp` |
| 端口绑定 | `{"80/tcp":[{"HostIp":"127.0.0.1","HostPort":"18090"}]}` |
| 内存限额 | `HostConfig.Memory=134217728`（128 MiB） |
| 挂载 | bind `.tmp/kore-appdeploy-e2e/appdeploy/state/volumes/kore-app-e2e-r22/html` → `/usr/share/nginx/html` |
| 管理标签 | `kore.app-deploy.managed=true`、`deployment=1c01e4852c638e45`、`template=nginx-static` |
| `curl http://127.0.0.1:18090/` | **HTTP 200**，251 字节 |
| `ss -ltn \| grep 18090` | LISTEN 127.0.0.1:18090 |
| `app-deploy.list` | HTTP 200，count=1，status=running，access_url 同上，usage.mem_limit_bytes=134217728 |
| `app-deploy.jobs` | HTTP 200，`{"jobs":[],"count":0}`（deploy 为同步动作，不产生 artifact job） |

## 4. 故障/冲突面（只读或最小，不制造真实故障）

| 场景 | 命令 | 退出码 (HTTP) | 响应 |
|---|---|---|---|
| 重复部署同名 | deploy `{"template":"nginx-static","name":"kore-app-e2e-r22"}` | **409** | `E_CONFLICT 同名部署已存在: kore-app-e2e-r22（先 app-deploy.remove 再部署）` |
| remove 不带 confirm | remove `{"name":"kore-app-e2e-r22"}` | **400** | `E_INVALID remove 需要二次确认：请传 confirm:true 后重试` |

两次拒绝后容器仍在运行（`docker ps` 仍显示 Up），未产生新容器，未制造真实故障。

## 5. 受控删除

```bash
curl … -X POST http://127.0.0.1:18892/api/v1/invoke/app-deploy/app-deploy.remove \
  --data-binary '{"name":"kore-app-e2e-r22","confirm":true}'
```

- **HTTP 200**：`{"removed":true,"name":"kore-app-e2e-r22","containers":["kore-app-e2e-r22"]}`（未创建命名卷/网络，故无 volumes/network 字段）。
- `docker ps -a --filter name=kore-app-e2e-r22`：**0 个**容器（前后对照：部署前 0 → 部署后 1 → 删除后 0）。
- `ss -ltn | grep 18090`：**端口已释放**。
- `app-deploy.list`：`{"deployments":[],"count":0}`。
- 残留：bind 挂载目录 `appdeploy/state/volumes/kore-app-e2e-r22/` 保留（bind 数据目录按设计不随 remove 删除，防止用户静态文件丢失）；已在本轮清理中手工删除。

## 6. 清理与复核

| 复核项 | 命令 | 结果 |
|---|---|---|
| 停隔离实例 | `job_kill` 后台 job | `cancellation-requested` → stopped |
| 18892 | `ss -ltn \| grep 18892` / curl | **无监听**；curl HTTP 000 |
| 容器数/名字 | `docker ps -a` 与基线 diff | **32 个，名字集合与基线完全一致** |
| kore-e2e 残留容器 | `docker ps -a --filter name=kore-app-e2e-r22 -q \| wc -l` | 0 |
| kore-e2e 残留卷 | `docker volume ls --filter name=kore-app-e2e-r22 -q \| wc -l` | 0 |
| 本次拉取的镜像 | `docker rmi nginx:alpine` | exit 0，已 Untagged/Deleted（基线中不存在，恢复原状） |
| 主实例 | `curl http://127.0.0.1:8787/-/healthz` | **HTTP 200** |
| git status（kore） | `git -C kore status --short --untracked-files=no` | **空**（exit 0） |
| git status（app-deploy） | `git -C kore-plugin-app-deploy status --short --untracked-files=no` | **空**（exit 0） |
| 口令与 cookie | `rm -f secret.env cookies.txt` | 已删除，确认不存在 |

隔离实例的 config（仅哈希）/state/log 保留在 `.tmp/kore-appdeploy-e2e/` 作为审计痕迹，其中不含明文口令与会话 cookie。

## 7. 结论

- **deploy 真的成功**：容器 kore-app-e2e-r22 实际运行，127.0.0.1:18090 可访问（HTTP 200），内存限额 128 MiB、管理标签与 bind 挂载均正确，list 状态 running。
- **remove 真的成功**：容器已删、端口已释放、list 归零。
- **拒绝面正确**：同名重复部署 409、remove 缺 confirm 400，均不产生副作用。
- **清理彻底**：容器集合与基线一致、无残留卷、拉取镜像已删、18892 无监听、8787 正常、两个仓库 git 工作区干净。

## 8. 未验证项

- 其它模板的真实部署（wordpress / redis / postgres / node-app / python-app / php-site / mysql-phpmyadmin / uptime-kuma）。
- `upload` / `deployFromArtifact` / `upgrade` / `start` / `stop` / `logs` 的写动作与失败回滚路径（未制造 docker 故障、未注入 disk/timeout/kill）。
- 端口冲突顺延：本次 18090 恰好空闲，自动检测未实际触发顺延分支。
- 多容器模板（wordpress 等）的卷/网络清理。
- Web 页面上的实际点击（本验证走 HTTP API）。
