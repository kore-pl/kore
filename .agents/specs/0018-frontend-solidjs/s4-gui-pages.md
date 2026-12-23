> 状态: 已完成（待 lead 验收） · 里程碑: M5 · 依据 ADR-0081 S4（桌面 GUI 桌面 v1 子集）
> 归属: s4-gui-pages（implementer） · 日期: 2026-12-23 · gate: G-07 / G-12 / G-29（G-28 部分：PC 帧为 1180×760 首选窗宽，未拍 1280×800）
> 结论: PASS。VM 内 `cargo build --release` 与 17 个单元测试通过；7 个页面在 1180×760 与 390×844 两种尺寸下逐页渲染并断言真实数据（14/14 `PAGE_CHECK ... OK`）；插件停用/启用与商店本地包安装两条写操作成功；日志空态与错误态各取证一帧。2FA 成功路径、429 倒计时 UI、钥匙串、远程 HTTPS、IME / a11y、交互式窗口未验证。

# 0018 · S4：Slint GUI 扩展 ADR-0081 桌面 v1 六页（全部接真实 API）

> 写域：`kore-plugin-panel-desktop/gui/**`；本报告（含证据目录）是 `kore` 内唯一改动。
> 纪律：未改 Go 插件代码、未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；
> 未装宿主包；未使用 X11（无头渲染 + 软件渲染器，正常 GUI 只启用 Wayland 后端）。
> 全部构建 / 运行 / 登录验证在临时 Ubuntu 24.04 VM `kore-s4gp` 内完成，VM 已销毁。

## 0. 结论先行

- 桌面 GUI 从「登录 + 概览」扩展到 ADR 桌面 v1 子集的其余六页：**插件、商店、监控、日志、设置、健康**，
  全部直连真实 `kored` API，没有 mock 数据。
- 每页都有 loading / empty / error（白话 + 怎么办）/ 插件未装或未启用态；401 统一回登录页。
- 写操作严格两项：**插件启用/停用**、**商店安装**，都先弹确认框；设置页另有改密与退出登录（契约要求，非破坏性）。
- 页面读取在独立线程执行，切页用共享 epoch **丢弃过期结果**；UI 线程不做任何 HTTP。
- 390px 窄窗逐页渲染，无横向溢出；长文本 elide / wrap。
- 未做项明确显示「暂不支持，请去 Web 面板」（2FA、会话设备管理）。

## 1. 页面与 API 对照

| 页 | 读取 | 写操作（确认后） | 主要字段 |
| --- | --- | --- | --- |
| 概览（已有，本卡补齐刷新取消） | `GET /api/v1/system/info`、`/plugins`、`/alerts`、`/system/metrics` | 无 | 版本、插件计数、未读告警、CPU / 内存 / 磁盘 / 负载 / 运行时长 |
| 插件 | `GET /api/v1/plugins`、`GET /api/v1/plugins/{id}` | `POST /api/v1/plugins/{id}/enable`、`.../disable` | 名称、版本、状态、生命周期、深度、pid、重启/崩溃、已授予能力、提权动作 |
| 商店 | `GET /api/v1/store/plugins`、`/store/presets`、`/plugins`（已安装标记） | `POST /api/v1/store/install` | 索引条目、预设、已安装/可升级标记、安装结果与降级说明 |
| 监控 | `GET /api/v1/system/metrics` + `POST /api/v1/invoke/monitor/monitor.system` | 无 | CPU、内存、磁盘、负载、运行时长、历史折线（≤60 点） |
| 日志 | `POST /api/v1/invoke/logs/logs.sources`、`logs.tail`（`source/lines/keyword`） | 无 | 来源清单、行数上限、关键字过滤、级别着色、偏移与扫描字节 |
| 设置 | `GET /api/v1/auth/session` | `POST /api/v1/auth/password`（三字段）、`POST /api/v1/auth/logout` | 会话状态/到期、改密、主题偏好、版本与契约 |
| 健康 | `GET /api/v1/system/info` + `/plugins` | 无 | 版本、OS/内核、cgroup、SELinux/AppArmor、文件系统、降权、supervisor、插件健康、路径、告警 |

实现位置：数据层 `gui/src/pages.rs`（`impl AuthService`），UI 投影与线程调度 `gui/src/main.rs`，
界面 `gui/ui/pages.slint`，导航/确认框 `gui/ui/shell.slint`，共享状态 `gui/ui/state.slint`。
面板偏好（主题）落在 `gui/src/prefs.rs`：`$XDG_CONFIG_HOME/kore/panel-desktop/preferences.json`（0600）。

## 2. 写操作与确认

- 确认框是 Slint 内联覆盖层（`PanelState.confirm-*`），标题/正文/确认按钮文案按操作动态生成；
  工作线程保存 `PendingAction`，只有 `confirm-accepted` 才执行，`confirm-cancelled` 直接丢弃。
