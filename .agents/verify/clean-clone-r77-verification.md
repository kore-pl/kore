> 状态: verified · 归属: clean-clone-verifier（G-09） · 更新: 2026-11-30 · 里程碑: M5 / R77
> 任务: task-432 · 性质: 独立 verifier 只读复核 + 隔离复跑（implementer ≠ verifier，不复用 clean-clone-r77 结论）
> 写域: 仅本文件。不改生产代码 / 不 bump / 不 push/tag；隔离复跑仅落 /tmp 且已清理。

# 干净 clone v0.1.11 复现终检独立验收报告（task-432 / G-09）

## 0. 总判定

**总评：PASS。** 六维全部通过。被测 commit `a376dff`（单文件 `clean-clone-r77.md` 162 行）的自述与独立复跑一致；本机以**不同隔离目录 `/tmp/kc-r77-v`** 完整复跑 clone→build→逐字节对比→`make check` 21 段，结果 rc 全 0、sha 逐字节一致、三缺陷闭合、清理到位、git 合规。无 BLOCKED 触发条件（sha 不一致 / 阻断 FAIL / 三缺陷未闭合 / 清理遗漏 / git 越界均未出现）。

| 维度 | 结果 | 关键判据 |
|---|---|---|
| 1 报告自洽 | ✅ PASS | §0 六项全绿 PASS 与 §1–§6 实测、3 条诚实注记逐字一致；七组命令/退出码/关键输出齐全（仅证据日志 `.r77-run.log` 当前已不在工作区，属注记项，见维1） |
| 2 隔离前提 | ✅ PASS | 独立 clone 短路径 `/tmp/kc-r77-v` rc=0；clone status 0 行、无 bin/ web/dist/ .kore-local-*；`/tmp/kore-plugins` 不存在；三修复标记命中 |
| 3 可复现逐字节 | ✅ PASS | 独立隔离 build rc=0；`kored 0.1.11`；13,496,482 字节；sha `21c0a5f5…a9c`；`cmp -s` rc=0；双锚点 `Makefile:29`+`cmd/kored/main.go:17` |
| 4 make check 21 段 | ✅ PASS | 独立全量复跑 rc=0 / 149s / `[OK] 门禁全部通过`；三缺陷闭合；仅存量 WARN；无阻断 FAIL |
| 5 清理与主实例 | ✅ PASS | 隔离目录新调用复测全 GONE；无 kored 残留；主 git status 34 行未变；主 bin sha 未变；8787 healthz 200；.kore-local.yaml mtime 未变 |
| 6 git 合规 | ✅ PASS | a376dff 单文件 162 insertions、DCO、[agent:clean-clone-r77] 前缀；父=a6daa88；未 push/tag；无 worktree/临时分支 |

---

## 维 1 · 报告自洽

命令与退出码：
```
$ sed -n '1,162p' .agents/verify/clean-clone-r77.md    # 全文 162 行   RC=0
```
- §0 总判定表六项（①–⑥）均标 ✅ PASS，与 §3 项 1–6 逐条实测、§4 诚实边界一致；总判定段（行 18）「全 21 段门禁 exit 0，无阻断 FAIL」与 §3 项 4 一致。
- 七组命令/退出码齐全：build `BUILD_RC=0`、version `VERSION_RC=0`、`CMP_RC=0`、`CHECK_RC=0`、`DOCS_RC=0`/`SECRET_RC=0`/`PUBKEY_RC=0`、`CLONE_RC=0`、`CLEAN_RC=1`（诚实注记）。
- 三条诚实注记逐字保留且未掩盖：①项 6 / 行 149「管线内 rm 对隔离 GOMODCACHE 部分只读文件报权限不够（CLEAN_RC=1），但 /tmp 为每次 bash 调用重建的 tmpfs，下一调用复测全 GONE」；②行 125 usability WARN（兄弟插件仓缺失，WARN 级不阻断，单跑 exit 1）；③§4 本机隔离非真实机器、goproxy 补依赖属环境前置、不作端到端发布断言。
- **注记（不影响 PASS）**：报告行 22/93/121–123 引用的证据日志 `/home/pt/Work/GolandProjects/kore-pl/.r77-run.log`（3530 行）在当前工作区及 /tmp 均已不存在：
  ```
  $ find /home/pt/Work/GolandProjects/kore-pl /tmp -name '.r77-run.log'    RC=1（无输出）
  ```
  此为原执行者落在工作区根的临时日志、随环境清理消失（符合"临时脚本/日志用完清理"的用户口径），非报告自洽缺陷；本次独立复跑已用自有隔离管线重新取得全部等价证据，不依赖该日志。

## 维 2 · 隔离前提（独立复跑实证）

