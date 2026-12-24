> 元信息: 2026-12-08T18:45–18:54+08:00 · 执行者 g28-engine-install（lead 派发）· 门禁 G-28 双端证据 / G-29 运行态写边界 / G-30 明文凭据 · 对象 = 容器「引擎」页签新增的第 5 个按钮「安装引擎」、闭集下拉与 dry_run 预览面板 · 运行二进制 kore/bin/kored sha256 b2365f42ff99a15b6608b21f504f4cdd1ab3ad4ab4bbda80f99fcb6309a66b88（HEAD 5600c55，本轮未改动）· 本报告与四张截图均为本地证据，不提交。

# G-28 容器引擎安装（dry_run 预览）双端取证报告

## 0. 结论

容器「引擎」页签在真机浏览器里渲染出**第五个按钮「安装引擎」**与闭集下拉（docker.io / docker-ce / containerd.io，不可手输）。真实点击该按钮后只发出一次 `dry_run:true` 的只读预览请求，页面出现含「包管理器 / 包名 / 将执行的命令 / 风险 / 这是预演：不会修改系统」的预览面板与「确认安装」按钮；**没有点确认、没有二次确认面板、没有任何 root 安装动作执行**。桌面 1440×900@DPR1 与手机 390×844@DPR2/isMobile/hasTouch 各自独立抓帧，full-page 图 1440×1578 与 780×3590（物理），四种状态 `scrollWidth == innerWidth`，无横向溢出。

## 1. 隔离实例与 G-29 声明

- 先探测：`ss -ltnp` 仅见主实例 127.0.0.1:8787，18890 空闲；启动后 18890 由隔离 kored 独占，收尾后无监听且探测无响应。
- 独立配置：`.tmp/kore-g28-engine-install/config.yaml`（0600），`server.addr=127.0.0.1:18890`；state / run / log 全落 `.tmp/kore-g28-engine-install/{state,run,log}`；`index_dir` 指向 `<ws>/kore-plugins/index`（与主实例同一份已签索引）。
- 二进制：直接运行 `kore/bin/kored`（sha256 见元信息）；**未改 bin/kored 本身**，未重新构建、未重启主实例。
- 主实例 8787 零写入：未读写 `kore/.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`，未改其监听、索引指向或运行态文件；收尾复核 `/-/healthz = 200`。
- 一次性随机口令：只写隔离目录 `secret.env`（0600），明文**不写入本报告、不打印**（本文以 `********` 占位，G-30 合规）；收尾已删除。

## 2. 登录 / 离线安装 / 能力探针（不写明文）

- 登录方式：一次性随机管理员口令经 stdin 交给 `kored admin-password --set --stdin --config <隔离配置>`，仅把哈希写进隔离 config（0600）。POST `/api/v1/auth/login` 返回 HTTP 200 `{"authenticated":true,...}`，下发 `kore_session`（HttpOnly）与 `kore_csrf`（非 HttpOnly）。两枚 cookie 由 curl cookie jar 读出后注入浏览器 `context.addCookies`，**未复用用户真实 Edge profile，也未走登录表单填明文**。
- 离线安装（未联网）：`kore-plugin-container/dist/container-0.6.7.tar.gz`，sha256 = `34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85`，size = 2995568，与 `kore-plugins/index/plugins.json` 的 container@0.6.7 条目（版本 / size_bytes / sha256）逐字一致。
- POST `/api/v1/store/install` HTTP 200：`state=succeeded, reload=reloaded, enabled=false`（响应如实提示需再启用）；随后 POST `/api/v1/plugins/container/enable` HTTP 200 `enabled=true`。
- POST `/api/v1/invoke/container/container.engine` HTTP 200：`available=true`、CLI/引擎 29.7.2、API 1.55、linux/x86_64、overlayfs、cgroup 2、rootless=false、unit=docker、active/enabled=true、34 容器 / 263 镜像、config_path=/etc/docker/daemon.json。
- GET `/assets/container.js` HTTP 200，含 `container.engine.install`×4、`安装引擎`×7 —— 运行中的二进制确实带着新 UI，不是旧缓存。
- POST `container.engine.install` 带 `{"package":"docker.io","dry_run":true}` HTTP 200：计划含 `package_manager=apt`、`commands=["apt-get update","apt-get install -y --no-install-recommends docker.io"]`、完整风险说明、`installed=false`、`probe_error="dpkg-query 查询 docker.io 返回空版本"`。

## 3. 页面实际可见内容

