# D2 检查点精确提交与推送报告（round23）

> 执行子 agent: d2-checkpoint-push · 时间: 2026-12-12 14:36–14:41 +0800 · 仓库: /home/pt/Work/GolandProjects/kore-pl/kore（内核仓 kore/）
> 结论: 成功。D2 检查点已作为**单一 commit** `b91e13ae2dad277e692483dd2aef53bfcf630751` 精确提交，并**一次推送**到 origin（Gitea 权威源）main；无并发轨道文件 / 0079 / k2-adr 被卷入；运行态未触碰。
> 推送范围说明: origin/main 提交前为 D1 的 `82263c9`，本地领先 3 个并发轨道已提交未推的 commit（`086269d` / `f5f7d75` / `346558d`）；本次 FF 推送把这 3 个已提交工作与 D2 一起一批推完，共 4 个 commit，符合「一批推完」授权。

---

## 0. 完成判据逐条

| 判据 | 结果 | 证据 |
|---|---|---|
| D2 检查点已精确提交 | ✅ | commit `b91e13a`，message 首行 `[agent:site-root-d2] feat(core): 站点根策略内核装配 K1 与 thin-shell 精确豁免（ADR-0076 D2）`；39 文件全在授权前缀内 |
| 已推 origin（Gitea 权威源） | ✅ | `git push origin main` exit 0；`git ls-remote origin refs/heads/main` 由 `82263c9` → `b91e13a`；推后 0/0 |
| 无他人文件 / 0079 / k2-adr 被卷入 | ✅ | `git show --name-only HEAD` 对 `DISPATCH|0079|site-root-k2-adr|pkg/pluginapi|k2-adr` 零命中；DECISIONS.md 只新增 D2 一行；`git status` 仍见 `M .agents/LOG/DISPATCH.md`（4 行未提）与 `M .agents/LOG/DECISIONS.md`（其余并发行未提）；`docs/DECISIONS/0079-*` 与 `.agents/verify/site-root-k2-adr-round23.md` 提交时不存在（k2-adr agent 仍在运行） |
| 报告落盘 | ✅ | `kore/.agents/verify/d2-checkpoint-push-round23.md`（本报告） |
| 不推 github/gitee、无 tag、不 --all / --force | ✅ | 仅执行 `git push origin main` 一次；未带 tag、未 `--all`、未 `--force`、未改旧 tag |
| 运行态未触碰 | ✅ | 8787 `/-/healthz` 200；pid 文件 mtime 12-02、`bin/kored` mtime 12-08 未变；全程无重启 / 无装包 / 无宿主构建测试 |

---

## 1. 前置侦察

### 1.1 定位仓库（工作区根不是 git 仓）

```
$ pwd
/home/pt/Work/GolandProjects/kore-pl
$ git rev-parse --show-toplevel
fatal: 不是 Git 仓库（或者任何父目录）：.git
退出码: 128
```

内核仓为 `/home/pt/Work/GolandProjects/kore-pl/kore`，后续命令均在此目录执行（`origin = https://gitea.iouf.cn/kore-pl/kore.git`，Gitea 权威源）。

### 1.2 全量改动逐条确认归属

```
$ git status --short --untracked-files=normal
 M .agents/LOG/DECISIONS.md
 M .agents/LOG/DISPATCH.md
 M cmd/kored/filewrite.go
 M cmd/kored/filewrite_test.go
 M cmd/kored/serve_runtime.go
 M scripts/thin-shell-check.sh
?? .agents/.agents/
?? .agents/specs/0012-alert-storm-reverify/
?? .agents/specs/0012-site-root-d2/
?? .agents/verify/...（大量其它轨道报告与截图，逐条列为并发轨道，未提）
?? docs/DECISIONS/0078-server-management-panel-is-a-plugin.md
退出码: 0
```

