# app-deploy ENOSPC 错误契约修正验收（task-142）

> 状态: 已提交（app-deploy `7a033634bbd0d918f8d6101fa884ab08e74fb9e7`）· 日期: 2026-12-01 · 执行: agent `appd-enospc`
> 仓: `/home/pt/Work/GolandProjects/kore-pl/kore-plugin-app-deploy`
> 依据: [ADR-0072](../../docs/DECISIONS/0072-fault-gate-b.md) §1.1 a–e（四类硬检查 + 合成登记 + 实跑）、G-20、[appd-real.md](./appd-real.md) §7.3（遗留：ENOSPC 当前映射 `E_INVALID`，建议另卡评估）、db-mysql 0.6.2 的统一 ENOSPC 契约先例
> 环境: Linux · Go 1.26.8 · `unshare -rm` + 64 KiB tmpfs 可用 · systemd 用户会话（cgroup v2）

## 0. 结论

- `extractInto` 的解压落盘错误不再一律 `E_INVALID`：ENOSPC（`errors.Is`，含 `*os.PathError` 多级包装）→ `E_INTERNAL` +「磁盘空间不足（ENOSPC）」+ 可操作建议，保留内核 errno 原文；坏包 / 穿越 / 条目护栏等其它解压失败仍 `E_INVALID`，文案原样透传。
- 真 tmpfs 内核 ENOSPC 用例实测返回 `E_INTERNAL`（证据原文见 §3）；非法归档仍断言 `E_INVALID`。
- 版本 0.4.3；`make dist` 连跑两次 sha256 相同 `2af00245…`；三条验收命令 exit 0；提交 `7a03363`，未 push / 未 amend / 未 `git add .`。

## 1. before / after

| 维度 | before（`411beed` / 0.4.2） | after（`7a03363` / 0.4.3） |
| --- | --- | --- |
| 映射位置 | `internal/apop/artifact.go:490`：`extractInto` 对解压 `err` 一律 `invalid(err.Error())` | 新增 `extractError`（`artifact.go:471-479`），`extractInto:508` 调用 |
| ENOSPC 错误码 | `E_INVALID` | `E_INTERNAL` |
| ENOSPC 文案 | 仅 `write <path>: no space left on device`（无类别、无建议） | `磁盘空间不足（ENOSPC）：write <path>: no space left on device；请清理磁盘空间后重试（检查 KORE_APP_DEPLOY_ROOT 或 KORE_PLUGIN_DATA 所在分区）` |
| 其它解压失败 | `E_INVALID` | `E_INVALID`（不变，文案原样透传） |
| 真故障断言 | `E_INVALID`（记录缺陷） | `E_INTERNAL` + errno 原文 + 类别 + 建议 + 数据根 4 类片段；无半成品断言保留 |

判定依据：ENOSPC 是**宿主磁盘资源耗尽（系统错误）**，不是调用方包格式/内容非法（用户输入错误）；按「业务错误与系统错误分开」及 db-mysql 0.6.2 已统一的 ENOSPC 契约定为 `E_INTERNAL`。

## 2. 映射实现

```go
const artifactDiskFullHint = "请清理磁盘空间后重试（检查 KORE_APP_DEPLOY_ROOT 或 KORE_PLUGIN_DATA 所在分区）"

func extractError(err error) *pluginapi.Error {
	if errors.Is(err, syscall.ENOSPC) {
		return internalErr("磁盘空间不足（ENOSPC）：" + err.Error() + "；" + artifactDiskFullHint)
	}
	return invalid(err.Error())
}
```

- 用 `errors.Is` 而非字符串匹配：写盘错误来自 `*os.PathError`（`write <path>: ENOSPC`），生产路径还会再包一层，错误链仍可命中（单测用两级 `%w` 证明）。
- 只改解压阶段；`os.Rename` 落盘失败仍是既有 `E_INTERNAL`「落盘失败」，未扩大改动面（见 §7.5）。

## 3. 测试

| 用例 | 断言 | 结果 |
| --- | --- | --- |
| `tests/fault/real_disk_test.go` · `TestRealENOSPCReadableFailure` | `unshare -rm` 内 64 KiB tmpfs 真实内核 ENOSPC：`E_INTERNAL` + `no space left on device` + `磁盘空间不足` + `清理磁盘空间` + `KORE_APP_DEPLOY_ROOT`；应用目录未创建、无 `.staging-*` 残留 | PASS |
| `tests/boundary/mount_helper_test.go` · `TestUploadTmpfsFull` | 真实 tmpfs 写满：`E_INTERNAL` + errno 原文 + 类别/建议片段 | PASS |
| `internal/apop/artifact_test.go` · `TestExtractErrorMapsENOSPCToInternal` | 多级 wrap 的 ENOSPC → `E_INTERNAL`；非 ENOSPC → `E_INVALID` 且文案原样 | PASS |
| `internal/apop/artifact_test.go` · `TestUploadRejectsBadArchiveAndMissingContent` | 缺 content / 坏 tar.gz / 坏 zip → `E_INVALID`、无结果体、message 非空 | PASS |

