> 状态: 已完成（待 lead 验收）· 里程碑: M5 · 依据 ADR-0081 S4 / OQ-8 / OQ-13（桌面 GUI 分发）
> 归属: s4-packaging（implementer）· 日期: 2026-12-23 · gate: G-07 / G-12 / G-31 / G-29
> 结论: PASS（VM 内 `make package`、两次打包 sha 一致、解包校验、install / URL scheme / 渲染 / uninstall / 回滚全部有退出码与输出；deb / AppImage、多平台、真实双击交互窗口未验证）

# 0018 · S4：桌面 GUI 可安装分发产物（中性 tar.gz）

> 写域：`kore-plugin-panel-desktop/{packaging/**,Makefile,README.md,dist 产物}`；`kore` 内只写本报告。
> 纪律：未改 Go 插件代码、未改 `kore` 其它文件；未碰运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包、未跑宿主构建；全部构建 / 打包 / 安装验证在临时 Ubuntu 24.04 VM `kore-s4pkg` 内完成，用后已销毁。

## 0. 结论先行

在 `kore-plugin-panel-desktop` 增加 `packaging/` 与 `make package`：在 `gui/` 做 `cargo build --release --locked`，把 GUI 二进制、`.desktop` 条目、SVG 图标、安装 / 卸载脚本、`LICENSE`、`README.md` 打成中性 `tar.gz` 并生成 sha256。VM 内实测：**两次打包（含 `cargo clean` 后重建）字节级一致**，解包内容与 sha256 正确；`install.sh` 后 `xdg-mime query default x-scheme-handler/kore-panel` 返回 `kore-panel.desktop`、`desktop-file-validate` 通过、`~/.local/bin/kore-panel --render-frame` 成功出一帧；`uninstall.sh` 后三类文件与 scheme 关联全部清理。`deb` / AppImage、多平台产物、真实桌面双击启动未做（见 §5）。

最终产物（VM 内构建，回拷到宿主 `kore-plugin-panel-desktop/dist/`）：

```text
a8fcc7a3bd17a9245586feff9c5615c700eae9f5d9b95900c12f307f070e5fe0  kore-panel-0.1.0-linux-x86_64.tar.gz
6955260 字节（约 6.63 MiB）
```

## 1. 产物结构

### 1.1 生成方式

`kore-plugin-panel-desktop/Makefile` 新增 `package` 目标（`kore-plugin-panel-desktop/Makefile:57-86`）：

| Makefile 变量 | 值 / 来源 |
| --- | --- |
| `GUI_VERSION` | `gui/Cargo.toml` 的 `version` → **0.1.0** |
| `GUI_PLATFORM` | `uname -s` / `uname -m` 小写 → VM 内 **linux-x86_64**（可 `GUI_PLATFORM=` 覆盖） |
| `GUI_PKG_NAME` | `kore-panel-$(GUI_VERSION)-$(GUI_PLATFORM)` |
| `PACKAGE_EPOCH` | 固定 `1700000000`（条目 mtime） |

流程：`cd gui && cargo build --release --locked` → 暂存 → `touch -d @1700000000` → `chmod 755` 暂存目录 → `tar --sort=name --mtime=@1700000000 --owner=0 --group=0 --numeric-owner -C dist -cf - <pkg>` + `gzip -9n` → `sha256sum`。条目排序 + owner/group/mtime/mode 归一 + `gzip -n`（不写时间戳与文件名）是可复现的三要素。

### 1.2 包内布局（`tar -tvzf` 实测）

```text
kore-panel-0.1.0-linux-x86_64/
├── LICENSE              644
├── README.md            644   （仓库 README，含安装 / URL scheme 说明）
├── install.sh           755
├── kore-panel           755   （GUI release 二进制，stripped）
├── kore-panel.desktop   644
├── kore-panel.svg       644
└── uninstall.sh         755
```

