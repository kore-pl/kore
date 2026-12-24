# 第 20 段 usability A1 `waf` 插件 e2e 失败根因（round23 独立复跑定性）

> 角色：verifier（独立调查）；只读定性，**未改任何代码 / 未提交 / 未 push / 未碰 8787 / 未跑 KORE_REAL_FAULT / 未打印凭据**。
> 背景：`kore/.agents/verify/post-fix-gate-mem-round23d.md:84-92,164` 记录 A1 waf 只有聚合行 `FAIL … 0.196s`，未复跑、未定性。本文补齐用例级原文与结论。

## 1. 结论（先给答案）

**① 环境性失败，且是 A1 门禁的假阳性（false positive）——不是产品缺陷，也不是断言过时 / 夹具缺失。**

- 直接根因：测试进程 `CapEff=0000000000000000` + `NoNewPrivs=1`，`unshare -rn`（CLONE_NEWUSER|NEWNET + uid 映射）被内核以 **EPERM** 拒绝，原文 `unshare: unshare 失败: 不允许的操作`。宿主 sysctl 并未禁用 userns（`unprivileged_userns_clone=1`、`max_user_namespaces=2147483647`），故属本会话执行环境的能力限制，而非宿主内核配置。
- A1 真正要验的零参数写用例 **PASS**：`--- PASS: TestToggleZeroParamWriteReachesExecutionPlane (0.00s)`（`internal/wafop/zeroparam_test.go:25`）。
- `tests/e2e` 的 FAIL 发生在 **TestMain 进程级 setup**，早于任何用例运行：该包根本没有 `Test*ZeroParam` 用例；A1 的 `./...` 把整个包拉进来，TestMain 无条件下发 `unshare -rn` 重跑自身，失败即 `os.Exit(1)`（`tests/e2e/harness_test.go:129-148`）。若绕过这次重-exec，3 个 e2e 用例全部以「环境缺失」干净 SKIP、包 exit 0（见 §3.3）。
- 聚合行没有根因原文的原因：`usability-check.sh:139` 只取 `(stdout+stderr)` **最后 3 行**；`unshare: …` 是倒数第 4 行，被截掉，只剩 `FAIL … / ok … / FAIL`。

## 2. 判据源与失败对象

- `kore/scripts/usability-check.sh:112-140`：`a1()` 先扫 `func Test\w*ZeroParam`，再对每个插件仓执行 `["go","test","-run","ZeroParam","-count=1","./..."]`（`GOWORK=off`，超时默认 120 s）；返回码非 0 时取最后 3 行拼成 `ZeroParam 真跑失败: …`（`:138-140`）。
- 存量清单 `kore/scripts/usability-pending.txt`：**没有任何 `A1` 条目**；第 22 行注释记录 waf 等九仓已于 2026-11-24 补 in-process ZeroParam 用例并移出清单、转硬判据。当前 waf 仅有 `A2 waf`（:49）与 `A3 waf 23`（:60）。因此 A1 waf 失败按脚本口径是「新增违规 → FAIL」，make check 第 20 段按 WARN 不阻断。
- 失败包 `tests/e2e` 实际内容：`TestMain`（`harness_test.go:103`）+ 3 个真机用例（`rule_e2e_test.go:75,140,282`），均无 `ZeroParam` 字样。TestMain 在 `nftUsable()` 为 false 且 `unshare` 存在时执行 `unshare -rn <self>`（`:139-141`），子进程非 0 退出则 `os.Exit(exitErr.ExitCode())`（`:142-145`）。

## 3. 复跑命令 / 退出码 / 关键输出

统一隔离环境（只写 `.tmp`）：

```
GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-deps-container
GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/waf-e2e-r23/gomodcache
GOWORK=off
```

### 3.1 精确复现 A1（加 `-v -timeout 120s`，仅增输出、不改行为）

```
$ cd kore-plugin-waf && go test -run ZeroParam -count=1 -timeout 120s -v ./...
exit=1
```

完整原文 20 行存 `kore/.tmp/waf-e2e-r23/a1-isolated.log`；关键段：

