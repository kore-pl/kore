# R4 backup 安装内 sites 允许根实现报告（round23）

> 状态：**实现完成；VM 内 gofmt / vet / test -count=1 -timeout 200s / -race / make check 全绿，正反例逐条 PASS/REJECT，dist 两打 sha 一致且干净树复现**。角色：implementer（site-root-r4）。
> 写域：`kore-plugin-backup/`（config.go、internal/backupop/validate.go、config_install_sites_test.go、CHANGELOG.md、README.md、info.json、manifest.json、dist/backup-0.7.1.tar.gz + .sha256）+ 本报告与 `kore/.agents/verify/site-root-r4-evidence/ubuntu-noble/`。未碰 kore 内核 / site 插件 / 索引仓 / 运行态；未提交 / push / tag。
> 依据：ADR-0079（accepted 分阶段）§3.2 R4-a / §3.3 第 4 行 / §9 #3；ADR-0076 §4 F5 / §9 #3；G-15 第 4 步。

## 1. 白名单形状：最小范围，防 state.db 外泄

- 基础默认仍是 `configDefaultAllowRoots = []string{"/var/www", "/etc/kore"}`（`config.go:112`），编译期常量不含任何安装路径。
- 新增 `defaultAllowRoots()`（`config.go:114-126`）：**运行时**读 `KORE_INSTALL_DIR`，非空时 `filepath.Join(install, "sites")` 追加一项；未注入时逐字返回基础两项。安装根不是编译期常量，插件脱离内核单跑仍可用。
- 只加 `<install>/sites` 子目录，**绝不把整个 `<install>` 纳入白名单**：`<install>/config`（admin 口令哈希）与 `<install>/data`（state.db、插件 token）仍在白名单外；`underAnyRoot` 用 `filepath.Rel` 判定，`<install>` 本身、`<install>/sites-evil` 兄弟目录都不命中 `<install>/sites`。这是对 ADR-0079 §9 #3 / ADR-0076 F5 的直接落实。
- 两个生效点同源：默认配置解析 `config.go:188` 用 `defaultAllowRoots()`；`config.get` 表单默认值 `config.go:441` 也用 `defaultAllowRoots()`。用户从表单看到的默认值与实际生效白名单不会漂移。`KORE_BACKUP_ALLOW_ROOTS` / config.json 的显式覆盖逻辑一字未动。
- 尾斜杠注入（`/opt/kore-r4/`）经 `filepath.Join` 归一为 `/opt/kore-r4/sites`，不会多出重复根。

## 2. 文案同步

- `config.go:461-462`：`allow_roots` 的 Help / Placeholder 写明「运行在 Kore 安装内时，安装目录下的 sites（`<install>/sites`，由 `KORE_INSTALL_DIR` 注入）也在默认允许范围；安装目录的 config、data 等子目录不在其中」。
- `internal/backupop/validate.go:112`（备份源）与 `:157`（恢复目标）：错误提示同步写出安装内 sites 在默认允许范围，并删掉从未属于默认白名单的 `/home`（原文误导），保留「请到备份设置里加入该目录后重试」的下一步。
- README.md 配置表 / 安全边界 / 测试命令 / 发布产物同步；CHANGELOG.md 新增 0.7.1 条目。

## 3. 正例与反例（VM 内 `go test -v`，原文见证据 `verbose.log`）

正例（ACCEPT）：

| 用例 | 结果 |
| --- | --- |
| 未注入 `KORE_INSTALL_DIR` → 白名单逐字 `[/var/www /etc/kore]`，/var/www 仍可用 | PASS |
| 注入 `/opt/kore-r4`（含尾斜杠变体）→ 白名单 `[/var/www /etc/kore /opt/kore-r4/sites]`，无整个安装根 | PASS |
| `<install>/sites/a.test` 存在于默认白名单内 | PASS |
| vhost `root <install>/sites/a.test` → `backup.targets` 标 available（修复前会被自己的白名单拒绝、静默失败） | PASS |
| `backup.create` 按实体建计划，`entries=2` | PASS |
| `config.get` 表单默认值含 `<install>/sites`，Help/Placeholder 已同步 | PASS |

