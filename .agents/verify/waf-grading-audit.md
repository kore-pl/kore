# WAF 产品分级 17/3 → 18/2 独立审计（task-68）

> 执行者：`[agent:waf-grade-audit]`（独立审计，不复用实现者 / verifier 结论）· 时间：2026-12-01 00:41–01:05 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；被测插件仓：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf`（HEAD `5d395ec`，`develop`，工作树干净）
> 契约：只读取证；本文件是唯一写入；不改代码 / 测试 / 门禁 / 索引 / CI；不 push、不 amend、不 `git add .`；只提交本文件。
> 判据真源：`kore/docs/PLUGIN-CATALOG.md:90`（①边界用例 + ②故障注入）与 `:103-114`（§8 DoD）；分级裁决见 `kore/docs/DECISIONS/0064-product-grading-17-3.md:84-116`。
> 路径口径：`kore/…` 相对 `kore` 仓根；`kore-plugin-waf/…` 相对兄弟仓根；两仓根均相对 `/home/pt/Work/GolandProjects/kore-pl`。

## 0. 结论（先给结果）

| 项 | 结论 | 一句话依据 |
| --- | --- | --- |
| ① 边界用例（异常输入 / 并发 / 权限不足 / 资源耗尽） | **满足** | 四类各有真实测试，18 顶层 Test / 47 子用例 / 65 RUN，`go test` exit 0；在 `kore-plugin-waf` 的 `make check` / `make race` 与本仓 CI 内执行；`presets-check` 本地跨仓实跑 23/23 PASS |
| ② 故障注入（kill -9 / 超时 / 磁盘满 / cgroup） | **按现行门禁口径满足；按字面物理口径不满足** | `tests/fault/` 四类文件齐备、实跑 6 顶层 / 16 子用例 PASS、随 `make check` 的 `go test ./...` 进 CI；但四类共用同一个 `wafop.NewFaultError(kind)` 合成错误，只有 `Kind` 标签不同，没有真实 SIGKILL / 超时 / ENOSPC / cgroup 限额；§8 DoD 的「kill -9 后按退避重启」在 kore supervisor 尚未实现，fault 测试也未断言 |
| 能力面（升级理由） | **G02 已闭环** | ADR-0062 CC 真机 E2E（`92b6db1`）+ ADR-0068 P1 修复后真机 E2E（`85ba5a9` 的 §10 R2，waf 0.8.1）PASS；fuzz 有 5 个 target（3 个 WAF 策略）/ K1-K2 对 3 个 target 做 5s 冒烟零 crash；前端 CC + P1 面板与双端截图齐备 |
| 等级变更建议 | **建议 17/3 → 18/2，但须附条件** | 条件：新开 ADR 记录本次升级与 ② 的「合成故障」执行口径；同轮同步下列文档；把「真实故障注入 + supervisor 退避重启」列为非阻断技术债。若评审要求按 §6.1 字面物理口径执行 ②，则**暂缓升级**，先补 B1/B2/B3 缺口 |

> 说明：`docs/DECISIONS/0064-product-grading-17-3.md` 本身没有 §6.1 小节（只有 §0–§7）；任务卡所称「§6.1 判据」实际落在 `docs/PLUGIN-CATALOG.md:81-90`，ADR-0064 的对应内容是 §1.4 / §2.1。本审计按 CATALOG §6.1 原文判定。

## 1. 判据原文与既有执行口径

**判据原文**（`kore/docs/PLUGIN-CATALOG.md:90`）：

> **升级判据**（基础级 → 生产级，两条都要满足）：① 边界用例覆盖（异常输入、并发、权限不足、资源耗尽各 ≥1 例并进 CI）；② 故障注入通过（`kill -9`、超时、磁盘满、cgroup 超限四类各 1 次，行为符合 `PLUGIN-CATALOG` §8 DoD）。

**② 的既有执行口径**（不是本审计新造，是项目已先例）：

- `kore/.agents/verify/production-claim-audit.md:56`（2026-11-24）把 ② 的判定写成「每仓 `go test ./tests/fault/ -count=1 -v` 实跑，退出码 0 且无 FAIL = PASS」，并在 `:17` 如实记录「13 条是进程内故障旗标……物理上不可能是真实 kill -9/磁盘满/cgroup 超限」。
- `kore/.agents/verify/waf-prod-verification.md:49-60`（G-09 独立 verifier）对 waf 的四类 fault 给出 **PASS（已齐、未补造）**，同时在 `:36` 明写「四类均为内存 mock 环境，不写真机、不依赖真实权限/磁盘/cgroup」。

因此本审计给出双口径结论：**门禁口径满足**（与既有先例一致，可直接支撑 18/2），**字面物理口径不满足**（缺口见 §6，若把它当阻断项则升级应暂缓）。两者都不掩盖。

## 2. ① 边界用例四类映射

测试文件均在 `kore-plugin-waf/tests/boundary/`，包内 helper 在 `helper_test.go:47`（`newEnv`，内存 mock 文件系统/命令/Euid）、`:205`（`newRuntime`，可注入 root 通道）、`:230`（`callErr`，断言 fail-closed：有错误、无结果体、字段完整）。全目录 `t.Skip` 仅两处注释，无真实跳过调用。

| 类别 | 文件:行 | 测试名 | 断言要点 |
| --- | --- | --- | --- |
| 异常输入 | `tests/boundary/invalid_input_test.go:16` | `TestInvalidInputBoundary` | 24 个表例：空 / `null` / 数组 / 非法 JSON / 未知字段 / 对象后多余内容 / 规则名 33 字符 / 大写 / 控制符 / 缺 `expr` / 分号注入 / 非法 action / 封禁缺 ip / 非法 ip / reason 201 字符 / bans limit 负数与 1001 / logs limit 负数与 201 / since 超长 / engine 非法 / toggle 缺 mode 与非法 mode / 未知方法；逐例断言 `perr.Code` 等于预期（`E_INVALID` / `E_UNSUPPORTED` / `E_NOTFOUND`） |
| 异常输入 | `tests/boundary/invalid_input_test.go:67` | `TestInvalidBanTTLBoundary` | 封禁 TTL 2592001（超上限）与 59（低于下限）→ `E_INVALID`（TTL 校验位于 root 通道检查之后，故单独用带通道 mock） |
| 异常输入 | `tests/boundary/invalid_input_test.go:87` | `TestInvalidInputReachesNoExecution` | 4 种畸形参数调用后，root-action 记录器计数必须为 **0**：参数校验先于任何宿主写 |
| 并发 | `tests/boundary/concurrency_test.go:19` | `TestConcurrentRuleOps` | 24 goroutine × 12 迭代：4 个只读方法（status/rules/logs/bans）恒成功且结果非空；`waf.toggle {mode:off}` 恒 `E_UNAUTHORIZED`；`errs==0`；查询成功 288 次、拒绝 288 次；root-action 总数 `≤ 2×288+1`（无写放大） |
| 并发 | `tests/boundary/concurrency_test.go:92` | `TestConcurrentStatusSnapshot` | 16 worker × 20 次并发 `waf.status`：零错误，且快照 `available` / `engine` 字段完整、`engine` 非空（防撕裂/空结果） |
| 权限不足 | `tests/boundary/permission_test.go:16` | `TestPermissionDeniedSensitiveMethods` | 无 root 通道、Euid=1000 时，ban / unban / rule.add / rule.remove / rule.toggle 五方法均 `E_NEED_ROOT`，且 `detail.hint` 含 `kored`（可操作引导） |
| 权限不足 | `tests/boundary/permission_test.go:46` | `TestToggleOffRequiresConfirm` | `waf.toggle {mode:off}` 未带 confirm → `E_UNAUTHORIZED`，且 root-action 计数 **0** |
| 权限不足 | `tests/boundary/permission_test.go:60` | `TestDetectionReadsAllowedWithoutRoot` | 低权下 status/rules/logs 只读方法仍成功且结果非空（权限判定最小必要，不是一刀切） |
| 权限不足 | `tests/boundary/permission_test.go:75` | `TestBansReadNeedsRoot` | `waf.bans` 走 nft 数据面，无通道时 `E_NEED_ROOT` + `kored` hint |
| 资源耗尽 | `tests/boundary/resource_test.go:17` | `TestResourceExhaustionOversizedRuleFile` | mock `Stat` 把规则文件 Size 设为 `MaxRuleFileBytes+1`；`waf.rules` 不得报错，`total` 必须为 **0**（超限文件被跳过，不整文件读入） |
| 资源耗尽 | `tests/boundary/resource_test.go:40` | `TestResourceExhaustionBansLimit` | `limit=1001` 与负数超大值 → `E_INVALID`；边界值 `limit=1000` 放行（不误伤合法请求） |
| 资源耗尽 | `tests/boundary/resource_test.go:55` | `TestResourceExhaustionDuplicateRuleEntries` | 重复自定义规则第二次幂等、不再发 `nft-add-rule`；重复内置规则 `ban-ipv4` → `E_INVALID`（不占额外资源） |

**计数与结果**：顶层 12 个 Test，子用例 31 个（24 + 2 + 5），共 43 个 RUN；全部 PASS。

**诚实边界（文件自述，本审计采信）**：

- 全部为内存 mock（`helper_test.go:1-9`），不写真机、不依赖真实 nft / 权限 / 磁盘 / cgroup；断言的是插件参数校验、协议码、错误体与调用编排。
- 并发用例刻意只覆盖「只读查询 + 拒绝路径」，不并发触发 rule.add/remove/toggle 的真写入（`concurrency_test.go:4-8` 自述单写者契约，避免制造假阳性竞争）。因此「并发」有 ≥1 例，但不是并发写覆盖。
- 资源耗尽用 mock `Stat` 尺寸模拟，不是真实 `ulimit` / 磁盘满；真实故障→协议码映射由 `tests/fault` 覆盖（但见 §6-B1，fault 也是合成错误）。

## 3. ② 故障注入四类映射

测试文件均在 `kore-plugin-waf/tests/fault/`。核心 helper 是 `helper_test.go:119`（`runtimeFor`，按方法注入不同故障）、`:142`（`assertFault`，对 4 个方法逐一断言）、`:164`（`sanityNoFault`，无故障反证）；四类测试都调用同一个 `assertFault`。

`assertFault` 覆盖的 4 个方法见 `helper_test.go:107-116`：`waf.status`、`waf.rules`、`waf.logs`、`waf.toggle`。每例断言：`perr != nil`、`result == nil`、`perr.Code` 等于预期码、`perr.Message` 含类别关键词。

| 类别 | 文件:行 | 测试名 | 期望码 / 关键词 | 注入方式（`runtimeFor`） |
| --- | --- | --- | --- | --- |
| kill -9 | `tests/fault/kill_test.go:10` | `TestKillFault` | `E_UPSTREAM` / `信号 9` | status→`Run(dpkg-query)` 故障；rules→`ReadFile(rulesDir)` 故障；logs→`Tail` 故障；toggle→root action 故障 |
| kill -9（错误体契约） | `tests/fault/kill_test.go:15` | `TestKillFaultContract` | 错误体 `code` 与 `message` 非空 | 同上，单独取 `waf.status` 校验错误体结构 |
| 无故障反证 | `tests/fault/kill_test.go:21` | `TestSanityNoFault` | 无错误且结果非空 | 无注入；另验证 toggle 成功路径，排除「永远失败」假通过 |
| 超时 | `tests/fault/timeout_test.go:10` | `TestTimeoutFault` | `E_UPSTREAM` / `超时` | 同上四方法的 `FaultTimeout` 注入 |
| 磁盘满 | `tests/fault/disk_test.go:10` | `TestDiskFullFault` | `E_INTERNAL` / `磁盘满` | 同上四方法的 `FaultDisk` 注入 |
| cgroup 超限 | `tests/fault/cgroup_test.go:10` | `TestCgroupLimitFault` | `E_UNSUPPORTED` / `cgroup` | 同上四方法的 `FaultCgroup` 注入 |

**计数与结果**：顶层 6 个 Test，子用例 16 个（四类各 4 个方法），共 22 个 RUN；全部 PASS。

**关键事实（决定 ② 的成色）**：

1. 四类故障共用同一个注入类型：`wafop.NewFaultError(kind, "执行面故障")`（`helper_test.go:39`；定义见 `kore-plugin-waf/internal/wafop/types.go:229-253`）。`FaultKill` / `FaultTimeout` / `FaultDisk` / `FaultCgroup` 只是 `Kind` 字段的四个取值，底层错误对象完全同构；`classify()` 只是按 `Kind` 分支映射协议码（`internal/wafop/call.go:433-445`）。
2. **没有真实故障**：没有 `exec.Command` / `syscall.Kill` / 真实超时等待 / `ENOSPC` / cgroup 写入；`kill` 不是给任何进程发信号，`timeout` 不是等待超时，`disk` 不是磁盘满，`cgroup` 不是限额。waf 升 production 的 G-09 独立验收报告也把 waf 这类测试归为「四类均为内存 mock」（`kore/.agents/verify/waf-prod-verification.md:36`）。
3. **新能力面不在 fault 套件里**：`assertFault` 的 4 个方法只覆盖 0.6.0 时的 status/rules/logs/toggle；本次升级依据的 `waf.l7.*`（CC）与 `waf.l7.p1*`（P1）没有被注入任何故障。它们的失败路径由 `internal/wafop/l7_test.go` / `p1_test.go` 与真机 E2E 覆盖，但不是 `tests/fault/` 的四类注入。
4. **§8 DoD 崩溃行为零断言**：`PLUGIN-CATALOG.md:114` 要求「`kill -9` 后按退避重启；`failed` 不无限重拉」。kore supervisor 当前明示「M1 只计数，不做退避」（`kore/internal/core/supervisor/view.go:30`）、「退避重启……归 M1-12/13，本包不含」（`manager.go:8-9`）、`StateFailed` 是「需人工 enable 才重试」（`instance.go:27`）；`kore/docs/MILESTONE-M1.md:106` 记录「退避重启」仍未做。waf 的 kill fault 测试只断言 `E_UPSTREAM`，没有任何重启/退避/`failed` 状态断言。因此即使把「kill -9」理解为对插件进程发信号，§8 DoD 的行为面也没有证据。

## 4. 执行命令与结果

### 4.1 任务卡指定命令（waf 仓根）

```text
$ GOWORK=off GOCACHE=/tmp/gocache-wafgrade GOTMPDIR=/tmp/gotmp-wafgrade \
    go test -count=1 ./tests/boundary/... ./tests/fault/...
