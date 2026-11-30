# round1-final-gate — 本轮全量门禁与跨仓交付对账（task-17）

> 状态：**FAIL（阻断）** · 角色：独立 verifier `final-gate`（非实现者，G-09）· 日期：2026-11-30 · 任务卡：task-17
> 验收对象：`kore` @ `3c8443c`（基线 `f14b502..HEAD` 共 23 提交）｜`kore-plugins` @ `b65ea71`｜6 个插件仓 HEAD 见 §4
> 纪律：只认「命令 + 退出码 + 关键输出」；未修改任何被验文件；未 push / 未 amend / 未 `git add .`；本文件是本轮唯一提交。
> 说明：本文所有「PASS/FAIL」均为我本轮命令实测，不复用实现者结论；实现者报告只用来对照期望值（SHA / 数字 / 声明）。

## 0. 总评

**FAIL（阻断验收）。**

| 维度 | 结果 |
| --- | --- |
| 5 个独立门禁（docs / secret / log / store / presets） | **5/5 全 PASS（exit 0）** |
| `make check` 21 段 | **18 段 PASS；2 段阻断 FAIL（第 8、18 段）；第 20 段脚本 FAIL 但 Makefile 按 WARN 不阻断**；`make` 退出码 **2** |
| 跨仓对账 | 索引 24/24 版本+depth 一致（23 production / 1 basic=`integrity`）；6 仓 HEAD 与报告 SHA 全对；`kore` 非未跟踪改动仅 `scripts/usability-pending.txt`；`echo` 树有 1 个未跟踪文件 |
| 反证抽查 | G07 数字一致；ADR-0063 `--sha256` 必填仍生效（go test + 黑盒 CLI）；echo 边界用例 2/2 复跑通过 |
| 失败性质 | 两处阻断均为**工作区未跟踪/未提交资产**，不是已提交基线缺陷；但「本轮 make check 全绿」在当前工作区**不成立**，需清理/修复后复跑 |

一句话：**产品与文档的可提交基线没有查出新的缺陷证据；但当前共享工作区的全量门禁 exit 2，本卡不能给 PASS。**

## 1. 环境与命令

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-final
export GOTMPDIR=/tmp/gotmp-final
mkdir -p "$GOCACHE" "$GOTMPDIR"

