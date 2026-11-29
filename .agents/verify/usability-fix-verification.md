# 独立验收报告 — r70 两易用性卡点修复（commit c3b1104）

> 验收人：verifier（G-09，`usability-fix-verifier`）｜独立于实现者 `usability-fix`，未复用其结论。
> 任务卡：team task `task-404`（revision 1，已 claim）。
> 工作目录：`/home/pt/Work/GolandProjects/kore-pl/kore`｜被验提交：`c3b1104a112f07f5d7f86b575681670d150a293e`。
> 全程只读复跑；唯一写入物 = 本报告；隔离缓存 / 临时裁剪图已删净；未碰 8787 主实例、`.kore-local-*`、宿主、产品代码；未联网业务。

## 总评：PASS（六维无 BLOCKED 项）

| 维度 | 结论 |
| --- | --- |
| ① N1 源码自洽 | PASS |
| ② N2 归一只命中 E_INTERNAL+read-only / hintFor 8 类无回归 | PASS |
| ③ 门禁退出码 | PASS（usability-check 唯一 FAIL 为存量 waf e2e 沙箱限制，非本提交新增） |
| ④ G-28 四图 | PASS |
| ⑤ 版本 / dist sha | PASS |
| ⑥ git 12 文件 / DCO / 未 push/tag / dirty 原样 / 无残留 | PASS |

---

## ① N1 — web/tasks.js 源码自洽：PASS

`read` 逐行核对（行号为 c3b1104 工作树）：

- `web/tasks.js:36` 备份预设卡 `why` = `注意：命令里的 /var/www 和 /var/backups 不是 Kore 的实际路径，必须先改成你的站点目录（数据目录/sites/域名），否则到点会失败`。
- `web/tasks.js:121-132` `PLACEHOLDER_PATH_RE=/\/var\/www|\/var\/backups/`、`commandNeedsPathFix()`、`updateCmdWarn()`：`S.form.cmdWarn.hidden = !bad`，命中时 `style.borderColor='var(--kore-danger)'`。
- `web/tasks.js:237/240-242` `applyQuickPreset()` 调 `updateCmdWarn()` 并置 fail 色调状态条：`改好路径后再点「新增任务」（共 2 步）`。
- `web/tasks.js:246-255` `presetFromTemplate()` 对含占位路径的 shell 模板覆盖 `why`，文案与 :36 一致（:251）。
- `web/tasks.js:1792-1802` 常驻红字 `cmdWarn`：class `task-cmd-warn row-note-fail`，文本逐字 `请先把命令里的 /var/www 改成你的实际站点目录，把 /var/backups 改成你的实际备份目录，再新增任务（否则到点会失败）`，初始 `hidden=true`，`command.addEventListener('input', updateCmdWarn)` 使改好后自动隐藏；`web/tasks.js:1839/1907` 挂入 `S.form`。

预设卡说明 / 状态条 / 常驻红字 / 自动隐藏四处文案、触发路径、显隐逻辑互相自洽。

## ② N2 — 归一局部性 + hintFor 无回归：PASS

`read` `web/files.js:81-120` + node vm 内存探针（未落任何文件）：

- `:85` `var READONLY_FS_RE = /read-only file system|EROFS|只读文件系统/i;`
- `:86-97` `readOnlyFsText(err)`：`err.code !== 'E_INTERNAL'` 立即返回 `''`；msg/detail 均不匹配 RE 也返回 `''`；仅内部码/英文进 `console.warn`，用户文案 = `tr('files.err.readOnlyFs','这个位置不能写文件，请点到 home 或你的站点目录再试')`（28 字，含「请」）。
- `:98-103` `errText()` 先取 `readOnlyFsText()`，无命中才走原逻辑。

内存探针逐项（PASS/FAIL）：
- PASS `E_INTERNAL`+`read-only file system` → 白话文案，用户串无 `E_INTERNAL`/英文，内部信息仅进 console.warn。
- PASS `E_INTERNAL`+`db corrupted` 不归一（原样含内部码/detail）。
- PASS `EROFS` 变体、中文「只读文件系统」变体均归一。
- PASS `E_CONFLICT` 不归一、detail 保留。
- hintFor 8 类（frameLimit/conflict/extract/chmod/search/copyConflict/rename/batch/restore）内容逐条核对无变化。
- **回归判定用字节同一性**：`hintFor` 与 `showErr` 函数在父提交与 c3b1104 的 sha256 完全相同（`hintFor` 两侧均 `36b466d3…6f5c6`，`showErr` 两侧均 `ed28849b…5b93f2`）；`git diff c3b1104^ c3b1104 -- web/files.js` 仅新增 readOnlyFsText 块 + errText 两行，未触碰 hintFor/showErr。

