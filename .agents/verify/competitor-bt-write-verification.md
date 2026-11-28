# 独立验收：宝塔官方 bt 5 解锁真实性 + 计划任务 VERIFIED + 两项 BLOCKED 诚实性

> 日期：2026-11-29（Asia/Shanghai）｜角色：G-09 独立 verifier（非 bt-write）｜任务卡：task-363
> 受验对象：`commit 65571d4`（`.agents/verify/competitor-bt-write.md`，246 行）
> **总评：PASS**。**解锁真实性判定：真实——官方 `bt 5` 合法重置解锁，非爆磅／非彩虹表／非绕过鉴权；root 纠正（用户名 `btpanel` 而非 `admin`）以官方命令自身输出为据、坐实非臆断。**

---

## 0. 验证方式与边界（诚实声明）

本轮为**只读复跑**（唯一可写＝本报告）。受验的 BT 写操作是一次性容器实测，容器 / 网络 / 卷 / harness 按设计已删除，且本卡**禁跑容器、禁联网业务、不碰 8787/.kore-local-\*/宿主**。据此把核验分三类，逐项标注，不冒充：

| 类别 | 手段 | 覆盖项 |
| --- | --- | --- |
| **A 独立复跑**（真命令+退出码） | git 只读、docker 只读状态查询、`grep`/`find`/`ls`、`ss`、`make secret-check` | ⑥git、⑤清理全项、脱敏 |
| **B 原文+跨件交叉核对** | 读受验报告原文 + 独立旁证（`competitor-bt-live.md` round54、`competitor-1panel-verification.md`） | ①②解锁/根因、③BLOCKED、④口径 |
| **C 不可复跑**（如实标注） | 容器已删 + 禁跑容器/联网；无法重演 `bt 5` 与写操作 HTTP | ①的 `bt 5` 输出、②写入、③失败响应——仅以一手原文＋旁证＋数字自洽核对，不伪造实测 |

数字自洽判定采用「受验报告内部多处分述一致 + 与独立旁证不矛盾」口径（详见 §2/§3/§4）；凡属 C 类均不声称"我复跑过容器"。

---

## 1. ⑥ Git：commit 65571d4 精确单文件 246 行 + DCO + 未 push

独立复跑（命令 + 退出码）：

```
$ git rev-parse HEAD                          → 65571d462590110e774d3371920273733d2e488a   EXIT=0
$ git show --stat --format=fuller 65571d4     → 1 file changed, 246 insertions(+)          EXIT=0
    Signed-off-by: pengtang1024 <pengtang1024@qq.com>      ← DCO 齐
$ wc -l .agents/verify/competitor-bt-write.md → 246                                        EXIT=0
$ git show --numstat --format= 65571d4         → 246  0  .agents/verify/competitor-bt-write.md
$ git rev-parse 65571d4^                       → b55f9e8108da6d1011238182766da10f04bb4c7e
$ for r in origin github gitee; do git rev-parse refs/remotes/$r/main; done
    → 三端均 b55f9e8108da6d1011238182766da10f04bb4c7e      （=父提交，未含 65571d4）
$ git rev-list --left-right --count origin/main...HEAD → 0  1   （本地领先 1 提交）
```

判定：HEAD 即受验提交；**精确单文件 246 行 / 246 insertions、DCO 签名齐、父提交 b55f9e8、三端远端跟踪 main 仍 b55f9e8、未 push**。说明：远端状态按本地远端跟踪引用判定（禁联网，未做网络 `ls-remote`），与任务卡"三端 main 仍 b55f9e8"一致。✅ PASS

---

## 2. ① 解锁真实性 + 根因纠正（坐实非臆断）

### 2.1 官方重置流程（C 类：原文核对，容器已删不重演）

受验报告 `competitor-bt-write.md:68-86` 原文链：

