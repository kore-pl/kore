---
title: C12 SSH 加固 drop-in 隔离真机实测独立验收（G-09 verifier）
task: task-442
agent: c12-verifier
target: d570ee2 (.agents/verify/c12-sshd-live-r79.md, 220 行)
parent: 0b77dcf
status: PASS
date: 2026-11-30
scope: 只读复核；不重放写操作（harness 已删），采信报告原始证据 + 源码锚点 + 当前只读回读；唯一写域为本报告
---

# C12 隔离真机实测独立验收报告（G-09）

## 总评：**PASS**（七维全过；3 项缺陷均成立且如实记录，未夸大、未掩盖；清理无遗漏）

被验对象：commit `d570ee2`（父 `0b77dcf`，本地 ahead `origin/main` = 2），单文件 `.agents/verify/c12-sshd-live-r79.md`（220 行）。
复核方式：G-09 独立 verifier，不复用 c12-live 结论；全程只读 `read` / `grep` / `git` / 只读运行状态探测 + `/tmp` 隔离目录只读解包；**未重放任何写操作**（harness 已删），采信原始一手证据并逐条对源码锚点核实。
结论：报告 §总评「6/6 步 PASS」与各步骤命令 / 退出码 / 关键输出自洽；三项代码缺陷（D1/D2/D3）真实存在且报告如实标注 workaround 边界；清理与主实例零影响成立；git 合规成立；诚实边界完整保留。**予以独立验收 PASS。**

---

## 维度 1 · 报告自洽（§总评 ↔ 6 步证据）— PASS

命令与关键输出：

```
$ wc -l .agents/verify/c12-sshd-live-r79.md              # exit 0
220 .agents/verify/c12-sshd-live-r79.md
```

逐项核对：`frontmatter status: PASS（6/6 步）`（L5）↔ `§5 全链结论「6/6 步全部 PASS」`（L180）↔ 六步逐条落证：

| 步 | 报告行 | 退出码 / 关键输出 | 与总评一致 |
| --- | --- | --- | --- |
| 1 基线 | L99-105 | 密钥 `echo PASS` EXIT=0 / 密码 `echo PASS` EXIT=0；写前 sha `64325541…e21`、644 root:root、`sshd -T passwordauthentication yes` | ✅ |
| 2 apply | L109-122 | STATUS 200 / `applied=true`、`size=456`、`sha 37f4abed…d135`、644 root:root、allowlist 通过、账本 `purge_op=file.remove` | ✅ |
| 3 预检 | L126-128 | `sshd -t` EXIT=0（标注仅语法）、`sshd -T passwordauthentication no` | ✅ |
| 4 reload | L140-146 | reload 0、is-active=active、新会话密码 EXIT=255 `Permission denied (publickey).`、密钥 EXIT=0、旧会话 `OLD_SESSION_ALIVE=YES` | ✅ |
| 5 rollback | L150-168 | STATUS 200 / `rolled_back=true`、drop-in 消失、主配置 sha 与写前逐字节一致、密码恢复 EXIT=0、旧会话不断、账本第 2 条 `purge_op=file.restore` | ✅ |
| 6 边界 | L173-176 | 仅 apply 密码 EXIT=0、显式 reload 后 EXIT=255 双向实证 | ✅ |

判定：无一处步骤 FAIL 或退出码矛盾，6/6 PASS 与证据一一对应，自洽成立。

---

## 维度 2 · 隔离边界 — PASS

命令与关键输出（源码锚点 + 报告原文 + 只读回读）：

```
$ sed -n '44,64p' .agents/verify/c12-sshd-live-r79.md   # exit 0
docker run -d --privileged --name kore-c12-live ... -p 18940:22 jrei/systemd-ubuntu:24.04 /lib/systemd/systemd
# 镜像 9018448b37c6；PID1=systemd；KVM ls -l /dev/kvm EXIT=2（不存在）→ 排除 VM（报告 L32/L39）
$ sed -n '63,64p' ...   # kored sha 21c0a5f5…4ea9c 与宿主一致；插件二进制 sha 636be6a0…61147
```

只读回读（当前实机）：

```
$ sha256sum bin/kored                    # exit 0
21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c  bin/kored
$ stat -c '%Y %s %a' .kore-local.yaml    # exit 0 → 1795608944 1734 600（与报告基线一致）
$ curl -s localhost:8787/api/v1/system/info | python3 ...index_dir
index_dir= None  # 需鉴权未返回体；配置侧实际值见下
$ grep -n 'index_dir' .kore-local.yaml   # exit 0
14:  index_dir: "/home/pt/Work/GolandProjects/kore-pl/kore-plugins/index"
```

