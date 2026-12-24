> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全链发布
# kore v0.2.0 全链发布 · push-p2 执行报告（批次 4–6，14 仓）

> 执行者：`push-p2` · 时间：2026-12-24 11:01–11:16 CST
> 依据：`PUSH_RULES.md`、`push-report.md`、`kore/AGENTS.md` §3/§6、`batch4.md`/`batch5.md`/`batch6.md`
> 写域：14 仓远端 push/tag/release + 缺失 dist 补齐 + 本报告及 `0018-frontend-solidjs/push-report.md` 追加
> 边界：未 commit、未改源码/git 配置/运行态；未 force、未 `--all` / `--tags`、未 rebase；不打印凭据。
> 证据：[`evidence/ubuntu-noble/repack/`](evidence/ubuntu-noble/repack/)（VM 复现打包）、[`evidence/push-p2/`](evidence/push-p2/)（逐仓三端推送与 Release 日志）

## 0. 结论

**12/14 仓三端推送 + GitHub Release 全绿**；`panel-desktop` / `panel-web` 2 仓失败——三端均无对应远端仓库（`Repository not found` / `404 not found`，与 `kore/AGENTS.md`「2 个本地面板仓，未进索引 / 未发版」一致），按「失败即停该仓并记录错误原文，继续下一仓」如实记录，未擅自创建远端仓。

- 5 仓缺失 dist 已按 `PUSH_RULES.md` 第 2 步在临时 VM `kore-v020-repack` 内用 `git archive v<ver>` 干净树 + `make dist` 复现，sha256 与 `batch4.md` 逐字一致后回拷宿主 `dist/`（未 `git add`），VM 用后已 `destroy` + `undefine --remove-all-storage`。
- 4 仓（`ssl` / `sysconfig` / `terminal` / `waf`）本地已有匹配 tar.gz 但缺 `.sha256` 伴随文件，按 `sha256sum` 补齐后用于 Release 挂资产。
- 12 仓三端 `refs/heads/<b>`、`refs/tags/v<ver>`、`refs/tags/v<ver>^{}` 均等于本地 HEAD / tag 对象 / peeled sha；GitHub Release 两资产 HTTP 200 且下载包 sha256 与本地 dist 一致。
- Gitea / Gitee Release：跳过（`GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均未设置，按第 7 步不硬造凭据）。
- `kore-plugin-service` 的他人未跟踪文件 `zeroparam_test.go` 未提交、未删除，收尾仍为 `?? zeroparam_test.go`。

## 1. 临时 VM 复现打包（5 仓）

VM：`kore-v020-repack`，Ubuntu 24.04.5 LTS（Noble，base `/mnt/data/vm/kore-evidence/noble.img` overlay）、4 vCPU / 4 GiB、IP `192.168.122.68`；工具链 Go `go1.26.8`（从宿主 `/usr/lib/go-1.26` 解引用拷贝，含 stdlib）、Node `v24.21.0` + pnpm `12.26.0`（供 `panel-web` 的 `web-build`）、GNU Make `4.3`、gcc `13.3.0`；`GOPROXY=https://goproxy.cn,direct`、`GOWORK=off`。

对每仓在宿主 `git archive v<ver>` 生成干净树 tarball → scp 入 VM → `make dist` → `sha256sum` 与 `batch4.md` 比对 → 回拷 `dist/<id>-<ver>.tar.gz` 与 `.sha256`。插曲：首次从宿主拷 Go 时 Debian 符号链接（`src -> ../../share/go-1.26/src`）未解引用导致 `package bytes is not in std`，改用 `tar -czh` 解引用后 `go version go1.26.8 linux/amd64` 与打包全绿。