- `bt 5` 前置只读探测（:55-64）：`command -v bt → /usr/bin/bt`、官方菜单含 `(5) 修改面板密码`、`tools.py:1513-1518` 中 `u_input==5` 分支调 `set_panel_pwd(input_pwd.strip(), True)`，注释给出 `password_salt(md5(password),uid=1)` 写 users 表、`ncli=True` 打印 `|-用户名` 与 `|-新密码`——**解锁走官方 CLI 合法路径，非猜口令**。
- 口令来源（:71-72）：`secrets.choice` 生成 16 位，`chmod 600 cred` → `CRED_FILE_MODE=600`；经 `docker exec -i ... bt 5 < cred`（**stdin 喂入，不进 argv**）。
- 结果（:74-84）：`BT5_EXIT=0`、`BT5_WALL_SECONDS=0.191811351`（≈0.1918s，与任务卡口径一致），输出 `|-用户名: btpanel` / `|-新密码: [REDACTED]`。

判定：**exit0 + 0.1918s + 官方输出"用户名 btpanel"+ 新密码脱敏**三项原文齐备，且与官方 `tools.py` 代码路径自洽；凭据 0600 + stdin 不进 argv。属合法解锁，非爆磅。✅

### 2.2 根因纠正：round54 失败是用户名错，非哈希不一致（B 类：跨件交叉核对）

- 独立旁证 `competitor-bt-live.md:163` 原文：round54 `POST /login`「用 **admin** 候选，DB 中 users.password 前缀 21232f297a57 = md5(admin)」→ `用户名或密码错误…[3]次`。
- 独立旁证 `competitor-bt-live.md:167`：round54 明确「失败原因未完全定位（可能为镜像预置凭据与 default.pl 不一致、或用户名哈希算法差异），**不猜测**、不继续爆破」——即 round54 并未坐实哈希不一致，只是列出假设。
- 受验报告 `:86`：以官方 `bt 5` 输出的用户名 **`btpanel`** 为准，指出 round54 用 `admin` 本身就不对，`21232f297a57` 只是历史残留哈希前缀，不是当前用户名；「以官方命令输出为准，不臆断」。

判定：根因纠正**有官方命令输出 + round54 原文双重支撑**——round54 确实使用 `admin` 且原因留白，官方工具明确输出 `btpanel`；结论是"用户名选错"而非"哈希算法不一致"，推理链闭合，**非臆断**。✅

### 2.3 脚本登录走官方 login.js 同款 RSA + UI 门 CSRF（C 类：原文核对）

- `competitor-bt-write.md:88-103`：描述 `username=RSA_PKCS1v15(md5(md5(user+login_token)))`、`password=RSA_PKCS1v15(md5(md5(pwd)+"_bt.cn"))`，token/公钥从 `GET /btpanel` 的 `window.vite_public_login_token`（len=32）/`vite_public_encryption`（len=266）读，结果 `LOGIN_HTTP=200`、`LOGIN_BODY_RAW={"status": true, "msg": "登录成功…"}`，PREP 0.017701s / POST 0.07235s，口令从 0600 文件读不进 argv。
- UI 门（:105-107）：首次登录落地协议页 → `GET /?license=True` 接受 → 落地绑帐号页；index 渲染 `window.vite_public_request_token`（len=48，CSRF）；业务 API 必须带 `x-http-token`，不带返回「权限认证失败，请尝试刷新页面…」——**如实记录为真实观察，属默认鉴权行为，非绕过**。

判定：登录算法与 token/公钥来源描述自洽、结果 `status:true` 明确；两道 UI 门按官方路径走并如实记录缺 CSRF 的失败原文。✅（加密链源码未逐字附报告，属"流程描述+观测结果"级，不夸大为已逐行审计源码。）

---

## 3. ② 计划任务 VERIFIED：数字/原文自洽（C 类：原文核对）

`competitor-bt-write.md:145-179` 三方交叉一致：

