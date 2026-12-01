# Round 16 最终门禁 · 独立验收报告（task-135 / final-gate-r16）

> 状态：verified（独立 verifier，非本轮任一 implementer）· 归属：`[agent:final-gate-r16]`（task-135）· 更新：2026-12-01 09:47 +08 · 里程碑：M5
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore` · 分支 `main` · `make check` 起止 HEAD 均为 `4b2ba08d57bb2162b04dc56b4beb108a7f8d9f96`（前后未变）
> 依据：用户级 `AGENTS.md` §0 + 本仓硬门禁 G-01…G-33 + 五份必读报告（`redis-timeout-msg.md` / `sslf-real.md` / `backup-real.md` / `fault-pending-r16b.md` / `redis-index.md`，只作对照，不替代复跑）
> 执行契约：只认命令 + 退出码；独立复跑；**未修改** tests / evals / 门禁脚本 / 评分资产；只提交本文件；不 push / 不 amend / 不 `git add .`。

## 0. 总评

**代码、门禁、回归面全部 PASS；发布链仍未闭环（P1），另有 4 项 P2 与 3 项 P3。**

- `make check` **21/21 段执行、整体退出码 0**，全日志 **0 行 `[FAIL]`**，末行 `[OK] 门禁全部通过`；墙钟 **330s**（09:36:28 – 09:41:59 +08）；起止 HEAD 均为 `4b2ba08`，期间 tracked 工作树 0 改动。
- 重点 **第 14 段 store-check**：`24 pass, 0 fail, 3 warn`；DIST **241 一致 / 0 缺件 / 27 索引未收录**；3 条 WARN 全部是 **redis README/CONTRIBUTING 版本漂移**（`DOC_VERSION_DRIFT info=0.6.2 doc=0.6.1`，带 file:line），即本轮需记录的 README drift。
- 重点 **第 15 段 presets-check**：`8 pass, 20 warn, 0 fail`；depth_level 不一致 **0**；production 声明 **23 条 / 硬判据通过 23**；判据② 实跑 **23/23 PASS（32.4s）**、判据① 实跑 **23/23 PASS（33.9s）**。
- 独立门禁 **9 条 ×（`--self-test` + 实跑）= 18/18 `rc=0`**；`presets --self-test: 0 fail`；`copy-consistency --self-test` 正反例全过。
- 回归：redis `go test ./...` rc=0（含超时文案用例）；ssl 默认 **3 SKIP + rc=0**、`KORE_REAL_FAULT=1` **4 PASS + rc=0**（内核 OOM `oom_kill=1`、慢上游 10.009s）；backup 默认 **3 SKIP + rc=0**、真跑 **3 PASS + rc=0**（真实 SIGKILL / ENOSPC 65536 B / cgroup 137）。
- pending：**39 行 / 数据行 20 / id 唯一 20 / 四字段全合法**；`bfbfc52` 精确 2 增 2 删，backup / ssl 两行与两份报告 §1 的 after **逐字一致**，其余 18 行未动，工作区与提交 diff=0。
- 跨仓：kore `699523c..HEAD` **5 条提交**、tracked 0 / untracked 52；kore-plugins `8ff907a`、redis `bb6a714`、ssl `767779f`、backup `ffd9afa` 全部与任务卡一致；其余 20 仓 tracked **0 改动**。
- 未闭环：发布链（**10/24** 索引包 `download_url` 404，含新增 redis 0.6.2；kore `v0.1.15`/`v0.1.14` Gitea/GitHub release 404；本地/远端 tag 均止于 `v0.1.13`；kore main 领先 origin **228** 提交）；20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag；redis README drift 3 处。

| 分级 | 数量 | 条目 |
| --- | ---: | --- |
| P0 | 0 | — |
| P1 | 1 | 发布链未闭环：10/24 索引包 404（含 redis 0.6.2）+ kore release 404 + tag 缺失 + 未推提交（§6.1） |
| P2 | 4 | 20 条合成故障债（v1.1）；G14 ssh-guard 真写宿主待授权；SDK `pkg/pluginapi/v0.5.0` 未打 tag；redis README drift 3 处（§6.2–6.5） |
| P3 | 3 | kore 52 / kore-plugins 2 个 untracked（含 `.tmp-validate-out.txt`）；既有 WARN（docs 1 / case 1 / secret 5 / usability 502+195）；段级退出码为聚合推导（§6.6） |

**一句话结论**：**代码与门禁面可以签收（`make check` 21/21 全绿 + 9 门禁 18/18 rc=0 + redis/ssl/backup 默认与真跑全绿 + pending 两行精确更新），但发布链 10 个包 404 / kore release 与 tag 缺失 / 228 条未推提交仍未闭环，本轮不能对外宣称已发布。**

---

## 1. 环境、命令与起止 HEAD

| 项 | 值 |
| --- | --- |
| 命令 | `mkdir -p /tmp/gotmp-r16final && cd kore && GOCACHE=/tmp/gocache-r16final GOTMPDIR=/tmp/gotmp-r16final make check`（仓库无 `go.work`，未注入 `GOWORK`） |
| 最终退出码 | **0**（末行 `[OK] 门禁全部通过`） |
| 耗时 | **330s**（2026-12-01 09:36:28 – 09:41:59 +08；逐段由日志行首时间戳差分，±1s） |
| 起始 HEAD | `4b2ba08d57bb2162b04dc56b4beb108a7f8d9f96`（main） |
| 结束 HEAD | `4b2ba08d57bb2162b04dc56b4beb108a7f8d9f96`（未变） |
| 工作树前后 | tracked 改动 **0 / 0**、暂存 **0 / 0**；untracked **52 → 52**（26 `dist/`、25 `.agents/`、1 `data/`）；tag 数 22 |
| 工具链 | `go version go1.26.8 linux/amd64`；systemd 259（259.9-0ubuntu0.1）；cgroup v2；本机有 `mysql:8` / `postgres:16` / `redis:7` 镜像 |
| 并发状态 | `make check` 期间 HEAD 未移动；结束后复查 tracked 0，`.zero-intrusion-tmp.*` 无残留 |

> **段级退出码口径（诚实边界，与 Round 15b 同）**：`make check` 是单条 shell recipe 聚合 21 段，不逐段输出独立进程退出码；段结果由段内 `[FAIL]` 标记 + 聚合 `fail` 标志承载。本轮全日志 `[FAIL]` 计数 **0**，故 21/21 段通过；下表「结果」为逐段原文判定，不是独立进程退出码。可单跑的门禁在 §3 另给独立 `rc`。

---

## 2. `make check` 21 段逐段摘要

| # | 段 | 关键输出（原文摘要） | 耗时 | 结果 |
| ---: | --- | --- | ---: | --- |
| 1 | docs-check | `5 pass, 1 warn, 0 fail`；**1741 条相对链接全部可达**（兄弟仓缺失豁免 0）；WARN = 11 份文档行数越界（既有） | 11.7s | 通过（1 WARN） |
| 2 | 依赖白名单 + 兼容基线 | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 **2/3**（bbolt、yaml.v3） | 0.0s | 通过 |
| 3 | 薄壳边界 | `thin-shell-check: 4 pass, 0 fail（扫描 211 个可执行 .go 文件）` | 0.3s | 通过 |
| 4 | repo-check | `5 pass, 0 fail`（无插件代码 / import / 索引 / submodule / 旧 SDK 路径） | 0.2s | 通过 |
| 5 | canonical-check | `15 pass, 0 warn, 0 fail`；规则 6 复跑 `copy-consistency-check: 23 pass, 0 warn, 0 skip, 0 fail` | 0.1s | 通过 |
| 6 | log-check（WARN 级） | `8 pass, 0 warn` | 0.1s | 通过 |
| 7 | wt-check（WARN 级） | `4 pass, 0 warn`；仅主工作树、无 `wt-*`/`tmp-*` 残留 | 0.0s | 通过 |
| 8 | oss-check | `8 pass, 0 warn, 0 fail`（MIT / 根文档 / CI / 无占位符 / 协议头） | 1.5s | 通过 |
| 9 | case-check | `27 pass, 1 warn, 0 fail`；1 WARN = 2 个 URL owner 段含大写（既有） | 43.6s | 通过（1 WARN） |
| 10 | frontend 首屏（阻断） | 66 文件；首屏 gzip **84974 B / 307200 B**（余量 222226）；**无 ≥5% 漂移**；dist 无 map/.vite/字体 | 0.0s | 通过 |
| 11 | 零侵入（ADR-0023） | `17 pass, 2 info, 0 fail`；隔离根构建 / 0600 状态文件 / 账本回滚全过 | 9.9s | 通过 |
| 12 | secret-check（G-30） | `0 FAIL / 49 处匹配 / 5 WARN`（5 条均为 grep 正则模式片段，非凭据） | 0.0s | 通过 |
| 13 | 插件仓开源资产（25 仓） | `汇总: 25 pass / 0 warn / 0 fail` | 3.3s | 通过 |
| **14** | **store-check（G-17，WARN 级）** | **`24 pass, 0 fail, 3 warn`**；`DIST 检查: 241 一致 / 0 缺件跳过 / 27 索引未收录跳过`；3 WARN 全为 redis `DOC_VERSION_DRIFT`（README.md:139、CONTRIBUTING.md:29、:68） | 0.3s | **通过（3 WARN）** |
| **15** | **presets-check（G-18/G-20，阻断）** | **`8 pass, 20 warn, 0 fail`**；depth_level 不一致 **0**；production **23/23**；判据② 实跑 **PASS 23 / 0（32.4s）**；判据① 实跑 **PASS 23 / 0（33.9s）** | 66.4s | **通过** |
| 16 | 公钥单一真源 + market | 两端公钥一致 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` | 0.1s | 通过 |
| 17 | 交叉编译（G-16，阻断） | 五目标「全仓 `go build ./...` + kored 五产物」全过：linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64（`exit 0，耗时 16974ms`） | 16.9s | 通过 |
| 18 | race 门禁（boundary 面，阻断） | kore 本仓无 `tests/boundary` → SKIP；`有边界用例 24 仓 · -race 真跑通过 24 仓` | 83.9s | 通过 |
| 19 | 全仓 `-race`（阻断） | `[OK] 全仓 -race 通过（17 个包，81s，零 DATA RACE）` | 80.9s | 通过 |
| 20 | usability-check（G-33，WARN 级） | `0 pass, 502 warn, 0 fail, 195 unverified`（与既有基线一致；4 条 A1 清单条目「已不再违规」提示） | 8.9s | 通过（WARN） |
| 21 | 嵌套 module `pkg/pluginapi` `-race`（阻断） | `[OK] 全量 -race 通过（2 个包，1s，零 DATA RACE）` | 2.0s | 通过 |

