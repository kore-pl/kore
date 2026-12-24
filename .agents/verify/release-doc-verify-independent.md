# RELEASE 文档独立验收报告（verifier: release-verifier）

- 角色：独立 verifier，亲自复跑并独立取证；未复用实现者结论。
- 写入边界：唯一写入为本报告 `kore/.agents/verify/release-doc-verify-independent.md`（按项目惯例 verify 目录不提交）。未修改任何代码/文档。
- 禁止项自查：未执行 git add / commit / push / tag；未删 tag、未 bump 版本、未 force push；未改运行态。
- 取证时间：2026-12-08（Asia/Shanghai）。工作区：/home/pt/Work/GolandProjects/kore-pl（kore 仓为其子目录）。

## 总览（结论）

| # | 检查项 | 结论 |
| --- | --- | --- |
| 1 | make docs-check 复跑 | PASS（exit 0，5 pass / 1 warn / 0 fail） |
| 2 | tag 既存事实与本次文档改动无关 | PASS（tag 为 2026-12-06 既存 annotated tag；文档改动是未提交工作树改动） |
| 2b | 全量 dry-run 实测 | FAIL（预期内）：exit 1，停在预检 5 的 kore 本地 tag v0.1.16 |
| 2c | --only=index dry-run | FAIL（另一原因）：exit 1，预检 7 索引 github 不可达；已越过 tag 检查（0 URL） |
| 3 | §6.1 19 个示例版本与真源逐字比对 | PASS（19/19 MATCH，exit 0） |
| 4 | §6.0 20 target 覆盖 + §6 残留旧数字 | PASS（20 target，顺序 == TARGETS_ALL；§6 范围零命中） |
| 5 | git status / diff 仅两份文档、无夹带 | PASS（tracked 改动仅 2 个文件） |
| — | §6.2 所述 57 URL 的实际可达性预检 | **未验证**（全量 dry-run 在预检 5 首项即中止，未执行任何 ls-remote URL 探测） |

## 1. make docs-check 复跑

命令：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && make docs-check; ec=$?; echo "=== EXIT_CODE=$ec ==="
~~~
退出码：**0**（make 自身 exit 0；脚本输出 exit 0）。
关键输出：
~~~text
[RUN ] docs-check
[INFO] 文档计数: 154 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 706 份（.agents/verify/，仅参与链接检查）
[PASS] 必需文件齐全：16 项 + docs/DECISIONS 66 篇
[PASS] 全部 154 份文档元信息合规
[PASS] 检查 1909 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
[PASS] 占位词密度合规（全部 ≤ 2 次）
[WARN] 行数越界 11 份（WARN，不阻断）
[PASS] 关键口径 8 MiB / kore.plugin.v1 / /run/kore 覆盖达标
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
=== EXIT_CODE=0 ===
~~~
结论：PASS。warn 为 11 份非本次改动文档行数越界，属既有不阻断项。

## 2. tag 既存事实核查与 dry-run 实测

### 2.1 只读 git 取证（命令 / 退出码 / 输出）

~~~text
$ git -C kore tag -l v0.1.16            -> v0.1.16                                   [EXIT=0]
$ git -C kore cat-file -t refs/tags/v0.1.16 -> tag                                   [EXIT=0]
$ git -C kore rev-parse v0.1.16^{commit} -> 88f9c7173e8d3d91cb852fb5fbf5f0b2e0eebe28  [EXIT=0]
$ git -C kore log -1 --oneline          -> 641728d fix(release): 发版链补安装期校验并纳入 service/sysconfig [EXIT=0]
$ git -C kore for-each-ref --format=... -> v0.1.16 | type=tag | creatordate=2026-12-06 16:23:25 +0800 | peeled=88f9c7173e8d3d91cb852fb5fbf5f0b2e0eebe28 [EXIT=0]
~~~
结论：PASS。v0.1.16 是 2026-12-06 已存在的 annotated tag，peel 到固定 commit；而本次文档改动在步骤 5 中被证实为未提交的工作树改动，因此 tag 存在与文档改动无因果关系（文档既未创建也未移动该 tag）。

### 2.2 全量 dry-run 亲自复跑

