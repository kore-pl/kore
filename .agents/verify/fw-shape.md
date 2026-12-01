# firewall 产品形态补齐（task-200 · fw-shape）

> 执行者：`fw-shape`（单 owner 串行，未开并行子任务）· 时间 2026-12-01 20:43–21:20 +08
> 仓库：`kore-plugin-firewall`（插件）+ `kore`（主壳前端）
> 用户纠偏：2026-12-01「产品形态不对」；`shape-audit-1` 对 firewall 的风险假设「缺端口转发、
> 缺规则测试、缺地区规则、缺导入导出/同步」经源码复核**属实**（F4 / F6 判定「无」）。
> 口径：所有结论均为本机实跑；未跑的一律写「未验证」，不写成功。

## 0. 交付范围（对齐审计缺口）

| 审计条目 | 审计判定 | 本次交付 | 状态 |
| --- | --- | --- | --- |
| F4 端口转发 | 无（`grep forward` 零命中） | `forwardList` / `forwardAdd` / `forwardDelete` + 前端面板 | 已交付（真实下发需 root，见 §6） |
| F6 规则测试 | 部分（`dry_run` 只是命令预览） | `ruleTest` 推演命中链 + 前端面板 | 已交付 |
| F6 导入导出 / 同步 | 无 | `rulesExport` / `rulesImport` / `rulesSync` + 前端面板 | 已交付 |
| F5 地区规则 | 无 | **未做**（不在本卡验收清单内，见 §7 残余） | 未做 |
| F8 服务模板 | 无 | **未做**（同上） | 未做 |

## 1. 新增方法（7 个，全部显式 schema，无 any / object）

| 方法 | 能力 | 入参（显式结构体） | 结果 |
| --- | --- | --- | --- |
| `firewall.forwardList` | `system:read` | `forwardListParams{}` | `{rules[],count,data_plane,local_addrs[]}` |
| `firewall.forwardAdd` | `system:admin` | `{local_port,proto?,target_addr,target_port,comment?,dry_run?,confirm?}` | `{applied,dry_run,command,rule,note?,data_plane}` |
| `firewall.forwardDelete` | `system:admin` | `{id,dry_run?,confirm?}` | 同上 |
| `firewall.ruleTest` | `system:read` | `{source_ip,target_port,proto?,backend?}` | `{decision,stage,matched_rule,matched_at,default_in,chain[],evaluated,backend,notes[],simulated}` |
| `firewall.rulesExport` | `system:read` | `{format?}` | `{format,json,text,stats,notes[]}` |
| `firewall.rulesImport` | `system:admin` | `{bundle,dry_run?,confirm?}` | `{dry_run,applied,imported,skipped,conflicts[],notes[]}` |
| `firewall.rulesSync` | `system:read` | `{backend?}` | `{backend,read_only,consistent,diffs[],counts,notes[]}` |

方法面 15 → **22**；`method_capabilities` 22 条全量声明（`capabilities_test.go` 表驱动守护）。
`root_actions` **保持 19 条不变**（≤20 上限，`iplist_rootactions_test.go` 守护）。

## 2. 环检测设计

**图模型**：节点 = 「本机端口@协议」；仅当**目标地址落在本机**时才存在一条边 `local → target`
（只有把流量打回本机另一端口才可能成环）。目标在另一台机器时端口号重复**不构成环**——那是远端
端口空间，与本机无关。

**两类环**：

1. **自环**：目标本机且 `target_port == local_port` → 流量原地打转；
2. **间接环**：把候选边加入邻接表后，从 `target_port` 出发 DFS，若能回到 `local_port` 即判定成环
   （覆盖两级与多级环：`8080→9090` 再 `9090→8080`；`8080→9090→7070→8080`）。

**不误报的三种情况**（均有测试）：目标在远端机器；跨协议（tcp 与 udp 端口空间独立）；
不同 `(端口, 协议)` 键。

**为什么必须在服务端做**：前端只做提示，插件是最终裁决者；`rulesImport` 走同一条
`detectForwardLoop`，不在导入路径开后门（有 `TestRulesImportForwardLoop` 覆盖）。

