# svc-unblock 验收报告（kore-plugin-service 写能力解除评估 · 0.1.1）

> 日期: 2026-12-02 · 执行者: svc-unblock · 写域: `kore-plugin-service/{internal,info.json,manifest.json,CHANGELOG.md,README.md,tests}`、本报告
> 依据: [ADR-0073](../../docs/DECISIONS/0073-host-admin-root-surface.md) §3.3/§3.4/§6 · [`rootpolicy.go`](../../pkg/pluginapi/rootpolicy.go) · [rootpolicy-ext2 §8](rootpolicy-ext2.md)
> 纪律: 只改本仓与 `kore/.agents/verify/svc-unblock.md`；不 push、不 amend、不 `git add .`。

## 1. 结论（先说最重要的）

**写能力未解除，且当前不可合法解除**——这是本卡的**主要交付结论**，不是我未完成的工作。

`kore` 侧 `af6d99e`（ADR-0073）确实把 `systemctl` 的 6 个写动词加进了形状表，保护名单也在形状层生效。但**插件侧无法消费它**，存在三重结构性阻塞（每一条都实测坐实，见 §4）：

1. **写动词形状无 Tail 追加面 ⇒ unit 只能写死在安装期 argv 里**，无法接受运行时选定的服务名；
2. **没有任何已发布的 SDK tag 包含 `af6d99e`**，插件钉住的 `pkg/pluginapi v0.1.4` 里 `systemctl` 仍是只读；
3. 运行中的内核用自己编译的 `pluginapi`，插件若声明写动作，`ValidateRootAction` 在**安装期**就拒绝。

task 卡原任务 1「解除写方法」因此**不能按字面执行**：照做只有两条路，两条都违反纪律——把 unit 写死成少数几个（不符合通用服务管理，且 20 条动作上限只够约 3 个 unit）、或改插件钉的 SDK / 提交跨仓 `replace`（G-17 明令禁止）。

lead 裁决（2026-12-02）确认了此结论并把本轮收窄为 **patch 0.1.1**：修真实安全缺口 + 精确化不可用原因，**不解除写能力**。本报告即按此口径交付。

**本轮实际交付**：① 修掉保护名单双保险的一个真实缺口（`dbus.socket` / `ssh.socket` / `ssh*` 族漏判）；② `config.set` 与 6 写动词的不可用原因改为精确指向 ADR-0073 后续计划；③ 修掉一个**既有**数据竞争（`Probe` 缓存非并发安全，`make check` 的 race 段在干净 HEAD 上就红）；④ 真实 unit 控制面注入测试；⑤ 全套门禁 + dist 双打同 sha。

## 2. 解除动作数：**0 / 6**

| 动作 | 目标状态 | 实际状态 | 原因 |
| --- | --- | --- | --- |
| `service.start` | 真实执行 | `E_UNSUPPORTED` | 三重阻塞（§1） |
| `service.stop` | 真实执行 | `E_UNSUPPORTED` | 同上 |
| `service.restart` | 真实执行 | `E_UNSUPPORTED` | 同上 |
| `service.reload` | 真实执行 | `E_UNSUPPORTED` | 同上 |
| `service.enable` | 真实执行 | `E_UNSUPPORTED` | 同上 |
| `service.disable` | 真实执行 | `E_UNSUPPORTED` | 同上 |
| `service.config.set` | `E_UNSUPPORTED`（本卡要求保持） | `E_UNSUPPORTED` ✅ | ADR-0073 §3.4 明确不落该类别，错误信息已指向 §3.4/§6 |

**仍保留的护栏（未被削弱）**：`system:admin` capability 声明路径、两级确认、审计（unit/verb/结果）——这些设计在 `info.json` 里**没有**新增 `root_actions`，因为写方法根本没有上游通道；本轮未声明任何写动作，也未放宽任何既有校验。`available=false` + 可读原因 + 不伪成功的口径原样保留。

