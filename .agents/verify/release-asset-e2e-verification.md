# 发布资产端到端实证独立验收（task-435 / G-09 verifier）

> 复核对象：commit `6c5da9e`（父 `5c62af1`），单文件 `.agents/verify/release-asset-e2e-r78.md`（192 行）。
> 复核人：`release-asset-verifier`（G-09，独立于 `release-asset-e2e` 实现者，不复用其结论）。
> 复核时刻：2026-11-30 06:00–06:03 +0800；工作目录 `/home/pt/Work/GolandProjects/kore-pl/kore`。
> 纪律：全程只读复核；写入仅限 `/tmp` 隔离目录与本验收报告；未 push / tag / 建 Release；未重放任何写操作（原 harness 已删），采信原始证据 + 源码锚点，不伪造重放。

## 总评：**PASS**

六维逐项全部 PASS。无 SHA 不一致、无登录证据不成立、无清理遗漏、无 git 越界。仅提交本验收报告，精确 `git add` + `git commit -s -- <精确路径>`。诚实边界（可安装 ≠ 生产部署、本机 ≠ 所有发行版、瘦包商店空属预期、无竞品断言、墙钟上界口径）在下方逐条如实保留，不掩盖。

---

## 维度 1 · 报告自洽（PASS）

被核报告 §0（第 190–192 行）总评 **PASS**，声称「三方 sha 一致、包内自洽、隔离实例端到端可用（healthz 200 / 未授权 401 / 登录 200 / 面板与静态资源 200 / 可选改密闭环 200）。无 SHA 不一致、无登录失败、无清理遗漏。仅 commit 报告文件，未 push/tag/建 Release。无 UI 改动，不触发 G-28」。逐条对照各步骤命令 / 退出码 / 关键输出 / 诚实边界，结论一致：

- 第 1 步（发布资产确认）与本报告维度 3 实测逐字吻合（tar 结构、5123637 B、三方 sha、包内自洽）。
- 第 2 步（下载 + 校验）三方 sha、下载 200、size=5123637、cmp 逐字节相同——verifier 独立复下载确认（见维度 3）。
- 第 3/4 步（隔离、登录、面板、改密闭环）与源码锚点一致（见维度 4）。
- 第 5 步（诚实边界）逐条成立，无夸大（见文末诚实边界）。
- 清理 + 回读段与维度 5 实测一致（目录 GONE、exclude 0、端口 FREE、主实例未变）。
- §0 声明「无 UI 改动，不触发 G-28」成立：commit 单文件为 `.md`，无截图/视图改动。

### 第 0 步重复性核查证据复核（PASS）

被核报告第 12–17 行给出两条 grep 与交集结论「唯一命中 resource-guard-r73.md」。verifier 独立复跑（排除被核报告自身 r78 后）：

```
$ ls .agents/verify/*.md | wc -l
  → 458 (exit 0)                       # 测试时为 457；现 +1 = 被核报告 r78 自身入库；诚实见下
$ grep -rl 'kore/releases/download/v0\.1\.\|kore-[0-9]\.[0-9]\.[0-9]*\.tar\.gz' .agents/verify/*.md | grep -v r78 | LC_ALL=C sort -u
  → credential-cli-reset-verification.md / kore-012-prep-verification.md / release-r67.md /
    resource-guard-r73.md / site-clean-selfeval.md / site-p1-verification.md / usability-fix-verification.md (exit 0)
$ grep -rl 'auth/login' .agents/verify/*.md | grep -v r78 | LC_ALL=C sort -u
  → 72 份 (exit 0)
$ comm -12 <(set A) <(set B)
  → .agents/verify/resource-guard-r73.md (唯一命中，exit 0)
```

结论复现：**交集仅 `resource-guard-r73.md`**，与被核报告第 17 行一致。第 0 步结论有 grep / 交集证据支撑，成立。

