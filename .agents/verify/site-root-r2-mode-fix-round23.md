---
title: "R2 回派修复：dir_provision 四位 mode（setuid/setgid/sticky）幂等误判 —— VM 门禁全绿，未提交"
date: 2026-12-12
owner: site-root-r2-modefix（R2 原 owner，G-08 回派，不跨角色）
gate: G-07 / G-08 / G-09 / G-29
status: 源码修复完成、VM 门禁全绿；**是否发版由 lead 裁决**（已发版 v0.1.19 不含本修复）
---

# R2 四位 mode 修复报告（round23 / G-08 回派）

## 0. 结论先行

- **R5-b 产品缺陷已修复并实证**：`4755` / `2755` / `1755` 目录、docroot 内嵌 `4755` 文件，现全部 `REJECT`（`E_INVALID`），不再返回 HTTP 200 幂等 no-op；审计 end 回显真实四位 mode，不再谎报 `mode=0755 created=false`。
- **验证口径**：按用户规范在临时 Ubuntu 24.04.5 VM 内执行（宿主只读、只回读证据）；`gofmt` / `go vet ./...` / `go test -count=1 -timeout 200s ./...` / `-race`（privilege + 全仓）/ 四位 mode `-v` 逐条，**全部 exit 0**，既有测试零回归。
- **写域**：只改 `internal/core/privilege/dirprovision.go`、`internal/core/privilege/dirprovision_test.go` 与本报告；未改 `internal/platform/linux_verify.go`（见 §2 影响面评估），未碰 ADR / 门禁脚本 / 插件仓 / 运行态；**未提交、未 push、未 tag**。
- **发版裁决（必须 lead 决定）**：这是源码修复，**已发布的 v0.1.19 tag 不含本修复**。可选 ① 新 patch 版本 v0.1.20（含修复后重跑 R5 全绿再放行默认根切换）或 ② 按 ADR-0079 §9 #1「攻击面扩大且不可缓释 → 转 §4 方案 B」（site 默认根继续 `/var/www/<domain>`）。本 agent 不预断。

## 1. 根因（R5 实证 → 源码定位）

| 项 | 事实 |
| --- | --- |
| 缺陷现象 | R5 报告 `site-root-r5-round23.md` §3.1 RT-8 / §3.2 RT-13~15：已存在 `4755`/`2755`/`1755` 目录、含 `4755` 文件 docroot 全部 HTTP 200；审计写 `owner=kore-site mode=0755 created=false` |
| 直接根因 | `verifyExistingDir` 原 `:228` 用 `info.Mode().Perm() != mode`。Go 的 `Perm()` **只返回 `0777` 三位位**，剥掉 `os.ModeSetuid`(4xxx)/`os.ModeSetgid`(2xxx)/`os.ModeSticky`(1xxx)，于是 `4755` 被当成 `0755` 通过幂等判定 |
| 同源根因 | 目标内嵌文件原 `:247` `VerifyOwner(..., entryInfo.Mode().Perm())` 同样看不见特殊位，docroot 里的 setuid 工具被当成普通内容接受 |
| 审计谎报 | 幂等 outcome 原写死请求常量 `mode`（0755），end 审计 `%04o` 原样回显；R5 读到 `4755` 目录的 `mode=0755 created=false` |
| 平台函数 | `internal/platform/linux_verify.go:43` `VerifyOwner` 也用 `Perm()`；但**未修改**它——它是 filewrite / filedelete 等调用的公共函数，改动会波及其它调用方。按回派要求，在 `dirprovision.go` 内用完整 `info.Mode()` + 显式特殊位判定收口，平台函数保持原状 |
| 判据 | ADR-0079 §2.1「目录仅 0755；无 setuid/setgid/sticky」、§4 #2「可建 setuid 位 → 重审形状；不可缓释则转 B」；R2 原单测只覆盖 `0777`，未覆盖四位 mode |

## 2. 修复 diff（完整 249 行见 `git diff`；此处为关键 hunk）

### 2.1 `dirprovision.go`

