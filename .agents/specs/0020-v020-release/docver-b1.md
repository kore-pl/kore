> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 store-check DOC_VERSION_DRIFT 清理

# docver-b1 — 批次 1（10 仓）文档 dist 版本漂移清理

## 依据与口径

- 判据：`kore/scripts/store-check.sh` §7（G-17）——README.md / CONTRIBUTING.md 全文扫描 `dist/<id>-<ver>.tar.gz`（2–3 段 semver，代码块与正文同源），只比对 `<id> == info.json.id` 的引用，与 `info.json.version` 逐字不等即输出 `DOC_VERSION_DRIFT <id> info=<ver> doc=<ver> (file <file>:<line>)`（WARN 级，只读）。
- 发版规则：`kore/docs/RELEASE.md` §1「纯文档 / 测试、且不改 dist → 不 bump」。README / CONTRIBUTING 不在 dist 包内，改文档不改变 dist sha，故不 bump、不重建 dist、不重签索引、不动 tag / release。
- 权威版本：各仓 `info.json.version`；仅替换 README.md / CONTRIBUTING.md 中本仓 `dist/<id>-<旧版本>.tar.gz` 的版本号，不改其它文本，不改 CHANGELOG.md / info.json / manifest.json。

## 逐仓结果

| id | info.json.version | 文档旧版本 → 新版本 | README 替换 | CONTRIBUTING 替换 | 合计 | 本地 commit sha |
| --- | --- | --- | ---: | ---: | ---: | --- |
| app-deploy | 0.4.4 | 0.4.3 → 0.4.4 | 2 | 2 | 4 | `35862f82503e80033103304238c0984647ebca13` |
| backup | 0.7.2 | README 0.7.1、CONTRIBUTING 0.7.0 → 0.7.2 | 2 | 2 | 4 | `c0f80434611df4b91158fddbb2584fb596948a8b` |
| container | 0.6.8 | 0.6.3 → 0.6.8 | 2 | 2 | 4 | `d31a67dcce4facf3104852082d0aa94dbf25c500` |
| cron | 0.9.2 | 0.9.1 → 0.9.2 | 1 | 2 | 3 | `d20490b1e51f011f43f5684600cc4e499dc2136a` |
| db-mysql | 0.10.1 | 0.7.1 → 0.10.1 | 2 | 2 | 4 | `7da38fef5c6879d81e0db818b506f6e000b38f51` |
| db-postgres | 0.11.1 | 0.11.0 → 0.11.1 | 1 | 2 | 3 | `398513462f00ab65608a84c25ad5c3ab36d65f03` |
| discover | 0.3.3 | 0.3.2 → 0.3.3 | 1 | 2 | 3 | `1e4337e5a8c6ecbd669895202974f1bdee4276d2` |
| dns | 0.6.2 | 0.5.4 → 0.6.2 | 2 | 2 | 4 | `1af08958f9fa6bd0271161270d8bd97fccbabc09` |
| echo | 0.1.8 | 0.1.7 → 0.1.8 | 2 | 2 | 4 | `4ad2d60b797cd0556d9f1b4618d513bf94fd07b3` |
| file | 0.3.8 | 0.3.7 → 0.3.8 | 3 | 2 | 5 | `6b7ce4cdb97d5f1dc3498ded1531f33929425734` |
| **合计** | — | — | **18** | **20** | **38** | 10 个本地提交 |

全部提交信息格式：`[agent:docver-b1] docs(<id>): 同步 README/CONTRIBUTING 的 dist 版本至 info.json.version`；提交路径精确为 `-- README.md CONTRIBUTING.md`，每仓 `git status --porcelain` 提交后为空。

## 验证证据（宿主机执行）

1. `bash kore/scripts/store-check.sh 2>&1 | grep DOC_VERSION_DRIFT`
   - 退出码：0（grep 命中其余批次仓库；本批 10 仓 0 条）。
   - 本批 10 仓过滤结果：`batch1_drift=0`。
2. `out=$(bash kore/scripts/store-check.sh 2>&1); rc=$?` → `store_check_exit=0`；`out | grep DOC_VERSION_DRIFT | grep -E 'kore-plugin-(app-deploy|backup|container|cron|db-mysql|db-postgres|discover|dns|echo|file):'` → 无输出（0 条）。
3. 提交后复核：`git -C kore-plugin-<id> show --stat --format='%h %s' HEAD` 10 仓均仅含 `README.md` + `CONTRIBUTING.md` 两文件，各仓未提交改动数 0。

## 纪律确认

未 push、未 bump、未重建 dist、未重签索引、未动 tag / release；未 git add . / force / amend / reset；未碰运行态；未装包；未改动本批 10 仓以外任何仓库。
