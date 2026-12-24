# R20 真机 E2E：一键部署链路 templates / deploy / remove

日期：2026-11-24 18:04–18:06（Asia/Shanghai）｜Owner：`r20-e2e-deploy`（🔵 美团味）｜任务：验证第 11 轮接的一键部署链路真实可调

## 0. 结论先行

**真机 E2E 全绿，无一项 FAIL。** Docker 服务端 v29.7.2 可用，本轮走真部署路径：隔离实例内真实登录 → 装 `app-deploy@0.3.3` → `templates` 返回 4 个模板 → `deploy` 真拉起 nginx 容器（`f3a94f...`）→ `list` 记录出现 → `remove {name,confirm:true}` 真删容器 → `list` 归零 → 不存在的名字回结构化 `E_NOTFOUND`。**测完已彻底清理**：API remove + trap 兜底 + 手工复核三重确认，容器/卷零残留、隔离实例已停、脚本/口令/工作目录全删。主实例 8787 全程只读。

> ▎[🔵 美团味] 做难而正确的事——真容器拉起、真删除、真复核，空口完成是 3.25。清理不彻底不算闭环，G-29/G-30 是底线不是选项。

## 1. 开工前必读（已读，逐条对齐）

| 材料 | 关键口径 | 本轮落实 |
| --- | --- | --- |
| AGENTS G-29 | 运行态写边界；测不同必须起隔离实例（独立 config + state/run/log 落 /tmp） | 归档 HEAD → `/tmp/kore-e2e-deploy-18884` 独立构建 + 独立 config/state/run/log + 端口 18884，8787 零触碰 |
| AGENTS G-30 | `.agents/verify/` 不得出现明文口令，占位仅 `***` | 口令只在内存变量与隔离 seed.yaml；本报告与证据日志均 `PASSWORD=***`；seed 已随工作目录删除 |
| RUNBOOK §1/§8 | 公钥两副本一致、索引重签流程、隔离实例构建方式 | 复用 §8 隔离思路（mktemp 工作目录 + admin-password + healthz 就绪），未改主配置/未重签索引 |
| r19-shots2 CSRF 经验 | 写请求（install/enable/invoke）必须带 `X-Kore-CSRF`，值取 `kore_csrf` cookie | install/enable/templates/deploy/remove/list 全部带双提交头，无一 401 |
| r19-apptemplate 契约纠正 | deploy 字段是 `template`（非 `template_id`）；remove 只认 `name`+`confirm:true` | 按 `template` 字段调用返回 DeployResult（无"未知字段"）；remove 用 `{name,confirm:true}` 删容器成功 |

**契约源码再核对**（`../kore-plugin-app-deploy/internal/apop/types.go`）：`deployParams{Template string json:"template", Name, Ports, Env, Volumes}`（:174-180）、`removeParams{Name, Confirm bool json:"confirm"}`（:198-201）；`call.go` 的 `businessVerb` 只接受 `app-deploy.<verb>` 域前缀。模板 id 来自 `templates.go`：`nginx-static` / `wordpress` / `redis` / `postgres`。

## 2. E2E 清单逐条证据（命令 + 退出码 + JSON；口令 ***）

环境口径：HEAD `bc9b237f0a71aa079889de213177f43a2085b8ae`；`git archive HEAD | tar -x` exit=0；`make web-dist` exit=0；`CGO_ENABLED=0 GOAMD64=v1 GOWORK=off go build -trimpath -buildvcs=false -ldflags '-s -w'` exit=0；隔离二进制 sha256 `5e6012c54b802847f7d9d2759eac32d255e2d84e7ac39286881ef035aabd4763`（11190434 B，独立产物，与 8787 主二进制不同源）。完整原始日志留存于执行机 `/tmp/e2e-deploy-evidence.log`（80 行，含每条命令打印）。

| # | 命令 | 预期 | 实际（退出码 + JSON） | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/v1/auth/login {"password":"***"}` + cookie 取 `kore_csrf` | 200 authenticated、拿到 CSRF | `HTTP 200 {"authenticated":true,"expires_at":"2026-11-24T12:04:43Z"}`；`kore_csrf present=yes` | PASS |
| 2 | `POST /api/v1/invoke/app-deploy/app-deploy.templates {}`（带 `X-Kore-CSRF`） | `{templates:[...],count}`，列出 id/name/要求 | `HTTP 200 {"templates":[…4 项…],"count":4}`；id/name/内存/端口/必填配置齐全：`nginx-static`(24MiB,HTTP18090,无必填) / `wordpress`(768MiB,HTTP18091,MySQL 口令留空自动生成) / `redis`(32MiB,16379) / `postgres`(128MiB,15432,POSTGRES_PASSWORD 必填) | PASS |
| 3a | `POST …app-deploy.deploy {"template":"nginx-static","name":"kore-app-e2etest","ports":[],"env":{},"volumes":[]}` | DeployResult、真起容器 | `HTTP 200 {"deployed":true,"id":"b1426f57e5d71f86","template":"nginx-static","name":"kore-app-e2etest","container_id":"f3a94fd2329bf784528555a4fbc640c95e2af671a4ffaa3fb7ab8489fcdbb791","access_url":"http://127.0.0.1:18090/","ports":[…],"created_at":"2026-11-24T10:04:43Z"}` | PASS |
| 3b | `app-deploy.list {}`（部署后） | 记录出现、status running | `HTTP 200 {"deployments":[{…"id":"b1426f57e5d71f86"…"status":"running"…}],"count":1}`；`docker ps -a --filter name=kore-app-e2etest` → `kore-app-e2etest Up Less than a second`（真容器） | PASS |
| 3c | `app-deploy.remove {"name":"kore-app-e2etest","confirm":true}` | `removed:true`、删容器+卷 | `HTTP 200 {"removed":true,"name":"kore-app-e2etest","containers":["kore-app-e2etest"]}` | PASS |
| 3d | `app-deploy.list {}`（移除后） | 记录消失 | `HTTP 200 {"deployments":[],"count":0}` | PASS |
| 4 | `app-deploy.remove {"name":"kore-app-no-such-app","confirm":true}` | 结构化错误（非崩溃） | `HTTP 404 {"code":"E_NOTFOUND","message":"部署不存在: kore-app-no-such-app","detail":""}` | PASS（优雅降级示例） |
| 5 | 契约字段验证 | deploy 用 `template`、remove 用 `name+confirm:true`，后端不报未知字段 | 3a 用 `template` 得 DeployResult（deployed:true）；3c 用 `{name,confirm:true}` 得 removed:true；全程无 `unknown field` 类 E_INVALID | PASS |