归属判定：
- **D2（提）**：`cmd/kored/{filewrite.go,filewrite_test.go,serve_runtime.go}`、`scripts/thin-shell-check.sh`、`.agents/verify/site-root-d2-round23.md`、`.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/**`；`DECISIONS.md` 仅末尾「ADR-0076 D2 实施四项裁决」行。
- **并发轨道（不提）**：`DISPATCH.md` 4 行（ADR-0077 C4/C5/F1F3/F2 派发）、`DECISIONS.md` 另 2 行（ADR-0077 告警风暴、ADR-0078 产品定位）、`docs/DECISIONS/0078-*`、其余 `.agents/verify/**` 与运行态目录。
- **k2-adr（不碰）**：`docs/DECISIONS/0079-*`、`.agents/verify/site-root-k2-adr-round23.md`；侦察时（14:36）均尚未落盘，`k2-adr` agent 仍在 running。
- **D1 已推**：`pkg/pluginapi/**` 已在 `82263c9`，本次零命中。

### 1.3 sha256 核对（提交前 / 提交后一致）

```
$ sha256sum cmd/kored/filewrite.go cmd/kored/filewrite_test.go cmd/kored/serve_runtime.go scripts/thin-shell-check.sh .agents/verify/site-root-d2-round23.md
a8157f2fcf4d6d53782d17fbcb5ff2ddc51c071a4426fc0ac22a57da0bc336ff  cmd/kored/filewrite.go
ab9726abf2cad42fad7ffa1f6e4b997479a6fc94fa5f2c1b3fd67a9525583506  cmd/kored/filewrite_test.go
f793d105c50a6c57b3a207a7a1912af83083e3643968c0b1ab45e9d8636c80dd  cmd/kored/serve_runtime.go
a2235285afa91d29c7e05904b91471e9297015b29524ead8ca1e7d2ebea39f17  scripts/thin-shell-check.sh
26331a33bb10d1ef07ef22aa8c63e34348b493c7d9d94713ad122fca7fdf50b2  .agents/verify/site-root-d2-round23.md
退出码: 0
```

### 1.4 提交前分支 / FF / 远端状态

```
$ git rev-parse --abbrev-ref HEAD
main
$ git rev-list --left-right --count origin/main...HEAD
0	3                      # origin 后 0、本地领先 3（并发轨道已提交未推）
$ git merge-base --is-ancestor origin/main HEAD; echo ancestor_exit=$?
ancestor_exit=0            # FF 安全
$ git ls-remote origin refs/heads/main
82263c9f0df97e5958b3071540ec678407c42f64	refs/heads/main
退出码: 0
```

### 1.5 证据目录与 .gitignore

```
$ git status --short --ignored -- .agents/specs/0012-site-root-d2
?? .agents/specs/0012-site-root-d2/
!! .agents/specs/0012-site-root-d2/evidence/ubuntu-noble/{gates-driver,go-version,gofmt-all,gofmt-mine,gofmt,k1only,k1race,k2-contract,pluginapi-race,race,source-sha256,test,transfer,vet,virt-install,vm-cleanup,vm-disk-create,vm-ifaddr,vm-state}.log
$ git check-ignore -v <上述 .log>
.gitignore:24:*.log   （19 个 .log 命中）
退出码: 0
```

因此 19 个 `.log` 用 `git add -f` 精确补入；非 `.log` 证据（`.exit` / `.txt`）直接 `git add`。证据目录**没有 spec.md**（`ls -la` 只有 `evidence/`；全仓 `spec.md` 只在 0006/0009/0010/0011 批次）。**未虚构 spec.md**，只提交实际存在的 `evidence/ubuntu-noble/**` 34 个文件。

---

## 2. 精确暂存与提交（临时索引，DECISIONS.md 只取 D2 行）

