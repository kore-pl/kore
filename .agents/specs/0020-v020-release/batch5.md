> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 / RELEASE.md

# 批次 5 执行报告（kore v0.2.0 联动发版 · 5 仓）

> 执行者：`v020-b5` · 日期：2026-12-24 · 规则：`kore/.agents/specs/0020-v020-release/RULES.md`
> 写域：`kore-plugin-runtime-php` / `kore-plugin-runtime-python` / `kore-plugin-service` / `kore-plugin-site` / `kore-plugin-ssh-guard` + 本报告。
> 未 push、未建远端 release、未改索引仓或内核仓；`kore-plugin-service` 的未跟踪他人文件 `zeroparam_test.go` 未提交、未删除、未复制进 VM 构建树（`git ls-files` 只取 tracked 文件）。

## 1. 五仓结果表

| 仓库 | 旧版本 | 新版本 | 旧 requires_kore | 新 requires_kore | commit sha | tag | dist sha256 | size_bytes（stat 实测 / info.json 声明） | VM 命令与退出码 | 未验证项 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| kore-plugin-runtime-php | 0.4.0 | 0.4.1 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `719e58734340e68cb027c25b8227922083d4e8c5` | `v0.4.1` | `0b9d185ab40caec72f50ac37e0ccaa7bfd748be02fea4590fef30ce88f7da600` | 1577007 / 1577008 | `make dist`×2 exit 0、sha 一致；`gofmt -l .` 空；`go vet ./...` exit 0；`go test ./... -count=1 -timeout 200s` exit 0 | push / release / 索引同步（lead 统一）；`git archive HEAD` 干净树复现未另跑 |
| kore-plugin-runtime-python | 0.5.1 | 0.5.2 | `>=0.1.0 <0.2.0` | `>=0.1.0 <0.3.0` | `82398a431f62e4656c493ab1f8da1cd09308fcdf` | `v0.5.2` | `934bec908c49dcebd10ddca33b5a98fe3ecd1f3b01c735e788e98024ae5b0326` | 1606393 / 1606393 | `make dist`×2 exit 0、sha 一致（装 pip 后第 3 次仍同 sha）；`gofmt -l .` 空；`go vet ./...` exit 0；`go test ./... -count=1 -timeout 200s` exit 0（VM 先补装 `python3-pip`） | 同上 |
| kore-plugin-service | 0.2.2 | 0.2.3 | `>=0.1.15 <0.2.0` | `>=0.1.15 <0.3.0` | `4b2004186ea3c35df2abd25c6fc37f6243e7f131` | `v0.2.3` | `e085a42803cd5a0772906de3b94577f7998f5333674e191aeab0a05554142962` | 2833303 / 2833304 | `make dist`×2 exit 0、sha 一致；`gofmt -l .` 空；`go vet ./...` exit 0；`go test ./... -count=1 -timeout 200s` exit 0 | 同上；`zeroparam_test.go` 属他人未跟踪文件，未纳入构建与提交 |
| kore-plugin-site | 0.12.1 | 0.12.2 | `>=0.1.20 <0.2.0` | `>=0.1.20 <0.3.0` | `c3e8288ac9be488203e3c8ae32ddf1957e9fbb2b` | `v0.12.2` | `d4fa835dbaf08c5ad4a42fa06e69524cfb5c1cacdb6c4fe706b7f2d628665ad8` | 3026261 / 3026261 | `make dist`×2 exit 0、sha 一致；`gofmt -l .` 空；`go vet ./...` exit 0；`go test ./... -count=1 -timeout 200s` exit 0 | 同上 |
| kore-plugin-ssh-guard | 0.7.0 | 0.7.1 | `>=0.1.12 <0.2.0` | `>=0.1.12 <0.3.0` | `6bf5593bd5914fe6e7f3c8b5b21fbcbc5d349744` | `v0.7.1` | `10636bb4836e433d7330e0a311bd15a6b4b2a73d361f0cfc973fa39b9a59a693` | 2902029 / 2902030 | `make dist`×2 exit 0、sha 一致；`gofmt -l .` 空；`go vet ./...` exit 0；`go test ./... -count=1 -timeout 200s` exit 0 | 同上 |