反例（REJECT，全部 `E_INVALID`）：`<install>` 本身、`<install>/sites-evil/a.test`（兄弟前缀）、`<install>/config`、`<install>/data`、`<install>/data/state.db`；方法级 `backup.create(paths=[<install>/data/state.db])` 同样 `E_INVALID`。原文节选：

```text
    config_install_sites_test.go:159: ACCEPT <install>/sites/a.test 在默认白名单内
    config_install_sites_test.go:170: REJECT /tmp/TestInstallNonSitesRejected1907874983/001: 备份路径不在允许的根目录白名单内：默认 /var/www、/etc/kore，以及安装目录下的 sites（<install>/sites，KORE_INSTALL_DIR 注入时）；安装目录的 config、data 等子目录不在默认范围，请到备份设置里加入该目录后重试
    config_install_sites_test.go:170: REJECT .../sites-evil/a.test: （同上）
    config_install_sites_test.go:170: REJECT .../config: （同上）
    config_install_sites_test.go:170: REJECT .../data: （同上）
    config_install_sites_test.go:170: REJECT .../data/state.db: （同上）
    config_install_sites_test.go:180: REJECT backup.create(paths=[<install>/data/state.db]): （同上）
```

> 说明：上面 `.../` 为 Go `t.TempDir()` 实际路径（`/tmp/TestInstallNonSitesRejected.../<n>/001`）的缩写，完整逐字原文见 `verbose.log`。

## 4. VM 验证（宿主只读）

### 4.1 环境与前置

