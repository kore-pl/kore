> 状态: architect 评审报告（ADR-0076 §9 复审产物核对）· 归属: architect（site-root-k2-adr / round23）· 日期: 2026-12-12
> 对象: `kore/docs/DECISIONS/0079-site-root-controlled-dir-action.md`（**proposed**）
> 纪律: 只读核对 + 两份交付落盘；不改任何现有 ADR / 源码 / 测试 / 门禁 / 配置 / 索引 / 运行态；不提交 / push / tag；失败项记录原文不重试；不打印凭据；不改 BOARD / LOG。命令只读。

# ADR-0079 草案评审报告（K2 · ADR-0076 §9 复审 · round23）

## 1. 结论

- 新 ADR 草案已落盘：`kore/docs/DECISIONS/0079-site-root-controlled-dir-action.md`，状态 **proposed**，未预断 lead 裁决。编号核对：`kore/docs/DECISIONS/` 现有最大号为 `0078-server-management-panel-is-a-plugin.md`，`0079` 未占用，顺延使用（无需 0080）。
- 多选一已完成：A（新增强控目录预置 root-action）= **推荐**；B（保持 `/var/www` + 显式 root 逃生口）= 回退分支；C1–C8 = 逐条否决。
- 推荐 A 的四维理由（删目录即删干净 / 零侵入 / 薄壳红线 / 跨仓代价）已写入草案 §3.1；实施任务图 R1–R6 与 G-15 四仓 tag 顺序见草案 §3.2/§3.3。
- **未验证项如草案 §6.2 所列**：本轮为文档评审，未跑构建 / 测试 / VM / 真 nginx E2E / 蓝军反例；不宣称任何门禁通过。

## 2. 必读清单核对（file:line）

| 必读项 | 核对位置 | 关键事实 |
| --- | --- | --- |
| ADR-0076 §3 P1–P5 | `0076-site-root-unified-dir-review.md:42-52` | P1 `SiteRootPrefixes` 运行时注入、P2 realpath 收口、P3/P4 site 默认与提示动态化、P5 协议字段形状不变 |
| ADR-0076 §4 F1/F2/F3/F5/F6/F7 | `0076:54-64` | F1 内核预置 domain 目录属主 `kore-site`/`0755`；F2 软链暴露 `config/`/`data/`；F3 docroot `0755/0644` 独立契约；F5 backup 白名单；F6 拒 group-writable；F7 `requires_kore` 抬版 |
| ADR-0076 §5 D 回退分支 | `0076:66-75` | D = 保持 `/var/www` + 显式 root 逃生口，仅当前置不可达时启用 → 草案 §2 方案 B |
| ADR-0076 §9 五条复审条件 | `0076:101-107` | ①realpath 软链逃逸 ②属主契约 E2E ③backup 白名单 ④`requires_kore` 升级 ⑤用户规范变化 → 草案 §4 五条 + G-22 第六条 |
| ADR-0076 §10 任务图 | `0076:109-136` | D1→D2→D3→D4→D5→D6 顺序硬约束 → 草案 R1–R6 对齐 |
| D2 报告 §3 G-22 判定 | `site-root-d2-round23.md:49-64` §3.1/§3.2 | 四路径 A（G-01）/ B（生产不可达）/ C（F6）/ D（唯一可行但需改 `pkg/pluginapi` + G-14 + `requires_kore` + D3/D4 + 新 ADR） |
| D2 报告 §3.3 新 ADR 前置与四仓代价 | `site-root-d2-round23.md:66-72` | 受控写闭集扩展 / domain 不透明参数 / G-14 协议动作 / backup 与 E2E 配套 / 跨仓代价 |
| `rootpolicy.go:680` `shapeKorePath` | `pkg/pluginapi/rootpolicy.go:680-682` | 只认 `^/(?:etc|var/lib|var/log|run)/kore(...)$`，**无 `<install>/sites`** |
| `rootpolicy.go:251-257` `chown`/`chmod` | `pkg/pluginapi/rootpolicy.go:251-259` | 受控原语只 `shapeOctalMode` + `shapeKorePath`；`673-678` 三位八进制拒 setuid |
| thin-shell 词表 | `scripts/thin-shell-check.sh:112-127` | K1 只精确中性化 5 个 token；红线 1/2 独立扫描不放宽 → 草案 §2.1/§3.2 R2-c 沿用同口径 |
| site `info.json` `requires_kore` | `kore-plugin-site/info.json:4,13-75,107` | `version=0.11.1`、`requires_kore=">=0.1.15 <0.2.0"`、`RootAction` 现有四声明（`rootaction.go:18-61`）无目录预置 |
| `sites.go:191` `defaultRoot` | `kore-plugin-site/sites.go:190-191` | `defaultRoot = "/var/www/%s"`，动态化属 R3-b |
| ADR-0023 §3.5 五项豁免 | `0023-zero-intrusion.md:104-116` | 五项一字不改；安装内 docroot 属 A 圈，不新增安装外写入 |
| G-14 协议兼容口径 | `kore/AGENTS.md` G-14 + `V1-GOALS.md:47-51` | `requires_kore` 必声明；破坏性改动须主版本递增 + ADR → 草案 §2.5 抬版幅度与蓝军分支 |

