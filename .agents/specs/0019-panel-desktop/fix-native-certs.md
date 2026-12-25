> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 Q4 系统信任库修复
> 归属: fix-native-certs（implementer）· 日期: 2026-12-26
> 关联: [ADR-0081 §4 Q4](../../../docs/DECISIONS/0081-panel-ui-contract.md)、[gui-https-totp.md](../../specs/0018-frontend-solidjs/gui-https-totp.md)（§0/§3 证据与口径差异）
> 纪律: 仅改 `kore-plugin-panel-desktop/gui/Cargo.toml`、`gui/Cargo.lock` 与本报告及本卡证据目录；未 bump panel-desktop 版本、未重建插件 dist、未改索引、未碰宿主运行态（8787 / `.kore-local*` / `bin/kored`）、未装宿主包、未跑宿主构建、未使用 X11。全部构建 / 正反例验证在临时 Ubuntu 24.04 VM `kore-nc1` 内完成，用后已销毁（§7）。

# 0019 · GUI 启用 `ureq native-certs`，按系统信任库校验 HTTPS 反代证书

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| 根因 | `ureq 2.12.1` 默认只启用 `tls`，`rtls.rs` 在无 `native-certs` 时取编译期内置 `webpki-roots`；`update-ca-certificates` 导入的 CA 对 GUI 不生效 | [gui-https-totp.md](../../specs/0018-frontend-solidjs/gui-https-totp.md) §3；`ureq 2.12.1` `Cargo.toml` `[features]` / `src/rtls.rs` |
| 修复 | `gui/Cargo.toml` 将 `ureq = "2.12"` 改为 `ureq = { version = "2.12", features = ["native-certs"] }`，`gui/Cargo.lock` 同步 | §1 |
| 安全不降（反例） | 自签 CA **未导入** VM 系统信任库时，未修改的 GUI 二进制对 `https://127.0.0.1:8443` 仍拒绝登录：`invalid peer certificate: UnknownIssuer`，`LOGIN_OK=0`，不落会话 | §3 反例 / [11-gui-https-untrusted.log](evidence/ubuntu-noble/fix-native-certs/11-gui-https-untrusted.log) |
| 系统信任库生效（正例） | 同一 CA 经 `update-ca-certificates` 导入后，GUI 经 `https://127.0.0.1:8443` 真实登录成功，拉到 `panel.ui.v1` manifest，渲染概览帧 `0.2.0` / 1 插件；`--restore-session` 同样成功 | §3 正例 / [12-gui-https-overview.log](evidence/ubuntu-noble/fix-native-certs/12-gui-https-overview.log)、[13-gui-https-restore.log](evidence/ubuntu-noble/fix-native-certs/13-gui-https-restore.log) |
| `api.rs` | **无需改动**：`ureq 2.12.1` 的 `default_tls_config()` 已用 `rustls::ClientConfig::builder_with_provider(rustls::crypto::ring::default_provider())`，显式锁 ring provider，不存在 provider 歧义；`native-certs` 仅替换 `root_certs()` 的根证书来源 | `ureq 2.12.1/src/rtls.rs:62-86`、`:119-136` |

## 1. 改动与依赖选型

| 文件 | 改动 |
| --- | --- |
| `kore-plugin-panel-desktop/gui/Cargo.toml` | `ureq = "2.12"` → `ureq = { version = "2.12", features = ["native-certs"] }`（新增一行注释说明 ADR-0081 Q4 口径） |
| `kore-plugin-panel-desktop/gui/Cargo.lock` | cargo 同步新增 `rustls-native-certs 0.7.3`、`openssl-probe 0.1.6`、`rustls-pemfile 2.2.0` 及平台专用 `schannel 0.1.31` / `security-framework 2.11.1` / `security-framework-sys 2.17.0`，并给 `ureq` 加 `rustls-native-certs` 依赖；**无 `openssl` crate、无 `native-tls`、无 `tokio` / `reqwest`** |