```
$ TMPIDX=.git/d2-checkpoint-index
$ git read-tree HEAD                      # GIT_INDEX_FILE=$TMPIDX
$ GIT_INDEX_FILE=$TMPIDX git add -- cmd/kored/filewrite.go cmd/kored/filewrite_test.go \
    cmd/kored/serve_runtime.go scripts/thin-shell-check.sh .agents/verify/site-root-d2-round23.md
$ GIT_INDEX_FILE=$TMPIDX git add -f -- .agents/specs/0012-site-root-d2/
$ D2LN=$(grep -n 'ADR-0076 D2 实施四项裁决' .agents/LOG/DECISIONS.md | cut -d: -f1)   # 215
$ git show HEAD:.agents/LOG/DECISIONS.md > .git/d2-decisions-head.tmp
$ printf '\n' >> .git/d2-decisions-head.tmp
$ sed -n "$D2LN"p .agents/LOG/DECISIONS.md >> .git/d2-decisions-head.tmp
$ BLOB=$(git hash-object -w .git/d2-decisions-head.tmp)     # 62cda1b87325401143c69315c386e70594895f35
$ GIT_INDEX_FILE=$TMPIDX git update-index --cacheinfo 100644,"$BLOB",.agents/LOG/DECISIONS.md
$ rm -f .git/d2-decisions-head.tmp
$ GIT_INDEX_FILE=$TMPIDX git diff --cached --name-status HEAD
M	.agents/LOG/DECISIONS.md
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gate-exemption-evidence.txt
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gates-driver.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/go-tarball-sha256.txt
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/go-version.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt-all.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt-all.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt-mine.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt-mine.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gofmt.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k1only.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k1only.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k1race.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k1race.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k2-contract.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/pluginapi-race.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/pluginapi-race.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/race.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/race.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/source-sha256-host.txt
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/source-sha256.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/source-snapshot-sha256.txt
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/test.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/test.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/transfer.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vet.exit
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vet.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/virt-install.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vm-cleanup.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vm-disk-create.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vm-ifaddr.log
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vm-os.txt
A	.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/vm-state.log
A	.agents/verify/site-root-d2-round23.md
M	cmd/kored/filewrite.go
M	cmd/kored/filewrite_test.go
M	cmd/kored/serve_runtime.go
M	scripts/thin-shell-check.sh
退出码: 0
$ GIT_INDEX_FILE=$TMPIDX git diff --cached --name-only HEAD | grep -E 'DISPATCH|0079|site-root-k2-adr|pkg/pluginapi'
guard: 0 forbidden hits
$ GIT_INDEX_FILE=$TMPIDX git diff --cached HEAD -- .agents/LOG/DECISIONS.md
+
+| 2026-12-12 | ADR-0076 D2 实施四项裁决（lead 回 D2 实现者；G-23 留痕） | lead 裁决（依据 D2 实施中同步的 K1 组合口径 / thin-shell 命中 / K2 G-22 初判） | ①K1 组合口径：否决"在 cmd 计算路径白名单"，采纳"先取 FileWriteOptionsWithDirs 结果、仅 installDir 非空时把 Nginx.SiteRootPrefixes 设为 D1 helper 返回值"——G-01 合规（helper 结果装配，非业务词表赋值）②thin-shell "/sites"：否决拆词拼接（M1-01「不改门禁、不拆词」先例，拆词致语义漂移），采纳精确豁免——扩展写域至 scripts/thin-shell-check.sh，按 ADR-0028 一期/task-196 既有 neutralize() 模式给 ./cmd/kored/filewrite.go 精确中性化 sites 词根并注释依据（ADR-0023 §3.4 C 安装布局路径非 site 插件业务词），边界：只该文件只 sites 词根、其它词/文件强度不变、红线 1/2 不碰，须改前后门禁 exit 0 + 反例自证 ③cmd/kored/filewrite_test.go：批准加 K1 用例（同目录测试文件，完成判据必要）④K2 G-22：支持"全量 F1 在 D2 写域无法合法落地"初判——G-01 词表/G-14 协议+requires_kore+pkg 锁定/shapeKorePath 无 mkdir/父目录给 kore-site 写违反 F6 均为硬约束；采纳触发 ADR-0076 §9 复审、site 默认根继续 /var/www、不硬做；VM 真实用户权限实测作为证据；报告列出 K2 落地所需新 ADR 前置与代价 | ②精确豁免 vs 拆词：拆词让同一路径在源码里有两种写法、后续维护漂移且绕判据；精确豁免沿用仓库已验证的 neutralize() 机制，把布局路径显式登记为通用词，判据本体与红线不动，可反例自证，是治本 ④K2 不硬做：为让站点进安装目录而放宽父目录 group-write 会引入跨用户写（F6）、为知 domain 在内核加业务词表破 G-01、加 root-action 需 G-14 协议变更+requires_kore 抬版且 pkg/pluginapi 已被 D1 锁定——任一都得不偿失；按 ADR §5 D 回退分支保持 /var/www，把缺口显式留给新 ADR 裁决 | 写域明确扩展：scripts/thin-shell-check.sh（精确豁免）+ cmd/kored/filewrite.go + cmd/kored/filewrite_test.go + internal/core/supervisor/** + 报告；不碰 pkg/pluginapi/**（D1 已提交 82263c9）、其它并发轨道、运行态 | VM 内 K1 全绿 + thin-shell 改前后 exit 0 与反例 + K2 G-22 判定与权限实测 + 报告 site-root-d2-round23.md；不提交不 push（lead 统一） |
退出码: 0

$ cp .git/index .git/d2-real-index.bak && cp "$TMPIDX" .git/index
$ git commit -m '[agent:site-root-d2] feat(core): 站点根策略内核装配 K1 与 thin-shell 精确豁免（ADR-0076 D2）'
[main b91e13a] [agent:site-root-d2] feat(core): 站点根策略内核装配 K1 与 thin-shell 精确豁免（ADR-0076 D2）
 39 files changed, 493 insertions(+), 22 deletions(-)
退出码: 0
$ rm -f "$TMPIDX" .git/d2-real-index.bak
$ git rev-parse HEAD
b91e13ae2dad277e692483dd2aef53bfcf630751
```

