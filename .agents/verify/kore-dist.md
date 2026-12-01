> 状态: verified · 归属: kore-dist（发布执行 worker）· 更新: 2026-12-01 · 里程碑: M5
> 任务: task-122 · 工作目录: `/home/pt/Work/GolandProjects/kore-pl/kore`
> 写域: `scripts/release.sh`、`docs/RELEASE-NOTES-0.1.15.md`、本报告
> 口径: 命令原文 + 退出码 + 实测 sha/size，全部实跑；**未 push、未打 tag、未建 release、未 amend、未 `git add .`**；`dist/` 产物不入库；未触碰运行态（8787 / `.kore-local-*` / `bin/kored`）。

# kore 0.1.15 瘦包构建与 release.sh 资产预检（task-122）

## 0. 结论

| 项 | 结果 |
| --- | --- |
| 两次构建同 sha | **是**：`kored` 与 `dist/kore-0.1.15.tar.gz` 两次构建逐字节一致（`cmp` exit 0） |
| 瘦包 | `dist/kore-0.1.15.tar.gz` **5,194,805 B** / `b525448f39e3a5a4929f383a0e43e980d269178838ed12cdecae63715c8f776b` |
| 五目标产物 | `make cross` 两次，5 个 `bin/kored-*` sha 逐字一致（exit 0 ×2） |
| 包内容 | `tar -tzf` = `kore-0.1.15/` + `checksums.txt` + `kored`；解包 `sha256sum -c checksums.txt` = `kored: OK` |
| release.sh dry-run | **exit 0**，`[ OK ] kore dist 已就绪 …（sidecar + release notes 资产表逐字一致）`，无 `[CMD]` 构建行 |
| docs-check | **exit 0**（`5 pass, 1 warn, 0 fail`） |
| 提交 | 主提交 `21145b0…`（完整 sha 见 §7）（脚本 + notes + 本报告）；本报告回填提交见 `git log -1 -- .agents/verify/kore-dist.md`，不 amend |

## 1. 基线（开工前实测）

| 项 | 实测 |
| --- | --- |
| 分支 / HEAD | `main` / `002703a61be8ac399e7167d8b2ca3bdce27043fe`（`[agent:final-gate-r14]`，构建期间未移动） |
| tracked 树 | 开工前 `git status --porcelain --untracked-files=no` 为空（干净）；编辑期间出现第三方并发改动 `scripts/fault-synthetic-pending.txt`（非本任务，未触碰，其 owner 随后已提交） |
| 目标 tag | `v0.1.15` 本地不存在 |
| 既有 dist | 最新为 `dist/kore-0.1.13.tar.gz`；`kore-0.1.15` 无任何 dist |
| 工具链 | `go version go1.26.8 linux/amd64`、GNU tar 1.35、GNU bash 5.3.9 |
| 版本声明 | `Makefile:29 VERSION ?= 0.1.15`；`cmd/kored/main.go` 注入后 `kored version` = `kored 0.1.15` |
| 运行态二进制 | `bin/kored` sha `751207ada37765c19c0e7170ae31d80581f9efcd07c140c1a6baf818ca01b7c8` / 13,521,058 B / mtime 2026-11-30 14:16:46，**本轮未覆盖**（G-29） |

## 2. 固定 recipe（两次构建，逐字节复现）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
make web-dist                     # embed 所需 web/dist（gitignored），先同步源码

# 构建 kored（Go 侧与 Makefile 同源：CGO_ENABLED=0 + GOAMD64=v1 + trimpath + buildvcs=false + -s -w）
GOCACHE=/tmp/gocache-kdist GOTMPDIR=/tmp/gotmp-kdist \
GOWORK=off CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" \
  go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.15" \
  -o /tmp/kdist-bN/kored ./cmd/kored

# 瘦包 staging：包内仅 kored + checksums.txt
mkdir -p /tmp/kdist-bN/pkg/kore-0.1.15
cp /tmp/kdist-bN/kored /tmp/kdist-bN/pkg/kore-0.1.15/kored
( cd /tmp/kdist-bN/pkg/kore-0.1.15 && sha256sum kored > checksums.txt )

