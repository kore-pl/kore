> 状态: verified · 归属: clean-clone-r77 · 更新: 2026-11-30 · 里程碑: M5 / R77
> 任务: task-431 · 性质: 可信发布核心判据刷新（v0.1.3 round43 → 当前 v0.1.11）
> 写域: 仅本文件。不改生产代码 / 不 bump / 不 push/tag/Release；真实不可复现缺陷只记录 + file:line 报 lead。

# 当前版本 v0.1.11 干净 clone 独立复现构建终检（task-431）

## 0. 结论先行

| 验证项 | 结果 | 关键判据 |
|---|---|---|
| ①干净树来源 | ✅ PASS | HEAD `a6daa88…`（预期一致）；`git clone --no-hardlinks file://` 到短路径 `/tmp/kc-r77`；clone status 0 行、无 bin/、无 web/dist/、无 .kore-local-* |
| ②隔离缓存 make build | ✅ PASS | exit 0、go:embed 不报错、`kored 0.1.11`、二进制 13,496,482 字节（双锚点 `Makefile:29` + `cmd/kored/main.go:17`） |
| ③可复现逐字节对比 | ✅ PASS | clone 与主工作区 `bin/kored` sha256 完全一致 `21c0a5f5…a9c`，`cmp -s` exit 0 |
| ④make check 全 21 段 | ✅ PASS | exit 0 / 152s / `[OK] 门禁全部通过`；三缺陷闭合；仅存量 WARN |
| ⑤三关键门禁单跑 | ✅ PASS | docs-check / secret-check / pubkey-sync-check 三个 exit 0 |
| ⑥清理回读 | ✅ PASS（含一条诚实注记） | 主工作区 git status 未变、主 bin sha 未变、8787 healthz 200、.kore-local.yaml mtime 未变；/tmp 残留于新调用复测全 GONE |

**总判定：当前版本 v0.1.11 的可信发布核心判据「干净 clone 独立复现构建」成立。** 80c08bd 修复的三个 clean-only 门禁缺陷在当前版本上确认闭合，全 21 段门禁 exit 0，无阻断 FAIL。

## 1. 隔离前提与环境

- 工作目录（git 根）：`/home/pt/Work/GolandProjects/kore-pl/kore`；证据日志落工作区根 `/home/pt/Work/GolandProjects/kore-pl/.r77-run.log`（3530 行，跨 bash 调用持久）。
- 干净 clone 落**短路径** `/tmp/kc-r77`（避 UDS 107 字节坑）；方式 `git clone --no-hardlinks file://<src> /tmp/kc-r77`，不碰主工作区 / 8787 / `.kore-local-*` / 宿主 `/etc`。
- 沙箱默认 `GOCACHE`/`GOMODCACHE` 只读 → 全程用临时可写目录 `/tmp/kc-r77-gocache`、`/tmp/kc-r77-gomodcache`（落仓库外，无需 git exclude 标记）。
- 依赖前置：`GOPROXY=https://goproxy.cn,direct go mod download all` 补依赖到隔离缓存（bbolt v1.5.0 / x/sys v0.45.0 / yaml.v3 v3.0.1），随后 `GOPROXY=off` 跑 build/check，证明离线自洽。
- 全管线：`GOWORK=off GOCACHE=/tmp/kc-r77-gocache GOMODCACHE=/tmp/kc-r77-gomodcache GOSUMDB=off GOTOOLCHAIN=local`；单 bash 后台调用完成（子 agent 无 terminal_open 通道）。
- go 版本：`go1.26.8 linux/amd64`，`CGO_ENABLED=1`。

## 2. 开工基线（回读留痕）

| 项 | 值 |
|---|---|
| HEAD | `a6daa8827b138a8d51ca4fcd63813876d6d9209a` |
| 主 `bin/kored` | 13,496,482 字节，sha256 `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c` |
| `./bin/kored version` | `kored 0.1.11` / `协议 kore.plugin.v1` |
| `.kore-local.yaml` mtime | `2026-11-25 20:15:44.752489766 +0800`（1734 字节） |
| 8787 `/-/healthz` | http 200 / `{"status":"ok"}` |
| 主工作区 git status | 34 行（含他人 dirty：`M scripts/usability-pending.txt` + 大量 `??`），开工原样保留 |
| 版本双锚点 | `Makefile:29 VERSION ?= 0.1.11` + `cmd/kored/main.go:17 var version = "0.1.11"` |

## 3. 实测项逐条（命令 + 退出码 + 关键输出）

### 项 1 · 干净树来源