| 仓库 | tag | VM `make dist` sha256 | 与 `batch4.md` 一致 | 回拷宿主 |
| --- | --- | --- | --- | --- |
| panel-desktop | v0.1.1 | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | ✓ | ✓ |
| panel-web | v0.1.1 | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` | ✓ | ✓ |
| process | v0.3.2 | `4f72fd2d4c62b72e3e44074f68abaf13412b4a2f0a2e36927925972b9d0ad3cc` | ✓ | ✓ |
| redis | v0.8.1 | `9dbb797b59670c241df4b52ff6627bcd01d9cf0a469d4f160d73a33700ee560d` | ✓ | ✓ |
| runtime-node | v0.4.3 | `ef0f69cbe83d1c4ae91d5f9b9e6951de8af23992a2d1aac76d7368733778ce04` | ✓ | ✓ |

VM 清理：`virsh destroy kore-v020-repack` exit 0、`virsh undefine kore-v020-repack --remove-all-storage` exit 0（已删除 `vda` qcow2 与 `hda` seed.iso），临时 tarball/seed/Go 包已删除，`virsh list --all` 仅余 `tiny10-live`、`win11-live`。

## 2. 14 仓结果表

> 三端列记 `origin`（Gitea）/ `github` / `gitee` 推送与 `ls-remote` 复核：每端 `refs/heads/<b>` == 本地 HEAD、`refs/tags/v<ver>` == tag 对象、`^{}` == peeled。Release 列记 GitHub Release 两资产与下载 sha 复核。

| # | 仓库 | 版本 / tag | 分支 | HEAD == peeled | tag 对象 | origin | github | gitee | GitHub Release | dist sha256 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | kore-plugin-panel-desktop | 0.1.1 / v0.1.1 | main | `ad9977ca3b0997bcc5c33d53a87d194f1f15ab71` | `8a491986649c636232bcc519a67bcea3782806b5` | ✗ 404 | ✗ 404 | ✗ 404 | ✗ 未建 | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | **失败**（远端仓不存在） |
| 2 | kore-plugin-panel-web | 0.1.1 / v0.1.1 | main | `c26827204dabbae35eaf145775a3b49e4f76766c` | `2fce0af743c27d402ed1ed10faac4e3900089246` | ✗ 404 | ✗ 404 | ✗ 404 | ✗ 未建 | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` | **失败**（远端仓不存在） |
| 3 | kore-plugin-process | 0.3.2 / v0.3.2 | develop | `1ce7c995427fef3a85a8e6ee8003c9eb25efa44e` | `7be8905dc0fd0449027539bb4f5d59e3272ce8dc` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `4f72fd2d4c62b72e3e44074f68abaf13412b4a2f0a2e36927925972b9d0ad3cc` | 成功 |
| 4 | kore-plugin-redis | 0.8.1 / v0.8.1 | develop | `00e11f300ef7f69b7dd2ab048050fbd9e22d7a02` | `424f9b076c194c79904f6c0ca6d944cd31acdea6` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `9dbb797b59670c241df4b52ff6627bcd01d9cf0a469d4f160d73a33700ee560d` | 成功 |
| 5 | kore-plugin-runtime-node | 0.4.3 / v0.4.3 | develop | `5e281e670aadee634b572ce6b30e8e9bc3c96736` | `3ff2a2087d41eadf02b093519f4ad436d9132c04` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `ef0f69cbe83d1c4ae91d5f9b9e6951de8af23992a2d1aac76d7368733778ce04` | 成功 |
| 6 | kore-plugin-runtime-php | 0.4.1 / v0.4.1 | develop | `719e58734340e68cb027c25b8227922083d4e8c5` | `3a43ac5c04ba4bbebe3ba8d10f5a8474c1842e74` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `0b9d185ab40caec72f50ac37e0ccaa7bfd748be02fea4590fef30ce88f7da600` | 成功 |
| 7 | kore-plugin-runtime-python | 0.5.2 / v0.5.2 | main | `82398a431f62e4656c493ab1f8da1cd09308fcdf` | `fe77d54e8c2030ac0e8f8a63231bd02e3de154f9` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `934bec908c49dcebd10ddca33b5a98fe3ecd1f3b01c735e788e98024ae5b0326` | 成功 |
| 8 | kore-plugin-service | 0.2.3 / v0.2.3 | master | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `7e0f1711c155b0ca9fab9fbec9946be0d81c732c` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `e085a42803cd5a0772906de3b94577f7998f5333674e191aeab0a05554142962` | 成功 |
| 9 | kore-plugin-site | 0.12.2 / v0.12.2 | develop | `c3e8288ac9be488203e3c8ae32ddf1957e9fbb2b` | `f7e11e9dc6dc844647d2f6f6bda3394a0dd282eb` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `d4fa835dbaf08c5ad4a42fa06e69524cfb5c1cacdb6c4fe706b7f2d628665ad8` | 成功 |
| 10 | kore-plugin-ssh-guard | 0.7.1 / v0.7.1 | develop | `6bf5593bd5914fe6e7f3c8b5b21fbcbc5d349744` | `2c34f7f3cddad4dab0ef9803427e0c040b52ba1d` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `10636bb4836e433d7330e0a311bd15a6b4b2a73d361f0cfc973fa39b9a59a693` | 成功 |
| 11 | kore-plugin-ssl | 0.9.1 / v0.9.1 | develop | `3603f043d5c1bf6150d12fa0b46f197db04b271e` | `e8faa0ed3c35e6eb3f6c4113006ce0f3997ea8ef` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `5bf723e4b8e30582a5a0f786418358c4199786c10645d3cfdd3b729421871ac3` | 成功 |
| 12 | kore-plugin-sysconfig | 0.3.2 / v0.3.2 | master | `721e883c8527885715e1eec55c3e0862cc73efa0` | `921cd847662ff3e4f36a27da2a7355bb4297be8f` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `1e1103a1961804fa9a9e2cd69c57d773f48f7628419835d4eff3aafa85b70aea` | 成功 |
| 13 | kore-plugin-terminal | 0.2.4 / v0.2.4 | develop | `672be69eca9f5759e2af57e34221ffce8c256ecf` | `9071f0b4e48cabe134494bc80c440536b962b9d5` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `56621860064fe016abe977968c5d7535d518b4bbc298bb85f8b75bbc29553fd0` | 成功 |
| 14 | kore-plugin-waf | 0.9.1 / v0.9.1 | develop | `2963e9758419bbeffb32f014f34d41e4d9e151c1` | `607333b0aa9e990a21884c5127e78ec49f07ed1a` | ✓ | ✓ | ✓ | ✓ 2 资产 200/sha 匹配 | `60cc75616f88f3a85f060b74c4357f8b1279ff9b36a5a005bc141fc47f2c3e7f` | 成功 |

