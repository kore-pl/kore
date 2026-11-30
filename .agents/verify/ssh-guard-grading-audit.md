# ssh-guard 生产级判据独立审计（task-96）

> 审计 agent：`[agent:sshg-audit]` · 日期：2026-12-01 · 类型：只读取证（唯一写域 = 本文件）
> 路径约定：`kore/...`、`kore-plugin-ssh-guard/...`、`kore-plugins/...` 均相对 `/home/pt/Work/GolandProjects/kore-pl`。
> 取证对象：`kore-plugin-ssh-guard` HEAD `62642f4be25c7f1dc13a9f41912b66c427d63fe6`（工作树干净，0.6.0）；`kore` 审计起始 HEAD `0d73d55`、完成时 `8355f44`（并发 agent 的 sched-flake 提交，仅新增 `.agents/verify/sched-flake.md` 与测试，未改本审计证据面）；索引 `kore-plugins/index/plugins.json` 的 ssh-guard 为 0.6.0 / `depth_level=production`。
> 判据口径：`PLUGIN-CATALOG.md` §6.1 `:90`（① 边界四类 + 进 CI；② 故障四类各 1 次、行为符合 §8 DoD）；能力面升级前置按 ADR-0064 §2.4 `:140`、ADR-0070 §6F `:187`；② 的执行口径按 ADR-0070 §2.4 `:112`。

## 0. 结论先行

| 项 | 结论 | 一句话依据 |
| --- | --- | --- |
| 判据① 边界四类 | **满足** | 异常输入 / 并发 / 权限 / 资源耗尽均有真实测试，`boundary` 29 RUN / 0 FAIL / exit 0，进 `make check` 与 CI。 |
| 判据② 故障四类 | **不满足** | `kill -9` / 超时 / 磁盘满有，**cgroup 超限完全缺失**；`fault_test.go:7` 自述延到 v1.1；磁盘满还是 UDS 507 合成故障。 |
| 能力面 apply/rollback | **隔离验收成立，宿主未验证** | 多轮隔离容器验收：c12-prod-vm 生产代码五场景、c12-sshd-live 真 kored 6/6、c12-d4 真 kored 全链 200；0.6.0 未重跑容器，但 diff 未动运行时逻辑，且有 0.6.0 包安装冒烟。 |
| `system:admin` 权限 | **成立** | `info.json:10-12` 只授 `system:admin`；apply/rollback 未声明方法级能力，按内核回退到插件级 admin；0.5.3 真机授予值即 `["system:admin"]` 且回滚 200。 |
| G14 真写宿主 | **未执行，构成产品分级阻断** | 所有 C12 证据均为隔离容器；`PARITY-GAP.md:88` 明确「真写宿主 `/etc/ssh` + reload 未执行，等授权」。 |
| 产品分级 | **不升级：维持 18 生产级 / 2 基础级** | ② 四类不齐 + G14 未解；ADR-0070 §6F 已明确拒绝「借 waf 轮次顺带升 ssh-guard」；「合成故障 + 实跑 PASS + CI」不足以免除能力面前置。 |
| `depth_level` 元数据轴 | 已是 `production`，可保留 | 这是 24 仓元数据轴，不是产品分级；不得拿它当「ssh-guard 已升产品生产级」的依据（ADR-0064 §1.5 `:101`、ADR-0070 §1.5 `:78`）。 |

**一句话结论**：ssh-guard 0.6.0 完成了边界四类与部分故障类，但**没有完成 §6.1 ② 的 cgroup 超限**，且 **G14 真写宿主 + reload 仍是空白**；因此产品分级**不升级**，0.6.0 只是元数据 / 测试补强，不是生产级升级。

---

## 1. 判据①：边界四类映射与实跑

### 1.1 四类映射（file:line + 测试名）

