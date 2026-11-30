# ui-shot.sh 修复 · 官方脚本复现 waf-l7 双端证据（task-43 / G-28）

> 执行者：`ui-shot-fix`（task-43）· 2026-11-30 · 写域：`scripts/ui-shot.sh`、`.agents/verify/screenshots/waf-l7-{desktop,mobile}-01.png`、本文件。
> 工具提交：`bece1d064490a3009818037b4abb4bd9b5d3b6c7`（`bece1d0`）`[agent:ui-shot-fix] fix(scripts): ui-shot 登录补 username + 分区深链断言 + 移动端目标面板滚动`（1 file, +55/−4；未 push / 未 amend / 未 `git add .`）。
> 本报告随另一条 `[agent:ui-shot-fix] docs(verify)` 提交落盘；不 push、不改历史。

## 0. 结论

官方 `scripts/ui-shot.sh` 修复后，**同一脚本**跑通两个场景且 exit 0：

| 场景 | 命令要点 | 退出码 | desktop | mobile |
| --- | --- | --- | --- | --- |
| `dashboard` | `--route dashboard` | **0** | 1440x900 full-page, 141900 B | 390x844, 70219 B |
| `waf-l7` | `--route 'security/network?section=waf' --mock … --expect-text 'CC 限流'` | **0** | 1440x2926 full-page, 371701 B | 390x844, 58131 B |

`waf-l7` 两张新图与修复前 HEAD 里的两张旧图 **sha256 逐字节一致**：`6fe3801e…4ad0`（desktop）/ `bca1337f…f568`（mobile）。也就是说官方脚本已能复现此前只能靠「脚本副本 + 3 处手改」拿到的证据，双端构图（含移动端滚动落点）与旧图完全相同——差异为空，见 §4。

## 1. 根因（读码 + 提交史 + 既有证据）

1. **登录体缺 `username`（exit 5，阻塞所有场景）**：ADR-0057 / T4 `7af792f` 起 `internal/core/httpapi/handlers_auth.go` 的登录校验先查账号，缺失直接 400「请输入账号」；而 `scripts/ui-shot.sh` 最后改动是 `e60bb72`（2026-11-24），登录请求体仍只有 `{"password":…}`。`curl -fsS` 对 400 返回 22，脚本在 `step=login` 直接 exit 5。该现象已由 `.agents/verify/waf-l7-ui.md` §3 复现并记录（`curl: (22) … 400`）。
2. **路由断言无法表达分区深链（exit 6 风险）**：`web/shell.js` 的 `normalize()` / `subOf()` 都先剥掉 `?`，`KoreShell.current()` 返回的是路由键 `security/network`，不含 `?section=waf`；旧脚本用 `current() === cfg.route` 严格相等，深链永远等不到。且分区视图是懒加载的，只等 `current()` 会在目标 section 面板渲染前就截图。
3. **移动端不滚动目标面板**：手机截图固定 `390x844` 视口、`fullPage=false`；WAF 的「CC 限流」面板在首屏之下，不滚动就只会截到页首（页面顶部），拿不到目标面板内容。

## 2. 修复点（只改 `scripts/ui-shot.sh`，零新依赖）

1. **登录体补 `username`**（`--data '{"username":…,"password":…}'`）：
   - 账号**优先从生成的隔离 config 读**：`kored admin-password --set` 会把 `auth.admin_username` 幂等写回 `seed.yaml`（ADR-0057 §3.1 / §3.3.1），脚本用 sed 读回该键；读不到才回退 `admin`。
   - `write_config()` 同步把 `auth.admin_username` 写进 `serve` 使用的最终配置，保证「登录体账号」与「实例解析的账号」同源，不靠默认归一化隐式对齐。
   - 口令仍是每次运行 `head -c 12 /dev/urandom` 随机生成，未写死任何凭据；账号是标识符不是秘密（ADR-0057 §3.1）。
2. **分区深链断言**：路由比较改为 `String(cfg.route).split('?')[0]`；从 `?section=<id>` 提取分区，随后等待
   - `.kore-section-tabs [data-sub="<id>"][aria-selected="true"]`（目标分区 tab 已激活）；
   - `.kore-sections .kore-hub-body` 有子节点（懒加载视图已把目标面板渲染出来）。
   两者任一超时按原语义 exit 6 并给出「分区未激活 / 面板未渲染」的明确文案。
3. **移动端截图前滚动目标面板**：新增可选 `--scroll-to <selector>`；未显式给出且是移动端视口时，若同时给了 `--expect-text`，自动滚到「包含该文本的第一个 `section.panel`」顶部（`scrollIntoView({block:'start'})`）。这样 `--expect-text 'CC 限流'` 即命中 CC 面板且保留面板标题，与旧图构图一致。
4. **兼容性**：`--route` 不含 `?section=` 时行为与修改前一致；退出码语义不变（2/3/4/5/6/7）；依赖仍只有脚本原本要求的 `curl/python3/identify/file/tar` + 已装 node/playwright。

## 3. 命令与退出码（可直接复跑）