**汇总：21/21 段执行完毕；0 行 `[FAIL]`；分段耗时合计 330.1s ≈ 墙钟 330s。**

### 2.1 重点第 14 段（store-check）展开

- 24 仓逐仓 `[OK]`，含 `[OK] kore-plugin-redis`；redis 0.6.2 的本地 dist 与索引记录 **sha/大小一致**（见 §4.1）。
- 3 条 WARN 原文：

```text
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file README.md:139)
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-redis: DOC_VERSION_DRIFT redis info=0.6.2 doc=0.6.1 (file CONTRIBUTING.md:68)
```

- 判读：WARN 级、不阻断；属 redis 0.6.2 bump 时未同步 README/CONTRIBUTING 的发布文档漂移（redis 报告 §6 残余第 5 条已如实披露「不在本卡写域」）。**本轮如实记录，不洗成 PASS，也不代改。**

### 2.2 重点第 15 段（presets-check）展开

| 判据 | 本轮原文 | 判读 |
| --- | --- | --- |
| 汇总 | `presets-check: 8 pass, 20 warn, 0 fail` | exit 0；WARN 是带期限债务登记，不是放行 |
| 预设解析 | 8 个预设逐项 `[OK]`；`redis 0.6.2` 在 `db-only.json` / `full.json` 中精确钉版并通过 | 索引版本已满足 |
| depth_level | `24 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）` | G-20 ① 无新增不一致 |
| production | `23 条 · 判据①②硬判据通过 23 条（其中合成登记 WARN 20 条）` | 20 条债务仍登记在 `scripts/fault-synthetic-pending.txt` |
| 判据② 实跑 | `go test PASS 23 / 不通过 0 · 累计 32.4s` | 真跑，不是静态 |
| 判据① 实跑 | `go test PASS 23 / 不通过 0 · 累计 33.9s` | 真跑，不是静态 |
| backup / ssl 行回显 | WARN 理由含「kill/disk/cgroup 真实注入已落地」「kill/disk 仍为构造注入；cgroup/timeout 已真实」 | 与 `fault-pending-r16b` 落库一致 |

