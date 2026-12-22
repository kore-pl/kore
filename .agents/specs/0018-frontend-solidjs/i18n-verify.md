> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> 归属: i18n-verify（独立 verifier，G-09；未参与实现）· 日期: 2026-12-23 · gate: G-03 / G-07 / G-29 · 结论: PASS

# 0018 主壳 SolidJS 重构 · i18n 懒加载独立验证（i18n-verify）

> Timeline：tree `tree-55511702ab6ffe3f`（收尾迭代轮）。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、[conventions](./conventions.md)、[AGENTS](../../../AGENTS.md) G-03 / G-07 / G-29，以及根目录 AGENTS.md「测试与验证默认在虚拟机内执行」。
> 纪律：只读源码，未改任何代码；未 commit / push；未碰宿主运行态（`.kore-local*`、8787、`bin/kored` 均未触碰）；未装宿主系统包。本报告与证据目录是唯一新增产物。临时管理员口令只存在于 VM 的 `/tmp` 隔离实例，报告与证据一律不出现明文。

## 0. 结论先行

**PASS。** 在临时 Ubuntu 24.04 VM（`kore-i18nv`）内对当前工作树快照独立复跑：

- **构建门禁全绿**：`pnpm -C web install --frozen-lockfile` / `pnpm -C web run build` / `bash scripts/frontend-check.sh` / `go vet ./web/...` / `make build` 全部 **exit 0**。
- **静态断言通过**：`en-US` 文案表位于独立 chunk `dist/index3.js`（84,593 B），入口 `dist/index.js` 中英文表标记 **0 命中**。
- **入口 bundle 变小**：`index.js` gzip **77,386 → 52,280 B（−25,106 B，−32.4%）**；首屏合计 **94,646 → 69,540 B**，预算 307,200 B。
- **运行断言 a–d 全过（12/12）**：首次中文登录页正常；点顶栏语言按钮切英文后导航全英文、无裸键名；`localStorage` 存 `en-US` 后整页重载**首帧即英文**（首个导航快照 t≈22.3 ms，仅一个快照、无中文→英文翻转）；切回中文恢复。`pageerror=0`、`requestfailed=0`。

## 1. 快照

| 项 | 值 |
| --- | --- |
| 快照来源 | 宿主工作树 `/home/pt/Work/GolandProjects/kore-pl/kore`（含未提交改动，即待验证的 lead 改动） |
| 快照时间 | `2026-12-23T04:08:50+08:00`（Asia/Shanghai） |
| 快照包 | `kore-snapshot.tar.gz`（247,425,518 字节，4874 个成员） |
| sha256 | `b3d7538dd8769e6dfea4978c39e9d4549d64768042b3f653a481cd7595ecfc9b` |
| 传输校验 | VM 内 `sha256sum` 与宿主逐字一致；`tar -xzf` 到 `~/kore`，`EXTRACT_EXIT=0` |
| 排除 | 任务指定：`.git`、`web/node_modules`、`.verify-gocache*`、`web/dist`；另按 G-29 / 体积排除根级运行态与 scratch：`.tmp*`、`.kore-local*`、`data`、`logs`、`run`、`bin`、`dist`、`.screenshots`（与上一轮同口径） |

> 快照是共享工作树的瞬时状态；04:08:50 之后其它并行 agent 的改动不在本次结论内。VM 内 `web/dist` 与 `bin/kored` 全部由本次构建重新生成，未使用宿主产物。

待验证的改动（`git diff`，两个文件 +41/−8）：`web/src/i18n/index.ts` 去掉静态 `import en-US`，新增 `ensureLocaleTable()` 动态 `import('./en-US')` 与 `tableVersion()` 响应式版本号；`web/src/main.tsx` 启动时先 `await ensureLocaleTable(locale())` 再 `render`。

## 2. 环境

### 2.1 VM

