> 状态: verified-prep · 归属: release-prep-r8（发版预执行 worker）· 更新: 2026-12-01 · 里程碑: M5
> 任务: task-86 · 工作目录: `/home/pt/Work/GolandProjects/kore-pl` · 性质: **预执行**——本轮不 push、不建远端 release、不创建 git tag；只提交 kore 文档。

# 发版预执行报告 · kore 0.1.15 / site 0.10.2 / waf 0.9.0（release-prep-r8）

## 0. 结论

| 项 | 结果 |
| --- | --- |
| release notes | [docs/RELEASE-NOTES-0.1.15.md](../../docs/RELEASE-NOTES-0.1.15.md) 已落盘（114 行）；`docs-check` 5 pass / 1 warn / 0 fail |
| waf/site notes | 两仓惯例为根 `CHANGELOG.md` + GitHub release body，`docs/` 无 RELEASE-NOTES 先例 → **不另建 docs 文件**，只在 kore notes 汇总（理由与证据见 §1） |
| 资产核对 | waf 0.9.0 / site 0.10.2 的 sha256、size 与 dist、`.sha256`、`index/plugins.json` 全部一致；两仓从最终 HEAD 重新 `make dist` sha 逐字复现 |
| kore 资产 | 无 0.1.15 dist，给出隔离构建瘦包 recipe 与三平台五产物名（§4） |
| 待打 tag | kore `v0.1.15`（**final HEAD**，非固定 sha）· waf `v0.9.0`（`34e1099`）· site `v0.10.2`（`f324352`）；kore-plugins 按 RELEASE 不发插件 tag |
| 额外发现 | `pkg/pluginapi` 导出面自 v0.4.0 起有新增，按 [RELEASE](../../docs/RELEASE.md) §4.1 需发版人裁决 SDK tag（建议 `v0.5.0`） |
| 执行边界 | 未 push、未建 release、未打 tag、未 amend、未 `git add .`；waf/site 工作树 0 改动 |
| commit | notes 三次提交：`9a50e82` + `77c98bc` + `aaa0bfe`；本报告自身见 §10（自引用不可写入） |

## 1. 写域与 waf/site notes 的落点判定

任务卡写域：`kore/docs/RELEASE-NOTES-0.1.15.md`、`kore/.agents/verify/release-prep-r8.md`、`kore-plugin-waf/docs/RELEASE-NOTES-0.9.0.md`、`kore-plugin-site/docs/RELEASE-NOTES-0.10.2.md`。

实际落盘：前两项；后两项**未创建**，依据任务卡「若仓惯例用 CHANGELOG 则说明并只写 kore 文档」：

- `kore-plugin-waf` / `kore-plugin-site` 的 `docs/` 只有设计文档（waf 9 个 .md、site 7 个 .md），无 `RELEASE*` 文件；
- `git log --all -- 'docs/RELEASE*'` 两仓均无历史；
- 两仓的版本条目全部写在**根 `CHANGELOG.md`**（waf 顶部 `0.9.0 — 2026-12-01`、site 顶部 `[0.10.2] - 2026-12-01` 均已在库），发布页正文亦取自 CHANGELOG；
- 因此强行在 `docs/` 新建 RELEASE-NOTES 会制造第二份版本叙事，与 RELEASE §0「同 id@version 唯一标识」的收敛方向相反。

waf 0.9.0 / site 0.10.2 的用户可见要点已写入 kore notes §3.2，供发布页取用。

## 2. 事实快照（报告撰写时）

| 仓 | 分支 | HEAD | 目标 tag 是否存在 | 工作树 |
| --- | --- | --- | --- | --- |
| `kore` | main | `bd0c3abcac01043eeda349dd1e9ec75d4029d40f`（仍在移动） | `v0.1.15` 不存在 | 43 行（他人未提交基线，未触碰） |
| `kore-plugin-waf` | develop | `34e10990f72242a42f3489b39d47fddb523b2608` | `v0.9.0` 不存在 | 0 行 |
| `kore-plugin-site` | develop | `f32435207cfc1e12afc1ebd656574f73478ea874` | `v0.10.2` 不存在 | 0 行 |
| `kore-plugins` | main | `eae9c9f56f8ac3ffdc57f6d2e4ab7b3229c084d3` | 无插件 tag（见 §6） | 2 行（`?? dist/`、`?? .tmp-validate-out.txt`，他人基线） |

