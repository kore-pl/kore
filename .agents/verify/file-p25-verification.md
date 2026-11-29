# G-09 独立复核：file 插件 P2-5「空 data_base64 谎报成功」修复

日期：2026-11-29 14:04–14:12（Asia/Shanghai）｜Verifier：`file-p25-verifier`（G-09，非 file-p25 实现者）｜工作目录 `/home/pt/Work/GolandProjects/kore-pl`

> 复核对象：两仓提交 `kore-plugin-file@6a3f764`（`[agent:file-p25] fix(file): 修 writeRange 缺 data_base64 谎报成功（0.3.7）`）与 `kore-plugins@2f84392`（`[agent:file-p25] chore(index): 同步 file 0.3.7`）。
> 硬纪律遵守：全程只读研判 + 只读复跑，唯一写入为本报告；未改代码、未启服务、未联网、未 push、未碰 `.kore-local-*` / 宿主；临时 GOCACHE 均在单次调用内建删，无残留。

## 0. 总评：**PASS**

| 断言组 | 结论 |
| --- | --- |
| ① 源码修复（空 data_base64→E_INVALID / offset>size 不变 / schema 与纯 Go） | **PASS** |
| ② 单测独立复跑（4 项命令 + 读断言覆盖，非只看绿） | **PASS** |
| ③ 版本涟漪 0.3.6→0.3.7（info/manifest/CHANGELOG，requires_kore 不变） | **PASS** |
| ④ dist 四处 sha 一致 + size 偏差 + tar 条目/包内版本 | **PASS** |
| ⑤ 索引重签 + validate-index 全量验签 + market-check + presets | **PASS** |
| ⑥ git 提交结构 / DCO / 未 push / 他人 dirty / 临时缓存清理 | **PASS** |

六组断言全部成立，无回归，无谎报：**P2-5 确已真实修复**。

---

## ① 源码修复坐实

- `internal/fileop/edit_range.go:157-165`：base64 解码后新增显式空串守卫：
  ```go
  data, perr := decodeBase64Payload(p.DataBase64)
  if perr != nil { return nil, perr }
  // 空 data_base64 解码为 0 字节且无错；若放行会走到「len(data)>0 才写」之外仍返回 200 written=0，
  // 把「传 content/length 错参」谎报成成功。这里显式拒绝，指引正确参数；不接收 content/length。
  if p.DataBase64 == "" {
      return nil, invalid("请传 data_base64；本方法不接收 content/length，若需清空请用 file.write")
  }
  ```
  `invalid()`（`errors.go:97-99`）构造 `pluginapi.Error{Code: pluginapi.E_INVALID, ...}` → 内核映射非 200。文案含「请传 data_base64」且远超 8 字（满足 G-33 A3）。
- `offset>size` 跳空写守卫仍在（现位于 `:187-189`，因上方插入 5 行而下移，内容未改）：`if p.Offset > info.Size() { return nil, conflict("offset 超过当前文件大小（不允许跳空写，避免补零损坏）") }` → E_CONFLICT。`git show 6a3f764` 的完整 diff 证明该块**零改动**。
- schema / 字段名 / 方法名未动：diff 中 `writeRangeParams`、`WriteRangeResult`、`callWriteRange` 签名、`readRange` 相关结构、方法注册（`call.go`）均无变更；`data_base64` 作为唯一写入载荷字段保持不变（不接收 content/length，未新增字段 → 不触 G-24）。
- 纯 Go、无 web：`git ls-files` 无 `.html/.js/.ts/.vue/.css` 或 `web/` 文件；`go.mod` 仅依赖 `kore/pkg/pluginapi` 与标准库 → 不触 G-28。

=== 6a3f764 精确 diff 文件清单（5 个）===
`CHANGELOG.md` / `info.json` / `internal/fileop/edit_range.go` / `internal/fileop/edit_range_test.go` / `manifest.json`。核心代码 net 增 5 行守卫，其余为测试与版本元数据。

## ② 单测独立复跑（命令 + 退出码，断言逐条读）

