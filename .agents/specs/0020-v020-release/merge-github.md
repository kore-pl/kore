# v0.2.0 · GitHub main 分叉 merge 对齐报告（merge-github）

> 状态: 已完成 · 里程碑: M5 · 依据用户 2026-12-24 合并授权
- 执行时间：2026-12-24 13:00–13:10 CST
- 执行者：`merge-github`（lead 下发布执行者）
- 依据：[push-report.md 第八批分叉分析](../0018-frontend-solidjs/push-report.md)、[kore/AGENTS.md §3](../../AGENTS.md)、[PUSH_RULES.md](./PUSH_RULES.md)
- 口径：只做 **merge（非 force）** 提交与三端 `main` 推送；不改任何源码文件、不碰面板两仓、不建 Release、不推/改 tag、不提交本报告（由 lead 统一提交）。

## 1. kore 仓

### 1.1 基线与分叉

```
$ git rev-parse HEAD
fc623c6e415665f0000abdf04f5992e0b272c0c4
$ GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' \
    fetch https://github.com/kore-pl/kore.git main:refs/remotes/github/main
FETCH_EXIT=0
$ git rev-parse refs/remotes/github/main
01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12
$ git merge-base HEAD refs/remotes/github/main
88f9c7173e8d3d91cb852fb5fbf5f0b2e0eebe28
$ git rev-list --left-right --count refs/remotes/github/main...HEAD
25	134
```

`88f9c71..01275ad` 共 25 个 12-06～12-08 并行提交（`cmd/kored/verify_package.go`、`internal/core/installer/conflicts.go`、i18n 519 键、sysconfig 写入口、发版链校验）。逐项核对：这些新增文件在本地 HEAD **均已存在**，分别是 `cmd/kored/verify_package.go`、`internal/core/installer/conflicts.go` / `conflicts_test.go`、`docs/DECISIONS/adr-0021-amendment-i18n-budget.md`，另有 SolidJS 实现的 `web/src/i18n/en-US.ts`（1502 键）与 `web/src/views/Sysconfig.tsx`；因此没有「本地确实缺失的非冲突内容」需要吸收。

### 1.2 合并与冲突清单

```
$ git merge --no-edit github/main
MERGE_EXIT=1（4 处冲突，逐项按本地 HEAD 解决）
```