**并行提交已实证**：本报告起草期间 `kore` HEAD 从 `166f4f3` → `9a50e82`（notes）→ `77c98bc`（notes 修正）→ `0185b2f`（crashes-panel）→ `bd0c3ab`（waf-fault-p1 自验报告），`kore-plugin-waf` 从 `983cf2b` → `34e1099`（task-83 新增 P1/L7 fault 用例）。这直接证明任务卡的判断：**tag 不能钉撰写时的 HEAD，必须钉本轮最终 HEAD**；waf 的 dist 已在 `34e1099` 上重新复现（sha 不变，见 §4），说明测试提交不改包体。

- `kore` ahead `origin/main` = **139**（积压待推，见 §8 P0-2）；
- `kore-plugins` ahead `origin/main` = **9**（索引已本地收口，远端未推）。

## 3. release notes 摘要与覆盖度

`docs/RELEASE-NOTES-0.1.15.md` 的结构：概要 → 版本矩阵 → 重点变更（8 小节）→ 升级与发布前置 → 已知限制 → 验证 → 相关文档。任务卡要求的主题逐项覆盖：

| 要求 | notes 位置 | 关键事实 / 证据 |
| --- | --- | --- |
| ADR-0062 CC | §3.1 | `nginx.waf.conf.d` + `nginx.waf.v1` 六指令 / 32 KiB / ≤8 条 / 至少 1 条 `limit_req`；三道门；E2E `92b6db1` |
| ADR-0068 P1 三策略 | §3.2 | `nginx.waf.v2`（受限 map）/ `nginx.waf.server.v1`（`valid_referers` + `if`→403/444）/ `nginx.vhost.v2`（唯一固定 include）；四道门；E2E `85ba5a9` |
| site/waf 版本 | §2、§3.2 | site 0.10.2（自定义 TLS 端口、force_https 实际端口、v2 重渲染）/ waf 0.9.0（`p1Status.rules`/`rules_error` 只读回读）；两者 `requires_kore >=0.1.15 <0.2.0` |
| ADR-0071 崩溃退避 | §3.3 | 3 次 / 1s·2s·4s；成功清零；显式 enable/invoke 立即重试；无新状态、无 ticker；真机 `kill -9` E2E `kill→ready` 1018.6–1023.8 ms、耗尽后 enable 24.2 ms |
| root_actions 20 | §3.4 | 16→20 三处同改；waf 恰 20/20（16 旧 + 2 `file_write` + 2 `file_delete`）；旧内核拒绝 17–20 |
| G02 闭环 | §3.5 | PARITY-GAP 标「已闭环（2026-12-01）」；CC `92b6db1` + P1 `85ba5a9`；残余多 IP/TLS/生产负载 |
| waf 18/2 | §3.6 | ADR-0070：17/3 → 18/2，waf 升生产级；depth 元数据仍 23/1（`echo` 不参与产品评级） |
| 门禁/机制改进 | §3.7 | case-check prune + 7 例自测；store-check `DOC_VERSION_DRIFT` 覆盖 CONTRIBUTING + 2–3 段 semver；oss-check 10 例；install_scenario 空版本；uninstall stopped 回读；ui-shot |
| B1–B3 与发布前置 | §4、§5 | B1 合成故障标签；B2 内核侧已闭环、waf 断言未补；B3 fault 面已补、boundary 四类未覆盖；升级顺序内核→site→waf、冻结窗口、索引先资产后推 |
| v0.1.14 累积 | §3.8 | ADR-0067、ADR-0063 B1/B3、G08、G06 R2；上一个 tag 是 `v0.1.13`，本版需累积说明 |