# 归一化打包（消除 mtime / owner / 排序 / gzip 头的不确定性；与插件仓 make dist 同口径）
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX' \
  -C /tmp/kdist-bN/pkg -cf - kore-0.1.15 | gzip -9n > /tmp/kdist-bN/kore-0.1.15.tar.gz
```

`N=1`、`N=2` 两次独立目录构建。归一化参数是本轮为满足「两次同 sha」新增的：历史 kore 包未归一化，tar 内 mtime 随构建时刻变化，只能断言二进制 sha；本轮按插件仓 `make dist` 既有可复现口径（`--sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner` + `gzip -9n`）补齐，包内文件形状不变。

### 2.1 两次构建实测

| 产物 | build 1 | build 2 | 比对 |
| --- | --- | --- | --- |
| `kored` sha256 | `402454a7762a38cfb6631f0df98d06d9ff5fc6133287215199d108a23b2924c0` | 同左 | `cmp` exit 0 |
| `kored` size | 13,705,378 B | 同左 | 一致 |
| `kore-0.1.15.tar.gz` sha256 | `b525448f39e3a5a4929f383a0e43e980d269178838ed12cdecae63715c8f776b` | 同左 | `cmp` exit 0 |
| `kore-0.1.15.tar.gz` size | 5,194,805 B | 同左 | 一致 |
| `checksums.txt` | 72 B，`402454a7…  kored` | 同左 | 一致 |

## 3. 五目标产物（`make cross` ×2）

```bash
GOCACHE=/tmp/gocache-kdist GOTMPDIR=/tmp/gotmp-kdist GOWORK=off CGO_ENABLED=0 \
  GOAMD64=v1 GOARM64=v8.0 make cross   # 执行两次