- 域 `kore-r4-backup`（4 vCPU / 4 GiB / 20 GiB overlay），Ubuntu 24.04.5 LTS（Noble，x86_64），IP 192.168.122.7；SSH 统一 `-F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null`。
- Go 1.26.8 官方 tarball（VM 内 `curl -fL`，sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`，`tar -hxzf` 解引用展开），gcc 13.3.0（VM 内 build-essential）。
- 宿主只读：仅 `tar -czf` 打包未提交源码 → scp 入 VM；宿主/VM 源码归档 sha256 对齐：`4647284c13d19eca93284278e823411c11f8a61633d2f1850d7b8938119bd765`（`source-archive-sha256-host.txt`）。
- 统一前置：`cd /home/kore/r4 && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1`。
- 前置退出码：`EXIT[qemu-img-create]=0`、`EXIT[seed]=0`、`EXIT[virt-install]=0`、`EXIT[ssh-ready]=0`、`EXIT[apt]=0`、`EXIT[go-tarball]=0`、`EXIT[go-version]=0`、`EXIT[scp]=0`、`EXIT[extract]=0`。

### 4.2 门禁命令 + 退出码 + 原文

| VM 内命令 | 退出码 | 原文（关键行） |
| --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64` |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...` | 0 | 无诊断 |
| `go test -count=1 -timeout 200s ./...` | 0 | 5 包 ok：`kore-plugin-backup 0.643s` / `internal/backupop 1.489s` / `internal/plugincfg 0.391s` / `tests/boundary 0.831s` / `tests/fault 0.027s` |
| `go test -race -count=1 -timeout 200s ./...` | 0 | 5 包 ok；`DATA RACE` / `^FAIL` 零命中（`SCAN_CLEAN`） |
| `go test -count=1 -timeout 200s -v -run "TestDefaultAllowRoots|TestInstallSitesBackupPlan|TestInstallNonSitesRejected|TestConfigSchemaShowsInstallSites" .` | 0 | 5 个测试函数全 PASS，逐条见 §3 |
| 同上加 `-race` | 0 | 全 PASS，`ok ... 1.039s`，零 DATA RACE |
| `make check`（项目门禁：gofmt → vet → test → boundary -race） | 0 | `gofmt: clean`、5 包 ok、boundary `ok ... 2.550s` |

### 4.3 清理

```text
域 'kore-r4-backup' 已销毁                         EXIT[destroy]=0
domain 'kore-r4-backup' 已被解除定义              EXIT[undefine]=0
已删除卷 'hda'(/mnt/data/vm/kore-evidence/r4.qcow2)。
已删除卷 'hdb'(/mnt/data/vm/kore-evidence/r4-seed.iso)。
一次性 key / seed / user-data / 脚本目录删除        EXIT[rm-scratch]=0
virsh list --all 仅剩 kore-r3-site（并发 R3 轨道，未触碰）/ tiny10-live / win11-live
```

## 5. go.mod 是否 bump 到 SDK v0.6.3：不 bump

R4 只改白名单构造与文案，新增代码只用标准库 `os.Getenv` / `filepath.Join` / `strings.TrimSpace`，**不引用任何新 SDK 符号**；`go.mod` 保持 `github.com/pengtang1024/kore/pkg/pluginapi v0.1.3`，`go.sum` 未动。VM 内 `go vet` / `go test` / `-race` 全绿已证明 v0.1.3 足够。无谓 bump 会制造与 R1 新 tag 的虚假依赖，故按 lead 指示保持并在本报告说明。

## 6. 版本与 dist

- 版本 `0.7.0 → 0.7.1`（G-15 第 4 步，patch：行为修正 + 文案同步，无协议字段变化）：`info.json:4`、`manifest.json:3` 同步；`make dist` 收敛 `info.json:44 size_bytes=3081092`。
- 两个独立干净树（VM 内 `/home/kore/r4-clean1`、`r4-clean2`，从同一份未提交源码 tar 解出）各跑一次 `make dist`，两次 sha 完全相同，`cmp` 逐字节一致：

```text
da7cd0dc71e55370c2d7ed42737252622451181ee5e8f58cb8ef7ecdb8cc8669  backup-0.7.1.tar.gz
da7cd0dc71e55370c2d7ed42737252622451181ee5e8f58cb8ef7ecdb8cc8669  backup-0.7.1.tar.gz   （干净树 2）
BYTE_IDENTICAL
包内条目：info.json / bin/ / bin/backup / SHA256SUMS
宿主复核：sha256sum -c backup-0.7.1.tar.gz.sha256 → backup-0.7.1.tar.gz: OK
```

- 产物已落 `kore-plugin-backup/dist/backup-0.7.1.tar.gz` 与 `.sha256`（`dist/` 被 `.gitignore` 忽略，符合仓库既有口径）。
- 写域边界说明：`CONTRIBUTING.md:29/63-64` 仍写 0.7.0（G-17 `DOC_VERSION_DRIFT` 为 WARN 级，不阻断），该文件不在本卡写域，留给后续发版卡统一；本卡未改。

## 7. 未验证项 / 顺序位置

- 未验证（属 R5，本卡不越界）：真 nginx + `curl` 的站点读权限 E2E（F3）、真实 `kore-site` 系统账户下的目录预置全链路、蓝军独立反例、存量 site 通过 `requires_kore` 抬版的升级路径。backup 侧「建站后备份该站」目前是 vhost 解析 + 白名单判定的单元级闭环，未在真内核 + 真 nginx 上跑通。
- 未验证：`make dist` 在宿主上的复现（按项目规范只在 VM 内跑）；两棵干净树都在同一 VM 工具链下，跨宿主/跨 umask 的位级复现由 Makefile 既有归一化手段保证（本卡未重新证明）。
- G-15 顺序：本卡是变更集 `site-root-k2-controlled-dir` 的第 4 仓提交准备（SDK→内核→site→**backup**→索引），版本 0.7.1 与 site 0.12.0 / 内核 v0.1.19 的 tag 顺序由 R6 / lead 收口；本卡不提交、不打 tag、不改 BOARD。

## 8. 证据索引

`kore/.agents/verify/site-root-r4-evidence/ubuntu-noble/`：`go-version.log`、`source-archive-sha256-host.txt`、`gofmt.{log,exit}`、`vet.{log,exit}`、`test.{log,exit}`、`race.{log,exit}`、`verbose.{log,exit}`、`verbose_race.{log,exit}`、`make-check.{log,exit}`、`dist-clean1.log`、`dist-clean2.log`、`dist-sha256-host.txt`、`vm-cleanup.log`。

报告本体：`kore/.agents/verify/site-root-r4-round23.md`。
