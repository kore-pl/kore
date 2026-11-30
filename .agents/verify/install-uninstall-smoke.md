# 24 仓安装 → 注册 → 启停 → 卸载冒烟（task-33 / install-smoke）

> 执行者：`[agent:install-smoke]`（独立实测）· 时间 2026-11-30 19:16–19:31 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`（写域仅本文件；只精确提交本文件）
> 内核基线：kore `b8d383890890de00c8ad981fbf01c8c1c3c13ad1`（tracked 树干净；`git status` 只有他人 untracked；提交本报告时 HEAD 已被并行任务推进到 `4bb170a`（仅新增他人验收 docs，内核代码未变），本报告测试基线仍为 `b8d3838`）
> 索引基线：kore-plugins `b65ea71744b2de522111e3d1e58c4c00318504e3`（24 条；索引文件从该 commit 取出，未经工作区改动）
> 隔离实例：kored `0.1.13`（当前 HEAD 构建），`127.0.0.1:18991`，state / run / log 全落 `/tmp`；**未改主实例 8787 的运行态配置**
> 口径：只认命令退出码与 HTTP 码；未验证项一律列入「诚实边界」，不把"应该没问题"写成通过

## 0. 结论

| 判定 | 结果 | 证据 |
| --- | --- | --- |
| 安装（24 仓） | **24 通过 / 0 失败 / 0 MISSING / 0 sha 不符** | 逐仓 `kored install --package --sha256` 24×exit 0；`state/plugins/<id>/<version>` 24 个目录 |
| 注册（GET /plugins） | **24/24** | HTTP 200；version / depth_level 与索引 b65ea71 逐条一致；enabled=false、desired=disabled |
| enable | **24/24 HTTP 200**，回读 enabled=true | site / terminal（resident）enable 后 state=ready；22 个 lazy 保持 state=stopped（设计行为） |
| disable | **24/24 HTTP 200**，回读 enabled=false、state=stopped | 逐仓 enable → 回读 → disable → 回读 |
| uninstall | **24/24 HTTP 200，deleted=true**；重复卸载幂等 | 再次 DELETE echo → 200 `already_absent=true`；响应 `stopped` 字段恒 true 的语义偏差见 P2-4（不影响删除结果） |
| 注册记录移除 | **GET /plugins → 200，count=0**；真重启后仍 0 | 重启后 `state.db` 持有者 pid 与 serve pid 一致，排除"旧进程还在服务"的假重启 |
| 目录移除 | 24 个 `<id>` 插件目录全部移除 | `state/plugins/` 仅余安装器暂存根 `.staging`（非插件目录） |
| P0 / P1 / P2 | **P0=0 / P1=0 / P2=4** | 见 §5 |
| 主实例 8787 | 前 200 / 后 200，PID 3739451 未变 | 见 §7 |

一句话：**安装、注册、启停、卸载四条链路 24/24 通过，没有仓库因 `requires_kore`、包损坏或依赖冲突失败；失败根因列本轮全部 N/A（无失败样本）。**

## 1. 构建与隔离实例（命令 + 退出码）

| 步骤 | 命令（摘要） | 结果 |
| --- | --- | --- |
| 基线 | `git rev-parse HEAD` | exit 0 → `b8d383890890de00c8ad981fbf01c8c1c3c13ad1`；tracked 脏文件数 0 |
| 索引基线 | `git -C kore-plugins show b65ea71:index/plugins.json` | exit 0 → 24 条；工作区 `index/plugins.json` 未被改动 |
| 构建 | `GOCACHE=/tmp/gocache-installsmoke GOTMPDIR=/tmp/gotmp-installsmoke CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags "-s -w -X main.version=0.1.13" -o /tmp/installsmoke/bin/kored ./cmd/kored` | **exit 0**（4.9s，产物 13,562,018 B） |
| 版本 | `kored version` | exit 0 → `kored 0.1.13` / `协议 kore.plugin.v1` |
| 包预检 | 逐仓 `sha256sum` 与索引 `id@version` 比对（脚本内完成，不落工作区） | **24/24 sha256 匹配，0 缺失** |
| 配置 | `/tmp/installsmoke/conf/config.yaml`：`server.addr=127.0.0.1:18991`；`paths.state_dir/run_dir/log_dir` 全在 `/tmp/installsmoke`；`paths.index_dir` 只读指向 `kore-plugins/index` | 无主配置写入 |
| 首装 | `kored install --config <tmp> --package kore-plugin-echo/dist/echo-0.1.7.tar.gz --sha256 <索引 sha>` | exit 0；state.db schema_version=1；生成 `<state_dir>/initial-admin-credential`（0600，两行用户名/口令，全程未回显明文） |
| 起服 | `kored serve --config <tmp>`（隔离实例） | `/-/healthz` → **HTTP 200**；`kored status` 显示 `state.db 持有者 pid` = serve 实际 PID |

> 构建注记：`GOTMPDIR` 指向的目录必须预先存在。首次直接构建 `exit=1`（`go: creating work dir: stat /tmp/gotmp-installsmoke: no such file or directory`），`mkdir -p` 后同一命令 `exit=0`。属环境准备问题，与内核无关，复现时先建目录。

## 2. 24 行矩阵（逐仓）

索引来源 `kore-plugins@b65ea71:index/plugins.json`；`GET /plugins` 列为安装后、enable 前的回读（`HTTP; version; depth; enabled`）。所有 `sha256` 均为索引原值，也是 `--sha256` 的实参。

| # | id | version | sha256（索引 b65ea71） | depth | lifecycle | install rc | GET /plugins（安装后） | enable | enabled 回读 | disable | uninstall |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | echo | 0.1.7 | 1d6478fbe019e972903c56604f181895ce3f0fde7ca0c33b2d532242580d4903 | production | lazy | 0 | 200; v0.1.7; production; false | 200 | true | 200 | 200 · deleted=true |
| 2 | site | 0.9.0 | 781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3 | production | resident | 0 | 200; v0.9.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 3 | file | 0.3.7 | f5920acd1c51fa0243f576c83a28e89bea4f6dcbd94fabfad48abadc11bdbb70 | production | lazy | 0 | 200; v0.3.7; production; false | 200 | true | 200 | 200 · deleted=true |
| 4 | ssl | 0.8.1 | 76f08d12fb211686a752331e7fa215765cf471d350dc6696aca42c8829567854 | production | lazy | 0 | 200; v0.8.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 5 | integrity | 0.6.1 | 23d1a5d06678e93b92be97c263d68d813895a64433e43af1e633e05a9edad227 | basic | lazy | 0 | 200; v0.6.1; basic; false | 200 | true | 200 | 200 · deleted=true |
| 6 | cron | 0.9.1 | 28e2351348788f1be7df83f067fb91f4fc843852b2aa23ae68f58c51c340564f | production | lazy | 0 | 200; v0.9.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 7 | ssh-guard | 0.6.0 | 950cc2ddef66a42b52d438149c9ae40c09caa598c315acbb0743656161ffb573 | production | lazy | 0 | 200; v0.6.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 8 | monitor | 0.6.0 | d3c8c1542540ef1694d64d165e1d70a688c49f8c97923e71f086c93ddd0b738e | production | lazy | 0 | 200; v0.6.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 9 | logs | 0.5.5 | a648f118df2602bdc03c83b48623af9734a89ff5899914cce8c5bec511658d2e | production | lazy | 0 | 200; v0.5.5; production; false | 200 | true | 200 | 200 · deleted=true |
| 10 | dns | 0.5.4 | 027c80727e4858c0d9eaee054bcad6c846161663345f94cf50175a20faa98602 | production | lazy | 0 | 200; v0.5.4; production; false | 200 | true | 200 | 200 · deleted=true |
| 11 | runtime-php | 0.4.0 | 8e500b28cae4da6e08a5e47160a4f0ba17c734173438026b95b9582de4015a6e | production | lazy | 0 | 200; v0.4.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 12 | runtime-node | 0.4.2 | 75f31b391257aefefe44d93c0323118e45aea9e45c10a60982847a0b95d662f5 | production | lazy | 0 | 200; v0.4.2; production; false | 200 | true | 200 | 200 · deleted=true |
| 13 | runtime-python | 0.5.1 | 651eeb36e6571ce765870e2f72bf12570232f0c904abcc726e26d26eb0b01439 | production | lazy | 0 | 200; v0.5.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 14 | db-mysql | 0.5.3 | ad2cf520054b12c5d7eaea440029e6b36db1d406926da4a3ec11a69b56fbbe1e | production | lazy | 0 | 200; v0.5.3; production; false | 200 | true | 200 | 200 · deleted=true |
| 15 | db-postgres | 0.6.1 | 24272eb6803a46653d323f83764c18ddf1580dc823733ba89a08e1a00e435b0e | production | lazy | 0 | 200; v0.6.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 16 | redis | 0.6.1 | f5fa0dc7727bde57e81415f38b99f4b8443d077cc5002a42b009b234cbb2fde9 | production | lazy | 0 | 200; v0.6.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 17 | backup | 0.6.0 | a5043d36d951c53f8bbff167cf300fd865793243bc315d955a18f41b743acbe4 | production | lazy | 0 | 200; v0.6.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 18 | firewall | 0.3.2 | 0459006143c8d7d50d09bf22ba5907ba23d2ea61545b2d22db66529fa0d816cc | production | lazy | 0 | 200; v0.3.2; production; false | 200 | true | 200 | 200 · deleted=true |
| 19 | waf | 0.6.0 | 5728a3d8304976cce2bcf90ecaa0547bc16af2166a9d87ee191325a254087e81 | production | lazy | 0 | 200; v0.6.0; production; false | 200 | true | 200 | 200 · deleted=true |
| 20 | container | 0.6.2 | 59f0fd70c3d4661352a3218e15f075098710a428f2296160f3247cc2ccee1d6a | production | lazy | 0 | 200; v0.6.2; production; false | 200 | true | 200 | 200 · deleted=true |
| 21 | app-deploy | 0.4.2 | 9cb53ea2a7fc0d0cbc3ae4b93ba304078bc13d65442e33a1aced26f94899e9f9 | production | lazy | 0 | 200; v0.4.2; production; false | 200 | true | 200 | 200 · deleted=true |
| 22 | terminal | 0.2.2 | 7b9013f42df1428e7779a80fe0d9cdb277d63c06948164f935844293a1430ec2 | production | resident | 0 | 200; v0.2.2; production; false | 200 | true | 200 | 200 · deleted=true |
| 23 | process | 0.3.1 | 31b6b1b86d14f51147253448ca6516db8f6f1c331dff58d1dafb177e8b3f2fd6 | production | lazy | 0 | 200; v0.3.1; production; false | 200 | true | 200 | 200 · deleted=true |
| 24 | discover | 0.3.2 | 6a4614fe44492dcbf3cb9f6c0498730fe28fc1a61b80410f263a041b91b09a27 | production | lazy | 0 | 200; v0.3.2; production; false | 200 | true | 200 | 200 · deleted=true |

> 说明：22 个 lazy 插件 enable 后仍 `state=stopped` 属设计行为（lazy 不拉起，等 invoke 冷启）；`site`、`terminal` 为 resident，enable 后 `state=ready`、disable 后 `state=stopped`。本轮不拉起任何插件业务方法，不把 docker / mysql / nginx 依赖当作安装链路的判定条件。

## 3. 关键命令与退出码（时间线）

| 步骤 | 命令 / 端点 | 退出码 / HTTP |
| --- | --- | --- |
| 批量安装 | `kored install --config <tmp> --package <repo>/dist/<id>-<ver>.tar.gz --sha256 <索引 sha>` ×24（serve 停止状态下执行） | **24×exit 0** |
| 起服 | `kored serve --config <tmp>`（18991） | 进程就绪，`/-/healthz` = **200** |
| 登录 | `POST /api/v1/auth/login`（body 为一次性凭据文件中的账号/口令） | **200**，下发 `kore_session` + `kore_csrf` |
| 列表 | `GET /api/v1/plugins`（带会话 cookie） | **200**，`plugins` 长度 24 |
| 逐仓 enable | `POST /api/v1/plugins/{id}/enable`（cookie + `X-Kore-CSRF` 双提交）×24 | **24×200**；回读 enabled=true |
| 逐仓 disable | `POST /api/v1/plugins/{id}/disable`（同上）×24 | **24×200**；回读 enabled=false |
| 逐仓卸载 | `DELETE /api/v1/plugins/{id}`（同上）×24 | **24×200**，`deleted=true`；24 条响应均 `stopped=true`（卸载前已全部 disable/stopped，字段语义偏差见 P2-4） |
| 幂等验证 | `DELETE /api/v1/plugins/echo`（重复） | **200**，`already_absent=true`，`deleted=false` |
| 卸载后列表 | `GET /api/v1/plugins` | **200**，`{"plugins":[]}`，count=0 |
| 真重启 | 停旧实例（`kill -TERM` 实际 kored PID）→ 18991 端口关闭 → 再 `serve`；`kored status` 核对 `state.db 持有者 pid` = 新 serve PID | 旧实例退出；新实例 `/-/healthz` = **200**，pid 一致 |
| 重启后列表 | `GET /api/v1/plugins` | **200**，count=0（注册记录确实已持久删除，非只在内存） |
| 清理 | 停隔离实例、删 `/tmp/installsmoke`、`/tmp/gocache-installsmoke`、`/tmp/gotmp-installsmoke` | 18991 已关闭；无残留 `installsmoke` 进程 |
| 主实例复核 | `curl 127.0.0.1:8787/-/healthz` | 前 **200** / 后 **200**，PID 3739451 未变 |

> 附带观察：旧实例仍持有 `state.db` 时再起一个 `serve`，第二个进程以 **exit 3** 退出并提示持有者 pid（`store: 状态库已被占用`）。这与 CORE §2.12「serve 常驻持有 bbolt 独占锁，CLI 安装/第二实例争锁退出码 3」一致，属设计行为；运行期安装应走 `POST /api/v1/store/install`。

## 4. 语义核对（与 docs/CORE.md 对照）

| 语义 | 本轮实测 | 判定 |
| --- | --- | --- |
| 安装 ≠ 启用（0.1.5） | CLI 安装后 24 条全部 `desired=disabled`、`enabled=false`；enable 后才 `enabled=true` | 一致 |
| `--package` CLI 仅离线（serve 未启动） | 全部安装在 serve 启动前完成，24×exit 0；serve 运行时第二实例 exit 3 | 一致 |
| lazy 不拉起 | 22 个 lazy enable 后 `state=stopped`（enabled=true），未产生插件进程 | 一致，且符合任务「允许 lazy 不拉起」 |
| resident 槽位 | site、terminal 逐仓 enable/disable 串行，enable 后 `state=ready` | 一致（未压测同时 enabled 的槽位上限，见边界） |
| 卸载语义 | `DELETE /api/v1/plugins/{id}`：200 + `deleted/already_absent/stopped` 三字段；未装 id 回 200 `already_absent=true`（非 404）；但 `stopped` 对"卸载前已 stopped"的插件也返回 true（见 P2-4） | 基本一致，`stopped` 字段有语义偏差 |
| 卸载路径澄清 | CLI `kored uninstall` 是**系统安装卸载链**（systemd unit / `kore-*` 用户 / 变更账本），**不是插件卸载**；插件卸载唯一对外路径是 HTTP `DELETE /api/v1/plugins/{id}` | 本轮插件卸载全走 HTTP（见 P2-1） |
| 卸载原子性 | 24 次删除后 `<id>` 目录全消失、记录全消失；GET /plugins 与真重启双重复核 | 一致（未注入审计失败/中断，见边界） |

## 5. P0 / P1 / P2

| 级别 | 数量 | 条目 |
| --- | --- | --- |
| P0 | 0 | 无。24/24 安装、注册、启停、卸载全部通过，无数据损坏、无主实例影响 |
| P1 | 0 | 无。未发现阻断安装或注册链路的缺陷 |
| P2 | 4 | 见下 |

- **P2-1｜CLI `uninstall` 与插件卸载同名不同义。** `kored uninstall` 清理的是 systemd unit / `kore-*` 用户 / 变更账本（ADR-0023），插件卸载只能走 `DELETE /api/v1/plugins/{id}`。脚本化时极易把两者混为一谈；建议在 `kored help` / 文档里显式区分「插件卸载」与「内核安装卸载」两个动作（当前 CORE §命令行 有定义，但子命令名本身没有区分度）。
- **P2-2｜CLI `--package` 安装必须停 serve，运行期被锁 exit 3。** 属设计行为（bbolt 独占锁）且已文档化，不算缺陷；但脚本若在 serve 运行中批量安装会得到 exit 3，需要按文档改走 `POST /api/v1/store/install`。建议错误输出已足够明确（含持有者 pid），无需改动。
- **P2-3｜卸载后 `state/plugins/.staging/` 保留为空暂存根。** 24 个 `<id>` 目录均已删除，`.staging` 是安装器公共暂存根（非插件目录、不影响 GET /plugins）；若验收口径要求"插件目录零残留"，需另定 `.staging` 的清理策略，本任务不判失败。
- **P2-4｜`DELETE /api/v1/plugins/{id}` 的 `stopped` 字段语义不准。** 本轮 24 条卸载响应全部 `stopped=true`，但卸载前 24 个插件均已 disable（`enabled=false`、`state=stopped`），实际没有"卸载前运行中的进程被停掉"。根因：`internal/core/installer/uninstall.go:152-159` 的 `stop()` 只要注入的 Stop 回调返回 nil 就返回 `true`，不读取"调用前是否在运行"；`supervisor.Manager.Stop`（`internal/core/supervisor/stop.go:27`）对已 stopped 的实例直接返回 nil。影响：仅响应字段可读性（UI/脚本可能误以为发生过停进程），不影响删除与注册记录移除；建议字段改为"Stop 动作已执行"或在调用前取运行态。

环境侧观察（非产品 P 级）：本机以非 root 运行 serve，启动日志 WARN「插件降权未生效（插件与内核同 uid）」。本轮只验证安装与注册链路，未验证 root-action / 降权执行路径。

## 6. 诚实边界（未测项，不得按通过引用）

1. **未测商店下载路径**：`POST /api/v1/store/install`（`download=true` → 索引 `download_url` → https 下载 → sha256 校验）本轮未走；全部使用本地 dist 包 + 显式 `--sha256`。
2. **未测升级路径**：`POST /api/v1/store/update`、同 id 升级重载、`post_upgrade` 待补跑标记、`stale_versions` 清理均未覆盖。
3. **未测负例**：包损坏、sha256 不符、`requires_kore` 不满足、依赖冲突（`depends_on`/`conflicts`）均未构造；本轮 24 包全部合法且 requires_kore 全部被 0.1.13 满足（最严的是 ssh-guard `>=0.1.12 <0.2.0`），因此矩阵「失败根因」列全为 N/A。
4. **未拉起插件业务方法**：docker / mysql / postgres / redis / nginx 等运行时依赖未验证；只判安装与注册链路，不判插件功能可用性。
5. **未测并发/槽位压力**：逐仓 enable→disable 串行，未测 24 仓同时 enabled、resident 上限（2）拒绝、lazy 满槽驱逐等路径。
6. **未测卸载异常路径**：审计写失败 fail-closed、停进程失败、事务回滚、删除中断等故障注入未覆盖。
7. **未测安装形态**：只验证 portable 隔离实例；systemd 安装形态与 `kored uninstall`（unit/用户/账本清理）未执行（避免动宿主）。
8. **主实例复核口径**：8787 的 `GET /api/v1/system/info` 需会话（未登录回 401），本轮用 `/-/healthz` 200 + 进程 PID 不变 + 主配置只读核对（`index_dir` 指向 `kore-plugins/index`）代替；**本轮未改动主实例运行态配置**（`.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 均未写）。
9. **现场已清理**：`/tmp/installsmoke` 与两个 build 缓存目录已删除，无法原地复跑；复现命令与判定标准见 §1/§3。

## 7. 主实例前后复核与清理

| 时点 | 8787 `/-/healthz` | 8787 PID | 隔离 18991 | 主实例运行态配置 |
| --- | --- | --- | --- | --- |
| 开工前 | **200** | 3739451 | 未启动 | 只读核对：`server.addr=127.0.0.1:8787`、`index_dir=<kore-plugins>/index` |
| 收工后 | **200** | 3739451（未变） | 已停止、端口已关闭 | 未写入；无 `installsmoke` 残留进程，`/tmp` 测试目录已删 |

**G-29 声明**：本轮全程使用独立 `--config`，state/run/log 均在 `/tmp`，未改主实例的 `.kore-local.yaml`、`.kore-local-state/`、`.kore-local-run/`、`bin/kored` 及被运行中 kored 持有的任何文件；未回切动作（因为从未切换）。
