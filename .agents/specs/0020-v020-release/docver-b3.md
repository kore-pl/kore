> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 store-check DOC_VERSION_DRIFT 清理

# docver-b3 — 批次 3（9 仓）文档 dist 版本漂移清理

## 依据与口径

- 判据：`kore/scripts/store-check.sh` §7（G-17）——README.md / CONTRIBUTING.md 全文扫描 `dist/<id>-<ver>.tar.gz`（2–3 段 semver，代码块与正文同源），只比对 `<id> == info.json.id` 的引用，与 `info.json.version` 逐字不等即输出 `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`（WARN 级，只读）。
- 发版规则：`kore/docs/RELEASE.md` §1「纯文档 / 测试、且不改 dist → 不 bump」。README / CONTRIBUTING 不在 dist 包内，改文档不改变 dist sha，故不 bump、不重建 dist、不重签索引、不动 tag / release。
- 权威版本：各仓 `info.json.version`；仅替换 README.md / CONTRIBUTING.md 中本仓 `dist/<id>-<旧版本>.tar.gz` 的版本号，不改其它文本（如 `打 tag v<ver>` 行保持原样），不改 CHANGELOG.md / info.json / manifest.json。

## 逐仓结果

| id | info.json.version | 文档旧版本 → 新版本 | README 替换 | CONTRIBUTING 替换 | 合计 | 本地 commit sha |
| --- | --- | --- | ---: | ---: | ---: | --- |
| runtime-php | 0.4.1 | 0.4.0 → 0.4.1 | 2 | 2 | 4 | `0cd32d211880e71b1df64a8dc87642a70601456a` |
| runtime-python | 0.5.2 | 0.5.1 → 0.5.2 | 2 | 2 | 4 | `e434faab61e2b435343c6ca08c003cf0fb87eed8` |
| service | 0.2.3 | 无具体版本引用（两文档仅 `dist/service-<ver>.tar.gz` 占位） | 0 | 0 | 0 | 无需提交 |
| site | 0.12.2 | README 0.12.1、CONTRIBUTING 0.11.1 → 0.12.2 | 2 | 2 | 4 | `5040f53af600c869c3a0741733b2ddf636408654` |
| ssh-guard | 0.7.1 | 0.6.0 → 0.7.1 | 2 | 2 | 4 | `cb9f4669edf027dad32dff08dad37ab99423a5a6` |
| ssl | 0.9.1 | 0.9.0 → 0.9.1 | 2 | 2 | 4 | `756a91af6836b531a0a4c3d35f4c68d630f2b7ae` |
| sysconfig | 0.3.2 | 0.1.1 → 0.3.2 | 1 | 2 | 3 | `b3dd4a2f92bd3ebb75d4f11260a941980cf01e08` |
| terminal | 0.2.4 | 0.2.2 → 0.2.4 | 1 | 2 | 3 | `843acf1c7e42c54f97d9fa655ff3ea82f1860c10` |
| waf | 0.9.1 | 0.9.0 → 0.9.1 | 1 | 2 | 3 | `9ac6c4a2a882047a12ea103dc71d835102037514` |
| **合计** | — | — | **13** | **16** | **29** | 8 个本地提交 |

全部提交信息格式：`[agent:docver-b3] docs(<id>): 同步 README/CONTRIBUTING 的 dist 版本至 info.json.version`；提交路径精确为 `-- README.md CONTRIBUTING.md`（一步到位 `git commit -m ... -- <path>`，无 `git add .`）。

## 验证证据（宿主机执行）

1. 基线：`bash kore/scripts/store-check.sh 2>&1 | grep DOC_VERSION_DRIFT` → 本批 9 仓 29 条 WARN（service 0 条）。
2. 替换后复核：`out=$(bash kore/scripts/store-check.sh 2>&1); rc=$?` → `store_check_exit=0`；`drift_warn=0`；`batch3_drift=0`；末段 `[ OK ] 29 个本地 dist 包通过安装期校验`。
3. 逐行 diff 审计：8 仓全部改动行均仅为本仓 `dist/<id>-<旧版本>.tar.gz` → `dist/<id>-<info.json.version>.tar.gz` 的版本号替换，无其它文本改动；每仓 `git show --stat HEAD` 仅含 `README.md` + `CONTRIBUTING.md`。
4. `git status --porcelain`：8 仓提交后为空；`kore-plugin-service` 保留一个既有未跟踪文件 `?? zeroparam_test.go`（非本任务产物，未改动、未提交）。

## 纪律确认

未 push、未 bump、未重建 dist、未重签索引、未动 tag / release；未 git add . / force / amend / reset；未碰运行态；未装包；未改动本批 9 仓以外任何仓库。