```

两次均 exit 0，末行 `[OK] 交叉产物: linux-amd64 · linux-arm64 · windows-amd64.exe · darwin-arm64 · darwin-amd64`；两次 `sha256sum bin/kored-*` 的 diff 为空。

| 目标 | 文件 | size (B) | sha256 |
| --- | --- | ---: | --- |
| linux/amd64 | `bin/kored-linux-amd64` | 13,705,378 | `402454a7762a38cfb6631f0df98d06d9ff5fc6133287215199d108a23b2924c0` |
| linux/arm64 | `bin/kored-linux-arm64` | 12,910,754 | `32873d709fd9fd0b284ba8c7a77253050e561a79f02c845ed51d45603ccc97d8` |
| windows/amd64 | `bin/kored-windows-amd64.exe` | 13,943,808 | `ee95effa4554f66096063081bc0b8f368ba4d361b66c7627ce7f1d1474b22eba` |
| darwin/arm64 | `bin/kored-darwin-arm64` | 12,961,682 | `db3770d4e437cd18a1d9954849b90dd6d312f94e2d2c17c26a121cccb6cbb7b1` |
| darwin/amd64 | `bin/kored-darwin-amd64` | 13,783,216 | `7a44eef98e31595a2a9fda7a0fdec23e38f7313c5d8101a0aea6b2e5e2a1af51` |

`bin/` 被 `.gitignore:6 /bin/` 忽略，五产物是构建产物、不是 release 资产（对外仍挂单个 Linux amd64 瘦包）；`bin/kored` 未被读写。

## 4. dist 资产（已生成，未入库）

| 资产 | size | sha256 |
| --- | ---: | --- |
| `dist/kore-0.1.15.tar.gz` | 5,194,805 B | `b525448f39e3a5a4929f383a0e43e980d269178838ed12cdecae63715c8f776b` |
| `dist/kore-0.1.15.tar.gz.sha256` | 90 B | 内容 `b525448f…  dist/kore-0.1.15.tar.gz`，`sha256sum -c` = OK |

`tar -tzf dist/kore-0.1.15.tar.gz`（exit 0）：

```text
kore-0.1.15/
kore-0.1.15/checksums.txt
kore-0.1.15/kored
```

包内自校验（解包到临时目录后执行）：

```text
$ sha256sum -c checksums.txt
kored: OK
$ ./kored version
kored 0.1.15
协议 kore.plugin.v1
$ gzip -t dist/kore-0.1.15.tar.gz   # exit 0
```

`dist/kore-0.1.15.tar.gz` 与 build 1、build 2 的临时包 `cmp` 均 exit 0；`git status` 中为 `??` untracked，未 `git add`。

## 5. release.sh 变更（资产存在 → 预检；缺失 → 构建分支）

改动 85 行（+69/−16），三处：

1. **共用判定 `kore_pkg_meta()`**：tar + sidecar 存在、sidecar sha == 包体 sha；返回 1（缺失）/ 2（sha 不一致），导出 `KORE_SHA` / `KORE_SIZE`。预检 4/7 与序列 A 共用，消除两处重复判定。
2. **预检 4/7 强化**：新增 `kore_notes_meta()` 读取 `docs/RELEASE-NOTES-<ver>.md` 资产表的 `<sha256> <size>` 并与包体逐字比对；不一致 `die`（fail-closed），无资产表只 `WARN` 不阻断。侧车文件名/格式不再被忽略（sha 从 sidecar 首列读取并比对）。
3. **序列 A 构建分支**：仅当包缺失或 sidecar 不一致时进入；dry-run 打印 4 条 `[CMD ]`（`make build BIN=dist/kore-<ver>/kored` + `checksums.txt` + 归一化 tar + sidecar），真实执行同命令并在构建后回校 sidecar 与 notes 资产表。资产就绪时打印 `[ OK ] kore 包已就绪 … sha=… size=… B`，不再规划任何构建命令。

### 5.1 正例（资产就绪，acceptance 命令）

```bash
cd /home/pt/Work/GolandProjects/kore-pl/kore
GOCACHE=/tmp/gocache-kdist GOTMPDIR=/tmp/gotmp-kdist bash scripts/release.sh --dry-run
```

**exit 0**，关键输出：

```text
== 预检 4/7 · 版本 / dist / 索引一致性 ==
[ OK ] kore dist 已就绪 sha=b525448f size=5194805（sidecar + release notes 资产表逐字一致）
...
== 序列 · kore v0.1.15（v0.1.15） ==
[ OK ] kore 包已就绪: dist/kore-0.1.15.tar.gz sha=b525448f size=5194805 B
  [PLAN] git -C '…/kore' tag -a 'v0.1.15' '002703a6…' -m 'kore v0.1.15: release via scripts/release.sh'
...
[RESULT] dry-run 完成：预检 26 项通过，规划 31 条命令，0 个写操作。
```

无 `[CMD ] make …` / `[CMD ] tar …` 构建行（对比基线：包缺失时为预检 24 项 / 规划 32 条命令，并在序列 A 打印构建命令）。

### 5.2 反例（可逆模拟，均已还原）

| # | 模拟 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| T1 | notes 资产表 sha 改 1 位 | **1** | `[FAIL] kore dist sha 与 release notes 资产表不一致（dist=b525448f… notes=b525448f…77ff）` |
| T2 | `mv dist/kore-0.1.15.tar.gz.sha256` 临时移走 | **0** | `[WARN] kore 包缺失或 sidecar 不一致 → 走构建分支`，打印 4 条 `[CMD ]`（含归一化 tar），`RESULT 预检 9 项通过，规划 10 条命令` |
| T3 | sidecar 首列 sha 改 1 位 | **1** | `[FAIL] kore dist sha 与 sidecar 不一致（dist=b525448f… sidecar=b525448f…77ff）` |

三例跑完后 `git status` 与文件 sha 已复核还原（notes、sidecar 均回到有效值）。

## 6. 验证汇总（命令 + 退出码）

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `bash -n scripts/release.sh` | 0 | 语法通过 |
| `GOCACHE=/tmp/gocache-kdist GOTMPDIR=/tmp/gotmp-kdist bash scripts/release.sh --dry-run` | **0** | 预检 26 项 / 规划 31 条 / `kore dist 已就绪` / `kore 包已就绪` |
| `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（WARN 为存量文档行数越界） |
| `tar -tzf dist/kore-0.1.15.tar.gz` | 0 | 3 个条目：目录 + `checksums.txt` + `kored` |
| `sha256sum -c checksums.txt`（解包后） | 0 | `kored: OK` |
| `sha256sum -c dist/kore-0.1.15.tar.gz.sha256` | 0 | `dist/kore-0.1.15.tar.gz: OK` |
| `gzip -t dist/kore-0.1.15.tar.gz` | 0 | 压缩流完整 |
| `make cross`（×2，验收 env） | 0 / 0 | 五目标全仓编译 + 五产物；两次 sha 一致 |
| two-build `cmp kored` / `cmp tar.gz` | 0 / 0 | 逐字节一致 |

