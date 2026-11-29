# 1Panel 写操作独立验收（G-09 · task-364 · 非 onepanel-write）

> 日期：2026-11-29（Asia/Shanghai）｜角色：独立 verifier（G-09，implementer ≠ verifier）
> 受验对象：`commit 36f3b804bf23bc8ba748891fadfb5e752a8278ad`（`[agent:1p-write] docs(verify): 1Panel 写操作解锁实测一手数据`），单文件 `.agents/verify/competitor-1p-write.md`，195 行。
> 复核性质：**只读复核 + 一手数据自洽核对 + 清理回读复跑**。未改生产代码 / 未 pull / 未装 / 未跑容器 / 未碰业务联网 / 未碰 8787、`.kore-local-*`、宿主。唯一写域＝本报告。
> 总评：**PASS**。协议根因纠正判定：**坐实（非臆断）**——round55「无 vision provider」单一归因被纠正为「AES 密钥形态 + EntranceCode 头」两处协议复现偏差为主因、vision 读码为使能路径。

---

## 0. 总评（结论先行）

| 复核项 | 判定 | 依据 |
| --- | --- | --- |
| ① 协议根因纠正（重点） | **坐实 / PASS** | round55 原文单归因核对 + 一手 A/B 错误序列（406→406→500→200）单调迁移与双 bug 假设唯一吻合 + AES 32hex-vs-16byte 机制自洽（详见 §1） |
| ② 写操作一手数据自洽 | **PASS** | 报告全部墙钟 / CODE / total / id / cookie 数字与任务卡逐项一致，无矛盾（§2） |
| ③ 不对称口径诚实性 | **PASS** | BT 三项 NOT VERIFIED vs 1Panel 部分成功被定性为「可脚本化解锁 + 容器依赖差异，非功能有无」，无超越断言（§3） |
| ④ 清理回读 | **PASS** | 容器/网络/端口/临时目录/exclude/harness 全部复跑回读为空；`secret-check` EXIT 0（§4） |
| ⑤ git 纪律 | **PASS** | 精确单文件 195 行、DCO `Signed-off-by` 与 author 一致、`origin/main` 落后 3 提交＝未 push（§5） |

任一项均未发现造假、数字不自洽、BLOCKED 掩盖或清理不全 → 判 PASS。

---

## 1. ①协议根因纠正（重点复核）

### 1.1 round55 原归因坐实（不是 strawman）

读 `competitor-1panel-live.md` §6 原文：

- `:190`：「失败原因：本机未配置 vision provider（`modlens` 报 *No vision provider is set up*；`read_image` 放大目视识别 4 字符多次不匹配），属**验证码 OCR 不可靠**，非面板功能缺陷」——确认 round55 把登录失败**单一归因于 vision/OCR**。
- `:173`：「本轮脚本化登录未成功，故未执行任何写操作」；`:192-194` 三项写操作均 **NOT VERIFIED**。

被纠正对象真实存在，纠正不是对虚构靶子。

### 1.2 两处协议偏差的机制自洽（非臆断）

报告 `:27-33` 的纠正表：

1. **AES 密钥形态**：round55 口径写「AES key 32 hex」（`:181`），但实现按 `bytes.fromhex(token_hex(16))` —— 把 32 个 hex **字符** hex-decode 成 **16 字节 raw key = AES-128**；官方 `frontend/src/utils/auth.ts` 的 `generateAESKey()` 生成 16 随机字节后 `toString(16)` 拼成 **32 个 hex 字符**，再经 `CryptoJS.enc.Utf8.parse(key)` 按 **32 字节 UTF-8 = AES-256** 使用，RSA 加密的同样是这 32 字符 ASCII 串。机制上：同一「32 hex 字符」串，hex-decode → 16 字节，UTF-8 parse → 32 字节，**两者不可能互换**，round55 实现确属 AES-128 错误形态。该区分数学上成立。
2. **EntranceCode 头**：官方 axios 拦截器 `o.url==="/auth/login"` 时 `o.headers.EntranceCode = base64(entrance)`；报告 `:30、:33` 引原文 `o.headers.EntranceCode=te.encode(a.entrance)`（注明从容器 `/usr/bin/1panel` 内嵌前端资源提取），缺此头即便口令/验证码全对也报 `安全入口信息错误，请检查后重试！`。

### 1.3 一手 A/B 错误序列是决定性证据

报告 `:51-58` 失败序列原文（逐条 EXIT=0）：

