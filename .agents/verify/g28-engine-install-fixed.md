> 元信息: 2026-12-08T18:59–19:05+08:00 · 执行者 g28-recheck-r19（lead 派发）· 门禁 G-28 双端证据补拍 / G-29 运行态写边界 / G-30 明文凭据 · 对象 = round 18 报告所记「包管理器：—」展示瑕疵的修复复核（kore HEAD 53e34a5，web/container.js 改读 pv.package_manager）· 本报告与两张截图均为本地证据，不提交。

# G-28 引擎安装预览修复补拍验证（round 19）

## 0. 结论

用当前 HEAD 53e34a5 **重新构建的隔离二进制**起独立实例，在真机 Edge（headless）中重新走「容器 → 引擎 → 安装引擎」的只读预览路径：两个端（桌面 1440×900@DPR1、手机 390×844@DPR2/isMobile/hasTouch）的预览面板都显示 **「包管理器：apt」**（出现 2 处），round 18 的「包管理器：—」与「未识别（预览时由后端确认）」均已消失；命令、风险、「这是预演：不会修改系统」与「确认安装」按钮同框可见。两个端各自只捕获到 1 次 `{"package":"docker.io","dry_run":true}` 请求，没有 confirm:true，没有二次确认面板。三包 dry_run 响应均为纯计划（无 executed / exit_code / verified），隔离 state 目录 changes.jsonl 数量 0。真实安装刻意未点。

## 1. 新二进制与构建校验

- HEAD：`53e34a5352157302faaa9dee0d16595930a78d5f`，提交标题 `fix(dnsui): 安装预览读取后端 package_manager 键`，diff 仅 `web/container.js`（6 插入 / 4 删除）。
- 构建命令（工作目录 `<ws>/kore`）：`GOWORK=off GOCACHE=<ws>/kore/.tmp/gocache-r19 make build BIN=./.tmp/kored-r19`，退出码 **0**（后台 job `bash-3ade31901f32422d`，输出 `[OK] 构建完成: ./.tmp/kored-r19`）。
- 产物：`<ws>/kore/.tmp/kored-r19`，size 14721186 bytes，`kored 0.1.16 / 协议 kore.plugin.v1`，sha256 = `712f380fbd7b4c9f04a97e8f013c917d4654ff77b33a68214361071155801bf0`。
- **未替换** `kore/bin/kored`（sha16 `b2365f42ff99a15b`、mtime 12-08 17:53:10，本轮零写入），**未重启**主实例 8787。构建缓存只在 `kore/.tmp/gocache-r19`。

## 2. G-29 隔离声明

- 先探测：`ss -ltnp` 仅见 127.0.0.1:8787，18891 无监听、healthz 探测 000；启动后 18891 由隔离 kored-r19 独占。
- 独立配置：`<ws>/.tmp/kore-g28-r19/config.yaml`（0600，`server.addr=127.0.0.1:18891`），`server.auth` 与 `paths.state_dir/run_dir/log_dir` 全部指向 `<ws>/.tmp/kore-g28-r19/{state,run,log}`；`index_dir=<ws>/kore-plugins/index`（与主实例同一份已签索引）。
- 一次性随机管理员口令只写入 `<ws>/.tmp/kore-g28-r19/secret.env`（0600），经 stdin 交给 `kored-r19 admin-password --set --stdin`，只把哈希留在隔离 config；明文**不打印、不写报告**（G-30 合规）。POST `/api/v1/auth/login` HTTP 200（`authenticated:true`），两枚 cookie（kore_session / kore_csrf）从 curl cookie jar 读出后由 `context.addCookies` 注入浏览器，未复用用户真实 Edge profile、未在登录表单填明文。
- 浏览器环境：Edge ELF `/opt/microsoft/msedge/msedge` + playwright-core 1.65.2（`<ws>/.tmp/pw/node_modules/playwright-core`），headless；`HOME/XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_CACHE_HOME` 指向 `<ws>/.tmp/kore-g28-r19/edge-home{2}/{desktop,mobile}`；args 含 `--no-sandbox --disable-dev-shm-usage --disable-gpu --disable-crash-reporter --disable-breakpad --no-first-run --no-default-browser-check --force-device-scale-factor=1`。桌面与手机是两次独立 launchPersistentContext 抓帧（不同 profile 目录），不是同图缩放。
- 主实例零写入：未读写 `kore/.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`，未改其监听、索引指向、socket 或二进制；收尾复核 8787 `/-/healthz = 200`。

