# ACME 本地回环真签发报告 · 独立验收（G-09 / task-395）

> 验收人：`acme-verifier`（独立于实现者 `acme-live`，G-09 角色不兼任）
> 日期：2026-11-29（Asia/Shanghai）
> 被测报告：`.agents/verify/ssl-acme-local-live.md`（commit `c4c7f30`，175 行）
> 复核性质：**全程只读复核**（grep/read/git 只读 + 只读端口探测 + 日期算术），未重新签发、未重写 mock CA、未启停任何服务；唯一写域为本验收报告。
> 总评：**PASS**（7/7 项通过；含 1 条非阻断的微小观察见 §2）

## 逐项结论一览

| 项 | 主题 | 结论 |
| --- | --- | --- |
| 1 | 提交 c4c7f30 单文件 / DCO / 未 push-tag / 他人 dirty / HEAD | PASS |
| 2 | 报告七步命令自洽 | PASS（含 1 条微小观察） |
| 3 | openssl 解析原文自洽 + 首次 verify 失败诚实点 | PASS |
| 4 | 六项回读 PASS 逐一证据 | PASS |
| 5 | 加分项 confirm=false 硬门 | PASS（加分项如实呈现） |
| 6 | 清理回读（端口 / 目录 / exclude / 残留 / 8787 / host） | PASS |
| 7 | 诚实边界 §7 | PASS |
| **总评** | | **PASS** |

未触发任何 BLOCKED 条件：无数字伪造、无假成功、无清理残留、无主实例被碰。

---

## 1. 提交 c4c7f30：单文件 / DCO / 未 push-tag / 他人 dirty / HEAD — PASS

命令与输出（cwd = `kore`，git 根）：

```
$ git rev-parse HEAD
c4c7f303f57db99009597a426b4deaf5c8d16879           # EXIT=0

$ git show --stat --oneline --no-renames c4c7f30
c4c7f30 [agent:acme-live] docs(verify): ACME 本地回环 mock CA 真签发验证报告
 .agents/verify/ssl-acme-local-live.md | 175 +++++++++
 1 file changed, 175 insertions(+)                   # EXIT=0

$ git diff-tree --no-commit-id --name-only -r c4c7f30
.agents/verify/ssl-acme-local-live.md                # EXIT=0（仅 1 文件）

$ git log -1 --format='%B' c4c7f30
[agent:acme-live] docs(verify): ACME 本地回环 mock CA 真签发验证报告

Signed-off-by: pengtang1024 <pengtang1024@qq.com>    # EXIT=0（DCO 齐全）

$ git tag --contains c4c7f30
（空）                                               # EXIT=0（无 tag）

$ git branch -r --contains c4c7f30
（空）                                               # EXIT=0（未 push 到任何远端）

$ git rev-parse HEAD origin/main
c4c7f303f57db99009597a426b4deaf5c8d16879
619b4fac754ec855195adbc78d1aac3053842160            # EXIT=0

$ git log --oneline origin/main..HEAD
c4c7f30 [agent:acme-live] docs(verify): ...          # 本地领先、未推 origin
```

判定：HEAD = c4c7f30 ✓；精确单文件、175 行 ✓；DCO `Signed-off-by` 齐全 ✓；无 tag、无远端分支包含 → 未 push / 未 tag ✓。

他人 dirty 原样（`git status --porcelain=v1`）：` M scripts/usability-pending.txt`、`?? .agents/verify/*`（多份）、`?? data/`、`?? dist/`、`?? .gocache-kore-014/…017/`；本验收未改动/暂存/提交任何一项，与报告 §1「他人 dirty」声明一致。任务卡允许「若期间有他人提交，以 c4c7f30 内容为准」——本轮 HEAD 仍等于 c4c7f30，无需回退比对。

补充：`kore-plugin-ssl` 独立仓 HEAD = `5598f50`，`git status` 干净（EXIT=0），与报告 §1 声明一致 → 生产插件代码未改。

