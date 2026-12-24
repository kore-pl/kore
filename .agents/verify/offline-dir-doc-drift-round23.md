> 状态: frozen · 归属: scribe · 轮次: round23 · 里程碑: M2 · 写域: docs/V1-GOALS.md、docs/SCENARIOS.md、本报告

# offline-dir 文档漂移修复报告（round23）

## 0. 结论

把两份历史设计文档里「`--offline-dir` 是可用安装入口」的表述改为事实：当前离线安装入口是 `kored install --package <tar.gz> --sha256 <64位hex>` 与 `--scenario` 离线批量；`--offline-dir` / `store.mirror` 在 Go 代码中不存在。仅做最小注记，未删除或重写 SCENARIOS 的 9 步安装流程，未改历史设计文档的其它内容。

## 1. 文档与代码事实对照

| 来源 | 事实 |
| --- | --- |
| [SECURITY.md](../../docs/SECURITY.md):356 | 如实写：`--offline-dir` 与 `store.mirror` 在 Go 代码中不存在；当前离线入口只有 `kored install --package <tar.gz> --sha256 <64位hex>` 和 `--scenario` 离线批量，二者共用包名 / 摘要 / 路径穿越 / 符号链接 / 解压上限校验。 |
| [ADR-0063](../../docs/DECISIONS/0063-package-signature-verification.md) §2.4 / :217 / :230 | `--offline-dir` 未实现；包级 ed25519 退役；CLI 单包安装由 B1 收紧为必须显式 `--sha256`；`store.mirror` / `--offline-dir` 实装需另定索引签名边界。 |
| [ADR-0067](../../docs/DECISIONS/0067-scenario-offline-package-digest.md):49 / :74 | `--offline-dir` / `--yes` 仍未实现；实装属未来待办。 |
| [CORE.md](../../docs/CORE.md):122/123/384 | 原样保留——那里是「未实现」自承，不需要再改。 |
| [.agents/LOG/DECISIONS.md](../../.agents/LOG/DECISIONS.md):194 | 已有 ADR-0063 裁决留痕；「无对应日志」的旧说法已不成立，本轮未新增重复日志。 |

## 2. 改动前后

### docs/V1-GOALS.md §1.8（:69）

- 改前：`离线可装（--offline-dir）`
- 改后：`离线可装（kored install --package <tar.gz> --sha256 <64位hex> / --scenario 离线批量；原 --offline-dir 未实现，见 ADR-0063 §2.4 / ADR-0067）`
- 原目标语义保留：第三方可接入、可迁移、插件独立仓库 / SDK 公开 / 索引非信任源；验收列仍为「干净目录 `go get` 构建通过 + 断网安装成功 + 篡改包被 sha256 拒绝」。

### docs/SCENARIOS.md（四处注记 + 一处实现口径注，不删 9 步流程）

- :187 步骤 6：`--offline-dir` 后加「原 M2 设计表述，Go 代码未实现；当前离线入口为 `--package` + `--sha256`，见 ADR-0063/0067 与 §4.2 注」。
- :206 非交互命令：行尾加注释「原 M2 设计表述（未实现）；当前离线入口见下方注（ADR-0063/0067）」。
- :210 `--offline-dir` 优先于索引后加「原 M2 设计表述，Go 代码未实现」；紧随其后新增「实现口径（ADR-0063 §2.4 / ADR-0067）」段，给出唯一真实入口与 ADR 链接。
- :240 联网边界：「支持 `--offline-dir` 与自建镜像源」后加「原 M2 设计表述，二者 Go 代码均未实现（ADR-0063/0067；当前离线入口见 §4.2 注）」。

元信息头、相对链接（新增 `./DECISIONS/0063-*` / `./DECISIONS/0067-*` 均可达）、占位词密度均未破坏。

## 3. 验收命令与退出码

### 3.1 docs-check

命令（在 kore/ 下）：

```bash
cd kore && GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-deps-container bash scripts/docs-check.sh
```

退出码：**0**。关键输出：

```
[INFO] 文档计数: 155 份（docs/**.md + .agents/**.md，不含 verify）· 证据计数: 729 份（.agents/verify/，仅参与链接检查）
-- 1/6 必需文件 --   [PASS] 必需文件齐全：16 项 + docs/DECISIONS 67 篇
-- 2/6 元信息 --     [PASS] 全部 155 份文档元信息合规
-- 3/6 相对链接 --   [PASS] 检查 1931 条相对链接，全部可达（其中 0 条兄弟仓缺失豁免 SKIP）
-- 4/6 占位词 --     [PASS] 占位词密度合规（全部 ≤ 2 次）
-- 5/6 行数 --       [WARN] 行数越界 11 份（WARN，不阻断；均为存量，与本轮改动无关）
-- 6/6 关键口径 --   [PASS] 关键口径 '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
```

### 3.2 grep 逐条核对

命令：`cd kore && grep -n 'offline-dir' docs/V1-GOALS.md docs/SCENARIOS.md` — 退出码 **0**，5 行（V1-GOALS 1 行、SCENARIOS 4 处原出现 + 1 行实现口径注），逐条表述见 §2，均为「原设计表述 / 未实现 / 当前入口 --package + --sha256 / ADR 引用」，无一处仍称 `--offline-dir` 可用。

### 3.3 git diff

命令：`cd kore && git diff -- docs/V1-GOALS.md docs/SCENARIOS.md` — 退出码 **0**，仅两份文档、共 5 个 hunk；没有改 Go 代码 / 配置 / 版本 / 索引 / 运行态（.kore-local*、bin/kored、8787）。

