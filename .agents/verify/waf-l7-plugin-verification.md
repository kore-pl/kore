# WAF L7 插件后端 P0 独立验收报告（task-28 / G-09）

> 元信息：2026-11-30 19:05–19:30 +08 · 验收者 `verifier-waf-p0`（独立 verifier，非实现者）· 唯一写域 = 本报告。
> 受验对象：`kore-plugin-waf@e9cefa1`（HEAD，16 files changed +1724/-143）；构建基线 `kore@b8d3838`（构建时 HEAD，含 `c8d6df2` ADR-0062 实现）。
> 执行契约：只认命令 + 退出码；集成冒烟起隔离实例（`/tmp` state/run/log、非 8787）；发现问题只报告，不修代码、不改被验仓。
> 验收中 kore HEAD 变为 `50b5ae2`（仅新增 `.agents/verify/integ-sdk.md`，仍含 `c8d6df2`），未重建二进制；插件仓验收后出现他人未提交的 0.7.1 修正（见 §7），均未纳入本报告结论。

## 0. 总评

**PASS（P0 后端功能与失败面成立）/ 发布级 P1 未闭合。**

- `e9cefa1` 的 L7 后端在代码、清单、单测与隔离实例上均成立：四步门顺序正确，三类失败回滚可见且不假成功，`confirm`/参数拒绝不碰宿主，`disable` 在 root 通道可用时幂等，16 条 root action 未超限，`nft-init` 四语句逐字等价。
- **P1（发布阻塞）**：`info.json` / `manifest.json` 的 `requires_kore` 仍是 `>=0.1.1 <0.2.0`。新类目 `nginx.waf.conf.d` 自 `kore@c8d6df2` 才有；`git tag --contains c8d6df2` 为空，当前最新 tag 为 `v0.1.13`。在 `v0.1.13` 构建的 kored 上安装 0.7.0 **exit 2**，报 `file_write.prefix_class="nginx.waf.conf.d" 不在白名单类别内`。因此 `>=0.1.1` 声明覆盖了 0.1.1–0.1.13 这些**实际不兼容**的版本；安装虽 fail-closed，但版本契约是错的，且没有已发布 kore 能满足正确下界。
- **应抬到的最小版本：`>=0.1.14 <0.2.0`**。理由：0.1.14 是 `v0.1.13` 之后第一个可包含 `c8d6df2` 的 kore 版本（当前 `cmd/kored/main.go` 仍为 0.1.13，尚无 tag）；仓库对非破坏性协议扩展按 patch 发版（`CHANGELOG.md` 0.1.12 原文「G-14 非破坏性扩展，patch 不递增主版本」），所以最小候选是 0.1.14。上界保持 `<0.2.0`，与 24 仓既有口径一致；若实际发版号切成 0.2.0，则下界与上界需同步重定。**切 tag / bump kore 版本是 P1 闭合的前置**，不是本插件单方面改一行就能宣称可安装。
- **其余问题均为 P2**：裸 `l7.*` 别名在 HTTP 边界不可达、降级模式下 `l7.disable` 不幂等、marker 门实际查的是文件名子串、nginx 降级 hint 仍写「nft 动作」、SDK 仍钉 v0.1.5 并用本地镜像、旧版 nft 部分状态边界。逐条见 §6。

## 1. 判据表