前置（同链路，均 HTTP 200）：`store/install {id:app-deploy,version:0.3.3,package_path:<本地dist>,force:true}` → `{"state":"succeeded","message":"安装完成","reload":"reloaded"}`；`plugins/app-deploy/enable` → `{"enabled":true,"desired":"enabled"}`；dist sha256 `3253c1a72a9ec098f985e97f8b8a3d128508f5dc328e4b6fcd9f212c55bbcb39` 与索引一致。Docker 服务端 `29.7.2` 可用，镜像 `nginx:alpine` 本地已存在，故走真部署而非环境降级。

## 3. FAIL 归因

**无 FAIL。** 全部 5 项判定 PASS（含一项结构化错误降级示例），无需归因前端契约错 / 后端 / 环境三类失败。

## 4. 清理彻底性（G-07 证据）

三重清理与复核，逐级贴输出：

1. **API 清理**：3c 的 `remove` 已返回 `removed:true`（容器内 list 归零、容器被删）；trap 再补一次 remove 返回 `E_NOTFOUND`（证明已无部署）。
2. **trap 兜底**：脚本 `trap cleanup EXIT` 执行 `docker rm -f` / `docker volume rm`（按 `name=kore-app-e2etest` 过滤）+ `kill kored 2192311`，并打印终态：
   ```text
   [cleanup] final docker containers matching kore-app-e2etest:   （空）
   [cleanup] final docker volumes matching kore-app-e2etest:      （空）
   [cleanup] kored pid=2192311 killed
   [cleanup] removed /tmp/kore-e2e-deploy-18884 and script
   ```
3. **手工复核**（清理后独立只读命令）：`curl 18884/-/healthz` → `HTTP 000`（实例已停）；`pgrep -af kore-e2e-deploy` → 无残留 kored；`docker ps -a --filter name=kore-app-e2etest` / `docker volume ls --filter name=kore-app-e2etest` → 均空；`ls /tmp/kore-e2e-deploy-18884` 与 `/tmp/e2e-deploy-run.sh` → 均 `removed`。

**残留：容器 0 / 卷 0 / 隔离实例 0 / 临时脚本与口令 0。**

## 5. 合规声明

- **G-29**：本轮**未改动主实例任何运行态配置**。8787 healthz 复核 `HTTP 200`，主进程仍 `2128919 …/kore/bin/kored serve --config …/.kore-local.yaml`（未重启、未改配置、未覆盖二进制）；新证据全部来自 `/tmp/kore-e2e-deploy-18884` 隔离实例，端口 18884 与并行轨道（18879/18880 等）不冲突。无 workaround（无需使用）。
- **G-30**：报告及全部证据以 `***` 表示口令；明文仅存在于隔离实例内存变量与随工作目录删除的 seed.yaml，未进入任何入库文件。
- **写域**：仅新增本报告 `.agents/verify/e2e-deploy-write.md`；未改源码/配置/主实例/git（复核 `git status --short` 输出为空，本报告落盘后仅该文件为新增）。
- **横向交流**：端口 18884 独立；与 r20-e2edb / r20-e2e-system / r20-e2e-content 并行无端口/写域冲突。

## 6. 已证明 / 未证明

- **已证明**：templates 读通且结构正确（count=4，含人话要求）；deploy 用 `template` 字段真拉起容器并返回 DeployResult；list 记录闭环出现/消失；remove 用 `name+confirm:true` 真删容器；不存在名字回结构化 E_NOTFOUND；全程无"未知字段"错误；Docker 可用时真部署路径端到端打通；清理零残留。
- **未证明（如实列出，非缺陷）**：`wordpress` / `postgres` 多容器模板未逐一真部署（选轻量 `nginx-static` 已覆盖 deploy→remove 主链路，避免拉 mysql/postgres 增加清理面）；env 必填校验分支（如 postgres 缺 POSTGRES_PASSWORD）未单独触发；`volumes` 覆盖参数未传（走模板默认）；Docker 不可用时的 `E_UNSUPPORTED` 降级分支本轮未走（本机 Docker 可用，按任务口径直接真部署）。
- **横向交流补充（来自 `r20-e2e-content`，非本轮亲测，标注来源不冒充已验）**：索引 `site@0.4.4` 的 dist 二进制不含 `setPHP`/`getPHP`/`unsetPHP`（`strings` 命中 0），这三方法在 site 仓 `65e3293`（v0.6.0）才引入，索引版本滞后。对**本轮 deploy 主链路无直接影响**——`app-deploy` 是独立插件，`nginx-static` 纯静态模板不调用 `site.setPHP`；但若产品完整用户旅程存在「部署 wordpress 模板 → 接 site 建站向导 setPHP 联动」的串联，用索引 0.4.4 会 `E_NOTFOUND`。属前端接线/索引版本滞后的潜在风险，已回告 content 轨道在自己的内容 E2E 中重点标注，供 lead 全局判断。
