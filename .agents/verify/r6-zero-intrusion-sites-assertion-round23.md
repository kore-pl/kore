---
title: "R6 收口：zero-intrusion-check 补 ADR-0079 方案 A 断言（站点内容落在安装根内、/var/www 零新增）"
date: 2026-12-12
owner: r6-zi-assertion（implementer；仅改门禁脚本 + 本报告）
gate: G-07 / G-29 / G-30 / G-31
status: PASS（新断言加入；/var/www 反例 FAIL、正例全绿且既有 17 pass 不破、既有判据未放宽）
---

# R6 收口报告（round23，ADR-0079 方案 A 门禁断言）

## 0. 结论先行

- **新断言已加入门禁本体**：`scripts/zero-intrusion-check.sh` 现在对 `/var/www` 做**内容级**前后快照（不是只记目录存在性），新增即 `bad()` FAIL；并在 `<install>/sites` 下出现站点目录时核对 `0755` / 非 group-writable / 无 setuid·setgid·sticky / `kore-site:kore-site`，未建站时只 INFO 不误判。R5 报告 §4.2 记录的「门禁本体缺这一维」缺口已补齐。
- **反例能 FAIL**：VM 内在脚本 BEFORE 快照之后往 `/var/www` 造一个文件 → `[FAIL] … www r6-zi-negative-probe`，`EXIT=1`。额外自证：在隔离安装根造 `4755 kore:kore` 站点目录 → mode 与 owner 两条 `[FAIL]`，`EXIT=1`。
- **正例全绿、零回归**：`/var/www` 零新增时 `EXIT=0`，`17 pass / 2 info / 0 fail`——与 R5 基线 `17 pass / 1 info / 0 fail` 相比 pass 数不减，新增的 1 条是「未建站」INFO。
- **未放宽既有判据**：只新增断言与提示文案；`set -uo pipefail` 未动，无第三方依赖，既有系统路径 / 用户 / 组 / systemd unit / 状态文件 0600 / 账本回滚判据逐条保留。
- 诚实边界：VM 内验证，不外推宿主生产；宿主只读；未提交 / push / tag；未改 ADR / BOARD / DECISIONS / web-shell.js / 运行态；未创建任何保留的临时脚本。

## 1. 写域与改动 diff

只改 `kore/scripts/zero-intrusion-check.sh`（+45 / -3，其中 3 行删除均为注释/提示文案替换）+ 本报告。无其它源码、门禁脚本、插件仓、配置、运行态改动。

