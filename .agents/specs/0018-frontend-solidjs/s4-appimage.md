> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4 / Q2（桌面 GUI 分发）
> 归属: s4-appimage（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-31
> 结论: PASS（VM 内 `make appimage` 两次 exit 0 且 sha256 一致；`chmod +x` 后 `--render-frame` exit 0 且 PNG 非零；`--appimage-extract` 内容齐全；默认下载路径也跑通过，但最终 sha 对照使用复用的 appimagetool / runtime。签名、arm64、真实双击未验证）

# 0018 · S4：桌面 GUI 单文件 AppImage 分发

> 写域：`kore-plugin-panel-desktop/{packaging/appimage/**,Makefile,README.md,dist 产物}`；`kore` 内只写本报告。
> 纪律：未改 Go 插件代码、未改 `kore` 其它文件；未碰运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包、未跑宿主构建。构建与运行验证全部在临时 Ubuntu 24.04 VM `kore-s4ai` 内完成，用后已销毁。

## 0. 结论先行

在已有中性 `tar.gz` 与 `.deb` 之外，新增**单文件 AppImage**（免安装、任意发行版可执行）：

- `kore-plugin-panel-desktop/packaging/appimage/`：`AppRun` 入口、`build.sh` 构建脚本、桌面条目 / 图标（软链到 `packaging/` 的单一真源）、`.DirIcon` 用的 256×256 PNG。
- `kore-plugin-panel-desktop/Makefile`：新增 `make appimage`（依赖 `gui-build`），产物 `dist/kore-panel-<版本>-<架构>.AppImage` + `.sha256`。
- 面板仓提交：`4ed832b [agent:s4-appimage] feat(packaging): 新增单文件 AppImage 分发与 make appimage`（未推送、未打 tag）。

最终产物（VM 内构建，已回拷宿主 `kore-plugin-panel-desktop/dist/`）：

```text
f26c45e7e913f9af7bfb7f84f0040e9077114e7f7ee4485f76f47b59e205f338  kore-panel-0.1.0-x86_64.AppImage
7,494,136 字节（约 7.15 MiB）
```

## 1. 结构与构建

### 1.1 `packaging/appimage/` 文件

| 文件 | 作用 |
| --- | --- |
| `AppRun` | AppImage 入口（`sh`）：`HERE=$(dirname "$(readlink -f "$0")")` 后 `exec "$HERE/usr/bin/kore-panel" "$@"` |
| `build.sh` | 组装 AppDir、临时下载 appimagetool（不 vendor 进仓）、生成 AppImage |
| `kore-panel.desktop` | 软链 → `../kore-panel.desktop`（与 tar.gz / deb 同一真源，不复制） |
| `kore-panel.svg` | 软链 → `../kore-panel.svg` |
| `kore-panel.png` | 256×256 PNG（由 SVG 用 `rsvg-convert` 渲染）：`.DirIcon` 规范要求 PNG |

### 1.2 AppDir 布局（`--appimage-extract` 实测）

```text
squashfs-root/
├── .DirIcon -> kore-panel.png
├── AppRun                                 755
├── LICENSE                                644
├── kore-panel.desktop                     644
├── kore-panel.png                         644
├── kore-panel.svg                         644
└── usr/
    ├── bin/kore-panel                     755  （GUI release 二进制，stripped）
    └── share/
        ├── applications/kore-panel.desktop
        └── icons/hicolor/scalable/apps/kore-panel.svg
```

- 二进制：`ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped`，14,226,664 字节。
- AppImage 内条目 owner/group 统一 `root/root`，mtime 统一为 epoch `1700000000`。

### 1.3 `build.sh` 流程

1. 版本取 `gui/Cargo.toml` 的 `version`；架构取 `APPIMAGE_ARCH`（默认 `uname -m`，`amd64`→`x86_64`、`arm64`→`aarch64`）。
2. 要求 `gui/target/release/kore-panel-desktop` 已存在（`make appimage` 由 `gui-build` 前置目标保证）。
3. 在 `mktemp -d` 临时目录组装 AppDir；桌面条目 / 图标从 `packaging/` 单一真源装入根目录与 `usr/share` 对应位置。
4. 归一 mtime（`touch -d @1700000000`，可用 `SOURCE_DATE_EPOCH` 覆盖）与权限（目录 755、文件 644，`AppRun` 与二进制 755）。
5. 取得 appimagetool：默认下载 `https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-<arch>.AppImage` 到临时目录；`APPIMAGETOOL=/path` 可复用已有副本。
6. 有 FUSE 直接跑；无 FUSE（或设了 `APPIMAGE_EXTRACT_AND_RUN`）走 `--appimage-extract-and-run`。命令为 `ARCH=<arch> appimagetool --no-appstream ... <AppDir> <out>`。
7. 通过 `--mksquashfs-opt -all-time --mksquashfs-opt <epoch>` 固定 squashfs 内全部时间戳（可复现的关键，见 §2）。
8. 退出时 `trap` 删除临时目录；AppImage 不落仓。

### 1.4 `make appimage`

