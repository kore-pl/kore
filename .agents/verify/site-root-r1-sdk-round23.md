# R1 SDK 报告：ADR-0079 方案 A 的受控目录预置声明（round23）

> 状态：**实现完成；VM 内 gofmt / vet / test / -race 四门禁全绿，正反例逐条全 PASS/REJECT（证据见 §3）**。角色：implementer（site-root-r1b）；接手前 agent 的 7 行半成品并补全。
> 写域：`kore/pkg/pluginapi/rootaction.go`、`kore/pkg/pluginapi/rootdirprovision_test.go`、本报告。未碰 cmd / internal / scripts / thin-shell / 插件仓 / docs / LOG / web / Makefile / 运行态；未提交 / push / tag。
> 依据：ADR-0079（accepted 分阶段）§0 / §2.1 / §3.2 R1-a/R1-b；ADR-0028 / 0052 / 0053 受控写原语家族；G-01 / G-14 / G-24 / G-31。

## 1. 实现内容

### 1.1 `DirProvision` 类型（`rootaction.go`）

`RootAction` 新增第五种声明字段 `DirProvision *DirProvision`（JSON `dir_provision,omitempty`）。类型字段全部为具体类型，无 `any` / `object` / `map[string]any`（G-24）：

| 字段 | 类型 / JSON | 固定值（协议常量） | 语义 |
| --- | --- | --- | --- |
| `TargetTemplate` | `string` / `target_template` | `<install>/sites/<domain>`（`DirProvisionTargetTemplate`） | 目标路径模板；占位符由 R2 内核按 `InstallRoot` 与请求 `args[0]` 展开。插件不能给绝对路径、`..`、软链特征、控制字符。 |
| `Mode` | `string` / `mode` | `0755`（`DirProvisionMode`） | 目录落盘权限；`0` + 三位八进制（`^0[0-7]{3}$`），拒 setuid(4xxx) / setgid(2xxx) / sticky(1xxx) 四位模式与其它位。普通文件 0644 由插件在自己域内建，不由本动作赋予。 |
| `OwnerSource` | `string` / `owner_source` | `plugin_identity`（`DirProvisionOwnerSourcePluginIdentity`） | 属主来源；内核从当前插件身份派生 `kore-<id>`。**没有 owner 字段**，不接受插件/请求指定 root。 |

刻意不设 `Domain` / `Owner` / `Idempotent` 等可调字段：domain 只在请求期经 `args[0]` 传入（不透明参数，不进内核词表，G-01）；属主固定派生；幂等语义写死在 ADR-0079 §2.1（已存在且 owner+mode 一致 → no-op；不符或含未知内容 → REJECT，绝不静默 chown），不开放给声明切换。

### 1.2 校验规则