| 项 | 值 |
| --- | --- |
| VM | `kore-i18nv`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，29G 根分区，IP `192.168.122.160` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default`，`VIRT_INSTALL_EXIT=0` |

### 2.2 工具链（VM 内）

| 工具 | 版本 |
| --- | --- |
| Node / npm | `v24.24.0` / `11.21.3`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 OK） |
| pnpm | `12.26.0`（与上一轮 E2E 同版本） |
| Go | `go1.26.12 linux/amd64`（go.dev 官方 tarball；`go.mod` 要求 `go 1.26`） |
| make / gcc / git | `4.3` / `13.3.0` / `2.43.0`（Ubuntu 24.04 apt） |
| Playwright / Chromium | `1.66.1` / **Chromium 161.0.8219.4**（headless） |

## 3. 逐命令

VM 内 `~/kore`，`PATH` 含 `/usr/local/go/bin`。完整日志见证据 `03-build.log`。

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | ---: | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | 依赖安装完成，lockfile 未变 |
| 2 | `pnpm -C web run build`（`tsc -b` + `vite build`） | **0** | `✓ built in 448ms`；`dist/index.js 148.91 kB │ gzip: 53.13 kB`、`dist/index.css 121.66 kB │ gzip: 17.13 kB`、49 个 JS chunk |
| 3 | `bash scripts/frontend-check.sh` | **0** | `[OK] 首屏体积达标：69540 字节 ≤ 307200 字节`；`[OK] 首屏体积无漂移告警：69540 字节 ≤ 基线+5%（99378）`；`[OK] dist 无 source map / .vite / 全量字体` |
| 4 | `go vet ./web/...` | **0** | 无输出 |
| 5 | `make build` | **0** | `[OK] 构建完成: ./bin/kored`；`bin/kored` 13,799,586 B；`kored 0.1.20` / 协议 `kore.plugin.v1` |

> `make build` 内部再次执行 `pnpm -C web run build`，即第 2 项在同一命令链里跑了两遍，均成功。

补充（文档门禁）：对含本报告的树在 VM 内跑 `make docs-check`（[12-docs-check.log](evidence/ubuntu-noble/i18n-verify/12-docs-check.log)）→ 本报告**元信息合规、相对链接零断链**；门禁仍 exit 2 的唯一原因是 5 个**既有未跟踪文件**（`0016/0017` 的 `spec.md`、`e2e-functional/05a`、`08`、`docs/prototypes/README.md`）缺元信息——VM 快照排除了 `.git`，docs-check 退化为全量 `find`，这些草稿平时因未跟踪而不进判据。与本次改动无关，未改它们。

## 4. 静态断言与 gzip 数值

证据：[04-static-dist.log](evidence/ubuntu-noble/i18n-verify/04-static-dist.log)。探针字符串选只在 `en-US` 表出现的英文短语。

| 断言 | 结果 |
| --- | --- |
| `dist` 文件数 / JS chunk 数 | 96 / 49 |
| 含 `App Store` 的产物 | **仅 `index3.js`** |
| 含 `Could not load the site list` 的产物 | **仅 `index3.js`** |
| `index3.js` 内标记计数 | `App Store`×4、`Overview`×4、`Installed Plugins`×1 |
| 入口 `index.js` 内同名标记计数 | `App Store`×0、`Overview`×0、`Installed Plugins`×0、`Could not load the site list`×0 |
| 入口含中文主表 | 命中（抽样 `概览`） |

**gzip -9 数值对比**（基线取自 `scripts/frontend-check.sh` 内嵌值：259 / 77386 / 17001 = 94646 B）：

| 文件 | 基线 | 本次 | 变化 |
| --- | ---: | ---: | ---: |
| `index.html` | 259 | 259 | 0 |
| `index.js` | 77,386 | **52,280** | **−25,106（−32.4%）** |
| `index.css` | 17,001 | 17,001 | 0 |
| **首屏合计** | **94,646** | **69,540** | **−25,106（−26.5%）** |
| 预算（G-03） | 307,200 | 307,200 | 余量 237,660 |
| `dist` 全量（96 文件） | — | 818,853 | — |

结论：`en-US` 确实被 Vite 拆成独立 chunk，入口不再携带英文表，入口体积下降量与上一轮基线逐字节吻合。

## 5. 运行断言（Playwright，桌面 1440×900）

隔离实例（G-29）：独立 `--config /tmp/kore-i18nv/config.yaml`，state / run / log 全在 VM 的 `/tmp/kore-i18nv/`，监听 `127.0.0.1:18893`（不碰宿主 8787）；`GET /-/healthz` → **200**，日志末行 `kore ready ... addr=127.0.0.1:18893`。管理员口令为一次性随机值，只写 VM 内 `/tmp`（0600）。

| # | 断言 | 实测 | 判定 |
| --- | --- | --- | --- |
| a | 首次中文登录页（或概览）正常 | 登录页：`管理员登录 · 本机控制台`、占位符 `请输入账号` / `请输入口令`、按钮 `登录`、`<html lang="zh-CN">`、无存储语言；登录后导航 10 项中文（概览/网站/数据库/文件管理/软件商店/监控/计划任务/安全/终端/设置），标题「概览」，语言按钮「中」 | **PASS** |
| b | 点顶栏语言切换 → en-US，导航英文、无裸键名，截图 `en-desktop` | 导航 10 项英文（Overview/Websites/Databases/Files/App Store/Monitoring/Scheduled Tasks/Security/Terminal/Settings），标题 `Overview`，`lang=en-US`，`kore_locale=en-US`，裸键名 `[]`，`index3.js` 已在 resource timing 中 | **PASS** |
| c | 存 `kore_locale=en-US` 后整页重载，启动即英文、无中文闪烁证据，截图 `en-boot` | 启动探针：`langAtStart=en-US`；首个导航快照即 10 项英文（`t≈22.3 ms`）；导航快照序列**只有 1 条**（无中文→英文翻转）；重载时先取回 `index3.js` | **PASS** |
| d | 切回中文恢复 | 导航 10 项中文、`lang=zh-CN`、`kore_locale=zh-CN`，截图 `zh-back` | **PASS** |

汇总（[08-e2e-result.json](evidence/ubuntu-noble/i18n-verify/08-e2e-result.json)）：**12 条断言 12 通过**，`pageerror=0`，`requestfailed=0`，console error 3 条（登录前会话探测 401 一条 + 未装插件导致的 API 404 两条；隔离实例未安装任何插件，属预期降级）。

正文仍部分中文是 ADR-0021 的设计（中文为主、英文可选、缺项回退中文），本轮只断言「导航 / 标题为英文且无裸键名」，未把回退中文当缺陷。

### 截图（1440 宽，尺寸由 `identify` 实测）

| 文件 | 尺寸 | 内容 |
| --- | --- | --- |
| `a-login-zh-desktop.png` | 1440×900 | 中文登录页 |
| `en-desktop.png` | 1440×1542（full-page） | 点击语言按钮后的英文导航 |
| `en-boot-desktop.png` | 1440×1542（full-page） | 存 en-US 整页重载后的英文启动态 |
| `zh-back-desktop.png` | 1440×1542（full-page） | 切回中文后的恢复态 |

## 6. 未验证项

- **浏览器矩阵**：仅 Chromium 161.0.8219.4（headless）桌面 1440×900；Firefox / WebKit 未验证。
- **手机视口**：本轮只做桌面；390×844 未复测（G-28 双端证据不适用于本 i18n 验证卡——无 UI 改动，任务只要求桌面）。
- **英文表加载失败的回退路径**：未模拟 chunk 404 / 断网；`ensureLocaleTable` 的 catch 分支（回退中文、允许重试）只有代码阅读，无运行证据。
- **英文覆盖度**：只断言一级导航 / 顶栏标题 / 页面标题；各视图正文的英文翻译完整度未逐页检查（ADR-0021 允许缺项回退中文）。
- **chunk 命名稳定性**：只测一次构建；重建后 `index3.js` 的编号是否稳定不保证（Vite 按内容生成，验证脚本按内容 grep，不依赖固定文件名）。
- **插件承载视图**：隔离实例未安装插件，商店/插件页的英文文案未验证。
- **`make check` 全门禁**：本轮只跑任务指定的 5 条命令；21 段聚合门禁由其它验证卡负责。

## 7. 纪律声明

- 未改任何代码；未 commit / push；未碰宿主运行态；未装宿主系统包。
- 本轮**未改动主实例运行态配置**：`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / 宿主 `bin/kored` 均未触碰，所有写入都在 VM 的 `/tmp` 内。
- 新文件只有：本报告、[证据目录](evidence/ubuntu-noble/i18n-verify/)。

