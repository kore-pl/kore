# WAF CC 限流（L7）前端 · 第三轮独立复核（task-46 / G-09）

> 执行者：`verifier-r3-ui` · 2026-11-30 · 复核对象：`58508b6` / `50fd67b` / `bece1d0`
> 复核基线：`HEAD=a512232`（复核期间 `web/waf.js` 仍为 `58508b6`、`scripts/ui-shot.sh` 仍为 `bece1d0`、两张仓库截图为 `58508b6` 版本；工作树对这三处无未提交改动）
> 写域：仅本文件。未改被验代码、未覆盖仓库截图、未 push / 未 amend / 未 `git add .`。
> 方法：**不复用实现者结论**；截图只用官方 `scripts/ui-shot.sh`；行为反证自建 `/tmp` harness（真实 kored + 真实 Chromium，仅 WAF 方法响应为桩）。

## 0. 总评

**通过（PASS）。** A/B/C/D 四组必需项全部有证据闭环；G-28 双端截图在补充等价 mock 后由官方脚本**逐字节复现**（`cmp` exit 0、`compare -metric AE = 0`）。**P0 = 0，P1 = 0，P2 = 3（提示级，不阻断本次交付）**。

必须说清的一点：任务卡给的裸命令（不带 `--mock`）虽然 exit 0，但截到的是「插件未安装 + 首次引导遮罩」，不能当作 L7 证据；补 mock 后才是有效复跑。这不是 UI 缺陷，是隔离实例无 WAF 插件的预期表现。

## 1. 复核对象与状态

| 项 | 内容 |
| --- | --- |
| `58508b6` | `feat(web): 新增 WAF CC 限流（waf.l7.*）状态卡、表单与错误映射`：`web/waf.js` + 两张 `waf-l7-*.png`（+364/−3） |
| `50fd67b` | `docs(verify): WAF CC 限流前端双端证据与 G-28 自评（task-39）`：`.agents/verify/waf-l7-ui.md` |
| `bece1d0` | `fix(scripts): ui-shot 登录补 username + 分区深链断言 + 移动端目标面板滚动`：`scripts/ui-shot.sh`（+55/−4） |
| 复核时 HEAD | `a512232`（`git log -1 -- web/waf.js` = `58508b6`；`git log -1 -- scripts/ui-shot.sh` = `bece1d0`；两张 PNG `git status` 干净） |
| G-09 独立性 | 本复核未运行实现者的 `.tmp` 脚本（其临时件已删除），全部命令与断言为本轮重新执行 |

## 2. 逐项结论