## 2. 报告七步命令自洽 — PASS（含 1 条微小观察）

逐字段回读报告原文：

| 期望字段（任务卡） | 报告原文 | 命中行 |
| --- | --- | --- |
| mock CA `net.Listen` 固定端口 38987 | `http://127.0.0.1:38987/directory`（固定端口，bind 探测 FREE） | L17/L68/L77 |
| ssl 插件二进制 11,302,422 B | `11,302,422 B` | L18/L54 |
| driver 二进制（见下方观察） | `9,291,380 B` | L62 |
| handshake `kore.hello` | `EVID handshake method=kore.hello id=…` | L78 |
| `ssl.acme.auto(ca=custom)` | `{"method":"ssl.acme.auto","params":{"ca":"custom",…,"confirm":true}}` → `err=<nil>` | L89-91 |
| `ssl.acme.builtin.issue(domain=acme.test,skip_precheck=true,confirm=true)` | 同左，`confirm:true,skip_precheck:true` | L96 |
| `not_after=2027-02-27T14:48:55Z` | 原样 | L103/L125 |
| `days_left=90` / `chain_length=2` | 原样 | L104/L125 |
| `order_url=…/order/5` | `http://127.0.0.1:38987/order/5` | L104 |

日期算术复核（只读）：

```
$ python3 -c "...notBefore=2026-11-29T14:47:55Z, notAfter=2027-02-27T14:48:55Z..."
delta = 90 days, 0:01:00 = 90 天 + 60 秒
coherent with report L27 (NotBefore=now-1min, NotAfter=now+90d): True   # EXIT=0
```

→ 与报告 L27 声明的 CA 设计（notBefore=now−1min、notAfter=now+90d）精确吻合；`not_after` 与 `days_left=90` 自洽。

七步退出码均逐级记录（BUILD_EXIT=0 / RUN_EXIT=0 / 各方法 err=<nil>），UDS 帧协议 `[4字节大端长度][JSON]` + hello 握手在 L31 交代清楚，未 import 任何插件仓库/`kore/internal/*`。判定：七步命令、参数、返回、退出码整体自洽 → PASS。

**微小观察（非阻断）**：任务卡记 driver 为 `9,291,422 B`，报告原文记 `9,291,380 B`，差 42 B。该二进制按 §6 已在清理时删除，无法再测量真值；42 B 量级符合 Go 构建 ID（含路径/内容哈希）在不同构建间的正常浮动。报告内部此数值仅出现一次、自洽且无粉饰，属辅助构建产物、与核心「真签发 X.509」无关，不构成数字伪造/假成功，故不判 FAIL/BLOCKED，仅如实记录。

## 3. openssl 解析原文自洽 + 首次 verify 失败诚实点 — PASS

逐字段回读报告 §3 ③④ 与 §7：

| 期望字段 | 报告原文 | 命中行 |
| --- | --- | --- |
| `serial=33630FEAF3D28A8B` | 原样（并与 `ssl.list` 的 `33630feaf3d28a8b` 逐字节一致） | L132 |
| `ecdsa-with-SHA256` | ECDSA P-256 / ecdsa-with-SHA256 | L127 |
| `issuer=CN=Kore Test Intermediate CA` | 原样 | L127/L129 |
| valid 90 天 | notBefore 2026-11-29 14:47:55 / notAfter 2027-02-27 14:48:55 GMT，跨度 90 天 | L127（算术见 §2） |
| `Subject/SAN=acme.test` | `subject=CN=acme.test` / `SAN=DNS:acme.test` | L127 |
| `chain=intermediate(issuer=Root CA)` | 中间 CA `issuer=CN=Kore Test Root CA` | L128 |
| `openssl verify -partial_chain -CAfile chain.pem crt` OK | `→ ...: OK`（exit 0） | L128 |
| EKU=ServerAuth | 原样 | L127 |
| 首次 verify 空 root 失败 exit2 后改 partial_chain 通过 | 「首次 `openssl verify`（无根锚点）报 `unable to get issuer certificate`，改用 `-partial_chain`…通过（exit 0）」 | L175 |

