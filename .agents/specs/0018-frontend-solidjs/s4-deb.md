> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 Q2 / OQ-8 / OQ-13（桌面 GUI 分发）
> 归属: s4-deb（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-31
> 结论: PASS（VM 内 `make deb` 两次 sha 一致；`dpkg -i` / `dpkg -L` / `xdg-mime` / 无头渲染 / `dpkg -r` / 二次安装全部 exit 0；arm64、AppImage、签名包未验证）

# 0018 · S4：桌面 GUI Debian/Ubuntu 安装包（`.deb`）

> 写域：`kore-plugin-panel-desktop/{packaging/**,Makefile,README.md,dist 产物}`；`kore` 内只写本报告。
> 纪律：未改 Go 插件、未改 `kore` 其它文件；未碰运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包、未跑宿主构建。构建与安装验证全部在临时 Ubuntu 24.04 VM `kore-s4deb` 内完成，用后已销毁。

## 0. 结论先行

在已有多平台中性 `tar.gz` 之外，新增 Debian/Ubuntu `.deb` 安装包（**不替换** `tar.gz`）：

- `kore-plugin-panel-desktop/packaging/deb/`：`DEBIAN/control.in`（模板，版本唯一来源是 `gui/Cargo.toml`）、`postinst` / `prerm` / `postrm`、`copyright`。
- `kore-plugin-panel-desktop/Makefile`：新增 `gui-build` 前置目标与 `make deb`；`make package` 行为不变（改为依赖 `gui-build`）。
- 产物：`dist/kore-panel_0.1.0_amd64.deb` + `.sha256`（`dist/` 已被 `.gitignore` 忽略，不入库）。
- 面板仓提交：`09e036d [agent:s4-deb] feat(packaging): 新增 Debian/Ubuntu .deb 安装包与 make deb`（未推送、未打 tag）。

最终产物（VM 内构建，已回拷宿主 `kore-plugin-panel-desktop/dist/`）：

```text
360c71199a6232c60989c47d2bc8be6d78791f2541e7429c3a96383a83b918ba  kore-panel_0.1.0_amd64.deb
5,411,708 字节（约 5.16 MiB）· Installed-Size: 13918 KiB
```

## 1. 包结构

### 1.1 生成方式

`make deb`（`kore-plugin-panel-desktop/Makefile:69-107`）：

1. `gui-build`：`cd gui && cargo build --release --locked`（与 `make package` 共用同一前置目标）。
2. 组装 staging `dist/deb/kore-panel/`：二进制、桌面条目、图标、文档、维护脚本。
3. 由 `control.in` 生成 `DEBIAN/control`：`@VERSION@` 取 `gui/Cargo.toml` 的 `version`；`@INSTALLED_SIZE@` 按 staging `usr/` 文件字节数向上取整 KiB（用 `find -printf '%s'` 而不是 `du`，避免文件系统块大小影响可复现性）。
4. 全量归一：目录 755、文件 644，二进制与维护脚本 755，所有条目 `touch -d @1700000000`。
5. `SOURCE_DATE_EPOCH=1700000000 dpkg-deb --build --root-owner-group -Zxz -z6`。
6. `sha256sum kore-panel_0.1.0_amd64.deb > kore-panel_0.1.0_amd64.deb.sha256`。

`Version` 不手写、不复制：control 是模板生成的，`gui/Cargo.toml` 是唯一版本真源。

### 1.2 包内布局（`dpkg-deb -c` 实测）

```text
drwxr-xr-x root/root         0 2023-11-14 22:13 ./
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/bin/
-rwxr-xr-x root/root  14235880 2023-11-14 22:13 ./usr/bin/kore-panel
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/applications/
-rw-r--r-- root/root       344 2023-11-14 22:13 ./usr/share/applications/kore-panel.desktop
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/doc/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/doc/kore-panel/
-rw-r--r-- root/root     13112 2023-11-14 22:13 ./usr/share/doc/kore-panel/README
-rw-r--r-- root/root      1306 2023-11-14 22:13 ./usr/share/doc/kore-panel/copyright
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/icons/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/icons/hicolor/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/icons/hicolor/scalable/
drwxr-xr-x root/root         0 2023-11-14 22:13 ./usr/share/icons/hicolor/scalable/apps/
-rw-r--r-- root/root       546 2023-11-14 22:13 ./usr/share/icons/hicolor/scalable/apps/kore-panel.svg
```

