# 0014 · 本机 kore 卸载清理（宿主机，VM 不在写域）

> 状态: 完成（本机卸载 + 验证通过；VM 异常见 §7，非本任务造成） · 里程碑: R23 · 角色: implementer（uninstall-local-kore）
> 写域: 仅本机 systemd `kore.service` + enable 软链、`kore-*` 用户/组、任务列出的运行态资产、`/home/pt` 权限回滚；未碰 VM / libvirt / qemu、源码、`.git`、他人未提交改动。未提交 / push / `git add`。
> 证据目录: `evidence/`（45 条，每条一个 `.cmd` + `.log` + `.exit`，编号 01–45）。
> 时间 / 授权: 2026-12-12 16:06–16:13 +0800；用户本轮明确指示「本机的帮我卸载清理了，以后都在虚拟机去做」，审批策略 never ask，未再询问。

## 1. 执行摘要

本机 kore 系统级实例已完全卸载：服务停止、unit 文件与 enable 软链删除、8787 端口不通、无 `kored` 进程、19 个 `kore-*` 用户与 20 个 `kore*` 组清零、`/home/pt` 权限从 0751 回滚到 0750、授权运行态数据全部删除。源码仓库与所有他人未提交改动原样保留，`web/shell.js` 两行改动与开工前基线**逐字节一致**。

## 2. 删除清单与大小（root 视角 `du -sh`，证据 28 / 30）

| 路径（均在 `kore/` 仓库根下） | 大小 | 删除后复核（证据 31） |
| --- | --- | --- |
| `data/`（state.db、state.lock、plugins、ssl、backups、plugin-data、credentials、nginx-conf.d、tmp、initial-admin-credential.legacy、changes.jsonl） | 438M | GONE |
| `bin/`（`kored` 等） | 259M | GONE |
| `config/`（`config.yaml`，含管理员口令哈希） | 8.0K | GONE |
| `run/`（socket） | 8.0K | GONE |
| `logs/` | 192K | GONE |
| `.kore-local.yaml` | 4.0K | GONE |

删除前 `git ls-files data config bin run logs .kore-local.yaml` = **0 行**（证据 03 / 26），均为未跟踪运行态资产；删后 `git status --short` 中不再出现这些路径（证据 43）。命令：`dsh-root --shell 'rm -rf -- <上述六个绝对路径>'`，exit **0**。

非 root 视角 `du` 曾报 `data/plugin-data/*` 与 `data/plugins/*` 的 Permission denied（证据 10，exit 1），原因是这些目录属已删除的 `kore-*` 系统用户；因此删除与大小复核均走 `dsh-root`。

## 3. 宿主变更回滚

`data/changes.jsonl` 记录的授权可逆动作 `chmod o+x /home/pt`（0750→0751）已回滚：`dsh-root chmod o-x /home/pt` exit **0**（证据 24），`stat -c '%a'` = **750**（证据 25 / 38）。

## 4. 用户 / 组 / 服务清理

- 19 个 `kore-*` 系统用户：`userdel` 全部 exit 0（证据 22），无残留家目录 / 邮件目录（均为 `/nonexistent`，证据 21）。
- 20 个 `kore*` 组：`userdel` 自动移除 19 个私有组，剩余共享组 `kore`（成员仅为上述 19 个用户）经 `groupdel kore` exit 0 删除；删除前已核对成员无其它非 kore 用户，无 SKIP（证据 12 / 23）。
- 服务：`bash scripts/install.sh --remove` 官方入口。首次调用因脚本默认 `/opt/kore/bin/kored` 不可执行 exit **1**（证据 15，未做任何变更）；按脚本 `--bin` 参数传入本实例真实路径后 exit **0**（证据 16），输出 `[OK] 已停止 kore` / `[OK] 已删除 /etc/systemd/system/kore.service 并 daemon-reload`。
- enable 软链官方脚本未覆盖：确认悬空后 `systemctl disable kore.service` exit 0、`daemon-reload` exit 0（证据 17–19），软链与 unit 均不存在（证据 20 / 33）。
- 其余残留复核：`kored-local` user unit inactive，无 `~/.config/systemd/user/*kore*` / `/etc/systemd/user/*kore*` / `/etc/cron.d/*kore*` / `/etc/logrotate.d/*kore*`（证据 14 / 40）；这些本就无需处理。

## 5. 验证结果（证据 32–44）

| 检查 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 服务状态 | `systemctl is-active kore.service` | 4 | `inactive` |
| unit + 软链 | `ls -l <两个路径>` | 2 | 两个 `No such file or directory` |
| 端口 8787 | `curl ... /-/healthz` | 7 | `Failed to connect`，`http_code=000`（前置为 200） |
| 进程 | `pgrep -x kored` / `ps -eo comm= \| grep -x kored` | 0 | 均无（证据 44；证据 35 的命中是 harness 命令行自匹配，非真实进程） |
| 用户 | `getent passwd \| grep '^kore-'` | 0 | `(no kore- users)` |
| 组 | `getent group \| grep '^kore'` | 0 | `(no kore groups)` |
| 权限 | `stat -c '%a' /home/pt` | 0 | `750` |
| `web/shell.js` | 与基线 `diff -u` | 0 | `SHELL_JS_DIFF_IDENTICAL_TO_BASELINE`（证据 41） |
| git 状态 | `git status --short` | 0 | `web/shell.js` 仍为 ` M`，无新增 tracked 改动、无运行态路径（证据 42 / 43） |

