# sys-unblock 验收报告（sysconfig 写能力：解除评估与精确化）

> 日期: 2026-12-02 · 执行者: sys-unblock · 写域: `kore-plugin-sysconfig/{internal,info.json,manifest.json,CHANGELOG.md,README.md,docs,tests}`、本报告
> 依据: [ADR-0073](../../docs/DECISIONS/0073-host-admin-root-surface.md)、[rootpolicy-ext2](./rootpolicy-ext2.md) §2/§6/§8、[ADR-0023](../../docs/DECISIONS/0023-zero-intrusion.md)、[ADR-0018](../../docs/DECISIONS/0018-privilege-model.md)
> 纪律: 只改 sysconfig 仓与本报告；未改内核；不 push、不 amend、不 `git add .`。

## 1. 结论（先给数）

**解除 0 个写方法 / 仍阻塞 8 个**（其中 hosts/fstab 系按 ADR-0073 §3.4 明确不落）。

任务卡预期的「真实解除」在本仓**当前不成立**，不是实现取舍，而是两条可复核的硬事实：

1. **SDK 未发布**：本仓 `go.mod` 钉 `pluginapi v0.4.0`。我实测该版本**不含**
   `hostnamectl` / `timedatectl` / `sysctl` / `mount` / `umount` / `swapon` / `swapoff`
   任何形状，也**不含** `sysctl.conf.d` 类别。ADR-0073 的落地提交（`af6d99e`、`b92ff74`）
   只存在于内核**工作树本地**：`git tag --contains af6d99e` = 0、`git branch -r --contains af6d99e` = 0，
   `pkg/pluginapi` 最新 tag 仍是 `v0.4.0`（远端 `git ls-remote --tags` 复核同结论）。
2. **形状无受控 Tail（关键，且是本轮新增的发现）**：ADR-0073 新增的 7 个形状**全部 `Tail=0`**，
   即声明 `argv` 之后**禁止任何追加参数**（`rootpolicy-ext2` §2 与 `TestHostAdminAppendedArgsRejected`
   已锁定）。而内核执行路径是：

   ```
   internal/core/privilege/service.go:109   argv := append([]string(nil), req.Action.Argv...)
   internal/core/privilege/service.go:110   argv = append(argv, req.Args...)
   internal/core/privilege/service.go:208   ValidateRootAppendedArgv(req.Action.Argv, req.Args)
   ```

   主机名 / 时区 / 挂载点 / swap 路径这些**用户值只能放在请求 `args`**。Tail 为空 ⇒ 执行期必然
   `E_INVALID`。于是只剩两条路：把值写死进 `info.json` 的 `argv`（改不了任何东西，是**伪实现**），
   或如实报不可用。**本卡选如实报不可用**（与 lead 裁决一致：不为凑 feat 而写死值）。

我实测确认了这一点（不是读 ADR 推断）：

```
declared=[hostnamectl set-hostname kore-host] appended=[web-01]
  err=hostnamectl 的该形状不接受追加参数（收到 ["web-01"]）
declared=[timedatectl set-timezone UTC] appended=[Asia/Shanghai]
  err=timedatectl 的该形状不接受追加参数（收到 ["Asia/Shanghai"]）
declared=[sysctl -w vm.swappiness=10] appended=[vm.swappiness=20]
  err=sysctl 的该形状不接受追加参数（收到 ["vm.swappiness=20"]）
declared=[mount /dev/sdb1 /mnt] appended=[/dev/sdc1]  → 同样拒绝
declared=[umount /mnt] appended=[/mnt/x]              → 同样拒绝
declared=[swapon /var/lib/kore/swapfile] appended=[…]  → 同样拒绝
```

## 2. 解除 / 仍阻塞清单

| 方法 | 状态 | 阻塞类别 | 精确原因 |
| --- | --- | --- | --- |
| `sysconfig.hostname.set` | **仍阻塞** | `root_action_shape` | SDK 无 `hostnamectl`；且该形状 `Tail=0`（用户值无处放） |
| `sysconfig.timezone.set` | **仍阻塞** | `root_action_shape` | SDK 无 `timedatectl`；`Tail=0` |
| `sysconfig.sysctl.set` | **仍阻塞** | `root_action_shape` + `file_write_class` | SDK 无 `sysctl -w` 且无 `sysctl.conf.d` |
| `sysconfig.sysctl.persist` | **仍阻塞** | `file_write_class` | 类别 `sysctl.conf.d` 未随 SDK 发布 |
| `sysconfig.swap.set` | **仍阻塞** | `root_action_shape` | SDK 无 `swapon`/`swapoff`；`Tail=0`；fstab 另需文件模型 |
| `sysconfig.disk.mount` | **仍阻塞** | `root_action_shape` | SDK 无 `mount`；`Tail=0` |
| `sysconfig.disk.umount` | **仍阻塞** | `root_action_shape` | SDK 无 `umount`；`Tail=0` |
| `sysconfig.hosts.set` | **仍阻塞（不做）** | `file_write_model` | ADR-0073 §3.4 明确不落，见 §3 |