```diff
--- a/scripts/zero-intrusion-check.sh
+++ b/scripts/zero-intrusion-check.sh
@@ -3,9 +3,12 @@
 # 判定分三类：
 #   1) FAIL：系统路径新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore）、
+#            /var/www 内容新增（ADR-0079 方案 A，目录内文件级快照）、
+#            站点目录形态不符契约（0755 / kore-site:kore-site / 无特殊位）、
 #            新增 kore-<id> 用户/组、新增 kore systemd unit；
 #   2) PASS：portable 目录（data/run/logs）与 socket 全部落在隔离安装目录内；
 #   3) INFO：运行前已存在的 kore 用户/unit——属 ADR-0023 §3.5 豁免项，允许存在、不算 FAIL。
+#            本脚本未建站时，站点布局由 R5 真机 E2E（spec 0016/0017）覆盖。
@@ -41,10 +44,15 @@ bad()  { FAIL=$((FAIL + 1)); echo "[FAIL] $*"; }
 info() { INFO=$((INFO + 1)); echo "[INFO] $*"; }
 
 # 系统路径快照：只记录"存在性 + 类型"，用于前后对比。
+# /var/www 例外：目录本身通常已存在，必须快照目录内条目（内容级），
+# 否则"在 /var/www 造一个文件"不会进入前后差集（ADR-0079 方案 A）。
 snapshot_paths() {
-  for p in /etc/kore /var/lib/kore /var/log/kore /run/kore; do
+  for p in /etc/kore /var/lib/kore /var/log/kore /run/kore /var/www; do
     if [ -e "$p" ]; then echo "present $p"; fi
   done
+  if [ -d /var/www ]; then
+    find /var/www -mindepth 1 -printf 'www %P\n' 2>/dev/null | sort || true
+  fi
 }
@@ -150,14 +158,48 @@ fi
 AFTER_PATHS="$(snapshot_paths)"
 NEW_PATHS="$(comm -13 <(printf '%s\n' "$BEFORE_PATHS" | sed '/^$/d') <(printf '%s\n' "$AFTER_PATHS" | sed '/^$/d') || true)"
 if [ -n "$NEW_PATHS" ]; then
-  bad "本轮在系统路径下新建了目录：$(printf '%s' "$NEW_PATHS" | tr '\n' ' ')"
+  bad "本轮在系统路径下新增了路径（含 /var/www 内文件）：$(printf '%s' "$NEW_PATHS" | tr '\n' ' ')"
 else
-  ok "系统路径零新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore）"
+  ok "系统路径零新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore、/var/www 内容）"
 fi
 ...
+# ---- ADR-0079 方案 A 追加判据：站点内容落在安装根内、/var/www 零新增 ----
+# 契约（ADR-0079 §2.1/§2.2，R5 spec 0016/0017 真机实证）：<install>/sites/<domain>
+# 仅 0755、属主/组 kore-site:kore-site。0755 本身即排除 group-writable；
+# stat '%a' 原样返回四位 mode（4755/2755/1755/6755），只有恰为 755 才合规。
+# 本脚本只起最小 kored（不装站点插件），不建站 → info，不误判 FAIL；
+# /var/www 零新增由上面的 snapshot_paths fail-closed 判据守护（含目录内文件级）。
+SITES_ROOT="$TMP/sites"
+SITE_DIRS="$(find "$SITES_ROOT" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort || true)"
+if [ -n "$SITE_DIRS" ]; then
+  while IFS= read -r site_dir; do
+    [ -n "$site_dir" ] || continue
+    SITE_MODE="$(stat -c '%a' "$site_dir" 2>/dev/null || echo '?')"
+    SITE_OWNER="$(stat -c '%U:%G' "$site_dir" 2>/dev/null || echo '?')"
+    if [ "$SITE_MODE" = "755" ]; then
+      ok "站点目录 mode 0755（非 group-writable、无特殊位）：$site_dir"
+    else
+      bad "站点目录 mode = $SITE_MODE，要求 0755（非 group-writable、无 setuid/setgid/sticky）：$site_dir"
+    fi
+    if [ "$SITE_OWNER" = "kore-site:kore-site" ]; then
+      ok "站点目录属主符合契约（$SITE_OWNER）：$site_dir"
+    else
+      bad "站点目录属主 = $SITE_OWNER，要求 kore-site:kore-site：$site_dir"
+    fi
+  done <<< "$SITE_DIRS"
+  NEW_WWW="$(printf '%s\n' "$NEW_PATHS" | grep '^www ' || true)"
+  if [ -n "$NEW_WWW" ]; then
+    bad "站点内容落在安装根外：/var/www 新增 $(printf '%s' "$NEW_WWW" | tr '\n' ' ')"
+  else
+    ok "站点内容落在安装根内（<install>/sites），/var/www 零新增"
+  fi
+else
+  info "本脚本未建站（最小 kored，无站点插件），站点布局由 R5 真机 E2E 覆盖（spec 0016/0017）；/var/www 零新增仍由系统路径快照守护"
+fi
```

设计要点：`stat -c '%a'` 原样给出四位 mode，因此 `4755/2755/1755/6755` 不可能等于 `755`，特殊位与 group-writable 在同一条判据内 fail-closed；`comm -13` 的前后快照仍保持「新增即 FAIL、原有只 INFO」原口径。

## 2. VM 与前置（命令 + 退出码 + 原文）

