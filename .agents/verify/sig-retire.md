# sig-retire 验收报告（ADR-0063 B1 / B2 / B3）

> 状态: PASS（实现与文档门禁全绿；残余风险见 §5）· 归属: implementer sig-retire · 日期: 2026-11-30 · 任务: task-1
> ADR: `docs/DECISIONS/0063-package-signature-verification.md`（accepted；§12 lead 裁决记录）
> 代码检查点: `8684af9`；文档检查点随本报告同批提交。

## 1. 结论

- **B1**：`kored install --package` 已强制 `--sha256 <64位小写hex>`；缺失 / 非法均退出码 2，合法值传入 `installer.Options.ExpectedSHA256`，摘要不符被 `ErrChecksum` 拒绝；`--scenario` 行为未改。
- **B3**：`signature.go`（`ReadSignature` / `hasSignature`）已删除；`plugins` 记录的 `signed` 字段已删除（旧 JSON 未知字段由 `encoding/json` 忽略）；`plugins.allow_unsigned` 已退役——旧配置键仍被解析器识别但只发显式 WARN，不进入配置结构、不热更、不随迁移导出。
- **B2**：SECURITY / CORE / DATA-MODEL / ROADMAP / PARITY-GAP / RUNBOOK-INSTALL 已按代码事实改齐；ADR-0063 状态改 accepted 并追加 §12；台账已留痕。

## 2. 环境（本机沙箱约束）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
export GOCACHE=$PWD/.verify-gocache-sig       # ~/.cache/go-build 只读，必须改到工作区
export GOMODCACHE=$PWD/.verify-modcache-sig   # ~/go/pkg/mod 的 download 缓存只读，bbolt v1.5.0 未落地
export TMPDIR=/tmp/ksig                       # 仓库内 GOTMPDIR 路径过长会让 UDS bind 报 invalid argument
mkdir -p "$TMPDIR"
```

> 说明：`GOTMPDIR` 放仓库内时，`t.TempDir()` 生成的 UDS 路径超过 Linux `sun_path` 上限，`cmd/kored` / `httpapi` 的进程类测试会 `bind: invalid argument`。这是路径长度环境问题，不是产品行为；改用短 `/tmp` 后全绿。

## 3. 逐项命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `go build ./...` | 0 | 无输出（全部包编译通过） |
| 2 | `go vet ./cmd/kored/... ./internal/core/installer/...` | 0 | 无输出 |
| 3 | `go test -count=1 ./cmd/kored/... ./internal/core/installer/... ./internal/core/config/... ./internal/core/httpapi/...` | 0 | `ok cmd/kored 9.960s` / `ok installer 0.052s` / `ok config 0.012s` / `ok httpapi 6.756s` |
| 4 | `go test -count=1 -run 'TestInstallPackage\|TestInstallUsage\|TestRunScenario' -v ./cmd/kored/` | 0 | `--- PASS: TestInstallPackageRequiresSHA256`（含缺失/长度不足/大写 hex 三个子用例）、`--- PASS: TestInstallPackageSHA256MatchInstalls`、`--- PASS: TestInstallPackageSHA256MismatchRejected`、`--- PASS: TestInstallUsageMarksScenarioOfflineBatch` |
| 5 | `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail` / `结果: 门禁通过（1 WARN 不阻断）` |
| 6 | `bash scripts/secret-check.sh` | 0 | `secret-check: 0 FAIL / 47 处匹配（占位写法 / grep 正则模式均合规，5 WARN）` |
| 7 | `grep -rn "ReadSignature" internal/ cmd/` | 1（零命中） | 无输出；退出码 1 = grep 未匹配，符合「零命中」判据 |
| 8 | 手工 CLI：缺 `--sha256` | 2 | 见 §4 case1 |
| 9 | 手工 CLI：非法 `--sha256` | 2 | 见 §4 case2 |

### 3.1 docs-check WARN 归属

11 份行数越界 WARN 为既有基线，不是本次引入：

```text
docs/CORE.md       HEAD=449  worktree=449
docs/DATA-MODEL.md HEAD=440  worktree=440
docs/SECURITY.md   HEAD=550  worktree=550
```

其余 8 份（DESIGN-REDUCTION / DETAIL 七语种）本轮未改动。`docs-check` 判定不阻断。

## 4. 手工 CLI 输出原文（`go build -o /tmp/ksig/kored ./cmd/kored` 后执行）

### case1：缺 `--sha256`

```text
$ /tmp/ksig/kored install --package /tmp/ksig/nope-0.1.0.tar.gz
missing_exit=2
install: 必须提供 --sha256 <64位小写hex>，用于校验本地包摘要（取得：sha256sum <包>）
用法: kored install --package <tar.gz> --sha256 <64位小写hex>   |   kored install --scenario <预设id>（离线批量，需先停服）
  --package  安装本地插件包 <id>-<version>.tar.gz
  --sha256   本地包 sha256（--package 必填；用 sha256sum <包> 取得 64 位小写摘要）
  ...
