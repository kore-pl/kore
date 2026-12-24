# 容器引擎页签（web/container.js）独立验收报告

- 验证者：container-ui-verifier（独立 verifier，不复用实现者结论）
- 验证时间：2026-12-08 14:47–14:52 +08:00（Asia/Shanghai）
- 范围：web/container.js 第三个页签「引擎」接入 container.engine / engine.start|stop|restart|upgrade，以及同步更新的 docs/PARITY-MATRIX-2026-12.md、CHANGELOG.md
- 独立性 / 副作用声明：本轮未修改任何产品文件，未执行 git add/commit/push/tag，未改动 .kore-local* / state / socket / 运行实例；对 8787 只做只读 GET。唯一写入是本报告 .agents/verify/container-engine-ui-verify.md（按惯例不提交）。

## 结论总表

| 项 | 判定 | 依据 |
| --- | --- | --- |
| 1. node --check | PASS | exit 0，零输出 |
| 2. make frontend | PASS | exit 0；首屏 88385 B ≤ 307200 B；i18n 增量 3028 B ≤ 3072 B；JS 语法检查 68 文件全通过 |
| 3. make build（GOCACHE 覆盖） | PASS | exit 0；仅重建 gitignored 的 bin/kored / web/dist |
| 4. make docs-check | PASS | exit 0；5 pass / 1 WARN（非阻断）/ 0 fail |
| 5. 静态审查 | PASS | 5 调用点、confirm 仅 stop/restart、setInterval 零命中、新 media query 与 44px 存在、upgrade 无执行类调用 |
| 6. git 改动面 | PASS | tracked 改动恰好 3 份，无 docs/RELEASE.md 夹带 |
| G-28 双端截图 | 未验证 / G-28 未满足 | 无浏览器与 Playwright 二进制、无加载 kore 面板的窗口、8787 需鉴权且在线资产仍是旧版 |

> 总体：代码与文档门禁 PASS；G-28 未满足，因此不得声明「完成」（G-28 为硬门禁）。

---

## 1. JS 语法检查

命令：

    cd /home/pt/Work/GolandProjects/kore-pl/kore && node --version && node --check web/container.js; echo "EXIT_CODE=$?"

- 退出码：0
- 关键输出：v24.21.0；node --check 无输出（成功即静默）。

## 2. make frontend

命令：

    cd /home/pt/Work/GolandProjects/kore-pl/kore && make frontend; echo "EXIT_CODE=$?"

- 退出码：0
- 关键输出原文：

    [OK] 前端静态产物已打包: web/dist（73 文件，零依赖；首屏 6 件套 + 22 视图模块 + 插件管理视图 + 按需子模块/组件 + 英文包）
    [OK] dist 无 source map / .vite / 全量字体
    [OK] JavaScript 语法检查通过（68 个文件）
    [INFO] 首屏合计（gzip -9）: 88385 字节 / 预算 307200 字节（300 KiB）
    [OK] 首屏体积达标：88385 字节 ≤ 307200 字节，余量 218815 字节
    [OK] 首屏体积无漂移告警：88385 字节 ≤ 基线+5%（89222）
    [INFO] i18n 增量（gzip -9）: 3028 字节 / 预算 3072 字节（3 KiB）
    [OK] i18n 增量达标：3028 字节 ≤ 3072 字节，余量 44 字节

- 判据：首屏 88385 B ≤ 300 KiB 达标；i18n 增量 3028 B ≤ 3072 B 达标（余量仅 44 B，后续新增文案需复测）；JS 语法检查 68 个文件全通过。

## 3. make build（覆盖只读 Go 缓存）

命令：

    cd /home/pt/Work/GolandProjects/kore-pl/kore && git check-ignore -v bin/kored web/dist/index.html web/dist/app.js && GOCACHE=/tmp/kore-ctrui-verify-gocache make build; echo "BUILD_EXIT=$?"

- 退出码：0（ignore 检查 0；build 0）
- 关键输出：

    .gitignore:6:/bin/    bin/kored
    .gitignore:13:web/dist/    web/dist/index.html
    .gitignore:13:web/dist/    web/dist/app.js
    [OK] 构建完成: ./bin/kored