| 类别 | 证据文件:行 | 测试名（顶层） | 覆盖要点 |
| --- | --- | --- | --- |
| 异常输入 | `kore-plugin-ssh-guard/tests/boundary/invalid_input_test.go:1-5`、`:21-53` | `TestBoundaryMalformedParamsFailClosed` | 8 个畸形参数子例：非法类型、非法枚举、越界 limit、网段、未知方法；每例断言错误码 + 文案 + 会话存活。 |
| 异常输入（sshd drop-in 协议边界） | `kore-plugin-ssh-guard/tests/boundary/sshdconf_test.go:1-11`、`:64`、`:94`、`:138`、`:180`、`:220` | `TestBoundaryDropInNameLength` / `TestBoundaryFileWriteContentLimits` / `TestBoundarySSHDValidatorLimits` / `TestBoundarySSHDEmptyAndLineEndings` / `TestBoundaryTargetPrefixClean` | 文件名 128/129、正文 64 KiB / 256 KiB 两侧、指令 128 / 参数 4 / token 1024、空文件 / CRLF / 非 UTF-8、`target_prefix` Clean 等价。 |
| 并发 | `kore-plugin-ssh-guard/tests/boundary/concurrency_test.go:1-4`、`:14-31`、`:33-50` | `TestBoundaryConcurrentInstances` / `TestBoundaryConcurrentCallsSameSession` | 8 实例 `t.Parallel` 并行；同会话 8×12 并发、按 `req_id` 配对；`-race` 下必须干净。 |
| 权限不足 | `kore-plugin-ssh-guard/tests/boundary/permission_test.go:1-5`、`:19-74`、`:76-90` | `TestBoundaryPermissionDenied` / `TestBoundaryReadOnlySurface` | 无 root 通道时 apply/rollback/ban.* 全部 `E_NEED_ROOT` 或 `E_UNAUTHORIZED`，只读面照常；错误体 / stderr 不回显插件令牌。 |
| 资源耗尽 | `kore-plugin-ssh-guard/tests/boundary/exhaust_test.go:1-5`、`:19-34`、`:36-51`、`:53-59` | `TestBoundaryOversizedFrameKillsPlugin` / `TestBoundaryOversizedParamsRejected` / `TestBoundaryFileDescriptorsBounded` | 超 `MaxFrameSize` 帧头 fail-closed 退出；65 KiB 参数 `E_INVALID` 且会话存活；200 次请求 fd 增量 ≤ +2（文件内如实标注继承 fd 的测量边界）。 |

补充：`tests/boundary/helpers_test.go:1-9` 自述边界套件是「黑盒真二进制 + UDS 协议、不联网、不碰真实 `/etc`、不要求 root」；这与「判据①只压协议/参数边界」的口径一致，也说明它不能替代 G14 的真机宿主能力。

### 1.2 实跑证据

```text
$ cd kore-plugin-ssh-guard
$ GOWORK=off go test -count=1 -v ./tests/boundary/...
EXIT=0
RUN=29  TOP_PASS=13  FAIL=0
ok  github.com/pengtang1024/kore-plugin-ssh-guard/tests/boundary  0.300s
```

判据① **满足**：四类均有 ≥1 个真实测试，且实际运行全绿、进 `make check` / CI（见 §4）。

---

## 2. 判据②：故障四类映射与实跑

### 2.1 四类映射（file:line + 测试名 + 故障真实性）

| 类别 | 证据文件:行 | 测试名（顶层） | 注入方式 / 真实性 | 判定 |
| --- | --- | --- | --- | --- |
| `kill -9` | `kore-plugin-ssh-guard/tests/fault/fault_test.go:171-186` | `TestKillFault` | 真实 `syscall.SIGKILL`（`:175`）；断言进程 ≤2s 退出且为 `ExitError`（`:180-183`） | 类别**有**；但只压插件进程退出，没有 supervisor 退避重启 / `failed` 不无限重拉断言（§8 DoD `PLUGIN-CATALOG.md:114`）。 |
| 超时 | `kore-plugin-ssh-guard/tests/fault/fault_test.go:188-200` | `TestTimeoutFault` | 握手后不回 `kore.hello`，插件自身 2s hello 超时退出（`:191`、`:199`） | 类别**有**；只压握手层超时，不是业务方法执行超时；仍属超时类。 |
| 磁盘满 | `kore-plugin-ssh-guard/tests/fault/diskfull_test.go:1-6`、`:22-30`、`:55-70`、`:71-89`、`:91-...` | `TestDiskFullControlledWriteFailure` / `TestDiskFullLedgerChannelFailure` / `TestDiskFullLedgerOutcomeFailed` / `TestDiskFullWhitelistPersistDegraded` | UDS HTTP 桩返回 `507 + E_UPSTREAM` / `outcome=failed`（`:24`、`:57`、`:77`）；**没有真实 `ENOSPC` / 只读盘** | 类别**有**，但为合成故障；须按 ADR-0070 B1 同口径披露，不能写成「真实磁盘满已通过」。 |
| cgroup 超限 | **无文件、无测试** | — | `tests/fault/fault_test.go:7` 原文：「basic 级的磁盘满 / cgroup 超限故障延 v1.1（提案 §2.1 批1）」；`grep -rni cgroup tests/` 仅命中 `boundary/exhaust_test.go:1` 的注释与 `fault_test.go:7` 的注释，无任何测试 | **缺失**。这是 §6.1 ② 的直接不满足项。 |

