# 易用性走查 r70 · 当前版本小白视角真实浏览器演练

> 日期：2026-11-30 ｜ 执行：worker `usability-walk`（team task-402 rev2）｜ 写域：仅本报告 + `screenshots/usability-r70-*.png`
> 基线 commit：`f8d4dff4f6b6afe0fd3a9e24e9d1cf506cf3fa6a`（main）｜ 二进制：本仓 `bin/kored` v0.1.9
> 判据：G-33 A1–A7 + 产品易用性四原则；与 `hands-on-r51.md` 旧账逐项区分。

---

## 0. 结论先行

**本次新发现 2 个可复现、用户可见的卡点**（均为 WARN 级易用性缺口，非阻断 BUG）：

| # | 卡点 | 位置 | 判据 | 是否旧账 |
| --- | --- | --- | --- | --- |
| N1 | 「每天备份站点」预设填入宿主路径 `/var/www`、`/var/backups`，与 Kore 默认站点目录不符，小白点一下就建好一条注定不干活的定时任务 | `web/tasks.js:34-36` | 原则①预设优先 / A4 | **新**（r51 只记过「备份插件预设 `/var/www`」，未记计划任务预设；见 §5） |
| N2 | 「新建文件」失败时把后端原始错误码 `E_INTERNAL` 与英文 `read-only file system` 直接弹给用户 | `web/files.js:81-84`、`web/files.js:159-162` | A3/A4（内部术语外泄） | **新路径**（根默认 `/` 是 r51 §2.4 旧账，本轮在「新建文件」这条具体路径上复现原文泄露，给具体修法） |

**逐项判定**：任务 1 登录/onboarding **OK（含多处正面证据）**；任务 2 建站 **OK（未生效态提示清晰，P1 复验通过）**；任务 3 建定时任务 **卡点 N1**、建库 **NOT VERIFIED（隔离无 DB 服务，如实标）**；任务 4 插件启用+核心动作 **OK（启用态已验证）/ 卡点 N2（文件核心动作原文泄露）**；任务 5 监控空态 **NOT VERIFIED（已启用插件直接有数据，空态未能触发；代码层面存在）**；任务 6 手机视口 **OK（无横向溢出，导航折叠，页内可滚）**。

**已修项复验**：r51 的 P2-1（非 TTY 首次凭据）、P2-3（验证码挑战挡正确口令）、P2-4（站点默认 `/var/www` + 只读）、P2-6（监控导航指向不存在的「插件」页）**本轮均确认已修复**；其余旧账见 §5。

**诚实边界**：隔离实例 ≠ 生产；文件/站点写入被我刻意限制在 `.tmp-r70/`（nginx_mode=off、隔离 conf.d、假 crontab），因此「站点真实可被浏览器访问」「定时任务真实执行」「DB 真实建库」均**未验证**且不作断言；「小白视角」是有限的脚本模拟，不是真实用户研究；**不作任何「超越竞品」断言**（竞品对照另计）。

---

## 1. 隔离环境与纪律（先交代再上证据）

| 项 | 值 |
| --- | --- |
| 隔离目录 | `<kore>/.tmp-r70/`（独立 config / state / run / log / 插件数据），已加 `.git/info/exclude` 标记，技能结束后删除 + 回读 |
| 端口 | `18992`（全程未碰 `8787`；收尾复核 `curl 127.0.0.1:8787/-/healthz` = 200 未受影响） |
| 配置 | `.tmp-r70/config/config.yaml` 0600；state/log/index 全落隔离目录 |
| 凭据 | 首启非 TTY 生成 `.tmp-r70/state/initial-admin-credential`（0600，两行 username/password），浏览器脚本进程内读取，**未进 argv、未进本报告、未进 commit** |
| 浏览器 | playwright-core 1.65.1 + `chrome-headless-shell`（路径参 `.agents/verify/site-connect-container-live.md:39`），headless，`--no-sandbox`；桌面 1440×900 + 手机 390×844 两套 context |
| 宿主保护 | `KORE_NGINX_MODE=off` + `KORE_HOST_CONF_DIR=<iso>/site-conf`（0777）让 site 插件只写隔离目录；假 `crontab`（PATH 前置 `.tmp-r70/cronfake`）让 cron 插件只写隔离 state，备份落 `<iso>/cronfake/cron-backup/`，**全程未写宿主 /etc 与宿主 crontab** |
| 缓存 | 未重新编译，直接用现有 `bin/kored`；无 GOCACHE/GOMODCACHE 写入 |

