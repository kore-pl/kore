> 状态: done · 归属: verifier（final-gate-r3） · 更新: 2026-11-30 · 里程碑: R3

# round3 终验（task-48）：make check 21 段 + 跨仓对账 + 回归抽查

- 执行者：`final-gate-r3`（独立 verifier，≠ 本轮任何 implementer，G-09）
- 任务卡：team task-48（revision 1）
- 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；分支 `main`
- 验证起止 HEAD：`c4f3fdc4694c6cb4f29c0da473afe96024f8dedd`（起 = 止，验证窗口内无新提交）
- 环境：`go version go1.26.8 linux/amd64`；`GOCACHE=/tmp/gocache-r3final`、`GOTMPDIR=/tmp/gotmp-r3final`（按任务卡；均为冷缓存首跑）
- 纪律：未改任何被验文件；只新增本报告；未 push / 未 amend / 未 `git add .`；未触碰 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` / 8787 主实例

## 0. 总评

**PASS（门禁与回归范围）**。`make check` 21/21 段全部通过、最终 exit 0；独立门禁 7 项 + 3 个 `--self-test` 全部 exit 0；6 项回归抽查全部符合预期；跨仓状态与任务卡预期一致。**P0 = 0，P1 = 0**。未发现本轮代码/门禁层面的阻断问题。

但必须写清：**本次 PASS 只覆盖「门禁与回归」**，不等于 round3 全部工作收口。任务卡点名的 4 项未闭环仍在：P1-K1 未开工、WAF UI 3 条 P2、内核 0.1.14 tag/release 未切、WAF P1 未实现（见 §5）。P1 生产代码零行，对外不得宣称 UA/目录扫描/防盗链已交付。

## 1. make check 21 段（最终 exit 0）

- 命令：`GOCACHE=/tmp/gocache-r3final GOTMPDIR=/tmp/gotmp-r3final make check`
- 起止：`2026-11-30T21:13:16+08:00` → `2026-11-30T21:21:32+08:00`
- **总耗时 496s（8m16s）**；`[FAIL]` 计数 **0**；最终 `MAKE_CHECK_EXIT=0`
- 起止 HEAD 均为 `c4f3fdc`

| # | 分段 | 判定 | 关键摘要 |
| --- | --- | --- | --- |
| 1 | docs-check | PASS | `5 pass, 1 warn, 0 fail`；139 文档 / 524 证据 / 1586 相对链接可达；WARN=11 份文档行数越界（存量） |
| 2 | 依赖白名单 + 兼容基线 | PASS | 第三方 2/3（bbolt、yaml.v3）；同仓 `pluginapi` `replace => ./`；GOAMD64/GOARM64/buildflags 文本全部钉死 |
| 3 | 薄壳边界 | PASS | `thin-shell-check: 4 pass, 0 fail`（209 个可执行 .go），业务域/动作词 0 命中 |
| 4 | repo-check | PASS | `5 pass, 0 fail`（无插件代码/import/索引/submodule） |
| 5 | canonical-check | PASS | `15 pass, 0 warn, 0 fail`；内嵌 copy-consistency `23 pass, 0/0/0` |
| 6 | log-check（WARN 级） | PASS | `8 pass, 0 warn`；DECISIONS 127 条 / DISPATCH 98 条 |
| 7 | wt-check（WARN 级） | PASS | `4 pass, 0 warn`；工作树 1（仅主树）、无 wt/tmp 分支 |
| 8 | oss-check | PASS | `8 pass, 0 warn, 0 fail`；MIT/根文档/CI/占位符/协议头全过 |
| 9 | case-check | PASS | `27 pass, 1 warn, 0 fail`；WARN=2 个第三方 URL owner 大写；本段扫描量受工作区 `.tmp` 1.8 万文件拖慢（环境因素，见 §7） |
| 10 | frontend 首屏体积 | PASS | 首屏 `91092 B / 307200 B`；i18n 增量 `2941 B / 3072 B`；有存量体积漂移 WARN（未超红线） |
| 11 | 零侵入门禁 | PASS | `17 pass, 2 info, 0 fail` |
| 12 | secret-check | PASS | `0 FAIL / 48 处匹配`（占位与 grep 正则写法合规；5 WARN 均为正则片段，非凭据） |
| 13 | 插件仓开源资产 | PASS | `25 pass / 0 warn / 0 fail`（24 插件 + kore-plugins） |
| 14 | store-check（WARN 级） | PASS | `24 pass, 0 fail, 0 warn`；DIST `234 一致 / 0 缺件跳过 / 25 索引未收录跳过` |
| 15 | presets-check | PASS | `8 pass, 0 warn, 0 fail`；G-20 判据①②全过 |
| 16 | 公钥单一真源 + market | PASS | 两端公钥同为 `3e461a07…d2df1c0`；`market/plugins.js` 与索引逐字节一致（24 插件） |
| 17 | 交叉编译（G-16） | PASS | 五目标全仓 `go build ./...` + kored 五产物全过，`21366ms` |
| 18 | race 门禁 | PASS | kore 本仓无 `tests/boundary` → SKIP；**24 仓有边界用例、`-race` 真跑 24 仓全过** |
| 19 | 全仓 -race | PASS | `17 个包，83s，零 DATA RACE` |
| 20 | usability-check（WARN 级） | PASS | `0 pass, 502 warn, 0 fail, 195 unverified`（24 插件 / 10 一级菜单 / 3 视图，均为 `usability-pending.txt` 存量） |
| 21 | pkg/pluginapi 全量 -race | PASS | `2 个包，2s，零 DATA RACE` |

**耗时归因（同一次真跑，非估算产品性能）**：总 496s 明显高于 AGENTS.md 记录的 163s 暖缓存基线，主因两条——① `GOCACHE`/`GOTMPDIR` 为任务卡指定的全新冷目录（第 17/19/21 段全部冷编译，第 19 段单段 83s）；② 第 9 段 `case-check` 对整仓 `find`，把工作区未跟踪的 `.tmp`（17996 个文件）一并扫入（该段在日志中无输出停留约数分钟）。两者都是环境/工具鲁棒性因素，不是产品失败。

## 2. 独立门禁（逐条退出码）

| 门禁 | 命令 | exit | 关键输出 |
| --- | --- | --- | --- |
| docs-check | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` |
| secret-check | `bash scripts/secret-check.sh` | **0** | `0 FAIL / 48 处匹配`（5 WARN 正则片段） |
| canonical-check | `bash scripts/canonical-check.sh` | **0** | `15 pass, 0 warn, 0 fail` |
| copy-consistency-check | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| copy-consistency `--self-test` | `bash scripts/copy-consistency-check.sh --self-test` | **0** | 5 组正反例全过（干净副本 0；漂移/真源缺失非 0；目标缺失 SKIP；历史文档排除仍 0） |
| presets-check | `bash scripts/presets-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| store-check | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；DIST `234 一致 / 0 缺件 / 25 未收录跳过` |
| store-check `--self-test` | `bash scripts/store-check.sh --self-test` | **0** | `3 pass, 0 fail`（正例 + CONTRIBUTING 反例 + README 反例） |
| oss-check | `bash scripts/oss-check.sh` | **0** | `8 pass, 0 warn, 0 fail` |
| oss-check `--self-test` | `bash scripts/oss-check.sh --self-test` | **0** | `1 pass, 0 fail`（10 类缓存/临时目录不触发，根 bad.go 仍命中） |

> 失败区分：以上均为真跑 exit 0，无环境性 FAIL；`docs-check` 的 1 WARN（11 份文档行数越界）与 `frontend` 的首屏漂移 WARN 为既有状态，按门禁设计不阻断。

## 3. 回归抽查（6 组 + 2 项附加，全部符合预期）

| # | 项 | 命令 | exit | 关键输出 |
| --- | --- | --- | --- | --- |
| 1 | uninstall stopped 定向 | `go test -count=1 -run 'TestUninstallStopped' -v ./internal/core/installer/` | **0** | `TestUninstallStoppedTrueForRunningPlugin` PASS；`TestUninstallStoppedFalseForAlreadyStoppedPlugin` PASS；`ok … 0.044s` |
| 2 | scenario 重复 id 定向 | `go test -count=1 -run 'TestLoadScenarioIndexRejectsDuplicateIDVersion\|TestLoadScenarioIndexKeepsDistinctIDVersions' -v ./cmd/kored/` | **0** | 两条均 PASS；重复 `id@version` fail-closed，同 id 不同版本不误伤 |
| 3 | install usage 测试 | `go test -count=1 -run 'TestInstallUsageMarksScenarioOfflineBatch\|TestRunScenarioInstallOfflineBatch' -v ./cmd/kored/` | **0** | 两条均 PASS（帮助文案含「离线批量/需先停服」，且反断言旧桩文案） |
| 4 | `kored install --help` 不再写「未实现」 | `./.tmp/r3final-gates/kored install --help` | **2**（flag help 约定） | 输出 0 处「未实现」；`--scenario …（已实现）… 不要求显式 --sha256`。`kored help` exit 0、0 处「未实现」 |
| 5 | `--package` 缺 `--sha256` | `kored install --package /tmp/does-not-exist-r3final.tar.gz` | **2** | `install: 必须提供 --sha256 <64位小写hex>…` |
| 6 | WAF 前端语法 | `node --check web/waf.js` | **0** | 无输出 |
| 7 | 前端构建 | `make frontend` | **0** | 首屏 `91092 B / 307200 B`；i18n `2941 B / 3072 B`；产物无 map/.vite/全量字体 |
| 8 | ui-shot dashboard | `bash scripts/ui-shot.sh --scene dashboard --route dashboard --desktop --mobile --out-dir /tmp/ui-r3final-dash` | **0** | desktop `1440x900 141900B`；mobile `390x844 69987B`；`identify` exit 0 |

说明：`kored install --help` 的 exit 2 是 Go `flag` 帮助路径既有约定，本项验收的是文案事实（不再写「未实现」），不以 exit 0 为判据。

## 4. 跨仓对账

### 4.1 仓库 HEAD / status

| 仓 | HEAD | `git status --porcelain` | 判定 |
| --- | --- | --- | --- |
| `kore` | `c4f3fdc4694c6cb4f29c0da473afe96024f8dedd` | 非 untracked **0 条**；仅 `??`（既有验收报告 / dist 产物等） | 符合任务卡「status 非 untracked 为空」 |
| `kore-plugins` | `2534baedc0250b1c08d0113610e5351a7cb2317b` | `?? .tmp-validate-out.txt`、`?? dist/`（2 条 untracked，0 条 tracked 改动） | 记录在案；见 §6 P2-8 |
| `kore-plugin-waf` | `1731a36442d0c1823e13ee166a9b86865b7e2279` | 空 | 干净 |
| 24 个 `kore-plugin-*` | 见 §4.3 | 全部 0 条 dirty（逐仓 `status --porcelain` 为空） | 干净 |

### 4.2 本轮新增提交清单

**kore：`f4f412d..HEAD` 共 16 条**（`git rev-list --count` = 16）：

```text
65d184c docs(verify): v0.1.14 性能刷新（p95/启动/吞吐，对比 r74）
78c4042 fix(quality): 卸载 stopped 回读运行态 + 索引重复 fail-closed + 文档漂移/缓存 prune 门禁
e2d9075 docs(verify): task-40 四处机制债收口证据（78c4042）
58508b6 feat(web): 新增 WAF CC 限流（waf.l7.*）状态卡、表单与错误映射
50fd67b docs(verify): WAF CC 限流前端双端证据与 G-28 自评（task-39）
696b820 docs(adr): ADR-0068 WAF P1 规则设计（proposed）+ 设计验收报告
bece1d0 fix(scripts): ui-shot 登录补 username + 分区深链断言 + 移动端目标面板滚动
b1faa96 docs(adr): ADR-0068 状态转 accepted + lead 裁决追加与差距账同步
fc7e908 docs(verify): 回填 ADR-0068 主提交 sha
cafd510 docs(verify): task-43 官方 ui-shot 双端复现证据（bece1d0）
e2d84a5 docs(adr): 台账行补写复审条件
6cde791 docs(verify): 固定回填提交 sha
a512232 docs(verify): task-44 机制债四连独立验收（78c4042/e2d9075）
5b6c423 docs(verify): task-46 独立复核 WAF L7 前端（官方截图复跑 + 行为反证）
798dbd6 docs(quality): 同步 DOC_VERSION_DRIFT 判据名与 --scenario 事实（task-47）
c4f3fdc docs(verify): task-47 文档同步证据（798dbd6）
```

**kore-plugin-waf：`50f1fc3` 之后 2 条**（任务卡指定基线之后）：

```text
6f18560 docs(design): WAF L7 P1 规则设计（ADR-0068 proposed）
1731a36 docs(design): 修正 P1 设计文档的跨仓 ADR 相对链接
```

**kore-plugins**（HEAD 即 `2534bae`；本轮 WAF 链相关两条）：

```text
2534bae chore(index): 修正 waf requires_kore 下界为 0.1.14
6430111 chore(index): 收录 waf 0.7.2 并对齐预设精确版本
```

### 4.3 本轮动过的插件仓（status 与最后一次提交）

| 仓 | 最后提交 | 时间（+08） | status |
| --- | --- | --- | --- |
| `kore-plugin-container` | `1bde146` docs(depth): 修正深度等级文案为 production | 2026-11-30 19:36:57 | 干净 |
| `kore-plugin-db-postgres` | `666ae6b` 同 depth-doc | 19:36:57 | 干净 |
| `kore-plugin-echo` | `dcf12f2` 同 depth-doc | 19:36:57 | 干净 |
| `kore-plugin-runtime-node` | `a526b7b` 同 depth-doc | 19:36:57 | 干净 |
| `kore-plugin-ssh-guard` | `62642f4` 同 depth-doc | 19:36:57 | 干净 |
| `kore-plugin-integrity` | `351e89d` docs(readme): 对齐版本号至 0.6.1 | 19:19:52 | 干净 |
| `kore-plugin-waf` | `1731a36` docs(design): 修正 P1 设计相对链接 | 20:42:53 | 干净 |

口径说明：上述插件仓的最后提交均发生在 `f4f412d`（20:14:57）之前，属本轮早段（node/prd/README/depth 批次）成果；**20:14–21:25 验证窗口内，24 个插件仓与索引仓均无新提交**，与 §4.1 干净状态自洽。

## 5. 未闭环项（任务卡点名，逐项复核）

| 项 | 复核方法与证据 | 状态 |
| --- | --- | --- |
| **P1-K1 未开工** | `pkg/pluginapi/filewrite.go:37/:43` 仅定义 `nginx.vhost.v1` / `nginx.waf.v1`；`grep -rn 'nginx.waf.v2\|nginx.waf.server.v1\|nginx.vhost.v2' internal/ cmd/ pkg/pluginapi --include='*.go' \| grep -v _test` **零命中（rc=1）**；ADR-0068 已 accepted 但 `adr-0068-accept.md` §1.1 明写「只解除设计闸门，不等于 P1 已交付」，实施顺序 **K1/K2 → S1 → W1 → V1** 均未开工 | **OPEN（未开工）** |
| **WAF UI 3 条 P2** | `web/waf.js:833` 成功判定仅 `data.applied && data.verified`（`already_disabled` 幂等成功仍走 `:843`「没有确认到…」）；`:784` 确认条渲染 `codeText`，`:818` 提交时重新 `readL7Params()`（确认期间可改）；`:595` `E_UNSUPPORTED` 分支不展示 `rolled_back`/`steps`（`:729` 状态侧 hint 重复）。task-46 已用 harness S8/S9 复现 | **OPEN（3 条 P2）** |
| **内核 0.1.14 tag/release 未切** | `cmd/kored/main.go:17` 版本常量为 `0.1.14`；本地 `git tag --list 'v0.1.14*'` 为空，最新 tag `v0.1.13`；`git ls-remote --tags origin 'refs/tags/v0.1.14*'` 输出为空（rc=0）→ **tag 不存在**，release 的前置未满足 | **OPEN** |
| **WAF P1 未实现** | `kore-plugin-waf` 仅有设计文档 `docs/DESIGN-L7-P1.md`（`nginx.waf.server.d` / `nginx.site.v2.conf.d` 等）；该仓 Go/JSON 侧无 `nginx.waf.server` / `vhost.v2` 实现（grep 命中仅在设计文档）；内核侧同样无 v2 策略（同 P1-K1 证据） | **OPEN（设计 only）** |

## 6. P0 / P1 / P2

**P0：0。P1：0。**

| 级别 | 编号 | 问题 | 证据 / 影响 | 归属 |
| --- | --- | --- | --- | --- |
| P2 | P2-1 | `l7.disable` 幂等成功被 UI 报成失败口吻（`already_disabled` 未纳入成功判定） | `web/waf.js:833`、`:843`；触发面窄，随后自动刷新可见真实状态 | task-46 遗留，OPEN |
| P2 | P2-2 | 确认条文案可能与实际提交参数不一致（确认期间表单未禁用） | `web/waf.js:784` vs `:818`；task-46 harness S9 复现（文案 503 / 实际 429） | task-46 遗留，OPEN |
| P2 | P2-3 | `E_UNSUPPORTED` 错误态不展示 `rolled_back`/`steps`；状态侧 hint 重复 | `web/waf.js:595`、`:729`；影响文案完整性，不误导状态 | task-46 遗留，OPEN |
| P2 | P2-4 | uninstall `stopped=true` 存在窄高报窗口（持久层镜像 `ready` 但 supervisor 实例已不存在） | task-44 报告 §4 P2-2；窗口窄、无数据损失 | task-44 遗留，OPEN |
| P2 | P2-5 | scenario 空 `version` 条目不受重复检查保护（判据包在 `Version != ""` 内） | task-44 报告 §4 P2-3；当前索引 24/24 三段非空，无现实风险 | task-44 遗留，OPEN |
| P2 | P2-6 | 扫描器低风险边界：`store-check` 只匹配三段 semver；`oss-check` prune `.tmp*` 可能误排真实文件 | task-44 报告 §4 P2-4；当前树无触发 | task-44 遗留，OPEN |
| P2 | P2-7 | `case-check` 的 `find` 未 prune gitignored 缓存/临时目录，工作区存在大量 `.tmp` 时门禁显著变慢（本次第 9 段是总耗时主因之一） | 本次实测：`.tmp` 17996 文件；建议对齐 oss-check 的 prune 口径（`/tmp`/`.tmp*`/`.verify-gocache-*` 等），不改判据、只减噪声 | 本轮观察，OPEN（工具鲁棒性） |
| P2 | P2-8 | 索引仓 `kore-plugins` 有 2 条 untracked 构建/校验产物（`.tmp-validate-out.txt`、`dist/`，`dist/` 未被忽略） | 本次 `git status`；0 条 tracked 改动，不影响索引与门禁；建议入 `.gitignore` 或清理 | 本轮观察，OPEN（卫生） |

已闭环（不再计入）：task-44 的 P2-1「判据名 `README_VERSION_DRIFT` 文档漂移」由 `798dbd6` 收口——活文档/代码 `README_VERSION_DRIFT` **0 命中**，`AGENTS.md:1`、`.agents/QUALITY-GATES.md:2`、`Makefile:2` 已改为 `DOC_VERSION_DRIFT`。

## 7. 诚实边界

1. **单次真跑，非重复测量**：`make check` 只跑 1 次；496s 含冷缓存与共享工作区噪声，不能当作稳定基线，也不能与暖缓存 163s 做代码性能对比。
2. **第 9 段耗时归因为观察值**：日志无逐段计时；「第 9 段受 `.tmp` 1.8 万文件拖慢」由进程树 + 日志停滞 + 文件计数佐证，属环境归因，不是产品缺陷判定。
3. **回归是定向抽查**：只复跑任务卡点名的 6 组；未额外跑非 `-race` 全量 `go test ./...`（非 `-race` 测试面由第 19/21 段 `-race` 与 `make check` 其他段覆盖，但口径不同，不宣称等同）。
4. **ui-shot 范围**：只跑 dashboard 场景（按任务卡），隔离实例、图落 `/tmp`、不覆盖仓库图；未复跑 waf-l7 截图（task-46 已覆盖）。
5. **`kored install --help` exit 2 是 flag 约定**：本项只验证帮助文案事实（0 处「未实现」），不把 exit 2 当失败，也不把 exit 0 当验收前提。
6. **跨仓是快照**：HEAD/status 于 21:24–21:25 采集；窗口内未见新提交，但共享工作树无写锁，不排除采集后他人写入。`kore` 的 `f4f412d..HEAD=16` 以验证结束时的 `c4f3fdc` 为准。
7. **0.1.14 release 只核到 tag**：未调用 Gitea/GitHub/Gitee API 核对 release 页面；以「tag 不存在 → release 前置不成立」下结论，未逐一证明三端无 release 页。
8. **P1 未做运行时验证**：P1 生产代码零行，只能做静态 grep 证据；不做「设计可不可行」的再评审（ADR-0068 已 accepted，属既定裁决）。
9. **运行态**：未触碰 8787 / `.kore-local-*` / `bin/kored`；本轮写入仅限构建产物（`web/dist`、`bin/kored-*`，均 gitignored）、`/tmp` 缓存与 `.tmp/r3final-gates/` 证据日志。**本轮未改动主实例运行态配置。**
10. **本报告为唯一提交文件**：精确路径提交，提交信息首行 `[agent:final-gate-r3]`；不 push、不 amend、不 `git add .`。报告自指 sha 不在文内回填（单提交，不改写历史）。