退出码: 0 正常 / 2 校验失败 / 3 状态目录或锁 / 4 存储
```

### case2：非法 `--sha256`

```text
$ /tmp/ksig/kored install --package /tmp/ksig/nope-0.1.0.tar.gz --sha256 ABCDEF
invalid_exit=2
install: --sha256 非法："ABCDEF" 不是 64 位小写 hex（0-9a-f），请提供 sha256sum 输出的 64 字符小写摘要
用法: kored install --package <tar.gz> --sha256 <64位小写hex>   | ...
```

## 5. 「CLI 摘要旁路 `.sha256` 不再作为兜底」的精确语义

- `declaredSHA256(path, expected)` 的逻辑是：`expected` 非空 → 立即校验形态并返回，**不会读取** `<包>.sha256` 或 `<包去 .tar.gz>.sha256`。
- `--package` 路径现在在 `runInstall` 强制 `--sha256` 非空并通过 64 位小写 hex 校验，因此该路径**永久走非空分支**，包旁 `.sha256` 兜底对它不再生效。
- 边界必须说清：`--scenario` 离线批量复用 `runPackageInstall` 时仍不要求 `--sha256`（本卡要求「行为不变」），该路径若调用方未给 `ExpectedSHA256`，`declaredSHA256` 仍可能回退到包旁 `.sha256`（不存在则跳过校验）。这是**已知残余**，见 §6 R1；不要把「CLI 一体化」误读成两条路径都已收紧。
- 商店路径（HTTP）不受影响：`ExpectedSHA256` 恒来自已 ed25519 验签索引（ADR-0063 §2.3），摘要不符在 `checkExpectedSHA256` 处返回 `ErrChecksum`。

## 6. 残余风险与未做项（如实）

| ID | 风险 / 未做 | 影响 | 建议 |
| --- | --- | --- | --- |
| R1 | `--scenario` 离线批量仍可在无 `--sha256` 时回退包旁 `.sha256`，两个旁路文件都不存在则不校验 | 管理员显式执行、本地目录输入，非远程可达；但与 `--package` 口径不一致 | 下一卡决定 `--scenario` 是否也要求摘要（或改为按预设/索引解析 id@version 复用 `market.Install`），需同步改 `install_scenario.go` 与测试 |
| R2 | `docs/PLUGIN-PROTOCOL.md` §2.3 / §3.1 仍写 `signature` 可选、M4 强制、`plugins.allow_unsigned` 行为 | 第三方按协议阅读会得到与 ADR-0063 冲突的承诺 | 不在本卡写域；由协议 owner 按 ADR-0063 回写（与 SECURITY §10 同口径） |
| R3 | `internal/core/installer/installer.go` 包注释仍写「不验签（M4）」 | 代码注释残留未来时态，易被读成待实现 | 不在本卡写域（本卡只列 `signature.go` / `record.go`）；建议随下次 installer 改动顺手改为「包级验签已退役（ADR-0063）」 |
| R4 | `docs/CORE.md:122/127` 仍写 `--scenario` 未实现（代码已实现 `runScenarioBatch`） | 与代码不一致的旧表述，非本卡 B2 清单 | 不在本卡范围；由 CORE owner 单独校 |
| R5 | PARITY-GAP 记录的 3 仓「待收录」（`dns` / `container` / `db-postgres` 仓库已升 production、索引未收录）会让 `make presets-check` 的 G-20 depth 一致性 FAIL | `make check` 第 15 段阻断 | 本卡不改索引仓 / 插件仓；需索引收录 + 重签闭环，且 `scripts/depth-level-pending.txt` 为空，不能靠豁免绕过 |
| R6 | `handlers_migrate.go` 实际路径是 `internal/core/httpapi/`（任务卡写域误写成 `internal/core/config/`） | 仅删除了已退役的 `plugins.allow_unsigned` 导出字段；`migrateSchemaVersion` 未 bump，因为 JSON unmarshal 忽略未知字段，旧导出文件仍可导入 | 已在裁决台账注明；如要求 schema 版本严格递增，需另卡评估 |

## 7. PARITY-GAP 现场对账（本卡一并校正）

```bash
cd /home/pt/Work/GolandProjects/kore-pl
python3 - <<'PY'
import json, glob, os
d = json.load(open('kore-plugins/index/plugins.json'))
basic = [p['id'] for p in d['plugins'] if p.get('depth_level') != 'production']
print('index:', len(d['plugins'])-len(basic), 'production /', len(basic), 'basic', basic)
idx = {p['id']: p for p in d['plugins']}
for f in sorted(glob.glob('kore-plugin-*/info.json')):
    r = os.path.dirname(f)[len('kore-plugin-'):]
    info = json.load(open(f)); e = idx.get(r, {})
    if info['version'] != e.get('version') or info.get('depth_level') != e.get('depth_level'):
        print('MISMATCH', r, 'info', info['version'], info.get('depth_level'), 'idx', e.get('version'), e.get('depth_level'))
for dd in sorted(glob.glob('kore-plugin-*/')):
    if not os.path.isdir(dd+'tests/boundary'):
        print('NO boundary:', os.path.basename(dd.rstrip('/')))
PY
```

实测输出（2026-11-30）：

```text
index: 18 production / 6 basic ['integrity', 'dns', 'runtime-node', 'runtime-python', 'db-postgres', 'container']
MISMATCH container info 0.6.2 production idx 0.6.1 basic
MISMATCH db-postgres info 0.6.1 production idx 0.6.0 basic
MISMATCH dns info 0.5.4 production idx 0.5.3 basic
NO boundary: kore-plugin-runtime-node
NO boundary: kore-plugin-runtime-python
```

与 lead 补充口径一致：索引 18/6、仓库 `info.json` 21/3、boundary 仅两仓缺；三仓在途状态已写进 `docs/PARITY-GAP.md` §0 / §1.2 / G03 / G10，并明确 `make presets-check` 会 FAIL，不得写成已完成。