`bash scripts/docs-check.sh`：`5 pass, 1 warn, 0 fail`（既有 WARN 为 11 份文档行数越界，与本文件无关）。

## 4. 资产清单（实测，非引用）

| 产物 | 路径 | size（实测） | sha256（实测） | 交叉核对 |
| --- | --- | --- | --- | --- |
| waf 0.9.0 | `kore-plugin-waf/dist/waf-0.9.0.tar.gz` | 3,012,615 B | `5dc7bca404d51693e8ad6f1ea9d006bc853a36745117a79980b261adb8784fc8` | dist 实测 = `.sha256` = `index/plugins.json` = `versions.lock.json`；从 HEAD `34e1099` 干净树 `make dist` 复现同 sha / 同 size；`info.json.size_bytes` 3,012,615（Δ0） |
| site 0.10.2 | `kore-plugin-site/dist/site-0.10.2.tar.gz` | 2,973,597 B | `5a8e3aa9055de2cb9f9d32cc1f3674839a66879d4cf1a707152e3edbfff5a8d4` | dist 实测 = `.sha256` = `index/plugins.json`；从 HEAD `f324352` 干净树 `make dist` 复现同 sha / 同 size；`info.json.size_bytes` 2,973,598（Δ−1，自指估算值，索引以实测 2,973,597 为权威，见 RELEASE §1.3） |
| kore 0.1.15 | 无 dist（`dist/` 最新为 0.1.13） | — | — | 需按下方 recipe 生成 `dist/kore-0.1.15.tar.gz` + `.sha256` |

**kore 瘦包 recipe（沿用 v0.1.12/v0.1.13 形态：包内仅 `kore-0.1.15/{kored, checksums.txt}`）**：

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
TMP=$(mktemp -d /tmp/kore-0.1.15.XXXX)
GOCACHE=$TMP/gocache GOMODCACHE=$TMP/gomodcache GOWORK=off CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" \
  go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.15" -o $TMP/out/kored ./cmd/kored
mkdir -p $TMP/pkg/kore-0.1.15 && cp $TMP/out/kored $TMP/pkg/kore-0.1.15/kored
( cd $TMP/pkg/kore-0.1.15 && sha256sum kored > checksums.txt )
tar -C $TMP/pkg -czf dist/kore-0.1.15.tar.gz kore-0.1.15
sha256sum dist/kore-0.1.15.tar.gz > dist/kore-0.1.15.tar.gz.sha256
```

要点：隔离构建（`GOCACHE`/`GOMODCACHE` 落临时目录），**不覆盖运行中的 `bin/kored`**（G-29）；`-s -w -X main.version=0.1.15` 与 Makefile 同源。

**三平台二进制 recipe 与产物名**（`make cross`，`CROSS_TRIPLES = linux/amd64 linux/arm64 windows/amd64 darwin/arm64 darwin/amd64`；固定 `CGO_ENABLED=0`、`GOAMD64=v1`、`GOARM64=v8.0`、`-trimpath -buildvcs=false`、`-ldflags="-s -w -X main.version=0.1.15"`）：

```bash
make cross
# bin/kored-linux-amd64        # Linux GA
# bin/kored-linux-arm64        # Linux GA
# bin/kored-windows-amd64.exe  # Windows Tier B preview
# bin/kored-darwin-arm64       # macOS Tier B preview
# bin/kored-darwin-amd64       # macOS Tier B preview
```

对外发布资产仍按 v0.1.13 的既有约定挂**单个 Linux amd64 瘦包**（5,162,530 B，含 `kored` + `checksums.txt`），五产物是 `make cross` 的构建产物，不逐个挂 release；若发版人要改为多平台资产，需同步改 `docs/RUNBOOK-INSTALL.md` 的下载说明。

## 5. 索引对齐（kore-plugins）

`kore-plugins` 已在 `eae9c9f` 收录两版本并重签，本轮只读复核：

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 索引条目 | `index/plugins.json` | waf 0.9.0 / site 0.10.2 的 `version` / `sha256` / `size_bytes` / `download_url` 与 dist 实测逐字一致 |
| 全量校验 | `bash scripts/validate-index.sh` | exit 0：schema 24 条、版本账本 24 条、预设 47 条引用、market 逐字节一致、ed25519 验签通过 |
| market 派生 | `bash scripts/build-market.sh --check` | exit 0（由 validate-index 内部覆盖） |

**顺序风险**：`download_url` 指向 `https://github.com/kore-pl/kore-plugin-{waf,site}/releases/download/v{0.9.0,0.10.2}/...`，而 GitHub 公开 release 目前最新仍是 waf `v0.6.0` / site `v0.9.0`。索引（本地 ahead 9）必须在两仓 release 资产建成、下载 sha 回读一致后再推。