| # | 判据 | 结果 | 证据（命令 / 读码） |
| --- | --- | --- | --- |
| A1 | `go test -count=1 ./...`（插件仓） | **PASS** | exit 0，6/6 包 `ok`（main / plugincfg / wafop / boundary / e2e / fault） |
| A2 | `go vet ./...`（插件仓） | **PASS** | exit 0，无输出 |
| A3 | `gofmt -l .`（插件仓） | **PASS** | exit 0，无输出 |
| A4 | `go test -race -count=1 ./...`（插件仓） | **PASS** | exit 0，6/6 包 `ok`，无 DATA RACE |
| A5 | `info.json.root_actions ≤ 16` | **PASS** | 16/16；由 14 条旧动作 + 5 条 L7 − 3 条合并净额得到 |
| A6 | 新增声明字段与 ADR-0052/0062 一致 | **PASS** | `waf-conf-write`：`prefix_class=nginx.waf.conf.d` / `mode=0644` / `content_policy=nginx.waf.v1` / `target=/etc/nginx/conf.d/` / `writes_host=true`；`waf-conf-delete`：`file_delete.prefix_class` 同值；`nginx-test|-dump|-reload` 的 argv 与 `pkg/pluginapi/rootpolicy.go:136-143` 五形状一致 |
| A7 | `method_capabilities` 分类正确 | **PASS** | 15 条；`waf.l7.status=system:read`，`waf.l7.enable|disable=system:admin`；`capability_test.go` 声明↔实现双向断言通过 |
| A8 | 父提交 4 条 `nft-init-*` 与合并后 `nft-init` 逐字对比 | **PASS** | 4 条 nft 语句逐字相同，仅以 `;` 串成一次批处理；`timeout_s` 15×4 → 30；私有 netns（nft 1.1.6）同定义重复执行 exit 0，删集合后批处理可补建缺失集合 |
| A9 | `l7.go` 四步门顺序（写 → `-t` → `-T` marker → reload） | **PASS** | `internal/wafop/l7.go:437-500`；`TestL7EnableSequence` 断言调用序列与落盘内容；隔离实例实测 `-t`→`-T`→`-s reload` |
| A10 | 三类失败回滚（`-t` / `-T` marker / reload） | **PASS** | `l7_test.go` 覆盖三类；隔离实例实测前两类（`rolled_back=true`、无 reload、无残留）；reload 失败仅单测覆盖（见 §7 边界） |
| A11 | `confirm` / 参数拒绝不碰宿主 | **PASS** | 单测 7 子例 + 3 子例均 `requireNoCall`；隔离实例缺 confirm=401、`rate=0`=400，nginx 调用日志无新增 |
| A12 | `disable` 幂等 | **PASS（root 通道可用时）** | 单测 `TestL7DisableAbsentIdempotent`；隔离实例 root 容器二次 disable 返回 `already_disabled=true`、零提权动作；降级模式偏差见 P2-2 |
| A13 | 测试非空壳 | **PASS** | 19 个 L7 用例，逐字断言渲染结果、调用顺序、落盘内容、回滚写回/删除、错误 detail；非只断 `err != nil` |
| B1 | 自算 `waf-0.7.0.tar.gz` sha | **PASS** | `sha256sum` = `24b270f13f8990493b71b76b5759af8349f45e2a1f61758ffeff52f281198ef8`（实际 2,965,509 B；`info.json.size_bytes=2,965,511`，差 2 在打包 ±2 契约内） |
| B2 | 从当前 HEAD 构建 kored 到 `/tmp` | **PASS** | `CGO_ENABLED=0 GOWORK=off go build -trimpath -buildvcs=false -ldflags='-s -w' ./cmd/kored` exit 0；动态版用于非 root 实例，静态版用于 Alpine 容器 |
| B3 | HEAD 安装应成功（认识新类目） | **PASS** | `kored install --package ... --sha256 24b270f1…` exit 0，`installed waf 0.7.0` |
| B4 | `l7.status` 无通道 / 无 nginx 不崩溃 | **PASS** | 非 root：HTTP 200，`available=false`、`error_code=E_NEED_ROOT`；root 容器无 nginx：HTTP 200、`E_UNSUPPORTED` |
| B5 | `l7.enable` 无 nginx 可读错误、不假成功 | **PASS** | root 容器无 nginx：HTTP 501 `E_UNSUPPORTED`「未找到 nginx 可执行文件…」；未写文件；非 root：HTTP 403 `E_NEED_ROOT`；均不崩溃 |
| B6 | 再调一次无残留 | **PASS** | 两次调用返回同码；`/etc/nginx/conf.d/kore-waf-cc.conf` 不存在；容器内 conf.d 为空 |
| B7 | 清理并确认 8787 未受影响 | **PASS** | 隔离实例停止、容器删除、`/tmp` 临时目录删净；`curl 127.0.0.1:8787/-/healthz` 前后均 200；18887/18888 已释放 |
| C1 | `requires_kore` 与类目可用版本一致 | **FAIL / P1** | 见 §5.1：0.1.13 安装 exit 2；`c8d6df2` 无 tag；应抬到 `>=0.1.14 <0.2.0` |