额外故障类（非四类判据，但可作能力佐证）：

- 异常输入：`tests/fault/invalidinput_test.go:1-5`、`:16-...`，`TestInvalidParamsFailClosed`（15 条参数 fail-closed）。
- 权限：`tests/fault/permission_test.go:1-5`、`:18-...`、`:68-...`、`:119-...`，`TestPermissionNoChannel` / `TestPermissionKernelDenies` / `TestPermissionConfirmTokenNeverEchoed`。
- 内核账本错误：`tests/fault/kernelerrors_test.go:1-8`、`:42-...`，`TestKernelLedgerNotFoundOutcome` / `RejectedUnsafe` / `MidwayFailure` / `UnknownOutcome` / `MissingResult` / `ProtocolErrorPassthrough` / `CorruptLocalLedgerNotTrusted`。
- 协议帧故障：`tests/fault/fault_test.go:215-233`，`TestGarbageFrameFault` / `TestOversizedFrameFault`。

### 2.2 实跑证据

```text
$ GOWORK=off go test -count=1 -v ./tests/fault/...
EXIT=0
RUN=34  TOP_PASS=19  FAIL=0
ok  github.com/pengtang1024/kore-plugin-ssh-guard/tests/fault  2.303s
```

合并复跑：

```text
$ GOWORK=off go test -count=1 -v ./tests/boundary/... ./tests/fault/...
EXIT=0
RUN=63  TOP_PASS=32  FAIL=0
```

判据② **不满足**：不是「跑挂了」，而是**四类不齐**（cgroup 缺失），且磁盘满为合成故障、kill 只断言进程退出。按 `PLUGIN-CATALOG.md:90` 的「四类各 1 次，行为符合 §8 DoD」，不能判过。

---

## 3. 门禁与 CI 接线

### 3.1 接线事实

| 载体 | file:line | 实际命令 / 覆盖 |
| --- | --- | --- |
| ssh-guard `make check` | `kore-plugin-ssh-guard/Makefile:93-99` | `gofmt` → `go vet ./...` → `GOWORK=off go test -timeout 200s ./...`；`./...` 同时含 `tests/boundary` 与 `tests/fault`（`:96`）。 |
| ssh-guard `race` | `kore-plugin-ssh-guard/Makefile:118-121` | `CGO_ENABLED=1 GOWORK=off go test -race -count=1 -timeout 300s ./tests/boundary/...`；只压并发边界。 |
| GitHub CI | `kore-plugin-ssh-guard/.github/workflows/ci.yml:33-43` | `make check` + `if: always()` 的 `make race`；触发面仅 `workflow_dispatch`（`:6-7`）。 |
| Gitea CI | `kore-plugin-ssh-guard/.gitea/workflows/ci.yml:36-41` | `make check` + `make race`；触发面 `push: tags: v*` + `workflow_dispatch`（`:7-11`）。 |
| kore `presets-check` 判据① | `kore/scripts/presets-check.sh:567-593` | 对 production 仓静态核对 boundary 四类，再真跑 `go test ./tests/boundary/ -count=1`（`:582-593`）。 |
| kore `presets-check` 判据② | `kore/scripts/presets-check.sh:560-565` | **只检查 `tests/fault/` 目录存在 + 至少一个 `func Test`**；不检查四类，也不真跑 fault。 |

### 3.2 实跑证据

```text
$ cd kore-plugin-ssh-guard && make check
EXIT=0
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...
ok  .../kore-plugin-ssh-guard          0.090s
ok  .../kore-plugin-ssh-guard/tests/boundary  0.295s
ok  .../kore-plugin-ssh-guard/tests/fault     2.309s
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  .../kore-plugin-ssh-guard/tests/boundary  1.373s
```

```text
$ cd kore && bash scripts/presets-check.sh
EXIT=0
[INFO] production 声明核对: 23 条 · 判据①②全满足 23 条
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0
presets-check: 8 pass, 0 warn, 0 fail
```