只读 8 方法全部保持真实可用（未改动其实现）。

## 3. 类名口径统一（本卡第 3 项，已完成）

0.1.0 的 gate 用了 `hosts.file` / `swap.fstab.d` 两个**虚构类名**——内核从未收录，
且它们唯一能填的 `Dir` 只能是 `/etc/`，那会把**任意 `/etc/*.conf`** 纳入全局写白名单
（`internal/core/filewrite/filewrite.go:68-90` 的 `buildAllowedPrefixes()` 把每个类别 `Dir`
直接 append 进 `AllowedPrefixes`），属**真放宽**，ADR-0073 §3.4 明确否决。

本轮处理：

- 实际引用的类别**只剩内核真实存在的 `sysctl.conf.d`**（`/etc/sysctl.d/`、`.conf`、
  `kore-<plugin>-*.conf`、内容策略 `host.sysctl.v1`）；该目录本就在 `AllowedPrefixesV1` 内，
  引用它**不扩大任何写边界**。
- `hosts.file` / `swap.fstab.d` **删除**；hosts / fstab 改为明确披露
  「待内核扩 `internal/core/filewrite` 文件模型（单文件语义 + 受控块合并 + 块级回滚）并另出 ADR」，
  **不再虚构类名**。
- 新增断言锁定该口径：`TestFileClassNamesAlignedWithKernel`、`TestUnlandedFileTargetsHaveNoFakeClass`。

## 4. 真实注入与回读证据

### 4.1 写方法实际调用结果（在真机 Linux 上跑 Runtime.Call，非 mock）

```
sysconfig.hostname.set    -> E_UNSUPPORTED
sysconfig.timezone.set    -> E_UNSUPPORTED
sysconfig.sysctl.set      -> E_UNSUPPORTED
sysconfig.sysctl.persist  -> E_UNSUPPORTED
sysconfig.swap.set        -> E_UNSUPPORTED
sysconfig.disk.mount      -> E_UNSUPPORTED
sysconfig.disk.umount     -> E_UNSUPPORTED
sysconfig.hosts.set       -> E_UNSUPPORTED

== capabilities v0.1.1: 8 read + 8 write methods, 7 blockers ==
  [root_action_shape] 命令形状 hostnamectl（含受控 Tail）
  [root_action_shape] 命令形状 timedatectl（含受控 Tail）
  [file_write_model]  文件模型：待内核扩 filewrite（单文件/块合并 + 块级回滚）
  [file_write_class]  文件类别 sysctl.conf.d
  [root_action_shape] 命令形状 swapon（含受控 Tail）
  [root_action_shape] 命令形状 mount（含受控 Tail）
  [root_action_shape] 命令形状 umount（含受控 Tail）
```

**没有任何一个写方法返回成功**，符合「不得伪成功」红线（`TestWriteMethodsNeverSucceed` 常驻）。

### 4.2 「改时区→读回 / sysctl 写→读回 / swap 启停」为什么没有真机证据

诚实披露：这三项**本轮无法产出真实回读证据**，因为执行路径本身不存在（见 §1）。
在没有可声明的 `root_actions` 时以 root 跑 `timedatectl set-timezone` 只能靠 `sudo` 直接改宿主机
——那既绕开 ADR-0018 的提权通道，也会真的改动这台开发机的时区/内核参数/swap，属越权与破坏性操作，
不做。**替代证据**是把「为什么不能做」变成可执行断言：

- `TestDynamicValueMethodsBlockedByMissingTail`：只要某命令在 SDK 里没有受控 Tail，对应方法必须判阻塞；
  一旦内核补了 Tail，该测试立刻变红，提示改去实现执行路径（不会静默继续报阻塞）。
- `TestReasonsPointToADR0073`：每个写方法的拒绝原因都必须含 `ADR-0073`（不是泛泛「等内核」）。
- `TestBlockerKindClassification`：四类缺口归类不得互相冒充。

## 5. 回滚设计（ADR-0023 零侵入）

本轮**没有新增任何写入宿主的执行路径**，因此不需要新的备份/回滚实现；同时确认既有设计未被破坏：

