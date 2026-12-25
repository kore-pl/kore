# v0.2.0 · gate-full / gate-final「未验证」信息入口与诊断项补验报告（gates-extra / G-09）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 门禁补验
- 执行者：`gates-extra`（独立 verifier，G-09；只读源码，未改任何代码、未 commit/push、未碰宿主运行态、未装宿主包、未打印凭据）
- 执行时间：2026-12-25 23:02–23:11 CST；补验范围取自 [gate-full.md §6](./gate-full.md)、[gate-final.md §5](./gate-final.md) 与 [kore/AGENTS.md §2](../../../AGENTS.md)、[QUALITY-GATES.md](../../../.agents/QUALITY-GATES.md)
- 结论：**9 项全部真跑**——8 项 exit 0；`bash scripts/usability-check.sh` exit 1（1 条新增 A4 FAIL，判据字面为真问题、语义为扫描器把单测标题当 UI 文案；非环境变量限制）。`make idle` / `make mem` 因 VM 内无运行中的 `kored` 进程按脚本原文 SKIP，属如实结论；`A1 waf` 本轮已由 `15922ea` 修复，不再因 userns 失败。

## 1. 快照与 VM

| 项 | 值 |
| --- | --- |
| 快照时间 | `2026-12-25T23:03+08:00`，宿主 `/home/pt/Work/GolandProjects/kore-pl` 工作树（`kore/.git` + 29 个 `kore-plugin-*` 兄弟仓 + `kore-plugins`） |
| 快照包 | 943 MiB；sha256 `92b758c3857b190b3ad2311689fa7988cc3c81b2d2d8fa3d89da2cc5ac5ce08e`（VM 内 `sha256sum` 逐字一致） |
| 排除规则 | 仅显式相对路径：`./.verify-gocache*`、`./.verify-gomodcache*`、`./.gomodcache-pyext`、`./.tmp`、`./.tmp-*`、`./.screenshots`、`./cookies.txt`、`./kore/.tmp`、`./kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/*/snapshot.tar.zst`、`./kore/config`、`./kore/data`、`./kore/dist-legacy`、`./kore/dist/*.tar.gz`、`./kore/logs`、`./kore/run`、`./kore/bin`、`./kore/.kore-local*`、`./kore/.screenshots`、`./kore/.verify-pkg-test.log`、`./kore/web/node_modules`、`./kore/web/dist`、`./kore-plugin-*/dist/*.tar.gz`、`./kore-plugins/dist/*.tar.gz`。**未用 `*/config` 类通配**；宿主 24 个 `kore/internal/core/config` 文件 ↔ tar 成员 24 个文件逐名一致、VM 内解出 24 个；`kore/.agents/verify/screenshots` 1635 张保留（文档链接目标） |
| VM | `kore-gext`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 3.8 GiB，IP `192.168.122.117`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay + `cloud-localds` NoCloud seed（一次性 ed25519 key）；宿主 QEMU TCG，无 `/dev/kvm` |
| 工具链 | VM 内安装：Node `v24.21.0` · pnpm `12.30.1`（corepack）· Go `go1.26.8 linux/amd64`（官方 tarball sha256 `d0f743b3…e57b`）· GNU Make `4.3` · gcc `13.3.0` · git `2.43.0` · python3 `3.12.3` · xz `5.4.5` · zstd · file |
| 环境 | `GOPROXY=https://goproxy.cn,direct`（VM 内探测 HTTP 200 / 0.1308s），`GOWORK=off`，`PATH=/usr/local/go/bin:/usr/local/bin:$PATH`；全程无模块下载超时，未触发离线复跑 |

> 首轮 apt 升级触发 `systemd-resolved` 重启，瞬时 `Could not resolve host: go.dev`；待 DNS 恢复后重跑工具链安装成功（`02-vm-toolchain2.log`），非代码或门禁问题。SSH 客户端用 `-F /dev/null` 绕开宿主 `/etc/ssh/ssh_config.d/20-systemd-ssh-proxy.conf` 权限告警，不影响 VM 内命令结果。

## 2. 逐命令结果表（均在 VM 的 `/home/kore/kore` 内执行）

