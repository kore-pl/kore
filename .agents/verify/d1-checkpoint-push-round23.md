# D1 检查点精确提交与推送报告（round23）

> 执行子 agent: d1-checkpoint-push · 时间: 2026-12-12 14:07–14:12 +0800 · 仓库: /home/pt/Work/GolandProjects/kore-pl/kore（内核仓）
> 结论: 成功。D1 检查点已作为单一 commit 82263c9f0df97e5958b3071540ec678407c42f64 精确提交，并一次推送到 origin（Gitea 权威源）main；无并发轨道文件被卷入；运行态未触碰。

---

## 0. 完成判据逐条

| 判据 | 结果 | 证据 |
|---|---|---|
| D1 检查点已提交 | ✅ | commit 82263c9，message 首行 [agent:site-root-d1] feat(pluginapi): 站点根策略注入与 realpath 安全收口（ADR-0076 D1） |
| 已推 origin（Gitea 权威源） | ✅ | git push origin main exit 0；git ls-remote origin refs/heads/main = 82263c9f0df97e5958b3071540ec678407c42f64 |
| 无他人文件被卷入 | ✅ | commit 81 文件全部落在授权前缀内；cmd/kored/、internal/core/supervisor/、BOARD.md、web/、Makefile、0011-alert-storm、0078-server-management 零命中；DECISIONS.md 只新增 ADR-0076 一行 |
| 报告落盘 | ✅ | 本文件 .agents/verify/d1-checkpoint-push-round23.md |
| 不推 github/gitee、无 tag | ✅ | 仅执行 git push origin main 一次；未带 tag、未 --all、未 --force、未改旧 tag |

---

## 1. 前置侦察

### 1.1 定位仓库（工作区根不是 git 仓）

~~~
$ pwd
/home/pt/Work/GolandProjects/kore-pl
$ git rev-parse HEAD
fatal: 不是 Git 仓库（或者任何父目录）：.git
退出码: 128
~~~

find 定位到内核仓为 /home/pt/Work/GolandProjects/kore-pl/kore，后续所有命令均在此目录执行。

### 1.2 HEAD 与全部 tracked 改动

~~~
$ git rev-parse HEAD
129a913ebaa4e4831c6b9e590999a7c044a28394

$ git status -sb
## main...origin/main [领先 15]

$ git status --short --untracked-files=no
 M .agents/LOG/DECISIONS.md
 M pkg/pluginapi/nginxconf.go

$ git remote -v
gitea	ssh://git@gitea.iouf.cn:2222/kore-pl/kore.git (fetch)
gitea	ssh://git@gitea.iouf.cn:2222/kore-pl/kore.git (push)
gitee	git@gitee.com:pengtang1024/kore.git (fetch)
gitee	git@gitee.com:pengtang1024/kore.git (push)
github	git@github.com:kore-pl/kore.git (fetch)
github	git@github.com:kore-pl/kore.git (push)
origin	https://gitea.iouf.cn/kore-pl/kore.git (fetch)
origin	https://gitea.iouf.cn/kore-pl/kore.git (push)
退出码: 0
~~~

归属确认：
- pkg/pluginapi/nginxconf.go —— 我的 D1 改动（新增 NginxPolicyWithSiteRoots / checkSitePathInPrefixes / validateSiteRootPrefixes / checkRealpathInPrefixes / evalSymlinksAllowMissing / checkDisableSymlinks，root 与 alias 改走 realpath 收口）。git diff 原文核对完毕，无他人改动混入。
- .agents/LOG/DECISIONS.md —— 工作树相对 HEAD 追加 3 行：ADR-0077 告警风暴、ADR-0078 面板插件化、ADR-0076 站点根。其中「竞品迁入」行经核对已在 HEAD（129a913，imp-kore 轨道提交），是 diff 的 context 行而非新增行。
- 其余未跟踪文件按任务范围逐一归类；0011-alert-storm-c5-verification/、0078-server-management-panel-is-a-plugin.md、deploy-d2.md、config/、data/、dist/ 等并发轨道文件未纳入暂存。

### 1.3 证据完备性与日志纳管