**关键判断**：`make check` / CI 确实会跑 boundary + fault；但 `presets-check` 的 23/23 **不能证明 fault 四类齐备**——判据②只做存在性核对。ssh-guard 缺 cgroup 仍能拿到绿灯，这是门禁面的已知盲区（见 §8 技术债 G5）。

---

## 4. 能力证据：apply / rollback / 权限 / G14

### 4.1 apply-hardening / rollback-hardening 隔离验收链

| 报告 | 版本 / 环境 | 结论 | 与当前 HEAD 的关系 |
| --- | --- | --- | --- |
| `kore/.agents/verify/c12-sshdropin-vm.md:1-16` | ssh-guard 0.4.1 + 隔离 harness（内联补丁） | **PASS（五项）**：受控写机制本体（校验 / 备份 / 审计 fail-closed / 原子替换 / 回滚）在隔离 sshd drop-in 上可行；但报告自述「隔离副本内联补丁，不改生产代码」，并发现回滚丢权限 0644→0600 | **只作机制可行性前史**，不作为 0.6.0 能力证据；后续 c12-prod-vm 用生产代码零补丁复验。 |
| `kore/.agents/verify/c12-prod-vm.md:10-21` | ssh-guard 0.5.0 生产代码 + `alpine:3.20 --network=none` 容器；零内联补丁 | **PASS（六项）**：五场景（应用 / `sshd -t` / `sshd -T` / 账本逐字节且逐属性回滚 / 四类拒绝 + fail-closed / 容器密钥 SSH 连通）；`:101` 宿主 `/etc/ssh` sha 前后一致、未碰 8787 | 0.5.0 → 0.6.0 的运行时逻辑未改（见下），可作隔离能力基线。 |
| `kore/.agents/verify/c12-sshd-live-r79.md:5-7`、`:178-204` | ssh-guard 0.5.0 + 真 kored + privileged systemd 容器真 sshd | **PASS（6/6）**：apply → `sshd -t` / `sshd -T` → reload → 新会话行为变化 → rollback → 恢复；宿主零影响 `:201-202` | 同轮发现 D1/D2/D3（`:207-214`）：D1 连字符 method 键、D2 插件读本地账本路径错、D3 注释漂移；后续版本修复。 |
| `kore/.agents/verify/c12-ledger-live-r79.md:5-28` | ssh-guard 0.5.2 + kore 0.1.13 | **PARTIAL_PASS**：内核 `ledger-rollback-execute` 零硬链接回滚 PASS；但插件 `invoke rollback-hardening` 因 D4（`target_prefix` 尾斜杠被 `filepath.Clean` 校验拒绝）返回 400，BLOCKED | 证明内核账本链路可用；插件端点仍缺。 |
| `kore/.agents/verify/c12-d4-invoke-live.md:6-18`、`:161-175` | ssh-guard 0.5.3 + 隔离容器真 kored + 真 sshd | **PASS**：D4 修复后 `POST /api/v1/invoke/ssh-guard/ssh-guard.rollback-hardening` 返回 200（`rolled_back=true`、`operation=ledger-rollback-execute/file.remove`）；apply / rollback 全链、主配置 sha/mode 不变、reload 后密码登录恢复；宿主零写入 `:230-235` | **当前 0.6.0 的最新完整能力证据**；0.6.0 只加测试/元数据，未重跑容器。 |

**0.6.0 包体冒烟**：`kore/.agents/verify/install-uninstall-smoke.md:53` 在隔离 kored（0.1.13）上完成 ssh-guard 0.6.0 的安装 → 注册 → enable → disable → uninstall 全链（`depth_level=production`、sha `950cc2dd…`、`deleted=true`）。这证明 0.6.0 包可安装/可卸载，但**不覆盖 apply/rollback 全链**，不能替代 c12-d4 能力证据。

**0.6.0 的代码同一性**：`f3ad3c3`（0.6.0）的 `git show --name-only` 只含 `tests/**`、`info.json`、`manifest.json`、`CHANGELOG.md`、`README.md`，**没有任何非测试 `.go` 文件**；`62642f4` 只改 README/CONTRIBUTING/docs 文案。因此 0.5.3 的 c12-d4 全链证据可按「运行时逻辑未变」继承，但**不能声称 0.6.0 包体本身在容器里重跑过 apply/rollback**——这是证据时效性边界，不是功能缺陷。

### 4.2 `system:admin` 权限