## 3. `config.set`：明确指向 ADR-0073 后续计划

错误信息从含糊的「形状表只开放只读子命令」改为可执行的具体指向：

- **reason**：`config.set` 需写 `/etc/systemd/system/<unit>.d/` 并 `daemon-reload`；ADR-0073 §3.4 明确本轮不落 systemd drop-in 的 `file_write` 类别，`daemon-reload` 也未进形状表；按 §6 复审条件 3，需先扩内核 `file_write` 文件模型（单文件 / 受控块合并 + 块级回滚）并单独出 ADR。
- **hint**：当前只能 `service.config.get` 只读查看；临时替代是在宿主终端手工编辑 drop-in 后 `systemctl daemon-reload`。
- **message**：`service.config.set 尚未实现：等待 ADR-0073 后续卡（systemd drop-in 写类别 + daemon-reload 形状），当前只读可用`

实测两条错误 detail 均含 `ADR-0073` 字样（§5 第 6 行）。

## 4. 三重阻塞的实测证据（可复核）

用 `kore/pkg/pluginapi` 的当前工作树（含 `af6d99e`）直接跑 `ValidateRootArgv` / `ValidateRootAppendedArgv`：

```
== A. 每个写动词：声明期(固定unit) / 执行期(追加unit) ==
start    声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝
stop     声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝
restart  声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝
reload   声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝
enable   声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝
disable  声明[verb unit]=<nil> | 追加unit的声明[verb]: 拒绝

== B. 逐 unit 固定声明能过 schema（证明只能靠枚举 unit） ==
  3 个 unit × 1 动词全部可声明：3/3（每条只能绑定一个固定 unit）
  若覆盖 6 动词 × N unit ⇒ 6N 条动作；单插件上限 20 条 ⇒ 最多约 3 个 unit

== C. 保护名单（形状层）确实拒绝 ==
  restart sshd.service             -> true
  restart kore.service             -> true
  restart systemd-journald.service -> true
```

lead 独立复现的四行证据（同样的结论）：

```
完整 argv 写死 nginx.service        → 通过
声明 ["systemctl","start"] 无 unit   → 拒绝
声明完整 argv 再追加 unit            → 拒绝（无 Tail）
```

SDK 发布缺口：

```
$ git tag --contains af6d99e
(空)
$ git merge-base --is-ancestor af6d99e 8e535f1   # v0.4.0
NO
$ git show 8e535f1:pkg/pluginapi/rootpolicy.go | grep -A2 '"systemctl"'
"systemctl": {Patterns: ... is-active / is-enabled / status / show / cat / list-units / list-unit-files / --version }  # 全部只读
```

用插件**实际钉住的** `v0.1.4` 验证同样失败：

```
read-only status        argv=[systemctl status nginx.service] validate=<nil>
write start fixed-unit  argv=[systemctl start nginx.service]  validate=systemctl 的语句 "start nginx.service" 不在受控形状内
```

## 5. 真实 start/stop 证据

**这组证据证明的是「宿主 systemd 的真实状态迁移与判据取值」，不是插件写方法已解冻。** 测试 `tests/fault/control_test.go` 自建 user scope sleep 服务（带 `[Install]` 段），用 `systemctl --user` 直接驱动：

```
$ KORE_REAL_FAULT=1 go test -run TestRealUnitControlFlow -v ./tests/fault/...
=== RUN   TestRealUnitControlFlow
    control_test.go:122: 真实 start 证据：unit=kore-svc-fault-probe.service is-active=active
    control_test.go:132: 真实 stop 证据：unit=kore-svc-fault-probe.service is-active=inactive
    control_test.go:142: 真实 enable 证据：unit=kore-svc-fault-probe.service is-enabled=enabled
    control_test.go:151: 真实 disable 证据：unit=kore-svc-fault-probe.service is-enabled=disabled
--- PASS: TestRealUnitControlFlow (0.71s)
ok  	github.com/pengtang1024/kore-plugin-service/tests/fault	0.713s
exit=0
```

