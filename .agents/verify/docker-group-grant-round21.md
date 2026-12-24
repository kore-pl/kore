# Docker 组授权验证（round 21）

- 日期：2026-12-08（Asia/Shanghai）
- 主机：本机 kore-pl 开发/运行环境
- 执行者：docker-group-grant（子 agent）
- 结论：**成功**。container.engine 由 `available=false / error_code=need_root` 变为 `available=true`（引擎 29.7.2），container.list 只读调用 200。

## 1. 预检（只读）

| 检查 | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 插件用户 | `dsh-root id kore-container` | 0 | `uid=965(kore-container) gid=954(kore-container) groups=954(kore-container),971(kore)`（无 docker） |
| socket 权限 | `dsh-root stat -c "%U:%G %a" /var/run/docker.sock` | 0 | `root:docker 660` |
| 服务状态 | `dsh-root systemctl is-active kore` | 0 | `active` |
| MainPID（前） | `dsh-root systemctl show -p MainPID --value kore` | 0 | `658102` |
| 健康检查 | `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` | 0 | `200` |

> 备注：`dsh-root` 报告无法写审计日志 `~/.local/state/dsh/root-exec.log`（只读文件系统）；命令本身均正常执行并透传退出码。

## 2. 最小授权（仅追加，未删除任何组）

```
dsh-root usermod -aG docker kore-container    # 退出码 0
dsh-root id kore-container
```

授权后：

```
uid=965(kore-container) gid=954(kore-container) groups=954(kore-container),973(docker),971(kore)
```

`getent group docker` → `docker:x:973:pt,kore-container`（原有成员 pt 保留）。仅新增 docker 组，未移除 kore-container / kore 组。

## 3. 重启服务使组生效

```
dsh-root systemctl restart kore    # 退出码 0
```

- MainPID：`658102` → `1827289`
- 有界重试（≤20 × 1s）：attempt 1 = `000`，attempt 2 = `200`，第 2 次即恢复���
- `systemctl is-active kore` → `active`（退出码 0）。
- 最终 healthz：`200`。

## 4. 功能验证（一次性 shell，凭据不回显）

在单次 bash 调用内创建临时目录（trap 清理），用 `data/initial-admin-credential.legacy` 登录后调用；凭据只经环境变量传入，未打印。

- `POST /api/v1/auth/login` → **HTTP 200**（响应仅 `authenticated`、`expires_at`）。
- 带会话 cookie + 双提交 CSRF（`kore_csrf` cookie → `X-Kore-CSRF` 头）：

| 调用 | HTTP | 关键字段 |
|---|---|---|
| `POST /api/v1/invoke/container/container.engine`（body `{}`） | **200** | `available=true`、`engine_version=29.7.2`、`cli_version=29.7.2`、`api_version=1.55`、`rootless=false`、`unit=docker`、`active=true`、`enabled=true`、`containers=34`、`images=265`、`config_path=/etc/docker/daemon.json`；**无 error_code** |
| `POST /api/v1/invoke/container/container.list`（body `{}`） | **200** | `count=27`、`containers` 列表长度 27、`all` 字段存在 |

说明：首次不带 CSRF 头时 invoke 返回 401（鉴权中间件要求会话 + CSRF 双提交），补齐后 200；与权限无关。

## 5. 收尾

- 临时目录 / cookie 文件：已在同一调用内删除（trap），复查无 `.tmp-verify.*` 残留。
- `curl /-/healthz` → `200`。
- `git status --short --untracked-files=no` → 空（退出码 0）。
- 本报告不提交（untracked）。

## 6. 回滚

```
dsh-root gpasswd -d kore-container docker && dsh-root systemctl restart kore
```

回滚后应复核 `dsh-root id kore-container` 不再含 docker，且 container.engine 恢复 `need_root`。

## 7. 未验证项与风险

- 未验证重启/重登之后的长期行为：组成员关系持久，但插件进程需重启（或重新登录）才会带上新组；已通过 restart 验证当前实例。
- docker 组等价于 root 权限（docker.sock 可挂载宿主文件系统），这是 docker 的固有安全模型；本次按“kore 应有最高权限”的定位执行，仅授予 docker 组这一最小必要权限。
- 未执行任何写操作类容器动作（仅 container.engine / container.list 只读方法）。
