# Slint 桌面管理面板可行性 Spike（Ubuntu 24.04 VM）

> 状态: 完成（有条件通过 / 部分项未验证）· 里程碑: M5 · 日期: 2026-12-23 · 执行者: slint-spike（verifier 角色）
> 关联: [ADR-0078](../../../docs/DECISIONS/0078-server-management-panel-is-a-plugin.md) §3.4.2 证伪条件①–④、[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)
> 纪律: 本 spike 不改 kore 主仓任何源码、不提交、不 push；所有构建/运行在一次性 Ubuntu 24.04 VM 的 `/tmp` 内完成，结束后 VM 已删除。
> 证据目录: [evidence/ubuntu-noble/slint-spike/](evidence/ubuntu-noble/slint-spike/)（原始日志、指标、源码、渲染帧）

## 1. 结论

**判定：PARTIAL / 有条件通过。** 在 Ubuntu 24.04 + Wayland 的临时 VM 内，Slint 1.19.1 + Material Components 1.1.0 可以编译、启动并真实渲染出一帧完整的中文管理面板骨架；Linux 构建链成立，体积优化后包体达标。但 ADR-0078 §3.4.2 的四条证伪条件中，①（web 内容/富文本）未测，② 的输入法与 a11y 运行时未验证，③ 只在 Linux 单平台验证且常驻内存处于红线边缘，④ 的维护性风险是真实的。

**建议：继续把 Slint 作为桌面面板候选（不立即换 webview 系），但 T3 落地 ADR 定稿前必须补三项验收**：真实桌面会话下的中文输入法与 Orca/a11y、Windows/macOS 构建链、以及"面板是否需要内嵌 web 内容"的产品判定。若确需内嵌网页或富文本编辑器，则应改选 webview 系（ADR-0078 §3.4.3）。

## 2. 环境

| 项 | 值 |
| --- | --- |
| VM | `kore-slint`，Ubuntu 24.04.5 LTS，kernel 6.8.0-147-generic，4 vCPU / 3915 MiB RAM / 20 GiB overlay |
| base | `/mnt/data/vm/kore-evidence/noble.img`（qcow2 backing） |
| Rust | rustup stable，rustc/cargo **1.100.1** |
| Slint | **1.19.1**（`slint` + `slint-build`，crates.io） |
| Material | **1.1.0**，`material.slint.dev/zip/material-1.1.0.zip`，76,014 B，sha256 `83c57b6f…d425`，62 个 `.slint` |
| 系统库 | libfontconfig1-dev、libxkbcommon-dev、libwayland-dev、wayland-protocols、libgl1/egl1-mesa-dev、gcc、weston 13.0.0、fonts-noto-cjk |
| 后端 | `backend-winit-wayland` + `renderer-software`（**未启用 X11 后端**，符合项目 Wayland 硬约束）；`accessibility` 特性开启 |

## 3. 步骤与退出码

1. **建 VM**：`cloud-localds` → `qemu-img create -F qcow2 -b noble.img` → `virt-install --import`。
   `EXIT[seed]=0`、`EXIT[qemu-img-create]=0`、`EXIT[virt-install]=0`；约 20s 拿到 DHCP 192.168.122.155；cloud-init `status: done`。
2. **装 Rust 与系统库**：`sh rustup-init.sh -y --profile minimal` → `EXIT[rustup]=0`；apt 安装上述开发库 → `EXIT[apt-install]=0`。
3. **最小工程**（`/tmp/slint-spike`）：`Cargo.toml`（slint/slint-build 1.19.1）+ `build.rs` + `ui/main.slint`（窗口 + 侧边导航 + 表单 + 表格）+ `src/main.rs`。
   - 首次构建 exit 101：缺 Slint 1.19.1 强制的 `compat-1-18` 特性 → 补上。
   - 第二次构建 exit 101：`VerticalLayout/HorizontalLayout/GridLayout` 是内建元素、不能从 `std-widgets.slint` import → 修正。
4. **纯 Slint 版**：`cargo build --release` → **exit 0**；渲染帧 `frame-pure-slint.png`。
5. **Material 组件**：下载并解压 ZIP（exit 0），`build.rs` 用 `CompilerConfiguration::with_library_paths` 把 `@material` 指到 `material-1.1.0/material.slint`，UI 改为 `MaterialWindow` + `NavigationDrawer` + `TextField` + `FilledButton` + `ElevatedCard` + `HorizontalDivider`。
   `cargo build --release` → **exit 0**（6.53s 增量，仅 1 条 drop-shadow 警告）；渲染帧 `frame-material.png`。
