# 竞品 site/db 补齐实测独立验收（G-09 · task-375 · 非 site-db-r59）

> 日期：2026-11-29（Asia/Shanghai）｜角色：独立 verifier（G-09，implementer ≠ verifier）
> 受验对象：commit `1e228d5`（`[agent:site-db-r59] docs(verify): 补齐竞品 site/db 写操作对比——BT :lnmp + 1Panel 容器内装依赖均建站建库成功`），单文件 `[competitor-site-db-r59.md](competitor-site-db-r59.md)`，299 行。
> 复核性质：**只读复核 + 原始数字自洽核对 + 清理回读 + 前轮原文/镜像元数据交叉核对**。未 pull / 未装 / 未跑容器 / 未联网业务 / 未碰 8787、`.kore-local-*`、宿主；唯一写域＝本报告。
> **总评：PASS**。核心判据全过；另有 3 项**非阻断保留意见**（§6），其中 1 项建议追加措辞更正。
> **两家成功真实性判定**：
> - **BT 建站/建库：采信（文档证据级成立）**——镜像 digest 精确匹配、前轮 `:latest` 缺组件原文可对照、建站四重回读 / 建库三重回读数字自洽，未见成功造假证据。
> - **1Panel 建站/建库：采信（文档证据级成立）**——安装版本/checksum 与前轮一致、apt + 官方商店装依赖路径自洽、首轮 500 如实记录、最终 CODE200/total=2/HTTP 200/MySQL 回读数字自洽，未见成功造假证据。
> - 因任务纪律**禁止复跑容器**，以上真实性为「受验原文 + 环境回读 + 交叉旁证」级，不等同于容器级复跑；此边界在 §7 明示。

---

## 0. 复核方法与边界

本轮只执行只读命令：`git show/log/diff/status/rev-parse`、`docker images/ps/network/volume/image inspect`（仅元数据，不创建也不启动容器）、`ss -ltn`、`curl 8787/-/healthz`、`ls/find/grep`、`make secret-check`。未执行 `docker pull/run/exec/rm`、未 `apt`、未联网业务、未改任何运行态文件。

交叉依据：受验报告 + round54 `competitor-bt-live.md` / round55 `competitor-1panel-live.md` / round56 `competitor-bt-write.md`、`competitor-1p-write.md` 及其独立验收报告 + 当前 Docker 镜像元数据 + 当前 Git/端口/清理状态。

---

## 1. 受验对象与 Git 合规（⑤）

