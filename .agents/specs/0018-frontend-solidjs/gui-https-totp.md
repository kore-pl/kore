> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0081 Q4 / OQ-4 远程与 TOTP 补验
> 归属: gui-https-totp（verifier，G-09；独立于 `s4-gui-http` / `s4-gui-pages` / `panel-desktop-g28`）· 日期: 2026-12-25
> 纪律: 只读源码，未改任何生产代码；未 commit / push；未碰宿主运行态（8787 主实例、`.kore-local*`、宿主 `bin/kored`）；未装宿主包；未使用 X11。全部构建 / 运行 / 渲染在临时 Ubuntu 24.04 VM `kore-https-totp` 内完成，用后已销毁（§8）。

# 0018 · GUI 远程 HTTPS 反代（OQ-4）与 ADR-0081 Q4 TOTP 成功路径补验

## 0. 结论先行

| 项 | 结论 | 依据 |
| --- | --- | --- |
| OQ-4 远程 HTTPS 反代 | **支持（条件成立）** | VM 内 nginx `127.0.0.1:8443` 自签证书终结 TLS、反代至 `kored 127.0.0.1:18897`；管理 API 经 HTTPS 登录 / 会话 / manifest / 启用插件 / 概览全部 200；GUI 的 `AuthService` 在显式信任该测试 CA 后完成登录、manifest 契约校验、概览与按 origin 分区的 0600 会话恢复 |
| 自签证书处理口径 | **按 ADR Q4「拒绝不受信任自签」；发现 ADR 文案与实现的信任库差异** | 未修改 GUI 代码的二进制对自签证书给出 `invalid peer certificate: UnknownIssuer`（即使已把该 CA 导入 VM 系统信任库），拒绝登录且不落会话。原因：`ureq 2.12.1` 未启用 `native-certs`，用内置 `webpki-roots`，**不读系统信任库**；与 ADR-0081 §4 Q4「系统信任库 + 可选 SPKI pin」的措辞存在偏差，需如实追认或后续改实现（本卡不改代码） |
| ADR-0081 Q4 TOTP 成功路径 | **支持** | 隔离实例经真实 `POST /api/v1/security/totp/begin` + `totp/enable` 启用 TOTP；GUI 的 `AuthService::login` 对正确 RFC 6238 码返回 `success`、对缺码返回 `otp-required`、对错误码返回 `otp-invalid` 且不落会话；由该 TOTP 会话驱动**未修改的 GUI 二进制** `--render-frame --restore-session` 渲染出真实概览帧（`0.2.0` / 1 插件） |

> **验证手法透明说明**：GUI 的 `--demo-login` 无头取证参数不接收 OTP（见 `gui/src/main.rs:301` / `demo_login` 调用空 OTP），且生产 GUI 按安全口径拒绝自签证书。因此两条正向路径在 VM 内用一次性 harness 直接 `#[path]` 编译 GUI 的真实源码模块：
> - TOTP harness 原样引用 `gui/src/{api,auth,session}.rs`（**零改动**）；
> - HTTPS harness 原样引用 `gui/src/{auth,session}.rs`，`api.rs` 仅改一处 `ureq::AgentBuilder` 构造以显式加载测试 CA（等价于 ADR Q4 的「每服务器显式信任 CA / pin」），harness 与测试 CA 私钥均只存在于 VM `/tmp`，不入证据、不入库。
> TOTP 成功后的概览帧与 HTTPS 自签拒绝帧均由**未修改的生产 GUI 二进制**渲染；交互式 Wayland 窗口中手工输入 OTP 未在本轮验证（§6）。

## 1. 快照与环境

| 项 | 值 |
| --- | --- |
| VM | `kore-https-totp`，Ubuntu 24.04.5 LTS，kernel `6.8.0-147-generic`，8 vCPU / 5.8 GiB，QEMU TCG；base `/mnt/data/vm/kore-evidence/noble.img` + 30 GiB overlay，cloud-init NoCloud seed + 一次性 ed25519 key |
| `kore` | 工作区 HEAD，`cmd/kored/main.go` `version = "0.2.0"`；`make build` 产出 `bin/kored`（13,840,546 B） |
| `kore-plugin-panel-desktop` | `info.json` `version = 0.1.1`（`requires_kore ">=0.1.20 <0.3.0"`，与 0.2.0 兼容）；本地 dist `panel-desktop-0.1.1.tar.gz` sha256 `ad9e0617…de67`；GUI Slint 1.19.1 + ureq 2.12.1，release 二进制 14,239,976 B（≤15 MiB 预算） |
| 工具链（VM 内） | Go `1.26.8`、Node `v24.21.0` / pnpm `12.30.1`、rustc/cargo `1.99.1`、gcc `13.3.0`、make `4.3`、nginx `1.24.0`、OpenSSL `3.0.13` |
| 隔离实例（G-29） | `/tmp/kore-https-totp/`：`config.yaml`（0600）/ `state/` / `run/` / `log/` / `tls/` / `xdg-*` 全在 `/tmp`；`server.addr = 127.0.0.1:18897`；临时管理员口令 24 位随机 hex 仅写 VM 内 `admin.pw`（0600），证据一律 `***`；`/-/healthz` = 200。宿主 8787 主实例与 `.kore-local*` 未触碰 |