- 条目按路径排序，owner/group 统一 `root/root`，mtime 统一为 `SOURCE_DATE_EPOCH`（2023-11-14 22:13 UTC）。
- 二进制：`ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped`，BuildID `cad8d338…`，14,235,880 字节。

## 2. 控制文件

`dpkg-deb -I` 实测（`control` 776 字节）：

```text
Package: kore-panel
Version: 0.1.0
Architecture: amd64
Maintainer: pengtang1024 <pengtang1024@users.noreply.github.com>
Installed-Size: 13918
Depends: libc6, libgcc-s1, libfontconfig1, libfreetype6, libexpat1, libwayland-client0, libxkbcommon0
Recommends: fonts-noto-cjk, desktop-file-utils, xdg-utils
Section: admin
Priority: optional
Homepage: https://github.com/kore-pl/kore
Description: kore 桌面管理面板（kore desktop management panel）
 连接并管理 kore 服务器：插件、商店、监控、日志与健康检查。
 桌面端是 Slint + Wayland 的轻量原生 GUI，支持 kore-panel:// URL scheme。
 Connect to and manage kore servers: plugins, store, monitoring, logs and
 health. Lightweight native Slint + Wayland GUI with kore-panel:// URL scheme.
```

`Depends` 不是猜的：VM 内对 release 二进制跑 `ldd`，再对每个库 `dpkg -S` 反查属主包。

| 来源 | 动态库 | 属主包 |
| --- | --- | --- |
| ELF `NEEDED` | `libfontconfig.so.1` / `libfreetype.so.6` / `libexpat.so.1` | `libfontconfig1` / `libfreetype6` / `libexpat1` |
| ELF `NEEDED` | `libc.so.6` / `libm.so.6` / `libgcc_s.so.1` | `libc6` / `libc6` / `libgcc-s1` |
| 运行期 `dlopen`（`strings` 实测符号） | `libwayland-client.so.0` / `libxkbcommon.so.0` | `libwayland-client0` / `libxkbcommon0` |

`libz/libbz2/libpng/libbrotli` 是 fontconfig/freetype 的传递依赖，由 apt 解析，不重复列入。
`Recommends` 说明：`fonts-noto-cjk`（中文文案必须有 CJK 字形，否则显示豆腐块）、`desktop-file-utils`（`update-desktop-database`）、`xdg-utils`（`xdg-mime`）。

## 3. 安装 / 卸载行为

维护脚本约定：**幂等、尽力而为、永不阻断 dpkg**（始终 `exit 0`；工具缺失或命令失败只跳过）。

| 脚本 | 触发 | 行为 |
| --- | --- | --- |
| `postinst` | `configure` | `update-desktop-database -q /usr/share/applications`；`gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor`；仅当以普通用户身份运行时 `xdg-mime default kore-panel.desktop x-scheme-handler/kore-panel`（root 下写会落到 `/root`，无意义，故跳过） |
| `prerm` | `remove` / `upgrade` / `deconfigure` | 仅普通用户：若当前 scheme 默认是本包，则从 `$XDG_CONFIG_HOME/mimeapps.list` 与 `$XDG_DATA_HOME/applications/mimeapps.list` 精确删除 `x-scheme-handler/kore-panel=kore-panel.desktop` 一行，不动其它关联 |
| `postrm` | `remove` / `purge` | 文件已删，再次刷新 desktop 数据库与图标缓存，清掉 scheme 关联缓存 |

`kore-panel://` 关联机制：系统级关联来自 `.desktop` 的 `MimeType=x-scheme-handler/kore-panel;` + `update-desktop-database` 生成的 `mimeinfo.cache`；用户级默认关联只在用户会话内写。VM 内实测安装后查询返回 `kore-panel.desktop`，卸载后查询为空。