### 2.3 race 三段（18/19/21）

- 第 18 段：24 仓 boundary `-race` 真跑通过（逐仓 `ok`），kore 本仓恒 SKIP（无 `tests/boundary`），接线完整。
- 第 19 段：`GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...` → 17 包 / 81s / 零 DATA RACE。
- 第 21 段：`pkg/pluginapi`（嵌套 module）2 包 / 1s / 零 DATA RACE。

---

## 3. 独立门禁 9 条（逐条退出码）

口径：本仓支持 `--self-test` 的门禁脚本共 10 个，其中 `install-root-once.sh` 是安装器而非门禁；其余 **9 条**逐一跑 `--self-test` 与实跑，各自独立进程取 `rc`。

| # | 门禁 | `--self-test` rc | 实跑 rc | 实跑耗时 | 实跑关键输出 |
| ---: | --- | ---: | ---: | ---: | --- |
| 1 | docs-check | 0 | 0 | 12s | `5 pass, 1 warn, 0 fail`；1741 条链接可达；1 WARN = 11 份文档行数越界 |
| 2 | oss-check | 0 | 0 | 1s | `8 pass, 0 warn, 0 fail` |
| 3 | case-check | 0 | 0 | 43s | `27 pass, 1 warn, 0 fail`（2 个 URL owner 大写，既有） |
| 4 | pubkey-sync-check | 0（3 用例） | 0 | 0s | 两端公钥一致 `3e461a07…d2df1c0` |
| 5 | secret-check | 0（6 用例） | 0 | 0s | `0 FAIL / 49 处匹配 / 5 WARN`（均为正则模式片段） |
| 6 | store-check | 0（6 用例） | 0 | 0s | `24 pass, 0 fail, 3 warn`；DIST 241 一致；3 条 redis DOC_VERSION_DRIFT |
| 7 | copy-consistency-check | 0（2s，6 断言） | 0 | 0s | `23 pass, 0 warn, 0 skip, 0 fail` |
| 8 | presets-check | 0（`--self-test: 0 fail`） | 0 | 50s | `8 pass, 20 warn, 0 fail`；判据①② 23/23 真跑 |
| 9 | usability-check | 0（5 断言） | 0 | 5s | `0 pass, 502 warn, 0 fail, 195 unverified` |