## 8. 证据索引

`evidence/ubuntu-noble/i18n-verify/`：

- `00-snapshot.txt`（快照时间 / 大小 / sha256 / 成员数 / 排除项）、`00-vm-create.log`（virt-install）
- `01-vm-info.log`（VM 与工具链）、`01a-node-pnpm.log`、`01b-go.log`、`01c-apt-make.log`
- `02-transfer.log`（VM 内 sha256 与宿主对照、解压）
- `03-build.log`（5 条命令的完整输出与退出码）
- `04-static-dist.log`（chunk 归属、标记计数、gzip）
- `05-isolated-instance.log`（配置脱敏、healthz、ready）
- `06-browser-install.log` / `06a-browser-relocate.log`（Playwright 1.66.1 + Chromium）
- `07-e2e-run.log`（断言汇总）、`07-i18n-e2e.cjs`（本轮 E2E 脚本，供复现）、`08-e2e-result.json`（逐项原始结果）
- `09-screenshot-manifest.txt`（`file` / `identify` 实测）、`10-kored.log`（实例日志）
- `12-docs-check.log`（本报告所在树的 `make docs-check`，见 §3 补充）、`11-vm-cleanup.log`（VM 清理）
- 4 张 PNG 截图（见 §5）

## 9. 清理

VM `kore-i18nv` 在本报告完成后 `virsh destroy` + `virsh undefine --remove-all-storage`，`/mnt/data/vm/kore-i18nv.qcow2`、seed、一次性密钥与快照一并删除；隔离实例随 VM 销毁，不留后台进程。清理记录见 `11-vm-cleanup.log`。