## 2. 命令与退出码（本机实跑）

| # | 命令（cwd） | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `cd kore-plugin-waf && GOWORK=off go test -count=1 ./...` | **0** | 6 包全 `ok`（0.005–0.664s） |
| 2 | `GOWORK=off go vet ./...` | **0** | 无输出 |
| 3 | `gofmt -l .` | **0** | 无输出 |
| 4 | `GOWORK=off go test -race -count=1 ./...` | **0** | 6 包全 `ok`（1.02–2.54s），无 DATA RACE |
| 5 | `cd kore/pkg/pluginapi && GOWORK=off go test -count=1 ./...` | **0** | pluginapi + pluginapitest 均 `ok`（0.037s / 0.005s） |
| 6 | `cd kore && CGO_ENABLED=0 GOWORK=off go build -trimpath -buildvcs=false -ldflags='-s -w' -o /tmp/.../kored ./cmd/kored` | **0** | 静态二进制；动态版同命令去 `CGO_ENABLED=0` 也 exit 0 |
| 7 | `kored install --package dist/waf-0.7.0.tar.gz --sha256 24b270f1… --config /tmp/.../config.yaml --state-dir /tmp/.../state` | **0** | `installed waf 0.7.0` |
| 8 | 隔离实例（b8d3838 构建，非 root，`127.0.0.1:18887`） | — | 见 §4.2：install 0 / status 200 / enable 403 / 二次调用同码 |
| 9 | root 一次性容器（Alpine，`127.0.0.1:18888`，无 nginx） | — | 见 §4.3：status 200 `E_UNSUPPORTED` / enable 501 `E_UNSUPPORTED` / 无文件 |
| 10 | root 容器 + 假 nginx（fail-first / 成功 / marker 缺失） | — | 见 §4.4：502 回滚 / 200 成功 / 501 回滚；均无残留 |
| 11 | `v0.1.13` 构建 kored + 同包 install（无 `--sha256`，旧 CLI 不支持） | **2** | `root_actions[11]（id="waf-conf-write"）非法：file_write.prefix_class="nginx.waf.conf.d" 不在白名单类别内（允许：nginx.conf.d/sshd.config.d）` |
| 12 | `git rev-parse HEAD`（插件仓 / 构建时 kore） | **0** | `e9cefa1d10dd03fdd84694b0fa532302978b0803` / `b8d383890890de00c8ad981fbf01c8c1c3c13ad1` |

> 注：`kore` 根 module 对 `./pkg/pluginapi` 返回 `main module ... does not contain package`（嵌套 module），故第 5 行在 `pkg/pluginapi` 目录内执行；这不是代码失败。

## 3. 代码 / 清单核对

### 3.1 root_actions 16/16 与字段形状

`info.json` 当前 16 条：

- nft 11 条：`nft-init`、`nft-mode-observe`、`nft-mode-enforce`、`nft-flush`、`nft-ban4/6`、`nft-unban4/6`、`nft-list`、`nft-add-rule`、`nft-delete-rule`；
- 受控文件 2 条：`waf-conf-write`（`file_write`）、`waf-conf-delete`（`file_delete`）；
- nginx 3 条：`nginx-test` / `nginx-dump` / `nginx-reload`。