判定：
- privileged systemd 容器 `kore-c12-live`（`jrei/systemd-ubuntu:24.04`）、`18940→22`、明确「非宿主生产」✅。
- `/dev/kvm` EXIT=2 不存在 → 排除 VM 的依据成立（报告 L32/L39，`virsh` 仅两台关闭态 VM）✅。
- 生产 `kored` sha `21c0a5f5…4ea9c` 与宿主逐字节一致（只读回读复现）✅；ssh-guard 0.5.0 真二进制 sha `636be6a0…61147`（dist 解包实测复现，见维度 4）✅。
- 隔离 config `/etc/kore-c12.yaml` / state `/var/lib/kore-c12/state` / run/log 全落容器隔离目录（报告 L70-77）；G-29：主配置 `.kore-local.yaml` mtime/size 未变、8787 存活、未碰 8787 运行态 ✅（报告 L204「本轮是否改动过主实例运行态配置：否」）。

---

## 维度 3 · 6 步闭环真实性（采信原始证据 + 源码锚点，不重放写操作）— PASS

逐条源码锚点复核（只读）：

```
$ grep -rn "methodActionPattern" kore/internal/core/registry/    # exit 0
validate.go:66: methodActionPattern = regexp.MustCompile(`^[a-z][a-zA-Z0-9_]*(\.[a-z][a-zA-Z0-9_]*)*$`)
$ grep -rn "KORE_STATE_DIR\|changes.jsonl" kore-plugin-ssh-guard/*.go
hardening.go:155: stateDir := strings.TrimSpace(os.Getenv("KORE_STATE_DIR"))
hardening.go:167: ledger := filepath.Join(stateDir, changesFileName)   # 见 D2
$ grep -rn "file.remove\|file.restore" kore/cmd/kored/changes.go
changes.go:159: file.remove 需要 1 个参数（path）
changes.go:171: file.restore 需要 2 个参数（原文件, 目标）
changes.go:189: 未知 purge kind %q（仅支持 file.remove / file.restore）
$ grep -rn "sshd.dropin.v1\|ValidateSSHDropinFragment" kore/pkg/pluginapi/  # allowlist 校验器存在
sshdconf_test.go:24: ValidateSSHDropinFragment(... DefaultSSHDPolicy())  # 纯文本 allowlist
```

判定：
- ① ed25519 0600 / 密钥 `echo PASS` EXIT0 / 密码 EXIT0 / 写前 sha+mode+sshd -T yes（报告 L90-105）：一手证据齐备，与 root_action `file_write` 前置一致 ✅。
- ② apply 经内核 `file_write`（`root_actions` 含 `sshd-dropin-write` `prefix_class=sshd.config.d`）、STATUS200 applied=true、drop-in 644 root:root size456 sha `37f4abed…d135`、内容仅 allowlist 指令（`PasswordAuthentication no`）、账本 `purge_op=file.remove`（源码 `changes.go` 支持该 kind）✅。
- ③ `sshd -t` EXIT=0 明确标注「仅语法预检，非安全验证器 ADR-0052 §3.3」：ADR 原文已核实（`kore/docs/DECISIONS/0052-nginx-vhost-controlled-write.md:98`「内容校验能做什么、不能做什么」+ 硬否证「不能用 nginx -t 当内容校验」，sshd 同构版本见 `DESIGN-SSH-DROPIN.md:71/94/97`）✅。`sshd -T passwordauthentication no` ✅。
- ④ reload EXIT0 is-active / 新会话密码 EXIT255 `Permission denied (publickey).` / 密钥 EXIT0 / 旧会话 `OLD_SESSION_ALIVE=YES` 心跳 ✅。
- ⑤ rollback drop-in 消失 / 主配置写前写后 sha 逐字节一致（`64325541…e21`）/ `sshd -t` EXIT0 / passwordauthentication yes / 密码恢复 EXIT0 / 旧会话不断 / 账本第 2 条 `purge_op=file.restore`（源码支持）✅。首次回滚因 D2 失败后以硬链接 workaround 绕过，报告如实标注（见维度 4）✅。
- ⑥ apply≠reload 双向实证（仅写 EXIT0 / reload 后 EXIT255），对应 `DESIGN-SSH-DROPIN.md:116 §3.3 安全裁决「应用≠reload」` ✅。

判定：报告**未**把 `sshd -t` 通过写成「安全达标」（L20/L23 明确否定，L126 括注），**未**把容器说成宿主生产（L19/L22 明确边界）。6 步闭环证据链成立。

---

## 维度 4 · 三缺陷真实性（重点，源码锚点逐项核实）— PASS（三缺陷均成立，报告如实标注，未夸大/未掩盖）

### D1 — method_capabilities 连字符拒绝 vs dist 声明 — **成立**

