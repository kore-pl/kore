# v0.2.0 发布执行记录（release-v020 · 阻塞于 A3）
> 里程碑: M5 · 后续已按用户裁决「联动 29 仓抬上界」继续并完成 v0.2.0 发布

> 状态: BLOCKED · 执行者: release-v020 · 时间: 2026-12-24 10:20 CST · 工作区: `/home/pt/Work/GolandProjects/kore-pl/kore`

## A. 版本 bump（0.1.20 → 0.2.0，feat→minor）

### A1/A2 已落盘（未提交）

- `Makefile:29` `VERSION ?= 0.1.20` → `VERSION ?= 0.2.0`
- `cmd/kored/main.go:17` `var version = "0.1.20"` → `var version = "0.2.0"`
- `CHANGELOG.md`：顶部新增空 `## [Unreleased]`；原 `## [Unreleased]` 改为 `## [0.2.0] - 2026-12-24`，补版本说明段（SolidJS + Vite + pnpm 重写、双端面板内核 UI 契约 ADR-0081、前端 100 例、旧原生 JS 删除；协议 `kore.plugin.v1` 未变，按 RELEASE.md §1 为 minor，0.x 主版本不动），其下保留 Added / Changed / Removed 条目。

### A3 门禁：`bash scripts/docs-check.sh` 通过，`make version-check` 失败 → 按「失败即停」停止后续 B/C/D/E

```
$ bash scripts/docs-check.sh > /tmp/docs-check020.log 2>&1; echo "DOCS_CHECK_EXIT=$?"
DOCS_CHECK_EXIT=0
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）

$ make version-check; echo "VERSION_CHECK_EXIT=$?"
[RUN ] version-check（G-14：内核 VERSION=0.2.0 ↔ 插件 requires_kore）
[FAIL] app-deploy               requires_kore=>=0.1.0 <0.2.0 上界不高于内核 0.2.0（区间已不含当前内核）
...（29 个插件仓全部同因失败，含 panel-web / panel-desktop / site 等）
[FAIL] version-check: 内核 VERSION=0.2.0 有 29 项不自洽（29 个插件已核对）
VERSION_CHECK_EXIT=2
make: *** [Makefile:462：version-check] 错误 1
```

## 根因与决策需求

`Makefile:461-514` 的 `version-check` 会扫描 `../kore-plugin-*/info.json` 的 `requires_kore` 区间；当前全部 **29 个插件仓**的上界均为 `<0.2.0`，因此内核升到 `0.2.0` 后区间不再包含当前内核，G-14 自洽断言整体变红。

- 这不是 bump 文件写错（Makefile 与 main.go 已一致，`version-check` 的两者一致性断言通过）。
- 合规解法需跨 29 个插件仓统一抬 `requires_kore` 上界（如 `<0.2.0` → `<0.3.0`）；按 `docs/RELEASE.md` §1/§1.1，改 `info.json` 会改变各插件 dist sha，需同步各插件发版与索引重签，**超出本任务授权范围**。
- 另一口径是维持 `0.1.21`（patch，落在全部 `<0.2.0` 区间内），但与「feat→minor / 0.2.0」的既定版本判定不符，需 lead / 用户拍板。
- 禁止以「在孤立目录跑 version-check 触发 SKIP」等方式绕过门禁。

**等待 lead 决策后再继续 B（提交）→ C（VM 构建打包）→ D（三端推送）→ E（GitHub Release）→ F（收尾）。** 当前未做任何提交、tag、推送或运行态改动。