`waf-conf-write` 的 `file_write` 与 `pkg/pluginapi/filewrite.go:107` 的 `nginx.waf.conf.d` 类目逐字段一致：`Dir=/etc/nginx/conf.d/`、`Suffix=.conf`、`Mode=0644`、`Owner=root:root`、`PluginNamePrefix=true`、`ContentPolicy=nginx.waf.v1`、`MaxBytes=32 KiB`；声明未写 `max_bytes`（0 = 取类别默认 32 KiB，合法）。`waf-conf-delete` 只声明 `prefix_class`，`target` 逐字等于类别目录，`writes_host=true`；两条均未声明 `irreversible`/静态 `purge_op`，与「内核写前备份 + 运行时账本」一致。`nginx -t/-T/-s reload` 三条 argv 均能在 `rootpolicy.go:136-143` 找到对应形状。

### 3.2 method_capabilities

15 条，新增 3 条：

| 方法 | 能力 | 判定 |
| --- | --- | --- |
| `waf.l7.status` | `system:read` | 只读片段/dump，正确 |
| `waf.l7.enable` | `system:admin` | 写宿主 nginx 配置 + reload，正确 |
| `waf.l7.disable` | `system:admin` | 删宿主片段 + reload，正确 |

`capability_test.go` 做「声明 ⊆ 实现 / 实现 ⊆ 声明 / 条数相等 / 取值 ∈ 6 项特权能力 / info==manifest 版本」五重断言，非空壳。

### 3.3 `nft-init` 合并等价

父提交 `e9cefa1^` 的 4 条动作（`nft-init-table` / `-set4` / `-set6` / `-chain`）与合并后 `nft-init` 的 argv 按 `;` 拆分后逐字比较：4/4 相同（table / banned4 / banned6 / input chain），仅由 4 次执行变为 1 次 nft 批处理；`timeout_s` 由 15×4 变为 30。私有 netns（nft 1.1.6）实测：同定义批处理连续两次 exit 0；删掉 `banned4` 后再跑批处理 exit 0，缺失集合被补建。合并本身不改变规则、集合、阈值、模式逻辑。

### 3.4 四步门、回滚、confirm、disable

- **四步门**：`enableL7` 先 `file_write`，再 `nginx -t`，再 `nginx -T` 查 `kore-waf-cc`，全绿后才 `nginx -s reload`；任一步失败不 reload。
- **三类回滚**：`-t` 失败 → 原来有片段写回原文 / 原来没有受控删除；`-T` 失败或 dump 缺 marker → 同上；reload 失败 → 同上并返回 `E_UPSTREAM`。回滚后再跑一次 `nginx -t`，失败则 `rolled_back=false` 并在 hint 指向 `changes.jsonl` 备份，不谎报回滚成功。
- **confirm / 参数**：`decodeStrict` 拒未知字段；`rate` 缺失/越界、`burst` 越界、`status` 非 429/503 → `E_INVALID`；缺 `confirm` → `E_UNAUTHORIZED`；均在写宿主前返回。
- **disable**：root 通道可用且片段不存在 → `already_disabled=true`、零提权动作；片段存在 → 受控删 → `-t` → reload，失败写回。降级模式（无通道）偏差见 P2-2。
- **测试覆盖**：`l7_test.go` 19 个用例逐项断言调用序列、落盘逐字内容、回滚写回/删除、错误 detail 的 `rolled_back`/`steps`/`hint`；`fakeL7` 是有状态替身（写/删落在 `fakeEnv`），不是只记录调用的空壳。

## 4. 集成冒烟结果

### 4.1 构建与包摘要