## 2. 命令与退出码（VM 内）

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 0 | `cloud-localds` → `qemu-img create -b noble.img` → `dsh-root virt-install --import --name kore-https-totp ...` | 0 / 0 / 0 | `VIRT_INSTALL_EXIT=0`，SSH 登录 `SSH_OK` |
| 1 | `apt-get install make gcc git nginx ... Slint/HTTP 系统库` | 0 | `APT_EXIT=0`；nginx 1.24.0、gcc 13.3.0 |
| 2 | `make build`（`kore`，含 `web-dist` Vite 构建） | 0 | `[OK] 构建完成: ./bin/kored`（首轮 Go 标准库源缺失导致 exit 2，`tar -h` 补齐后复跑 exit 0） |
| 3 | `cargo build --release`（GUI） | 0 | `Finished release profile [optimized]` |
| 4 | `cargo test --release`（GUI） | 0 | `test result: ok. 17 passed; 0 failed` |
| 5 | `kored install --package dist/panel-desktop-0.1.1.tar.gz --sha256 <hex> --config /tmp/kore-https-totp/config.yaml` | 0 | `installed panel-desktop 0.1.1` |
| 6 | `printf ... \| kored admin-password --set --stdin --config ...` | 0 | `已将口令哈希写入 ...（权限 0600）` |
| 7 | `kored serve --config ... &` + `curl -fsS http://127.0.0.1:18897/-/healthz` | 0 | `{"status":"ok"}` |
| 8 | `POST /api/v1/auth/login` → `POST /api/v1/plugins/panel-desktop/enable` → `POST /api/v1/invoke/panel-desktop/panel-desktop.manifest` | 0 / 0 / 0 | `"enabled":true`、`ui_contract=panel.ui.v1`、`pages=8`、`unsupported=38` |
| 9 | `openssl req` 生成测试 CA + `127.0.0.1` 服务器证书（SAN `IP:127.0.0.1,DNS:localhost`）→ `sudo update-ca-certificates` → `nginx -t` → `systemctl restart nginx` | 0 | `CA_IMPORT_EXIT=0`、`NGINX_T_EXIT=0` |
| 10 | `curl -fsS https://127.0.0.1:8443/-/healthz` / `/api/v1/system/info` / `/api/v1/auth/login` / `/api/v1/auth/session` / `panel-desktop.manifest` | 0 ×5 | 全部 HTTPS 200，`version=0.2.0`、`authenticated=true` |
| 11 | `kore-panel-desktop --render-frame frames/https-untrusted.png --server https://127.0.0.1:8443 --demo-login` | 0（断言拒绝） | `LOGIN_OK=0`、`LOGIN_KIND=failed`、`LOGIN_MESSAGE=... invalid peer certificate: UnknownIssuer`、`SESSION_FILE_EXISTS=0` |
| 12 | `harness/totp`（启用 TOTP + 错误/正确 OTP） | 0 | `TOTP_STATUS_BEFORE=false` → `TOTP_ENABLE_OK=1` → `TOTP_STATUS_AFTER=true`；`MISSING_OTP_KIND=otp-required`、`WRONG_OTP_KIND=otp-invalid`、`TOTP_LOGIN_OK=1 KIND=success` |
| 13 | `kore-panel-desktop --render-frame frames/totp-overview.png --server http://127.0.0.1:18897 --restore-session` | 0 | `RESTORE_OK=1`、`DISPLAYED_VERSION=0.2.0`、`DISPLAYED_PLUGIN_COUNT=1`、`FRAME_WRITTEN=1180x760` |
| 14 | `KORE_TEST_CA_PEM=... harness/https`（显式信任测试 CA 的 HTTPS 正向路径） | 0 | `HTTPS_LOGIN_OK=1 KIND=success`、`HTTPS_SESSION_ORIGIN=https://127.0.0.1:8443`、`HTTPS_MANIFEST_UI_CONTRACT=panel.ui.v1`、`HTTPS_OVERVIEW_VERSION=0.2.0 PLUGINS=1`、`HTTPS_WRITE_ENABLE_OK=1 ENABLED=true`、`HTTPS_RESTORE_OK=1` |
| 15 | `kore-panel-desktop --render-frame ... --server https://127.0.0.1:8443 --restore-session`（用 HTTPS origin 会话） | 1（断言拒绝） | `RESTORE_ORIGIN=https://127.0.0.1:8443`，随后 `会话无效：... invalid peer certificate: UnknownIssuer` |

