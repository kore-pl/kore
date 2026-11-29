# site-p1 交付独立复核报告（G-09 verifier）

> 复核者：`site-p1-verifier`（独立 verifier，非实现者 site-p1）· 日期 2026-11-29 +08:00 · 任务 `task-380`
> 复核对象：site-p1 交付的 4 笔只 commit 未 push 的提交。全程只读复核，隔离 GOCACHE/GOMODCACHE 跑门禁，未改任何源文件、未 pull/install/run 容器/业务联网、未碰 8787 与 `.kore-local-*`。
> 唯一写入产物：本文件（`kore/.agents/verify/site-p1-verification.md`），精确 `git add` + `commit -s`，只 commit 不 push。

## 总评：PASS

四个维度全部 PASS，未发现临时 index 污染、功能不符、门禁失败、截图缺失或数字不自洽。总评 **PASS**。

| 维度 | 判定 |
| --- | --- |
| 一、临时 index 提交不污染他人 dirty | **PASS** |
| 二、功能实现与声称一致 | **PASS** |
| 三、验证门禁与 G-28 截图硬门 | **PASS** |
| 四、dist/索引一致性 + 诚实边界 | **PASS** |

## 复核的 4 笔提交

| 仓 | 分支 | commit | 父 | 说明 |
| --- | --- | --- | --- | --- |
| kore-plugin-site | develop | `3f6f1f17a0331ce789d7e984465972eb2358a006` | `8d750db` (=origin/main) | site 0.9.0 功能修复 |
| kore-plugins | main | `63035a345da7aabff4b4923c15407e814c679c21` | `2f84392` (=origin/main) | 索引同步 site 0.9.0 |
| kore | main | `8930fa80540560437aa4561d4e5ca239036bffa2` | `0e91e75` | web 建站未生效提示 + 三选一引导（0.1.9） |
| kore | main | `f01f481cfc468772e2038549bb9bd8ac92337d25` | `8930fa8` | docs 回填 |

基线：site `8d750db`、plugins `2f84392`、kore `13d701c`（均 =origin/main）。kore 基线与 8930fa8 之间有一笔设计提交 `0e91e75`（DESIGN-CLEAN-SITE.md），符合预期。当前 HEAD：site=3f6f1f1 / plugins=63035a3 / kore=f01f481。4 笔提交均 signed-off、均只 commit 未 push。

---

## 维度一：临时 index 提交不污染他人 dirty —— PASS

site 仓 `git show --stat --format=fuller 3f6f1f1` 只含 site-p1 自己的 15 文件（CHANGELOG.md / README.md / apply.go / clean_p1_test.go(A) / dockerguard.go / edit.go / info.json / inspect.go / installhint.go(A) / manifest.json / needroot.go / roots.go / sites.go / toggle.go / vhost.go），**无** rollback.go、**无** tests/boundary/rollback_window_test.go。逐 hunk 核对 `git diff 8d750db 3f6f1f1 -- apply.go`：baseline blob `9b0efdc` → commit blob `606d009`，diff 只有 site-p1 自己改动（mode=off 状态、root/default_root、parseRootDirective），**无**他人 staged hunk（他人 hunk 是 snapshotFile/restoreSnapshots 与删除 rollback 定向撤销）。

复核时三仓工作区状态与 lead 2026-11-29 19:15 +08 快照逐字一致：

- site（develop）：`MM apply.go` / `D  rollback.go` / `D  tests/boundary/rollback_window_test.go` / `?? rollback.go` / `?? tests/boundary/rollback_window_test.go` / `?? zeroparam_test.go`。
  - `git diff --cached`：apply.go index blob `606d009`→`11f8d3f`、rollback.go 删除、rollback_window_test.go 删除（3 files，43 insertions / 303 deletions）。
  - `git ls-files -s apply.go` = `100644 11f8d3f4bd8c118c05ac4061df7dd9e4d93c2cd5 0\tapply.go`（未变）。
  - 工作区 apply.go hash = `606d009dcf08bce35466c23709bd46a98c3130bf` == HEAD:apply.go（未被覆盖）；他人 staged blob `11f8d3f` 只在 index。
