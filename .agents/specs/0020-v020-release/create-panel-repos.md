> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 面板仓建仓授权

# 0020 · v0.2.0 面板仓建仓、推送与 Release 报告（create-panel-repos）

> 执行者: `create-panel-repos` · 执行时间: 2026-12-24 12:57–13:07 CST
> 依据: `PUSH_RULES.md`、`kore/AGENTS.md` §3/§6、[ADR-0081](../../../docs/DECISIONS/0081-panel-ui-contract.md) §3.4/§4、[batch4.md](batch4.md)
> 授权: 用户 2026-12-24 明确「1,创建仓库呗」；写域仅两面板仓远端仓库 / push / tag / Release 与本报告。未碰 `kore-plugins` 索引仓、未改任何本地源码与 git 配置、未碰运行态。

## 1. 远端建仓（三端 × 两仓 = 6 仓）

先探测存在性（Gitea `GET /api/v1/repos/kore-pl/<name>`、Gitee `GET /api/v5/repos/pengtang1024/<name>`、`gh repo view`），6 仓均 404 / 不存在后创建；均 public、git、auto_init=false、中文描述。

| 仓库 | Gitea（权威源） | GitHub | Gitee | 描述 |
| --- | --- | --- | --- | --- |
| kore-plugin-panel-web | https://gitea.iouf.cn/kore-pl/kore-plugin-panel-web | https://github.com/kore-pl/kore-plugin-panel-web | https://gitee.com/pengtang1024/kore-plugin-panel-web | kore Web 管理面板插件（ADR-0081，L3 协议插件） |
| kore-plugin-panel-desktop | https://gitea.iouf.cn/kore-pl/kore-plugin-panel-desktop | https://github.com/kore-pl/kore-plugin-panel-desktop | https://gitee.com/pengtang1024/kore-plugin-panel-desktop | kore 桌面管理面板插件（ADR-0081，L3 协议插件） |

- Gitea：`POST /api/v1/orgs/kore-pl/repos` → 201 × 2；凭据从 `git-credential-secrets get`（host=gitea.iouf.cn）仅在内存读取。
- GitHub：`gh repo create kore-pl/<name> --public --confirm` → exit 0 × 2。
- Gitee：`POST /api/v5/user/repos`（`access_token` 走表单体，不进入 URL）→ 201 × 2；凭据从 helper（host=gitee.com）仅在内存读取。

## 2. 推送与分支 / tag sha 核对

顺序严格按 PUSH_RULES.md：**origin（Gitea）先行 → github → gitee**，逐端推 `main:main` 与 `refs/tags/v0.1.1`，未配置或改动任何本地 remote，未 force / `--all` / `--tags` / rebase / amend / reset。每端 `git ls-remote` 均 exit 0。

| 仓库 | 本地 HEAD / 三端 `refs/heads/main` / `refs/tags/v0.1.1^{}` | annotated tag 对象（三端一致） | Gitea | GitHub | Gitee |
| --- | --- | --- | --- | --- | --- |
| kore-plugin-panel-web | `c26827204dabbae35eaf145775a3b49e4f76766c` | `2fce0af743c27d402ed1ed10faac4e3900089246` | 一致（push 0） | 一致（push 0） | 一致（push 0） |
| kore-plugin-panel-desktop | `ad9977ca3b0997bcc5c33d53a87d194f1f15ab71` | `8a491986649c636232bcc519a67bcea3782806b5` | 一致（push 0） | 一致（push 0） | 一致（push 0） |

本地两仓 `git status --short` 均为空；`git rev-parse v0.1.1^{}` == HEAD，与 [batch4.md](batch4.md) §1 commit sha 逐字一致。

## 3. Release 与资产核对

Release 标题 `<id> v0.1.1`，说明「kore v0.2.0 兼容更新：requires_kore 上界抬至 <0.3.0」；每端挂 `dist/<id>-0.1.1.tar.gz` 与 `.sha256` 两资产。