| 项 | 值 |
| --- | --- |
| 构建时 kore HEAD | `b8d383890890de00c8ad981fbf01c8c1c3c13ad1`（`v0.1.13-49-gb8d3838`，含 `c8d6df2`） |
| 插件 HEAD | `e9cefa1d10dd03fdd84694b0fa532302978b0803` |
| `sha256sum waf-0.7.0.tar.gz` | `24b270f13f8990493b71b76b5759af8349f45e2a1f61758ffeff52f281198ef8` |
| 实际字节 / 声明 | 2,965,509 / 2,965,511（差 2，打包契约 ±2 内） |
| 静态 kored 构建 | exit 0，`kored 0.1.13 / 协议 kore.plugin.v1` |

### 4.2 非 root 隔离实例（18887）

- 配置/state/run/log 全落 `/tmp/kore-waf-verify`，未被主实例 8787 读取；`kored serve` 日志 `kore ready version=0.1.13 ... addr=127.0.0.1:18887`。
- `POST /api/v1/auth/login` → 200；`POST /api/v1/plugins/waf/enable` → 200（`state=ready`）。
- `POST /api/v1/invoke/waf/waf.l7.status` → **200**：`available=false`、`fragment.exists=false`、`error_code=E_NEED_ROOT`、`hint` 说明缺 root-action 通道（未崩溃）。
- `POST /api/v1/invoke/waf/waf.l7.enable {"rate":10,"confirm":true}` → **403 `E_NEED_ROOT`**，message 可读；二次调用同码；`/etc/nginx/conf.d/kore-waf-cc.conf` 不存在。
- `POST /api/v1/invoke/waf/waf.l7.disable {"confirm":true}` → 403 `E_NEED_ROOT`（降级模式不幂等，见 P2-2）。
- `POST /api/v1/invoke/waf/l7.status`（裸 `l7.*`）→ **400 `E_INVALID`**「方法 l7.status 的域与插件 waf 不一致」；正确形式是 `waf.l7.status`（见 P2-1）。
- 停止进程后 `pgrep` 无残留，端口 18887 释放；8787 `/-/healthz` 前后均 200。

### 4.3 root 一次性容器（18888，无 nginx）

为避免宿主 `/etc` 写入，root 通道验证放在一次性 Alpine 容器（`--network host`、仅挂载 `/tmp` 验证目录），容器内 `/etc/nginx/conf.d` 与宿主隔离：

- `l7.status` → 200：`available=false`、`error_code=E_UNSUPPORTED`、`hint=未找到 nginx 可执行文件（例：Debian/Ubuntu 执行 apt install nginx）`。
- `l7.enable {"rate":10,"confirm":true}` → **501 `E_UNSUPPORTED`**，message 同 hint；容器内 `/etc/nginx/conf.d` 为空，未写文件；随后的 `l7.status` 仍为 200 `E_UNSUPPORTED`，无残留。
- 与任务卡「无 nginx 应走回滚」的差异：代码在 `checkL7Channel` 的 `LookPath("nginx")` 处**写前**失败，不产生片段，因此没有「写后回滚」；这比写后回滚更安全。写后回滚由 4.4 的假 nginx 场景覆盖。

### 4.4 root 容器 + 假 nginx：回滚与成功链路

假 `nginx` 只实现 `-t` / `-T` / `-s reload`，并把调用写到 `/tmp/nginx-calls.log`；`-T` 输出当前片段（用于 marker 门）。容器内受控写账本 `changes.jsonl` 记录 `waf-conf-write`/`waf-conf-delete` 及 `purge_op` 备份路径。