- 两份 spec 目录的 .exit 全部为 0（spec 0010：author-verbose / gofmt / race / redteam-race / redteam-verbose / test / vet；spec 0011：另含 go-version / rt-race / rt-verbose / source-sha256 / gofmt-first），共 16 项。
- .gitignore:24 的 *.log 规则会忽略证据日志，但仓库已有 5 个 .log 被 force-add 跟踪的先例；为满足任务给定的 spec 目录整目录范围，对我这两份 spec 内的 33 个 .log 用 git add -f 精确补入（仅这两个目录，范围外零命中）。

---

## 2. 精确暂存 + 提交

### 2.1 DECISIONS.md 处理：未跳过，用索引隔离只注入末尾 1 行

采用 git update-index --cacheinfo：blob = git show HEAD:.agents/LOG/DECISIONS.md（HEAD 原样）+ 一个空行 + 工作树最后一行（唯一的 ADR-0076 行）。未使用 git add . / -A，未改工作树文件。

~~~
$ git show HEAD:.agents/LOG/DECISIONS.md > base
$ tail -n 1 .agents/LOG/DECISIONS.md > myline
$ echo my_line_lines=$(wc -l < myline)
1
$ grep -q 'ADR-0076 站点根进统一目录' myline    # exit 0
$ blob=$(git hash-object -w new)   # 8f091aebd13bc914d360737329627c1d1f816708
$ git update-index --cacheinfo 100644,$blob,.agents/LOG/DECISIONS.md
退出码: 0
~~~

暂存的 DECISIONS.md diff（新增内容行只有 ADR-0076 一条）：

~~~
@@ -205,3 +205,5 @@
 | 2026-12-08 | container D2 引擎安装 ... ADR-0075 ... |
 
 | 2026-12-12 | 站点迁移 / 竞品迁入功能彻底移除（对标不等于替代） ... |   <-- context，已在 HEAD
+
+| 2026-12-12 | ADR-0076 站点根进统一目录：D1 SDK 技术门禁解除 → 放行 D2 实施（G-23 留痕；...） |  <-- 本次唯一新增
~~~

> 并行轨道的 ADR-0077 / ADR-0078 两行仍留在工作树未提交；「竞品迁入」行本已在 HEAD，本次未改动。提交后 git diff 的新增行只有 0077 / 0078，证明隔离成功。

### 2.2 两次护栏中止（均发生在 commit 之前，未产生提交）

| 退出码 | 原因 | 处置 |
|---|---|---|
| 96 | 护栏正则把「竞品迁入」context 行误判为新增并发条目 | 核对确认该行已在 HEAD；护栏改为只检查以 + 开头的新增行（排除 +++ 与空 +） |
| 99 | 护栏把空新增行标记 + 计为内容行 | 护栏改为先过滤单纯的 + 行再计数 |

两次中止后索引中的暂存内容保持不变，未 amend、未回滚、未 force push。

### 2.3 精确暂存清单与最终护栏

~~~
$ git add -- pkg/pluginapi/nginxconf.go pkg/pluginapi/nginxconf_siteroot_test.go \
    .agents/verify/site-root-d1-sdk-round23.md \
    .agents/verify/site-root-d1-redteam-round23.md \
    .agents/verify/site-root-d1-fix-round23.md \
    .agents/verify/site-root-d1-fix-redteam-round23.md \
    .agents/verify/site-root-adr-review-round23.md \
    .agents/specs/0010-siteroot-d1-verification \
    .agents/specs/0011-siteroot-d1-fix-redteam \
    docs/DECISIONS/0076-site-root-unified-dir-review.md
退出码: 0

$ git add -f -- .agents/specs/0010-siteroot-d1-verification .agents/specs/0011-siteroot-d1-fix-redteam
退出码: 0
warning: in the working copy of '.../collect.log', CRLF will be replaced by LF the next time Git touches it
warning: in the working copy of '.../gates-driver.log', CRLF will be replaced by LF the next time Git touches it
warning: in the working copy of '.../transfer.log', CRLF will be replaced by LF the next time Git touches it
warning: in the working copy of '.../vm-prep-local.log', CRLF will be replaced by LF the next time Git touches it

$ git diff --cached --name-only | wc -l
81
$ git diff --cached --name-only | grep -vE '<授权前缀>'    # 越界文件
NONE
$ git diff --cached --name-only | grep -E '(^cmd/kored/|^internal/core/supervisor/|^BOARD|^web/|^Makefile|0011-alert-storm|0078-server-management|d1-checkpoint-push)'
NONE

