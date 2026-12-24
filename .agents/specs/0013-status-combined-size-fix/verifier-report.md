# 0013 · 顶栏「连接状态」合并按钮尺寸修复 — 独立验收报告

> 状态: 编码与静态门禁 PASS / G-28 BLOCKED（2026-12-12 15:58 +0800） · 里程碑: R23 · 角色: verifier（verify-status-size）
> 独立性声明: 本报告全部结论由 verifier 独立复跑得到，未复用 implementer 的结论、输出或证据文件；仅读取仓库源码与工作区状态，未修改实现者的任何文件。
> 写域: 仅本文件。未改 `web/shell.js`、未改实现者证据、未碰运行态资产、未重启 kored、未提交 / push。
> 执行位置: 宿主机（按 verifier 任务卡明确指定；本轮未自行探测 VM 可用性）。

## 1. git diff 核对

命令原文：

```
git diff -- web/shell.js
```

退出码：`0`

关键输出（`@@ -972,10 +972,10 @@` 唯一 hunk）：

```
-    'justify-content:center;width:44px;height:44px;flex:0 0 auto;border-radius:var(--kore-radius-control);' +
+    'justify-content:center;width:32px;height:32px;flex:0 0 auto;border-radius:var(--kore-radius-control);' +
     'background:transparent;color:var(--kore-text-2);cursor:help}' +
     '#kore-status-combined svg{width:18px;height:18px;pointer-events:none}' +
-    '#kore-status-combined .status-ico-pip{position:absolute;right:8px;bottom:8px;width:6px;height:6px;' +
+    '#kore-status-combined .status-ico-pip{position:absolute;right:3px;bottom:3px;width:6px;height:6px;' +
     'border-radius:50%;box-shadow:0 0 0 2px var(--kore-bg-1)}' +
```

核对结论：**恰好两行**，无第三处改动；上下文中的注释、`svg` 18×18、`tip`、`media query` 均未进入 diff。改动与任务卡描述一致。

## 2. 语法检查

命令原文：

```
node --check web/shell.js
```

退出码：`0`；关键输出：无（语法通过）。

## 3. make frontend（重建 + 首屏 gzip 门禁）

命令原文：

```
make frontend
```

退出码：`0`

关键输出：

```
[OK] 前端静态产物已打包: web/dist（69 文件，零依赖；首屏 6 件套 + 22 视图模块 + 插件管理视图 + 按需子模块/组件 + 英文包）
[OK] dist 无 source map / .vite / 全量字体
[OK] JavaScript 语法检查通过（64 个文件）
[INFO] 首屏合计（gzip -9）: 87444 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：87444 字节 ≤ 307200 字节，余量 219756 字节
[OK] 首屏体积无漂移告警：87444 字节 ≤ 基线+5%（89222）
[INFO] i18n 增量（gzip -9）: 2987 字节 / 预算 3072 字节（3 KiB）
[OK] i18n 增量达标：2987 字节 ≤ 3072 字节，余量 85 字节
```

产物计数（命令：`grep -o -F "<pat>" web/dist/shell.js | wc -l`，四个模式同一条命令内逐个执行，退出码 `0`）：

| 模式 | 命中数 | 预期 |
| --- | --- | --- |
| `width:44px;height:44px` | 0 | 0 |
| `width:32px;height:32px` | 1 | 1 |
| `right:3px;bottom:3px` | 1 | 1 |
| `right:8px;bottom:8px` | 0 | 0 |

`web/dist/` 为 gitignored（`git status --short -- web/dist web/shell.js` 只显示 ` M web/shell.js`），重建未引入新的可跟踪改动。

## 4. docs-check 与干净基线对比

### 4.1 本轮工作区

命令原文：

```
make docs-check
```

退出码：`2`（make 把脚本的 1 转成 2）

关键输出：

```
[FAIL] 元信息不合规 3 处（文件见上方明细）
       元信息缺失(里程碑): .agents/specs/0010-siteroot-d1-verification/spec.md
       元信息缺失(状态): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
       元信息缺失(里程碑): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
docs-check: 4 pass, 1 warn, 1 fail
结果: 门禁未通过（1 FAIL）
```