1. **互斥**：`ValidateRootAction` 中 `dir_provision` 与 `argv` / `file_write` / `file_delete` / `block_write` 任一同时声明即拒绝；四种旧声明彼此的原有互斥与错误文案保持不变（零回归）。
2. **分支**：命中 `dir_provision` 走 `validateDirProvisionAction`，不要求 `argv`，`timeout_s` 允许缺省 0（填了须在 1–300）。
3. **形状**：`ValidateDirProvision` 逐条拒空 target / 控制字符 / `..` / 绝对路径逃逸（`/var/www`、`/etc`、`/tmp` 等）/ 软链特征（`->`、`@`、`\`）/ 任何不等于固定模板的值；mode 先过 `^0[0-7]{3}$`（前导 0 + 三位八进制）再要求精确 `0755`；owner_source 只接受 `plugin_identity`。
4. **跨字段**：`writes_host` 必须 false（安装内 A 圈，不进 `changes.jsonl`）；不得声明 `purge_op` / `purge_kind`（无反向原语，回滚靠 `rm -rf <install>`）。
5. **请求参数**：`ValidateDirProvisionDomain` 校验 `args[0]` 单层 domain 段：非空、无控制字符、无 `/` 或 `\`、非 `.` / `..` / 含 `..`、匹配 `^[A-Za-z0-9._-]+$`。只验形状，不查词表、不缓存。
6. **边界**：逐段 `Lstat` + `realpath` 收口属 R2 执行器；本轮只做声明与校验，不触碰内核执行路径。

## 2. 正反例表（table-driven 单测）

正例（期望 ACCEPT）：

| 用例 | 结果 |
| --- | --- |
| 合法 dir_provision 声明 | PASS |
| 合法 dir_provision + timeout 300 | PASS |
| 旧声明 argv 单独存在不误伤 | PASS |
| 旧声明 file_write 单独存在不误伤 | PASS |
| 旧声明 file_delete 单独存在不误伤 | PASS |
| 旧声明 block_write 单独存在不误伤 | PASS |
| 合法 domain `example.com` / `site01` / `my_site-1` | PASS |
| JSON 中 `owner=root` 被结构丢弃、字段名为 target_template/mode/owner_source | PASS |

反例（期望 REJECT）：target 含 `..`、指向 `/var/www/<domain>`、`/etc/<domain>`、`/tmp/<domain>`、含软链特征 `->`、含控制字符；mode 4755 / 2755 / 1755 / 0888 / 0777；`writes_host=true`；同时声明 `argv`；同时声明 `file_write`；`owner_source=root`；声明 `purge_op`；timeout 301；domain 空 / 含斜杠 / 含反斜杠 / `.` / `..` / `a..b` / 含控制字符 / 含中文。逐条原文见 §3.3。

## 3. VM 验证（宿主只读）

### 3.1 环境与前置（最终证据轮 ATTEMPT4，2026-12-12T15:47:14+0800）

- 域 `kore-r1-sdk`（4 vCPU / 4 GiB / 20 GiB overlay）；Ubuntu 24.04.5 LTS（Noble，x86_64）；IP 192.168.122.248；SSH 统一 `-F /dev/null`。
- Go 1.26.8 官方 tarball（VM 内 `curl -fL`，sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`，`tar -hxzf` 解引用展开，规避 GOROOT 相对符号链接坑）；gcc 13.3.0（VM 内 `build-essential`）。
- 宿主只读：仅 `tar -C <pkg/pluginapi> -czf` 打包未提交源码 → scp 入 VM；宿主/VM 源码 sha256 对齐：`rootaction.go=ff2acb3d6b32ad2a88594ba2eb65daaf23f490aa270d4509ea1d777ff995d81f`、`rootdirprovision_test.go=499aca5096b4aa125b60e2d4627fa493cdc7faeaef21922d17398155ceab1c6a`。
- 统一前置：`cd /home/kore/r1/pluginapi && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOWORK=off CGO_ENABLED=1`。
- 前置退出码原文：`EXIT[qemu-img-info]=0`、`EXIT[ssh-keygen]=0`、`EXIT[seed]=0`、`EXIT[qemu-img-create]=0`、`EXIT[virt-install]=0`、`EXIT[ssh-ready]=0`、`EXIT[apt-build-essential]=0`、`EXIT[go-tarball]=0`、`EXIT[tar-source]=0`、`EXIT[scp]=0`、`EXIT[extract]=0`。

### 3.2 门禁命令 + 退出码 + 原文

| VM 内命令 | 退出码 | 原文 |
| --- | --- | --- |
| `go version` | 0 | `go version go1.26.8 linux/amd64` |
| `gofmt -l .` | 0 | 无输出 |
| `go vet ./...` | 0 | 无诊断 |
| `go test -count=1 -timeout 200s ./...` | 0 | `ok  	github.com/pengtang1024/kore/pkg/pluginapi	0.032s` / `ok  	github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest	0.005s` |
| `go test -race -count=1 -timeout 200s ./...` | 0 | `ok  	github.com/pengtang1024/kore/pkg/pluginapi	1.152s` / `ok  	github.com/pengtang1024/kore/pkg/pluginapi/pluginapitest	1.020s` |
| `go test -count=1 -timeout 200s -v -run "TestValidateRootActionDirProvision\|TestValidateDirProvisionDomain\|TestDirProvisionNoOwnerField" .` | 0 | 见 §3.3 逐条原文；三个测试函数全 PASS |
| `go test -race -count=1 -timeout 200s -v -run "..." .` | 0 | 同上三个函数全 PASS，零 DATA RACE |

全量日志扫描 `DATA RACE` 与 `^FAIL`：原文 `SCAN_CLEAN: no DATA RACE / FAIL`。

### 3.3 正反例逐条原文（VM 内 `go test -v`，未删改，临时路径不涉及）