| 场景 | 结果 | 关键证据 |
| --- | --- | --- |
| 首次 `-t` 失败 | **502 `E_UPSTREAM`** | `detail.rolled_back=true`；steps：删除新片段 + 回滚后 `-t` 通过；文件不存在；调用日志 `-T`（status 前）/ `-t`（失败）/ `-t`（回滚确认）/ `-T`（status 后），**无 `-s reload`** |
| `-T` dump 缺 marker | **501 `E_UNSUPPORTED`** | `detail.rolled_back=true`；steps：删除 + 回滚 `-t` 通过；文件不存在；无 reload |
| 成功启用 | **200** | `applied=true/verified=true/enabled=true`；文件 211 B、sha256 `1d8181573a32cb2df1ccd9d301e3f124b608be2345b285cfef4b51b40af0fa26`、`marker_present=true`、`rate=10/burst=20/status=429`；steps：write → `-t` → `-T` → reload；调用日志 `-t`、`-T`、`-s reload` |
| 启用后 status | **200** | `fragment.exists=true`、`dump.contains_marker=true`、`enabled=true` |
| 关闭 | **200** | `applied=true/verified=true/enabled=false`；steps：delete → `-t` → reload；文件不存在 |
| 二次关闭 | **200** | `already_disabled=true`、`steps=[]`、零提权调用（日志无新增） |
| 缺 confirm / `rate=0` | **401 / 400** | 分别为 `E_UNAUTHORIZED` / `E_INVALID`；调用日志无新增，未碰宿主 |

成功启用落盘片段（逐字 211 B）：

```nginx
# kore-waf-cc v1 - generated by kore-plugin-waf (nginx.waf.v1); do not edit
limit_req_zone $binary_remote_addr zone=kore_waf_cc:10m rate=10r/s;
limit_req zone=kore_waf_cc burst=20 nodelay;
limit_req_status 429;
```

### 4.5 清理与主实例

- 容器 `kore-waf-root-verify` 已删除；root 写入的 `/tmp` 子目录经一次性容器清理；宿主 `/etc/nginx/conf.d/kore-waf-cc.conf` 始终不存在。
- 18887/18888/18886 均释放；无 `kored` 残留进程；`8787/-/healthz` 前后均 200。全程未写 `.kore-local-*` / `bin/kored` / 主实例 state。

### 4.6 0.1.13 安装反证（P1 直接证据）

用 `git archive v0.1.13` 的一次性副本（补 `web/dist` 以通过 embed）构建 `kored 0.1.13`，在独立 `/tmp` state 上安装同一 0.7.0 包：

```
安装失败: installer: 包校验失败: info.json 校验失败：E_INVALID: root_actions[11]（id="waf-conf-write"）非法：
file_write.prefix_class="nginx.waf.conf.d" 不在白名单类别内（允许：nginx.conf.d/sshd.config.d）
INSTALL_ON_0.1.13_EXIT=2
```

结论：`requires_kore >=0.1.1` 的声明与事实不符；0.1.13 不认新类目。安装是 fail-closed（没有写入宿主），但版本契约错误仍是 P1。

## 5. P0–P2

### 5.1 P1（发布阻塞）

**P1-1 `requires_kore` 下界错误：`>=0.1.1 <0.2.0` → 应改为 `>=0.1.14 <0.2.0`。**

- 事实：`e9cefa1` 的 `info.json:31` / `manifest.json` 声明 `>=0.1.1 <0.2.0`；新类目 `nginx.waf.conf.d` 由 `kore@c8d6df2` 才加入（`pkg/pluginapi/filewrite.go:107`），`git tag --contains c8d6df2` 为空，`git describe c8d6df2` = `v0.1.13-39-gc8d6df2`，HEAD 的 `cmd/kored/main.go:17` 为 `0.1.13`（工作区未提交 bump 见 §6#7）。
- 反证：0.1.13 安装 exit 2（§4.6）。
- 最小版本：**0.1.14**。它是 `v0.1.13` 之后第一个可包含 `c8d6df2` 的版本；仓库对非破坏性扩展按 patch 发版（`CHANGELOG.md` 0.1.12 原文）。**必须先 bump kore 版本到 0.1.14 并切出含 `c8d6df2` 的 tag，再抬插件下界**；在 tag 切出前，任何 `>=0.1.14` 的声明都无法在已发布 kore 上安装，任何 `>=0.1.1` 的声明都会把 0.1.1–0.1.13 误标为兼容。
- 上界：保持 `<0.2.0`（与 24 仓既有口径一致）；若实际发版切 0.2.0，则按新版本重定上下界。

