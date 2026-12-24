# G-18 presets-check 独立复跑验证 · round17（隔离缓存）

> 执行者：g18-isolated-r17（lead 派发的独立 verifier，未复用实现者结论） · 时间：2026-12-08 18:28–18:33 CST · 工作区：`/home/pt/Work/GolandProjects/kore-pl`
> **只读纪律**：未改任何源码 / 文档 / 配置 / 运行态，未提交、未 push、未重启服务。写入仅本报告（untracked）+ 命令显式指定的 `.tmp/gocache-g18-round17` / `.tmp/gopath-g18-round17` 缓存与过程日志；未创建任何一次性脚本。
> 对照基线：`kore/.agents/verify/v10-gate-status-round17.md:49`（默认环境 `make presets-check` → exit 2 / 8 pass / 21 warn / 10 fail）。

## 0. 结论先行

| 项 | 结论 |
| --- | --- |
| 隔离 GOCACHE/GOPATH 下 G-18 判据本体 | **PASS**：`presets-check: 8 pass, 21 warn, 0 fail`，脚本 exit **0**；判据②/① 各 26/26 仓真跑 PASS；depth 不一致 0；8 个预设全 OK |
| 原 10 条 FAIL 定性 | **10/10 环境性**（默认 `/home/pt/.cache/go-build` 只读），**0 条代码性、0 条口径误解**；其中 8 条是测试包编译期 `read-only file system`，2 条（runtime-php / runtime-python）是测试内部再 `go build` 插件二进制时命中同一只读缓存，**不是断言失败** |
| 「21 条合成故障登记 WARN 被误计」 | **未发生**：21 WARN = 20 条已登记合成债 + 1 条陈旧登记提示（ssh-guard），全部按 WARN 非阻断；没有一条 FAIL 来自合成登记 |
| 默认执行面 | **仍红**：对照复跑 `presets-check: 8 pass, 21 warn, 10 fail` / 脚本 exit 1（make 包装后 exit 2）。判据满足 ≠ 当前命令已绿 |
| CI 链接 | **仍缺**：两个 workflow 目录 grep `presets-check` 零命中（见 §3.3）；不可写成「质量类已全部已证」 |

## 1. 复跑命令、退出码与关键输出

### 1.1 隔离环境（任务指定命令，直接跑脚本不经 make）

```
cd /home/pt/Work/GolandProjects/kore-pl/kore && \
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-g18-round17 \
  GOWORK=off \
  GOPATH=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-g18-round17 \
  bash scripts/presets-check.sh
``

- **退出码：0**（过程日志 `.tmp/g18-round17-presets-check.log:44` 的 `__EXIT=0`）
- 汇总行（原文）：`presets-check: 8 pass, 21 warn, 0 fail`
- **FAIL 条数 0 → 无 FAIL 原文可贴**；以下为该次运行的关键原文（未截断）：

```
[INFO] depth_level 核对: 27 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）
[INFO] production 声明核对: 26 条 · 判据①②硬判据通过 26 条（其中合成登记 WARN 20 条；其余为待裁决 WARN 或已 FAIL）
[INFO] 判据② 实跑: 26 个仓 → go test PASS 26 / 不通过 0 · 累计 47.3s（单仓上限 180s；静态已不满足的仓仍跑，暴露实跑红）
[INFO] 判据① 实跑: 静态核对通过 26 个仓 → go test PASS 26 / 不通过 0 · 累计 37.0s（单仓上限 120s；静态已不满足的仓不跑）
[OK] db-only.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 13.13 MiB
[OK] dev.json: 3 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 4.32 MiB
[OK] full.json: 27 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 60.52 MiB
[OK] gateway.json: 4 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 11.64 MiB
[OK] minimal.json: 0 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 0.00 MiB
[OK] security.json: 5 个引用 · 常驻 0 个 = 0 MiB（红线 48 / 目标 24）· 包体积 12.93 MiB
[OK] web-lite.json: 3 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 7.46 MiB
[OK] web-pro.json: 6 个引用 · 常驻 1 个 = 8 MiB（红线 48 / 目标 24）· 包体积 14.55 MiB
presets-check: 8 pass, 21 warn, 0 fail
```

WARN 构成（逐行核对日志 line 8–28）：20 条 `[WARN] production 判据② 合成故障登记（非真实注入，v1.1 前补）`（app-deploy / backup / container / cron / db-mysql / db-postgres / discover / file / firewall / logs / monitor / network / process / redis / runtime-node / runtime-php / runtime-python / ssl / terminal / waf）+ 1 条 `[WARN] 判据② 合成登记清单陈旧条目: ssh-guard …`（真实注入已补齐、提示移出清单）= **21**，与汇总一致；均为非阻断债务登记，性质是「合成注入已登记」而非判据不满足。

### 1.2 对照：默认 GOCACHE 复跑（为逐条定性原 10 FAIL，非任务主命令）

```
cd /home/pt/Work/GolandProjects/kore-pl/kore && bash scripts/presets-check.sh
``

