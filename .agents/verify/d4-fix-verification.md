---
title: "G-09 独立复核：D4 修复（ssh-guard 0.5.3 target_prefix 规范化 + plugins 索引重签 + 真机 invoke 200）"
date: 2026-11-30
owner: d4-verifier
gate: G-07 / G-09 / G-12 / G-29 / G-30
task: task-459
status: PASS（6/6 复核项全部成立；implementer 结论经独立复跑/读码/只读核对，未直接采信）
---

# D4 修复独立验收报告（task-459 / G-09）

## 0. 结论与角色边界

- **总评：PASS（6/6）**。六项复核范围逐项给出命令 + 退出码 + 关键输出，无一项需要 BLOCKED。
- **角色独立**：本轮 verifier = `d4-verifier`，implementer = `d4-fix`（commit `e809284` / `b4741b3` / `8bf81bf`），二者不同人，满足 G-09。未复用实现者结论：读码、门禁、索引校验均为本轮独立复跑；真机部分按任务卡要求**只读复核报告证据自洽性 + 宿主轻量只读核对，不启动容器**。
- **只读纪律**：除本报告外未写任何文件；未启动容器、未联网、未碰宿主、未 push/tag/Release。构建/校验使用仓外隔离缓存 `GOCACHE/GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-{gocache,gomodcache}`。
- **诚实边界**：真机证据来自隔离容器（非宿主生产），不外推宿主；`sshd -t` 仅语法预检非安全验证器；无超越断言；**D4 修复成功 ≠ D2 已发版**（发版另卡）。

## 1. 修法读码（PASS）

**基线核实（命令 + 退出码）：**

```bash
cd kore-plugin-ssh-guard && git log -1 --format='%h %B' e809284   # exit 0
#   [agent:d4-fix] fix(hardening): D4 回滚 target_prefix 规范化，发布 0.5.3
#   Signed-off-by: pengtang1024 <pengtang1024@qq.com>
```

**① 传参已规范化**：`kore-plugin-ssh-guard/hardening.go:165` 现为
`TargetPrefix: filepath.Clean(dropInDir()),`（新增 `import "path/filepath"`），无尾斜杠。
根因成立：`dropInDir()` 返回 `/etc/ssh/sshd_config.d/`（带尾斜杠），内核
`kore/pkg/pluginapi/rootaction.go:114-125 validatePurgePath` 要求 `filepath.Clean(path)==path`，
尾斜杠被 Clean 去掉后 `cleaned != path` → 400 E_INVALID。

**② 内核未改（fail-closed 语义保留）**：

```bash
cd kore && git diff --name-only 9aa3415 8bf81bf -- '*.go'   # exit 0，输出空
```

该区间仅 3 个文档 commit（`b41039d` / `68deb52` PASS 8/8 / `8bf81bf`），
`git diff --stat 9aa3415 8bf81bf` 只动 `.agents/verify/*.md`。`ValidatePurgePath` 的
`if cleaned != path { return fmt.Errorf("路径必须是规范化绝对路径（不得含 .. 或重复分隔符）: %s", path) }`
语义原样保留，未放宽。

**③ dropInDir() 本体未改**：`hardening.go:267 func dropInDir() string { return "/etc/ssh/sshd_config.d/" }`，
仍带尾斜杠；拼文件路径仍依赖它（`:117` / `:196` `File: dropInDir() + dropInFileName`）。
修复面精确限于回滚传参，未波及 apply 写文件路径。

**④ 单测断言（读码确认）**：`hardening_test.go` 的
`TestRollbackUsesLedgerRootAction` 新增 `wantPrefix := filepath.Clean(dropInDir())`，断言
`target_prefix` 无尾斜杠、Clean 自等、等于规范值、仍是 drop-in 文件前缀（`HasPrefix` 收口不变）；
`TestRollbackLedgerClientWiring`（UDS 假内核）断言 fake ledgerFunc 收到规范化值。
**D2 既有断言全部保留**：action_id / op / confirm（`:163` / `:306`）、
`TestRollbackKernelFailuresNotFaked`（`:232-257`）覆盖 `not_found` / `rejected_unsafe` / `failed` /
`transport_error`、毒路径 KORE_STATE_DIR 不依赖（`:147`）。`git diff 5fe800a..e809284 hardening_test.go`
只新增 D4 断言，未删 D2 断言。

**⑤ 门禁复跑：**

