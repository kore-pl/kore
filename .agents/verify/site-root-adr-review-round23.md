# site 根进统一目录 · ADR-0069 §5 R1 复审报告（round23）

> 角色: architect · 日期: 2026-12-12 · 写域: 仅 `kore/docs/DECISIONS/0076-site-root-unified-dir-review.md`（新草案）与本报告
> 授权来源: 用户「启动站点根进统一目录的 ADR-0069 复审流程」
> 纪律: 未改任何现有 ADR（含 ADR-0069 accepted 原文）；未改源码 / 策略 / 索引 / 门禁脚本；未碰运行态（`bin/kored` / `.kore-local*` / `kore.service` / 8787）；未提交、未 push；未打印任何凭据；失败项记录原文、未原参数重试。

## 0. 结论

| 判据 | 结果 |
| --- | --- |
| R1 逐条核对 | **未闭环**：R1-a 策略未放行、R1-b 安全评审仅草案、R1-c 新 ADR 仅 proposed |
| 安全评审 | 7 项暴露面均有 file:line 证据与缓释措施；关键新增面是 **symlink 逃逸到 `<install>/config` / `data`**（F2）与 **属主/权限与 nginx 读权限冲突**（F1/F3） |
| 新 ADR 草案 | `kore/docs/DECISIONS/0076-site-root-unified-dir-review.md`，`proposed`，结论「条件性采纳：方向采纳、当前不放行」 |
| 完成判据 | R1 核对 + 安全评审 + 草案 + 报告落盘：齐备 |

## 1. 评审命令 / 只读证据

### 1.1 命令（均只读）

```bash
ls -1 kore/docs/DECISIONS/ | sort                  # 最大号 0075 → 新草案顺延 0076
ls -1 kore/.agents/verify/ | sort
find . -maxdepth 3 -name V1-GOALS.md
find . -path '*/.kore-local-state' -prune -o -type f \
  \( -name 'sites.go' -o -name 'roots.go' -o -name 'apply.go' \
     -o -name 'roots_test.go' -o -name 'clean_p1_test.go' -o -name 'nginxconf.go' \) -print
grep -n '/var/www\|SiteRoot' kore-plugin-backup   # 备份白名单
grep -n 'proposed\|状态:' kore/scripts/docs-check.sh kore/docs/DECISIONS/*.md
```

### 1.2 逐文件回读（file:line / 行段）

| 文件 | 回读段 | 关键事实 |
| --- | --- | --- |
| `kore/docs/DECISIONS/0069-site-default-root-var-www.md` | 全文 1–90 | accepted；§0/§2 默认 `/var/www/<domain>`；§3 A–E 被否项；§5 R1–R4；§6.1 REJECT/PASS 复跑 |
| `kore/docs/DECISIONS/0023-zero-intrusion.md` | 1–299（重点 §3.4 :83-102、§3.5 :104-116） | §3.4 C 在 :87；§3.4 B 清单 `changes.jsonl`；§3.5 五项豁免；§5 是被否方案汇总（非 C 所在节） |
| `kore/.agents/verify/portable-unified-dir-isolated-round23.md` | §4 :210-230、§6 :251-266 | 站点根代码核查表；结论「站点当前不能进统一目录，须 R1 + 新 ADR + 安全评审」 |
| `kore-plugin-site/sites.go` | :181-197 | `defaultRoot = "/var/www/%s"` at :191 |
| `kore-plugin-site/roots.go` | :37-79 | `defaultSiteRoot` 双返回值恒 false（:41-48）；`defaultSiteRootBase` = `/var/www`（:53-55）；hint :73-79 |
| `kore-plugin-site/apply.go` | :93-118 | 显式 `p.Root` 优先，空才用默认；`Root`/`DefaultRoot` 回报（:95-106） |
| `kore-plugin-site/roots_test.go` | :60-115 | 默认根写 `root /var/www/<domain>;`（:69-71）；显式 root 优先（:74-87）；默认过 v2、反例 `<tmp>/sites/<domain>` 被拒（:96-106） |
| `kore-plugin-site/clean_p1_test.go` | :45-61 | `default_root == "/var/www/off-saved.example.com"`（:55-56），注入 env 不改默认 |
| `kore/pkg/pluginapi/nginxconf.go` | :59-68、:616-623、:634-657 | `SiteRootPrefixes={"/var/www/"}`（:63）；`checkSiteRoot`（:617-623）→ `checkPathInPrefixes` 词法校验、无 realpath（:635-657） |
| `kore/internal/core/supervisor/start.go` | :145-198 | 插件数据根 `0700` + `chown kore-<id>`（:151-174）；`KORE_INSTALL_DIR` 注入（:194-195） |
| `kore-plugin-backup/config.go` 等 | :112、:447-448、`validate.go:112,157`、`entities.go:240-241,457-459` | 备份允许根默认 `/var/www, /etc/kore`；从 vhost 解析 `SiteRoot` 入备份计划 → 新根会被白名单拒绝 |
| `kore-plugin-ssl/internal/certs/paths.go` | :13-25（引自 portable 报告 §5） | 默认 `<KORE_INSTALL_DIR>/data/ssl`，已收口 |
| `kore/docs/V1-GOALS.md` | :47-51（G-14 兼容）、AGENTS G-22/G-06 | 协议破坏性改动须主版本 + ADR；优化层级；文档同步 |
| `kore/docs/DECISIONS/0075-...`、`0026`、`0029` | 头部 | ADR 模板；`proposed` 状态写法已确认 |