提交时 stderr 非致命警告（工作树 CRLF→LF 规范化，仅 3 个 `.log`）：
```
warning: in the working copy of '.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/gates-driver.log', CRLF will be replaced by LF the next time Git touches it
warning: in the working copy of '.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k2-contract.log', CRLF will be replaced by LF the next time Git touches it
warning: in the working copy of '.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/transfer.log', CRLF will be replaced by LF the next time Git touches it
```

### 为什么 DECISIONS.md 用临时索引

工作树 `DECISIONS.md` 有 3 条新增行：207 告警风暴（ADR-0077，alert 轨道）、209 产品定位（ADR-0078，imp-kore 轨道）、215 D2 四项裁决；207/209 插在 HEAD 已有条目之前，215 为末尾追加。`git add -p` 需交互且易误选，`git commit -- <paths>` 会把整个文件一起提。故构造临时索引：`read-tree HEAD` 得到 HEAD 原文 → 只追加「空行 + 第 215 行 D2 裁决」生成 blob → `update-index --cacheinfo` 替换该路径。提交 diff 中 `DECISIONS.md` 只有 `+2`（1 空行 + 1 条 D2 行），ADR-0077 / ADR-0078 两行仍留在工作树未提交。临时索引避免与并发 agent 的暂存状态互相踩踏，用完即删。

### 为什么 DISPATCH.md 跳过不提

`DISPATCH.md` 工作树末尾新增 4 行全部属于 ADR-0077 并发轨道（C4 版本 bump、C5 verifier 验收、F1/F3 回派、F2 回派），与 D2 无关且属他人写域；无 D2 相关行可分离。按任务口径整文件跳过，提交后仍保持 `M .agents/LOG/DISPATCH.md` 未暂存，交由对应轨道 owner 处理。

---

## 3. 提交内容核对

