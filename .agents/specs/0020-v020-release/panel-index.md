> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 面板仓正式发版

# 0020 · v0.2.0 面板仓索引收录与三端推送报告（panel-index）

> 执行者: `panel-index` · 执行时间: 2026-12-24 13:07–13:15 CST
> 依据: `PUSH_RULES.md`、`create-panel-repos.md`、`batch4.md`、`kore/.agents/specs/0018-frontend-solidjs/push-report.md`、`kore-plugins/scripts/{build-market,sign-index,validate-index}.sh`
> 写域: 仅 `kore-plugins` 仓库文件、commit、三端 `main` 推送 + 本报告。未改源码、未动 tag、未改 git 配置、未碰运行态；本报告未提交到 `kore` 主仓（由 lead 统一提交）。

## 1. 索引新增条目（`index/plugins.json`，按 id 顺序追加，共 27 → 29 条）

字段严格按现有 12 键；`id` / `name` / `version` / `depth_level` / `lifecycle` / `requires_kore` / `depends_on` / `conflicts` / `scenario_tags` 取自各仓 `info.json`，`size_bytes`（release 资产实测包体）/ `sha256` / `download_url` 取自 `batch4.md` 与 `create-panel-repos.md` 实测值。

| 字段 | panel-desktop | panel-web |
| --- | --- | --- |
| id | `panel-desktop` | `panel-web` |
| name | 桌面管理面板 | Web 管理面板 |
| version | `0.1.1` | `0.1.1` |
| depth_level | `production` | `production` |
| lifecycle | `lazy` | `lazy` |
| size_bytes | `1483213` | `2210878` |
| sha256 | `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67` | `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220` |
| download_url | `https://github.com/kore-pl/kore-plugin-panel-desktop/releases/download/v0.1.1/panel-desktop-0.1.1.tar.gz` | `https://github.com/kore-pl/kore-plugin-panel-web/releases/download/v0.1.1/panel-web-0.1.1.tar.gz` |
| requires_kore | `>=0.1.20 <0.3.0` | `>=0.1.20 <0.3.0` |
| depends_on | `[]` | `[]` |
| conflicts | `[]` | `[]` |
| scenario_tags | `["ops"]` | `["ops"]` |

> `info.json.size_bytes` 自指估算值为 `1483215` / `2210879`，与实测包体差 2 / 1 字节；按 `validate-index.sh` 头部口径以 release 资产实测值为权威，索引采用实测 `1483213` / `2210878`。

## 2. 版本账本与预设

- `index/versions.lock.json` 仅追加两条，未改历史：
  - `panel-desktop`: `0.1.1` → `ad9e06171d83c39d908d120811ddcec2e2f8e6b28db85e29ead135b2007fde67`
  - `panel-web`: `0.1.1` → `c9f7ee7f938f1a3a78eab876cbfcd9a4d20bc26cc00dc8271d01f2755697c220`
- `presets/*.json` 未改；`grep -n "panel-" presets/*.json` 零命中（两面板仓为可选面板，不进场景预设）；校验输出确认 53 条预设引用全部可解析。

## 3. 构建 / 签名 / 校验输出（命令 + 退出码）

