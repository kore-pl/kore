# DNS 服务管理面板 — 独立验收报告

- 验收人：dns-ui-verifier（独立 verifier，不复用实现者结论）
- 时间：2026-12-08（Asia/Shanghai）
- 仓库：/home/pt/Work/GolandProjects/kore-pl/kore
- 验收对象：web/dns.js「DNS 服务管理」面板 + docs/PARITY-MATRIX-2026-12.md + CHANGELOG.md
- **总评：未验证**。四条自动化门禁全部 PASS，静态审查未发现功能性代码缺陷；但 **G-28 双端截图未验证，G-28 未满足**，按门禁「缺任一项不得声明完成（记 BLOCKED，不记 PASS）」，本轮不得记 PASS。

---

## 1. 亲自执行的命令 + 退出码 + 关键输出

### 1.1 node --check web/dns.js
命令：cd /home/pt/Work/GolandProjects/kore-pl/kore && node --check web/dns.js
退出码：**0**；stdout/stderr 均为空（语法检查通过）。

### 1.2 make frontend
命令：make frontend（workdir=kore）
退出码：**0**。关键输出：
[OK] 前端静态产物已打包: web/dist（73 文件，零依赖；首屏 6 件套 + 22 视图模块 + 插件管理视图 + 按需子模块/组件 + 英文包）
[OK] dist 无 source map / .vite / 全量字体
[OK] JavaScript 语法检查通过（68 个文件）
[INFO] index.html      gzip -9:   1006 字节
[INFO] style.css       gzip -9:  25179 字节
[INFO] app.js          gzip -9:  38904 字节
[INFO] shell.js        gzip -9:  20268 字节
[INFO] i18n.js         gzip -9:   1594 字节
[INFO] i18n-zh-CN.js   gzip -9:   1434 字节
[INFO] 首屏合计（gzip -9）: 88385 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：88385 字节 ≤ 307200 字节，余量 218815 字节
[OK] 首屏体积无漂移告警：88385 字节 ≤ 基线+5%（89222）
[INFO] i18n 增量（gzip -9）: 3028 字节 / 预算 3072 字节（3 KiB）
[OK] i18n 增量达标：3028 字节 ≤ 3072 字节，余量 44 字节
判定：首屏预算 PASS；i18n 增量 PASS（余量仅 44 字节，后续加词条需留意）。

### 1.3 GOCACHE=/tmp/kore-dnsui-verify-gocache make build
命令：GOCACHE=/tmp/kore-dnsui-verify-gocache make build（workdir=kore）
退出码：**0**。关键输出：[OK] 构建完成: ./bin/kored
判定：PASS（仅重建 gitignored 的 bin/kored；未重启、未触碰运行实例；见 §5）。

### 1.4 make docs-check
命令：make docs-check（workdir=kore）
退出码：**0**。关键输出：
[INFO] 已排除 .agents/verify/（冻结证据，按证据规范而非文档模板）
[INFO] 文档计数: 154 份 · 证据计数: 707 份
-- 1/6 必需文件 -- [PASS] 16 项 + docs/DECISIONS 66 篇
-- 2/6 元信息 -- [PASS] 全部 154 份合规
-- 3/6 相对链接 -- [PASS] 1909 条全部可达（0 条兄弟仓缺失豁免 SKIP）
-- 4/6 占位词 -- [PASS] 全部 ≤ 2 次
-- 5/6 行数 -- [EXEMPT] PLUGIN-PROTOCOL.md / SIGNING-KEY-SOP.md；[WARN] 越界 11 份（WARN 不阻断）
-- 6/6 关键口径 -- [PASS] '8 MiB' / 'kore.plugin.v1' / '/run/kore' 覆盖达标
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
判定：PASS。11 份行数 WARN 为存量，非本轮引入。

---

## 2. 静态审查（grep + 逐行阅读）

### 2.1 四个方法均有调用点
命令：grep -n "dns.engine" web/dns.js（exit 0）。调用点：

| 方法 | 调用行 | 入参 | 判定 |
| --- | --- | --- | --- |
| dns.engine.start | 401 | {engine} | PASS |
| dns.engine.stop | 402 | {engine, confirm:true} | PASS |
| dns.engine.restart | 403 | {engine, confirm:true} | PASS |
| dns.engine.upgrade | 426 | {engine} | PASS |

