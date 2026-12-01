# site CONTRIBUTING 版本漂移修复（task-196）

- 执行：agent `site-contrib-fix`
- 时间：2026-12-01
- 仓库：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site`（branch `develop`）
- 基线提交：`07cb1ca`（`[agent:site-0111-dist]` task-193）
- 真源：`info.json.version = 0.11.1`；实产 `dist/site-0.11.1.tar.gz`，sha256 `f337f29c82cd6fc6d15f81ed7c470cadc0affd8f346a924f4d6a349ff0b26df1`，文件大小 2997041

## 1. Before（修复前）

```
$ cd kore && bash scripts/store-check.sh ../kore-plugin-site
[OK] kore-plugin-site (desc-source: name)
[WARN] kore-plugin-site: DOC_VERSION_DRIFT site info=0.11.1 doc=0.10.2 (file CONTRIBUTING.md:29)
[WARN] kore-plugin-site: DOC_VERSION_DRIFT site info=0.11.1 doc=0.10.2 (file CONTRIBUTING.md:47)
store-check: 1 pass, 0 fail, 2 warn
exit=0
```

判据出处：`scripts/store-check.sh` 第 7 条 `DOC_VER_RE = dist/<id>-<ver>.tar.gz` 全文逐行比对
`info.json.version`，不带 `dist/` 前缀的 tag 示例不在正则内（故 `:46` 的 `v0.10.2` 不报 WARN，
但同属版本示例漂移）。

全仓 grep（排除 `.git` / `dist` / 二进制）：

```
$ grep -rn "site-0\.10\.2\|0\.10\.2" . --exclude-dir=.git --exclude-dir=dist
./CONTRIBUTING.md:29   | `make dist` | 打包 `dist/site-0.10.2.tar.gz` 与同名 `.sha256` |
./CONTRIBUTING.md:46   3. 打 tag `v0.10.2`（形如 `vX.Y.Z`），推 tag 触发 release 产物。
./CONTRIBUTING.md:47   4. `make dist` 产出 `dist/site-0.10.2.tar.gz` + `.sha256`；…
./CHANGELOG.md:73      ## [0.10.2] - 2026-12-01
```

结论：README.md 已是 0.11.1（第 210/254 行），无需改动；CHANGELOG 的 `[0.10.2]` 是历史条目，
保留不动；`dist/site-0.10.2.tar.gz{.sha256}` 是历史发布产物，非文档，未触碰。

## 2. After（修复后）

只改 `CONTRIBUTING.md` 一个文件（3 行）：

| 位置 | before | after |
| --- | --- | --- |
| `CONTRIBUTING.md:29` | ``dist/site-0.10.2.tar.gz`` | ``dist/site-0.11.1.tar.gz`` |
| `CONTRIBUTING.md:46` | tag 示例 ``v0.10.2`` | tag 示例 ``v0.11.1`` |
| `CONTRIBUTING.md:47` | ``dist/site-0.10.2.tar.gz`` | ``dist/site-0.11.1.tar.gz`` |

`git show --name-only` 只有 `CONTRIBUTING.md`；未改代码 / 测试 / info.json / manifest.json / dist 产物
（`git diff` 只含文档）。

## 3. 复核 store-check

```
$ cd kore && bash scripts/store-check.sh ../kore-plugin-site
[OK] kore-plugin-site (desc-source: name)

DIST 检查(按 dist 文件计): 16 一致 / 0 缺件跳过 / 5 索引未收录跳过
store-check: 1 pass, 0 fail, 0 warn
exit=0
```

无 DOC_VERSION_DRIFT。另跑默认全量扫描（`bash scripts/store-check.sh`，24 个插件仓）：

```
store-check: 24 pass, 0 fail, 0 warn
exit=0
```

全仓已无 DOC_VERSION_DRIFT。

## 4. 提交

| 项 | 值 |
| --- | --- |
| commit sha | `0f7447b411a356112c10ba85ad30482b37d96254`（短 `0f7447b`） |
| subject | `[agent:site-contrib-fix] docs(site): CONTRIBUTING dist/tag 版本示例对齐 0.11.1（task-196）` |
| DCO | `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（`git commit -s`） |
| 改动文件 | `CONTRIBUTING.md`（+3/-3） |
| 推送 | 未 push（按任务卡要求） |

## 5. 遗留观察（本卡未动，超出「只改文档」范围）

- `info.json.size_bytes = 2997043`，实产 dist 文件与 `kore-plugins/index/plugins.json` 记录均为
  `2997041`（差 2 字节）。属元数据 / 发布侧，非文档；需另卡确认后修，避免同 `id@version` 的
  size 口径不一致。
- `kore/.agents/verify/*` 中若干历史验收记录含旧版本字符串（task 归档，不回写）。
