# compat-doc — Alpine 最小 rootfs 前置写入文档（task-17）

- 任务卡：task-17（执行 agent：`compat-doc`）
- 时间：2026-11-30 16:53–17:05 +08:00（Asia/Shanghai）
- 仓库：`kore`，branch `main`
- 基线 HEAD（开工时）：`08fbd13f0537977d5e1c8290761d13dc239a20eb`
- 实测证据：[compat-matrix-smoke.md](./compat-matrix-smoke.md)（commit `3441c8c`，2026-11-30 16:33–16:40）
- 口径：只写实测事实，不改代码行为；不写「已支持降级」；缺 `groupadd` 的行为裁决留 architect
- 写域：`docs/COMPATIBILITY.md`、`docs/RUNBOOK-INSTALL.md`、本文件

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 改动 | 3 个文件：COMPATIBILITY 3 处、RUNBOOK-INSTALL 1 处、本证据文件 1 处 |
| `bash scripts/docs-check.sh` before | exit **0**，5 pass / 1 warn / 0 fail（1489 条相对链接） |
| `bash scripts/docs-check.sh` after | exit **0**，5 pass / 1 warn / 0 fail（1491 条相对链接） |
| `git diff --stat`（两份文档） | `2 files changed, 13 insertions(+), 2 deletions(-)` |
| 代码 / 其它 docs / 索引仓 / 运行态 | **零改动**（见 §3、§6） |

## 1. before / after

### 1.1 docs/COMPATIBILITY.md（202 → 211 行）

**before**

- §4 Alpine 行：`| Alpine | 3.19+ | 6.6 | 视配置 | OpenRC | M1 待验 |`
- §4 无任何运行前置、无取证进度、无「容器 ≠ 真机」边界。
- §9 每发布行：`| 每发布 | 无 systemd 的容器/最小 rootfs | 正常启动、降级 WARN、健康检查 200 |`——与实测冲突：Alpine 默认镜像 root 启动 exit 6，healthz 不可达。

**after**

```diff
-| Alpine | 3.19+ | 6.6 | 视配置 | OpenRC | M1 待验 |
+| Alpine | 3.19+ | 6.6 | 视配置 | OpenRC | M1 待验（容器冒烟与 `shadow` 前置见 §4.1） |
 
+### 4.1 矩阵验证进度与 Alpine 运行前置（2026-11-30 容器冒烟）
+
+- **已取证**：amd64 静态二进制在 **4/10** 发行版完成容器冒烟——`alpine:3.19` / `debian:12` / `ubuntu:24.04` / `rockylinux:9`；其中 `debian:12` / `ubuntu:24.04` / `rockylinux:9` 的 `kored version` 与 `serve + healthz` 全 PASS（200，200–220 ms）。
+- **未测**：RHEL / Alma 8.x、Ubuntu 20.04 / 22.04、Debian 11、Fedora 38+、openSUSE Leap 15.5+ 未跑；**arm64 未测**（无 arm64 runner / qemu）。上表其余行仍是 `M1 待验`。
+- **容器 ≠ 真机**：4 个容器共享宿主内核、容器内无 systemd；**systemd 集成 / 开机自启 / cgroup 硬限额 / 真机 SELinux（enforcing）均未验证**，不能拿容器结果外推真机。
+- **Alpine 运行前置（root 身份）**：最小镜像默认不含 `shadow-utils`，启动时 `EnsureGroup("kore")` 找不到 `groupadd` → **exit 6**（fail-closed，非静默降级），`healthz` 不可达；ERROR 原文 `创建插件通道共享组失败（root-action 通道不可用）`，`err=系统组 kore 不存在，且未找到 groupadd（shadow-utils）`。先 `apk add --no-cache shadow`（`groupadd` 落在 `/usr/sbin/groupadd`），同一配置下 `serve` + `healthz` 即 **200**（210 ms）。
+- **裁决边界**：缺 `groupadd` 时改为「WARN 继续启动」属能力降级，**留 architect 裁决**；本文只记录当前 fail-closed 行为与前置要求。
+- 证据：[.agents/verify/compat-matrix-smoke.md](../.agents/verify/compat-matrix-smoke.md)（commit `3441c8c`）。
 
-| 每发布 | 无 systemd 的容器/最小 rootfs | 正常启动、降级 WARN、`healthz` 200 |
+| 每发布 | 无 systemd 的容器/最小 rootfs | 正常启动、降级 WARN、`healthz` 200（**前置**：Alpine 最小镜像须先 `apk add --no-cache shadow`，否则 root 启动 exit 6，见 §4.1） |
```