**选型理由（最小变更）**：`native-certs` 是 `ureq` 已有特性，只拉入 `rustls-native-certs`（Linux 上经 `openssl-probe` 定位系统 CA 目录，读 `/etc/ssl/certs/ca-certificates.crt`），保留 `rustls` + ring，不引入 C 库与 `openssl` 重型依赖；`native-tls` 会切到 OpenSSL / Schannel / Security.framework 栈，与「保留 rustls、不引 openssl」相悖。启用后 `ureq` 的 `#[cfg(feature = "native-certs")] root_certs()` 取代 `webpki-roots` 分支，`webpki-roots 0.26.11` 仅为 `tls` 默认特性的编译期依赖而不再作为根证书来源（不改变系统信任库不存在时的拒绝行为）。

**副作用核对**：GUI release 二进制 14,169,184 B（13.51 MiB）≤ ADR-0081 Q6 / 0078 的 15 MiB 预算；已有 17 个 Rust 单测无回归；未改插件版本、dist、索引或 panel-desktop Go 代码。

## 2. VM 环境与工具链

| 项 | 值 |
| --- | --- |
| VM | `kore-nc1`，Ubuntu 24.04.5 LTS，kernel `6.8.0-147-generic`，4 vCPU / 3.8 GiB，QEMU TCG，`192.168.122.161` |
| base | `/mnt/data/vm/kore-evidence/noble.img`（只读 backing）+ 30 GiB qcow2 overlay；`cloud-localds` NoCloud seed（用户 `kore`、sudo NOPASSWD、一次性 ed25519 key） |
| 工具链（VM 内） | Go `1.26.8`、rustc/cargo `1.101.0`（rustup stable）、gcc `13.3.0`、make `4.3`、nginx `1.24.0`、OpenSSL `3.0.13`、Slint 系统库（libfontconfig1-dev / libxkbcommon-dev / libwayland-dev / wayland-protocols / libegl1-mesa-dev / fonts-noto-cjk） |
| 传输 | `kore` + `kore-plugin-panel-desktop`（排除 `.git` / `gui/target` / `node_modules` / `data` / `.kore-local*`），另补 `web/dist` 三件套；宿主 `web/dist` 属只读复制，VM 内 `touch web/node_modules/.kore-web-build.stamp` 让 `make build` 跳过 Vite |
| 隔离实例（G-29） | `/tmp/kore-nc1/`：`config.yaml`（0600）/ `state/` / `run/` / `log/` / `tls/` / `frames/` / `xdg-neg/` / `xdg-pos/` 全在 VM `/tmp`；`server.addr = 127.0.0.1:18897`；管理员口令 24 位随机 hex 仅 VM 内 `admin.pw`（0600），证据一律不含明文；宿主 8787 主实例与 `.kore-local*` 未触碰 |

## 3. VM 命令与退出码

