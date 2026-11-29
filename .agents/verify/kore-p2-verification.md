# 内核 P2 五处修复独立验收（task-370 / G-09）

> verifier：`kore-p2-verifier`（G-09，非 implementer `kore-p2`），2026-11-29，全程只读复跑。
> 被验对象：commit `6290050e2ed2176ad80a95612281018b0451aefa`（15 文件，内核 0.1.8）。
> 工作目录 `/home/pt/Work/GolandProjects/kore-pl/kore`；未改代码/未启服务/未联网/未碰 `.kore-local-*`。
> 唯一可写 = 本报告（精确 `git add` + `commit -s`）。

## 总评：**FAIL / BLOCKED**

- **阻断原因（单点）：P2-1 新提示写错凭据文件分隔符**——真实生成代码写 `username: ` / `password: `（**冒号+空格**），新增提示写 `username=` / `password=`（**等号**），照提示读文件的用户会按错误格式解析。属错误可用性提示，需修正（见 §2）。本 verifier 只读，**未修改**；建议 lead 另派修复卡改 `cmd/kored/admin_password.go:300`。
- 其余断言（commit 结构/DCO、五处其余文案、四门禁组、门禁全绿、四张双端截图真实性+sha 互异、版本 0.1.7→0.1.8 三处+CHANGELOG、source==dist、未 push、他人 dirty 原样、临时资产清理）**全部成立**，逐条证据见下。
- 因存在未成立断言（P2-1 格式提示），按任务卡「任一断言不成立报 BLOCKED」判 FAIL/BLOCKED；不是截图伪造、不是门禁未过。

---

## 1. commit 结构与归属（git 只读）

| 项 | 命令 | 结果 |
| --- | --- | --- |
| HEAD | `git rev-parse HEAD` | `6290050e2ed2176ad80a95612281018b0451aefa` |
| 当前分支 | `git branch --show-current` | `main` |
| 精确文件数 | `git show --format= --name-only 6290050 \| grep -c .` | **15**（与卡述一致） |
| DCO | `git log -1 --format='%B' 6290050` | 含 `Signed-off-by: pengtang1024 <pengtang1024@qq.com>`；署名 `[agent:kore-p2]` |
| 未 push | `git branch -r --contains 6290050` + `git rev-parse origin/main github/main gitee/main` | 三端 main 均 `b55f9e8`，远端引用不含 6290050 → **未 push** |
| 他人 dirty 原样 | `git status --short`（验收前/后对比） | 前后一致：`M scripts/usability-pending.txt` + 多个 `??`（.agents/.agents/、e2e-*.md、adp-debug-desktop-01.png、data/、dist/、`.gocache-kore-014..017/`）；本轮未动、未夹带提交 |
| worktree | `git worktree list`（只读观察） | 仅主工作树，无临时 worktree/分支残留 |

15 文件清单：`.agents/verify/kore-p2-selfeval.md`、4 张 `kore-p2-*.png`、`CHANGELOG.md`、`Makefile`、`README.md`、`cmd/kored/admin_password.go`、`cmd/kored/main.go`、`docs/CORE.md`、`internal/core/httpapi/handlers_captcha.go`、`internal/core/httpapi/middleware.go`、`web/monitor.js`、`web/sites.js`。写域与 task-367 登记一致，未越界到插件仓/运行态资产。

---

## 2. 【重点·阻断项】凭据格式核实：冒号 vs 等号

**结论：真实文件用冒号（`username: ` / `password: `），新提示写等号（`username=` / `password=`）——提示错误，需修正。**

实证（读生成侧代码，不采信 worker 自述）：

- `cmd/kored/credential_format.go:16-17` 定义前缀：
  `credentialUsernamePrefix = "username: "`、`credentialPasswordPrefix = "password: "`（**冒号+空格**）。
- `cmd/kored/credential_format.go:21-23` 唯一生成函数 `credentialFileContent` 写文件内容：
  `return credentialUsernamePrefix + username + "\n" + credentialPasswordPrefix + plain + "\n"`。