## 6. 待打 tag 清单与命令（本轮未执行）

| 仓 | tag | 目标 | 类型 | 依据 |
| --- | --- | --- | --- | --- |
| `kore` | `v0.1.15` | **本轮最终 HEAD**（撰写时 `bd0c3ab`，仍在移动；打 tag 前重取） | annotated，钉 sha | RELEASE §2.1 / §5 |
| `kore-plugin-waf` | `v0.9.0` | `34e10990f72242a42f3489b39d47fddb523b2608` | annotated，钉 sha | RELEASE §2 第 5 步 |
| `kore-plugin-site` | `v0.10.2` | `f32435207cfc1e12afc1ebd656574f73478ea874` | annotated，钉 sha | RELEASE §2 第 5 步 |
| `kore-plugins` | **不打插件 tag** | — | — | RELEASE §2 第 6 步只要求更新索引 / 账本 / 预设 / 重签，无 tag 步骤；历史 `v0.1.0`/`v0.1.1` 是索引仓自版本，不是本轮发布物 |
| `kore/pkg/pluginapi` | **待裁决：建议 `v0.5.0`** | final HEAD | annotated | RELEASE §4.1：导出面新增策略常量、`ValidateNginxVHostV2Fragment`、`MaxRootActions=20`（v0.4.0 之后有 `c37f319` / `c7da730` 等）；本轮未打 |

命令草稿（**本轮不执行**；`kore` 无 `origin`，权威远端名是 `gitea`）：

```bash
# --- kore v0.1.15 ---
cd /home/pt/Work/GolandProjects/kore-pl/kore
FINAL=$(git rev-parse HEAD)                 # 关键：并行提交收口后的最终 HEAD
git tag -a v0.1.15 "$FINAL" -m "kore v0.1.15: WAF L7 P0/P1 + ADR-0071 崩溃退避 + root_actions 20 + 18/2 分级"
git cat-file -t v0.1.15                     # 必须输出 tag（非 commit）
git rev-parse "v0.1.15^{}"                  # 必须 == $FINAL
git ls-tree -r --name-only v0.1.15 -- docs/RELEASE-NOTES-0.1.15.md
git push gitea main v0.1.15 && git push github main v0.1.15 && git push gitee main v0.1.15

# --- waf v0.9.0 ---（main 是 develop 祖先，先纯 FF 再 tag；禁 force）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf
git merge-base --is-ancestor main develop    # 必须 0
git update-ref refs/heads/main 34e10990f72242a42f3489b39d47fddb523b2608 1c1b58d2e8c8c58b3d19dfc83250003a46f2f8dd
git tag -a v0.9.0 34e10990f72242a42f3489b39d47fddb523b2608 -m "waf v0.9.0: P1 状态规则回读（rules/rules_error）"
git cat-file -t v0.9.0 && git rev-parse "v0.9.0^{}"   # tag / 34e1099…
git push origin main v0.9.0 && git push github main v0.9.0 && git push gitee main v0.9.0

# --- site v0.10.2 ---
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site
git merge-base --is-ancestor main develop    # 必须 0
git update-ref refs/heads/main f32435207cfc1e12afc1ebd656574f73478ea874 3f6f1f17a0331ce789d7e984465972eb2358a006
git tag -a v0.10.2 f32435207cfc1e12afc1ebd656574f73478ea874 -m "site v0.10.2: 自定义 TLS 端口 + force_https 实际端口"
git cat-file -t v0.10.2 && git rev-parse "v0.10.2^{}"
git push origin main v0.10.2 && git push github main v0.10.2 && git push gitee main v0.10.2
```

