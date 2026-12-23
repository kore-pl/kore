> 状态: 已完成 · 里程碑: M5 · 依据 ADR-0080 · 结论以正文为准
> title: ADR-0080 阶段1 · Shell hash 路由抽成可单测纯函数（route.ts + 18 例），VM 四条门禁全绿
> date: 2026-12-23 · owner: route-tests（implementer） · gate: G-03 / G-07
> status: PASS（VM 内 `pnpm test` / `pnpm build` / `frontend-check.sh` 全绿；未 commit）

# 0018 主壳 SolidJS 重构 · Shell hash 路由纯函数抽取

> Timeline：tree `tree-55511702ab6ffe3f` · 本次派发未携带 task id（只给了 tree 与 agent 名）。
> 依据：[ADR-0080](../../../docs/DECISIONS/0080-main-web-framework-solidjs.md)、根 AGENTS.md「测试与验证默认在虚拟机内执行」、[AGENTS](../../../AGENTS.md) G-03 / G-07。
> 纪律：未 commit / push / amend / reset；未碰运行态（`.kore-local*` / `data` / `run` / `logs` / `bin/kored`）；未装宿主系统包；临时 VM 与 scratch 已验证清理。

## 1. 目标与写域

把 `web/src/Shell.tsx` 里的 hash 路由解析抽成零 DOM 依赖的纯函数模块并补单测，**行为零变化**：

| 文件 | 动作 |
| --- | --- |
| [`web/src/utils/route.ts`](../../../web/src/utils/route.ts) | 新建：迁出 `RouteState` / `parseHash` / `hashFor` / `normalizeRoute`（含 `LEGACY_SUB`、`DEFAULT_HUB`） |
| [`web/src/utils/route.test.ts`](../../../web/src/utils/route.test.ts) | 新建：`node:test` + 类型剥离，18 例 / 4 套件 |
| [`web/src/Shell.tsx`](../../../web/src/Shell.tsx) | 只加两行 import、删除原实现（`2 增 / 61 删`） |

未改其它视图、共享组件、`web/package.json`、构建配置或 Go 侧代码。

## 2. 抽出的函数

| 导出 | 行为（与抽取前逐字一致） |
| --- | --- |
| `DEFAULT_HUB = 'dashboard'` | 空 hub 的归位目标，也是 `hashFor` 的缺省 hub |
| `LEGACY_SUB`（20 条） | 旧二级书签 → `[新 hub, 新 tab]`；key 是旧 sub |
| `RouteState` | `{ hub, tab, section, extra }`；`extra` 是除 `section` 外的原始 query |
| `parseHash(hash)` | 去 `#` → 按首个 `?` 拆路径/查询 → 路径去前导 `/`、按 `/` 分段并滤空段 → 取前两段为 hub/tab；`section` 单独取出并从 `extra` 删除，其余 query 原样 `toString()` |
| `hashFor(route)` | hub 为空补 `dashboard`；有 tab 才拼 `/<tab>`；`extra` 先入 `URLSearchParams`，非空 `section` 再 `set`（追加在末尾，已有同名键则原位替换） |
| `normalizeRoute(route)` | hub 为空 → 概览且清空 tab/section（保留 `extra`）；tab 命中 `LEGACY_SUB` → 换 hub/tab 并把旧 sub 放进 `section`（保留 `extra`、覆盖已有 section）；否则原样返回 |

## 3. 行为不变证据

1. **迁出代码与 HEAD 原文逐字一致**：对 `git show HEAD:web/src/Shell.tsx` 的原块与新模块（去掉 `export ` 前缀）逐项 `diff`，六项全部 `IDENTICAL`：`LEGACY_SUB 表`、`DEFAULT_HUB`、`RouteState 接口`、`parseHash`、`hashFor`、`normalizeRoute`。原文见 `evidence/ubuntu-noble/route-tests/move-diff.log`。
2. **Shell.tsx 只做搬移**：`git diff --numstat` = `2 61`——新增的只有两行 import（值 + `import type`），删除的是原 60 行实现及其后 1 行空行；没有其它 hunk。
3. **无外部引用**：`parseHash` / `hashFor` / `normalizeRoute` / `LEGACY_SUB` / `DEFAULT_HUB` / `RouteState` 在 `web/src` 内除 `Shell.tsx` 外零引用（grep 核对），所以搬移不牵动别的模块。
4. **回归面全绿**：VM 内 `pnpm -C web test` 为 `tests 100 / pass 100 / fail 0`，其中 route 套件 18 例，其余 82 例是既有 client / i18n / auth / format 套件，无回归；`pnpm -C web run build`（`tsc -b && vite build`）exit 0，类型检查覆盖新模块与新测试。

## 4. 用例清单（`route.test.ts`，4 套件 18 例）

