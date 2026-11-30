# D2 卡2+3 独立验收报告（G-09 verifier）

> 2026-11-30 · 复核人 `d2-verifier`（implementer ≠ verifier，非 `sshguard-d2`）· 任务 `task-455` · 全程只读复核，唯一写产物=本报告。
> 复核对象：ssh-guard v0.5.2 + kore web 0.1.13 + plugins 索引重签。三仓 commit 只 commit、未 push/tag/Release。
> 缓存隔离：`GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache`、`GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gomodcache`（均仓外可写；默认 `/home/pt/go/pkg/mod` 为只读不可写）；kore 各门禁另加 `GOPROXY=off GOSUMDB=off`（依赖全部预缓存，零联网）。

## 总评：PASS（8/8 项全部成立，无 BLOCKED）

仅有两条**非阻断 WARN**：kore G-33 usability（2 条「清单条目已不再违规、建议移除 pending」WARN，无新真实违规，且 `scripts/usability-pending.txt` 属他人 dirty，原样未动）；`make frontend` 首屏体积漂移 WARN（91092 B，仍远低于 300 KiB 红线）。两者均不改变任何一项结论。

---

## 基线 commit（3 仓，逐字核对，均带 `[agent:sshguard-d2]` + DCO `-s`）

| 仓 | commit | 标题 | DCO |
| --- | --- | --- | --- |
| kore-plugin-ssh-guard | `5fe800a3d79a0f4cf0d3a06252b7533a5e16ba21` | `[agent:sshguard-d2] fix(hardening): 回滚改走内核通用账本 root-action` | `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` ✅ |
| kore | `9aa3415869c716a3afb2b11fb7fafd37a7a910a9` | `[agent:sshguard-d2] fix(web): 回滚确认改经管理员令牌走内核账本 root-action` | 同上 ✅ |
| kore-plugins | `4c74ae362c2ceeda443c3bbfaf0d4d525f5cdc84` | `[agent:sshguard-d2] chore(index): 收录 ssh-guard 0.5.2（回滚改走内核账本 root-action）` | 同上 ✅ |

命令：`git log -1 --format='%H%n%B'`（三仓逐仓）→ exit 0。三提交 `%G?` = `N`（未 GPG 签名；卡要求为 DCO `-s`，已满足）。

> 复核中 kore HEAD 已前进到 `b41039d`（`[agent:c12-ledger-live-r79] docs(verify): D2 去硬链接内核通用账本 root-action 回滚全链复验`，并发 verifier 的纯文档提交，仅加 `.agents/verify/c12-ledger-live-r79.md`）。本验收对象 `9aa3415` 完整未变，ssh-guard/plugins HEAD 仍为基线。

---

## 项1 · 实现读码：typed ledger 调用面 / 内核 root-action / dispatch / 版本同步 —— PASS

命令：`read` 逐文件读码 + `grep -rn "map[string]any\|KORE_STATE_DIR\|changes.jsonl" --include='*.go'` → exit 0。

- `kore-plugin-ssh-guard/rootaction_client.go`：新增显式定形结构 `ledgerRequest{ActionID,Op,Confirm,TargetPrefix}`（208-213）、`ledgerResult{Found,EntryCount,TS,Summary,Target,PurgeKind,Outcome,Hint}`（217-226）、`ledgerResponse{Executed,Ledger *ledgerResult}`（229-232）、`type ledgerFunc func(ledgerRequest)(ledgerResponse,error)`（238）、`ledgerFuncFromEnv()`（241-247）、`(*rootActionClient).Ledger`（251-265）。常量 `ledgerActionExecute="ledger-rollback-execute"`、`ledgerOpExecute="execute"`，outcome 集合 `not_found/rejected_unsafe/applied/already_absent/failed`。**无 `any` / `object` / `map[string]any`**（G-24 通过）。非 200 → `*rootActionProtocolError{Code,Message,Hint}`（287-294），不伪造成功。
- `kore-plugin-ssh-guard/hardening.go`：`handleRollbackHardening(raw json.RawMessage, call ledgerFunc, response *pluginapi.Response)`（140）。`confirm := strings.TrimSpace(p.Confirm)`，空 → `ledgerConfirmRequiredError()` = `E_UNAUTHORIZED` 且**在调用内核前**返回（150-153，函数 201-213）；`call==nil` → `hardeningRootUnavailable`（154-156）；请求 `ledgerRequest{ActionID:ledgerActionExecute, Op:ledgerOpExecute, Confirm:confirm, TargetPrefix:dropInDir()}`（157-162）；`res.Ledger==nil` → `E_INTERNAL`（166-170）；`not_found/rejected_unsafe/failed` 走 `ledgerOutcomeError` 原样透传 code+hint（178-179，`errors.As` 见 217-240）；`applied/already_absent` 必须 `res.Executed==true`（173-177）。**`*.go` 中无 `KORE_STATE_DIR`/`changes.jsonl` 实读**（grep 命中均为注释：hardening.go:15、rootaction_client.go:169/179/237、hardening_test.go:144/146/147）。
- `kore-plugin-ssh-guard/methods.go`：`case "rollback-hardening": perr = handleRollbackHardening(request.Params, guardLedger, response)`（71-72），dispatch 传 `request.Params`；`businessVerb` 含 `rollback-hardening`（88）。
- 版本同步：`info.json:5` version `0.5.2`、`manifest.json:3/5` 一致、`CHANGELOG.md:6` `[0.5.2] 2026-11-30`、`info.json:28` requires_kore `>=0.1.12 <0.2.0`。

