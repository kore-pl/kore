# WAF P1 设计验收报告（task-42 / ADR-0068 proposed）

> owner：`waf-p1-design`（architect）· 时间：2026-11-30 20:18–20:40 +08
> 工作区：`/home/pt/Work/GolandProjects/kore-pl/kore`；写域仅 `docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md`、本文件、`kore-plugin-waf/docs/DESIGN-L7-P1.md`（可选）。
> 依据：ADR-0062（P0 类目/`nginx.waf.v1`/三道门）、ADR-0028（受控写）、ADR-0052（`-t` 不是安全门）、ADR-0023（零侵入）、`kore-plugin-waf/docs/DESIGN-L7-CC.md` §4.2、`.agents/verify/waf-l7-e2e.md`、`pkg/pluginapi/nginxwaf.go`、`pkg/pluginapi/nginxconf.go`、`pkg/pluginapi/filewrite.go`、`kore-plugin-site/render.go` / `info.json`。
> 边界：本卡**只设计不实现**；不改代码、不改类目、不改 site、不碰运行态。所有 nginx 语义结论来自 2026-11-30 一次性 `nginx:alpine`（1.31.9）容器实测（§4），容器用后即删。

## 0. 结论（先给结果）

| 项 | 结论 |
| --- | --- |
| 推荐方案 | **A**：`nginx.waf.v2`（http 声明面，只允许受限 `map`）+ `nginx.waf.server.v1`（server 执行面，`valid_referers` + `if/return`）+ `nginx.vhost.v2`（site：`v1` + 唯一固定 include）；执行面用 `.inc` 后缀避开 conf.d 的 http 自动 include |
| ADR 状态 | **proposed**——A 依赖 lead 裁决 site 契约（新增 `nginx.vhost.v2` 类目/策略 + site 渲染固定 include + 升级重渲染） |
| 三条规则可表达性 | UA 黑名单 / 目录扫描 / 防盗链全部可表达；攻击者字符串只进 `map`，`if` 只测 `0/1`，`return` 只带字面状态码 |
| 关键安全结论 | ① `map`/`if`/`return`/`valid_referers` 不产生 root 进程 I/O / 代码执行 / SHM / 进程控制副作用；② K-RE 语法下灾难性回溯不可构造；③ 没有 `rewrite`/`set`/`return <URL>`，UA/Referer 注入 return 的路径结构上不存在；④ **新发现**：nginx 接受重复 `map` 变量且后者覆盖前者，必须加 dump 唯一性门；⑤ P1 只覆盖 site 管理的 vhost（覆盖盲区已披露） |
| 被否项 | 扩 `nginx.waf.v1`（B）、只做 nft（C 作为主案）、新目录（内核无 mkdir）、改 `nginx.vhost.v1`、site 渲染规则（C4）、`geo`、`if` 内联正则、`if` 体内 `rewrite`、`map.include/hostnames/volatile`、`valid_referers ~`、任何 IP allowlist 旁路 |
| 设计期证据 | 16 个 nginx 语义用例全部实测（§4）；三份文档落盘；无代码改动 |
| 未验证 | 插件/内核实现、真机 systemd/多 vhost/HTTP2/TLS、P1 产品 E2E（属 P1-V1） |

## 1. 设计摘要

### 1.1 两层结构（为什么不是一个策略）

P1 三条规则的最小 nginx 表达都落在 **server 上下文**（`if` / `valid_referers`），而 conf.d 在标准布局只被 include 在 **http** 上下文。实测：`if` / `valid_referers` 放 http → `nginx -t` exit 1（`§4 T2/T3`）。因此：

| 层 | 策略 | 文件 | 上下文 | 内容 |
| --- | --- | --- | --- | --- |
| 声明面 | `nginx.waf.v2` | `kore-waf-p1-maps.conf` | http（conf.d `*.conf`） | ≤4 个 `map`，把 UA / Referer / request_uri 折叠成 `$kore_waf_*` 的 `0/1` |
| 执行面 | `nginx.waf.server.v1` | `kore-waf-p1-server.inc` | server（site 每 server include） | `valid_referers` + `if ($布尔) { return 403\|444; }` |
| site 契约 | `nginx.vhost.v2` | `kore-site-<domain>.conf` | server 结构 | `v1` + 唯一固定 include 行 |

