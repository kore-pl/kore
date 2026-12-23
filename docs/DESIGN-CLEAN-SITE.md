> 状态: draft · 归属: sitedesign（task-378 doc-first）· 更新: 2026-11-29 · 里程碑: M5
> 定位: 干净机器建站闭环方案（round51 上手 P2-4 + round59 竞品一手）。doc-first：只做实证与方案，不改代码、不落实现、不联网业务、不碰运行实例。
> 边界: 不替 lead 拍板 ADR 级取舍；代码结论带 `file:line`，竞品结论只引 round59 一手实测，推断逐条标注（§6）。写域仅本文。

# DESIGN-CLEAN-SITE — 干净机器建站闭环

## 0. 一句话结论

1. **现状不是"干净机器完全不能建站"，而是三族坏路径（§1.2 拆成 A–E 五条）**：①有 root、无 nginx → `nginx_mode` 自动降级为 `off`，配置写得进去、`site.create` 仍返回 `applied=true`，即**静默成功但没有人服务**；②非 root 隔离实例 → 写 `/etc/nginx/conf.d` 撞宿主残留 vhost，直接 `E_CONFLICT`；③root 服务但 `/etc/nginx/conf.d` 不存在/只读 → 内核受控写拒绝，回 `E_INVALID`/`E_INTERNAL` 原文。
2. **竞品的"开箱可用"来自产品代装整套栈**（BT `:lnmp` 镜像自带 nginx+mysql，1Panel 应用商店装 OpenResty+MySQL），不是"用户先装、面板再来接"。这条路线与 [VISION.md](./VISION.md) §5.2#4（不服务"要求开箱即用、不接受动手配置的人"）和裁决 37（内核与插件都不捆绑任何 web server 二进制）正面冲突，**不能照抄**。
3. 因此 kore 的对标目标是**可工作闭环**：干净机器上不静默失败、给出可执行下一步、用户愿意时 1–2 步接上 nginx（宿主或已有容器）。"面板代装全套"属产品级取舍，须 lead/用户裁决，不进默认路径。
4. **默认站点根口径已裁决**（2026-12-01，[ADR-0069](./DECISIONS/0069-site-default-root-var-www.md)）：未显式传 `root` 时回归 `/var/www/<domain>`，与内核 `nginx.vhost.v2` 的 `SiteRootPrefixes` 同源；`KORE_PLUGIN_DATA` 仅作一次性提示，零侵入默认根待单独策略评审，不在 P1 落地。

## 1. 现状实证（①）

### 1.1 默认值与前端默认根

| 事实 | 代码证据 | 含义 |
| --- | --- | --- |
| 宿主 vhost 目录默认 `/etc/nginx/conf.d` | [sites.go](../../kore-plugin-site/sites.go) `:155-156`；配置覆盖 `settings.go:33`（`defaultHostConfDir = defaultVHostDir`） | 默认写宿主目录 |
| 站点根默认模板 `/var/www/%s` | `sites.go:159-160` | 仅在未注入 `KORE_PLUGIN_DATA` 时使用 |
| nginx 模式默认 `auto` | [settings.go](../../kore-plugin-site/settings.go) `:30`（`defaultNginxMode = nginxModeAuto`） | 探测落空才退 `off` |
| 零侵入后端默认根实际是 `<data>/sites/<domain>` | [roots.go](../../kore-plugin-site/roots.go) `:19-31`（`KORE_PLUGIN_DATA` → `<plugin-data>/sites/<domain>`），未注入才回退 `/var/www/%s` 并打 WARN | 后端已支持零侵入默认 |
| **建站向导却写死 `/var/www`** | [网站编辑视图](../web/src/views/sites/Editor.tsx) `:20`（`autoRoot = '/var/www/'+domain`）、`:73`（`rootBase:'/var/www'`）、`:211-220` 总是显式提交 `root` | 前端把后端零侵入默认**覆盖掉了** |
| 无 nginx 时 UI 已有提示条 | [网站视图](../web/src/views/sites/index.tsx) `:415-432`（`paintNginxNotice`，commit `805bf31` 加入）；round51 报告 `:229` 已记录该提示 | 现状"部分已改善"，但只是建议文案 |

