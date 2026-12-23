> 状态: 已取证（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4（桌面面板 GUI）与 G-28
> 归属: `panel-desktop-g28`（verifier；G-09：独立于实现者 `s4-slint-gui` / `s4-gui-http` / `s4-gui-pages`）· 日期: 2026-12-23
> Timeline: `tree-55511702ab6ffe3f`，tasks=`verify`（未收到具体 task id）· gate: G-07 / G-09 / G-12 / G-28 / G-29
> 结论: **PASS（G-28 双端帧证据齐全）**。18 帧全部来自隔离实例的真实数据，尺寸逐一核对；IME / a11y / 交互式窗口 / 多平台未验证（§8）。

# 0018 · G-28：桌面面板 GUI 双端帧证据（独立验证）

> 写域：本报告与 `evidence/ubuntu-noble/panel-desktop-g28/`、`.agents/verify/screenshots/` 下的帧文件。
> 纪律：只读源码，未改任何代码；未 commit / push；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；
> 未装宿主系统包；未使用 X11。全部构建 / 运行 / 渲染在临时 Ubuntu 24.04 VM `kore-pdg28` 内完成，用后已销毁（§11）。

## 0. 结论先行

- 在 VM 内完成 `kore`（kored 0.1.20）、`panel-desktop` L3 插件 dist 与 Slint GUI 的 release 构建；GUI 二进制
  **14,222,568 B（约 13.56 MiB）**，在 ADR-0081 Q6 的 ≤15 MiB 客户端预算内；`cargo test --release` **17 passed / 0 failed**。
- 起隔离 `kored`（独立 config / state / run / log 全在 `/tmp`，端口 **18897**，临时管理员凭据只存在 VM 内 0600 文件），
  安装并启用 `panel-desktop 0.1.0`、`logs 0.5.5`、`monitor 0.7.0`、`echo 0.1.7` 四个真实插件。
- 7 个桌面页 × **1280×800（G-28 PC 尺寸）** 与 **390×844（手机尺寸）**，另加登录页双尺寸、登录错误态与日志页错误态，
  共 **18 帧 PNG**；`PAGE_CHECK page=0..6` 在两种尺寸下均 **14/14 OK**，`file` + PNG 头解析核对宽高 **全部正确**。
- 帧已落 `kore/.agents/verify/screenshots/`，命名 `panel-desktop-<page>-desktop-20261223.png` / `-mobile-`；
  原始帧、日志与 API 快照在 [evidence/ubuntu-noble/panel-desktop-g28/](evidence/ubuntu-noble/panel-desktop-g28/)。

## 1. 快照

| 仓库 | HEAD | 分支 | 说明 |
| --- | --- | --- | --- |
| `kore` | `e884a6f` | `main` | `cmd/kored/main.go` 的 `version = "0.1.20"`，协议 `kore.plugin.v1` |
| `kore-plugin-panel-desktop` | `d70c0b6` | `main` | L3 插件 + `gui/`（Slint 1.19.1，GUI 与插件同一版本线 v0.1.0） |

## 2. 环境

| 项 | 值 |
| --- | --- |
| VM | `kore-pdg28`；Ubuntu 24.04.5 LTS；kernel `6.8.0-147-generic`；8 vCPU / 5923 MiB；40 GiB qcow2 overlay（backing `/mnt/data/vm/kore-evidence/noble.img`） |
| 虚拟化 | libvirt/KVM `qemu:///system`，`default` 网络；DHCP `192.168.122.58` |
| Rust | rustc / cargo **1.100.1**（rustup stable） |
| Slint | **1.19.1**（Wayland 后端 + 软件渲染器 + `accessibility` 特性） |
| Go | **1.26.8** linux/amd64 |
| 其它 | Python 3.12.3、gcc 13.3、fontconfig / xkbcommon / Wayland / Mesa 开发库、`fonts-noto-cjk` |

**Node 24 + pnpm 未安装**：本卡的 GUI 测试是 Rust `cargo test`，不需要 Node；主壳 `web/dist` 使用仓库快照内已有构建产物，未在 VM 内重跑 Vite。

### 2.1 构建结果（VM 内，命令原文见证据日志）