| 阶段 | 原文结果 |
| --- | --- |
| 空 captcha 探测 | `CODE=406 MSG=ErrAuth` |
| 初版加密＋vision 读值 | `CODE=406 MSG=ErrCaptchaCode`（多轮） |
| 修正 AES 后 | `CODE=500 MSG=安全入口信息错误，请检查后重试！` |
| 补 EntranceCode 后 | `CODE=200` / `SESSION_SAVED=1` |

判读：在 vision 全程读出正确验证码（如 `N0YV`）的前提下，错误码仍从 `ErrCaptchaCode` 单调迁移到 `500 安全入口信息错误` 再到 `200`——说明**验证码识别不是卡点，两处协议偏差才是**；单凭「无 vision provider」单一归因无法解释「验证码对了仍 406、AES 修了跳 500、补头即 200」这一单调迁移。该序列与双 bug 假设唯一吻合，**坐实纠正、排除臆断**。

### 1.4 vision 路径诚实性

- `modlens_read_image` → `No vision provider`（`:37`，与 round55 一致）；改走 DSH 内置 `read_image`，captcha PNG 放大 6–8× 逐张目视读值（`:37` 列出 `V2EZ/RUDS/nU3S/MDUA/47CA/N0YV/B9kC/Ga3L/5yJW/OEuR`，成功那次 `N0YV`）。
- 边界如实（`:38、:154`）：vision 非 100%、多次首读错误、**未爆磅 / 未绕过鉴权 / 未伪造验证码**；失败即换新验证码不重试同一错误值。
- 成功命令 `:43-48`：`LOGIN_STATUS=200 CODE=200 EXIT=0 SESSION_SAVED=1`，Set-Cookie `psession`/`SecurityEntrance=MTg4OTE%3D`。

### 1.5 复核局限（如实披露，不构成 BLOCKED）

本环境 `web_fetch` 直连 `raw.githubusercontent.com/…/auth.ts` 与 `github.com/1Panel-dev/1Panel/discussions/8825` 均被 **SSRF 拦截**（解析到私有地址 198.18.x.x），`research`/`multi_search` 仅得标题片段、无法字节级拉取官方 TS 源。故「官方源码逐字」一项**未能独立离线拉取复核**；但纠正的可信度由三条可核证据支撑：① round55 原文 `:181` 自记「32 hex」与 `:190` 单归因；② `:51-58` 一手错误序列的单调迁移；③ hex-decode/UTF-8 parse 的字节数差异为确定性机制。三者合并足以判「坐实、非臆断」，故不因该环境局限降级为 BLOCKED。

---

## 2. ②写操作一手数据自洽核对

逐项 `grep` 报告原文（`competitor-1p-write.md`），与任务卡给定值比对，全部命中且无矛盾：

| 项 | 任务卡值 | 报告原文 | 一致 |
| --- | --- | --- | --- |
| Cookie | `psession=<uuid>` + `SecurityEntrance=MTg4OTE=`（URL 编码 `%3D` 触发「暂时无法访问」） | `:48、:84` | ✓ |
| cronjob create ×2 | CODE200 / WALL 0.0051s、0.0081s | `:91、:99` | ✓ |
| cronjob search 回读 | total=2，id1 `r56cron` `0 3 * * *`、id2 `r56cron2` `*/10 * * * *` | `:94-96` | ✓ |
| groups create | CODE200 / WALL 0.0083s | `:105` | ✓ |
| groups search 回读 | id=4 `r56-group` | `:108` | ✓ |
| websites create | HTTP200 / CODE500 `record not found` / WALL 0.0080s | `:116` | ✓ |
| websites search | total=0 | `:118` | ✓ |
| site 根因 | `which nginx`=NO NGINX + apps/installed total0 + runtimes/search total0（装 app 需业务联网，超边界未做） | `:121` | ✓ |
| databases create | HTTP200 / CODE500 `record not found` / WALL 0.0060s | `:128` | ✓ |
| db 根因 | 无 mysql/mariadb 服务、无 mysql CLI | `:131` | ✓ |
| 无 cookie | `code=401 User is not Login` | `:139` | ✓ |
| 验证码默认 | `needCaptcha=true` | `:143` | ✓ |

自洽性结论：站点/数据库**明确「API 抵达但后端失败、未建成、不计成功耗时」**（`:19、:111、:123、:163`），不与「VERIFIED」混写；成功项均带墙钟＋回读双重证据。数字无互相打架，**不自洽不成立**。