> **2026-12-01 订正**：上表是 2026-11-29 的实证快照；默认根已由 [ADR-0069](./DECISIONS/0069-site-default-root-var-www.md) 裁决回归 `/var/www/<domain>`（site 0.10.1），「零侵入后端默认根」不再作默认值。

### 1.2 三条真实失败 / 半失败路径

| 场景 | 触发与代码路径 | 用户可见结果（精确文案） |
| --- | --- | --- |
| A. root 服务、无 nginx、`/etc/nginx/conf.d` 不存在 | `autoRunner` 三分支落空 → `mode=off`（[nginxdocker.go](../../kore-plugin-site/nginxdocker.go) `:99-116`，原因 `:14`）→ `preflightWrite` 对 host/off 直接放行（[dockerguard.go](../../kore-plugin-site/dockerguard.go) `:52-54`）→ 插件经内核受控写（`vhost.go:68-73` + [rootaction_client.go](../../kore-plugin-site/rootaction_client.go) `:151-167`）→ 内核 `checkNoSymlink` 报"父目录不存在"（[filewrite.go](../internal/core/filewrite/filewrite.go) `:242-255`）→ 映射 `E_INVALID`（[privilege/filewrite.go](../internal/core/privilege/filewrite.go) `:199-208`） | `E_INVALID: 受控写被拒绝：父目录不存在：/etc/nginx/conf.d`（**代码路径推导，§6 标注未实跑**） |
| B. root 服务、`conf.d` 只读 | 同 A，内核写失败落 `CodeIO` → `E_INTERNAL`（`privilege/filewrite.go:205-207`） | `E_INTERNAL: 受控写失败：<OS 原文 read-only file system>` |
| C. root 服务、`conf.d` 存在可写但机器没有 nginx（如 nginx 已卸载） | 写成功 → `nginx -t` / `-s reload` 被跳过（`apply.go:96-105`） | `site.create` 返回 `applied=true, test_skipped=true, reload_skipped=true`（结果结构 [sites.go](../../kore-plugin-site/sites.go) `:51-69`）；前端仍渲染"站点已建好"并给"在浏览器打开"CTA（`site-edit.js:260-262` 的 describe 只写"nginx -t 未检测"）。**这是"静默成功"核心**：没有服务在听，但主链路报成功 |
| D. 非 root 隔离实例（round51 实测） | 内核通道不可用 → 回落本目录原子写（`vhost.go:68-73`）→ `/etc` 不可写；若路径上有宿主残留 vhost 且不在清单 → 插件主动拒绝覆盖（`vhost.go:304-311`） | 两步都失败：①`创建站点目录` 跳过，`未创建：文件系统操作失败（mkdir）: read-only file system…`；②`创建站点` 失败，`目标 vhost 已存在但不在本插件清单中，拒绝覆盖: /etc/nginx/conf.d/kore-site-demo.kore.test.conf`（[hands-on-r51.md](../.agents/verify/hands-on-r51.md) `:129`、`:316-321`） |
| E. root 服务 + 自定义 `host_conf_dir` | 受控写请求**只有文件名+正文**，目录由协议类别固定为 `/etc/nginx/conf.d/`（`rootaction_client.go:142-149`、[pluginapi/filewrite.go](../pkg/pluginapi/filewrite.go) `:89-99`、`info.json` 的 `target`），但回报/冲突检查路径用 `host_conf_dir`（`sites.go:167-177`、`vhost.go:304-311`） | 写入目录与回报路径**可能分叉**：`create` 末尾 `os.ReadFile(path)` 读不到真实文件（PHP 状态回显为空），同名宿主残留的 `E_CONFLICT` 检查也可能因 stat 落空而失效。属实现期必须先修的路径一致性缺陷（默认配置相等时不触发） |

### 1.3 round51 之后的现状边界

- 已改善：`paintNginxNotice` 会在 `nginx_mode=off` 时显示"本机还没有可用的 nginx / 站点配置可以照常保存，但浏览器打不开"，并给"打开连接配置"入口（`sites.js:415-432`）。
- 仍缺：①没有可复制的安装命令，也没有"连接已检测容器"的一键动作（`autoRunner` 能识别镜像名含 nginx 的运行中容器，`nginxdocker.go:126-153`，但不自动接管）；②建站主链路在 `off` 下仍报成功；③默认根已由 ADR-0069 裁决回归 `/var/www/<domain>`（site 0.10.1，与内核 v2 策略同源），干净机器上"同时创建站点目录"仍受 `/var/www` 权限约束，不可写时只能跳过；④`E_CONFLICT` 的 hint 只有"刷新后按当前状态重试"（`sites.js:113`），没有告诉用户那个路径上是宿主的哪个文件、该怎么处理。

