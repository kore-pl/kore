# task-179 · ssh-guard 0.6.0 索引 size_bytes 修正执行证据（sshg-size-fix）

> 执行者：`sshg-size-fix`（发布侧执行 worker，由 lead 派发）· 时间 2026-12-01 17:37–17:42 +08
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl`
> 来源：release-full 发现的缺陷 —— `kore-plugins/index/plugins.json` 的 ssh-guard 条目 `size_bytes=2888388`，实际 `dist/ssh-guard-0.6.0.tar.gz=2888389` 字节（sha256 两侧一致 `950cc2dde…573`）。
> 红线遵守：未 push、未 amend、未 `git add .`（精确 add）；未动 `kore-plugin-ssh-guard` 仓（包体与包内 info.json 保持原发布资产，sha256 不变）；他人 dirty 基线原样未碰（kore-plugins 的 `?? .tmp-validate-out.txt` / `?? dist/`，kore 仓 `M docs/RELEASE.md` / `M scripts/release.sh` 及既有未跟踪 verify 文档）。

## 1. 三处对照复核（修复前）

| # | 处 | 读法 | 结果 |
| --- | --- | --- | --- |
| 1 | **release 实测包体** | `stat -c '%s' kore-plugin-ssh-guard/dist/ssh-guard-0.6.0.tar.gz` | **2,888,389 B**；`sha256sum` = `950cc2ddef66a42b52d438149c9ae40c09caa598c315acbb0743656161ffb573`，与 dist sidecar `.sha256` 逐字一致 |
| 2 | **索引** `kore-plugins/index/plugins.json` ssh-guard 条目 | 逐字读取 | `size_bytes=2888388`（**与实测 Δ+1，缺陷确认**）；`sha256` 与实测一致 |
| 3 | **包内** | `tar -xOf` 包内 `info.json` + 包内 `SHA256SUMS` | 包内 `info.json` 自指声明 `size_bytes=2888388`（旧索引值的来源）；包内 `SHA256SUMS` 只含 `info.json`（`44ffff5026…`）/ `bin/ssh-guard`（`d9f64c6398…`）成员摘要 |

口径依据（`kore-plugins/scripts/validate-index.sh:22-30` 权威注释）：`size_bytes` 是**自指估算值**（写在包内 info.json 里、info.json 又被打进包体，声明与实测呈 -29..+32 稀疏混沌映射），**索引与下载校验一律以 release 资产实测 size 为准，info.json 的 size_bytes 仅作预检参考**。因此本次修正 = 把索引改成实测值 2888389，不回改插件仓、不重建包体（sha256 权威不变）。
关联账本：`index/versions.lock.json` ssh-guard `0.6.0` sha256 = `950cc2dde…573`（一致；该文件不存 size，本次无需改动，符合「只追加、同 id@version 唯一 sha」约束）。

## 2. 改动（before / after）

| 项 | before | after |
| --- | --- | --- |
| `index/plugins.json` ssh-guard `size_bytes` | 2888388 | **2888389**（实测） |
| `index/plugins.json.sig` | 旧签名 | 重签（`sign-index.sh`，长期 ed25519 私钥，公钥常量不变） |
| `market/plugins.js` | — | **字节级未变**（六显示字段白名单不含 size_bytes；`build-market.sh --check` 逐字节一致证实） |
| `index/versions.lock.json` | — | 未动（sha256 未变，无 size 字段） |
| `kore-plugin-ssh-guard` 仓 | — | 未动（包体/包内 info.json 保持原发布资产） |

`git diff --stat`（提交前回读）：`index/plugins.json` 1 行改动 + `index/plugins.json.sig` 重签，共 2 files changed, 2 insertions(+), 3 deletions(-)。

## 3. 门禁（命令 + 退出码）

**kore-plugins 侧（5 条，全 EXIT=0）**

| 命令 | 关键输出 | EXIT |
| --- | --- | --- |
| `bash scripts/build-market.sh` | 24 个插件（3806 字节），六字段齐全、无外链 | 0 |
| `bash scripts/sign-index.sh` | 已用长期密钥签名（公钥常量不变） | 0 |
| `bash scripts/validate-index.sh` | 签名校验开启（ed25519 全量验签）；schema/必填/id 唯一/sha256 格式（24 条）、版本账本（基线 24 条）、预设引用（47 条）、market 逐字节一致、ed25519 验签全部 [OK] | 0 |
| `bash scripts/build-market.sh --check` | market/plugins.js 与索引逐字节一致（24 个插件） | 0 |
| `bash scripts/validate-presets.sh` | 8 个预设 / 24 个索引插件 / 0 FAIL / 0 WARN | 0 |

**kore 侧（3 条，全 EXIT=0）**

| 命令 | 关键输出 | EXIT |
| --- | --- | --- |
| `make store-check` | 24 pass / 0 fail / 0 warn；DIST 检查 243 一致 / 0 缺件跳过 / 27 索引未收录跳过 | 0 |
| `make presets-check` | 8 pass / 20 warn / 0 fail（warn 为既存已知项：production 判据②/① 清单内与合成注入登记，非本次引入） | 0 |
| `make market-check` | market/plugins.js 与索引逐字节一致（24 个插件） | 0 |

## 4. 提交（未 push / 未 amend / 精确 add）

| 仓 | commit sha | 提交 | 文件 |
| --- | --- | --- | --- |
| `kore-plugins` | `74ae8adcf3975566feb598b5259a7739039eb315` | `[agent:sshg-size-fix] fix(index): ssh-guard 0.6.0 size_bytes 修正为 release 实测 2888389 并重签（task-179）`（`git commit -s` DCO） | 精确 `git add index/plugins.json index/plugins.json.sig` |
| `kore` | 见 `git log -1 -- .agents/verify/sshg-size-fix.md` | `[agent:sshg-size-fix] docs(verify): task-179 ssh-guard size_bytes 三处对照与门禁验收` | 精确 `git add .agents/verify/sshg-size-fix.md` |

（kore 仓 verify 文档沿用 `changelog-115.md` 先例：文件不能自包含自身 sha，未用 amend 回填。）

## 5. 一句话结论

索引 ssh-guard 0.6.0 `size_bytes` 已按权威口径修正为 release 实测 2888389 并重签，kore-plugins 5 条 + kore 3 条门禁全部 EXIT=0，两仓各一提交、未推送。