```make
APPIMAGE_ARCH ?= x86_64
APPIMAGE_FILE := $(DIST)/kore-panel-$(GUI_VERSION)-$(APPIMAGE_ARCH).AppImage

appimage: gui-build
	APPIMAGE_ARCH=$(APPIMAGE_ARCH) bash packaging/appimage/build.sh
	cd $(DIST) && sha256sum $(notdir $(APPIMAGE_FILE)) > $(notdir $(APPIMAGE_FILE)).sha256
```

`dist/` 已被 `.gitignore` 忽略，产物不入库。`APPIMAGE_RUNTIME_FILE=/path/runtime-x86_64` 可复用已下载的 type2 runtime（离线 / 受限网络）。

## 2. 可复现性

**结论：在固定 appimagetool 与 runtime 的前提下，两次构建字节级一致。**

- 仅归一 AppDir 条目 mtime 时，两次 `make appimage` 的 sha **不一致**（`4a96135c…` vs `1a3c0e06…`）。
- 差异定位：全文件 18 字节不同——16 字节是 runtime 内嵌的 squashfs MD5 摘要，2 字节在 squashfs 压缩 inode 表内；`--appimage-extract` 后 `diff -r` 两份内容**完全相同**。根因是 appimagetool 在打包时重建 `.DirIcon` 软链，其 mtime 为当前时间，落在 inode 元数据里。
- 修复：把 mksquashfs 的 `-all-time` 固定为 epoch（`1700000000`），所有 inode 时间戳统一。
- 修复后连续两次构建：`f26c45e7…` = `f26c45e7…`，`FINAL_BYTE_IDENTICAL=yes`。

**边界（如实登记）**：`appimagetool` 走 `continuous` 通道，工具版本变化会改变 squashfs 实现与内嵌 runtime，换版本**不保证** sha 一致；本次两次构建使用同一 appimagetool（continuous build 370，git `11d54c9`）与同一 runtime（sha256 `6c941c31…`，944,632 字节，从成功产物中提取）。不同 mksquashfs 版本、不同 CPU 架构也需重新验证。

## 3. VM 验证

### 3.1 环境

- VM：`kore-s4ai`，Ubuntu 24.04.5 LTS x86_64，内核 `6.8.0-147-generic`，4 vCPU，3915 MiB 内存，根分区 29G。
- 宿主 `virsh list --all` 先确认 **无运行中的域**（`tiny10-live` / `win11-live` 均关闭，全程未触碰）。
- base：`/mnt/data/vm/kore-evidence/noble.img`（Ubuntu 24.04 cloud image）；30 GiB qcow2 overlay `/mnt/data/vm/kore-s4ai.qcow2`。
- cloud-init NoCloud seed（用户 `kore`、sudo NOPASSWD、一次性 ed25519 key）；`virt-install --name kore-s4ai --memory 4096 --vcpus 4 --import --graphics none --noautoconsole --network network=default --os-variant ubuntu24.04`（经 `dsh-root`，`VIRT_INSTALL_EXIT=0`）。
- DHCP `192.168.122.132`；`cloud-init status --wait` → `status: done`。
- apt：`build-essential pkg-config libfontconfig1-dev libxkbcommon-dev libwayland-dev wayland-protocols libgl1-mesa-dev libegl1-mesa-dev fonts-noto-cjk curl file desktop-file-utils xdg-utils make gcc ca-certificates` → `APT_EXIT=0`；后为诊断补装 `squashfs-tools`、`librsvg2-bin`。
- Rust：宿主官方 toolchain `rustc 1.99.1` / `cargo 1.99.1` 拷入 VM。
- **VM 网络说明**：VM 内直连 `index.crates.io` 超时，crates 走 rsproxy 镜像（只写 VM 的 `~/.cargo/config.toml`，**不进仓库**）；GitHub runtime 下载也曾一次超时失败，故最终 sha 对照用 `APPIMAGETOOL` / `APPIMAGE_RUNTIME_FILE` 复用已知副本（`build.sh` 支持的正式入口）。
- 传入源码：`kore` + `kore-plugin-panel-desktop`，排除 `.git` / `target` / `.tmp` / `node_modules` / `bin` / `dist`（`kore/data` 少数运行态目录因属主权限不可读被 tar 跳过，与打包无关）。

### 3.2 构建

首次冷构建（`make appimage`，默认联网下载 appimagetool 与 runtime）：

```text
APPIMAGE1_EXIT=0        real 13m24.854s     # cargo 冷编译 352 个 crate + 工具下载
aeb9c87e…  kore-panel-0.1.0-x86_64.AppImage  7,485,944 字节   # .DirIcon 改 PNG 之前
```

最终脚本（复用工具 / runtime）连跑两次：

```text
=== make appimage 第 1 次 ===
FINAL1_EXIT=0   real 0m0.440s   NO_WARNINGS
f26c45e7e913f9af7bfb7f84f0040e9077114e7f7ee4485f76f47b59e205f338  kore-panel-0.1.0-x86_64.AppImage

=== make appimage 第 2 次 ===
FINAL2_EXIT=0   real 0m0.459s   NO_WARNINGS
f26c45e7e913f9af7bfb7f84f0040e9077114e7f7ee4485f76f47b59e205f338  kore-panel-0.1.0-x86_64.AppImage

FINAL_BYTE_IDENTICAL=yes
```