## 2. 竞品一手对照与对标目标（②）

### 2.1 一手事实（round59 隔离容器实测，独立验收 PASS）

| 维度 | BT（宝塔） | 1Panel |
| --- | --- | --- |
| 依赖来源 | 官方镜像 `btpanel/baota:lnmp`（4.22GB，digest `ba30ddc7…807a20f`）**自带** `/www/server/{nginx,mysql,php}`（[competitor-site-db-r59.md](../.agents/verify/competitor-site-db-r59.md) `:57-62`） | 面板安装后需"应用商店"装 OpenResty（`appDetailId=65`）与 MySQL（`2082`）（`:192-201`）；**容器内 apt 装的 system nginx/mariadb 不被 1Panel 纳管**，建站首次 `CODE=500 record not found`（`:185`、`:212`） |
| 建站动作 | `POST /site` → `siteStatus=true, siteId=2`；vhost 落在面板目录、根 `/www/wwwroot/...`、`Host` 回读 **HTTP 200 / 917B**（`:107-120`） | `POST /api/v1/websites` → `CODE=200`；`total=2`、站点目录在 `/opt/1panel/apps/openresty/<app>/www/sites/...`、`Host` 回读 **HTTP 200 / 707B**（`:218-230`） |
| 闭环性质 | **镜像自带整套栈**，用户不需要先装 nginx | **产品内商店代装**整套栈，用户也不需要先装 |
| 独立验收 | PASS（文档证据级，未复跑容器） | PASS（同） |

结论：两家都是"**产品内闭环**"，差别只在"镜像里自带"还是"商店里代装"。**没有一家是"让用户先装 nginx、面板再来接"**——这正是 kore 当前形态的差距。

### 2.2 kore 的对标目标（三级，不照抄）

| 级别 | 定义 | 与锚点的关系 |
| --- | --- | --- |
| **K0 诚实失败（必须）** | 干净机器上不静默成功：配置没生效就明确说"仅保存配置／未生效"，失败给错误码 + 白话 + 可执行下一步 | 不触任何锚点；直接修 round51 P2-4 的"静默/撞宿主" |
| **K1 引导闭环（本期目标）** | 3 步内可用：检测（宿主 nginx / 运行中容器 / 都没有）→ 一个动作（连接已检测容器 / 复制一条安装命令 / 留配置稍后启用）→ 建站后真实可访问，或明确"仅配置未生效" | 不新增宿主写；符合 VISION"薄壳 + 你决定装什么" |
| **K2 开箱可用（可选，需裁决）** | 用户点一次，由产品代装/代起 web server（容器栈或内置静态预览） | 与 VISION §5.2#4、裁决 37 冲突，须先取得明确裁决与新 ADR，不进默认路径 |

**明确不对标**：多租户、拖拽建站、主题市场等 [G-11](../AGENTS.md) 六项不做；也不把"面板代装全套 LEMP"写成 kore 的默认承诺——那不是 kore 的定位，且会破 [VISION.md](./VISION.md) §3.2 与资源锚点。

## 3. 候选方案与权衡（③）

> 工作量均为**估算（人日）**、未经实现验证；"是否破 G-31"按 [ADR-0023](./DECISIONS/0023-zero-intrusion.md) §3.5 现文判定。**本节不替 lead 拍板**，只给推荐理由与否决点。

