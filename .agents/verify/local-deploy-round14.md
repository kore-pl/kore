# kore-pl 本地部署 round14 验证报告

- 时间：2026-12-08 17:52–17:54 CST
- 工作区：`/home/pt/Work/GolandProjects/kore-pl`
- 结论：**embed 部署成功**；**插件安装按规则跳过**（凭据路径缺失，未猜口令）。未触发回滚。
- 说明：所有 `dsh-root` 调用的 stderr 均出现「审计日志 /home/pt/.local/state/dsh/root-exec.log 只读文件系统」警告，按授权不影响退出码，下文退出码均以命令自身返回码为准。

## 1. 只读预检

| # | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 1 | `git -C kore rev-parse --short HEAD` | 0 | `6bee7ce`（符合预期） |
| 2 | `git -C kore status -sb` | 0 | `## main...origin/main`，**无 tracked 改动**，仅既有 untracked 文件 |
| 3 | `dsh-root systemctl is-active kore` | 0 | `active` |
| 4 | `dsh-root systemctl show kore -p MainPID -p ExecStart` | 0 | `MainPID=3571072`；ExecStart=`/home/pt/Work/GolandProjects/kore-pl/kore/bin/kored serve --config /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local.yaml` |
| 5 | `curl http://127.0.0.1:8787/healthz` | 0 | `http=404` —— 该路径不是健康端点 |
| 6 | 代码核对 + `curl http://127.0.0.1:8787/-/healthz` | 0 | `kore/internal/core/httpapi/handlers.go:79` 注册 `GET /-/healthz`；返回 `http=200`，body 为 `{"status":"ok",...}` |
| 7 | `curl -s .../assets/container.js | grep -c "container.engine.install"` | grep=1（0 命中） | `count=0` —— 证明运行实例仍是 round7 旧 embed |
| 8 | `curl http://127.0.0.1:8787/api/v1/store/plugins`（未登录） | 0 | `http=401`，未尝试猜口令 |
| 9 | `test -f kore/data/initial-admin-credential` | 1 | `EXACT_CRED_ABSENT`；目录下仅存在 `initial-admin-credential.legacy`（33 字节，2026-11-25） |

预检同时核对源文件与前端产物：`kore/web/container.js` 与 `kore/web/dist/container.js` 均含 `container.engine.install`×4、`引擎状态与启停`×2、`生命周期`×0，说明新 embed 已就绪，只差二进制重新 embed。

## 2. 重建与替换

| # | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 10 | `cp -a kore/bin/kored kore/bin/kored.bak-round14` | 0 | 备份 sha256 `eb3caf1854389daabc3d86f41573179b576f3031269a30b2bf2f667dd1658c5a`（与原二进制一致）；位于 `bin/`，被 `.gitignore:6:/bin/` 忽略 |
| 11 | `GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-round14 make build BIN=./bin/kored.round14`（cwd=`kore`） | 0 | `[OK] 构建完成: ./bin/kored.round14`；大小 14721186 字节；sha256 `b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88`。GOCACHE 目录被 `.gitignore:19:.tmp/` 忽略 |
| 12 | `./bin/kored.round14 version` | 0 | `kored 0.1.16` / `协议 kore.plugin.v1` |
| 13 | `mv -f bin/kored.round14 bin/kored` | 0 | 原子替换；`bin/kored` sha256 = `b2365f42...6b88` |
| 14 | `dsh-root systemctl restart kore` | 0 | 仅审计日志只读警告 |
| 15 | 有界健康等待 `<=20x1s` `curl /-/healthz` | — | `try=1 http=000`（重启瞬间拒绝连接）→ `try=2 http=200`；`HEALTH_OK=1`（第 2 次即成功） |
| 16 | `dsh-root systemctl is-active kore` | 0 | `active` |
| 17 | `dsh-root systemctl show kore -p MainPID -p ExecStart` | 0 | `MainPID=658102`（旧 3571072 → 新 658102，已变化），ExecStart 路径不变 |

## 3. embed 与运行时回读

| # | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 18 | `curl /assets/container.js | grep -c "container.engine.install"` | grep=0 | `4`（>0，符合预期） |
| 19 | 同上 `grep -c "引擎状态与启停"` | grep=0 | `2`（>0，符合预期） |
| 20 | 同上 `grep -c "生命周期"` | grep=1（0 命中） | `0`（符合预期） |
| 21 | `dsh-root sha256sum /proc/658102/exe` | 0 | `b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88`，与 `bin/kored` **完全一致** |
| 22 | `./bin/kored version` | 0 | `kored 0.1.16` / `协议 kore.plugin.v1` |

本次 `container.js` 响应体 77043 字节；用后即删的临时文件 `/tmp/r14-container.js` 已 `rm -f` 清理（`TMP_CLEAN_RC=0`）。

## 4. 插件安装：跳过（未执行）

- 依据任务授权硬条件：「登录凭据只从 `kore/data/initial-admin-credential` 读取……若凭据不可用、API 拒绝或需要改主配置，立即跳过这一步并如实记录，不要强推」。
- 实测 `kore/data/initial-admin-credential` **不存在**，目录内只有 `initial-admin-credential.legacy`。按规则视为凭据不可用，**未读取 legacy 文件、未猜测口令、未调用登录或安装 API**。
- 未执行 `POST /api/v1/store/install`，因此也未执行后续 `GET store/plugins` 0.6.7 核对与 `invoke container.engine` 200 核对。
- 已确认前置素材齐备但未使用：`kore-plugin-container/dist/container-0.6.7.tar.gz`（2995568 字节，2026-12-08 17:32）存在；`kore-plugins/index/plugins.json:324` 有 `version: 0.6.7` 条目。若后续补齐指定凭据文件，可安全重试本步。

## 5. 回滚

未触发。替换后健康检查第 2 次即 200，故未执行 `mv bin/kored.bak-round14 bin/kored` 回滚分支。备份文件保留供需要时使用。

## 6. 收尾

- 无一次性脚本残留：workspace 内未创建任何 `*.sh` / 临时脚本；`find` 检查无 `*round14*.sh` / `*r14*.sh` / `tmp-r14*`。
- `git -C kore status -sb` 复核：**无 tracked 改动**；`bin/kored`、`bin/kored.bak-round14`、`.tmp/gocache-round14` 均被 gitignore；本文件为新增 untracked 报告，未提交。
- 最终健康：`healthz_http=200`，`systemctl is-active kore = active`。
- **G-29 运行态写边界声明**：本轮唯一改动的主实例运行态资产是用户明确授权更新的 `bin/kored`（原子替换 + 重启）；**未改** `.kore-local.yaml`、`.kore-local-state/`（state.db / plugins / ssl / backups）、`.kore-local-run/`；未起隔离实例、未做配置 workaround，故无回切需求。
- 未删除任何历史数据；未 force / 未改旧 tag；未卸载任何已装软件。

## 7. 未验证项

1. 插件安装及 `store/plugins` 中 container 版本 = 0.6.7（凭据路径缺失，按规则跳过）。
2. `invoke container.engine` 只读方法返回 200（依赖登录态，未验证）。
3. 浏览器 UI 实机视觉确认（本任务范围外，未执行截图/浏览器检查）。
4. 历史数据完整性未做专项审计（本次未执行任何删除或数据迁移操作）。
