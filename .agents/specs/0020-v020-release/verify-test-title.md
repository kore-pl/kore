# v0.2.0 · 测试标题措辞修复独立复核（verify-test-title / G-09）

> 状态: 已完成 · 里程碑: M5 · 依据 G-33 A4 字面违规修复复核

- 执行者：`verify-test-title`（独立 verifier，G-09；只读源码，未改任何代码、未改门禁判据、未登记 pending、未 commit/push、未碰宿主运行态、未装宿主包、未打印凭据）
- 执行时间：2026-12-25 23:15–23:25 CST；依据 [gates-extra.md §3.1](./gates-extra.md)、[kore/AGENTS.md §2 G-33](../../../AGENTS.md)、根 `AGENTS.md`（测试在 VM 内）
- 复核结论：**4 条命令全部 exit 0**。`pnpm -C web test` 135/135，`pnpm -C web run build` 成功，`bash scripts/usability-check.sh` 完整真跑（未加 `--no-run-tests`）**0 FAIL**（`0 pass, 280 warn, 0 fail, 282 unverified`），原 A4 字面违规已消除。宿主静态 `bash scripts/usability-check.sh --no-run-tests` 0 FAIL 的结论在 VM 真跑下成立。

## 1. 修复点与快照核对

`kore/web/src/store/theme.test.ts:236` 标题由 `重载后从 kore.theme 读回已保存的偏好（子进程新模块实例）` 改为 `重载后从 kore.theme 读回已保存的偏好（子进程重新加载模块）`；仅措辞替换，判据未改、未登记 `scripts/usability-pending.txt`。VM 内解出文件第 236 行逐字一致。

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-25T23:18+08:00`，宿主 `/home/pt/Work/GolandProjects/kore-pl` 工作树 |
| 快照包 | 943 MiB；sha256 `448995402a973acf0ed2984eb8736b786bf481423d46c2cb5a22f117cc5c043d`（VM 内 `sha256sum` 逐字一致） |
| 排除规则 | 仅显式相对路径，与 [gates-extra §1](./gates-extra.md) 同口径（含 `./.verify-gocache*`、`./kore/web/node_modules`、`./kore/web/dist` 等），**未用 `*/config` 类通配**；宿主 24 个 `kore/internal/core/config` 文件 ↔ tar 成员 ↔ VM 解出 24 个逐名一致（`03-host-core-config.txt` / `03-tar-core-config.txt` 比对 `CORE_CONFIG_MATCH=OK`） |
| VM | `kore-vtt`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 3.8 GiB，IP `192.168.122.212`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay + `cloud-localds` NoCloud seed（一次性 ed25519 key）；宿主 QEMU TCG，无 `/dev/kvm`。未触碰运行中的 `kore-https-totp` |
| 工具链 | VM 内安装：Node `v24.21.0` · pnpm `12.30.1`（corepack）· Go `go1.26.8 linux/amd64`（官方 tarball sha256 `d0f743b3…e57b`）· GNU Make `4.3` · gcc `13.3.0` · git `2.43.0` · xz / zstd / file |
| 环境 | `GOPROXY=https://goproxy.cn,direct`、`GOWORK=off`、`PATH=/usr/local/go/bin:/usr/local/bin:$PATH` |

> 首轮 apt 升级触发 `systemd-resolved` 重启，瞬时 `Could not resolve host: go.dev`；DNS 恢复后工具链安装成功（`02-vm-toolchain2.log`），非代码或门禁问题。SSH 客户端用 `-F /dev/null` 绕开宿主 ssh_config 权限告警。

## 2. 逐命令结果表（均在 VM 的 `/home/kore/work/kore` 内执行）

| # | 命令 | 退出码 | 关键输出 | 结论 |
| ---: | --- | ---: | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | 0 | `Done in 1.4s using pnpm v12.30.1` | PASS |
| 2 | `pnpm -C web test` | 0 | `ℹ tests 135` / `ℹ suites 31` / `ℹ pass 135` / `ℹ fail 0` / `ℹ cancelled 0` / `ℹ skipped 0` / `ℹ duration_ms 477.825665` | PASS（135/135） |
| 3 | `pnpm -C web run build` | 0 | `✓ built in 456ms`（`tsc -b && vite build`） | PASS |
| 4 | `bash scripts/usability-check.sh` | 0 | `usability-check: 0 pass, 280 warn, 0 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）`；`tab 计数（推荐提示，不影响判定）：10 hub / 24 tab，单 hub ≤6 / 全站 ≤24`；无任何 `[FAIL]` 行 | PASS（完整真跑，0 FAIL） |

第 4 条未带 `--no-run-tests`，脚本 A1 对 29 个 `../kore-plugin-*` 仓逐仓真跑 `GOWORK=off go test -run ZeroParam -count=1 ./...`；若任一仓失败会打印 `[FAIL] A1 <plugin>: ZeroParam 真跑失败`，本轮零命中，说明 `15922ea` 的 `TestMain` 修复在 VM 内同样生效（无 userns 权限下不再误触发）。280 条 WARN 为 `scripts/usability-pending.txt` 存量豁免与 A3 变量入参人工核，与修复前一致；新增 A4 FAIL 已消失。

## 3. 证据索引与 VM 清理

证据目录：`kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/verify-test-title/`

| 文件 | 内容 |
| --- | --- |
| `00-keygen.log` / `00-seed.log` / `00-seed-copy.log` / `00-qcow.log` / `00-virt-install.log` / `01-vm-ip.log` / `01-ssh.log` | VM 创建、DHCP、登录与系统信息 |
| `02-vm-toolchain.log` / `02-vm-toolchain2.log` | VM 工具链安装（含首轮 DNS 瞬时失败与恢复后成功） |
| `03-excludes.txt` / `03-tar-command.txt` / `03-tar-exit.log` / `03-tar-stderr.log` / `03-snapshot-size.txt` / `03-snapshot-sha256.txt` / `03-transfer.log` / `03-extract.log` / `03-host-core-config.txt` / `03-tar-core-config.txt` | 排除规则、快照 sha256、传输与 `internal/core/config` 24 文件完整性核对 |
| `04-pnpm-install-test-build.log` | 三条前端命令完整原文输出与退出码 |
| `05-usability-check.log` | 完整真跑 `usability-check.sh` 原文输出与退出码 |
| `11-vm-cleanup.log` | VM 与临时资产清理 |

VM 清理：`virsh destroy kore-vtt` exit 0、`virsh undefine kore-vtt --remove-all-storage` exit 0、`/mnt/data/vm/kore-vtt-seed.iso` 删除 exit 0；本地一次性 key / seed / 快照 tarball 已删除。`virsh list --all` 仅余 `tiny10-live`、`win11-live`（关闭）及他人运行中的 `kore-https-totp`（未触碰）。宿主运行态与仓库代码未改动；未做 commit/push。