**9 条 × 2 = 18 次调用全部 `rc=0`；无 SKIP 兜底、无新增 FAIL。** 其中 6 条与 `make check` 段重复（docs/oss/case/pubkey/secret/store/copy/presets/usability），独立复跑结论与段内一致。

---

## 4. 回归面

### 4.1 redis 0.6.2（文案 / dist / 索引 / presets / 验签）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 版本三处同步 | `info.json` / `manifest.json` / `CHANGELOG.md` 顶部 | `0.6.2 / 0.6.2 / v0.6.2 — 2026-12-01` |
| 单测（含超时文案） | `GOWORK=off go test -count=1 ./...` | **rc=0**（6 包全 ok，`internal/redisop 1.029s`） |
| 超时文案用例 | `go test -v -run 'Timeout' ./internal/redisop/` | **rc=0**；`TestTimeoutErrorUnifiedMessage` / `TestClientInfoTimeoutMessage` PASS（1.00s） |
| 文案实现 | `internal/redisop/errors.go:35` | `操作超时（%s），已断开 Redis 连接；请检查网络连通性与 Redis 负载，或调大实例配置项 timeout_s 后重试`；`:25 Unwrap`、`:51 errors.Is(…os.ErrDeadlineExceeded)` |
| dist sha/大小 | `sha256sum dist/redis-0.6.2.tar.gz`；`stat -c %s` | `08cbc73ea95e6eb27509260b70273a173ffdd350f3d5cbd923192781b665a254` / `1521307` |
| 伴生校验 | `cd dist && sha256sum -c redis-0.6.2.tar.gz.sha256` | `redis-0.6.2.tar.gz: OK`（rc=0） |
| 包内 info | `tar -xOzf … info.json` | `0.6.2 / entry=bin/redis / size_bytes=1521309`（包体自指 +2，既有口径） |
| 索引条目 | `kore-plugins/index/plugins.json` | version `0.6.2`、sha `08cbc73e…`、size `1521307`、`download_url` 指向 `…/v0.6.2/redis-0.6.2.tar.gz`；**索引 sha/size 与本地 dist 实测逐位一致** |
| 版本账本 | `index/versions.lock.json` | `redis` 末项 `0.6.2 / 08cbc73e…`，单调递增 |
| presets | `presets/db-only.json:29`、`presets/full.json:84` | 均 `"version": "0.6.2"`，presets-check rc=0 |
| 验签 | `cd kore-plugins && bash scripts/validate-index.sh` | **rc=0**：`ed25519 签名验证通过（内置公钥）`、24 条 schema/账本、47 条预设引用、market 逐字节一致 |
| 公钥单源 | `pubkey-sync-check.sh` | 一致（§3 #4） |

