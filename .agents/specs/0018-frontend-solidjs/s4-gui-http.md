> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4（桌面 GUI 认证与概览）
> 归属: s4-gui-http（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-28 / G-29
> 结论: PASS（VM 内构建、单元测试、真实登录、manifest 契约校验、概览数据、会话恢复、0600 权限拒绝、错误口令帧全部有退出码与帧证据；钥匙串 / TOTP 成功路径 / 远程 HTTPS / IME / a11y 未验证）

# 0018 · S4：Slint GUI 接入真实 HTTP 认证与会话（登录 + 概览）

> 写域：`kore-plugin-panel-desktop/gui/**`；本报告是 `kore` 内唯一改动。
> 纪律：未改 Go 插件代码、未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；未使用 X11（无头渲染 + 软件渲染器，正常 GUI 只启用 Wayland 后端）。全部构建 / 运行 / 登录验证在临时 Ubuntu 24.04 VM `kore-s4g2` 内完成，VM 已销毁。

## 0. 结论先行

**PASS（本卡范围：登录 + 概览页真实数据）。**

- Slint GUI 现在直连真实 `kored`：`POST /api/v1/auth/login`（账号 + 口令 + 验证码 + OTP 字段）、
  `GET /api/v1/auth/captcha`、`GET /api/v1/system/info`、`GET /api/v1/plugins`、
  `GET /api/v1/alerts`、`GET /api/v1/system/metrics`、`POST /api/v1/invoke/panel-desktop/panel-desktop.manifest`。
- 登录成功后先校验 `panel-desktop.manifest` 的 `ui_contract == panel.ui.v1`，再拉概览；
  概览帧里的**内核版本 0.1.18、插件数 1、告警 1、内存 19.1 MiB、磁盘 9.4 / 37.7 GiB、负载 0.58–0.67**
  全部来自真实实例（与 `api-*.json` 对照一致）。
- 会话 `kore_session` + `kore_csrf` 持久化到 `$XDG_CONFIG_HOME/kore/panel-desktop/session.json`，
  实测权限 **0600**；`chmod 644` 后被拒绝读取并给出 `chmod 600` 提示；登出后文件删除。
- 错误口令渲染出带真实验证码图片（140×44 PNG 解码成功）与「密码错误，请输入右侧验证码」的错误帧。
- 依赖保持精简：`ureq`（阻塞 HTTP + rustls）、`serde` / `serde_json`、`base64`、已有的 `png`；
  **未引入 tokio / reqwest**。

## 1. 模块与依赖

`gui/src/` 新增三个模块（`main.rs` 保留应用外壳与渲染取证）：

| 文件 | 职责 | 关键类型 |
| --- | --- | --- |
| `api.rs` | 请求封装：base URL 归一化、内存 cookie jar、CSRF 头、超时、错误体归一化、`Retry-After` 解析 | `ApiClient`、`ApiError` |
| `auth.rs` | 登录挑战状态机、验证码拉取、登出、manifest 契约校验、概览数据聚合 | `AuthService`、`LoginOutcome`、`ManifestInfo`、`Overview` |
| `session.rs` | `kore_session` / `kore_csrf` 的 0600 文件存取与权限校验 | `SessionStore`、`StoredSession`、`SessionError` |

`gui/Cargo.toml` 新增：`ureq = "2.12"`、`serde = { version = "1", features = ["derive"] }`、
`serde_json = "1"`、`base64 = "0.22"`；Slint 继续用 1.19.1 + Wayland 后端 + 软件渲染器。

## 2. 认证流程（`auth.rs`）

```text
POST /api/v1/auth/login {username,password,captcha_id,captcha_answer,otp}
  ├─ 200 → 保存 Set-Cookie(kore_session, kore_csrf) → manifest → 概览
  ├─ 428 E_CAPTCHA_REQUIRED → GET /auth/captcha → 显示图片/题面 → 重新提交
  ├─ 401 E_CAPTCHA_INVALID  → 刷新验证码 → 重新提交
  ├─ 401 且文案含「验证码」 → 首次口令错误，展开验证码
  ├─ E_2FA_REQUIRED / E_2FA_INVALID → 显示二次验证码输入
  ├─ 429 → 只显示 Retry-After 倒计时（UI Timer 递减），绝不自动重试
  └─ 401 其它 → 「账号或口令错误」
```

