# 索引收录 ssl 0.9.0 验收（index-ssl-090）

> 执行者：`index-ssl-090`（索引侧 worker）· 时间 2026-12-01 22:01–22:20 +08
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 对象：`kore-plugin-ssl v0.9.0`（commit `9bca332` 续期后部署编排）→ `kore-plugins` 索引 + `kore` 文档
> 口径：四方对照（自算 sha256 / stat 字节 / 包内 info.json / 包内 SHA256SUMS / 伴生 .sha256）+ 门禁命令与退出码 + commit sha，均为本机实跑，未伪造。

## 0. 写域与并发协调

| 项 | 内容 |
| --- | --- |
| 我的写域 | `kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore-plugins/presets/**`、`kore/docs/{PARITY-GAP,FEATURE-PARITY,PLUGIN-CATALOG}.md`、`kore/.agents/verify/index-ssl-090.md` |
| 并发冲突 | `index-dbm-071` 同时在做 db-mysql 0.7.1 的索引与**同三份 docs**；已 `send_message` 双向约定串行：先他提交（`fc2c054`），我再写 kore-plugins；docs 由他先落盘提交、释放文件后我再改 ssl 行 |
| 未越界 | 未改他人仓、未 push、未 amend、未 `git add .`；他人未跟踪项（`kore-plugins/.tmp-validate-out.txt`、`kore-plugins/dist/`）原样未动 |

## 1. 四方对照（sha256 / 字节数）

命令与实测输出（工作目录 `kore-plugin-ssl`）：

| 来源 | 实测值 | 是否一致 |
| --- | --- | --- |
| `sha256sum dist/ssl-0.9.0.tar.gz`（自算） | `bce3afa77bc925f1b0e3d725acae65f45f5df87236b98e3858066b9d2ff0a4c4` | 基准 |
| `stat -c %s dist/ssl-0.9.0.tar.gz`（自算） | `3243662` | 基准 |
| 伴生 `dist/ssl-0.9.0.tar.gz.sha256` | `bce3afa77bc925f1b0e3d725acae65f45f5df87236b98e3858066b9d2ff0a4c4  ssl-0.9.0.tar.gz` | ✅ sha 逐字节一致 |
| 包内 `info.json` → `version` / `size_bytes` | `0.9.0` / `3243663` | ✅ 版本一致；size_bytes 差 1（见 §1.1） |
| 包内 `SHA256SUMS`（`tar -xzOf … SHA256SUMS`） | `115617967be4a9daf45abe80c1159b61c571e061a065a8ec0790f58376dd9c0c  info.json`<br>`a629230600b1dc9733cfff60eae0903738a639c445bdd850cdba6a71b4f2e9a5  bin/ssl` | ✅ 解包后 `sha256sum -c SHA256SUMS` → `info.json: OK` / `bin/ssl: OK` |
| 索引 `index/plugins.json` ssl 条目（写入值） | `version=0.9.0`、`size_bytes=3243662`、`sha256=bce3afa7…0a4c4`、`download_url=…/v0.9.0/ssl-0.9.0.tar.gz` | ✅ 与自算 sha + stat 字节一致 |

### 1.1 `size_bytes` 自指偏差（1 字节，非缺陷）

包内 `info.json` 声明 `size_bytes: 3243663`，落盘实测 `3243662`，差 **-1**。这是本仓已明文记录的**自指估算值**现象：`size_bytes` 写在 `info.json` 里、而 `info.json` 又被打进 tarball，改这个数字会移动 deflate 块边界，历史实测偏差在 **-29..+32** 区间且非单调。

依据（`kore-plugins/scripts/validate-index.sh` 文件头「size_bytes 口径」权威说明）：
> 索引与下载校验一律以 release 资产实测 size 为准；info.json 的 size_bytes 仅作预检参考，不作为判定依据。

