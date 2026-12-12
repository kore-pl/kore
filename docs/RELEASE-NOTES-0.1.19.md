> 状态: draft · 归属: scribe · 更新: 2026-12-12 · 里程碑: M5
> 适用: `kore` v0.1.19（基线 v0.1.18 · 发版树 871207f）· 不打 v1.0.0

# kore 0.1.19 发布说明

## 1. 概要

`v0.1.19` 是首个含 **ADR-0079 R2 受控目录预置执行器**的内核版本：内核侧新增 domain 不透明、逐段 `Lstat` / realpath 收口、属主由插件身份派生、`0755`、幂等 no-op、审计 fail-closed 的 `dir_provision` root-action 执行器；SDK 侧配套声明与校验（R1 / `pkg/pluginapi/v0.6.3`）。同批收录竞品迁入端点与前端页移除、ADR-0076 D1/D2 站点根策略装配，以及 0.1.18 未单独打 tag 的告警风暴修复。

版本判定依据 **ADR-0079（accepted 分阶段）§2.5「加法不升主版本」**：`dir_provision` 是纯加法扩展、协议仍是 `kore.plugin.v1`，按 `docs/RELEASE.md` §1 为 **patch 0.1.18 → 0.1.19**；0.1.19 < 0.2.0 仍在各插件仓 `requires_kore` 上界内（G-14）。

## 2. 变更摘要

### Added

- ADR-0079 R2 受控目录预置执行器 / 分派 / thin-shell 精确豁免（`871207f`）。
- ADR-0079 R1 SDK 声明与校验（`e2723ca`，`pkg/pluginapi/v0.6.3`）。
- ADR-0076 D1/D2 站点根策略注入、realpath 收口与内核装配 K1（`82263c9` / `b91e13a`）。

### Removed

- 竞品迁入 7 个端点及对应前端页（2026-12-12 裁决；端点实测 90→83）。

完整条目见 [CHANGELOG](../CHANGELOG.md) 的 0.1.19 / 0.1.18 段。

## 3. 升级与兼容

- 内核可单独升级：本版不改公钥、不动运行态配置，升级后无需重启运行中的 `kored`（G-29 / RUNBOOK §1）。
- 配套 SDK `pkg/pluginapi/v0.6.3` 已推；使用受控目录预置的 `site` v0.12.0 声明 `requires_kore >=0.1.19`，升级顺序为内核 → SDK → site。
- 纯加法扩展：不使用 `dir_provision` 的旧插件在新内核上行为不变。

## 4. 验证与证据

- 构建口径：`CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" GOWORK=off make build BIN=dist/kore-0.1.19/kored VERSION=0.1.19`（`go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.19"`），隔离可写 `GOCACHE`，不覆盖运行中的 `bin/kored`（G-29）。
- 打包归一化：`tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner` + `gzip -9n`；同树二次打包与第二棵干净树独立构建 sha 逐字一致。
- 内核侧正反例 / 门禁证据：`.agents/verify/site-root-r2-round23.md`、`.agents/verify/site-root-r1-sdk-round23.md`。
- 发版预检与回读：`.agents/verify/kore-v0119-release-round23.md`。

## 5. 发布资产

| 资产 | 路径 | size (bytes) | sha256 |
| --- | --- | ---: | --- |
| kore 0.1.19 瘦包（仅 `kored` + `checksums.txt`） | `dist/kore-0.1.19.tar.gz` | 5357118 | `ccbfca70f785cb159e8d539bf0e68a25fef6e2f87b1ed16a937772ad5863eadb` |

- sidecar `dist/kore-0.1.19.tar.gz.sha256` 内容为本行 sha，`sha256sum -c` = OK；`scripts/release.sh` 预检同时比对 sidecar 与本表 sha/size。

## 6. 相关文档

- [CHANGELOG](../CHANGELOG.md) · [RELEASE](RELEASE.md) · [RUNBOOK](RUNBOOK.md) · [ADR-0079](DECISIONS/0079-site-root-controlled-dir-action.md)
