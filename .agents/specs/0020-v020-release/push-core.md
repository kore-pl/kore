> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全链发布
# kore v0.2.0 全链发布 · push-core 执行报告

> 执行者：push-core · 时间：2026-12-24 11:02–11:10 CST
> 依据：`PUSH_RULES.md`、`push-report.md`（含第八批 GitHub 分叉分析）、`kore/AGENTS.md` §3/§6、`docs/RELEASE.md` §2.1/§5
> 边界：未 commit、未改源码、未改 git 配置（只用环境变量 / `-c` 单次覆盖）、未 force、未 `--all` / `--tags`、未碰运行态。

## 1. 关键 sha 基线

| 对象 | sha |
| --- | --- |
| `kore-plugins` 本地 HEAD | `86043f510e54734e391e708b3f8cde7c3ec9d5f3` |
| `kore` 本地 HEAD | `40a5d6480494527e61728f800ccf59bd3d35f0d8` |
| `kore` bump 提交 / `v0.2.0` peeled | `b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9` |
| `kore` annotated tag `v0.2.0` 对象 | `a166142ab66eca58156d4b03438a76251be06a8f`（`git cat-file -t` = `tag`） |
| `kore/dist/kore-0.2.0.tar.gz` sha256 | `63d4446fc595c335ae528382a37ccf2785dda2454540723e6f70eb915169f90f`（5,210,458 B，与 `.sha256` 一致） |

## 2. kore-plugins（索引仓）三端推送

本地 `main` 领先 origin `d400fd8` 1 个提交；索引仓无新 tag，未建 Release。

### 2.1 origin（Gitea）→ 成功

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 \
    GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials' \
    timeout 180 git push origin main
    d400fd8..86043f5  main -> main
PUSH_EXIT=0
$ git ls-remote origin refs/heads/main
86043f510e54734e391e708b3f8cde7c3ec9d5f3	refs/heads/main   # == 本地 HEAD
```

### 2.2 github → 失败（分叉，禁止 force，留待用户决定）

推送前只读探测：`refs/heads/main = 2eeceb0c4ec227bcf29b133c478a81cc0ab92ea8`。
为判定能否 fast-forward，用 `-c credential.helper='!gh auth git-credential'` 将 github main fetch 到临时只读引用 `refs/remotes/github-probe/main`（EXIT=0，核查后已删除该引用）：

- `git merge-base github-probe/main HEAD` → **空，EXIT=1**：两端**无共同祖先（无关历史）**；
- `git rev-list --left-right --count github-probe/main...HEAD` = **`21 152`**（github 独有 21、本地独有 152；本地总提交数 152、github 总提交数 21）；
- github 独有的 21 个提交根为 `d2ee1fb`，内容与本地同主题（`fix(presets)` / `fix(index)` / `chore(index)`），patch-id 交集 0。

推送（一次，未重试，未 force）：

```
$ GIT_TERMINAL_PROMPT=0 timeout 180 git -c credential.helper='!gh auth git-credential' \
    push https://github.com/kore-pl/kore-plugins.git main:main
 ! [rejected]        main -> main (non-fast-forward)
GITHUB_PUSH_EXIT=1
$ git ls-remote https://github.com/kore-pl/kore-plugins.git refs/heads/main
2eeceb0c4ec227bcf29b133c478a81cc0ab92ea8	refs/heads/main   # 未变
```

→ 按「绝不 force push」纪律停止，github 索引仓 main 留待用户决定对齐方式。

### 2.3 gitee → 成功

```
$ GIT_TERMINAL_PROMPT=0 timeout 900 git -c credential.helper= \
    -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore-plugins.git main:main
   fad2c78..86043f5  main -> main
GITEE_PUSH_EXIT=0
$ git ls-remote https://gitee.com/pengtang1024/kore-plugins.git refs/heads/main
86043f510e54734e391e708b3f8cde7c3ec9d5f3	refs/heads/main   # == 本地 HEAD
```

## 3. kore 主仓三端推送

### 3.1 origin（Gitea）main + tag → 成功

```
$ cp ~/.git-credentials /tmp/kc-git-credentials && chmod 600 /tmp/kc-git-credentials
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 ... timeout 600 git push origin main
   0c4f373..40a5d64  main -> main      # MAIN_EXIT=0
$ ... timeout 600 git push origin refs/tags/v0.2.0
 * [new tag]         v0.2.0 -> v0.2.0  # TAG_EXIT=0