## 3. 离线安装与能力探针

- 离线包：`kore-plugin-container/dist/container-0.6.7.tar.gz`，sha256 = `34db2bed0dbb53d9a0cd0923b0197558cc6e3feb6cd4765c14229df547b46b85`、size 2995568，与 `kore-plugins/index/plugins.json` 的 container@0.6.7 条目逐字一致。
- POST `/api/v1/store/install` HTTP 200：`state=succeeded, reload=reloaded, enabled=false`；POST `/api/v1/plugins/container/enable` HTTP 200：`enabled=true`。
- POST `/api/v1/invoke/container/container.engine` HTTP 200：`available=true`、CLI/引擎 29.7.2、API 1.55、linux/x86_64、overlayfs、cgroup 2、rootless=false、unit=docker、active/enabled=true、34 容器 / 263 镜像、config_path=/etc/docker/daemon.json。

## 4. 两张截图（file / identify 实测）

| 文件（均在 `kore/.agents/verify/screenshots/`） | 视口 / DPR | 实测宽高（full-page） | sha256 前 16 | sha256 全文 | 画面 |
| --- | --- | --- | --- | --- | --- |
| engine-install-fixed-desktop-01.png | 1440×900 / DPR1 | **1440 × 1578** | `54a41b896256cd76` | `54a41b896256cd761968ab73e3dd8d45938dc1ed5d4262b237b292e07ad0458d` | 网站 → 应用部署 → 容器，「引擎」页签高亮；第五个按钮「安装引擎」展开预览面板，含包管理器 apt ×2、包名/命令/风险/「不会修改系统」/「确认安装」 |
| engine-install-fixed-mobile-01.png | 390×844 / DPR2 | **780 × 3590** 物理像素 | `c592fd0f7fbdedfe` | `c592fd0f7fbdedfe0158400525045ab1ab8336ece18759af45f7780cffc17367` | 同上内容的手机排版：三段 tab 横排、引擎高亮、五个按钮整行、下拉与预览面板完整可见；底部 tab 条在长图中段（固定底栏正常位置） |

- `file` 与 ImageMagick `identify` 对两张图给出一致尺寸（PNG / 8-bit RGB / non-interlaced）；两图均经读图核对，首轮桌面图曾带首次运行欢迎弹层，已重新独立抓帧覆盖，最终图无弹层。
- 两状态 `document.documentElement.scrollWidth === window.innerWidth`：桌面 1440==1440、手机 390==390，无横向溢出；手机物理宽 780 = 390 CSS px × DPR2。

## 5. 包管理器展示证据（修复生效）

- 两图 DOM 文本（`browser-evidence-r19.json`）面板片段逐字：`包管理器：apt`（说明行）+ `包管理器：apt`（预览行）+ `包名：docker.io` + `将执行的命令：apt-get update apt-get install -y --no-install-recommends docker.io` + `风险：安装会写入宿主系统…` + `这是预演：不会修改系统。只有点「确认安装」并在面板内二次确认后才真正执行安装。` + `确认安装 / 重新预览 / 取消`。
- 计数：桌面与手机 `包管理器：apt` 各 **2** 次；`包管理器：—` **0** 次；`未识别` **0** 次；闭集下拉 3 项（docker.io / docker-ce / containerd.io）；`确认安装` 按钮 present 且未禁用；`.ctr-eng-confirm` 二次确认面板数量 0。
- 后端 dry_run 响应 `package_manager=apt`，前端现在从 `pv.package_manager` 取值（HEAD 修复），与本机 Ubuntu 26.04 / apt 实测一致。

## 6. 三包 dry_run 响应摘要（纯计划，零执行）

| 包 | HTTP | package_manager | installed / current_version | commands | 纯计划校验 |
| --- | --- | --- | --- | --- | --- |
| docker.io | 200 | apt | false / —（`probe_error=dpkg-query 查询 docker.io 返回空版本`） | `apt-get update`；`apt-get install -y --no-install-recommends docker.io` | 无 executed/exit_code/verified/version_before/version_after；`supported=true`、update/install/remove_action 为 pkg-apt-* |
| docker-ce | 200 | apt | true / `5:29.7.2-1~ubuntu.26.04~resolute`（hint：已安装，升级请用 container.engine.upgrade） | `apt-get update`；`apt-get install -y --no-install-recommends docker-ce` | 同上；纯计划 |
| containerd.io | 200 | apt | true / `2.3.3-1~ubuntu.26.04~resolute`（hint：已安装，升级请用 container.engine.upgrade） | `apt-get update`；`apt-get install -y --no-install-recommends containerd.io` | 同上；纯计划 |