```
$ sed -n '224,227p' kore/internal/core/registry/validate.go        # exit 0
if !methodActionPattern.MatchString(action) {
    return errf(pluginapi.E_INVALID,
        "method_capabilities 的键 %q 动作段 %q 非法：…（段内可含下划线，如 config.get / verify_file；不接受连字符）", method, action)
$ sed -n '109,110p' kore/pkg/pluginapi/pluginapitest/infocheck_test.go  # exit 0
{name: "method_capabilities 动作段含连字符（ADR-0047 明确不放开）",
    json: manifestWith(`"p.verify-file":"system:read"`), wantErr: "动作段"},
$ # dist info.json 实测（/tmp 隔离解包，只读）
"ssh-guard.apply-hardening": "system:admin",
"ssh-guard.rollback-hardening": "system:admin",
$ sha256sum bin/ssh-guard   # exit 0
636be6a020d8309245e842806e8940390e36742ff404298156ed63ea80861147  bin/ssh-guard
```

判定：`methodActionPattern = ^[a-z][a-zA-Z0-9_]*(\.[a-z][a-zA-Z0-9_]*)*$` 确拒连字符；测试 L109-110 明确期望 `p.verify-file` 被拒；dist `info.json` 确声明两条带连字符的 `apply-hardening`/`rollback-hardening`（动作段 `apply-hardening` 含 `-`）→ 当前 dist 无法在 kore HEAD 按原样安装。报告 repack 绕过（删两冗余键、值均 `system:admin` 等于插件级默认、二进制 sha 前后不变 `BINARY_UNCHANGED=YES`）如实标注（报告 L82/L210）。**缺陷成立，建议另派修复卡**（插件侧 method 名去连字符 + 发版，或内核侧 ADR-0047 裁决放开；属跨仓变更集）。

### D2 — KORE_STATE_DIR 注入为安装目录 vs 内核账本 — **成立**

```
$ sed -n '83p;100p;169p' kore/internal/core/supervisor/start.go   # exit 0
83: stateDir := filepath.Dir(inst.manifest.Dir)
100: env := m.pluginEnv(inst, stateDir, dataDir, token)
169: "KORE_STATE_DIR=" + stateDir,
$ sed -n '155,167p' kore-plugin-ssh-guard/hardening.go            # exit 0
155: stateDir := strings.TrimSpace(os.Getenv("KORE_STATE_DIR"))
167: ledger := filepath.Join(stateDir, changesFileName)   # changesFileName = "changes.jsonl"
```

判定：supervisor 确把 `KORE_STATE_DIR` 注入为 `filepath.Dir(inst.manifest.Dir)`（插件安装目录），非内核账本 `<state>/`；ssh-guard 回滚确读 `$KORE_STATE_DIR/changes.jsonl`，两路径不一致 → 回滚链路断裂（报告 L156 实测 `no such file or directory`）。报告硬链接绕过（同一 inode、`cmp` IDENTICAL、内容未改）如实标注（报告 L156/L211）。**缺陷成立，建议另派修复卡**（内核注入账本真实路径，或插件改从专用位置读账本；需 ADR / CORE §4.1 环境变量契约核对）。

### D3 — drop-in 头注释 kore.conf vs 实际 kore-ssh-guard-hardening.conf — **成立**

```
$ sed -n '19,20p;98,103p' kore-plugin-ssh-guard/suggest.go         # exit 0
20: const dropInPath = "/etc/ssh/sshd_config.d/kore.conf"
101: b.WriteString("# 目标文件：" + dropInPath + "（权限 0644 root:root）\n")
$ grep -n 'dropInFileName' kore-plugin-ssh-guard/hardening.go      # exit 0
27: dropInFileName = "kore-ssh-guard-hardening.conf"
120: out, err := call(rootActionSSHDWrite, dropInFileName, content)
```

判定：`suggest.go` 渲染的头注释写 `kore.conf`，`handleApplyHardening` 复用该渲染（`content := renderSuggestConfig(p)`）但实际写入文件名是 `dropInFileName = kore-ssh-guard-hardening.conf` → 头注释与实际文件漂移属实，仅文案不一致不影响功能。报告如实记录「无 workaround」（报告 L212）。**缺陷成立，建议随 D1 修复卡一并处理**（文案级，低优先级）。

> 三项均为隔离环境实测观察；报告 L214 保留「发行版宿主表现可能不同，另派需复核」的边界，未夸大为真机普遍故障，也未掩盖 workaround 的临时性。G-09 判定：三缺陷真实、标注诚实，**均需 lead 另派修复卡**（本 verifier 不修代码，符合任务要求）。

---

## 维度 5 · 清理与主实例 — PASS

命令与关键输出（当前只读回读，全部复现报告 §6）：

