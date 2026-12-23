> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4（桌面 GUI 骨架）· 结论以正文为准
> 归属: s4-slint-gui（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-28 / G-29 · 结论: PASS（VM 内构建、渲染、启动、RSS 全绿；HTTP / IME / a11y / 多平台未验证）

# 0018 · S4：`kore-plugin-panel-desktop` Slint GUI 骨架

> 写域：`kore-plugin-panel-desktop/gui/**`（含 `gui/README.md`、`gui/.gitignore`）；`kore` 内只写本报告。
> 纪律：未改 Go 插件代码、未改 `kore` 其它文件；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；未使用 X11（只用 Wayland 后端 + 无头 Weston）；全部构建 / 渲染 / 启动验证在临时 Ubuntu 24.04 VM `kore-s4gui` 内完成，用后已销毁。

## 0. 结论先行

**PASS（骨架范围）。** 在 `kore-plugin-panel-desktop` 内新建了纯 Slint 的 Rust GUI 工程 `gui/`：
登录屏 + 主壳（7 个桌面支持页）可构建、可渲染、可在无头 Wayland 会话里正常启动；390px 宽窗口下无横向溢出。
本卡**不接 HTTP**：登录按钮只做空口令的本地校验后切换到主壳，所有页面都是占位骨架，不造业务数据。

VM 内实测（`kore-s4gui`，Ubuntu 24.04.5 LTS，4 vCPU / 4 GiB）：

| 指标 | 结果 |
| --- | --- |
| `cargo build --release`（clean，体积优化 profile） | **exit 0**，墙钟 **104 s**（cargo 自报 1m 44s；user 4m01s / sys 19s） |
| 二进制 | **12,016,688 B（约 11.46 MiB）**，ELF 64-bit PIE，stripped |
| `--render-frame`（5 种视图 / 尺寸） | 全部 **exit 0**，PNG 尺寸正确，非零像素 = 100% |
| 正常 GUI（无头 Weston + 软件渲染） | **可启动**，5 次采样 RSS 恒为 **24,784 KiB（约 24.2 MiB）**，VSZ 407,176 KiB，6 线程 |

对照 ADR-0081 Q6 的桌面客户端预算：包体 ≤15 MiB（目标 10）、RSS 目标 ≤32 MiB / 红线 ≤48 MiB → **均达标**。
注意 24 MiB 是「服务器常驻插件」红线，ADR-0081 已明确它**不适用于**桌面 GUI 客户端。

## 1. 工程结构

`gui/` 为独立 Cargo 工程（不参与根 module 的 Go 构建）：

```text
gui/
├── Cargo.toml           # slint / slint-build 1.19.1，png 0.17（仅渲染取证）
├── Cargo.lock           # 锁定版本，随仓提交
├── build.rs             # slint_build::compile("ui/main.slint")
├── .gitignore           # target/、.tmp/、*.png
├── README.md
├── src/main.rs          # GUI 入口 + --render-frame 无头取证
└── ui/
    ├── tokens.slint     # 设计令牌（唯一允许颜色字面量的文件）
    ├── components.slint # 图标 / 字段 / 按钮 / 导航项 / 菜单行 / 骨架线
    ├── login.slint      # 登录屏
    ├── pages.slint      # 7 个页面骨架 + 共享页面组件
    ├── shell.slint      # 顶栏 + 侧边导航 + 内容区 + 账户菜单
    └── main.slint       # AppWindow：登录屏 / 主壳切换
```

Slint 声明代码合计 1,512 行（`ui/*.slint`）；工程合计 1,750 行（另含 `src/main.rs` 235 行、`build.rs` 3 行）。

关键配置（`gui/Cargo.toml`）：

- `slint = "1.19.1"`，`default-features = false`，features = `std` / `backend-winit-wayland` / `renderer-software` / `compat-1-18` / `accessibility`——**只启用 Wayland 后端**，不引入 X11。
- `slint-build = "1.19.1"`。
- `[profile.release]`：`opt-level="z"`、`lto=true`、`codegen-units=1`、`panic="abort"`、`strip=true`（照 `slint-spike.md` 的体积达标配置）。

## 2. UI 页面

### 2.1 登录屏（`ui/login.slint`）

全部中文文案：品牌区（kore 标记 + 说明）、服务器地址（默认 `http://127.0.0.1:8787`）、账号（默认 `admin`）、口令、验证码占位（图片占位框 + 输入框）、二次验证码占位、错误提示区、登录按钮、页脚。

- 宽窗口（≥880px）左侧品牌面板 + 右侧 420px 登录卡；窄窗口隐藏品牌面板、卡片宽度 = 窗口宽 − 32px，并在卡内显示紧凑品牌头。
- 错误提示区固定占位，避免错误出现时布局跳动。
- `login-submitted` 回调切到主壳；**未发任何网络请求**。

