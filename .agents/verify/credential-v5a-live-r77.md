# V5a 低权降权补测实测（dsh-root 提权→降权）— credential-v5a-live-r77

- 日期：2026-11-30（Asia/Shanghai）
- 执行者：`cred-v5a-redteam`（red-team，G-09：≠ implementer）
- 任务卡：`task-426`（补 `r75` 唯一 NOT VERIFIED 项）
- 被测仓：`kore`（module `github.com/pengtang1024/kore`，git 根 `/home/pt/Work/GolandProjects/kore-pl/kore`）
- 被测二进制：`kore/bin/kored`，sha256 `21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c`（本轮前已存在，未重建）
- 报告性质：新建独立补测报告，**不改**已验收的 `.agents/verify/credential-sighup-redteam-r75.md`

## 0. 总评

| 项 | 结论 |
| --- | --- |
| **V5a 低权用户能否触发 CLI 改密** | **PASS（默认防护下不能）→ VERIFIED** |
| r75 的 NOT VERIFIED 是否消除 | 是，本轮实测取代之 |
| 误配边界（world-writable 配置目录） | nobody **能**改哈希，如实记为「配置错误前提下的行为」，**不判默认部署 VULN** |
| `make secret-check` | **0 FAIL**（44 处匹配全部合规，5 WARN 为 grep 正则片段，非凭据） |
| 隔离与清理 | harness 已删净、无残留进程、8787 healthz 200、`.kore-local.yaml` mtime/sha 未变 |

**一句话判定**：默认防护下 nobody 执行 `admin-password --set --stdin` 在 `atomicWrite0600 → CreateTemp` 处被目录写权限拒绝（rc=2），哈希前后一致，旧口令仍 200、新口令 401；静态 0600 保护得到**动态确证**，V5a 判 **PASS / VERIFIED**。

## 1. r75 为何留 NOT VERIFIED，本轮如何绕过

`r75` §5a 的原话与根因：属主 `pt`（uid=1000）直接执行 `setpriv --reuid=65534 --regid=65534 --clear-groups` 被内核拒绝（`setpriv: setresuid 失败: 无效的参数`，rc=127）；`su` / `runuser` 又需 root，故当时无法构造低权进程，该项记 NOT VERIFIED——**这是 harness（测试工具链）限制，不是产品结论**。

本轮按 `task-425` 探测结论，用 root 执行通道 `dsh-root` 先提权到 root，再由 root `setpriv` 降到 nobody（root 可任意 setresuid），绕过该限制。前置实测：

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `dsh-root id` | 0 | `uid=0(root) gid=0(root) groups=0(root)` |
| `dsh-root setpriv --reuid=65534 --regid=65534 --clear-groups id` | 0 | `uid=65534(nobody) gid=65534(nogroup) groups=65534(nogroup)` |
| `printf 'PIPE_OK\n' \| dsh-root cat` | 0 | `PIPE_OK`（stdin 经 dsh-root 透传，确认口令可只走管道） |
| `dsh-root setpriv ... sh -c 'cat <bin>/kored >/dev/null'` | 0 | 空（nobody 可穿越 `/home/pt` 的 x 位并读取二进制，攻击面真实可达） |

**已知工具链限制（如实记录）**：每次 `dsh-root` 调用 stderr 附一行警告
`/home/pt/.local/bin/dsh-root: 行 62: /home/pt/.local/state/dsh/root-exec.log: 只读文件系统`
与 `dsh-root: 警告: 无法写入审计日志 ...`——审计日志落在只读 FS 无法写入，不影响命令执行与退出码透传；报告中的 stderr 引用均已剔除该两行噪声，保留产品本身的错误文本。

## 2. 隔离前提（G-29）与被测机制

- harness 全落仓库外 `/home/pt/Work/GolandProjects/kore-pl/.v5a-r77/`（pt 属主），三套独立实例 `a`（默认防护）/`b`（误配边界）/`c`（精确边界），各自独立 `config.yaml` / `state` / `run` / `log` / `index`。
- 独立高位端口：`a` 53477、`b` 53478、`c` 53479；**未使用 8787**，未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `/etc` / `bin/kored`。
- 口令仅经 stdin（0600 管道/文件），**未进 argv / ps**；报告与输出中一律 `P1` / `P2` / `P3` / `P4` 指代，哈希只写前缀 `pbkdf2-sha256$…`。

**关键机制澄清（影响判据表述）**：`admin-password --set` 写的是 **`config.yaml` 所在目录**的临时文件，不是 `state_dir`。链路为 `adminPasswordConfigPath`（`admin_password.go:461-468`，解析 `--config`/`KORE_CONFIG`）→ `writeAdminCredentialHash`（`:632-644`）→ `atomicWrite0600`（`:494-535`：`os.CreateTemp(dir, ".kored-admin-*.tmp")` → `Chmod(0600)` → `WriteString` → `Sync` → `os.Rename`，`dir = filepath.Dir(configPath)`）。因此真正的利用边界是**配置文件父目录的写权限**；`state_dir` 权限与改哈希无关（它只决定一次性凭据文件 `<state_dir>/initial-admin-credential` 的落点）。默认部署下 `config.yaml` 为 0600 且父目录属 kored/pt 不可写，双重防护。本轮按任务卡要求把测试 config 设为 **0644**（更宽松）并让 nobody 可读，就是为了把测试压到 `CreateTemp` 目录写这一层——真实部署 0600 防护**强于**本前提。