- `cmd/kored/admin_password.go:391-394` `writeInitialAdminCredentialFile` 调用 `credentialFileContent(...)` 后 `atomicWrite0600` 落盘——生成链路唯一，无 second writer。
- `cmd/kored/credential_format_test.go:22-25` 断言 `want := "username: admin\npassword: some-one-time-secret\n"`，坐实冒号格式。
- 迁移判据 `cmd/kored/credential_format.go:87` 也按 `username:` / `password:` 前缀识别两行格式；`admin_password_test.go:402,421` 写入样本同为冒号格式。
- 全仓 grep 无任何以等号写凭据文件的代码路径。

错误提示位置：**`cmd/kored/admin_password.go:300`**
`fmt.Fprintf(stderr, "请用 cat %s 读取，文件为两行：username=账号、password=口令。\n", credPath)`

判定：
- 这是 P2-1 修复本身引入的事实错误——P2-1 的目的正是告诉用户凭据文件的两行格式，却给了错误分隔符。用户照提示在文件里找 `username=` 会找不到（文件里是 `username: `），属误导性提示，未达成 P2-1 目标。
- worker **知情仍发货**：`CHANGELOG.md:20-21` 原文已自承「（实际文件为 `username: ` / `password: ` 冒号格式，字段名一致；仍不打印明文，G-30）」——即已知冒号却仍写等号。task-370 正是为核实此自报不一致而设。
- **是否需修正：需要。** 修正点唯一：`cmd/kored/admin_password.go:300`。建议改为与生成代码一致的表述，例如
  `请用 cat %s 读取，文件为两行：username: 账号、password: 口令。`
  或改为不写死分隔符的白话（如「第一行为账号、第二行为口令，字段名后跟冒号」），避免再次漂移。改后属纯文案变更（不触 G-24/G-28，仅 stderr 文案），但仍需同步修正 `CHANGELOG.md:19-21` 里已自承不一致的描述并重新过 secret-check（该行含 `username=`/`password=` 形式注意别真写口令）。
- 本 verifier 只读，**未代改**；按 G-09 回派 implementer/lead 另派修复卡。

---

## 3. 五处文案逐条读码（file:line）

| 修复 | 位置 | 实际内容 | 判定 |
| --- | --- | --- | --- |
| P2-1 | `cmd/kored/admin_password.go:299-301` | :299 给路径（0600）；:300 追加 cat + 两行格式说明；:301「打开面板输入凭据文件里的账号与口令…改密成功后该文件会自动删除」。非 TTY 分支（:289 `if firstRunTerminal()` 的 else）不打印明文，G-30 保持 | **文案已加，但 :300 分隔符错误（见 §2）——本处不通过** |
| P2-2 | `internal/core/httpapi/middleware.go:244-247` | 保留「CSRF 校验失败」字样（既有 contains 断言不破），文案「：请刷新页面重试；脚本调用请检查请求头为 X-Kore-CSRF 且与 kore_csrf cookie 一致。」——浏览器/脚本两条「怎么办」齐；头名与 cookie 名为公开契约非 A4 内部术语 | PASS |
| P2-3 | `internal/core/httpapi/handlers_captcha.go:66` | 「密码错误次数过多，请点登录框右侧的验证码图片（看不清请点『换一张』）后再试。」≥8 字含「请」；:73 `writeCaptchaInvalid` 原文未动；challenge 先于口令的防暴破行为面未改（裁决：只改文案） | PASS |
| P2-6 | `web/monitor.js:877` | hint 由「插件」页死链改为「软件商店 → 插件管理」，并保留「离线安装后…直接建任务会失败」前置说明；空态 `KoreUI.emptyBlock` 既有槽位，行为零改 | PASS |
| P2-7 | `web/sites.js:467-477`、`:488-489` | 新增「复制本机 hosts 行」按钮（含失败兜底白话「浏览器不允许自动复制：请手动在 /etc/hosts 加一行 …」+成功提示），:488-489 白话提示补域名解析/Windows hosts 路径/正式访问解析；原 CTA（在浏览器打开/复制访问地址/管理/再建）行为零改 | PASS |
| P2-4（明确不修） | 默认 `/etc/nginx/conf.d` + `/var/www` | 仅见 `cmd/kored/filewrite.go`、`*_test.go` 既有受控写类别定义；本 commit 未碰（零侵入 G-31 正确，需 ADR-0023，裁决不修） | PASS（未改） |
| P2-3 行为面（明确不修） | challenge 先于口令 | 本 commit 仅改 :66 文案，挑战顺序/计数逻辑未动 | PASS（未改） |