| 冲突路径 | 类型 | 解决 | 依据 |
| --- | --- | --- | --- |
| `docs/DECISIONS/adr-0021-amendment-i18n-budget.md` | 添加/添加 | 取 HEAD | GitHub 侧链接 `[en-US.js](../../web/i18n/en-US.js)` 指向已在 SolidJS 重构中删除的旧前端文件；HEAD 裸 `en-US.js` 不产生死链，`docs-check` 相对链接可达 |
| `docs/RELEASE.md` | 内容 | 取 HEAD | HEAD 为 20 target / `18–19` `service`+`sysconfig` / `20` `index` 的新口径；GitHub 侧为 `18` `service`/`sysconfig` / `19` `index` 的旧 19 target 编号，取 HEAD 避免发版链文档回退 |
| `web/i18n/en-US.js` | 修改/删除（HEAD 删除） | 取 HEAD 删除（`git rm -f --`） | 旧 web/*.js 已在 SolidJS 主壳迁移中删除，不能复活；本地 `web/src/i18n/en-US.ts` 已含 1502 键 |
| `web/sysconfig.js` | 修改/删除（HEAD 删除） | 取 HEAD 删除（`git rm -f --`） | 同上，旧插件式视图已由 `web/src/views/` 的 SolidJS 视图取代 |

自动合并的 `.agents/BOARD.md`、`.agents/QUALITY-GATES.md`、`cmd/kored/main.go`、`docs/RELEASE.md`（冲突区外）、`web/src/styles/main.css` 在解决后与 HEAD 逐字一致；确认 `git write-tree == HEAD^{tree} = 02421a1a075a10df7c4fd16c8d59a8775f18d17e`。

功能/文档回退：**无**（合并提交树与本地 HEAD 树逐字相同，冲突解决未引入任何回退）。

```
$ git commit --no-edit -m '[agent:merge-github] chore(merge): 合并 github/main 历史分叉（以本地 HEAD 树为准，保留 SolidJS 主壳与 v0.2.0 口径）'
[main 2631219] ...
$ git log --oneline --parents -1
2631219 fc623c6 01275ad ...
```

### 1.3 门禁结果（合并后本地）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `make version-check` | 0 | 内核 VERSION=0.2.0 覆盖 29 个插件，全部落在 `requires_kore` 区间内 |
| `bash scripts/docs-check.sh` | 0 | 5 pass, 1 warn, 0 fail（268 份文档元信息合规、2214 条相对链接全可达） |
| `bash scripts/secret-check.sh` | 0 | 0 FAIL / 56 处匹配（占位与 grep 正则合规，5 WARN 不阻断） |

### 1.4 三端 main 推送与 sha 核对（`origin → github → gitee`）

| 端 | 推送前 | 推送命令退出码 | `ls-remote refs/heads/main` | 与本地 HEAD 一致 |
| --- | --- | --- | --- | --- |
| origin（Gitea） | `fc623c6` | 0 | `2631219d40f69d7b4ff4a99ce349ec4bf96ee641` | ✓ |
| github | `01275ad` | 0 | `2631219d40f69d7b4ff4a99ce349ec4bf96ee641` | ✓ |
| gitee | `fc623c6` | 0 | `2631219d40f69d7b4ff4a99ce349ec4bf96ee641` | ✓ |

tag `v0.2.0` 未推/未改：annotated tag 对象仍 `a166142ab66eca58156d4b03438a76251be06a8f`，peeled 仍 `b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9`（origin / github / gitee 三端一致）。

## 2. kore-plugins 仓

### 2.1 只读分析（合并前）

```
$ GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' \
    fetch https://github.com/kore-pl/kore-plugins.git main
FETCH_EXIT=0 → FETCH_HEAD=2eeceb0c4ec227bcf29b133c478a81cc0ab92ea8
$ git log -1 --format='%h %ai %s' FETCH_HEAD
2eeceb0 2026-12-08 11:56:06 +0800 fix(presets): 同步 13 处预设固定版本到索引实际版本
$ git log -1 --format='%h %ai %s' HEAD
86043f5 2026-12-24 10:54:47 +0800 [agent:sync-index] chore(index): 收录 29 个 v0.2.0 兼容插件版本并重签市场页
$ git merge-base HEAD FETCH_HEAD
（无输出，EXIT=1，无共同祖先）
$ git rev-list --count FETCH_HEAD
21
$ git diff --stat HEAD FETCH_HEAD | tail
 11 files changed, 187 insertions(+), 307 deletions(-)
```

- 两棵树文件清单完全一致（49 个文件）；GitHub 侧是 **2026-12-08 的旧索引历史**（21 个提交，同一批索引变更重复 4 次），27 个插件版本**全部严格旧于**本地 HEAD（如 `app-deploy 0.4.3` vs 本地 `0.4.4`、`site 0.11.1` vs `0.12.2`、`waf 0.9.0` vs `0.9.1`），无本地缺失的新内容。
- 判定：可合并（仅合并历史，不合并内容）；冲突全量以本地已重签索引树为准，保证 `index/plugins.json` / `.sig` / `market/plugins.js` / `presets/*.json` 与本地 HEAD 逐字一致，不破坏已签索引。

### 2.2 合并、冲突清单与浅克隆处置

```
$ git update-ref refs/remotes/github/main FETCH_HEAD  # 本地远端跟踪引用对齐实际抓取 sha
$ git merge --no-edit --allow-unrelated-histories github/main
MERGE_EXIT=1（11 个添加/添加冲突）
```

11 处冲突路径：`index/plugins.json`、`index/plugins.json.sig`（二进制）、`index/versions.lock.json`、`market/plugins.js`、`presets/db-only.json`、`presets/dev.json`、`presets/full.json`、`presets/gateway.json`、`presets/security.json`、`presets/web-lite.json`、`presets/web-pro.json`。

解决依据：`git checkout HEAD -- <上述 11 个路径>` —— 以本地 2026-12-24 已重签的 v0.2.0 兼容索引树为准，逐字保留签名、市场页与预设。核对 `git write-tree == HEAD^{tree} = 302454008d5f84606be7cb373e1bd7ab15ab0ded`，内容与签名零变动、无回退。

```
$ git commit --no-edit -m '[agent:merge-github] chore(merge): 合并 github/main 旧索引历史（以本地已重签索引树为准，内容逐字不变）'
[main 7ce1e27] ...
$ git log --oneline --parents -1
7ce1e27 86043f5 2eeceb0 ...
```

**浅克隆障碍与处置**：首次 `git push origin main` 被拒 `! [remote rejected] main -> main (shallow update not allowed)`，EXIT=1；根因本地仓 `.git/shallow` 存在 2026-12-07 浅边界 `d2ee1fb5365ab33db4e5ad8dfd9cd876cfd79bcc`，合并后的 GitHub 侧祖先链触及该边界。按只读 fetch 补完整历史：`GIT_TERMINAL_PROMPT=0 timeout 600 git -c credential.helper='!gh auth git-credential' fetch --unshallow https://github.com/kore-pl/kore-plugins.git`（EXIT=0，`is-shallow-repository=false`，`.git/shallow` 消失，合并提交 sha `7ce1e27` 不变），随后三端推送成功。未做 force/rebase/amend/reset。

### 2.3 门禁结果

```
$ bash scripts/validate-index.sh
[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（27 条）
[OK] 版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 27 条）
[OK] 预设引用可解析（占位/已校验 53 条引用）
[OK] market/plugins.js 与索引逐字节一致（27 个插件）
[OK] ed25519 签名验证通过（内置公钥）
[OK] 索引校验全部通过
VALIDATE_EXIT=0
```

### 2.4 三端 main 推送与 sha 核对（`origin → github → gitee`）

| 端 | 推送前 | 推送命令退出码 | `ls-remote refs/heads/main` | 与本地 HEAD 一致 |
| --- | --- | --- | --- | --- |
| origin（Gitea） | `86043f5` | 0（首次因 shallow 被拒，unshallow 后成功） | `7ce1e2744a464b09f8e0132c3434ea932a95f73c` | ✓ |
| github | `2eeceb0` | 0 | `7ce1e2744a464b09f8e0132c3434ea932a95f73c` | ✓ |
| gitee | `86043f5` | 0 | `7ce1e2744a464b09f8e0132c3434ea932a95f73c` | ✓ |

## 3. 纪律与边界核对

- 全程 **无** force push / rebase / amend / reset / `git add .`；未改任何源码文件、未改仓库或全局配置（只用 `-c` / 环境变量单次覆盖）、未打印凭据、未碰运行态、未建 Release、未推或改任何 tag、未碰面板两仓。
- 两仓合并前已有的未提交/未跟踪改动（kore：`.agents/LOG/DECISIONS.md`、`push-report.md`、`dist/kore-0.1.11.tar.gz*` 删除等；kore-plugins：`.tmp-validate-out.txt`、`dist/`）均保持原状，未进入合并提交与推送；本报告不提交，由 lead 统一提交。
