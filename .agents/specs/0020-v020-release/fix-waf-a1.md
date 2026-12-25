# v0.2.0 全量门禁第 20 段 · A1 waf `TestMain` 误触发 unshare 修复（fix-waf-a1）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁第20段 A1 修复

- 执行者：`fix-waf-a1`（implementer，写域仅 `kore-plugin-waf/tests/e2e/harness_test.go` + 本报告）
- 依据：[gate-final.md §4](./gate-final.md)（第 20 段唯一 `[FAIL] A1 waf: ZeroParam 真跑失败`）、[kore/scripts/usability-check.sh:121-150](../../../scripts/usability-check.sh)、[kore/AGENTS.md G-33](../../../AGENTS.md)、根 `AGENTS.md`（测试在 VM 内）
- 纪律：未改门禁判据、未 bump 版本、未重建 dist、未碰运行态、未装宿主包、未跑宿主构建、未 push。

## 1. 根因与改动

`usability-check.sh` 的 A1 对每仓运行 `go test -run ZeroParam -count=1 ./...`。`kore-plugin-waf/tests/e2e` 的 `TestMain` 不读取 `-run` 过滤，无条件构建插件二进制、探测 `nft`，并在无 nft 权限时尝试 `unshare -rn` 进入私有 netns；VM 无 userns 权限时 `unshare: write failed /proc/self/uid_map: Operation not permitted` → `os.Exit(1)`，即便本包根本没有 `ZeroParam` 用例也使整条 `go test` 变红。

仅改 `kore-plugin-waf/tests/e2e/harness_test.go`：

- 新增 `skipNetNSSetup()`：在 `TestMain` 入口调用 `flag.Parse()`（Go 规定进入 `TestMain` 时 flag 尚未解析），随后
  - `test.list` 非空（`-list` 只列举用例）→ 直接 `os.Exit(m.Run())`；
  - `test.run` 第一段正则与本包 `*_test.go` 中任何顶层 `Test` / `Example` / `Benchmark` / `Fuzz` 声明都不匹配 → 直接 `os.Exit(m.Run())`，由 Go 自然报 `no tests to run` 并以 0 退出，跳过 nft 探测与 `unshare` 重跑；
  - `-run` 为空、命中本包用例、flag 缺失、正则非法或源码读取失败 → 一律保守返回 false，原 nft / `unshare -rn` 逻辑原样执行，真实 e2e 用例不会被跳过。
- `TestMain` 文档注释同步说明该顺序；不影响 `unshare` 重跑时的环境变量与参数透传。

## 2. VM 验证

照既有 vm-prep 流程建临时 Ubuntu 24.04.5 LTS VM `kore-wafa1`（kernel 6.8.0-147-generic，4 vCPU / 4 GiB，IP `192.168.122.54`；base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay + `cloud-localds` NoCloud seed + 一次性 ed25519 key）；VM 内装 Go 1.26.8 / make 4.3 / gcc 13.3.0 / Node v24.21.0 / pnpm 12.30.1；`GOPROXY=https://goproxy.cn,direct`、`GOWORK=off`。

环境前置核对（VM 内）：`unshare -Urm true` / `unshare -rn true` 均输出 `unshare: write failed /proc/self/uid_map: Operation not permitted`，exit 1，与 gate-final 的限制一致。