- 二进制：`ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped`，**14,222,568 字节（约 13.56 MiB）**，在 ADR-0081 Q6 的桌面 GUI 包体预算 ≤15 MiB 内。
- `dist/kore-panel-0.1.0-linux-x86_64.tar.gz.sha256` 只含文件名（无 `dist/` 前缀），可在解包目录直接 `sha256sum -c`。
- `dist/` 已被仓库 `.gitignore` 忽略，产物不入库。

### 1.3 `.desktop` 条目与图标

`packaging/kore-panel.desktop`：

```ini
[Desktop Entry]
Type=Application
Version=1.5
Name=kore 桌面面板
Comment=连接并管理 kore 服务器：插件、商店、监控、日志与健康检查
Exec=kore-panel %u
Icon=kore-panel
Terminal=false
Categories=System;Monitor;
Keywords=kore;panel;server;manage;面板;服务器;
StartupNotify=true
MimeType=x-scheme-handler/kore-panel;
```

`packaging/kore-panel.svg`：128×128 品牌图标，圆角深色底（`#0D1117`）+ 蓝色 K 字标（`#58A6FF`）+ 绿色状态点（`#3FB950`），颜色取自 `kore/spec/panel-ui/v1/tokens.json` 的深色令牌。

## 2. 安装 / 卸载行为

`packaging/install.sh`（用户级，**不需要 root**）：

| 步骤 | 动作 |
| --- | --- |
| 1/6 | 检查分发包内 `kore-panel` / `kore-panel.desktop` / `kore-panel.svg` 存在 |
| 2/6 | `~/.local/bin/kore-panel`（`XDG_BIN_HOME` 优先） |
| 3/6 | `~/.local/share/applications/kore-panel.desktop` |
| 4/6 | `~/.local/share/icons/hicolor/scalable/apps/kore-panel.svg` |
| 5/6 | `update-desktop-database` + `gtk-update-icon-cache`（工具缺失只跳过并打印） |
| 6/6 | `xdg-mime default kore-panel.desktop x-scheme-handler/kore-panel` 并回读 |

- **幂等**：重复执行覆盖同名文件并重新注册（VM 内实测第二次 install exit 0）。
- **可回滚**：`set -Eeuo pipefail` + `trap rollback ERR INT TERM`；被覆盖文件先备份到 `mktemp -d`，失败时删除本次新建、恢复被覆盖文件后以原退出码退出。
- 不写 `/etc`、不建系统用户、不碰 kore 安装目录（G-31 精神）。

`packaging/uninstall.sh`：删除上述三类文件，并从 `~/.config/mimeapps.list` / `~/.local/share/applications/mimeapps.list` 精确删除 `x-scheme-handler/kore-panel=kore-panel.desktop` 一行（不动其它关联），刷新 desktop 数据库；文件不存在时跳过，重复执行 exit 0。

README 新增「桌面 GUI 分发与安装（`packaging/`）」一节，写明产物、安装落点、URL scheme 注册与验证命令。

## 3. `kore-panel://` URL scheme 注册（ADR-0081 OQ-13 = A+B）

- 声明：`.desktop` 的 `MimeType=x-scheme-handler/kore-panel;` + `Exec=kore-panel %u`。
- 注册（`install.sh` 自动执行）：`xdg-mime default kore-panel.desktop x-scheme-handler/kore-panel`；另需 `update-desktop-database ~/.local/share/applications` 让菜单数据库索引到 `MimeType`。
- 验证：`xdg-mime query default x-scheme-handler/kore-panel` → `kore-panel.desktop`（VM 实测）。
- **已知限制（如实登记）**：GUI 当前不解析 URL 参数，`kore-panel kore-panel://...` 报 `未知参数`（exit 1，VM 实测）。`Exec` 的 `%u` 与 scheme 注册已为后续 GUI 深链接线预留；本次写域不含 `gui/src/**`。

## 4. VM 证据

### 4.1 环境与建 VM

