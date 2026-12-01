# site 0.11.1 发布侧收口（task-193）

- 执行：agent `site-0111-dist`
- 时间：2026-12-01
- 仓库：`/home/pt/Work/GolandProjects/kore-pl/kore-plugin-site`（branch `develop`）
- 基线提交：`ec14e1a`（0.11.1 功能提交，task-190）

## 1. 版本核对

| 项 | 值 | 结论 |
| --- | --- | --- |
| `info.json.version` | `0.11.1` | 一致 |
| `manifest.json.version` | `0.11.1` | 一致 |
| 两者 id/protocol/requires_kore/capabilities | `site` / `kore.plugin.v1` / `>=0.1.15 <0.2.0` / `["system:admin"]` | 一致（make dist 前置校验通过） |
| `requires_kore` | `>=0.1.15 <0.2.0` | 未变 |

`manifest.json` 已是 0.11.1，本次无需改动，故提交中不含该文件。

## 2. CHANGELOG

`[0.11.1] - 2026-12-01` 段原有内容已覆盖：内联渲染（唯一落点 = vhost 内联受管块）、
删除 `.inc` + include 旁路、校验与内核 tokenizer 同口径（4 条拒绝：`#` 只能出现在 token
起点、引号只能出现在 token 起点、拒 `${...}`、拒 token 中间的 `{` / `}`）、跨仓同源 golden。

缺口：缺「真 nginx E2E」条目，已补 `### 测试` 段（`tests/e2e/site_rewrite_e2e_test.go`：
隔离 `nginx:alpine` 容器上 create → set → curl 301/200 → remove → 404 且 vhost 逐字节回建站形态；
docker 不可用时整体 skip）。**只写文档，未改 E2E 测试本身（评分临近资产，只读）。**

## 3. README

- `make dist` 注释与「发布产物」两处 `site-0.10.2.tar.gz` → `site-0.11.1.tar.gz`。
- 顺带修正 `size_bytes` 说明：原文「仓库里的清单保持 0」与事实不符（打包脚本会把收口值
  写回 `info.json`），改为「打包脚本把收口值写回仓库清单，因此重复执行幂等」。

## 4. dist 产物

| 项 | 值 |
| --- | --- |
| 产物 | `dist/site-0.11.1.tar.gz`（+ `.sha256`） |
| sha256 | `f337f29c82cd6fc6d15f81ed7c470cadc0affd8f346a924f4d6a349ff0b26df1` |
| 包体大小 | `2997041` 字节 |
| 两次 `make dist` | **sha 完全相同**（RUN1_EXIT=0，RUN2_EXIT=0） |
| 包内 `info.json.size_bytes` | `2997043`（与包体实际差 2 字节，在 Makefile 设计的 ±2 收敛阈值内） |

包内条目（`tar -tvzf`）：

```
-rw-r--r-- 0/0    3792 1970-01-01 08:00 info.json
drwxr-xr-x 0/0       0 1970-01-01 08:00 bin/
-rwxr-xr-x 0/0 7245986 1970-01-01 08:00 bin/site
-rw-r--r-- 0/0     151 1970-01-01 08:00 SHA256SUMS
```

## 5. 包内复核

- `sha256sum -c SHA256SUMS`：`info.json: OK`、`bin/site: OK`。
- 包内 `info.json` 与仓库 `info.json` 逐字节相同（dist 幂等回写后一致）。
- `version`：`0.11.1`；`id`：`site`；`protocol`：`kore.plugin.v1`。
- `method_capabilities`：28 个方法（`system:read` / `system:admin` 齐全，含
  `site.rewrite.get/set/remove` 与 `site.getRewrite/setRewrite`）。
- `root_actions` 6 条：`nginx-test`、`nginx-reload`、`nginx-dump`、`vhost-write`、
  `vhost-write-v1`、`vhost-delete`（均带 argv / file_write / file_delete 与 target 声明）。
- 包内无 `rewrite.d` / `.inc` 旁路产物（0.11.1 已删除该落点）。

## 6. 验证与退出码

| 命令 | 退出码 |
| --- | --- |
| `mkdir -p /tmp/gocache-sd /tmp/gotmp-sd` | 0 |
| `GOWORK=off GOCACHE=/tmp/gocache-sd GOTMPDIR=/tmp/gotmp-sd go test ./...` | **0** |
| `make dist`（第 1 次） | 0 |
| `make dist`（第 2 次） | 0 |

`go test ./...` 输出：`kore-plugin-site` ok、`tests/boundary` ok、`tests/e2e` no test files、
`tests/fault` ok。

## 7. 提交

- commit：`07cb1ca83665a5c2c30ac5542177696e42b8fa35`
- subject：`[agent:site-0111-dist] chore(site): 0.11.1 发布产物核对与文档版本对齐（task-193）`
- 改动文件（精确 `git add`，未 `git add .`）：`CHANGELOG.md`、`README.md`、`info.json`
  （`info.json` 仅 `size_bytes` 由 2973598 → 2997043）。
- `git status --porcelain` 提交后为空；未 push、未 amend。

## 8. 残余 / 未覆盖

1. **包内 `size_bytes` 与包体差 2 字节**：打包脚本按 ±2 容差收口（gzip 长度对数字位抖动），
   非严格相等；若要求逐字节自指，需要改 Makefile 机制，不在本卡范围。
2. **README 的 docker E2E 清单未列 `TestDockerNginxCustomRewrite`**（0.11.0 起就未列），
   本次只改发布产物文件名，未扩大改动；建议后续单开文档卡补齐。
3. **未跑 `make check`**（gofmt/vet/race）：本卡无 Go 代码改动，验收口径为 `go test ./...`；
   release 前的全量门禁仍建议按 CI 口径另跑一次。
4. **`dist/` 旧包未清理**：0.1.0–0.10.2 历史产物仍在（`.gitignore` 忽略，不入库）；
   删除历史产物属于不可回滚操作，未做。
5. **未 push**：按任务卡要求只提交不推送。
6. 本文件位于内核仓 `kore/.agents/verify/`（`kore-pl/kore`），随本卡单独提交入库；提交只含本文件，不夹带 kore 仓内其他 agent 的未提交改动。
