# WAF CC 限流（L7）三条 P2 修复 · 证据（task-50）

> 执行者：`waf-ui-p2` · 2026-11-30 · 基线：`ede8f68`
> 代码提交：`b94f174` `[agent:waf-ui-p2] fix(web): 修复 WAF CC 限流三条 P2（幂等关闭 / 确认快照 / 错误提示）`（仅 `web/waf.js`，73+/31−）
> 本文件单独提交（`[agent:waf-ui-p2] docs(verify): ...`），未 push / 未 amend / 未 `git add .`。
> 写域：`web/waf.js`、`.agents/verify/waf-ui-p2.md`。未改 `scripts/ui-shot.sh`、未覆盖仓库截图、未碰运行态主实例。

## 0. 结论

round3 复核列出的 3 条 P2 全部修复，行为可复跑：**P2-1 幂等关闭误报 → 成功口吻并刷新；P2-2 确认参数快照 → 文案与请求体一致；P2-3 E_UNSUPPORTED 补齐 `rolled_back`/`steps`，状态侧重复 hint 收敛为一处。**
门禁三项（`node --check` / `make frontend` / `ui-shot waf-l7` 双端）均 exit 0；后置行为 harness **36 条断言全 PASS**（exit 0），before 探针 4 条断言全 PASS（exit 0）。

## 1. 三条 P2 的 before / after

### P2-1 幂等停用被报成「没有确认到状态改变」

| 阶段 | 证据 |
| --- | --- |
| before | 修复前二进制（`kored-1199b267763ffa8d`）复跑：`l7.disable` 返回 `applied=false / verified=true / already_disabled=true` 时，结果区显示“没有确认到 CC 限流状态改变（请刷新状态核对）”（harness S8，见 §2.1） |
| after | 同一响应显示“CC 限流本来就是关闭状态（片段原本就不存在），未执行任何提权动作；已刷新上方状态。”；结果区不含“没有确认到”；`waf.l7.status` 请求数 1 → 2（harness S8） |
| 代码 | `web/waf.js:871` 成功判定改为 `data.verified && (data.applied || (disable && data.already_disabled))`；幂等分支单独文案，成功后仍走 `loadL7Status()` |

**边界**：只把 `verified=true` 的幂等关闭算成功；`applied=true, verified=false` 仍报“没有通过最终校验”（harness S13），普通 `applied=true` 关闭仍报“CC 限流已关闭”（S12）——没有用放宽判定掩盖未验证状态。

### P2-2 确认条文案可能与实际提交参数不一致

| 阶段 | 证据 |
| --- | --- |
| before | 修复前：确认条文案写 503，确认条打开期间把“超限返回码”改成 429，实际提交 `submit.status=429`（harness S9 旧断言：`confirmText=503, submit.status=429`） |
| after | 确认条打开时冻结 `l7Pending={step,params}`；确认期间表单（rate/burst/status 与两个写按钮）锁定，确认文案与提交请求体都只读快照。脚本强制把 select 改成 429 后确认，文案仍写 503、请求体仍 `status=503`（harness S9）；点“取消”后表单恢复可编辑（S11） |
| 代码 | `web/waf.js:778` 锁定表单；`807-812` 确认文案读快照；`833-843` 打开确认时快照并校验参数；`845` 起 `applyL7(action)` 不再重读表单 |

### P2-3 E_UNSUPPORTED 缺回滚信息 + 状态侧 hint 重复

| 阶段 | 证据 |
| --- | --- |
| before | 修复前探针（4/4 PASS）：`E_NEED_ROOT` 状态侧同一 `hint` 出现 **2 次**；`E_UNSUPPORTED` 状态侧同一 `hint` 出现 **2 次**；`E_UNSUPPORTED` 的 enable 错误带 `rolled_back=true`+`steps`，但结果区不展示“已回滚”文案、也不展示步骤（探针 B1–B3） |
| after | `E_NEED_ROOT` / `E_UNSUPPORTED` 状态侧同一 hint 均只出现 **1 次**（S4b/S5b）；`E_UNSUPPORTED` enable 失败展示“已按操作前的片段内容回滚（原来没有片段则删除新写入的）…”并带可展开回滚步骤（`waf-conf-delete` / `nginx-test`）（S10）；`E_UPSTREAM` 回滚展示不回归（S6） |
| 代码 | `web/waf.js:599-600` 同源 `message===hint` 只保留一处；`613-630` E_UNSUPPORTED 补 `rolled_back` 文案与 `steps`；`582-594` 抽 `l7StepsBlock()` 供 E_UNSUPPORTED / E_UPSTREAM 共用 |

