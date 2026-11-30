# A1 零参数回归用例提交与门禁复核（task-19）

- 执行 agent：`a1-tests`
- 日期：2026-11-30
- 范围：15 个插件仓的未跟踪 G-33 A1 测试文件 + `kore/scripts/usability-pending.txt` 17 条豁免删减
- 环境：`go1.26.8 linux/amd64`；`GOWORK=off`；`GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-a1`；`GOTMPDIR=/tmp/gotmp-a1`
- 硬约束遵守：未改产品代码、未改 `info.json` 版本 / `dist`、未碰索引仓、未 push / 未 amend / 未 `git add .`；每条提交均按精确路径提交，提交内只含测试文件 1 个。

## 1. 逐仓提交与测试退出码

测试内容均逐文件读过：含真实断言（E_INVALID 排除 + 执行面到达证据 + 结果字段核对），非空壳；全程 in-process + fake/临时目录，不碰运行态（G-29）。

| 插件 | 测试文件 | 提交 sha | `go test -count=1 ./...`（提交前同内容实测） | `go test -run ZeroParam -count=1 ./...`（提交后实测） | 提交后 `git status` |
| --- | --- | --- | --- | --- | --- |
| app-deploy | `zero_param_test.go` | `430c30e85b6d` | exit 0 | exit 0 | 干净 |
| cron | `zeroparam_test.go` | `b5a59f17e417` | exit 0 | exit 0 | 干净 |
| db-mysql | `internal/mysqlop/zeroparam_test.go` | `bab9b002071d` | exit 0 | exit 0 | 干净 |
| discover | `zeroparam_test.go` | `5d57d040886a` | exit 0 | exit 0 | 干净 |
| file | `internal/fileop/zeroparam_test.go` | `9cdebf156c9a` | exit 0 | exit 0 | 干净 |
| integrity | `zeroparam_test.go` | `942fc8b94cd3` | exit 1（既有红，见 §5-1） | exit 0 | 干净 |
| logs | `zeroparam_test.go` | `2898f070e131` | exit 0 | exit 0 | 干净 |
| monitor | `zeroparam_test.go` | `fa39ca45e949` | exit 0 | exit 0 | 干净 |
| process | `internal/procfs/zeroparam_test.go` | `f3da8cc46bf4` | exit 0 | exit 0 | 干净 |
| redis | `internal/redisop/zeroparam_test.go` | `f3efc26e4a82` | exit 0 | exit 0 | 干净 |
| runtime-php | `internal/phpop/zeroparam_test.go` | `c349e9e6209d` | exit 0 | exit 0 | 干净 |
| site | `zeroparam_test.go` | `685ce6ddcb39` | exit 0 | exit 0 | 仅剩既有在途改动（见 §4） |
| ssh-guard | `zeroparam_test.go` | `8e64d435d33e` | exit 0 | exit 0 | 干净 |
| terminal | `zeroparam_test.go` | `424776b6973b` | exit 0 | exit 0 | 干净 |
| waf | `internal/wafop/zeroparam_test.go` | `898eb3651e5f` | exit 0 | exit 0 | 干净 |

- 提交信息统一为：`[agent:a1-tests] test(<id>): 补 G-33 A1 写操作零参数回归用例`。
- 每条提交 `git show --stat` 均核过：`1 file changed`，无 `info.json` / `dist` / 产品代码夹带；site 提交用路径限定提交，未带走其暂存区里的既有改动。
- 全量 `./...` 的 14 个 exit 0 为提交前对同一工作树内容实测；提交只新增该测试文件、内容未变，A1 判据命令在提交后又逐仓复跑（最后一列）。

## 2. `usability-pending.txt` 17 条删减对应表

工作树删减 17 条 A1 豁免（3 insertions / 17 deletions，`git diff` 已逐条核对），每条均能对应到**已提交**且被门禁 `go test -run ZeroParam` 真跑 PASS 的用例：

| 删除条目 | 覆盖用例来源 | 提交 | 批次 |
| --- | --- | --- | --- |
| `A1 app-deploy` | `zero_param_test.go` | `430c30e85b6d` | 本批 |
| `A1 container` | `zeroparam_test.go` | `7bc61e1a` | 前批已入库 |
| `A1 cron` | `zeroparam_test.go` | `b5a59f17e417` | 本批 |
| `A1 db-mysql` | `internal/mysqlop/zeroparam_test.go` | `bab9b002071d` | 本批 |
| `A1 db-postgres` | `zeroparam_test.go` | `d41485df` | 前批已入库 |
| `A1 discover` | `zeroparam_test.go` | `5d57d040886a` | 本批 |
| `A1 echo` | `zeroparam_test.go` | `a403f600` | 前批已入库 |
| `A1 file` | `internal/fileop/zeroparam_test.go` | `9cdebf156c9a` | 本批 |
| `A1 firewall` | `internal/fwop/zeroparam_test.go` | `553d247`（当前 HEAD `3c2ccd1f` 仍跟踪） | 前批已入库 |
| `A1 integrity` | `zeroparam_test.go` | `942fc8b94cd3` | 本批 |
| `A1 logs` | `zeroparam_test.go` | `2898f070e131` | 本批 |
| `A1 monitor` | `zeroparam_test.go` | `fa39ca45e949` | 本批 |
| `A1 process` | `internal/procfs/zeroparam_test.go` | `f3da8cc46bf4` | 本批 |
| `A1 redis` | `internal/redisop/zeroparam_test.go` | `f3efc26e4a82` | 本批 |
| `A1 site` | `zeroparam_test.go` | `685ce6ddcb39` | 本批 |
| `A1 terminal` | `zeroparam_test.go` | `424776b6973b` | 本批 |
| `A1 waf` | `internal/wafop/zeroparam_test.go` | `898eb3651e5f` | 本批 |