## 7. push 与 `gh release create` 命令草稿（本轮未执行）

```bash
# 1) 内核（tag/分支推完后；资产先落 dist/）
cd /home/pt/Work/GolandProjects/kore-pl/kore
gh release create v0.1.15 \
  dist/kore-0.1.15.tar.gz dist/kore-0.1.15.tar.gz.sha256 \
  -R kore-pl/kore \
  --title "kore v0.1.15 — WAF L7 + 崩溃退避" \
  --notes-file docs/RELEASE-NOTES-0.1.15.md

# 2) waf（发布页正文取 CHANGELOG 0.9.0 段；无 docs RELEASE-NOTES）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-waf
gh release create v0.9.0 dist/waf-0.9.0.tar.gz dist/waf-0.9.0.tar.gz.sha256 \
  -R kore-pl/kore-plugin-waf --title "waf v0.9.0 · P1 状态规则回读" \
  --notes "P1 状态只读回读 rules/rules_error；两文件交叉校验；版本 0.8.2 → 0.9.0。详见 CHANGELOG.md 0.9.0。"

# 3) site
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site
gh release create v0.10.2 dist/site-0.10.2.tar.gz dist/site-0.10.2.tar.gz.sha256 \
  -R kore-pl/kore-plugin-site --title "site v0.10.2 · 自定义 TLS 端口" \
  --notes "bindSSL 支持 tls_port；force_https 跳转实际端口；默认 443 行为逐字不变。详见 CHANGELOG.md 0.10.2。"

# 4) 资产回读（三仓各一次）
curl -sSL https://github.com/kore-pl/kore/releases/download/v0.1.15/kore-0.1.15.tar.gz | sha256sum
curl -sSL https://github.com/kore-pl/kore-plugin-waf/releases/download/v0.9.0/waf-0.9.0.tar.gz | sha256sum
curl -sSL https://github.com/kore-pl/kore-plugin-site/releases/download/v0.10.2/site-0.10.2.tar.gz | sha256sum

# 5) 索引（等 1)–4) 全绿后再推）
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugins
bash scripts/validate-index.sh && bash scripts/build-market.sh --check
git push origin main        # Gitea 权威源
# 镜像：github / gitee 按 GITEE-MIRROR 口径；Gitee release 用脚本补建（保留 5 个）
```

## 8. 残余风险与发布前置（按优先级）

| 级别 | 风险 / 前置 | 证据与处置 |
| --- | --- | --- |
| **P0** | **kore tag 目标仍会移动**：crashes-panel 等并行提交在本轮持续落库（`9a50e82→…→bd0c3ab`） | 打 tag 前必须重取 `git rev-parse HEAD`，确认并行轨道已收口；禁止用撰写时 sha |
| **P0** | **CHANGELOG 0.1.15 未收录 ADR-0071 / root_actions 20 / ADR-0070**（`grep` 无命中） | 本报告写域不含 `kore/CHANGELOG.md`；发版人须在 tag 前追加一条 CHANGELOG 条目（否则 canonical 历史与 release notes 不一致） |
| **P0** | kore `main` ahead `origin/main` **139**；三端 main 与 tag 需同批推 | 发布窗口内一次推完，禁 force；推送前 `ls-remote` 回读 |
| **P1** | **索引已 ahead 9 且 download_url 尚无资产**（GitHub 最新 release：waf v0.6.0 / site v0.9.0） | 先建 release 并回读 sha，再推索引；否则商店安装 404 |
| **P1** | waf dist 与 tag 树：dist 原在 `983cf2b` 打出，HEAD 已到 `34e1099` | 已在 `34e1099` 复现同 sha（测试提交不打包），tag 可钉 `34e1099`；若 tag 前又有打包面提交，必须重打 dist 并重算 sha |
| **P1** | `pkg/pluginapi` SDK tag 未裁决 | 按 RELEASE §4.1 建议 `v0.5.0` + 干净目录 `go get`/`go build` 双路径验证；不发会让插件作者无法用版本表达新策略依赖 |
| **P2** | site `info.json.size_bytes` 2,973,598 vs 实测 2,973,597（Δ−1） | RELEASE §1.3 自指估算，非缺陷；索引以实测 2,973,597 为权威，禁止改 info.json 对齐 |
| **P2** | waf 公开 release 历史断档（v0.6.0 之后直接 v0.9.0；site v0.9.0 之后 v0.10.2） | 当前索引只引用最新版本，安装不受影响；若要求每个历史版本都有 release，需另行补建 |
| **P2** | Gitee 镜像保留 5 个 / Gitea release 补建 | 用 `scripts/gitee-release-fill.sh --require-dist` 与 `gitee-release-prune.sh --dry-run` |
| **P2** | 本报告与 notes 提交会继续抬高 final HEAD | tag 必须包含 notes/report 两处文档提交，属于本版发布内容 |