诚实注记：`ls | wc -l` 现为 458 而非报告记录的 457，差额 = 被核报告 `release-asset-e2e-r78.md` 自身（测试时该文件尚未落盘，落盘后计数 +1）。`git ls-tree` 口径：父 `5c62af1` = 447、HEAD `6c5da9e` = 448（+1 = r78），工作树另有 10 份既有 untracked 报告，故 458。该计数差不影响交集结论（交集集合已排除 r78 后复现），如实记录。

---

## 维度 2 · 缺口真实与分类差异（PASS）

verifier 自行只读复核 `.agents/verify/` 下全部报告（工作树 458 份 / tracked 448 份），确认**无等价一手「Release URL 下载 → 校验 → 解压 → 运行 → 登录 → 面板」报告**。逐类抽验被核报告第 21–28 行表格的差异分类（命令 + 关键输出）：

```
$ cd .agents/verify
$ for f in release-exec.md release-inject-verify.md release-r67.md kore-012-prep-verification.md resource-guard-r73.md; do ... grep -n -iE '<关键字>' $f; done

release-exec.md (97 行)：
  :15  GitHub 资产回读 15/15 MATCH（curl/urllib 下载 sha256 与本地逐字比对）
  :53  资产上传 HTTP 201 + 下载回读 sha256 一致 + 公开 GET 200
  → 只 sha 回读；无解压/启动/登录。分类成立。
release-inject-verify.md (241 行)：
  :103 2.2 资产回读 sha256（curl 下载后 sha256sum 与本地 .sha256 逐字比对）
  → 只 sha 回读；无解压/运行/登录。分类成立。
release-r67.md (185 行)：
  :142 下载 URL 回读（404→200 口径）；:183 下载 200 + 索引门禁 + 三端回读
  → URL 200 + sha，无解压运行/登录，且为 v0.1.9 旧版本。分类成立。
kore-012-prep-verification.md (157 行)：
  :75-79 本地 dist/kore-0.1.2.tar.gz stat/sha/tar -tzf/包内 sha256sum -c
  → 仅本地 dist 结构 + 包内 sha（旧版本 v0.1.2），无官方 Release 下载/运行/登录。分类成立。
resource-guard-r73.md (118 行)：
  :28 主采二进制 /kore/bin/kored sha=21c0a5f5…e4e4ea9c（与 dist 内二进制一致）
  :38 用宿主 bin/kored admin-password --set --stdin 写隔离 0600 配置
  :42 Popen(bin/kored serve ...)  # 宿主 bin，非下载 Release tar
  :58 POST /api/v1/auth/login 200 → GET /system/metrics（登录仅用于取 metrics）
  → 隔离实例 + login，但用宿主 bin/kored 或现场重编译（:81 对照 C sha 不同），
    非「下载 Release tar 解压后运行」。分类成立，与「等价一手报告」不等价。
```

结论：无一手报告同时具备「官方 Release URL 下载 → 校验 sha → 解压 → 运行 kored → 登录 → 面板可用」全链。缺口真实，分类差异成立。

---

## 维度 3 · SHA 三方一致（PASS，重点）

### 3.1 本地 dist + sidecar（只读复跑，仓库根）

```
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ ls -l dist/kore-0.1.11*
  → kore-0.1.11.tar.gz 5123637 B；kore-0.1.11.tar.gz.sha256 90 B (exit 0)
$ stat -c '%s' dist/kore-0.1.11.tar.gz dist/kore-0.1.11.tar.gz.sha256
  → 5123637 / 90 (exit 0)
$ sha256sum dist/kore-0.1.11.tar.gz
  → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f (exit 0)
$ cat dist/kore-0.1.11.tar.gz.sha256
  → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f  dist/kore-0.1.11.tar.gz (exit 0)
$ sha256sum -c dist/kore-0.1.11.tar.gz.sha256
  → dist/kore-0.1.11.tar.gz: OK (EXIT=0)
$ tar -tzf dist/kore-0.1.11.tar.gz
  → kore-0.1.11/ ; kore-0.1.11/checksums.txt ; kore-0.1.11/kored (exit 0，瘦包仅两项)
```

与被核报告第 45–51 行逐字一致。

### 3.2 独立复下载（不同隔离目录 /tmp，不复用实现者结论）

