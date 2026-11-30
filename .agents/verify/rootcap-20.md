# root_actions 上限 16→20 验收报告（task-59 / rootcap-20）

> owner：`rootcap-20`（implementer）· 时间：2026-11-30 23:15–23:50 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；依据：[ADR-0068](../../docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md) §8（P1-W1）与 §14（本次 append）、`AGENTS.md` G-06 / G-14 / G-23。
> 边界：只改 §1 列出的实现 / 测试 / 文档；不动 P1 代码、site、waf、运行态；不 push、不 amend、不 `git add .`。

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 协议上限 | `root_actions` 16 → **20**（内核 + 公开 SDK + 协议三处同改） |
| 20 允许 | registry `TestParseRootActionsAtCap` PASS（20 条解析）；pluginapitest「root_actions 恰好 20 条通过」PASS |
| 21 拒绝 | registry「超过 20 条（21 条拒绝）」PASS（`E_INVALID`）；pluginapitest「超过 20 条」PASS（错误含「最多 20 条」） |
| 门禁 | `go build ./...` 0；registry 0；pluginapitest 0；`docs-check` 0 |
| 提交 | 实现提交 `c7da7305958887fba52623c5622c5b63c17d8495`；sha 回填提交为追加提交（报告落盘后的 HEAD，不 amend） |
| 残余风险 | 见 §6：未 bump 版本 / 旧内核拒绝 17–20 / 首个消费者须声明 `requires_kore` / 历史证据保留 16 |

## 1. 改动清单

| # | 文件 | 改动 |
| --- | --- | --- |
| 1 | `internal/core/registry/validate.go` | `maxRootActions` 16→20；注释写裁决理由（ADR-0068 P1 需 2 条 `file_write` + 2 条 `file_delete`，waf 既有 16 条 + 4 = 20）、复审条件（单插件 >20 或出现 >16 实际使用需重评）与兼容性口径 |
| 2 | `internal/core/registry/rootaction_test.go` | 拒绝用例 17→21 条并改名「超过 20 条（21 条拒绝）」；新增 `TestParseRootActionsAtCap` 锁 20 条通过 |
| 3 | `pkg/pluginapi/pluginapitest/infocheck.go` | `MaxRootActions` 16→20；包注释 ≤16→≤20；常量注释写裁决理由与复审条件 |
| 4 | `pkg/pluginapi/pluginapitest/infocheck_test.go` | 超限用例造 21 条、断言「最多 20 条」；新增「恰好 20 条通过」；常量断言 16→20；注释同步 |
| 5 | `docs/PLUGIN-PROTOCOL.md` | §3.1 字段表上限 16→20；§3.1.3 增「条目上限 20」段（理由 / 复审 / 非破坏性 / `requires_kore`） |
| 6 | `docs/PLUGIN-SDK.md` | 自检口径 `root_actions` ≤16→≤20（ADR-0068 §14） |
| 7 | `docs/RELEASE.md` | 消费口径 `root_actions` ≤16→≤20（ADR-0068 §14） |
| 8 | `docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md` | 文末 append §14（裁决 / 理由 / 兼容性 / 复审条件 / 落账证据）；§0–§13 原文未改 |
| 9 | `.agents/LOG/DECISIONS.md` | 追加 2026-11-30 裁决行（选项含被否项与依据 / 裁决 / 影响面 / 证据），G-23 |
| 10 | `.agents/verify/rootcap-20.md` | 本报告 |

**写域说明（如实披露）**：任务卡列 `internal/core/registry/{validate.go,validate_test.go}`，但仓库**无 `validate_test.go`**——`root_actions` 上限的既有断言在 `rootaction_test.go` 的 `TestParseRootActionsRejects`（原「超过 16 条」）。只改 `validate.go` 会让该旧用例在新上限下变红，故同改实际断言文件；未新增第二份重复测试，语义与卡片写域一致。另按任务 item 3「grep 其它活文档中的 `root_actions` 16 同步」同步 `docs/PLUGIN-SDK.md`、`docs/RELEASE.md` 两处活文档；历史 ADR 与 `.agents/verify/` 冻结证据保留原文。

## 2. 20 / 21 双向用例

### 2.1 registry（内核安装期校验）

命令：`go test ./internal/core/registry/ -run 'TestParseRootActions' -v`