```diff
+const dpSpecialBits = os.ModeSetuid | os.ModeSetgid | os.ModeSticky
+func dpModeBits(mode os.FileMode) os.FileMode {
+    return mode & (os.ModePerm | dpSpecialBits)
+}
+func dpModeText(mode os.FileMode) string { /* 特殊位 + Perm() → 四位八进制文本 */ }

 func verifyExistingDir(...) error {
-    if info.Mode().Perm() != mode {
-        return dpErr(..., "目录已存在但权限是 %04o ...", info.Mode().Perm(), mode)
+    actual := dpModeBits(info.Mode())
+    if actual != dpModeBits(mode) {
+        return dpModeErr(actual, "目录已存在但权限是 %s（要求 %s，且不得含 setuid/setgid/sticky 位），拒绝静默 chown",
+            dpModeText(actual), dpModeText(mode))
     }
     ...
+    entryBits := dpModeBits(entryInfo.Mode())
+    if entryBits&dpSpecialBits != 0 {
+        return dpModeErr(entryBits, "目录含 setuid/setgid/sticky 位的内容（拒绝接管）：%s（mode=%s）", ...)
+    }
     if err := opts.VerifyOwner(entryPath, ..., entryInfo.Mode().Perm()); err != nil { ... }
 }

-  幂等 outcome: Mode: mode（请求常量 0755）
+  幂等 outcome: Mode: dpModeBits(info.Mode())（实际看到的完整四位 mode）

  // begin 审计前移到收口/幂等判定之前：冲突被拒仍有一对 begin/end
-  endArgv: "... mode=%04o created=%t" (outcome.Mode)
+  endArgv: "... mode=%s created=%t" (dpModeText(outcome.Mode))
+  拒绝路径: endArgv = "<argv> (mode=<真实四位> 拒绝)"  // modeSeen 来自 dpModeErr
```

### 2.2 `dirprovision_test.go`

新增表驱动 `TestDirProvisionFourDigitModeBits`（10 条）：0755 幂等 ACCEPT；0777 / 0775 REJECT；目录 `4755`/`2755`/`1755`/`6755` REJECT；docroot 内嵌 `4755`/`2755`/`1755` 文件 REJECT。每条同时断言：① 返回 `E_INVALID`；② 拒绝文案含真实四位 mode；③ end 审计 `mode=<真实四位>`；④ 拒绝路径不 chmod/chown、不走 exec、不写账本；⑤ 特殊位确实落盘（否则用例无证明力）。

### 2.3 影响面评估

- `platform.VerifyOwner` **未改**：其 `Perm()` 语义被 filewrite / filedelete 依赖，改公共函数会波及无关调用方；特殊位判定全部落在 `dirprovision.go`，闭环完整。
- begin 审计前移只影响 `dirprovision` 一条执行路径：原来「冲突拒绝时无审计」，现在有一对 begin/end（end `exit_code=-1`、`mode=<真实值> 拒绝`）；fail-closed 属性不变（审计写不进去仍不落盘）。
- 新建目录路径不动：仍 `MkdirAll(0755)` → `Access.Own` chmod 0755，特殊位不会由本动作产生。

## 3. 四位 mode 反例逐条原文（VM 内 `go test -v`；命令与退出码见 §4）

