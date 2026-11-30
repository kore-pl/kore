# task-79 · B2 文档与版本同步（supervisor 退避口径 / waf 0.9.0 / site 权限表）

> 状态: verified（scribe 自验；G-09 独立验收由 lead 另派 verifier）· 归属: b2-doc-sync（task-79）· 更新: 2026-12-01 · 里程碑: M5
> 纪律：**只改文案**；历史 ADR / 历史 verify 不改；三个提交均按精确路径提交（site 走临时索引只提本卡 hunk）——**不 push / 不 amend / 不 `git add .`**。跨仓改动集三仓见 §1。
> 口径唯一真源：[ADR-0071](../../docs/DECISIONS/0071-supervisor-backoff-retry.md) —— 崩溃后退避重试 **3 次 / `1s → 2s → 4s`**、`markReady` 成功清零、耗尽 `failed` 且不再自动拉起（`plugin.retry_exhausted`），旧序列与「10 分钟窗口」口径作废。

## 1. 提交（三仓，均未 push）

| 仓库 | 分支 | commit | 标题 | 变更 |
| --- | --- | --- | --- | --- |
| `kore` | `main` | `5ae224f` | `[agent:b2-doc-sync] docs(core): 重启退避口径对齐 ADR-0071 并补 plugin.retry_exhausted（task-79）` | 5 文件 +22/−18 |
| `kore-plugin-waf` | `develop` | `983cf2b` | `[agent:b2-doc-sync] docs(waf): dist 示例与 tag 同步到 0.9.0（task-79）` | 2 文件 +4/−4 |
| `kore-plugin-site` | `develop` | `f324352` | `[agent:b2-doc-sync] docs(site): 权限表补 vhost-write-v1 并对齐 6 条动作（task-79）` | 1 文件 +3/−2 |

## 2. `kore/docs`（5 文件 / 20 处）

| 文件:行（改前 → 改后） | 旧口径（摘要） | 新口径（摘要） |
| --- | --- | --- |
| `CORE.md:234`（§4.4 整段重写，234–236） | 间隔序列 `1s → … → 60s`（恒定 60s）；稳定 10 分钟清零；10 分钟窗口内 5 次 → `failed`；退避期保持 `starting` 并显示倒计时 | 只 `ready` 自行退出算崩溃 → `plugin.crash`（`attempts`/`next_delay`）→ `1s → 2s → 4s`、**最多 3 次**；`starting` 失败计入同一链；成功清零；耗尽记 `plugin.retry_exhausted`（`attempts=3`/`next_delay=0s`/`err`）保持 `failed`，显式 `enable`/`invoke` 才再试；退避期保持 `failed`、不做倒计时；计数进程内、`kored` 重启清零；lazy 同策略、oneshot 不重试；标注 ADR-0071 为唯一真源 |
| `CORE.md:79`（§2.13 失败模式） | `hello` 超时/字段不符 → SIGKILL + `failed`；连续重启超阈值 → `failed` 且不再自动重试 | 同一条：计一次失败尝试、按 §4.4 退避重试；3 次耗尽 → 不再自动拉起，等显式 `enable`/`invoke` |
| `ARCHITECTURE.md:108`（§3 进程模型·重启策略） | 退避 `1/2/4/8/16/32/60 s`；10 分钟 5 次 `failed` | 崩溃后 3 次退避重试 `1s → 2s → 4s`，成功清零，耗尽 `failed`；冷启动失败走同一队列 |
| `ARCHITECTURE.md:251`（§7 状态机·`starting` 失败） | 记 `failed_reason`，10 分钟内不自动重试 | 记 `failed_reason` + 计一次失败尝试；未达 3 次排下一次，达 3 次记 `plugin.retry_exhausted` 并停止拉起 |
| `ARCHITECTURE.md:254`（§7 **新增行**） | —（§7 缺 `ready` 崩溃迁移，与 ADR-0071 §1.3 不一致） | `ready → failed`：记 `plugin.crash`（`attempts`/`next_delay`），调度第 1 次重试（`1s`） |
| `ARCHITECTURE.md:255`（§7 `degraded` 重启） | 退避重启；成功即 ready，失败进 failed | 退避重试 `1s → 2s → 4s`（最多 3 次）；成功即 ready 并清零，耗尽进 failed |
| `ARCHITECTURE.md:259`（§7 `failed` 恢复） | 手动 enable / 重新安装 → 清退避计数与 `failed_reason` | 手动 enable / **invoke** / 重装 → `resetRetry`（取消待执行重试、清零计数与 `failed_reason`、立即尝试） |
| `ARCHITECTURE.md:266`（§8 故障域·单插件崩） | supervisor 退避重启（`1/2/4/8/16/32/60 s`） | 退避重试 3 次（`1s → 2s → 4s`），成功清零，耗尽 `failed` |
| `PLUGIN-PROTOCOL.md:430`（§6 `starting→ready` 失败去向） | failed（SIGKILL，10 分钟内不自动重试） | SIGKILL + 计一次失败尝试；未达 3 次按序列排下一次 |
| `PLUGIN-PROTOCOL.md:433`（§6 **新增行**） | —（§6 表缺 `ready` 崩溃迁移） | `ready → failed`：`plugin.crash`（`attempts`/`next_delay`），调度第 1 次重试（`1s`）；3 次耗尽保持 `failed` |
| `PLUGIN-PROTOCOL.md:434`（§6 `degraded→starting`） | 退避重启 `1/2/4/8/16/32/60s`；10 分钟内 5 次超限 → failed | 退避重启 `1s → 2s → 4s`（最多 3 次）；3 次耗尽 → failed（`plugin.retry_exhausted`） |
| `PLUGIN-PROTOCOL.md:438`（§6 `failed→starting`） | 清除 `failed_reason` 与退避计数 | `resetRetry`：取消待执行重试、清除 `failed_reason` 与退避计数、立即尝试（并补 `invoke` 入口） |
| `PLUGIN-PROTOCOL.md:440`（§6 规则段） | `failed` 不自动重试；重启上限 5 次 / 10 分钟，超限即 `failed` | 崩溃后自动退避 `1s → 2s → 4s`、最多 3 次，成功清零，耗尽记 `plugin.retry_exhausted` 保持 `failed`（ADR-0071）；显式 `enable`/`invoke` 重置后立即再试 |
| `PLUGIN-PROTOCOL.md:541`（§11 心跳失联） | 重启上限 5 次 / 10 分钟，超限 → `failed` | 按崩溃退避策略最多 3 次（`1s → 2s → 4s`），耗尽 → `failed` |
| `PLUGIN-PROTOCOL.md:552`（§12 回滚兜底） | 新进程 60s 内心跳失败且**重启超限** | 新进程 60s 内心跳失败且**自动重试耗尽（3 次）** |
| `GLOSSARY.md:60`（监督器词条） | 退避重启（无参数） | 退避重启（崩溃后最多 3 次 / `1s → 2s → 4s`，成功清零，耗尽 `failed`） |
| `DATA-MODEL.md:265`（§9 开篇） | `plugin.enable`/`disable`/`crash`/`retry` **四类** | 补 `plugin.retry_exhausted` → **五类** supervisor 生命周期事件 |
| `DATA-MODEL.md:270`（§9 `action` 行） | 动作枚举止于 `plugin.retry` | 新增 `plugin.retry_exhausted`（= 3 次退避重试耗尽、停止自动拉起，ADR-0071） |
| `DATA-MODEL.md:275`（§9 `detail` 行） | 示例仅 `{"from":"failed","restarts":"2"}` | 补 `plugin.crash` 带 `attempts`/`next_delay`、`plugin.retry_exhausted` 带 `attempts=3`/`next_delay=0s`/`err`（均标量，仍受 ≤1 KiB / 键值长度校验） |
| `DATA-MODEL.md:277`（§9 键序段） | `req_id` 不在当前写入面——**四类**事件 | **五类**事件 |

