# release-ext · release.sh 四插件扩展 + 真实发布回读验收

> 执行者：`release-ext`（发布侧 worker） · 时间 2026-12-01 23:00–23:30 +08
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 写域：`kore/scripts/release.sh`、`kore/docs/RELEASE.md`、`kore-plugins/index/{plugins.json,versions.lock.json,plugins.json.sig}`、`kore-plugins/market/plugins.js`、`kore/.agents/verify/release-ext.md`
> 纪律：无 force-push、无 reset / rebase / amend、无改写既有 tag；Git tag 全部 annotated 并钉住本地 HEAD sha；索引最后推；失败如实记录。

## 0. 目标与结论

把 `scripts/release.sh` 的 target 集从 13（kore + 11 插件 + index）扩到 **17（kore + 15 插件 + index）**，新增 `monitor` / `ssl` / `backup` / `network`，并完成真实发布与回读验证。

一句话结论：**4 个插件全部发布成功，三端 tag peeled 全一致，GitHub release asset digest 与本地 dist 逐字一致，4 条 download_url HTTP HEAD 与 GET 实测均 200 且字节数/sha 与本地 dist 一致；network 0.1.0 已收录索引并三端推送。全量 dry-run 因先于本轮已存在的 kore v0.1.15 tag 冲突 exit 1（原脚本同样失败，非本轮改动引入）；4 插件分段 dry-run exit 0。**

## 1. target 扩展（`scripts/release.sh`）

| 改动 | 位置 | 内容 |
| --- | --- | --- |
| 头部注释 | L4–L9 | 描述更新为 15 插件 / 17 target；canonical 顺序改为 `kore → site → waf → dns → ssh-guard → monitor → ssl → backup → network → container → ... → index` |
| `TARGETS_ALL` | L34 | 原 13 项扩到 17 项，插入 `monitor ssl backup network` 于 `ssh-guard` 与 `container` 之间 |
| 选择顺序注释 | L144–L146 | 同步 canonical 顺序 |
| `--only` 合法值校验 | L152–L153 | 合法值列表与错误文案同步加入 4 个新 id |

- `repo_of` / `ghrepo_of` / `derive_version` 无需改：现有 `*` 分支已按 `kore-plugin-<id>`、`kore-pl/kore-plugin-<id>`、`info.json.version` 自动解析，4 个新 id 直接命中通用分支。
- 默认 `--dry-run` 零写入保持不变：所有写操作仍只在 `act()` / `act_soft()` 的 `REAL=1` 分支执行。
- `bash -n scripts/release.sh` → exit 0。

## 2. dry-run 验证

### 2.1 分段（4 target）→ exit 0

```bash
cd kore
bash scripts/release.sh --dry-run --only=monitor,ssl,backup,network
```

- exit 0；预检 28 项通过；规划 40 条命令；**0 个写操作**。
- 7 段预检全过：4 仓 tracked 干净、HEAD/分支记录正确；索引验签 6 项；4 仓 dist sha+size 与索引逐字一致；`12` 个 URL 预检（4 仓 × 3 端）全过；GitHub release 状态均为不存在。

| target | version | tag | HEAD | mode |
| --- | --- | --- | --- | --- |
| monitor | 0.7.0 | v0.7.0 | ce0f916a | tag+push+release |
| ssl | 0.9.0 | v0.9.0 | 9bca332c | tag+push+release |
| backup | 0.7.0 | v0.7.0 | 6a200863 | tag+push+release |
| network | 0.1.0 | v0.1.0 | 9106e9c7 | tag+push+release |

### 2.2 全量（17 target）→ exit 1（先于本轮已存在的阻塞）

```bash
bash scripts/release.sh --dry-run
```

- exit 1，失败点：`[FAIL] kore 本地已存在 tag v0.1.15（不改写历史 tag；请 bump 版本）`。
- 失败前 35 个 `[ OK ]`（工具链 / 17 仓目录 / 16 代码仓 tracked+HEAD / 索引验签 6 项 / 12 插件 dist 与索引一致 / 4 插件 URL 预检）。
- **归因证据**：把 `HEAD:scripts/release.sh` 原样复制为 `scripts/.release-orig-tmp.sh` 用同路径跑全量 dry-run，同样在 `kore v0.1.15` 处 exit 1（临时文件已删除）。事实：`kore/Makefile VERSION=0.1.15`，本地与 gitea/github/gitee 三端均已存在 `refs/tags/v0.1.15`（peeled `22d1f109`），而本轮写域不含 `kore/Makefile` / 不包含 kore 版本 bump，**按不改写既有 tag 纪律不绕过**。
- 若后续需要全量 dry-run exit 0，须先由 kore 版本负责人 bump VERSION（如 0.1.16）并同步 dist / release notes；不在本轮写域内。

## 3. dist 实测（sha 仅作线索，全部自行重算）