```
$ T=$(mktemp -d /tmp/r78-v3-XXXXXX); cd $T
$ curl -fL --retry 2 --max-time 120 \
    'https://github.com/kore-pl/kore/releases/download/v0.1.11/kore-0.1.11.tar.gz' \
    -o kore-0.1.11.tar.gz -w 'http=%{http_code} size=%{size_download} time=%{time_total}'
  → http=200 size=5123637 time=2.274387 (curl_exit=0)
$ sha256sum kore-0.1.11.tar.gz
  → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f (exit 0)
$ sha256sum <repo>/dist/kore-0.1.11.tar.gz
  → e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f (exit 0)
$ cmp kore-0.1.11.tar.gz <repo>/dist/kore-0.1.11.tar.gz
  → CMP_IDENTICAL (exit 0，逐字节相同)
$ rm -rf $T  → CLEANED
```

下载件时间 2.274s 与被核报告 2.457s 同为量级，成立。

### 3.3 包内自洽 + 宿主 bin（只读解压到 /tmp）

```
$ T=$(mktemp -d /tmp/r78-verify-XXXXXX); tar -xzf dist/kore-0.1.11.tar.gz -C $T
$ find $T -maxdepth 2 -printf '%P %y\n' | sort
  → kore-0.1.11/ (d) ; kore-0.1.11/checksums.txt (f) ; kore-0.1.11/kored (f)  # 仅两项
$ cat $T/kore-0.1.11/checksums.txt
  → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c  kored
$ (cd $T/kore-0.1.11 && sha256sum -c checksums.txt)
  → kored: OK (inner_c_exit=0)
$ sha256sum $T/kore-0.1.11/kored
  → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c (exit 0)
$ $T/kore-0.1.11/kored version
  → kored 0.1.11 / 协议 kore.plugin.v1 (version_exit=0)
$ cmp $T/kore-0.1.11/kored bin/kored
  → CMP_IDENTICAL (exit 0)
$ sha256sum bin/kored
  → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c (exit 0)
$ stat -c '%s' bin/kored → 13496482 (exit 0)
```

**三方 SHA 一致：PASS**。下载件 == 本地 dist == checksums sidecar == `e4dfe187…a0f0f`；tar 仅 `kore-0.1.11/{kored,checksums.txt}`；5123637 B；包内 kored sha == sidecar == 宿主 bin == `21c0a5f5…e4e4ea9c`；`sha256sum -c` 双处 OK。无不一致。

---

## 维度 4 · 隔离与登录真实性（PASS）

按硬纪律**不重放写操作**（原 harness 已删），采信被核报告原始证据 + verifier 只读复核源码锚点确认机制真实性、不伪造重放。

### 4.1 源码锚点（只读 grep / sed，exit 0）

```
$ sed -n '60,75p' internal/core/httpapi/middleware.go
  :62 if _, err := s.authenticate(w, r); err != nil { writeError(w, 401, E_UNAUTHORIZED, "未授权", ""); return }
  :65 // ADR-0055 首登改密为**可选建议**，不是访问闸门
  :66 // must_change_password 只作前端提示标记（X-Kore-Password-Hint），不再拦截任何业务端点
  :69 s.notePasswordHint(w)
$ sed -n '18,30p' internal/core/httpapi/handlers_password.go
  :23 // passwordHintHeader 是 must_change_password 的**非阻断**提示信号
  :28 const passwordHintHeader = "X-Kore-Password-Hint"
$ grep -rn 'X-Kore-Password-Hint\|must_change_password' internal/core/httpapi/*.go
  → middleware.go:23,65,66 / handlers_password.go:23,24,28 (exit 0)
```

与被核报告第 138–140 行「首登改密闸门是非阻断提示、可关闭」逐字一致。登录 200 即可访问全部功能，闸门不拦截——机制真实。

### 4.2 其他运行机制锚点（只读，exit 0）

