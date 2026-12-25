> 状态: 已完成 · 里程碑: M5 · 依据 0021 能力盘点 P4

# 0021 · P4 后端已实现但主壳前端未接的能力补线（container 11 方法 + service 6 写动词）

> 执行者：p4-front-wiring（implementer）· 采样时间：2026-12-26 01:12–01:35 +08:00
> 写域：`kore/web/src/views/container/**`、`kore/web/src/views/service/**`、本报告与 `evidence/ubuntu-noble/**`；**未改** `spec/panel-ui/v1/ia.json`（由 P2 owner / lead 统一更新）、未改其它视图 / 共享组件 / 插件仓 / 运行态。
> 纪律：未 force / rebase / amend / reset，未 `git add .`，未装宿主包、未跑宿主构建或项目测试，VM 用完已清理。

## 1. 结论摘要

- **`container` 11 方法**：`engine.start|stop|restart`、`stop`、`restart` 在 SolidJS 迁移提交 `984360b` 已接入且与后端契约一致（本轮逐项核对并补强 `E_NEED_ROOT` 引擎提权提示）；本轮新增「备份与空间」页签，补齐 `diskUsage`、`backups`、`backup`、`restore`、`backup.rotate`、`backup.rotate.undo` 共 6 个未接方法与真实结果呈现。`shell` / `attach` 属 `methodset.go:47` `deniedMethods`，刻意不接。
- **`service` 6 写动词**：`start`/`stop`/`restart`/`reload`/`enable`/`disable` 在 `984360b` 已通过 `serviceApi.control` + `useService.ts` + `WriteConfirm.tsx` 完整接入（含 `danger_ack`、受保护单元手输服务名、`E_CONFIRM_REQUIRED` / `E_NEED_ROOT` / `E_UPSTREAM` / `E_UNSUPPORTED` 提示、`can_control=false` 只读降级），并非 inventory §3.2 所据旧快照的「仅读面」。本轮做契约核对与三处精确补强（写动作超时 45s 覆盖 root-action 30s + 回读、详情读取失败不再空 catch、确认框文案与 `applied` 校验）。
- **不伪造成功**：所有写操作均以后端返回为准；`container` 写动作显式传 `confirm=true` 且失败留在确认框内，`service` 失败把后端 `message` + `detail.hint` 原样展示，回读未生效按警告展示。

## 2. 后端契约 ↔ 前端方法对照表

### 2.1 container（`kore-plugin-container/internal/containerop/call.go:119-124`、`methodset.go:12-41`、`info.json:26-54`）