### 5.2 P2（不阻塞 P0 验收，但应修/记录）

| # | 问题 | 证据 | 影响 / 建议 |
| --- | --- | --- | --- |
| P2-1 | 裸 `l7.*` 别名在 HTTP 边界不可达 | `POST /api/v1/invoke/waf/l7.status` → 400 `E_INVALID`「方法 l7.status 的域与插件 waf 不一致」；`waf.l7.status` → 200。内核 `internal/core/httpapi/handlers_invoke.go:74-84` 在 `validateMethod` 要求方法域 == 插件 id；插件 `internal/wafop/call.go:73-116` 的 `Call`/`businessVerb` 只在进程内接受裸名 | 实现报告 §1 与 `TestL7MethodAliases` 声称两种形式都可用，但 HTTP 层只有 `waf.l7.*`；任何按报告写 `invoke('l7.status')` 的调用方会 400。建议要么删除裸名声明/测试，要么先在内核协议层决定是否允许「目标插件 id + 裸多段方法」；本卡不应在插件侧「修」成绕过内核校验 |
| P2-2 | 降级模式下 `l7.disable` 不幂等 | `internal/wafop/l7.go:512-528`：`checkL7Confirm` 后先 `checkL7Channel(true)`，再 `disableL7()`；非 root 实例无通道时，即使片段本不存在也返回 403 `E_NEED_ROOT`，而非 `already_disabled=true`。单测 `TestL7DisableAbsentIdempotent` 注入了 fake 通道，未覆盖此分支 | 与设计的「片段本不存在时幂等成功、不执行任何提权动作」不一致；root 通道可用时行为正确（§4.4）。建议把「读片段/判断不存在」放到通道检查之前（仍需 confirm），或明确披露「无通道时 disable 不承诺幂等」 |
| P2-3 | marker 门实际查文件名子串 | `l7.go:329` / `:478` 用 `strings.Contains(stdout, "kore-waf-cc")`，不是唯一 marker `# kore-waf-cc v1`；`L7DumpStatus.ContainsMarker` 字段名与实现不完全一致。单测 dump 里同时含 marker，未区分 | 真实 `nginx -T` 会输出包含文件名的 header，所以「被 include」仍能证明；但 ADR-0062 §3.3 要求「header + 唯一 marker」，建议两串都查（先查文件名 header，再查 marker），避免同名/注释文本造成的理论假阳性 |
| P2-4 | nginx 降级 hint 仍写「nft 动作」 | `internal/wafop/toggle.go:116-121` 的 `rootActionHint("nginx")` 生成「…由内核经 ADR-0018 的 root-action 通道执行 nft 动作（当前：nginx）」 | 非 root 的 `l7.status`/`l7.enable` 返回文案自相矛盾；建议 hint 参数化动作名词（nft / nginx / 文件写），或为 L7 单独写 hint |
| P2-5 | SDK 仍钉 v0.1.5 + 本地镜像字段 | `go.mod` `pluginapi v0.1.5`；`rootactions_schema_test.go` 用 `localFileWrite/localFileDelete` 镜像，`l7.go` 用字符串字面量 `nginx.waf.v1`/`nginx.waf.conf.d`；实现报告 §7#4 已披露 | 可维护性风险：SDK 新常量/形状变化时本地镜像可能漂移；等 `pkg/pluginapi/v0.5.0`（或实际含 ADR-0062 的 tag）发布后升级并删镜像。不阻塞本卡，但发布链需记一笔 |
| P2-6 | 旧版 nft 部分状态边界（合并批处理） | `nft.go:217-244` 对 `File exists` 容忍后只回读 `state.Present`（表存在），不校验 sets/chain 是否齐备；nft 1.1.6 私有 netns 实测同定义幂等且能补建缺失集合，旧版若在第一条 `add table` 就报 `File exists` 并中止整批，则缺失对象不会被补建，后续 `flush/apply` 会显式报错 | 实现报告 §7#5 已披露；当前环境 nft 1.1.6 不触发。建议 `Ensure` 的回读至少确认 `banned4/banned6/input` 三件套，或在旧版 nft 上回退为逐条执行；不在 P0 阻断 |