| 命令 | 退出码 | 关键输出 |
| --- | ---: | --- |
| `go build ... -o kored ./cmd/kored` | **0** | `kored 0.1.20` / `协议 kore.plugin.v1`；二进制 11,145,378 B |
| `make dist GOWORK=<panel>/go.work` | **0** | `dist/panel-desktop-0.1.0.tar.gz`，sha256 `0de3289…881e56c6`，1,483,092 B |
| `cargo build --release` | **0** | `Finished release profile`；墙钟 **2m29s**；GUI 14,222,568 B |
| `cargo test --release` | **0** | `test result: ok. 17 passed; 0 failed; 0 ignored` |

日志：[build-kored-panel-dist.log](evidence/ubuntu-noble/panel-desktop-g28/build-kored-panel-dist.log)、
[build-gui.log](evidence/ubuntu-noble/panel-desktop-g28/build-gui.log)、[cargo-test.log](evidence/ubuntu-noble/panel-desktop-g28/cargo-test.log)。

## 3. 隔离实例（G-29）

- 根目录 `/tmp/kore-pdg28`：`config.yaml`（0600）、`state/`、`run/`、`log/` 全在 `/tmp`；
  `server.addr = 127.0.0.1:18897`；管理员口令为 18 位随机 hex，只写 VM 内 `/tmp/kore-pdg28/admin.pw`（0600），
  本报告与证据中一律记 `***`。
- 索引：`~/kore-plugins/index`（宿主已验签索引的只读副本，27 个插件条目）；预设目录经 `KORE_PRESETS_DIR` 注入，
  `GET /api/v1/store/presets` 返回 **8** 个预设。
- `kored` 以普通用户 `kore` 运行（非 root），因此插件降权未生效、cgroup 委派不可写；健康页**如实显示**
  「插件降权未生效（降级运行）」与告警，未伪造成功。
- 安装 / 启用（`kored install --package` + `POST /api/v1/plugins/{id}/enable`，均 HTTP 200）：
  `panel-desktop 0.1.0`（VM 内构建）、`logs 0.5.5`、`monitor 0.7.0`、`echo 0.1.7`；最终 4 个启用，
  3 个 `ready`（`echo` 未被调用，保持 `stopped`）。
- `GET /-/healthz` → **200**。宿主 8787 主实例、`.kore-local*`、宿主 `bin/kored` 与其它 VM 均未触碰。
- 日志来源：`logs` 插件配置了 2 个来源（`kore` 可读、`denied` 被 `chmod 000`），用于正常与错误两条路径。

日志：[instance-setup.log](evidence/ubuntu-noble/panel-desktop-g28/instance-setup.log)、
[logs-plugin-config.log](evidence/ubuntu-noble/panel-desktop-g28/logs-plugin-config.log)、
[kored-restart-presets.log](evidence/ubuntu-noble/panel-desktop-g28/kored-restart-presets.log)。

> 口径说明：首轮实例未设 `KORE_PRESETS_DIR`，商店页 `PRESETS=0`（原始输出保留为
> [desktop-run1.log](evidence/ubuntu-noble/panel-desktop-g28/desktop-run1.log) /
> [mobile-run1.log](evidence/ubuntu-noble/panel-desktop-g28/mobile-run1.log)）；随后带该环境变量重启 `kored`，
> 最终交付帧的 `PRESETS=8`。其余证据均取自最终一轮。

## 4. 帧证据（18 张，实测宽高）

无头取证模式（`--render-frame`）由 `gui/src/main.rs` 提供：`--render-size`、`--render-view`、`--render-page`、
`--render-all-pages`、`--demo-login`、`--restore-session`、`--logs-source` 等；渲染走 Slint
`MinimalSoftwareWindow` + 软件渲染器，不需要显示会话。

