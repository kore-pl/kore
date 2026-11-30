# waf 升 production 独立验收报告（G-09）

- 验收人：`waf-verifier`（G-09 独立 verifier，不复用 `waf-prod` 结论）
- 日期：2026-11-30
- 被测：waf develop HEAD `1c1b58d2e8c8c58b3d19dfc83250003a46f2f8dd`（父 `63b7b89`）；kore-plugins main HEAD `6f538387fd17bbdde8d1f5f015f8ace9fd3c8916`（父 `63035a3`）
- 复核性质：全程只读复跑；可写仅限隔离 `GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.gocache-wafv`（退出删净）与本唯一报告；未改生产代码、未 push/tag、未打印私钥/token
- 环境：`go version go1.26.8 linux/amd64`；`gcc (Ubuntu 15.2.0-16ubuntu1) 15.2.0`；`go env GOWORK` 为空；`WAF_E2E_PRIVATE_NETNS=1`

## 总评：PASS

七维证据全部成立，无一道阻断项。两处如实标注但不判缺陷：① e2e 三用例因 sandbox 无 `cap_net_admin`/`userns` 诚实 SKIP（有明确原因、不做假数据顶替）；② `info.json.size_bytes=2947692` 与实际包体 `2947691` 差 1 字节，属 RELEASE §1.3「size_bytes 自指悖论」预期。另 store-check 中 waf README_VERSION_DRIFT 为存量非阻断 WARN。

---

## 维度 1 · 他人 dirty 基线原样不碰 —— PASS

三仓 `git status --short` 实测，verifier 全程未改未提交他人文件：

| 仓 | 他人 dirty 项 | 验收动作 |
| --- | --- | --- |
| kore-plugin-waf | `?? internal/wafop/zeroparam_test.go`（mtime 2026-11-24，属他人 G-33 A1 证据） | 未碰未提交 |
| kore-plugins | `?? .tmp-validate-out.txt`（mtime 2026-11-25）+ `?? dist/`（mtime 2026-11-26，含 kore-plugins-0.1.0.tar.gz） | 未碰未提交 |
| kore | `M scripts/usability-pending.txt` + 多个 `?? .agents/verify/*.md` / `?? .agents/.agents/` / `?? data/` / `?? dist/kore-*.tar.gz*` | 未碰未提交 |

两笔被测 commit 时间 2026-11-30 09:14，均晚于上述他人基线文件 mtime，且精确路径不含任何他人文件。

## 维度 2 · boundary 四类用例真实性 + 四条重跑命令 —— PASS

`tests/boundary/` 五文件齐全（共 637 行）：`concurrency_test.go` / `helper_test.go` / `invalid_input_test.go` / `permission_test.go` / `resource_test.go`。

- 无 `t.Skip` 绕过：全目录 grep `t.Skip` 仅命中两行注释（`helper_test.go:4`「不使用 t.Skip 绕过」、`permission_test.go:7`「不因 euid==0 而 t.Skip」），无一处真实调用。
- invalid_input：`TestInvalidInputBoundary`（24 表例）+ `TestInvalidBanTTLBoundary`（2 TTL）共 26 例 + `TestInvalidInputReachesNoExecution`（断言 0 次 root-action）。
- concurrency：`TestConcurrentRuleOps`（24 goroutine × 12 迭代，查询 ok / 拒绝 `E_UNAUTHORIZED` 各 288）+ `TestConcurrentStatusSnapshot`（16 worker × 20）。
- permission：`TestPermissionDeniedSensitiveMethods`（注入 Euid=1000 且无 root 通道 → `E_NEED_ROOT`，hint 含 `kored`）+ `TestToggleOffRequiresConfirm`（`E_UNAUTHORIZED` 且 0 次 root-action）+ `TestDetectionReadsAllowedWithoutRoot` + `TestBansReadNeedsRoot`。
- resource：`TestResourceExhaustionOversizedRuleFile`（Stat=MaxRuleFileBytes+1 → total=0 fail-closed）+ `TestResourceExhaustionBansLimit`（1001/负数超界 `E_INVALID`，1000 放行）+ `TestResourceExhaustionDuplicateRuleEntries`（幂等不重复 nft-add-rule）。
- 四类均为内存 mock 环境（`helper_test.go` 的 `newEnv`/`newRuntime`/`rootRecorder`），不写真机、不依赖真实权限/磁盘/cgroup。

四条重跑命令（均带隔离 GOCACHE + `WAF_E2E_PRIVATE_NETNS=1`）：

| # | 命令 | 结果 | 退出码 |
| --- | --- | --- | --- |
| 1 | `GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 200s ./tests/boundary/...` | `ok .../tests/boundary 1.047s` | 0 |
| 2 | `GOWORK=off go test -count=1 -timeout 200s ./...` | 6 包全 ok（waf/plugincfg/wafop/boundary/e2e/fault） | 0 |
| 3 | `GOWORK=off make check` | gofmt clean → go vet → go test 6 包 ok → race 段 ok 1.045s | 0 |
| 4 | `GOWORK=off make race` | `CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...` ok 1.051s | 0 |