## 3. 关键命令与退出码

三端推送（以 `process` 为例，详见 `evidence/push-p2/<id>.log`）：

```
# origin（Gitea，权威源先行）；/tmp 临时凭证副本同命令内创建/600/删除
$ cp ~/.git-credentials /tmp/kc-git-credentials-p2 && chmod 600 /tmp/kc-git-credentials-p2
$ GIT_TERMINAL_PROMPT=0 GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=credential.helper GIT_CONFIG_VALUE_0= \
    GIT_CONFIG_KEY_1=credential.helper GIT_CONFIG_VALUE_1='store --file=/tmp/kc-git-credentials-p2' \
    git push https://gitea.iouf.cn/kore-pl/kore-plugin-process.git HEAD:develop refs/tags/v0.3.2
  1907e91..1ce7c99  HEAD -> develop
 * [new tag]         v0.3.2 -> v0.3.2
ORIGIN_PUSH_EXIT=0

# github
$ GIT_TERMINAL_PROMPT=0 git -c credential.helper='!gh auth git-credential' \
    push https://github.com/kore-pl/kore-plugin-process.git HEAD:develop refs/tags/v0.3.2
GH_PUSH_EXIT=0

# gitee
$ GIT_TERMINAL_PROMPT=0 git -c credential.helper= \
    -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets' \
    push https://gitee.com/pengtang1024/kore-plugin-process.git HEAD:develop refs/tags/v0.3.2
GITEE_PUSH_EXIT=0

# GitHub Release
$ gh release create v0.3.2 dist/process-0.3.2.tar.gz dist/process-0.3.2.tar.gz.sha256 \
    --repo kore-pl/kore-plugin-process --title "process 0.3.2" \
    --notes "kore v0.2.0 兼容更新：requires_kore 上界抬至 <0.3.0"
GH_RELEASE_EXIT=0
```

所有 12 仓的 `ORIGIN_PUSH_EXIT` / `GH_PUSH_EXIT` / `GITEE_PUSH_EXIT` / `GH_RELEASE_EXIT` / `GH_VIEW_EXIT` 均为 0；两资产下载 HTTP 200 且 `sha256sum` 与本地 dist 逐字一致。

## 4. 失败项原文与遗留

1. `panel-desktop` / `panel-web`：两仓本地无配置 remote，三端仓库均不存在，错误原文：
   - Gitea：`remote: Repository not found` / `fatal: 仓库 'https://gitea.iouf.cn/kore-pl/kore-plugin-panel-desktop.git/' 未找到`（EXIT=128）；`panel-web` 同。
   - GitHub：`remote: Repository not found.` / `fatal: 仓库 'https://github.com/kore-pl/kore-plugin-panel-desktop.git/' 未找到`（EXIT=128）；`panel-web` 同。
   - Gitee：`remote: [session-54474bbf] 404 not found!` / `fatal: 仓库 'https://gitee.com/pengtang1024/kore-plugin-panel-desktop.git/' 未找到`（EXIT=128）；`panel-web` 同。
   - 两仓已补齐 dist（`ad9e0617…` / `c9f7ee7f…`，与 `batch4.md` 一致）；需 lead 决定是否建仓后再推 tag 与 Release。
2. Gitea / Gitee Release 未创建：`GITEA_TOKEN` / `GITEA_ACCESS_TOKEN` / `GITEE_TOKEN` / `GITEE_ACCESS_TOKEN` 均未设置（同 `push-core.md` §5）。
3. 本报告追加内容未提交（由 lead 统一提交）。
