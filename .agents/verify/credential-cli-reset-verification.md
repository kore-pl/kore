# CLI 重置口令消费一次性凭据修复 —— 独立验收报告（G-09）

- 任务：`task-408`（revision 2）｜验收角色：`cred-reset-verify`（implementer ≠ verifier，**未复用** `cred-reset-fix`）
- 日期：2026-11-30
- 被测提交：`9e65f564fab113fa05c63273c48eded6202b26f0`（`[agent:cred-reset-fix] fix(kored): CLI 重置口令后消费一次性凭据`，9 文件 256+/4-）
- 实证缺口基线：`.agents/verify/credential-cli-reset-probe.md` / commit `bb25a2f` 结论 **(a) 真缺口**（CLI 重置写新哈希后遗留旧明文凭据）
- **总结论：六维全部 PASS，无一维不自洽 / 数字伪造 / 断言空 / 隔离破坏。** 修复真实覆盖缺口，边界诚实、无 overclaim。
- 口令一律代号化：首启凭据文件里的旧明文记 **P1**；`--generate` 新口令记 **P2**；`--hash` 外部口令记 **P3**。全文与所有命令输出**无真实明文**（G-30）。

---

## 维度 1 · 修复正确性（读源码 file:line）

| 核对项 | 证据（file:line） | 判定 |
| --- | --- | --- |
| 写哈希成功后调用消费 | `cmd/kored/admin_password.go:117` `consumeAdminResetCredential(path, stderr)`，紧随 `:110 writeAdminCredentialHash(path, hash, true)` 成功分支之后 | PASS |
| `consumeAdminResetCredential` 取真实 state_dir | `:438-454`：`:448` `snap, _, err := coreconfig.Load(coreconfig.Options{FlagPath: path})`；`:451` `stateDir = snap.Paths.StateDir`；`:453` `consumeInitialAdminCredential(stateDir)` | PASS |
| 绝不用空串包装 | 全路径无 `ConsumeInitialAdminCredential()` 无参调用（该包装在 `:406-407` 传 `""`→`InstallRoot()` 会漏删隔离实例凭据）。仅 `Load` 失败兜底才置 `stateDir=""` 并告警（`:448-450`），属异常分支合理降级 | PASS |
| 全模式覆盖 | 消费点 `:117` 位于 `resolveAdminPassword`（`:127-169`）之后、`return exitOK` 之前，公共路径统一覆盖 `--hash`（`:139-145`）/ `--generate`（`:146-158`）/ `--set [--stdin]`（`:159-168`） | PASS |
| 删除失败仅告警不阻断 | `:414-419` `consumeInitialAdminCredential`：`os.Remove(path)`，`errors.Is(err, os.ErrNotExist)` 幂等成功，其它失败仅 `fmt.Fprintf(os.Stderr, "警告: 删除一次性凭据文件失败: %v\n", err)`，`runAdminPassword` 仍返回 `exitOK` | PASS |
| 不误删 `.legacy` | 消费只 `os.Remove(initialAdminCredentialPath(stateDir))` 单一主凭据路径；`.legacy` 仅在迁移期 `cmd/kored/credential_format.go:50-52` 由 `migrate...` 写，消费路径从不触碰（`grep legacy cmd/kored/admin_password.go` 仅 :381-383 的 legacy 落点回退判定，非删除） | PASS |

`coreconfig.Load(Options{FlagPath: path})` 的 `Paths.StateDir` 与首启生成侧同源：`internal/core/config/config.go:95` `path = ResolvePath(opts.FlagPath)`（KORE_CONFIG > --config > profile 默认，`:64-72`），`:141-147` `KORE_STATE_DIR` 环境变量覆盖 —— 生成、在线改密钩子（`:595`）、CLI 重置消费三者取同一个 `state_dir`。

**维度 1：PASS。**

---

## 维度 2 · 回归测试真实覆盖（逐条读断言体 + 隔离缓存复跑）