### 4.2 ssl（默认 skip + 真跑）

| 命令 | 退出码 | 证据 |
| --- | ---: | --- |
| `GOWORK=off go test -count=1 ./tests/fault/...` | **0** | `ok … 1.119s`；`-v` 原文 3 条 `[SKIP] ... 当前 KORE_REAL_FAULT=""`（cgroup 对照 / OOM / 慢上游） |
| `GOWORK=off go test -count=1 ./...` | **0** | 7 个含测试包全绿 |
| `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 4 条 `--- PASS: TestReal*`：`memory.max=33554432`、`oom_kill=1`、内核 SIGKILL、握手 200ms、慢上游生产预算 10.009s；`ok … 11.104s` |

### 4.3 backup（默认 skip + 真跑）

| 命令 | 退出码 | 证据 |
| --- | ---: | --- |
| `GOWORK=off go test -count=1 ./tests/fault/...` | **0** | `ok … 0.013s`；`-v` 原文 3 条 `[SKIP] ... KORE_REAL_FAULT=""` |
| `GOWORK=off go test -count=1 ./...` | **0** | 5 个含测试包全绿 |
| `KORE_REAL_FAULT=1 go test -count=1 -v ./tests/fault/...` | **0** | 3 条 `--- PASS: TestReal*`：真实 `kill -9`+`kill(pid,0)=ESRCH`；64 KiB tmpfs 真实 ENOSPC（已写 65536 B）；cgroup `memory.max=33554432`、退出码 137、`oom_kill=1`、scope 无残留；`ok … 0.141s` |

### 4.4 pending（20 条 / 两行新理由）

- 结构：文件 39 行，数据行 **20**、id 唯一 **20**、四段格式 **0 违例**。
- `bfbfc52`：`1 file changed, 2 insertions(+), 2 deletions(-)`，只动 backup / ssl 两行；其余 18 行逐字未变（diff 总增减 = 2/2）。
- 两行 after 与 `fault-pending-r16b.md` §1.1 / §1.2 的 after 块**逐字相等**（脚本断言 `True`）；redis 行未动（仍为「五类真实 + 方法级合成」）。
- 工作区当前文件与 `bfbfc52` 的 blob **diff=0**（无后续漂移）。
- `presets-check` 的 20 条 WARN 中，backup / ssl / redis 三条理由原样回显（§2.2）。

### 4.5 store-check redis 一致性 + README drift（本轮记录项）

- redis 仓 `[OK]`（三件套 / 14 字段 / id 目录 / info-manifest 版本一致 / replace 拦截全过）；DIST 241 一致（redis 0.6.2 已由「未收录跳过」转为「一致」）。
- **README drift（3 处，WARN，不阻断）**：
  - `kore-plugin-redis/README.md:139` → `dist/redis-0.6.1.tar.gz`
  - `kore-plugin-redis/CONTRIBUTING.md:29` → `dist/redis-0.6.1.tar.gz`
  - `kore-plugin-redis/CONTRIBUTING.md:68` → `dist/redis-0.6.1.tar.gz`
  - 真源 `info.json = 0.6.2`；属发布文档滞后，需 redis owner 在下次检查点同步（本 verifier 不改他人写域文件）。

### 4.6 G14 协议兼容自洽

- `make version-check` → **rc=0**：`内核 VERSION=0.1.15 覆盖 24 个插件，全部落在 requires_kore 区间内`（site / ssh-guard / waf 的 file_write+file_delete 下界 ≥0.1.1 断言通过）。
- G14 台账行（`docs/PARITY-GAP.md` G14）仍为「SSH 加固真写宿主待授权」：`apply-hardening` / `rollback-hardening` 隔离验收已交付，真写 `/etc/ssh` + reload 未执行，状态「受阻：等用户授权」。本轮未执行、未改。

---

## 5. 跨仓对账

### 5.1 kore（基线 `699523c`）

- `git rev-list --count 699523c..HEAD` = **5**：

| sha | 提交 |
| --- | --- |
| `86b6621` | `[agent:backup-real] docs(verify): backup 故障转真验收报告`（+127，仅报告） |
| `1bf2cc0` | `[agent:sslf-real] docs(verify): ssl 故障转真验收报告`（+141，仅报告） |
| `bfbfc52` | `[agent:fault-pending-r16b] chore(scripts): 两行合成债登记`（2+/2-，仅 pending 文件） |
| `c76dcba` | `[agent:fault-pending-r16b] docs(verify): 两行登记验收`（+136，仅报告） |
| `4b2ba08` | `[agent:redis-index] docs(parity): 回写 redis 0.6.2 并补索引验收报告`（+174/-2：报告 + PARITY-GAP + FEATURE-PARITY） |

- `git status`：tracked **0**、staged **0**、untracked **52**（26 `dist/`、25 `.agents/`、1 `data/`）；HEAD = `4b2ba08`。
- 推送：`main...origin/main [领先 228]`（未推，P1）。

### 5.2 任务卡目标仓

| 仓 | HEAD | 期望 | 一致 | 脏 | 上游状态 |
| --- | --- | --- | :---: | ---: | --- |
| kore | `4b2ba08` | `4b2ba08`（起点） | ✅ | 52 untracked | origin/main +228 |
| kore-plugins | `8ff907a` | `8ff907a` | ✅ | 2 untracked（`.tmp-validate-out.txt`、`dist/`） | origin/main +11 |
| kore-plugin-redis | `bb6a714` | `bb6a714` | ✅ | 0 | develop 无 upstream；本地领先 origin/develop 5 |
| kore-plugin-ssl | `767779f` | `767779f` | ✅ | 0 | develop 无 upstream；本地领先 origin/develop 4 |
| kore-plugin-backup | `ffd9afa` | `ffd9afa` | ✅ | 0 | origin/main +2 |

### 5.3 其它 20 仓

- 全部 tracked **0 改动**；HEAD 示例：app-deploy `b1a6e0b`(+2)、container `1bde146`、cron `7305ee3`、db-mysql `b5870c2`、db-postgres `e743fe4`、discover `c06da79`、dns `1a0aa7b`、echo `cf5a2ca`(+5)、file `6bec464`、firewall `7614bd3`(+1)、integrity `351e89d`、logs `5e47348`、monitor `633ec11`、process `c50b8e9`、runtime-node `a526b7b`、runtime-php `ae38b11`、runtime-python `37e35c3`(+2)、site `f324352`、ssh-guard `1555bd8`、terminal `11db053`、waf `0032c41`。
- 远程结构：插件仓普遍有 `gitee` / `github` / `origin` 三远端；`develop` 分支未配置 upstream 跟踪，故 `@{u}` 为空（不等于未推送，见 §6.1 的 `origin/develop` 差值）。

---

## 6. 未闭环项（如实记录，不冒充闭环）

### 6.1 P1 · 发布链未闭环

- 索引 **24 条 `download_url` 中 10 条 404**（curl HEAD，2026-12-01 09:43 左右）：`site 0.10.2`、`ssh-guard 0.6.0`、`dns 0.5.4`、`runtime-node 0.4.2`、`runtime-python 0.5.1`、`db-mysql 0.6.2`、`db-postgres 0.6.1`、**`redis 0.6.2`（本轮新增条目，404）**、`waf 0.9.0`、`container 0.6.2`。
- kore `v0.1.15` / `v0.1.14`：Gitea 与 GitHub release **均 404**（`v0.1.13` 为 200 对照）。
- 本地 tag 止于 `v0.1.13`（22 个 tag = 13 个 v0.1.x + 9 个 `pkg/pluginapi/*`），远端 tag 同样止于 `v0.1.13`；而 `Makefile VERSION = 0.1.15`。
- 未推提交：kore `main` +**228**；kore-plugins `main` +**11**；redis `develop` 相对 `origin/develop` +**5**（`bb6a714` 未推，故 v0.6.2 release 404）；ssl +**4**；backup `main` +**2**。
- **判定**：代码/构建/包资产可复现，但「已发布」不成立；与 Round 15b 同项，新增 redis 0.6.2 使 404 数由 9 升至 10。

### 6.2 P2 · 20 条合成故障债（v1.1）

- `scripts/fault-synthetic-pending.txt` 数据行 **20**，`presets-check` 仍报 **20 WARN**。
- backup / ssl 两行本轮只把理由从「四类全合成」更新为「哪些类已真实、哪些仍合成」；redis 行未动。
- WARN 是**带期限债务登记**，不是放行；移出清单即转硬判据（ADR-0072 §1.3），当前不具备移除条件。

### 6.3 P2 · G14 ssh-guard 真写宿主待授权

- 见 §4.6；状态仍为「受阻：等用户授权后跑一次，不自动执行」，本轮未改、未执行宿主写操作。

### 6.4 P2 · SDK `pkg/pluginapi/v0.5.0` 未打 tag

- 本地 SDK tag 最新 `pkg/pluginapi/v0.4.0`；`v0.5.0` 不存在（`git tag -l` 核实）。
- `docs/RELEASE-NOTES-0.1.15.md` §7 已披露导出面新增，应由发版人裁决是否补 tag 并做干净目录消费验证；本轮不代打。

### 6.5 P2 · redis README drift（3 处）

- 见 §4.5；`store-check` WARN 级、不阻断，但属发布文档与 `info.json` 版本不一致，需在 redis 仓下一检查点同步 README.md:139 / CONTRIBUTING.md:29,68（0.6.1 → 0.6.2）。

### 6.6 P3 · 卫生与既有 WARN

- kore 52 个 untracked（26 `dist/` 归档、25 `.agents/` 证据、1 `data/`）；kore-plugins 2 个 untracked（含 `.tmp-validate-out.txt` 临时文件与 `dist/`）——均为既有/他卡产物，本轮不改。
- 既有 WARN：docs 1（11 份行数越界）、case 1（2 个 URL owner 大写）、secret 5（正则模式片段）、usability 502 WARN + 195 unverified（4 条 A1 清单条目已不再违规，提示可移除）。
- 段级退出码为聚合推导（§1 口径），非逐段独立进程 rc。

---

## 7. 分级汇总

| 级别 | 数量 | 条目 | 处置 |
| --- | ---: | --- | --- |
| P0 | 0 | — | — |
| P1 | 1 | 发布链未闭环（10/24 404 含 redis 0.6.2；kore release/tag 缺失；228 条未推） | 需发版人执行；本轮不代推 |
| P2 | 4 | 20 条合成债；G14 真写宿主待授权；SDK v0.5.0 未打 tag；redis README drift 3 处 | 只记录；本卡写域不含 |
| P3 | 3 | kore/kore-plugins untracked；既有 WARN 面；段级 rc 口径 | 记录，不阻断 |

---

## 8. 诚实边界

1. **段级退出码**：`make check` 是单条 shell recipe，段内不输出独立 rc；本轮以「全日志 0 `[FAIL]` + 整体 rc=0」判定 21/21 通过；可单跑的 9 条门禁已在 §3 给出独立 rc。
2. **运行态配置**：`curl localhost:8787/api/v1/system/info` 返回 `E_UNAUTHORIZED`（无鉴权凭据），G-29 改用只读配置核对：`.kore-local.yaml:14 index_dir=/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index`，与索引仓一致；本轮未改任何运行态配置（只读）。
3. **404 探测**：curl HEAD 结果具有时间点属性（2026-12-01 09:43 左右），仅代表该时刻；不对未来发布状态作推断。
4. **未运行项**：`make cross-vet`（信息入口，不入第 17 段）、`make budget-check`/`make mem`（资源收口项，不在本卡 21 段口径）、`make release-dry-run`（零写入预演，不替代真实发布）均未跑，不据此下结论。
5. **写域**：本轮只新增本报告；未改 tests / evals / 门禁脚本 / 评分资产 / 插件代码；提交仅含本文件，不 push / 不 amend / 不 `git add .`。
6. **对照而非采信**：五份报告只用于核对「声称 vs 实测」，所有结论以本轮命令输出为准；报告与实测不一致处未发现。

---

## 9. 提交

| 项 | 值 |
| --- | --- |
| 文件 | `.agents/verify/round16-final-gate.md`（仅此一个） |
| 提交信息 | `[agent:final-gate-r16] docs(verify): round16 最终门禁独立验收（task-135）` |
| 推送 | **未 push**（按任务卡） |
| 提交后复核 | `git show --stat` 仅含本文件；HEAD 前移 1 个提交，其余 tracked 0 改动 |