```
$ bash scripts/build-market.sh
[OK] 生成 .../market/plugins.js：29 个插件（4554 字节），六字段齐全、无外链
[OK] 静态市场数据构建完成
EXIT=0

$ bash scripts/sign-index.sh        # 默认长期密钥，未 --generate，未打印私钥
[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）：.../index/plugins.json → .../index/plugins.json.sig
EXIT=0

$ bash scripts/validate-index.sh    # 正例
[INFO] 签名校验：开启（ed25519 全量验签）
[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（29 条）
[OK] 版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 29 条）
[OK] 预设引用可解析（占位/已校验 53 条引用）
[OK] market/plugins.js 与索引逐字节一致（29 个插件）
[OK] ed25519 签名验证通过（内置公钥）
[OK] 索引校验全部通过
EXIT=0

# 篡改反例：同步改 plugins.json 与 versions.lock.json 中 panel-web 的 sha256 末位，
# 令 schema / 账本 / 预设 / market 均通过，专测 ed25519 fail-closed
$ bash scripts/validate-index.sh    # 反例
[FAIL] ed25519 签名验证失败（索引被篡改或签名不匹配）
EXIT=1

# 按字节还原两个 JSON 后复跑
$ bash scripts/validate-index.sh    # 还原后正例
[OK] schema / 必填字段 / id 唯一 / sha256 格式通过（29 条）
[OK] 版本单调递增 / 同 id@version 唯一 sha 校验通过（基线 29 条）
[OK] 预设引用可解析（占位/已校验 53 条引用）
[OK] market/plugins.js 与索引逐字节一致（29 个插件）
[OK] ed25519 签名验证通过（内置公钥）
[OK] 索引校验全部通过
EXIT=0
```

## 4. 精确 pathspec commit 与三端 main 推送

```
$ git commit -s -m "[agent:panel-index] chore(index): 收录 panel-web 0.1.1 与 panel-desktop 0.1.1 并重签市场页" \
    -- index/plugins.json index/versions.lock.json index/plugins.json.sig market/plugins.js
[main 1b5b775] ...  4 files changed, 45 insertions(+), 1 deletion(-)
```

推送前本地 HEAD 与三端 `refs/heads/main` 均为 `7ce1e2744a464b09f8e0132c3434ea932a95f73c`（无分叉，fast-forward）。顺序严格按 `PUSH_RULES.md`：**origin（Gitea，权威源）→ github → gitee**，逐端 `git ls-remote` 核对。

| 端 | 推送方式（凭据不打印、不改配置） | push exit | 远端 `refs/heads/main` == 本地 HEAD |
| --- | --- | --- | --- |
| origin（Gitea） | `/tmp` 临时凭证副本 + 环境变量覆盖 helper，`git push origin main:main` | 0（`7ce1e27..1b5b775`） | `1b5b775cbb6f871e462248106fd242f7a52c0d9a` ✓ |
| github | `-c credential.helper='!gh auth git-credential'` + HTTPS | 0（`7ce1e27..1b5b775`） | `1b5b775cbb6f871e462248106fd242f7a52c0d9a` ✓ |
| gitee | `-c credential.helper= -c 'credential.helper=!/home/pt/.local/bin/git-credential-secrets'` + HTTPS，900s 超时 | 0（`7ce1e27..1b5b775`） | `1b5b775cbb6f871e462248106fd242f7a52c0d9a` ✓ |

- 本地 HEAD：`1b5b775cbb6f871e462248106fd242f7a52c0d9a`；`git status --short` 仅余任务前已有的未跟踪 `.tmp-validate-out.txt` / `dist/`，未进入提交或推送。
- 纪律复核：未 force push、未 `--all` / `--tags`、未 rebase / amend / reset、未 `git add .`、未打印凭据或私钥、未改任何 git 配置、未动 tag、未碰 `.kore-local*` / 8787 / `bin/kored` 运行态。

## 5. 未验证项

- 本轮未重新下载 `download_url` 校验 HTTP 200 与包体 sha256：由 `create-panel-repos.md` §3 已复核 GitHub 与 Gitea 两端下载 200 + sha256 一致；Gitee Release 资产下载在该报告中为 403 WAF（已记为 WARN，未解决）。
- 未运行 `kore` 主仓的 `make store-check` / `make presets-check` / `make market-check`（不属本任务写域，且项目规约要求验证在 VM 内执行；`validate-index.sh` 已覆盖 schema / 账本 / 预设引用 / market 逐字节 / ed25519 五项）。
- 未验证运行中主实例（8787）商店页对新收录两面板的展示（按 G-29 不动运行态）。