逐条核对 5 个新增测试（非弱断言，断言的是"文件被删 / 哈希状态正确 / 备份保留 / 告警出现"）：

| 测试（file:line） | 断言体实质 |
| --- | --- |
| `TestAdminPasswordResetConsumesCredentialAllModes`（`:681-727`，三子测试 generate `:688` / set-stdin `:703` / hash `:716`） | 每子：`runAdminPassword` 返回 `exitOK` + `assertCredentialGone`（`:657-662` `os.Stat` 必须 `errors.Is(err, os.ErrNotExist)`）+ `assertHashMatches`（`:665-676` 新哈希验新口令 ok 且验 P1 必须 false）；generate 子另断言正常消费无"警告" |
| `...ConsumeIdempotent`（`:731-745`） | 连跑两次 `--hash`，每次 `exitOK` + `assertCredentialGone`（第二次验证 os.ErrNotExist 幂等） |
| `...UsesStateDirNotInstallRoot`（`:750-770`） | 独立 decoy 安装根写凭据，断言 decoy `os.Stat` err==nil（不误删）+ 本实例 `assertCredentialGone` |
| `...KeepsLegacyBackup`（`:774-794`） | 写 `<cred>.legacy`，断言 `os.ReadFile` 回读内容逐字相等（未被删/改）+ `assertCredentialGone` |
| `...ConsumeFailureOnlyWarns`（`:798-833`） | 凭据落点设为非空目录（不可删），捕获 `os.Stderr`，断言 `exitOK` + `assertHashMatches`（改密照常成功）+ stderr 含"警告: 删除一次性凭据文件失败" |

辅助函数 `setupResetWithStateDir`（`:626-654`）注入与生产同源的 `initialAdminCredentialPathFn`，两行格式凭据落 `<state>/initial-admin-credential` 0600，`t.Cleanup` 还原。

**隔离缓存复跑（默认 GOCACHE/GOMODCACHE 只读，全部 mktemp 隔离）：**

```bash
GOWORK=off GOCACHE=$(mktemp -d) GOTMPDIR=$(mktemp -d) GOMODCACHE=$(mktemp -d) \
  go test ./cmd/kored/ -run 'AdminPassword|ConsumeInitialAdminCredential|Credential|FirstRunBootstrap|FirstInstall' -count=1 -timeout 200s -v
# --- PASS: TestAdminPasswordResetConsumesCredentialAllModes (0.57s)
#          ├─ generate / set-stdin / hash 三子全 PASS
# --- PASS: TestAdminPasswordResetConsumeIdempotent / ...UsesStateDirNotInstallRoot
# --- PASS: TestAdminPasswordResetKeepsLegacyBackup / ...ConsumeFailureOnlyWarns
# ok github.com/pengtang1024/kore/cmd/kored 2.029s  → EXIT=0
```

**维度 2：PASS。**（清理注记：临时模块缓存首次 `rm -rf` 因 Go 标只读文件报"权限不够"，非测试失败，`/tmp` 沙箱已回收；后续统一先 `chmod -R u+w` 再删。）

---

## 维度 3 · 门禁独立复跑（隔离可写缓存，逐条贴退出码）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `go test -count=1 -timeout 200s ./...` | **0** | 17 包全 `ok`（cmd/kored 10.998s、internal/core/* 全 ok、internal/platform ok），web [no test files] |
| `cd pkg/pluginapi && go test -count=1 ./...` | **0** | `ok .../pluginapi 0.080s` + `ok .../pluginapitest 0.007s` |
| `make version-check` | **0** | `[OK] version-check: 内核 VERSION=0.1.11 覆盖 24 个插件，全部落在 requires_kore 区间内` |
| `make frontend` | **0** | 首屏 gzip-9 = 91092 B ≤ 307200 B（300 KiB），余量 216108 B；i18n 2941 B ≤ 3072 B |
| `make secret-check` | **0** | `secret-check: 0 FAIL / 41 处匹配（占位写法 / grep 正则模式均合规，3 WARN）` |
| `make check` | **0** | `[OK] 门禁全部通过`；21/21 pkg/pluginapi 全量 `-race` 通过（2 包，零 DATA RACE） |