### 1.3 失败项（记录原文，未原参数重试）

首次用 glob 检索 `kore/docs/DECISIONS/*.md` 失败，原文（节选）：

```text
glob search failed (exit 2): rg: /home/pt/Work/GolandProjects/kore-pl/kore/.kore-local-state/plugin-data/runtime-php: IO error for operation on .../runtime-php: Permission denied (os error 13)
...（同类 permission denied 共 19 条 .kore-local-state 目录）
```

改用 `ls -1 <具体目录>` 完成检索；未对原命令原参数重试。该失败只影响文件枚举方式，不影响证据内容。

### 1.4 本卡验证记录（只读门禁，2026-12-12）

| 命令（cwd=kore/） | 退出码 | 关键输出 |
| --- | --- | --- |
| `bash scripts/docs-check.sh` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；结果「门禁通过（1 WARN 不阻断）」；WARN 为存量 docs/*.md 行数越界 12 份，非本卡引入（新草案 141 行，在 100–400 内） |
| `bash scripts/secret-check.sh` | 0 | `secret-check: 0 FAIL / 56 处匹配（占位写法 / grep 正则模式均合规，5 WARN）`；5 WARN 均为存量文件键名片段，非本卡引入 |
| `git status --short -- docs/DECISIONS/0076-... .agents/verify/site-root-adr-review-round23.md` | 0 | 两行 `??`：仅两个新增文件，无跟踪文件改动 |
| `read` 回读两文件头部 | 0 | ADR 头部 `状态: proposed` + 完整章节；报告头部角色 / 写域 / 纪律齐全 |

未跑构建 / 测试 / 真机 / 全量 `make check`：本卡不改代码；相关门禁由后续实现卡按 G-07 产出证据。

## 2. R1 逐条核对

| 子项 | 要求 | 当前事实 | 判定 |
| --- | --- | --- | --- |
| R1-a 策略放行 | 受控新策略/版本 | `nginxconf.go:63` 仅 `/var/www/`；`:616-623` + `:635-657` 只认该前缀；无 v3；ADR-0069 §6.1 REJECT 原文 | 未满足 |
| R1-b 安全评审 | 属主/权限/符号链接/暴露面/清单外写入完成 | 本报告 §3 与草案 §4 首次成文；未经 lead / 蓝军接受 | 草案已产出、未完成 |
| R1-c 新 ADR | 新开 ADR | 0076，`proposed` | 形式满足、裁决未满足 |

**放行判定：否。** 在 R1-a/b/c 全绿之前，site 默认根保持 `/var/www/<domain>`。

## 3. 安全发现

| # | 发现 | 严重度 | 证据 | 缓释（详见草案 §4） |
| --- | --- | --- | --- | --- |
| S1 | 降权 `kore-site` 写不进 `<install>/sites`，硬改默认会重演「默认 100% 失败」 | P0 | `start.go:146-174`；ADR-0069 §6.1 | 内核预置 domain 目录属主/权限，不在插件侧绕过 |
| S2 | 词法前缀不防软链；站点根进安装内后软链可把 `config/`（口令哈希）与 `data/`（state/token）经 HTTP 暴露 | **P0（新增暴露面）** | `nginxconf.go:635-657` 无 `EvalSymlinks` | realpath 逐段收口 + `disable_symlinks on` + alias 同约束 + 蓝军反例 |
| S3 | 插件数据根 `0700` 与 nginx worker 读权限冲突；放宽容错会破坏插件隔离 | P0 | `start.go:151-174` | docroot 独立 `0755/0644` 契约，真 nginx curl 验证，不用 `nginx -t` 代替 |
| S4 | docroot 在安装内属 A 圈，不应进 `changes.jsonl`；vhost 宿主写仍须保留 `#3` 条目 | P1（口径） | ADR-0023 §3.4 B/C、§3.5 | 不新增清单项；卸载不提示删站点内容 |
| S5 | backup 从 vhost 解析 root 后受自己的 `/var/www` 白名单拒绝 → 备份静默失效 | P1 | `backup/config.go:112,447-448`、`validate.go:112,157`、`entities.go:240-241,457-459` | 加入 `<install>/sites` 允许根 + 文案同步 + E2E |
| S6 | `<install>` 实测 `drwxrwxr-x`，同组用户可重命名/删除 `sites` 目录本身 | P1 | portable 报告 §2.4 `ls -la` | 生产 `<install>` 收紧 `0755`；`sites` 父目录不可被插件/同组写；拒绝 group-writable docroot |
| S7 | 协议兼容 / 优化层级 / 文档同步 | P1（门禁） | G-14、G-22、G-06；`V1-GOALS.md:47-51` | 设计层方案（注入 + 收口）；site minor bump + `requires_kore` 抬版；PLUGIN-PROTOCOL / DESIGN-CLEAN-SITE 同步由实现卡做 |

## 4. 草案摘要

文件：`kore/docs/DECISIONS/0076-site-root-unified-dir-review.md`（`proposed`）

- **结论**：方向采纳、当前不放行；批准推进 P1–P5 + F1–F7 前置，任一不可达则回退「固化 ADR-0069 现状」。
- **目标路径**：`<install>/sites/<domain>`（ADR-0023 §3.4 C 字面），**不**用 R1 举例的 plugin-data 子路径（0700 与 nginx 读冲突）。
- **关系**：对 ADR-0023 §3.4 C = 重申/兑现；对 ADR-0069 §2 #1 与 §1.2 #3 = 条件性修订（原文不动）；#2/#3/#4/#6 保留；§2 #5 是 task-64 写域约束非永久冻结；不触发 R2。
- **被否**：立即改默认、仅文档要求显式 root、通用放宽前缀、回退固化（条件分支）、v3（备选）、plugin-data 路径。
- **任务图**：D1 策略/SDK → D2 内核装配/属主 → D3 site 插件 → D4 backup → D5 测试 → D6 文档；本卡只到 D0。

## 5. 未验证项

1. **未跑构建 / 测试 / 真机 / 全量 \`make check\`**：本卡为文档评审、不改代码；只跑了只读文档门禁 docs-check / secret-check（§1.4，均 exit 0）。G-07 的构建 / 测试 / E2E 证据由后续实现卡产出，本报告不代跑、不宣称通过。
2. `disable_symlinks` 是否在受控指令白名单内：未核对 `nginxconf.go` 的指令表；若不在，须与 P2 一并补策略（草案 §4 F2 已标为待确认）。
3. realpath 收口放在受控写内还是外：未定位内核受控写执行点（`ValidateNginxVHostV2Fragment` 调用处）与写盘先后顺序；TOCTOU 窗口需蓝军实测。
4. `requires_kore` 抬版对存量 site 升级的影响：未核对 site `info.json` 当前区间与内核 VERSION；草案 §9 #4 标为复审条件。
5. 备份「外泄」边界：未验证把 `<install>` 整体加入 backup 允许根是否会暴露 state.db / 口令哈希；草案 §9 #3 要求更窄白名单。
6. 蓝军反例未跑：symlink → config / data / 兄弟目录、alias 等价映射、组用户删除 `sites` 目录三类攻击仅纸面推演。
7. site 前端 `default_root_base` 展示：只核到后端 `defaultSiteRootBase`（`roots.go:53-55`），未核前端是否有写死 `/var/www` 的展示文案（ADR-0069 §4 提到 `site.list.default_root_base`）。

## 6. 产物与纪律核对

- 新增：`kore/docs/DECISIONS/0076-site-root-unified-dir-review.md`、`kore/.agents/verify/site-root-adr-review-round23.md`（本报告）。
- 未改现有 ADR / 源码 / 策略 / 索引 / 门禁 / 运行态；未创建一次性脚本；未提交、未 push；未打印口令 / 哈希 / 会话凭据。
- 结论与证据已落文件（本报告 + ADR 草案），符合「会话结论不落文件即视为不存在」。
