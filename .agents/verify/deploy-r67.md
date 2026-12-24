# deploy-r67 — 本地部署 site P1 到 8787（验证报告）

- 执行 worker：`deploy-r67`（team task `task-382`）
- 时间：2026-11-29 19:44 ~ 19:52 CST（Asia/Shanghai）
- 目标：把 site P1 的「建站配置已保存·未生效」状态 + 无 nginx 三选一引导条在 8787 界面上可见
- 结论：**部署成功，全部回归项通过，未回滚**。仅落本证据文件，**未做任何 git 操作**（HEAD 仍为 `32be93b682140b2c846677cacae306ecfede827e`，未 add/commit/push/tag）。

## 0. 边界遵守

- 只动 8787 运行态：`kore/bin/kored` 二进制、systemd **系统**服务 `kore`、site 插件目录、日志/运行目录。
- 未碰 git（不加/不提交/不 push/不打 tag，HEAD/分支/暂存区未变）；未碰发版 worker 的 `release-r67.md`。
- 未改 `.kore-local-*` 配置文件内容：`.kore-local.yaml` mtime 前后均 `2026-11-25 20:15:44.752489766`（size 1734，未变）；`.kore-local-index`/`.kore-local-log`/`.kore-local-state` mtime 均前后一致；`.kore-local-run` mtime 变化属服务重启重建 socket/pid 的正常现象。未碰宿主 `/etc`、未联网业务、未装包。
- 说明：任务卡写 `systemctl --user restart kore`，实际 8787 由**系统**服务 `/etc/systemd/system/kore.service`（User=root，ExecStart=`kore/bin/kored serve --config kore/.kore-local.yaml`）提供；`systemctl --user` 在沙箱内无法连 bus，故按 RUNBOOK 用 `systemctl restart kore`（经 dsh-root）。

## 1. 部署前基线（只读）

| 项 | 值 |
|---|---|
| git HEAD（`kore/`） | `32be93b682140b2c846677cacae306ecfede827e`（=任务目标） |
| 当前 kored 版本 | `kored 0.1.8`（`kore/bin/kored version`） |
| 旧二进制 sha256 | `bafb9805f461c5c49decfb5bb9a95dd2da5ee904c42c3bfbc98001070e76c857`（size 13484194） |
| systemd 服务 | ActiveState=active, MainPID=1894909, Start=2026-11-29 14:45:25 CST |
| healthz | `curl http://127.0.0.1:8787/-/healthz` → 200 `{"status":"ok"}`（注意 `/healthz` 是 404，正确路径为 `/-/healthz`） |
| 登录页 | `curl http://127.0.0.1:8787/` → 200 |
| live sites.js sha | `02d28ba7bfe1d52629a49c83e1b301b784bedff852f467616abc718821289b0c`（size 63905，**旧版无 P1 文案**） |
| live site-edit.js sha | `99e7522fb6f10f98c95ab1c97a5aefb23b78224b3fe4d303d4c48cda81547b2b`（size 39706，旧版） |
| sshguard.js / monitor.js live sha | `0eef0620...` / `bea86e77...`（均与各自 web/dist 一致，OK） |
| 已装 site 插件 | `current -> 0.8.3`（info.json version 0.8.3）；0.9.0 尚未安装 |
| 8787 占用 | `ss -ltnp` 无到 :8787 的活动连接；无升级进行中标记（无 upgrade-result.json、.staging 空）→ 无人使用，可部署 |

P1 文案在旧二进制中的字节检查（python 权威）：`复制安装命令` MISSING、`连接已检测容器` MISSING、`仅保存配置` FOUND、`配置已保存 · 未生效` MISSING。

## 2. 部署步骤（命令 + 退出码 + 关键输出）

### 2.1 从 HEAD 重建 kored 0.1.9（隔离 cache）

- 第一次尝试（默认 GOMODCACHE）失败：
  `GOCACHE=.../.gocache-r67 GOPROXY=off go build ...` → exit 1，
  报错 `go: downloading go.etcd.io/bbolt v1.5.0` + `internal/core/store/alerts.go:9:2: open /home/pt/go/pkg/mod/cache/download/go.etcd.io/bbolt/@v/v1.5.0.lock: read-only file system`。
  原因：默认 GOMODCACHE `/home/pt/go/pkg/mod` 在 bwrap 沙箱内只读。改用隔离可写 `.gomodcache-pyext`（已含 bbolt v1.5.0）。
- 成功命令（exit 0）：
  ```
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.gocache-r67 \
  GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.gomodcache-pyext \
  GOPROXY=off GOFLAGS="" CGO_ENABLED=0 GOAMD64=v1 \
  go build -trimpath -buildvcs=false \
    -ldflags="-s -w -X main.version=0.1.9" -o ./bin/kored.r67-new ./cmd/kored
  ```
  输出：`kored 0.1.9` / `协议 kore.plugin.v1`；sha256 `7e67fd54ef0ca927c560fe3d31e4131ff1a7eca77a76fe40a105c3eacab6b8ae`，size 13492386。
  新二进制字节检查：四个 P1 串（复制安装命令／连接已检测容器／仅保存配置／配置已保存 · 未生效）**全部 FOUND**。
- 旧二进制备份：`cp -p kore/bin/kored kore/.tmp/dsh-r67-backup/kored-pre-r67.bin`（`.tmp/` 为 gitignore 路径），sha 与基线一致 `bafb9805...`（回滚点）。

### 2.2 安装 site 0.9.0 插件（离线、保留旧版）