```text
testing: warning: no tests to run
PASS
ok  	github.com/pengtang1024/kore-plugin-waf/tests/boundary	0.005s [no tests to run]
unshare: unshare 失败: 不允许的操作
FAIL	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.536s
testing: warning: no tests to run
PASS
ok  	github.com/pengtang1024/kore-plugin-waf/tests/fault	0.004s [no tests to run]
FAIL
```

**用例级观察**：`tests/e2e` 一段里**没有任何 `=== RUN` / `--- FAIL`** —— 失败发生在 TestMain 的 `unshare -rn` 重-exec（进程级），不是某条断言失败。这与原记录 `FAIL … 0.196s`（冷/热缓存差异导致耗时不同）是同一失败。

同时，A1 的目标用例确实绿：

```text
=== RUN   TestToggleZeroParamWriteReachesExecutionPlane
--- PASS: TestToggleZeroParamWriteReachesExecutionPlane (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-waf/internal/wafop	0.005s
```

### 3.2 环境能力直接探测

```
$ unshare -rn true
exit=1
unshare: unshare 失败: 不允许的操作
```

```text
$ grep -E 'NoNewPrivs|Seccomp|CapEff' /proc/self/status
CapEff:	0000000000000000
NoNewPrivs:	1
Seccomp:	0
Seccomp_filters:	0
$ cat /proc/sys/kernel/unprivileged_userns_clone
1
$ cat /proc/sys/user/max_user_namespaces
2147483647
```

→ 无 seccomp 过滤器、宿主允许非特权 userns；阻止点是本进程 **零能力 + no_new_privs**，`unshare -r -n` 需要的 uid/gid 映射与 netns 能力不可得。

### 3.3 反证：绕过 TestMain 重-exec 后，用例全部干净 SKIP

```
$ WAF_E2E_PRIVATE_NETNS=1 go test -v -count=1 -timeout 120s ./tests/e2e/
exit=0
```

用例级原文（存 `kore/.tmp/waf-e2e-r23/e2e-bypass-netns.log`）：

```text
=== RUN   TestPluginLoadsAndDeclaredMethodsDispatch
    rule_e2e_test.go:76: 环境缺失：当前进程无 nft 权限且 unshare -rn 不可用（无 cap_net_admin / 无 userns）。已尝试的替代路径：unshare -rn 私有 netns（uid 0 + 独立 nftables）。本用例不做假数据顶替；请在有 root 或 userns 的宿主上重跑。
--- SKIP: TestPluginLoadsAndDeclaredMethodsDispatch (0.01s)
=== RUN   TestRuleAddToggleRemoveAgainstRealNft
    rule_e2e_test.go:141: 环境缺失：当前进程无 nft 权限且 unshare -rn 不可用（无 cap_net_admin / 无 userns）。已尝试的替代路径：unshare -rn 私有 netns（uid 0 + 独立 nftables）。本用例不做假数据顶替；请在有 root 或 userns 的宿主上重跑。
--- SKIP: TestRuleAddToggleRemoveAgainstRealNft (0.00s)
=== RUN   TestRuleAddRejectsInjectionOnRealNft
    rule_e2e_test.go:283: 环境缺失：当前进程无 nft 权限且 unshare -rn 不可用（无 cap_net_admin / 无 userns）。已尝试的替代路径：unshare -rn 私有 netns（uid 0 + 独立 nftables）。本用例不做假数据顶替；请在有 root 或 userns 的宿主上重跑。
--- SKIP: TestRuleAddRejectsInjectionOnRealNft (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-waf/tests/e2e	0.013s
```

`WAF_E2E_PRIVATE_NETNS=1` 只是让 TestMain 走 `:104-105` 的「已在 netns 内」早退分支，**不改任何源码、不造假数据**；用例自身按 `requireNft()`（`harness_test.go:531-538`）正确 SKIP。这证明：断言与夹具没坏，产品代码没被判失败，唯一变量是 TestMain 的 `unshare -rn` 能否成功。

## 4. 三类定性依据