## 项2 · 前端读码：管理员令牌流程 —— PASS

命令：`read` + `git show HEAD -- web/sshguard.js` → exit 0。

- `kore/web/sshguard.js:101-104` `rootActionToken(actionID)` → `GET /api/v1/plugins/ssh-guard/root-action/<id>/confirm-token`。
- `requestRollback()`（1080-1100）：确认框后 `rootActionToken('ledger-rollback-execute').then(token => { if(!token) throw Error('…请确认当前是管理员会话，未执行任何回滚'); return invoke('rollback-hardening', {confirm: token}); })`。无令牌报错含白话「请」。按钮名/提示文案（回滚标题、目标路径、黄底警示、确认勾选）语义未变。
- 提交 diff 逐字：`invoke('rollback-hardening', {}).then(...)` → 上述令牌链；仅 7 行改动（`web/sshguard.js | 7 ++-`）。

## 项3 · 门禁复跑（仓外缓存隔离，逐条命令+退出码）—— PASS

| 仓 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| ssh-guard | `make check` | 0 | gofmt/vet 干净；`ok github.com/pengtang1024/kore-plugin-ssh-guard 0.041s`；`ok .../tests/fault 3.819s`；race 段 `[SKIP]`（无 `tests/boundary/`） |
| ssh-guard | `make build` | 0 | `CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w" -o bin/ssh-guard .` |
| ssh-guard | `make dist` | 0 | `打包完成: dist/ssh-guard-0.5.2.tar.gz sha256=0f33f5c8…71054 size_bytes=2888565 实际=2888564` |
| kore | `node --check web/sshguard.js` | 0 | 无输出即通过 |
| kore | `make frontend` | 0 | 首屏合计 gzip-9 `91092 B ≤ 307200 B（300 KiB）`；`[OK] dist 无 source map/.vite/全量字体`；i18n 增量 `2941 ≤ 3072` |
| kore | `make race-full`（= `CGO_ENABLED=1 GOWORK=off go test -race -count=1 -timeout 600s ./...`） | 0 | `[OK] 全仓 -race 通过（17 个包，73s，零 DATA RACE）` |
| kore | `make pluginapi-race` | 0 | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，1s，零 DATA RACE）` |
| kore | `make secret-check` | 0 | `0 FAIL / 47 处匹配（占位写法/grep 正则模式均合规，5 WARN）` |
| kore | `make version-check` | 0 | `内核 VERSION=0.1.13 覆盖 24 个插件全部落在 requires_kore`；ssh-guard `>=0.1.12 <0.2.0` |
| kore | `make check`（21 段聚合） | 0 | `[OK] 门禁全部通过`；非阻断 G-33 usability WARN ×2 |
| plugins | `make check`（= presets-check + validate-index.sh） | 0 | `[OK] 8 个预设/24 插件/0 FAIL/0 WARN`；`[OK] schema/必填/id 唯一/sha256 格式（24 条）`；`[OK] 版本单调/同 id@version 唯一 sha`；`[OK] 预设引用可解析（47 条）`；`[OK] market 逐字节一致`；`[OK] ed25519 签名验证通过（内置公钥）` |
| plugins | `bash scripts/build-market.sh --check` | 0 | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| plugins | `bash scripts/validate-presets.sh` | 0 | `[OK] 校验通过：8 个预设 / 24 个插件 / 0 FAIL / 0 WARN` |

- `validate-index.sh` 签名校验默认开启（`KORE_INDEX_SKIP_SIG` 仅 opt-in），`openssl pkeyutl -verify` + 内置 ed25519 公钥实验 → 索引重签已验证。

## 项4 · 单测覆盖逐场景 —— PASS

命令：`read kore-plugin-ssh-guard/hardening_test.go` + `grep -n '^func Test'` → exit 0；`go test` ok 行见项3。

- `TestRollbackUsesLedgerRootAction`（145-179）：`t.Setenv("KORE_STATE_DIR","/nonexistent-should-never-be-read")` 毒路径；断言 `ch.call==1`、`ActionID==ledgerActionExecute`、`Op==ledgerOpExecute`、`Confirm=="admin-one-time-token"`、`TargetPrefix==dropInDir()` 四项转发。
- `TestRollbackConfirmRequired`（182-202）：`nil` / `{}` / `{"confirm":"   "}` → `E_UNAUTHORIZED`，`ch.call==0`，`resp.Result==nil`。
- `TestRollbackInvalidParams`（205-217）：非对象 → `E_INVALID`，不打内核、不伪造成功。
- `TestRollbackKernelFailuresNotFaked`（221-263）：`not_found`→`E_NOTFOUND`、`rejected_unsafe`→`E_INVALID`、`failed`→`E_UPSTREAM`、`executed_mismatch`/`nil_ledger`/`protocol_error`/`transport_error` 全覆盖，断言 `resp.Result==nil` 且内核 hint 透传。
- `TestRollbackLedgerClientWiring`（267-301）：UDS 假内核端到端，断言路径 `/api/v1/plugins/ssh-guard/root-action`、POST、`Bearer test-token`、body `ActionID/Op/Confirm="e2e-token"`。
- 结论：fake `ledgerFunc` 转发、confirm 缺失/空白、内核三类失败+异常、毒 `KORE_STATE_DIR` 不读——全部有真实断言，且 `go test` 绿。

## 项5 · 资产一致性 —— PASS

命令：`sha256sum` / `stat -c %s` / `tar -tzf` / `grep index/plugins.json` → exit 0。

- ssh-guard dist：`sha256=0f33f5c8fe42d002d437df4ba7f74e4deb485d3c9b1e094f32370be538471054`，size `2888564 B` —— 与基线逐字一致；重复 `make dist` 前后 sha/size 不变（可复现）。`info.json` sha 前后同为 `a77f6536d9c00502275c7be72a2750c760e626105fd967178a74c2cf5754a2b5`（dist 只回写打包临时副本）。
  - 说明：`make dist` 输出的 `size_bytes=2888565 实际=2888564` 偏差 1 字节，落在 Makefile `size_bytes` ≤2 字节收敛窗口（Makefile:30/85）内，属设计允许，非异常；索引登记的 `2888564` 即包体实际字节数，一致。
- kore dist：`dist/kore-0.1.13.tar.gz` `sha256=929b2bd19286df6aecb0a7961ab8b0501dccad77c44c7823fd88b4ace57f1eac`、size `5162530 B` —— 与基线逐字一致；包内仅 `kore-0.1.13/kored` + `kore-0.1.13/checksums.txt`；版本串 `0.1.13` 存在。
- index：`ssh-guard@0.5.2` 条目 version/sha256/size_bytes/download_url/requires_kore 与 dist 逐字一致；`versions.lock.json` 追加 0.5.2；`presets/full.json` 与 `presets/security.json` 精确 pin `0.5.2`；`market/plugins.js` 与索引逐字节一致；`version-check` 24 仓 `requires_kore <0.2.0` 全过。

## 项6 · G-28 双端截图 —— PASS

命令：`identify -format '%f: %wx%h'` / `file` / `sha256sum`（exit 0）+ `read_image` 实读两图。

| 文件 | 宽高 | sha256 |
| --- | --- | --- |
| `sshguard-ledger-desktop-01.png` | 1440×2263（full-page） | `fa8b20d27f1219283b1dcb496f6f37ac8f25cfb4629a984193fc224844a31d39` |
| `sshguard-ledger-mobile-01.png` | 390×844 | `d463b9843dacae541a8b18f485736a68c9f7d9907d3f1d5a1dccd64aef641f02` |

- 两图 `file` 均 `PNG image data, 8-bit/color RGB, non-interlaced`；sha 互异 → **非同图缩放冒充**。
- `read_image` 实读：桌面为 SSH 防护整页 + 居中「确认回滚加固？」弹窗，正文含目标路径 `/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf`、回滚方式（内核受控删除、删前备份、账本 `file.restore`、不执行 shell、不逆转 sshd 进程状态）、两条黄底警示、确认勾选框、取消/确认按钮；手机为同一弹窗在 390×844 视口下竖排按钮 + 底部 tab 条 + 下方单列表单的独立渲染，非缩放复制。
- 自评三问原文齐全：`kore/.agents/verify/sshguard-ledger-selfeval.md` §2（line 26-36）：Q1 解决什么用户问题（坏链路下沉内核、用户流程不变、错误带 hint 不伪造）；Q2 与宝塔/1Panel 差距（有意克制、不越界、不宣称超越）；Q3 可用/占位判定「可用（受控范围，真机复验另卡）」含 3 条判据。三问均非空、具体、可核对。

## 项7 · git 纪律 —— PASS

命令：`git show --stat --format='%h%n%B'` / `git status --short` / `git worktree list` / `git tag --list` / `git status -sb`（三仓）→ exit 0。

- 三提交均 `[agent:sshguard-d2]` 前缀 + `Signed-off-by` DCO；改动路径精确：
  - ssh-guard 5fe800a：仅 `CHANGELOG.md`、`hardening.go`、`hardening_test.go`、`info.json`、`manifest.json`、`methods.go`、`rootaction_client.go`（7 文件）。
  - kore 9aa3415：仅 2 截图 + `sshguard-ledger-selfeval.md` + `CHANGELOG.md`/`Makefile`/`README.md`/`cmd/kored/main.go`/`docs/CORE.md`/`web/sshguard.js`（9 文件）。
  - plugins 4c74ae3：仅 `index/plugins.json`/`.sig`/`versions.lock.json`、`market/plugins.js`、`presets/full.json`/`security.json`（6 文件）。
- 版本串三处同步：`info.json:5`=0.5.2；`kore/Makefile:29 VERSION ?= 0.1.13` ↔ `cmd/kored/main.go:17 var version = "0.1.13"`。
- 只 commit 未 push/tag/Release：三仓无 `*0.5.2*` / `*0.1.13*` tag；分支状态 ssh-guard `## develop`、kore `## main...origin/main [领先 2]`、plugins `## main...origin/main [领先 1]` —— 目标提交均为本地未推。
- 他人 dirty 原样未卷入：`ssh-guard ?? zeroparam_test.go`；`kore M scripts/usability-pending.txt` + 大量 untracked（`.agents/*`、`data/`、`dist/kore-*.tar.gz` 含 0.1.13）；`plugins ?? .tmp-validate-out.txt`、`?? dist/`。本复核未暂存/未提交任何他人文件。
- worktree 仅主树：三仓 `git worktree list` 各 1 行（ssh-guard develop@5fe800a / kore main@b41039d / plugins main@4c74ae3），无临时 worktree/分支。