### 1.2 关键决策

1. **`.inc` 放 conf.d**：conf.d 的 http include 是 `*.conf`，不匹配 `.inc`（T15），所以执行面不会被 http 解析；同时不新增宿主路径、不需要 mkdir（内核 filewrite 无 mkdir）。
2. **site 必须换策略版本**：site 的 vhost 走内核 `file_write` + `nginx.vhost.v1`，而 v1 无条件拒 `include`（`pkg/pluginapi/nginxconf.go:96`）。推荐新增 `nginx.vhost.v2`（v1 + 唯一固定 include），不原地放宽 v1（与「扩 v1」被否同构）。
3. **`if` 只测布尔**：所有匹配进 `map`；`if` 条件只允许 `$kore_waf_*` 或 `$invalid_referer`；体只允许 `return 403|444`。
4. **四道门**：内容门 → `nginx -t` → `nginx -T`（双 marker + map 唯一性 + 覆盖度）→ reload；任一失败回滚且不 reload。
5. **结果字段拆分**：`reverted` / `config_valid` / `verified`，修掉 P0 E2E 的 P2-2/P2-3 语义混淆。

## 2. 威胁分析

| # | 威胁 | 入口 | 影响 | 控制 | 残余 |
| --- | --- | --- | --- | --- | --- |
| T1 | 配置注入（UA / Referer 进入指令） | 请求头 → 若进入 `return`/`rewrite` 参数 | 开放重定向、响应拆分、规则被改写 | 配置是静态文本；匹配只进 `map`；`if` 只测布尔；`return` 只带字面状态码；无 `rewrite`/`set`/`return <URL>` | 无（结构消除） |
| T2 | 正则 DoS（灾难性回溯） | `map` pattern | worker CPU 打满、请求堆积 | K-RE 禁止反向引用/前后瞻/交替/字符类/嵌套量词，至多一个 `.*`，线性时间；≤128 条、无锚定 ≤8、≤128B；输入 ≤8 KiB | 满配 + 高 RPS 有可测 CPU 成本（有界，非零） |
| T3 | 重复 `map` 变量覆盖（**新发现**） | 另一个 conf.d 文件定义同名 `$kore_waf_*` | 规则静默失效（`-t` exit 0） | 第 3 道门的 dump 唯一性检查：每个变量定义必须恰好 1 次；失败回滚 | 需要 `nginx -T` 可用（已由既有 root action 提供） |
| T4 | 写了但没生效 | site 未升级 / include 被移走 / 非标准布局 | 用户以为已防护 | 第 3 道门：`.inc` marker ≥1；缺失 → `E_UNSUPPORTED` + 回滚 | 非 site 管理的 server 不在覆盖内（已披露） |
| T5 | 部分生效 | site 只重渲染部分 vhost | 部分站点无防护但不报错 | 第 3 道门覆盖度：`.inc` dump 段数 == site vhost 的 `server {` 块数；不等 → `E_CONFLICT` + 回滚 | 手写 vhost 不计入（已披露） |
| T6 | root 进程副作用 | `map`/`if`/`return`/`valid_referers` | 若含文件/代码/SHM 面 → 提权/持久化 | 逐机制论证（ADR-0068 §4.1）：四者都不触发文件、dlopen、socket、身份、SHM；`include`/`access_log`/`load_module`/`lua_*`/`js_*`/`dav_*` 全拒 | 配置期内存有界（≤~20 KiB 级） |
| T7 | Host 头绕过 | 伪造 `Host` | 关掉按域规则 | 规则不以 `$host` 为键，全站生效；Host 伪造不能选择规则 | 默认 server 若不在 site 管理内则无规则（覆盖盲区） |
| T8 | 误伤（ACME / 健康检查 / 合法 UA） | 全站 server 级 `return` 先于 location | 证书签发失败、监控误报 | 默认规则集不含 ACME 路径；UI 明示全站语义 + 一键关闭；文档写排障 | ACME 路径无法按 location 豁免（server 级 if 不可撤销） |
| T9 | 两文件半写 / 崩溃 | 写声明后进程退出 | 执行面缺失或变量未定义 | 先写声明（惰性）后写执行；status 报 `pair=incomplete`；disable 逆序删除；`-t` 兜底 | 崩溃窗口内的部分状态需一次 status/apply 收敛 |
| T10 | 回滚失败 | 备份/恢复失败 | 宿主配置残留 | 内核写前备份 + `changes.jsonl`；恢复失败 → `reverted=false` + 指向账本；不 reload | 备份目录被外部篡改（属宿主管理员面） |
| T11 | 提权链 | 插件直接写 `/etc` | 越过内核 | 仍走 kernel `file_write`（root broker + 审计 + 属主复核）；不新增 root 命令形状 | 无 |
| T12 | 审计缺失 | 写入无记录 | 无法追溯/回滚 | 审计 fail-closed；只存哈希不存正文（ADR-0028 §4） | 无 |