---

## 3. ③不对称口径诚实性

- `:150`：BT round54 三项写 NOT VERIFIED；本轮 1Panel cronjob/group 成功、site/db 因容器缺依赖失败。报告明确定性「**可脚本化解锁路径差异 + 容器内已装依赖差异，不是功能有无的结论，不构成『1Panel 全面超越 BT』**」。✓
- `:151、:156`：kore round54=2026-11-28、1Panel 本轮=2026-11-29，同硬件不同日、业务动作不同（cronjob/group vs kore 站点/DB），**耗时不可横向比**。✓
- `:152-153、:162-165`：架构不可比、单机单容器非生产、不作超越性断言、未改生产代码/未 bump/未发版/未 push/未联网业务。✓

判定：属「可脚本化解锁 + 容器依赖差异非功能有无结论」，**非夸大、无超越断言**，与任务卡要求一致。

---

## 4. ④清理回读（verifier 独立复跑，只读）

以下均由本 verifier 在工作区只读复跑，逐项与报告 `:171-193` 对照：

| 回读命令（只读） | 实测 | 报告值 | 一致 |
| --- | --- | --- | --- |
| `docker ps -a --filter name=1p-write-r56` | （空）EXIT=0 | （空）EXIT=0 | ✓ |
| `docker network ls --filter name=1p-write-r56-net` | （空）EXIT=0 | （空）EXIT=0 | ✓ |
| `ls -ld .1p-write-r56` | No such file / LS_EXIT=2 | 同 | ✓ |
| `ss -ltn \| grep :18891` | 18891 FREE (NO_MATCH) | 同 | ✓ |
| `grep 1p-write-r56\|competitor-1p-write .git/info/exclude` | NO_MATCH | NO_MATCH | ✓ |
| `find … -name panel-credential / *-ops.py / auth-matrix.py` | NO_MATCH | NO_MATCH | ✓ |
| `make secret-check` | `0 FAIL / 36 处匹配（占位/正则模式合规，1 WARN）` → `EXIT=0` | `secret-check EXIT0` | ✓ |

补充：`secret-check` 的 1 条 WARN 是 `backup-download-verification.md:125` 的 `ADMIN_PASSWORD` 正则模式片段（非凭据、不阻断），与本轮报告无关。清理**完整**，无残留容器/网络/端口/临时目录/exclude 标记/harness/明文凭据。

---

## 5. ⑤git 纪律

- `git rev-parse HEAD` = `36f3b804bf23bc8ba748891fadfb5e752a8278ad`（受验 commit 即 HEAD）。✓
- `git show --stat 36f3b80`：单文件 `.agents/verify/competitor-1p-write.md`，`195 insertions(+)`，`1 file changed`。✓
- `git show 36f3b80:.agents/verify/competitor-1p-write.md | wc -l` = **195**，工作区 blob 与该 commit 无 diff。✓
- DCO：`Signed-off-by: pengtang1024 <pengtang1024@qq.com>` 与 author/committer 完全一致（`git cat-file -p` 原文核对）。✓
- 未 push：`origin/main` = `b55f9e8…`，`git log origin/main..HEAD` 列出 36f3b80/8bf2424/65571d4 共 **3 提交领先**，受验 commit 未上远端。✓
- 说明：`git verify-commit` EXIT=1 仅表示**无 GPG 签名**（任务未要求 GPG；DCO `Signed-off-by` 已具备），不构成 BLOCKED。

---

## 6. 复核结论

**总评 PASS；协议根因纠正判定：坐实（非臆断）。**

- round55「无 vision provider」单一归因 → 纠正为「AES 32hex 字符按 UTF-8 = AES-256（round55 误作 16 字节 AES-128）+ 缺 EntranceCode 头」两处协议偏差为主因、vision 读码为使能路径，由 round55 原文 + 一手 406→406→500→200 错误序列 + 确定性字节数机制三重坐实。
- cronjob（2 次写 + 回读 total=2）/ group（写 + 回读 id=4）**VERIFIED**；site / db **API 抵达但后端 BLOCKED（record not found，容器无 nginx/MySQL）**，未建成、不计成功耗时——**BLOCKED 如实，无掩盖**。
- 数据自洽、口径诚实不夸大、清理完整、git 单文件 195 行 + DCO + 未 push。
- 唯一披露局限：官方 `auth.ts` 源因本机 SSRF 拦截无法字节级直连复核（§1.5），但不足以推翻坐实判定。
