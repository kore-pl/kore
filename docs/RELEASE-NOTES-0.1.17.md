> 状态: draft · 归属: scribe · 更新: 2026-12-11 · 里程碑: M5
> 适用: `kore` v0.1.17（基线 v0.1.16 / 88f9c71）· 不打 v1.0.0

# kore 0.1.17 发布说明

## 1. 概要

`v0.1.17` 是内核稳定性与门禁缓存兼容性收口的一版：修复 fd 卫生误关 Go runtime netpoll fd
的崩溃隐患，`--offline-dir` 文档回写为已实现入口，race / make check / presets-check 门禁
在只读 Go 缓存环境下统一回退到可写缓存；并收口 DNS / 容器引擎面板、`kored verify-package`
安装期校验、G-33 A3/A4 存量清零与 SDK ADR-0075 前置。

版本判定：自 v0.1.16（`88f9c71`）起至 `2e91fa0` 共 41 个提交，本轮发版裁决为
**patch 0.1.16 → 0.1.17**（依据 docs/RELEASE.md §1：fix/docs 影响产物为 patch）。
**不打 v1.0.0**：v1.0 gate 仍有兼容 / 安全 / 运维闭环三类卡外部条件，见 `.agents/verify/v10-gate-status-round23.md`。
全部改动为**非破坏性扩展**，0.1.17 < 0.2.0 仍落在各插件仓 `requires_kore` 上界内（G-14）。

## 2. 变更摘要

### Added
- DNS 服务管理面板与容器引擎页签 / 安装入口（主壳懒加载视图，`afe5ee4` / `d1542b2` / `6bee7ce`）。
- `kored verify-package` 安装期校验；G-17 增第 ⑧ 项（`f5fcc81` / `ea269fb`）。
- 前端 `node --check` 语法门禁（`0b2b6ff`）。
- app-deploy / discover 按 G-28 双端证据升 L2（`c3e3746`）。

### Changed
- Makefile 门禁说明去陈旧数字（`c1cc450`）；发版文档口径对齐 20 target 脚本真源（`415190c`）。

### Fixed
- fd 卫生只关闭无 CLOEXEC 的继承 fd，避免误关 runtime netpoll（`8a7a303`）。
- `--offline-dir` 文档表述回写（`c66ab3d`）。
- race / make check / presets-check 只读缓存回退可写缓存（`c0f69f5` / `2e91fa0` / `5600c55`）。
- 安装期 conflicts 互斥检查（`fb9f318`）；i18n 与 sysconfig 文案/样式收口（`8bbcad5` 等）。

完整条目见 [CHANGELOG](../CHANGELOG.md) 的 0.1.17 段。

## 3. 升级与兼容

- 内核可单独升级：本版不改协议、不 bump SDK tag、不动索引；插件仓无需随版升级。
- 升级顺序：先内核 `v0.1.17`，后续按需再升各插件；`requires_kore` 上界 0.2.0 不变。
- 公钥未变，升级后无需重启运行中的 `kored`（G-29 / RUNBOOK §1）。

## 4. 验证与证据

- 构建口径：`CGO_ENABLED=0 GOAMD64=v1 GOFLAGS="" GOWORK=off go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=0.1.17"`，隔离 `GOCACHE` / `GOTMPDIR`，不覆盖运行中的 `bin/kored`（G-29）。
- 打包归一化：`tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner` + `gzip -9n`；同树二次 `make dist` sha 逐字一致。
- 发版预检与三端回读见 `.agents/verify/release-0.1.17-round23.md`。

## 5. 发布资产

| 资产 | 路径 | size (bytes) | sha256 |
| --- | --- | ---: | --- |
| kore 0.1.17 瘦包（仅 `kored` + `checksums.txt`） | `dist/kore-0.1.17.tar.gz` | 5482138 | `e6ee64d54bc24481e07db39404b6dcd1c4f325c2bb67bacf062cf3a51b5aca08` |

- sidecar `dist/kore-0.1.17.tar.gz.sha256` 内容为本行 sha，`sha256sum -c` = OK；`scripts/release.sh` 预检同时比对 sidecar 与本表 sha/size。

## 6. 相关文档

- [CHANGELOG](../CHANGELOG.md) · [RELEASE](RELEASE.md) · [RUNBOOK](RUNBOOK.md) · [GITEE-MIRROR](GITEE-MIRROR.md)