```text
=== RUN   TestDirProvisionFourDigitModeBits
=== RUN   TestDirProvisionFourDigitModeBits/正常_0755_幂等_ACCEPT
    dirprovision_test.go:476: ACCEPT 正常 0755 幂等 ACCEPT | end=dir_provision example.com → /tmp/.../sites/example.com (owner=kore-site mode=0755 created=false)
=== RUN   TestDirProvisionFourDigitModeBits/目录_0777_group/other-writable_REJECT
    dirprovision_test.go:490: REJECT 目录 0777 group/other-writable REJECT: 受控目录预置被拒绝：目录已存在但权限是 0777（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=0777 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/目录_0775_group-writable_REJECT
    dirprovision_test.go:490: REJECT 目录 0775 group-writable REJECT: 受控目录预置被拒绝：目录已存在但权限是 0775（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=0775 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/目录_setuid_4755_REJECT
    dirprovision_test.go:490: REJECT 目录 setuid 4755 REJECT: 受控目录预置被拒绝：目录已存在但权限是 4755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=4755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/目录_setgid_2755_REJECT
    dirprovision_test.go:490: REJECT 目录 setgid 2755 REJECT: 受控目录预置被拒绝：目录已存在但权限是 2755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=2755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/目录_sticky_1755_REJECT
    dirprovision_test.go:490: REJECT 目录 sticky 1755 REJECT: 受控目录预置被拒绝：目录已存在但权限是 1755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=1755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/目录_setuid+setgid_6755_REJECT
    dirprovision_test.go:490: REJECT 目录 setuid+setgid 6755 REJECT: 受控目录预置被拒绝：目录已存在但权限是 6755（要求 0755，且不得含 setuid/setgid/sticky 位），拒绝静默 chown | end=dir_provision example.com (mode=6755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/docroot_内嵌_setuid_4755_文件_REJECT
    dirprovision_test.go:490: REJECT docroot 内嵌 setuid 4755 文件 REJECT: 受控目录预置被拒绝：目录含 setuid/setgid/sticky 位的内容（拒绝接管）：/tmp/.../sites/example.com/tool（mode=4755） | end=dir_provision example.com (mode=4755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/docroot_内嵌_setgid_2755_文件_REJECT
    dirprovision_test.go:490: REJECT docroot 内嵌 setgid 2755 文件 REJECT: 受控目录预置被拒绝：目录含 setuid/setgid/sticky 位的内容（拒绝接管）：/tmp/.../sites/example.com/tool（mode=2755） | end=dir_provision example.com (mode=2755 拒绝)
=== RUN   TestDirProvisionFourDigitModeBits/docroot_内嵌_sticky_1755_文件_REJECT
    dirprovision_test.go:490: REJECT docroot 内嵌 sticky 1755 文件 REJECT: 受控目录预置被拒绝：目录含 setuid/setgid/sticky 位的内容（拒绝接管）：/tmp/.../sites/example.com/tool（mode=1755） | end=dir_provision example.com (mode=1755 拒绝)
--- PASS: TestDirProvisionFourDigitModeBits (0.00s)
    --- PASS: .../正常_0755_幂等_ACCEPT (0.00s)
    --- PASS: .../目录_0777_group/other-writable_REJECT (0.00s)
    --- PASS: .../目录_0775_group-writable_REJECT (0.00s)
    --- PASS: .../目录_setuid_4755_REJECT (0.00s)
    --- PASS: .../目录_setgid_2755_REJECT (0.00s)
    --- PASS: .../目录_sticky_1755_REJECT (0.00s)
    --- PASS: .../目录_setuid+setgid_6755_REJECT (0.00s)
    --- PASS: .../docroot_内嵌_setuid_4755_文件_REJECT (0.00s)
    --- PASS: .../docroot_内嵌_setgid_2755_文件_REJECT (0.00s)
    --- PASS: .../docroot_内嵌_sticky_1755_文件_REJECT (0.00s)
PASS
ok  github.com/pengtang1024/kore/internal/core/privilege  0.006s
EXIT[four-digit-v]=0
```

> 原文完整保留在 VM 取证日志；上面 `/tmp/...` 为绝对路径省略（原文含 `t.TempDir()` 随机段），逐条 mode 与 REJECT/ACCEPT 判定一字未改。

## 4. VM 门禁：命令 + 退出码 + 关键输出

环境：VM `kore-modefix`（Ubuntu 24.04.5 LTS，192.168.122.90），Go 官方 tarball `go1.26.8.linux-amd64.tar.gz`（`tar -hxzf` 解引用，SHA `d0f743b3…b57b`，与 R5 同包同 sha），`gcc 13.3.0`，源码 `git archive HEAD` + 覆盖两个未提交文件（宿主/VM sha256 一致：`c8d4e97c…`/`d533358b…`），`make web-dist` 补 embed 产物后执行。

| # | 命令（VM 内 `cd /home/kore/w/kore`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `gofmt -l internal/core/privilege/dirprovision.go internal/core/privilege/dirprovision_test.go` | `EXIT[gofmt]=0` | `gofmt_output=[]` |
| 2 | `go vet ./...` | `EXIT[vet]=0` | 无输出 |
| 3 | `go test -count=1 -timeout 200s ./...` | `EXIT[test-all]=0` | 16 包 ok + `web [no test files]`，`internal/core/privilege 2.546s` |
| 4 | `CGO_ENABLED=1 go test -race -count=1 -timeout 200s ./internal/core/privilege/...` | `EXIT[race-privilege]=0` | `ok .../internal/core/privilege 3.564s` |
| 5 | `go test -v -count=1 -timeout 200s -run '^TestDirProvisionFourDigitModeBits$' ./internal/core/privilege/` | `EXIT[four-digit-v]=0` | §3 逐条原文，10/10 PASS |
| 6 | `CGO_ENABLED=1 go test -race -count=1 -timeout 200s ./...` | `EXIT[race-all]=0` | 16 包 ok，零 DATA RACE；`cmd/kored 77.626s`、`httpapi 57.197s`、`privilege 3.581s` |

