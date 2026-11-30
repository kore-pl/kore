> 状态: draft · 归属: scribe · 更新: 2026-11-30 · 里程碑: M5

# parity-docs-drift — 对外对标文档陈旧口径校正（task-2 / G15）

| 项 | 值 |
| --- | --- |
| 任务 | task-2（scribe/文档校正），只认代码/索引事实，不认文档宣称 |
| 仓库 / HEAD | `kore` `f14b502`（开工时工作树干净，除历史遗留 `M scripts/usability-pending.txt`） |
| 索引 | `kore-plugins/index/plugins.json` `ea7130a`（mtime 2026-11-30 15:10，工作树无改动） |
| 写域 | `docs/FEATURE-PARITY.md`、`docs/PLUGIN-CATALOG.md`、`docs/PLUGIN-MATURITY.md`、本报告 |
| 门禁 | `bash scripts/docs-check.sh` → **exit 0**（5 pass / 1 warn / 0 fail） |

## 0. 结论

4 条已知漂移全部校正，另顺手校正 7 处同源版本/方法数/索引对齐口径。所有改动只改「可证伪的当前事实」，未改判定结论、不做项、架构选择。

两个 depth 口径（2026-11-30 复核）：

| 镜头 | production | basic | basic 名单 |
| --- | --- | --- | --- |
| 索引（商店真源，用户可装） | **18** | **6** | `integrity` `dns` `runtime-node` `runtime-python` `db-postgres` `container` |
| 仓库 `git HEAD:info.json`（截至 `f14b502`） | **20** | **4** | `dns` `integrity` `runtime-node` `runtime-python` |
| 仓库工作树（仅备注，不入文档） | 21 | 3 | `integrity` `runtime-node` `runtime-python` |

> 工作树 21/3 与 HEAD 20/4 的差异来自 `dns`：其 `info.json`/`CHANGELOG.md`/`manifest.json` 有未提交改动（0.5.4 / production）、`tests/boundary/` 未跟踪。本仓盘点纪律是「以 git HEAD 为准、未提交工作树不计入」，故文档写 HEAD 口径。

## 1. 逐条 before → after

### 1.1 `docs/FEATURE-PARITY.md:33` — runtime-python 陈旧版本 + `ext.*` 误报缺失

- **before**：`**dist / 索引已同步（当前 `runtime-python` 0.4.2）**；扩展管理 `ext.*` 仍缺（真缺，保留）`
- **after**：`**dist / 索引已同步（当前 `runtime-python` 0.5.0）**；**扩展管理已落地**（0.5.0 `ext.install`/`ext.list`/`ext.remove`，`../kore-plugin-runtime-python/internal/pyop/call.go:75-79`；固定 argv `python3 -m pip install --target` 到 `<state>/global/py_ext`，remove 为隔离目录内受控删除，不碰宿主 site-packages，前端复用运行时扩展面板）`
- **证据**：索引 0.5.0（基本 6 条之一）；仓库 HEAD `info.json` 0.5.0（截至 `f14b502`）；`internal/pyop/call.go:75-79` 三个 `case "ext.*"`、`:108` 白名单含三方法；`method_capabilities` 20 条含 `runtime-python.ext.install/list/remove`；`CHANGELOG.md` `## [0.5.0] - 2026-11-28` 明确「运行时扩展管理，隔离安装」。
- **语义**：原句「不接管依赖解析」保留；只把「缺」改成「已落地」。

### 1.2 `docs/FEATURE-PARITY.md:44` — backup 上传能力误报缺失

- **before**：`…15 方法无 S3/`upload`），异地走外部同步工具。真差距为「上传还原」与「跨面板迁移」，非写 UI 能补`
- **after**：`…；索引 0.6.0 共 16 个方法、含 `backup.upload`（`../kore-plugin-backup/internal/backupop/call.go:47`、`upload.go:125`：4 MiB 分块导入 + 隐藏暂存 + create-only 落盘）但无 S3，异地走外部同步工具。真差距收敛为「跨面板迁移」，非写 UI 能补`
- **证据**：索引 0.6.0（production）；`info.json.methods` 16 条，含 `backup.upload`；`internal/backupop/call.go:47` `case "upload"`；`upload.go:125` `func callUpload`；`upload.go:20-25` 注释写明入站分块、绝不自动恢复、绝不接收 `target_dir`。
- **语义**：S3/对象存储仍按 G-11 不做；「跨面板迁移」结论未改，只删掉已闭合的「上传还原」。

### 1.3 `docs/PLUGIN-MATURITY.md:70` — 「`basic` 已清零」及 2026-11-24 更正段失真