- 验证码图片是 `data:image/png;base64,...`：工作线程只做 base64 + PNG 解码成 RGBA 字节，
  Slint `Image` 在 UI 线程构造（避免跨线程持有渲染对象）。
- 所有 HTTP 调用都在后台线程（正常 GUI 模式）；UI 线程只处理 `invoke_from_event_loop` 回来的赋值。
- 写请求带 `X-Kore-CSRF`，值取自 `kore_csrf` cookie；登录 / 登出按契约豁免。
- 401 统一处理：清会话、回登录屏并提示「登录会话已过期」；登录尝试本身的 401 不触发全局登出。

## 3. 会话存储（`session.rs`）

- 路径：`$XDG_CONFIG_HOME/kore/panel-desktop/session.json`，缺省 `~/.config/...`。
- 内容只有 `{version, session:{origin,session,csrf,username,saved_at}}`——**不存口令、OTP、API token**。
- 写入：父目录 0700、临时文件 0600 + fsync + rename，写后回读校验权限。
- 读取：拒绝符号链接 / 目录；`mode & 0o077 != 0` 即拒绝，并提示 `chmod 600 <path>`。
- 登出：调用 `POST /api/v1/auth/logout` 后无论成败都清本地 cookie 并删除文件。
- **钥匙串未接**：VM 无 secret service，本卡按 ADR-0081 Q4 允许的 0600 文件兜底；
  登录屏底部明确显示「会话存储：本机 0600 文件（钥匙串未接入）」。

## 4. UI 接线

- `ui/state.slint`：新增全局 `PanelState`（登录态、错误、验证码图片、倒计时、概览数值与比例）。
  `main.slint` 重新导出该 global，Rust 侧用 `ui.global::<PanelState>()` 读写。
- `ui/login.slint`：表单提交携带 `server/username/password/captcha/otp`；验证码区在挑战后展开并显示真实图片；
  OTP 输入在 2FA 需要时出现；按钮在请求中 / 倒计时中禁用；错误区固定占位不抖动。
- `ui/shell.slint` + `ui/pages.slint`：顶栏服务器地址与账号来自会话；概览页显示
  内核版本、插件数、常驻内存、未读告警、CPU / 内存 / 磁盘 / 负载，并有 loading / error（可重试）/ 空 / 成功四态；
  系统卡片显示版本、服务器、运行时长、面板契约与数据来源。
- 其余页面（插件 / 商店 / 监控 / 日志 / 设置 / 健康）仍是占位骨架，留给下一张卡。

## 5. VM 验证

### 5.1 环境

| 项 | 值 |
| --- | --- |
| VM | `kore-s4g2`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，8 vCPU / 5923 MiB |
| base | `/mnt/data/vm/kore-evidence/noble.img`（qcow2 backing）+ 40 GiB overlay |
| Rust | rustup stable，rustc / cargo **1.100.1** |
| Go | **1.26.8**（宿主 `/usr/lib/go-1.26` 拷入 VM） |
| Slint / HTTP | Slint **1.19.1**、ureq **2.12.1** |
| 系统库 | build-essential、pkg-config、libfontconfig1-dev、libxkbcommon-dev、libwayland-dev、wayland-protocols、libgl1/egl1-mesa-dev、fonts-noto-cjk、weston |

### 5.2 隔离实例（G-29）

- `kored 0.1.18`（协议 `kore.plugin.v1`）在 VM 的 `/tmp/kore-s4g2` 内运行：独立 config / state / run / log，
  监听 `127.0.0.1:18897`，管理员临时口令只写 VM 内 `/tmp/kore-s4g2/admin.pw`（0600）；
  `/-/healthz` → **200**。宿主 8787 与 `.kore-local*` 未触碰。
- `panel-desktop` 插件以 `kored install --package ... --sha256 ...` 安装，`POST /api/v1/plugins/panel-desktop/enable` → 200，
  `panel-desktop.manifest` invoke → **200**（`ui_contract=panel.ui.v1`）。
- **环境口径差异（如实记录）**：面板仓 `info.json` / `manifest.json` 声明 `requires_kore ">=0.1.20 <0.2.0"`，
  而本次工作区 `kore` 源码版本是 **0.1.18**。为了让插件装进隔离实例，只在 **VM 内的仓库副本**把区间改为
  `>=0.1.18 <0.2.0` 并重建插件包；**宿主仓库未改**，协议与方法面未改。