## 4. VM 证据

### 4.1 环境

- VM：`kore-s4deb`，Ubuntu 24.04.5 LTS x86_64，4 vCPU，3915 MiB；30 GiB qcow2 overlay，base `/mnt/data/vm/kore-evidence/noble.img`（只读 backing）；cloud-init NoCloud seed + 一次性 ed25519 key；`virt-install --import --graphics none --network network=default`（经 `dsh-root`，`VIRT_INSTALL_EXIT=0`）。
- 宿主已有域 `tiny10-live` / `win11-live` 全程关闭，未触碰；VM 用后 `virsh destroy` + `virsh undefine --remove-all-storage`（`DESTROY_EXIT=0`、`UNDEFINE_EXIT=0`）。
- VM 内 apt：`build-essential pkg-config libfontconfig1-dev libxkbcommon-dev libwayland-dev wayland-protocols libgl1-mesa-dev libegl1-mesa-dev fonts-noto-cjk curl file desktop-file-utils xdg-utils make gcc dpkg-dev lintian ca-certificates` → `APT_EXIT=0`。
- Rust 工具链：`rustc 1.99.1` / `cargo 1.99.1`（官方 stable）。**环境说明**：VM 内直连 `static.rust-lang.org` 与 `index.crates.io` 超时，故使用宿主已有的官方 toolchain 拷入 VM、crates 走 rsproxy 镜像（只写 VM 的 `~/.cargo/config.toml`，**不进仓库**）。这是 VM 网络限制的绕行，不影响仓库内容与产物。

### 4.2 构建与可复现

```text
$ make deb
== 构建桌面 GUI（gui，release，版本 0.1.0）==
cd gui && cargo build --release --locked
    Finished `release` profile [optimized] target(s) in 2m 02s   # 冷构建
...
dpkg-deb: building package 'kore-panel' in 'dist/kore-panel_0.1.0_amd64.deb'.
360c71199a6232c60989c47d2bc8be6d78791f2541e7429c3a96383a83b918ba  kore-panel_0.1.0_amd64.deb
DEB1_EXIT=0

$ make deb   # 第二次（cargo 增量）
360c71199a6232c60989c47d2bc8be6d78791f2541e7429c3a96383a83b918ba  kore-panel_0.1.0_amd64.deb
DEB2_EXIT=0
```

两次构建 **sha256 完全一致**。时间戳是可控制的：staging 全量 mtime 归一 + `SOURCE_DATE_EPOCH` 让 dpkg-deb 的 ar/tar 成员时间固定，无需「最大努力」降级。
另：`make -n package` 在宿主展开正常，`make package` 的 recipe 除前置目标外未改动；本次未重跑 tar.gz 打包（其 VM 证据见 `s4-packaging.md`）。

### 4.3 安装 / URL scheme / 渲染

```text
$ sha256sum -c kore-panel_0.1.0_amd64.deb.sha256
kore-panel_0.1.0_amd64.deb: OK                       SHA256_EXIT=0

$ sudo dpkg -i dist/kore-panel_0.1.0_amd64.deb
Setting up kore-panel (0.1.0) ...                    DPKG_I_EXIT=0

$ dpkg -L kore-panel                                DPKG_L_EXIT=0
/usr/bin/kore-panel
/usr/share/applications/kore-panel.desktop
/usr/share/doc/kore-panel/README
/usr/share/doc/kore-panel/copyright
/usr/share/icons/hicolor/scalable/apps/kore-panel.svg

$ desktop-file-validate /usr/share/applications/kore-panel.desktop
                                                    DESKTOP_VALIDATE_EXIT=0
$ xdg-mime query default x-scheme-handler/kore-panel
kore-panel.desktop                                  SCHEME_EXIT=0

$ kore-panel --render-frame /tmp/kore-deb-frame.png
FRAME_WRITTEN=1180x760 PATH=/tmp/kore-deb-frame.png NONZERO_PIXELS=896800/896800 PAGE=-
                                                    RENDER_EXIT=0
/tmp/kore-deb-frame.png: PNG image data, 1180 x 760, 8-bit/color RGB, non-interlaced
FRAME_BYTES=985436
```