## 3. 四重约束判定（草案 §1.1 对应）

1. **G-01**：内核维护 domain 词表 = 违薄壳红线；thin-shell K1 的 5-token 精确豁免是「通用安装路径 / SDK 符号」先例，不是业务域名词表通行证。→ domain 只能作运行时不透明参数。
2. **G-14**：`RootAction`（`rootaction.go:18-61`）无目录预置声明，`ValidateRootAction`（`:214`）拒未知字段；严格解码先例 `handlers_rootaction.go:162`。新动作必须 `pkg/pluginapi` + site `info.json` + `requires_kore` 抬版 → 超出 D2 写域。
3. **零侵入**：既有 `shapeKorePath` 是宿主目录闭集；顺手扩到 `<install>/sites` 会让插件 `chown`/`chmod` 任意安装内路径且仍无 `mkdir`（`filewrite.go:500` 的 `MkdirAll` 只服务自身备份目录）。新动作必须独立形状 + `writes_host=false` + 不进 `changes.jsonl`。
4. **F6**：TEST-8 原文明证 group-writable 父目录可劫持；TEST-6 对照 0755 父目录插件不可改名/删除；TEST-1 证明插件自建 `mkdir` `Permission denied`。→ 只能由内核（安装用户身份）预置。

**D2 VM 实测原文**（`k2-contract.log:2-20`）已逐字引入草案 §1.2：TEST-1 `REJECT mkdir: cannot create directory ... Permission denied`；TEST-2/3/4/5 契约 WORKS；TEST-7/8 group-writable 被拒且有劫持风险。判读：契约形状可行，**生产落地路径不可行**。

## 4. 多选一与推荐（草案 §2–§3）

| 方案 | 判定 | 关键依据 |
| --- | --- | --- |
| A 新增强控目录预置 root-action | **推荐** | 唯一同时满足用户规范 / G-01 / 零侵入 / F6；形状：精确 target 正则、三位 mode、owner 由插件身份派生、realpath 收口、幂等冲突拒绝、审计 begin/end、`changes.jsonl` 不登记 |
| B `/var/www` + 显式 root | 回退分支 | 零代价但违反统一目录规范与 ADR-0023 §3.4 C；仅 §4 触发时启用 |
| C1 内核只建父、插件建子 | 否决 | TEST-1 `Permission denied`，无插件侧 `mkdir` |
| C2 父目录交插件 / group-writable | 否决 | F6 + TEST-8 劫持 + TEST-6 父目录可被删 |
| C3 内核枚举 domain | 否决 | G-01 业务域名词表入内核 + thin-shell 命中 |
| C4 `setfacl` / ACL | 否决 | 不在 `rootpolicy.go` 闭集；语义等价 group-writable |
| C5 软链 / bind mount | 否决 | F2 把 `config/`/`data/` 经 HTTP 暴露 |
| C6 扩 `shapeKorePath` 复用 `chown`/`chmod` | 否决 | 混淆 A 圈与宿主受控闭集；仍无 `mkdir`，解决不了 TEST-1 |
| C7 worker 以 `kore-site` 读 0700 plugin-data | 否决 | 推翻 ADR-0018 / ADR-0023 §3.2 per-plugin uid 与 nginx 降权模型 |
| C8 共享 docroot 无 domain 子目录 | 否决 | 破坏 vhost `root` 语义与站点隔离；backup 逐站解析失效 |

**四维评估**（草案 §3.1）：A 在「删目录即删干净 / 零侵入 / 薄壳红线」三维全优，仅跨仓代价最高——该代价显性、一次性、可 G-15 审计；B/C 的代价是长期违反产品承诺或留下安全暗门。

## 5. G-14 抬版幅度（草案 §2.5）