### 4.2 干净基线（独立复现，非引用实现者结果）

命令原文（单条 bash 调用内完成 archive → 解包 → 检查 → 删除）：

```
base=$(mktemp -d /tmp/kore-docbase-verify-status-size-XXXXXX)
git -C /home/pt/Work/GolandProjects/kore-pl/kore archive HEAD | tar -x -C "$base"
cd "$base" && bash scripts/docs-check.sh
# trap 'rm -rf "$base"' EXIT
```

基线退出码：`1`；关键输出：

```
[FAIL] 元信息不合规 3 处（文件见上方明细）
       元信息缺失(里程碑): .agents/specs/0010-siteroot-d1-verification/spec.md
       元信息缺失(状态): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
       元信息缺失(里程碑): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
[FAIL] 相对链接断链 8 条（共检查 1943 条；兄弟仓缺失豁免 43 条）
docs-check: 3 pass, 1 warn, 2 fail
结果: 门禁未通过（2 FAIL）
```

### 4.3 对比结论

| 项 | FAIL 组数 | 明细 |
| --- | --- | --- |
| 干净 HEAD 基线 | 2 | 元信息 3 处 + 相对链接断链 8 条 |
| 本轮工作区 | 1 | 元信息 3 处（与基线逐字一致） |

**本轮没有新增 FAIL**：工作区 FAIL 数比干净基线少 1，少掉的那条（8 条断链）是 HEAD 中已存在的存量问题，由工作区内他人未跟踪的证据文件补齐链接目标后自然消失，与本轮 `web/shell.js` 改动无因果关系（本轮只改 JS，docs-check 扫的是 Markdown）。实现者所称"唯一 FAIL 为存量元信息缺失"与本轮工作区实测一致；但需澄清：若严格以干净 HEAD 为基线，基线还有另一条断链 FAIL，并非只有元信息一项。

一次性目录 `/tmp/kore-docbase-verify-status-size-*` 与两个临时 FAIL 清单已在同一调用内删除；工作区无本轮临时文件。

## 5. G-28 判定：BLOCKED

### 5.1 运行实例仍托管旧前端（独立实测）

命令原文与结果（响应全部管道到 `grep`/`wc`，未落进工作区）：

```
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8787/assets/shell.js   → 200
curl -s http://127.0.0.1:8787/assets/shell.js | grep -o -F 'width:44px;height:44px' | wc -l   → 1
curl -s http://127.0.0.1:8787/assets/shell.js | grep -o -F 'width:32px;height:32px' | wc -l   → 0
curl -s http://127.0.0.1:8787/assets/shell.js | grep -o -F 'right:3px;bottom:3px'  | wc -l   → 0
curl -s http://127.0.0.1:8787/assets/shell.js | grep -o -F 'right:8px;bottom:8px'  | wc -l   → 1
curl -s http://127.0.0.1:8787/assets/shell.js | wc -c   → 64366
```

结论：8787 上运行的实例服务的仍是修复前的样式。接口 200 只证明服务可达，**按 G-28 明文规定不得替代截图**。

### 5.2 为什么旧样式不受 `web/dist/` 重建影响（独立读源码）

`web/embed.go` 实测内容包含 `//go:embed dist/index.html ... dist/shell.js ...` 与 `var Dist embed.FS`，注释明确「全部文件编进二进制，运行期按精确路径只读托管」。因此 `make frontend` 只刷新磁盘 `web/dist/`，不会改变已运行 `kored` 的 embed 副本。

`cmd/kored/flags.go` 实测支持：

```
用法: kored serve [--config <path>] [--state-dir <dir>]
```

即 G-29 认可的隔离实例路径（独立 config + state 落 `/tmp`）在**配置/状态层**是可行的。但隔离实例只能复用现有二进制，而现有二进制 embed 的是旧 `dist/shell.js`，所以它同样会服务 44px 旧样式；要让隔离实例呈现新样式必须重新编译二进制（改 `bin/kored`，属 G-29 明令的运行态写边界），本轮不做。

### 5.3 取图通道盘点

