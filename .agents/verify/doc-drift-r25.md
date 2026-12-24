# doc-drift-r25 — 六插件仓 README/CONTRIBUTING 版本示例对齐 info.json

- 执行时间：2026-12-01 21:47–21:58 +08:00
- 执行者：agent `doc-drift-r25`
- 目标：`bash scripts/store-check.sh` 的 `DOC_VERSION_DRIFT` 归零（19 条 → 0 条）
- 提交标记：`[agent:doc-drift-r25]`，六仓各一次提交，不 push / 不 amend / 不用 `git add .`

## 一、真值核对（info.json.version）

| 仓 | 目录 | info.json.version | 分支 | 修改前文档版本 |
| --- | --- | --- | --- | --- |
| kore-plugin-backup | `kore-plugin-backup` | **0.7.0** | main | 0.6.0 |
| kore-plugin-db-mysql | `kore-plugin-db-mysql` | **0.7.1** | develop | 0.6.2（tag 示例 0.5.3） |
| kore-plugin-firewall | `kore-plugin-firewall` | **0.5.0** | main | 0.4.0 |
| kore-plugin-monitor | `kore-plugin-monitor` | **0.7.0** | develop | 0.6.0 |
| kore-plugin-redis | `kore-plugin-redis` | **0.7.0** | develop | 0.6.2（tag 示例 0.6.1） |
| kore-plugin-ssl | `kore-plugin-ssl` | **0.9.0** | develop | 0.8.1 |

## 二、19 条 DOC_VERSION_DRIFT before / after

store-check 报出的 19 条（WARN 级、带 file:line）逐条对应如下。行号为**修改前**的行号。

### kore-plugin-backup（info=0.7.0，doc=0.6.0，4 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 1 | README.md:177 | `tar -tzf dist/backup-0.6.0.tar.gz \| head -1` | `tar -tzf dist/backup-0.7.0.tar.gz \| head -1` |
| 2 | README.md:204 | `dist/backup-0.6.0.tar.gz` + `.sha256` | `dist/backup-0.7.0.tar.gz` + `.sha256` |
| 3 | CONTRIBUTING.md:29 | 打包 `dist/backup-0.6.0.tar.gz` 与同名 `.sha256` | 打包 `dist/backup-0.7.0.tar.gz` 与同名 `.sha256` |
| 4 | CONTRIBUTING.md:64 | `make dist` 产出 `dist/backup-0.6.0.tar.gz` + `.sha256` | `make dist` 产出 `dist/backup-0.7.0.tar.gz` + `.sha256` |

### kore-plugin-db-mysql（info=0.7.1，doc=0.6.2，4 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 5 | README.md:197 | `tar -tzf dist/db-mysql-0.6.2.tar.gz \| head -1` | `tar -tzf dist/db-mysql-0.7.1.tar.gz \| head -1` |
| 6 | README.md:241 | `dist/db-mysql-0.6.2.tar.gz` + `.sha256` | `dist/db-mysql-0.7.1.tar.gz` + `.sha256` |
| 7 | CONTRIBUTING.md:29 | 打包 `dist/db-mysql-0.6.2.tar.gz` 与同名 `.sha256` | 打包 `dist/db-mysql-0.7.1.tar.gz` 与同名 `.sha256` |
| 8 | CONTRIBUTING.md:47 | `make dist` 产出 `dist/db-mysql-0.6.2.tar.gz` + `.sha256` | `make dist` 产出 `dist/db-mysql-0.7.1.tar.gz` + `.sha256` |

### kore-plugin-firewall（info=0.5.0，doc=0.4.0，3 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 9 | README.md:181 | `dist/firewall-0.4.0.tar.gz` + `.sha256` | `dist/firewall-0.5.0.tar.gz` + `.sha256` |
| 10 | CONTRIBUTING.md:29 | 打包 `dist/firewall-0.4.0.tar.gz` 与同名 `.sha256` | 打包 `dist/firewall-0.5.0.tar.gz` 与同名 `.sha256` |
| 11 | CONTRIBUTING.md:64 | `make dist` 产出 `dist/firewall-0.4.0.tar.gz` + `.sha256` | `make dist` 产出 `dist/firewall-0.5.0.tar.gz` + `.sha256` |

### kore-plugin-monitor（info=0.7.0，doc=0.6.0，2 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 12 | CONTRIBUTING.md:29 | 打包 `dist/monitor-0.6.0.tar.gz` 与同名 `.sha256` | 打包 `dist/monitor-0.7.0.tar.gz` 与同名 `.sha256` |
| 13 | CONTRIBUTING.md:68 | `make dist` 产出 `dist/monitor-0.6.0.tar.gz` + `.sha256` | `make dist` 产出 `dist/monitor-0.7.0.tar.gz` + `.sha256` |