### 5.3 P0

无。未发现「安装假成功、写坏宿主、静默跳过校验、回滚谎报成功」的 P0 级问题。

## 6. 诚实边界

1. **假 nginx 不是真 nginx**：§4.4 验证的是控制面（写/删/`-t`/`-T`/reload 的编排与回滚），不是真实 nginx 的语法/限流行为；真实 `limit_req` 的 503/429 计数需要真实 nginx 站点，本卡未做（设计 §4.1 的 P0-4 属站点/VM 验收）。
2. **root 容器不是宿主 systemd**：Alpine 一次性容器内 root 直接 exec，与宿主 systemd unit 的降权/资源限额不同；容器内 `/etc/nginx/conf.d` 与宿主隔离，结论不外推到「宿主已安装并 include conf.d」的真实站点。
3. **非 root 实例的首道门是 `E_NEED_ROOT`**：非 root 模式没有 root-action 通道，`l7.enable` 不会走到 `LookPath("nginx")`；§4.3 的 `E_UNSUPPORTED` 是在 root 容器无 nginx 下取得的。两者都是 fail-closed，但不要把非 root 的 403 当成「无 nginx」分支。
4. **reload 失败回滚仅单测**：`TestL7EnableReloadFailureRollsBack` / `TestL7DisableReloadFailureRollsBack` 覆盖；隔离实例的假 nginx 成功路径未制造 reload 失败（避免把「失败注入」误当成产品行为）。`-t` 失败与 marker 缺失两类有端到端证据。
5. **未做真实 host 写入**：全程未写宿主 `/etc/nginx`、未改 `.kore-local-*`、未碰主实例 8787 的运行态；8787 仅只读 healthz。root 验证在一次性容器内完成。
6. **未做商店/索引链**：未改 `kore-plugins/index`、未重签、未做 store 安装；§4.2 是 CLI 本地包安装。索引同步与重签属 G-15/G-17/G-18 变更集，不在本卡。
7. **验收期间工作区漂移**：验收开始插件仓干净；结束时出现他人未提交的 `CHANGELOG.md` / `info.json` / `manifest.json` 0.7.1 修正（`requires_kore >=0.1.14 <0.5.0`），kore 工作区也出现未提交的 0.1.14 版本 bump（`cmd/kored/main.go` / `Makefile` / `CHANGELOG.md`）。**这些都不属于 `e9cefa1` / `b8d3838`，未纳入本报告结论，也未提交**。其中 `<0.5.0` 上界与 24 仓既有 `<0.2.0` 口径是否一致，留给 lead 复核；P1 的「最小下界 0.1.14」与工作区修正方向一致，但「已修复」需以实际 commit + tag + 重打 dist 为准。
8. **测试与命令只跑一次**：按任务卡要求每个门禁各跑一次；未重复跑、未为刷证据追加随机/重复测试。

## 7. 结论

`e9cefa1` 的 L7 后端 P0 在代码、清单、单测和隔离实例上成立：四步门、三类回滚、confirm/参数拒绝、root 通道可用时的 disable 幂等均有实证，16 条 root action 与 `nft-init` 合并等价也成立。**唯一发布阻塞是 P1：`requires_kore >=0.1.1` 覆盖了不认新类目的 0.1.1–0.1.13；应改为 `>=0.1.14 <0.2.0`，并先切出含 `c8d6df2` 的 kore 0.1.14 tag。** 其余 P2 建议按 §5.2 处理；P1 闭合前不建议把 0.7.0 标为「可在已发布 kore 上安装」。

---

*报告自身提交 sha 由提交后的回报给出（不写入正文以避免自指）。签名：`[agent:verifier-waf-p0]`。*