```
$ docker ps -a --filter name=kore-c12-live --format '{{.Names}} {{.Status}}'   # exit 0，空 → 容器已删
$ ss -ltnp | grep 18940                 # 无匹配 → PORT_18940_FREE
$ docker network ls --filter name=c12   # 空 → 无网络残留
$ docker volume ls --filter name=c12    # 仅 48b240dd...（他人既有）
$ docker volume inspect 48b240dd... --format '{{.CreatedAt}}'
2026-11-22T00:32:09+08:00              # 他人 11-22 匿名卷，未动 ✅
$ curl -s -o /dev/null -w '%{http_code}' localhost:8787/-/healthz   # 200
$ stat -c '%Y %s %a' .kore-local.yaml   # 1795608944 1734 600（未变）
$ sha256sum bin/kored                   # 21c0a5f5…4ea9c（未变）
$ systemctl is-active ssh               # active（宿主 ssh 未受影响）
$ sha256sum /etc/ssh/sshd_config        # f5f0b40412fd9a84b787d967efbcb576728d398e8d40d0d32c825004a04a4999（未触碰）
$ grep -n c12 .git/info/exclude         # 无匹配 → EXCLUDE_CLEAN
$ ls -ld .agents/verify/.tmp-c12-live   # No such file → 空目录已删净
```

判定：容器删除 / 18940 释放 / 无 c12 网络卷残留（11-22 匿名卷未动）/ exclude 条目与空目录删净回读 / 8787 healthz200 / `.kore-local.yaml` mtime+size 未变 / `bin/kored` sha 未变 / 宿主 ssh active 且 sshd_config sha `f5f0b404…a4999` 未触碰 —— 全部成立，清理无遗漏。

---

## 维度 6 · git 合规 — PASS

```
$ git show -s --format='%H%n%P%n%s%n%b' d570ee2
d570ee20e839162f0be2256bade18f25318f9473
0b77dcf7c40c7c4788c935ff155e77ca99b315d9
[agent:c12-sshd-live] docs(verify): C12 SSH 加固 drop-in 隔离真机闭环实测
Signed-off-by: pengtang1024 <pengtang1024@qq.com>
$ git show --stat --format='' d570ee2      # 1 file changed, 220 insertions(+)
$ git rev-list --left-right --count origin/main...HEAD   # 0  2
$ git worktree list                        # 仅主工作树 1 行
$ git branch --list 'wt-*' 'tmp-*'          # 空
$ git tag --contains d570ee2                # 空（未 tag）
$ git status -sb                           # ## main...origin/main [领先 2]
$ make secret-check                        # secret-check: 0 FAIL / 47 处匹配（5 WARN，均 grep 正则片段，0 FAIL）
```

判定：父 = `0b77dcf` ✅；单文件 220 insertions ✅；DCO `Signed-off-by` ✅；`[agent:c12-sshd-live]` 前缀 ✅；未 push（ahead 2）/ 未 tag ✅；worktree 仅主树、无临时分支 ✅；他人 dirty（`scripts/usability-pending.txt` 等未提交项）原样未动 ✅；`make secret-check` 0 FAIL ✅（报告中 `.kore-local.yaml` 为路径引用非凭据，无明文口令）。

---

## 维度 7 · 诚实边界保留 — PASS

报告 L17-23 明确写在前：
- 隔离容器真 sshd、非宿主生产，systemd/openssh 行为可能与发行版宿主不同，结论不外推（L19）✅
- `sshd -t` 仅语法预检、非安全验证器（ADR-0052 §3.3），不写「安全达标」（L20）✅
- 测试密钥容器内在、0600、私钥不打印/不入库/不进 argv；口令从 0600 文件读，报告无明文（L21；`make secret-check` 0 FAIL 佐证）✅
- 只证实「配置值 + 新会话实测双向一致」与「旧会话不中断」，不作超越竞品断言（L22）✅
- 3 项缺陷如实记录、不自修、另派（L23；L214 保留宿主复核边界）✅

判定：诚实边界完整保留，无超越断言。

---

## 验收结论与交付

**总评：PASS。** 七维全部成立；三项缺陷真实、标注诚实、需另派修复卡（D1 插件/内核连字符裁决、D2 KORE_STATE_DIR 账本路径、D3 文案漂移——建议 D1+D3 一卡、D2 单独一卡，均为跨仓变更集，须 lead 定 owner 与写域）。本 verifier 未修代码、未重放写操作，符合 G-09 角色纪律。

- 写域：`.agents/verify/c12-sshd-live-verification.md`（唯一仓库产物）。
- 提交：`git commit -s -m "[agent:c12-verifier] docs(verify): C12 隔离真机实测独立验收 PASS" -- .agents/verify/c12-sshd-live-verification.md`（精确路径，只 commit，不 push / 不 tag；禁 add . / amend / reset / force）。
- 任务板：`task-442` claim → complete。