```bash
cd kore-plugin-ssh-guard && make check   # exit 0
# gofmt: clean
# GOWORK=off go vet ./...
# GOWORK=off go test -timeout 200s ./...
# ok  github.com/pengtang1024/kore-plugin-ssh-guard      0.043s
# ok  github.com/pengtang1024/kore-plugin-ssh-guard/tests/fault  2.262s
# [SKIP] 无 tests/boundary（race 门禁无目标）
```

## 2. 真机报告复核（PASS）

证据源 `kore/.agents/verify/c12-d4-invoke-live.md`（commit `8bf81bf`，259 行）。按任务卡只读复核，未启动容器。

- **核心判据成立**：`POST /api/v1/invoke/ssh-guard/ssh-guard.rollback-hardening` → `STATUS=200`，
  body `{"rolled_back":true,"file":"/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf",
  "operation":"ledger-rollback-execute/file.remove","ledger_purge_op":"file.remove",...}`。
  0.5.2 的 `400 E_INVALID … target_prefix 非法: /etc/ssh/sshd_config.d/` 报错原文不再出现，D4 修复得到真机证实。
- **confirm 令牌鉴权链**：由管理员会话 `GET /api/v1/plugins/ssh-guard/root-action/ledger-rollback-execute/confirm-token`
  签发（`kore/internal/core/httpapi/handlers.go:89` / `handlers_rootaction.go:118-156` 禁插件 bearer 自签、
  需 system:admin、5 分钟一次性）；插件自签负例 `NOAUTH_CONFIRM STATUS=401 {"code":"E_UNAUTHORIZED"}` 已验。
- **全链判据逐项有命令 + 退出码**：drop-in 0644 root:root size=476 sha=`7e8672d2…`、
  `sshd -t` exit 0、生效值 `passwordauthentication no→yes`、reload 后密码登录 `Permission denied` →
  恢复 rc=0、密钥登录 rc=0、旧会话 heartbeat PID 1332/1345 存活且 heartbeat-14→17 持续、
  账本追加 apply+rollback 两条、`plugindir/changes.jsonl` 全程不存在也回滚成功、
  零硬链接 `find <state> -samefile changes.jsonl | wc -l` = 1。
- **宿主轻量只读核对全部吻合（本轮实跑，exit 0）：**

```bash
sha256sum /etc/ssh/sshd_config                     # f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999（与基线一致）
sha256sum kore/.kore-local.yaml                    # 9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e（一致）
sha256sum kore/bin/kored                           # 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9c9f4767a860a79e4e4ea9c（一致）
curl http://127.0.0.1:8787/-/healthz               # healthz=200
docker ps -a --filter name=d4-invoke --format '{{.Names}}'  # 输出空（容器已删，exit 0）
for p in 18942 18943 18944 18945; do ...; done     # 四端口全 FREE
test -e kore/.tmp-d4-iso                           # GONE
systemctl is-active ssh                            # active
```

## 3. 版本 / dist / 索引（PASS）

**版本三处同步**：`info.json` version=0.5.3 / `manifest.json` version=0.5.3 /
`CHANGELOG.md` 首条 `## [0.5.3] - 2026-11-30`。0.5.2 dist sha 已定、修复改变 dist sha，
patch bump 符合「同 id@version 只允许一个 sha」约定。`info.json` 与
`manifest.json` 的 `requires_kore` = `>=0.1.12 <0.2.0`。

**dist sha / size 逐字复跑（exit 0）：**

```bash
cd kore-plugin-ssh-guard && sha256sum dist/ssh-guard-0.5.3.tar.gz
# 068bd62741ffd7fd5fa43456de5d5d35b8cc1df021313389d3a3b1fd262ef6f4
stat -c 'size=%s' dist/ssh-guard-0.5.3.tar.gz   # 2888341
```

**索引收录（commit `b4741b3`，改 6 文件）**：`index/plugins.json` ssh-guard version 0.5.2→0.5.3、
sha256=`068bd627…`（与 dist 逐字一致）、size_bytes=2888339；`index/plugins.json.sig` 重签；
`index/versions.lock.json` 追加 `{"version":"0.5.3","sha256":"068bd627…"}`，**0.5.2 历史条目保留**
（索引只追加不删历史，符合约定）；`presets/full.json` + `presets/security.json` pin 0.5.3；
`market/plugins.js` 重生成。kore 仓源码 / VERSION 未动（0.1.13）。

**校验脚本复跑（exit 0）：**