### 5.3 构建与单元测试

| 命令（VM 内） | 退出码 | 关键输出 |
| --- | ---: | --- |
| `cargo build --release` | **0** | `Finished release profile`；**0 条 warning**；release 增量 1m06s |
| `cargo test` | **0** | `test result: ok. 11 passed; 0 failed` |

### 5.4 端到端结果

| # | 场景 | 退出码 | 关键输出（原文节选） |
| --- | --- | ---: | --- |
| 1 | 静态登录帧 | 0 | `FRAME_WRITTEN=1180x760 ... NONZERO_PIXELS=896800/896800` |
| 2 | 静态主壳帧 | 0 | 同上 |
| 3 | 真实登录 + manifest + 概览 | 0 | `LOGIN_OK=1`、`MANIFEST_UI_CONTRACT=panel.ui.v1`、`MANIFEST_PAGES=8`、`MANIFEST_UNSUPPORTED=38`、`OVERVIEW_KORE_VERSION=0.1.18`、`OVERVIEW_PLUGIN_COUNT=1`、`DISPLAYED_VERSION=0.1.18`、`DISPLAYED_PLUGIN_COUNT=1`、`SESSION_MODE=600` |
| 4 | 用保存的会话恢复 | 0 | `RESTORE_ORIGIN=http://127.0.0.1:18897`、`RESTORE_OK=1`、`DISPLAYED_VERSION=0.1.18`、`DISPLAYED_PLUGIN_COUNT=1` |
| 5 | 会话文件 `chmod 644` 后恢复 | **1** | `会话文件权限过宽（644）：已拒绝读取 ... 请执行 chmod 600 ... 后重试。` |
| 6 | 错误口令 | 0 | `LOGIN_OK=0`、`LOGIN_KIND=captcha-required`、`CAPTCHA_IMAGE=140x44 RGBA_BYTES=24640`、`CAPTCHA_QUESTION=7 + 9 = ?`、`DISPLAYED_LOGIN_ERROR=密码错误，请输入右侧验证码` |
| 7 | 登出 | 0 | `LOGOUT_OK=1`、`SESSION_FILE_EXISTS=0`、`SESSION_FILE_STILL_EXISTS=0` |

> 场景 3 的告警数 1 来自隔离实例重启时 lazy 插件进程被终止产生的真实告警
> （`api-alerts.json`: `插件 panel-desktop 意外退出 ... signal: terminated`），不是 GUI 造的假数据。

### 5.5 帧证据与断言

| 帧 | 尺寸 | 文件字节 | 用途 |
| --- | --- | ---: | --- |
| [overview.png](evidence/ubuntu-noble/s4-gui-http/overview.png) | 1180×760 | 118,516 | 真实登录后的概览（1180×760） |
| [overview-1280x800.png](evidence/ubuntu-noble/s4-gui-http/overview-1280x800.png) | 1280×800 | 119,885 | G-28 PC 尺寸 |
| [overview-390x844.png](evidence/ubuntu-noble/s4-gui-http/overview-390x844.png) | 390×844 | 89,985 | G-28 手机尺寸（窄窗口无横向溢出） |
| [restored.png](evidence/ubuntu-noble/s4-gui-http/restored.png) | 1180×760 | 118,267 | 会话文件恢复后的概览 |
| [login-error.png](evidence/ubuntu-noble/s4-gui-http/login-error.png) | 1180×760 | 999,808 | 错误口令 + 真实验证码图片 |

- `file` 复核全部为 `PNG image data, 1180 x 760 / 1280 x 800 / 390 x 844, 8-bit/color RGB`；
  非零像素 100%（渲染器确实画满整帧）。
- 「帧中存在真实版本号 / 插件数」的断言方式：① 程序回读 Slint 全局属性并打印
  `DISPLAYED_VERSION=0.1.18`、`DISPLAYED_PLUGIN_COUNT=1`；② 与同实例 `api-system-info.json`
  （`"version":"0.1.18"`）和 `api-plugins.json`（1 个插件）逐值对照；③ 人工查看帧 PNG（上图）确认
  概览卡片与系统卡片显示同样的 0.1.18 / 1。