| 分类 | 判定 | 依据 |
|---|---|---|
| ① 环境性 | **成立（根因）** | 同命令在可写 GOCACHE/GOMODCACHE 下仍失败，排除只读缓存/缺依赖；失败原文为 `unshare: unshare 失败: 不允许的操作`；直接 `unshare -rn true` 同为 exit 1；`CapEff=0 / NoNewPrivs=1` 解释了 EPERM；绕过重-exec 后 3 用例全部 SKIP、exit 0。端口占用不适用（全 UDS + t.TempDir）。 |
| ② 测试自身缺陷 | 非主因，但有**次要放大因素** | 断言未过时、夹具未缺失（§3.3 三条用例原文均按设计 SKIP）。但 `TestMain` 在「unshare 存在却不可用」这一分支选择 `os.Exit(1)`（`harness_test.go:142-145`），而不是回落到 `m.Run()` 让 `requireNft` SKIP；且 `-run ZeroParam` 明明未选中 e2e 任何用例仍执行重-exec。这个健壮性缺口把环境限制放大成包级 FAIL，是门禁假阳性的机制。若要消除，属插件仓测试脚手架的另一张卡，不在本轮写域。 |
| ③ 真实产品缺陷 | **不成立** | A1 目标用例 `TestToggleZeroParamWriteReachesExecutionPlane` PASS；e2e 三条用例未执行到任何业务断言；未发现 waf 二进制 / 协议 / 数据面行为错误。无 file:line 可归为产品缺陷。 |

## 5. 存量登记与开卡建议

- `A1 waf` **不在** `scripts/usability-pending.txt`（已于 2026-11-24 转硬判据），所以该 FAIL 按脚本口径是新增违规；第 20 段 WARN 不阻断，但单跑 `bash scripts/usability-check.sh` 仍 exit 1。
- 不需要为「waf 产品缺陷」开卡；也没有证据表明需要改 waf 业务代码。
- 若要让本机 gate 恢复绿，两条互斥路线（需 lead 裁决，本 agent 不执行）：
  1. **环境路线**：让 A1 的 `go test ./...` 进程具备 userns/netns 能力（或以具备能力的执行通道复跑）；不改仓库文件。
  2. **测试脚手架路线**：另开插件仓卡片，使 `TestMain` 在 `unshare -rn` 失败时回落到 `m.Run()`（由 `requireNft` SKIP），或让 `-run` 未命中本包任何用例时不建二进制、不重-exec；改完须复跑 `make check`。这是「测试自身健壮性」卡，不是产品缺陷卡。
  3. 若选择把环境限制视为已知存量，则须按 G-33 流程**显式登记** `A1 waf` 到 `usability-pending.txt` 并写明裁决期限——这是放宽硬判据的治理动作，不应由本轮只读调查擅自执行。

## 6. 未验证项

- 未在有 userns/root 的宿主上重跑完整 e2e 正向用例（本会话能力不足；`KORE_REAL_FAULT` 按约束未跑）。
- 未重跑完整 `make check` 第 20 段（只读定性任务；原始聚合行取自 `post-fix-gate-mem-round23d.md:84-92`）。本轮只复跑 A1 本体命令与 e2e 包。
- 未验证 `unshare -rn` 经 `dsh-root` 提权后是否可用（无用户要求，不做提权）。
- `tests/fault` 等其它包只确认 A1 过滤下 `[no tests to run]` 且 PASS，未做全量测试。
- 主实例 8787 未触碰；未改任何仓库文件；未提交、未 push。

## 7. 清理复核

| 项 | 结果 |
|---|---|
| `kore-plugin-waf` git status（跑前 / 跑后） | 两次均为空，插件仓零改动 |
| 跟踪文件 sha256 汇总（跑前） | `130cda3533adc8fd42e5f403219471f41a065d5c1fa484547c47a39d8c3e5f5d`；跑后未再变化（status 空） |
| `/tmp/waf-e2e-bin-*`、`/tmp/waf-e2e-*` 残留 | `ls` 无命中（本轮未留下 e2e 临时目录） |
| 本轮产物 | 仅 `kore/.tmp/waf-e2e-r23/{a1-isolated.log,e2e-bypass-netns.log,unshare-probe.log,gomodcache/**}` 与本报告；GOCACHE 使用指定可写目录 `kore/.tmp/gocache-deps-container` |