- 写前备份与原子替换由内核侧 `internal/core/filewrite` 承担（`CopyRootDirName="backups"`，
  落 `<stateDir>/backups`，**不往 `/etc` 塞 `.bak`**）。
- 本插件仍不写任何安装目录外路径；swap 路径校验仍限定在 `<KORE_STATE_DIR>/swap` 内
  （`validateSwapPath`，越界即拒）。
- `writes_host` 动作的账本/回滚（`changes.jsonl` + 结构化 `purge_op`）在内核侧，未受本轮影响。

## 6. 变更清单（0.1.0 → 0.1.1，patch）

| 文件 | 变更 |
| --- | --- |
| `internal/sysconfig/gate.go` | 新增受控 Tail 探测（`commandTailMissing`/`commandHasTail`）；四类 blocker 归类；删除两个虚构类名；理由/下一步逐条指向 ADR-0073 |
| `internal/sysconfig/gate_test.go` | 新增 5 个断言（类名对齐 / 无假类名 / Tail 阻塞 / 理由指向 ADR-0073 / 归类不冒充），更新 2 个既有断言 |
| `info.json` / `manifest.json` | 版本 0.1.1；description 如实改写（写面仍不可用及其原因） |
| `CHANGELOG.md` / `docs/wiki/Changelog.md` | 0.1.1 条目，明写「没有解除任何写能力」 |
| `README.md` / `docs/DETAIL.*`（7 语言）/ `CONTRIBUTING.md` / `docs/wiki/Installation.md` | 阻塞表与补齐路径改写；dist 文件名与版本号同步；修正 CONTRIBUTING 的 `production`→`basic` 漂移 |

**未改动**：`info.json` 的 `root_actions`（仍 `[]`）、`requires_root`（仍 `false`）、`depth_level`（仍 `basic`）。

## 7. 验收命令与退出码

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `gofmt -l .` | **0** | 无输出（clean） |
| 2 | `GOWORK=off go build ./...` | **0** | 无输出 |
| 3 | `GOWORK=off go vet ./...` | **0** | 无输出 |
| 4 | `GOWORK=off go test -count=1 -timeout 200s ./...` | **0** | 5 个包全 ok（root / internal / boundary / e2e / fault） |
| 5 | `GOWORK=off go test -count=1 ./tests/fault/...`（真跑，不缓存） | **0** | `ok ... 9.935s` |
| 6 | `make dist` ×2 | **0** | 两次 sha 相同，见 §8 |
| 7 | `cd kore && GOWORK=off go test -count=1 ./internal/core/httpapi/...` | **0** | `ok ... 19.467s` |

环境：`mkdir -p /tmp/gotmp-sysu`、`GOWORK=off GOCACHE=/tmp/gocache-sysu GOTMPDIR=/tmp/gotmp-sysu`。

## 8. dist sha（两次一致）

```
dist/sysconfig-0.1.1.tar.gz
sha256 = aab27cd477a04ec47833fd717f02b577447e3cc798f2348e83c27630e68810fb
size_bytes 声明 1470084 / 包体实际 1470086（偏差 2，在 Makefile 的 ±2 收敛口径内）
两次独立 `make dist` 输出 sha 逐字节相同 → 位级可复现
```

## 9. commit sha

见 §10 提交记录（单一检查点提交，`[agent:sys-unblock]` 前缀）。

## 10. 残余与诚实边界

1. **解除数 = 0**，不是实现失败而是内核侧两个前置未就绪（SDK 未发布 + 形状无 Tail）。
   建议后续卡：① 先把 ADR-0073 的形状**打 tag 发布** `pluginapi` 新版本；
   ② 给 7 个形状补受控 `Tail`（每参数单独形状）；两者齐备后本插件声明 `root_actions` +
   bump `requires_kore` 即可自动放行（闸门是运行时自检，不必改判定逻辑）。
2. **本报告未产出「改时区→读回 / sysctl 写→读回 / swap 启停」真机回读**：无执行通道时只能靠
   `sudo` 直改开发机，属越权/破坏性操作，明确不做（理由见 §4.2）。
3. **`sysctl.persist` 的类别已存在但未发布**：`sysctl.conf.d` 在内核工作树（`b92ff74`）已落地，
   一旦随 SDK 发布，仅这一条可最先解除（不需要 Tail）。这是当前**距离可用最近**的一项。
4. **CONTRIBUTING 深度等级漂移已修**：原文写 `production`，而 `info.json` / README 均为 `basic`；
   按 G-20「如实声明」以代码事实为准改为 `basic`。