| 项 | 命令 | 退出码 / 原文 |
| --- | --- | --- |
| VM 基础设施 | `qemu-img create -f qcow2 -F qcow2 -b /mnt/data/vm/kore-evidence/noble.img …30G`；`dsh-root virt-install --name kore-r6zi --memory 4096 --vcpus 4 --disk …,format=qcow2 --disk …seed.iso,device=cdrom --import --osinfo detect=on,require=off --network network=default --noautoconsole` | `EXIT[disk]=0`、`EXIT[virt-install]=0`；`virsh dominfo`：Id 19 / 状态 运行 / 4 vCPU / 4 GiB，`EXIT[dominfo]=0` |
| seed / SSH | `cloud-localds seed.iso user-data meta-data`（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -i <key> kore@192.168.122.178` | `EXIT[seed]=0`；`SSH_READY` / `kore-r6zi` / `kore` / `SUDO_OK`；`PRETTY_NAME="Ubuntu 24.04.5 LTS"`，`EXIT[ssh-ready]=0` |
| Go | VM 内 `curl -fsSL -o go.tgz https://go.dev/dl/go1.26.8.linux-amd64.tar.gz` + `sudo tar -C /usr/local -xzf go.tgz` | `GO_DL_EXIT=0`；`d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b  go.tgz`（与 spec 0016/0017 一致）；`go version go1.26.8 linux/amd64` |
| 源码 | 宿主 `tar czf kore-src.tgz --exclude=./.git --exclude=./data --exclude=./run --exclude=./logs --exclude=./bin --exclude=./dist … .` → `scp` → VM `tar -xzf -C /home/kore/w/kore-r6zi` | `TAR_EXIT=0` / `SCP_EXIT=0` / `UNTAR_EXIT=0`；VM 内 `-rwxrwxr-x … /home/kore/w/kore-r6zi/scripts/zero-intrusion-check.sh`（含本轮未提交改动） |
| 语法 | `cd /home/kore/w/kore-r6zi && bash -n scripts/zero-intrusion-check.sh` | `EXIT_BASH_N=0` |
| `/var/www` 基线 | VM 初始无 `/var/www`；`sudo mkdir -p /var/www && sudo chmod 0755 /var/www` 后其下为空 | `MKDIR_VARWWW=0`；基线 `find /var/www -mindepth 1` 空输出 |

## 3. 正例：`/var/www` 零新增 → 全绿

```bash
ssh -F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -i <key> kore@192.168.122.178 \
  'cd /home/kore/w/kore-r6zi && export PATH=/usr/local/go/bin:$PATH && bash scripts/zero-intrusion-check.sh > /home/kore/r6-pos.log 2>&1; echo $? > /home/kore/r6-pos.exit'
echo "EXIT[positive]=$(cat /home/kore/r6-pos.exit)"   # 宿主侧回读
```

`EXIT[positive]=0`。原文（`r6-pos.log`，逐字）：

```text
[INFO] 隔离安装根：/home/kore/w/kore-r6zi/.zero-intrusion-tmp.yG0nQ5（不设 KORE_HOME / --config，验证 portable 默认推导）
[INFO] 构建隔离二进制：/home/kore/w/kore-r6zi/.zero-intrusion-tmp.yG0nQ5/bin/kored
[PASS] 构建隔离二进制（<install>/bin/kored）
[PASS] 隔离实例就绪，socket 落在安装目录内：/home/kore/w/kore-r6zi/.zero-intrusion-tmp.yG0nQ5/run/kore.sock
[PASS] UDS /-/healthz = 200
[PASS] portable 目录已创建：<install>/data
[PASS] portable 目录已创建：<install>/run
[PASS] portable 目录已创建：<install>/logs
[PASS] 状态库落在 <install>/data/state.db
[PASS] 隔离实例写入状态文件（隔离目录 /home/kore/w/kore-r6zi/.zero-intrusion-tmp.yG0nQ5/zi-state，不碰真实 <install>/data）
[PASS] 状态文件权限 0600（实际 600）
[PASS] 全系统仅一个更新状态文件（实际 1 个）
[PASS] 账本含该状态文件的 file.remove 条目（有状态文件 ⟹ 可回滚）
[PASS] 账本权限 0600
[PASS] 按账本回滚后状态文件不存在（uninstall --purge 语义）
[PASS] 系统路径零新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore、/var/www 内容）
[INFO] 运行前已存在的系统路径（属既有安装，本脚本不判定）：present /var/www
[INFO] 本脚本未建站（最小 kored，无站点插件），站点布局由 R5 真机 E2E 覆盖（spec 0016/0017）；/var/www 零新增仍由系统路径快照守护
[PASS] 未新建 kore-* 系统用户（portable 非 root 实例不应建）
[PASS] 未新建 kore-* 系统组
[PASS] 未新建 kore systemd unit

zero-intrusion-check: 17 pass, 2 info, 0 fail（隔离根 /home/kore/w/kore-r6zi/.zero-intrusion-tmp.yG0nQ5）
结果: 门禁通过（零侵入：安装目录外零新增；豁免项仅作说明）
```