| 套件 | 用例 | 断言要点 |
| --- | --- | --- |
| `parseHash` | 空串与「#」 | 都得到全空路由 |
| | hub / tab 逐段解析 | `#/dashboard`、`#/sites/files`、`#/db/db?section=slowquery` |
| | 多斜杠与空段归一 | `#//sites///files//`、多余段只取前两段、`#///` 为空 |
| | section 被单独取出并删除 | 单独 section、`section+domain`、重复 section 取第一个、空值 section |
| | 其它 query 原样保留 | `domain=a.com`、顺序 `b=2&a=1`、编码 `q=a%20b → q=a+b`、空值键 |
| | 只有 query 没有路径 | `?x=1`、`#?x=1` |
| `hashFor` | hub 缺省 | `DEFAULT_HUB === 'dashboard'`，空路由 → `#/dashboard` |
| | tab / section / extra | `#/sites/files`、`?section=batch`、`domain=a.com&page=2` |
| | section 与 extra 同时存在时顺序稳定 | `extra` 在前、section 追加：`#/sites/sites?domain=a.com&section=batch`；重复调用同值；extra 已含 section 时原位替换不重复；再解析不累积 |
| `normalizeRoute` | 空 hub 归位概览 | 清 tab/section、保留 extra、空 hub 优先于旧书签表 |
| | LEGACY_SUB 全表 | 20 条逐条循环：换 hub/tab、section=旧 sub、且 `normalize(parse(hashFor(r)))` 往返不变 |
| | 抽样三条 | `batch`、`container`、`webhook` 显式断言 |
| | 未知 sub 不动 | 未知 tab、空 tab 均原样返回 |
| | 重定向保留 extra、旧 sub 覆盖已有 section | `health` 带 `domain=a.com` / 带旧 section |
| 往返性质 | 二次解析等于首次、再生成 hash 不变 | 16 个 hash（空、`#`、普通、多斜杠、旧书签、带 section/extra/编码）逐个断言 |

## 5. VM 证据

| 项 | 值 |
| --- | --- |
| VM | `kore-rt1`，Ubuntu 24.04.5 LTS（Noble），kernel `6.8.0-147-generic`，4 vCPU / 4 GiB，IP `192.168.122.183` |
| 虚拟化 | base `/mnt/data/vm/kore-evidence/noble.img` + 30G qcow2 overlay；cloud-init NoCloud seed（用户 `kore`、`sudo NOPASSWD:ALL`、一次性 ed25519 key）；`virt-install --import --osinfo detect=on,require=off --network network=default --virt-type qemu`，exit 0；宿主无 `/dev/kvm`，QEMU TCG |
| 工具链 | Node `v24.24.0`（nodejs.org 官方 tarball，`SHASUMS256.txt` 校验 `OK`）· pnpm `12.26.0`（`npm install -g`，与既有前端证据同版本） |
| 源码 | 工作树快照（含未提交改动），排除 `.git` / `.tmp` / `.verify-gocache*` / `web/dist` / `web/node_modules` / 根级运行态 `data` `logs` `run` `bin` `dist-legacy` `.kore-local*`；VM 内 `sha256sum` 与宿主一致；`web/src/views/logs/` 已确认存在（未用会误伤的 `--exclude=logs`） |
| 文件一致性 | `route.ts` `0cc0614c…`、`route.test.ts` `38c09972…`、`Shell.tsx` `77b08fb1…` 宿主 = VM 逐字一致 |

VM 内 `/home/kore/kore` 四条命令：

| # | 命令 | 退出码 | 关键输出 |
| --- | --- | --- | --- |
| 1 | `pnpm -C web install --frozen-lockfile` | **0** | `Done in 10.3s using pnpm v12.26.0`；45 包；lockfile 未变 |
| 2 | `pnpm -C web test` | **0** | `tests 100 / suites 21 / pass 100 / fail 0 / skipped 0 / duration_ms 3074` |
| 3 | `pnpm -C web run build` | **0** | `tsc -b` 通过；`✓ built in 7.55s` |
| 4 | `bash scripts/frontend-check.sh` | **0** | 首屏 gzip -9 合计 `70261 B ≤ 307200 B`（余量 236939 B）；无漂移告警 |

证据文件（`evidence/ubuntu-noble/route-tests/`）：`00-gates.log`（命令与退出码）、`install.log`、`test.log`、`build.log`、`frontend.log`、`move-diff.log`、`vm-info.log`（环境 + sha）。

清理：`virsh destroy` → `undefine` → 删除 `kore-rt1.qcow2` / `kore-rt1-seed.iso`，四个退出码均 0；scratch `.tmp/rt1/` 已删除；`virsh list --all` 只剩既有（且全程未触碰）的 `tiny10-live` / `win11-live`（均关闭），卷列表无 `rt1` 残留。

## 6. 未验证项

- **真实浏览器交互未复测**（hashchange / `replaceState` / 前进后退）：本卡是纯函数抽取，Shell 的调用点与渲染逻辑未改；浏览器级 e2e 另有专门轨道，本轮不重复。
- **G-28 双端截图未出**：本轮零界面变化（无视图 / 样式 / 文案改动），不适用；如需按字面执行请在验收卡里明确。
- **Go 侧门禁（`make check` / `go vet ./...`）未跑**：本卡只改 `web/src`，要求的四条前端门禁已全部通过；Go 侧不受影响但未在本轮实证。
- **快照时点**：VM 验证基于工作树某一时刻的快照（含其它 agent 的在途改动），之后其它并行改动不在本结论内。
- **未提交**：改动仍在工作树，等 lead / verifier 验收。