命令：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && timeout 180 bash scripts/release.sh --dry-run --skip-push; ec=$?; echo "=== EXIT_CODE=$ec ==="
~~~
退出码：**1**。
关键输出：
~~~text
kore release · DRY-RUN · targets: kore site waf dns ssh-guard monitor ssl backup network container db-postgres runtime-node runtime-python db-mysql redis app-deploy firewall service sysconfig index · skip-push
== 预检 1/7 ==  [ OK ] 工具链与 20 个仓目录就位
== 预检 2/7 ==  [WARN] kore tracked 改动 2 项： M CHANGELOG.md  M docs/RELEASE.md（dry-run 继续）
== 预检 3/7 ==  [ OK ] validate-index.sh exit 0（6 项通过）
== 预检 4/7 ==  [ OK ] kore dist 已就绪；18 个插件 verify-package 安装期校验全部通过
== 预检 5/7 · 目标 tag 不存在 + push target URL 预检 ==
=== EXIT_CODE=1 ===
stderr: [FAIL] kore 本地已存在 tag v0.1.16（不改写历史 tag；请 bump 版本）
~~~
结论：与实现者报告一致，失败点为预检 5 的既存本地 tag。脚本在首项即 abort，未打印/执行任何 URL 探测。故步骤 4/6/7 未走到，§6.2 所述 57 URL 的实际可达性 **未验证**。

### 2.3 index-only dry-run（越过 tag 检查的尝试）

命令：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && timeout 60 bash scripts/release.sh --dry-run --skip-push --only=index; echo "EXIT=$?"
~~~
退出码：**1**。
关键输出：
~~~text
kore release · DRY-RUN · targets: index · skip-push
== 预检 1/7 == [ OK ] 工具链与 1 个仓目录就位
== 预检 2/7 == [ OK ] index HEAD=fad2c781 branch=main tracked=clean untracked=2
== 预检 3/7 == [ OK ] validate-index.sh exit 0（6 项通过）
== 预检 4/7 == （无代码仓，空）
== 预检 5/7 == [ OK ] 0 个 target URL 预检通过（0 仓 × 三端）   <- 已越过 tag 检查
== 预检 6/7 == [WARN] --skip-push：跳过 gh release 存在性检查
== 预检 7/7 == [WARN] 索引 origin/main == HEAD（fad2c781），推送为空操作
stderr 原文: [FAIL] 索引 github 不可达: 请确认您有正确的访问权限并且仓库存在。
EXIT=1
~~~
结论：index-only 确实越过了 tag 检查（0 URL），但因索引仓 github remote 不可达在预检 7 失败；这是环境/远端访问问题，与本次文档改动无关。如实记录原文，不据此宣称 57 URL 已验证。

## 3. §6.1 的 19 个示例版本与真源逐字比对

方法：在 bash -c 中用 python3 内联脚本（python3 - <<'PY'）读取 scripts/release.sh 的 TARGETS_ALL、Makefile 的 VERSION、各 kore-plugin-<id>/info.json 的 version，与 docs/RELEASE.md 中 --yes --version= 行的 19 个值逐一比对；脚本未落盘，工作区无残留脚本文件。

命令（完整内联脚本）：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl && python3 - <<'PY'
import json, re, sys
from pathlib import Path
ws = Path.cwd()
kore = ws / 'kore'
script = (kore / 'scripts/release.sh').read_text()
m = re.search(r'^TARGETS_ALL=\(([^)]*)\)', script, re.M)
assert m, 'TARGETS_ALL not found'
targets = m.group(1).split()
code_targets = [t for t in targets if t != 'index']
version_line = next(l for l in (kore / 'Makefile').read_text().splitlines() if l.startswith('VERSION'))
mv = version_line.split('=', 1)[1].strip()
assert mv, 'VERSION value empty'
expected = []
for t in code_targets:
    if t == 'kore':
        expected.append(mv)
    else:
        expected.append(json.loads((ws / ('kore-plugin-' + t) / 'info.json').read_text())['version'])
doc = (kore / 'docs/RELEASE.md').read_text()
dv_line = next(l for l in doc.splitlines() if '--yes --version=' in l)
docvals = dv_line.split('--version=', 1)[1].strip().split(',')
print('TARGETS_ALL (%d): %s' % (len(targets), ' '.join(targets)))
print('source-of-truth values: %d ; doc --version values: %d' % (len(expected), len(docvals)))
all_ok = (len(expected) == len(docvals))
for i in range(max(len(expected), len(docvals))):
    e = expected[i] if i < len(expected) else '<MISSING>'
    d = docvals[i] if i < len(docvals) else '<MISSING>'
    t = code_targets[i] if i < len(code_targets) else '<OVERFLOW>'
    ok = (e == d)
    all_ok = all_ok and ok
    print('%-2d %-14s src=%-10s doc=%-10s %s' % (i+1, t, e, d, 'MATCH' if ok else 'MISMATCH'))