## 7. 提交与写域核对

| 提交 | 内容 |
| --- | --- |
| `21145b02791a0ace87810f6ee14f0d7acc1b13cc` | `[agent:kore-dist] feat(release): 预置 0.1.15 瘦包与资产预检（task-122）`；`scripts/release.sh`、`docs/RELEASE-NOTES-0.1.15.md`、本报告 |
| 回填提交 | 仅改本报告 §0/§7 的主提交 sha 占位 → 回填提交 sha，不 amend |

- 提交用临时索引（`GIT_INDEX_FILE` + `git read-tree HEAD`）精确加入上述 3 个路径；**未 `git add .`、未 amend、未 push**；
- `git show --stat` 只含写域 3 文件；`dist/kore-0.1.15.tar.gz` 与 `.sha256` 保持 untracked，未入库；
- 工作区同时存在第三方并发改动 `scripts/fault-synthetic-pending.txt`（`M`，非本任务），未纳入本次提交。

## 8. 残余与边界（如实声明）

1. **`--yes` 真实执行链未跑**：本轮只验证 dry-run 与可逆反例；`git tag` / 三端 push / `gh release create` / 索引推送均未发生（需用户当次授权 + 发版窗口冻结）。序列 A 的构建命令已在等价环境中手工实跑（即本瘦包），但未通过 `release.sh --yes` 触发。
2. **打包口径与历史包差异**：本轮为「两次同 sha」对 tar 元数据做归一化（mtime=0 / owner=0 / 排序 / `gzip -9n`），包内文件形状与历史 `kore-<ver>/{kored,checksums.txt}` 一致；历史 0.1.x 包未归一化，tar 元数据不同属预期。下游若只校验包内 sha（`checksums.txt`）与 entry 列表，不受影响。
3. **`docs/RELEASE.md §6.2` 未同步**：该文件第 4 条仍写「已在包则校 sidecar」，未提 notes 资产表 sha/size 比对——不在本任务写域，建议后续任务补一句口径，避免文档滞后于脚本。
4. **五目标产物不入 release**：仍只挂单个 Linux amd64 瘦包；`bin/kored-*` 为 gitignored 构建产物。
5. **`/tmp` 缓存**：`GOCACHE=/tmp/gocache-kdist`、`GOTMPDIR=/tmp/gotmp-kdist` 为本轮验收环境；临时构建目录 `/tmp/kdist-b1|b2`、日志 `/tmp/kdist-*.log` 均在临时区，未进仓库。
6. **并发工作区**：构建期间 HEAD 稳定在 `002703a`；提交时父提交已是并发轨道的 `0c33ddc`（pg-real 文档提交，未触及本任务文件）。第三方 `scripts/fault-synthetic-pending.txt` 的在途改动未触碰，任务中段 dry-run 曾显示 `tracked=dirty(3)`，其 owner 随后已提交，最终 tracked 树为空。