## 3. 退出码（全部实跑）

| 检查 | 命令 | 退出码 |
| --- | --- | --- |
| 构建 | `GOWORK=off GOCACHE=/tmp/gocache-fw2 GOTMPDIR=/tmp/gotmp-fw2 go build ./...` | 0 |
| gofmt | `gofmt -l .`（输出为空） | 0 |
| vet | `GOWORK=off … go vet ./...` | 0 |
| 测试 | `GOWORK=off … go test -timeout 200s ./...` | 0 |
| fault 默认 | `GOWORK=off … go test -timeout 300s ./tests/fault/...` | 0 |
| fault 真跑 | `KORE_REAL_FAULT=1 … go test -count=1 -timeout 300s ./tests/fault/...` | 0（12.1s） |
| 前端语法 | `node --check web/firewall.js` | 0 |
| 前端门禁 | `make frontend` | 0 |
| 双端截图 | `scripts/ui-shot.sh --scene fw-shape --route security/network --desktop --mobile --mock /tmp/fw-mock.json --expect-text "端口转发" --scroll-to ".fw-test-host"` | 0 |

测试包结果：

```
ok  github.com/pengtang1024/kore-plugin-firewall            0.012s
ok  github.com/pengtang1024/kore-plugin-firewall/internal/fwop    (cached)
?   github.com/pengtang1024/kore-plugin-firewall/internal/plugincfg [no test files]
ok  github.com/pengtang1024/kore-plugin-firewall/tests/boundary   (cached)
ok  github.com/pengtang1024/kore-plugin-firewall/tests/e2e        0.366s
ok  github.com/pengtang1024/kore-plugin-firewall/tests/fault      (cached)
```

## 4. dist sha（两打同 sha）

```
make dist  # 第 1 次
打包完成: dist/firewall-0.5.0.tar.gz sha256=da0cce81e210e76853e290d409cc30f719c1f9db0870ec0c8c45969d4b2f5ac9 size_bytes=2932926 实际=2932926
make dist  # 第 2 次
打包完成: dist/firewall-0.5.0.tar.gz sha256=da0cce81e210e76853e290d409cc30f719c1f9db0870ec0c8c45969d4b2f5ac9 size_bytes=2932926 实际=2932926
```

- sha256：`da0cce81e210e76853e290d409cc30f719c1f9db0870ec0c8c45969d4b2f5ac9`
- size：`2932926` 字节；`info.json` 的 `size_bytes` 与包内声明一致（偏差 0）
- 两次 `make dist` sha 相同 → 位级可复现（`DIST_SHA_SAME`）

## 5. 截图（G-28 双端）

| 端 | 文件 | 实测宽高 | 字节 |
| --- | --- | --- | --- |
| PC | `.agents/verify/screenshots/fw-shape-desktop-01.png` | 1440×2832 | 414861 |
| 手机 | `.agents/verify/screenshots/fw-shape-mobile-01.png` | 390×844 | 87175 |

- 首屏体积：`86134 字节 / 预算 307200 字节`（余量 **221066**），`make frontend` 退出 0。
- 触摸目标：新面板全部复用既有 `.fw-input` / `.btn` 等 class，小屏走 `--kore-touch: 44px`
  全局规则；新增 CSS 仅补 `.fw-bundle` 等 5 条，并在 `< 640px` 显式撑到 44px。
- 手机截图用 `--scroll-to ".fw-test-host"` 把规则测试面板滚入 390×844 首屏，确保手机端截到的是
  新面板而不是页首状态卡片（否则「手机端有截图」只是形式合规、看不出新功能）。
- **面板存在性用断言而非肉眼**：`ui-shot.sh --expect-text` 分别断言「端口转发」「开始测试」
  「比对差异」「当前转发规则」均通过（双端 exit 0），证明三个新面板真实渲染，不是截到空壳。
- 视觉引擎（modlens / 内置读图）在本机不可用，故**未做像素级阅读**；面板存在性由上述
  文本断言 + DOM 渲染路径保证。这是本报告的已知方法学边界，不冒充"我看过图"。