| 核查项 | 受验声明 | 独立回读 | 判定 |
| --- | --- | --- | --- |
| 提交存在 | `1e228d5` | `git show -s` 命中完整 sha `1e228d544b20046c8477917a92dfd43bd7587744` | ✅ |
| 单文件 | 仅 `competitor-site-db-r59.md` | `git show --name-only --pretty=format:` 只输出该一条；`--stat` = 1 file changed, 299 insertions(+) | ✅ |
| 行数 | 299 行 | `git show 1e228d5:... | wc -l` = **299**；`--numstat` = `299 0` | ✅ |
| DCO | `-s` 签名 | commit message 末尾 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`，计数 = 1 | ✅ |
| 未 push | origin/main 领先 1 | `git rev-list --count origin/main..1e228d5` = **1**；`git log --oneline origin/main..1e228d5` 只有该提交 | ✅ |
| 提交归属 | `[agent:site-db-r59]` | 提交首行含该前缀；author/committer 同一人，日期 `2026-11-29 16:06:31 +0800` | ✅ |
| 他人 dirty 原样 | 未夹带他人改动 | 提交 diff 只含 1 文件；当前 `git status` 仍有 `M scripts/usability-pending.txt` 与既有 untracked（`.gocache-*` / `data/` / `dist/` / 其他 verify 文件），均未进入该提交 | ✅ |
| 工作区一致 | 报告即提交内容 | `git status --porcelain .agents/verify/competitor-site-db-r59.md` 空；blob `274a4cab...` | ✅ |

结论：**⑤ Git 合规 PASS**。受验提交精确、单文件、299 行、DCO、未 push、未夹带他人改动。

---

## 2. 收尾清理回读（④）

| 核查项 | 受验声明 | 独立回读（本轮实测） | 判定 |
| --- | --- | --- | --- |
| BT/1Panel 容器 | 已删 | `docker ps -a --filter name=r59` →（空）；`docker ps -a --format '{{.Names}}' | grep -i r59` →（none） | ✅ |
| 网络 | 已删 | `docker network ls --filter name=r59` →（空）；全量 grep r59 →（none） | ✅ |
| 卷 | 已删 | `docker volume ls --filter name=r59` →（空）；全量 grep r59 →（none） | ✅ |
| 临时目录 | 已删 | 两个可能落点均 `No such file or directory`：`<kore-pl>/.site-db-r59`、`<kore>/.site-db-r59` | ✅ |
| exclude 标记 | 已删 | `grep -n 'site-db-r59' kore/.git/info/exclude` → RC=1（无命中） | ✅ |
| harness/凭据 | 全删 | `find <kore-pl> -maxdepth 3 \( -name cred -o -name bt-flow.py -o -name login3.py -o -name install4.py -o -name jar.json -o -name 'captcha-*.png' \)` → 空；全工作区仅剩报告文件命中 `r59` 名称 | ✅ |
| 18893/18894 | FREE | `ss -ltn` 计数：**18893=0 / 18894=0** | ✅ |
| 8787 主实例 | 未受影响 | `ss -ltn` 计数 8787=1；`curl http://127.0.0.1:8787/-/healthz` → **200** | ✅ |
| secret-check | EXIT=0，0 FAIL，1 既有 WARN | `make secret-check` → **0 FAIL / 37 处匹配 / 1 WARN，EXIT=0**；WARN 为既有 `backup-download-verification.md:125` 正则片段，与本轮无关 | ✅ |
| 持久镜像保留 | lnmp / jrei 未 rmi | `docker images` 见 `btpanel/baota:lnmp`、`btpanel/baota:latest`、`jrei/systemd-ubuntu:24.04`，均仍在 | ✅ |

结论：**④ 清理回读 PASS**，无容器/网络/卷/临时目录/exclude/harness/凭据残留，端口与主实例状态与报告一致。

---

## 3. BT 侧：数字自洽 + 根因纠正（①）

### 3.1 镜像、解锁与 UA

| 声明 | 独立核对 | 判定 |
| --- | --- | --- |
| `btpanel/baota:lnmp`，ID `ba30ddc7`，4.22GB，digest `...807a20f` | `docker image inspect` 精确返回 `Id=sha256:ba30ddc70065a5e1a97f4af88f8fec8478d3514b5095155ce5fa0fdbb807a20f`；`docker images` Size = **4.22GB**；`Metadata.LastTagTime=2026-11-29T06:51:04Z`（=14:51 CST，早于 16:06 提交，符合“本轮新 pull”） | ✅ |
| `:latest` 为旧轮误用 tag | 现网 `latest` = `12d72112dd60` / 2.56GB，与 round54/56 原文一致；round56 原文实测 `ls /www/server/` 无 nginx/apache/lsws、`ls /www/server/mysql` → No such file；本轮 `lnmp` 的 `ls /www/server/` 见 `mysql nginx panel php phpmyadmin` | ✅ 根因纠正有前轮原文 + 镜像元数据双支撑 |
| 官方 `bt 5` 重置，用户名 `btpanel`，口令 stdin/0600 | 与 round56 同路径原文一致（官方输出 `|-用户名: btpanel`）；受验报告给出 `BT5_EXIT=0`、`0.132129285s`、`[REDACTED]`，无明文口令 | ✅（容器级未复跑，见 §7） |
| 默认 UA 404 / 浏览器 UA 200 5967B | 与 round54 的 UA 门观测（非浏览器 UA 404 / 浏览器 UA 取首屏）方向一致；报告给出 `LOGIN_PAGE_HTTP=200 BYTES=5967` | ✅ |