ok   github.com/pengtang1024/kore-plugin-waf/tests/boundary  0.010s
ok   github.com/pengtang1024/kore-plugin-waf/tests/fault     0.004s
EXIT=0
```

补充 `-v` 计数（同一命令加 `-v`，独立复跑）：**18 顶层 Test / 47 子用例 / 65 RUN / 0 FAIL**，exit 0；boundary 0.009s、fault 0.005s。分布：boundary 12 顶层 / 31 子用例 / 43 RUN；fault 6 顶层 / 16 子用例 / 22 RUN。

### 4.2 并发面 `-race` 与 CI 同款 `make check`

```text
$ cd kore-plugin-waf && GOWORK=off GOCACHE=/tmp/gocache-wafgrade \
    GOTMPDIR=/tmp/gotmp-wafgrade make race
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok   github.com/pengtang1024/kore-plugin-waf/tests/boundary  1.047s
RACE_EXIT=0
```

CI 同款完整命令 `make check`（gofmt → `go vet ./...` → `go test -timeout 200s ./...` → race 段）也实跑 exit 0：6 个包全 `ok`，其中 `tests/boundary 0.009s`、`tests/fault 0.005s`，race 段 `tests/boundary 1.045s`；`CHECK_EXIT=0`。这证明 `make check` 不是「只写了命令」，fault 与 boundary 都在 `./...` 里真实执行。

### 4.3 kore 跨仓门禁（本机有 24 个兄弟仓时真跑）

```text
$ cd kore && GOCACHE=/tmp/gocache-wafgrade GOTMPDIR=/tmp/gotmp-wafgrade \
    bash scripts/presets-check.sh