---

## 2. 逐项走查（操作序列 + 截图 + 文案原文 + 判定）

### 任务 1 · 首次登录 + onboarding —— 判定：OK（正面证据集中）

1. 浏览器 `GET http://127.0.0.1:18992/` → 200，`<title>` 原文 `Kore · 控制台`。
   截图：`screenshots/usability-r70-login-initial.png`（1440×900）。
   首屏文案原文：账号框预填 `admin`，旁挂徽标 `已自动检测`，帮助 `本机管理员账号，已为你填好，一般不用改`；密码帮助 `安装时生成的管理员密码，输入后点「登录」`；页脚 `密码连续输错后会要求验证码并逐步延长等待时间；密码只在本机校验，不会发送出去。`。
   **判定：OK（原则②自动发现）**——账号自动填好并标注，口令来源讲清楚。

2. 只填错误密码 → 点「登录」。截图：`usability-r70-login-captcha.png`（1440×900，已实读）。
   文案原文：红框错误 `密码错误，请输入右侧验证码`；验证码区自动展开，橙框提示 `为确认是您本人操作，请先填写下方图片验证码，再点「登录」。`；验证码帮助 `请输入右侧图片里的字符；看不清可点图片或「换一张」` 与 `不方便看图？图片标题里有同样的加法题，可直接算答案`；图片 `<img title>` 示例 `也可以计算：3 + 7 = ?`。
   **判定：OK（A3 + 原则④）**——错误提示是白话、给了「怎么办」；还提供图片标题口算这条无障碍旁路（r51 P2-3 已修，本轮复验通过）。

3. 空验证码再提交 → 文案原文 `请输入密码`（浏览器 `required` 先触发）。**判定：OK（本地必填校验，无异常）**。

4. 用 0600 凭据文件里的口令 + 由图片 title 算出的验证码答案登录 → 进入 5 步 onboarding。截图：`usability-r70-onboarding.png`（1440×900）。
   文案原文：面板 `欢迎使用 Kore / 跟着这 5 件事走一遍，就能找到常用的功能。`；步骤 `去看看`、`去挑一套`、`换一种外观`、`看看全部按键`、`去建一个站点`；出口 `以后再看`、`知道了`。点 `以后再看` + `知道了` 关闭。
   **判定：OK（原则③步骤少、有跳过）**。

5. 关闭后进入概览。截图：`usability-r70-dashboard.png`（1440×900）。
   文案原文：一级导航 10 项 `概览 / 网站 / 数据库 / 文件管理 / 软件商店 / 监控 / 计划任务 / 安全 / 终端 / 设置`；横幅 `建议修改初始口令 / 当前口令是安装时生成的初始口令。建议现在改一个只有你知道的口令；不改也能正常使用全部功能。` 带 `去修改` / `以后再说`；快捷入口 `新建网站` / `查日志` / `打开终端`。
   **判定：OK（A6 一级菜单恰 10、商店与插件管理同页不并存；A1 登录写操作零参数 in-process 真跑通）**。

6. 第二个全新浏览器 context 复用会话再开首页 → onboarding 不再出现，证明跳过状态持久化。**判定：OK（正面证据）**。

---

### 任务 2 · 建一个站点 —— 判定：OK（P1 已修项复验通过）

1. 点一级导航「网站」→ `#/sites`。因未装 site 插件，页面给出空态卡 `还差一步：装好「站点」插件就能建站` + `一键安装站点插件` 按钮（r51 以来的 A5 空态 + 跳转按钮，正面对比）。

2. 经浏览器上下文 `POST /api/v1/store/install`（离线 `package_path`，不联网）装 site 0.9.0 并按 r51 P1-2 的既定语义手动 `POST /api/v1/plugins/site/enable` → 成功；本轮所有插件均如此安装启用。**判定：API 安装不自动启用属既定契约，非本轮新缺陷（见 §5）**。