- **退出码：1**（make 包装即 round17 记录的 exit 2）；汇总行：`presets-check: 8 pass, 21 warn, 10 fail`
- 实跑汇总原文：`[INFO] 判据② 实跑: 26 个仓 → go test PASS 18 / 不通过 8 · 累计 21.5s`；`[INFO] 判据① 实跑: 静态核对通过 26 个仓 → go test PASS 16 / 不通过 10 · 累计 23.0s`
- 与 round17 记录的 8/21/10、18/8、16/10 完全复现，说明那次结果不是偶发。

## 2. 逐条 FAIL 定性（默认 GOCACHE 的 10 条，全部贴原文）

定性口径：① GOCACHE/GOMODCACHE 只读（环境性）② 模块校验和/网络（本次无一条命中）③ 真实代码/测试数据问题（本次无一条命中）。
**隔离逐条复跑命令统一模板**（每条均单独执行、单仓上限同门禁）：

```
cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-<id> && \
  GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-g18-round17 GOWORK=off \
  GOPATH=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gopath-g18-round17 \
  go test -count=1 -timeout 180s ./tests/fault/...     # 判据②
  go test -count=1 -timeout 120s ./tests/boundary/     # 判据①
``

| # | 仓 | 默认环境原 FAIL 原文（逐字，未截断） | 隔离逐条复跑（命令同上） | 定性 |
| --- | --- | --- | --- | --- |
| 1 | backup | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: backup: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/cgroup_test.go:6:2: open /home/pt/.cache/go-build/5b/5b67b671efc2fd4983d79a3ffd809dcdcd28fb337dab3e35f0b18bfe9d1fec5f-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: backup: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：FAIL	./tests/boundary [setup failed]` | FAULT_EXIT=0（`ok .../tests/fault 0.007s`）／BOUNDARY_EXIT=0（`ok .../tests/boundary 0.073s`） | ① 环境性 |
| 2 | container | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: container: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/cgroup_test.go:8:2: open /home/pt/.cache/go-build/93/930c81d1909e59bb23e7d529c2d865cd41c95330d6c181b106ea656ba36009e2-d: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: container: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/helper_test.go:17:2: open .../930c81d1…-d: read-only file system` | FAULT_EXIT=0（0.005s）／BOUNDARY_EXIT=0（0.007s） | ① 环境性 |
| 3 | db-mysql | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: db-mysql: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/cgroup_test.go:6:2: open /home/pt/.cache/go-build/17/17f9e95dbaf3cb1ea663ad5a8b01b4d01913710f4741abb66b1efd37cde62e6f-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: db-mysql: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/concurrency_test.go:13:2: open .../17f9e95d…-a: read-only file system` | FAULT_EXIT=0（0.012s）／BOUNDARY_EXIT=0（0.203s） | ① 环境性 |
| 4 | db-postgres | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: db-postgres: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/inject_test.go:8:2: open /home/pt/.cache/go-build/73/731c4720891a015a271160b65ffd698e5264c6c72985dd725c58ec16fa658cc9-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: db-postgres: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/helper_test.go:17:2: open .../731c4720…-a: read-only file system` | FAULT_EXIT=0（2.021s）／BOUNDARY_EXIT=0（0.007s） | ① 环境性 |
| 5 | firewall | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: firewall: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/cgroup_test.go:6:2: open /home/pt/.cache/go-build/b6/b605b94c0234d59176a3b1e9664d30dcc3a3d6f4e4818575772980be3f53fe27-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: firewall: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/concurrency_test.go:10:2: open .../b605b94c…-a: read-only file system` | FAULT_EXIT=0（0.005s）／BOUNDARY_EXIT=0（0.094s） | ① 环境性 |
| 6 | network | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: network: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/fault_test.go:14:2: open /home/pt/.cache/go-build/b1/b16039164e787e8144a9460e9c358974e6e0fb069d91d2b5ae251c61983a735d-d: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: network: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/boundary_test.go:13:2: open .../b1603916…-d: read-only file system` | FAULT_EXIT=0（0.006s）／BOUNDARY_EXIT=0（0.062s） | ① 环境性 |
| 7 | redis | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: redis: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/cgroup_test.go:6:2: open /home/pt/.cache/go-build/9b/9b8b273d5ee7e912f68fcf4300048d3152d8271ad6b94eac27be7e68e4c68f6d-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: redis: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/concurrency_test.go:14:2: open .../9b8b273d…-a: read-only file system` | FAULT_EXIT=0（0.006s）／BOUNDARY_EXIT=0（0.079s） | ① 环境性 |
| 8 | runtime-php | `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: runtime-php: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.4s）：--- FAIL: TestPermissionDeniedSocket (0.01s)` | 单独 `-run TestPermissionDeniedSocket -v`：默认 `permission_test.go:114: 构建插件二进制失败: exit status 1 / open /home/pt/.cache/go-build/e1/e1486626948689d85a94da8f3a2c0301fa48352cabcd1ceb4e9944154fb74cc3-d: read-only file system` / DEFAULT_EXIT=1；**隔离 `--- PASS: TestPermissionDeniedSocket (0.19s)` / ISOLATED_EXIT=0** | ① 环境性（测试内部再 `go build` 命中同一只读缓存，非断言失败；易误判为代码性） |
| 9 | runtime-python | `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: runtime-python: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（5.2s）：--- FAIL: TestPermissionDeniedSocketDir (0.01s)` | 单独 `-run TestPermissionDeniedSocketDir -v`：默认 `permission_test.go:165: 构建插件二进制失败: exit status 1 / open /home/pt/.cache/go-build/f8/f860f2b2ca820734a1255ca451f1161e34ed83a59d78c75150dc024b1ef82d27-d: read-only file system` / DEFAULT_EXIT=1；**隔离 `--- PASS: TestPermissionDeniedSocketDir (0.15s)` / ISOLATED_EXIT=0** | ① 环境性（同上，嵌套 go build） |
| 10 | sysconfig | `[FAIL] production 判据②不满足（硬判据，清单不豁免）: sysconfig: 判据②不满足：go test ./tests/fault/... -count=1 未通过（0.0s，单仓上限 180s）：tests/fault/helper_test.go:9:2: open /home/pt/.cache/go-build/40/405423993a238097609d1ec2407d27f9196b965924211f2bb069131b3e0698ba-a: read-only file system` ／ `[FAIL] production 判据①不满足（未登记待裁决清单，阻断）: sysconfig: 判据①不满足：go test ./tests/boundary/ -count=1 未通过（0.0s）：tests/boundary/helper_test.go:9:2: open .../40542399…-a: read-only file system` | FAULT_EXIT=0（`ok .../tests/fault 9.775s`）／BOUNDARY_EXIT=0（`ok .../tests/boundary 0.040s`）；两处 helper_test.go:9 均为 `import "…/internal/sysconfig"`，即编译期找包时写缓存失败 | ① 环境性 |