| 方案 | 用户价值 | 工作量（估） | 主要风险 | 破 G-31？ | 需 ADR？ | 需隔离 VM？ |
| --- | --- | --- | --- | --- | --- | --- |
| a) 插件内可选轻量静态服务（仅预览） | 干净机器建完站立即可看（非 80/域名） | 4–7 | 路径穿越/符号链接逃逸、无 TLS、误绑公网、常驻内存；裁决 37 解释 | 否（全在 state 内） | **是**（裁决 37 解释 + 可能新 ADR） | 是（绑定地址/端口） |
| b) 配置落 `<state>/sites-conf` + nginx include | 站点配置全在安装目录、删除即净、不污染 `/etc` | 6–10 | **plugin-writable include = root RCE**（见 3.2）；仍需 nginx 已装 | 引导文件在 `conf.d` 时否；改 `nginx.conf` 时**是** | **是**（ADR-0028 §8 类别 + 内容策略；改主配置另需 ADR-0023 修订） | 是（真 nginx reload / SELinux） |
| c) 事前探测 + 白话引导 + 一键命令 | 不静默、不撞宿主、有下一步（最低成本） | 1.5–3 | 无新攻击面；只是体验补齐 | 否 | 否 | 否（隔离实例 + 单测即可） |
| d) 站点插件自动装 nginx（apt/dnf） | 真正"开箱可用" | 8–15 | root 包管理器面、10 发行版、离线/锁、不可干净回滚、意外卸载红线 | **是**（#3 无法表达 apt 的传递足迹） | **是**（ADR-0022 命令形状 + ADR-0023 + 新 ADR） | **必须**（破坏性） |
| d′) 容器栈（复用 app-deploy `nginx-static` 模板） | 一次部署一个 nginx 容器，最接近 1Panel | 5–9 | 模板当前不挂 conf.d、容器插件无 `create/run`、需跨仓集成 | 否（容器是用户工作负载） | 视是否新增声明/方法（倾向是） | 是（镜像拉取/端口/资源） |

### 3.1 方案 c（MVP 推荐）：把"静默"和"撞宿主"先修掉

用户价值最高性价比：不动内核、不动 ADR、不新增宿主写，只改 site 插件与 `web/`：

- **后端**：`site.create` 在 `runner.mode=off` 时不再把"写盘成功"当成功（新增显式"仅配置/未生效"语义或错误码，保留 `applied=false`），`site.list` 已带 `nginx_mode`/`nginx_reason` 可直接复用；新增 `root` 字段回报实际落盘根（G-24 显式结构）。
- **前端**：①站点根**未手动修改时不提交 `root`**（让后端走 `/var/www/<domain>` 默认；ADR-0069），只在用户改过时提交；②建站结果分"已生效 / 仅配置未生效"两种卡片，未生效时**不给"在浏览器打开"CTA**；③`off` 提示条升级为三选一：复制安装命令（按 `/etc/os-release` 识别 apt/dnf/apk）、"连接已检测到的 nginx 容器"（一次 `config.set` 写 `nginx_mode=docker` + `docker_container`）、"仅保存配置"；④`E_CONFLICT` 文案给出具体路径与处理建议（改名/迁移，不自动删宿主文件）。

### 3.2 方案 b 必须拆成两种，且"写 state 目录"这个说法有安全陷阱

- **b1 改宿主 `nginx.conf` 加 include**：`/etc/nginx/nginx.conf` 被 [ADR-0023](./DECISIONS/0023-zero-intrusion.md) §3.5 明文列为"清单外写入 = 违规"，须改 ADR-0023（新增豁免）+ 新 root 动作形状 + 主配置内容策略。风险最高（主配置写坏 = 全站不可用），**不推荐**。
- **b2 在 `conf.d` 放一个引导文件**（`kore-sites.conf` 内容 `include <install>/data/sites-conf/*.conf;`）：引导文件本身属 §3.5 豁免 #3（用户批准的宿主变更），**不必改 ADR-0023**；但当前内容策略 `nginx.vhost.v1` 的指令 allowlist **明确拒绝 `include`**（[ADR-0052](./DECISIONS/0052-nginx-vhost-controlled-write.md) §3.3），所以要改的是 **ADR-0028 §8 白名单/类别 + 新内容策略**，不是 §3.5。这一点与任务卡"此前因需改 ADR-0023 §3.5 搁置"的前提不同，应先纠正。
- **致命安全点（必须先说清）**：如果 `<state>/sites-conf` 是**插件用户可写**的目录，而 nginx 又要 include 它，那么被攻破的 site 插件可以绕过内核校验直接写 nginx 指令——这与 ADR-0052 实测否决的"B 方案 = 插件被攻破即 root"**完全同构**（`access_log` 写 `/etc/cron.d/*` 等）。**唯一安全形态**是：该目录 root 属主（0755）、**只能经内核受控写类别**落盘、内容仍过 vhost allowlist；即"b-safe"＝新增一个内核受控写类别 + 一个只允许 include 到该类目录的引导内容策略。
- 即使 b-safe 落地，**它也不解决"干净机器没有 nginx"**：没有 nginx 时 include 无人读取。b 的定位是"有 nginx 的机器上更干净"，不是 K2。