e2e 诚实跳过核查：`go test -v ./tests/e2e/...` 三用例 SKIP，原文「环境缺失：当前进程无 nft 权限且 unshare -rn 不可用（无 cap_net_admin / 无 userns）。已尝试的替代路径：unshare -rn 私有 netns（uid 0 + 独立 nftables）。本用例不做假数据顶替；请在有 root 或 userns 的宿主上重跑。」`harness_test.go:99-150` TestMain：`WAF_E2E_PRIVATE_NETNS=1` 直接 `m.Run` 不 unshare → 测试自行 skip；无 unshare 同样 `m.Run` 让测试 skip。属诚实跳过，非静默通过。

## 维度 3 · fault 四类源码核实 —— PASS（已齐、未补造）

`tests/fault/` 四类 test 真实存在且断言对应错误码：

| 类 | 文件/函数 | 错误码断言 |
| --- | --- | --- |
| kill | `kill_test.go` `TestKillFault` / `TestKillFaultContract` / `TestSanityNoFault` | `E_UPSTREAM`（含「信号 9」） |
| timeout | `timeout_test.go` `TestTimeoutFault` | `E_UPSTREAM`（含「超时」） |
| disk | `disk_test.go` `TestDiskFullFault` | `E_INTERNAL`（含「磁盘满」） |
| cgroup | `cgroup_test.go` `TestCgroupLimitFault` | `E_UNSUPPORTED`（含「cgroup」） |

`helper_test.go`（207 行）`assertFault` 对四方法逐一注入故障、断言 `perr.Code` 与关键词。「已齐、未补造」属实：`git show --stat 1c1b58d` 改 8 文件（CHANGELOG.md / info.json / manifest.json + 5 个 boundary 文件），fault/ 不在其中；`git diff --name-only 63b7b89 1c1b58d -- tests/fault/` 输出空。full go test 中 `tests/fault` ok。

## 维度 4 · 版本 / dist sha 四处一致 —— PASS

| 位置 | 值 |
| --- | --- |
| ① 实际包体 `sha256sum dist/waf-0.6.0.tar.gz` | `5728a3d8304976cce2bcf90ecaa0547bc16af2166a9d87ee191325a254087e81` |
| ② `dist/waf-0.6.0.tar.gz.sha256` | 同值（`cd dist && sha256sum -c waf-0.6.0.tar.gz.sha256` → `waf-0.6.0.tar.gz: OK`，exit 0） |
| ③ `index/plugins.json` waf 条目 `sha256` | 同值 |
| ④ `index/versions.lock.json` `plugins.waf[13]` | 同值（结构为 dict{plugins:dict[24]}，waf 是 list，[13] = `{"version":"0.6.0","sha256":同值}`） |

四处逐字相等（ALL_EQUAL=True）。版本涟漪一致：`info.json` version=0.6.0 / depth_level=production / size_bytes=2947692；`manifest.json` version=0.6.0；`CHANGELOG.md` 有「## 0.6.0 — 2026-11-30」条目。

**如实标注（非缺陷）**：实际包体 `stat`=2947691 字节，声明 `size_bytes`=2947692，差 1 字节——RELEASE §1.3 已记载的「size_bytes 自指悖论」（把 sha/大小写回包体导致声明与实测恒差一截），属预期，不计缺陷。dist 两次重打一致的可复现性按任务卡口径只核文件、不重建。

## 维度 5 · 索引 / 签名 / 预设 / 市场 —— PASS

- `bash scripts/build-market.sh --check` → `[OK] market/plugins.js 与索引逐字节一致（24 个插件）`，exit 0。
- `bash scripts/validate-index.sh`（`KORE_INDEX_SKIP_SIG` 未设）→ `[INFO] 签名校验：开启（ed25519 全量验签）`；schema/必填/id 唯一/sha 格式 24 条 OK；版本单调 + 同 id@version 唯一 sha OK；预设引用 47 条 OK；market 逐字节 OK；`[OK] ed25519 签名验证通过（内置公钥）`；`[OK] 索引校验全部通过`，exit 0。
- `index/plugins.json.sig` 存在且 `git ls-files` 已跟踪；全量验签通过；仓内无 `*priv*` / `*.key` / `*.pem` 私钥文件，未打印私钥。
- 索引 waf 条目：version 0.6.0 / depth production / download_url `.../v0.6.0/waf-0.6.0.tar.gz` / `requires_kore ">=0.1.0 <0.2.0"`。对比父 `63035a3`：version 0.5.4→0.6.0、depth basic→production、size 2947681→2947692、sha 6873f0d3…d9a7c→5728a3d8…e81、url v0.5.4→v0.6.0；`requires_kore` 区间未变。
- 预设：`presets/full.json` waf 条目 version 在 :100（0.6.0）；`presets/security.json` waf 条目 version 在 :30（0.6.0）；两文件均仅 `"version": "0.5.4"→"0.6.0"` 一行变化。`out_of_box` 未改（diff 中无 out_of_box 变化）。
- commit `6f53838` 精确改 6 文件：`index/plugins.json` / `index/plugins.json.sig` / `index/versions.lock.json` / `market/plugins.js` / `presets/full.json` / `presets/security.json`。