[INFO] depth_level 核对: 24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] 判据① 实跑: 静态核对通过 23 个仓 → go test PASS 23 / 不通过 0 · 累计 25.4s（单仓上限 120s；静态已不满足的仓不跑）
presets-check: 8 pass, 0 warn, 0 fail
PRESETS_EXIT=0
```

waf 是 23 个 production 仓之一（`../kore-plugins/index/plugins.json` 中 `waf` 0.8.1 / `depth_level=production`），因此被这次 23/23 实跑覆盖。

### 4.4 文案一致性门禁（为升级后的 17/3→18/2 同步预检）

```text
$ cd kore && bash scripts/copy-consistency-check.sh
copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail
COPY_EXIT=0
```

注意：该脚本把 22/17/3/20/8/24 写死在 `EXPECT`（`scripts/copy-consistency-check.sh:61`），升级到 18/2 时**必须同步本脚本**，否则文案门禁会红。

## 5. 这些测试在 CI / make check 中是否真跑

### 5.1 调用链（静态证据）

| 门禁 / 载体 | file:line | 实际命令 | 覆盖 |
| --- | --- | --- | --- |
| waf `make check` | `kore-plugin-waf/Makefile:93-99` | `gofmt` → `GOWORK=off go vet ./...` → `GOWORK=off go test -timeout 200s ./...` → `$(MAKE) race` | `./...` 含 `tests/boundary` 与 `tests/fault`（无 `-race`）；race 段再跑 boundary |
| waf `make race` | `kore-plugin-waf/Makefile:118-121` | `CGO_ENABLED=1 GOWORK=off go test -race -count=1 -timeout 300s ./tests/boundary/...` | boundary 并发面（-race 真编译真执行） |
| waf GitHub CI | `kore-plugin-waf/.github/workflows/ci.yml:33-43` | `make check`；`if: always()` 再跑 `make race` | 两段都执行；触发条件仅 `workflow_dispatch`（同文件 `:6-7`） |
| waf Gitea CI | `kore-plugin-waf/.gitea/workflows/ci.yml:36-41` | `make check`；`make race` | 两段都执行；触发条件 `push: tags: v*` + `workflow_dispatch`（同文件 `:7-11`） |
| kore `make check` 第 15 段 | `kore/Makefile:580-581` | `bash scripts/presets-check.sh` | 只跑 production 仓的 `tests/boundary`；`tests/fault` 只做静态存在性核对 |
| kore `make check` 第 18 段 | `kore/Makefile:591-592` | `bash scripts/race-gate-check.sh` | 对每个有 `tests/boundary/*_test.go` 的兄弟仓执行 `make -C <repo> race`（`race-gate-check.sh:198-231`，`:224-225`） |
| kore `presets-check` 判据② | `kore/scripts/presets-check.sh:560-565` | 仅检查 `tests/fault/` 目录存在 + 含 `func Test` 的 `*_test.go` | **不跑 fault**；脚本注释 `:27-30` 明说「实跑由各仓 CI / make check 负责」 |
| kore `presets-check` 判据① | `kore/scripts/presets-check.sh:502-536`、`:586-593` | 静态四类/并发核对后 `GOWORK=off go test ./tests/boundary/ -count=1`，单仓 120s 超时 | 23 个 production 仓实跑；waf 在内 |
| kore CI（GitHub / Gitea） | `kore/.github/workflows/ci.yml` / `kore/.gitea/workflows/ci.yml` | 只 checkout `kore` 一个仓，跑 `make check` | `presets-check` 因缺 `../kore-plugins/index` 走 `[SKIP]`（`presets-check.sh:195-196`）；`race-gate-check.sh:77-79` 因无兄弟仓 `[N/A]` |

### 5.2 结论

- **waf 自己的 CI 真跑 boundary + fault**：`make check` 的 `go test ./...` 同时包含两者，`make race` 再以 `-race` 跑 boundary；GitHub/Gitea job 都调用这两条。但触发面是 **tag push v\* / 手动**，不是每次 push/PR（用户 2026-11-25 的 CI 触发裁决，两仓一致）。
- **kore 的 24 仓跨仓真跑是本地门禁，不是 kore CI**：有兄弟仓时 `presets-check` 实跑 boundary（23/23 PASS）、`race-gate` 实跑各仓 `make race`；kore CI 只 checkout kore，两段分别是 SKIP / N/A。`tests/fault` 在任何 kore 门禁里都**只做静态存在性核对，不实跑**——② 的执行面实际由 waf 自己的 `make check` / CI 承担。

## 6. 能力证据摘要（升级的真正理由：能力面，不是测试面）

ADR-0064 §1.4 把 waf 留在基础级的理由是「HTTP L7 流量层（CC / UA 黑白名单 / URL 白名单）未做」。这条现在已被关闭：

### 6.1 ADR-0062（CC 限流，P0）

- ADR-0062 `docs/DECISIONS/0062-nginx-waf-conf-d-category.md:1` 状态 **accepted**；新增 `nginx.waf.conf.d` 类目 + `nginx.waf.v1` 纯文本 allowlist，走受控写 / 备份 / 回滚，不扩宿主路径。
- 实现：`kore-plugin-waf/internal/wafop/l7.go:201`（`RenderL7Fragment`）、`:411`（`callL7Enable`）、`:434`（`enableL7`，写→`nginx -t`→`nginx -T` marker→reload→回读，失败回滚）；宿主通道在 `kore-plugin-waf/rootaction_client.go:154`（`l7Channel`）。
- 真机 E2E：`kore/.agents/verify/waf-l7-e2e.md:313`（提交 `92b6db1`）——真实 nginx 上 `rate=2/burst=1/status=503` 生效：串行 10 次 **2×200 + 8×503**，并发 10 次 **10×503**；`nginx -T` 含片段与 marker；`disable` 后片段与 marker 消失、请求恢复 200；负例 A/B 回滚完整且不谎报；P0/P1 = 0。
- 独立 P0 验收：`kore/.agents/verify/waf-l7-plugin-verification.md:10` **PASS**；其 P1 的 `requires_kore` 问题已在当前 `info.json` 修为 `>=0.1.15 <0.2.0`。

### 6.2 ADR-0068（P1：UA / 目录扫描 / 防盗链）

- ADR-0068 `docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md:1-7` 状态 **accepted**（lead 2026-11-30 裁决方案 A）；新增 `nginx.waf.v2`（受限 `map`）+ `nginx.waf.server.v1`（`valid_referers` + `if/return`）+ `nginx.vhost.v2`（唯一固定 include）。
- 内核/K1-K2 独立验证：`kore/.agents/verify/waf-p1-k1k2-verification.md:7-9` **PASS**，125 条对抗断言 0 不符预期，nginx 1.31.9 差分 18/18；`waf-p1-k1k2.md:9-10` 记录 22 个测试 / 268 用例、3 个 fuzz 目标各 10s 0 crash。
- 插件后端 P1：`kore-plugin-waf/internal/wafop/p1.go:435`（`enableP1`，两文件事务 + 四道门）、`:556`（`disableP1`）；覆盖度按 include 行数计：`p1dump.go:67`（`parseP1Dump`）、`:132`（`countP1IncludeLines`）、`:146`（`p1Coverage`）。
- 真机 E2E 两轮（同一报告 append-only）：
  - 首轮 0.8.0 **BLOCKED**：`kore/.agents/verify/waf-l7-p1-e2e.md:9` 起，P0-1 `.inc` 被内核 `.conf` 扩展名校验拒绝，P0-2 覆盖度把 `.inc` 段数当 include 次数。
  - 修复后 0.8.1 **PASS**：`kore/.agents/verify/waf-l7-p1-e2e.md:370` 起（§10 R2，提交 `85ba5a9`；kore `850b913` + waf `f7f84c8`），`:556` 一句话结论——`p1Enable` HTTP 200 / coverage 2/2、两个 server 的 UA/Referer/扫描矩阵（sqlmap/Nikto→403、evil referer→403、good/无 Referer→200、`/.git/` `/.svn/`→444）、四道门负例 `E_INVALID`/`E_UPSTREAM`/`E_CONFLICT`/`E_UNSUPPORTED`、`p1Disable` 删除两文件恢复 200、幂等成立，P0-1/P0-2/P1-1/P1-2 全部关闭。
- G02 已在 `kore/docs/PARITY-GAP.md:77` 标 **已闭环（2026-12-01）**，并注明「产品分级仍基础级（升级需另卡）」——本卡就是该升级卡。

### 6.3 fuzz

- `kore/pkg/pluginapi` 有 5 个 fuzz target，其中 3 个直接覆盖 waf 内容策略：`nginxwaf_test.go:421`（`FuzzValidateNginxWAFFragment`，`nginx.waf.v1`）、`nginxwafv2_test.go:282`（`FuzzValidateNginxWAFV2Fragment`）、`nginxwafserver_test.go:267`（`FuzzValidateNginxWAFServerFragment`）；seed corpus 含恶意/畸形样本（如 `"}}};;;{{{"`、`"\x00\xff\xfe"`）。
- K1/K2 独立验证做过 5s × 3 的 fuzz 冒烟：V2 741,530 / Server 461,806 / VHostV2 591,189 execs，0 crash（`waf-p1-k1k2-verification.md:17`）。
- **CI 只跑 seed corpus，不跑主动 fuzz**：全仓 CI / scripts / Makefile 无 `-fuzz` / `fuzztime` 命中；`pluginapi-race` 是 `go test -race ./...`，fuzz 函数只执行种子。

### 6.4 前端

- `kore/web/waf.js`（130,691 B）已接 CC 与 P1 两套面板：CC 在 `web/waf.js:556` 起；P1 在 `web/waf.js:905-1442`、渲染接入 `:2053-2111`（口径见 `kore/.agents/verify/waf-p1-ui.md:27-28`）。
- 提交：CC 面板 `58508b6`、P1 面板 `e2b7545`、CC 三条 P2 修复 `b94f174`。
- 证据：`kore/.agents/verify/waf-l7-ui.md`（CC：`node --check` exit 0、`make frontend` exit 0、confirm/upstream/needroot/unsupported/notfound/success 六种行为各 exit 0、1440×2926 / 390×844 双端截图）；`waf-p1-ui.md`（P1：41 条断言 PASS、四条反证、1440×3928 / 390×844 截图）。截图文件在 `kore/.agents/verify/screenshots/waf-l7-{desktop,mobile}-01.png`、`waf-p1-{desktop,mobile}-01.png`。
- 缺口：前端无自动化 JS 单测；证据是 `node --check` + `make frontend` 体积门禁 + Chromium 行为脚本 + 双端截图。

## 7. 缺口（如实列）

### 7.1 若按字面判据 ② 的阻断项

- **B1 ② 是「合成错误标签」而非真实故障注入。** 四类共用 `NewFaultError(kind)`（`tests/fault/helper_test.go:39`；`internal/wafop/types.go:229-253`），只验证 `classify()` 的 switch；没有 SIGKILL、真实超时、ENOSPC、cgroup 写入。若评审要求「kill -9 四类各 1 次」字面成立，② **不满足**。
- **B2 §8 DoD 崩溃行为未实现、未断言。** `PLUGIN-CATALOG.md:114` 的「kill -9 后按退避重启；failed 不无限重拉」在 kore supervisor 当前是「只计数、不做退避」（`view.go:30`、`manager.go:8-9`）、`failed` 需人工 enable（`instance.go:27`）、`MILESTONE-M1.md:106` 记录未做；waf fault 测试也不断言重启/退避/`failed`。这是内核级缺口，不是 waf 单仓测试能补的。
- **B3 新 L7/P1 能力面不在 boundary/fault 四类套件内。** `assertFault` 只覆盖 status/rules/logs/toggle（`tests/fault/helper_test.go:107-116`）；`tests/boundary/` 也只覆盖旧 nft/规则面。L7/P1 的失败面靠 `l7_test.go` / `p1_test.go` 单测 + 真机 E2E，不在判据①②的套件里。若按「升级能力必须进四类」读，属覆盖缺口。

### 7.2 非阻断观察（不改变门禁结论，但应记录）

- **B4 ① 并发只覆盖读/拒绝，不覆盖并发写**：`concurrency_test.go:4-8` 自述单写者契约；并发写的数据竞争不在本套件证据面。
- **B5 ① 资源耗尽用 mock Stat 尺寸**，非真实 `ulimit` / 磁盘满；「超大文件跳过」逻辑真实，但物理资源耗尽未测。
- **B6 CI 触发面窄**：waf GitHub 仅 `workflow_dispatch`、Gitea 仅 tag `v*` + 手动；不是 push/PR。kore 的跨仓 24 仓门禁在 CI 里是 SKIP/N/A（只 checkout kore），跨仓真跑只在本地有兄弟仓时成立。
- **B7 fuzz 无主动 campaign**：CI 只跑 seed corpus；K1/K2 的 5s×3 是一次性验证，不是持续 fuzz。
- **B8 前端无自动化单测**：证据为截图 + 手动/脚本行为验证。
- **B9 文档口径已滞后**：ADR-0064 §1.4 `:88` 的 waf 行仍写「L7 未做」；`docs/ROADMAP.md:105` / `:360` 仍把 waf 列为「缺 L7」；`docs/PARITY-GAP.md:77` 已闭环但仍写「产品分级仍基础级（升级需另卡）」。升级时必须同轮改，否则同一文档树又出现两套口径。
- **B10 任务卡引用漂移**：`docs/DECISIONS/0064-product-grading-17-3.md` 没有 §6.1；判据在 `PLUGIN-CATALOG.md:90`。本审计已按后者执行，建议后续任务卡引用 CATALOG §6.1。
- **B11 `waf-l7-plugin-verification.md` 的 P1（requires_kore）是历史问题**：该报告 `:13-14` 指出 `>=0.1.1` 覆盖不兼容版本；当前 `info.json` 已修为 `>=0.1.15 <0.2.0`，不构成当前缺口。

## 8. 结论与建议

### 8.1 ①② 判定

- **① 满足**：四类各 ≥1 例，18 顶层 / 47 子用例 / 65 RUN 全 PASS；在 waf `make check`（`go test ./...`）与 `make race`、以及 waf CI 中执行；kore `presets-check` 本地跨仓实跑 23/23 PASS。
- **② 门禁口径满足 / 字面口径不满足**：四类文件齐备、实跑 PASS、随 `make check` 进 CI，符合 `production-claim-audit.md` 与 G-09 已用的判据执行口径；但四类是同一个合成错误的四个标签，且 §8 DoD 崩溃行为在内核未实现。**建议在新 ADR 中显式写明这一执行口径**，否则「判据不放宽」会被下一轮审计打回。

### 8.2 等级变更建议

**建议 17/3 → 18/2（waf 升生产级）**，理由：能力面 G02 已闭环（CC + P1 真机 E2E 均 PASS），测试面 ①② 在现行门禁口径下满足；`depth_level` 元数据本来就是 `production`（索引/仓库 23/1，waf 已 production），本次变的是**产品分级**，不是元数据。

**附加条件（缺一不可）**：

1. 新开 ADR（建议 `docs/DECISIONS/0070-*.md`，下一个可用号）记录 17/3→18/2、waf 能力证据、② 的合成故障执行口径与 B1–B3 技术债；对 ADR-0064 只做 append-only 注记（其纪律见 `:3`，`:194` 要求「后续再改分级名单或计数，必须新开 ADR」）。
2. 同轮同步 §8.3 文档清单，尤其 `PLUGIN-CATALOG.md` §6.1 与 `copy-consistency-check.sh` 的 EXPECT，否则文案门禁必红。
3. 在 ADR 或技术债清单登记：B1/B2/B3 为 v1.1 前的非阻断项；若下一轮要把它们升为阻断项，需同时复审 runtime-node / container 等已升级仓的 fault 成色，不能只卡 waf。
4. 若评审坚持 §6.1 字面物理口径：**暂缓升级**，先补真实 SIGKILL / 超时 / ENOSPC / cgroup 四类注入 + supervisor 退避重启测试，再重走本卡。

### 8.3 待同步文档清单（升级执行时逐项改）

| # | 文件 / 位置 | 需要改什么 |
| --- | --- | --- |
| 1 | `docs/PLUGIN-CATALOG.md` §6.1 `:81` 标题、`:84-86` 等级表、`:88` 口径澄清、`:90` 「剩余 3 个基础级」、`:233` echo 注 | 17/3 → 18/2；生产级名单加 `waf`，基础级名单删 `waf`（剩 `ssh-guard` / `integrity`）；标题与澄清句同步；`:90` 的「v1.1 目标」从 3 个改 2 个 |
| 2 | `docs/DECISIONS/0064-product-grading-17-3.md` | append-only 注记（不改 §1–§7 原文）：waf 已按新 ADR 升 production，§1.4 waf 行与 §2.1 的 17/3 名单被 supersede；`§7` 复审条件 #1 的计数口径改由新 ADR 承接 |
| 3 | **新 ADR** `docs/DECISIONS/0070-*.md`（建议号，先确认未占用） | 记录 18/2 裁决、能力证据、② 执行口径、B1–B3 技术债、与 ADR-0064 的 supersede 关系 |
| 4 | `docs/V1-GOALS.md` `:22-25`、`:31`、`:84`、`:98` | 17/3 → 18/2；「17 个生产级插件全部过故障注入」→ 18；文档内所有「剩余 3 个基础级」→ 2 |
| 5 | `docs/ROADMAP.md` `:13`、`:14`、`:53`、`:89`、`:105-108`、`:113`、`:166`、`:172-174`、`:261`、`:325`、`:356`、`:360` | 范围口径 / v1.0 gate / M4 行 / 插件总数 / 基础级名单 / 分布 / 分级 / M5 目标与退出条件 / 风险表 / §14 口径 / 三处文案句；v1.1 的「剩余 3 个」→「剩余 2 个（`ssh-guard` / `integrity`）」，最终目标 20/0 不变 |
| 6 | `AGENTS.md:4` | v1 定位「17 项生产级 / 3 项基础级」→ 18/2；能力边界列表删 `waf` L7 |
| 7 | `README.md:62`、`:65` | 两处「17 项生产级 + 3 项基础级」→ 18/2 |
| 8 | `docs/FEATURE-PARITY.md:21`、`:41` | 分级 17/3 → 18/2；WAF 行等级「基础级」→「生产级」，删「升级需另卡」，L7/P1 已交付描述保留 |
| 9 | `docs/PARITY-GAP.md:11`、`:14`、`:39`、`:48`、`:77`、`:109` | 域计数 19/3 → 20/2；WAF 行等级与证据；G02 的「产品分级仍基础级（升级需另卡）」改为「已按 ADR-0070 升 production」；「基础级 3 域」→ 2 域 |
| 10 | `docs/PLUGIN-MATURITY.md:16-19`、`:23`、`:70`、`:85` | 产品分级 17/3 → 18/2；WAF 行的「真缺 CC/UA/HTTP 层」改为已交付（CC + P1）；版本快照如仍写 0.6.0，按索引 0.8.1 更新或注明历史快照 |
| 11 | `scripts/copy-consistency-check.sh:6`、`:61-62` `EXPECT`、`:395` | 常量 `22/17/3/20/8/24` → `22/18/2/20/8/24`；头注释「生产级 17 / 基础级 3」→ 18/2；`:395` 的提示文案同步。改完必须 `bash scripts/copy-consistency-check.sh` exit 0 |
| 12 | `docs/DETAIL*.md`（6 语种）、`docs/RESOURCE-MODEL.md`、`web/store.js`、`web/plugins-view.js`、`web/settings.js`、`../kore-plugins/market/index.html`、`scripts/install*.sh` | 由 `copy-consistency-check.sh` 扫描确认；当前 `grep -nE '17 ?项生产级|3 ?项基础级'` 在这些目标 0 命中，预计只需第 11 项的 EXPECT，但升级后必须实跑门禁复核（规则 C2/C3） |
| 13 | `.agents/LOG/DECISIONS.md` | 按 G-23 追加本裁决行（ADR-0070 + 18/2） |
| 14 | `../kore-plugins/index/plugins.json` / `market/plugins.js` / `presets/*.json` | **产品分级不需要改**：waf 的 `depth_level` 已是 `production`（索引 0.8.1 / 24 仓 23 production / 1 basic），预设与市场页无产品 17/3 字段；如商店展示逻辑读 CATALOG 而非 depth，再按仓库实现补 |
| 15 | `kore/docs/DECISIONS/0064...` §1.4 与 `docs/ROADMAP.md:105`/`:360` 的 waf 能力描述 | 改为「CC + P1 已交付，真机 E2E 92b6db1 / 85ba5a9」，避免升级后仍写「缺 L7」 |
| 16 | `.agents/verify/` 本文件 | 作为 task-68 审计证据随升级 ADR 引用；提交信息 `[agent:waf-grade-audit]` |

### 8.4 本卡边界

- 未改任何代码 / 测试 / 门禁 / CI / 索引 / 其它文档；只新增本文件并只提交本文件。
- 未跑完整 `race-gate-check.sh`（会对 24 个兄弟仓逐个 `make race`）；已跑 waf 单仓 `make race`（exit 0）+ `presets-check` 的 23 仓 boundary 实跑（exit 0），并用 `race-gate-check.sh:198-231` 的静态调用链核对 waf 在循环内。
- 未做真实故障注入实验（本卡是只读审计，且 B1/B2 是「测试/内核缺实现」的事实，不是跑一次就能补的）。

---

**一句话结论**：waf 的能力面（ADR-0062 CC + ADR-0068 P1，真机 E2E `92b6db1` / `85ba5a9`）已足以支撑 17/3→18/2；①满足，②在项目现行门禁口径下满足（实跑 PASS、进 CI），但字面「真实 kill -9/超时/磁盘满/cgroup + §8 DoD 退避重启」仍是缺口——建议按附加条件升级，并把 B1–B3 作为 v1.1 技术债显式登记，而不是假装它们不存在。