| 方法 | 后端授权 / 入参 | 后端结果形状 | 前端接入位置与呈现 | 状态 |
|---|---|---|---|---|
| `container.stop` | `system:admin`；`{id, confirm:true, timeout?}` | `ActionResult{id, action, ok, state}` | `useContainerList.ts:206` + `ActionConfirm.tsx`（手输容器名解锁） | 原已接，本轮核对 |
| `container.restart` | `system:admin`；`{id, confirm:true, timeout?}` | 同上 | 同上 | 原已接，本轮核对 |
| `container.engine.start` | `system:admin`；`{unit}`（白名单 `docker`/`containerd` 等） | `EngineActionResult{unit, action, ok, active, enabled, engine_version, hint}` | `useEngine.ts:165-211` + `EngineTab.tsx:95-103` | 原已接，本轮核对 |
| `container.engine.stop` | `system:admin`；`{unit, confirm:true}` | 同上 | `useEngine.ts:165-211` + `EngineTab.tsx:104-111` + 页内确认 | 原已接，本轮核对 |
| `container.engine.restart` | `system:admin`；`{unit, confirm:true}` | 同上 | 同上 | 原已接，本轮核对 |
| `container.diskUsage` | `system:read`；无参 | `DiskUsageResult{entries[], checked_at, hint?}` | `useBackup.ts:129` + `BackupTab.tsx`「磁盘占用」表 | **本轮新增** |
| `container.backups` | `system:read`；无参 | **直接返回 `BackupEntry[]`**（非包装对象；上限 200） | `useBackup.ts:164` + `BackupTab.tsx`「历史备份」表 | **本轮新增** |
| `container.backup` | `system:admin`；`{kind:"image"\|"volume", ref, helper_image?, confirm:true}` | `BackupResult{kind, ref, path, bytes, command, created_at, note?, hint?}` | `useBackup.ts:275` + `BackupConfirm.tsx`（确认后展示文件名与大小并刷新列表） | **本轮新增** |
| `container.restore` | `system:admin`；`{kind, file, ref?(volume), helper_image?, overwrite, confirm:true}`；`E_CONFLICT` 表示拒绝覆盖 | `RestoreResult{kind, ref?, file, command, ok, overwrite, loaded_refs?, note?, hint?}` | `useBackup.ts:288` + `BackupConfirm.tsx`（覆盖恢复需手输文件名解锁，卷恢复可编辑目标卷名） | **本轮新增** |
| `container.backup.rotate` | `system:admin`；`{kind?, keep:1..200, confirm:true}` | `RotateResult{checked_at, results:[{kind, keep, kept, rotation_id?, quarantine_dir?, moved[]}]}` | `useBackup.ts:308` + `BackupTab.tsx`「轮转与撤销」（收集所有 `rotation_id` 供撤销） | **本轮新增** |
| `container.backup.rotate.undo` | `system:admin`；`{rotation_id, confirm:true}` | `UndoResult{rotation_id, restored[], skipped[]}` | `useBackup.ts:331` + 轮转批次「撤销」按钮 | **本轮新增** |
| `container.shell` / `attach` | `methodset.go:47 deniedMethods` | 不提供 | 不接（交互式归 terminal） | 刻意不做 |

### 2.2 service（`kore-plugin-service/methods.go:25-45`、`internal/svcop/control.go`、`info.json:14-107`）

| 方法 | 后端授权 / 入参 | 后端结果形状 | 前端接入位置与呈现 | 状态 |
|---|---|---|---|---|
| `service.start`/`stop`/`restart`/`reload`/`enable`/`disable` | `system:admin`；`{unit, danger_ack}`；受保护单元无 ack → `E_CONFIRM_REQUIRED`；无通道 → `E_NEED_ROOT`/`E_UNSUPPORTED`；回读不符 → `E_UPSTREAM` | `ControlResult{unit, verb, applied, active_state, enabled, output?}` | `service/api.ts:190-196` `control`（超时 45s）+ `useService.ts:313-380` + `WriteConfirm.tsx` + `index.tsx` 行按钮 + `DetailDrawer.tsx` 详情页签按钮 | 原已接，本轮契约核对 + 超时 / 空 catch / `applied` 校验 / 文案补强 |
| `service.config.set` | ADR-0073 §3.4 无受控写类别，`E_UNSUPPORTED` | — | `DetailDrawer.tsx:212-221` 只读提示 | 刻意不接 |

**能力 / root 口径**：
- `system:admin` 方法在内核 `invoke_capability.go` 需 admin 授权；单管理员模式默认全权，不足时 403 `E_UNAUTHORIZED` 并给「需要授权」提示。
- `container` 引擎启停经 root-action `systemctl-{start,stop,restart}`；通道未注入返回 `E_NEED_ROOT` + `detail.reason=need_root`，`container/api.ts:115-122` 已按引擎场景给 sudo systemctl 提示。`service` 六动词经 `systemctl-<verb>` root-action，`service.environment.can_control=false` 时按钮禁用并展示 `control_reason` + `control_hint`，绝不伪造成功。

## 3. UX 与可用性兑现