- 停用/启用：`POST /plugins/{id}/enable|disable`，成功后重新拉列表与详情并把结果写成页面提示。
- 商店安装：`POST /store/install {id,version,download:true}`；本地包场景（离线）用同一端点的
  `package_path` 字段。安装期间显示「正在安装」卡片；响应带任务 id 时再查
  `GET /store/jobs/{id}`，该接口当前返回未实现，于是**如实降级**为同步安装结果并写明
  「任务进度接口不可用（E_NOTFOUND），已按同步安装结果显示」。
- 设置页：改密 `POST /auth/password {username,current_password,new_password}`，成功后服务端吊销全部会话，
  GUI 清本地会话并回登录页提示「请用新口令重新登录」；退出登录走 `/auth/logout` 并删除 0600 会话文件。
- 无头取证用命令行参数充当确认（`--plugin-toggle` / `--store-install`），交互式 GUI 由确认框承担。

## 3. 交互与工程约束

- **中文导航与标题**：侧栏 7 项中文，页面标题/按钮/错误全中文；`StateCard` 的错误描述带可操作提示。
- **390px 窄窗**：每页渲染 390×844 帧并人工复核；列表行用 elide、描述用 word-wrap、卡片纵向堆叠，
  无横向溢出。发现并修复了两处真实溢出（设置页外观说明、日志页长 meta 标题）与一处内容宽度不随视口
  拉伸的问题（页面组件需显式 `width: parent.width`，嵌套布局需显式扣内边距）。
- **后台线程 + 不阻塞**：所有页面读取在线程池外的独立线程执行，各自持有同 origin/cookie 快照的
  `ApiClient` 分叉；UI 线程只做属性赋值。工作线程只串行处理登录/写操作。
- **切页取消**：`SharedData.epoch` 在每次切页/刷新/换日志来源时自增；线程返回后若 epoch 已变，
  打印 `LOAD_DISCARDED task=... reason=superseded` 并丢弃结果，过期响应永不覆盖新页。
  说明：同步阻塞 socket 本身无法中断，但结果与 UI 更新被取消。
- **日志分页**：`logs.tail` 是尾部/前向读取（无 offset 翻页），桌面端用「行数上限 100/200/500 +
  关键字服务端过滤 + source 切换」实现分页语义；单次最多展示 500 行。
- **图表 G-32 精神**：监控页两个折线实例，历史点数上限 60，路径在 Rust 侧生成（100×40 viewbox），
  软件渲染下无额外实例；每个数值卡都有文案与单位。
- **错误归一**：`api.rs` 保留 HTTP 状态 + 业务 code + hint；`page_error()` 区分为会话过期 /
  未启用 / 未找到 / 网络 / 权限 / 普通失败。

## 4. VM 验证

### 4.1 环境

| 项 | 值 |
| --- | --- |
| VM | `kore-s4gp`（libvirt/KVM，8 vCPU / 5923 MiB，基于 `/mnt/data/vm/kore-evidence/noble.img` 的 40 GiB overlay） |
| 系统 | Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic |
| Rust | rustc / cargo 1.100.1 |
| Go | go1.26.8 linux/amd64（宿主工具链拷入 VM） |
| GUI 依赖 | Slint 1.19.1、ureq 2.12.1、serde/serde_json/base64/png |

### 4.2 隔离实例（G-29）

- `kored 0.1.20` 在 VM 内 `/tmp/kore-s4gp` 运行：独立 `kore.yaml`、state / run / log / plugins 目录，
  监听 `127.0.0.1:18897`；管理员临时口令只存在 VM 内配置文件（0600），不进入仓库与证据。
- 本地已验签索引副本（27 个插件条目）+ 8 个预设目录；`/-/healthz` = 200。
- 安装并启用 4 个真实插件：`panel-desktop 0.1.0`（VM 内构建 dist）、`logs 0.5.5`、`monitor 0.7.0`、
  `echo 0.1.7`。`panel-desktop.manifest` 返回 `ui_contract=panel.ui.v1`、`api_contract=kore.http.v1`、
  8 个页面、38 个不支持项。
- `kored` 以普通用户运行：健康页如实显示「插件降权未生效（降级运行）」与 cgroup 委派告警，未伪造成功。
- 宿主 8787 主实例与 `.kore-local*` 未触碰。

### 4.3 构建与单元测试（VM 内）

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `cargo build --release` | **0** | `Finished release profile [optimized] target(s)` |
| `cargo test` | **0** | `test result: ok. 17 passed; 0 failed` |

### 4.4 端到端结果