- 当前：内核 `Makefile:28` `VERSION ?= 0.1.18`（仓库最高 tag `v0.1.17`）；site `info.json:107` `requires_kore=">=0.1.15 <0.2.0"`，`:4` `version=0.11.1`。
- 推荐：新原语属**加法**，不强制主版本递增；内核 `0.1.18 → 0.1.19`，site `requires_kore` 下界抬到 `>=0.1.19`（上界 `<0.2.0` 不变），site `0.11.1 → 0.12.0`（minor，ADR-0076 §4 F7）。
- 蓝军分支：若新字段对 `info.json` 解码构成破坏性变更，则按 G-14 走内核 `0.2.0` + site 上界 `<0.3.0`——**由 lead 裁决，本卡不预断**。

## 6. 任务图与四仓顺序核对（草案 §3.2/§3.3）

- 任务图 R1（SDK 形状 / 校验 / 策略）→ R2（内核通用装配 + 审计 + thin-shell 精确豁免）→ R3（site `info.json` / `requires_kore` / `defaultRoot` / dist）∥ R4（backup 白名单）→ R5（真 nginx E2E + 反例 + 存量升级 + 独立蓝军，G-09 不复用实现者）→ R6（协议文档 / LOG / BOARD / release）。
- 硬约束：R5 未全过、R2 未发版前 site 默认根不得切换（重演 ADR-0069 F4 的风险）。
- G-15 五步顺序：`kore/pkg/pluginapi` tag → `kore` 内核 `v0.1.19` → `kore-plugin-site v0.12.0` → `kore-plugin-backup v0.7.1`（按语义化判定）→ `kore-plugins` 索引 tag（永远最后，`WORKFLOW.md:169`）。变更集 id 建议 `site-root-k2-controlled-dir`，由 R6 在 BOARD 登记；本卡未登记、未提交、未 push、未打 tag。

## 7. 完成判据核对（用户五项）

| 判据 | 状态 | 落点 |
| --- | --- | --- |
| 新 ADR 草案（`proposed`）+ 评审报告落盘 | ✔ | 草案 §0 / 本报告 §1 |
| 多选一含被否项 | ✔ | 草案 §2（A/B/C1–C8，逐条依据） |
| 明确推荐与回退条件 | ✔ | 草案 §3.1 推荐 A；§4 六条回退/重审条件 |
| 实施任务图 | ✔ | 草案 §3.2 R1–R6 + 顺序硬约束 |
| 四仓顺序 | ✔ | 草案 §3.3 G-15 五步（含 SDK 嵌套 tag + 索引最后） |
| 问题重述四重约束 + VM 实测原文 | ✔ | 草案 §1.1/§1.2 |
| `file:line` 证据 / 未验证项 | ✔ | 草案 §6 / 本报告 §2、§8 |

## 8. 未验证项

- 本轮未跑 `gofmt` / `go vet` / `go test` / `-race` / `make check` / VM / 真 nginx + `curl` E2E / 蓝军反例；无任何门禁通过声明。
- `k2-contract.log` TEST-2–8 仅为**契约形状验证**（真实系统用户 + 权限），非 K2 生产代码路径测试。
- 新原语攻击面尚未被蓝军证伪或确认（草案 §4 #2）；`disable_symlinks on` vhost 落位、backup 白名单、存量升级路径、TOCTOU、macOS 祖先软链 fail-closed 代价均未验证。
- 失败项：本轮无工具调用失败需要重试；`glob` 曾因运行时目录（`kore/.tmp/portable-migration-backup/**`、`kore/data/plugin-data/**`）权限拒绝而返回 IO error，已改用定点 `ls` / `read` / `grep` 完成定位，未原参数重试，原文已记录于此。

## 9. 纪律核对

- 写域：仅 `kore/docs/DECISIONS/0079-site-root-controlled-dir-action.md` + 本报告；未改 ADR-0076 / 0069 / 0023 / 0028 / 0052 原文，未改源码 / 测试 / 门禁 / 配置 / 索引 / LOG / BOARD / 运行态。
- 未提交、未 push、未打 tag；未打印凭据；状态 `proposed`，未替 lead 裁决。

## 10. 证据索引

- 草案：`kore/docs/DECISIONS/0079-site-root-controlled-dir-action.md`（223 行）。
- 本报告：`kore/.agents/verify/site-root-k2-adr-round23.md`。
- 判定源：`kore/.agents/verify/site-root-d2-round23.md` §3（`:49-72`）/ §3.4（`:74-100`）；`kore/.agents/specs/0012-site-root-d2/evidence/ubuntu-noble/k2-contract.log`（`:2-20`）。
- 源码 / ADR 索引见草案 §6.1 与本报告 §2。