```diff
diff --git a/docs/SCENARIOS.md b/docs/SCENARIOS.md
index f358622..141a127 100644
--- a/docs/SCENARIOS.md
+++ b/docs/SCENARIOS.md
@@ -184,7 +184,7 @@
 | 5 | 确认 | 显示常驻占用（如 2/3）、常驻合计（16/24 MiB）、插件 + 运行时总磁盘；二次确认 |
-| 6 | 取插件包 | 优先 `--offline-dir`，其次内置快照 + 索引缓存；都没有才提示联网刷新 |
+| 6 | 取插件包 | 优先 `--offline-dir`（原 M2 设计表述，Go 代码未实现；当前离线入口为 `--package` + `--sha256`，见 ADR-0063/0067 与 §4.2 注），其次内置快照 + 索引缓存；都没有才提示联网刷新 |
 | 7 | 校验 | 逐包 sha256 比对索引条目；`requires_kore` 区间校验；失败即中止 |
@@ -203,11 +203,13 @@
 kored install --scenario web-pro --yes
-kored install --scenario full --offline-dir /media/usb/kore-packages --yes
+kored install --scenario full --offline-dir /media/usb/kore-packages --yes  # 原 M2 设计表述（未实现）；当前离线入口见下方注（ADR-0063/0067）
 kored install --scenario web-lite --yes --profile compact
 [此处省略原 diff 的纯围栏上下文行]
 
-`--yes` 时跳过 3–4 步的交互，其余照跑；`--offline-dir` 优先于索引；`--profile compact` 见 [COMPATIBILITY.md](./COMPATIBILITY.md) 降级矩阵。
+`--yes` 时跳过 3–4 步的交互，其余照跑；`--offline-dir` 优先于索引（原 M2 设计表述，Go 代码未实现）；`--profile compact` 见 [COMPATIBILITY.md](./COMPATIBILITY.md) 降级矩阵。
+
+**实现口径（[ADR-0063](./DECISIONS/0063-package-signature-verification.md) §2.4 / [ADR-0067](./DECISIONS/0067-scenario-offline-package-digest.md)）**：本节所有 `--offline-dir` 均为原 M2 设计表述，Go 代码中不存在；当前离线安装入口只有 `kored install --package <tar.gz> --sha256 <64位hex>`，以及 `--scenario` 离线批量（管理员显式指定的本地预设 / 包目录，需停服），二者共用同一套包名 / 摘要 / 路径穿越 / 符号链接 / 解压上限校验。
@@ -235,7 +237,7 @@
-联网边界：**运行期零后台出站**；只有 `store/refresh`、安装/更新时的包下载会出站。支持 `--offline-dir` 与自建镜像源（把 `index/plugins.json` 与包放同一 HTTP 目录）。
+联网边界：**运行期零后台出站**；只有 `store/refresh`、安装/更新时的包下载会出站。支持 `--offline-dir` 与自建镜像源（把 `index/plugins.json` 与包放同一 HTTP 目录）——原 M2 设计表述，二者 Go 代码均未实现（ADR-0063/0067；当前离线入口见 §4.2 注）。
diff --git a/docs/V1-GOALS.md b/docs/V1-GOALS.md
index 03e3798..5d9fbd9 100644
--- a/docs/V1-GOALS.md
+++ b/docs/V1-GOALS.md
@@ -66,7 +66,7 @@
-| 第三方可接入、可迁移 | 插件独立仓库；SDK 公开（`pkg/pluginapi` 独立 module + 子目录 tag）；索引**非信任源**（sha256 自算，M2 起 ed25519）；离线可装（`--offline-dir`） | 干净目录 `go get` 构建通过 + 断网安装成功 + 篡改包被 sha256 拒绝 | M1 SDK / M2 离线与签名 / M4 生态 |
+| 第三方可接入、可迁移 | 插件独立仓库；SDK 公开（`pkg/pluginapi` 独立 module + 子目录 tag）；索引**非信任源**（sha256 自算，M2 起 ed25519）；离线可装（`kored install --package <tar.gz> --sha256 <64位hex>` / `--scenario` 离线批量；原 `--offline-dir` 未实现，见 [ADR-0063](./DECISIONS/0063-package-signature-verification.md) §2.4 / [ADR-0067](./DECISIONS/0067-scenario-offline-package-digest.md)） | 干净目录 `go get` 构建通过 + 断网安装成功 + 篡改包被 sha256 拒绝 | M1 SDK / M2 离线与签名 / M4 生态 |
```

## 4. 提交

一步到位精确提交（未 push）：`git -C kore commit -m "[agent:offline-dir-doc] docs(docs): --offline-dir 表述改为已实现入口与 ADR 引用" -- docs/V1-GOALS.md docs/SCENARIOS.md`，随后 `git show --stat` 核对只含这两个文件。提交结果见文末追加行。
提交完成（未 push）：commit `c66ab3d`，`git show --stat` = `docs/SCENARIOS.md | 10 ++++++----`、`docs/V1-GOALS.md | 2 +-`（2 files changed, 7 insertions(+), 5 deletions(-)）；提交后 `git status --short` 这两份文档均为干净，报告文件保留为未跟踪证据（不在提交内）。
报告落盘后复跑同一 docs-check 命令：退出码 **0**，`docs-check: 5 pass, 1 warn, 0 fail`（报告内相对链接经校正后全部可达）。