> 表中 #2–#7 的 `open .../xxx: read-only file system` 为保持表格可读省略了中间哈希，完整哈希见过程日志 `.tmp/g18-round17-default-presets-check.log:9-43`（逐字原文）；#1/#8/#9/#10 的关键错误行已按原文完整贴出。全部 10 条均**单独复跑**（非仅依赖全量脚本的汇总），且隔离下 fault/boundary 全部 exit 0。

## 3. G-18 判据口径只读核对

### 3.1 口径真源与实现一致

- `scripts/presets-check.sh:8-64`（头部注释）与 `.agents/QUALITY-GATES.md:69`（G-18 行）逐项对齐：① id 可在索引解析 ② 版本区间只认精确 / `^` / `~` / 比较器集合（其余写法 FAIL 不静默跳过）③ 常驻 RSS ≤48 MiB 红线 / ≤24 MiB 目标 + 同时常驻 ≤3 + 单包 ≤25 MiB ④ 失败指名 preset+id+区间+原因。代码有 `TOKEN_RE` / `satisfies()` / `--self-test` 正反用例（:123-215、:268-314）支撑，非纸面判据。
- **深度等级一致性**（G-20，脚本 :19-24 / :382-395；QUALITY-GATES.md:77）：索引 `depth_level` == 仓库 `info.json`；不一致且登记 `scripts/depth-level-pending.txt` → WARN，未登记 → FAIL，陈旧条目 → WARN。本次实测 `27 个已收录插件 · 不一致 0 条（已知待裁决 0 / 新增 0）`，清单 9 行中无生效条目（与 QUALITY-GATES.md:77「2026-11-30 已清空」一致）。
- **out_of_box 预设**（脚本 :25-26、:978-991；AGENTS.md G-18 行）：`out_of_box=true` 预设不得引用索引 `depth_level≠production` 插件，看索引不看 `desired`。本次 8 个预设全部 `[OK]`，无该条 FAIL。
- **判据②四类硬检查 + 合成登记 + 实跑**（脚本 :29-48、`FAULT_CATEGORIES` :579-625、合成识别面 :603-609、`fault-synthetic-pending.txt` 加载 :649-670、执行 :686-726；QUALITY-GATES.md:81）：kill -9 / 超时 / 磁盘满 / cgroup 超限四类是**硬判据、清单不豁免**；合成命中已登记 → WARN、未登记 → FAIL、陈旧 → WARN；`GOWORK=off go test ./tests/fault/... -count=1` 红/编译失败/超时 → FAIL。本次 26/26 实跑 PASS；21 WARN 全部来自合成登记（20 生效 + 1 陈旧），**没有一条 WARN 被误计为 FAIL，也没有一条 FAIL 是合成登记**。
- **判据①边界分层**（脚本 :49-60、:800-826、:835-845；QUALITY-GATES.md:82）：目录 / `func Test` / 并发证据 ≥1 / 四类代表性覆盖 + 静态通过后 `GOWORK=off go test ./tests/boundary/ -count=1` 真跑；清单内 WARN / 外 FAIL。本次 26/26 真跑 PASS；原 10 FAIL 中的 2 条（runtime-php/python）在 `boundary-pending.txt` 内与否均不影响结论——隔离下真跑绿，且默认下失败原因是嵌套 `go build` 写缓存失败。