```
$ grep -rn -- '\-/healthz' internal/core/httpapi/*.go
  → handlers.go:68 s.mux.HandleFunc("GET /-/healthz", s.handleHealthz) (exit 0)
$ grep -rn 'isPublicPath\|auth/login' internal/core/httpapi/middleware.go
  → :162/:190 白名单含 /-/healthz、/-/onboarding、/api/v1/auth/login (exit 0；未授权 401 机制成立)
$ grep -rn 'staticURLPrefix\|staticIndexPath\|/assets/' internal/core/httpapi/server.go
  → :32 其余资源统一走 /assets/{file}；:36 staticIndexPath="dist/index.html"；:39 staticURLPrefix="/assets/" (exit 0；首屏与静态资源 200 机制成立)
$ grep -rn 'initial-admin-credential' --include='*.go' cmd/ internal/
  → cmd/kored/admin_password_test.go:281-283 首启一次性凭据；:346-349 非 TTY 只打印路径不打印明文；
    :398-405 凭据写在 <state_dir>/initial-admin-credential，消费钩子删同 state_dir 文件（exit 0）
  → 0600 权限：admin_password_test.go:403 os.WriteFile(..., 0o600)
```

### 4.3 原始执行证据（被核报告，采信不重放）

被核报告第 106–153 行记录：隔离 `.tmp-rel-asset-r78/iso/{config,state,run,log,index}`、`server.addr=127.0.0.1:18931`、`grep -c '8787\|kore-local\|/etc' iso/config/config.yaml → 0`（无宿主路径）、healthz 轮询 HTTP=200（polls=2）、`ss 18931 LISTEN`、凭据 `mode=600 size=51 lines=2`（只打印路径/属性不打印明文）、未授权 `/api/v1/system/info → 401`、login → HTTP 200（authenticated:true）、Set-Cookie `kore_csrf`、改密闭环（改密 200 → 凭据 DELETED → 旧会话吊销 → 重登 200 → session/system-info 200）、首屏 `/` 与 `/assets/{index.html,app.js,style.css}` → 200。沙箱单 bash 调用内完成的说明（第 127 行）如实记录。

**登录真实性：PASS**——机制有源码锚点支撑，原始证据链含全部断言点，未编辑凭据明文、未伪造重放。

### 4.4 墙钟口径诚实（PASS）

被核报告第 156 行如实区分：下载本体 `curl time_total=2.457s`、含 sidecar 下载窗口 ≈10.3s、隔离启动→healthz ≈1s（polls=2）、启动→首次 login <2s、原始戳差 293.4s（含研判/工具调用间隔，仅作上界）、纯用户路径 ≈12–13s。verifier 独立复下载 2.274s 佐证同量级。口径诚实，未把上界冒充用户路径。

---

## 维度 5 · 清理与主实例（PASS）

```
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ ([ -e .tmp-rel-asset-r78 ] && echo STILL_EXISTS || echo REMOVED)
  → REMOVED (exit 0；隔离目录 GONE)
$ grep -c -i 'r78\|tmp-rel-asset' .git/info/exclude
  → 0 (NO_R78_MARKER，exit 0；realpath 校验后删，未触碰他人条目)
$ ss -ltnp 2>/dev/null | grep 18931 || echo PORT_FREE
  → PORT_FREE (exit 0)
$ ps -eo pid,comm | awk '$2=="kored"{print}'; count=$(ps -eo comm | awk '$1=="kored"' | wc -l)
  → count=0 (exit 0；真实 kored 进程 0；按 comm 精确匹配排除 grep 自身命令行误命中)
$ curl -sS -o /dev/null -w 'http=%{http_code}' http://127.0.0.1:8787/-/healthz
  → http=200 (curl_exit=0；主实例未受影响)
$ stat -c '%y' .kore-local.yaml
  → 2026-11-25 20:15:44.752489766 +0800 (exit 0；未变，G-29 运行态未被改)
$ sha256sum bin/kored
  → 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c (exit 0；主 bin 未变)
$ git status --short
  → M scripts/usability-pending.txt + 既有 untracked（.agents/.agents/、e2e-*.md、release-r67.md、
    data/、dist/kore-0.1.{1..10}.tar.gz 等）(exit 0；他人 dirty 基线原样，本轮未改其中任何一个)
```