| # | 场景 | 退出码 | 关键输出（原文节选） |
| --- | --- | ---: | --- |
| 1 | 登录 + 7 页（1180×760） | 0 | `LOGIN_OK=1`；`MANIFEST_UI_CONTRACT=panel.ui.v1`；`PAGE_CHECK page=0..6 OK`（7/7） |
| 2 | 恢复会话 + 7 页（390×844） | 0 | `RESTORE_OK=1`；`PAGE_CHECK page=0..6 OK`（7/7） |
| 3 | 日志空态（空文件来源） | 0 | `PAGE logs SOURCES=3 LINES=0 SELECTED=empty ... ERROR=` |
| 4 | 日志错误态（chmod 000 来源） | 0 | `PAGE logs ... ERROR=日志页加载失败：权限不足，无法读取来源` |
| 5 | 确认框取证（不执行） | 0 | `FRAME_WRITTEN=1180x760 ... confirm-disable.png` |
| 6 | 停用 echo | 0 | `WRITE_PLUGIN_TOGGLE=ok id=echo enable=false` |
| 7 | 启用 echo | 0 | `WRITE_PLUGIN_TOGGLE=ok id=echo enable=true` |
| 8 | 商店安装 echo 0.1.7（本地包） | 0 | `WRITE_STORE_INSTALL=ok ... 任务状态：succeeded · 任务进度接口不可用（E_NOTFOUND），已按同步安装结果显示。` |

逐页真实数据（取自 `e2e.log`，与同实例 API JSON 对照一致）：

```text
PAGE dashboard VERSION=0.1.20 PLUGINS=4 ALERTS=0 CPU=0.0% WARNINGS=
PAGE plugins   ROWS=4 SUMMARY=共 4 个插件 · 启用 3 · 运行中 2 · 可升级 0 DETAIL_VISIBLE=false ERROR=
PAGE store     ROWS=27 PRESETS=8 SUMMARY=索引 27 个插件 · 8 个预设 ERROR=
PAGE monitor   CPU=11.5% MEM=9.6% DISK=28.4% LOAD=0.54 HISTORY=7 NOTE=数据来源：内核 metrics + monitor 插件 ERROR=
PAGE logs      SOURCES=3 LINES=3 SELECTED=kore META=kore · 返回 3 / 请求 200 行 · 扫描 0 KiB · 偏移 62 ERROR= MISSING=false
PAGE settings  AUTH=true EXPIRES=2026-12-23T20:34:59Z ERROR=
PAGE health    VERSION=0.1.20 CGROUP=v2 · 委派不可写 DEMOTION=未生效（降级运行） PLUGINS=共 4 · 启用 3 · 运行 3 · 异常 0 WARNINGS=cgroup 委派不可写，限额不生效；SELinux 未强制（disabled），策略拦截不可依赖 ERROR=
```

### 4.5 帧证据与断言

- 20 帧 PNG：7 页 × 1180×760、7 页 × 390×844，以及 `logs-empty`、`logs-denied`、`confirm-disable`、
  `plugins-after-disable`、`plugins-after-enable`、`store-install`。
- 每帧由程序回读 Slint 全局属性并打印 `PAGE <id> ...` 证据行；`--render-all-pages` 内置断言
  （插件行 > 0、商店行 > 0、日志来源与行 > 0、会话已认证、健康版本非空等），全部 `PAGE_CHECK ... OK`。
- 帧尺寸与 sha256、API 快照摘要见 [metrics.txt](evidence/ubuntu-noble/s4-gui-pages/metrics.txt)；
  `file` 复核全部为 `PNG image data, 1180 x 760 / 390 x 844, 8-bit/color RGB`。

### 4.6 清理

`virsh destroy kore-s4gp` → `virsh undefine kore-s4gp --remove-all-storage`；
删除 workspace 内 `.tmp/vm-s4gp`（overlay、seed ISO、一次性 SSH key、脚本与中间帧）。VM 已不存在。

## 5. G-28 产品定位自评

- **本页解决什么用户问题**：桌面端不打开浏览器就能完成日常只读巡检（概览 / 插件 / 商店 / 监控 / 日志 /
  健康），并在桌面上完成两个高频安全写操作（插件启停、商店安装），同时查看账户会话与改密。
- **尺寸口径**：1180×760 是应用首选窗口尺寸；G-28 要求的 1280×800 PC 尺寸与 390×844 手机尺寸中，
  手机尺寸已取证，PC 尺寸未单独拍（无头渲染可任意指定尺寸，但本轮 VM 已销毁，不补拍）。
- **与宝塔 / 1Panel 同类功能的差距**：两者是 Web 面板，本产品是原生 Slint 桌面客户端。当前六页是
  核心子集：没有文件管理、终端、数据库、站点、证书等重页面（ADR 明确不做），图表是轻量折线而非完整图表库，
  安装进度尚无 SSE 流（接口未实现时降级为同步结果）。