- 20 条允许：`TestParseRootActionsAtCap` **PASS**（`20 条 root_actions 应全部解析` 断言通过）。
- 21 条拒绝：`TestParseRootActionsRejects/超过_20_条（21_条拒绝）` **PASS**（`E_INVALID`）。
- 全包：`ok github.com/pengtang1024/kore/internal/core/registry 0.006s`，退出码 0。

### 2.2 pluginapitest（插件 CI 自检）

命令：`cd pkg/pluginapi && GOWORK=off go test ./pluginapitest/ -run 'TestValidateInfoJSON$|TestValidateInfoJSONProtocolConstants' -v`

- 20 条允许：`TestValidateInfoJSON/root_actions_恰好_20_条通过` **PASS**。
- 21 条拒绝：`TestValidateInfoJSON/root_actions_超过_20_条（21_条拒绝）` **PASS**，错误含「最多 20 条」。
- 协议常量：`TestValidateInfoJSONProtocolConstants` **PASS**（`MaxRootActions == 20`）。
- 全包：`ok github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest 0.005s`，退出码 0。

## 3. 门禁命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `GOCACHE=/tmp/gocache-cap GOTMPDIR=/tmp/gotmp-cap go build ./...` | 0 | 无输出 |
| 2 | `GOCACHE=/tmp/gocache-cap GOTMPDIR=/tmp/gotmp-cap go test ./internal/core/registry/...` | 0 | `ok … 0.006s` |
| 3 | `cd pkg/pluginapi && GOWORK=off go test ./pluginapitest/...` | 0 | `ok … 0.005s` |
| 4 | `bash scripts/docs-check.sh` | 0 | `5 pass, 1 warn, 0 fail`（首跑因本报告未落盘产生 1 条断链 FAIL；报告落盘后复跑转 0。WARN 为既有 11 份文档行数越界，非本次引入） |
| 5 | `git diff --check` | 0 | 无输出 |

## 4. diff 范围

`git status --short` 中本次改动仅以下 9 个已跟踪文件 + 本报告（新文件）：

```
 M .agents/LOG/DECISIONS.md
 M docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md
 M docs/PLUGIN-PROTOCOL.md
 M docs/PLUGIN-SDK.md
 M docs/RELEASE.md
 M internal/core/registry/rootaction_test.go
 M internal/core/registry/validate.go
 M pkg/pluginapi/pluginapitest/infocheck.go
 M pkg/pluginapi/pluginapitest/infocheck_test.go
?? .agents/verify/rootcap-20.md   （本报告，精确 add）
```

未触碰 `.kore-local-state/`、`.kore-local.yaml`、`bin/kored` 等运行态资产；未改动 P1 代码 / site / waf / 插件仓。

## 5. 提交

- 实现提交：`c7da7305958887fba52623c5622c5b63c17d8495` — `[agent:rootcap-20] feat(registry): root_actions 上限 16→20（ADR-0068 P1 前置）`
- sha 回填提交：追加提交（不 amend）。本报告回填后的 HEAD 即该提交，`git log -1 --format=%H` 可查——报告不自指自身 sha。两笔提交均未 push、未 `git add .`。

## 6. 残余风险

1. **版本未 bump**：本卡只改上限与文档，`kore` VERSION / `pkg/pluginapi` tag 未动。P1-K1 发布时须随内核版本发版；首个使用 >16 条的插件（P1-W1）必须在 `requires_kore` 下界声明含本变更的内核版本——旧内核安装 17–20 条清单会返回 `E_INVALID`（fail-closed，不静默）。
2. **首次实际使用 >16 条即触发复审**（ADR-0068 §14.4#2）：P1-W1 落地 20 条时须重评「复合动作 / 文件语义」是否仍优于抬额，不得把 20 当成新的默认额度继续扩。
3. **历史文本仍写 16**：历史 ADR 与 `.agents/verify/` 冻结证据保留原文（有意不改）；活文档三处已同步，`grep` 残留均为历史证据或 ADR-0068 的理由说明。
4. **共享工作树并发**：提交使用精确路径 + 临时 `git commit -- <paths>`，提交后以 `git show --stat` 复核无夹带他人改动。

## 7. 复审条件（交付口径）

ADR-0068 §14.4 三条，任一触发即重评：① 单插件 `root_actions` 需要 >20 条；② 出现任何 >16 条实际使用（首个即 P1-W1）；③ 内核 / SDK / 协议任一未同步，或活文档仍写 16（历史 ADR 与冻结证据除外）。