3. 点「一键建站」进入向导。截图：`usability-r70-site-wizard.png`（1440×1049）。
   文案原文：副标题 `填域名一次提交即可建站：目录自动推断并可选自动创建；SSL 与伪静态收在高级选项，点域名继续管理。`；域名占位 `demo.kore.test`，帮助 `只填这一项就能建站；目录、SSL 与伪静态都有默认值或可稍后再配。`；站点目录帮助 `按后端默认根自动推断；要放别处就直接改。没改过时不会把目录提交给后端，装在哪里由后端决定。`；勾选 `同时创建站点目录并放一个默认首页（推荐，开箱就能访问）`；折叠区 `高级选项（SSL / 伪静态 / PHP，默认不用填）`；提交键 `一键创建站点`。
   **判定：OK（原则①②③）**——只需填域名一个字段，环境细节（root / SSL / 伪静态）全部收进「高级选项」或自动检测；r51 P2-4 的 `autoRoot='/var/www/'+domain` 已改成后端默认相对目录（本轮 root 自动填成隔离目录下 `.../.tmp-r70/state/plugin-data/site/sites/demo.r70.test`），**复验确认已修**。

4. 只填域名 `demo.r70.test`，点 `一键创建站点`。因隔离刻意设 nginx_mode=off（无 nginx），得到「保存但未生效」态。截图：`usability-r70-site-not-applied.png`（1440×906，已实读）。
   文案原文：卡片标题 `配置已保存 · 未生效 · demo.r70.test`，右侧 `已写入 vhost，但本机没有 nginx 加载它`；红字 `配置已保存，但本机没有可用的 nginx，尚未生效：安装并启动 nginx 后重新建站即可生效（也可以在「连接配置」里连接已检测到的 nginx 容器）。`；给出配置片段路径；按钮 `复制安装命令` / `连接已检测容器` / `仅保存配置` / `管理这个站点` / `打开连接配置` / `再建一个站点`；解释 `为什么不能直接打开：本机没有 nginx 在监听，浏览器一定打不开。装好并启动 nginx 后点「刷新」（或重新建站），配置才会真正生效；已有 nginx 容器时点「连接已检测容器」会写入容器模式并重新检测。`；安装命令 `sudo apt-get update && sudo apt-get install -y nginx`；站点列表该域名显示 `vhost 存在` + `未检测（未配置 nginx）`。`site.list` 返回 `applied=false, nginx_mode=off, test_skipped/reload_skipped=true`。
   **判定：OK（原则④/A5）**——没有把未生效伪称"建好"，明确讲清"为什么打不开"并给三个下一步按钮；r51 P2-7 的「在浏览器打开」失效 CTA 已不再出现在未生效态，**复验确认已修**。
   **边界**：本隔离无 nginx，未验证"装好 nginx 后真能访问"，不作断言。全程零 pageerror。

---

### 任务 3 · 建定时任务 + 建数据库

#### 3a. 建定时任务 —— 判定：卡点 N1（新）

1. 点一级导航「计划任务」→ `#/tasks`。截图：`usability-r70-task-empty.png`（1440×4075）。
   文案原文：空态 `还没有任何定时任务：点「用预设创建第一个任务」即可建好第一条` + `下一步：点「用预设创建第一个任务」会把「每日备份站点」的时间和命令自动填好，检查后点「新增任务」就建好了——共 2 步，不用先想清楚 cron 语法。`；四个预设卡 `每日备份站点` / `每小时健康检查` / `每周清理日志` / `每月证书检查`；按钮 `用预设创建第一个任务` / `手动填写` / `重试` / `去软件商店看看`。
   **判定：OK（A5 空态 + 下一步按钮、原则①③共 2 步）**。

2. 点预设 `每日备份站点`。截图：`usability-r70-task-preset.png`（1440×4075）。
   文案原文：状态条 `已填入「每日备份站点」：每天 03:00 打包 /var/www 到 /var/backups（需按实际路径调整）。检查后点「新增任务」即可（共 2 步）`；频率 `0 3 * * *`，备注 `每日备份站点`，**命令被填成 `tar czf /var/backups/site-$(date +%F).tar.gz /var/www`**。