```
$ git -C <src> rev-parse HEAD
a6daa8827b138a8d51ca4fcd63813876d6d9209a        RC=0
$ git clone --no-hardlinks file://<src> /tmp/kc-r77
正克隆到 '/tmp/kc-r77'...                        CLONE_RC=0
$ cd /tmp/kc-r77 && git rev-parse HEAD
a6daa8827b138a8d51ca4fcd63813876d6d9209a
$ git status --porcelain | wc -l → 0
bin/ exists? NO    web/dist/ exists? NO    .kore-local-* exists? NO    sibling ../kore-plugins exists? NO
```
三修复标记在 clone 脚本中命中（证明修复随 HEAD 到干净树）：
```
scripts/docs-check.sh:15:  cross_repo_link() {
scripts/secret-check.sh:96:  is_pattern_context() {
scripts/pubkey-sync-check.sh:30:  run_check() {
```
`ls /tmp/kore-plugins` → `No such file or directory`（干净树上兄弟仓不可用，正是三缺陷暴露条件）。

### 项 2 · 隔离缓存 make build

```
$ cd /tmp/kc-r77 && make build
[OK] 构建完成: ./bin/kored                       BUILD_RC=0（go:embed 无报错）
$ ./bin/kored version
kored 0.1.11
协议 kore.plugin.v1                              VERSION_RC=0
$ sha256sum bin/kored
21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c  bin/kored
$ stat -c%s bin/kored → 13496482 bytes
```
版本双锚点回读：`Makefile:29 VERSION ?= 0.1.11`、`cmd/kored/main.go:17 var version = "0.1.11"`。

### 项 3 · 可复现对比（逐字节）

```
MAIN_SHA = 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c
CLONE_SHA= 21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c
$ cmp -s <src>/bin/kored /tmp/kc-r77/bin/kored   CMP_RC=0
REPRO=PASS
```
结论：干净树与主工作区产物**逐字节一致**，无差异需分析。

### 项 4 · make check 全 21 段（隔离缓存）

```
$ cd /tmp/kc-r77 && make check
[OK] 门禁全部通过                                CHECK_RC=0 CHECK_ELAPSED=152s
```
各段汇总（完整输出见 `.r77-run.log` 行 52–321）：

| 段 | 名称 | 汇总 | 备注 |
|---|---|---|---|
| 1/21 | docs-check | `5 pass, 1 warn, 0 fail` | 1383 条链接全可达，12 条兄弟仓 SKIP；告警为 11 份行数越界 |
| 2/21 | 依赖白名单+兼容基线 | `2 pass, 0 fail` | 第三方 2/3（bbolt、yaml.v3）；同仓 module 不计配额 |
| 3/21 | 薄壳边界 | `4 pass, 0 fail` | 扫描 208 个 .go，业务词/动作词 0 命中 |
| 4/21 | repo-check | `5 pass, 0 fail` | 无插件代码/import/索引/submodule |
| 5/21 | canonical-check | `14 pass, 0 warn, 0 fail` | 预算口径唯一 |
| 6/21 | log-check | `8 pass, 0 warn` | 台账齐备 |
| 7/21 | wt-check | `4 pass, 0 warn` | 仅主工作树 |
| 8/21 | oss-check | `8 pass, 0 warn, 0 fail` | MIT/根文档/CI 齐备 |
| 9/21 | case-check | `4 pass, 1 warn, 0 fail` | 文档 URL owner 大小写 2 处 WARN，不阻断 |
| 10/21 | frontend 首屏 | `[OK]` | 91092 字节 ≤ 300 KiB（余量 216108）；有体积漂移 WARN 不阻断 |
| 11/21 | 零侵入 | `17 pass, 2 info, 0 fail` | 隔离实例跑 UDS healthz 200；系统路径零新增；**短路径避 UDS 坑生效** |
| 12/21 | secret-check | `0 FAIL / 42 匹配（5 WARN）` | 5 处为 grep 正则模式片段，既存误报 FAIL 已消除 |
| 13/21 | 插件仓开源资产 | `[SKIP] 无兄弟仓` | 独立 clone 不阻断 |
| 14/21 | store-check | `[SKIP] 无兄弟插件仓` | WARN 级 |
| 15/21 | presets-check | `[SKIP] 无索引文件` | 阻断级但缺件豁免 |
| 16/21 | 公钥单一真源 | `[SKIP] 缺 validate-index.sh` + market 子步 SKIP | **缺兄弟索引仓 SKIP exit0，不阻断** |
| 17/21 | 交叉编译 | `[OK] 五目标全通过（20020ms）` | 全仓 go build ./... + kored 五产物真编译，含 windows/amd64 + darwin/arm64 |
| 18/21 | race 门禁 | `[SKIP] 无 tests/boundary` + 接线核对 OK | N/A 跨仓由各仓 CI 兜底 |
| 19/21 | 全仓 -race | `[OK] 17 包 / 86s / 零 DATA RACE` | 阻断级 |
| 20/21 | usability-check | `1 处 WARN`（见下注记） | WARN 级不阻断 |
| 21/21 | pkg/pluginapi -race | `[OK] 2 包 / 2s / 零 DATA RACE` | 阻断级 |

**三缺陷闭合证据（80c08bd 修复在当前版本复验）：**