### 3.2 建站/建库写操作数字

| 动作 | 受验原文关键数字 | 回读证据 | 自洽性 |
| --- | --- | --- | --- |
| 建站点 | `POST /site` HTTP 200 / `ELAPSED=0.285871s` / `siteStatus:true` / `siteId:2` | nginx vhost `r59site2.example.conf`（1788B）；`/www/wwwroot/r59-data/r59site2.example/` 含 `index.html`；`Host` 访问 HTTP **200 / 917B**；panel SQLite `sites` 表见 id=1 `r59-test.example`、id=2 `r59site2.example`（status=1） | ✅ 四重回读齐备 |
| 建数据库 | `POST /database` HTTP 200 / `ELAPSED=0.112444s` / `{"status":true,"msg":"添加成功"}` | `GetDatabasesList`（`0.048068s`）见 `r59db2`、`r59db3`；MySQL 直连 `SHOW DATABASES LIKE 'r59%'` 见 `r59test/r59db2/r59db3`，用户 `r59user/r59user2/r59user3`（均 localhost） | ✅ 三重回读齐备 |

说明：报告 §3.6 如实指出 BT 的 `POST /site {action:list}` 返回安全扫描缓存而非站点清单，未伪造 API 列表回读；以 AddSite 返回 + vhost + HTTP + SQLite 四重证据为准。该诚实边界成立。

### 3.3 根因纠正核对

- 前轮原文（round56 `competitor-bt-write.md`）明确：`:latest`（2.56GB）下 `ls /www/server/` 无 nginx/apache/lsws，故 AddSite 返回“未安装任意 Web 服务”；`ls /www/server/mysql` No such file，故 AddDatabase 连接拒绝（111）。两项均标 BLOCKED，且声明“不是 BT 不能建站/建库的功能结论”。
- 本轮改用官方 `:lnmp`（4.22GB，digest 精确匹配）后 `/www/server/` 自带 `nginx` + `mysql`，建站/建库成功。**「latest 才是 round54/57 缺组件误用 tag、lnmp 自带完整栈」这一纠正与两轮原文、镜像大小/内容方向一致，非臆断。**
- 低风险保留：报告 §1.1 把“MySQL 首启未初始化”归因于“本轮 bind mount 覆盖导致 init 脚本首轮跳过 mysqld”；bind mount 实际落在 `/www/wwwroot/r59-data`，与 `/www/server/data` 无直接路径覆盖关系。该**因果句**未独立复核（需读镜像 entrypoint 或跑容器），但不影响“手动执行 `/init_mysql.sh` 后建库成功”的事实记录；列为 §6 低风险项。

结论：**① BT 数字自洽 PASS；根因纠正成立**。

---

## 4. 1Panel 侧：数字自洽 + 新发现（②）

### 4.1 安装与 apt

| 声明 | 独立核对 | 判定 |
| --- | --- | --- |
| `install.sh v1.10.34-lts`，包 sha256 `c22b1daf...a63c` | 与 round56 原文 checksum 逐字一致；报告容器内 `sha256sum` 亦为该值 | ✅ 跨轮一致 |
| 安装 `CHILD_EXIT=0`，`INSTALL_WALL=3.19s`，`1panel active`，入口 301 | 报告给出 `systemctl is-active 1panel → active`、`/r59entr/ → 301`、登录 `CODE=200`；安装耗时为单次计时，未与 round56 的 157s（含 curl/docker 首次依赖准备）横比 | ✅（3.19s 未解释，列 §6 低风险） |
| apt dry-run 红线 | 原文：`0 upgraded, 60 newly installed, 0 to remove and 18 not upgraded`；`grep -c '^Remv '` = **0**；Inst nginx 1.24.0 / mariadb-server 10.11.14 | ✅ 0 卸载，红线成立；`0 Breaks` 未单独列出，见 §6 |
| apt 真装 + tesseract | `APT_INSTALL_EXIT=0` / `88.002992239s`；MariaDB `10.11.14-MariaDB`；tesseract dry-run `0 upgraded / 39 newly installed / 0 to remove` | ✅ |
| 首轮 site/db 500 如实记录 | `POST /api/v1/websites` `CODE=500 record not found` `0.009123s`；`POST /api/v1/databases` 同错 `0.006348s`；`websites/search total=0` | ✅ 与 round56 原文同错、同因（apt 包不被 1Panel 纳管） |