$ git diff --cached -- .agents/LOG/DECISIONS.md | grep '^+' | grep -v '^+++' | grep -v '^+$' | wc -l
1
$ git diff --cached -- .agents/LOG/DECISIONS.md | grep -E 'ADR-0077|ADR-0078|竞品迁入'   # 检查新增行
NONE

$ git diff --cached --stat | tail -5
 .agents/verify/site-root-d1-sdk-round23.md         | 156 ++++++++
 .../DECISIONS/0076-site-root-unified-dir-review.md | 140 +++++++
 pkg/pluginapi/nginxconf.go                         | 191 +++++++++-
 pkg/pluginapi/nginxconf_siteroot_test.go           | 424 +++++++++++++++++++++
 81 files changed, 3453 insertions(+), 2 deletions(-)
~~~

### 2.4 提交

~~~
$ git commit -m '[agent:site-root-d1] feat(pluginapi): 站点根策略注入与 realpath 安全收口（ADR-0076 D1）'
[main 82263c9] [agent:site-root-d1] feat(pluginapi): 站点根策略注入与 realpath 安全收口（ADR-0076 D1）
 81 files changed, 3453 insertions(+), 2 deletions(-)
 create mode 100644 .agents/specs/0010-siteroot-d1-verification/...（41 个文件，含 16 个 force-add 的 .log）
 create mode 100644 .agents/specs/0011-siteroot-d1-fix-redteam/...（32 个文件，含 17 个 force-add 的 .log）
 create mode 100644 .agents/verify/site-root-adr-review-round23.md
 create mode 100644 .agents/verify/site-root-d1-fix-redteam-round23.md
 create mode 100644 .agents/verify/site-root-d1-fix-round23.md
 create mode 100644 .agents/verify/site-root-d1-redteam-round23.md
 create mode 100644 .agents/verify/site-root-d1-sdk-round23.md
 create mode 100644 docs/DECISIONS/0076-site-root-unified-dir-review.md
 create mode 100644 pkg/pluginapi/nginxconf_siteroot_test.go
退出码: 0

$ git rev-parse HEAD
82263c9f0df97e5958b3071540ec678407c42f64
~~~

提交 SHA: 82263c9f0df97e5958b3071540ec678407c42f64

### 2.5 git show --stat 核对