```
command -v chromium / chromium-browser / google-chrome / firefox / playwright   → 全部 absent
command -v agkit   → /home/pt/.local/bin/agkit
command -v xdg-open → /usr/bin/xdg-open
```

无可用浏览器渲染引擎；`agkit` 截图面向已存在的桌面窗口，无法在无浏览器窗口的情况下渲染指定视口的页面。本轮写域只有本报告一个文件，也无权把双端 PNG 写入 `.agents/verify/screenshots/`。禁 X11、禁装包、禁改系统配置。因此**不存在**"不重启运行实例、不改运行态资产、且能产出真实新样式截图"的合法取图路径。

现有 `.agents/verify/screenshots/top-status-desktop-tip.png`（1440×900）与 `top-status-mobile-tip.png`（390×844）实测 mtime 为 **2026-11-24 19:59**，且 `git ls-files --error-unmatch` 显示二者均已入库，属于 18 天前 tip 功能的存量证据，非本轮改动产物，不能充当本轮 G-28 证据。

### 5.4 判定

按 G-28「缺任一项不得声明完成（任务记 BLOCKED，不记 PASS）；拿接口 200 / DOM 断言 / 设计稿替代截图同判」：

**G-28 BLOCKED**。PC 截图、手机截图均未取得；未用接口 200、DOM 断言或旧截图冒充。

### 5.5 G-29 运行态声明

本轮**未改动主实例的任何运行态配置**：未写 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored`；未重启 kored；未启动隔离实例（路径经源码核对后判定无法产出新样式截图，故未执行）。`curl` 响应只进管道，不落工作区。

## 6. 结论

| 检查项 | 结果 | 依据 |
| --- | --- | --- |
| 改动范围（恰好两行） | PASS | §1 git diff 唯一 hunk |
| JS 语法 | PASS | §2 `node --check` exit 0 |
| 前端重建 + 首屏 gzip 门禁 | PASS | §3 `make frontend` exit 0，87444 ≤ 307200 |
| dist 产物计数 | PASS | §3 四条 grep 计数 0/1/1/0 |
| docs-check 无新增 FAIL | PASS | §4 工作区 1 FAIL ⊂ 基线 2 FAIL，元信息明细一致 |
| G-28 UI 双端证据 | **BLOCKED** | §5 运行实例仍为旧样式、embed 决定隔离实例亦为旧样式、无浏览器取图通道、仅有本报告一个写域 |

**最终结论：编码与静态门禁 PASS / G-28 BLOCKED。** 依据：代码改动精确、语法与构建门禁全绿、文档门禁无新增 FAIL；但 G-28 要求的 1440×900 全页 PC 截图与 390×844 手机截图均无法在既定硬边界内合法取得，按门禁条文不得声明完成。

## 7. 收尾复核

- 写入本报告后复跑 `make docs-check`：退出码 `2`，`[INFO] 文档计数: 166 份`（写入前 165，增加的正是本报告），`docs-check: 4 pass, 1 warn, 1 fail`，仍只有同一组元信息 3 处 FAIL，**本报告未引入新 FAIL**。
- 本 verifier 唯一新增文件：`.agents/specs/0013-status-combined-size-fix/verifier-report.md`。因 `git status --short` 把未跟踪目录折叠为一行，需用 `git status --short --untracked-files=all -- .agents/specs/0013-status-combined-size-fix/` 显式核对；实现者的 `summary.md` 与 `evidence/host-no-vm/` 未被本 verifier 改动。
- 复核期间工作区出现**其它 agent 的并发改动**：`cmd/kored/serve_runtime.go`、`internal/core/privilege/service.go`、`scripts/thin-shell-check.sh`（mtime 15:57）与新增 `internal/core/privilege/dirprovision.go` / `dirprovision_test.go`（mtime 15:58–15:59）；均非本 verifier 所写，本轮也未读取或改动其内容。因此「只新增一个文件」的准确表述是：**本 verifier 自身只新增了本报告**，工作区中其他人 concurrent 的文件变动与本轮验收无关。
- 一次性 `/tmp` 目录与临时清单复查：`(none)`，无遗留。