| 编号 | 检查项 | 结论 | 证据 |
| --- | --- | --- | --- |
| A1 | 官方截图裸命令 exit 0 | **PASS** | `--out-dir /tmp/ui-verif`，exit 0；desktop `1440x900 131624B`、mobile `390x844 52977B` |
| A2 | 裸命令与仓库图比 sha | **差异（预期）** | 无 mock → 隔离实例无 WAF 插件 → `waf.status` 走 `E_NOTFOUND` → `hidePanels()` 收起 CC 面板；首屏还叠了 onboarding 遮罩。sha 必然不同，见 §3 |
| A3 | 官方脚本 + 等价 mock 复现仓库图 | **PASS（逐字节）** | desktop/mobile 的 `identify`、字节数、sha256 与仓库图完全一致，`cmp` exit 0、`compare AE=0` |
| A4 | dashboard 场景复跑 | **PASS** | exit 0；desktop `1440x900 141797B`、mobile `390x844 70244B` |
| B1 | L7 调用是否全名 `waf.l7.*` | **PASS** | `web/waf.js:655` `waf.l7.status`；`web/waf.js:829` `waf.l7.enable` / `waf.l7.disable`；全仓 JS 无裸 `l7.status|enable|disable` 字符串；`invoke()` 统一前缀 `/api/v1/invoke/waf/` |
| B2 | confirm 是否只在写方法 | **PASS** | 仅 `applyL7` 组装 `{ confirm:true }`（`web/waf.js:814`）；`waf.l7.status` 传 `{}`，行为断言其请求体为 `{}`；取消确认不发请求 |
| B3 | 成功后 status 刷新 | **PASS** | `applyL7` 成功/失败后调用 `loadL7Status()`（`web/waf.js:651`）；harness 观察到 `waf.l7.status` 请求数 1 → 2，状态 chip 从“未启用”变“已生效” |
| B4 | 四类错误映射是否给下一步 | **PASS** | `E_NEED_ROOT` → root 服务 + nginx 安装命令；`E_UNSUPPORTED` → include 修复命令；`E_UPSTREAM` → nginx 首行 + 回滚状态 + 步骤；`E_NOTFOUND` → 0.7.x 升级 + 软件商店入口（`web/waf.js:579-631`）；四类均在 harness 实际渲染验证 |
| B5 | 表单边界 | **PASS** | rate 必填 `1–1000` 整数、burst 可选 `1–1000`、status 仅 `429/503`；HTML `min/max/step` + `readL7Params()` 双保险；`rate=0` 不发请求且有可读文案 |
| B6 | 无框架 / 无 CDN / 无轮询 | **PASS** | `web/waf.js` 无 `http(s)://`、`cdn`、`import`、`<script src>`、`setInterval`；唯一 timer 是单次请求的 `AbortController` 超时并在 Promise 收尾 `clearTimeout` |
| B7 | `make frontend` exit 0 且首屏 gzip 贴数 | **PASS** | exit 0；首屏合计 gzip `91092 B / 307200 B`；i18n 增量 `2941 B / 3072 B`；`waf.js` 是懒加载视图，不在首屏六件套内 |
| C1 | confirm 取消不调接口 | **PASS** | 启用/关闭二次确认点“取消”后：enable=0、disable=0；确认条收起 |
| C2 | `E_NEED_ROOT` 文案可见 | **PASS** | 状态卡出现“需要以 root 运行的 kore 服务”；可见 `apt install nginx`、`systemctl restart kore`；输入框与写按钮禁用 |
| C3 | 成功后自动刷新 status | **PASS** | 成功应答 `applied=true,verified=true` 后自动二次拉取 status；刷新后 chip 为“CC 限流已生效” |
| C4 | 非法 rate 不发请求 | **PASS** | `rate=0`：不弹确认、`waf.l7.enable` 请求数 0、结果区显示“1–1000”校验文案 |
| D1 | `node --check web/waf.js` | **PASS** | exit 0 |
| D2 | `bash scripts/docs-check.sh` | **PASS** | exit 0；`5 pass, 1 warn, 0 fail`（WARN 为存量 11 份文档行数越界，非本轮引入、不阻断） |
| D3 | `make frontend` 退出码 | **PASS** | exit 0（首屏与 i18n 数字见 B7） |
| D4 | `bash -n scripts/ui-shot.sh`（补充） | **PASS** | exit 0 |

## 3. 截图复核（官方脚本，不覆盖仓库图）

### 3.1 两次官方脚本运行

```text
# ① 任务卡原命令（无 mock）
$ bash scripts/ui-shot.sh --scene waf-l7 --route 'security/network?section=waf' \
    --desktop --mobile --out-dir /tmp/ui-verif
[OK] desktop 1440x900 131624B /tmp/ui-verif/waf-l7-desktop-01.png
[OK] mobile 390x844 52977B /tmp/ui-verif/waf-l7-mobile-01.png
[DONE] scene=waf-l7 route=security/network?section=waf
exit 0

# ② 官方脚本 + 等价 mock + 期望文本（复现仓库证据）
$ bash scripts/ui-shot.sh --scene waf-l7 --route 'security/network?section=waf' \
    --desktop --mobile --mock /tmp/verif-r3/mock.json --expect-text 'CC 限流' \
    --out-dir /tmp/ui-verif-mock
[OK] desktop 1440x2926 371701B /tmp/ui-verif-mock/waf-l7-desktop-01.png
[OK] mobile 390x844 58131B /tmp/ui-verif-mock/waf-l7-mobile-01.png
[DONE] scene=waf-l7 route=security/network?section=waf
exit 0
```

### 3.2 宽高 / 字节 / sha256 对照