~~~
$ git show --stat --format='commit %H%nAuthor: %an <%ae>%nDate: %ad%n    %s' HEAD
commit 82263c9f0df97e5958b3071540ec678407c42f64
Author: pengtang1024 <pengtang1024@qq.com>
Date: Sat Dec 12 14:10:59 2026 +0800
    [agent:site-root-d1] feat(pluginapi): 站点根策略注入与 realpath 安全收口（ADR-0076 D1）

 .agents/LOG/DECISIONS.md                           |   2 +
 .../ubuntu-noble/attempt1-failure.txt             |   5 +
 .../ubuntu-noble/attempt1-run-all.log             |  13 +
 .../ubuntu-noble/attempt2-failure.txt             |   5 +
 .../ubuntu-noble/attempt2-run-all.log             |  43 +++
 .../ubuntu-noble/attempt3-failure.txt             |   5 +
 .../ubuntu-noble/attempt3-run-all.log             |  87 +++++
 .../ubuntu-noble/author-verbose.exit              |   1 +
 .../ubuntu-noble/author-verbose.log               |  81 ++++
 .../ubuntu-noble/base-image-info.txt              |  19 +
 .../ubuntu-noble/disk-resize.txt                  |  20 +
 .../ubuntu-noble/go-tarball-sha256.txt            |   1 +
 .../ubuntu-noble/gofmt.exit                       |   1 +
 .../ubuntu-noble/gofmt.log                        |   0
 .../ubuntu-noble/host-git-status-pluginapi.txt    |   2 +
 .../ubuntu-noble/host-head.txt                    |   1 +
 .../ubuntu-noble/race.exit                        |   1 +
 .../ubuntu-noble/race.log                         |   2 +
 .../ubuntu-noble/redteam-race.exit                |   1 +
 .../ubuntu-noble/redteam-race.log                 |  65 ++++
 .../ubuntu-noble/redteam-verbose.exit             |   1 +
 .../ubuntu-noble/redteam-verbose.log              |  65 ++++
 .../ubuntu-noble/redteam_siteroot_test.go         | 290 ++++++++++++++
 .../ubuntu-noble/root-image-download.log          |   2 +
 .../ubuntu-noble/run-all.log                      | 178 +++++++++
 .../ubuntu-noble/source-sha256-host.txt           |   3 +
 .../ubuntu-noble/source-sha256-in-vm.txt          |   3 +
 .../ubuntu-noble/source-sha256-vm-copy.txt        |   3 +
 .../ubuntu-noble/test.exit                        |   1 +
 .../ubuntu-noble/test.log                         |   2 +
 .../ubuntu-noble/vet.exit                         |   1 +
 .../ubuntu-noble/vet.log                          |   0
 .../ubuntu-noble/virsh-after-cleanup.txt          |   5 +
 .../ubuntu-noble/virt-install-attempt4.log        |   9 +
 .../ubuntu-noble/virt-install.log                 |   9 +
 .../ubuntu-noble/vm-apt-build-essential-attempt4.log | 104 ++++
 .../ubuntu-noble/vm-apt-build-essential.log       | 177 +++++++++
 .../ubuntu-noble/vm-disk.txt                      |  14 +
 .../ubuntu-noble/vm-gcc.txt                       |   1 +
 .../ubuntu-noble/vm-ip.txt                        |   1 +
 .../ubuntu-noble/vm-os.txt                        |   7 +
 .../specs/0010-siteroot-d1-verification/spec.md   | 129 +++++++
 .../ubuntu-noble/author-verbose.exit              |   1 +
 .../ubuntu-noble/author-verbose.log               | 123 ++++++
 .../ubuntu-noble/collect.log                      |  46 +++
 .../ubuntu-noble/gates-driver.log                 |  13 +
 .../ubuntu-noble/go-version.exit                  |   1 +
 .../ubuntu-noble/go-version.log                   |   1 +
 .../ubuntu-noble/gofmt-first.exit                 |   1 +
 .../ubuntu-noble/gofmt-first.log                  |   1 +
 .../ubuntu-noble/gofmt.exit                       |   1 +
 .../ubuntu-noble/gofmt.log                        |   0
 .../ubuntu-noble/pluginapi-snapshot-sha256.txt    |   1 +
 .../ubuntu-noble/race.exit                        |   1 +
 .../ubuntu-noble/race.log                         |   2 +
 .../ubuntu-noble/redteam_fix_siteroot_test.go     | 274 ++++++++++++++
 .../ubuntu-noble/rt-race.exit                     |   1 +
 .../ubuntu-noble/rt-race.log                      |  52 +++
 .../ubuntu-noble/rt-verbose.exit                  |   1 +
 .../ubuntu-noble/rt-verbose.log                   |  52 +++
 .../ubuntu-noble/run-all.log                      |  20 +
 .../ubuntu-noble/source-sha256-host.txt           |   2 +
 .../ubuntu-noble/source-sha256.exit               |   1 +
 .../ubuntu-noble/source-sha256.log                |   3 +
 .../ubuntu-noble/test.exit                        |   1 +
 .../ubuntu-noble/test.log                         |   2 +
 .../ubuntu-noble/transfer.log                     |  13 +
 .../ubuntu-noble/vet.exit                         |   1 +
 .../ubuntu-noble/vet.log                          |   0
 .../ubuntu-noble/vm-cleanup.log                   |  34 ++
 .../ubuntu-noble/vm-create.log                    |  34 ++
 .../ubuntu-noble/vm-prep-local.log                |   2 +
 .agents/specs/0011-siteroot-d1-fix-redteam/spec.md | 128 +++++++
 .agents/verify/site-root-adr-review-round23.md     | 118 ++++++
 .agents/verify/site-root-d1-fix-redteam-round23.md |  70 ++++
 .agents/verify/site-root-d1-fix-round23.md         | 111 ++++++
 .agents/verify/site-root-d1-redteam-round23.md     |  72 ++++
 .agents/verify/site-root-d1-sdk-round23.md         | 156 ++++++
 .../DECISIONS/0076-site-root-unified-dir-review.md | 140 +++++++
 pkg/pluginapi/nginxconf.go                         | 191 +++++++++-
 pkg/pluginapi/nginxconf_siteroot_test.go           | 424 +++++++++++++++++++++
 81 files changed, 3453 insertions(+), 2 deletions(-)