`rolled_back` 语义按后端原义呈现：`true` = 回滚后 `nginx -t` 通过；`false` = 回滚后仍不通，文案明确指向 `changes.jsonl` 备份恢复，不把“删除动作执行过”包装成“已完整回滚”。

## 2. 行为复跑（真实 kored + 真实 Chromium，仅 WAF 方法响应为桩）

harness 结构：隔离 kored（`--config` 指向 `/tmp/wafp2/inst`，state/run/log 同落 `/tmp`，随机端口）→ 真实登录拿 cookie → 真实 Chromium 打开 `#/security/network?section=waf` → `page.route` 只桩 WAF 方法响应 → `page.on('request')` 统计前端真实请求。一次性脚本，未入库、未新增测试目录或依赖。

### 2.1 before 复现（修复前二进制）

```text
$ bash /tmp/verif-r3/run-harness.sh        # BIN=/tmp/kore-ui-shot-cache/kored-1199b267763ffa8d（修复前）
[PASS] S8 [P2 复现] 幂等 disable 被 UI 报成“没有确认到” — 没有确认到 CC 限流状态改变（请刷新状态核对）
[PASS] S9 [P2 复现] 确认文案仍写 503 但实际提交 429 — confirmText=503, submit.status=429
[HARNESS] ALL PASS
exit 0
```

```text
$ BIN=/tmp/kore-ui-shot-cache/kored-1199b267763ffa8d HARNESS=/tmp/wafp2/harness-before-probe.mjs \
    bash /tmp/wafp2/run-harness-after.sh
[PASS] [BEFORE] E_NEED_ROOT 同一 hint 渲染两次（P2-3 ②复现） — hint 出现次数=2
[PASS] [BEFORE] E_UNSUPPORTED 状态侧同一 hint 渲染两次（P2-3 ②复现） — hint 出现次数=2
[PASS] [BEFORE] E_UNSUPPORTED 未展示 rolled_back（P2-3 ①复现）
[PASS] [BEFORE] E_UNSUPPORTED 未展示 steps（P2-3 ①复现）
[BEFORE-PROBE] ALL PASS
exit 0
```

### 2.2 after 复跑（修复后二进制，36 条断言）

```text
$ BIN=/tmp/kore-ui-shot-cache/kored-d2465c031bcf40af bash /tmp/wafp2/run-harness-after.sh
[PASS] S8 [P2-1] 幂等 disable 提示「本来就是关闭状态」 — CC 限流本来就是关闭状态（片段原本就不存在），未执行任何提权动作；已刷新上方状态。
[PASS] S8 [P2-1] 不再报「没有确认到」
[PASS] S8 [P2-1] 幂等成功后自动刷新 status — status 请求数=2
[PASS] S9 [P2-2] 确认条打开期间表单锁定
[PASS] S9 [P2-2] 确认文案不随表单改动漂移 — 确认文案仍写 503
[PASS] S9 [P2-2] 实际提交与确认文案一致（503） — submit.status=503
[PASS] S10 [P2-3] E_UNSUPPORTED 展示已回滚状态 — 已按操作前的片段内容回滚（原来没有片段则删除新写入的）…
[PASS] S10 [P2-3] E_UNSUPPORTED 展示回滚步骤（可展开）
[PASS] S4b/S5b [P2-3] E_NEED_ROOT / E_UNSUPPORTED 同一 hint 只渲染一次 — hint 出现次数=1
[PASS] S11 [P2-2] 取消后表单恢复可编辑
[PASS] S12 普通 disable 仍按成功处理
[PASS] S13 applied/verified 不一致仍报未通过最终校验
…（另含 S1/S1b/S2/S3/S4/S5/S6/S7 回归断言）
[HARNESS] ALL PASS（36 PASS / 0 FAIL）
exit 0
```