命令链（单 bash 调用，隔离目录 `/tmp/kc-r77-v`，避与主实例及原 `/tmp/kc-r77` 残留相撞）：
```
$ git clone --no-hardlinks file://<src> /tmp/kc-r77-v
CLONE_RC=0
$ git checkout -q a6daa8827b138a8d51ca4fcd63813876d6d9209a    CHECKOUT_RC=0
clone HEAD=a6daa8827b138a8d51ca4fcd63813876d6d9209a
clone status lines=0
bin/ exists? NO    web/dist/ exists? NO    .kore-local-* exists? NO    /tmp/kore-plugins exists? NO
$ grep -n 'cross_repo_link()' scripts/docs-check.sh          → 15:cross_repo_link() {
$ grep -n 'is_pattern_context()' scripts/secret-check.sh     → 96:is_pattern_context() {
$ grep -n 'run_check()' scripts/pubkey-sync-check.sh         → 30:run_check() {
```
源码锚点复核（在 a6daa88 上回读，证明修复随 HEAD 进干净树；`git show a6daa88:<file> | grep -n`）：`docs-check.sh:15 cross_repo_link()`并被 31/211 行调用；`secret-check.sh:96 is_pattern_context()`被 130 行调用；`pubkey-sync-check.sh:30 run_check()`含缺索引仓 SKIP exit0 分支（脚本第 7–8、35 行注释/实现）。维 2 全部成立。

## 维 3 · 可复现逐字节对比（独立复跑实证）

隔离环境与报告一致：`GOWORK=off GOSUMDB=off GOTOOLCHAIN=local GOCACHE=/tmp/kc-r77-v-gocache GOMODCACHE=/tmp/kc-r77-v-gomodcache CGO_ENABLED=1`；`GOPROXY=https://goproxy.cn,direct go mod download all`（补齐 bbolt/xsys/yaml.v3）后 `GOPROXY=off` 跑 build。go 版本 `go1.26.8 linux/amd64`（`go version` RC=0）。

```
$ GOPROXY=https://goproxy.cn,direct go mod download all       DOWNLOAD_RC=0
$ export GOPROXY=off && cd /tmp/kc-r77-v && make build
[OK] 构建完成: ./bin/kored                                    BUILD_RC=0（go:embed 无报错）
$ ./bin/kored version
kored 0.1.11 / 协议 kore.plugin.v1                            VERSION_RC=0
$ sha256sum bin/kored
21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c  bin/kored
$ stat -c'size=%s' bin/kored                                  → 13496482
$ cmp -s <src>/bin/kored /tmp/kc-r77-v/bin/kored             CMP_RC=0
```
版本双锚点（`git show a6daa88:<file> | sed -n '29p'/'17p'`）：`Makefile:29 VERSION ?= 0.1.11`、`cmd/kored/main.go:17 var version = "0.1.11"`。主工作区 bin sha 独立复核同为 `21c0a5f5…a9c`（13,496,482 字节）。维 3 逐字节一致，无差异需分析。

## 维 4 · make check 21 段（独立全量复跑实证）

```
$ cd /tmp/kc-r77-v && make check
[OK] 门禁全部通过                                            CHECK_RC=0 CHECK_ELAPSED=149s
```
逐段汇总（本次复跑实测，与报告 §3 项 4 表格逐段吻合）：1 docs-check `5 pass,1 warn,0 fail`（1383 链接可达 / 12 兄弟仓 SKIP）；2 依赖白名单 `2 pass,0 fail`；3 薄壳 `4 pass`（208 .go）；4 repo-check `5 pass`；5 canonical `14 pass`；6 log `8 pass`；7 wt `4 pass`；8 oss `8 pass`；9 case `4 pass,1 warn`；10 frontend `[OK]`；11 零侵入 `17 pass,2 info`；12 secret-check `0 FAIL/42 匹配(5 WARN)`；13/14/15 `[SKIP] 无兄弟仓/索引`；16 pubkey-sync `[SKIP] 缺 validate-index.sh` + market 子步 SKIP；17 交叉编译 `[OK]`；18 race `[SKIP]`；19 全仓 -race `[OK] 17 包/82s/零 DATA RACE`；20 usability `1 WARN`；21 pkg/pluginapi -race `[OK] 2 包/2s/零 DATA RACE`。

**三缺陷闭合（本次复跑逐条实证）：**
1. docs-check：`[PASS] 检查 1383 条相对链接，全部可达（其中 12 条兄弟仓缺失豁免 SKIP）` + 12 条逐条 `[SKIP]`，段末 `docs-check: 5 pass, 1 warn, 0 fail` → SKIP 不 FAIL，①闭合。
2. secret-check：`secret-check: 0 FAIL / 42 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`，5 条 WARN 均为 grep 正则模式片段 → 0 FAIL，②闭合。
3. pubkey-sync：`[SKIP] 缺少 …/kore-plugins/scripts/validate-index.sh…：索引公钥一致性跳过，不阻断独立 clone` + market 子步 SKIP → exit0 不 FAIL，③闭合。