## 3. OQ-4 远程 HTTPS 反代路径

- **拓扑**：GUI/harness → `https://127.0.0.1:8443`（nginx 自签证书终结 TLS）→ `http://127.0.0.1:18897`（`kored`，按 F12 只监听回环）。
- **管理 API 走 HTTPS 成功**（[api-https-system-info.json](evidence/ubuntu-noble/gui-https-totp/api-https-system-info.json)、[api-https-session.json](evidence/ubuntu-noble/gui-https-totp/api-https-session.json)、[api-https-manifest.json](evidence/ubuntu-noble/gui-https-totp/api-https-manifest.json)）：登录 200、会话 200、manifest 200、`POST /api/v1/plugins/panel-desktop/enable` 带 `X-Kore-CSRF` 双提交 200。
- **自签证书口径（如实记录）**：
  1. 把测试 CA 导入 VM 系统信任库后，`curl` 对 `https://127.0.0.1:8443` 直接 200；
  2. **未修改的 GUI 二进制仍拒绝**，登录帧给出 `invalid peer certificate: UnknownIssuer`（[11-gui-https-selfsigned.log](evidence/ubuntu-noble/gui-https-totp/11-gui-https-selfsigned.log)、[15-gui-https-restore.log](evidence/ubuntu-noble/gui-https-totp/15-gui-https-restore.log)），符合 ADR Q4「否决信任所有证书 / 拒绝不受信任自签」；
  3. **口径差异**：`Cargo.lock` 中 `ureq 2.12.1` 只带 `rustls` + `webpki-roots 0.26.11`，`rtls.rs` 在无 `native-certs` 特性时直接取 `webpki_roots::TLS_SERVER_ROOTS`，因此系统信任库导入对 GUI 不生效。等效的显式信任（harness 的每服务器 CA 注入）才使正向路径成立。**结论：ADR 文案称「系统信任库」，实现实际为编译期内置根证书；若要支持导入自签 CA 需后续实现决策，本轮不改代码。**
- **会话按 origin 分区**：两份 0600 会话文件同时存在且互不复用——`xdg-totp/.../session.json` 的 `origin=http://127.0.0.1:18897`，`xdg-https/.../session.json` 的 `origin=https://127.0.0.1:8443`；`xdg-https-untrusted` 无会话文件（[12–15 日志](evidence/ubuntu-noble/gui-https-totp/12-totp-harness.log)）。

## 4. TOTP 成功路径（ADR-0081 Q4）

内核真实契约（[handlers_security.go](../../../internal/core/httpapi/handlers_security.go:145)、[handlers_auth.go](../../../internal/core/httpapi/handlers_auth.go:157)）：`POST /api/v1/security/totp/begin {"password"}` → `{"secret","otpauthURI","recoveryCodes"}`；`POST /api/v1/security/totp/enable {"code"}`（RFC 6238 / HMAC-SHA1 / 6 位 / 30 秒，±1 步）；登录 `POST /api/v1/auth/login` 带 `otp` 字段，缺码 428 `E_2FA_REQUIRED`，错码 401 `E_2FA_INVALID`。

[12-totp-harness.log](evidence/ubuntu-noble/gui-https-totp/12-totp-harness.log) 原文关键行（口令、TOTP 密钥与动态码不落盘、不打印）：

```text
BASELINE_LOGIN_KIND=success
TOTP_STATUS_BEFORE=false
TOTP_BEGIN_OK=1 SECRET_LEN=32
TOTP_ENABLE_OK=1 TOTP_ENABLED=true
TOTP_STATUS_AFTER=true
LOGOUT_KIND=1 LOGOUT_OK=true
MISSING_OTP_KIND=otp-required MESSAGE=请输入认证器上的 6 位验证码，或使用备用恢复码
WRONG_OTP_KIND=otp-invalid MESSAGE=验证码或恢复码不正确，请重新输入（每 30 秒会更新一次）
WRONG_OTP_SESSION_FILE_EXISTS=0
TOTP_LOGIN_OK=1 KIND=success
TOTP_SESSION_ORIGIN=http://127.0.0.1:18897
TOTP_SESSION_MODE=600 USERNAME=admin
MANIFEST_UI_CONTRACT=panel.ui.v1 PAGES=8 UNSUPPORTED=38
OVERVIEW_KORE_VERSION=0.2.0 OVERVIEW_PLUGIN_COUNT=1
```