### 3.2 计数口径

`n_fail` 按**仓**计（脚本 :845-846：`if fault_issues or (boundary_issues and pid not in boundary_pending_ids): n_fail += 1`），一个仓同时判据①/②不满足仍只记 1 fail。故 `10 fail` = 10 个仓，而非 10 个 `[FAIL]` 行；这与 `判据① 不通过 10` / `判据② 不通过 8` 的口径不同，不可混用。隔离后两者均归零。

### 3.3 CI 链接（未接入，非本轮改动）

只读 `grep -rn 'presets-check' .github/workflows/ .gitea/workflows/` **零命中**；与 `v10-gate-status-round17.md:29,72` 的「CI 链接未接 / 服务端前置未验」一致。本轮未改任何 workflow，也未验证 act_runner / Gitea Actions 服务端状态。

## 4. 结论与建议

**G-18 判据本体可判 PASS（在隔离缓存执行面）**：8 个预设全 OK、depth 一致 0 不一致、判据② 四类硬检查 + 合成登记 + 26/26 真跑 PASS、判据① 26/26 真跑 PASS、0 FAIL。原 10 条 FAIL 经逐条复跑 100% 定性为环境性（默认 GOCACHE 只读），无代码性、无口径误解、无网络/校验和问题；因此不能把 round17 的「质量类阻断」直接归因为仓库腐烂，但也不能把「隔离后绿」写成「当前 `make presets-check` 已绿」——默认执行面复跑仍 exit 1（make exit 2），**CI 链接仍缺**，第 2 类质量尚不能整体升级为「已证」。

**建议下一步单一动作**：在门禁自身（`scripts/presets-check.sh` 的 go test runner 或 `Makefile` 的 `presets-check` 目标）把 GOCACHE/GOMODCACHE 固定到工作区内可写隔离目录，使 `make presets-check` 在默认执行面 exit 0；这是唯一一处改动即可把「判据已满足」变成「门禁真绿」，且不需要外部条件。CI 接入另列后续动作（本轮未做，服务端前置仍未验）。

## 5. 未验证项（如实）

- 未验证 `KORE_REAL_FAULT=1` 真实注入（本轮均走默认 skip 路径；其串行纪律见 kore/AGENTS.md §4，非本任务范围）。
- 未验证 CI 服务端（act_runner 注册 / Gitea Actions 启用）；只读 grep 仅证明 workflow 未引用 presets-check。
- 未验证跨发行版真机 / arm64 真机 / 生产 CA / 60s idle 等 round17 列出的外部阻断项；与本任务无关，未外推结论。
- 未做提交 / push；报告文件为 untracked，未按 G-12/G-07 作为代码检查点提交。
- `.tmp` 下两份过程日志（隔离 / 默认各一份）与两个隔离缓存目录为本轮命令产物，作为证据保留在 `.tmp`，未进 git、非一次性脚本。