$ go version
go version go1.26.8 linux/amd64
$ go env GOMODCACHE
/home/pt/go/pkg/mod          # 可写（test -w 通过），未改 GOMODCACHE
```

- `GOCACHE` / `GOTMPDIR` 按任务卡指定；`GOCACHE` 落在 `kore-pl` 根（仓库外），不进入 `kore` 工作树。
- `~/go/pkg/mod` 实测可写，**未触发**「只读缓存 → 改 GOMODCACHE」分支，故无该说明义务。
- `make check` 全程一次运行，日志留存 `.tmp-final/make-check.log`（工作区根，未提交；报告完成后清理）。

## 2. 五个独立门禁（逐条：命令 / 退出码 / 关键行）

| # | 命令（cwd=`kore`） | 退出码 | 关键输出（原文） |
| ---: | --- | ---: | --- |
| 1 | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`；WARN 为既有行数越界（`docs/DETAIL*.md:58`、`docs/SECURITY.md:550` 等） |
| 2 | `bash scripts/secret-check.sh` | **0** | `secret-check: 0 FAIL / 48 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |
| 3 | `bash scripts/log-check.sh` | **0** | `log-check: 8 pass, 0 warn`；DECISIONS 125 条 / DISPATCH 98 条 |
| 4 | `bash scripts/store-check.sh` | **0** | `store-check: 24 pass, 0 fail, 29 warn`；`DIST 检查(按 dist 文件计): 233 一致 / 0 缺件跳过 / 23 索引未收录跳过` |
| 5 | `bash scripts/presets-check.sh` | **0** | `presets-check: 8 pass, 0 warn, 0 fail`；`depth_level 核对: 24 个已收录插件 · 不一致 0 条`；`production 声明核对: 23 条 · 判据①②全满足 23 条`；`判据① 实跑: ... go test PASS 23 / 不通过 0 · 累计 46.3s` |

- WARN 均为既有基线（README 版本漂移、docs 行数、凭据正则模式片段），不影响退出码；无新增明文凭据。
- 上述 5 个脚本在 `make check` 内再次执行，结果一致（presets 段因缓存热为 25.5s，结论同为 23/23 PASS）。

## 3. `make check`（21 段）逐段结果

命令与最终退出码：

```bash
$ cd /home/pt/Work/GolandProjects/kore-pl/kore
$ make check
...
[FAIL] 门禁未通过 — 见上方明细
make: *** [Makefile:513：check] 错误 1
$ echo $?
2
```

> `make` 自身返回 **2**；Makefile 内层判据打印 `[FAIL] 门禁未通过`。以下「段结果」按脚本实际退出/FAIL 行判定。

### 3.1 分段摘要

| # | 段 | 结果 | 关键输出 / 证据 |
| ---: | --- | --- | --- |
| 1 | docs-check | PASS | `5 pass, 1 warn, 0 fail` |
| 2 | 依赖白名单 + 兼容基线（文本层） | PASS | `[OK] 兼容基线通过（构建参数已钉死）`；`dep-check: 2 pass, 0 fail`；第三方 2/3（bbolt、yaml.v3），同仓 module `pkg/pluginapi` 有 `replace => ./` |
| 3 | 薄壳边界 | PASS | `thin-shell-check: 4 pass, 0 fail（扫描 209 个可执行 .go 文件）`；`[OK] 薄壳边界通过` |
| 4 | repo-check | PASS | `repo-check: 5 pass, 0 fail` |
| 5 | canonical-check | PASS | `canonical-check: 14 pass, 0 warn, 0 fail` |
| 6 | log-check | PASS | `log-check: 8 pass, 0 warn` |
| 7 | wt-check | PASS | `wt-check: 4 pass, 0 warn`（仅主工作树，无 `wt-*`/`tmp-*` 分支） |
| 8 | **oss-check** | **FAIL（阻断）** | `oss-check: 7 pass, 0 warn, 323 fail` / `结果: 门禁未通过（323 FAIL）`；命中全部在 `./.verify-modcache-sig/`（见 §3.2） |
| 9 | case-check | PASS | `case-check: 27 pass, 1 warn, 0 fail`；WARN=2 个 URL owner 含大写 |
| 10 | frontend 首屏 | PASS（带 WARN） | `[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节`；同时 `[WARN] 首屏体积漂移：91092 > 基线+5%（87341）或绝对线（90000）`；i18n 增量 2941 ≤ 3072 |
| 11 | 零侵入门禁 | PASS | `zero-intrusion-check: 17 pass, 2 info, 0 fail` |
| 12 | secret-check | PASS | `0 FAIL / 48 处匹配（5 WARN）` |
| 13 | 插件仓开源资产 | PASS | `汇总: 25 pass / 0 warn / 0 fail` |
| 14 | store-check | PASS（WARN 级段） | `store-check: 24 pass, 0 fail, 29 warn` |
| 15 | presets-check | PASS | `presets-check: 8 pass, 0 warn, 0 fail`；depth 24/0 不一致；判据① 23/23 真跑 PASS（25.5s） |
| 16 | 公钥单一真源 + market 派生 | PASS | 两端公钥同值 `3e461a07...d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` |
| 17 | 交叉编译（G-16） | PASS | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 17976ms）` |
| 18 | **race 门禁（跨仓 boundary）** | **FAIL（阻断）** | `[INFO] race 门禁：有边界用例 24 仓 · -race 真跑通过 23 仓` / `[FAIL] race 门禁未通过`；唯一失败 `kore-plugin-integrity`（见 §3.3） |
| 19 | 全仓 `-race`（kore） | PASS | `[OK] 全仓 -race 通过（17 个包，75s，零 DATA RACE）` |
| 20 | usability-check（G-33） | **脚本 FAIL / Makefile WARN** | `[FAIL] A1 integrity: ZeroParam 真跑失败: ...helper_test.go:12:2 ... :136:6: undefined: contains`；`[WARN] usability-check 有 2 处新违规（WARN 级不阻断...）`，未置 `fail` 位 |
| 21 | 嵌套 module `pkg/pluginapi` `-race` | PASS | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，2s，零 DATA RACE）` |

### 3.2 第 8 段失败原文与定性（环境/工作区，非已提交基线）

```text
[FAIL] Go 文件头部含 Copyright 但非 MIT: ./.verify-modcache-sig/golang.org/x/sys@v0.45.0/cpu/byteorder.go
[FAIL] Go 文件头部含 Copyright 但非 MIT: ./.verify-modcache-sig/golang.org/x/sys@v0.45.0/windows/syscall_windows.go
[FAIL] Go 文件头部含 Copyright 但非 MIT: ./.verify-modcache-sig/gopkg.in/yaml.v3@v3.0.1/yaml.go
...
oss-check: 7 pass, 0 warn, 323 fail
结果: 门禁未通过（323 FAIL）
```

根因定位（命令 + 退出码）：

```bash
$ cd kore
$ comm -23 <(find . -name '*.go' -not -path './.git/*' | sed 's|^\./||' | sort) \
           <(git ls-files '*.go' | sort) | cut -d/ -f1 | sort | uniq -c
   3526 .tmp
    623 .verify-modcache-sig
```

- `.verify-modcache-sig/` 是 **sig-retire 轨道遗留的未跟踪 GOMODCACHE**（其报告 §2 自述 `GOMODCACHE=$PWD/.verify-modcache-sig`），不是本轮基线文件，也不是我创建的。
- `.tmp/`（1.2 GiB）被 `oss-check` 的 prune 名单排除；`.verify-modcache-sig/` **不在**排除名单 → 第三方 `golang.org/x/sys`、`gopkg.in/yaml.v3` 的非 MIT 头被逐文件计 FAIL。
- 干净树反证（同一 HEAD，`git archive`，无未跟踪缓存）：

```bash
$ rm -rf /tmp/oss-clean-final && mkdir -p /tmp/oss-clean-final
$ git archive HEAD | tar -x -C /tmp/oss-clean-final
$ cd /tmp/oss-clean-final && bash scripts/oss-check.sh
[PASS] 全部入库 *.go 头部未发现非 MIT 协议声明（已排除 gitignored 临时/运行态目录）
oss-check: 8 pass, 0 warn, 0 fail
结果: 门禁通过
$ echo $?
0
```

**定性**：第 8 段是**工作区未跟踪缓存污染**导致的 FAIL，不是已提交基线缺陷；但当前工作区 `make check` 因此不可绿。脚本层面另有一个健壮性缺口：注释称「只扫入库源码」，实现却用 `find` + 白名单 prune，未用 `git ls-files`，且未排除 `.verify-modcache-*`（见 P2-4）。

### 3.3 第 18 / 20 段失败原文与定性（未提交在途资产，非已提交基线）

```text
[RUN ] kore-plugin-integrity: make race（2 个边界测试文件，-race 真跑）
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
# github.com/pengtang1024/kore-plugin-integrity/tests/boundary [github.com/pengtang1024/kore-plugin-integrity/tests/boundary.test]
tests/boundary/helper_test.go:12:2: "strings" imported and not used
tests/boundary/helper_test.go:136:6: undefined: contains
FAIL	github.com/pengtang1024/kore-plugin-integrity/tests/boundary [build failed]
[FAIL] kore-plugin-integrity: make race 未通过（数据竞争 / 编译 / 超时，见上方原文）
[FAIL] race 门禁未通过
```

第 20 段同一根因（A1 真跑时再次编译该包）：

```text
[FAIL] A1 integrity: ZeroParam 真跑失败: # github.com/pengtang1024/kore-plugin-integrity/tests/boundary [github.com/pengtang1024/kore-plugin-integrity/tests/boundary.test] / tests/boundary/helper_test.go:12:2: "strings" imported and not used / tests/boundary/helper_test.go:136:6: undefined: contains
```

仓库事实（命令 + 输出）：

```bash
$ git -C kore-plugin-integrity log --oneline -1
1464b7c chore(deps): bump actions/setup-go from 5 to 7 (#3)
$ git -C kore-plugin-integrity status --short
?? tests/boundary/
?? zeroparam_test.go
$ git -C kore-plugin-integrity ls-files tests/boundary | wc -l
0
$ ls -l --time-style=full-iso kore-plugin-integrity/tests/boundary/
-rw------- 1 pt pt 4250 2026-11-30 15:11:00 helper_test.go
-rw------- 1 pt pt 7088 2026-11-30 15:11:19 invalid_input_test.go
```

- `tests/boundary/` **整目录未跟踪**，HEAD `1464b7c` 无该目录（`git ls-files` = 0）；编译错误发生在未提交文件里。
- 全仓 `git status` 显示所有协作 agent 已 inactive，该在途资产无人继续收口，故它会在本轮/下一轮持续阻断第 18 与第 20 段。
- **定性**：不是已提交基线缺陷，是 **repo-prep / G-33 A1 轨道遗留的未提交、且当前不可编译的测试目录**；但「make check 全绿」在当前工作区不成立。

## 4. 跨仓对账

### 4.1 `kore`

```bash
$ git log --oneline f14b502..HEAD
3c8443c [agent:adr-0064] docs(verify): 回填 ADR-0064 主提交 sha
1f4579b [agent:adr-0064] docs(decisions): 新增 ADR-0064 产品分级 17/3 并全链同步
ec5f57e [agent:compat-doc] docs(compat): Alpine 最小 rootfs 前置与矩阵取证边界
08fbd13 [agent:round-closeout] docs(verify): 修正补记行代码格式
1b1ce79 [agent:round-closeout] docs(verify): 补记本轮收口 kore 提交 sha
a34e8a9 [agent:round-closeout] docs: 本轮收口——G03/G07 关账、G10 收敛与索引/资源口径回写
3441c8c [agent:compat-matrix] docs(verify): G06 Linux 矩阵 4 发行版容器冒烟
c15cce0 [agent:p2-cleanup] docs(sig): 清理 ADR-0063 P2 文档残留（5 项）
6c5eba2 [agent:index-batch-c] docs(agents): 补 runtime-node 0.4.2 + runtime-python 0.5.1 索引收录验收报告
7853aa7 [agent:rp-prod] docs(verify): 补记 runtime-python 边界补齐 + production 0.5.1 验收
aa00365 [agent:echo-boundary] docs(verify): 补记 kore 仓提交 sha
0acebff [agent:verifier-sig] docs(verify): 按并发收口 06a94ac 复核修订 ADR-0063 验收报告
22a431a [agent:echo-boundary] docs(verify): echo 边界用例 TestBoundaryConcurrentInstances 修复验收
b5d765f [agent:rn-prod] docs(verify): runtime-node 0.4.2 边界用例与 production 升级验收
e0bbca1 [agent:verifier-sig] docs(verify): ADR-0063 B 案落地独立验收
06a94ac [agent:sig-residual] docs(sig): 收口 ADR-0063 遗留协议/注释漂移（包级验签退役、--scenario 已实现）
2459517 [agent:index-batch-b] docs(agents): 补 dns 0.5.4 索引收录与预设对齐验收报告
3d37148 [agent:resource-load] docs(verify): G07 常驻插件满载与 goroutine 实测
2865edc [agent:index-batch-a] docs(agents): 补 container 0.6.2 + db-postgres 0.6.1 索引收录验收报告
8099bf5 [agent:parity-docs] docs(parity): 校正版本/分级口径为索引与仓库现场事实（G15）
aea2404 [agent:sig-retire] docs(data-model): 插件记录形状移除已退役 signed 字段
300bf61 [agent:sig-retire] docs(security): 按 ADR-0063 退役包级验签并把文档改为事实（B2）
8684af9 [agent:sig-retire] fix(install): CLI 单包安装强制 --sha256 并清理包签名残留（ADR-0063 B1/B3）
$ git rev-list --count f14b502..HEAD
23
$ git status --short | grep -vE '^\?\?'
 M scripts/usability-pending.txt
```

**结论**：23 条提交，非 untracked 改动**只有** `scripts/usability-pending.txt`（与预期一致；开工前即存在，本轮未改其内容）。untracked 中额外看到 `.verify-gocache-sig/`、`.verify-modcache-sig/` 等缓存（第 8 段根因，见 §3.2），以及历史 verify 报告 / `dist/` / `data/` 等未跟踪产物。

### 4.2 `kore-plugins`

```bash
$ git -C kore-plugins log --oneline -4
b65ea71 [agent:index-batch-c] chore(index): 收录 runtime-node 0.4.2 + runtime-python 0.5.1（production）并对齐预设精确版本
5828fe1 [agent:index-batch-b] chore(index): 收录 dns 0.5.4（production）并对齐预设精确版本
1ce552f [agent:index-batch-a] chore(index): 收录 container 0.6.2 + db-postgres 0.6.1（production）并重签
ea7130a [agent:sshguard-prod] chore(index): 收录 ssh-guard 0.6.0（production）并重签索引
$ git -C kore-plugins status --short
?? .tmp-validate-out.txt
?? dist/
```

**结论**：HEAD `b65ea71`，与 `index-batch-c` 报告一致；仅两个预期内未跟踪项（各批次报告均已披露「`.tmp-validate-out.txt` 与 `dist/` 未提交」）。

### 4.3 索引 ↔ 24 仓 `info.json` 逐条比对

命令（PARITY-GAP §4 原文，cwd=`kore-pl`）：

```bash
python3 - <<'PY'
import json, glob, os
idx = {p["id"]: p for p in json.load(open("kore-plugins/index/plugins.json"))["plugins"]}
print("index total:", len(idx), "production", sum(1 for p in idx.values() if p.get("depth_level")=="production"),
      "basic", [i for i,p in idx.items() if p.get("depth_level")!="production"])
ok=0
for f in sorted(glob.glob("kore-plugin-*/info.json")):
    r = os.path.dirname(f)[len("kore-plugin-"):]
    d = json.load(open(f)); e = idx.get(r, {})
    good = d["version"] == e.get("version") and d.get("depth_level") == e.get("depth_level")
    ok += good
    print(r, d["version"], d.get("depth_level"), e.get("version"), e.get("depth_level"), "OK" if good else "MISMATCH")
print("RESULT", ok, "/", len(idx))
PY
```

实测（exit 0，去掉了每行重复值，只保留结论；完整 24 行现场为全 `OK`）：

```text
index total: 24 production 23 basic ['integrity']
RESULT 24 / 24
```

24 行逐条均为 `OK`（app-deploy 0.4.2 / backup 0.6.0 / container 0.6.2 / cron 0.9.1 / db-mysql 0.5.3 / db-postgres 0.6.1 / discover 0.3.2 / dns 0.5.4 / echo 0.1.7 / file 0.3.7 / firewall 0.3.2 / integrity 0.6.1 basic / logs 0.5.5 / monitor 0.6.0 / process 0.3.1 / redis 0.6.1 / runtime-node 0.4.2 / runtime-php 0.4.0 / runtime-python 0.5.1 / site 0.9.0 / ssh-guard 0.6.0 / ssl 0.8.1 / terminal 0.2.2 / waf 0.6.0）。

**结论**：**24/24 版本与 depth 一致；23 production / 1 basic，basic 仅 `integrity`**，与期望一致。

### 4.4 6 个插件仓 HEAD / 工作树

| 仓 | 实测 HEAD | 报告期望 SHA | 工作树 | 结论 |
| --- | --- | --- | --- | --- |
| `kore-plugin-dns` | `6c21e72275d9bec4f65b29997e1c7e2640e5f603` | `6c21e72`（adr-0064-sync §1.2） | clean | 一致 |
| `kore-plugin-container` | `7bc61e1a084e2f440d8ec21c35d6ea6920da7ca3` | `7bc61e1`（adr-0064-sync §1.2） | clean | 一致 |
| `kore-plugin-db-postgres` | `d41485dfaf6256ac30cae0325e8b383b1a8aca20` | `d41485d`（adr-0064-sync §1.2） | clean | 一致 |
| `kore-plugin-runtime-node` | `9b44aa9336774d2e5acadb219bc3d32a28a5004f` | `9b44aa9…5004f`（rn-prod） | clean | 一致 |
| `kore-plugin-runtime-python` | `76ac4c16a28acec87dd4567601e7cdc414aa8c79` | `76ac4c1…8c79`（rp-prod） | clean | 一致 |
| `kore-plugin-echo` | `4789e238fefc083189ca2c470f368117f63f7ae7` | `4789e238…7ae7`（echo-boundary） | `?? zeroparam_test.go` | HEAD 一致；**树不干净** |

**结论**：6/6 HEAD 与报告 SHA 一致；5/6 工作树干净；`echo` 有 1 个未跟踪文件 `zeroparam_test.go`（echo-boundary 报告 §6 已披露为「G-33 A1 另一轨道既存、本卡未改未提交」）。因此「6 仓 git status 干净」按字面**不成立**，见 P1-1。

### 4.5 当前口径文档 grep（禁止 12 生产级 / 8 基础级）

```bash
$ for f in docs/V1-GOALS.md docs/ROADMAP.md AGENTS.md README.md \
           docs/PLUGIN-CATALOG.md docs/FEATURE-PARITY.md docs/PLUGIN-MATURITY.md docs/PARITY-GAP.md; do
    grep -nE '12[[:space:]]*(个|项)?[[:space:]]*生产级|12/8|8[[:space:]]*(个|项)?[[:space:]]*基础级' "$f"
  done
docs/ROADMAP.md:113:- **分级**：... **下表人日区间与合计仍按 2026-11-21 初始 12/8 划分估算，属历史规划基线，不随分级重算** ...
exit=1（其余 7 个文件零命中）
```

- 目标禁用的「12 生产级 / 8 基础级」**当前口径断言零命中**；8 个文件全部采用 17 生产级 / 3 基础级（`V1-GOALS:22/25`、`ROADMAP:13/14/89/113`、`PLUGIN-CATALOG:81/88`、`FEATURE-PARITY:75`、`PLUGIN-MATURITY:16/17/19`、`PARITY-GAP:10/11/14`，AGENTS/README 零命中）。
- 唯一命中是 `ROADMAP:113` 的「初始 12/8 划分估算，属历史规划基线」——同一行已写当前分级 17/3，且明确标注历史人日估算；不是当前分级断言。按任务口径（历史 ADR/PLAN/MILESTONE 允许）不计 FAIL，但列为 P2 口径注记。
- 历史 ADR/PLAN/MILESTONE（ADR-0014、ADR-0045、`docs/PLAN.md`、`docs/MILESTONE-M0.md` 等）中的旧数字按 append-only 保留，本轮未改。

## 5. 反证抽查

### 5.1 G07 数字：report ↔ PARITY-GAP 一致

`kore/.agents/verify/resource-full-load.md` 原文：

```text
EMPTY rss_median_kib=14852  min=14852  max=14868  n=12
FULL kored_rss_median_kib=15052  min=15052  max=15068  n=12
TOTAL plugin_rss_sum_kib=15748  residents=2
FULL api: rss_kib=15088  goroutines=11
主壳空载 VmRSS | 14,852 KiB = 14.50 MiB
主壳满载 VmRSS | 15,052 KiB = 14.70 MiB
常驻合计 RSS | 15,748 KiB = 15.38 MiB
goroutine | 11（runtime.NumGoroutine，满载；空载 9）
```

`docs/PARITY-GAP.md` 引用：

```text
:55 单实例主壳空载 14.50 MiB（14,852 KiB，60s 中位）、满载 14.70 MiB（15,052 KiB）...
:82 空载 14.50 MiB（14,852 KiB，n=12）、满载 14.70 MiB（15,052 KiB；site 9,244 KiB + terminal 6,504 KiB，常驻合计 15,748 KiB = 15.38 MiB）、goroutine 11、主壳 fd 15...
```

**结论**：14,852 / 15,052 / 15,748 KiB 与 goroutine 11 四项**逐项一致**；`17.8 MiB` 在 PARITY-GAP 中标为「无命令/中位数/采样窗口，弃用」，与 report §7 的口径拆解一致。

### 5.2 ADR-0063：`--sha256` 必填仍在

定向 go test（`cmd/kored`，exit 0）：

```bash
$ go test -count=1 -run 'TestInstallPackage' -v ./cmd/kored/
=== RUN   TestInstallPackageRequiresSHA256
=== RUN   TestInstallPackageRequiresSHA256/缺失
=== RUN   TestInstallPackageRequiresSHA256/长度不足
=== RUN   TestInstallPackageRequiresSHA256/大写_hex
--- PASS: TestInstallPackageRequiresSHA256 (0.00s)
--- PASS: TestInstallPackageSHA256MatchInstalls (0.09s)
--- PASS: TestInstallPackageSHA256MismatchRejected (0.08s)
PASS
ok  	github.com/pengtang1024/kore/cmd/kored	0.177s
$ echo $?
0
```

黑盒 CLI（`go build -o /tmp/final-kored/kored ./cmd/kored`，BUILD_EXIT=0）：

```text
$ kored install --package /tmp/nope-0.1.0.tar.gz
install: 必须提供 --sha256 <64位小写hex>，用于校验本地包摘要（取得：sha256sum <包>）
... exit=2

$ kored install --package /tmp/nope-0.1.0.tar.gz --sha256 ABCDEF
install: --sha256 非法："ABCDEF" 不是 64 位小写 hex（0-9a-f），请提供 sha256sum 输出的 64 字符小写摘要
... exit=2
```

**结论**：缺失/非法 `--sha256` 均退出码 **2**，必填校验仍在；与 sig-retire 报告一致。

### 5.3 echo 边界用例可重复通过

在**修复前会失败的长 GOTMPDIR** 下复跑（`GOWORK=off`，`-count=1`）：

```bash
$ cd kore-plugin-echo
$ export GOWORK=off GOCACHE=.../.verify-gocache-echo GOTMPDIR=/home/pt/Work/GolandProjects/kore-pl/.tmp-gotmp
$ go test ./tests/boundary/ -count=1 -v
run1: exit=0，5 个顶层 --- PASS，ok ... 0.190s
run2: exit=0，5 个顶层 --- PASS，ok ... 0.189s
```

**结论**：2/2 次通过，`TestBoundaryConcurrentInstances` 等 5 个用例全 PASS；修复对「长 GOTMPDIR」场景有效且可重复。

## 6. 问题清单（P0 / P1 / P2）

> 分级口径：P0 = 阻断本轮验收；P1 = 交付/对账结论被削弱但可快速收口；P2 = 口径/趋势/门禁健壮性，不阻断。

| ID | 级别 | 问题 | 证据（命令 / 原文） | 建议 |
| --- | --- | --- | --- | --- |
| P0-1 | **P0 阻断** | `make check` 第 8 段 323 FAIL：`kore` 工作区内未跟踪 `.verify-modcache-sig/` 含第三方非 MIT 头，被 `oss-check` 逐文件计入 | §3.2；`oss-check: 7 pass, 0 warn, 323 fail`；`git archive HEAD` 干净树 `8 pass, 0 fail, exit 0` | 清理/移出 `.verify-modcache-sig/`（sig-retire 遗留缓存，可重新生成）；或修 `oss-check` 用 `git ls-files`/补 `.verify-modcache-*` 排除（脚本改动另立卡，G-09 不由本卡修） |
| P0-2 | **P0 阻断** | `make check` 第 18 段 FAIL：`kore-plugin-integrity/tests/boundary/helper_test.go`（未跟踪）编译错误 `"strings" imported and not used` + `undefined: contains`；同因导致第 20 段 A1 失败 | §3.3；`race 门禁：... 24 仓 · 通过 23 仓`；`ls-files tests/boundary = 0`，HEAD `1464b7c` 无该目录 | 由 integrity / repo-prep 轨道修复并提交（或删除未跟踪目录），然后复跑第 18/20 段；在资产收口前不能声称 make check 全绿 |
| P1-1 | P1 | `kore-plugin-echo` 工作树不干净：`?? zeroparam_test.go`，使「6 仓 git status 干净」按字面不成立 | §4.4；`git -C kore-plugin-echo status --short` → `?? zeroparam_test.go`；echo-boundary 报告 §6 已披露为另一轨道既存 | 提交该 A1 回归测试（若属交付）或删除（若为临时探针）；与 integrity A1 轨道一并收口 |
| P1-2 | P1（口径） | `PARITY-GAP §4` 注释「24/24 boundary=Y fault=Y」是**工作树**口径；按 git HEAD，integrity 的 `tests/boundary` 为 0 个跟踪文件，HEAD 口径为 23/24 | §3.3 `ls-files=0`；§4.5 文档引用 | 文档注明「24/24 为工作树现场（含未跟踪）；HEAD 口径 23/24，integrity 在途」；或在 integrity 提交后恢复 24/24 |
| P2-1 | P2 | `docs/ROADMAP.md:113` 仍出现「初始 12/8 划分估算」字样（同行已写 17/3，并标注历史规划基线） | §4.5 | 可保留为历史注记；若追求字面零残留，改为「2026-11-21 旧分级（12/8）人日基线」并加 ADR-0064 链接 |
| P2-2 | P2 | 前端首屏 91,092 B 触发漂移 WARN（> 基线+5% 87,341 或绝对线 90,000），硬线 300 KiB 仍 PASS | §3.1 第 10 段 `[WARN] 首屏体积漂移` | 按脚本提示更新 `BASE_FILES` 快照并写来源，或把增量拆回懒加载；不阻断本轮 |
| P2-3 | P2 | 门禁健壮性/性能：`oss-check` prune 名单不含 `.verify-modcache-*`；`case-check` 扫到 gitignored `.tmp`（1.2 GiB / 17,995 文件），第 9 段耗时约 3.5 分钟 | §3.2；`files_total=26220`、`files_tmp=17995`、`files_mod=754` | 两脚本改用 `git ls-files` 或补排除；避免未跟踪缓存影响门禁结果与耗时 |
| P2-4 | P2（范围外观察） | `kore-plugin-site` 工作树半暂存：`MM apply.go`、`D rollback.go`、`D tests/boundary/rollback_window_test.go`、`?? rollback.go`、`?? tests/boundary/rollback_window_test.go`、`?? zeroparam_test.go` | `git -C kore-plugin-site status --short` | 不在本卡 6 仓验收范围；但若该树被提交，`D + ??` 组合有混入风险，建议 owner 收口后再提交 |

**非阻断 WARN 汇总（不单列问题）**：docs-check 1（既有行数）、secret-check 5（正则模式片段）、store-check 29（README_VERSION_DRIFT / DESC 类）、case-check 1（2 个 URL owner 大写）、frontend 漂移 1（见 P2-2）；均未导致 exit 非 0 的独立门禁失败。

## 7. 诚实边界（未跑 / 环境受限）

1. **未在「干净插件仓副本」上复跑完整 21 段**：第 18/20 段的失败源在 `../kore-plugin-integrity` 工作树（未跟踪目录），即使给 `kore` 建无污染 worktree，共享插件仓仍会带入；要完整证明「修好后全绿」需 24 个插件仓的干净副本，成本高且超出本卡。当前只做到：第 8 段用 `git archive HEAD` 干净树反证 PASS；第 18/20 段用 `git ls-files` 证明失败文件未被 HEAD 跟踪。
2. **未跑**：`make budget-check`、`make mem MEM_POINTS=60`、`make idle`（本卡未要求，资源 G07 只做报告数字反证）；未重打 `kore` dist；未跑 Linux 矩阵 / 三平台；未 push、未打 tag。
3. **GOMODCACHE**：`/home/pt/go/pkg/mod` 实测可写，未使用自定义 `GOMODCACHE`；因此没有「只读缓存导致下载失败」的证据，也没有该分支的结论。
4. **WARN 不是 PASS 的替身**：第 20 段在 Makefile 里是 WARN 级，但脚本自身 exit 1；本轮已按「脚本 FAIL / 不置 fail 位」分别记录，未把它算作 PASS。
5. **共享工作区快照**：本报告只认证 2026-11-30 17:10–17:25（+08）这次运行的现场；此后任何提交/清理/并发改动都会使结论失效，引用前先重跑本文件 §2/§3 命令。
6. **未改被验文件**：本轮只新建本报告；`make check` 产生的 `web/dist`、`bin/` 等为 gitignored 生成物；`scripts/usability-pending.txt` 的 `M` 是开工前既有状态，本轮未编辑。

## 8. 提交

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
git status --short -- .agents/verify/round1-final-gate.md   # 预期仅 ?? 本文件
git commit -m "[agent:final-gate] docs(verify): 本轮全量门禁与跨仓交付对账" -- .agents/verify/round1-final-gate.md
```

本报告自身的提交 sha 由 `git log -1 --format=%H -- .agents/verify/round1-final-gate.md` 查询；按 G-12/提交纪律不 amend 回填（自指限制）。

## 9. 复跑清单（给 lead 的收口顺序）

1. 移出/清理 `kore/.verify-modcache-sig/`（或修 oss-check 排除），重跑 `bash scripts/oss-check.sh` → 期望 `8 pass, 0 fail, exit 0`。
2. 让 integrity 轨道修复并提交 `tests/boundary/`（当前 `strings` 未使用 + `undefined: contains`），或删除未跟踪目录；重跑 `bash scripts/race-gate-check.sh` 与 `bash scripts/usability-check.sh`。
3. 收口 `kore-plugin-echo/zeroparam_test.go`（提交或删除）与 `kore-plugin-site` 半暂存改动。
4. 全部收口后重跑 `make check`，只有 21 段全 PASS 且 `make` exit 0，才能把本轮最终门禁改为 PASS。

## 10. 订正段（task-18 · ws-cleanup，2026-11-30）

> 本节为原文追加，**不修改 §0–§9 的任何原文与结论**；只记录 P0-1 / P0-2 / P1-1 / P1-2 的处置结果与本轮复跑证据（命令 + 退出码 + 关键输出）。

| 编号 | 处置 | 复跑证据 |
| --- | --- | --- |
| P0-1 | **已消除**：删除 `kore/.verify-modcache-sig/`（15 MiB，Go module cache 子目录只读，先 `chmod -R u+w` 再删）、`kore/.verify-gocache-sig/`（164 MiB）与空 `kore/.tmp-gotmp/`；`kore/.gitignore` 追加 `.verify-gocache-*/`、`.verify-modcache-*/`、`.tmp-gotmp/` 三类规则（第 91–93 行） | `bash scripts/oss-check.sh` → **exit 0**，`oss-check: 8 pass, 0 warn, 0 fail` / `结果: 门禁通过`；`ls -d .verify-gocache-* .verify-modcache-* .tmp-gotmp` 无匹配（exit 2）；`git status --short` 不再出现这三类目录；`git check-ignore -v` 三条规则均命中 |
| P0-2 | **已修复**：`integrity/tests/boundary/` 根因是 `helper_test.go` 的 `strings` 未使用 + 未定义的 `contains`；改为 `strings.Contains`，并修正 schedule 边界用例的前置（先建基线，否则 timeout 断言恒被 E_NOTFOUND 拦截）。补齐 permission / resource / concurrency 三类，共 **19 Test / 5 文件**，只提交 `tests/boundary/**`（纯测试，不改包体 → 不 bump、不重打 dist），integrity 提交 `4462883` | `GOWORK=off GOCACHE=... go test ./tests/boundary/ -count=1` → **exit 0**（19 Test PASS）；`-race` 同目标 → **exit 0**；`bash scripts/race-gate-check.sh` → **exit 0**，`[INFO] race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓` / `[OK] race 门禁通过`；`bash scripts/usability-check.sh` → **exit 0**（0 fail，A1 integrity 编译失败消除；WARN 为既有存量） |
| P1-1 | **已收编**：`kore-plugin-echo/zeroparam_test.go` 经 `GOWORK=off go test ./... -run ZeroParam -count=1` 验证为真实断言（精确结果字面量 + 执行面日志证据）后提交，echo 提交 `a403f60` | `go test ./... -run ZeroParam -count=1` → **exit 0**；全量 `go test ./... -count=1` → **exit 0**；`git -C kore-plugin-echo status --short` 空 |
| P1-2 | **已订正为 HEAD 口径**：integrity boundary 入库后 HEAD 为 24/24；`docs/PARITY-GAP.md` §1.1 / §1.2 / §2 G03 / §4 同步为「24/24 且全部已跟踪」，并注明 G-20 判据①仍只约束 production（23 仓），integrity 仍 basic、其边界用例属额外覆盖 | `git -C kore-plugin-integrity ls-files tests/boundary \| wc -l` = 5；`git cat-file -e HEAD:tests/boundary/helper_test.go` 通过；PARITY-GAP 命中「24/24 仓齐备且全部已跟踪」「24 / 24 仓有且全部入库」；`bash scripts/docs-check.sh` 结果见 `ws-cleanup.md` §7 |

补充边界（不改变上文结论）：P2-1～P2-4 未在本卡处置；`kore-plugin-integrity/zeroparam_test.go` 为另一轨道的既有未跟踪文件，本卡任务限定只提交 `tests/boundary/**`，未动；integrity 仓 `make check` 的根包 `TestInfoJSONPluginSDKCheck` 在干净 HEAD 即失败（`info.json` 的 `method_capabilities` 键 `integrity.verify_file` 动作段含下划线），与本卡无关、未越界修改。本卡未复跑 `make check` 全 21 段，未 push / 未 amend / 未 `git add .`。

## 11. 复跑段（final-gate · 2026-11-30 17:44–17:52 · make check 全 21 段）

> 本节是 ws-cleanup 处置后的**独立复跑追加**，不修改 §0–§10 的原文与结论。§0 的 FAIL 是 17:10–17:25 那次运行的快照；本节是对同一工作区 17:44 之后状态的重新认证，时点不同、结论不同，两者都保留可追溯。
> 触发：lead 通知 P0-1 / P0-2 / P1-1 / P1-2 已处置（kore `d4577d5` + `3ffdc27`、integrity `4462883`、echo `a403f60`）；本轮先核对现场，再完整复跑 21 段。

### 11.1 复跑现场（先核对，后跑）

| 项 | 实测 |
| --- | --- |
| `kore` HEAD | `3ffdc27e8035ec74691d550d0571ab9b537351b4`（`d4577d5` 清理缓存 + 回写口径；`3ffdc27` 回填 sha） |
| `kore` 非 untracked 改动 | 仅 `M scripts/usability-pending.txt`（既有未提交，见 §11.4，不是本轮引入） |
| `kore` 内验证缓存 | `ls -d .verify-gocache-* .verify-modcache-* .tmp-gotmp` 无匹配；`.gitignore` 已追加三条规则 |
| `kore-plugin-integrity` | HEAD `4462883`；`git ls-files tests/boundary \| wc -l` = **5**（HEAD 口径 24/24 成立） |
| `kore-plugin-echo` | HEAD `a403f60`（`zeroparam_test.go` 已入库）；`git status --short` 空 |
| 索引 ↔ 24 仓 | **24/24 版本+depth 一致**；23 production / 1 basic（`integrity`） |
| 其余 5 仓 | dns `6c21e72` / container `7bc61e1` / db-postgres `d41485d` / runtime-node `9b44aa9` / runtime-python `76ac4c1`，均 clean |
| 环境 | 同 §1：`GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-final`、`GOTMPDIR=/tmp/gotmp-final`；`GOMODCACHE=/home/pt/go/pkg/mod` 可写，未改 |

### 11.2 命令与 21 段逐段结果

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-final
export GOTMPDIR=/tmp/gotmp-final
make check
[OK] 门禁全部通过
$ echo $?        # 0
```

- 全日志 `[FAIL]` 行数：**0**；`MAKE_CHECK_EXIT=0`。
- 逐段（全部 PASS）：

| # | 段 | 结果 | 本轮关键输出 |
| ---: | --- | --- | --- |
| 1 | docs-check | PASS | `docs-check: 5 pass, 1 warn, 0 fail`（11 份行数越界 WARN） |
| 2 | 依赖白名单 + 兼容基线（文本层） | PASS | `[OK] 兼容基线通过`；第三方 2/3（bbolt、yaml.v3）；同仓 module `replace => ./pkg/pluginapi` |
| 3 | 薄壳边界 | PASS | `thin-shell-check: 4 pass, 0 fail（扫描 209 个可执行 .go 文件）` |
| 4 | repo-check | PASS | `repo-check: 5 pass, 0 fail` |
| 5 | canonical-check | PASS | `canonical-check: 14 pass, 0 warn, 0 fail` |
| 6 | log-check | PASS | `log-check: 8 pass, 0 warn` |
| 7 | wt-check | PASS | `wt-check: 4 pass, 0 warn`（仅主工作树） |
| 8 | **oss-check** | **PASS（原 P0-1 已消除）** | `oss-check: 8 pass, 0 warn, 0 fail` / `结果: 门禁通过` |
| 9 | case-check | PASS | `case-check: 27 pass, 1 warn, 0 fail`（2 个 URL owner 大写 WARN） |
| 10 | frontend 首屏 | PASS（带 WARN） | `[OK] 首屏体积达标：91092 字节 ≤ 307200 字节`；`[WARN] 首屏体积漂移：91092 > 基线+5%（87341）或绝对线（90000）` |
| 11 | 零侵入门禁 | PASS | `zero-intrusion-check: 17 pass, 2 info, 0 fail` |
| 12 | secret-check | PASS | `0 FAIL / 48 处匹配（5 WARN）` |
| 13 | 插件仓开源资产 | PASS | `汇总: 25 pass / 0 warn / 0 fail` |
| 14 | store-check | PASS（WARN 级段） | `store-check: 24 pass, 0 fail, 29 warn`；`DIST 检查: 233 一致 / 0 缺件跳过 / 23 未收录跳过` |
| 15 | presets-check | PASS | `presets-check: 8 pass, 0 warn, 0 fail`；`depth_level 核对: 24 个 · 不一致 0 条`；`判据① 实跑: go test PASS 23 / 不通过 0 · 25.7s` |
| 16 | 公钥单一真源 + market | PASS | 两端公钥同值 `3e461a07…d2df1c0`；`market/plugins.js 与索引逐字节一致（24 个插件）` |
| 17 | 交叉编译（G-16） | PASS | `[OK] 全仓交叉编译五目标全通过（exit 0，耗时 1905ms）` |
| 18 | **race 门禁（跨仓）** | **PASS（原 P0-2 已修复）** | `[INFO] race 门禁：有边界用例 24 仓 · -race 真跑通过 24 仓`；`[OK] race 门禁通过（接线完整 + -race 真跑全绿）` |
| 19 | 全仓 `-race`（kore） | PASS | `[OK] 全仓 -race 通过（17 个包，75s，零 DATA RACE）` |
| 20 | usability-check（G-33） | PASS（0 fail） | `usability-check: 0 pass, 502 warn, 0 fail, 194 unverified（24 插件 / 10 一级菜单 / 3 视图）`；无 `[FAIL]` 行 |
| 21 | 嵌套 module `pkg/pluginapi` `-race` | PASS | `[OK] pkg/pluginapi 全量 -race 通过（2 个包，1s，零 DATA RACE）` |

### 11.3 原 P0 / P1 关闭核对（只认本轮输出）

| 编号 | 原问题 | 本轮证据 | 结论 |
| --- | --- | --- | --- |
| P0-1 | `.verify-modcache-sig/` 使 oss-check 323 FAIL | 第 8 段 `8 pass, 0 warn, 0 fail`；kore 内 `.verify-*` 无匹配；clean 树反证仍成立（§3.2） | **已关闭** |
| P0-2 | integrity 未跟踪 `tests/boundary` 编译失败 | 第 18 段 24/24 仓 `-race` PASS；第 20 段 0 fail；`git ls-files tests/boundary` = 5 | **已关闭** |
| P1-1 | echo `zeroparam_test.go` 未跟踪 | echo HEAD `a403f60`，`git status --short` 空 | **已关闭** |
| P1-2 | PARITY-GAP「24/24」为工作树口径 | PARITY-GAP 已写「24/24 仓齐备且全部已跟踪」；integrity 5 文件在 HEAD | **已关闭** |

### 11.4 剩余风险（不改变本轮 PASS，但影响「提交/干净克隆」口径）

**P1-3（新发现）**：A1 用例仍有 15 个插件仓是**未跟踪文件**，且 `scripts/usability-pending.txt` 工作树有未提交改动（HEAD 22 条 `A1` → 工作树 5 条，移除 17 条）：

```text
未跟踪 A1 测试文件（15 仓）：
app-deploy -> zero_param_test.go
cron -> zeroparam_test.go
db-mysql -> internal/mysqlop/zeroparam_test.go
discover -> zeroparam_test.go
file -> internal/fileop/zeroparam_test.go
integrity -> zeroparam_test.go
logs -> zeroparam_test.go
monitor -> zeroparam_test.go
process -> internal/procfs/zeroparam_test.go
redis -> internal/redisop/zeroparam_test.go
runtime-php -> internal/phpop/zeroparam_test.go
site -> zeroparam_test.go
ssh-guard -> zeroparam_test.go
terminal -> zeroparam_test.go
waf -> internal/wafop/zeroparam_test.go
```

- 第 20 段 `0 fail` 在**当前工作树**成立：A1 扫描不读 git，直接找到这些未跟踪文件并 `go test -run ZeroParam` 真跑通过。
- HEAD 口径不会因此变红：HEAD 的 `usability-pending.txt` 仍有 22 条 A1 豁免，缺测试仓按 WARN 处理（`exit 0`）；但**若只提交 `usability-pending.txt` 的删减而不提交上述 15 仓测试，干净克隆会把 A1 转成 FAIL**。
- 本轮证据：`git -C kore-plugin-* status --short` 列出上述 `??`；`git diff -- scripts/usability-pending.txt` 显示移除 17 条 A1；第 20 段有 4 条 `[WARN] A1 ... 清单条目已不再违规`（runtime-node / runtime-php / runtime-python / ssh-guard）。
- 建议：15 仓测试 + `usability-pending.txt` 删减**同批提交**（或回退 pending 改动）；`kore-plugin-integrity/zeroparam_test.go` 同样未跟踪，不能只交 boundary。

**原 P2 仍未处置（非阻断）**：P2-1 `docs/ROADMAP.md:113` 的「初始 12/8」历史注记；P2-2 前端 91,092 B 漂移 WARN（硬线 300 KiB 仍过）；P2-3 `oss-check` prune 名单未补 `.verify-modcache-*`、`case-check` 仍扫 1.2 GiB `.tmp`（本轮第 9 段约 3.5 分钟）；P2-4 `kore-plugin-site` 半暂存（`MM apply.go` / `D rollback.go` / `D tests/boundary/rollback_window_test.go` / `?? rollback.go` / `?? tests/boundary/rollback_window_test.go` / `?? zeroparam_test.go`）。

**本轮 WARN 汇总（均不阻断）**：docs 1、case 1、frontend 1、secret 5、store 29、usability 502 warn + 194 unverified。

### 11.5 复跑结论

**PASS（当前工作区现场）**：`make check` **exit 0**，21/21 段 PASS，全日志 0 条 `[FAIL]`；原 P0-1 / P0-2 / P1-1 / P1-2 均已闭环。保留意见只有 P1-3：本轮 PASS 依赖 15 仓未跟踪 A1 测试与未提交的 `usability-pending.txt` 改动，提交时必须同批收口，否则干净克隆口径会变化。

诚实边界：本节只认证当前共享工作树（HEAD `3ffdc27` + 现有未跟踪资产）；未在干净克隆上复跑 21 段；未跑 `budget-check` / `mem` / `idle`；未 push / 未 amend / 未 `git add .`。

### 11.6 提交

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
git commit -m "[agent:final-gate] docs(verify): 复跑 21 段全量门禁并更新最终门禁结论" -- .agents/verify/round1-final-gate.md
```

本节提交 sha 由 `git log -1 --format=%H -- .agents/verify/round1-final-gate.md` 查询，不回填（自指限制、不改历史）。