文件权限实测：`/usr/bin/kore-panel` 755 root:root；`.desktop` / `.svg` / `copyright` / `README` 644 root:root。

### 4.4 卸载、残留与二次安装

```text
$ sudo dpkg -r kore-panel                           DPKG_R_EXIT=0
CLEAN /usr/bin/kore-panel
CLEAN /usr/share/applications/kore-panel.desktop
CLEAN /usr/share/icons/hicolor/scalable/apps/kore-panel.svg
CLEAN /usr/share/doc/kore-panel
$ xdg-mime query default x-scheme-handler/kore-panel
（空输出）                                          POST_SCHEME_EXIT=0
$ dpkg -l kore-panel | tail -1
rc  kore-panel  0.1.0  amd64  kore 桌面管理面板（kore desktop management panel）

$ sudo dpkg -i dist/kore-panel_0.1.0_amd64.deb       DPKG_I2_EXIT=0
FILES_AFTER_I2=16
$ xdg-mime query default x-scheme-handler/kore-panel
kore-panel.desktop                                  SCHEME2_EXIT=0

$ sudo dpkg -r kore-panel                           DPKG_R2_EXIT=0
$ xdg-mime query default x-scheme-handler/kore-panel
（空输出）                                          SCHEME3_EXIT=0
```

卸载后文件与 scheme 关联全部清理；二次安装 / 二次卸载均 exit 0，可重复执行。

### 4.5 lintian（可选记录）

`lintian kore-panel_0.1.0_amd64.deb` → `LINTIAN_EXIT=2`：

```text
E: kore-panel: no-changelog usr/share/doc/kore-panel/changelog.gz (native package)
W: kore-panel: maintainer-script-ignores-errors [postinst]
W: kore-panel: maintainer-script-ignores-errors [postrm]
W: kore-panel: maintainer-script-ignores-errors [prerm]
W: kore-panel: no-manual-page [usr/bin/kore-panel]
```

- 三个 `maintainer-script-ignores-errors` 是**有意为之**：本卡要求维护脚本失败不阻断 dpkg。
- `no-changelog` / `no-manual-page` 是已知的打包缺项（未要求 debian changelog 与 man page），本卡不补。

## 5. 未验证项

- **AppImage**：未做（本卡只要求 `.deb`）。
- **arm64**：`Architecture: amd64` 是任务指定值；未在 arm64 构建 / 安装验证。
- **签名包**：未做 `debsig` / apt 仓库签名；`dpkg -i` 直接安装，不经 apt 源。
- **真实桌面交互**：VM 无桌面会话，只验证 `--render-frame` 无头渲染；应用菜单双击、Wayland 窗口交互、浏览器拉起 `kore-panel://` 的真实链路未验证。GUI 当前也**不解析** URL 参数（深链接线属 GUI 后续切片）。
- **多平台**：只在 Ubuntu 24.04 amd64 验证；Debian stable、其它 Ubuntu 版本未跑。

## 6. 复现命令

```bash
# 宿主：把源码传进 VM（排除 .git/target/.tmp 等）
tar --exclude=.git --exclude=target --exclude=.tmp -czf - kore kore-plugin-panel-desktop \
  | ssh kore@<vm-ip> 'mkdir -p ~/work && tar -xzf - -C ~/work'

# VM 内（Ubuntu 24.04 + Rust stable + Slint 系统依赖 + dpkg-dev）
cd ~/work/kore-plugin-panel-desktop
make deb                              # → dist/kore-panel_0.1.0_amd64.deb(+.sha256)
make deb && sha256sum dist/*.deb       # 两次 sha256 必须一致

sudo dpkg -i dist/kore-panel_0.1.0_amd64.deb
dpkg -L kore-panel
xdg-mime query default x-scheme-handler/kore-panel   # kore-panel.desktop
kore-panel --render-frame /tmp/f.png
sudo dpkg -r kore-panel
xdg-mime query default x-scheme-handler/kore-panel   # 空
```