## 3. `kore-plugin-waf`（2 文件 / 4 处：dist 与 tag 示例 0.8.2 → 0.9.0）

`info.json` / `manifest.json` 均为 `0.9.0`、`dist/waf-0.9.0.tar.gz` 已存在，文档此前仍停在 0.8.2。

| 文件:行 | 旧 | 新 |
| --- | --- | --- |
| `README.md:237` | `dist/waf-0.8.2.tar.gz` + `.sha256` | `dist/waf-0.9.0.tar.gz` + `.sha256` |
| `CONTRIBUTING.md:29` | 打包 `dist/waf-0.8.2.tar.gz` | 打包 `dist/waf-0.9.0.tar.gz` |
| `CONTRIBUTING.md:46` | 打 tag `v0.8.2` | 打 tag `v0.9.0` |
| `CONTRIBUTING.md:47` | 产出 `dist/waf-0.8.2.tar.gz` | 产出 `dist/waf-0.9.0.tar.gz` |

## 4. `kore-plugin-site`（1 文件 / 3 处：权限表按实际 6 条对齐）

`info.json.root_actions` 实为 6 条（3 条 nginx 命令 + `vhost-write`(v2) + `vhost-write-v1`(回退) + `vhost-delete`），README 此前只列 5 条。

| 文件:行（改前 → 改后） | 旧 | 新 |
| --- | --- | --- |
| `README.md:126` | 「三条 nginx 命令 + **一条受控写** + 一条受控删除」 | 「三条 nginx 命令 + **两条受控写** + 一条受控删除」 |
| `README.md:135` | `vhost-write` 形状写作 `file_write{prefix_class: nginx.conf.d}`（v1 类目，与 `info.json` 的 `nginx.site.v2.conf.d` + `nginx.vhost.v2` 不符） | `file_write{prefix_class: nginx.site.v2.conf.d, content_policy: nginx.vhost.v2}`（同表内两行形状不再重复、可区分） |
| `README.md:136`（**新增行**） | — | `vhost-write-v1`：`file_write{prefix_class: nginx.conf.d, content_policy: nginx.vhost.v1}`，回退专用（ADR-0068 §13.3），常规建站只走 v2 |