## 维度 6 · kore 门禁 —— PASS

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| `make presets-check` | `presets-check: 8 pass, 0 warn, 0 fail`；深度一致 24 个 0 不一致；production 判据①②全满足 17 条，判据① 实跑 go test PASS 17 / 不通过 0（累计 26.8s）；8 个预设全部 OK | 0 |
| `make store-check` | `store-check: 24 pass, 0 fail, 35 warn`；DIST 检查 224 一致 / 0 缺件 / 23 索引未收录跳过 | 0 |

`make store-check` 中 waf 有一条 `README_VERSION_DRIFT waf info=0.6.0 readme=0.5.1 (line 230)`——按 G-17 该检查为 WARN 级、不阻断（35 条 WARN 多为各仓存量 README 版本漂移），如实标注非阻断。

## 维度 7 · git 合规与诚实边界 —— PASS

- waf commit `1c1b58d`：首行 `[agent:waf-prod] feat(waf): 升 production — 新增四类 boundary 用例 + bump 0.6.0`，含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO）；精确路径 8 文件（CHANGELOG.md / info.json / manifest.json / 5 boundary 文件），无他人文件。未 push：`develop` 本地 HEAD=1c1b58d，`origin/main`/`github/main`/`gitee/main` 均仍 `63b7b89`；develop 无 upstream；无 tag 指向 1c1b58d。
- plugins commit `6f53838`：首行 `[agent:waf-prod] chore(index): 同步 waf 0.6.0 production（sha/账本/预设/市场/重签）`，含 DCO Sign-off；精确路径 6 文件。未 push：本地 main HEAD=6f53838，`origin/main`=`63035a3`（github/gitee=`2f84392`）；无 tag 指向 6f53838。
- 拓扑记录（仅记录不修）：waf 实现落 develop、main 仍 63b7b89，发版阶段需以 CAS 做纯 FF 修正；verifier 按任务卡只记录不修。
- 诚实边界：四类 boundary 均 mock、不写真机（见维度 2）；e2e 诚实 SKIP 不假数据顶替（见维度 2）；本验收报告未作超越证据的断言。
- 未改 `out_of_box`（见维度 5）。
- G-28：本轮不触发新截图，沿用既有双端截图——`waf-view-desktop-01.png`(1440×1760)/`waf-view-mobile-01.png`(390×3187)、`waf-rules-desktop-01.png`(1440×2024)/`waf-rules-mobile-01.png`(390×3607)、`waf-rules-level-desktop-01.png`(1440×3240)/`waf-rules-level-mobile-01.png`(390×844) 均在 `kore/.agents/verify/screenshots/`；desktop 宽 1440、mobile 宽 390，md5 互异，非同图缩放冒充。
- 临时资产：verifier 未产生任何临时资产；既有 `?? .tmp-validate-out.txt` / `?? dist/` / `zeroparam_test.go` 均为他人基线（mtime 早于本轮 commit），保持原样；隔离 `GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.gocache-wafv` 于退出前删净。

---

## 证据命令汇总（按执行序）

1. `go version` → go1.26.8；`gcc --version` → 15.2.0；`go env GOWORK` → 空
2. `GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 200s ./tests/boundary/...` → ok 1.047s / exit 0
3. `GOWORK=off go test -count=1 -timeout 200s ./...` → 6 包 ok / exit 0
4. `GOWORK=off go test -count=1 -timeout 200s -v ./tests/e2e/...` → 3 SKIP（诚实）/ exit 0
5. `GOWORK=off make check` → 全绿 / exit 0
6. `GOWORK=off make race` → ok 1.051s / exit 0
7. `sha256sum dist/waf-0.6.0.tar.gz` + `cd dist && sha256sum -c waf-0.6.0.tar.gz.sha256` → OK / exit 0
8. `bash scripts/build-market.sh --check` → OK / exit 0
9. `bash scripts/validate-index.sh` → 全量验签 OK / exit 0
10. `make presets-check`（kore）→ 8 pass / exit 0
11. `make store-check`（kore）→ 24 pass / exit 0
12. `git show -s` / `git show --name-only` / `git rev-parse` / `git tag --points-at` 三仓核对 → 合规

**最终判定：PASS** —— 七维全部成立，无 BLOCKED 条件。