全程 `EXIT[ssh-verify]=0`；首轮因 harness 120s 默认超时中断（日志留痕），显式放大超时后重跑全绿，无失败用例被重试抹平。

## 5. VM 基础设施与清理

```text
EXIT[disk]=0          # qemu-img create -b noble.img -F qcow2 modefix.qcow2 20G
EXIT[seed-copy]=0     # cloud-localds seed.iso（kore 用户 + 一次性 ed25519 公钥，无口令）
EXIT[virt-install]=0  # --import --osinfo generic --network network=default --noautoconsole
EXIT[dominfo]=0       # Id 17，状态 运行，内存 4 GiB
EXIT[ssh]=0           # uid=1000(kore)，PRETTY_NAME=Ubuntu 24.04.5 LTS
EXIT[apt]=0 / EXIT[tar]=0 / EXIT[go]=0  # gcc + Go 1.26.8 官方 tarball
EXIT[archive]=0 / EXIT[scp-src]=0 / EXIT[scp-mod]=0 / EXIT[extract]=0 / EXIT[overlay]=0 / EXIT[web-dist]=0
```

清理（已执行）：`virsh destroy kore-modefix` → `EXIT[destroy]=0`；`virsh undefine kore-modefix` → `EXIT[undefine]=0`；`virsh vol-delete --pool kore-evidence modefix.qcow2` → `EXIT[vol-qcow2]=0`；`virsh vol-delete --pool kore-evidence modefix-seed.iso` → `EXIT[vol-seed]=0`。剩余域仅 `tiny10-live` / `win11-live`（既有，未触碰），`vol-list | grep modefix` → `NONE`。工作区 `.tmp/modefix-vm/`（一次性 key / seed / 脚本 / 日志）已 `rm -rf` → `SCRATCH_GONE=YES`。宿主只读复核：`curl 127.0.0.1:8787/-/healthz → 200`、`systemctl show kore.service -p MainPID → 2469315`（与 R5 报告同值，未变）。

## 6. 发版裁决（lead 必读）

- **本修复是源码改动，未提交、未 push、未 tag。** 已发版 `v0.1.19` tag **不含**本修复；site 0.12.0 的 `requires_kore >=0.1.19` 区间仍指向含缺陷内核。
- 选项 ①：把这两个文件作为新 patch 版本 `v0.1.20` 发出（语义化 fix → patch），site `requires_kore` 下界是否抬到 `>=0.1.20` 需同步评估 G-14；再由独立 verifier 重跑 R5 全绿后，才可按 ADR-0079 §3.2 放行默认根切换。
- 选项 ②：按 ADR-0079 §9 #1 判定「可建 setuid 位」攻击面在已发版中不可缓释 → 转 §4 方案 B，site 默认根继续 `/var/www/<domain>`，本修复作为后续版本的安全加固。
- 本 agent 只做实现与验证，**不替 lead 裁决**；ADR 状态行、BOARD、CHANGELOG、版本文件均未改。

## 7. 未验证 / 边界

- 本轮是 VM 内 Go 层验证（`Service.Execute` → `provisionDir` 同一执行链），**未重跑 R5 的真 HTTP + 真 nginx E2E**；需独立 verifier 在含修复的构建上复跑 R5-b 四条 HTTP 反例并回读审计，才能判定 R5 转全绿。
- 未做 TOCTOU 压测、macOS 祖先软链 fail-closed、backup restore E2E（与 R5 §5 边界一致）。
- 未提交 / push / tag；未改任何其它源码、插件仓、ADR、门禁脚本、配置或运行态。

## 8. 证据索引

- 规格：`kore/.agents/specs/0016-r5-siteroot-e2e/spec.md`；R5 缺陷报告：`kore/.agents/verify/site-root-r5-round23.md` §0 / §3。
- 本报告：`kore/.agents/verify/site-root-r2-mode-fix-round23.md`。
- VM 原始门禁日志 / diff / seed / key / 脚本：临时 `.tmp/modefix-vm/`，已按 §5 删除（逐条原文与退出码已固化于本报告 §3/§4，可据命令复跑）。