- **before**：`…`echo` 0.1.4 为**最后一个**升 production 的仓（`basic` 已清零）…`；更正段写 `HEAD 实测 `ssh-guard` 已为 `basic`，其余 7 个基础级产品仓与 `echo` 验证件仍为 `production`，待各自自然发版时回退——「`basic` 已清零」不再成立`
- **after**：历史动作改为 `…`echo` 0.1.4 为当时**最后一个**升 production 的仓（`file` 0.3.1 同批）`；更正段改为 **2026-11-30 复核**：索引侧仍有 6 个 `basic`（列出）、仓库 HEAD 侧 4 个（列出）、`container` 0.6.2 / `db-postgres` 0.6.1 两仓 HEAD 已升 production 但索引尚未收录（仍记 basic 0.6.1 / 0.6.0），待索引重签；产品分级仍以 CATALOG §6.1 的 12/8 为准（ADR-0045），`depth-level-pending.txt` 已清空。
- **证据**：见 §2.1/§2.2/§2.3；`scripts/depth-level-pending.txt` 现仅注释、无 id。

### 1.4 `docs/PLUGIN-CATALOG.md:88` + `:233` — echo 索引等级

- **before**：`:88` `索引中 echo 的 depth_level=basic 仅为 schema 两值约束下的占位…`；`:233` `…（Walking Skeleton），`depth_level=basic`，**不参与产品评级**`
- **after**：`:88` `索引中 `echo` 的 depth_level 为 `production`（0.1.7，与仓库 `info.json` 一致），但它是 M1 验证件、不参与 12 生产级 / 8 基础级评级…`；`:233` `…`depth_level=production`（0.1.7），**不参与产品评级**`
- **证据**：索引 `echo 0.1.7 production`；仓库 HEAD `info.json` 0.1.7 / production。
- **语义**：「验证件不参与 12/8」的结论原样保留。

### 1.5 顺手校正（同文件内其它可证伪现行口径）

| 位置 | before | after | 证据 |
| --- | --- | --- | --- |
| MATURITY:16 | 索引版本示例 `waf 0.5.4`；`HEAD 实测 depth_level 23 production / 1 basic`；8 仓待回退 | `waf 0.6.0`；depth 两镜头 + 2 仓待索引收录（含 dns 工作树未提交说明） | §2.1 / §2.3 |
| MATURITY:19 | `仓库 info.json 当前 23 production / 1 basic`；`索引对齐 24/24` | 索引 18/6、仓库 HEAD 20/4；`索引对齐 22/24`（2 仓待收录） | §2.2 / §2.3 |
| MATURITY:23 | `24 仓 version 已全部与索引同步`；`waf 0.5.4`；`node/php 运行时扩展` | `22/24 一致`；`waf 0.6.0` + 2 仓待收录；`node/php/python` | §2.2 |
| MATURITY:68 | 版本列口径 `waf 0.5.4` | 全量索引现值清单（18 项）+ 声明各行「索引已同步 <ver>」为当时 triage 快照、不逐条回填 | §2.1 |
| MATURITY:91 | Python 行 `HEAD 0.4.2 == 索引 0.4.2`；`运行时扩展方法仍缺` | `索引已同步 0.5.0`（只锚定索引，不断言 HEAD 相等）；扩展管理已落地（`call.go:75-79`） | §2.4 |
| MATURITY:184 / :234 | `索引对齐 24/24` / `24/24 全对齐` | `22/24 版本一致`，2 仓待索引收录 | §2.2 |
| 三份文档头 | `更新: 2026-11-27 / 2026-11-23 / 2026-11-28` | 均 `2026-11-30` | 本次改动 |

> **提交前订正**：`runtime-node` 与 `runtime-python` 两行原写「HEAD x == 索引 x」等式，因两仓正被并发轨道升级（目标 0.4.2 / 0.5.1，边界用例 + production），等式一提交即失真；已改为只锚定索引（「索引已同步 0.4.1 / 0.5.0；HEAD 升级中，收录后另行回写」），其余行未动。

## 2. 证据（命令 + 输出 + 退出码）

### 2.1 索引 24 条（id / version / depth）

```bash
python3 - <<'PY'
import json
d=json.load(open('kore-plugins/index/plugins.json')); ps=d['plugins']
prod=[p['id'] for p in ps if p['depth_level']=='production']
basic=[p['id'] for p in ps if p['depth_level']=='basic']
print("count=%d production=%d basic=%d" % (len(ps),len(prod),len(basic)))
print("basic:", " ".join(basic))
PY
```