| # | 帧 | 视图 | 实测尺寸 | 字节 |
| ---: | --- | --- | --- | ---: |
| 1 | `panel-desktop-login-desktop-20261223.png` | 登录 | 1280×800 | 1,177,754 |
| 2 | `panel-desktop-login-mobile-20261223.png` | 登录 | 390×844 | 187,470 |
| 3 | `panel-desktop-login-error-desktop-20261223.png` | 登录错误（真实验证码） | 1280×800 | 1,192,614 |
| 4 | `panel-desktop-dashboard-desktop-20261223.png` | 概览 | 1280×800 | 120,293 |
| 5 | `panel-desktop-dashboard-mobile-20261223.png` | 概览 | 390×844 | 90,294 |
| 6 | `panel-desktop-plugins-desktop-20261223.png` | 插件 | 1280×800 | 117,426 |
| 7 | `panel-desktop-plugins-mobile-20261223.png` | 插件 | 390×844 | 92,763 |
| 8 | `panel-desktop-store-desktop-20261223.png` | 商店 | 1280×800 | 160,129 |
| 9 | `panel-desktop-store-mobile-20261223.png` | 商店 | 390×844 | 138,089 |
| 10 | `panel-desktop-monitor-desktop-20261223.png` | 监控 | 1280×800 | 130,226 |
| 11 | `panel-desktop-monitor-mobile-20261223.png` | 监控 | 390×844 | 98,810 |
| 12 | `panel-desktop-logs-desktop-20261223.png` | 日志 | 1280×800 | 483,288 |
| 13 | `panel-desktop-logs-mobile-20261223.png` | 日志 | 390×844 | 179,439 |
| 14 | `panel-desktop-logs-error-desktop-20261223.png` | 日志错误态 | 1280×800 | 99,924 |
| 15 | `panel-desktop-settings-desktop-20261223.png` | 设置 | 1280×800 | 126,271 |
| 16 | `panel-desktop-settings-mobile-20261223.png` | 设置 | 390×844 | 123,693 |
| 17 | `panel-desktop-health-desktop-20261223.png` | 健康 | 1280×800 | 185,465 |
| 18 | `panel-desktop-health-mobile-20261223.png` | 健康 | 390×844 | 130,193 |

- `file` 全部为 `PNG image data, 1280 x 800 / 390 x 844, 8-bit/color RGB, non-interlaced`；
  PNG 头逐张解析 **0 mismatch**（17 张见 [dimension-check.log](evidence/ubuntu-noble/panel-desktop-g28/dimension-check.log)，
  日志错误态另由 `file` 核对为 1280×800）。
- sha256 清单：[frames.sha256](evidence/ubuntu-noble/panel-desktop-g28/frames.sha256)。
- 双端是**分别按两种视口尺寸真实渲染**，不是同图缩放；390×844 是桌面窗口按手机尺寸渲染，不是移动 App。

## 5. 逐页数据断言（回读 Slint 全局属性，取自最终一轮）

| 页 | 1280×800（desktop.log） | 390×844（mobile.log） |
| --- | --- | --- |
| 概览 | `VERSION=0.1.20 PLUGINS=4 ALERTS=0 CPU=40.0%` | `VERSION=0.1.20 PLUGINS=4 ALERTS=0 CPU=0.0%` |
| 插件 | `ROWS=4 SUMMARY=共 4 个插件 · 启用 4 · 运行中 1 · 可升级 0 DETAIL_VISIBLE=false` | `ROWS=4 SUMMARY=共 4 个插件 · 启用 4 · 运行中 3 · 可升级 0` |
| 商店 | `ROWS=27 PRESETS=8 SUMMARY=索引 27 个插件 · 8 个预设` | `ROWS=27 PRESETS=8` |
| 监控 | `CPU=11.4% MEM=9.0% DISK=15.2% LOAD=0.28 HISTORY=3 NOTE=数据来源：内核 metrics + monitor 插件` | `CPU=11.1% MEM=9.1% DISK=15.2% LOAD=0.28 HISTORY=3` |
| 日志 | `SOURCES=2 LINES=37 SELECTED=kore META=kore · 返回 37 / 请求 200 行 · 扫描 6 KiB · 偏移 6376` | `SOURCES=2 LINES=37 SELECTED=kore` |
| 设置 | `AUTH=true EXPIRES=2026-12-23T21:28:45Z` | `AUTH=true` |
| 健康 | `VERSION=0.1.20 CGROUP=v2 · 委派不可写 DEMOTION=未生效（降级运行） PLUGINS=共 4 · 启用 4 · 运行 3 · 异常 0 WARNINGS=cgroup 委派不可写，限额不生效；SELinux 未强制（disabled），策略拦截不可依赖` | 同左 |