```text
=== RUN   TestValidateRootActionDirProvision
=== RUN   TestValidateRootActionDirProvision/合法_dir_provision_声明通过
    rootdirprovision_test.go:176: ACCEPT 合法 dir_provision 声明通过
=== RUN   TestValidateRootActionDirProvision/合法_dir_provision_带合法_timeout_通过
    rootdirprovision_test.go:176: ACCEPT 合法 dir_provision 带合法 timeout 通过
=== RUN   TestValidateRootActionDirProvision/旧声明_argv_单独存在不误伤
    rootdirprovision_test.go:176: ACCEPT 旧声明 argv 单独存在不误伤
=== RUN   TestValidateRootActionDirProvision/旧声明_file_write_单独存在不误伤
    rootdirprovision_test.go:176: ACCEPT 旧声明 file_write 单独存在不误伤
=== RUN   TestValidateRootActionDirProvision/旧声明_file_delete_单独存在不误伤
    rootdirprovision_test.go:176: ACCEPT 旧声明 file_delete 单独存在不误伤
=== RUN   TestValidateRootActionDirProvision/旧声明_block_write_单独存在不误伤
    rootdirprovision_test.go:176: ACCEPT 旧声明 block_write 单独存在不误伤
=== RUN   TestValidateRootActionDirProvision/target_含_..
    rootdirprovision_test.go:179: REJECT target 含 ..: dir_provision.target_template 不得含 ..（"<install>/sites/../config"）
=== RUN   TestValidateRootActionDirProvision/target_指向_/var/www
    rootdirprovision_test.go:179: REJECT target 指向 /var/www: dir_provision.target_template 不得是绝对路径（"/var/www/<domain>"；install root 只能由内核展开）
=== RUN   TestValidateRootActionDirProvision/target_指向_/etc
    rootdirprovision_test.go:179: REJECT target 指向 /etc: dir_provision.target_template 不得是绝对路径（"/etc/<domain>"；install root 只能由内核展开）
=== RUN   TestValidateRootActionDirProvision/target_指向_/tmp_逃逸
    rootdirprovision_test.go:179: REJECT target 指向 /tmp 逃逸: dir_provision.target_template 不得是绝对路径（"/tmp/<domain>"；install root 只能由内核展开）
=== RUN   TestValidateRootActionDirProvision/target_含软链特征
    rootdirprovision_test.go:179: REJECT target 含软链特征: dir_provision.target_template 含软链特征（"<install>/sites/<domain>->/etc"）
=== RUN   TestValidateRootActionDirProvision/target_含控制字符
    rootdirprovision_test.go:179: REJECT target 含控制字符: dir_provision.target_template 含控制字符
=== RUN   TestValidateRootActionDirProvision/mode_setuid_4755
    rootdirprovision_test.go:179: REJECT mode setuid 4755: dir_provision.mode="4755" 必须是 0 + 三位八进制（如 0755；拒 setuid/setgid/sticky 四位模式）
=== RUN   TestValidateRootActionDirProvision/mode_setgid_2755
    rootdirprovision_test.go:179: REJECT mode setgid 2755: dir_provision.mode="2755" 必须是 0 + 三位八进制（如 0755；拒 setuid/setgid/sticky 四位模式）
=== RUN   TestValidateRootActionDirProvision/mode_sticky_1755
    rootdirprovision_test.go:179: REJECT mode sticky 1755: dir_provision.mode="1755" 必须是 0 + 三位八进制（如 0755；拒 setuid/setgid/sticky 四位模式）
=== RUN   TestValidateRootActionDirProvision/mode_非三位八进制_0888
    rootdirprovision_test.go:179: REJECT mode 非三位八进制 0888: dir_provision.mode="0888" 必须是 0 + 三位八进制（如 0755；拒 setuid/setgid/sticky 四位模式）
=== RUN   TestValidateRootActionDirProvision/mode_三位但非_0755（0777）
    rootdirprovision_test.go:179: REJECT mode 三位但非 0755（0777）: dir_provision.mode="0777" 必须为 "0755"（目录契约固定 0755）
=== RUN   TestValidateRootActionDirProvision/writes_host=true_拒绝
    rootdirprovision_test.go:179: REJECT writes_host=true 拒绝: dir_provision 动作必须 writes_host=false（安装内 A 圈，不进 changes.jsonl）
=== RUN   TestValidateRootActionDirProvision/同时声明_argv_拒绝
    rootdirprovision_test.go:179: REJECT 同时声明 argv 拒绝: dir_provision 动作不得声明 argv（目录预置不执行外部命令，当前 3 项）
=== RUN   TestValidateRootActionDirProvision/同时声明_file_write_拒绝
    rootdirprovision_test.go:179: REJECT 同时声明 file_write 拒绝: dir_provision 与 file_write / file_delete / block_write 不能同时声明：一个动作只能有一种语义
=== RUN   TestValidateRootActionDirProvision/owner_source=root_拒绝
    rootdirprovision_test.go:179: REJECT owner_source=root 拒绝: dir_provision.owner_source="root" 只接受 "plugin_identity"（属主从当前插件身份派生，不接受 owner=root）
=== RUN   TestValidateRootActionDirProvision/声明_purge_op_拒绝
    rootdirprovision_test.go:179: REJECT 声明 purge_op 拒绝: dir_provision 动作不得声明 purge_op / purge_kind（无反向原语，回滚靠 rm -rf <install>）
=== RUN   TestValidateRootActionDirProvision/timeout_越界拒绝
    rootdirprovision_test.go:179: REJECT timeout 越界拒绝: timeout_s=301 超出 1–300
--- PASS: TestValidateRootActionDirProvision (0.00s)
    --- PASS: TestValidateRootActionDirProvision/合法_dir_provision_声明通过 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/合法_dir_provision_带合法_timeout_通过 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/旧声明_argv_单独存在不误伤 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/旧声明_file_write_单独存在不误伤 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/旧声明_file_delete_单独存在不误伤 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/旧声明_block_write_单独存在不误伤 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_含_.. (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_指向_/var/www (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_指向_/etc (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_指向_/tmp_逃逸 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_含软链特征 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/target_含控制字符 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/mode_setuid_4755 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/mode_setgid_2755 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/mode_sticky_1755 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/mode_非三位八进制_0888 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/mode_三位但非_0755（0777） (0.00s)
    --- PASS: TestValidateRootActionDirProvision/writes_host=true_拒绝 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/同时声明_argv_拒绝 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/同时声明_file_write_拒绝 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/owner_source=root_拒绝 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/声明_purge_op_拒绝 (0.00s)
    --- PASS: TestValidateRootActionDirProvision/timeout_越界拒绝 (0.00s)
=== RUN   TestValidateDirProvisionDomain
=== RUN   TestValidateDirProvisionDomain/合法域名
    rootdirprovision_test.go:217: ACCEPT domain="example.com"
=== RUN   TestValidateDirProvisionDomain/合法单标签
    rootdirprovision_test.go:217: ACCEPT domain="site01"
=== RUN   TestValidateDirProvisionDomain/合法下划线与连字符
    rootdirprovision_test.go:217: ACCEPT domain="my_site-1"
=== RUN   TestValidateDirProvisionDomain/空_domain_拒绝
    rootdirprovision_test.go:220: REJECT domain="": domain（args[0]）不能为空
=== RUN   TestValidateDirProvisionDomain/domain_含斜杠拒绝
    rootdirprovision_test.go:220: REJECT domain="a/b": domain（args[0]）"a/b" 必须是单层段，不得含斜杠
=== RUN   TestValidateDirProvisionDomain/domain_含反斜杠拒绝
    rootdirprovision_test.go:220: REJECT domain="a\\b": domain（args[0]）"a\\b" 必须是单层段，不得含斜杠
=== RUN   TestValidateDirProvisionDomain/domain_为_.._拒绝
    rootdirprovision_test.go:220: REJECT domain="..": domain（args[0]）".." 不得为 . / .. 或含 ..
=== RUN   TestValidateDirProvisionDomain/domain_为_._拒绝
    rootdirprovision_test.go:220: REJECT domain=".": domain（args[0]）"." 不得为 . / .. 或含 ..
=== RUN   TestValidateDirProvisionDomain/domain_含_.._拒绝
    rootdirprovision_test.go:220: REJECT domain="a..b": domain（args[0]）"a..b" 不得为 . / .. 或含 ..
=== RUN   TestValidateDirProvisionDomain/domain_含控制字符拒绝
    rootdirprovision_test.go:220: REJECT domain="a\nb": domain（args[0]）含控制字符
=== RUN   TestValidateDirProvisionDomain/domain_含中文拒绝
    rootdirprovision_test.go:220: REJECT domain="站点": domain（args[0]）"站点" 必须匹配 ^[A-Za-z0-9._-]+$
--- PASS: TestValidateDirProvisionDomain (0.00s)
    --- PASS: TestValidateDirProvisionDomain/合法域名 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/合法单标签 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/合法下划线与连字符 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/空_domain_拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_含斜杠拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_含反斜杠拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_为_.._拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_为_._拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_含_.._拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_含控制字符拒绝 (0.00s)
    --- PASS: TestValidateDirProvisionDomain/domain_含中文拒绝 (0.00s)
=== RUN   TestDirProvisionNoOwnerField
    rootdirprovision_test.go:251: ACCEPT owner 键被丢弃；实际字段: {"target_template":"\u003cinstall\u003e/sites/\u003cdomain\u003e","mode":"0755","owner_source":"plugin_identity"}
--- PASS: TestDirProvisionNoOwnerField (0.00s)
PASS
ok  	github.com/pengtang1024/kore/pkg/pluginapi	0.006s
```

