# 0013 · 顶栏「连接状态」合并按钮尺寸修复（web/shell.js）

> 状态: 完成编码与静态验证，**G-28 未满足 → 不得声明完成**（2026-12-12 15:52 +0800） · 里程碑: R23 · 角色: implementer（impl-status-size）
> 写域: 仅 `web/shell.js`；`make frontend` 重建了 gitignored 的 `web/dist/`。未碰 `web/app.js` / `style.css` / 文档 / 配置 / 运行态资产；未重启 kored；未提交 / push。
> 证据目录: `evidence/host-no-vm/`（VM 不可用，原因见 `evidence/host-no-vm/vm-availability.md`）。

## 1. 精确改动（git diff -- web/shell.js）

```diff
@@ -972,10 +972,10 @@
   // P0 §2.3：健康灯 + 信息灯合并成一个「连接状态」控件（顶栏 9→4）。
   // app.js 负责数据，壳只做合并呈现：保留两灯的颜色 / pip / aria 文案，点开看完整详情。
   var STATUS_MERGE_CSS = '#kore-status-combined{position:relative;display:inline-flex;align-items:center;' +
-    'justify-content:center;width:44px;height:44px;flex:0 0 auto;border-radius:var(--kore-radius-control);' +
+    'justify-content:center;width:32px;height:32px;flex:0 0 auto;border-radius:var(--kore-radius-control);' +
     'background:transparent;color:var(--kore-text-2);cursor:help}' +
     '#kore-status-combined svg{width:18px;height:18px;pointer-events:none}' +
-    '#kore-status-combined .status-ico-pip{position:absolute;right:8px;bottom:8px;width:6px;height:6px;' +
+    '#kore-status-combined .status-ico-pip{position:absolute;right:3px;bottom:3px;width:6px;height:6px;' +
     'border-radius:50%;box-shadow:0 0 0 2px var(--kore-bg-1)}' +
```

仅两行：合并按钮 44×44 → 32×32；pip `right/bottom` 8px → 3px。svg 仍 18×18，tip / 注释 / media query 均未动。

## 2. 验证命令、退出码与关键输出（宿主机，原因见 vm-availability.md）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `node --check web/shell.js` | 0 | 无输出（语法通过） |
| `make web-dist` | 0 | 无输出；`web/dist/shell.js` 已刷新 |
| dist 核对（4 条 grep） | 0 | `44px` 命中 **0**、`32px` 命中 **1**、`right:3px;bottom:3px` 命中 **1**、`right:8px;bottom:8px` 命中 **0**；`make frontend` 重建后复核同上 |
| `make frontend` | 0 | `[OK] 前端静态产物已打包: web/dist（69 文件）` / `[OK] JavaScript 语法检查通过（64 个文件）` / `首屏合计（gzip -9）: 87444 字节 / 预算 307200` / `[OK] 首屏体积达标` / `[OK] 首屏体积无漂移告警` |
| `make docs-check` | **2** | `docs-check: 4 pass, 1 warn, 1 fail`；`[FAIL] 元信息不合规 3 处` |

### docs-check FAIL 归因（非本轮引入）

FAIL 只点名两个文件，均为**他人已提交的旧批次 spec**：

```
元信息缺失(里程碑): .agents/specs/0010-siteroot-d1-verification/spec.md
元信息缺失(状态):   .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
元信息缺失(里程碑): .agents/specs/0011-siteroot-d1-fix-redteam/spec.md
```

- 二者 mtime 为 13:14:44 / 14:01:11，早于本轮开工 15:46；`git ls-files --error-unmatch` 证实均已提交（非本轮新增）。
- 干净基线 `git archive HEAD | tar -x -C /tmp/kore-doccheck-baseline-0013 && bash scripts/docs-check.sh` → exit **1**，`2 FAIL`（同样的元信息 3 处 + 一条已在工作区修复的断链）；临时目录已删除。
- docs-check 只扫 `docs/**.md` 与 `.agents/**.md`，本轮只改 `web/shell.js`（JS），结构上不可能影响该门禁。
- 写入本批次两份证据 `.md` 后**复跑** `make docs-check`：exit **2**，仍是同一组 3 处元信息 FAIL、无新增 FAIL（文档计数 163→165，两份新文件元信息合规）。证据：`evidence/host-no-vm/docs-check-after-evidence.*`。
- **未修这两个文件**（超出写域）。请 owner / scribe 另行补元信息；本轮不冒充"全绿"。

## 3. G-28 UI 交付双端证据：**未满足，不得声明完成**

- **PC 截图（1440×900 / 1280×800 full-page）：未拿到。手机截图（390×844）：未拿到。** 未伪造、未拿接口 200 或 DOM 断言冒充。
- 阻塞原因（实测，非推测）：
  1. 运行中的 kored 从**二进制 embed** 托管前端（`web/embed.go` 的 `//go:embed dist/`），不是从磁盘 `web/dist/` 读。实测 `curl http://127.0.0.1:8787/assets/shell.js` 返回 200 / 64366 字节，其中 `width:44px;height:44px` 命中 **1**、`right:8px;bottom:8px` 命中 **1**，新值均 **0** —— 即线上页面仍是修复前的样式。
  2. 要让截屏反映本改动必须重建并重启 kored，而 **G-29 明令禁止重启运行中的 kored / 改其持有文件**；本轮未做。
  3. 无可用浏览器自动化取图通道，且页面需要登录；即便取到也只会是旧样式，属于误导性证据。
- 结论：按 G-28 "缺任一项不得声明完成（任务记 BLOCKED，不记 PASS）"，本轮交付状态为 **编码完成 + 静态验证通过 + G-28 BLOCKED**。

## 4. 产品定位自评三问

1. **本页解决什么用户问题**：顶栏「连接状态」按钮原为 44×44，比相邻铃铛 / 设置（32px）明显大一圈，破坏顶栏视觉节奏；本改动把它压回 32×32，并把橙色 pip 从 `8px` 收到 `3px` 紧贴 18×18 图标右下角，保持"健康灯 + 信息灯合并"的可点详情语义不变。
2. **与宝塔、1Panel 同类功能的差距**：这两家是成熟面板产品，状态区通常带历史趋势、阈值配置与通知联动；Kore 是薄壳调度内核，该控件目前只有颜色 + tooltip 的轻量呈现，功能深度有明显差距。但差距属产品能力面，不在本轮两行样式修复范围，未借机扩张。
3. **当前"可用"还是"占位"**：控件本身是**可用**的（两灯已合并、点开可见详情、颜色有语义），不是占位；但本轮"完成"门禁因 G-28 缺双端截图**不得声明完成**。

## 5. 写域与仓库状态

- `git diff --name-only` 显示三处：`web/shell.js`（本轮）、`.agents/LOG/DECISIONS.md`、`pkg/pluginapi/rootaction.go`（后两者开工前已存在，属他人未提交改动，本轮未碰）。
- 新增证据目录 `.agents/specs/0013-status-combined-size-fix/`（本批次）。
- 一次性临时目录 `/tmp/kore-doccheck-baseline-0013` 与 `/tmp/live-shell-0013.js` 已删除；工作区无本轮遗留脚本。
- 未运行 `make check` 全量；未运行任何带 `KORE_REAL_FAULT` 的真故障注入；未使用 X11。