```text
$ bash scripts/ui-shot.sh --scene dashboard --route dashboard --desktop --mobile \
    --out-dir .tmp/ui-shot-fix/dashboard
[OK] desktop 1440x900 141900B …
[OK] mobile 390x844 70219B …
[DONE] scene=dashboard route=dashboard
exit 0

$ bash scripts/ui-shot.sh --scene waf-l7 --route 'security/network?section=waf' \
    --desktop --mobile --mock .tmp/ui-shot-fix/mock.json --expect-text 'CC 限流' \
    --out-dir .agents/verify/screenshots
[OK] desktop 1440x2926 371701B …/waf-l7-desktop-01.png
[OK] mobile 390x844 58131B …/waf-l7-mobile-01.png
[DONE] scene=waf-l7 route=security/network?section=waf
exit 0

$ file .agents/verify/screenshots/waf-l7-*.png
exit 0（PNG image data, 8-bit/color RGB, non-interlaced）
$ identify -format '%f %wx%h %b\n' .agents/verify/screenshots/waf-l7-*.png
waf-l7-desktop-01.png 1440x2926 371701B
waf-l7-mobile-01.png 390x844 58131B
exit 0
```

反例回归（确认没放宽门禁）：

```text
$ bash scripts/ui-shot.sh --scene neghit --route 'no/such' --desktop --out-dir .tmp/ui-shot-fix/neg-test
[FAIL] step=route 路由 "no/such" 不存在或未渲染，当前回落到 "404/such"
exit 6

$ … --route 'security/network?section=waf' --mobile --expect-text 'CC 限流' --scroll-to '.waf-l7-status' …
[OK] mobile 390x844 58208B
exit 0
```

`--scroll-to` 探针只用于验证新选项可用；其落点比面板标题低，会裁掉面板头，故正式证据不指定该选项，走「自动滚到包含期望文本的 `section.panel`」，以保持与旧图一致。

`waf-l7` 场景的 mock 为**临时件**（`.tmp/` 下、跑完即删、未入库），隔离实例仍是真实 kored + 真实登录 + 真实 Chromium，仅 WAF 方法响应为桩。关键值按旧图反推并与旧 mock 等价：`waf.status` = available/engine `modsecurity 3.0.12`/rules_count 2/backend `{channel:true,present:true,mode:enforce,level:standard,banned_count:3,rules_count:4}`；`waf.bans` = 2 条（IPv4 `203.0.113.7` 剩 58 分钟、IPv6 `2001:db8::7` 永久）；`waf.rules`/`waf.logs` 空；`waf.l7.status` = enabled、fragment `{rate:10,burst:20,status:503,size:196,marker_present:true}`、dump 已通过、hint「CC 防护已生效（全站、按客户端 IP 限速）」；`/-/onboarding` 不自动弹。

## 4. 与旧图的差异（覆盖前后对照）

| 文件 | 修复前（HEAD 旧图） | 修复后（官方脚本实跑） | 差异 |
| --- | --- | --- | --- |
| `waf-l7-desktop-01.png` | 1440x2926 · 371701 B · sha `6fe3801e7c0d632de7b4df85c206c7c00977e1144183c9309460f03fa5854ad0` | 1440x2926 · 371701 B · sha 同上 | **无（逐字节相同）** |
| `waf-l7-mobile-01.png` | 390x844 · 58131 B · sha `bca1337fa5e35bf957d9cb5458c490e4379be78fba31ca5716ffccb3a960f568` | 390x844 · 58131 B · sha 同上 | **无（逐字节相同）** |

判定依据：`sha256sum` 新旧一致；`compare -metric AE`（同尺寸 mobile）为 0。含义：修复后的官方脚本在相同 mock/相同浏览器下，能**完全复现**旧脚本副本产出的证据；修复没有改变 UI 渲染结果，只修了工具链。两文件被本次运行覆盖（mtime 已是 2026-11-30 20:50），但内容与 HEAD 一致，故 `git status` 对这两个 PNG 不显示改动——这不是没跑，而是复现得逐字节相同。

## 5. 门禁

```text
$ bash -n scripts/ui-shot.sh                         exit 0
$ node --check <从 heredoc 抽取的 shot.mjs>           exit 0
$ bash scripts/docs-check.sh                         exit 0
  docs-check: 5 pass, 1 warn, 0 fail（1 WARN 为既有文档行数 WARN，不阻断）
```

## 6. 运行态与写域声明（G-29 / G-12 / G-30）

- **G-29**：全程只起隔离 kored（`--config` 指向 `/tmp/kore-ui-shot.*`，state/run/log 同落 `/tmp`，随机端口，trap 停进程删目录）；未碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例，未改主配置。
- **写域**：工具提交 `bece1d0` 仅 `scripts/ui-shot.sh`；本文件为同卡验收报告。未 `git add .`、未 amend、未 push。仓库内另有他人未提交的 docs/台账改动，未纳入本次提交。
- **G-30**：本文件与 mock 无明文口令/密钥；登录口令运行时随机生成，不落盘到仓库。

## 7. 残余风险 / 未做项

1. **自动滚动是启发式**：按「第一个包含 `--expect-text` 的 `section.panel`」定位；若页面里有更靠前且重复该文本的面板，可能滚错。逃生口是 `--scroll-to <selector>`；本卡证据场景已验证走面板路径。
2. **RUNBOOK §8 未同步 `--scroll-to`**：`docs/RUNBOOK.md` 在写域外，本轮未改（G-06 后续卡补齐用法说明）；脚本 `-h` 已自带新选项说明。
3. **逐字节复现依赖环境**：浏览器/字体/`web/dist` 任一变化都会让 PNG 字节变化；工具验收只断言尺寸与退出码，不比对 sha，故不构成门禁风险。
4. **移动端构图依赖目标文本**：不给 `--expect-text` 也不给 `--scroll-to` 时保持原行为（页首截图）；这是有意的向后兼容，不自动猜面板。
5. 真机 root + nginx 的 WAF E2E 不在本卡范围（本卡只修截图工具；行为证据见 `waf-l7-ui.md` §5 与后端 E2E 报告）。