**契约修正说明（不是放宽）**：真实用例原本断言 `E_INVALID` 是在记录当时的缺陷（`appd-real.md` §7.3 已明确「错误码是否该改为 E_INTERNAL 建议另卡评估」）。本次改断言的同时**新增** 4 类文案片段断言，并保留 errno 原文与「无半成品 / 无暂存残留」两条硬证据，断言强度不降。

`tests/boundary/mount_helper_test.go` 是同一条生产路径的真实 tmpfs ENOSPC 用例，不在任务卡字面写域（`tests/fault/**`）内，但不同步则 `go test ./...` 必红；已在 §6 披露，仅改断言与注释、无逻辑改动。

真实证据原文（`KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...`）：

```text
真实 ENOSPC 证据：tmpfs 容量 65536 字节；控制组 400 KiB 写入 → ENOSPC；app-deploy.upload 返回 E_INTERNAL（"磁盘空间不足（ENOSPC）：write /tmp/gotmp-appd2/TestRealENOSPCReadableFailure758443240/001/.staging-2844384293/big.bin: no space left on device；请清理磁盘空间后重试（检查 KORE_APP_DEPLOY_ROOT 或 KORE_PLUGIN_DATA 所在分区）"）；应用目录未创建、暂存残留 0 项；契约=E_INTERNAL+磁盘空间不足+清理建议
```

## 4. 验收命令与退出码

环境：`GOWORK=off GOCACHE=/tmp/gocache-appd2 GOTMPDIR=/tmp/gotmp-appd2`；Go 1.26.8。

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...` | 0 | — |
| `go test -count=1 ./...` | 0 | 5 包全 `ok`（root / apop / boundary / e2e / fault） |
| `KORE_REAL_FAULT=1 go test -count=1 ./tests/fault/...` | 0 | `ok … 0.135s` |
| `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | 0 | 16 PASS / 0 SKIP / 0 FAIL |
| `make dist` ×2 | 0 | 两次 sha256 一致（§5） |

## 5. 版本与 dist

| 项 | 值 |
| --- | --- |
| 版本 | 0.4.2 → 0.4.3（`info.json` / `manifest.json`） |
| CHANGELOG | `## 0.4.3 (2026-12-01)` · 修复（错误契约） |
| dist 文件 | `dist/app-deploy-0.4.3.tar.gz`（1709243 B） |
| 第一次 sha256 | `2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6` |
| 第二次 sha256 | `2af00245bf2d57c6e3836f0c781c9fbd4210cac56b7879836d2f79e9331220b6` |
| 同 sha | ✅ 一致（size 亦一致：1709243） |
| `size_bytes` | 1709244（包内声明；实际 1709243，偏差 1 ≤ 2） |
| 包内条目 | `info.json` / `bin/app-deploy` / `SHA256SUMS`；包内 `version=0.4.3` |

## 6. Commit

- app-deploy：`7a033634bbd0d918f8d6101fa884ab08e74fb9e7`
  `[agent:appd-enospc] fix(artifact): 解压 ENOSPC 改 E_INTERNAL + 可操作提示（0.4.3）`
  7 files changed, 120 insertions(+), 22 deletions(-)：`internal/apop/artifact.go`、`internal/apop/artifact_test.go`、`tests/fault/real_disk_test.go`、`tests/boundary/mount_helper_test.go`、`info.json`、`manifest.json`、`CHANGELOG.md`。
- 写域核对：除 `tests/boundary/mount_helper_test.go`（同契约真实 tmpfs 用例，理由见 §3）外均在任务卡写域内；无其它文件改动；`git status` 干净；未 push、未 amend、未 `git add .`（逐个精确 add，`git commit -s` 签 DCO）。
- 本报告在 `kore` 仓单独提交（`[agent:appd-enospc]`）；报告自身无法自引用 sha。

## 7. 残余与风险

1. **README / CONTRIBUTING 版本仍为 0.4.2**（示例命令与发布路径）：不在本卡写域（写域只含 `info.json` / `manifest.json` / `CHANGELOG.md` 三个版本文档），未改；建议按 0.4.2 时 `b1a6e0b` 的 repo-audit 做法同步。
2. **超时仍为合成**：`tests/fault/timeout_test.go` 走 `NewFaultError(FaultTimeout)`；`scripts/fault-synthetic-pending.txt` 的 app-deploy 行未改（行内已如实标注合成残留），真实超时留 v1.1。
3. **方法级四类合成矩阵仍在**：`FaultKind` 注入只证明 `classify()` 映射，不证明物理真实性；G-20 仍按已登记 WARN。
4. **真实用例环境依赖**：ENOSPC 需 `unshare -rm` + tmpfs 限额；cgroup 需 systemd 用户会话 + cgroup v2。不满足时 skip 并打印复现命令，不伪装通过。
5. **未覆盖**：`os.Rename` 落盘阶段的 ENOSPC（当前仍为 `E_INTERNAL`「落盘失败」，未加「磁盘空间不足」提示）；如需统一文案可另开小卡。
6. 未 push（任务约束）。

## 8. 复审条件

- 0.4.3 产物进入索引（`kore-plugins`）时，`version` / `size_bytes` / sha 必须与本报告 §5 一致，且 `presets-check` 判据② 实跑仍 PASS。
- 若后续把「落盘失败」阶段的 ENOSPC 也并入统一文案，需同步本文 §2 / §7 与真实用例断言。