- plugins：`?? .tmp-validate-out.txt` / `?? dist/`（无 staged）。
- kore：` M scripts/usability-pending.txt` + 大量既有 untracked（`.agents/.agents/`、多个 .agents/verify/*、screenshots/adp-debug-desktop-01.png、`.gocache-kore-014/015/016/017/`、`data/`、`dist/`），无 staged。

结论：GIT_INDEX_FILE 临时 index 提交只 add 自己文件，原 index 与工作区一字节未动，**无污染**。

---

## 维度二：功能实现与声称一致 —— PASS

逐条核对 committed diff + 新增 `clean_p1_test.go`（216 行）断言，全部真实非壳：

- **mode=off 不静默成功**：`site.create`/`site.delete` 在 mode=off 返回 `applied=false, config_saved=true, status="saved_not_applied"` + 白话 message（"配置已保存，但本机没有可用的 nginx，尚未生效…"）；status 枚举 `siteStatusApplied="applied"` / `siteStatusSavedNotApplied="saved_not_applied"`；`test_skipped`/`reload_skipped` 如实 true。
- **site.list / site.create 新字段**：list 返 `default_root_base` / `nginx_install_command` / `nginx_container`；create 返 `root` / `default_root` / `config_saved` / `status` / `message`。前端 `loadRootBase()` 用后端 `default_root_base`，`submitRoot = w.rootTouched ? rootPath : ''`——**前端未手改不提交 root**。
- **三选一引导（G-33 A3 白话）**：`appendRecoveryActions()` = 复制安装命令 / 连接已检测容器 / 仅保存配置；无命令或容器时按钮 disabled + title 说明原因；`nginxInstallCommand()` 读 `/etc/os-release`，`installCommandForOSRelease()` 覆盖 apt/dnf/apk/pacman/zypper。连接容器按钮写 `site.config.set {nginx_mode:'docker', docker_container:name}` 并重检测。pending 结果卡片不渲染"在浏览器打开/复制 hosts"CTA。
- **E_CONFLICT 完整路径 + detail.hint**：`conflictErr()` 带完整路径与 hint（"不会自动删除或覆盖…改名或迁移"）；前端文案一致。
- **受控写 store.dir 同源**：`protocolVHostDir="/etc/nginx/conf.d"`，`newVHostStore()` 通道可用时 dir 固定；`preflightWrite()` 先 `checkConfDirConsistency()`，host_conf_dir≠store.dir → `invalidParam "配置路径分叉"` fail-closed，不落盘。
- 单测 8 个 P1 用例 `-v` 全 PASS（含 `TestInstallCommandForOSRelease` 的 debian/ubuntu/fedora/rocky/alpine/arch/unknown 7 子测试），断言真实校验字段值、配置落盘、宿主文件不被覆盖。

---

## 维度三：验证门禁与 G-28 截图硬门 —— PASS

所有命令用隔离缓存 `GOCACHE=/home/pt/Work/GolandProjects/kore-pl/.tmp-site-p1-verify-gocache`、`GOMODCACHE=/home/pt/Work/GolandProjects/kore-pl/.gomodcache-pyext` 执行（仓内未造 untracked）。

| 命令 | 退出码 / 关键输出 |
| --- | --- |
| site `go test -count=1 -timeout 200s ./...` | **0**（4 包 ok；boundary 20.461s） |
| site `make check` | **0**（gofmt clean · go vet · go test 全 ok · `go test -race ./tests/boundary/...` ok） |
| kore `go test -count=1 -timeout 200s ./...` | **0**（17 包 ok + web no test） |
| `node --check web/sites.js` / `web/site-edit.js` | **0 / 0** |
| kore `make frontend` | **0**（首屏 gzip 91092 B / 307200 B ≤300 KiB；i18n 2941/3072 B） |
| kore `make version-check` | **0**（内核 VERSION=0.1.9 覆盖 24 插件全在区间内；0.1.9 < 0.2.0） |
| kore `make check` | **0**（21/21 段全通过，末尾 `[OK] 门禁全部通过`；两条段内 FAIL 均为已知 WARN 级不阻断：A1 waf ZeroParam 属清单内存量、G-33 2 处新违规属 WARN 级——判据未放宽，均非本次改动引入） |
| plugins `bash scripts/validate-index.sh` | **0**（schema/24 条 sha/版本单调/47 预设引用/market 逐字节/ed25519 验签全过） |
| plugins `bash scripts/validate-presets.sh` | **0**（8 预设 / 24 插件 / 0 FAIL / 0 WARN） |
| plugins `bash scripts/build-market.sh --check` | **0**（market/plugins.js 与索引逐字节一致） |

测试后三仓 status 仍等于 lead 快照，未新增 untracked（web/dist 被 .gitignore 忽略；dist/ 本就存在）。

**G-28 双端截图硬门（已实测）**：

| 文件 | identify | sha256 | 视觉复核 |
| --- | --- | --- | --- |
| `kore/.agents/verify/screenshots/site-clean-desktop-01.png` | 1440×1031 | `3e5c5b22a9e5af4004bcd921653ac5e1994fa245df428314dc760652cccfdbc0` | 已 `read_image` 实看 |
| `kore/.agents/verify/screenshots/site-clean-mobile-01.png` | 390×844 | `e40328d30efa87038a13ad698eb091b44a56f1724407d50feea54d7d2020fa65` | 已 `read_image` 实看 |

两张 sha 互异、committed blob 与工作区一致；均已在 8930fa8 提交中。已实际 `read_image` 逐张查看：桌面与手机均清晰可见「配置已保存 · 未生效 · <domain>」卡片、白话说明、vhost 路径、三选一按钮行（复制安装命令 / 连接已检测容器（灰） / 仅保存配置）与 nginx 提示条，手机 390×844 视口内完整可见，无"在浏览器打开"误导 CTA。`kore/.agents/verify/site-clean-selfeval.md` 已提交且三问自评齐全（§3：解决什么用户问题 / 与宝塔 1Panel 差距 / 可用还是占位）。

---

## 维度四：dist/索引一致性 + 诚实边界 —— PASS

- site 0.9.0 dist：`kore-plugin-site/dist/site-0.9.0.tar.gz` 实测 sha256 `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`、大小 2959443 B；与 `dist/site-0.9.0.tar.gz.sha256` sidecar 一致；四处一致：`index/plugins.json`（version 0.9.0 / size_bytes 2959443 / sha 781ffe8b…）、`index/versions.lock.json`（version 0.9.0 / sha 781ffe8b…）、`market/plugins.js`（site version 0.9.0）、4 个 presets（site version 0.9.0）。63035a3 提交改动这四处 + 签名重签。`validate-index.sh` 确认 market 与索引逐字节一致。
- kore 0.1.9 dist：`kore/dist/kore-0.1.9.tar.gz` 实测 sha256 `d0246573cb57a06469a5b25bb10dbfb9337554d89067d6060df2acec6c4641e1`（5154227 B），与 f01f481 回填的 selfeval 记录一致；VERSION=0.1.9（Makefile 与 cmd/kored/main.go 一致）<0.2.0。
- size_bytes 口径：`info.json` 的 `size_bytes=2959445` 与实测 tarball 2959443 B 差 Δ2；这是 `validate-index.sh` 文档化的"自指估算值"（info.json 被打进 tarball，偏差容限 ±32），索引与下载校验一律以 release 实测 size 为准，selfeval §4 已如实标注"实际 2959443 B，size_bytes 收敛 2959445（Δ2 内）"——非缺陷。
- **诚实边界核对**：selfeval §7 / f01f481 如实标注「连接已检测容器」本环境无容器，只验证 UI 禁用态 + 后端 config.set 契约，设计 §4 P1 第 2 条（有容器→连接→applied=true、Host 回 200）本环境**未真机复跑**，不当已实测采信。报告采信该边界，不将其计为已通过的真机项。

---

## verifier 命令 / 退出码汇总（速查）

- `git show --stat --format=fuller 3f6f1f1` / `git diff 8d750db 3f6f1f1 -- apply.go` / `git diff --cached` / `git ls-files -s apply.go` —— 临时 index 无污染。
- `go test -count=1 -timeout 200s ./...`（site）→ 0；`go test ... -run 'TestCreateOffMode...' -v .` → 8 用例全 PASS。
- `make check`（site）→ 0；`go test -count=1 -timeout 200s ./...`（kore）→ 0；`node --check web/*.js` → 0/0。
- `make frontend`（kore）→ 0（91092/307200 B）；`make version-check` → 0；`make check`（kore）→ 0（21/21 段）。
- `validate-index.sh` / `validate-presets.sh` / `build-market.sh --check`（plugins）→ 0/0/0。
- `identify` + `sha256sum` + `read_image`（双端截图）→ 尺寸/哈希/视觉全确认。

**总评：PASS。**