### 2.3 三条行为逐项判定

| 验收项 | 判定 | 断言 |
| --- | --- | --- |
| 幂等停用 `applied=false/verified=true/already_disabled=true` → 提示「本来就是关闭状态」并刷新，不报「没有确认到」 | PASS | S8 三条 |
| 确认条打开后表单锁定（或提交重读），文案与提交参数一致 | PASS | S9 三条 + S11 |
| `E_UNSUPPORTED` 展示 `rolled_back`/`steps`；`E_NEED_ROOT`/`E_UNSUPPORTED` hint 去重 | PASS | S10 两条 + S4b/S5b + S6 |

## 3. 门禁命令与退出码

```text
$ node --check web/waf.js
exit 0

$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件，零依赖；…）
[INFO] 首屏合计（gzip -9）: 91092 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[WARN] 首屏体积漂移：91092 字节 > 基线+5%（87341）或绝对线（90000）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节，余量 131 字节
exit 0
```

首屏 gzip 分项：`index.html 1006`、`style.css 23111`、`app.js 43766`、`shell.js 20268`、`i18n.js 1594`、`i18n-zh-CN.js 1347`，合计 **91092 B / 307200 B**。漂移 WARN 为存量首屏文件（`waf.js` 是懒加载视图，不在首屏六件套内），本卡未改首屏文件，数字与 round3 基线一致。

```text
$ bash scripts/ui-shot.sh --scene waf-l7 --route 'security/network?section=waf' \
    --desktop --mobile --mock /tmp/wafp2/mock.json --expect-text 'CC 限流' \
    --out-dir /tmp/wafp2/shots
[OK] desktop 1440x2926 371701B /tmp/wafp2/shots/waf-l7-desktop-01.png
[OK] mobile 390x844 58131B /tmp/wafp2/shots/waf-l7-mobile-01.png
[DONE] scene=waf-l7 route=security/network?section=waf
exit 0
```

- 双端宽高符合 G-28（桌面 1440×2926 full-page / 手机 390×844）。
- 新跑图与仓库图逐字节一致：sha256 desktop `6fe3801e…4ad0`、mobile `bca1337f…f568`；`cmp` 均 exit 0（默认 L7 状态未受本卡改动影响）。
- **仓库图未被覆盖**：`--out-dir /tmp/wafp2/shots`；`git status --short -- .agents/verify/screenshots/waf-l7-*.png` 为空。

```text
$ git diff --check -- web/waf.js
exit 0
```

## 4. 运行态与写域声明

- **G-29**：截图与行为 harness 全部起隔离 kored（config/state/run/log 落 `/tmp`，随机端口，结束停进程）；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例。
- **写域**：代码提交 `b94f174` 仅 `web/waf.js`（73+/31−）；本报告单独提交。未 `git add .`、未 amend、未 push。
- **G-30**：本文件、mock 与 harness 无明文口令/密钥（隔离实例口令运行时随机生成，未落盘到仓库）。

## 5. 诚实边界

1. **后端响应是桩**：harness 覆盖真实前端代码、真实 kored 协议与真实浏览器交互，但 `waf.l7.*` 的响应为 mock；真实 root + nginx 的写片段 / `-t` / `-T` / reload 未在本轮复跑（由 `.agents/verify/waf-l7-e2e.md` 覆盖，本卡不复用其结论）。
2. **截图只覆盖默认态**：双端图展示默认 L7 面板；确认条、错误态与幂等分支由 harness 断言覆盖，截图不重复构造这些瞬时状态。
3. **before 证据来源**：`kored-1199b267763ffa8d` 是修复前 `web/waf.js`（`58508b6`，工作树干净）构建的缓存二进制；本卡编辑前的状态可核对 `git show b94f174^:web/waf.js`。
4. **未跑全量 `make check`**：按任务卡只跑三项门禁；`make frontend` 的漂移 WARN 为存量、非本卡引入。
5. **429 真机行为未测**：UI 侧只验证确认文案与提交参数一致；真实 nginx 下 429 的请求行为不在本卡范围。