3. 不改任何字段直接点 `新增任务` → 提示 `计划任务已刷新`，列表 `共 1 条`，任务真的写入（隔离假 crontab，备份落 `<iso>/cronfake/cron-backup/`）。内核 scheduler 另有 2 条内置任务。**未点「立即执行」**（诚实边界：不执行指向宿主路径的 shell）。
   **判定：卡点 N1**——小白照提示"检查后点新增"就建好了，但预设命令指向的 `/var/www`、`/var/backups` 在本产品默认布局里并不存在（本轮建站实际落在 `<隔离>/sites/<域名>`），任务到点会静默失败或空打包；虽然状态条括号里写了"需按实际路径调整"，但 `why` 字段仍把它描述成开箱可用，且没有任何"改路径"的引导按钮或高亮。
   - **file:line**：`web/tasks.js:34-36`（`command: 'tar czf /var/backups/site-$(date +%F).tar.gz /var/www'`，`why: '每天 03:00 打包 /var/www 到 /var/backups'`）。
   - **具体修法**：预设填入前读取已装站点根路径，命令改为相对 Kore 数据目录（如`<data>/sites`），或在命令输入框旁常驻一条醒目 `请先把这里的 /var/www 改成你的实际站点目录` 并把该字段标红为"必改"。

#### 3b. 建数据库 —— 判定：NOT VERIFIED（如实标，不伪造）

1. 点一级导航「数据库」→ `#/db`。截图：`usability-r70-db-notfound.png`（1440×900）。
   文案原文：检测区 `自动检测不可用` / `未能完成自动检测` / `原因：E_NOTFOUND：插件 discover 未安装。可以手动填写连接信息，或点“重新检测”。`；空态 `还没有数据库连接` / `未检测到本机 MySQL/MariaDB。安装后刷新本页会自动识别：Debian/Ubuntu 用 sudo apt install mariadb-server，RHEL 用 sudo dnf install mariadb-server。` 带 `手动配置` / `重新检测` / `已有环境变量配置？`。
   **判定：NOT VERIFIED（原因）**——db-mysql 0.5.3 / db-postgres 0.6.0 插件已装并启用，但隔离实例不提供真实 DB 服务、discover 插件未装；建库必须连真实数据库，本轮**没有**建任何库，不伪造成功。空态本身给了"装什么 + 怎么装 + 手动配置"的下一步，**A5 文案层面 OK**。
   - 顺带记录（非卡点）：`E_NOTFOUND` 错误码与中英混排引号 `“重新检测”` 出现在用户可见文案，属轻微内部术语泄漏，量级不足以单列卡点。

---

### 任务 4 · 插件商店启用 + 核心动作

1. 点一级导航「软件商店」→ 切到「插件管理」tab。截图：`usability-r70-store-plugins.png`（1440×1006）。
   文案原文：`已启用 7 · 运行中 3 · 空闲 4 · 已停用 0 · 共 7 个已安装，0 个可升级`；表头 `插件 / 版本 / 最新版本 / 深度 / 运行方式 / 状态 / 操作`；每行深度列显示 `生产级` / `基础级`，状态 `运行中` / `空闲`，操作 `停用` / `详情`。
   **判定：OK（A6 商店与插件管理同页两 tab，不并存为两个一级菜单；G-20 深度等级对用户可见）**。7 个插件均已启用，页面只提供"停用"开关，因此"启用"动作在安装流程里已由 `POST /plugins/<id>/enable` 真跑验证（见 §1），非伪造。

2. 点一级导航「文件管理」→ `#/files`，打开 file 0.3.7 的核心动作。截图：`usability-r70-files-root.png`（1440×2120，已实读）。
   首屏 `共 23 项 · /`，列出 `boot/ cdrom/ dev/ etc/ home/ … swapfile`，右侧预览空态 `点击左侧文件预览内容；目录请点击进入。`
   **判定：卡点（旧账复验，未修；不计入新卡点数）**——默认根是整机 `/`（`kore-plugin-file/internal/fileop/root.go:15` `const DefaultRoot = "/"`），与"管理自己站点文件"的小白心智不符，r51 §2.4 已记录，本轮原样复现。