```
$ git show --stat --oneline HEAD
b91e13a [agent:site-root-d2] feat(core): 站点根策略内核装配 K1 与 thin-shell 精确豁免（ADR-0076 D2）
 .agents/LOG/DECISIONS.md                           |   2 +
 .../ubuntu-noble/gate-exemption-evidence.txt       |  40 +++++
 .../evidence/ubuntu-noble/gates-driver.log         |  10 ++
 .../evidence/ubuntu-noble/go-tarball-sha256.txt    |   1 +
 .../evidence/ubuntu-noble/go-version.log           |   1 +
 .../evidence/ubuntu-noble/gofmt-all.exit           |   1 +
 .../evidence/ubuntu-noble/gofmt-all.log            |   4 +
 .../evidence/ubuntu-noble/gofmt-mine.exit          |   1 +
 .../evidence/ubuntu-noble/gofmt-mine.log           |   0
 .../evidence/ubuntu-noble/gofmt.exit               |   1 +
 .../evidence/ubuntu-noble/gofmt.log                |   5 +
 .../evidence/ubuntu-noble/k1only.exit              |   1 +
 .../evidence/ubuntu-noble/k1only.log               |   6 +
 .../evidence/ubuntu-noble/k1race.exit              |   1 +
 .../evidence/ubuntu-noble/k1race.log               |   6 +
 .../evidence/ubuntu-noble/k2-contract.log          |  20 +++
 .../evidence/ubuntu-noble/pluginapi-race.exit      |   1 +
 .../evidence/ubuntu-noble/pluginapi-race.log       |   2 +
 .../evidence/ubuntu-noble/race.exit                |   1 +
 .../evidence/ubuntu-noble/race.log                 |  18 +++
 .../evidence/ubuntu-noble/source-sha256-host.txt   |   4 +
 .../evidence/ubuntu-noble/source-sha256.log        |   4 +
 .../ubuntu-noble/source-snapshot-sha256.txt        |   1 +
 .../evidence/ubuntu-noble/test.exit                |   1 +
 .../evidence/ubuntu-noble/test.log                 |  18 +++
 .../evidence/ubuntu-noble/transfer.log             |   1 +
 .../evidence/ubuntu-noble/vet.exit                 |   1 +
 .../evidence/ubuntu-noble/vet.log                  |   0
 .../evidence/ubuntu-noble/virt-install.log         |   9 ++
 .../evidence/ubuntu-noble/vm-cleanup.log           |  20 +++
 .../evidence/ubuntu-noble/vm-disk-create.log       |   1 +
 .../evidence/ubuntu-noble/vm-ifaddr.log            |   6 +
 .../evidence/ubuntu-noble/vm-os.txt                |   5 +
 .../evidence/ubuntu-noble/vm-state.log             |   2 +
 .agents/verify/site-root-d2-round23.md             | 175 +++++++++++++++++++++
 cmd/kored/filewrite.go                             |  30 +++-
 cmd/kored/filewrite_test.go                        |  78 ++++++++-
 cmd/kored/serve_runtime.go                         |  25 +--
 scripts/thin-shell-check.sh                        |  12 ++
 39 files changed, 493 insertions(+), 22 deletions(-)
退出码: 0
$ git show --name-only --format= HEAD | grep -E 'DISPATCH|0079|site-root-k2-adr|pkg/pluginapi|k2-adr'
0 forbidden hits
退出码: 0
```

---

## 4. 推送 origin（Gitea 权威源，一次）

```
$ # 提交后 / 推送前
$ git rev-parse HEAD
b91e13ae2dad277e692483dd2aef53bfcf630751
$ git rev-list --left-right --count origin/main...HEAD
0	4
$ git merge-base --is-ancestor origin/main HEAD; echo ancestor_exit=$?
ancestor_exit=0
$ git ls-remote origin refs/heads/main
82263c9f0df97e5958b3071540ec678407c42f64	refs/heads/main

$ git push origin main
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统     # 凭证锁告警，非致命
To https://gitea.iouf.cn/kore-pl/kore.git
   82263c9..b91e13a  main -> main
push_exit=0

$ git ls-remote origin refs/heads/main
b91e13ae2dad277e692483dd2aef53bfcf630751	refs/heads/main
$ git rev-list --left-right --count origin/main...HEAD
0	0
$ git merge-base --is-ancestor origin/main HEAD; echo ancestor_exit=$?
ancestor_exit=0
$ git status --short --untracked-files=no
 M .agents/LOG/DECISIONS.md
 M .agents/LOG/DISPATCH.md
```