- 宿主先 `virsh list --name` 确认**无运行中的域**（`tiny10-live` / `win11-live` 均关闭，未触碰）。
- base：`/mnt/data/vm/kore-evidence/noble.img`（Ubuntu 24.04.5 cloud image）；30 GiB qcow2 overlay `/mnt/data/vm/kore-s4pkg.qcow2`。
- cloud-init NoCloud seed（用户 `kore`、sudo NOPASSWD、一次性 ed25519 key）；`virt-install --name kore-s4pkg --memory 4096 --vcpus 4 --import --graphics none --noautoconsole --network network=default`（经 `dsh-root` 执行，exit 0）。
- DHCP `192.168.122.149`；`cloud-init status --wait` → `status: done`；SSH / sudo 正常。
- VM 内：**Ubuntu 24.04.5 LTS**、4 vCPU、4009156 kB 内存、x86_64、根分区 29G。

### 4.2 VM 内工具链

| 项 | 值 |
| --- | --- |
| apt 依赖 | `build-essential pkg-config libfontconfig1-dev libxkbcommon-dev libwayland-dev wayland-protocols libgl1-mesa-dev libegl1-mesa-dev fonts-noto-cjk curl file desktop-file-utils xdg-utils make gcc`（`APT_EXIT=0`） |
| Rust | rustup stable：`rustc 1.100.1` / `cargo 1.100.1` |
| 校验工具 | `desktop-file-validate 0.27`、`xdg-mime`、GNU Make 4.3、gcc 13.3.0 |
| 传入源码 | `kore` + `kore-plugin-panel-desktop`，排除 `.git` / `target` / `.tmp` / `node_modules` / `bin`（`kore/data` 下少数运行态目录因属主权限不可读被 tar 跳过，与打包无关） |

### 4.3 打包与可复现性

```text
$ make package
PACKAGE1_EXIT=0 WALL_S=166        # 冷构建
a8fcc7a3...  （最终内容；中间版本见下）

# 第二次 make package
28492ea0... / 28492ea0...   BYTE_IDENTICAL=yes     # 旧内容（tar 前缀修正前）

# cargo clean 后第三次 make package
CLEAN_REBUILD_PACKAGE_EXIT=0 WALL_S=117
CLEAN_REBUILD_BYTE_IDENTICAL=yes

# tar 顶层目录修正 + install.sh 修正后的最终两跑
P7=0  a8fcc7a3bd17a9245586feff9c5615c700eae9f5d9b95900c12f307f070e5fe0
P8=0  a8fcc7a3bd17a9245586feff9c5615c700eae9f5d9b95900c12f307f070e5fe0
```

结论：同源码、同路径下，**冷构建、增量打包、`cargo clean` 重建三者 sha256 全部一致**。

### 4.4 解包与 sha256

```text
$ sha256sum -c kore-panel-0.1.0-linux-x86_64.tar.gz.sha256
kore-panel-0.1.0-linux-x86_64.tar.gz: OK
$ tar -xzf ... -C /tmp/pkgfinal && ls -l
-rw-r--r-- LICENSE / README.md / kore-panel.desktop / kore-panel.svg
-rwxr-xr-x install.sh / kore-panel / uninstall.sh
$ file kore-panel
ELF 64-bit LSB pie executable, x86-64, dynamically linked, stripped
```

### 4.5 安装 / URL scheme / 渲染

```text
$ ./install.sh
INSTALL_FINAL_EXIT=0
[2/6] 新建：/home/kore/.local/bin/kore-panel
[3/6] 新建：/home/kore/.local/share/applications/kore-panel.desktop
[4/6] 新建：/home/kore/.local/share/icons/hicolor/scalable/apps/kore-panel.svg
[5/6] update-desktop-database：完成   （gtk-update-icon-cache 未安装 → 跳过）
[6/6] xdg-mime default kore-panel.desktop x-scheme-handler/kore-panel
      当前默认：kore-panel.desktop

$ xdg-mime query default x-scheme-handler/kore-panel
kore-panel.desktop

$ desktop-file-validate ~/.local/share/applications/kore-panel.desktop
DESKTOP_VALIDATE_OK

$ test -x ~/.local/bin/kore-panel
BIN_EXECUTABLE=yes

$ ~/.local/bin/kore-panel --render-frame /tmp/final-frame.png
RENDER_EXIT=0
FRAME_WRITTEN=1180x760 PATH=/tmp/final-frame.png NONZERO_PIXELS=896800/896800 PAGE=-
$ file /tmp/final-frame.png
PNG image data, 1180 x 760, 8-bit/color RGB, non-interlaced
```