| 运行 | 文件 | `identify` | 字节 | sha256 |
| --- | --- | --- | --- | --- |
| ① 无 mock | `waf-l7-desktop-01.png` | 1440x900 | 131624 | `677db19a8904ca0ca73fe54630fb5048cfb9f50a0b9e3d050cd1f8d53fa88275` |
| ① 无 mock | `waf-l7-mobile-01.png` | 390x844 | 52977 | `5ac9398c879dc302f46b1b9f940f6d8bbb04e27d2fe7fe320440c47e06d6ddbd` |
| 仓库 | `waf-l7-desktop-01.png` | 1440x2926 | 371701 | `6fe3801e7c0d632de7b4df85c206c7c00977e1144183c9309460f03fa5854ad0` |
| 仓库 | `waf-l7-mobile-01.png` | 390x844 | 58131 | `bca1337fa5e35bf957d9cb5458c490e4379be78fba31ca5716ffccb3a960f568` |
| ② mock 复跑 | `waf-l7-desktop-01.png` | 1440x2926 | 371701 | `6fe3801e…4ad0`（与仓库相同） |
| ② mock 复跑 | `waf-l7-mobile-01.png` | 390x844 | 58131 | `bca1337f…f568`（与仓库相同） |

```text
$ file /tmp/ui-verif-mock/*.png
PNG image data, 1440 x 2926, 8-bit/color RGB, non-interlaced
PNG image data, 390 x 844, 8-bit/color RGB, non-interlaced

$ cmp /tmp/ui-verif-mock/waf-l7-desktop-01.png .agents/verify/screenshots/waf-l7-desktop-01.png
exit 0
$ cmp /tmp/ui-verif-mock/waf-l7-mobile-01.png .agents/verify/screenshots/waf-l7-mobile-01.png
exit 0
$ compare -metric AE /tmp/ui-verif-mock/waf-l7-desktop-01.png .agents/verify/screenshots/waf-l7-desktop-01.png null:
0 (0)
$ compare -metric AE /tmp/ui-verif-mock/waf-l7-mobile-01.png .agents/verify/screenshots/waf-l7-mobile-01.png null:
0 (0)
```

**为什么①会不同**：隔离实例是全新 state，没有安装 WAF 插件。`waf.status` 返回 `E_NOTFOUND` 后，`paintStatus()` 置 `notInstalled=true` 并 `hidePanels()`（含 `l7Panel`），页面只剩“去软件商店安装”空态；同时未 mock `/-/onboarding`，首屏被首次引导遮罩覆盖。故①的 exit 0 只证明工具链可跑，**不证明 L7 面板被截到**。

### 3.3 复现用 mock（原临时 mock 未入库，按 `waf-l7-ui.md` / `ui-shot-fix.md` 与桌面截图反推）

```json
[
  {"url":"**/-/onboarding","body":{"data":{"should_auto_open":false}}},
  {"url":"**/api/v1/invoke/waf/waf.status","body":{"available":true,"engine":"modsecurity","version":"3.0.12","rules_count":2,"backend":{"available":true,"channel":true,"present":true,"mode":"enforce","level":"standard","banned_count":3,"rules_count":4,"tool":"nft","table":"kore_waf","chain":"input"}}},
  {"url":"**/api/v1/invoke/waf/waf.bans","body":{"bans":[{"ip":"203.0.113.7","set":"banned4","expires_s":3480},{"ip":"2001:db8::7","set":"banned6","expires_s":0}]}},
  {"url":"**/api/v1/invoke/waf/waf.rules","body":{"nft":{"rules":[],"rules_count":0},"chain":[]}},
  {"url":"**/api/v1/invoke/waf/waf.logs","body":{"entries":[],"sources":[]}},
  {"url":"**/api/v1/invoke/waf/waf.l7.status","body":{"available":true,"enabled":true,"requires_root":true,"fragment":{"path":"/etc/nginx/conf.d/kore-waf-cc.conf","exists":true,"size":196,"marker_present":true,"rate":10,"burst":20,"status":503,"sha256":"9f2c4d1a6b8e0f3d"},"dump":{"checked":true,"ok":true,"contains_marker":true},"hint":"CC 防护已生效（全站、按客户端 IP 限速）"}}
]
```

### 3.4 dashboard 场景

```text
$ bash scripts/ui-shot.sh --scene dashboard --route dashboard --desktop --mobile \
    --out-dir /tmp/ui-verif-dash
[OK] desktop 1440x900 141797B
[OK] mobile 390x844 70244B
exit 0
```

新跑 sha：desktop `72e1d2cc4955bce09a3ef73ef95a65f6074d76d8b17abc0427994968de24df1d`，mobile `5af8035724e505e2acc1632330df54432ca641b9ad1c26b24b62423094852362`。仓库内同名 dashboard 图为更早快照（`80974B` / `48741B`），不是本卡证据，未做 sha 等同性判定。