**刻意设计的两点**：
- 插件 `svcop.Service` 探测的是 **system** scope（`/run/systemd/system`），user unit 不在它的查询面内，所以 status 断言直接用 `systemctl --user`，**不冒用插件的 `Status` 去读 user unit**（那会得到 not-found 而误判）。
- `is-active`/`is-enabled` 对「未激活/未启用」以**退出码 3** 作答——那是状态查询的正常回答。首版把 `err != nil` 当失败导致误报，已改为只看输出是否为空（`userState`），状态值交给断言。
- 前置条件（`KORE_REAL_FAULT=1` / systemctl / XDG_RUNTIME_DIR / user bus running / 非 root / unit 文件不覆盖他人）任一不满足即 `t.Skip` 并打印精确原因，**不伪造通过**。

## 6. 保护名单双保险：修掉一个真实缺口

内核形状层保护名单是 `kore.service` / `systemd-` / `dbus` / `ssh` / `sshd`（**裸前缀**）。插件层 `protectedPrefixes` 原本是 `{"systemd-", "dbus-", "polkit"}`，实测存在漏判：

| unit | 内核形状层 | 插件层（修前） | 判定 |
| --- | --- | --- | --- |
| `dbus.socket` | 拒绝 | **放行** | **GAP** |
| `ssh.socket` | 拒绝 | **放行** | **GAP** |
| `ssh@tty1.service` | 拒绝 | **放行** | **GAP** |
| `dbus.service` / `sshd.socket` / `sshd@eth0.service` | 拒绝 | 拒绝 | OK |

修法：`protectedPrefixes = {"systemd-", "dbus", "ssh", "sshd", "polkit"}`（`dbus`/`ssh` 用裸前缀，`dbus.socket`/`ssh.socket` 才会命中）。这与内核 §3.3 逐字对齐，且 `polkit` 等插件自主项保留。

> 注：`nginx.service` 等业务单元在插件层受保护、内核层放行——这是**有意更严**（插件层是二次校验，本就允许比内核更保守），**不是缺口**，未改动。

新增成对断言 `unit_test.go`：`dbus.socket`、`ssh.socket`、`sshd@eth0.service`、`ssh@tty1.service`、`systemd-journald.socket`、`kore.service` 必须 `Protected && RequiresAck`。

## 7. 顺带修掉的既有数据竞争（非本卡引入）

`make check` 的 race 段在**干净 HEAD（stash 后）**上就红，证明是既有缺陷、不是我引入的：

```
$ git stash push --include-untracked && go test -race ./tests/boundary/...
--- FAIL: TestConcurrentValidation (0.02s)
    testing.go:1712: race detected during execution of test
FAIL	github.com/pengtang1024/kore-plugin-service/tests/boundary	0.037s
baseline_race_exit=1
```

根因：`Service.Probe` 用 `s.env.Available || s.env.Reason != ""` 做缓存判断，16 个 goroutine 并发探测时同时写 `s.env` / `s.journal`。

修法：`Service` 增加 `sync.Once`，`Probe` 改为 `once.Do(func(){ s.env = s.probe(ctx) })`，探测体抽成 `probe`。Once 的 happens-before 边界保证读到的是一致快照，**且探测只真正跑一次**（原来并发下会重复 exec）。

新增 `TestProbeConcurrentSafe`：16 并发调用 + 计数执行器断言探针命令**恰好执行 2 次**（`systemctl --version` + `journalctl --version`），复试 race 清零。

## 8. 测试与退出码

环境按卡要求：`mkdir -p /tmp/gotmp-svcu`；`GOWORK=off GOCACHE=/tmp/gocache-svcu GOTMPDIR=/tmp/gotmp-svcu`。