| # | 命令 | 退出码 | 关键输出 | 结论 |
| ---: | --- | ---: | --- | --- |
| 1 | `make cross-vet` | 0 | `[..] vet ./...（含测试包） windows/amd64` / `darwin/arm64`；`[OK] 测试包跨平台类型检查通过（windows/amd64 · darwin/arm64，go vet 含 _test.go）` | PASS（G-16 信息入口；覆盖 `go build` 不编译的 `_test.go`） |
| 2 | `make compat-info` | 0 | 强制参数 `CGO_ENABLED=0 GOAMD64=v1 GOARM64=v8.0 -trimpath -buildvcs=false`；`[SKIP] bin/kored* 未构建`（检查时点尚无产物）；五目标全仓 `go build ./...` + 五产物 `[OK] 全仓五目标可编译`、`[OK] 交叉产物: linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64` | PASS（G-16 信息入口；产物 `file` / `go version -m` 因 `bin/kored*` 未构建而 SKIP，按脚本原文如实记录） |
| 3 | `make idle` | 0 | `[SKIP] 未发现运行中的 kored 进程（M0 阶段正常）；需启动 kored 后实测（M1 起生效）` | **SKIP（环境：无运行进程）**——非 FAIL、非「通过实测」 |
| 4 | `make budget-check` | 0 | `1/4 mem` → `[SKIP] 未发现运行中的 kored 进程`；`2/4 idle` → 同 SKIP；`3/4 进程数` → `[N/A] 未发现 kored 进程`；`4/4 二进制体积` → `[N/A] ./bin/kored 未构建`；`budget-check: 0 pass, 0 warn, 2 skip, 0 fail` | **SKIP/N/A（环境：无运行进程、无 `bin/kored`）**，0 FAIL |
| 5 | `make mem` | 0 | `[INFO] 预算（G-03）：主壳 VmRSS 目标 8192 / 红线 16384 KiB …`；`[SKIP] 未发现运行中的 kored 进程（M0 阶段正常）` | **SKIP（环境：无运行进程）** |
| 6 | `pnpm -C web test` | 0 | `ℹ tests 135` / `ℹ suites 31` / `ℹ pass 135` / `ℹ fail 0` / `ℹ cancelled 0` / `ℹ skipped 0` / `ℹ duration_ms 482.503313` | PASS（135 例全绿复核） |
| 7 | `bash ../kore-plugins/scripts/validate-index.sh` | 0 | `[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（29 条）`；`版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 29 条）`；`预设引用可解析（占位/已校验 53 条引用）`；`market/plugins.js 与索引逐字节一致（29 个插件）`；`ed25519 签名验证通过（内置公钥）`；`索引校验全部通过` | PASS（29 条 + 签名 + market） |
| 8 | `bash scripts/store-check.sh` | 0 | `DIST 检查(按 dist 文件计): 0 一致 / 29 缺件跳过`；`store-check: 29 pass, 0 fail, 0 warn`；`[SKIP] 未找到 /home/kore/kore/bin/kored，跳过安装期校验（make build 后重跑可覆盖）` | PASS（29 pass / 0 fail / 0 warn 复核；dist 缺件为快照排除项，按脚本计 SKIP） |
| 9 | `bash scripts/usability-check.sh` | **1** | `usability-check: 0 pass, 280 warn, 1 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）`；`[FAIL] G-33 有新违规`；详见 §3 | **FAIL（1 条新增 A4，见归因）** |

## 3. FAIL 原文与归因（真问题 vs 环境）

### 3.1 唯一 FAIL：`bash scripts/usability-check.sh` exit 1

原文：

```text
[FAIL] A4 web/src/store/theme.test.ts: 第 236 行用户可见字符串含「实例」: 重载后从 kore.theme 读回已保存的偏好（子进程新模块实例）
usability-check: 0 pass, 280 warn, 1 fail, 282 unverified（29 插件 / 10 一级菜单 / 45 视图）
tab 计数（推荐提示，不影响判定）：10 hub / 24 tab，单 hub ≤6 / 全站 ≤24
[FAIL] G-33 有新违规：修插件/视图，或登记到 scripts/usability-pending.txt 并写明裁决期限
```

- **归因：真新增违规（按 G-33 A4 判据字面），但语义上是扫描器误报，不是环境限制。**
- 事实链：`web/src/store/theme.test.ts` 由 `da233d4`（2026-12-25 22:30 `[agent:web-tests-more] test(web): 补主题/Toast/注册表第二批单元测试`）新增，第 236 行是单测标题 `it('重载后从 kore.theme 读回已保存的偏好（子进程新模块实例）', …)`；「实例」指 Node 子进程模块实例，**不是 UI 用户可见文案**。`scripts/usability-check.sh` 的 A4 扫描 `web/src/**/*.ts|*.tsx` 未排除 `*.test.ts`，故把测试描述判成用户可见字符串。`scripts/usability-pending.txt` 仅登记 `A4 web/src/api/client.ts 1`，未覆盖该新文件。
- 口径：单跑脚本按现行判据 exit 1；`make check` 第 20 段 G-33 为 WARN 级不阻断。本 verifier 只读不改代码，未修、未把该条加入豁免清单；建议后续把测试文件排除出 A4 扫描面或调整该单测描述，再复跑。
- 与本轮环境无关：VM 内 `unshare -Urm` 仍报 `write failed /proc/self/uid_map: Operation not permitted`（`05-userns-probe.log`），但 gate-final 曾报的 **A1 waf FAIL 本轮已消失**（`kore-plugin-waf` `15922ea` 修复 `TestMain` 仅在选中本包用例时拉起 netns，29 仓 `go test -run ZeroParam` 全部通过）。280 条 WARN 为 `scripts/usability-pending.txt` 存量豁免 + A3 变量入参 INFO 人工核。