**仓库图未被覆盖**：`git status --short -- .agents/verify/screenshots/waf-l7-*.png` 为空，两图仍与 HEAD 一致。

## 4. 行为反证（自建 `/tmp` harness，不复用实现者脚本）

harness 结构：`ui-shot` 构建缓存里的当前工作树 kored 二进制（`/tmp/kore-ui-shot-cache/kored-1199b267763ffa8d`，与官方截图同源）起隔离实例（config/state/run/log 全落 `/tmp`），真实登录拿 cookie，真实 Chromium 打开 `#/security/network?section=waf`；只对 WAF 方法响应做桩，`page.on('request')` 统计真实前端发出的请求。

```text
$ bash /tmp/verif-r3/run-harness.sh
[PASS] S1 confirm 文案出现且写明“确定启用”
[PASS] S1 取消后确认条收起
[PASS] S1 取消后未调用 l7.enable — enable 请求数=0
[PASS] S1 l7.status 调用参数为空对象（无 confirm）
[PASS] S1b 关闭确认文案写明“确定关闭”
[PASS] S1b 取消后未调用 l7.disable — disable 请求数=0
[PASS] S2 rate=0 不弹确认、不发请求 — enable 请求数=0
[PASS] S2 校验文案可读（1–1000）
[PASS] S4 E_NEED_ROOT 文案可见
[PASS] S4 给出下一步命令（apt install nginx / systemctl restart kore）
[PASS] S4 不可写时表单/按钮禁用
[PASS] S4 未发出任何写请求
[PASS] S3 初始 status 调用一次
[PASS] S3 enable 请求带 confirm:true 与正确参数 — {"confirm":true,"rate":10,"burst":20,"status":503}
[PASS] S3 成功后自动重拉 status — status 请求数=2
[PASS] S3 刷新后状态卡变为“CC 限流已生效”
[PASS] S5 E_UNSUPPORTED 给出 include 修复指引
[PASS] S5 E_UNSUPPORTED 时写按钮禁用
[PASS] S6 E_UPSTREAM 展示 nginx 首行与回滚状态
[PASS] S6 回滚步骤可展开（含 waf-conf-delete）
[PASS] S7 E_NOTFOUND 给出 0.7.0 升级指引与商店入口
[PASS] S7 E_NOTFOUND 时写按钮禁用
[PASS] S8 [P2 复现] 幂等 disable 被 UI 报成“没有确认到”
[PASS] S9 [P2 复现] 确认文案仍写 503 但实际提交 429
[HARNESS] ALL PASS
exit 0
```

25 条断言全过。S8/S9 是**故意复现 P2**（见 §5），不是产品需求通过项。

## 5. P0–P2

**P0：0。P1：0。**

| 级别 | 问题 | 证据 / 影响 | 建议 |
| --- | --- | --- | --- |
| P2-1 | `l7.disable` 幂等成功被 UI 报成失败口吻 | `web/waf.js:834` 仅当 `data.applied && data.verified` 算成功；后端 `disableL7()` 在片段本就不存在时返回 `already_disabled=true, verified=true, applied=false`（`kore-plugin-waf/internal/wafop/l7.go:531` 起），于是走 `web/waf.js:843`“没有确认到 CC 限流状态改变”。harness S8 复现。触发面很窄：状态加载后片段被外部删除、用户仍点“关闭”。随后自动刷新会显示真实状态 | 成功条件补 `|| (data.already_disabled && data.verified)`，或按 `verified && !error` 判定 |
| P2-2 | 确认条文案可能与实际提交参数不一致 | `paintL7Confirm()` 在打开时渲染 `codeText`（`web/waf.js:784`）；`applyL7()` 在确认后再读一次 `readL7Params()`（`web/waf.js:818`）。确认条打开期间表单未禁用，改“超限返回码”后文案仍写 503，实际提交 429。harness S9 复现（`confirmText=503, submit.status=429`） | 打开确认时快照参数并在提交时复用；或 `S.l7Step` 非空时禁用表单 |
| P2-3 | 错误态提示可再收敛（提示级） | ① `E_UNSUPPORTED` 的 enable 错误在后端带 `rolled_back` + `steps`（见 `.agents/verify/waf-l7-e2e.md` 负例 A），但 `l7FailureBlock` 的 `E_UNSUPPORTED` 分支（`web/waf.js:596`）不展示它们，仅 `E_UPSTREAM` 展示；② 状态侧 `E_NEED_ROOT` / `E_UNSUPPORTED` 把同一 `st.hint` 同时作为 `message` 与 `hint` 传入（`web/waf.js:727-731`），出现“后端返回：<hint>”与详情里同一 hint 的重复。影响限于文案完整性；出错后 `applyL7` 会对这两类码自动重拉 status，实际状态仍可见 | `E_UNSUPPORTED` 也渲染 `rolled_back`/`steps`；状态侧只保留一处 hint |