- 导航：网站 → 应用部署 → 容器（hash `#/sites/appdeploy?section=container`）；页签「容器 / 镜像 / 引擎」，**「引擎」页签 aria-selected=true**。
- 详情页 13 行真实值：可用状态=可用、CLI/引擎版本=29.7.2、API=1.55、平台 linux/x86_64、存储驱动 overlayfs、cgroup 2、Rootless 否、服务单元 docker、运行状态 是、开机自启 是、容器/镜像 34/263、配置路径 /etc/docker/daemon.json。
- 五个动作按钮依次为「启动 / 停止 / 重启 / 检查升级 / **安装引擎**」，第五个即本轮目标，桌面与手机均可见且可点。
- 点击「安装引擎」后展开面板（桌面、手机同形）：标题「安装引擎」；说明「只从固定包清单选择，不能手输包名；预览是只读的，不会修改系统。」；下拉 aria-label「要安装的引擎包名」，**闭集选项恰好 3 个**：`docker.io`（Debian/Ubuntu 发行版源）、`docker-ce`（Docker 官方源，需先配置外部仓库）、`containerd.io`（仅 containerd 运行时），默认选中 docker.io；预览行「包名：docker.io」「将执行的命令：apt-get update / apt-get install -y --no-install-recommends docker.io」「风险：安装会写入宿主系统（包 postinst / scriptlet 以 root 执行）…」；白话边界「这是预演：不会修改系统。只有点「确认安装」并在面板内二次确认后才真正执行安装。」；按钮「确认安装 / 重新预览 / 取消」均可见（未禁用）。
- **如实记录一处展示瑕疵**：面板另有一行「包管理器：未识别（预览时由后端确认）」与「包管理器：—」。后端 dry_run 实际已返回 `package_manager=apt`，但前端读的是 `pv.manager / st.manager`，键名不匹配导致值显示为「—」。本轮只读取证，未改产品文件。
- 未点击「确认安装」；页面二次确认层 `.ctr-eng-confirm` 数量 = 0（两个端均为 0）。

## 4. 四张截图（file / identify 实测）

| 文件（均在 `kore/.agents/verify/screenshots/`） | 实测宽高 | sha256 前 16 | 画面 |
| --- | --- | --- | --- |
| engine-install-ui-desktop-01.png | 1440 × 1578（full-page；视口 1440×900 / DPR1） | 4a22c99004d1b012 | 网站→应用部署→容器，「引擎」页签高亮；第五个按钮「安装引擎」展开预览面板，含包名/命令/风险/「不会修改系统」/「确认安装」 |
| engine-install-ui-mobile-01.png | 780 × 3590 物理像素（full-page；视口 390×844 / DPR2） | 73007a096961f3f8 | 同上内容的手机排版：三段 tab 横排、引擎高亮、五个按钮整行、下拉与预览面板完整可见、底部 tab 条在长图中段 |
| engine-install-empty-desktop-01.png | 1440 × 1119（full-page；视口 1440×900 / DPR1） | 0e307b4394699602 | **常规态**：引擎详情页 + 五个按钮，安装面板未展开 |
| engine-install-empty-mobile-01.png | 780 × 2462 物理像素（full-page；视口 390×844 / DPR2） | 316bd4768702a6a9 | **常规态**手机排版：引擎详情纵向展开 + 五个按钮整行，安装面板未展开 |

> 命名说明：本机已有 Docker 引擎（available=true），并非「引擎缺失空态」，故 `*-empty-*` 两图按任务口径拍成**含「安装引擎」按钮的常规态**，文件名按实际内容说明，不冒充空态。截图方法：Edge ELF `/opt/microsoft/msedge/msedge`，headless，playwright-core（`<ws>/.tmp/pw/node_modules/playwright-core`），`HOME/XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_CACHE_HOME` 全部指向 `<ws>/.tmp/edge-home/g28-engine-install/...`；args 含 `--no-sandbox --disable-dev-shm-usage --disable-gpu --disable-crash-reporter --disable-breakpad --no-first-run --no-default-browser-check --force-device-scale-factor=1`；桌面与手机是两次独立 `launchPersistentContext` 抓帧（独立 profile 目录 `<ws>/.tmp/kore-g28-engine-install/profiles/{desktop,mobile}`），不是同图缩放。四个状态的 `document.documentElement.scrollWidth - window.innerWidth` 实测均为 **0**；手机 PNG 物理宽 780 = 390 CSS px × DPR2。两张含预览图已用读图核对，内容如上表所述。

## 5. dry_run 是否真的零执行（证据链）

1. **代码早退**：`kore-plugin-container/internal/containerop/engine_install.go` 中 `if p.DryRun { return encode(plan) }` 位于 confirm 门禁与 `executeEngineInstall` 之前；`EngineInstallPlan` 只含 package / package_manager / commands / risk 等计划字段，`executed / exit_code / verified` 只存在于真实执行的 `EngineInstallResult`。
2. **响应形状**：本轮 dry_run HTTP 200 的键集合实测为 `commands, install_action, installed, os_version, package, package_manager, probe_error, remove_action, risk, supported, update_action` —— **无 executed 字段、无 exit_code、无 verified**，是纯计划而非执行回执。
3. **浏览器网络**：两个端各自只捕获到 **1 次** `/invoke/container/container.engine.install` 请求，body 均为 `{"package":"docker.io","dry_run":true}`；没有第二次调用、没有 `confirm:true` 请求。
4. **无 root 账本**：隔离 state 目录只有 `state.db / state.lock`，`changes.jsonl` 数量 0（真装包才会追加 package.remove 可回滚记录）。
5. **审计旁证**：`GET /api/v1/audit?since=2026-12-08T18:00:00Z&keyword=pkg-apt` 返回 `total=0`；同一时间窗全量审计也 `total=0`，故审计只能作旁证、不作主证，主证是 1–4。
6. **交互证据**：未点「确认安装」，二次确认面板计数 0，未到 `doEngineInstall` 路径。