```bash
cd kore-plugins && bash scripts/validate-index.sh
# [INFO] 签名校验：开启（ed25519 全量验签）
# [OK] schema/必填字段/id 唯一/sha256 格式通过（24 条）
# [OK] 版本单调递增/同 id@version 唯一 sha 校验通过（基线 24 条）
# [OK] 预设引用可解析（47 条引用）
# [OK] market/plugins.js 与索引逐字节一致（24 个插件）
# [OK] ed25519 签名验证通过（内置公钥）  →  exit 0
bash scripts/build-market.sh --check   # [OK] market 与索引逐字节一致（24）→ exit 0
bash scripts/validate-presets.sh       # [OK] 8 个预设 / 24 插件 / 0 FAIL / 0 WARN → exit 0
```

**24 仓 version-check <0.2.0（exit 0）**：遍历 `kore-plugin-*/info.json`，
`requires_kore` 含 `<0.2.0` 的仓 = 24，例外 = 0。索引 / info / manifest 三处 `requires_kore` 一致。

## 4. 门禁（PASS）

```bash
cd kore-plugin-ssh-guard && make check    # exit 0（见 §1⑤ ok 行）
cd kore-plugin-ssh-guard && make build    # exit 0
cd kore-plugin-ssh-guard && make dist     # exit 0 → sha 068bd627… / 2888341 B
cd kore && make secret-check              # exit 0
#   secret-check: 0 FAIL / 47 处匹配（占位写法 / grep 正则模式均合规，5 WARN）
#   5 WARN 均为他人 verify 报告中的 grep 正则模式片段（非凭据），如实标注、不阻断
```

**纯 Go 后端修复，未触发 G-28**：`e809284` 改动文件精确为
`CHANGELOG.md / hardening.go / hardening_test.go / info.json / manifest.json`，
无任何 `web/` 文件改动。

## 5. 清理 / 纪律（PASS）

- **三仓 commit 精确路径 + DCO + 前缀**（`git show -s --format='%H%n%B'` exit 0）：
  - `kore-plugin-ssh-guard e809284`：`[agent:d4-fix] fix(hardening): …` + `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`
  - `kore-plugins b4741b3`：`[agent:d4-fix] chore(index): …` + `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`
  - `kore 8bf81bf`：`[agent:d4-fix] docs(verify): …` + `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`
- **只 commit 未 push/tag**：三仓 `git branch -a --contains <D4 commit> | grep remotes/` 输出空；
  `git tag --contains <D4 commit>` 三仓均空。
- **worktree 仅主树**：三仓 `git worktree list` 各 1 行。
- **宿主资产 / 容器 / 端口 / tmp**：见 §2 只读核对，全部与基线一致。
- **他人 dirty 原样未碰**：`kore M scripts/usability-pending.txt` + 大量 `??`；
  `kore-plugin-ssh-guard ?? zeroparam_test.go`；`kore-plugins ?? .tmp-validate-out.txt` + `?? dist/`。
  未改旧报告 `c12-ledger-live-r79.md`；构建/dist 复跑后 git status 无新增 tracked 改动。
- **产物未变**：门禁前后 5 个改动文件 sha 未变；dist sha 与基线逐字一致。

## 6. 诚实边界（PASS）

报告 §0/§9 已明确：隔离容器真 sshd 非宿主生产（不外推宿主）、`sshd -t` 仅语法预检非安全验证器
（ADR-0052 §3.3）、无超越竞品断言、D4 修复成功 ≠ D2 已发版；口令 / 令牌一律 `***` / `$VAR` 占位，
不入库；本轮只 commit 不 push/tag/Release。verifier 未在报告中放大任何一项结论。

## 7. 验收总表

| # | 复核范围 | 结论 | 关键证据 |
| --- | --- | --- | --- |
| 1 | 修法读码 | PASS | `filepath.Clean(dropInDir())`；内核 Go diff 空；dropInDir 未改；单测 D4+D2 断言齐；make check exit 0 |
| 2 | 真机报告 | PASS | invoke STATUS=200 + rolled_back=true；401 负例；全链判据齐；宿主只读核对 8 项吻合 |
| 3 | 版本/dist/索引 | PASS | 0.5.3 三处同步；dist sha/size 逐字；索引 sha 一致+历史保留；validate-index/market/presets exit 0；24/24 <0.2.0 |
| 4 | 门禁 | PASS | make check/build/dist exit 0；secret-check 0 FAIL；无 web 改动，不触发 G-28 |
| 5 | 清理/纪律 | PASS | 精确路径+DCO+前缀；未 push/tag；worktree 单树；他人 dirty 未碰；宿主资产一致 |
| 6 | 诚实边界 | PASS | 隔离容器/sshd -t/无超越/D4≠D2 发版 四项齐全 |

**总评：PASS（6/6）**。D4 修复可独立验收通过。发版（push/tag/Release）另行决策，不在本轮范围。