第 6–9 行注释与实现一致。四个方法在 doServiceAction / doServiceUpgrade 内确实是 invoke(...) 真调用，不是注释或字符串占位。

### 2.2 confirm 只在 stop/restart
命令：grep -n "confirm" web/dns.js（exit 0）。原文：
- 第 399 行：if (action === 'stop' || action === 'restart') params.confirm = true;
- 第 360/361 行：停止/重启按钮走 askServiceConfirm(...)，先出确认条（第 368–382 行），点「确认」才进 doServiceAction；start 按钮（第 359 行）直接调用，不带 confirm。
判定：PASS。升级（第 420–437 行）未设置 confirm。

### 2.3 upgrade 结果只展示不执行
doServiceUpgrade（第 420–437 行）只做 invoke('dns.engine.upgrade', {engine}) → S.svcUpgrade = d || null → paintService()；成功文案第 430 行为「已获取升级计划（面板没有执行任何升级）。」。paintServiceUpgrade（约第 297–320 行）只渲染版本/包/命令（cmdBlock 可复制）并提示「面板不代执行，请核对后自行在服务器执行」。全文件无第二个 dns.engine.* 执行调用。
判定：PASS。

### 2.4 轮询检查
- grep -n "setInterval" web/dns.js → exit **1，零命中**：PASS（无 setInterval）。
- grep -n "setTimeout" web/dns.js → exit 0，仅第 62 行一处：var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT_MS) : null;。这是请求级 AbortController 超时（第 69 行 clearTimeout(timer)），**不是轮询**；且该行不在本次 git diff 中，属存量代码，非新增。
- 状态加载仍为用户触发/进页各查一次（loadStatus 第 692–702 行只是补 paintService()），未新增定时拉取。
判定：PASS。

### 2.5 响应式与按钮类名
- grep -n "btn" web/dns.js（exit 0）：新增按钮第 355–358 行使用 btn btn-primary / btn btn-ghost，确认条按钮第 376/379 行同样复用 btn 类；未造新按钮样式。判定：PASS。
- **390px 媒体查询：按字面不成立，需 lead 裁定**。grep -n "390px" web/dns.js → exit **1，零命中**；grep -n "390" 同样零命中。文件内全部媒体查询只有两处，均为 max-width:639px：
  - 第 780 行 '@media (max-width:639px){'（存量）
  - 第 791 行 '@media (max-width:639px){.dns-svc-ops .btn{flex:1 1 auto;}}'（本次新增，见 diff）
  另有第 790 行 '.dns-svc-form select.field-input{min-width:0;width:100%;}'。
  事实：不存在字面 @media (max-width:390px)；639px 断点在 390px 视口同样生效，功能上覆盖手机，但验收项「390px 媒体查询存在」若按字面判定则未满足。此处只报事实，不自行修改。
- web/style.css 中确有大量「390px」字样，但那是注释（如第 1297 行「卡片操作条在 390px 上按钮等宽撑满」），不是 dns.js 的新增断点；不作为本项通过依据。

### 2.6 代码缺陷
逐行审查 doServiceAction / doServiceUpgrade / paintService / paintServiceUpgrade / askServiceConfirm / enabledText / applyServiceReadback / hidePanels / loadStatus 及 render 接线，**未发现可确认的功能性代码缺陷**（无空 catch、无吞错、无伪造执行、无重复调用）。唯一需裁定项即 §2.5 的 390px 字面媒体查询缺失。未对产品文件做任何修改。

---

## 3. Git 范围核对（无夹带）

命令与退出码：git status --short（exit 0）、git diff --stat（exit 0）、git diff -- web/dns.js docs/PARITY-MATRIX-2026-12.md CHANGELOG.md（exit 0）。

tracked 改动**恰好三份**，与授权范围一致：
 CHANGELOG.md                  |   4 +
 docs/PARITY-MATRIX-2026-12.md |   5 +-
 web/dns.js                    | 233 ++++++++++++++++++++++++++++++++++++++++---
 3 files changed, 225 insertions(+), 17 deletions(-)