| 环节 | 原文 | 值 |
| --- | --- | --- |
| 写请求 | `POST /crontab {action:AddCrontab, name:r56-shell-task, sType:toShell, user:root, sBody:"echo r56-write-test >> /www/wwwroot/write-r56-data/r56-cron.log", type:minute-n, where1:5}` | HTTP=200, **0.141979s** |
| 写返回 | `{"status": true, "msg": "添加成功", "id": 1}` | **status=true, id=1** |
| HTTP 回读×2 | `POST /crontab {action:GetCrontab}` → `[{"id": 1, "name": "r56-shell-task", "sType": "toShell", "type_zh": "每5分钟", "user": "root", "status": 1, ...}]` | **id=1/name/sType/user 全对应** |
| 容器内二次确证① | `cat /www/server/cron/7d8e0b2063fde411d7cd754124193000` 含 `echo r56-write-test >> …r56-cron.log` | EXIT=0，落盘 cron 文件 |
| 容器内二次确证② | `sqlite3 SELECT id,name,sType,sBody FROM crontab` → `[(1, 'r56-shell-task', 'toShell', 'echo r56-write-test >> …r56-cron.log')]` | EXIT=0，DB 行对应 |

自洽核对：`id=1` 在写返回 / 两次回读 / crontab.db 行四处一致；`sBody` 字符串在请求 / 回读 / cron 文件 / DB 行四处逐字一致；`name=r56-shell-task`、`sType=toShell`、`user=root` 在请求与回读一致；0.141979s 两处出现一致。**HTTP 层 + 容器内落盘层双重确认，数字与原文完全自洽，判 VERIFIED 成立。** ✅

---

## 4. ③ 两项 BLOCKED 诚实（C 类：原文核对，硬上限非掩盖）

### 4.1 建站点 BLOCKED

- `:117-128`：`POST /site {action:AddSite, ...}` → HTTP=200 / **0.008402s** / `{"status": false, "msg": "未安装任意Web服务，请安装Nginx或Apache后再操作"}`；回读 `action=list` → `{"info": [], "site_num": 0}`（site_num=0 与失败一致）；容器内 `/www/server/panel/vhost/nginx/` 无新站点。
- 判据：`:128` 引 `panelSite.py:7439 check_webserver()` 要求 `/www/server/{nginx/apache/openlitespeed}` 三选一，官方镜像三者均未装；装 Web 服务需外部软件源、本卡禁网 → 认硬上限，**不伪造成功**。

### 4.2 建数据库 BLOCKED

- `:132-143`：`POST /database {action:AddDatabase, name:r56test, ...}` → HTTP=200 / **0.096938s** / `{"status": false, "msg": "…Can't connect to MySQL server on 'localhost' ([Errno 111] Connection refused)…"}`；回读 `GetDatabasesList` 同上失败；容器内 `ls /www/server/mysql → No such file or directory`。
- 判据：`:143` `get_mysql_obj_by_sid()` 真连 MySQL 后 CREATE DATABASE，镜像无 MySQL，装需外部源、禁网 → 硬上限 BLOCKED。

判定：两项均以**官方 API 原始错误响应 + 容器只读确证缺依赖**为据，且 `:198` 明确「不是"BT 不能建站/建库"的功能结论，只是本隔离镜像+禁网口径下无法完成」。**属真硬上限、如实 BLOCKED，非掩盖失败、非伪造成功。** ✅

---

## 5. ④ 口径：不作横向排名（B 类：跨件核对）

- `competitor-bt-write.md:197` + `:207`：kore round54 登录 0.084s / enable 0.022s 与 BT 建站/建库/计划任务**不是同一业务动作、同硬件不同日，明确不横向比较耗时**。✅
- `:199`：1Panel 本轮与 round54 **均未安装**，写操作维持 NOT VERIFIED——独立旁证 `competitor-1panel-verification.md:49-53` 确证该判定；BT（1/3 成功、2 项 BLOCKED）与 1Panel（NOT VERIFIED）是**非对称口径**，不作强弱判断。✅
- `:4`/`:200`/§4：多处「不作全面超越断言」、声明级数字（装机量/94MB）不与一手数据混排。✅