## 4. 反例一：`/var/www` 造文件 → 新断言 FAIL（必达判据）

注入点在脚本打印「隔离安装根」之后（该行在 BEFORE 快照之后、AFTER 快照之前），确保被前后差集捕获：

```bash
ssh … kore@192.168.122.178 'cd /home/kore/w/kore-r6zi; export PATH=/usr/local/go/bin:$PATH;
  bash scripts/zero-intrusion-check.sh > /home/kore/r6-neg.log 2>&1 & NEGPID=$!;
  for i in $(seq 1 300); do grep -q "隔离安装根" /home/kore/r6-neg.log 2>/dev/null && break; sleep 0.1; done;
  echo "INJECT_AFTER_BEFORE_SNAPSHOT=$(grep -c 隔离安装根 /home/kore/r6-neg.log)";
  sudo touch /var/www/r6-zi-negative-probe;
  echo INJECT_MARKER=$(sudo stat -c "%a %U:%G %n" /var/www/r6-zi-negative-probe);
  wait $NEGPID; echo $? > /home/kore/r6-neg.exit'
```

注入侧原文：`INJECT_AFTER_BEFORE_SNAPSHOT=1`、`INJECT_MARKER=644 root:root /var/www/r6-zi-negative-probe`。

`EXIT[negative]=1`。原文（`r6-neg.log` 关键段，逐字）：

```text
[PASS] 按账本回滚后状态文件不存在（uninstall --purge 语义）
[FAIL] 本轮在系统路径下新增了路径（含 /var/www 内文件）：www r6-zi-negative-probe
[INFO] 运行前已存在的系统路径（属既有安装，本脚本不判定）：present /var/www
[INFO] 本脚本未建站（最小 kored，无站点插件），站点布局由 R5 真机 E2E 覆盖（spec 0016/0017）；/var/www 零新增仍由系统路径快照守护
[PASS] 未新建 kore-* 系统用户（portable 非 root 实例不应建）
[PASS] 未新建 kore-* 系统组
[PASS] 未新建 kore systemd unit

zero-intrusion-check: 16 pass, 2 info, 1 fail（隔离根 /home/kore/w/kore-r6zi/.zero-intrusion-tmp.u70P4j）
结果: 门禁未通过（1 FAIL）
```

注入文件在取证后 `sudo rm -f /var/www/r6-zi-negative-probe` 删除；末次 `find /var/www -mindepth 1` 为空输出。

## 5. 反例二（额外自证）：隔离根内畸形站点目录 → 布局断言 FAIL

同法在隔离根 `<TMP>/sites/bad.test` 造 `4755 kore:kore` 目录（`SITE_STAT=4755 kore:kore /home/kore/w/kore-r6zi/.zero-intrusion-tmp.htb74w/sites/bad.test`），`EXIT[site]=1`，原文关键段：