**结论：dry_run 契约成立，确实零执行。** 说明：dry_run 响应本身不带 `executed:false`（它是计划对象而非执行结果），因此证据口径改用「代码早退 + 无执行字段 + 单次 dry_run 网络请求 + 无 changes.jsonl + 未点确认」的组合，而不是虚构一个 `executed=false` 字段。

## 6. G-28 三问产品定位自评（原文）

**① 本页解决什么用户问题**：过去想知道「容器能跑，但引擎本身健康吗、要不要动它、本机缺引擎时能不能装一个」，得开终端敲 docker version / systemctl is-active / docker info，再自己判断该用哪个包、apt 还是 dnf、命令会写成什么样。容器「引擎」页把版本 / API / 存储驱动 / cgroup / rootless / systemd 单元 / 容器镜像计数 / 配置路径收进一屏；这次补的「安装引擎」把「装哪个包」也收进来——只给三个固定选项，不让人手输包名；点一下先出只读预览，把包管理器、将执行的命令与「会写宿主系统、成功后记入可回滚账本」的风险摊开，再决定要不要点确认。取舍很清楚：看状态与生成计划是日常操作，真正改系统必须二次确认，面板不替用户拍板。

**② 与宝塔 / 1Panel 同类功能的差距**：差距在「托管深度」不在「可见性」。宝塔/1Panel 的安装是托管式的一键装 Docker、装完自动配源与镜像加速，还连着 compose、镜像仓库、网络卷与资源监控；本项目这一页只做「状态只读 + 包安装两段式确认」，不做编排、不做仓库加速、不做装后自动配置，而且命令行包虽由内核 root-action 代理执行，仍需用户自己核对预览与风险（dnf + docker-ce 甚至提示要先配外部仓库）。对齐的部分是：真后端（非 mock）、包名闭集（podman / 任意包名直接拒绝）、先预览后确认、风险白话化、双端适配、安装写宿主进可回滚账本、薄壳 + 懒加载插件不把运维能力堆进主进程。

**③ 当前是「可用」还是「占位」**：不是占位，但**边界要读全**。新增的第五个按钮、闭集下拉与预览面板双端真实出现，点按钮真的拿到本机 apt / docker.io 的真实计划（命令、风险都是后端探测结果），确认安装按钮存在且接到 `confirm:true` 路径；「查看状态」与「生成安装计划」两条路径可用。诚实边界：真实安装本轮**没有点**（会写宿主系统），所以「装完回读版本、verified=true」这条链路只做了代码与测试层核对，不算运行态验证；且本机 docker.io 探测返回空版本（`probe_error`），即便点了确认，后端也会以「装前无法确认安装状态」拒绝——这条拒绝路径的 UI 呈现未验证。预览面板的包管理器值当前显示「—」（键名不匹配），属展示瑕疵，不改变只读/零执行的事实。

## 7. 未验证项与收尾

- **未验证**：真实安装执行（`confirm:true`）**刻意未点**，未写宿主系统、未调用 apt/dnf、未产生 changes.jsonl；`executed / exit_code / verified / version_before / version_after` 的执行回读链路未做运行态验证。
- **未验证**：`docker-ce` / `containerd.io` 两个下拉项的 dry_run 未逐个触发（列表可见、默认 docker.io 已实测）；dnf 分支未测（本机为 apt / Ubuntu 26.04）。
- **未验证**：`probe_error` 非空时的确认拒绝路径 UI 呈现；手机为程序化 click（isMobile/hasTouch 已设置），非物理触摸。
- **展示瑕疵**：预览面板「包管理器：—」（后端已返回 apt，前端键名不匹配），本轮只读记录、未修。
- **收尾实测**：`job_kill` 停隔离实例（job `bash-bde381df578444b5`，outcome `cancellation-requested`）→ `ss -ltn | grep ':18890 '` 输出 PORT_18890_NO_LISTENER、该端口 healthz 探测 000 无响应 → `secret.env` 输出 SECRET_DELETED → 一次性脚本输出 ONE_SHOT_SCRIPTS_NONE → 主实例 `/-/healthz = 200` → `make secret-check` 退出码 0，`0 FAIL / 56 处匹配（5 WARN 均为既有报告里的 grep 正则片段，与本轮无关）`。
- 未改任何产品文件、未提交、未 push。