## 9. 证据（命令 + 退出码 + 关键输出）

| 检查 | 命令（cwd） | 退出码 / 关键输出 |
| --- | --- | --- |
| 文档门禁 | `bash scripts/docs-check.sh`（kore） | 0 · `5 pass, 1 warn, 0 fail`；RELEASE-NOTES 无 FAIL / WARN |
| 索引全量 | `bash scripts/validate-index.sh`（kore-plugins） | 0 · schema 24 / 账本 24 / 预设 47 / market 一致 / ed25519 通过 |
| waf 资产 | `sha256sum` + `stat`（kore-plugin-waf） | `5dc7bca4…` / 3,012,615 B；与 `.sha256`、索引一致 |
| site 资产 | `sha256sum` + `stat`（kore-plugin-site） | `5a8e3aa9…` / 2,973,597 B；与 `.sha256`、索引一致 |
| waf 复现 | `git archive HEAD \| tar -x -C $TMP && make dist`（HEAD `34e1099`） | 0 · `sha256=5dc7bca4… size_bytes=3012615 实际=3012615` |
| site 复现 | 同上（HEAD `f324352`） | 0 · `sha256=5a8e3aa9… size_bytes=2973598 实际=2973597` |
| waf fault 套件 | `GOWORK=off go test -count=1 ./tests/fault/`（HEAD `34e1099`） | 0 · `ok …/tests/fault` |
| tag 前置 | `git tag -l v0.1.15` / `v0.9.0` / `v0.10.2` | 三仓均为空（无同号旧 tag，无改写风险） |
| 工作树 | `git status --short` | waf / site 0 行；kore 仅他人未提交基线 |

## 10. 提交与写域核对

| 提交 | sha | 内容 |
| --- | --- | --- |
| notes 初版 | `9a50e8238bef9154acdc4a1a8980f852425392af` | `docs/RELEASE-NOTES-0.1.15.md`（114 行） |
| notes 修正 | `77c98bc6fdede1278c331d7146bf970c27b9e30e` | B3 状态对齐 waf `tests/fault` 新增覆盖 |
| notes 口径修正 | `aaa0bfe0e552180b6c117153d5e649e44f67c625` | 「已发布 dist」改为「仓库内 dist + 索引记录」，避免发布前措辞失真 |
| 本报告 | 见 `git log -1 -- .agents/verify/release-prep-r8.md`（文件不能自包含自身 sha） | 本文件 |

- 两次提交均用临时索引（`GIT_INDEX_FILE`）+ 精确路径，**未 `git add .`、未 amend、未 push**；
- `git status --short docs/RELEASE-NOTES-0.1.15.md` 为空；waf / site 工作树 0 改动；
- 未创建任何 tag / remote release；kore `main` 仅新增上述文档提交（外加并行的 crashes-panel / waf-fault-p1 提交，非本 agent 所为）。