**诚实注记如实保留：**20/21 打印 `[FAIL] 未找到任何 ../kore-plugin-*/info.json（PLUGIN_REPOS_DIR=/tmp/kc-r77-v/..）`，段末按 G-33 标 `[WARN] usability-check 有 1 处新违规（WARN 级不阻断；单跑为 exit 1）`；整体仍 `[OK] 门禁全部通过` / rc=0。此为兄弟插件仓缺失的 WARN 级判据，非阻断 FAIL，不掩盖。无阻断 FAIL、三缺陷均闭合 → 维 4 PASS。

## 维 5 · 清理与主实例（全部只读复核）

```
$ ls -ld /tmp/kc-r77 /tmp/kc-r77-gocache /tmp/kc-r77-gomodcache /tmp/kc-r77-probe /tmp/kc-r77-v   → 全部 No such file or directory   RC=2（=不存在）
$ ls -ld /tmp/kore-plugins   → No such file or directory   RC=2
$ pgrep -a -x kored   → 无输出   RC=1
$ curl -s -o /dev/null -w '%{http_code}' localhost:8787/-/healthz   → 200   curl_rc=0
$ curl -s localhost:8787/-/healthz   → {"status":"ok"}
$ sha256sum bin/kored   → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c   （未变）
$ stat -c '%y' .kore-local.yaml   → 2026-11-25 20:15:44.752489766 +0800   （未变）
$ git status --short | wc -l   → 34   （含他人 dirty：M scripts/usability-pending.txt + 大量 ??，开工原样保留）
$ git diff --cached --name-only   → 空（无他人暂存被误带）
```
独立复跑自身清理：管线内 `rm -rf /tmp/kc-r77-v /tmp/kc-r77-v-gocache /tmp/kc-r77-v-gomodcache` 报 `CLEAN_RC=1`（同报告诚实注记：沙箱对 GOMODCACHE 部分只读文件权限不足）；**新 bash 调用复测三个路径全 GONE**，与报告口径一致，属本机沙箱 tmpfs 特性而非清理遗漏。维 5 PASS。

## 维 6 · git 合规（只读复核）

```
$ git show --stat --format='SHA=%H%nPARENTS=%P%nAUTHOR=%an <%ae>%nSUBJECT=%s%nBODY=%b' a376dff
SHA=a376dff93fbf5680c471fb0958d41753c43bc9ac
PARENTS=a6daa8827b138a8d51ca4fcd63813876d6d9209a
AUTHOR=pengtang1024 <pengtang1024@qq.com>
SUBJECT=[agent:clean-clone-r77] docs(verify): 当前版本 v0.1.11 干净 clone 独立复现构建终检
BODY=Signed-off-by: pengtang1024 <pengtang1024@qq.com>
 .agents/verify/clean-clone-r77.md | 162 ++++++++++++++++++++++++++++++++++++++
 1 file changed, 162 insertions(+)
$ git rev-parse a376dff^   → a6daa8827b138a8d51ca4fcd63813876d6d9209a   （父链正确）
$ git show --numstat --format='' a376dff   → 162  0  .agents/verify/clean-clone-r77.md
$ git branch -r --contains a376dff   → 空（未 push）
$ git tag --points-at a376dff        → 空（未 tag）
$ git worktree list   → /home/pt/Work/GolandProjects/kore-pl/kore a376dff [main]   （仅主工作树）
$ git branch --list 'wt-*' 'tmp-*'   → 空（无临时分支）
```
单文件 162 insertions、DCO Signed-off-by、`[agent:clean-clone-r77]` 前缀、入口断言、父提交、无 push/tag、无 worktree/临时分支残留——全部符合。维 6 PASS。

---

## 结论与交付

六维独立验收总评 **PASS**。本 verifier 以 `/tmp/kc-r77-v` 隔离目录独立复跑，逐条 corroborate 报告全部核心判据（build/sha/21 段/三缺陷/清理/git），未复用原执行者结论。三条诚实注记（usability WARN / 管线内 rm 权限告警但 tmpfs 下消失 / 本机隔离非真实机器）如实保留。注记：原证据日志 `.r77-run.log` 当前不存在，由本次独立复跑证据替代，不构成 BLOCKED。

提交口径：仅本文件为唯一写域；精确 `git add -- .agents/verify/clean-clone-r77-verification.md` + `git commit -s -m "[agent:clean-clone-verifier] docs(verify): 干净 clone v0.1.11 复现终检独立验收 PASS" -- .agents/verify/clean-clone-r77-verification.md`；只 commit 不 push/tag；他人 dirty 原样保留。