1. **1/21 docs-check 跨仓链接**：行 63 `[PASS] 检查 1383 条相对链接，全部可达（其中 12 条兄弟仓缺失豁免 SKIP）`，行 64–75 逐条 `[SKIP] 兄弟仓未检出…（独立 clone 豁免）`；段末 `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`。→ **SKIP 不 FAIL，缺陷①闭合。**
2. **12/21 secret-check 既存误报**：行 273 `secret-check: 0 FAIL / 42 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`，5 条 WARN 均为 grep 正则模式片段（如 `ssl-acme-local-verification.md:193 MYSQL_ROOT_PASSWORD 命中键名但为 grep 正则模式片段`）。→ **0 FAIL，缺陷②闭合。**
3. **16/21 pubkey-sync 缺兄弟仓**：行 285 `[SKIP] 缺少 …/kore-plugins/scripts/validate-index.sh…：索引公钥一致性跳过，不阻断独立 clone`；单跑 `PUBKEY_RC=0`。→ **SKIP exit0 不 FAIL，缺陷③闭合。**

**一处诚实注记（非阻断、非三缺陷）：** 20/21 usability-check 在干净树上打印 `[FAIL] 未找到任何 ../kore-plugin-*/info.json（PLUGIN_REPOS_DIR=/tmp/kc-r77/..）`（行 312），段末按 G-33 口径记为 `[WARN] usability-check 有 1 处新违规（WARN 级不阻断…单跑为 exit 1）`（行 313）。这是**兄弟插件仓缺失导致的 WARN 级判据**，不是阻断 FAIL——`make check` 整体仍 exit 0 / `[OK] 门禁全部通过`。如实记录，不掩盖；是否纳入 clean-only SKIP 口径属另一门禁裁决，不在本卡范围。

### 项 5 · 三关键门禁单跑

```
$ bash scripts/docs-check.sh           → docs-check: 5 pass, 1 warn, 0 fail    DOCS_RC=0
$ bash scripts/secret-check.sh         → secret-check: 0 FAIL / 42 匹配 (5 WARN) SECRET_RC=0
$ bash scripts/pubkey-sync-check.sh    → [SKIP] 缺 validate-index.sh           PUBKEY_RC=0
```
三者均 exit 0，与项 4 各段一致。

### 项 6 · 清理回读

```
$ rm -rf /tmp/kc-r77 /tmp/kc-r77-gocache /tmp/kc-r77-gomodcache   （管线内）
→ 沙箱对 gomodcache 部分文件报「权限不够」 CLEAN_RC=1
# 新 bash 调用复测（沙箱 /tmp 为每次调用重建的 tmpfs）：
/tmp/kc-r77 → GONE    /tmp/kc-r77-gocache → GONE    /tmp/kc-r77-gomodcache → GONE    /tmp/kc-r77-probe → GONE
$ pgrep -x kored → 无输出（无残留构建/验证进程）
$ git status --porcelain（对比开工基线）→ UNCHANGED
$ sha256sum <src>/bin/kored → 21c0a5f5…a9c（未变）
$ curl -s -o /dev/null -w '%{http_code}' localhost:8787/-/healthz → 200
$ stat .kore-local.yaml → 2026-11-25 20:15:44.752489766 +0800（mtime 未变）
```
**诚实注记：** 管线内 `rm` 因沙箱权限对隔离 GOMODCACHE 的部分只读文件报「权限不够」（CLEAN_RC=1），但本机沙箱 `/tmp` 为**每次 bash 调用重建的 tmpfs**，下一调用复测四个临时路径全部 GONE，无残留。未加 git exclude 标记（缓存落 /tmp）。此为本机隔离环境特性，非代码/门禁问题。

## 4. 诚实边界

- 本机隔离环境（沙箱临时缓存 + `file://` clone）**非真实用户机器**；结论限于「同一工具链下干净树可独立复现」，不替代真实用户机上的安装/升级验证。
- `goproxy` 补依赖属**环境前置**（沙箱默认缓存只读且缺 bbolt/xsys），非项目缺陷；补完后 `GOPROXY=off` 的 build/check 全绿才是我方判据。
- 可复现构建是**发布可信度的一项判据，不是端到端发布成功**——不覆盖签名、分发、CDN、跨仓一致性等发布链路。
- **不作超越竞品 / 发布零风险的断言**。
- 未发现真实不可复现缺陷，无需向 lead 报 file:line 改码；20/21 的 usability WARN 与管线内 rm 权限报错均如实记录，不掩盖、不自行改代码。

## 5. 交付与请求

- 本报告为唯一写域新增文件；精确 `git add` + `git commit -s`，只 commit 不 push/tag/Release；不碰其它仓与运行态；他人 dirty 原样保留。
- 请 lead 另派**独立于本执行者**的 G-09 verifier 复跑验证（implementer ≠ verifier），核验项：clone→build→sha 对比→make check 21 段 exit 0→三缺陷闭合→清理回读。