> 说明：`manifest.json` 的 `version` 与 `requires_kore` 同步 bump（`make dist` 会逐字段比对 `info.json` 与 `manifest.json`，不同步直接失败）。`info.json.size_bytes` 均由 VM 内 `make dist` 回填，未手改；实测与声明差 ≤1 B，符合 RELEASE.md §1.2/§1.3 自指口径。`dist/<id>-<ver>.tar.gz` 与 `.sha256` 已回传至各仓 `dist/`（仓库 `.gitignore` 忽略，供 lead 发布），`tar -tzf` 首条目均为 `info.json`。

## 2. 变更与提交证据

每仓精确 pathspec 一步到位（无 `git add .`），提交体仅 `info.json` / `manifest.json` / `CHANGELOG.md` 三文件；CHANGELOG 顶部新增 `## [<新版本>] - 2026-12-24` 及要求条目：

```
[agent:v020-b5] chore(release): <id> <旧>→<新>，requires_kore 上界 <0.3.0
```

提交后逐仓核对：`git cat-file -t v<新版本>` = `tag`（annotated），`git rev-parse v<新版本>^{}` == 上表 commit sha，`git show v<新版本>:info.json` 的 `version` == 新版本；`git status --short` 五仓均干净（service 仅余他人 `?? zeroparam_test.go`）。

## 3. 临时 VM 与命令证据

- VM：`kore-v020-b5`，Ubuntu 24.04.5 LTS（Noble），4 vCPU / 4 GiB，`/mnt/data/vm/kore-v020-b5.qcow2`（基于只读 `noble.img` 30G overlay）+ cloud-init NoCloud seed；`virsh domifaddr --source lease` → `192.168.122.19`。
- 工具链：`make`/`gcc`/`python3` 由 VM 内 apt 安装；Go `go1.26.8.linux-amd64.tar.gz`（sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`，与 `0017-r5-fix-reverify/evidence/ubuntu-noble/vm-prep.log` 同版本同摘要）；`GOPROXY=https://goproxy.cn,direct`，`github.com/pengtang1024/kore/pkg/pluginapi` 四个所需版本 `v0.1.3` / `v0.1.4` / `v0.6.3` / `v0.4.0` 均从 proxy 解析成功，**未使用**外部 `-modfile` 或改仓内 `go.mod` / `go.sum`。
- 源码同步：宿主 `git ls-files -z | tar --null -T - -czf` 只取 tracked 文件（含本次 bump 的三文件），VM 内解到 `/home/kore/work/<id>` 后跑 `make dist` 两次比对 `sha256sum`。
- 附加检查（VM 内逐仓）：`gofmt -l .` 输出为空、`GOWORK=off go vet ./...` exit 0、`GOWORK=off go test ./... -count=1 -timeout 200s` exit 0；均**未**设 `KORE_REAL_FAULT`。
- 插曲（如实记录）：`runtime-python` 首次 `go test` 在 `tests/e2e/TestInfoReal` 失败，原文 `pip_version 为空（python -m pip --version 应成功）`，原因是 Noble 基础镜像未装 `python3-pip`；VM 内 `apt-get install -y python3-pip` 后 `go test ./...` 全绿，且重跑 `make dist` sha 仍与首次一致（`934bec90…`）。未改仓库源码。

## 4. 清理

```
virsh destroy kore-v020-b5             -> exit 0
virsh undefine kore-v020-b5 --remove-all-storage -> exit 0（已删除 hda/hdb）
virsh list --all                       -> 仅余 kore-v020-b1（他批）、tiny10-live、win11-live
```

工作区一次性密钥 / 种子 / 源码包临时目录 `.tmp-b5/` 已删除；宿主未跑任何构建测试、未装包、未改系统配置或运行态。