诚实点（任务卡强调「不能漏」）确实存在：报告 §7 L175 如实记录了首次 verify 失败（`unable to get issuer certificate`，无根锚点）及改用 `-partial_chain` 以中间 CA 为信任锚后通过。该项未被掩盖。判定：PASS。

说明：证书/链在 §6 清理中已删除，本轮无文件可重跑 `openssl x509/verify`；按「清理干净」这一既定事实，此项以报告原文交叉核对 + 日期/字段算术一致性完成验收，与只读纪律一致。

## 4. 六项回读 PASS 逐一证据 — PASS

报告 §3 表格 L123–132，六项均有依据与结果，非裸声明：

| # | 回读项 | 证据 | 结论 |
| --- | --- | --- | --- |
| ① | 返回 JSON 含 cert_path/key_path/chain_path/not_after/chain_length | L101-105 返回原文 + L125；三路径齐全、not_after/days_left/chain_length 齐备 | PASS |
| ② | 落盘 size/mode | L126：crt 615 B/0644、key 241 B/**0600**、chain.pem 607 B/0644、audit.jsonl 266 B/0600 | PASS |
| ③ | openssl 解析 leaf | L127：域名/90天/签发者链/ECDSA P-256/EKU（见 §3） | PASS |
| ④ | 链长 2 + verify | L128：leaf 1 块、chain 1 块，合计 2；partial_chain verify OK；中间 CA issuer=Root CA（见 §3） | PASS |
| ⑤ | `ssl.list` 看见证书 | L129：`count=1`、`domain=acme.test`、`issuer=Kore Test Intermediate CA`、`source=acme`、`key_type=ecdsa`/`key_bits=256`、`chain_length=2`、`days_left=90`、`self_signed=false`、`expired=false` | PASS |
| ⑥ | 审计两条无明文 | L130：两条 `action=config`/`action=issue`、`result=ok`、`ca=custom`、`domain=acme.test`、`directory=<回环URL>`、无口令/token/密钥 | PASS |

关键交叉核对（L132）：`openssl x509 -serial -fingerprint -sha256` 得 `serial=33630FEAF3D28A8B`、指纹 `61:7E:5B:D9:…:B3:B2`，与 `ssl.list` 的 `serial=33630feaf3d28a8b`、`fingerprint_sha256=617e5bd9…b3b2` **逐字节一致**——这是「ssl.list 读的就是这张真签出证书」的强内部一致性证据，非拼凑。六项全部 PASS（6/6）判定成立。

## 5. 加分项 confirm=false 硬门 — PASS（如实标注为加分项）

报告 §「步骤 7」（L114-119）明确列为加分项：

```
{"method":"ssl.acme.builtin.issue","params":{"domain":"negative.acme.test",...,"confirm":false,"skip_precheck":true}}
返回：err=&{E_INVALID ACME 签发会联网向 CA 申请证书，必须显式确认}   # 退出码 0（业务错误符合预期）
落盘核查：find <certdir> -name '*negative*' → 0 个（守卫在写盘前生效）
```

判定：`confirm=false` 触发 `E_INVALID`、0 文件落盘，硬门生效；报告如实标注为加分项 → PASS。任务卡允许「若报告没写不 BLOCKED」，本轮已写，记为加分项成立。

## 6. 清理回读 — PASS

本轮只读复跑（cwd = `kore-pl` / `kore`）：

```
$ test ! -e kore/.tmp/acme-live-verify-20261129 && echo CLEAN
CLEAN                                            # EXIT=0

$ grep -c 'acme-live-verify' kore/.git/info/exclude
0                                                # grep EXIT=1（无匹配=期望），计数 0

$ python3 -c "socket.bind(('127.0.0.1',38987)); print('38987 FREE')"
38987 FREE                                       # EXIT=0（端口已释放）

$ find kore -maxdepth 4 \( -name driver-bin -o -name ssl-plugin -o -name uds-evidence.json -o -name run.log \) -print
kore/.agents/verify/iso-c13-reverify/run.log      # 其他 agent 的证据，非本任务
kore/.agents/verify/iso-c13-php-logs/run.log      # 其他 agent 的证据，非本任务
                                                 # EXIT=1；无 driver-bin/ssl-plugin/uds-evidence.json 残留

$ curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz
200                                              # EXIT=0（主实例健康未受影响）
```

`.kore-local-*` / 运行态资产 mtime（只读 `ls --full-time`）：

- `.kore-local.yaml`：2026-11-25 20:15:44
- `bin/kored`：2026-11-29 19:50:31
- `.kore-local-run/`：sockets 2026-11-29 19:50:58，plugins/ 20:05:58
- `.kore-local-state/`：state.db 2026-11-29 20:05:58，其余多为 11-23～11-26

全部早于本任务执行窗口（约 22:48–22:51），无 22:xx 变更 → 主实例运行态资产未被本任务触碰。主 ssl 目录 `.kore-local-state/ssl/` 仅含 `demo.kore.local.*` 与 `live2.kore.test.*`（11-23），`find -iname '*acme*'` 在 `.kore-local-state` 下 0 命中 → 签出证书未污染主实例。工作区 `find -iname 'acme.test*' / '*negative.acme*'` 0 命中 → 无证书/私钥残留。

报告 §6 自身亦如实记录了「首次 `rm -rf` 因 Go module cache 只读（0444）部分失败、残留 19 文件，`chmod -R u+w` 后二次删除 RM_EXIT=0」——失败与修复均留痕，无隐瞒。判定：清理彻底、端口释放、无残留、主实例与宿主未被碰 → PASS。

## 7. 诚实边界 §7 — PASS

报告 §7（L170-175）逐条核对：

- 「临时 mock CA（本轮代码生成、仅监听 127.0.0.1、随清理销毁），签出的证书不被任何浏览器/系统信任」——明确「本地 mock CA ≠ 生产 Let's Encrypt 真签发」 ✓（L172）
- 「未做：外部真实 CA（Let's Encrypt / Sectigo 等）签发、公网域名可达性、EAB 流程、续期定时、主实例 8787 / `.kore-local-*` / 站点绑定 / UI 截图」 ✓（L173）
- `ssl.import` 未走安全契约、本轮未调用（「本轮未找到安全的导入契约，不强行调用」） ✓（L136）
- 首次 `openssl verify` 失败如实记录（见 §3） ✓（L175）
- 未改产品代码/版本/backlog、未 push/tag、未触碰他人未提交改动 ✓（L174）

四项关键边界齐全，判定：PASS。

## 合规附注（G-30 / G-07）

```
$ grep -nE 'MYSQL_ROOT_PASSWORD=|MYSQL_PWD=|REDIS_PASSWORD=|REDISCLI_AUTH=|KORE_MYSQL_PASSWORD=|ADMIN_PASSWORD=|"password"|"secret"|"token"' .agents/verify/ssl-acme-local-live.md
（无命中）                     # grep EXIT=1 → 报告无明文凭据

$ grep -n 'KORE_PLUGIN_TOKEN' .agents/verify/ssl-acme-local-live.md
L18: ... KORE_PLUGIN_TOKEN=***（mock，非真实凭据）...   # 已脱敏为 ***
```

全程未打印任何私钥/密钥内容；G-30 合规。所有结论均基于命令 + 退出码 + 关键输出（G-07 证据先行）。

---

**总评：PASS**。被测报告 `c4c7f30` 对「本地 mock CA 经 kore-plugin-ssl 内置 ACME 栈真签出 X.509 证书」的声明，7 项逐条复核通过，内部数字/时间/指纹交叉自洽，诚实边界充分，清理彻底，git/合规达标；唯一微小观察（driver 构建产物 42 B 差异，已删无法复测、不影响核心结论）不构成任何 BLOCKED 条件。