## 3. 验收清单

### 3.1 本卡（设计交付）验收

- [x] ADR-0068 落盘，状态 `proposed`，含三候选对比、被否项、复审条件、安全论证逐条、四道门、回滚、测试/fuzz 计划、承重认证。
- [x] 引用的 nginx 语义均有实测（§4），无「记忆当判据」。
- [x] 明确 `DESIGN-L7-CC §4.2` 的成本漏算（site 也受 `nginx.vhost.v1` 约束），并给替代形态（`nginx.vhost.v2`）。
- [x] 不给万能 allowlist：无 `allow`/`deny`/`satisfy`、无 IP 旁路、无「命中即放行」。
- [x] `git status` 只含本卡三个文件（不含他人未完成改动）；不改代码。

### 3.2 实现卡验收（P1-K1/K2/S1/W1/V1，供后续卡直接引用）

| # | 检查 | 命令 / 判据 | 期望 |
| --- | --- | --- | --- |
| A1 | 策略单测覆盖 | `go test ./pkg/pluginapi/ -run 'NginxWAFV2\|NginxWAFServer\|NginxVHostV2' -count=1` | `ok`；附录 A/B 每个编号至少 1 用例 |
| A2 | fuzz 不 panic | `go test ./pkg/pluginapi/ -fuzz=FuzzValidateNginxWAFV2Decl -fuzztime=60s` | 无 panic、无 crash 语料 |
| A3 | 差分（容器） | accepted 语料逐个 `nginx -t`（`nginx:alpine`） | 全部 exit 0 |
| A4 | 启用 | `waf.p1.enable`（UA=sqlmap、扫描=/.git/、防盗链=白名单域） | `applied/verified/enabled=true`；`nginx -t` 0；`-T` 双 marker |
| A5 | UA 真生效 | `curl -A 'sqlmap/1.7'` / 正常 UA | 403 / 200 |
| A6 | 扫描真生效 | `curl http://<site>/.git/config` | 444（空回复） |
| A7 | 防盗链真生效 | 恶意 Referer / 无 Referer / 白名单 Referer | 403 / 200 / 200 |
| A8 | 关闭 | `waf.p1.disable` | 两文件删除；`-t` 0；`-T` marker 0；排空后请求恢复 |
| A9 | 门 2 负例 | 注入坏 conf.d 文件后 enable | `E_UPSTREAM`；两文件回滚；`config_valid=false` 如实报告；不 reload |
| A10 | 门 3 负例（未生效） | 移除 site include 后 enable | `E_UNSUPPORTED`；回滚；提示升级 site |
| A11 | 门 3 负例（覆盖） | 只重渲染部分 vhost / 另一 conf.d 重复 map 变量 | `E_CONFLICT`；回滚；不 reload |
| A12 | status 一致性 | 半写状态 / 两文件不一致 | `pair=incomplete` / `config_invalid=true`，且 `enabled=false` |
| A13 | 审计 | `changes.jsonl` | 每次 apply 有两条写记录；disable 有两条删记录；无正文 |
| A14 | 零侵入 | 宿主 `/etc` 只多三个类目允许的片段；无新路径/用户/unit | `make zero-intrusion-check` 通过（实现卡跑） |
| A15 | 前端 | 表单/空状态/错误文案（G-33 A3、A5） | 文案 ≥8 字含「请/应/需/例/如」；全站语义/ACME 警告可见 |