### 3.2 环境性 SKIP / N/A（非 FAIL）

- `make idle`、`make mem`、`make budget-check` 的 mem/idle/进程数/二进制体积段：本轮快照未带 `bin/kored`，VM 内也未启动 `kored`，故脚本按原文输出 SKIP/N/A（`0 pass, 0 warn, 2 skip, 0 fail`）。这是**未实测**而非「实测达标」，如需空载 VmRSS/CPU/fd/出站连接实测须启动 `kored` 后另跑 `make mem MEM_POINTS=60` 与 `make idle`（约 65s + 65s）。
- `make compat-info` 的 `file bin/kored*` / `go version -m` 子项：检查时 `bin/kored*` 未构建，按脚本原文 `[SKIP]`；同一命令内随后执行的 `make cross` 已真编译出五产物并全绿。

## 4. 补验总判定

| 类别 | 项数 | 明细 |
| --- | ---: | --- |
| PASS | 8 | `cross-vet`、`compat-info`、`pnpm -C web test`、`validate-index.sh`、`store-check.sh`、`idle`(SKIP)、`budget-check`(SKIP)、`mem`(SKIP) 均 exit 0 |
| 其中真跑通过 | 5 | `cross-vet`、`compat-info`（含五目标全仓交叉编译）、`web test`（135/135）、`validate-index.sh`（29 条+签名+market）、`store-check.sh`（29 pass/0 fail/0 warn） |
| 其中环境性 SKIP（如实未实测） | 3 | `idle`、`mem`、`budget-check`（无运行 `kored` / 无 `bin/kored`） |
| FAIL | 1 | `usability-check.sh` exit 1：1 条新增 A4（测试文件描述含「实例」，判据字面真问题 / 语义误报；非环境限制） |

对照 [gate-full.md §6](./gate-full.md) 与 [gate-final.md §5](./gate-final.md) 的「未验证」清单：全部信息入口已补跑；仅宿主 Gitea/GitHub/Gitee 三端 CI、`KORE_REAL_FAULT=1` 真故障注入与 `kored` 运行态空载实测仍不在本轮范围（只读验证纪律与无运行进程所致）。

## 5. 证据索引与 VM 清理

证据目录：`kore/.agents/specs/0020-v020-release/evidence/ubuntu-noble/gates-extra/`

| 文件 | 内容 |
| --- | --- |
| `00-keygen.log` / `00-seed.log` / `00-seed-copy.log` / `00-qcow.log` / `00-virt-install.log` / `01-vm-ip.log` / `01-ssh.log` / `01-vm-os.log` | VM 创建、DHCP、登录与系统信息 |
| `02-vm-toolchain.log` / `02-vm-toolchain2.log` / `02-vm-file.log` | VM 工具链安装（Node 24 / pnpm / Go 1.26.8 / make / gcc / git / file） |
| `03-excludes.txt` / `03-excludes-final.txt` / `03-tar-command.txt` / `03-tar-exit.log` / `03-tar-stderr.log` / `03-snapshot-sha256.txt` / `03-transfer.log` / `03-extract.log` / `03-host-core-config.txt` / `03-tar-core-config.txt` | 排除规则、快照 sha256、传输与 `internal/core/config` 24 文件完整性核对 |
| `04-cross-vet.log`·`.exit` ～ `04-usability-check.log`·`.exit`（9 组） | 9 条命令完整原文输出与退出码 |
| `05-userns-probe.log` | VM `unshare -Urm` 环境限制复现（用于区分 A1 环境问题与本轮 A4 真问题） |
| `11-vm-cleanup.log` | VM 与临时资产清理 |

VM 清理：`virsh destroy kore-gext` exit 0、`virsh undefine kore-gext --remove-all-storage` exit 0、`/mnt/data/vm/kore-gext-seed.iso` 删除 exit 0；本地一次性 key / seed / 快照 tarball 已删除。`virsh list --all` 仅余 `tiny10-live`、`win11-live`（关闭）及他人运行中的 `kore-https-totp`（未触碰）。宿主运行态与仓库 `git status` 未改动；未做 commit/push。