3. 点「新建」→「新建文件」→ 弹窗 `新建文件` / `名称（相对当前路径 /）`，填 `r70-note.txt` → 点「确定」。截图：`usability-r70-files-newfile-error.png`（1440×2120，已实读）。
   文案原文（红字原文）：`E_INTERNAL：文件系统操作失败（open）: read-only file system；请检查磁盘剩余空间与目标路径的访问权限，必要时以有权限的用户运行`。
   **判定：卡点 N2（新路径）**——后端错误码 `E_INTERNAL` 与英文 `read-only file system` 原样弹给小白（A4 内部术语外泄），虽尾部有泛化建议，但没告诉用户"换到一个可写目录再试"这条真正可操作的下一步。此为本轮在「新建文件」具体路径上第一次实测到，给具体修法：
   - **file:line**：`web/files.js:81-84`（`errText` 直接拼接 `err.message + err.detail`）与 `web/files.js:159-162`（`file.write` 失败回调 `msg.textContent = errText(err)`）。
   - **具体修法**：在 file 插件/前端把 `E_INTERNAL … read-only file system` 归一成白话 `这个位置不能写文件，请点到 home 或你的站点目录再试`；内部错误码只进日志不进 `msg.textContent`。
   - **诚实标注**：根默认 `/` 是 r51 §2.4 旧账；本条新在"错误文案在该路径上的原文泄露 + 具体 file:line 修法"，故计入新卡点，但明确其同源。

4. 补充：核心动作 `file.read` 预览路径本轮**未走到成功态**（第 3 步建文件失败，无文件可点）；file.list 用 `{path: '/'}` 直接调 API 返回 400 `E_INVALID 路径必须是根目录内的相对路径`（这是我探针参数写错，非 UI 缺陷，如实记录，不计卡点）。

---

### 任务 5 · 监控页空态 —— 判定：NOT VERIFIED（代码存在，本轮未触发）

1. 装并启用 monitor 0.6.0 后点一级导航「监控」→ `#/monitor`。截图：`usability-r70-monitor-live.png`（1440×3553）。
   实测页面**有数据**：`系统监控 / 数据来源：monitor 插件 · Linux 系统文件 / 最后更新 …`、CPU `9.7 %`、内存 `36.4%`、阈值告警 `全部正常`，历史曲线 `范围 today：原始 2 点 → 显示 2 桶（末值）· 间隔 60s · 后端保留 60 点（重启接续）· 悬停/点按读数 · 无动画`。
   **判定：NOT VERIFIED（原因）**——插件已启用就直接采到宿主系统数据，本轮未能走真实路径触发"无数据空态"，故不对空态可用性下结论，不伪造。
2. 代码层面核对（非浏览器证据，仅说明存在）：`web/monitor.js:860-883` 定义了 `.mon-empty-state`，标题 `监控数据还在收集中` / `这个时间段没有采样点`，CTA `一键开启连续采样`，提示 `离线安装后，请先到「软件商店 → 插件管理」启用监控插件，再回来建采样任务；直接建任务会失败。`——**r51 P2-6 的旧文案（指向不存在的「插件」页）本轮确认为已修**：`软件商店 → 插件管理` 是真实存在的入口。阈值设置入口 `⚙ 阈值设置` 可见，阈值文案如 `CPU / 内存 / 磁盘均低于 90% / 90% / 90%；超过阈值时这里会出现告警与处理建议` 对小白可读。
3. 首轮曾见一次 console 500，定向复跑 **`{"bad":[]}` 未复现**，按诚实原则**已从结论剔除**，不作为卡点/缺陷上报。

---

### 任务 6 · 手机视口 390×844 —— 判定：OK

1. 新建 390×844 context，登录后依次打开「网站」「监控」「文件管理」。
   截图：`usability-r70-mobile-sites.png`（390×1732）、`usability-r70-monitor-live` 的移动对应 `usability-r70-mobile-monitor.png`（390×4570）。
2. 三页实测 `scrollWidth == clientWidth == 390`（**无横向溢出**），`pageErrors = []`。顶部一级导航折叠成 `概览 / 网站 / 数据库 / 文件管理 / 软件商店 / 更多`（5 项 + 更多抽屉），子页签（网站/运行环境/应用部署；监控/日志/进程/告警…）横向排列可横向滚动到，长页面可纵向滚动。
   **判定：OK（裁决41 / G-28 手机视口证据到位）**。
3. **诚实边界**：触摸目标 ≥44px 本轮只做了 DOM/视觉观察，**未量化逐按钮像素尺寸**，不作为 PASS 断言；仅确认未见明显过小到无法点击的控件、无横向溢出、无 JS 报错。

---

## 3. G-33 A1–A7 逐条核对