print('RESULT: %s (exit %d)' % ('PASS' if all_ok else 'FAIL', 0 if all_ok else 1))
sys.exit(0 if all_ok else 1)
PY
echo "SCRIPT_EXIT=$?"
~~~
退出码：**0**（SCRIPT_EXIT=0）。
关键输出：
~~~text
TARGETS_ALL (20): kore site waf dns ssh-guard monitor ssl backup network container db-postgres runtime-node runtime-python db-mysql redis app-deploy firewall service sysconfig index
source-of-truth values: 19 ; doc --version values: 19
1  kore           src=0.1.16   doc=0.1.16   MATCH     2  site    src=0.11.1 doc=0.11.1 MATCH
3  waf            src=0.9.0    doc=0.9.0    MATCH     4  dns     src=0.6.1  doc=0.6.1  MATCH
5  ssh-guard      src=0.7.0    doc=0.7.0    MATCH     6  monitor src=0.7.0  doc=0.7.0  MATCH
7  ssl            src=0.9.0    doc=0.9.0    MATCH     8  backup  src=0.7.0  doc=0.7.0  MATCH
9  network        src=0.2.1    doc=0.2.1    MATCH    10  container src=0.6.6 doc=0.6.6 MATCH
11 db-postgres    src=0.11.0   doc=0.11.0   MATCH    12 runtime-node src=0.4.2 doc=0.4.2 MATCH
13 runtime-python src=0.5.1    doc=0.5.1    MATCH    14 db-mysql src=0.10.0 doc=0.10.0 MATCH
15 redis          src=0.8.0    doc=0.8.0    MATCH    16 app-deploy src=0.4.3 doc=0.4.3 MATCH
17 firewall       src=0.5.0    doc=0.5.0    MATCH    18 service src=0.2.2 doc=0.2.2 MATCH
19 sysconfig      src=0.3.1    doc=0.3.1    MATCH
RESULT: PASS (exit 0)
~~~
结论：PASS，19/19 逐字一致（含 kore 的 Makefile VERSION 与 18 个插件 info.json.version）。
附注：首次尝试因本人正则语法错误（multiple repeat）失败，已修正解析方式后重跑；该失败是脚本语法问题，不是被验对象问题。

## 4. §6.0 覆盖表序号 / target 数与 §6 残留旧数字

命令（残留旧数字，§6 范围 = docs/RELEASE.md 第 192–269 行）：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl/kore && sed -n '192,269p' docs/RELEASE.md | grep -nE '16 插件|18 target|17 个值|48 URL|全量 16'; echo "GREP_EXIT=$? (1 = zero hits)"
~~~
退出码：grep **1**（零命中）；echo 输出 GREP_EXIT=1。

命令（表内 target 枚举，内联脚本，无落盘）：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl && python3 - <<'PY'
import re
from pathlib import Path
ws = Path.cwd(); kore = ws / 'kore'
doc = (kore / 'docs/RELEASE.md').read_text()
sec = doc.split('### 6.0',1)[1].split('### 6.1',1)[0]
rows = [l for l in sec.splitlines() if l.strip().startswith('|')]
data = [l for l in rows if re.search(r'\|\s*\d', l)]
bt = chr(96)
targets = []
for l in data:
    cells = [c.strip() for c in l.strip().strip('|').split('|')]
    idx, tgt = cells[0], cells[1]
    names = re.findall(bt + '([^' + bt + ']+)' + bt, tgt)
    targets.extend(names)
    print('row %-6s -> %s' % (idx, ', '.join(names)))
script = (kore / 'scripts/release.sh').read_text()
ta = re.search(r'^TARGETS_ALL=\(([^)]*)\)', script, re.M).group(1).split()
print('table target count = %d (kore=%d, plugins=%d, index=%d)' % (
    len(targets), targets.count('kore'),
    len([t for t in targets if t not in ('kore','index')]), targets.count('index')))