### kore-plugin-redis（info=0.7.0，doc=0.6.2，2 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 14 | CONTRIBUTING.md:29 | 打包 `dist/redis-0.6.2.tar.gz` 与同名 `.sha256` | 打包 `dist/redis-0.7.0.tar.gz` 与同名 `.sha256` |
| 15 | CONTRIBUTING.md:68 | `make dist` 产出 `dist/redis-0.6.2.tar.gz` + `.sha256` | `make dist` 产出 `dist/redis-0.7.0.tar.gz` + `.sha256` |

### kore-plugin-ssl（info=0.9.0，doc=0.8.1，4 条）

| # | 文件:行 | before | after |
| --- | --- | --- | --- |
| 16 | README.md:273 | `tar tzf dist/ssl-0.8.1.tar.gz \| head -1` | `tar tzf dist/ssl-0.9.0.tar.gz \| head -1` |
| 17 | README.md:323 | `dist/ssl-0.8.1.tar.gz` + `.sha256` | `dist/ssl-0.9.0.tar.gz` + `.sha256` |
| 18 | CONTRIBUTING.md:29 | 打包 `dist/ssl-0.8.1.tar.gz` 与同名 `.sha256` | 打包 `dist/ssl-0.9.0.tar.gz` 与同名 `.sha256` |
| 19 | CONTRIBUTING.md:64 | `make dist` 产出 `dist/ssl-0.8.1.tar.gz` + `.sha256` | `make dist` 产出 `dist/ssl-0.9.0.tar.gz` + `.sha256` |

合计 **19 条** `dist/<id>-<ver>.tar.gz` 引用。

## 三、tag 示例清理（任务第 1 条要求，store-check 不扫但同源会漂）

`打 tag \`v<旧版本>\`` 与 dist 示例同属发版说明，一并改为真值（6 处，其中 2 处旧值与 dist 漂移值不同，属独立滞后）：

| 仓 | 文件:行 | before | after |
| --- | --- | --- | --- |
| backup | CONTRIBUTING.md:63 | `v0.6.0` | `v0.7.0` |
| db-mysql | CONTRIBUTING.md:46 | `v0.5.3` | `v0.7.1` |
| firewall | CONTRIBUTING.md:63 | `v0.4.0` | `v0.5.0` |
| monitor | CONTRIBUTING.md:67 | `v0.6.0` | `v0.7.0` |
| redis | CONTRIBUTING.md:67 | `v0.6.1` | `v0.7.0` |
| ssl | CONTRIBUTING.md:63 | `v0.8.1` | `v0.9.0` |

**总变更行数：25 行** = 19 条 dist 引用（19 行）+ 6 条 tag 示例（6 行），与六仓 git 统计的 25 insertions / 25 deletions 逐行对齐（backup 5 / db-mysql 5 / firewall 4 / monitor 3 / redis 3 / ssl 5）。

## 四、复核证据

### 4.1 提交内容仅版本号差异（程序化校验）

对六仓 `git show -U0 HEAD` 的增删行做归一化比对（把 `\d+\.\d+\.\d+` 替换为占位符后要求逐字相等，并要求新增行里的版本号全部等于真值）：

```
[OK] backup: 5 行变更，全部仅版本号差异，且新版本 = 0.7.0
[OK] db-mysql: 5 行变更，全部仅版本号差异，且新版本 = 0.7.1
[OK] firewall: 4 行变更，全部仅版本号差异，且新版本 = 0.5.0
[OK] monitor: 3 行变更，全部仅版本号差异，且新版本 = 0.7.0
[OK] redis: 3 行变更，全部仅版本号差异，且新版本 = 0.7.0
[OK] ssl: 5 行变更，全部仅版本号差异，且新版本 = 0.9.0
EXIT=0
```

### 4.2 store-check 复核

修改前：

```
store-check: 24 pass, 1 fail, 19 warn
EXIT=1
```

修改后（`bash scripts/store-check.sh`）：

```
[FAIL] kore-plugin-network: 缺 info.json
[FAIL] kore-plugin-network: 缺 Makefile
[FAIL] kore-plugin-network: 缺 CHANGELOG.md
[FAIL] kore-plugin-sysconfig: 缺 Makefile
[FAIL] kore-plugin-sysconfig: 缺 CHANGELOG.md
store-check: 24 pass, 2 fail, 0 warn
EXIT=1
```