> 说明：探针中 `copy`+`E_CONFLICT` 命中通用 conflict 提示（覆盖 copy 专属提示）属父提交既有行为，本提交未改，非回归。

## ③ 门禁退出码：PASS

| # | 命令（原文） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `node --check web/tasks.js` | 0 | 无输出（语法 OK） |
| 2 | `node --check web/files.js` | 0 | 无输出（语法 OK） |
| 3 | `make frontend` | 0 | `[OK] 前端静态产物已打包: web/dist（66 文件）`；首屏 gzip-9 合计 **91092 ≤ 307200**（300 KiB，余量 216108）；i18n 增量 2941 ≤ 3072；有体积漂移 WARN（91092 > 基线 90000）但非 FAIL；`web/dist` 为 gitignore 产物，`git status` 无变化 |
| 4 | `bash scripts/usability-check.sh` | 1 | `usability-check: 0 pass, 503 warn, 1 fail, 194 unverified`；唯一 FAIL = `[FAIL] A1 waf: ZeroParam 真跑失败: FAIL github.com/pengtang1024/kore-plugin-waf/tests/e2e 0.380s / ok .../fault [no tests to run] / FAIL` + 汇总 `[FAIL] G-33 有新违规`。经隔离 GOCACHE 复跑确认此为**存量环境问题**：c3b1104 未触碰任何 waf 文件（`git show --name-only c3b1104 \| grep -i waf` 无命中）；直跑诊断报 `go: writing go.mod cache: open /home/pt/go/pkg/mod/cache/download/...: read-only file system`（只读模块缓存）。其余 A1 FAIL（go-build 缓存只读）在隔离 GOCACHE 后全部消失。任务卡明示 waf e2e unshare 沙箱限制为非本写域存量项 → **无新增 FAIL**，维度判 PASS |
| 5 | `GOCACHE=<隔离> GOMODCACHE=<隔离> go test -count=1 -timeout 200s ./...` | 0 | 17 包 `ok` + `web [no test files]`，含 cmd/kored、internal/core/*、internal/platform 全绿（因宿主 `/home/pt/go/pkg/mod`、`/home/pt/.cache/go-build` 只读，故复制模块缓存到工作区隔离目录并把两缓存指向隔离路径；跑后已删净） |
| 6 | `git diff --check` / `git diff --cached --check` / `git diff c3b1104^ c3b1104 --check` | 0 / 0 / 0 | 三者均无输出（无空白错误） |
| 7 | `make secret-check` | 0 | `secret-check: 0 FAIL / 41 处匹配（占位写法 / grep 正则模式均合规，3 WARN）` |
| 8 | `make version-check` | 0 | `version-check: 内核 VERSION=0.1.10 覆盖 24 个插件，全部落在 requires_kore 区间内`（含 Makefile VERSION ↔ main.go 默认版本一致性断言） |

## ④ G-28 四图双端证据：PASS

`identify` 实读宽高（均 PNG 8-bit sRGB，`identify` EXIT=0）：

| 文件 | 实际宽高 | sha256 |
| --- | --- | --- |
| `usability-fix-tasks-desktop-01.png` | 1440×4142 | `790ffe5de5d5ad8b12e3c38487b7242f524548c9d67fde4423852dfaf0d16cfe` |
| `usability-fix-tasks-mobile-01.png` | 390×10872 | `e3b139b4027db5f9d7709b1ddce0102c0f564af49bf656543aabb7133e899fad` |
| `usability-fix-files-desktop-01.png` | 1440×2120 | `18faef97bf76c04f5d85f79a98532e599b9a238faf0f45fcfe87d4aaf102157a` |
| `usability-fix-files-mobile-01.png` | 390×5664 | `dfc361ffff81b03cb9925fa126af5b758621f2c528816741e65ae5a12576aa19` |

- 桌面宽度均 1440、手机宽度均 390（符合 G-28 PC/手机口径，full-page 高度正常）。
- 四图 sha256 `sort -u | wc -l = 4`，互异（无同图缩放冒充双端）。

`read_image` 逐张实读（四张全部打开并肉眼核对）：
- tasks-desktop：计划任务页「每日备份站点」卡说明含必改警示；命令框标红，下方红字逐字可见「请先把命令里的 /var/www 改成你的实际站点目录，把 /var/backups 改成你的实际备份目录，再新增任务（否则到点会失败）」；状态条红色「改好路径后再点『新增任务』（共 2 步）」。
- tasks-mobile：390 宽同样呈现预设卡警示、红字 cmdWarn、fail 色调状态条；Touch 目标/换行正常。
- files-desktop：文件管理「新建文件」弹窗在根目录下显示白话错误「这个位置不能写文件，请点到 home 或你的站点目录再试」（红字），无 `E_INTERNAL`/英文外泄。
- files-mobile：390 宽文件管理页正常渲染（响应式卡片布局 + 底部导航）。

三问自评 `.agents/verify/usability-fix-selfeval.md`（21 行）逐条核对：①本页解决什么用户问题（N1 假成功任务 / N2 内部错误外泄）②与宝塔/1Panel 差距（路径需手改、错误归一覆盖窄、双端适配）③「可用」还是「占位」（结论=可用但范围有限）——三问均有原文，非占位。

> 读图辅助：为看清小字曾用 ImageMagick `convert -crop` 生成临时裁剪图（置于工作区 `.verify-crops/`），读后已 `rm -rf` 删除，无残留；源截图未被修改。

## ⑤ 版本 / dist sha：PASS

- 版本常量同步：`Makefile:29 VERSION ?= 0.1.10` ↔ `cmd/kored/main.go:17 var version = "0.1.10"`（Makefile LDFLAGS `-X main.version=$(VERSION)` 注入）；`README.md:146` 当前版本 v0.1.10；`docs/CORE.md:13` 版本基线 0.1.10（含「0.1.10 修 r70 两处易用性卡点」）；`CHANGELOG.md:7` `[0.1.10] - 2026-11-30`。改动文件内无残留旧版本 dist 引用（`README.md` 无 `kore-x.y.z.tar.gz` 硬编码）。
- `sha256sum dist/kore-0.1.10.tar.gz` = `0958763c6f724966501a689fefa959905c2ea12963a4504fcfecf3bf12f0f8cc`（前缀 0958763c…、后缀 f8cc，与任务卡一致，EXIT=0）。
- sidecar `dist/kore-0.1.10.tar.gz.sha256` 内容逐字 = 上述 sha（一致）。
- 包内校验：tar 含 `kore-0.1.10/kored` + `kore-0.1.10/checksums.txt`（`a0c6d8a0…38d9  kored`）；解包到隔离临时目录后 `cd … && sha256sum -c checksums.txt` → `kored: OK`，EXIT=0。
- 包内二进制版本：`kored version` → `kored 0.1.10` / `协议 kore.plugin.v1`，EXIT=0（二进制内 `strings` 亦命中 `0.1.10`）。
- 隔离解包目录 `/tmp/kore-dist-verify-*` 已删净。

## ⑥ git / 提交纪律：PASS

- c3b1104 精确 12 文件（`git show --name-only --format='' c3b1104 | grep -c .` = 12）：4 截图 + `.agents/verify/usability-fix-selfeval.md` + `CHANGELOG.md` + `Makefile` + `README.md` + `cmd/kored/main.go` + `docs/CORE.md` + `web/files.js` + `web/tasks.js`。无产品代码以外的夹带、无临时资产。
- DCO：`git show -s --format='%B' c3b1104` 含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`。
- HEAD = `c3b1104a112f07f5d7f86b575681670d150a293e`（= 被验提交）。
- 未 push：`git status -sb` = `## main...origin/main [领先 4]`；`git rev-list --left-right --count '@{upstream}...HEAD'` = `0 4`（领先 4、无落后）；`git branch -r --contains c3b1104` 无输出（远端分支不含该提交）。
- 未 tag：`git describe --tags --abbrev=0` = `v0.1.9`（最新 tag 仍 v0.1.9）；`git tag --list '*0.1.10*'` 为空。
- 他人 dirty 原样保留：验收前后 `git status --short` 完全一致，仍为 ` M scripts/usability-pending.txt` + `.agents/.agents/`、`deploy-r67.md`、`e2e-content-write.md`、`e2e-deploy-write.md`、`e2e-system-write.md`、`local-update-plan.md`、`release-batch-plan.md`、`release-batch-prep.md`、`release-inject-verify.md`、`release-r67.md`、`run-user-model.md`、`screenshots/adp-debug-desktop-01.png`、`data/`、`dist/`（untracked）。未提交、未改动其中任何一项。
- 隔离缓存 / 临时资产删净：`.gocache-verify-*`、`.gomodcache-verify`、`.verify-crops/`、`/tmp/kore-dist-verify-*` 均无残留；`git worktree list` 仅 1 行主工作树（无临时 worktree / 分支）。
- 运行态未触碰：本轮无 `kored` 进程（`pgrep -a -x kored` 无命中）；8787 监听器未由本轮启动/停止/改动；未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`。

---

## 结论

六维全部满足任务卡判据，无「不自洽 / 回归 / 截图缺失 / 版本或 sha 不符 / dirty 夹带」任一 BLOCKED 条件。c3b1104 验收结论 **PASS**。唯一非零退出码来自 `usability-check` 的存量 waf e2e 沙箱限制（只读模块缓存 / unshare），与本提交写域无关，不构成新增 FAIL。