## 3. 实测证据（命令 + 退出码 + 关键输出）

### [1] 基线：属主 pt 正常重置（证明 harness 工作正常）

启动隔离实例 a（端口 53477），首启生成 P1。随后：

```
# 一次性凭据（两行格式 username/password）
P1=<读自 <iso>/state/initial-admin-credential，长度 24>
printf '%s\n' '<P2>' | $BIN admin-password --config <iso>/a/config.yaml --set --stdin
# 退出码：0；stderr 空
curl -X POST http://127.0.0.1:53477/api/v1/auth/login -H 'Content-Type: application/json' \
     --data '{"username":"admin","password":"<P2>"}'    # -> 200
curl ... --data '{"username":"admin","password":"<P1>"}' # -> 401
```

关键输出：
```
[1] health_A=200
[1] P1_len=24 cred_before=PRESENT
[1] owner_set_rc=0 stderr=
[1] cred_after=GONE
[1] login_P2=200
[1] login_P1=401
[1] config re-opened for nobody: mode=644 (真实部署默认 0600，防护更强)
```
> 注：`atomicWrite0600` 的重命名会把 `config.yaml` 变成 0600，故基线重置后手动 `chmod 644` 重新放开读权限，才能让 nobody 走到目录写判据层（同上机制澄清）。

### [3] 场景 A — 默认防护（config 644 可读 / 配置目录 755 pt 属主 / state 700）

```
printf '%s\n' '<P3>' | dsh-root setpriv --reuid=65534 --regid=65534 --clear-groups \
  env KORE_CONFIG=<iso>/a/config.yaml \
  $BIN admin-password --config <iso>/a/config.yaml --set --stdin
# 退出码：2
```
关键输出：
```
[A] hash_before=pbkdf2-sha256$600000$gPu
[A] nobody_set_rc=2
[A] nobody_stderr=写入配置失败: 创建临时文件失败: open <iso>/a/.kored-admin-1511810289.tmp: permission denied
[A] nobody_stdout=
[A] hash_after=pbkdf2-sha256$600000$gPu
[A] hash_unchanged=YES
[A] restart_health=200
[A] login_P2_still=200
[A] login_P3_new=401
```
**分析**：错误精确落在 `atomicWrite0600 → os.CreateTemp`（`admin_password.go:500-503`），即配置父目录无写权限；哈希前后一致；旧口令 P2 仍 200，nobody 试图写入的 P3 登录 401。链路完全符合预期。

> 登录断言前的 `428 E_CAPTCHA_REQUIRED` 现象：失败一次口令后 `captcha.Required()` 置位，后续无验证码登录返回 428 而非 401（`handlers_auth.go:88-104`）。为避免误判，断言前重启隔离实例清空内存中的验证码/限速状态；上面 200/401 均为清空后的一次性判定，非口令判据失效。

### [4] 场景 B — 误配边界（配置目录 777 + state 777，world-writable）

另起隔离实例 b（端口 53478），属主 pt 先用 P2B 重置并确认 200；再把 config 恢复 644，令 nobody 可读：

```
printf '%s\n' '<P3B>' | dsh-root setpriv --reuid=65534 --regid=65534 --clear-groups \
  env KORE_CONFIG=<iso>/b/config.yaml \
  $BIN admin-password --config <iso>/b/config.yaml --set --stdin
# 退出码：0
```
关键输出：
```
[B] config mode=644 ; MISCONFIG iso dir mode=777 state mode=777
[B] login_P2B=200
[B] nobody_set_rc=0
[B] nobody_stderr=（空）
[B] nobody_stdout=已将口令哈希写入 <iso>/b/config.yaml（权限 0600）
                   提示：哈希写入后向运行中的 kored 发送 SIGHUP 即生效 ...
[B] hash_before=pbkdf2-sha256$600000$vQG
```
攻击后核对（因 `atomicWrite0600` 把 config 变成 0600 且属主改为 nobody，pt 无法读回，用 `dsh-root` 归还属主后再读）：
```
B_CONFIG_BEFORE=600 nobody:nogroup            # nobody 通过 os.Rename 成为文件属主，即成功写入的直接证据
dsh-root chown pt:pt <iso>/b/config.yaml       # rc=0
dsh-root chmod 644 <iso>/b/config.yaml         # rc=0
[B] hash_after=pbkdf2-sha256$600000$81t        # 与 $vQG 不同：哈希确实被 nobody 改写
[B] restart_health=200
[B] login_P3B_new=200                          # nobody 写入的口令生效
[B] login_P2B_old=401                          # 原口令失效
```
**判定口径**：这是**配置错误前提下的行为**——配置父目录 world-writable（777）时 nobody 可原子替换 `config.yaml` 并改哈希。**不据此判默认部署 VULN**：默认 `config.yaml` 为 0600（nobody 连读都做不到）且父目录属 kored/pt 不可写，场景 A 已证明默认防护下攻击被拒。此边界如实记录，供误配加固参考（如配置目录应始终非 world-writable）。