### 3.3 方案 a：能解决"立即可看"，但需先裁决

Go 内嵌静态文件服务（`net/http` + `http.FileServer` 等价物）可以做到"不捆绑任何外部二进制"，严格说也不违反"内核不内置"（在插件仓、可选、默认关）。但裁决 37 原文是"web server 不内置——跟随站点插件、可选、多实现；内核与插件都不捆绑任何 web server 二进制"（[JOURNAL.md](../.agents/JOURNAL.md) `:338`），**"插件内自己实现一个 web server"是否落在"多实现"里，属于解释权问题**，不能由实现者自行认定。若批准，必须同时定死：默认仅 `127.0.0.1`、默认关闭、显式端口、明确标注"静态预览，不是生产 web server、不提供 TLS/PHP/域名"、路径与符号链接逃逸测试、内存计入插件预算。

### 3.4 方案 d：不建议做默认路径

自动 `apt/dnf install nginx` 把 root 包管理器变成插件动作：跨 Tier A 10 个发行版、离线机器、dpkg 锁、依赖漂移、`0 卸载` 硬红线（不得意外卸载用户已装软件）、卸载不可干净回滚（[ADR-0023](./DECISIONS/0023-zero-intrusion.md) #3 的 `purge_op` 无法表达包管理器足迹）。即使用户授权，也应作为"可选高级动作 + `apt-get -s` dry-run 展示 + 明确不可回滚"，而不是默认。

### 3.5 方案 d′：比 d 更贴近 1Panel，但需要一个跨仓集成

kore 已有 [app-deploy 的 `nginx-static` 内置模板](../../kore-plugin-app-deploy/internal/apop/templates.go) `:14-35`（`nginx:alpine`、宿主端口默认 18090、挂载 `html` 目录）。它证明"用容器起 web server"在 kore 内**不需要捆绑二进制**。缺口：①模板只挂 `html`，没有挂 `conf.d`；②[container 插件](../../kore-plugin-container/info.json) 只有 list/start/stop/pull/exec，**没有 `create/run`**；③site 的 docker 模式与受控写路径一致性未修（§1.2 E）。因此 d′ 是"完整期可选路径"，需 site + app-deploy（+ 可能 container）跨仓变更集，工作量与风险都高于 c。

## 4. 推荐分期与验收判据（④）

### P1 · MVP（方案 c，0 ADR，site 插件 + web）

**范围**：`kore-plugin-site`（create 结果语义、root 回报、错误文案）+ `kore/web/site-edit.js`、`kore/web/sites.js` + `docs/DETAIL*.md` 文案。**不动内核、不新增宿主写。**

**验收判据（每条可观测）**：

1. 干净无 nginx 的隔离实例（非 root）：点"一键创建站点"**不再出现绿色"站点已建好"**；页面给出"仅保存配置 / 安装 nginx 命令（可复制）/ 连接容器"三选一；`site.list` 的 `applied=false` 且 `nginx_reason` 明确；桌面 1440×900 + 手机 390×844 双截图（G-28）。
2. 有运行中 nginx 容器：点"连接该容器"→ `config.set` 生效 → `site.create` 返回 `applied=true`、`test_passed=true`，`curl -H 'Host: <域名>'` 回 200。
3. root 服务 + `/etc/nginx/conf.d` 缺失/只读：错误文案是白话 + 下一步，**不把 `E_INTERNAL` 原文直接甩给用户**；不得静默成功。
4. `/etc/nginx/conf.d` 有宿主残留同名文件：`E_CONFLICT` 提示含完整路径与"这是宿主已有文件，可改名或迁移"的建议，**不自动删除/覆盖**。
5. 默认根：新站点未手改目录时落在 `/var/www/<domain>`（与内核 `nginx.vhost.v2` 的 `SiteRootPrefixes` 同源；[ADR-0069](./DECISIONS/0069-site-default-root-var-www.md)）。
6. 门禁：`make check`（gofmt/vet/test/race）、`make docs-check`、G-33 usability、G-24（新字段全显式）、G-31（零新增宿主写，`zero-intrusion-check` 绿）全绿；`git diff --check` 无输出。