仅一次 `git push origin main`，无 tag / `--all` / `--force`，未推 github / gitee，未改旧 tag。

---

## 5. 运行态（8787）未触碰

```
$ curl -sS -o /dev/null -w '%{http_code}\n' --max-time 5 http://127.0.0.1:8787/-/healthz
200
curl_exit=0
$ curl -sS --max-time 5 http://127.0.0.1:8787/-/healthz
{"status":"ok","invoke_budget":"16 MiB","invoke_budget_source":"default(无 cgroup 限额，16 MiB)","memory_limit":"unknown","memory_advice":"未检测到 cgroup memory.max（无限额或不可读）：按默认/环境变量预算 16 MiB 运行，无额外内存限制建议"}
$ cat kored.pid
1561356
$ stat -c '%y %s %n' kored.pid kore/bin/kored kore/data kore/config
2026-12-02 00:25:08.902724205 +0800 8 kored.pid
2026-12-08 17:53:10.337669485 +0800 14721186 kore/bin/kored
2026-12-12 10:33:23.635038527 +0800 kore/data
2026-12-12 10:33:37.453325341 +0800 kore/config
$ ss -ltnp | grep ':8787'
LISTEN 0      4096   127.0.0.1:8787 0.0.0.0:*
```

探针路径为 `/-/healthz`（auth/csrf/rate_limit 白名单，沿用 D1 口径）。pid 文件 mtime 12-02、二进制 mtime 12-08、data/config mtime 10:33 均早于本轮（14:36 起），且全程未执行任何重启 / kill / 装包 / 宿主侧构建测试命令；沙箱 `--unshare-pid` 下 `/proc/1561356` 不可见，故以 pid 文件未被重写 + 二进制未被替换 + 健康端点持续 200 作为未重启证据。

---

## 6. 备注与偏差（如实登记）

1. **spec.md 缺失**：任务写域列 `.agents/specs/0012-site-root-d2/**（spec.md + evidence/ubuntu-noble/**）`，但侦察时该目录只有 `evidence/`，无 `spec.md`（`site-root-d2` agent 已 inactive，不会补写）。未虚构文件，实际提交 34 个证据文件。
2. **本报告不纳入该 commit**：与 D1 先例一致（`d1-checkpoint-push-round23.md` 同为未跟踪证据）。报告描述的是其自身生成之前的 commit / push 结果，若纳入会造成提交 sha 自指循环。本报告落盘于工作树 `.agents/verify/`，未跟踪、未提交。
3. **凭证锁告警**：`git push` 输出 `fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统`，推送仍 exit 0、远端已更新，非致命，按授权口径忽略。
4. **CRLF 规范化警告**：3 个 `.log` 提交时出现 CRLF→LF 提示，未影响内容与提交结果。
5. **提交后工作树仍 `M` 两个 LOG 文件**：`DECISIONS.md`（ADR-0077 / 0078 两行）与 `DISPATCH.md`（4 行）属并发轨道，保留给对应 owner；本 agent 未触碰。
6. **验证分工**：D2 的 gofmt / vet / test / -race / thin-shell 门禁与 K2 G-22 判定的**命令、退出码、原文**在 `.agents/verify/site-root-d2-round23.md` 与本次提交的 `evidence/ubuntu-noble/**` 内（VM Ubuntu 24.04.5），本 agent 未重跑，仅回读证据并核对 sha256。
7. **k2-adr 文件落盘时序**：`docs/DECISIONS/0079-site-root-controlled-dir-action.md` 在本检查点提交 / 推送**之后**才由 k2-adr agent 写入工作树（最终核对时可见），仍为未跟踪文件、未提交未推送，未被本检查点卷入；`.agents/verify/site-root-k2-adr-round23.md` 最终核对时仍不存在。