### 4.6 幂等、回滚与卸载

```text
# 幂等安装：第二次
INSTALL2_EXIT=0
[2/6] 覆盖已有文件：/home/kore/.local/bin/kore-panel
[3/6] 覆盖已有文件：.../kore-panel.desktop
[4/6] 覆盖已有文件：.../kore-panel.svg
当前默认：kore-panel.desktop

# 回滚演练（干净状态；XDG_DATA_HOME 指向只读 applications 目录）
ROLLBACK_TEST_EXIT=1
[回滚] 安装失败，恢复安装前状态……
  已删除新建文件：/home/kore/.local/bin/kore-panel
  已删除新建文件：/tmp/ro/applications/kore-panel.desktop
[回滚] 完成（退出码 1）
已回滚：~/.local/bin/kore-panel 不存在

# 卸载
UNINSTALL_FINAL_EXIT=0
已清理：/home/kore/.local/bin/kore-panel
已清理：/home/kore/.local/share/applications/kore-panel.desktop
已清理：/home/kore/.local/share/icons/hicolor/scalable/apps/kore-panel.svg
URL scheme 查询（应为空）: []

# 幂等卸载：第二次
UNINSTALL2_EXIT=0
卸载完成（本次删除 0 个文件）。
```

### 4.7 清理

`virsh destroy kore-s4pkg` → `virsh undefine kore-s4pkg --remove-all-storage`；删除 `/mnt/data/vm/kore-s4pkg.qcow2`、`.tmp-s4pkg/`（seed ISO 与一次性 SSH key）。`virsh list --all` 复查无 `kore-s4pkg`，未触碰其它域。

## 5. 未验证项

- **deb / AppImage**：未做（任务明确留给用户后续拍板）；当前只有中性 tar.gz。
- **多平台**：只验证 `linux-x86_64`；Windows / macOS 的 GUI 构建与安装脚本（bash / XDG）均未验证。
- **真实双击启动与交互窗口**：VM 无桌面会话，只验证了 `--render-frame` 无头渲染；应用菜单点击、Wayland 窗口交互、`kore-panel://` 由浏览器拉起的真实链路未验证。
- **URL 参数消费**：GUI 不解析 `kore-panel://` 参数（见 §3），深链参数接线属 GUI 后续切片。
- **图标缓存**：VM 未装 `gtk-update-icon-cache`，该分支只验证了「缺失时跳过」，未验证成功分支。
- **分发登记**：`client.info.artifacts[]` 与 `kore-plugins/index/panel-clients.json`（OQ-8）未登记，属插件 / 索引仓后续切片。

## 6. 复现命令

```bash
# 宿主：把源码传进 VM（排除 .git/target）
tar --exclude=.git --exclude=target -czf - kore kore-plugin-panel-desktop | ssh kore@<vm-ip> 'tar -xzf - -C ~/work'

# VM 内（Ubuntu 24.04 + Rust stable + Slint 系统依赖）
cd ~/work/kore-plugin-panel-desktop
make package                       # → dist/kore-panel-0.1.0-linux-x86_64.tar.gz(+.sha256)
make package && sha256sum dist/*.tar.gz   # 两次 sha256 必须一致

mkdir -p /tmp/pkg && tar -xzf dist/kore-panel-0.1.0-linux-x86_64.tar.gz -C /tmp/pkg
cd /tmp/pkg/kore-panel-0.1.0-linux-x86_64
./install.sh
xdg-mime query default x-scheme-handler/kore-panel    # kore-panel.desktop
desktop-file-validate ~/.local/share/applications/kore-panel.desktop
~/.local/bin/kore-panel --render-frame /tmp/frame.png
./uninstall.sh
```