- 前置勘察：site 插件包 `kore-plugin-site/dist/site-0.9.0.tar.gz` sha `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`（2959443B，与任务卡一致）；info.json version=0.9.0、requires_kore `>=0.1.1 <0.2.0`（兼容 0.1.9）、requires_root=true。安装目录 `.kore-local-state/plugins/site/` 属主 kore-site:kore-site 700，需 root 写。RUNBOOK §6.1.1：`kored install --package` 与 serve 争用同一 state.db，须先停服。
- 停服：`dsh-root systemctl stop kore` → exit 0；确认 ActiveState=inactive/dead、MainPID=0、`curl` healthz HTTP=000 exit 7。
- 安装（root、与 serve 同一个 --config）：
  ```
  dsh-root --shell "cd .../kore && ./bin/kored install \
    --package /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site/dist/site-0.9.0.tar.gz \
    --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml"
  ```
  输出 `installed site 0.9.0`，INSTALL_EXIT=0（安装器对相对路径归一化的 WARN 属正常）。验证：`current -> 0.9.0`、新目录 0.9.0（root:root，19:50）、current/info.json version=0.9.0。旧版目录 0.8.3（及更早各版本）保留可回滚；config.json（插件父目录）未受影响。

### 2.3 替换二进制

- `install -m 755 ./bin/kored.r67-new ./bin/kored` → exit 0。
- 验证 `./bin/kored version` → `kored 0.1.9`；`sha256(./bin/kored)=7e67fd54...`（=新构建）。mode=755 size=13492386 mtime 2026-11-29 19:50:31。

### 2.4 重启服务

- `dsh-root systemctl restart kore` → exit 0。
- healthz 轮询：第 1 次 HTTP=000（启动中），第 2 次 HTTP=200 `{"status":"ok"}`。
- 服务状态：ActiveState=active, SubState=running, MainPID=1127046, Start=2026-11-29 19:50:58 CST（旧 PID 1894909 → 新 1127046）。

## 3. 部署后验证 / 回归（全部通过）

| 检查项 | 部署前 | 部署后 | 结果 |
|---|---|---|---|
| healthz `/-/healthz` | 200 | 200 `{"status":"ok"}` | ✅ |
| 登录页 `/` | 200 | 200 | ✅ |
| kored version | 0.1.8 | **0.1.9** | ✅ |
| systemd MainPID | 1894909 | 1127046（新实例） | ✅ |
| site 插件 current | 0.8.3 | **0.9.0** | ✅ |
| live sites.js sha vs web/dist | 不匹配（旧） | `db36afa7...` == `web/dist/sites.js` `db36afa7...`（size 70578） | ✅ MATCH |
| live site-edit.js sha vs web/dist | 不匹配（旧） | `44c997c2...` == `web/dist/site-edit.js` `44c997c2...`（size 41436） | ✅ MATCH |
| live sshguard.js sha vs web/dist | 一致 | `0eef0620...` == dist | ✅ MATCH |
| live monitor.js sha vs web/dist | 一致 | `bea86e77...` == dist | ✅ MATCH |
| 已装插件列表 | 24 个插件目录 | 24 个插件目录（app-deploy/backup/container/cron/db-mysql/db-postgres/discover/dns/echo/file/firewall/integrity/logs/monitor/process/redis/runtime-node/php/python/site/ssh-guard/ssl/terminal/waf 均仍在） | ✅ 未丢 |
| `.kore-local.yaml` 内容/mtime | 2026-11-25 20:15:44 | 2026-11-25 20:15:44（未变） | ✅ |
| git HEAD / 暂存区 | 32be93b / 他人改动 | 32be93b / 他人改动（我未改） | ✅ |

### 可见性（live JS 关键字，grep 计数）

- `sites.js`（新版已上线）：`saved_not_applied` ×3、`配置已保存 · 未生效` ×2、`复制安装命令` ×2、`连接已检测容器` ×4、`仅保存配置` ×4；live 代码中可见三选一按钮构造：
  `el('button','btn btn-primary','复制安装命令')` /
  `el('button','btn', name ? '连接已检测容器 · '+name : '连接已检测容器')` /
  `el('button','btn btn-ghost','仅保存配置')`，并有 `nginx_install_command` / `nginx_container` 读取后端返回。
- `site-edit.js`（新版已上线）：`pending ? '配置已保存·未生效' : '已生效'`、`status==='saved_not_applied'||applied===false`、`配置已保存，但尚未生效：…本机没有可用的 nginx…`。

即 P1 目标文案「建站配置已保存·未生效」状态 + 无 nginx 三选一引导条已在 8787 前端资源中可见。

## 4. 临时资产收尾

- 已删除本次生成的 staging 二进制 `kore/bin/kored.r67-new`（与部署的 bin/kored 字节一致）与构建缓存 `/.gocache-r67`（126M）。
- 保留回滚资产：`kore/.tmp/dsh-r67-backup/kored-pre-r67.bin`（旧 0.1.8 二进制，gitignore 路径，供回滚）；site 插件旧版目录 0.8.3 保留在插件目录内。
- 使用过的隔离 module cache `.gomodcache-pyext` 为工作区既有目录（我复用了它，未新建，未清理）。

## 5. 回滚指引（如需）

1. `install -m 755 kore/.tmp/dsh-r67-backup/kored-pre-r67.bin kore/bin/kored`
2. 停服后以 root 重新 `kored install --package .../site-0.8.3.tar.gz --config kore/.kore-local.yaml`（或把 `current` 符号链回 0.8.3）
3. `dsh-root systemctl restart kore`，确认 `/-/healthz` 200。