| 环节 | file:line | 事实 |
| --- | --- | --- |
| 插件级能力 | `kore-plugin-ssh-guard/info.json:10-12` | `capabilities` 只有 `system:admin`；没有额外申请 `system:read` / `net:*` / `proc:*`。 |
| 方法级能力 | `kore-plugin-ssh-guard/info.json:13-26` | 12 项 `method_capabilities`；`apply-hardening` / `rollback-hardening` **故意不声明**（连字符键会被内核 `methodActionPattern` 拒绝）。 |
| 分发 | `kore-plugin-ssh-guard/methods.go:69-72`、`:84-92` | `apply-hardening` → `handleApplyHardening`；`rollback-hardening` → `handleRollbackHardening`；两动词在 `businessVerb` 白名单内。 |
| 内核回退 | `kore/internal/core/httpapi/invoke_capability.go:92-94`、`:157-177` | 方法级命中优先；未命中回退插件级 `capabilities`；ssh-guard 两方法未声明，故最终要求 `system:admin`。 |
| 内核测试 | `kore/internal/core/httpapi/method_capability_test.go:83-103` | `TestInvokeMethodCapabilityFallbackToPluginLevel` 断言未声明方法回退 admin、低权会话 403、且不触达 Invoke。 |
| 插件自检 | `kore-plugin-ssh-guard/banwrite_test.go:123-144` | `TestMethodCapabilitiesNoHyphenatedMethods` 锁定两动词必须仍可分发、且不得出现在 `method_capabilities`，并注释「未声明时回退插件级 `system:admin`」。 |
| 真机授权 | `kore/.agents/verify/c12-d4-invoke-live.md:120-121` | 安装/启用后 `granted_capabilities=["system:admin"]`；随后 apply / rollback 均 200（`:132-175`）。 |

判定：**权限链成立**。apply / rollback 走插件级 `system:admin` 是设计选择（内核不接受连字符方法键），不是漏声明；没有发现越权或绕过内核的路径。代价是权限粒度较粗（整个插件级 admin），但这是当前协议约束下的最小可行形状。

### 4.3 G14 对判级的影响

| 证据 | 事实 |
| --- | --- |
| `kore/docs/PARITY-GAP.md:88` | G14：「`apply-hardening` / `rollback-hardening` 已交付并有隔离验收；真写宿主 `/etc/ssh` + reload 未执行」；「受阻：等用户授权后跑一次，不自动执行」。 |
| `kore/docs/DECISIONS/0064-product-grading-17-3.md:140` | ssh-guard 升级前置：「先取得用户授权并完成一次真机宿主写入 + reload（G14），再谈升级」。 |
| `kore/docs/DECISIONS/0064-product-grading-17-3.md:143` | 「三条任一未解前，不得用『测试已齐』当作升级依据，也不得把三个仓标成生产级」。 |
| `kore/docs/DECISIONS/0070-waf-product-grade-18-2.md:187` | 被否方案 F：「借本次顺带把 ssh-guard / integrity 一起升」——「能力缺口未解：ssh-guard 真写宿主待授权（G14）……升级判据不是『测试已齐』而是能力面」。 |
| `kore/.agents/verify/c12-d4-invoke-live.md:230-235` | 所有写入在隔离容器；宿主 `/etc/ssh/sshd_config` sha 与基线一致、宿主 sshd 未重启。 |

判定：G14 是**产品分级的能力面前置**，不是测试缺口；隔离验收可以证明「机制可用」，但不能替代「真写宿主 + reload」。因此它**阻断产品级升级**，但不否定插件作为基础级「核心路径可用」。`depth_level=production` 元数据轴不受此条约束（两轴不同），但不得反向用作产品级证据。

---

## 5. 对照 ADR-0070 的「合成故障 + 实跑 PASS + CI」口径

| ADR-0070 要求 | ssh-guard 现状 | 判定 |
| --- | --- | --- |
| ① 四类边界齐备 + 进 CI | 四类齐备；boundary 29 RUN / 0 FAIL；`make check` / CI 真跑 | **满足** |
| ② 四类故障齐备（`kill -9` / 超时 / 磁盘满 / cgroup） | 前三类有；cgroup 无文件无测试；磁盘满为 UDS 507 合成 | **不满足** |
| ② 实跑 PASS | fault 34 RUN / 0 FAIL / exit 0 | 满足（但只覆盖已有三类+附加类） |
| ② 进 CI | `go test ./...` 含 fault，CI 调 `make check` | 满足 |
| 合成故障须披露（B1 口径） | 磁盘满合成；README/CHANGELOG 未披露，反而称「四类故障注入」 | **不满足披露要求** |
| 能力面 / G14 | 真写宿主 + reload 未执行 | **不满足**，且是 ADR-0070 §6F 的独立否决项 |