- 只重建 gitignored 产物：达标（bin/kored 与 web/dist/* 均被 .gitignore 命中，未产生新的 tracked 改动）。

## 4. make docs-check

命令：

    cd /home/pt/Work/GolandProjects/kore-pl/kore && make docs-check; echo "EXIT_CODE=$?"

- 退出码：0
- 关键输出：docs-check: 5 pass, 1 warn, 0 fail / 结果: 门禁通过（1 WARN 不阻断）；检查 154 份文档元信息、1909 条相对链接全部可达；WARN 为 11 份文档行数越界（存量，非本次改动）。
- 结论：PASS（1 WARN 非阻断）。

---

## 5. 静态审查（逐项命令 + 行号证据）

工作目录 cd /home/pt/Work/GolandProjects/kore-pl/kore。

### 5.1 调用点（要求 5 处：状态 + 4 动作）

命令：grep -nE "invoke\(.container\.engine" web/container.js
- 退出码 0，计数 5：
  - 319: invoke('container.engine', {}) —— 状态
  - 387: invoke('container.engine.start', params)
  - 388: invoke('container.engine.stop', params)
  - 389: invoke('container.engine.restart', params)
  - 417: invoke('container.engine.upgrade', {})
- 结论：PASS。

### 5.2 confirm 语义

命令：grep -nE 'confirm' web/container.js
- 引擎相关处仅 388（stop）与 389（restart）带 params.confirm = true；319 状态、387 start、417 upgrade 均无 confirm。
- 面板内二次确认链：364/365 点「停止/重启」只置 S.engConfirm 并重绘 → 372–379 渲染 .ctr-eng-confirm 面板 → 377 确认后调用 doEngineAction(S.engConfirm) → 388/389 才带 confirm:true；ESC 可取消（888）。
- 其余 confirm 命中（472 pull、487 rmi、498 update、812 act()、885 确认弹层）属既有镜像/容器逻辑，非引擎页新增，不计入本次判据。
- 结论：PASS。

### 5.3 setInterval 零命中

命令：grep -nE 'setInterval' web/container.js
- 退出码 1，零输出。结论：PASS（无轮询）。

### 5.4 新增 media query 与 44px 触摸目标

命令：grep -nE '@media' web/container.js / grep -nE 'min-height:[[:space:]]*44px' web/container.js
- 新增媒体查询：84 行 @media (max-width:639px){.ctr-eng-actions .btn,.ctr-eng-confirm-ops .btn{flex:1 1 auto}；85 行 .ctr-eng-cmd-row{flex-direction:column}.ctr-eng-cmd-row .btn{width:100%}}
- 新增 44px：75 行 .ctr-eng-actions .btn{min-height:44px}；79 行 .ctr-eng-confirm-ops .btn{min-height:44px}；83 行 .ctr-eng-cmd-row .btn{min-height:44px}
- 结论：PASS。

### 5.5 upgrade 只渲染命令、无执行类调用

命令：grep -nEi 'fetch\(|XMLHttpRequest|PUT|apt(-get)? install|dnf install|pacman -S|systemctl (start|stop|restart)' web/container.js
- 命中 112 行 fetch(API + method, init)：这是通用 invoke() 传输层（POST 到 /api/v1/invoke/container/<method>），并非包管理端点，也非 upgrade 专属路径。
- 153 / 215 行的 dnf install / systemctl enable 出现在给用户看的提示文案里，不是执行。
- loadUpgrade()（413–424）唯一网络动作是 invoke('container.engine.upgrade', {})；paintUpgrade()（425–450）只做 pre 文本渲染 + 「复制」按钮（copyExecText），440 行明示「面板不执行升级」；无 fetch/PUT 到 apt/dnf/yum 端点、无命令 eval/exec。
- 结论：PASS。

### 5.6 静态审查缺陷

- 未发现缺陷。未做任何修改（报告中的原文行号即证据）。
- 观察（非缺陷，供 lead 知悉）：doEngineAction 的 else 分支（389 行）对任何非 start/stop 动作都会带 confirm:true，当前调用方只会传 start/stop/restart，行为正确；文档提到的 executed:false 是后端契约描述，前端未读取该字段，不构成不一致。

---

## 6. 最终 git 改动面（最后一步取 diff）

命令：

    cd /home/pt/Work/GolandProjects/kore-pl/kore
    git status --short
    git diff --stat
    git diff -- web/container.js docs/PARITY-MATRIX-2026-12.md CHANGELOG.md

- git diff --name-only 计数：3，恰为 CHANGELOG.md、docs/PARITY-MATRIX-2026-12.md、web/container.js。
- git diff --stat 原文：

     CHANGELOG.md                  |   1 +
     docs/PARITY-MATRIX-2026-12.md |   6 +-
     web/container.js              | 192 +++++++++++++++++++++++++++++++++++++++---
     3 files changed, 182 insertions(+), 17 deletions(-)

- git diff --name-only | grep -c 'docs/RELEASE.md' → 0（exit 1 = 未出现）；git log -2 显示 docs/RELEASE.md 只在前一轮提交 415190c 里，当前 diff 无夹带。
- git status --short 另有大量 ??（.agents/verify/*、dist/*.tar.gz、data/、.agents/.agents/）为既有未跟踪证据/产物，不是 tracked 改动；本轮未新增除本报告外的文件。
- 文档改动核对：PARITY-MATRIX 把 container 行从「引擎安装/版本/升级缺失」改为「D1/D5/D10 已交付、D2 未做」，并在缺口表与进度表写明 272e995 后端提交与前端接入；CHANGELOG 新增一条引擎页签条目。口径一致、无夹带。
- 结论：PASS。

---

## G-28 双端截图：未验证，G-28 未满足

按要求明确写：双端截图未验证，G-28 未满足。未伪造、未复用任何旧截图。

只读探测证据（命令）：

    for b in chromium chromium-browser google-chrome google-chrome-stable firefox playwright; do command -v "$b"; done
    npx --no-install playwright --version
    node -e "for(const m of ['playwright','playwright-core','puppeteer']){try{console.log(require.resolve(m))}catch(e){console.log(m+': NOT_FOUND')}}"
    ls -la ~/.cache/ms-playwright
    curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/
    curl -s http://127.0.0.1:8787/api/v1/system/info
    curl -s http://127.0.0.1:8787/assets/container.js -o /tmp/kore-ctrui-verify-served-container.js && grep -c 'container.engine' /tmp/kore-ctrui-verify-served-container.js
    mcp__agkit__window_list(limit=50)

- 浏览器/自动化：6 个二进制全部 not found；playwright / playwright-core / puppeteer 模块 NOT_FOUND；npx playwright 因 npm 缓存只读（EROFS）失败；~/.cache/ms-playwright 只有 .links，无浏览器包。
- 窗口（window-calls 只读枚举，共 5 个）：tabby、org.gnome.Nautilus（回收站）、docker-panel（Docker Panel）、microsoft-edge（“推送 | 直播游戏系统对接文档…”）、dsh-desktop-next（DeepSeek Harness）——无加载 kore 面板的浏览器窗口。
- 8787：根页 HTTP 200（未授权起始页，app.js 仅在登录成功后 mount）；GET /api/v1/system/info → HTTP 401 {"code":"E_UNAUTHORIZED","message":"未授权"}。
- 在线资产：GET /assets/container.js 返回 55411 字节，container.engine / 引擎 均 0 命中；本地 web/dist/container.js 则 7 命中 —— 运行实例确实未加载新 embed 资产，即使能截图也截不到本次改动。
- 因此缺失 G-28 要求的 ① PC 1440×900/1280×800 截图 ② 手机 390×844 截图 ③ 产品定位自评三问；按 G-28 判据，任务不得记 PASS/完成，应记 BLOCKED，待新 embed 资产上线并完成双端截图后复验。

---

## 交付判定

- 命令级门禁：全部 PASS（node --check / make frontend / make build / make docs-check）。
- 静态审查：PASS，未发现缺陷。
- 改动面：PASS，恰好 3 份 tracked 文件，无夹带。
- G-28：未验证 / 未满足（硬阻断）。
- 最终建议：lead 可将本检查点记为「门禁 PASS、G-28 BLOCKED」，不要对外声明 UI 交付完成。