- 所有写请求只带 `dry_run:true`，**没有任何 `confirm:true`**，没有点「确认安装」；浏览器网络记录两个端各 1 次 `/api/v1/invoke/container/container.engine.install`，body 均为 `{"package":"docker.io","dry_run":true}`。
- 隔离 `state/` 下 `changes.jsonl` 数量 **0**（真装包才会追加 package.remove 可回滚账本）。
- dnf 分支：本机 `/etc/os-release` 为 Ubuntu 26.04（apt），dnf 路径**未验证**，如实标注；未在别的发行版上伪造 dnf 结果。

## 7. 未验证项

- **真实安装未点**：`confirm:true` 路径、root 动作执行、`executed / exit_code / version_before / version_after / verified` 回读链路均未做运行态验证；未写宿主系统、未调用 apt/dnf。
- dnf 分支（含 docker-ce 的外部仓库前置提示）本机 apt 不适用，未验证。
- `probe_error` 非空时点确认的后端拒绝路径 UI 呈现未验证（docker.io 有 probe_error）。
- 手机点击为程序化 click（isMobile/hasTouch 已设置），非物理触摸；未做多浏览器/真实设备矩阵。

## 8. G-28 三问产品定位自评（修复复核口径）

**① 本页解决什么用户问题**：想知道「本机容器引擎能不能装一个、该装哪个包、会跑什么命令、会不会动系统」的人，过去得自己开终端敲 dpkg-query / apt-cache 再判断；这个预览面板把包名闭集（docker.io / docker-ce / containerd.io）、包管理器、两步命令与「写宿主系统 + 记入可回滚账本」的风险摊在一屏，先看计划再决定。修复前把后端已返回的 apt 显示成「—」，等于把最关键的一格信息抹掉；本轮确认该值正确显示，预览这一条路径可交付。

**② 与宝塔 / 1Panel 同类功能的差距**：它们在「装完即托管」上更深——自动配官方源与镜像加速、compose / 仓库 / 网络卷 / 资源监控一体；本项目只做「状态只读 + 包安装两段式确认」，不代配源、不做编排，确认后由内核 root-action 代理 apt/dnf 并记 changes.jsonl 回滚点。对齐的部分是真后端、包名闭集、先预览后确认、风险白话、双端适配、薄壳懒加载；差距是托管深度而非可见性。

**③ 当前是「可用」还是「占位」**：预览路径可用且本轮双端实测；真实安装路径**未点确认、未运行态验证**，所以「装完回读版本 / verified=true」仍只是代码与测试层结论，不能算运行态可用；本机 apt 环境下 docker-ce / containerd.io 已安装（dry_run 提示改用 upgrade），docker.io 探测为空版本，点确认会被后端拒绝，这条拒绝 UI 也未验证。dnf 分支本机不适用、未验证。

## 9. 收尾（实测）

- 隔离实例：`job_kill bash-d5dfd195d0a84bbd` outcome = `cancellation-requested`；`ss -ltn | grep :18891` → **PORT_18891_NO_LISTENER**，18891 `/-/healthz` 探测 000；`ps` 复核无 kored-r19 serve 进程。
- 一次性文件：`<ws>/.tmp/kore-g28-r19/secret.env` → **SECRET_DELETED**；一次性脚本 `<ws>/.tmp/g28r19-*.sh/js` → **ONE_SHOT_SCRIPTS_NONE**（setup / api / shot / shot2 均在同一 bash 调用内 rm）。
- 主实例：8787 `/-/healthz = 200`；`kore/bin/kored` 未替换（sha16 b2365f42ff99a15b），未重启主实例；未读写 `.kore-local*` 运行态资产。
- G-30：`make secret-check` 退出码 **0**，`0 FAIL / 56 处匹配（5 WARN 均为既有报告里的 grep 正则片段）`。
- 交付面：仅新增两张截图与本报告；`git status --short -- web internal cmd Makefile go.mod go.sum` 无输出（产品文件零改动），未提交、未 push。

## 10. 交付边界

未改任何产品文件、未提交、未 push；仅新增两张截图与本报告。一次性 bash / node 脚本均写在 `<ws>/.tmp/` 并在同次调用内删除。