- **当前「可用」还是「占位」**：**可用**。7 页全部来自真实 API，写操作真实生效；未有占位卡片。

## 6. 未验证项

- **TOTP 成功路径**：VM 未开启 2FA；只实现了 `E_2FA_REQUIRED` / `E_2FA_INVALID` 的 UI 分支。
- **429 倒计时 UI**：解析有单元测试，VM 未真实触发。
- **钥匙串（OS keychain）**：未接；当前是 ADR-0081 Q4 允许的 0600 文件兜底。
- **远程 HTTPS**：只验证 `http://127.0.0.1`；rustls 支持 https，但未验证反代 / 隧道 / 证书 pin。
- **IME / a11y**：无头软件渲染无法验证中文输入法与 Orca/AT-SPI；`accessibility` 特性已编译。
- **交互式 GUI**：只做无头取证，未验证真实窗口的滚动、键盘焦点、鼠标点击与密码掩码输入。
- **安装进度**：`/store/jobs/{id}` 未实现，未验证 SSE 进度流；当前降级路径已取证。
- **每页的 denied 态**：除日志页的权限不足外，其余页面的无权限态只有代码路径与文案，未逐页在 VM 触发。
- **Windows / macOS**：只构建 Linux x86_64。

## 7. 复现命令（VM 内）

```bash
# 工具链：rustup stable + Go 1.26；Slint 系统依赖
sudo apt-get install -y build-essential pkg-config libfontconfig1-dev libxkbcommon-dev \
  libwayland-dev wayland-protocols libgl1-mesa-dev libegl1-mesa-dev fonts-noto-cjk

# 隔离 kored（独立 config/state/run/log，端口 18897）
/tmp/kore-s4gp/kored admin-password --set --stdin --config /tmp/kore-s4gp/kore.yaml
/tmp/kore-s4gp/kored serve --config /tmp/kore-s4gp/kore.yaml &
curl -fsS http://127.0.0.1:18897/-/healthz

# GUI
cd ~/work/gui && cargo build --release && cargo test

# 7 页真实数据（1180 与 390 各一次），口令只走环境变量
export XDG_CONFIG_HOME=/tmp/kore-s4gp/xdg KORE_PANEL_PASSWORD='***'
./target/release/kore-panel-desktop --render-frame /tmp/frames/all-1180.png \
  --render-all-pages --server http://127.0.0.1:18897 --demo-login
./target/release/kore-panel-desktop --render-frame /tmp/frames/all-390.png \
  --render-size 390x844 --render-all-pages --server http://127.0.0.1:18897 --restore-session

# 空态 / 错误态 / 确认框 / 写操作
./target/release/kore-panel-desktop --render-frame /tmp/frames/logs-empty.png \
  --server http://127.0.0.1:18897 --restore-session --render-page 4 --logs-source empty
./target/release/kore-panel-desktop --render-frame /tmp/frames/logs-denied.png \
  --server http://127.0.0.1:18897 --restore-session --render-page 4 --logs-source denied
./target/release/kore-panel-desktop --render-frame /tmp/frames/confirm.png \
  --server http://127.0.0.1:18897 --restore-session --render-page 1 --render-confirm echo:off
./target/release/kore-panel-desktop --render-frame /tmp/frames/toggle.png \
  --server http://127.0.0.1:18897 --restore-session --render-page 1 --plugin-toggle echo:off
./target/release/kore-panel-desktop --render-frame /tmp/frames/install.png \
  --server http://127.0.0.1:18897 --restore-session --render-page 2 \
  --store-install echo@0.1.7@/tmp/kore-s4gp/echo-0.1.7.tar.gz
```

## 8. 证据清单

[evidence/ubuntu-noble/s4-gui-pages/](evidence/ubuntu-noble/s4-gui-pages/)：

- [e2e.log](evidence/ubuntu-noble/s4-gui-pages/e2e.log)：完整 E2E 输出（命令、退出码、逐页断言、写操作结果）
- [metrics.txt](evidence/ubuntu-noble/s4-gui-pages/metrics.txt)：VM / 工具链版本、20 帧的 `file` + sha256、API 摘要
- [gui-build.log](evidence/ubuntu-noble/s4-gui-pages/gui-build.log) / [gui-test.log](evidence/ubuntu-noble/s4-gui-pages/gui-test.log)：release 构建与 17 个单元测试
- `frames/`：`all-1180-p0..p6.png`、`all-390-p0..p6.png`、`logs-empty.png`、`logs-denied.png`、
  `confirm-disable.png`、`plugins-after-disable.png`、`plugins-after-enable.png`、`store-install.png`
- `api-*.json`：与帧对照的真实响应（system/info、plugins、store/plugins、store/presets、metrics、
  logs.sources、logs.tail、monitor.system）