同仓既有先例（本机实测复核）：`db-postgres 0.7.0` 实测 1739751 vs 声明 1739750（-1，索引取实测 1739751）、`redis 0.7.0` 实测 1550701 vs 声明 1550700（-1，索引取实测 1550701）、`firewall 0.5.0` 实测 2932926 vs 声明 2932926（0）。**索引取实测 3243662，与先例同口径。**

## 2. 索引改动（kore-plugins，一次提交）

commit：`7b2756e3e888bd49d055a18308621d36084d6e14`（`[agent:index-ssl-090]`，父提交 `fc2c054` = index-dbm-071 的 db-mysql 0.7.1）

| 文件 | 改动 |
| --- | --- |
| `index/plugins.json` | ssl：`0.8.1 → 0.9.0`、`size_bytes 3219758 → 3243662`、`sha256 76f08d12… → bce3afa7…`、`download_url …/v0.8.1/… → …/v0.9.0/ssl-0.9.0.tar.gz` |
| `index/versions.lock.json` | 追加 `ssl@0.9.0`（**只追加**，`0.8.0`/`0.8.1` 历史保留；同 id@version 换 sha 会被门禁拒绝，故未改历史） |
| `index/plugins.json.sig` | `scripts/sign-index.sh` 用长期 ed25519 私钥重签（公钥常量未变） |
| `market/plugins.js` | `scripts/build-market.sh` 重建（24 插件，3806 字节，无外链） |
| `presets/full.json` | ssl 钉版本 `0.8.1 → 0.9.0`（`desired: disabled`） |
| `presets/gateway.json` | ssl 钉版本 `0.8.1 → 0.9.0`（`desired: enabled`） |
| `presets/security.json` | ssl 钉版本 `0.8.1 → 0.9.0`（`desired: enabled`） |
| `presets/web-lite.json` | ssl 钉版本 `0.8.1 → 0.9.0`（`desired: enabled`） |
| `presets/web-pro.json` | ssl 钉版本 `0.8.1 → 0.9.0`（`desired: enabled`） |

提交后 `git status --short` 仅余他人既存未跟踪项（`.tmp-validate-out.txt`、`dist/`），无残留改动。

## 3. 门禁（命令 + 退出码，全部本机实跑）