沙箱默认 `GOCACHE=/home/pt/.cache/go-build` 只读（首跑 `open .../36/...-d: read-only file system`），改用 `/tmp/gocache-p25-verify-$$` 在同一次 bash 调用内建删（trap cleanup），复跑后确认无残留。以下退出码均为独立复跑所得：

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `gofmt -l .` | — | 输出为空（clean） |
| `GOWORK=off go test -count=1 -timeout 200s -v -run 'TestWriteRange(MissingDataBase64Rejected\|ValidBase64StillSucceeds\|OffsetGtSizeStillConflict)$' ./internal/fileop/` | 0 | 3 用例 + 3 子用例全 PASS |
| `GOWORK=off go test -count=1 -timeout 300s ./...` | 0 | 5 包全 ok |
| `make check` | 0 | gofmt clean + `go vet` + `go test ./...` 5 包 ok + `-race` boundary ok |

三用例详细输出（verbose）：
```
--- PASS: TestWriteRangeMissingDataBase64Rejected (0.00s)
    --- PASS: .../完全不传 (0.00s)
    --- PASS: .../误传_content/length (0.00s)
    --- PASS: .../显式空串 (0.00s)
--- PASS: TestWriteRangeValidBase64StillSucceeds (0.00s)
--- PASS: TestWriteRangeOffsetGtSizeStillConflict (0.00s)
```
`go list ./...` 确认恰 5 包：根包 / `internal/fileop` / `tests/boundary` / `tests/e2e` / `tests/fault`，全量 `go test ./...` 逐一 ok。

**断言覆盖逐条核对（读了断言源码，非只看绿）**：

1. `TestWriteRangeMissingDataBase64Rejected`：三子用例参数分别为 `{"path":"f.bin","offset":0}`（完全不传）、`{"path":"f.bin","offset":0,"content":"xyz","length":3}`（误传 content/length）、`{"path":"f.bin","offset":0,"data_base64":""}`（显式空串）。每条断言：`perr != nil` → `perr.Code == pluginapi.E_INVALID`（非 200）→ `strings.Contains(perr.Message, "请传 data_base64")` → 读回 `f.bin` 与原始 `base` 逐字节相等（文件不变）。**四重断言均覆盖**。
2. `TestWriteRangeValidBase64StillSucceeds`：offset=5 写 `b64("xyz")`，断言 `r.Written == 3`、落盘内容为 `01234xyz89ABCDEFGHIJ`、`r.SHA256 == shaOf(want)`、`r.Size == len(want)`。**written=3 / 内容 / sha256 / size 四项一致均断言**。
3. `TestWriteRangeOffsetGtSizeStillConflict`：文件 `abc`，offset=10 写 `x`，断言 `perr.Code == pluginapi.E_CONFLICT` 且读回文件仍为 `abc`。**E_CONFLICT + 文件不变均断言**。

辅助函数 `mustCall`/`jsonRaw`/`b64`/`shaOf` 均已读，断言真实有效（非 mock 掉核心路径：`Call(...)` 走真实入口，`root=t.TempDir()` 隔离）。

## ③ 版本涟漪 0.3.6 → 0.3.7（patch）

- `info.json`：`"version": "0.3.7"`（基线 0.3.6）；`manifest.json`：`"version": "0.3.7"`（基线 0.3.6）。`CHANGELOG.md` 顶部新增 `## 0.3.7 — 2026-11-29` 条目，逐条记载根因/修复/不变项/测试。
- `requires_kore`：当前 info.json 与 manifest.json 均为 `">=0.1.0 <0.2.0"`，与基线 `git show 659f75b` 中的两个文件**逐字相同** → 未变。
- `size_bytes`：info.json 自指 `1698229`（基线 1697596），与包体实测 1698230 差 1（见 ④，在 ±2 内）。

## ④ dist 四处 sha 一致 + size + tar 条目

| 来源 | sha256 | 判定 |
| --- | --- | --- |
| `dist/file-0.3.7.tar.gz.sha256` | `f5920acd1c51fa0243f576c83a28e89bea4f6dcbd94fabfad48abadc11bdbb70` | 基准 |
| 实算 `sha256sum dist/file-0.3.7.tar.gz` | 同上 | MATCH |
| `index/plugins.json`（file@0.3.7） | 同上 | MATCH |
| `index/versions.lock.json`（file@0.3.7） | 同上 | MATCH |