随后 [13-gui-totp-frame.log](evidence/ubuntu-noble/gui-https-totp/13-gui-totp-frame.log) 由未修改 GUI 二进制读取该 TOTP 会话并渲染概览：`RESTORE_OK=1`、`OVERVIEW_KORE_VERSION=0.2.0`、`OVERVIEW_PLUGIN_COUNT=1`、`DISPLAYED_VERSION=0.2.0`、`DISPLAYED_PLUGIN_COUNT=1`、`FRAME_WRITTEN=1180x760 ... NONZERO_PIXELS=896800/896800`。

## 5. 帧证据

| 帧 | 尺寸 / 字节 / sha256 | 断言 |
| --- | --- | --- |
| [totp-overview.png](evidence/ubuntu-noble/gui-https-totp/frames/totp-overview.png) | 1180×760 / 118,256 B / `2a722c2e…b7df` | TOTP 会话驱动的未修改 GUI 概览帧：人工读图确认「内核版本 0.2.0 / 已装插件 1 / 常驻内存 16.8 MiB / 待处理告警 0」，系统卡片「服务器 http://127.0.0.1:18897、面板契约 panel.ui.v1 · 桌面页 8 / 不支持 38」，与 `13-gui-totp-frame.log` 和同实例 `api-https-system-info.json` 逐值一致 |
| [https-untrusted.png](evidence/ubuntu-noble/gui-https-totp/frames/https-untrusted.png) | 1180×760 / 994,050 B / `8ce07313…259f` | 未修改 GUI 对 `https://127.0.0.1:8443` 自签证书的拒绝帧：服务器地址栏显示 `https://127.0.0.1:8443`，红字错误与 `UnknownIssuer` 一致，不落会话 |

`file` 复核均为 `PNG image data, 1180 x 760, 8-bit/color RGB, non-interlaced`；证据目录 `grep -rniE 'BEGIN (RSA|OPENSSH|PRIVATE)|admin.pw|"secret"|password=|token=|otpauth'` 零命中。

## 6. 未验证项

- **交互式 Wayland 窗口内手工输入 TOTP**：本轮用 GUI 的真实 `AuthService` + 未修改二进制 `--restore-session --render-frame` 闭环，未启动真实 Slint 窗口并用键鼠/输入法在 OTP 输入框逐字键入；`state.set_otp_required(true)` 的 UI 分支仍仅由代码路径与 `E_2FA_REQUIRED`/`E_2FA_INVALID` 分类断言覆盖。
- **生产 GUI 在 HTTPS 下信任自签 CA**：未实现/未验证；生产二进制按内置 `webpki-roots` 拒绝自签，正向 HTTPS 路径是 harness 显式注入测试 CA 后验证的（§0 / §3）。
- **SPKI pin、SSH 隧道、真实公网 CA / 远程主机**：未验证。
- **钥匙串（OS keychain）**：未接；仍为 0600 文件兜底，多服务器并列 UI 未实现。
- **429 倒计时 UI、IME / a11y、交互式窗口滚动与焦点、Windows / macOS**：不在本卡范围，未验证。
- **cgroup 降权**：`kored` 以 VM 普通用户 `kore` 运行，健康页如实显示「插件降权未生效（降级运行）」；不影响本卡认证与 HTTPS 反代结论。

## 7. 证据清单

[evidence/ubuntu-noble/gui-https-totp/](evidence/ubuntu-noble/gui-https-totp/)：

- 构建与环境：`01-vm-apt.log`、`02-vm-go.log`、`02-vm-go-fix.log`、`03-vm-rust.log`、`04-vm-transfer.log`、`05-make-build.log`、`05-make-build-fixed.log`、`06-gui-build.log`、`07-gui-test.log`、`vm-info.log`
- 实例与反代：`08-install.log`、`09-cert-info.log`、`10-nginx-t.log`、`api-healthz.json`、`api-login-basic.json`、`api-enable-panel.json`、`api-manifest.json`、`api-https-healthz.json`、`api-https-system-info.json`、`api-https-login.json`、`api-https-session.json`、`api-https-manifest.json`
- E2E 断言：`11-gui-https-selfsigned.log`、`12-totp-harness.log`、`13-gui-totp-frame.log`、`14-https-harness.log`、`15-gui-https-restore.log`
- 帧：`frames/totp-overview.png`、`frames/https-untrusted.png`

## 8. 清理

VM 用完已销毁：`virsh destroy kore-https-totp` → `virsh undefine kore-https-totp --remove-all-storage`；一次性 SSH key、seed ISO、VM 内 `/tmp/kore-https-totp`（含测试 CA / 服务器私钥 / TOTP 密钥 / 管理员口令）与宿主 scratch 一并删除；既有域 `tiny10-live` / `win11-live` 未触碰。
