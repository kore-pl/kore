# v0.2.0 全量门禁第 19 段 · 测试夹具 requires_kore 上界修复（fix-v020-fixtures）

> 状态: 已完成 · 里程碑: M5 · 依据 kore v0.2.0 全量门禁第19段修复
- 执行者：`fix-v020-fixtures`（写域仅 3 个夹具文件 + 本报告；未改门禁判据、未 push、未碰运行态、未装宿主包、未跑宿主构建）
- 依据：[gate-full.md §3.3](./gate-full.md)（第 19 段 6 个顶层用例失败原文与归因）、[kore/AGENTS.md §2/§3](../../../AGENTS.md)、[vm-prep.log](../0017-r5-fix-reverify/evidence/ubuntu-noble/vm-prep.log)

## 1. 改动

三处 `cmd/kored` 测试夹具 `requires_kore` 上界由 `<0.2.0` 抬至 `<0.3.0`，与内核 `version = "0.2.0"`（`cmd/kored/main.go:17`）及 29 仓发版口径一致：

| 文件 | 行 | 旧值 | 新值 |
| --- | ---: | --- | --- |
| `cmd/kored/install_test.go` | 198 | `"requires_kore": ">=0.1.0 <0.2.0"` | `"requires_kore": ">=0.1.0 <0.3.0"` |
| `cmd/kored/serve_fixture_test.go` | 19 | `testRequiresKore = ">=0.1.0 <0.2.0"` | `testRequiresKore = ">=0.1.0 <0.3.0"` |
| `cmd/kored/testdata/echoplugin/main.go` | 19 | `requiresKore = ">=0.1.0 <0.2.0"` | `requiresKore = ">=0.1.0 <0.3.0"` |

同文件族其它版本区间引用已核对：无其它 `requires_kore` 夹具常量；`cmd/kored/install_scenario_test.go:284-285` 的纯版本区间比较单测（`{">=0.1.0 <0.2.0", "0.2.0", false}` 等）按原样保留，未改。

## 2. VM 验证（Ubuntu 24.04.5 LTS，临时域 `kore-fv020`）

- 建 VM：`cloud-localds` NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）+ `qemu-img create -f qcow2 -b /mnt/data/vm/kore-evidence/noble.img -F qcow2 /mnt/data/vm/kore-fv020.qcow2 30G` + `virt-install --name kore-fv020 --memory 4096 --vcpus 4 --import --osinfo generic --network network=default --graphics none --noautoconsole`，均 exit 0；kernel `6.8.0-147-generic`，IP `192.168.122.201`。
- 工具链（VM 内，宿主未装包）：`apt-get install -y -qq make gcc git python3 xz-utils curl ca-certificates` exit 0；Go 1.26.8 / Node v24.21.0 / pnpm 12.26.0 / make 4.3 / gcc 13.3.0。
- 快照：宿主整目录 `tar -I 'zstd -T4'` + 精确排除 `.verify-gocache*` / `.verify-gomodcache*` / `.gomodcache*` / `.tmp*` / `node_modules` / `web/dist` / `kore/.tmp*` / `kore/config` 等运行态；942 MiB，sha256 `5bfa1709b147450bd8e7a45b123c4a64f92b2524eae89c84a5b55d52fae10741`（VM 内 sha256 逐字一致）；`kore/internal/core/config` 25 个条目完整保留、VM 内实测目录存在。
- Go 代理：`GOPROXY=https://goproxy.cn,direct`，`GOWORK=off`。

| 命令（VM 内 `cd /home/kore/work/kore`） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `gofmt -l cmd/kored/install_test.go cmd/kored/serve_fixture_test.go cmd/kored/testdata/echoplugin/main.go` | 0 | 空输出（三文件均合规） |
| `make web-dist`（embed 前置，快照按约定排除 `web/dist`） | 0 | `[OK] Vite 构建完成: web/dist/index.html web/dist/index.js web/dist/index.css` |
| `GOWORK=off go vet ./cmd/kored/` | 0 | 无诊断输出 |
| `GOWORK=off go test -count=1 -timeout 200s ./cmd/kored/` | 0 | `ok github.com/pengtang1024/kore/cmd/kored 21.878s`（含原 6 个失败用例） |
| `make race-full`（第 19 段判据本体：`GOWORK=off CGO_ENABLED=1 go test -race -count=1 -timeout 600s ./...`） | 0 | `[OK] 全仓 -race 通过（17 个包，100s，零 DATA RACE）` |

> 首轮 `go vet` / `go test` 因快照按约定排除 `web/dist` 出现 `web/embed.go:34:12: pattern all:dist: no matching files found`（setup failed），属 embed 产物缺失而非代码问题；VM 内 `make web-dist` 生成三件套后复跑全绿。`make race-full` 自带 `web-dist` 前置，单跑亦通过。

VM 清理：`virsh destroy kore-fv020` exit 0；`virsh undefine kore-fv020 --remove-all-storage` exit 0（删除 `vda` qcow2 与 `hda` seed.iso）；`/mnt/data/vm/kore-fv020-seed.iso`、`/mnt/data/vm/kore-fv020-scratch` 与本地一次性 key 已删除；未碰其它在跑 VM（`kore-fwl`、`kore-pg20`）。

## 3. 提交

本地精确 pathspec 提交：`[agent:fix-v020-fixtures] fix(cmd/kored): 测试夹具 requires_kore 上界抬至 <0.3.0，对齐内核 0.2.0`（仅 3 个夹具文件 + 本报告，未 push）。

## 4. 未验证项

- `make check` 全 21 段未复跑：第 15 / 18 段仍受兄弟仓 `firewall`（`ulimit -v` SIGSEGV）、`logs`（锁超时 flake）与面板两仓 G-20 判据问题阻断，属其它执行者写域；本轮只验第 19 段判据本体；
- 第 21 段 `make pluginapi-race`、宿主 Gitea/GitHub/Gitee 三端 CI 未跑；
- 未改门禁判据，未做离线复跑（`goproxy.cn` 全程可达）。