- 每帧后紧跟 `PAGE_CHECK page=N OK`（两种尺寸各 7 条，共 14/14）。
- 登录帧回读：`LOGIN_OK=1`、`MANIFEST_UI_CONTRACT=panel.ui.v1`、`MANIFEST_PAGES=8`、`MANIFEST_UNSUPPORTED=38`、
  `SESSION_MODE=600`、`OVERVIEW_PLUGIN_COUNT=4`、`DISPLAYED_VERSION=0.1.20`。
- 与同实例 API 快照对照：[final-api-system-info.json](evidence/ubuntu-noble/panel-desktop-g28/final-api-system-info.json)
  （`version=0.1.20`）、[final-api-plugins.json](evidence/ubuntu-noble/panel-desktop-g28/final-api-plugins.json)（4 个插件）、
  [final-api-store-plugins.json](evidence/ubuntu-noble/panel-desktop-g28/final-api-store-plugins.json)（27 条）、
  [final-api-store-presets.json](evidence/ubuntu-noble/panel-desktop-g28/final-api-store-presets.json)（8 条）。
- 数值（CPU / 负载 / 运行中插件数）随采样时刻变化，属真实采样而非固定假数据。

## 6. G-28 产品定位自评（三问）

| 页 | ① 解决什么用户问题 | ② 与宝塔 / 1Panel 同类功能的差距 | ③ 可用还是占位 |
| --- | --- | --- | --- |
| 登录 | 桌面端复用同一 Web 登录（账号 + 口令 + 验证码挑战 + TOTP 分支），会话 0600 落盘，错误口令/验证码同屏闭环 | 两者是浏览器登录；本产品是原生桌面客户端，但钥匙串、多服务器分区未接 | **可用**（真实 HTTP；TOTP 成功路径未验） |
| 概览 | 不打开浏览器即可看到内核版本、插件计数、内存、未读告警、CPU / 磁盘 / 负载与运行时长 | 宝塔 / 1Panel 概览有更丰富的历史图表与告警详情；这里是只读摘要 | **可用**（真实只读数据） |
| 插件 | 列出已装插件、启用状态、生命周期 / 深度 / 能力与详情，并可启用/停用（确认后） | 对手有更完整的依赖管理、插件设置页和批量升级；这里详情为只读 + 单个启停 | **可用**（核心子集） |
| 商店 | 浏览 27 个索引插件与 8 个预设，按确认安装/升级，展示降级说明 | 对手有评分、截图、批量升级、安装进度流；这里 `/store/jobs/{id}` 未实现时降级为同步结果 | **可用**（安装走真实 API） |
| 监控 | CPU / 内存 / 磁盘 / 负载实时读数 + 上限 60 点的轻量折线 | 对手有长期留存、进程级排行、告警规则 UI；这里只做只读轻量指标 | **可用**（轻量） |
| 日志 | 选择来源、按级别着色、关键字过滤、行数上限与分页语义，含权限错误态 | 对手有跨文件搜索、下载/清理、审计检索；这里聚焦 tail + 过滤 | **可用**（只读） |
| 设置 | 主题切换、会话状态、改密、退出登录，并明确 2FA / 设备管理去 Web 面板 | 对手设置项更全；这里按 ADR 桌面子集主动裁剪 | **可用**（有限） |
| 健康 | 版本、OS/内核、cgroup、降权、supervisor、插件健康、路径与告警一屏体检 | 对手环境页偏“展示 + 一键修复”；这里只诊断、不改系统，且如实报告降级 | **可用**（只读诊断） |

## 7. 登录页与错误态

- **登录页**：1280×800 与 390×844 各一帧（静态渲染，不联网）；窄窗隐藏左侧品牌区、卡片宽度 = 窗口宽 − 32。
- **登录错误态**：错误口令后真实拉取验证码并渲染错误帧；证据行
  `LOGIN_OK=0`、`LOGIN_KIND=captcha-required`、`CAPTCHA_IMAGE=140x44 RGBA_BYTES=24640`、`CAPTCHA_QUESTION=4 + 8 = ?`、
  `DISPLAYED_LOGIN_ERROR=密码错误，请输入右侧验证码`。