### 4.2 官方商店装依赖与最终成功

- MySQL：`GET /api/v1/apps/detail/250/8.0.46/app` → `data.id=2082`；`POST /apps/install {appDetailId:2082, name:r59mysql2}` → `data.id=2`（0.012s，异步受理）。首次嵌套容器 overlay 失败 → 容器内 docker 改 `vfs` → 重装 `r59mysql2` → Running（`r59-mysql2` Up，127.0.0.1:3307→3306）。如实记录。
- OpenResty：本地 `app_details` 版本 `1.21.4.3-3-3-focal`，`id=65`；`POST /apps/install {appDetailId:65, name:r59openresty, PANEL_APP_PORT_HTTP:'80'}` → `data.id=3`；首次 80 被 apt nginx 占用 → 容器内 `systemctl stop nginx`；默认 conf 的 `listen  ssl http2;` 空 host 导致 restart loop → 容器内删除坏行后 restart Up。均为容器内环境修法，报告逐条标注，未冒充产品结论。

| 最终动作 | 受验原文关键数字 | 回读证据 | 自洽性 |
| --- | --- | --- | --- |
| 建站点 | `POST /api/v1/websites` HTTP 200 / `WALL=0.254226s` / `CODE=200` | `search` `WALL=0.001420s` / `total=2`：id=2 `r59site2.example.com`（static / Running / sitePath .../r59site2）、id=1 `r59site1.example.com`；`Host` 访问 HTTP **200 / 707B**；`find .../r59site2` 见 `index/index.html` | ✅ |
| 建数据库 | `POST /api/v1/databases` HTTP 200 / `WALL=0.189857s` / `CODE=200` | `search` `WALL=0.000934s` / `total=2`：id=2 `r59pdb2`（from=local / mysqlName=r59mysql2 / username=r59puser2）、id=1 `r59pdb_r59mysql2`；MySQL 直连见库 `r59pdb2`、`r59pdb_r59mysql2`，用户 `r59puser/r59puser2`（%） | ✅ |

补充：db 首次成功为 `0.184240s`（`r59pdb_r59mysql2`），最终干净一次为 `0.189857s`（`r59pdb2`）；site 首次成功 id=1 的创建明细未在报告展示，最终干净一次 id=2 的计时与回读完整。两者与“最终 total=2”一致，未发现数字冲突。

### 4.3 “用户名/验证码明文，仅口令加密”新发现

受验报告引官方 `login-form-48K7tC3V.js` 原文 `{name:s.name, password:Z(s.password), captcha:s.captcha, captchaID:C.captchaID, authMethod:'session'}`，得出“用户名与验证码明文、仅口令加密”。该结论具体、可证伪，且能解释登录 `CODE=200` 的字段构造。

**保留意见（非阻断）**：同句括注“round56/round57 曾把用户名也加密”**缺乏留档支撑**——round56 留档报告 `[competitor-1p-write.md](competitor-1p-write.md)` 明确列登录字段 `name/password/authMethod/language/captcha/captchaID`，并只称“口令走客户端 RSA+AES-CBC 加密”；仓库当前树与全历史均无 round57 文档（`git log --all -S'round57'` 仅命中本受验提交）。因此**更准确的口径是“本轮以官方 JS 原文为准，用户名/验证码明文、仅口令加密”，不应宣称前轮曾加密用户名**。建议追加一条措辞更正（删括注或改引真实前轮工件）；不影响本轮 site/db 成功结论。

结论：**② 1Panel 数字自洽 PASS；新发现主体成立，括注需更正**。