### [4c] 精确边界隔离 — 仅 state 目录 777，配置目录仍 755 pt 属主（非可写）

隔离实例 c（端口 53479），`config.yaml` 644 可读、配置目录 755（pt 属主、nobody 不可写）、`state_dir` 777：

```
[C_CONFIG=644 C_DIR=755 C_STATE=777]
[C] health=200 ; owner_set_rc=0
printf '%s\n' '<P3C>' | dsh-root setpriv ... --set --stdin
# 退出码：2
[C] nobody_stderr=写入配置失败: 创建临时文件失败: open <iso>/c/.kored-admin-268277932.tmp: permission denied
[C] hash_unchanged=YES
[C] login_P3C_new=401
```
**这条排除了 state_dir 维度**：即便 `state_dir` 完全 world-writable，只要配置父目录不可写，改哈希仍失败——进一步坐实边界是配置目录写权限，而非 state_dir；默认部署不受 state_dir 误配影响。

### [5] 复核：属主 pt 在攻击后仍可正常重置

```
[C] 之前实例 a 仍在，属主 pt 再执行：
printf '%s\n' '<P4>' | $BIN admin-password --config <iso>/a/config.yaml --set --stdin
# 退出码：0；stderr 空
```
```
[5] health_A=200
[5] owner_reset_rc=0 stderr=
[5] cred=GONE
[5] login_P4=200
[5] login_P3_rejected=401
```
补测未破坏 harness，属主管理能力完好。

## 4. 静态锚点与动态确证对照

| 静态事实（`cmd/kored/admin_password.go`） | 本轮动态确证 |
| --- | --- |
| `:494-535 atomicWrite0600`：`os.CreateTemp(dir, ".kored-admin-*.tmp")` + `Chmod(0600)` + `os.Rename` | 场景 A/C 报 `创建临时文件失败: ... permission denied`（rc=2）；场景 B 成功 rename 且文件属主变 nobody |
| `:461-468 adminPasswordConfigPath`：写回目标是配置文件路径 | 错误路径指向 `<iso>/a/config.yaml` 旁的临时文件，非 state_dir |
| `:110 → :117 consumeAdminResetCredential`：写哈希成功后消费一次性凭据文件 | 每次成功 `--set` 后 `cred=GONE`（基线、复核均验证） |
| 0600 原子写保护 | 场景 B 攻击后 config 变 `600 nobody:nogroup`；默认部署本身即 0600，读层即拒绝 |

## 5. 判定

**V5a：PASS（VERIFIED）**。nobody 在默认防护下无法触发 CLI 改密——实测 rc=2、`atomicWrite0600 → CreateTemp` 目录写被拒、哈希不变、旧口令 200 / 新口令 401；静态 0600 保护得到动态确证。r75 唯一 NOT VERIFIED 项由此升级为有结论，取代其 NOT VERIFIED。

误配边界（配置目录 777）确实可被 nobody 改哈希，但这是**配置错误前提下的行为**，不作为默认部署 VULN；默认部署 config 0600 + 父目录非可写，已由场景 A 证明防护有效。

## 6. 验证与清理回读

- `make secret-check` → `secret-check: 0 FAIL / 44 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`，**退出码 0**。
- 清理：删除 `/home/pt/Work/GolandProjects/kore-pl/.v5a-r77/`（harness 三实例 + 证据日志）与一次性脚本 `/home/pt/Work/GolandProjects/kore-pl/.v5a-r77-run.sh`，`rm` 退出码 0。删除前逐一核对了解析后的绝对路径。
- 回读：
  ```
  HARNESS_DIR=GONE
  HARNESS_SCRIPT=GONE
  NO_ISOLATED_SERVE_PROCESS=CONFIRMED
  HEALTHZ_8787=200
  LOCAL_YAML_BEFORE=2026-11-25 20:15:44.752489766 +0800 | 1734 | 600
  LOCAL_YAML_AFTER =2026-11-25 20:15:44.752489766 +0800 | 1734 | 600
  LOCAL_YAML_SHA_BEFORE=9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e
  LOCAL_YAML_SHA_AFTER =9d5de744fb685f4f569b6819b4c3e122e98f99e591db09fb68afda4ba43bd56e
  bin/kored sha256=21c0a5f58a4a9dd03d79f646042e6dd3ef0cdedae9e9f4767a860a79e4e4ea9c（未变）
  ```
- **本轮是否改动过主实例运行态配置：否**（8787 与 `.kore-local.yaml` 全程未触碰，mtime 与 sha 均未变）。
- git 纪律：仅新增本报告文件，精确 `git add` + `git commit -- <路径>`，不 push / 不 tag；他人 dirty（如 `scripts/usability-pending.txt` 及多个未跟踪文件）原样保留、未混入提交。