**回答「合成故障 + 实跑 PASS + CI 是否可判满足」**：
- 按 ADR-0070 的门禁口径（`kore/docs/DECISIONS/0070-waf-product-grade-18-2.md:112`），② 的「满足」= **四类齐备 + 实跑 PASS + 进 CI**，三者是**合取**；ssh-guard 在「四类齐备」这一步就不成立，所以**不能判满足**。
- 即使把 cgroup 补上，也**不能只凭这三项升级**：ADR-0070 §6F 明确把 G14 作为能力面否决项，ADR-0064 §2.4 也要求真机宿主写入 + reload。合成故障 + PASS + CI 是**必要条件**，不是充分条件；且合成性质必须显式披露。
- 当前 `presets-check` 的 23/23 绿灯是**判据②存在性口径**的产物，不是「四类齐备」的证明；不能拿它替代 §6.1 ② 的判定。

---

## 6. 结论：不升级（产品分级维持 18/2）

**结论：不升级。** 理由按优先级：

1. **判据②硬缺口**：cgroup 超限无测试、无文件；按 `PLUGIN-CATALOG.md:90` ② 直接不满足。
2. **能力面前置未解**：G14 真写宿主 `/etc/ssh` + reload 未执行；ADR-0064 §2.4 与 ADR-0070 §6F 均明确「测试已齐不是升级依据」。
3. **合成故障未披露**：磁盘满为 UDS 桩 507；kill 只断言进程退出、未断言 §8 DoD 的退避重启；README/CHANGELOG 却写「四类故障注入」。
4. **两轴混淆**：0.6.0 的 `depth_level` 变更只是元数据轴（basic → production），同轮另补测试；这不是 CATALOG §6.1 的产品分级升级。产品分级仍是 **18 生产级 / 2 基础级（ssh-guard / integrity）**。

**对 0.6.0 的定性**：测试补强 + 元数据轴升级；不是产品级升级。`depth_level=production` 可保留（G-20 元数据门禁只要求 `tests/fault/` 存在 + boundary 四类，见 `kore/AGENTS.md:56`；ssh-guard 均满足），但文档不得写成「产品已升生产级」。

---

## 7. 文档同步清单

### 7.1 本轮「不升级」需要修正的文档（建议同轮做）

| 文件:行 | 现状 | 应改为 |
| --- | --- | --- |
| `kore-plugin-ssh-guard/README.md:227-232` | 「0.6.0 起补齐……G-20 判据②（故障注入）达标」；「已升生产级……`tests/fault/` 覆盖四类故障注入」 | 明确区分两轴：① G-20 门禁存在性口径可称「fault 目录存在」；② CATALOG §6.1 ② 四类口径**未达标**（cgroup 缺）。写明「产品分级仍为基础级；`depth_level=production` 是元数据轴」。 |
| `kore-plugin-ssh-guard/CHANGELOG.md:8-13` | 「深度等级 basic → production」「补齐四类故障注入（G-20 判据②）」 | 改为「元数据 `depth_level` basic → production；产品分级不变」「补齐 kill / timeout / 磁盘满（合成）+ 非法输入 / 权限 / 内核账本错误类；cgroup 超限延 v1.1」。 |
| `kore/docs/PARITY-GAP.md:40` | ssh-guard **0.5.3** | 更新为 **0.6.0**（G15 版本漂移；waf-index 审计已记录同项）。 |
| `kore/docs/PLUGIN-MATURITY.md:95` | 「`sshd_config` 写路径依赖 ADR-0028（未实施，挂 v1.1）」 | 写路径已在 0.5.x 落地并有隔离验收；改为「已交付，真写宿主待 G14 授权」或保留历史快照并加当前注记。 |
| `kore/docs/PLUGIN-MATURITY.md:16` | 版本快照 ssh-guard 0.3.1（头部声明为历史） | 可不改；若做 G15 清理，补当前 0.6.0 注记。 |

**不改**（本轮维持 18/2，计数与名单不动）：`kore/docs/PLUGIN-CATALOG.md:81-90`、`kore/docs/DECISIONS/0064`、`0070`、`kore/docs/V1-GOALS.md:23-25`、`kore/docs/ROADMAP.md:105/172-173/345/360`、`kore/AGENTS.md:4`、`kore/README.md:65`、`kore/docs/FEATURE-PARITY.md:21/42`、`kore/docs/PARITY-GAP.md:11/14`、`kore/scripts/copy-consistency-check.sh` 的 `EXPECT`。