判定：四条口径全部如实，无越界断言。✅ PASS

---

## 6. ⑤ 清理：全部落地（A 类：独立复跑）

```
$ docker ps -a --filter name=bt-write-r56 --format '{{.Names}} {{.Status}}'  → (空)       容器已删
$ docker network ls --filter name=bt-write-r56-net --format '{{.Name}}'      → (空)       网络已删
$ ls -ld <kore-pl>/.bt-write-r56   → No such file or directory  EXIT=2                    卷目录已删
$ grep -n 'competitor-bt-r56\|\.bt-write-r56' kore/.git/info/exclude → (无输出) GREP_EXIT=1 exclude 标记已删
$ find <kore-pl> -maxdepth 4 \( -name bt-login.py -o -name bt-writeops.py -o -name cred \
    -o -name cookies.json -o -name csrf.txt -o -name bt5.out \) -print → (空)              harness 全删
$ for p in 18888 8787; do ss -ltn | grep :$p; done → 18888 FREE / 8787 BUSY（主实例未触碰）
```

脱敏：报告内 `REDACTED` 出现 4 处，`新密码`/`password` 相关行均为 `[REDACTED]` 或占位/代码注释，无明文。
密钥门禁复跑：

```
$ make secret-check   → secret-check: 0 FAIL / 35 处匹配（占位/正则片段合规，1 WARN=backup-download-verification.md:125 非凭据）  EXIT=0
```

（该 1 WARN 属他人既有文件、与本次无关，非本次引入；0 FAIL 达标。）

判定：容器 / 网络 / 卷 / exclude 标记 / harness **全空**，18888 FREE / 8787 BUSY 未碰，secret-check **EXIT=0**。✅ PASS

---

## 7. 结论

| 检查项 | 判定 |
| --- | --- |
| ⑥ git 65571d4 单文件 246 行 + DCO + 未 push | ✅ PASS |
| ① 官方 bt 5 解锁真实性（exit0/0.1918s/btpanel/REDACTED，非爆磅） | ✅ PASS（原文+旁证坐实；容器不可重演已标注） |
| ① 根因纠正：用户名 btpanel 非 admin，非哈希不一致 | ✅ PASS（round54 原文 + 官方输出双证，非臆断） |
| ① 登录 RSA 同款 + UI 门 CSRF 如实记 | ✅ PASS |
| ② 计划任务 VERIFIED（写/回读/容器落盘三方自洽） | ✅ PASS |
| ③ 两项 BLOCKED 诚实（硬上限非掩盖） | ✅ PASS |
| ④ 口径（不横比/1Panel 未 VERIFIED/非对称/无超越断言） | ✅ PASS |
| ⑤ 清理全空 + 端口未碰 + secret-check EXIT0 | ✅ PASS |

**总评：PASS。解锁真实性判定：真实——官方合法重置，非爆磅、非彩虹表、非绕过鉴权。**

**触发 BLOCKED 的条件均未命中**：无解锁造假证据、数字全自洽、两项 BLOCKED 如实未掩盖、清理无残留。

诚实边界（不夸大本次复核能力）：
1. 容器测试属 C 类不可复跑（容器已按设计删除 + 禁跑容器/联网），①② ③ 的运行时输出以一手原文 + 独立旁证（round54 / 1Panel verification）+ 数字三方自洽核对为据，**非我亲自重演容器**。
2. ⑤清理、⑥git、脱敏、secret-check 为我**独立复跑**的真命令 + 退出码。
3. 远端 push 状态按本地远端跟踪引用判定（禁联网未做 `ls-remote`）。
4. 本卡不碰生产代码、不 bump、不发版、不 push、不联网业务。
