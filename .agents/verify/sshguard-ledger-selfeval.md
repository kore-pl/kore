# ssh-guard 加固「确认回滚」改走内核通用账本 root-action · UI 自评与双端证据（G-28）

> 2026-11-30 · 执行者 `sshguard-d2`（task-454）· 隔离实例 `127.0.0.1:<临时端口>`（kore/scripts/ui-shot.sh 拉起，独立 config/state/run/log + 独立新编译二进制，非 8787；未碰 `.kore-local-*`，未改宿主 `/etc/ssh`）· Playwright 真实 headless Chromium。
> 本轮 UI 改动仅 `web/sshguard.js` 的 `requestRollback()`：二次确认后先以**管理员会话** `GET /api/v1/plugins/ssh-guard/root-action/ledger-rollback-execute/confirm-token` 取一次性令牌，再 `invoke('rollback-hardening', {confirm: token})`；按钮名 / 提示文案语义未改。插件侧不再读 `$KORE_STATE_DIR/changes.jsonl`、不再本地校验 purge_op，账本读取/校验/执行全部下沉内核 v0.1.12 通用动作（`ledger-rollback-query` / `ledger-rollback-execute`）。

## 0. 交付概览

- **确认回滚**：安全 → 网络边界 → SSH 防护 → 加固建议 →「一键回滚」→ 确认框列出目标文件 `/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf`、回滚方式（内核受控删除，删前强制备份，账本记 `file.restore`，不执行 shell 命令，不逆转 sshd 进程状态）与两条黄底警示（应用只写配置片段不 reload；保留密钥会话、另开会话验证后再 reload）；勾选确认 → 管理员 confirm-token → `invoke('rollback-hardening', {confirm})`。
- **失败不伪造**：内核返回的 `not_found` / `rejected_unsafe` / `failed` 连同 code + hint 原样展示；confirm 缺失前端拒绝发起、后端 `E_UNAUTHORIZED` 拒绝执行。
- **权限链修正**：execute 声明 `Irreversible=true`，`handleConfirmToken` 只允许管理员会话签发；插件 bearer 自签 401，所以必须由前端管理员会话先拿令牌再转发，不得在插件内自签。

## 1. 双端截图证据（G-28）

| 文件 | identify -format 输出 | read_image 实读观察 |
| --- | --- | --- |
| `sshguard-ledger-desktop-01.png` | `sshguard-ledger-desktop-01.png 1440x2263 312979B` | PC full-page：安全 → 网络边界 → SSH 防护页，只读模式状态卡、暴力破解统计、白名单、封禁/加固面板均渲染；居中弹出「确认回滚加固？」对话框，正文逐字含「将按变更账本撤销文件：/etc/ssh/sshd_config.d/kore-ssh-guard-hardening.conf」「回滚方式：内核受控删除（删前强制备份，账本记 file.restore），不执行 shell 命令；只撤销文件内容，不会逆转 sshd 进程状态。」两条黄底警示「应用只写入配置片段，不会重载 sshd：新设置要等下次 sshd 重载/重启才生效。」「请先确认已有一条可用的密钥登录会话，保留当前终端不要关闭；另开一个会话验证登录后自行 reload。」底部勾选框「我已确认要撤销这条加固写入，并保留密钥会话、明白下次 sshd 重载才读回旧配置」+「取消 / 确认」按钮。 |
| `sshguard-ledger-mobile-01.png` | `sshguard-ledger-mobile-01.png 390x844 91396B` | 手机 390×844 视口：同一确认框居中置顶，标题/正文/两条警示/勾选确认文案/「取消·确认」按钮完整可读；下方加固建议表单「生成建议 / 一键应用 / 一键回滚」按钮单列排布，底部 tab 条不遮挡关键内容。 |

- `sha256sum`（exit 0）：桌面 `fa8b20d27f1219283b1dcb496f6f37ac8f25cfb4629a984193fc224844a31d39`，手机 `d463b9843dacae541a8b18f485736a68c9f7d9907d3f1d5a1dccd64aef641f02` —— 两张图尺寸与 sha 互异，非同图缩放冒充。
- `file`（exit 0）：两者均 `PNG image data, 8-bit/color RGB, non-interlaced`。
- `read_image` 已实读两张原图（桌面 1440×2263、手机 390×844），上表观察来自实际画面，不是 DOM 断言替代。
- 截图工具在点击前断言路由 `security/network?section=sshguard`、点击 `.sg-hard-rollback` 后断言 `.kore-modal` 出现且含「确认回滚加固」，并断言页面仍含「SSH」；`PAGE_ERRORS=[]`。