- **`warn` 19 → 0**，`[WARN] ... DOC_VERSION_DRIFT` 命中数为 **0**，本次目标达成。
- `grep -c 'DOC_VERSION_DRIFT'` 仍为 1，但那是脚本末尾「检查范围」说明行里的判据名称，不是告警行（已逐行核对）。
- `fail` 1 → 2 **与本任务无关**：两个 FAIL 仓均为其它 agent 在 21:54–21:55 期间新建中的仓库，开工时（21:47）不存在或不被扫描：
  - `kore-plugin-network`：**无 `.git`**（`git status` → 不是 Git 仓库），缺 `info.json` / `Makefile` / `CHANGELOG.md`，仅有 `manifest.json`、`go.mod`（mtime 21:54）。
  - `kore-plugin-sysconfig`：git 分支 `master` **尚无任何提交**，缺 `Makefile` / `CHANGELOG.md`；`info.json` 于 21:55 才落盘。
  - 两者的文件 mtime（21:54 / 21:55）均晚于本 agent 的提交时间（21:53），且不在本任务写域内。
- 开工时的 `1 fail` 是 `kore-plugin-sysconfig` 缺 info.json/Makefile/CHANGELOG；现在它的 `info.json` 已被他人补齐，只剩 Makefile/CHANGELOG 两项，同时新增了 network 仓。

### 4.3 判据自洽验证

```
$ bash scripts/store-check.sh --self-test
[PASS] self-test 正例：README + CONTRIBUTING 一致，无 DOC_VERSION_DRIFT
[PASS] self-test 反例①：CONTRIBUTING 漂移 → DOC_VERSION_DRIFT + file:line
[PASS] self-test 反例②：README 漂移 → DOC_VERSION_DRIFT + file:line
[PASS] self-test 反例③：2 段 semver 文档漂移（0.1 vs 0.1.2）→ DOC_VERSION_DRIFT + file:line
[PASS] self-test 正例②：2 段 semver 真源（1.2）与文档一致，无 DOC_VERSION_DRIFT
[PASS] self-test 反例④：3 段文档（1.2.0）vs 2 段真源（1.2）→ DOC_VERSION_DRIFT + file:line
store-check self-test: 6 pass, 0 fail
EXIT=0
```

证明「0 warn」是**真的检查过且一致**，不是判据失效。

### 4.4 回读六仓文档当前版本引用

全部等于 info.json 真值（行号为修改后）：

| 仓 | 行号 | 当前引用 |
| --- | --- | --- |
| backup | README:177, 204 / CONTRIBUTING:29, 63, 64 | 0.7.0 / v0.7.0 |
| db-mysql | README:197, 241 / CONTRIBUTING:29, 46, 47 | 0.7.1 / v0.7.1 |
| firewall | README:181 / CONTRIBUTING:29, 63, 64 | 0.5.0 / v0.5.0 |
| monitor | README:156 / CONTRIBUTING:29, 67, 68 | 0.7.0 / v0.7.0 |
| redis | README:151 / CONTRIBUTING:29, 67, 68 | 0.7.0 / v0.7.0 |
| ssl | README:296, 346 / CONTRIBUTING:29, 63, 64 | 0.9.0 / v0.9.0 |

## 五、各仓 commit sha

| 仓 | 分支 | commit sha | 变更 |
| --- | --- | --- | --- |
| kore-plugin-backup | main | `d819f6994a5ce1ed8903b92e0f2f23c08bc72d01` | README.md + CONTRIBUTING.md，5+/5− |
| kore-plugin-db-mysql | develop | `636c28581ded869d0995e9240445bc73ec7f9b9e` | README.md + CONTRIBUTING.md，5+/5− |
| kore-plugin-firewall | main | `5a3707c512e90f71604f1f2a8ba0de7816124747` | README.md + CONTRIBUTING.md，4+/4− |
| kore-plugin-monitor | develop | `762b41d26f741bbe6d45ef45678a4f7d61429cdb` | CONTRIBUTING.md，3+/3− |
| kore-plugin-redis | develop | `aba51985421daf05116541b8fa5bebc662e9831c` | CONTRIBUTING.md，3+/3− |
| kore-plugin-ssl | develop | `2bc6035ed4504a202ae37324a29ea3ebf45cb759` | README.md + CONTRIBUTING.md，5+/5− |