**存量 WARN 如实标注（非本次提交引入，均不阻断）：**

- `make secret-check` 3 WARN：`ssl-acme-local-verification.md:193`、`api-security-redteam-verification.md:109`、`backup-download-verification.md:125` 的 `MYSQL_ROOT_PASSWORD` / `ADMIN_PASSWORD` 命中键名但为 grep 正则模式片段，非凭据。
- `make frontend` 首屏体积漂移 WARN：91092 B > 基线+5%（87341）或绝对线（90000），增长来自既有首屏功能（style.css/app.js/shell.js），非本次 CLI 凭据修复改动（本次生产改动仅 `cmd/kored/admin_password.go` +22 行，不进前端首屏）。
- `make check`：G-33 usability-check 打印 `[FAIL] G-33 有新违规` 但门禁同段紧接 `[WARN] usability-check 有 2 处新违规（WARN 级不阻断：判据未放宽，单跑 bash scripts/usability-check.sh 为 exit 1）`；大量 waf/runtime-python A3 WARN 均为 `usability-pending.txt 存量豁免`；2 处新违规是 A1 runtime-node/php/python「清单条目已不再违规，请从 usability-pending.txt 移除」——与本次提交无关。`make check` 汇总仍 `[OK]`、`EXIT=0`。

**维度 3：PASS。**

---

## 维度 4 · 隔离实例实证复跑（关键维，真跑 kored 二进制）

**隔离口径（G-29）**：`mktemp -d` 建独立安装根 / `state/` / `config.yaml`，`KORE_HOME=<临时安装根>`、`KORE_CONFIG=`、`KORE_STATE_DIR=` 让 `--config` 生效；独立 `go build -o <tmp>/kored ./cmd/kored`（隔离缓存）。**全程不碰 8787 / `.kore-local-*` / 宿主 `data/` / `bin/kored`**。口令只在脚本内代号化比较，不打印明文。

**场景 A：`--generate`**（配置预置 P1 哈希 + `<state>/initial-admin-credential` 两行 0600）
```
BEFORE credential: 600 46  /tmp/.../state/initial-admin-credential
config state_dir:  /tmp/.../state
BUILD EXIT=0
GENERATE EXIT=0
stderr: (空，无告警)
stdout: 管理员口令（只显示这一次...）：P2(24 字符) / 已将口令哈希写入...（0600）
CRED_AFTER=GONE (PASS)
HASH: pbkdf2-sha256$600000 / VERIFY_P2=true / VERIFY_P1_OLD=false
```

**场景 B：`--hash`**（预置 P1 哈希与凭据，传 P3 外部哈希，CLI 无 P3 明文）
```
HASH BEFORE credential: 600 46
BUILD EXIT=0
HASHMODE EXIT=0
stderr: (空)
stdout 含明文 P3? NO (PASS)
CRED_AFTER=GONE (PASS)
HASH: VERIFY_P3_EXTERNAL=true / VERIFY_P1_OLD=false
```

两场景均：重置前凭据 0600 存在 → 重置后 `ls` 回读不存在 → 新哈希落盘且只认新口令 / 拒绝旧 P1；`--hash` 无明文泄漏。**复现且覆盖了 probe 报告场景 A / C 的缺口，修复后行为正确。**

**维度 4：PASS。**

---

## 维度 5 · 版本与 dist 自洽