- `sha256` 与每步命令见 [metrics.txt](evidence/ubuntu-noble/s4-gui-http/metrics.txt)
  与 [e2e.log](evidence/ubuntu-noble/s4-gui-http/e2e.log)；G-28 两帧的原始输出另见
  [demo-1280.log](evidence/ubuntu-noble/s4-gui-http/demo-1280.log) /
  [demo-390.log](evidence/ubuntu-noble/s4-gui-http/demo-390.log)。

### 5.6 清理

`virsh destroy kore-s4g2` → `virsh undefine kore-s4g2 --remove-all-storage`；
删除 `/mnt/data/vm/kore-s4g2.qcow2`、seed ISO、一次性 SSH key 与宿主 scratch。VM 已不存在。

## 6. G-28 产品定位自评

- **本页解决什么用户问题**：桌面端登录后一眼看到内核版本、插件数、内存、未读告警与 CPU / 磁盘 / 负载，
  不需要打开浏览器；错误口令与验证码挑战在同一屏内闭环。
- **与宝塔 / 1Panel 同类功能的差距**：两者是 Web 面板；本产品是原生 Slint 桌面客户端。
  当前概览是只读真实数据，缺少图表、告警详情、插件操作等；这些在后续卡片。
- **当前「可用」还是「占位」**：**登录与概览可用**（真实 HTTP / 会话 / 数据）；其余 6 页仍是占位骨架。

## 7. 未验证项

- **TOTP 成功路径**：VM 实例未开启 2FA；只实现了 `E_2FA_REQUIRED` / `E_2FA_INVALID` 的 UI 分支，未真实通过一次 TOTP。
- **429 倒计时 E2E**：口令错误后验证码挑战生效，不自动解验证码就无法走到第二次口令错误；
  `Retry-After` 解析有单元测试，UI 倒计时分支未在 VM 里真实触发。
- **钥匙串（OS keychain）**：未接；当前是 0600 文件兜底（ADR-0081 Q4 的显式兜底）。
- **远程 HTTPS**：只验证了 `http://127.0.0.1`；客户端支持 https（rustls + 系统根证书），未验证反代 / 隧道 / 证书 pin。
- **IME / a11y**：无头渲染无法验证中文输入法与 Orca/AT-SPI；`accessibility` 特性已编译。
- **正常交互式 GUI**：只在无头软件渲染下取证，未验证窗口交互、滚动、键盘焦点、密码掩码输入。
- **多服务器分区**：会话文件是单 origin；切换服务器会重建客户端，但没有多服务器并列 UI。
- **manifest 失败帧**：隔离实例里插件已安装启用，未渲染「插件未启用」错误帧（错误路径已实现）。
- **Windows / macOS**：只构建了 Linux x86_64。

## 8. 复现命令

```bash
# VM 内（已装工具链，见 5.1）
cd ~/work/kore-plugin-panel-desktop/gui
cargo build --release && cargo test

# 隔离 kored（见 5.2）后
export XDG_CONFIG_HOME=/tmp/kore-s4g2/xdg
KORE_PANEL_PASSWORD='***' ./target/release/kore-panel-desktop \
  --render-frame /tmp/frames/overview.png --demo-login --server http://127.0.0.1:18897
./target/release/kore-panel-desktop --render-frame /tmp/frames/restored.png --restore-session
KORE_PANEL_PASSWORD='***' ./target/release/kore-panel-desktop \
  --render-frame /tmp/frames/login-error.png --demo-login --server http://127.0.0.1:18897
./target/release/kore-panel-desktop --logout
```

口令只走环境变量 `KORE_PANEL_PASSWORD`，不接受命令行参数（避免进入进程列表与 shell 历史）。

## 9. 证据清单

[evidence/ubuntu-noble/s4-gui-http/](evidence/ubuntu-noble/s4-gui-http/)：

- `e2e.log`：完整 E2E 脚本输出（命令、退出码、每一行断言）
- `metrics.txt`：VM / 工具链版本、PNG `file` 与 sha256、API JSON 摘要
- `overview.png` / `overview-1280x800.png` / `overview-390x844.png` / `restored.png` / `login-error.png` / `static-login.png` / `static-shell.png`
- `demo-login.log` / `restore.log` / `perm.log` / `login-error.log` / `logout.log`：各场景原始输出
- `api-system-info.json` / `api-plugins.json` / `api-alerts.json` / `api-metrics.json`：与帧对照的真实响应
- `gui-build.log` / `gui-test.log`：构建（0 warning）与 11 个单元测试