### P2 · 完整期（需 ADR；二选一或分先后）

**P2A（推荐先做，b-safe）**：新增 root 属主的受控写类别 `<install>/data/sites-conf/`（内容策略沿用 `nginx.vhost.v1`）+ `conf.d` 单引导文件（新内容策略 `nginx.include.v1`，目标目录写死）+ 修 §1.2 E 的路径一致性。
- ADR：ADR-0028 §8 append（新类别）+ 新 ADR（include 策略）；**不改 ADR-0023 §3.5**（引导文件属 #3），但要在 `changes.jsonl` 留账并在卸载提示回滚。
- 验收：真 nginx（宿主或容器）下 `nginx -t` 通过、`Host` 回 200；`rm -rf <install>` + 删引导文件后宿主无残留；`zero-intrusion-check` 绿；至少 Debian + 一个 SELinux enforcing 发行版实测；`include` 内容策略有正/反例测试（拒绝 `include` 到任意路径）。

**P2B（需用户裁决，K2）**：二选一——
- a 内置静态预览：验收含"默认 `127.0.0.1`、默认关闭、路径逃逸红队集、内存计入 24 MiB 预算、明确非生产"；
- d′ 容器栈：验收含"一次动作拉起 nginx 容器、`conf.d` 挂载打通、资源上限、`remove` 可回滚"。
两种都必须"可选、默认关、不绑架只想要配置的用户"。

### P3 · 可选（明确不做默认）

d（包管理器自动装）只在"用户显式授权 + dry-run 0 卸载 + 明确不可回滚"下作为高级动作评估；无新 ADR 不实现。

## 5. 涟漪（⑤）

| 变更点 | 仓 / 文件 | 版本与产物 | 门禁 / 证据 |
| --- | --- | --- | --- |
| site 插件 P1 改动 | `kore-plugin-site`（apply/create 结果、roots、needroot、info.json 方法面） | 0.10.0 已交付 P1；0.10.1 默认根回归 `/var/www/<domain>`（ADR-0069）；`CHANGELOG.md`；`make check`/`build`/`dist`；dist sha | G-17 三件套 + dist 位级可复现；G-09 独立 verifier |
| 索引重签 | `kore-plugins/index/plugins.json`（version/sha256/size_bytes）、`versions.lock.json`、`presets/*`、`market/plugins.js` | `scripts/build-market.sh` 重建市场页 → `scripts/sign-index.sh` 重签 → `scripts/validate-index.sh` 正/反例校验 | G-29 索引回切口径（`paths.index_dir` 与商店版本一致） |
| 前端改动 | `kore/web/site-edit.js`、`sites.js`（+ i18n key） | 随内核下一版本 | **G-28 双端截图 + 三问自评**；首屏 gzip 不增长（G-03/G-32）；G-33 usability |
| P2A 内核改动 | `pkg/pluginapi`（新类别/策略）、`internal/core/{filewrite,privilege}`、`docs/PLUGIN-PROTOCOL.md` §3.1.3 | 内核 `VERSION` bump（现 `0.1.8`）+ `make build`/`make cross`（内核无 `dist` 目标）；`pkg/pluginapi` 新 tag；site `requires_kore` 下界收窄 | G-14（版本走廊）/ G-16 五目标交叉编译；`make zero-intrusion-check` 补引导文件判据 |
| 跨仓变更集 | `.agents/BOARD.md` 变更集 + `.agents/LOG/DECISIONS.md` | — | G-15；G-23 留痕 |
| 是否触 G-24 | 新增 `root` 字段、create 结果语义、可能的 `site.*` 方法 | — | 全部显式 struct；禁止 `object`/`any`/`map[string]any`；`config.get` schema 仍按受控例外 |
| 文档同步 | `docs/DETAIL*.md`（7 语言）、`docs/USABILITY.md`、`docs/PLUGIN-MATURITY.md`（site 行） | — | `make docs-check`；7 语言不新增日语（G-11 口径） |
| 运行态边界 | 不碰 `.kore-local-*`、8787、宿主 `/etc` | — | G-29：验收报告声明"本轮未改主实例运行态" |

## 6. 诚实边界（⑥）