| 判据 | 本轮实测 | 结论 |
| --- | --- | --- |
| A1 写操作零参数 in-process 真跑 | 登录、"一键建站"（只填域名）、预设建任务均真跑成功；DB/站点真实生效受隔离依赖限制标 NOT VERIFIED | 通过（在可验证范围内） |
| A2 `info.json.presets` / 自动检测徽标 | 登录账号 `已自动检测`、站点 root 自动推断、计划任务 4 预设 | 通过 |
| A3 invalid 文案 ≥8 字含请/应/需/例/如 | 密码错误/验证码/建站未生效/任务预设均白话且给"怎么办" | 通过（N2 尾部有建议但原文前缀不白话，见卡点） |
| A4 用户字符串零内部术语 | 主流程基本白话；**N1** `/var/www` 预设、**N2** `E_INTERNAL`/英文错误码、DB `E_NOTFOUND` 属内部术语外泄 | **部分不通过（N1/N2）** |
| A5 视图空态 + 跳转 | 站点缺插件、任务空态、DB 空态、文件预览空态均有下一步按钮 | 通过 |
| A6 一级菜单 ≤10 且 store/plugins 不并存 | 恰 10 项；商店与插件管理同页 tab | 通过 |
| A7 主流程 ≤3 点击 | 建站 2 步（填域名→提交）、建任务 2 步（选预设→保存）、登录 1 步 | 通过 |

---

## 4. 正面证据（一次办成的，明确记下）

- 登录：账号自动填 + 口令错给白话验证码引导 + 口算旁路 → **一次登进**（§2 任务 1）。
- onboarding 5 步 + 跳过持久化 → 二次进入不再打扰（§2 任务 1.6）。
- 建站向导：只填域名一次提交即建出 vhost，未生效态**如实标注**并给三个下一步按钮（§2 任务 2，P1 复验）。
- 计划任务空态：预设一键填好频率/命令/备注，共 2 步建成（命令路径问题另计 N1）。
- 插件管理：7 插件启用/停用/详情状态一目了然，生产级/基础级对用户可见（§2 任务 4）。
- 手机视口：三页无横向溢出、无 JS 报错、导航折叠可用（§2 任务 6）。
- 监控导航文案、登录错误文案、站点默认目录三处 r51 旧账**本轮复验确已修**（§5）。

---

## 5. 与 hands-on-r51 旧账的区分

| r51 条目 | 本轮状态 |
| --- | --- |
| P1-1 备份页表头 TypeError (`web/backups.js:57/745`) | 已修（hands-p1-fix-verification.md），本轮未再涉及备份页 |
| P1-2 API 安装不自动启用 | 既定契约（UI 安装路径才自动启用）；本轮 API 安装后按契约手动 enable，非新缺陷 |
| P1-3 错误暴露内部 POST 路径 | 本轮 DB 页见 `E_NOTFOUND` 错误码（轻微同类），未复现 P1-3 原文，不重复报 |
| P2-1 非 TTY 首启凭据只给路径 | **已修复验**：本轮 stderr 含 `请用 cat … 读取，文件为两行…` 明确指引 |
| P2-3 验证码挑战挡正确口令 | **已修复验**：本轮错误变白话 + 图片验证码 + 口算旁路 |
| P2-4 站点默认 `/var/www` + 只读 / 需手动翻连接配置 | **已修复验**：向导 root 自动推断到后端默认目录；未生效态清晰；残留的宿主 conf.d/只读问题已由隔离规避，不再出现 |
| P2-5 `file.writeRange` 静默写 0 | 本轮未走到该路径，NOT VERIFIED，不重复报 |
| P2-6 监控空态文案指向不存在的「插件」页 | **已修复验**：现为 `软件商店 → 插件管理` |
| P2-7 建站成功「在浏览器打开」未解析域名打不开 | **已修复验**：未生效态不再出现该 CTA |
| r51 §2.4 文件根默认整机 `/` | 旧账，本轮原样复现；本轮新增的是"新建文件错误原文泄露"这一具体路径（N2），已标同源 |
| r51 §2.5 备份插件预设 `/var/www` 不存在 | 旧账（备份插件）；本轮 **N1** 是计划任务插件的另一处 `/var/www` 预设，前轮未记，单列 |

---

## 6. 门禁与收尾记录