## 5. 门禁与 grep（命令原文 + 退出码）

| # | 命令（在 `kore/` 下执行，除注明） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `bash scripts/docs-check.sh` | **0** | `5 pass, 1 warn, 0 fail` → 门禁通过（1 WARN 为既有 `docs/` 行数越界提示，非本卡文件） |
| 2 | `bash scripts/copy-consistency-check.sh` | **0** | `23 pass, 0 warn, 0 skip, 0 fail` |
| 3 | `bash scripts/store-check.sh` | **0** | `24 pass, 0 fail, 0 warn`；`DIST 检查(按 dist 文件计): 237 一致 / 0 缺件跳过 / 29 索引未收录跳过`（waf 0.9.0 与 site 0.10.2 的 README/CONTRIBUTING 版本均与 `info.json.version` 一致，无 `DOC_VERSION_DRIFT`） |
| 4 | `grep -rn -E "1/2/4/8/16/32/60\|恒定 60 s\|10 分钟内不自动重试\|10 分钟窗口内重启\|重启上限 5 次\|5 次超限\|间隔序列" --include='*.md' docs README.md CONTRIBUTING.md \| grep -v '^docs/DECISIONS/'` | **1（零命中）** | 无输出 = 旧 supervisor 退避参数在活文档中零残留（`docs/DECISIONS/*` 为历史 ADR，按纪律保留原值不扫描） |
| 5 | 同 #4 模式扫 `../kore-plugin-waf` 与 `../kore-plugin-site` 的 `*.md` | **1（零命中）** | 插件仓活文档无旧退避参数 |

> grep 口径说明：`docs/SECURITY.md:541` 的 `1s→2s→4s→8s→16s→30s` 是**登录失败惩罚阶梯**（`security.login_rate_limit`），与 supervisor 退避无关，未计入、未改动；旧序列的判据因此锚定 supervisor 专属词（`1/2/4/8/16/32/60`、`重启上限 5 次`、`10 分钟窗口`、`间隔序列`），避免误伤。

## 6. site 0.10.2：开工未发 → 收工前由他人提交，dist/tag 示例已同步，本卡无需再改

- 开工时（`2026-12-01T02:2x`）`git log` 顶端是 `68949ca …（0.10.1）`；`info.json`/`README`/`CHANGELOG` 的 0.10.2 改动**还是未提交工作区状态**（`git status` 12 个 `M`）→ 当时判「未发」。
- 收工前同仓另一 agent 已提交 0.10.2：`23238d9 feat(site): bindSSL 支持自定义 TLS 端口…（0.10.2）`、`031a528 fix(site): force_https 跳转目标使用实际 TLS 端口（0.10.2）`，且 `dist/site-0.10.2.tar.gz`（含 `.sha256`）已产出。
- 其 `README.md`/`CONTRIBUTING.md` 的 dist/tag 示例已是 `0.10.2`/`v0.10.2` → **本卡不重复修改**；`v0.10.2` **tag 尚未打**（最新 `v0.9.0`），发 tag/release 属发版动作，不在「只改文案」写域内。
- 因此本卡在 site 只落 §4 的三处权限表文案，提交经**临时索引**（`GIT_INDEX_FILE`）只包含本卡 hunk（`+3/−2`），未卷入他人在途改动。

## 7. 残余风险与未做项（明示，不隐藏）

1. **ADR-0071 §4 称「`GLOSSARY` 的监督器描述仍写旧序列」——实测不成立**：`GLOSSARY.md:60/144` 只写「退避重启」无数字（`grep` 无旧序列命中）。本卡按「补精度不编造旧值」处理：在词条内补当前参数，而非改写不存在的旧序列。
2. **site `vhost-write` 行的类目漂移**是本卡顺带发现的既有文档缺口（`README` 写 v1 类目、`info.json` 已是 v2）：与本卡「补 v1 回退动作」同表且同源，已同轮修正；若 lead 认为超出范围，可单条 revert 该 hunk，不影响 `vhost-write-v1` 新增行。
3. **waf `v0.9.0` tag 与 site `v0.10.2` tag 都尚未创建**（waf 远端最新 `v0.6.0`）。本卡写域为文案，未打 tag、未 push；发版链（tag + release 附件 + 索引 `sha256`/`size_bytes`）需 release 卡承接。
4. **site 仓并发**：开工期间同仓有他人未提交改动，收工后已把 `README.md` 的暂存索引归一到 `HEAD`（`worktree == HEAD`、`index == HEAD`，无内容丢失），避免陈旧暂存把本卡提交的权限表行反相回滚。
5. 未跑 `make check` 全量（本卡只改文档，docs-check / copy-consistency / store-check 为 G-06/G-17 对应门禁）；`make secret-check` 未跑，本报告与改动不含任何凭据字样。