退出码: 0
~~~

---

## 3. 推送 origin main（一次，FF，不 force / 不带 tag / 不 --all）

~~~
$ git rev-parse HEAD
82263c9f0df97e5958b3071540ec678407c42f64
$ git rev-parse origin/main
32a80861277ecf2ab8b96b32347042a298dbc40f
$ git merge-base --is-ancestor origin/main HEAD
退出码: 0        # 0 = 可 fast-forward，无并发推进导致非 FF
$ git status -sb | head -1
## main...origin/main [领先 16]

$ git push origin main
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统    # 凭证锁告警，非致命
To https://gitea.iouf.cn/kore-pl/kore.git
   32a8086..82263c9  main -> main
退出码: 0

$ git rev-parse HEAD
82263c9f0df97e5958b3071540ec678407c42f64
$ git rev-parse origin/main
82263c9f0df97e5958b3071540ec678407c42f64
$ git status -sb | head -1
## main...origin/main                               # 0/0

$ git ls-remote origin refs/heads/main
82263c9f0df97e5958b3071540ec678407c42f64	refs/heads/main
退出码: 0
~~~

- 推送前：## main...origin/main [领先 16]（behind 0，可 FF）。
- 推送后：## main...origin/main（0/0）；Gitea 权威源 refs/heads/main 与本地 HEAD 一致。
- 未推 github / gitee（本检查点无 tag，按口径 tag 才三端推）。

---

## 4. 并发轨道隔离核对

提交后工作树状态：

~~~
$ git status --short --untracked-files=no
 M .agents/LOG/DECISIONS.md
$ git diff -- .agents/LOG/DECISIONS.md | grep '^+' | grep -v '^+++' | grep -v '^+$'
+| 2026-12-12 | 告警风暴「共 102 条 · 未读 25」根因 ... ADR-0077 ... |
+| 2026-12-12 | 产品定位第一性原理 + 面板模块功能正确性缺口 ... ADR-0078 ... |
~~~

- 唯一剩余 tracked 改动是 DECISIONS.md，且只剩 0077 / 0078 两条并发条目（未提交、留在工作树）。
- D2 轨道写域（cmd/kored/**、internal/core/supervisor/**）零命中；BOARD.md、web/**、Makefile、其它并发 spec/verify 报告零命中。
- 未改旧 tag、未 force push、未 amend。

---

## 5. 运行态未触碰（8787）

正确探针路径为 /-/healthz（在 auth/csrf/rate_limit 白名单；/healthz、/health、/api/v1/healthz 分别为 404/404/401，属预期）。

~~~
# 提交前
$ curl -sS -m 5 -o /tmp/d1-healthz-body -w 'HTTP_CODE=%{http_code}\n' http://127.0.0.1:8787/-/healthz
HTTP_CODE=200
curl_exit=0
{"status":"ok","invoke_budget":"16 MiB",...}

# 推送后
$ curl -sS -m 5 -o /tmp/d1-healthz-after -w 'HTTP_CODE=%{http_code}\n' http://127.0.0.1:8787/-/healthz
HTTP_CODE=200
curl_exit=0
{"status":"ok","invoke_budget":"16 MiB",...}
~~~

全程未重启 / 未改运行实例 / 未装包 / 未跑宿主侧构建测试；D1 的 VM 内验证证据随 spec 0010 / 0011 一并提交（16 项 .exit 全 0）。

---

## 6. 关于 DECISIONS.md 的最终说明（未跳过）

任务允许在无法干净分离时跳过该文件。本次可以干净分离：HEAD 末尾本已包含「竞品迁入」行，工作树新增的只有 0077 / 0078 / 0076 三行；用 git update-index --cacheinfo 构造「HEAD 原文 + 空行 + ADR-0076 唯一行」的 blob 后，提交 diff 中新增内容行恰为 1 条（ADR-0076），不含 0077 / 0078，也不改写已在 HEAD 的竞品迁入行。因此按任务的首要口径将其纳入检查点，没有跳过。

> 本文件由 d1-checkpoint-push 落盘，位于工作树未跟踪状态（报告描述的是它自身生成之前的 commit / push 结果，故不纳入该 commit）。
