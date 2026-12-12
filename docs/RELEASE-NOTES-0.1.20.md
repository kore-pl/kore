> 状态: draft · 归属: kore-v0120-release · 更新: 2026-12-12 · 里程碑: M5
> 适用: `kore` v0.1.20（基线 v0.1.19 · 修复树 f16fcfb）· 不打 v1.0.0

# kore 0.1.20 发布说明

## 1. 概要

`v0.1.20` 是首个含 **ADR-0079 R5 四位 mode 绕过修复**的内核版本：`dir_provision` 对既有目录与 docroot 内嵌文件改用完整四位 `os.FileMode` 判定，setuid / setgid / sticky 位一律拒绝，不再被 `Perm()` 剥位伪装成 `0755` 幂等放行；审计 end 按真实 mode 回显。已发版 `v0.1.19` 不含本修复，使用受控目录预置的插件需升到本版。

版本判定依据 `docs/RELEASE.md` §1：fix → **patch 0.1.19 → 0.1.20**；对外协议 `kore.plugin.v1` 与插件 `requires_kore` 区间不变，G-14 不触发，不打 v1.0.0。

## 2. 变更摘要

### Fixed

- 拒绝 `dir_provision` 四位 mode 特殊位绕过：目录 `4755` / `2755` / `1755` / `6755` 与内嵌文件特殊位全部 `E_INVALID`；审计 begin 前移保证拒绝路径也有 begin/end，end 如实回显真实四位 mode。`0755` 幂等与 `0777` / `0775` 拒绝行为不变。

完整条目见 [CHANGELOG](../CHANGELOG.md) 的 0.1.20 段。

## 3. 升级与兼容

- 内核可单独升级：本版不改公钥、不动运行态配置，升级后无需重启运行中的 `kored`（G-29 / RUNBOOK §1）。
- 协议与 `requires_kore` 区间未变：不使用 `dir_provision` 的旧插件在新内核上行为不变；使用它的插件应把下界抬到 `>=0.1.20` 以获得本修复（G-14 由插件仓各自评估）。
- 本版只收口判定与审计回显，不改变创建路径：仍 `0755`，不产生特殊位。

## 4. 验证与证据

- 门禁证据：`.agents/verify/site-root-r2-mode-fix-round23.md`（VM `kore-modefix` 内 gofmt / `go vet ./...` / `go test -count=1 -timeout 200s ./...` / privilege 与全仓 `-race` / 四位 mode `-v` 逐条，全部 exit 0；10/10 四位 mode 用例通过）。
- 打包口径：`CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" GOWORK=off make build BIN=dist/kore-0.1.20/kored VERSION=0.1.20`（`go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.20"`），隔离可写 `GOCACHE`，不覆盖运行中的 `bin/kored`（G-29）。
- 打包归一化：`tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner` + `gzip -9n`；两棵独立干净树二进制 sha 与 tar sha 逐字一致，`kored version` = `kored 0.1.20`。
- 发版执行证据：`.agents/verify/kore-v0120-release-round23.md`。

## 5. 发布资产

| 资产 | 路径 | size (bytes) | sha256 |
| --- | --- | ---: | --- |
| kore 0.1.20 瘦包（仅 `kored` + `checksums.txt`） | `dist/kore-0.1.20.tar.gz` | 5357318 | `8f0bd6db2d05a8e4ec94d2c080f62b7918fdca10531e0dae8480ddc9aaa74cf9` |

- sidecar `dist/kore-0.1.20.tar.gz.sha256` 内容为本行 sha，`sha256sum -c` = OK；按仓库惯例 `dist/` 产物留磁盘、不入库。

## 6. 相关文档

- [CHANGELOG](../CHANGELOG.md) · [RELEASE](RELEASE.md) · [RUNBOOK](RUNBOOK.md) · [ADR-0079](DECISIONS/0079-site-root-controlled-dir-action.md)