### 3.4 尝试历史与清理（不重写历史，如实留痕）

- ATTEMPT1：IP 解析 awk 列号写错（`ipv4` 不在 `$4`），VM 已启动但未取到 IP，全部 SSH 门禁未执行（`EXIT[ssh-ready]=255`）；`destroy` + `undefine --remove-all-storage` 退出码 0。
- ATTEMPT2：取到 IP 并跑通前置，但发现实现 bug——`dirProvisionModePattern` 误写为 3 字符正则，把合法 `0755` 判非法；正反例与全量测试 FAIL（原文 `dir_provision.mode="0755" 必须是三位八进制…`）。已修为 `^0[0-7]{3}$`（前导 0 + 三位八进制）；VM 清理退出码 0。
- ATTEMPT3：修复后四门禁 + 逐条正反例全绿；因 harness 作业输出读取后不保留，复跑 ATTEMPT4 固化逐条原文（源码 sha256 与 ATTEMPT3 一致）。
- 最终清理原文：`域 'kore-r1-sdk' 已销毁` / `domain 'kore-r1-sdk' 已被解除定义` / `已删除卷 'hda'`、`已删除卷 'hdb'`；`EXIT[destroy]=0`、`EXIT[undefine]=0`、`EXIT[rm-seed-meta]=0`；`virsh list --all` 仅剩 `tiny10-live` / `win11-live`（既有域，未触碰）。一次性 key / seed / 脚本均在同一次调用内删除。