### 7.2 若未来升级（触发后必须同轮同步）

按 ADR-0064 §7 #1 / ADR-0070 §8 #4，任一基础级升 production 必须新开 ADR 并同轮改：

1. `kore/docs/PLUGIN-CATALOG.md:81-90`：18/2 → 19/1，名单、计数、升级判据句、剩余数量。
2. `kore/docs/DECISIONS/0064-product-grading-17-3.md`：§8 append-only 注记（不改原文）。
3. 新 ADR（记录证据、附条件、技术债、复审条件）。
4. `kore/docs/V1-GOALS.md:23-25`、`kore/docs/ROADMAP.md:105/172-173/261/345/360`、`kore/AGENTS.md:4`、`kore/README.md:65`。
5. `kore/docs/FEATURE-PARITY.md:21/42`、`kore/docs/PARITY-GAP.md:11/14/40/48/109`、`kore/docs/PLUGIN-MATURITY.md:19/68/95`。
6. `kore/scripts/copy-consistency-check.sh` 的 `EXPECT` 常量与自测。
7. `kore-plugins` 索引 / 预设：产品分级不改 `depth_level` 与索引字段，通常无需重签；若同轮改元数据才需要。

### 7.3 技术债 / 缺口登记

| ID | 级别 | 缺口 | 证据 | 处置 / 复审 |
| --- | --- | --- | --- | --- |
| T1 | **P0（阻断②）** | cgroup 超限故障注入缺失 | `tests/fault/fault_test.go:7`；`grep -rni cgroup tests/` 仅注释 | 新增 `tests/fault/cgroup_test.go`：优先 cgroup v2 真限制（`memory.max` / `pids.max`），至少要有明确标注的合成桩；复跑 34+ RUN 并重审 §6.1 ②。 |
| T2 | **P0（阻断产品升级）** | G14 真写宿主 + reload 未执行 | `PARITY-GAP.md:88`；C12 全部为隔离容器 | 用户授权后，在短窗口对宿主 `/etc/ssh/sshd_config.d/` 做一次 apply + `sshd -t` + reload + 回滚，记录前后 sha / 模式 / 连通性；再新开 ADR。 |
| T3 | P1（披露） | 磁盘满为 UDS 507 合成，README 未披露 | `tests/fault/diskfull_test.go:5-6`、`:24`；`README.md:227-232` | 按 ADR-0070 B1 同口径标注「合成故障，非真实 ENOSPC」；或补真实只读盘 / ENOSPC 用例。 |
| T4 | P1（§8 DoD） | kill 只断言进程退出，未断言 supervisor 退避重启 / `failed` 不无限重拉 | `tests/fault/fault_test.go:171-186`；`PLUGIN-CATALOG.md:114`；ADR-0071 已实现内核侧 | 增加 supervisor 级 kill→1s/2s/4s 重启→耗尽 `failed` 断言；或按 ADR-0070 B2 先例登记为非阻断技术债并披露。 |
| T5 | P1（门禁） | `presets-check` 判据②只查 `tests/fault/` 存在，不查四类、不真跑 | `scripts/presets-check.sh:560-565`；本次 23/23 绿灯 | 给判据②加四类静态检查（对齐 ① 的分类器）或加 fault 真跑；否则 23/23 不能证明 §6.1 ②。 |
| T6 | P2（证据时效） | 0.6.0 未在容器重跑 c12 全链 | `f3ad3c3` 只改 tests/metadata；`c12-d4` 是 0.5.3 | 若发布要求「包体本身 E2E」，用 0.6.0 dist 重跑 `c12-d4` 同脚本；否则在报告中明示「逻辑等同 0.5.3」。 |
| T7 | P2（权限粒度） | apply/rollback 只能回退插件级 `system:admin`，无方法级更细能力 | `info.json:10-26`；`invoke_capability.go:157-177`；`banwrite_test.go:123-144` | 协议层支持连字符 / 方法级别名后再收窄；当前按设计接受，不作为升级阻断。 |

---

## 8. 命令、退出码与 RUN 摘要

环境：`go version go1.26.8 linux/amd64`；所有插件测试均 `GOWORK=off`。