```text
[PASS] 系统路径零新增（/etc/kore、/var/lib/kore、/var/log/kore、/run/kore、/var/www 内容）
[INFO] 运行前已存在的系统路径（属既有安装，本脚本不判定）：present /var/www
[FAIL] 站点目录 mode = 4755，要求 0755（非 group-writable、无 setuid/setgid/sticky）：/home/kore/w/kore-r6zi/.zero-intrusion-tmp.htb74w/sites/bad.test
[FAIL] 站点目录属主 = kore:kore，要求 kore-site:kore-site：/home/kore/w/kore-r6zi/.zero-intrusion-tmp.htb74w/sites/bad.test
[PASS] 站点内容落在安装根内（<install>/sites），/var/www 零新增

zero-intrusion-check: 18 pass, 1 info, 2 fail（隔离根 /home/kore/w/kore-r6zi/.zero-intrusion-tmp.htb74w）
结果: 门禁未通过（2 FAIL）
```

这条证明新布局断言本身在「确实建站」时生效，而不只是在 `/var/www` 差集上生效。

## 6. 零回归与判据强度核对

- 正例 `17 pass / 2 info / 0 fail`；R5 基线（报告 §4.2）为 `17 pass / 1 info / 0 fail`。**既有 17 条 pass 一条不减**，新增 1 条 INFO 是「未建站」说明，不是放宽。
- `set -uo pipefail` 原样（脚本第 15 行），未改 SHELL 选项；未引入第三方依赖（`find` / `stat` / `sort` / `comm` / `grep` 均 coreutils/GNU userland，脚本既有 `stat -c` 用法一致）。
- 既有红线逐条保留且正例全绿：系统路径零新增、无新增 kore-* 用户/组、无新增 systemd unit、状态文件 0600 + 单文件、账本 file.remove + 0600、按账本回滚后文件消失。
- 只新增断言与提示文案；diff 的 3 行删除分别是头部注释一行、FAIL/PASS 提示文案两行，判据逻辑零删除。

## 7. 未验证项（不宣称通过）

- 站点布局断言的 **ACCEPT 分支**（真实 `0755 kore-site:kore-site` 目录）未在 VM 内实跑：本脚本按设计不建站，正例走的是 INFO 分支；反例二只验证了 REJECT 分支。契约正例由 R5 真机 E2E（spec 0016/0017）覆盖。
- 站点目录内普通文件 `0644` 未纳入本脚本断言（任务口径只要求目录 mode/属主 + `/var/www` 零新增）；该文件级契约仍由 R5 E2E 覆盖。
- 未跑整条 `make check`（21 段）与 `make zero-intrusion-check` 经 Makefile 的包装路径；本轮按任务卡只跑 `bash -n` + `bash scripts/zero-intrusion-check.sh` 本体。
- 未做 TOCTOU 竞态、macOS 路径、backup restore 验证；未改 ADR-0079 状态行。
- 未提交 / push / tag。

## 8. 清理与宿主只读复核

```text
域 'kore-r6zi' 已销毁                 # EXIT[destroy]=0
domain 'kore-r6zi' 已被解除定义       # EXIT[undefine]=0
EXIT[rm-volumes]=0                    # r6-zi.qcow2 / r6-zi-seed.iso 已删
ls /mnt/data/vm/kore-evidence/        # 仅剩 noble.img（既有基线镜像）
virsh list --all                      # 仅 tiny10-live / win11-live（既有域，未触碰）

宿主 curl http://127.0.0.1:8787/-/healthz → 200（前后两次一致）
systemctl show kore.service -p MainPID → MainPID=2936925（前后一致，未变）
并发轨道 .agents/BOARD.md / .agents/LOG/DECISIONS.md 的 M 状态为其它并发在途改动；本 agent 未读写未改；.agents/specs/0014/0015 未碰。
```

证据留存位置：本报告内嵌命令 + 退出码 + 原文；VM 日志在取证后回拷到一次性 scratch，报告定稿后已随 scratch 一并删除（不给工作区留临时脚本）。