## 6. 提权边界（必须说清，不隐瞒）

端口转发的数据面是 **nft nat 链**。内核 `pkg/pluginapi/rootpolicy.go` 的 nft 语句形状表把
`add chain` 的 `type` 锁成只能 `filter`、`policy` 锁成 `accept|drop`，**没有 nat 类型**：

```go
{Tokens: []TokenSpec{lit("add"), lit("chain"), fam, table, chain, lit("{"), lit("type"), lit("filter"), …
```

结论：**nat 链无法经 root-action 通道创建**（上游协议约束，非本仓可绕过）。因此：

- 插件以 root 运行 → 直跑 nft 建 `kore_fw_nat` 并下发规则；
- 非 root → **fail-closed**，返回 `E_NEED_ROOT` 语义错误并附原因；`forwardList.data_plane`
  同步把 `ready=false` + `reason` 回给前端，前端渲染提权指引（不是静默禁用）。
- 本机 `id -u` = 1000（无 root，`sudo` 被 NoNewPrivs 拦截），故**真实 nat 下发未验证**。
  已用 fake runner 覆盖命令构造、解析、环检测、幂等、状态持久化；真实内核行为待 root 复验。

## 7. 自评三问

**Q1：超出要求了吗？**
超出的部分：① 审计流水 `audit.jsonl`（卡里只要求「system:admin 审计」，未指定落盘格式）；
② 导入路径复用环检测与 SSH 护栏（不在导入开后门）；③ 空表强制 `[]` 而非 `null`（自己踩到
并修掉的真实缺陷）；④ 状态文件载入时重跑校验，损坏文件不 panic 也不把非法规则带进执行面。

**Q2：哪里做得不够？**
① **F5 地区规则、F8 服务模板没做**——审计里也标记为缺口，但本卡验收清单只列了转发/测试/导入导出，
我按卡片范围交付，没有擅自扩张；这两项是下一张卡的事。
② **真实 nat 下发未验证**——受 root 与本机权限限制，只能用 fake 覆盖到命令层；已如实标注。
③ 前端未做像素级视觉验收（视觉引擎不可用），只用文本断言证明面板渲染。

**Q3：下次怎么防止？**
① 本卡三个真实缺陷（`append(nil)` 空切片、confirm 晚于写入、注释前缀叠加导致 ID 不可逆）
全部是"先写后想"造成的；下次同类改动先写断言再写实现，尤其**安全顺序类**（确认/鉴权/审计）
一律先于副作用。
② 提权边界应在动手前先读内核形状表确认可行域，而不是写完才发现 nat 链建不出来——本次是
勘察阶段就查到了，所以没返工，这个方法要固化成默认动作。

## 8. 提交

| 仓 | commit | 说明 |
| --- | --- | --- |
| `kore-plugin-firewall` | `ec48a1e` | `feat(firewall): 端口转发/规则测试/导入导出同步（0.5.0）` |
| `kore` | `7817e98` | `feat(firewall): 转发/规则测试/导入导出差异三面板` |
| `kore` | `b9c8d9a` | `fix(verify): 手机截图滚到新面板 + 报告数字改为实测值`（追加修正，非 amend） |

两仓均 `[agent:fw-shape]`，未 push、未 amend、未 `git add .`（精确指定文件）。

## 9. 残余（下一张卡）

1. **F5 地区规则**（审计判定「无」）：需要 IP 归属地库与 nft set 联动，属独立功能域。
2. **F8 服务模板 / 常用端口预设**：前端预设即可，但会改首屏体积，需单独核预算。
3. **F7 Docker 端口防护**：依赖 container 插件联动，跨仓。
4. **真实 nat 下发复验**：需 root 环境；解除形状表约束需内核侧扩 `nat` 类型（跨仓动作）。
5. **`rulesSync` 的 IP 段只比对 allow4**：deny/allow6 段可扩展（当前只要 allow4 足以证明差异
   通道可用，扩全会增加宿主读取次数）。