$ git ls-remote origin refs/heads/main 'refs/tags/v0.2.0*'
40a5d6480494527e61728f800ccf59bd3d35f0d8	refs/heads/main
a166142ab66eca58156d4b03438a76251be06a8f	refs/tags/v0.2.0
b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9	refs/tags/v0.2.0^{}
```

→ 远端 main == 本地 HEAD；tag 对象与 peeled sha 均与本地一致。

### 3.2 github：只推 tag，不推 main → 成功

按禁令未对 github `main` 执行任何推送；分叉计数（相对本次 HEAD）`25 133`，远端仍为 `01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12`（第八批分析的 25 个独有提交）。

```
$ GIT_TERMINAL_PROMPT=0 timeout 600 git -c credential.helper='!gh auth git-credential' \
    push https://github.com/kore-pl/kore.git refs/tags/v0.2.0
 * [new tag]         v0.2.0 -> v0.2.0
GITHUB_TAG_EXIT=0
$ git ls-remote https://github.com/kore-pl/kore.git refs/heads/main 'refs/tags/v0.2.0*'
01275ada0f9d7a04dcf3ab0a7ecaa0c330da0d12	refs/heads/main          # 未推、未变
a166142ab66eca58156d4b03438a76251be06a8f	refs/tags/v0.2.0
b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9	refs/tags/v0.2.0^{}
```

→ 远端 tag peeled == `b4ad26e`；github main 分叉留待用户决定。

### 3.3 gitee main + tag → 成功

```
$ GIT_TERMINAL_PROMPT=0 timeout 900 git -c credential.helper= \
    -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore.git main:main refs/tags/v0.2.0
   a46994c..40a5d64  main -> main
 * [new tag]         v0.2.0 -> v0.2.0
GITEE_PUSH_EXIT=0
$ git ls-remote https://gitee.com/pengtang1024/kore.git refs/heads/main 'refs/tags/v0.2.0*'
40a5d6480494527e61728f800ccf59bd3d35f0d8	refs/heads/main
a166142ab66eca58156d4b03438a76251be06a8f	refs/tags/v0.2.0
b4ad26ec3d1cb8869355cdc8259d0c323d95bdc9	refs/tags/v0.2.0^{}
```

## 4. GitHub Release v0.2.0 → 成功并复核

首次调用误用相对路径 `kore/dist/...`（cwd 为 `kore/`）报 `no matches found`，未发请求；改为绝对路径后一次成功。

```
$ gh release create v0.2.0 /.../kore/dist/kore-0.2.0.tar.gz /.../kore/dist/kore-0.2.0.tar.gz.sha256 \
    --title "kore v0.2.0" \
    --notes "主壳 SolidJS + Vite + pnpm 重写；双端面板内核契约与资产托管；前端 100 例单测；旧原生 JS 删除。协议 kore.plugin.v1 未变，29 仓 requires_kore 上界同步抬至 <0.3.0。"
https://github.com/kore-pl/kore/releases/tag/v0.2.0
RELEASE_CREATE_EXIT=0
$ gh release view v0.2.0
title: kore v0.2.0 / tag: v0.2.0 / draft: false / prerelease: false
asset: kore-0.2.0.tar.gz
asset: kore-0.2.0.tar.gz.sha256
VIEW_EXIT=0
```

下载链接复核：

| 资产 | HTTP | sha256 |
| --- | --- | --- |
| `https://github.com/kore-pl/kore/releases/download/v0.2.0/kore-0.2.0.tar.gz` | 200 | `63d4446fc595c335ae528382a37ccf2785dda2454540723e6f70eb915169f90f` == 本地 == `.sha256` |
| `kore-0.2.0.tar.gz.sha256` | 200 | 内容 `63d4446f...  kore-0.2.0.tar.gz` |

## 5. 跳过项与待用户决定

- **Gitea / Gitee Release：跳过**。只读检查 `GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均未设置，未硬造凭据。
- **github `kore` main 分叉**：远端 `01275ad` 独有 25 提交（2026-12-06～12-08 并行实现），按第八批分析不 force、不推 main，留待用户裁决（merge 或授权 force）。
- **github `kore-plugins` main 无关历史**：远端 `2eeceb0` 与本地无共同祖先（21 vs 152，patch-id 交集 0），非 fast-forward 被拒，未 force，留待用户裁决。

## 6. 结论

- kore-plugins：origin ✓ / gitee ✓ / github ✗（分叉待决）；无 tag、无 Release。
- kore：origin main+tag ✓ / github tag ✓（main 按禁令未推）/ gitee main+tag ✓；GitHub Release v0.2.0 ✓，资产 HTTP 200 且 sha256 一致。
- 全程未 commit、未改源码、未改配置、未 force、未碰运行态。