| # | 命令（`kore-plugin-service`） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `gofmt -l .` | 0 | 无输出（clean） |
| 2 | `go build ./...` | 0 | 无输出 |
| 3 | `go vet ./...` | 0 | 无输出 |
| 4 | `go test -timeout 200s ./...` | 0 | 4 包全 ok |
| 5 | `make check`（gofmt+vet+test+race） | **0** | race 段 `ok .../tests/boundary 1.020s` |
| 6 | `KORE_REAL_FAULT=1 go test ./tests/fault/...` | **0** | 真实 start/stop/enable/disable 四行证据（§5） |
| 7 | `make dist` ×2 | 0 / 0 | sha `7ee7d3eb…` **两次一致** |
| 8 | `kore: go test ./internal/core/httpapi/...` | **0** | `ok ... 21.977s` |
| 9 | 错误 detail 含 `ADR-0073` | 0 | `start:` ✓ `config.set:` ✓ |

单测覆盖（本卡要求逐条对应）：

- **unit 白名单正反例** → 既有 `TestValidateUnitNameAccepts` / `Rejects`（glob/路径/空白/命令拼接/`$()`/反引号/管道/换行/超长）全绿。
- **保护名单拒绝（kore.service / sshd）** → 既有 `TestCheckProtection` + 本轮新增 socket/实例形态成对断言（`dbus.socket`、`ssh.socket`、`sshd@eth0.service`）。
- **危险动作确认门** → 保护项 `RequiresAck` 断言（新增用例同时校验 `Protected && RequiresAck`）。
- **审计字段（unit/verb/结果）** → 本轮**未声明 `root_actions`**，无执行通道，故无新增审计字段；既有 `E_UNSUPPORTED` 的 `detail{available,action,label,reason,hint}` 结构化字段由 `TestWriteVerbsRejected` 持续锁定。
- **并发探测** → 新增 `TestProbeConcurrentSafe`。

## 9. dist sha 与 commit

```
dist/service-0.1.1.tar.gz  sha256=7ee7d3eb493b2fac89d20d085f6dce91e2e8a23eccc25987e9fce562c6f0d5bb
size_bytes=1491851（包内声明）/ 实际 1491852，偏差 1 ≤ 2 ✅
```

两次 `make dist` 同 sha（位级可复现）。0.1.0 的旧产物未删（另一版本，属既有发布物）。

commit：见交付回报（`[agent:svc-unblock] fix(service): ...`）。

## 10. 残余与诚实边界

1. **6 个写动词未解除（0/6）** —— 需内核先给写动词加 `Tail: []ArgShape{shapeWritableServiceUnit}`（该 shape 的 `Check` 已含保护名单复核，加 Tail 不削弱保护）+ 发布含 `af6d99e` 的 SDK tag（如 `pkg/pluginapi/v0.5.0`）+ 内核升级，之后本仓才能：声明 `systemctl <verb>` 无 unit 的 argv、经 root-action 通道追加 unit、插件层白名单 + 保护名单双保险、补 `system:admin` capability 与审计（unit/verb/结果）。
2. **`config.set` 未实现** —— 依 ADR-0073 §3.4，需先扩 `internal/core/filewrite`（单文件 / 受控块合并 + 块级回滚）并单独出 ADR（§6 复审条件 3），不得借本 ADR 顺带放开。
3. **无 `root_actions` 声明** —— 本轮未新增任何 `root_actions`，`info.json` 仍只有 `system:read`。写方法保留只为前端稳定契约。
4. **`Server` 无 `once` 重置** —— `Probe` 的 `sync.Once` 意味着探测结果一旦确定就在进程生命周期内固定（与原有「一次探测、长期缓存」语义一致，只是现在真正并发安全）。若将来需要「重新探测」，须显式新增 `Reset` 语义，不能靠字段清零（会重新引入竞争）。
5. **真实注入的 scope 限制** —— `control_test.go` 验证的是 user scope 状态迁移；插件生产路径是 system scope，二者的 systemd 语义一致但权限模型不同。真实 system scope 注入需 root，不在本测试范围。