输出（**EXIT=0**）：

```text
count=24 production=18 basic=6
basic: integrity dns runtime-node runtime-python db-postgres container
```

逐条 version/depth：`echo 0.1.7 production` / `site 0.9.0 production` / `file 0.3.7 production` / `ssl 0.8.1 production` / `integrity 0.6.1 basic` / `cron 0.9.1 production` / `ssh-guard 0.6.0 production` / `monitor 0.6.0 production` / `logs 0.5.5 production` / `dns 0.5.3 basic` / `runtime-php 0.4.0 production` / `runtime-node 0.4.1 basic` / `runtime-python 0.5.0 basic` / `db-mysql 0.5.3 production` / `db-postgres 0.6.0 basic` / `redis 0.6.1 production` / `backup 0.6.0 production` / `firewall 0.3.2 production` / `waf 0.6.0 production` / `container 0.6.1 basic` / `app-deploy 0.4.2 production` / `terminal 0.2.2 production` / `process 0.3.1 production` / `discover 0.3.2 production`。

### 2.2 版本 vs 索引（读 `git show HEAD:info.json`）

```bash
python3 - <<'PY'
import json,os,subprocess
idx={p['id']:p for p in json.load(open('kore-plugins/index/plugins.json'))['plugins']}
prod=basic=ok=mis=0
for d in sorted(x for x in os.listdir('.') if x.startswith('kore-plugin-')):
    j=json.loads(subprocess.run(['git','-C',d,'show','HEAD:info.json'],capture_output=True,text=True).stdout)
    i=idx[j['id']]
    prod += j['depth_level']=='production'; basic += j['depth_level']=='basic'
    if i['version']==j['version']: ok+=1
    else: mis+=1; print("VERSION MISMATCH %s: repo=%s index=%s" % (j['id'],j['version'],i['version']))
    if i['depth_level']!=j['depth_level']: print("DEPTH MISMATCH %s: repo=%s index=%s" % (j['id'],j['depth_level'],i['depth_level']))
print("HEAD repo side: production=%d basic=%d; version aligned=%d/24" % (prod,basic,ok))
PY
```

输出（**EXIT=0**）：

```text
VERSION MISMATCH container: repo=0.6.2 index=0.6.1
DEPTH MISMATCH container: repo=production index=basic
VERSION MISMATCH db-postgres: repo=0.6.1 index=0.6.0
DEPTH MISMATCH db-postgres: repo=production index=basic
HEAD repo side: production=20 basic=4; version aligned=22/24
```

### 2.3 工作树 vs HEAD（说明为何不写 21/3）

```bash
git -C kore-plugin-dns status --short
git -C kore-plugin-dns show HEAD:info.json | python3 -c "import json,sys;j=json.load(sys.stdin);print(j['version'],j['depth_level'])"
```

输出（**EXIT=0**）：`M CHANGELOG.md` / `M info.json` / `M manifest.json` / `?? tests/boundary/`；HEAD = `0.5.3 basic`（工作树 `0.5.4 production`）。`container`/`db-postgres` 的 `0.6.2/0.6.1 production` 已在 HEAD 提交，仅 `zeroparam_test.go` 未跟踪。

### 2.4 runtime-python `ext.*`

```bash
grep -n 'case "ext\.' kore-plugin-runtime-python/internal/pyop/call.go
python3 -c "import json;j=json.load(open('kore-plugin-runtime-python/info.json'));print(j['version'],j['depth_level'],len(j['method_capabilities']));print(*[k for k in j['method_capabilities'] if '.ext.' in k],sep='\n')"
```

输出（**EXIT=0**）：

```text
75:	case "ext.install":
77:	case "ext.list":
79:	case "ext.remove":
0.5.0 basic 20
runtime-python.ext.install
runtime-python.ext.list
runtime-python.ext.remove
```

### 2.5 backup `upload`

```bash
python3 -c "import json;j=json.load(open('kore-plugin-backup/info.json'));print(j['version'],j['depth_level'],len(j['methods']));print('backup.upload' in j['methods'])"
grep -n 'case "upload"' kore-plugin-backup/internal/backupop/call.go
grep -n '^func callUpload' kore-plugin-backup/internal/backupop/upload.go
```

输出（**EXIT=0**）：`0.6.0 production 16` / `True`；`call.go:47: case "upload"`；`upload.go:125:func callUpload(...)`。

### 2.6 echo