## 6. 门禁命令与退出码

```text
$ node --check web/waf.js
exit 0

$ bash -n scripts/ui-shot.sh
exit 0

$ bash scripts/docs-check.sh
docs-check: 5 pass, 1 warn, 0 fail
结果: 门禁通过（1 WARN 不阻断）
exit 0

$ make frontend
[OK] 前端静态产物已打包: web/dist（66 文件，零依赖；…）
[OK] dist 无 source map / .vite / 全量字体
[INFO] index.html               gzip -9:   1006 字节
[INFO] style.css                gzip -9:  23111 字节
[INFO] app.js                   gzip -9:  43766 字节
[INFO] shell.js                 gzip -9:  20268 字节
[INFO] i18n.js                  gzip -9:   1594 字节
[INFO] i18n-zh-CN.js            gzip -9:   1347 字节
[INFO] 首屏合计（gzip -9）: 91092 字节 / 预算 307200 字节（300 KiB）
[OK] 首屏体积达标：91092 字节 ≤ 307200 字节，余量 216108 字节
[WARN] 首屏体积漂移：91092 字节 > 基线+5%（87341）或绝对线（90000）
[INFO] i18n 增量（gzip -9）: 2941 字节 / 预算 3072 字节（3 KiB）
[OK] i18n 增量达标：2941 字节 ≤ 3072 字节，余量 131 字节
exit 0
```

首屏漂移 WARN 非本轮引入：`waf.js` 是懒加载视图，不在首屏六件套（index/style/app/shell/i18n/i18n-zh）内；WARN 来自首屏既有文件，脚本按规则只告警、不阻断。

## 7. 诚实边界

1. **原 mock 未入库**：实现者的临时 mock 已删除，本报告 §3.3 的 mock 是按文档与截图反推的等价数据；它能复现出**逐字节相同**的两张图（`cmp`/`AE` 均为 0），说明渲染效果等价，但不能证明与原 JSON 字段逐项相同。
2. **后端是桩**：harness 与截图的后端 WAF 响应均为 mock；真实 root + nginx 的写片段 / `-t` / `-T` / reload 未在本轮独立复跑（由 `waf-l7-e2e.md`（`92b6db1`）覆盖，属另一张卡的证据，本报告不复用其结论）。
3. **429 真机行为未测**：只验证了 UI 提供 429/503 选项与前端参数；真实 nginx 下 429 的请求行为未复测（后端 E2E 使用 503）。
4. **未跑全量 `make check`**：D 组只按任务卡跑了三项门禁；`make check` 21 段不在本卡范围。`docs-check` 的 1 个 WARN 为存量文档行数问题。
5. **harness 不入库**：一次性脚本在 `/tmp/verif-r3/`，按“不新增测试目录/依赖”处理；本报告是唯一入库产物。
6. **dashboard 仓库图是旧快照**：新跑图与仓库同名图不同（尺寸相同、字节不同），未作为 L7 验收依据；任务只要求该场景 exit 0。
7. **范围**：只复核 `web/waf.js`、`scripts/ui-shot.sh`、两张 `waf-l7` 截图与三份提交；未改插件仓、未改主壳其他视图。

## 8. 运行态与写域声明（G-29 / G-12 / G-30）

- **G-29**：截图与 harness 全部起隔离 kored（`--config` 指向 `/tmp`，state/run/log 同落 `/tmp`，随机端口，结束后停进程删目录）；`index_dir` 只读指向 `../kore-plugins/index`；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例。
- **G-12**：本文件单独提交，精确 `git add` 本文件；未 push、未 amend、未 `git add .`。
- **G-30**：无明文口令 / 密钥；隔离实例口令运行时随机生成，未落盘到仓库。