---

## 4. 门禁独立复跑（命令 + 退出码 + 关键输出）

环境约束：默认 GOCACHE（`~/.cache/go-build`）只读，采用仓外临时 GOCACHE + 本地 `.tmp/gomodcache`（含 bbolt 1.5.0 / xsys 0.45.0 / yaml.v3），`GOPROXY=off GOWORK=off`，无联网；临时 GOCACHE 已删净回读 GONE。

| 门禁 | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| go test | `GOPROXY=off GOWORK=off GOMODCACHE=<local> GOCACHE=<tmp> go test -count=1 -timeout 200s ./...` | **0** | 17 包 `ok`（cmd/kored 9.33s / httpapi 6.96s / supervisor 8.86s 等）+ `web [no test files]`；无 FAIL |
| node --check | `node --check web/monitor.js` / `node --check web/sites.js` | **0 / 0** | 无语法错误输出 |
| make frontend | `make frontend` | **0** | 66 文件；首屏 gzip **91092 B ≤ 307200 B（300KiB）**，余量 216108 B；有 [WARN] 首屏体积漂移（91092>基线+5%/绝对线 90000）但**不阻断**，属存量漂移非本次新增失败；i18n 2941 B ≤ 3072 B |
| source==dist | `sha256sum web/<f>.js` vs `web/dist/<f>.js` + `cmp -s` | — | monitor.js `bea86e77…`、sites.js `02d28ba7…`，两端逐字节相同（CMP identical）；`make frontend` 重打后一致 |
| usability | `bash scripts/usability-check.sh --no-run-tests` | **0** | `0 pass, 502 warn, 0 fail, 194 unverified`；warn 全为 `usability-pending.txt 存量豁免` + A6 tab 推荐提示（8 hub/20 tab）；**无新增 FAIL** |
| docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail`（11 份行数越界 WARN 不阻断，含 CORE.md 449 行真源类） |
| secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 36 处匹配`，1 WARN 为 backup-download-verification.md:125 的 grep 正则模式片段（非凭据，既有豁免），非本次引入 |
| version-check | `make version-check` | **0** | 内核 VERSION=0.1.8 覆盖 **24 仓**，全部落在 `requires_kore` 上界 `<0.2.0`（site≥0.1.1、ssh-guard≥0.1.6 亦满足） |

补充：`make frontend` 重打 web/dist 后 `git status --short` 与验收前逐条一致（web/dist 为 gitignore，未产生新的 tracked 改动）。

---

## 5. G-28 四图实测 + 逐张实读 + 自评诚实性

`identify -format '%f %wx%h %b'` + `file` + `sha256sum` 实测，四张尺寸与 sha 与自评 §1 **逐字吻合**：

| 图 | identify 实测 | sha256（实测=自评） |
| --- | --- | --- |
| kore-p2-monitor-desktop-01.png | `1440x2832 270182B` | `4faa50850281c1ee2b62e6c4aaea2d34e9bbc9eb0021601e81ca186e929e6bfb` |
| kore-p2-monitor-mobile-01.png | `390x3956 247708B` | `041d2a5712ad91f7d49ec8feee25537c9e63a28e23ef2252fba770dc8e907518` |
| kore-p2-site-created-desktop-01.png | `1440x900 141100B` | `d2f92e587ec2022edebfa80ed992885189c2493cfdf9ff50ad786733b82cbf0d` |
| kore-p2-site-created-mobile-01.png | `390x1259 124629B` | `e19fa3d1f703d2883b8a8b42d77c802eafc58c16dbed57a86a0a09ed62fd0aeb` |