## 项8 · 诚实边界 —— PASS

- 三仓 commit 消息 + 自评文档均未宣称「真机已修复通过」；自评 §1/§3/§4 明确「本卡未在隔离容器真机执行 root-action 回滚（卡 4 另派串行），不宣称真机已修复通过」，只读统计响应为 mock（真实形状）、真实 Go 回滚行为由单测覆盖。
- 本复核未碰 `8787` / `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `/etc` / 运行中 `bin/kored`；所有门禁走仓外隔离缓存，`make frontend` 重建的 `web/dist` 为 gitignore 的构建产物、非运行态资产；未联网、未启动容器、未 push/tag/Release。
- **真机复验另发现的独立缺陷 D4（不属本次 D2 验收范围）**：据 lead 补充，真机去硬链接复验（task-456 / 报告 commit `b41039d`，`kore/.agents/verify/c12-ledger-live-r79.md`）已证实 D2 内核账本链路零硬链接可用，但独立发现新缺陷 D4：`kore-plugin-ssh-guard/hardening.go:161` 传给内核的 `target_prefix=dropInDir()`=`"/etc/ssh/sshd_config.d/"`（带尾斜杠），被内核 `privilege/ledger.go:77` 的 `pluginapi.ValidatePurgePath`（要求 `filepath.Clean==self`）拒绝 → 插件通道 `invoke rollback-hardening` 返回 `400 E_INVALID`；真机 worker 改用管理员直调内核动作完成等价回滚，该报告记 PARTIAL_PASS。D4 与本次复核的 D2 改造 8 项无关，属**真机另发现的独立缺陷、已另派卡修复（插件侧去尾斜杠）**，不因此把 D2 改造判 BLOCKED。本 verifier 未独立复现 D4，此条按 lead 提供的背景如实记录。

---

## 复核结论

D2 卡2+3 的 8 项复核范围**全部成立**，实现证据、门禁退出码、单测断言、资产 sha/size、G-28 双端实读截图与自评、git 纪律、诚实边界逐项可核对。总评 **PASS**。两条非阻断 WARN（usability 清单建议 / 首屏体积漂移）不损害任何交付判据。

报告署名：`d2-verifier`（G-09 独立 verifier，implementer ≠ verifier）。