```bash
python3 -c "import json;j=json.load(open('kore-plugin-echo/info.json'));print(j['version'],j['depth_level'])"
python3 -c "import json;[print(p['id'],p['version'],p['depth_level']) for p in json.load(open('kore-plugins/index/plugins.json'))['plugins'] if p['id']=='echo']"
```

输出（**EXIT=0**）：`0.1.7 production` / `echo 0.1.7 production`。

### 2.7 文档门禁

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/docs-check.sh
```

结果（**EXIT=0**）：`docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）`。WARN 为既有行数越界 11 份（`CORE.md` 449、`DATA-MODEL.md` 440、`DESIGN-REDUCTION.md` 461、`SECURITY.md` 550、`DETAIL*.md` 58 等），非本次引入。

### 2.8 残留旧口径断言

```bash
for p in 'runtime-python` 0.4.2' '15 方法无 S3' 'depth_level=basic' '23 个 `production`' 'waf 0.5.4' '24/24 已同步' '已清零' 'HEAD 0.4.2 == 索引 0.4.2' '运行时扩展方法（install/list/remove）仍缺'; do
  grep -F -c -- "$p" docs/FEATURE-PARITY.md docs/PLUGIN-CATALOG.md docs/PLUGIN-MATURITY.md | awk -F: '{s+=$2} END{print s+0}'
done
```

结果（**EXIT=0**）：9 项全为 `0`。正向断言 `runtime-python` 0.5.0 / `backup.upload` / `depth_level=production` / `索引侧仍有 6 个` / `22/24 版本一致` 均命中。

## 3. 未改项与原因

| 项 | 原因 |
| --- | --- |
| `FEATURE-PARITY.md:21` 与 §4 的「生产级（12）/ 基础级（8）」、14/8 域计数 | 产品分级结论，ADR-0045 明确「唯一分级真源是 CATALOG §6.1 的 12/8」；本卡只校事实、不改判定。索引 18/6 与 12/8 的偏差已在 MATURITY 两镜头如实记录。 |
| `PLUGIN-CATALOG.md` §6.1 的 12/8 名单（含 waf/ssh-guard 列为基础级） | 同上，属产品裁决；索引现状 18/6 与该名单存在偏差，需 owner 决定是否重定级，不在本卡写域内擅改。 |
| MATURITY §2 各行版本列与「索引已同步 <ver>」旧值 | 文档自述该列为 2026-11-23/24 历史快照「保留原值不抹掉」；已在 §2 版本列口径给出 2026-11-30 索引全量现值并声明旧值不逐条回填，避免重写整表。 |
| MATURITY §6 的「253 业务方法」 | 2026-11-23 盘点快照；重算需逐仓固定口径（dispatch/`businessVerb`/`verbRegistry`/`methodTable`）并处理别名，超本卡范围。已在文档中保留快照语义，未冒充当前值。 |
| `docs/PARITY-GAP.md`、`docs/SECURITY.md`、`docs/CORE.md`、`docs/DATA-MODEL.md`、`docs/ROADMAP.md`、代码/脚本 | 任务卡明令禁改（PARITY-GAP 由另一轨道在写）。 |
| `scripts/usability-pending.txt` 的 `M` | 开工前即存在（历史遗留），未动。 |

## 4. 环境观察（不影响本次交付，供后续卡）

- `bash scripts/presets-check.sh`：**EXIT=1**。depth FAIL 3 条——`container` / `db-postgres`（已提交的 HEAD 领先索引）与 `dns`（工作树未提交的 0.5.4/production 被门禁按工作树读到）。`scripts/depth-level-pending.txt` 已清空，故按「新增不一致」报 FAIL；修法是索引重签收录，不属本卡写域。
- 首轮 boundary 检查 21 条 `[setup failed]` 是 `~/.cache/go-build` 只读导致的假失败；按 lead 给定 `GOCACHE`/`GOTMPDIR` 隔离后复跑：静态通过 21 仓 → **go test PASS 19 / 不通过 2**，证明 `tests/boundary` 用例是真实的，不是空壳。
- 上述 2 条不通过：`echo` 为 `--- FAIL: TestBoundaryConcurrentInstances`（真测试失败，建议单开卡排查）；`ssh-guard` 为 `go/pkg/mod` 缓存 `read-only file system`（环境问题，非用例失败）。
- `tests/boundary/` 实际空缺仅 `runtime-node` 与 `runtime-python` 两仓，且二者索引等级均为 `basic`，不触发 G-20 判据①。
- 本轮**未**改动主实例运行态配置 / state / 索引文件（G-29）；跑门禁产生的 `.verify-gocache-parity` 与 `.tmp-gotmp` 已删除。