```text
# 1) 合并复跑（boundary + fault）
$ cd kore-plugin-ssh-guard
$ GOWORK=off go test -count=1 -v ./tests/boundary/... ./tests/fault/...
EXIT=0
RUN=63  TOP_PASS=32  FAIL=0

# 2) 分仓复跑
$ GOWORK=off go test -count=1 -v ./tests/boundary/...
EXIT=0  RUN=29  TOP_PASS=13  FAIL=0
$ GOWORK=off go test -count=1 -v ./tests/fault/...
EXIT=0  RUN=34  TOP_PASS=19  FAIL=0

# 3) 仓门禁
$ make check
EXIT=0
gofmt: clean
ok  .../kore-plugin-ssh-guard                0.090s
ok  .../kore-plugin-ssh-guard/tests/boundary 0.295s
ok  .../kore-plugin-ssh-guard/tests/fault    2.309s
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  .../kore-plugin-ssh-guard/tests/boundary 1.373s

# 4) kore 生产级声明门禁
$ cd ../kore && bash scripts/presets-check.sh
EXIT=0
[INFO] production 声明核对: 23 条 · 判据①②全满足 23 条
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0
presets-check: 8 pass, 0 warn, 0 fail
```

顶层 `=== RUN` 清单（32 条；另有 31 条子用例，合计 63 条）：

```text
# tests/boundary（13）
=== RUN   TestBoundaryConcurrentInstances
=== RUN   TestBoundaryConcurrentCallsSameSession
=== RUN   TestBoundaryOversizedFrameKillsPlugin
=== RUN   TestBoundaryOversizedParamsRejected
=== RUN   TestBoundaryFileDescriptorsBounded
=== RUN   TestBoundaryMalformedParamsFailClosed
=== RUN   TestBoundaryPermissionDenied
=== RUN   TestBoundaryReadOnlySurface
=== RUN   TestBoundaryDropInNameLength
=== RUN   TestBoundaryFileWriteContentLimits
=== RUN   TestBoundarySSHDValidatorLimits
=== RUN   TestBoundarySSHDEmptyAndLineEndings
=== RUN   TestBoundaryTargetPrefixClean

# tests/fault（19）
=== RUN   TestDiskFullControlledWriteFailure
=== RUN   TestDiskFullLedgerChannelFailure
=== RUN   TestDiskFullLedgerOutcomeFailed
=== RUN   TestDiskFullWhitelistPersistDegraded
=== RUN   TestKillFault
=== RUN   TestTimeoutFault
=== RUN   TestGarbageFrameFault
=== RUN   TestOversizedFrameFault
=== RUN   TestInvalidParamsFailClosed
=== RUN   TestKernelLedgerNotFoundOutcome
=== RUN   TestKernelLedgerRejectedUnsafeOutcome
=== RUN   TestKernelRollbackMidwayFailure
=== RUN   TestKernelLedgerUnknownOutcome
=== RUN   TestKernelLedgerMissingResult
=== RUN   TestKernelProtocolErrorPassthrough
=== RUN   TestCorruptLocalLedgerNotTrusted
=== RUN   TestPermissionNoChannel
=== RUN   TestPermissionKernelDenies
=== RUN   TestPermissionConfirmTokenNeverEchoed
```

---

## 9. 诚实边界

1. 本审计**只读**：未改代码 / 测试 / 配置 / 索引 / 宿主 `/etc/ssh`，未启停宿主 sshd，未 push；唯一写域为本文件。
2. 未重放 C12 容器写操作（容器 / harness 已由原报告清理），能力面结论采信既有 G-09 验收报告 + 源码锚点，不把「报告写了 PASS」扩写成「本轮重跑 PASS」。
3. 未运行真实 cgroup 超限、真实 ENOSPC、宿主真写；这些正是缺口，不是被隐藏的通过项。
4. 测试日志只在本地 `/tmp`，未提交；报告中保留命令、退出码、计数与顶层 RUN 清单。
5. `kore` 工作树在审计期间有并发 agent 的未提交改动（`docs/CORE.md`、`docs/PLUGIN-PROTOCOL.md`、`internal/core/httpapi/*` 等）；本审计只依赖 `docs/PLUGIN-CATALOG.md`、`docs/DECISIONS/0064/0070/0071`、`docs/PARITY-GAP.md`、`scripts/presets-check.sh` 与插件仓，未触碰上述并发改动。
6. 本报告不把 `depth_level=production` 当作产品分级；两轴口径按 ADR-0064 §1.5 `:101` 与 ADR-0070 §1.5 `:78`。