- **docs/RELEASE.md 未出现在改动列表**（round 1 已提交，本轮无残留）：PASS。
- CHANGELOG 的新增仅 Unreleased 下 1 条 Added（DNS 服务管理面板）；Fixed 段 RELEASE.md 条目为上下文行、非本轮新增：无夹带。
- PARITY-MATRIX 改动为 dns 行与 P1 行两条，声称的 node --check / make frontend 已由 §1.1/§1.2 独立复跑确认通过。
- git status 另有大量 ?? 未跟踪文件（.agents/verify/*.md、.agents/verify/screenshots/*.png、dist/*.tar.gz、data/ 等），均为既有未跟踪资产，**不属于本次 tracked 改动集**，未对其做任何写入（本报告除外）。

---

## 4. G-28 双端截图：**未验证，G-28 未满足**

按要求明确写：**双端截图未验证，G-28 未满足**。未伪造、未复用旧截图。

独立探测证据：
- command -v chromium chromium-browser google-chrome google-chrome-stable chrome playwright firefox → 全部 NOT_FOUND（exit 0，逐个打印）。
- ~/.cache/ms-playwright/* → NO_MS_PLAYWRIGHT_CACHE；node_modules/playwright* / @playwright → NO_LOCAL_PLAYWRIGHT。无可用浏览器/自动化二进制。
- window_list（只读）显示 5 个窗口，含一个 Microsoft Edge 窗口，但标题为「数据可视化大屏 - 游戏管理平台 和另外 7 个页面 - 个人 - Microsoft Edge」——是无关应用，未加载 kore DNS 面板；也未处于可产出 390×844 移动视口的状态。
- 只读探测 curl -s --max-time 5 localhost:8787/api/v1/system/info → {"code":"E_UNAUTHORIZED","message":"未授权"}：实例需鉴权，本角色无凭据；且本轮只重建了 gitignored 的 bin/kored 而未重启，运行实例仍用旧 embed 资产，8787 上并不存在本次新增面板。共享沙箱（--unshare-pid）也看不到宿主 kored 进程。
- .agents/verify/screenshots/ 下虽有 dns-feature-write-* / dns-view-* 旧图，但均非本次「DNS 服务管理」面板产物，**未复用、未冒充**。

结论：PC 1440×900 / 1280×800 与手机 390×844 截图均无法产出；产品定位自评三问亦无新证据支撑。按 G-28，缺任一项不得声明完成。

---

## 5. 运行态写边界声明（G-29）

- 本轮**未改动**主实例的 .kore-local.yaml / .kore-local-state/ / .kore-local-run/ / 任何运行态配置或 socket。
- 按任务书显式指令执行了 make frontend（重建 gitignored web/dist）与 GOCACHE=/tmp/... make build（重建 gitignored bin/kored）；**未重启 / 未 kill / 未 reload** 任何服务，运行实例行为未受影响（新二进制未被加载）。
- 唯一写入是本报告 .agents/verify/dns-engine-ui-verify.md（该目录按惯例不提交）。
- 未执行 git add / commit / push / tag。

---

## 6. 最终结论

| 项 | 结论 |
| --- | --- |
| node --check | PASS (exit 0) |
| make frontend（首屏 gzip / i18n 增量） | PASS (exit 0；88385/307200、3028/3072) |
| make build（自定义 GOCACHE） | PASS (exit 0) |
| make docs-check | PASS (exit 0；5 pass/1 warn/0 fail) |
| 静态审查（4 方法 / confirm / upgrade 只读 / 无轮询 / btn 类） | PASS |
| 390px 字面媒体查询 | 存疑：无字面 390px，仅 639px（覆盖 390px 视口），待 lead 裁定 |
| Git 范围（3 份 tracked、无 RELEASE.md 残留、无夹带） | PASS |
| G-28 双端截图 | **未验证 / 未满足** |

**总评：未验证**（自动化与静态项全绿，但 G-28 未满足，不得记 PASS、不得声明完成）。建议 lead：①裁定 §2.5 的 390px 字面断点是否需要补；②在具备浏览器与鉴权的环境补做双端截图与产品定位自评后，再复核 G-28。