清理与主实例保护：PASS。隔离目录 GONE、exclude r78 标记 0、18931 FREE、真实 kored 进程 0、8787 healthz 200、`.kore-local.yaml` mtime 未变、主 bin sha 未变、他人 dirty 原样。无清理遗漏。

---

## 维度 6 · Git 合规（PASS）

```
$ git rev-parse HEAD            → 6c5da9e59bcec357654c6fc530e23ba0404dd47f (exit 0)
$ git rev-parse HEAD^           → 5c62af1de401760c0d64363f2894b25177d91c6c (exit 0；父正确)
$ git log -1 --format='%s%n%B'
  → [agent:release-asset-e2e] docs(verify): 发布资产端到端可安装性实证
    Signed-off-by: pengtang1024 <pengtang1024@qq.com>   (exit 0；DCO + 前缀成立)
$ git show --stat --oneline HEAD
  → 1 file changed, 192 insertions(+)  .agents/verify/release-asset-e2e-r78.md (exit 0；单文件 192 行)
$ git show --numstat --format='' HEAD → 192  0  .agents/verify/release-asset-e2e-r78.md (exit 0)
$ git rev-list --left-right --count origin/main...HEAD → 0  1 (exit 0；ahead 1，未 push)
$ git branch -r --contains 6c5da9e → 空 (exit 0；无远端分支包含)
$ git tag --points-at 6c5da9e      → 空 (exit 0；无 tag 指向)
$ git worktree list → 仅主工作树 /home/pt/Work/GolandProjects/kore-pl/kore 6c5da9e [main] (exit 0)
$ git branch --list 'wt-*' 'tmp-*' → 空 (exit 0；无临时分支/worktree 残留)
$ make secret-check
  → secret-check: 0 FAIL / 47 处匹配（占位写法 / grep 正则模式均合规，5 WARN）(SECRET_CHECK_EXIT=0)
```

Git 合规：PASS。父 = `5c62af1`、单文件 192 insertions、DCO Signed-off-by、`[agent:release-asset-e2e]` 前缀齐备；未 push / tag；无 worktree / 临时分支残留；`make secret-check` 0 FAIL（5 WARN 均为 grep 正则模式片段，非凭据，不阻断，与被核报告口径一致）。

---

## 诚实边界（逐条保留，不掩盖）

- **下载资产可安装 ≠ 生产部署成功**：被核报告只证明瘦包在隔离实例能启动并完成登录/面板首屏；未验证 systemd 常驻、插件安装、域名/TLS、备份、升级、资源限额（本机 cgroup 委派不可写，已 WARN 降级）。本验收维持该边界。
- **本机隔离不代表所有发行版**：只在当前 Linux x86_64（kernel 7.0.0、cgroup v2、SELinux disabled）跑通；Tier A 跨 RHEL8→Alpine 与 Tier B Win/macOS 未覆盖。
- **瘦包无索引仓/插件包属预期**：`kore-<ver>.tar.gz` 只含 `kored` + `checksums.txt`，商店空是 QUICKSTART 明载预期形态，不误判为缺陷。
- **不写超越竞品断言**：本轮不与宝塔/1Panel 做优劣对比，不给「领先/超越」类结论。
- **首登改密为非阻断提示**（ADR-0055），非「强制改密闸门」；如实记录，不夸大为安全强制项。
- **墙钟上界口径**：293.4s 戳差含研判间隔，仅作上界；纯用户路径 ≈12–13s，下载本体 ≈2.3–2.5s。
- **报告计数口径**：测试时 457、现 458（+1 = 被核报告自身）；交集结论排除 r78 后复现，不受影响。
- **verifier 不重放写操作**：原 harness 已删，隔离/登录证据采信原始记录 + 只读源码锚点复核；sha 三方一致经独立复下载 + 只读解压复核；未声称重放登录/改密。

## BLOCKED 原因

无（六维全 PASS）。无 SHA 不一致、无登录证据不成立、无清理遗漏、无 git 越界。