---

## 5. 口径诚实（③）

| 口径要求 | 受验报告落点 | 判定 |
| --- | --- | --- |
| 容器依赖差异 ≠ 功能有无结论 | §3.1 明写“安装前状态差异，不是产品功能有无的结论，不构成某家全面超越另一家” | ✅ |
| kore 不同动作/不同日不横比 | §3.2 明写“kore round54（2026-11-28）与本轮两家环境/动作不同，耗时（BT 0.286/0.112s、1Panel 0.254/0.190s）不与 kore 或彼此横向比较” | ✅ |
| 不作超越断言 | 全文无“全面超越/更强/排名”结论；BLOCKED→成功只归因依赖补齐 | ✅ |
| 官方数字声明级不混排 | §3.4 明写墙钟/CODE/JSON 全为一手实测，不与厂商 benchmark 混排 | ✅ |
| 环境修法如实 | vfs / 停 apt nginx / 删坏 listen 行 / vision 非 100% / 首轮 500 均逐条记录 | ✅ |
| 凭据边界 | 全文口令 `[REDACTED]`；`make secret-check` EXIT=0（1 既有 WARN） | ✅ |

结论：**③ 口径诚实 PASS**（除 §4.3 括注一项需更正）。

---

## 6. 保留意见（非阻断，按优先级）

1. **【建议更正】1Panel“round56/round57 曾把用户名也加密”括注无留档支撑**：round56 报告只列 `name` 字段且只称口令加密；无 round57 工件。新发现本身（官方 JS 原文：用户名/验证码明文、仅口令加密）成立，建议删去该括注或改引真实前轮工件，避免“纠正”对象失实。
2. **【证据缺口】apt `0 Breaks` 未单独落原文**：报告只给 `0 upgraded / 60 newly installed / 0 to remove / 18 not upgraded` 与 `Remv=0`；未贴 `Breaks:` 行计数，且 `apt-sim.txt` 已随临时目录删除，无法再读全文。`0 to remove` 已足以证明“无意外卸载”红线，但任务卡点名的 `0 Breaks` 属推断而非原文直读；建议下次补 `grep -c '^Breaks'`。
3. **【低风险】其他未独立复核的细节**：① BT MySQL 首启未初始化的“bind mount 覆盖”因果句（路径不直接相关，需读 entrypoint/跑容器）；② 1Panel `INSTALL_WALL=3.19s` 与 round56 `157.248s`（含首次 curl/docker 依赖准备）差异未解释；③ 1Panel site id=1（`r59site1`）创建明细未展示，只展示最终 id=2。三者均不影响核心“两家建站/建库成功”的证据链，列为记录级保留。

---

## 7. 判定

- **总评：PASS**。
- **BT 建站/建库真实性：采信（文档证据级成立）**——`:lnmp` digest 精确匹配 `ba30ddc7...807a20f`、4.22GB、LastTagTime 14:51 CST；与 round54/56 `:latest` 缺 nginx/mysql 原文形成闭合对照；建站四重 / 建库三重回读数字自洽。
- **1Panel 建站/建库真实性：采信（文档证据级成立）**——v1.10.34-lts + checksum 与前轮逐字一致；apt 0 卸载 + 官方商店 MySQL 2082 / OpenResty 65 路径自洽；首轮 500 如实记录，最终 site/db CODE200 + total=2 + HTTP 200 + MySQL 回读数字自洽。
- **未命中 BLOCKED 条件**：未发现数字自相矛盾、成功造假、清理残留或越界触碰宿主/8787/`.kore-local-*` 的证据；`git 1e228d5` 精确单文件 299 行 + DCO + ahead 1 + 他人 dirty 未夹带。
- **复核边界（必须明示）**：按任务纪律未复跑容器，故“真实性”为**受验原文 + 清理/端口/镜像元数据回读 + 前轮原文交叉核对**级，不等同于容器级复跑；§6 第 1 项建议由原 owner 追加措辞更正，其余两项为记录级证据缺口。