| 核对项 | 命令 / 证据 | 判定 |
| --- | --- | --- |
| 版本全同步 0.1.11 | `Makefile:29 VERSION ?= 0.1.11`；`cmd/kored/main.go:17 var version = "0.1.11"`；`docs/CORE.md:13` 版本基线 0.1.11；`README.md:146` v0.1.11；`CHANGELOG.md` `## [0.1.11] - 2026-11-30` | PASS |
| dist sha 校验 | `sha256sum -c dist/kore-0.1.11.tar.gz.sha256` → `dist/kore-0.1.11.tar.gz: OK`，**EXIT=0** | PASS |
| sha 值一致 | `e4dfe187c20176de7e697fded263507a28e1ed2b0df43d80d6f7dfdfe39a0f0f` —— 与任务卡给定值逐字一致 | PASS |
| 包体积一致 | `stat -c %s` = **5,123,637 B** —— 与任务卡给定值一致 | PASS |
| 包内校验 | 解包后 `kore-0.1.11/checksums.txt` `21c0a5f5...  kored`，`sha256sum -c checksums.txt` → `kored: OK`，EXIT=0 | PASS |
| 包内版本 | `./kored version` → `kored 0.1.11` / `协议 kore.plugin.v1`，EXIT=0 | PASS |

**维度 5：PASS。**

---

## 维度 6 · git 与诚实边界

| 核对项 | 命令 / 证据 | 判定 |
| --- | --- | --- |
| 精确 9 文件 | `git diff-tree --no-commit-id --name-only -r 9e65f56` 返回 9 行：CHANGELOG.md / Makefile / README.md / cmd/kored/admin_password.go / cmd/kored/admin_password_test.go / cmd/kored/main.go / dist/kore-0.1.11.tar.gz / dist/kore-0.1.11.tar.gz.sha256 / docs/CORE.md | PASS |
| 行数自洽 | `git show --stat`：9 files changed, 256 insertions(+), 4 deletions(-) —— 与任务卡一致 | PASS |
| DCO + agent 前缀 | `git show -s --format='%(trailers:key=Signed-off-by,valueonly)'` → `pengtang1024 <pengtang1024@qq.com>`；标题 `[agent:cred-reset-fix] fix(kored): CLI 重置口令后消费一次性凭据` | PASS |
| 未 push | `git status -sb` → `## main...origin/main [领先 5]`，本提交在领先集内、未上 origin | PASS |
| 未 tag | `git describe --tags --abbrev=0` → `v0.1.10`；`git tag -l 'v0.1.11'` 空 | PASS |
| 他人 dirty 原样 | `git status --short`：`M scripts/usability-pending.txt` 及多条 `??`（.agents/verify/*、data/、dist 旧包）——验收前后未改动、未提交、未清理 | PASS |
| 无临时 harness / 缓存残留 | 本次实证全部用 `mktemp -d` + `go build -o <tmp>`，测后 `rm -rf`；工作区无新增临时脚本；唯一写产物为本报告 | PASS |
| 无 overclaim | 报告范围严格限定"CLI 重置成功后消费一次性凭据文件"；**明确不宣称**修复所有凭据问题：`--hash` 外部哈希明文由用户自管，本修复只保证旧凭据不残留、不改协议 / 不新增 ADR / 不动宿主写 | PASS |

**维度 6：PASS。**

---

## 收尾核对（硬纪律）

- **唯一写产物**：本文件 `.agents/verify/credential-cli-reset-verification.md`；未改生产代码 / ADR，未联网业务，未碰 8787 / `.kore-local-*` / 宿主 `data/` / `bin/kored`。
- **隔离与清理**：全部构建 / 运行 / 测试落 `mktemp -d`，每次 `chmod -R u+w` 后 `rm -rf`；无残留 harness、无临时缓存。
- **G-30**：全文口令仅 P1 / P2 / P3 代号与 `<placeholder>`，无真实明文。
- **提交**：精确 `git add -- .agents/verify/credential-cli-reset-verification.md` + `git commit -s -m "[agent:cred-reset-verifier] docs(verify): ..."`；不 push、不打 tag。