> **ssl 仓后续状态（交付后复核）**：另一 agent 于 21:56–21:59 追加 `9bca332 [agent:ssl-deploy] feat(ssl): 续期后部署编排 + 三态裁决 + 退避重试`，成为当前 HEAD。已核实 `2bc6035` 是 `9bca332` 的**祖先**（`git merge-base --is-ancestor` 通过），本 agent 的 5 行版本修改完整保留在 HEAD 中（`git show HEAD:README.md` / `HEAD:CONTRIBUTING.md` 回读 0.9.0 / v0.9.0 全在），未被覆盖或回退。

提交信息统一形如 `[agent:doc-drift-r25] docs(<id>): README/CONTRIBUTING 版本示例对齐 <ver>（消 store DOC_VERSION_DRIFT）`，均用 `git commit -s` 签 DCO，均以精确路径提交（`git commit -- <files>`），未用 `git add .`、未 amend、未 push。六仓均未推送（backup/firewall 的 upstream 为 `origin/main`，develop 四仓未设 upstream），符合任务要求。

## 六、在途改动隔离（未带走他人改动）

提交前各仓 `git status` 已有大量他人未提交改动（backup 14 M + 10 ??，db-mysql 14 M + 8 ??，ssl 12 M + 4 ??）。处理方式：

- 只用 `git commit -- <README.md> <CONTRIBUTING.md>` 显式路径提交，未 stage 任何其它文件。
- 提交后复查：六仓的 `config.go` / `info.json` / `manifest.json` / `methods.go` / `internal/**` 等他人改动**原样保留在工作树**，未被拉进本次提交。
- db-mysql 的 `README.md` / `CHANGELOG.md` 在 store-check 输出里显示 `M`，但 `git diff` 为空、`git hash-object` 与 index blob 一致——属 stat-only 脏标记（mtime 变动），无内容差异，不影响精确提交。
- ssl `README.md` 在本 agent 提交（21:53）**之后**于 21:56 被另一 agent 追加了 0.9.0 部署能力文档（`ssl.deploy.apply/status/retry` 三方法 + 「续期后部署：三态裁决（0.9.0）」章节），并由该 agent 于 21:59 提交为 `9bca332 [agent:ssl-deploy]`。该改动**不是本 agent 引入**；本 agent 的版本行修改已完整落在 `2bc6035` 内且是该提交的祖先链的一部分，未被覆盖。本 agent 未触碰、未提交该 agent 的文档补充。

## 七、残余（未本次处理，需明确知悉）

1. **store-check 退出码仍为 1**：由 `kore-plugin-network`（无 `.git`，缺 info.json/Makefile/CHANGELOG）与 `kore-plugin-sysconfig`（master 无提交，缺 Makefile/CHANGELOG）导致。两者均为其它 agent 在 21:54–21:55 新建中的仓，不在本任务写域，本 agent 不越界修。
2. **docs/ 与 locale/ 里的旧版本示例未动**（不在本次写域，且 store-check 的 DOC_VERSION_DRIFT 只扫 README/CONTRIBUTING）：
   - `kore-plugin-db-mysql/docs/wiki/Installation.md:11,20` → `db-mysql-0.5.2.tar.gz`
   - `kore-plugin-monitor/locale/zh.json:4`、`docs/DETAIL*.md:18/24`、`docs/wiki/Installation.md:9` → `monitor-0.5.0.tar.gz`
   - `kore-plugin-redis/docs/DETAIL*.md:18/32`、`docs/wiki/Usage.md:5` → `redis-0.6.0.tar.gz`
   - `kore-plugin-backup/docs/DESIGN-UPLOAD-RESTORE.md:120` → `backup-0.6.0.tar.gz`
   - 这些是设计文档 / 多语言详情页 / wiki，属独立写域；若要与 README 同步，建议单开任务。
3. **CHANGELOG.md 历史条目未动**（按要求保留）：`kore-plugin-backup/CHANGELOG.md:13,26` 等处的旧版本 `backup-0.6.0.tar.gz` 是历史记录，正确保留。
4. **RELEASE-EVIDENCE.md 的旧版本未动**（六仓均未入库，`git ls-files` 无此项）：那是历次发版的取证快照，改写即伪造证据，必须保留。
5. **dist/ 目录下历史 `.sha256` 文件**保留（构建产物、gitignored），其中携带的旧版本文件名是制品本身，不是文档漂移。

## 八、一句话结论

19 条 `DOC_VERSION_DRIFT` 全部消除、连带 6 处 tag 示例对齐真值，共 25 行变更散在 6 仓、六次精确提交，`store-check` 的 `warn` 从 19 归零；退出码仍为 1 但那是另外两个新建中仓（network / sysconfig）的缺件 FAIL，与文档版本无关，且不在本任务写域内。