（0.44s 不含下载，只含增量 cargo 与打包；冷构建耗时见首次记录。）

### 3.3 运行

无 FUSE 可用路径用 `APPIMAGE_EXTRACT_AND_RUN=1`（VM 里 `/dev/fuse` 存在但未装 libfuse2）：

```text
$ chmod +x dist/kore-panel-0.1.0-x86_64.AppImage
$ APPIMAGE_EXTRACT_AND_RUN=1 ./dist/kore-panel-0.1.0-x86_64.AppImage --render-frame /tmp/f-final.png
FRAME_WRITTEN=1180x760 PATH=/tmp/f-final.png NONZERO_PIXELS=896800/896800 PAGE=-
RENDER_EXIT=0
/tmp/f-final.png: PNG image data, 1180 x 760, 8-bit/color RGB, non-interlaced
PNG_BYTES=985436
```

### 3.4 解包与校验

```text
$ ./dist/kore-panel-0.1.0-x86_64.AppImage --appimage-extract
EXTRACT_EXIT=0
lrwxrwxrwx .DirIcon -> kore-panel.png
-rwxr-xr-x AppRun
-rw-r--r-- kore-panel.desktop
-rw-r--r-- kore-panel.png
-rw-r--r-- kore-panel.svg
-rwxr-xr-x usr/bin/kore-panel
-rw-r--r-- usr/share/applications/kore-panel.desktop
-rw-r--r-- usr/share/icons/hicolor/scalable/apps/kore-panel.svg
squashfs-root/usr/bin/kore-panel: ELF 64-bit LSB pie executable, x86-64, ... stripped

$ sha256sum -c kore-panel-0.1.0-x86_64.AppImage.sha256
kore-panel-0.1.0-x86_64.AppImage: OK
```

补充记录：`unsquashfs -ll` 显示 squashfs 内目录权限为 `drwxr-xr-x`；`--appimage-extract` 解出的目录显示 700 是 AppImage runtime 解包时的 umask 行为（含 `squashfs-root` 本身），不是 AppDir 内容问题，FUSE 挂载使用的是 squashfs 内记录的权限。

### 3.5 清理

`virsh destroy kore-s4ai` → `virsh undefine kore-s4ai --remove-all-storage`（均 exit 0），删除 `/mnt/data/vm/kore-s4ai-seed.iso` 与工作区 `.tmp/s4ai/`（seed、一次性 SSH key、工具副本）。`virsh list --all` 复查只剩原有的两个关闭域，`/mnt/data/vm/` 无 `kore-s4ai` 残留。

## 4. 未验证项

- **签名**：未做 GPG 签名（appimagetool `--sign` / `--sign-key` 未验证）。
- **arm64**：只在 x86_64 构建与运行；`aarch64` 需要对应 appimagetool / runtime 与目标机，未验证。
- **真实双击 / 桌面集成**：VM 无桌面会话，只验证 `--render-frame` 无头渲染；应用菜单双击、Wayland 窗口交互、`kore-panel://` 由浏览器拉起的真实链路未验证（与 tar.gz / deb 两卡的已知限制相同）。
- **FUSE 挂载路径**：VM 未装 libfuse2，走的是 `--appimage-extract-and-run`；正常 FUSE 挂载运行未实测。
- **多发行版**：只在 Ubuntu 24.04 验证；AppImage 的目标是任意发行版，但 Debian stable / Fedora / Arch 等未跑。
- **更新信息 / zsync**：未嵌 `--updateinformation`，未生成 zsync 增量文件。
- **appimagetool 默认下载的稳定性**：默认路径跑通过（首次构建），但 VM 网络对 GitHub 资源不稳定，最终 sha 对照使用本地复用副本。

## 5. 复现命令

```bash
# 宿主：把源码传进 VM（排除 .git/target/.tmp/node_modules/bin/dist）
tar --exclude=.git --exclude=target --exclude=.tmp --exclude=node_modules --exclude=bin --exclude=dist \
  -czf - kore kore-plugin-panel-desktop | ssh kore@<vm-ip> 'mkdir -p ~/work && tar -xzf - -C ~/work'

# VM 内（Ubuntu 24.04 + Rust stable + Slint 系统依赖）
cd ~/work/kore-plugin-panel-desktop
make appimage                                  # → dist/kore-panel-0.1.0-x86_64.AppImage(+.sha256)
make appimage && sha256sum dist/*.AppImage      # 两次 sha256 必须一致

chmod +x dist/kore-panel-0.1.0-x86_64.AppImage
APPIMAGE_EXTRACT_AND_RUN=1 ./dist/kore-panel-0.1.0-x86_64.AppImage --render-frame /tmp/f.png
./dist/kore-panel-0.1.0-x86_64.AppImage --appimage-extract   # 检查 squashfs-root/

# 受限网络可复用已下载的工具与 runtime：
APPIMAGETOOL=/path/appimagetool-x86_64.AppImage \
APPIMAGE_RUNTIME_FILE=/path/runtime-x86_64 make appimage
```