**代码实证（本次逐行读过）**：`kore-plugin-site/{sites.go,settings.go,roots.go,nginxdocker.go,vhost.go,apply.go,dockerguard.go,needroot.go,rootaction_client.go,configapi.go,info.json}`；`kore/{internal/core/filewrite/filewrite.go,internal/core/privilege/filewrite.go,pkg/pluginapi/filewrite.go,web/sites.js,web/site-edit.js}`；`kore-plugin-app-deploy/internal/apop/templates.go`；`kore-plugin-container/info.json`。

**一手竞品（引他人实测，本卡未复跑）**：[round59 报告](../.agents/verify/competitor-site-db-r59.md) 与[其独立验收](../.agents/verify/competitor-site-db-verification.md)（PASS；文档证据级，verifier 明确"未复跑容器"）。本卡**未 pull 镜像、未起容器、未联网业务**。

**推断（未实证，已在正文逐条标注）**：①场景 A/B 的精确错误字符串是代码路径推导，未在干净机器真跑；②SELinux/AppArmor 对 nginx 读 `<install>` 的行为未验证；③d′ 的跨仓集成可行性与工作量是估算；④P1/P2 的人日与版本号均为估算，以实现卡为准。

**未做**：未跑隔离 VM、未装 nginx、未改代码、未跑 `make check`、未碰 8787 / `.kore-local-*` / 宿主 `/etc`。

**不因"竞品有"就越界**：BT/1Panel 的"代装整套栈"不构成"kore 必须有"的理由；kore 明确不服务"要求开箱即用、不接受动手配置的人"（[VISION.md](./VISION.md) §5.2#4）。K2 只作为**需裁决的可选项**列出。

## 7. 安全门清单（实现期逐项过）

1. P1 不新增任何 `/etc` 写入；P2A 仅 `conf.d` 单引导文件，经内核受控写 + `changes.jsonl`。
2. **禁止"插件可写目录被 nginx include"**：被 include 的目录必须 root 属主、只经内核受控写落盘。
3. `include` 必须独立内容策略，目标目录写死，拒绝任意路径与 `load_module`/`log_format`/`access_log`。
4. 不把插件用户加入 `nginx`/`docker` 组，不给插件进程提权；DAC 仍靠受控通道。
5. 写入目标与回报路径**同源**（先修 `host_conf_dir` 与协议类别目录分叉）。
6. 不自动删除/覆盖非本插件文件；`E_CONFLICT` 保持 fail-closed。
7. 任何预览/内置服务默认 `127.0.0.1`、默认关闭、显式端口、非生产标注。
8. 不做 apt/dnf 自动安装（除非新 ADR + 用户确认 + dry-run 0 卸载红线）。
9. 域名/路径/端口入参校验不放宽；站点根仍限 `rootPathRE` 允许字符集与允许前缀。
10. 错误与日志不泄露凭据；不回显与站点无关的宿主路径内容。
11. `make zero-intrusion-check` 必须绿；新增宿主写必须先改 ADR-0023 §3.5（本设计默认不新增）。
12. G-28 双端截图 + G-33 usability + G-24 schema 三件套齐备才可声明完成。
13. dist 位级可复现、sha 与索引一致、索引重签后 `validate-index.sh` 正反例通过。
14. 隔离验证矩阵至少覆盖：干净无 nginx / 有 nginx 只读 `conf.d` / 有 nginx 容器 / SELinux enforcing。
15. 回滚：`rm -rf <install>` + 删引导文件 +（P2A）按 `changes.jsonl` 逐条 `purge`；不留下无法解释的宿主残留。

## 8. 待裁决开放项（交 lead / 用户）

1. **裁决 37 的解释**：插件内 Go 静态文件服务是否算"web server 多实现"之一（决定 a 能否做）。
2. **P2A 是否批准**：新增受控写类别 + include 内容策略（ADR-0028 §8 + 新 ADR）；以及是否接受"`conf.d` 引导文件属 #3、不改 ADR-0023"的判定。
3. **K2 是否要做**：与 VISION §5.2#4 的定位取舍；若做，选 a 还是 d′。
4. **P1 默认根实现（已裁决，ADR-0069）**：默认根 `/var/www/<domain>`；前端"未手改不提交 `root`"，后端 `site.list.default_root_base` 回报 `/var/www`。零侵入默认根待单独策略评审。
5. **版本与变更集**：site 插件 bump 幅度、是否需要跨仓变更集（仅 P2A 涉及内核时）。