### 3.1 kore-plugins（索引仓）

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| build-market | `bash scripts/build-market.sh` | 0 | `[OK] 生成 market/plugins.js：24 个插件（3806 字节），六字段齐全、无外链` |
| sign-index | `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）` |
| validate-index（全量验签） | `bash scripts/validate-index.sh` | **0** | `签名校验：开启（ed25519 全量验签）` / schema 24 条 / 版本单调递增 24 条 / 预设引用 47 条 / market 逐字节一致 / `ed25519 签名验证通过（内置公钥）` / `索引校验全部通过` |
| build-market --check | `bash scripts/build-market.sh --check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| validate-presets | `bash scripts/validate-presets.sh` | **0** | `8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN`（各预设常驻 ≤1/3，体积代理最高 12.92 MiB < 红线 48） |

提交**之后**复跑三个只读门禁，退出码仍为 `0 / 0 / 0`（防止「签完又改文件」的假绿）。

### 3.2 kore（主仓）

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| market-check | `make --no-print-directory market-check` | **0** | `[OK] market/plugins.js 与索引逐字节一致（24 个插件）` |
| presets-check | `bash scripts/presets-check.sh` | **1**（**非本改动引入**，见 §3.3） | G-20 depth 一致性 24 仓不一致 0；判据① 23 仓 PASS 23/不通过 0；判据② 23 仓 PASS 22/**不通过 1 = waf** |
| store-check | `bash scripts/store-check.sh` | **1**（**非本改动引入**，见 §3.3） | ssl 行 `[OK] kore-plugin-ssl (desc-source: name)`；`DIST 检查: 250 一致 / 0 缺件跳过 / 30 索引未收录跳过`；**ssl 零 FAIL、零 DIST_SHA_DIFF、零 DOC_VERSION_DRIFT** |

### 3.3 两条红门的归因（他人在途，不是 ssl 改动）

| 红门 | 失败原文 | 归属判定 | 证据 |
| --- | --- | --- | --- |
| `presets-check` 判据② | `ssh-guard: go test ./tests/fault/... 未通过：tests/fault/cgroup_test.go:48:10: undefined: newFaultScopeUnit`；复跑后转为 `waf: tests/fault/real_cgroup_test.go:25:33: not enough arguments in call to newRealFaultChannel` | 两个插件仓的 `tests/fault/**` **未提交在途改动**（属 `fault-cleanup-fix` / `waf-*` 其他 worker），与索引/文档零关系 | `git -C kore-plugin-ssh-guard status` → ` M tests/fault/cgroup_test.go` + `?? tests/fault/scope_cleanup_test.go`（`newFaultScopeUnit` 只定义在未跟踪的 `scope_cleanup_test.go`）；`git -C kore-plugin-waf status` → 5 个 `tests/fault/real_*_test.go` 全为 ` M` |
| `store-check` | `[FAIL] kore-plugin-network: 缺 info.json / 缺 Makefile / 缺 CHANGELOG.md`；`[FAIL] kore-plugin-service: 缺 CHANGELOG.md` | 两个**未发布的新插件仓**（`svc-plugin` / `net-plugin` 正在建），与 ssl 无关 | 两者不在我的写域，未触碰；ssl 仓在该门禁中为 `[OK]` |

**结论口径**：与本次改动直接相关的 6 条门禁（build-market / sign-index / validate-index / build-market --check / validate-presets / market-check）**全部 exit 0**；`presets-check`、`store-check` 的 2 处 FAIL 均可精确归因到他人未提交在途改动与未发布仓，ssl 与索引侧零 FAIL（并给出可复跑命令供独立复核）。

## 4. 文档同步（kore/docs，一次提交）

commit：`c7d23b3`（`[agent:index-ssl-090] docs(parity,catalog): ssl 版本与能力同步 0.9.0`，父提交 `0431c32`）。

> **并发实况**：本提交**不**接在 `c16da62`（index-dbm-071 的 sha 回填）之后，而是接在 `0431c32 [agent:dbpg-fix2b]` 之后——dbpg-fix2b 在我等待 docs 释放的窗口里连推了 5 个提交。这是并发仓的正常形态，不是历史改写（`git log --format='%h %p'` 为线性单亲链）。

**附带的止血提交**：`1eebdae [agent:index-ssl-090] fix(verify): 恢复 c7d23b3 误回退的 dbpg-fix2b.md 一行`，详见 §4.3。

| 文件 | ssl 行改动 |
| --- | --- |
| `docs/PARITY-GAP.md` | 第 28 行「SSL 证书与自动续期」：`ssl 0.8.1` → `ssl 0.9.0`；现状补「续期后部署编排（`ssl.deploy.apply/.status/.retry`）、三态裁决 `issued`/`deployed`/`deploy_failed`、只认回读（TLS 握手取对端叶子，serial + SHA-256 指纹逐字节比对）、失败退避 1h 起 2 的幂封顶 24h 上限 5 次超限告警」；证据列由漂移的 `methods.go:75` 改为 `internal/certs/deploy_apply.go:266`（`DeployApply`）+ `:216 judgeSite` + `deploy.go:354 deployBackoff` + `methods.go:62` 动词注册；**「生产 CA 未验（G05）」原样保留** |
| `docs/FEATURE-PARITY.md` | 第 30 行：归属列补「+ 续期后部署编排」；现状补 `当前 ssl 0.9.0（production）` 与三态裁决/回读判据（含「`site.bindSSL` 在 vhost 字节未变时短路，重绑不会让新证书生效」这一根因）、退避重试、插件不写 web server 配置；**原「诚实口径」整段（矩阵断言 / 仅本地回环 mock CA / 公网真实 CA 未验证 / C2）一字未删** |
| `docs/PLUGIN-CATALOG.md` | 第 22 行 §1 web 族 ssl 行「对标」列：`SSL 签发/续期` → `SSL 签发/续期 + 续期后部署编排（当前 0.9.0：25 方法，含 deploy.apply/status/retry）`；与 `info.json` 的 25 条 `method_capabilities` 逐条对齐（实测 `len(method_capabilities)=25`） |
| `kore/.agents/verify/index-ssl-090.md` | 本报告 |

每份文档 **仅改 1 行**（`git diff c7d23b3^ c7d23b3 -- <file>` 各 1 增 1 删），未触碰 db-mysql 行及其它任何行。改前已确认 index-dbm-071 的 `42503f1`/`c16da62` 落盘、三份文件工作树干净（`git status --porcelain docs/` 输出 0 行）。

**但窗口内又出现第二个并发写入者**：`sys-plugin` 正在同三份文件里加 `sysconfig` 插件（PLUGIN-CATALOG 的 21 插件口径 / lazy 13 / 基础级 3、FEATURE-PARITY 的 sysconfig 行、CORE.md 的端点说明）。故我改用**临时索引**（`GIT_INDEX_FILE`）只提交自己的 1 行 hunk，把 sysconfig 的在途改动原样留在工作树——提交后 `git status` 仍见 ` M docs/PLUGIN-CATALOG.md`（6 行新增，非我所改），已确认未被带走。

### 4.1 行号订正说明

`PARITY-GAP.md` 原文证据列指向 `../kore-plugin-ssl/methods.go:75`，实测该行现为注释（`// handleSSLVerb 执行 ssl 方法…`），指向已失效——按 G-07「证据必须可复跑」，改为实测行号：`deploy_apply.go:266`（`func (s *Service) DeployApply`）、`:216`（`func (s *Service) judgeSite`）、`deploy.go:354`（`func deployBackoff`）、`methods.go:62`（`"deploy.apply", "deploy.status", "deploy.retry"` 动词注册）。

### 4.2 文档门禁

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| docs-check（G4） | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`（WARN = 11 份存量文档行数越界，与本次 1 行改动无关） |
| case-check（G-27） | `bash scripts/case-check.sh` | **0** | `case-check: 30 pass, 1 warn, 0 fail`；`[PASS] 插件 id 合法: 'ssl'` |
| secret-check（G-30） | `bash scripts/secret-check.sh` | **1**（**非本次引入**，见 §5 R6） | 本报告与三份 docs 零命中（`grep index-ssl-090` 匹配数 0）；唯一 FAIL 是他人已提交文件 |

### 4.3 并发事故与止血（诚实记录）

| 项 | 内容 |
| --- | --- |
| 事故 | `c7d23b3` 除我的 4 个文件外，**多带了一个 `.agents/verify/dbpg-fix2b.md`**，把该文件第 344 行的 `+a16f480` 回退成无 `+a16f480`（等价于回退别人刚提交的一行） |
| 根因 | 我用 `GIT_INDEX_FILE=/tmp/ssl090/idx git read-tree HEAD` 建临时索引时（22:29:06 前），`0431c32`（22:28:54）刚落地；我 `read-tree` 抓到的树快照里该文件仍是旧 blob `3fe1b80`，而真实索引/工作树已是 `6011c6a`。**临时索引隔离了「别人的新改动」，却同时冻结了「别人的已提交基线」** —— 这是该手法未在 AGENTS.md §3 注明的一个反例 |
| 处置 | 按 §3「禁改写历史，回退一律追加 revert 提交」：追加 `1eebdae` 只把该文件恢复到 `6011c6a`（1 行）。**未 amend / 未 reset / 未 force-push**；`git diff 0431c32 HEAD -- .agents/verify/dbpg-fix2b.md` 输出 **0 行**（净影响为零） |
| 二次清理 | 期间 tmp 索引被 `git commit -- <path>` 的写回影响，真实暂存区出现我的 4 个文件的**反相暂存**（`D .agents/verify/index-ssl-090.md` + 3 份 docs 的旧内容）。用 `git reset -q HEAD -- <我的 4 个路径>` 清掉（只动暂存区、不动工作树），随后 `git diff --cached --stat` 为空、工作树 sysconfig 改动仍在 |
| 教训 | ① 临时索引必须在 `read-tree` 后**立刻** `diff --cached` 核对文件条数，凡出现「我没动过的文件」即中止；② 更稳的是 `git commit -- <精确路径>`（我的 4 个文件里 3 份是共享文件，此路不可行）或先 `git stash` 不了（会带走别人改动）；③ 并发仓窗口内，任何提交前都应 `git log -1 --format=%H` 复核父提交与预期是否一致 |

## 5. 残余与风险

| # | 残余 | 影响 | 处置 |
| --- | --- | --- | --- |
| R1 | 包内 `info.json.size_bytes=3243663` 与实测 `3243662` 差 1 字节 | 无（按仓内权威口径，索引与下载校验以实测为准；且自指值本就非单调） | 不改包、不改声明；本报告 §1.1 留证。若后续要求「声明==实测」精确点，需按 container 0.5.1 先例做 ±64 窗口精确搜索重新打包 |
| R2 | `presets-check` / `store-check` 在 kore 仓当前 exit 1 | 阻断级门禁对**本轮索引+文档**不构成红，但全量门禁整体非绿 | 归因已给出（ssh-guard/waf 未提交 in-flight 测试、network/service 未发布仓）。由对应 owner 收口后复跑；我未越界改他人仓 |
| R3 | 文档 ssl 行与 db-mysql 行由两个 worker 改同三份文件 | 并发覆盖风险 | 已串行化：dbm 先提交释放文件，我再改 ssl 行并单独提交 |
| R4 | 生产 CA（Let's Encrypt）真机签发与到期续期仍未证 | 矩阵「生产级」断言边界不变 | 不在本任务范围；`PARITY-GAP` / `FEATURE-PARITY` 原诚实口径**原样保留**，未因升版本而放宽 |
| R5 | `kore-plugin-ssl` 仓自身 dist 未提交（`dist/` 在 .gitignore 外，属发布资产） | 无 | 该仓 write 域不在本任务；`index-dbm-071` 提示的 `kore-plugins/dist/` 亦为既存未跟踪项，原样未动 |
| R6 | `bash scripts/secret-check.sh` 在 kore 仓 exit 1 | 阻断级门禁整体非绿 | **非本改动引入**：唯一 FAIL 是 `.agents/verify/dbm-finish-2.md:145` 的 `KORE_MYSQL_PASSWORD=` 明文，该文件由 `77518d9 [agent:dbm-finish-2]` **已提交**、不在我的写域。我的三份 docs 与本报告 secret-check 零命中（`grep -c index-ssl-090` = 0）。按 G-30「命中后把值换成 `***`，禁止删证据」，应由该 owner 修正，我不越界改他人文件 |

## 6. 一句话结论

ssl 0.9.0 的 sha256 / 字节数四方对齐（唯一 1 字节差为仓内已裁定的自指偏差，索引按先例取实测），`kore-plugins` 索引 + 5 个预设钉版本 + 重签 + 市场页重建一次提交（`7b2756e`），`kore` 三份文档 ssl 行（版本 0.9.0 + 部署编排/三态裁决/回读判据/退避重试）一次提交，索引侧 6 条门禁（build-market / sign-index / validate-index 全量验签 / build-market --check / validate-presets / kore market-check）+ 文档侧 docs-check / case-check 全 exit 0；`presets-check`、`store-check`、`secret-check` 的 3 条红门已逐条精确归因到他人未提交在途改动、未发布新仓与他人已提交文件的明文凭据，与本改动无关且均给可复跑命令。