- 对应关系结论：17/17 有已提交用例，无「删了豁免但仓里没测试」的假绿；因此按工作树现状提交删减。
- pending 提交：kore `7d0b64c04352`（`[agent:a1-tests] chore(usability): 移除 17 条已由 ZeroParam 用例覆盖的 A1 豁免`，1 file changed, 3 insertions(+), 17 deletions(-)）。
- 保留的 5 条 A1：`dns`（仍无测试，必须保留）；`runtime-node` / `runtime-python`（存量已跟踪测试，属陈旧豁免）；`runtime-php` / `ssh-guard`（本轮测试入库后成为陈旧豁免）。后 4 条只产生 WARN、不产生 FAIL，未在本卡扩大删减范围（见 §5-2）。

## 3. 门禁复核

| 门禁 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| usability-check（G-33） | `bash scripts/usability-check.sh` | **0** | `usability-check: 0 pass, 502 warn, 0 fail, 194 unverified（24 插件 / 10 一级菜单 / 3 视图）`；全日志无 `[FAIL]` |
| docs-check（G-6） | `bash scripts/docs-check.sh` | **0** | `docs-check: 5 pass, 1 warn, 0 fail`；`结果: 门禁通过（1 WARN 不阻断）` |

usability-check 的 A1 相关输出（全部 WARN，无 FAIL）：

```text
[WARN] A1 dns: 无命中 Test.*ZeroParam 的 in-process 零参数用例（usability-pending.txt 存量豁免）
[WARN] A1 runtime-node: 清单条目已不再违规，请从 usability-pending.txt 移除
[WARN] A1 runtime-php: 清单条目已不再违规，请从 usability-pending.txt 移除
[WARN] A1 runtime-python: 清单条目已不再违规，请从 usability-pending.txt 移除
[WARN] A1 ssh-guard: 清单条目已不再违规，请从 usability-pending.txt 移除
```

复现命令：

```bash
export GOWORK=off GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.verify-gocache-a1 GOTMPDIR=/tmp/gotmp-a1
for d in app-deploy cron db-mysql discover file integrity logs monitor process redis runtime-php site ssh-guard terminal waf; do
  ( cd ../kore-plugin-$d && go test -count=1 ./... )   # 或 go test -run ZeroParam -count=1 ./...
done
cd /home/pt/Work/GolandProjects/kore-pl/kore
bash scripts/usability-check.sh   # exit 0，无 [FAIL]
bash scripts/docs-check.sh        # exit 0
```

## 4. 仓库卫生

- 15 仓中 14 仓 `git status --short` 为空；`integrity` 的 `zeroparam_test.go` 已在本批提交，无其它未跟踪残留。
- `kore-plugin-site` 仍有**本批之前就在的在途改动**（P2-4 半暂存），本批未触碰、未提交：

```text
MM apply.go
D  rollback.go
D  tests/boundary/rollback_window_test.go
?? rollback.go
?? tests/boundary/rollback_window_test.go
```

- `kore` 仓库本批只提交 `scripts/usability-pending.txt` 与本报告；未暂存 / 未提交其它既有未跟踪验证文件（`deploy-*.md`、`release-*.md`、`data/`、`dist/` 等）。
- 索引仓 `kore-plugins` 未触碰；15 仓均未 bump `info.json.version`、未重建 `dist`（tests 不入包）。

## 5. 未做项与诚实边界

1. **integrity 全量 `./...` 既有红（非本批引入）**：`TestInfoJSONPluginSDKCheck` 报 `info.json: method_capabilities 的键 "integrity.verify_file" 动作段 "verify_file" 非法：应为小写字母开头的点分标识符（如 config.get）`。用 `git archive HEAD` 到 `/tmp` 后跑全量，**同样失败**，证明与未跟踪测试无关、是本批之前产品侧 `info.json` 与当前 SDK 校验口径的既有漂移。按任务口径 `-run ZeroParam`（A1 判据本体）exit 0；未改产品代码 / `info.json`（硬约束），该既有红需另卡处置。
2. **4 条陈旧 A1 豁免只降为 WARN**：`runtime-node` / `runtime-python` / `runtime-php` / `ssh-guard` 的测试均已入库并通过门禁，但本轮只提交工作树已准备好的 17 条删减，未扩大范围删除这 4 条；`dns` 仍无测试，保留豁免。四者均不阻断（WARN），建议后续单独清理 pending 至仅 `A1 dns`。
3. 本批**未跑** `make check` 全量 21 段（任务卡只要求 usability-check + docs-check）；未在干净克隆上重跑全量；未 push。
4. 本文件提交 sha 由 `git log -1 --format=%H -- .agents/verify/a1-commit.md` 查询，按自指限制不回填。