- 报告落盘后跑 `make secret-check`（G-30：`.agents/verify/` 无明文口令）——结果见下方"验证"节；本报告**不含任何口令值**，仅有"由 0600 凭据文件在进程内读取"的描述。
- `git diff --check` 无 trailing whitespace。
- 临时脚本（`harness.js` / `step-*.js`）、`.tmp-r70/shots/` 临时截图、0600 凭据文件、假 crontab、隔离 config/state/log 全部删除；`.git/info/exclude` 的 `/.tmp-r70/` 标记删除并回读确认。**只保留本报告引用的 15 张 `usability-r70-*.png` 最终截图**（均已 `identify` 读宽高、关键 3 张 `read_image` 实读）。
- 关键截图宽高（identify 实测）：`usability-r70-login-captcha.png` 1440×900、`usability-r70-site-not-applied.png` 1440×906、`usability-r70-files-newfile-error.png` 1440×2120、`usability-r70-task-preset.png` 1440×4075、`usability-r70-mobile-sites.png` 390×1732、`usability-r70-mobile-monitor.png` 390×4570（全部见 §2 引用处）。
- 提交：仅 `git add .agents/verify/usability-walkthrough-r70.md` + 15 张截图，精确路径；`git commit -s` 消息前缀 `[agent:usability-walk] docs(verify):`；**不 push / 不 tag**；他人 dirty 文件（`scripts/usability-pending.txt`、`.agents/.agents/`、其他 `?? .agents/verify/*`、`data/`、`dist/`）原样未动。

---

## 7. 验证（命令 + 退出码 + 关键输出）

本报告为纯文档交付，不改动产品代码，无需编译/单测；相关门禁为 `make secret-check`（G-30）、`git diff --check`、截图 `identify`。实际执行结果见 §8。

## 8. 执行结果

```
$ cd <kore> && make secret-check
[RUN ] secret-check
[WARN] ssl-acme-local-verification.md:193 MYSQL_ROOT_PASSWORD 命中键名但为 grep 正则模式片段（非凭据，不阻断）
[WARN] api-security-redteam-verification.md:109 MYSQL_ROOT_PASSWORD 命中键名但为 grep 正则模式片段（非凭据，不阻断）
[WARN] backup-download-verification.md:125 ADMIN_PASSWORD 命中键名但为 grep 正则模式片段（非凭据，不阻断）
secret-check: 0 FAIL / 41 处匹配（占位写法 / grep 正则模式均合规，3 WARN）
EXIT=0
```
> 3 WARN 均来自他人既有文件的 grep 正则模式片段（非本报告、非凭据），原样未动；本报告零明文口令。

```
$ git diff --check -- .agents/verify/usability-walkthrough-r70.md
（无输出）
DIFF_CHECK_EXIT=0
```

```
$ for f in .agents/verify/screenshots/usability-r70-*.png; do identify -format '%f %wx%h\n' "$f"; done | sort
usability-r70-dashboard.png 1440x900
usability-r70-db-notfound.png 1440x900
usability-r70-files-newfile-error.png 1440x2120
usability-r70-files-root.png 1440x2120
usability-r70-login-captcha.png 1440x900
usability-r70-login-initial.png 1440x900
usability-r70-mobile-monitor.png 390x4570
usability-r70-mobile-sites.png 390x1732
usability-r70-monitor-live.png 1440x3553
usability-r70-onboarding.png 1440x900
usability-r70-site-not-applied.png 1440x906
usability-r70-site-wizard.png 1440x1049
usability-r70-store-plugins.png 1440x1006
usability-r70-task-empty.png 1440x4075
usability-r70-task-preset.png 1440x4075
IDENTIFY_EXIT=0
```
> 关键 3 张另经 `read_image` 实读核对文案与截图一致：`usability-r70-login-captcha.png`、`usability-r70-site-not-applied.png`、`usability-r70-files-newfile-error.png`。

```
$ curl -s -o /dev/null -w 'HTTP %{http_code}\n' http://127.0.0.1:8787/-/healthz
HTTP 200
8787_CURL_EXIT=0        # 主实例未受影响（G-29 声明：本轮未改动主实例运行态配置）

$ curl -s -o /dev/null -w 'HTTP %{http_code}\n' --max-time 3 http://127.0.0.1:18992/-/healthz
HTTP 000
18992_CURL_EXIT=7       # 隔离实例已停，端口释放（预期）
```

**G-29 声明**：本轮**未改动**主实例的运行态配置（`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 均未触碰）；`8787` 全程未连接除只读 healthz 之外的任何写操作，收尾 healthz = 200 复核通过。
