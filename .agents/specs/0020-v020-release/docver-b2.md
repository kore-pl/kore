# kore v0.2.0 文档版本漂移清理 · 批次 2 报告（docver-b2）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 store-check DOC_VERSION_DRIFT 清理
> 执行者：docver-b2 · 时间：2026-12-25 CST
> 依据：`kore/scripts/store-check.sh` §7（全文扫描 `dist/<id>-<ver>.tar.gz` ↔ `info.json.version`，WARN 级）与 `kore/docs/RELEASE.md` §1（纯文档且不改 dist → 不 bump）
> 写域：批次 2 共 10 仓的 `README.md` / `CONTRIBUTING.md` + 本报告；未改任何其它文本、CHANGELOG.md、info.json、manifest.json。
> 边界：未 push、未 bump、未重建 dist、未重签索引、未动 tag/release、未碰运行态、未装包；精确 pathspec 提交，禁 `git add .` / force / amend / reset。

## 1. 判据与替换口径

- 权威版本取每仓 `info.json.version`；只替换 `README.md` / `CONTRIBUTING.md` 全文中 `dist/<id>-<旧版本>.tar.gz` 的版本号（代码块与正文同口径，与 store-check 的 `DOC_VER_RE` 全文扫描一致）。
- README/CONTRIBUTING **不在 dist 包内**，改文档不改变 dist sha，按 `RELEASE.md` §1「纯文档 / 测试、且不改 dist → 不 bump」处理。
- 两个文档之外文本（如 `打 tag vX.Y.Z` 的示例说明）按「不改任何其它文本」原样保留。

## 2. 每仓替换条数与 commit sha

| 仓库 | `info.json.version` | 旧引用版本 | README.md | CONTRIBUTING.md | 替换合计 | commit sha |
| --- | --- | --- | ---: | ---: | ---: | --- |
| `kore-plugin-firewall` | `0.5.1` | `0.5.0` | 1 | 2 | 3 | `9bb0ae5137c28b52912dd516920cdc491dd0e35b` |
| `kore-plugin-integrity` | `0.6.2` | `0.6.1` | 2 | 2 | 4 | `0f5e52d5129b2e50e15b1b7060df2e391b28ee2d` |
| `kore-plugin-logs` | `0.5.6` | `0.5.5` | 1 | 2 | 3 | `c4aea90237585f5b8838a925d63d493f042c721f` |
| `kore-plugin-monitor` | `0.7.1` | `0.7.0` | 1 | 2 | 3 | `ecbbdb4b1f707e19cced7b8f1521072931daea7d` |
| `kore-plugin-network` | `0.2.2` | `0.1.0` | 1 | 2 | 3 | `7f224f70204389e42d630fcdbef2d5f9415138c6` |
| `kore-plugin-panel-desktop` | `0.1.1` | `0.1.0` | 2 | 2 | 4 | `cb49bee636ef70b80565e94563f8d5c4e3799fdd` |
| `kore-plugin-panel-web` | `0.1.1` | `0.1.0` | 1 | 2 | 3 | `4912078d8d25ebd1e63a63e6c02239d14cf93ed8` |
| `kore-plugin-process` | `0.3.2` | `0.3.1` | 1 | 2 | 3 | `37cd7502244c07e9e7e1d4522f17679cbf7ab16e` |
| `kore-plugin-redis` | `0.8.1` | `0.7.0` | 1 | 2 | 3 | `b8a767684539600082cb0958fcfd9a1f769bcc42` |
| `kore-plugin-runtime-node` | `0.4.3` | `0.4.2` | 2 | 2 | 4 | `e4890e83e0750a940b74f5bca1c4ab11b008a0eb` |
| **合计** | — | — | **13** | **20** | **33** | 10 笔本地提交 |

每笔提交信息：`[agent:docver-b2] docs(<id>): 同步 README/CONTRIBUTING 的 dist 版本至 info.json.version`；每笔仅含 `README.md` 与 `CONTRIBUTING.md` 两个路径（一步到位 `git commit -m ... -- README.md CONTRIBUTING.md`）。

## 3. 验证

```bash
cd /home/pt/Work/GolandProjects/kore-pl
bash kore/scripts/store-check.sh 2>&1 | grep DOC_VERSION_DRIFT
```

结果：修改前批次 2 共 33 条 `DOC_VERSION_DRIFT`（全量 100 条）；修改后批次 2 **0 条**，全量 0 条告警（仅剩末行「检查范围」说明文字命中 grep）。`git diff` 逐仓核对：仅 `dist/<id>-<ver>.tar.gz` 版本号变化，无其它文本改动。