- **日志页错误态**：`--logs-source denied` 指向 `chmod 000` 的来源，证据行
  `PAGE logs SOURCES=2 LINES=0 SELECTED= META= ERROR=日志页加载失败：权限不足，无法读取来源 MISSING=false`。

## 8. 未验证项

- **IME**：无头软件渲染下无法验证中文输入法（VM 无真实 Wayland 会话 / 输入法）。
- **a11y**：`accessibility` 特性已编译，但未接 AT-SPI / Orca 运行时验证。
- **交互式 GUI**：只做无头取证，未验证真实窗口的滚动、键盘焦点遍历、鼠标点击与密码掩码输入。
- **多平台**：只构建并运行 Linux x86_64；Windows / macOS 未验证。
- **钥匙串**：未接 OS keychain，当前是 ADR-0081 Q4 允许的 0600 文件兜底。
- **TOTP 成功路径与 429 倒计时 UI**：VM 未开启 2FA，也未触发限速；只覆盖了错误分支。
- **远程 HTTPS**：只验证 `http://127.0.0.1`；反代 / 隧道 / 证书 pin 未验证。
- **GUI 写操作**：插件启停与商店安装的确认框交互路径本轮未逐一点击（实例准备走的是 CLI/API）；相关帧与报告见实现者卡片。
- **GPU 渲染 / 真实桌面合成器**：只验证软件渲染器。

## 9. 证据索引

[evidence/ubuntu-noble/panel-desktop-g28/](evidence/ubuntu-noble/panel-desktop-g28/)：

- 18 帧 PNG + `frames.sha256` + `dimension-check.log`；
- `desktop.log` / `mobile.log`（最终一轮逐页断言）、`desktop-run1.log` / `mobile-run1.log`（无预设首轮）、
  `login-desktop.log` / `login-mobile.log` / `login-error.log` / `logs-error.log`；
- `vm-setup-apt-go.log` / `vm-setup-rust-extract.log` / `build-kored-panel-dist.log` / `build-gui.log` / `cargo-test.log`；
- `instance-setup.log` / `logs-plugin-config.log` / `kored-restart-presets.log` / `collect.log` / `vm-info.log`；
- `final-api-*.json`：system/info、plugins、store/plugins、store/presets、metrics、alerts、auth/session、
  panel-desktop.manifest / health、logs.sources / tail、monitor.system；
- `log/serve.out`：隔离实例运行日志（已核对不含口令 / token）。

G-28 截图目录：`kore/.agents/verify/screenshots/`（17 张 `panel-desktop-*`，含日志错误态）。

## 10. 复现命令（摘要）

```bash
# VM 内
cd ~/work/kore && go build -o ~/kored ./cmd/kored
cd ~/work/kore-plugin-panel-desktop && make dist GOWORK=$PWD/go.work
cd gui && cargo build --release && cargo test --release

# 隔离实例（独立 config/state/run/log，端口 18897；口令只写 /tmp 0600 文件）
printf '%s' "$PW" | ~/kored admin-password --set --stdin --config /tmp/kore-pdg28/config.yaml
~/kored install --package dist/panel-desktop-0.1.0.tar.gz --sha256 <hex> --config /tmp/kore-pdg28/config.yaml
KORE_PRESETS_DIR=~/kore-plugins/presets ~/kored serve --config /tmp/kore-pdg28/config.yaml &
# 登录 + 启用插件后
KORE_PANEL_PASSWORD='***' ./target/release/kore-panel-desktop \
  --render-frame /tmp/frames/all.png --render-size 1280x800 --render-all-pages \
  --server http://127.0.0.1:18897 --demo-login
./target/release/kore-panel-desktop --render-frame /tmp/frames/all390.png --render-size 390x844 \
  --render-all-pages --server http://127.0.0.1:18897 --restore-session
```

## 11. 清理

验证完成后执行：

```text
virsh destroy kore-pdg28        → 域已停止
virsh undefine kore-pdg28 --remove-all-storage
  → 已删除卷 'hda'(/mnt/data/vm/kore-pdg28/root.qcow2)
  → 已删除卷 'hdb'(/mnt/data/vm/kore-pdg28/seed.iso)
rm -rf /mnt/data/vm/kore-pdg28   → 目录不存在
virsh list --all                → 只剩既有的 tiny10-live / win11-live（均「关闭」，未触碰）
```