## 4. 与 ADR-0079 的对应

| ADR 条目 | R1 落实 |
| --- | --- |
| §2.1 声明位置 / 互斥 | `RootAction.DirProvision` + `ValidateRootAction` 五声明互斥 |
| §2.1 请求参数 | `ValidateDirProvisionDomain` 锁单层 domain 段，G-01 不透明参数 |
| §2.1 目标路径 / mode / owner | `TargetTemplate` 固定模板；`0755`（前导 0 + 三位八进制）；`owner_source=plugin_identity`，无 owner 字段 |
| §2.1 幂等 / 冲突 | 常量注释与类型注释写明语义；执行器行为属 R2 |
| §2.3 审计 / changes.jsonl / 回滚 | `writes_host=false`、禁 `purge_op`/`purge_kind`，审计与回滚由 R2 装配 |
| §3.2 R1-a/R1-b | 本卡完成；R1-c（realpath/Lstat 策略与发 tag）与 R2-R6 未做 |

## 5. 未验证项与 R2 放行结论

- 未验证（属 R2-R5）：内核装配 `<install>/sites/<domain>` 与通用 invoke、root-action begin/end 审计、逐段 `Lstat` + `realpath` 收口、thin-shell 精确豁免、site `info.json` / `requires_kore` 抬版、真 nginx + `curl` 属主契约 E2E、backup 允许根、蓝军反例与存量升级路径。
- 放行结论：R1 SDK 门禁全绿时**技术层面可放行 R2 装配**；但按 ADR-0079 §3.2 顺序硬约束，R5 蓝军反例未全过、R2 内核未发版前 site 默认根不得切换。本报告不代表发版或跨仓变更集完成。