| # | 命令（VM 内） | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 0 | `cloud-localds` → `dsh-root qemu-img create -b noble.img` → `dsh-root virt-install --import --name kore-nc1 ...` | 0 / 0 / 0 | `VIRT_INSTALL_EXIT=0`，`SSH_READY` / `SUDO_OK` |
| 1 | `sudo apt-get install make gcc git nginx ca-certificates curl openssl <Slint 系统库>` | 0 | `APT_EXIT=0`，make 4.3 / gcc 13.3.0 / nginx 1.24.0 |
| 2 | `sh rustup-init.sh -y --profile minimal --default-toolchain stable`；`sudo tar -C /usr/local -xzf go1.26.8.linux-amd64.tar.gz` | 0 / 0 | `rustc 1.101.0` / `cargo 1.101.0`、`go version go1.26.8` |
| 3 | `cargo build --release`（`gui/`） | 0 | `Finished release profile [optimized] target(s) in 2m 22s`；自动写入 `Cargo.lock`（`rustls-native-certs 0.7.3`） |
| 4 | `cargo build --release --locked` | 0 | `BUILD_LOCKED_EXIT=0` |
| 5 | `cargo test --release` / `cargo test --release --locked` | 0 / 0 | `test result: ok. 17 passed; 0 failed` |
| 6 | `make build`（`kore`，`GOPROXY=https://goproxy.cn,direct GOWORK=off`） | 0 | `[OK] 构建完成: ./bin/kored`，`kored 0.2.0` |
| 7 | `openssl req` 生成测试 CA（`CN=kore-nc1-test-CA`）+ 服务器证书（`CN=127.0.0.1`，SAN `IP:127.0.0.1,DNS:localhost`）；`sudo nginx -t -c /tmp/kore-nc1/nginx.conf`；`sudo nginx -c ...` | 0 / 0 / 0 | `NGINX_T_EXIT=0`、`NGINX_START_EXIT=0`；`127.0.0.1:8443` → `127.0.0.1:18897` |
| 8 | 起隔离 `kored serve --config /tmp/kore-nc1/config.yaml`；`curl -fsS http://127.0.0.1:18897/-/healthz` | 0 | `{"status":"ok"}` |
| 9 | `kored install --package dist/panel-desktop-0.1.1.tar.gz --sha256 <hex> --config ...`；`kored admin-password --set --stdin`；重启 `kored` | 0 / 0 / 0 | `installed panel-desktop 0.1.1` |
| 10 | `POST /api/v1/auth/login` → `POST /api/v1/plugins/panel-desktop/enable` → `POST /api/v1/invoke/panel-desktop/panel-desktop.manifest` | 0 ×3 | `enabled=true`、`ui_contract=panel.ui.v1` |
| 11 | **反例（CA 未导入）**：`curl -sS https://127.0.0.1:8443/-/healthz` | 60（断言拒绝） | `SSL certificate problem: unable to get local issuer certificate` |
| 12 | **反例（CA 未导入）**：`KORE_PANEL_PASSWORD=... XDG_CONFIG_HOME=$R/xdg-neg XDG_DATA_HOME=$R/xdg-neg gui/target/release/kore-panel-desktop --render-frame $R/frames/https-untrusted.png --server https://127.0.0.1:8443 --demo-login` | 0（断言拒绝） | `LOGIN_OK=0`、`LOGIN_KIND=failed`、`LOGIN_MESSAGE=... invalid peer certificate: UnknownIssuer`、`SESSION_FILE_EXISTS=0`、`FRAME_WRITTEN=1180x760` |
| 13 | `sudo cp $R/tls/ca.crt /usr/local/share/ca-certificates/kore-nc1-test-CA.crt && sudo update-ca-certificates` | 0 | `CA_IMPORT_EXIT=0`、`1 added, 0 removed` |
| 14 | **正例（CA 已导入）**：`curl -fsS https://127.0.0.1:8443/-/healthz` | 0 | `{"status":"ok"}` |
| 15 | **正例（CA 已导入）**：`KORE_PANEL_PASSWORD=... XDG_CONFIG_HOME=$R/xdg-pos XDG_DATA_HOME=$R/xdg-pos gui/target/release/kore-panel-desktop --render-frame $R/frames/https-overview.png --server https://127.0.0.1:8443 --demo-login` | 0 | `LOGIN_OK=1 KIND=success`、`SESSION_MODE=600`、`MANIFEST_UI_CONTRACT=panel.ui.v1 PAGES=8 UNSUPPORTED=38`、`OVERVIEW_KORE_VERSION=0.2.0`、`OVERVIEW_PLUGIN_COUNT=1`、`DISPLAYED_VERSION=0.2.0`、`DISPLAYED_PLUGIN_COUNT=1`、`FRAME_WRITTEN=1180x760` |
| 16 | **正例（会话恢复）**：`XDG_CONFIG_HOME=$R/xdg-pos ... --render-frame $R/frames/https-restore.png --server https://127.0.0.1:8443 --restore-session` | 0 | `RESTORE_ORIGIN=https://127.0.0.1:8443`、`MANIFEST_UI_CONTRACT=panel.ui.v1`、`OVERVIEW_KORE_VERSION=0.2.0`、`OVERVIEW_PLUGIN_COUNT=1`、`RESTORE_OK=1`、`FRAME_WRITTEN=1180x760` |
| 17 | `go test ./... -count=1`（`kore-plugin-panel-desktop`） | 0 | 3 包全 ok（根包 / `tests/boundary` / `tests/fault`） |
| 18 | `make check`（`kore-plugin-panel-desktop`） | 0 | `gofmt: clean`、`go vet ./...`、`go test`、`[RUN] race` 全绿 |
| 19 | `cargo tree --locked -e normal | grep -i "native-certs\|native-tls\|openssl"` | 0 | 仅 `rustls-native-certs v0.7.3` / `openssl-probe v0.1.6`；`openssl` crate 不存在（`cargo tree -i openssl` 报 package ID 未匹配） |