print('table order == TARGETS_ALL: %s' % (targets == ta))
print('RESULT: %s' % ('PASS' if (targets == ta and len(targets)==20) else 'FAIL'))
PY
echo "TABLE_EXIT=$?"
~~~
退出码：**0**。
关键输出：
~~~text
row 1      -> kore
row 2–5    -> site, waf, dns, ssh-guard
row 6–9    -> monitor, ssl, backup, network
row 10–16  -> container, db-postgres, runtime-node, runtime-python, db-mysql, redis, app-deploy
row 17     -> firewall
row 18–19  -> service, sysconfig
row 20     -> index
table target count = 20 (kore=1, plugins=18, index=1)
table order == TARGETS_ALL: True
RESULT: PASS
~~~
结论：PASS。表中 18 插件 + kore + index = 20，顺序与 TARGETS_ALL 完全一致；§6 范围内五个旧数字模式全部零命中。
说明：CHANGELOG Unreleased 条目里出现「16 插件 / 18 target / 17 个值 / 48 URL」是在描述被修正前的旧口径，属历史说明且不在 §6 范围，不计为残留。

## 5. git status / diff：改动范围与夹带检查

命令：
~~~bash
cd /home/pt/Work/GolandProjects/kore-pl && git -C kore status --short -- docs/RELEASE.md CHANGELOG.md
git -C kore diff --stat -- docs/RELEASE.md CHANGELOG.md
git -C kore status --short --untracked-files=no | wc -l
git -C kore diff -- docs/RELEASE.md CHANGELOG.md
~~~
退出码：均为 **0**。
关键输出：
~~~text
 M CHANGELOG.md
 M docs/RELEASE.md
 CHANGELOG.md    |  4 ++++
 docs/RELEASE.md | 12 ++++++------
 2 files changed, 10 insertions(+), 6 deletions(-)
tracked modified files repo-wide = 2
~~~
diff 实际 hunk（逐字）：
~~~diff
@@ CHANGELOG.md @@  ## [Unreleased]
+### Fixed
+- **发版文档口径与 20 target 脚本真源对齐**：... TARGETS_ALL（kore + 18 插件 + index 共 20 target；19 代码仓 × 三端 = 57 URL）...
@@ docs/RELEASE.md @@ §6.0
-| 18 | `service` / `sysconfig` | ...
-| 19 | `index` | ...
+| 18–19 | `service` / `sysconfig` | ...
+| 20 | `index` | ...
@@ §6.1 @@
-bash ... --dry-run    # 全量预演（kore + 16 插件 + index，18 target）
+bash ... --dry-run    # 全量预演（kore + 18 插件 + index，20 target）
-bash ... --yes --version=0.1.15,...,0.5.0
+#                      17 个值按 §6.0 覆盖表顺序对应 kore + 16 插件
+bash ... --yes --version=0.1.16,...,0.3.1
+#                      19 个值按 §6.0 覆盖表顺序对应 kore + 18 插件
@@ §6.2 第 5 项 @@
-(全量 16 仓 = 48 个；...)
+(全量 19 代码仓 = 57 个；...)
~~~
（注：上表为便于阅读做了行内省略；原始完整 diff 已由上述命令原样打印，未发现其它 hunk。）
结论：PASS。tracked 改动仅这两份文件；hunk 仅涉及题目所述 §6.0 表序号、§6.1 用法 20 target / 19 值、§6.2 57 URL 与 CHANGELOG Unreleased 条目，无夹带。全仓另有大量 untracked 证据/发布产物（含本报告），为既有状态，不属于本次 tracked 文档改动。

## 6. 明确未验证项

- **57 URL 未验证**：全量 dry-run 在预检 5 首项（kore 本地 tag v0.1.16）即 exit 1，未执行任何 git ls-remote URL 可达性探测；index-only 干跑为 0 URL。因此只能静态确认文档写的 19 代码仓 × 3 端 = 57 与 TARGETS_ALL 相符，不能宣称 57 URL 已通过预检。
- 真实 tag / push / release 路径未验证（dry-run 边界，脚本设计如此）。

## 7. 最终结论

文档静态一致性（§6.0 20 target、§6.1 19 版本、§6.2 57 URL 的算术口径）、docs-check 门禁与改动范围：**PASS**。
全量 dry-run 因既存 tag 失败：**预期内 FAIL，与文档改动无关**。index-only dry-run 因 github 不可达失败：**环境原因 FAIL**。
57 URL 实际可达性：**未验证**。