## 2. 自评三问

**问 1：本页解决什么用户问题？**
SSH 加固一键回滚原先走插件私有读 `changes.jsonl` 的坏链路：supervisor 注入的是插件安装目录而非内核账本所在 `<state>/`，且账本 0600 root 低权插件读不到（C12 靠硬链接绕过），真实链路是断的。本轮把账本读取/校验/执行全下沉内核 v0.1.12 通用 root-action，前端仍用原有确认框与文案，用户只需照旧「点回滚 → 看风险 → 勾选确认」，后台换成一条真实可用的受控通道；失败显式报错带内核 hint，不再伪造成功。符合易用性四原则中「操作步骤少 / 小白能看懂 / 错误给怎么办」。

**问 2：与宝塔 / 1Panel 同类功能的差距？**
宝塔 / 1Panel 的 SSH 面板通常把「禁用密码登录 / 改端口 / 自动 reload / 防火墙联动」打包一键完成，并自带可视化操作历史。本实现有意克制：①不自动 reload（保留密钥会话后由用户自行 reload，避免 SIGHUP 风险）；②只经内核受控删除撤销 sshd drop-in 片段，不改主配置、不改防火墙；③回滚范围受内核账本与 allowlist 双重约束，越界 `rejected_unsafe` fail-closed；④没有「操作历史时间轴 / 多主机批量回滚」。这是薄壳内核 + 低权插件 + ADR-0018/0060 的边界，不宣称超越竞品。

**问 3：当前是"可用"还是"占位"？**
**可用（受控范围，真机复验另卡）。** 判据：
1. UI 路径：隔离实例真实浏览器登录后进入 安全 → 网络边界 → SSH 防护，点击「一键回滚」弹出真实代码渲染的确认框，双端截图肉眼可见，路由/弹窗/文案断言通过，`PAGE_ERRORS=[]`。
2. 调用路径：ssh-guard 单测用 fake `ledgerFunc` 断言 `action_id=ledger-rollback-execute` / `op=execute` / `confirm` 原样转发；confirm 缺失显式拒绝；内核 `not_found` / `rejected_unsafe` / `failed` 不伪造成功；用中毒的 `KORE_STATE_DIR` 证明不再读本地账本。`make check` / `make build` / `make dist` exit 0。
3. 边界：隔离实例未安装 ssh-guard，`status / attempts / ban.list / whitelist / config.get` 只读响应由 Playwright 路由 mock 返回真实插件形状（取自 `kore-plugin-ssh-guard/types.go`），仅用于让面板可见；确认框与按钮是产品真实代码。**本卡未在隔离容器真机执行 root-action 回滚**（卡 4 与本卡串行），不宣称真机已修复通过。

## 3. 命令与退出码（证据）

```
$ bash .cache-sshguard-d2/ui-shot-click.sh --scene sshguard-ledger \
    --route 'security/network?section=sshguard' --desktop --mobile \
    --click '.sg-hard-rollback' --wait-selector '.kore-modal' \
    --click-expect-text '确认回滚加固' --expect-text 'SSH' \
    --out-dir .agents/verify/screenshots              → rc=0（desktop 1440x2263 / mobile 390x844）
$ identify -format '%f %wx%h %b\n' sshguard-ledger-*.png → rc=0
$ sha256sum sshguard-ledger-*.png                       → rc=0（sha 互异）
$ file sshguard-ledger-*.png                            → rc=0（均 PNG RGB non-interlaced）
$ node --check web/sshguard.js                          → rc=0
$ make frontend                                         → rc=0（首屏 91092 B ≤ 307200 B）
$ CGO_ENABLED=1 GOWORK=off go test -race ./...          → rc=0
$ make check                                            → rc=0（见交付报告，缓存移出仓外）
```

## 4. 诚实边界

- 截图用新编译的隔离 kored（含新 embed 的 `sshguard.js`），**未替换运行中的 `bin/kored`**、未重启 8787 主实例；未改动 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/`；未改主实例运行态配置。
- 只读统计响应为 mock（真实形状），用于隔离实例无插件时让面板可见；真实 Go 回滚行为由 ssh-guard 单测覆盖，**本卡不执行真机 root-action**，不替卡 4 下结论。
- 截图运行脚本 / mock / 缓存 / kored 二进制均在仓库外的 `.cache-sshguard-d2/` 与 `/tmp/kore-ui-shot-cache/`，收工清理；只保留两张交付截图与本自评。
- 未联网业务、未 push / tag / Release；他人未提交改动（`kore/scripts/usability-pending.txt` 等）原样保留，未覆盖、未回退、未代提交。