| 仓库 | 资产 | 大小 | sha256（与本地 dist / batch4.md 一致） | GitHub | Gitea | Gitee |
| --- | --- | --- | --- | --- | --- | --- |
| kore-plugin-panel-web | `panel-web-0.1.1.tar.gz` | 2210878 | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` | 200 ✓ | 200 ✓ | 上传 201 / API 可见 / 下载 403 ⚠ |
| kore-plugin-panel-web | `panel-web-0.1.1.tar.gz.sha256` | 89 | `ee7b8870ca622850cf717ab561ea559c04ec0267f4dcf033930e4df93a02897f` | 200 ✓ | 200 ✓ | 上传 201 / API 可见 / 下载 403 ⚠ |
| kore-plugin-panel-desktop | `panel-desktop-0.1.1.tar.gz` | 1483213 | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | 200 ✓ | 200 ✓ | 上传 201 / API 可见 / 下载 403 ⚠ |
| kore-plugin-panel-desktop | `panel-desktop-0.1.1.tar.gz.sha256` | 93 | `1ad05d342de1a17fac4440fcea4c612956cd9873329908198f6b7e62ed2c6c8a` | 200 ✓ | 200 ✓ | 上传 201 / API 可见 / 下载 403 ⚠ |

- **GitHub Release**：`gh release create v0.1.1` exit 0 × 2；`gh release view --json assets,url,tagName` 两资产齐备，asset `digest` 与本地相同；4 个下载链接 `curl` 均 HTTP 200 且下载字节 sha256 == 本地 dist == `.sha256` 索引值 == batch4.md。
  - https://github.com/kore-pl/kore-plugin-panel-web/releases/tag/v0.1.1
  - https://github.com/kore-pl/kore-plugin-panel-desktop/releases/tag/v0.1.1
- **Gitea Release**：`POST /api/v1/repos/kore-pl/<name>/releases` → 201，release id `56505`（web）/ `56506`（desktop）；资产上传 `POST .../releases/<id>/assets?name=...` → 201 × 4；`GET /releases/tags/v0.1.1` 两资产齐备，4 个 `browser_download_url` 均 HTTP 200 且下载 sha256 与本地 dist 一致。
  - https://gitea.iouf.cn/kore-pl/kore-plugin-panel-web/releases/tag/v0.1.1
  - https://gitea.iouf.cn/kore-pl/kore-plugin-panel-desktop/releases/tag/v0.1.1
- **Gitee Release**：`POST /api/v5/repos/pengtang1024/<name>/releases` → 201，release id `1505161`（web）/ `1505162`（desktop）；`POST .../releases/<id>/attach_files` → 201 × 4；`GET /releases/tags/v0.1.1` 确认两上传资产均在 assets 列表（另 Gitee 自动生成 `v0.1.1.zip` / `v0.1.1.tar.gz` 源码归档）。
  - https://gitee.com/pengtang1024/kore-plugin-panel-web/releases/tag/v0.1.1
  - https://gitee.com/pengtang1024/kore-plugin-panel-desktop/releases/tag/v0.1.1

## 4. 失败项与异常

- **WARN（Gitee Release 资产下载复核未通过）**：Gitee 资产已成功上传（HTTP 201）且 API 资产列表可见，但 `https://gitee.com/pengtang1024/<repo>/releases/download/v0.1.1/<asset>` 在本机环境统一返回 `HTTP 403 Forbidden`（响应头 `BDWAF-Request-ID`，页面「您的访问受限 (403)」）；匿名、带 Referer/UA、带 `access_token` 三种方式均 403，非资产缺失。故 Gitee 端 4 个资产的下载字节 sha256 **未验证**，以 Gitea / GitHub 两端复核通过的 sha256 为准。属 Gitee 侧 WAF 访问限制，镜像端告警，不阻塞权威源。
- 过程小偏差：Gitee `GET /api/v5/repos/.../releases/tags/v0.1.1` 对不存在的 release 返回 HTTP 200 + `null`（非 404），探测脚本按非 dict 处理并继续创建；未重复创建 Release。

## 5. 纪律与边界复核

- 凭据仅从 `/home/pt/.local/bin/git-credential-secrets get` 在内存中读取，全程未打印、未写入任何凭据文件、未出现在 URL 或本报告；GitHub 走 `gh auth git-credential`。
- 未 force push、未 `--all` / `--tags`、未 rebase / amend / reset、未改仓库或全局 git 配置、未改本地源码、未碰 `kore-plugins` 索引仓与 `.kore-local*` / 8787 / `bin/kored` 运行态。
- 本报告未提交（由 lead 统一提交）。