### 2.2 主壳（`ui/shell.slint` + `ui/pages.slint`）

- **侧边导航 7 项**（顺序取自 `unsupported.json.supportedPageIds`）：概览 / 插件 / 商店 / 监控 / 日志 / 设置 / 健康。每项有 20×20 SVG path 图标、选中态（`bg2` + 左侧 2px primary 指示条）。
- **顶栏**：当前页标题、服务器地址胶囊（含状态点）、主题切换、账户菜单（账户设置 / 退出登录）。
- **内容区**每页一个骨架：
  | 页 | 骨架内容 |
  | --- | --- |
  | 概览 | 4 张统计卡（值均为 `—`，提示「等待连接服务器」）+ 加载态示例 |
  | 插件 | 搜索框 + 刷新 + 空态卡 + 占位列表 |
  | 商店 | 搜索 + 刷新索引 + 加载态 + 3 张骨架卡 |
  | 监控 | 4 张指标卡（值 `—`，进度 0）+ 趋势图占位（网格线 + 「等待监控数据」） |
  | 日志 | 搜索 + 筛选 + 级别 chips + 空态 |
  | 设置 | 外观（**主题切换可用**）、服务器地址行、关于 |
  | 健康 | 加载态 + 5 行检查项（均为「待检查 / —」） |
- 不造业务数据：所有数值是 `—`，没有假插件、假日志、假指标。

### 2.3 390px 窄窗口

`compact = self.width < 680px`：侧栏收成 58px 图标栏，页面内边距 16px，卡片按 2 列排。

像素级核对（390×844 渲染帧）：

- 内容区宽 332px，页面内容宽 300px；概览统计卡实测 2 列各 **142px**（像素游程 `75..216` / `231..372`），无横向溢出。
- 日志页 4 个 chip：4×56 + 3×8 = **248px ≤ 300px**；搜索框 + 筛选按钮同排不溢出。
- 登录卡 358px（390 − 32），所有字段、验证码行（104px 图片占位 + 输入框）均在卡内。

## 3. 令牌来源

`ui/tokens.slint` 是 `kore/spec/panel-ui/v1/tokens.json` 的手工投影（生成器尚未落地，README 已写明）：

- 颜色：`color.dark` / `color.light` 两套全部 17 个 `--kore-*` 值 + 派生 `onPrimary` / `shadowColor`。
- 间距：`space-1/2/3/4/6`；字号：`font-12/13/14/15/16/20/32`。
- 圆角：`radius-control=4px`、`radius-container=6px`。
- 度量：`topbar-h=48px`、`row-h=32px`、`touch=44px`；动效：150ms / 200ms。

规则检查：除 `ui/tokens.slint` 外，`ui/*.slint` 中颜色字面量 **0 处**（`grep '#[0-9A-Fa-f]{6}'` 逐文件核对）。
**未引 Material ZIP**：OQ-9（桌面视觉 Material 3 还是 kore 令牌重做）仍未拍板，本骨架只用 Slint 内建元素 + `std-widgets` 的 `ScrollView`。

## 4. VM 证据

### 4.1 环境与建 VM

- base：`/mnt/data/vm/kore-evidence/noble.img`（Ubuntu 24.04.5 cloud image）；20 GiB qcow2 overlay。
- cloud-init NoCloud seed：用户 `kore`、sudo NOPASSWD、一次性 ed25519 key；`virt-install --import --graphics none --noautoconsole --network network=default`（经 `dsh-root` 执行）。
- 结果：`virt-install EXIT=0`；DHCP `192.168.122.216`；`cloud-init status: done`；SSH OK。
- **未触碰任何运行中的 VM**（创建前 `virsh list` 无运行域）。

### 4.2 VM 内工具链

| 项 | 值 |
| --- | --- |
| OS / kernel | Ubuntu 24.04.5 LTS / 6.8.0-147-generic |
| CPU / RAM | 4 vCPU / 3915 MiB |
| Rust | rustup stable：rustc **1.100.1**（20ddd0171 2026-11-25）、cargo 1.100.1 |
| Slint | **1.19.1**（`slint` + `slint-build`，crates.io） |
| PNG 编码 | png 0.17.16 |
| 系统库 | build-essential、pkg-config、gcc、libfontconfig1-dev、libxkbcommon-dev、libwayland-dev、wayland-protocols、libgl1-mesa-dev、libegl1-mesa-dev、fonts-noto-cjk、weston |

**未装 X11 开发库 / 未启用 X11 后端**（项目硬约束）；正常启动用无头 Weston（Wayland）。

### 4.3 构建

```text
$ cargo clean && cargo build --release
Finished `release` profile [optimized] target(s) in 1m 44s
real 1m44.581s / user 4m1.465s / sys 19.319s
CLEAN_BUILD_EXIT=0 WALL_S=104
BINARY_BYTES=12016688
ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped
```