## 4. 帧证据与断言

| 帧 | 尺寸 / sha256 | 断言 |
| --- | --- | --- |
| [https-untrusted.png](evidence/ubuntu-noble/fix-native-certs/frames/https-untrusted.png) | 1180×760 / `8ce07313…259f` | CA 未导入：登录页显示 `https://127.0.0.1:8443` 与红色连接错误（`UnknownIssuer`），无会话 |
| [https-overview.png](evidence/ubuntu-noble/fix-native-certs/frames/https-overview.png) | 1180×760 / `4217f99c…e7be` | CA 导入后：人工读图确认「内核版本 0.2.0 / 已装插件 1 / 常驻内存 16.1 MiB / 待处理告警 0」，系统卡片「服务器 https://127.0.0.1:8443、面板契约 panel.ui.v1 · 桌面页 8 / 不支持 38」，与 `12-gui-https-overview.log` 逐值一致 |
| [https-restore.png](evidence/ubuntu-noble/fix-native-certs/frames/https-restore.png) | 1180×760 / `80b39698…4829` | 同 HTTPS origin 的 0600 会话恢复后再次渲染概览（`RESTORE_OK=1`） |

`file` 复核三帧均为 `PNG image data, 1180 x 760, 8-bit/color RGB, non-interlaced`；证据目录明文凭据扫描零命中。上述帧为 TLS 正反例取证，不是 G-28 UI 交付双端截图。

## 5. 未验证项

- **交互式 Wayland 窗口**手工登录 HTTPS 反代、SPKI pin、SSH 隧道、真实公网 CA / 远程主机：未验证（本轮以 `--render-frame --demo-login` / `--restore-session` 驱动未修改的生产二进制闭环）。
- **非 Linux 平台的系统信任库加载**：`Cargo.lock` 含 `schannel` / `security-framework` 平台依赖，Windows / macOS 构建链与运行时信任库未验证（本次 VM 为 Ubuntu 24.04）。
- **钥匙串（OS keychain）**、TOTP + 验证码在 HTTPS 下的交互：沿 [gui-https-totp.md](../../specs/0018-frontend-solidjs/gui-https-totp.md) §6 仍未接入 / 未验证；本次未改动认证流程。
- **ADR-0081 Q4 可选 SPKI pin**：仍为未来项，本卡只落实「系统信任库」基石与「否决信任所有证书」。

## 6. 证据清单

[evidence/ubuntu-noble/fix-native-certs/](evidence/ubuntu-noble/fix-native-certs/)：

- `vm-info.log`、`api-login.json`、`api-enable.json`、`api-manifest.json`、`api-https-healthz.json`、`healthz.json`
- `11-gui-https-untrusted.log`、`12-gui-https-overview.log`、`13-gui-https-restore.log`、`14-cargo-build.log`、`15-cargo-test.log`
- `frames/https-untrusted.png`、`frames/https-overview.png`、`frames/https-restore.png`

## 7. 清理

VM 用完已销毁：`virsh destroy kore-nc1` → `virsh undefine kore-nc1 --remove-all-storage`，并删除 `/mnt/data/vm/kore-nc1.qcow2`、一次性 SSH key 与 seed ISO；既有域 `tiny10-live` / `win11-live` 未触碰。宿主未留一次性脚本（临时源码解压目录已删）。