逐行 diff 以提交为准：`git show <sha> -- docs/COMPATIBILITY.md`。

### 1.2 docs/RUNBOOK-INSTALL.md（396 → 398 行）

**before**：§6.1 portable 安装没有任何 Alpine / 最小容器前置说明——按文档直接 `kored serve` 会在 Alpine 默认镜像上 exit 6，错误只出现在日志里，装之前查不到。

**after**：§6.1 安装步骤后新增块（原文）：

```text
> **Alpine / 最小容器（无 `shadow-utils`）**：root 身份启动要建 `kore` 系统组，依赖 `groupadd`；Alpine 默认镜像没有它 → `kored serve` **退出码 6**（fail-closed），日志原文 `创建插件通道共享组失败（root-action 通道不可用）` / `err=系统组 kore 不存在，且未找到 groupadd（shadow-utils）`。先 `apk add --no-cache shadow`（`groupadd` 落在 `/usr/sbin/groupadd`）再启动即 `healthz` 200。证据：[compat-matrix-smoke](../.agents/verify/compat-matrix-smoke.md)。
```

## 2. 证据来源（只读引用，不复制裁决）

[compat-matrix-smoke.md](./compat-matrix-smoke.md)：

- §0 结论表：alpine:3.19 `serve` FAIL（exit 6），其余 3 个发行版 PASS；0 BLOCKED。
- §3.1：alpine 的 ERROR 原文（`EnsureGroup("kore")` 找不到 `groupadd`）与前台直取 `SERVE_FOREGROUND_RC=6`。
- §4：同镜像 `apk add --no-cache shadow`（`APK_RC=0`，`groupadd` 落 `/usr/sbin/groupadd`）后 healthz 200 / 210 ms；并给出「文档侧写前置」或「代码侧降级」两条建议（后者明确交 architect）。
- §6：未测 6 行、arm64 未测、容器 ≠ 真机（systemd / cgroup / SELinux / 真机文件系统未验）、镜像 digest 可漂移等诚实边界。

## 3. 未改项与原因

| 未改 | 原因 |
| --- | --- |
| 代码（`Internal/platform` 的 `EnsureGroup` / exit 6 路径） | 任务卡限定「只写实测事实，不改代码行为」；G-16 能力降级裁决权在 architect |
| 「缺 `groupadd` → WARN 继续启动」的降级表述 | 明确不写「已支持降级」；当前是 fail-closed exit 6，是否降级留 architect |
| `docs/PARITY-GAP.md` G06 行 | 已有同等记录（4/10 取证 + 未测清单 + 容器 ≠ 真机），且不在本任务写域 |
| `docs/SECURITY.md` / `docs/ROADMAP.md` 的 Alpine 提法 | 写域外，且与本次前置事实不冲突 |
| 索引仓 / 其它 docs / 运行态资产 | 写域外；本轮未触碰 `.kore-local*` / `bin/kored` / 8787（§6） |

## 4. 验证命令与退出码

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/docs-check.sh        # before: exit 0（5 pass / 1 warn / 0 fail；1489 链接）
bash scripts/docs-check.sh        # after : exit 0（5 pass / 1 warn / 0 fail；1491 链接）
git diff --stat -- docs/COMPATIBILITY.md docs/RUNBOOK-INSTALL.md
# docs/COMPATIBILITY.md   | 13 +++++++++++--
# docs/RUNBOOK-INSTALL.md |  2 ++
# 2 files changed, 13 insertions(+), 2 deletions(-)
```

- 行数：COMPATIBILITY 211 行、RUNBOOK-INSTALL 398 行，均在 docs-check 100–400 区间内；1 条 WARN 是基线既有的「11 份文档越界」（before/after 数量相同，非本轮引入）。
- 链接：新增 2 条相对链接均指向仓内已存在文件（`../.agents/verify/compat-matrix-smoke.md`、`../compat-matrix-smoke.md`），3/6 相对链接检查全 PASS。
- 元信息：两份文档首行元信息未动，2/6 全 PASS。

## 5. 提交

- 首行：`[agent:compat-doc] docs(compat): Alpine 最小 rootfs 前置与矩阵取证边界`
- 同提交文件（3 个）：`docs/COMPATIBILITY.md`、`docs/RUNBOOK-INSTALL.md`、`.agents/verify/compat-doc.md`
- 提交 sha：本文件与该提交同批，sha 以 `git log --oneline -1 -- .agents/verify/compat-doc.md` 为准（回报中给出）。
- 未 push / 未 amend / 未 `git add .`（精确路径提交）。

## 6. G-29 运行态声明

- 未改动 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`；未重启、未访问 8787。
- 本轮未改动任何运行态配置。