## 4. 实测证据摘要（2026-11-30，一次性容器）

> 镜像 `nginx:alpine`（1.31.9）；`docker run --rm`；不映射端口、不装宿主 nginx、不改宿主 `/etc`。下表是设计期承重事实，不是实现验收。

| # | 用例 | 结果 |
| --- | --- | --- |
| T1 | `map`(http) + `if`/`valid_referers`(server) + server 内 glob include | `-t` exit 0；正常 200 / sqlmap 403 / `/.git/config` 444 / 恶意 Referer 403 / 无 Referer 200 / 白名单 Referer 200 |
| T2 | `if` 放 http | exit 1 `[emerg] "if" directive is not allowed here` |
| T3 | `valid_referers` 放 http | exit 1 `[emerg] "valid_referers" directive is not allowed here` |
| T4 | glob 零匹配 / 目录不存在 | 均 exit 0 |
| T5 | 移除 include 后 `-t` / `-T` | `-t` 0；dump marker 0 |
| T6 | `map` 内 `include` | exit 0（nginx 接受 → 必须拒） |
| T7 | `map` 的 `hostnames` / `volatile` | exit 0（接受 → 必须拒） |
| T8 | `geo` 的 `include` / `proxy` | exit 0（接受 → 必须整体拒 geo） |
| T9 | `valid_referers ~regex` | exit 0（接受 → 必须拒） |
| T10 | `if ($http_user_agent ~* ...)` | exit 0（接受 → 必须拒） |
| T11 | `if` 体内 `rewrite` | exit 0（接受 → 必须拒） |
| T12 | 两个文件定义同一 `$kore_waf_dup` | `-t` 0；dump 2 条定义；运行时后定义生效（sqlmap 200）→ **必须加唯一性门** |
| T13 | `return 444` | curl exit 52 / code 000 |
| T14 | `~*` 大小写 / 子串 / `0` 与空串布尔 | `SQLMap/1.7` 403；带空格 UA 的 `Nikto` 子串 403；`0`/空串 false |
| T15 | `.inc` 放 conf.d + server 内 `kore-waf-*.inc` glob | 无 `.inc` 时 `-t` 0；有 `.inc` 时 UA 403；第二个 `.inc` 的 `if` 不被 http 解析（`-t` 仍 0）；dump 同时含两文件 |

**容器清理**：`--rm` 自动销毁；宿主无残留容器、无 `/etc/nginx` 改动、无宿主 nginx 安装。

## 5. 诚实边界（本报告不覆盖什么）

1. **单容器单 server 单 IP**：未测多 vhost、HTTP/2、TLS、`force_https` 双 server 块、非标准 include 布局。
2. **未实现**：三个策略、三个类目、site 渲染、waf 两文件流程、前端、门控代码全部是设计，未写一行。
3. **未在真机验证**：systemd/cgroup/降权路径、宿主 `/etc/nginx` 布局、`nginx -s reload` 的权限差异未在本轮验证（P0 E2E 已覆盖部分，但 P1 的执行面是 server 级，需 P1-V1 复验）。
4. **未做压测**：满配 pattern 的每请求成本只有数学上界（≤64 KiB 字节扫描），没有实测 P50/P99。
5. **site 契约未裁决**：本 ADR 是 proposed；若 lead 否掉 `nginx.vhost.v2`，P1 不交付（降级为只保留 P0 CC + nft）。

## 6. G-29 / 收尾声明

- **本轮是否改动主实例运行态配置：否。** 未执行任何指向 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored` 的写操作；未启动/停止主实例；未改宿主 nginx 配置。
- 本轮只新增三个文档：`docs/DECISIONS/0068-nginx-waf-v2-p1-rules.md`、本文件、`kore-plugin-waf/docs/DESIGN-L7-P1.md`（可选）。不改代码。
- 提交：精确 `git add` 三个文件 → `git commit -- <三个路径>`，首行 `[agent:waf-p1-design]`；不 push、不 amend、不 `git add .`。