| 插件 | 版本 | stat 字节数 | sha256（实测） | sidecar |
| --- | --- | --- | --- | --- |
| monitor | 0.7.0 | 2,860,912 | `bbcc42e3340bfd4d59f3e38a2b8138edfa1b90087ae35f895cdfb4f569809278` | 逐字一致 |
| ssl | 0.9.0 | 3,243,662 | `bce3afa77bc925f1b0e3d725acae65f45f5df87236b98e3858066b9d2ff0a4c4` | 逐字一致 |
| backup | 0.7.0 | 3,080,052 | `d0d74076cfda4f5ab95c85d344e8ee96b9aff9ee5723caee611f9f8fe3ab4d8d` | 逐字一致 |
| network | 0.1.0 | 1,569,964 | `f0cf8fc926bcb342030d8facc7d307790e1cfae3ffffefcf91e67c4db69a4bf1` | 逐字一致 |

四个包内 `info.json` 版本、内容与所在仓 HEAD 树逐字一致（network 首次发布仓 HEAD=9106e9c7）。

## 4. network 仓首次发布前置

- network 仓原先无任何 remote；三端目标仓库均不存在（`git ls-remote` / `gh repo view` 均报 not found）。
- 创建远端：Gitea `POST /api/v1/org/kore-pl/repos` HTTP 201（`kore-pl/kore-plugin-network`）；GitHub `gh repo create kore-pl/kore-plugin-network --public` exit 0；Gitee `POST /api/v5/user/repos` HTTP 201（`pengtang1024/kore-plugin-network`）。凭据只从 `~/.git-credentials` 读取，日志未打印明文。
- `git remote add origin/github/gitee` 后三端 `git ls-remote` 均 exit 0。
- 按其它插件仓一致口径配置本地 `tag.gpgsign=true` / `gpg.format=ssh` / `user.signingkey=<现有 ED25519 公钥>`（只写 `.git/config`，不改 tracked 文件）。

## 5. 真实执行

```bash
bash scripts/release.sh --yes --only=monitor,ssl,backup,network \
  --version=0.7.0,0.9.0,0.7.0,0.1.0
```

- **exit 0**；预检 40 项通过；执行 40 条命令。
- 每仓序列：annotated tag（显式钉 HEAD sha，`cat-file -t` = `tag`）→ `origin` 先推（失败即中止）→ `github` / `gitee` 镜像推 → `git ls-remote <origin> refs/tags/v<ver>^{}` 回读 → `gh release create --verify-tag` 挂 `tar.gz` + `.sha256` → `gh release view` 回读 URL/digest → 打印 Gitee 补建引用（脚本按既有口径不代跑）。
- 未使用 force-push；未改写任何既有 tag；未 amend。

## 6. 三端 tag peeled 回读

期望值 = 各仓本地 `git rev-parse v<ver>^{}`；逐端 `git ls-remote <remote> "refs/tags/v<ver>^{}"`。

| 插件 | tag | 期望 peeled | origin (Gitea 权威) | github | gitee |
| --- | --- | --- | --- | --- | --- |
| monitor | v0.7.0 | `ce0f916a…` | ✅ `ce0f916a…` | ✅ `ce0f916a…` | ✅ `ce0f916a…` |
| ssl | v0.9.0 | `9bca332c…` | ✅ `9bca332c…` | ✅ `9bca332c…` | ✅ `9bca332c…` |
| backup | v0.7.0 | `6a200863…` | ✅ `6a200863…` | ✅ `6a200863…` | ✅ `6a200863…` |
| network | v0.1.0 | `9106e9c7…` | ✅ `9106e9c7…` | ✅ `9106e9c7…` | ✅ `9106e9c7…` |

（完整 40 位 hex 见 `/tmp/release-real-4.log` 与本仓发布日志；本表为可读性截断显示。）

## 7. GitHub release asset 回读

`gh release view v<ver> -R kore-pl/kore-plugin-<id> --json url,assets` 全部 exit 0。

| 插件 | release URL | asset digest（回读） | 与本地 dist |
| --- | --- | --- | --- |
| monitor | https://github.com/kore-pl/kore-plugin-monitor/releases/tag/v0.7.0 | `sha256:bbcc42e3…` | ✅ 一致 |
| ssl | https://github.com/kore-pl/kore-plugin-ssl/releases/tag/v0.9.0 | `sha256:bce3afa7…` | ✅ 一致 |
| backup | https://github.com/kore-pl/kore-plugin-backup/releases/tag/v0.7.0 | `sha256:d0d74076…` | ✅ 一致 |
| network | https://github.com/kore-pl/kore-plugin-network/releases/tag/v0.1.0 | `sha256:f0cf8fc9…` | ✅ 一致 |

## 8. HTTP 下载实测（本轮 404 问题的直接验证）

### 8.1 HEAD：`curl -sIL <download_url>`

| 插件 | 版本 | download_url | HTTP 状态 | Content-Length | 本地 dist 字节 | 判定 |
| --- | --- | --- | --- | --- | --- | --- |
| monitor | 0.7.0 | https://github.com/kore-pl/kore-plugin-monitor/releases/download/v0.7.0/monitor-0.7.0.tar.gz | 200 | 2,860,912 | 2,860,912 | ✅ 200，无 404 |
| ssl | 0.9.0 | https://github.com/kore-pl/kore-plugin-ssl/releases/download/v0.9.0/ssl-0.9.0.tar.gz | 200 | 3,243,662 | 3,243,662 | ✅ 200，无 404 |
| backup | 0.7.0 | https://github.com/kore-pl/kore-plugin-backup/releases/download/v0.7.0/backup-0.7.0.tar.gz | 200 | 3,080,052 | 3,080,052 | ✅ 200，无 404 |
| network | 0.1.0 | https://github.com/kore-pl/kore-plugin-network/releases/download/v0.1.0/network-0.1.0.tar.gz | 200 | 1,569,964 | 1,569,964 | ✅ 200，无 404 |