- **sha 四张互异**，非同图缩放冒充双端；PC 均 1440 宽、手机均 390 宽（精确视口）。
- `read_image` **逐张实读**（4/4）：
  - monitor desktop：系统监控 → 历史曲线空态（今天/昨天/7天/自定义）→ 新文案「离线安装后，请先到『软件商店 → 插件管理』启用监控插件，再回来建采样任务；直接建任务会失败。」→「一键开启连续采样」按钮，全文可见、无白屏/canvas。
  - monitor mobile：窄屏单列、日期框换行，同一新文案完整可读无截断，底部导航栏未遮挡提示与按钮。
  - site-created desktop：成功卡 5 按钮（在浏览器打开/复制访问地址/**复制本机 hosts 行**/管理这个站点/再建一个站点），白话 hosts 提示含 Windows 路径完整可见；下方「本机还没有可用的 nginx」独立提示条。
  - site-created mobile：按钮折行 2+2+1 排列、未挤成一行，hosts 提示完整无横向溢出，底部导航未遮挡。
- 三问自评原文见 `.agents/verify/kore-p2-selfeval.md:35-44`（解决什么/与宝塔1Panel差距/可用还是占位），内容具体非套话。
- **「建站卡 mock 边界」诚实性核实：属实**。自评 §2（`:31`）原文明确写「沙箱 `/etc/nginx/conf.d` 为只读 FS，真实 `site.create` 在 vhost 写入处失败（如实记录），故仅对 `POST /api/v1/invoke/site/site.create` 注入符合真实响应形状的成功结果……其余调用（登录/CSRF/site.list/页面装配/步骤条）全走真实实例。DOM/CSS 由生产 `web/sites.js` + `web/site-edit.js` 真实渲染，非设计稿/拼接图」；自评 `:38/:44` 再次点明该 mock 边界并声明「不冒充已验」。截图里也确有「本机还没有可用的 nginx（检测结果：未检测到 nginx）」提示条，与「vhost 未真落盘」自述一致。无伪造、无掩盖。

---

## 6. 版本与 CHANGELOG

- `Makefile:29` VERSION=0.1.8、`cmd/kored/main.go:17` `var version = "0.1.8"`、`README.md:146` 「当前版本（v0.1.8）」、`docs/CORE.md:13` 版本基线 0.1.8 并追加 0.1.8 修复摘要——**四处同步**，且 `grep 0.1.7 Makefile cmd/kored/main.go README.md` 无残留。
- `CHANGELOG.md:6-28` 新增 `[0.1.8] - 2026-11-29` 段，fix→patch 口径、不 push/tag/Release 声明、五处修复逐条记录如实（含 §2 指出的「实际冒号格式」自承）。
- `make version-check` 24 仓覆盖 `<0.2.0` 已证（§4）。
- source==dist 已证（§4）；web 经 embed 进 kored 二进制的口径与 commit 中改 web 文件一致（本次未重新 `make build`，不覆盖宿主 `bin/kored`，符合 G-29）。

---

## 7. 清理与边界

- 本 verifier 未启服务、未联网、未碰 `.kore-local-*` / 8787 / 宿主；未改任何生产代码。
- 验收前临时 GOCACHE（`.gocache-p2ver`）已删并回读 GONE；implementer 自述的 `.agents/verify/.tmp-korep2/` 经 `ls` 确认 ABSENT（已删净）；无一次性 harness 残留。
- 临时日志落 `/tmp` 不跨调用持久，无需额外清理。
- 未 push、未打 tag、未建 Release（远端 main 仍 b55f9e8）。

## 8. 处置建议

1. **必须**：另派修复卡（implementer，非本 verifier）修正 `cmd/kored/admin_password.go:300` 的凭据格式提示（等号→冒号，或改不写死分隔符的白话），同步 `CHANGELOG.md:19-21` 描述；修后至少复跑 `go test ./cmd/kored/...` + `make secret-check` + `git diff --check`，再重新提交（fix→patch 版本处置由 lead 裁定，注意 0.1.8 是否已发版——当前未 push/未 tag，可直接追加修复 commit 或由 lead 决定 amend 口径，遵守禁改写历史纪律则用追加提交）。
2. 其余四处文案、门禁、G-28 证据、版本涟漪无需返工。
3. 修复卡完成后建议再派一次针对性复核（仅 §2 一点），无需重跑全量门禁与四图。
