# kore v0.2.0 联动发版 · 29 仓统一执行规则

> 状态: 生效 · 依据: 用户 2026-12-24 拍板「继续 0.2.0，联动 29 仓抬上界」、docs/RELEASE.md §0/§1/§2.1/§5、AGENTS.md G-12/G-14/G-17
> 里程碑: M5 · 生效口径
> 目标：内核 0.2.0 与 29 个插件仓的 `requires_kore` 上界自洽（`make version-check` 全绿），且每个插件的 dist、索引与 tag 同步。

## 每仓步骤（严格按序）

1. **bump**（改 `info.json` / `manifest.json` / `CHANGELOG.md`）：
   - `info.json.requires_kore`：只把上界 `<0.2.0` → `<0.3.0`，下界不动。
   - `version`：patch +1（`X.Y.Z` → `X.Y.(Z+1)`），`manifest.json.version` 同步。
   - `CHANGELOG.md`：顶部 `[Unreleased]` 下新增 `## [<新版本>] - 2026-12-24`，条目「抬 `requires_kore` 上界至 `<0.3.0`，兼容内核 0.2.0；按 RELEASE.md §1 因 `info.json` 改变 dist sha 做 patch bump」。
   - `info.json.size_bytes` 由 `make dist` 回填（不要手改）。
2. **VM 内重建 dist**（照 `kore/.agents/specs/0017-r5-fix-reverify/evidence/ubuntu-noble/vm-prep.log` 流程）：
   - 每批独立临时 Ubuntu 24.04 VM（命名 `kore-v020-b<N>`，用完 destroy/undefine --remove-all-storage）。
   - VM 内装 Go 1.26.x、make/gcc/git；含 `web/` 工程或 `web-build` 目标的仓还需 Node 24+pnpm。
   - 若 `github.com/pengtang1024/kore/pkg/pluginapi` 在 VM 内无法从 proxy 解析：用**仓库外**临时 `GOFLAGS=-modfile=/tmp/<id>.mod` 加 `replace => <VM 内 kore/pkg/pluginapi>`，绝不写入仓库 `go.mod`/`go.sum`。
   - `make dist` 连续两次，sha256 必须一致；记录 sha256 与 `stat -c%s dist/<id>-<ver>.tar.gz`；`tar -tzf` 首条目应为 `info.json`。
   - 附加检查（可行时）：`gofmt -l .` 空、`go vet ./...` exit 0、`go test ./... -count=1` exit 0（不做 KORE_REAL_FAULT 真跑）。
3. **本地检查点提交 + tag**（不 push）：
   - 精确 pathspec 一步到位：`git commit -m "[agent:v020-b<N>] chore(release): <id> <旧>→<新>，requires_kore 上界 <0.3.0" -- info.json manifest.json CHANGELOG.md`（只提本仓自己的文件）。
   - `git tag -a v<新版本> <commit-sha> -m "<id> v<新版本>"`（annotated、显式钉 commit sha，**不钉 HEAD**）。
   - 不推远端、不建 GitHub/Gitea release（由 lead 统一发布）。
4. **报告**：写 `kore/.agents/specs/0020-v020-release/batch<N>.md`（简体中文），头部元信息 `> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md`，含表格：仓库 / 旧版本 / 新版本 / 旧 requires_kore / 新 requires_kore / commit sha / tag / dist sha256 / size_bytes / VM 命令与退出码 / 未验证项。

## 纪律

- 禁止 force push / --all / --tags / rebase / amend / reset / git add .；不碰运行态（.kore-local*、8787、data/、config/、bin/kored）；不打印凭据；不装宿主系统包；不在宿主机跑构建测试。
- 不修改其它插件仓、索引仓或 kore 主仓。
- 失败即停该仓并如实记录错误原文，继续下一仓；不要把失败包装为成功。