6. **无显示环境渲染取证**：`weston --backend=headless-backend.so` 起 Wayland 会话，`SLINT_BACKEND=winit-software` 运行应用；`weston-screenshooter` 因 `unauthorized` 不可用，改用 Slint 官方 `software_renderer`（`MinimalSoftwareWindow` + `Platform` 适配器）把同一个 `AppWindow` 渲染到 1100×700 缓冲，导出 PPM 后在宿主转 PNG。
   `EXIT[render]=0`，`NONZERO_PIXELS=770000/770000`，`FRAME_WRITTEN=1100x700`。
7. **清理**：`virsh destroy/undefine --remove-all-storage kore-slint`；删除 seed ISO 与本地 scratch。

## 4. 实测数字

| 指标 | 默认 release | 体积优化 release（`opt-level="z"` + LTO + panic=abort + strip） |
| --- | --- | --- |
| 冷构建墙钟（4 vCPU） | **127s**（cargo 2m 07s） | **103s**（cargo 1m 42s） |
| 构建 CPU / rustc 峰值 | user 424s / sys 24s / 1.14 GB | —（未单独采样） |
| 二进制 | 24,538,208 B（23.4 MiB）；strip 后 17.6 MiB | **10,469,784 B（约 10.0 MiB，stripped）** |
| 常驻 VmRSS（Weston headless 下运行 4s） | 27,360–27,632 KiB（3 次） | **22,988 KiB** |
| 线程 / 打开 fd | 6 / 22 | 6 / 22 |
| 启动到窗口 show | `SHOW_MS=0`（<1 ms） | `SHOW_MS=0` |

对照预算（ADR-0078 §3.4.2 / AGENTS.md G-03）：面板包 ≤15 MiB → 体积优化后**达标**；单常驻插件硬红线 24 MiB → 体积优化后 22.4 MiB **勉强在内**，默认 profile 27.4 MiB **超线**。

## 5. 四条证伪条件逐条判定

| 条件 | 判定 | 依据 |
| --- | --- | --- |
| ① 必须嵌入 web 内容或富文本编辑器 | **未判定** | 本 spike 未包含内嵌网页/富文本；Slint 无 webview 组件，若产品需要只能自建或换栈。管理面板以表单+表格为主时风险较低（ADR 原判断），但需产品侧确认。 |
| ② 渲染 / 输入法 / a11y 过不了验收 | **部分通过** | 渲染：两版 UI 均真实渲染成帧（含中文，需系统 CJK 字体）。输入法：**未验证**（headless 无 IME 会话）。a11y：`accessibility` 特性编译通过，**运行时未验证**（未接 AT-SPI/Orca）。 |
| ③ 包体/内存越预算或构建链断供 | **部分通过** | 包体：体积优化后 10.0 MiB ≤ 15 MiB；内存：22.4 MiB 贴近 24 MiB 红线；构建链：Linux 通过，Windows/macOS 未验证。 |
| ④ 停更、许可变化或团队维护不了 | **风险成立但未触发** | 组件库是 vendor ZIP（手动升级、须与 Slint 版本一起升），Slint 生态小众，无数据表格组件需自建；Material 1.1.0 要求 Slint ≥1.18（当前 1.19.1 满足），MIT 许可，2026-12 仍在发布。 |

## 6. 观察与建议

- **正面**：启动路径极短（窗口 show <1 ms）、单进程无 webview 运行时、二进制可在 10 MiB 级别、Wayland 原生、Material 3 组件覆盖导航/表单/按钮/卡片等主力形态，足以搭出面板骨架。
- **负面 / 风险**：常驻内存对 24 MiB 红线余量很小（软件渲染 + Material + CJK 字体缓存）；Material 库无数据表格，表格要自建；组件库升级是手工替换 ZIP；a11y 与 IME 是桌面面板的硬需求，本轮没有真实会话可验。
- **建议**：保持 Slint 候选，补验后再定稿；同时保留 webview 系对照（Tauri）作为①不成立时的退路。不建议现在就切换。

## 7. 未验证项

- 中文输入法（IME）在真实 Wayland 会话下的行为。
- 无障碍（AT-SPI / Orca 屏幕阅读器）运行时。
- Windows 10 1809+ / macOS 12+ 的构建、渲染与性能。
- GPU 渲染路径（femtovg / skia）；本轮仅软件渲染器。
- 嵌入 web 内容 / 富文本编辑器。
- 交互、滚动、动画的帧率与长时稳定性。

## 8. 证据清单

[evidence/ubuntu-noble/slint-spike/](evidence/ubuntu-noble/slint-spike/)：

- `metrics.txt`：完整命令、退出码、实测数字与注意事项
- `summary.log`：VM 环境、工具链、Material 校验和、动态依赖
- `frame-pure-slint.png` / `frame-material.png`：1100×700 真实渲染帧
- `project/`：`Cargo.toml`、`build.rs`、`ui/main.slint`（Material 版）、`ui/main-pure-slint.slint.bak`、`src/main.rs`、`src/bin/render_frame.rs`
- `logs/`：weston 与应用运行日志