- size：实测 `stat -c%s` = **1698230**；包内 info.json 自指 `size_bytes` = **1698229**；delta = **1**（在 ±2 内，符合 Makefile 自指收敛口径）。
- tar 条目（`tar -tzf`）：`info.json` / `bin/` / `bin/file` / `SHA256SUMS` —— 三项要求条目齐全。
- 包内 `info.json` 的 `"version"` = **0.3.7**。
- 包内 `SHA256SUMS` 两行（info.json=72169c56…，bin/file=e3efee96…），解包到临时目录 `sha256sum -c SHA256SUMS` → 两行均 `OK`（exit 0），临时目录已删除。

## ⑤ 索引重签与校验

`2f84392` 精确 6 文件（diff 逐项确认）：`index/plugins.json`（file 版本/size/sha/download_url 更新）、`index/plugins.json.sig`（重签，二进制变化）、`index/versions.lock.json`（追加 file@0.3.7）、`market/plugins.js`（重建，file→0.3.7）、`presets/db-only.json`（file pin 0.3.7）、`presets/full.json`（file pin 0.3.7）。

独立复跑（均在 `kore-plugins` 仓，全部 exit 0）：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/validate-index.sh`（默认全量 ed25519 验签） | 0 | schema/必填/id 唯一/sha 格式通过（24 条）；版本单调/同版本唯一 sha（24 条）；预设引用 47 条；market 逐字节一致（24 个）；ed25519 验签通过；索引校验全部通过 |
| `bash scripts/build-market.sh --check`（只读比对，不写文件） | 0 | market/plugins.js 与索引逐字节一致（24 个插件） |
| `bash scripts/validate-presets.sh` | 0 | 8 预设逐项 [OK]；汇总 8 预设 / 24 插件 / 0 FAIL / 0 WARN |
| `make check`（presets-check + validate-index） | 0 | 同上两组全绿 |

预设 file pin：`presets/db-only.json` = 0.3.7（enabled）、`presets/full.json` = 0.3.7（disabled）——与索引一致。校验脚本执行后检查 `.validate-pub.der` 无残留（trap 清理生效）。

## ⑥ 提交结构 / DCO / 未 push / 他人 dirty / 临时缓存

- **file `6a3f764`**：`git show --stat` 精确 5 文件（见 ① 清单）；`git show -s --format` 显示 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`（DCO 齐）。
- **plugins `2f84392`**：`git show --stat` 精确 6 文件（见 ⑤ 清单）；DCO `Signed-off-by: pengtang1024 <pengtang1024@qq.com>` 齐。
- **未 push**：file `rev-list --left-right --count origin/main...HEAD` = `0 1`（origin/main=`659f75b`，HEAD 领先 1）；plugins = `0 1`（origin/main=`6f64259`，HEAD 领先 1）。与任务给定的远端哈希 `659f75b` / `6f64259` 一致。
- **他人 dirty 原样保留**（时间戳均早于本次 P2-5 工作 2026-11-29 13:59，未触碰）：
  - file 仓：`?? internal/fileop/zeroparam_test.go`（2026-11-24 20:43，3540 B）——未纳入我的提交。
  - plugins 仓：`?? .tmp-validate-out.txt`（11-25 19:18）、`?? dist/`（11-26，内含 kore-plugins-0.1.0.tar.gz 等）——原样保留。
  - kore 仓：11 个 ` M` 跟踪文件 + 多个 `??`（含 `.agents/verify/.tmp-korep2/`，另一 agent 2026-11-29 14:04+ 的在途产物）——只读，未改动。
- **临时 GOCACHE 清理**：本次复跑所用 `/tmp/gocache-p25-verify-*` 与 `/tmp/p25-tarcheck-*` 均由 trap/显式 `rm -rf` 在同次调用内删除，复查为 `(none - cleaned)`；工作区顶层 `.gocache-*`/`.tmp-*` 目录 mtime 均早于 2026-11-29，无 P2-5 新增残留。

---

## 结论

P2-5「空 data_base64 从 200 written0 谎报成功」的修复在源码、单测、版本、dist、索引、git 六个维度全部坐实，合法 base64 路径与 offset>size 语义均无回归。未发现任何断言不成立或回归项。
**Verifier 判定：PASS（修复真实，非谎报）**。