- 确认框：容器备份 / 恢复 / 轮转 / 撤销均走 `BackupConfirm.tsx` 二次确认（覆盖恢复需手输文件名解锁）；service 危险动作先确认、关键服务手输单元名并带 `danger_ack=true`。
- 错误「怎么办」：新增 `backupHint` / `summarizeBackupError`（`E_CONFLICT` / `E_INVALID` / `E_NOTFOUND` / 状态目录 / 辅助镜像 / root 授权），保留后端 `ApiError` 原文与码。
- 加载 / 空态：磁盘占用与历史备份各自独立加载与降级；无备份给「去创建备份」并滚动到表单；无磁盘数据给「刷新」。
- 移动端与主题：新增 `.ctr-backup-*` 全部走 `var(--kore-*)`；<640px 表单竖排、按钮 ≥44px（`--kore-touch`）、输入 16px、表格卡片化，无整页横向滚动。
- G-33 A4 零禁用词（实例 / 生命周期 / capability / revision），A5 空态与跳转齐备。

## 4. VM 验证证据（Ubuntu 24.04 · `kore-p4fw`）

- 环境：`Ubuntu 24.04.5 LTS` / `6.8.0-147-generic` / 4 vCPU / 3.8 GiB；`node v24.24.0`、`pnpm 12.26.0`、`go1.26.8 linux/amd64`、`gcc 13.3.0`。
- 快照排除规则采用锚定路径（如 `kore/.git`、`kore/data`、`kore/web/node_modules`、`*/dist`），已核对 `kore/internal/core/config/parse.go` 在 VM 内存在（未误伤）；11 个改动文件宿主 ↔ VM `sha256sum` 逐字一致（`evidence/ubuntu-noble/08-sha256.txt`）。

| # | 命令（VM 内 `/home/kore/kore`） | 退出码 | 关键输出 |
|---|---|---|---|
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 45 包，lockfile 未变（`01-gates.log`） |
| 2 | `pnpm -C web run build` | **0** | `tsc -b && vite build` · `✓ built in 446ms`（`03-gates.log`） |
| 3 | `pnpm -C web test` | **0** | `tests 135 / suites 31 / pass 135 / fail 0 / skipped 0`（`03-gates.log`） |
| 4 | `bash scripts/frontend-check.sh` | **0** | 首屏 `70261 B ≤ 307200 B`，余量 `236939 B`，无漂移告警（`03-gates.log`） |
| 5 | `bash scripts/usability-check.sh`（完整真跑，含 A1 `go test -run ZeroParam`） | **0** | `0 pass / 280 warn / 0 fail / 282 unverified`（`07-usability.log`） |
| 6 | 宿主 `bash scripts/usability-check.sh --no-run-tests` | **0** | `0 pass / 280 warn / 0 fail / 282 unverified` |

- VM 清理：`virsh destroy` → `undefine` → 删除 `/mnt/data/vm/kore-p4fw.qcow2` → 删除宿主临时 seed/key 目录，四个退出码均 0；`virsh list --all` 仅剩既有且全程未触碰的 `tiny10-live` / `win11-live`。
- 证据目录：`kore/.agents/specs/0021-capability-advance/evidence/ubuntu-noble/`（`00-gates.log`、`01-gates.log`、`03-gates.log`、`05-usability.log`、`06-usability.log`、`07-usability.log`、`08-sha256.txt`）。

## 5. 未验证项（留给后续）

1. **真实插件 invoke 回读**：未在隔离实例对真实 Docker / systemd 逐条真跑 11 + 6 方法并回读产物（备份文件生成、恢复标签、轮转撤销、引擎状态变化、`ActiveState` / `UnitFileState`、受保护单元断言拒绝）；本轮只完成前端接线与编译 / 单测 / 可用性门禁。
2. **G-28 双端补拍**：未针对本新增「备份与空间」页与 service 写操作补拍 v0.2.0 当前版本的 PC 1440×900 full-page + 手机 390×844 成对截图和三问自评；依 inventory §4，双端证据补拍由 P3 / 后续验收统一执行。
3. **ia.json 同步登记**：按分工未改 `spec/panel-ui/v1/ia.json`，11 个方法在规格层的登记留待 P2 owner / lead 统一收敛。