构建期间修掉的 Slint 编译错误（逐次 exit 101 → 最终 exit 0）：`id: root` 不是合法属性（用内建 `root`）、
全局令牌属性默认私有（改 `out property`）、`TextInput` 没有 `placeholder-text/color`（改为叠加提示 Text）、
`@children` 重复、百分比不能传给自定义 length 属性、Window 不能同时设 `width` 与 `min-width`（改 `preferred-width` + `min-width`）、
`vertical-alignment: end` 不是合法枚举值（`bottom`）、Icon 不支持 `vertical-alignment`。

### 4.4 渲染取证

`--render-frame <out.png>` 用 Slint 官方软件渲染路径：`MinimalSoftwareWindow` + `RepaintBufferType::ReusedBuffer`，
渲染到 `Rgb565Pixel` 缓冲后用 `png` crate 编码（RGB565 → 8 位 RGB）。

| 视图 | 尺寸 | PNG 字节 | 非零像素 |
| --- | --- | --- | --- |
| 登录 | 1180×760 | 988,434 | 896,800 / 896,800 |
| 主壳 · 概览 | 1180×760 | 100,453 | 896,800 / 896,800 |
| 登录 | 390×844 | 190,357 | 329,160 / 329,160 |
| 主壳 · 监控 | 390×844 | 58,893 | 329,160 / 329,160 |
| 设置 · 浅色主题 | 1180×760 | 82,296 | 896,800 / 896,800 |
| 主壳 · 概览（G-28 PC 尺寸） | 1280×800 | 102,059 | 1,024,000 / 1,024,000 |
| 登录（G-28 PC 尺寸） | 1280×800 | 1,180,751 | 1,024,000 / 1,024,000 |

`file` 复核：`PNG image data, 390 x 844, 8-bit/color RGB, non-interlaced`（其余同理）。
深色 / 浅色两套主题都真实渲染，主题切换在设置页与顶栏可用。

### 4.5 正常启动与常驻内存

```text
$ weston --backend=headless-backend.so --socket=wayland-kore --idle-time=0 &
$ WAYLAND_DISPLAY=wayland-kore SLINT_BACKEND=winit-software ./target/release/kore-panel-desktop &
GUI_RUNNING=1
RSS_KIB=24784  (×5，每 2s 一次)
PID 35075  RSS 24784  VSZ 407176  NLWP 6  kore-panel-desk
```

- 正常窗口路径在无头 Wayland 下成功创建并运行，软件渲染；`app.log` 无错误。
- 每 2 秒采样一次、共 5 次，RSS 稳定在 24,784 KiB，无增长。
- 未测试真实桌面合成器、GPU 渲染路径与交互帧率。

### 4.6 清理

`virsh destroy kore-s4gui` → `virsh undefine kore-s4gui --remove-all-storage`；删除 `/mnt/data/vm/kore-s4gui/`、seed ISO 与一次性 SSH key。VM 已不存在。

## 5. 未验证项

- **HTTP / 认证**：登录、会话 cookie、CSRF、验证码、TOTP、多服务器分区均未接；登录按钮只是本地空口令校验。
- **钥匙串**：未接（只存内存）。
- **IME**：中文输入法在真实 Wayland 会话下未验证（无头 Weston 无 IME）。
- **a11y**：`accessibility` 特性已编译，但未接 AT-SPI / Orca 运行时。
- **多平台**：只验证了 Linux x86_64；Windows / macOS 构建与渲染未验证。
- **Material 组件库**：未引入（OQ-9 未决），因此没有 Material 组件行为可验。
- **交互细节**：页面切换、主题切换、账户菜单可渲染；滚动、焦点遍历、键盘操作、密码掩码的实际输入未逐一验证。
- **性能**：只有一次 RSS 快照，没有 CPU / 首帧 / 长时稳定性数据。
- **URL scheme / 托盘**：OQ-13 的 A+B 启动方式未实现（本卡范围外）。

## 6. 复现命令

```bash
# 宿主：建 VM 后（见 4.1），把工程传进 VM
tar --exclude='gui/target' --exclude='gui/.tmp' -czf - gui | ssh kore@<vm-ip> 'tar -xzf - -C ~/work'
# VM 内
cd ~/work/gui && . ~/.cargo/env
cargo build --release
./target/release/kore-panel-desktop --render-frame /tmp/frame.png
./target/release/kore-panel-desktop --render-frame /tmp/frame-390.png --render-size 390x844 --render-view shell --render-page 3
./target/release/kore-panel-desktop --render-frame /tmp/light.png --render-view shell --render-page 5 --render-theme light
```

CLI：`--render-frame <out.png>`、`--render-size <宽>x<高>`、`--render-view <login|shell>`、`--render-page <0-6>`、`--render-theme <dark|light>`、`-h/--help`。