| 命令（VM 内） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `gofmt -l tests/e2e/harness_test.go` | 0 | 空输出 |
| `cd kore-plugin-waf && go test -run ZeroParam -count=1 ./...` | **0** | 6 个包全 `ok`，`tests/e2e ... [no tests to run]`（A1 转绿） |
| `cd kore-plugin-waf && go test ./tests/boundary/... -count=1` | 0 | `ok github.com/pengtang1024/kore-plugin-waf/tests/boundary 0.006s` |
| `cd kore-plugin-waf && go test ./tests/e2e -list .` | 0 | 列出 3 个真实用例：`TestPluginLoadsAndDeclaredMethodsDispatch` / `TestRuleAddToggleRemoveAgainstRealNft` / `TestRuleAddRejectsInjectionOnRealNft` |
| `cd kore-plugin-waf && go test ./tests/e2e -run ZeroParam -count=1 -v` | 0 | `testing: warning: no tests to run` / `PASS` |
| `cd kore-plugin-waf && go test ./tests/e2e -run TestRuleAddRejectsInjectionOnRealNft -count=1` | 1 | `unshare: write failed /proc/self/uid_map: Operation not permitted`（证明真实 e2e 路径仍按原逻辑拉起 netns，未被跳过） |
| `cd kore && bash scripts/usability-check.sh` | **0** | `usability-check: 0 pass, 280 warn, 0 fail, 282 unverified`；`grep -c '^\[FAIL\]'` = **0**（原唯一 A1 waf `[FAIL]` 消失；gate-final 为 `1 fail`） |
| `cd kore && make check` | **0** | `[OK] 门禁全部通过`；第 20 段 `0 pass, 280 warn, 0 fail, 282 unverified`，无「usability-check 有 N 处新违规」告警 |
| `cd kore-plugin-waf && make check` | 2 | `gofmt: clean`、`go vet` 与根包/单测全 `ok`；末段 `go test -timeout 200s ./...` 不带 `-run`，命中真实 e2e 用例并按「原 nft/unshare 逻辑原样执行」尝试 `unshare -rn`，在 VM 无 userns 时 exit 1 → `make: *** [Makefile:96: check] Error 1` |

> 说明：`kore-plugin-waf` 自身 `make check` 失败并非本次改动引入，而是「保持真实 e2e 真跑能力不变 / 原 nft-unshare 逻辑原样执行」在无 userns 的 VM 上的必然结果；本次目标是清掉 `kore` 第 20 段 A1 的误触发 `[FAIL]`，已由 `usability-check.sh` exit 0 与 `kore make check` exit 0 证实。

VM 清理：`virsh destroy kore-wafa1`、`virsh undefine kore-wafa1 --remove-all-storage`，删除 `/mnt/data/vm/kore-wafa1-scratch` 与本地临时快照/日志；未碰已有 `tiny10-live` / `win11-live`。

## 3. 提交

- `kore-plugin-waf`：`[agent:fix-waf-a1] fix(tests/e2e): TestMain 仅在选中本包用例时拉起 netns，修 A1 误触发 unshare`（仅 `tests/e2e/harness_test.go`，本地精确 pathspec 提交，未 push）。
- `kore`：本报告（仅 `.agents/specs/0020-v020-release/fix-waf-a1.md`，本地精确 pathspec 提交，未 push）。

## 4. 未验证项

- 未在有 `cap_net_admin` 或可用 userns 的环境实跑 3 个真实 e2e 用例（本 VM 无 userns，只能证明真实 e2e 路径仍尝试 `unshare -rn`、未被跳过；`-list` 证明用例仍在）；
- `kore-plugin-waf` 自身 `make check` 在该无 userns VM 未通过（见上表归因）；
- `KORE_REAL_FAULT=1` 真故障注入、宿主三端 CI 未跑；未做离线复跑（`goproxy.cn` 全程可达）。

## 汇总补记（lead，2026-12-25）

本轮清掉了 v0.2.0 之后全部客观 WARN/FAIL：
- `store-check` 100 条 DOC_VERSION_DRIFT 清零（28 仓 README/CONTRIBUTING 仅同步 dist 版本号，不 bump、不改 dist sha），`29 pass / 0 fail / 0 warn`；三端推送见 push-docver.md。
- 主壳前端第二批单测 35 例（100→135），VM `pnpm -C web test` 135/135 与 `pnpm run build` 全绿（web-tests-more.md）。
- 本卡修 G-33 第 20 段唯一 A1 `[FAIL]`：`usability-check.sh` 完整真跑 exit 0 / 0 FAIL，`kore make check` 21/21 全绿（第 20 段无新违规告警）。
- ADR-0081 剩余 OQ 决策材料与 HANDOFF v0.2.0 快照见 oq-decision-brief.md；实质待用户拍板仅 OQ-6（是否接 OS 钥匙串）与 OQ-8（三包登记真源）。