四个请求均经 302 → `release-assets.githubusercontent.com` 签名地址；最终码 200，`Content-Length` 与本地 `stat -c%s` 逐字相同。

### 8.2 GET：实际下载并比对 sha256

| 插件 | 版本 | HTTP | 下载字节 | sha256 与本地 dist |
| --- | --- | --- | --- | --- |
| monitor | 0.7.0 | 200 | 2,860,912 | ✅ 一致 |
| ssl | 0.9.0 | 200 | 3,243,662 | ✅ 一致 |
| backup | 0.7.0 | 200 | 3,080,052 | ✅ 一致 |
| network | 0.1.0 | 200 | 1,569,964 | ✅ 一致 |

临时下载目录已删除，工作区无残留。

## 9. 索引收录（network 0.1.0 首次进索引）

- `index/plugins.json`：按现有条目形状插入 `network` entry（插在 `app-deploy` 与 `terminal` 之间），共 25 条；`sha256` / `size_bytes` / `download_url` 与实测 dist 一致。
- `index/versions.lock.json`：新增 `network` 版本历史 `[{version:0.1.0, sha256:f0cf8fc9…}]`。
- 重签：`bash scripts/sign-index.sh` exit 0（公钥常量不变，无需 rebuild/restart）。
- 重建市场页：`bash scripts/build-market.sh` exit 0（25 插件）。

| 门禁 | 命令 | 退出码 |
| --- | --- | --- |
| 索引全量校验 | `bash scripts/validate-index.sh` | 0 |
| 市场页只读比对 | `bash scripts/build-market.sh --check` | 0 |
| 预设校验 | `bash scripts/validate-presets.sh` | 0（8 预设 / 25 插件 / 0 FAIL / 0 WARN） |
| kore 侧预设门禁 | `bash scripts/presets-check.sh`（在 kore 仓） | **1（见 §11 残余）** |
| 文档门禁 | `bash scripts/docs-check.sh`（在 kore 仓） | 0（5 pass / 1 warn / 0 fail） |
| 明文凭据 | `bash scripts/secret-check.sh`（在 kore 仓） | 0（0 FAIL） |

- 索引提交：`4eef69b43da9a748f6cee0e7665f9e1940be4149`（`[agent:release-ext] chore(index): 收录 network 0.1.0…`），只含 4 个指定索引文件，无 `git add .`。
- 推送：`origin` → `github` → `gitee` 顺序，三端均成功；回读 `origin/main == 4eef69b…` ✅。

## 10. 工作树与提交

- **kore 仓**：`scripts/release.sh` + `docs/RELEASE.md` + 本报告；提交见下。全部在写域内。
- **kore-plugins 仓**：索引 4 文件已提交并推送；未跟踪的 `.tmp-validate-out.txt` / `dist/` 是他人/历史基线，未触碰、未提交。
- 4 个插件仓只新增 tag 与远端分支，tracked 工作树未改动（dist 是未跟踪产物）。

## 11. 残余 / 已知阻塞（如实报告，未掩盖）

1. **全量 dry-run exit 1**：`kore v0.1.15` tag 已存在（本轮前既有；原脚本复跑同样失败）；本轮未改 kore 版本号，按不改写 tag 纪律未绕过。4 插件分段 dry-run 与真实执行均 exit 0。
2. **kore `scripts/presets-check.sh` exit 1**（新增 network 进索引后暴露，非本轮写域）：
   - `[FAIL] production 判据②不满足: network: 检测到合成注入但未登记 fault-synthetic-pending.txt`（`FaultKind` / `NewFaultError` 方法级协议码矩阵）
   - `[FAIL] production 判据①不满足: network: tests/boundary/ 四类覆盖缺 资源耗尽`
   - 两项均为 network 仓测试债务（需补真实/登记的故障用例与 boundary 资源耗尽用例），或由 G-20 清单责任人登记 v1.1 债务；本轮写域不含 `kore/scripts/{fault-synthetic,boundary}-pending.txt` 与 `kore-plugin-network/`，**不擅自越界**，留待后续卡处理。
   - 其余 23 个 production 插件判据①② PASS，8 个预设 8 pass / 20 warn / 0 fail 部分不变。
3. **Gitee release 补建**：脚本按既有口径只打印 `scripts/gitee-release-fill.sh --dir <仓> --require-dist` 引用，不代跑（需 `GITEE_TOKEN` 注入）；三端 tag/分支已推，Gitee release 资产未在本轮补建。
4. **network 新仓首次发布**：`master` 分支按仓内现状推送（其它插件仓多为 `develop` / `main`），本轮未新建/改写分支。