`dsh-root` 全程未出现前置探测失败（exit 78）；审计日志 `~/.local/state/dsh/root-exec.log` 可逐条核对。

## 6. 保留项与重建就绪

- **保留未动**：全部源码（`cmd/`、`internal/`、`pkg/`、`web/`、`web/dist/` gitignored 产物、`docs/`、`scripts/`、`.agents/` 含 0013 证据）、`go.mod` / `Makefile` / `README`、`.git` 与历史；他人未提交的 6 个 tracked 文件改动（`.agents/LOG/DECISIONS.md`、`cmd/kored/serve_runtime.go`、`internal/core/privilege/service.go`、`pkg/pluginapi/rootaction.go`、`scripts/thin-shell-check.sh`、`web/shell.js`）与大量 `.agents/verify/*` 未跟踪文件——见证据 29 与 42 对比，除 `data/`、`config/` 两个 untracked 运行态目录消失外无差异。
- **未授权删除、仍在宿主机**：`.tmp/portable-migration-backup/`（含 `state/plugins`、`state/plugin-data` 等历史备份副本，属既有备份、不在任务删除清单内）；`dist/kore-*.tar.gz` 发布归档；`web/dist/` 构建产物。这些不影响本机实例运行。
- **VM 重建口径**：本机已无任何运行态资产（`bin/kored`、`config/config.yaml`、`data/` 均已删），源码与 git 历史完好。要在 VM 里从源码启动，需在新环境重新 `make build` 生成 `bin/kored`、重新生成 `config/config.yaml`、并重建全新 state；本机旧状态不可复用（已按要求清除）。本轮未在宿主机做构建或验证，按项目规范留给 VM。

## 7. VM 时间线（如实记录，不做扩大调查）

- 16:06–16:07 本任务前置：`machine-qemu\x2d13\x2dkore\x2dr2.scope` `active`，`virsh list --all` 有 `13 kore-r2 运行`（证据 13）。
- 16:07–16:08 lead 的只读探测：`virsh list --all` / `virsh domifaddr kore-r2 --source lease` / `virsh domstate kore-r2` / `virsh dominfo kore-r2`，全部只读（见 dsh-root 审计日志）。
- 16:08 本任务执行官方卸载；`/etc/libvirt/qemu/` 目录 mtime 亦为 16:08。
- ~16:10 本任务验证：scope `inactive`，`virsh list --all` 只剩 `tiny10-live` / `win11-live`（均关闭），`kore-r2` 域定义完全不在列表、`/etc/libvirt/qemu/` 无 `kore-r2.xml`、无 qemu 进程（证据 39 + 补查）。
- 本任务 dsh-root 审计记录**没有任何 virsh / libvirt / qemu 命令**；写域严格未触及 VM。lead 确认其探测也全为只读，且 agent 树内无其它并行 agent 操作 VM。故 `kore-r2` 的移除/重建应由本 agent 树外的宿主进程或外部操作造成。按 lead 指示：不恢复、不追查写操作、不碰 VM；仅记录时间线。

## 8. 命令与退出码索引

逐命令原文见 `evidence/NN-*.cmd`，输出见同名 `.log`，退出码见同名 `.exit`。退出码摘要：

`01=0 02=0 03=0 04=0 05=0 06=0 07=0 08=0 09=0 10=1(非root du权限拒绝) 11=0 12=0 13=0 14=2(glob无匹配) 15=1(脚本默认路径失败,未变更) 16=0 17=0 18=0 19=0 20=2(预期:路径已不存在) 21=2(glob无匹配) 22=0 23=0 24=0 25=0 26=0 27=0 28=0 29=0 30=0 31=0 32=4(预期:inactive) 33=2(预期:不存在) 34=7(预期:端口不通) 35=0 36=0 37=0 38=0 39=1(VM不在列表) 40=2(无残留) 41=0 42=0 43=0 44=0 45=1`

证据 45：`bash scripts/docs-check.sh` exit 1，`4 pass / 1 warn / 1 fail`；唯一 FAIL 仍是 0013 批次已确认的两个旧 spec（`.agents/specs/0010-siteroot-d1-verification/spec.md` 缺里程碑、`.agents/specs/0011-siteroot-d1-fix-redteam/spec.md` 缺状态+里程碑），共 3 处元信息问题；本批次新增的 `summary.md` 元信息合规（前 5 行含 `> 状态:` 与 `里程碑: R23`），**未新增 FAIL**。该 FAIL 不属本任务写域，未修。
