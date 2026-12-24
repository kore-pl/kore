# 本地 kore 实例插件安装验证 — container 0.6.7（Round 20）

- 时间：2026-12-08（Asia/Shanghai）
- 执行者：local-plugin-r20（子 agent）
- 授权：用户 G-29 例外，仅为看变化更新本地 kore 实例
- 目标：127.0.0.1:8787；HEAD `53e34a5`（embed 已含 `container.engine.install` 入口）
- 边界：只走公开 HTTP API；未手工编辑 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`；未重启服务；未替换 `bin/kored`；未改代码/文档；未 force/push/tag；未留临时脚本。

## 结论

**成功**。container 由 0.6.1 升级到 0.6.7（`state=succeeded`、`reload=restarted`），API enable 返回 `enabled=true`，store 显示 0.6.7 且 sha256 与索引一致，只读 `container.engine` invoke 返回 200，`/-/healthz` 仍 200，tracked 改动 0 行。

## 与交接背景的偏差（如实记录，不改写为成功）

- 背景称「store 里 container 仍是 0.6.6」；实测 `GET /api/v1/plugins` 的**已安装**版本是 **0.6.1**（`latest_version=0.6.7`、`update_available=true`），安装响应 `previous_version=0.6.1`。
- `GET /api/v1/store/plugins` 返回的是**已验签索引条目**（0.6.7），不等于已安装版本；两者须分别用 store/plugins 与 /plugins 判读。
- 背景称 `data/initial-admin-credential` 不存在；实测只有 `data/initial-admin-credential.legacy`（0600、33 B）。本轮只 `ls -l`，未 cat、未回显、未改该文件。
- `container.engine` 的 200 响应里 `available=false` / `error_code=need_root`（无权访问 Docker socket）。这属于插件业务结果，非 HTTP 失败；本次只验证了只读方法可调用，未验证引擎管理能力本身。

## 1. 只读预检（命令 / 退出码 / 关键输出）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` | 0 | `200` |
| `curl ... /api/v1/store/plugins`（未带 cookie） | 0 | `401`，`E_UNAUTHORIZED` |
| `ls -l kore/data/initial-admin-credential.legacy`（仅 ls） | 0 | `-rw------- 1 pt pt 33 ...`（未读内容） |
| `sha256sum kore-plugin-container/dist/container-0.6.7.tar.gz` | 0 | `34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85`，size 2995568 |
| 解析 `kore-plugins/index/plugins.json` 的 container 条目 | 0 | `version=0.6.7`、`size_bytes=2995568`、`sha256` 与上值逐字相同 |
| `curl /api/v1/system/info`（登录前） | 0 | `401`；登录后复测 `200`，`paths.index_dir=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index`，与配置一致 |
| `git rev-parse --short HEAD` + 基线 `git status --short --untracked-files=no` | 0 | `53e34a5`；0 行 tracked 改动 |

预检结论：healthz 200、未登录 store 401、凭据文件存在且权限 0600、dist 摘要与索引逐字一致、index_dir 正确 → 允许继续。

## 2. 登录（一次性 bash）

- 凭据在**单次 bash 调用**内用 shell 变量解析（口令占位 `[REDACTED]`）：legacy 单行格式；账号标识符由默认管理员账号给出。全程未打印、未写入日志、未写盘。
- `POST /api/v1/auth/login`，cookie jar：`kore/.tmp/r20-cookies.txt`（`0600`，`.tmp/` 已 gitignore）。
- 回显仅：`login_http=200 authenticated=true curl_exit=0 cookie_mode=600`；工具层 exit code = 0。**未回显任何凭据 / cookie / token 值**。
- 登录未失败，故无需执行失败分支（删除 cookie + 如实报告原文）。

## 3. 安装

- 命令：`POST /api/v1/store/install`，body 显式 `id=container`、`version=0.6.7`、`package_path=/home/pt/Work/GolandProjects/kore-pl/kore-plugin-container/dist/container-0.6.7.tar.gz`（无 `force`、无 `download`），带 cookie + `X-Kore-CSRF` 双提交头。
- 退出码：curl 0；工具层 0。HTTP **200**。
- 关键输出：`state=succeeded`、`version=0.6.7`、`previous_version=0.6.1`、`reload=restarted`、`enabled=true`、`message=已从 v0.6.1 升级到 v0.6.7`、`stale_versions` 列出 7 个保留回滚点。
- 无 `E_*` 错误码，sha256 由后端按已验签索引自校通过。

## 4. enable / 版本 / 只读调用

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `POST /api/v1/plugins/container/enable` | 0 | HTTP `200`；`version=0.6.7`、`enabled=true`、`update_available=false`、`desired=enabled` |
| `GET /api/v1/store/plugins` | 0 | HTTP `200`；container `version=0.6.7`、`sha256=34db2bed...46b85` |
| `POST /api/v1/invoke/container/container.engine`（只读方法，`{}`） | 0 | HTTP `200`；返回 `available=false`、`cli_version=29.7.2`、`error_code=need_root`（未点任何写 / 安装动作） |

## 5. 收尾

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `rm -f kore/.tmp/r20-cookies.txt` + `test -e` | 0 | `rm_exit=0`、`cookie_exists=NO` |
| `curl /-/healthz` | 0 | `200` |
| `git status --short --untracked-files=no` | 0 | `tracked_change_lines=0`（无 tracked 改动） |
| 临时探测文件残留检查 | 0 | 无残留 |

## 未验证 / 限制

- `container.engine` 只证明只读端点 200 可调；Docker socket 无权限（`need_root`），引擎管理能力未做功能验收。
- 交接背景中的「0.6.6」基线未经本轮证实（实测 0.6.1），已按实测记录。
- legacy 凭据文件按约束保留原位，未被消费或删除。
- 本报告未提交（untracked），未做任何 commit / push / tag。
