> 状态: 已完成 · 里程碑: M5 · 依据 0021 能力盘点 P1

# 0021 · P1 索引 requires_kore 下界漂移修复 + 重签 + 三端推送（p1-index-drift）

> 执行者：p1-index-drift · 采样/执行时间：2026-12-26 01:12–01:20 +08:00
> 写域：`kore-plugins/index/plugins.json`、`index/plugins.json.sig`、`market/plugins.js`（仅派生重建）、`kore-plugins` main 三端推送、本报告。未改插件仓 / kore 主仓 / 运行态；私钥取默认 `~/.config/kore/signing/index-signing.seed`，未打印、未入库。
> 依据：`inventory.md` §2 / §5.1 A1 / §6 P1；`kore/docs/RELEASE.md` §2.4；`kore/.agents/specs/0020-v020-release/PUSH_RULES.md`。

## 1. 4 仓旧→新对照

`info.json` 真源均为 `>=0.1.15 <0.3.0`；索引旧值均为 `>=0.1.0 <0.3.0`，上界 `<0.3.0` 已一致未动。仅改 4 条 `requires_kore`，其余字段、key 顺序、缩进一字不动。

| id | `info.json` 证据 | 索引 file:line | 旧值 → 新值 |
| --- | --- | --- | --- |
| `db-mysql` | `../kore-plugin-db-mysql/info.json:54` | `index/plugins.json:227` | `>=0.1.0 <0.3.0` → `>=0.1.15 <0.3.0` |
| `db-postgres` | `../kore-plugin-db-postgres/info.json:106` | `index/plugins.json:245` | `>=0.1.0 <0.3.0` → `>=0.1.15 <0.3.0` |
| `redis` | `../kore-plugin-redis/info.json:94` | `index/plugins.json:263` | `>=0.1.0 <0.3.0` → `>=0.1.15 <0.3.0` |
| `network` | `../kore-plugin-network/info.json:31` | `index/plugins.json:363` | `>=0.1.0 <0.3.0` → `>=0.1.15 <0.3.0` |

全量对账：`requires_kore 逐字一致: 29/29`（29 仓 `info.json` ↔ `index/plugins.json`）。
`index/versions.lock.json` 无需改动（仅版本/sha 账本，不含 `requires_kore`），保持原样。

## 2. 构建 / 重签 / 校验输出

工作目录 `kore-plugins/`：

| 步骤 | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `bash scripts/build-market.sh` | 0 | `[OK] 生成 .../market/plugins.js：29 个插件（4554 字节），六字段齐全、无外链` |
| 2 | `bash scripts/sign-index.sh` | 0 | `[OK] 已用长期密钥签名（公钥常量不变，无需 make build / 重启 kored）` |
| 3 正例 | `bash scripts/validate-index.sh` | 0 | schema 29 条 / 版本账本 29 条 / 预设引用 53 条 / market 逐字节一致（29 个插件）/ ed25519 签名验证通过（内置公钥）/ `[OK] 索引校验全部通过` |
| 4 篡改反例 | 仅改 `db-mysql` 条目 `requires_kore` 回 `>=0.1.0 <0.3.0`（不重签、不动 `.sig`）后 `bash scripts/validate-index.sh` | 1 | `[FAIL] ed25519 签名验证失败（索引被篡改或签名不匹配）` |
| 5 还原复验 | `cp` 还原索引字节（`.sig` 未动）后 `bash scripts/validate-index.sh` | 0 | 同步骤 3 全绿；`cmp` 确认 `.sig` 在反例期间未被改动 |

说明：`market/plugins.js` 只白名单 6 个显示字段（不含 `requires_kore`），故重建后字节与旧文件相同、无 diff；仍按 RELEASE.md §2.4 同轮执行重建并通过第 1c 步逐字节校验。

最终产物 sha256：

- `index/plugins.json`：`4dd29b128cacce708572e847764a777863a6aaf6ad1a4c733c52e0f4368b7550`
- `index/plugins.json.sig`：`35c8b1cb6734097e0e5671339798d63f9bfc02299ffa6dd02bfdbc40fa2e448b`
- `market/plugins.js`：`ce74997fd07245dbcf47d5461c99f1de08250c9b4058e6ec85e86da33bdb2b84`

## 3. 本地提交与三端推送核对

精确 pathspec 提交（`git commit -s -m "..." -- index/plugins.json index/plugins.json.sig market/plugins.js`），未使用 `git add .` / force / --all / --tags / rebase / amend / reset：

- 提交信息：`[agent:p1-index-drift] fix(index): 对齐 db-mysql/db-postgres/network/redis 的 requires_kore 下界并重签`
- 提交 sha：`703956b68abac355b08edd9698ba1a781be0d35e`（2 files changed, 5 insertions(+), 5 deletions(-)）

推送顺序按 PUSH_RULES：origin（Gitea 权威源）→ github → gitee，均只推 `main:main`；逐端 `git ls-remote ... refs/heads/main` 回读：

| 端 | 推送 | `ls-remote` 回读 sha | == 本地 HEAD |
| --- | --- | --- | --- |
| `origin` (`https://gitea.iouf.cn/kore-pl/kore-plugins.git`) | `1b5b775..703956b main -> main` | `703956b68abac355b08edd9698ba1a781be0d35e` | 是 |
| `github` (`https://github.com/kore-pl/kore-plugins.git`) | `1b5b775..703956b main -> main` | `703956b68abac355b08edd9698ba1a781be0d35e` | 是 |
| `gitee` (`https://gitee.com/pengtang1024/kore-plugins.git`) | `1b5b775..703956b main -> main` | `703956b68abac355b08edd9698ba1a781be0d35e` | 是 |

推送后再次 `bash scripts/validate-index.sh` exit 0（`[OK] 索引校验全部通过`）。

## 4. 边界与未验证项

- 未碰运行态（8787 主实例、`.kore-local*`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`），故未做 `/api/v1/store/plugins` 运行期三方核对（G-29 口径下不改主配置）。
- 未跑 `kore` 仓 `make check` / `make market-check`（跨仓门禁，按项目规范应在 VM 内执行；本卡只做索引仓门禁）。
- 未打 tag、未建 release、未改插件仓与 kore 主仓；仓库既有的未跟踪 `.tmp-validate-out.txt` 与 `dist/` 未触碰。
- 私钥与推送凭据均未打印、未写入任何文件或提交。
