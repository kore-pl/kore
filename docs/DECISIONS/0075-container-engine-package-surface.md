> 状态: accepted · 归属: architect（container-engine-package-surface）· 更新: 2026-12-08 · 里程碑: M5
> ADR 状态: accepted · 日期: 2026-12-08 · 决策者: lead · 关联: [ADR-0074](./0074-package-manager-root-surface.md)、[ADR-0022](./0022-root-command-shapes.md)、[ADR-0018](./0018-privilege-model.md)、[ADR-0023](./0023-zero-intrusion.md)、[ADR-0073](./0073-host-admin-root-surface.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3、[PARITY-MATRIX](../PARITY-MATRIX-2026-12.md) §8
> 纪律: 本 ADR 只登记证据、裁决、被否项、同步清单与复审条件；形状表（`pkg/pluginapi/rootpolicy.go`）由后续实现卡另改，本卡不动任何 `.go`、不提交、不碰运行态。`file:line` 相对 `kore` 仓根。

# ADR-0075：容器引擎包面——在 apt-get / dnf 受控形状上扩展引擎包闭集

## 0. 问题

container 插件的 D2「引擎安装 / 部署」目前只有 `install_hint` 文案与升级计划（`executed:false`），没有真实执行。按 [PARITY-MATRIX](../PARITY-MATRIX-2026-12.md) §8 的口径，「未达标」= 维度适用但缺失或**只有计划没有执行**，因此 D2 现状态不能被写成「已达标」；要达标必须有真执行与回读证据。

缺口的根因在受控命令形状面，不在插件意愿：

- [ADR-0074](./0074-package-manager-root-surface.md) 只给了数据库软件包的闭集：`pkg/pluginapi/rootpolicy.go:1036-1045` 的 `shapeManagedDBPackage` = `mysql-server | default-mysql-server | mariadb-server | postgresql | postgresql-1[0-9] | postgresql-server`，`docker.io` / `docker-ce` / `containerd.io` 均不在其中；
- 内核在执行点对追加参数再校验一次（`internal/core/privilege/service.go:220` 调 `ValidateRootAppendedArgv`），引擎包名即使声明通过，执行期也必被拒；插件只能如实返回 `E_UNSUPPORTED` 或给一段用户手抄的命令；
- [ADR-0074](./0074-package-manager-root-surface.md) §4 复审条件第 1 条明文规定：闭集外软件**不得直接放宽为通用包名**，须为该组单独定义闭集并补 ADR；`pkg/pluginapi/rootpolicy.go:151` 同样规定：增删命令或放宽形状属安全边界调整，必须同步 [PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §3.1.3 并新增 ADR。

本 ADR 就是这条扩展路径：只扩引擎包闭集，不改命令名、不改语句形状、不放宽通用包名。

## 1. 备选方案

| 方案 | 内容 | 为什么被否 / 是否采纳 |
| --- | --- | --- |
| A 只给计划面 | 维持 `install_hint` + 可复制命令（`executed:false`），不提供执行通道 | **否**：PARITY-MATRIX §8 判「未达标」，产品定位（服务器运维管理面板）与 D2 验收都不成立 |
| B 通用包名 | 让 `apt-get install` / `dnf install` 接受任意包名，只做字符集校验 | **否**：postinst / scriptlet 以 root 执行，装任意包 ≈ 任意 root 代码执行；与 ADR-0022「命令名 / 包名不是安全边界」直接冲突，且把已从形状表拿掉的 arbitrary exec 口开回来 |
| **C 扩闭集（采纳）** | 沿用现有 apt-get / dnf 语句形状，新增容器引擎包闭集 `docker.io \| docker-ce \| containerd.io`，包名仍走 Tail 逐位校验 | 与 ADR-0022 / ADR-0074 同一设计语言：风险可逐条列出、可测试锁定，不为未来软件包预开面；补上 D2 的真执行通道 |
| D 新 helper 二进制 | 写一个 root 的 `kore-pkg` / `kore-engine` 二进制造型化装包接口 | **否（作废）**：新增常驻 root 攻击面与独立发布 / 签名 / 升级链，每个子命令仍要逐条论证；与 ADR-0018 内核代理模型及 ADR-0023 零侵入冲突 |

## 2. 决策

采纳 **C**：在 ADR-0074 已定义的 `apt-get` / `dnf` 受控语句形状上新增一个**容器引擎包闭集**，供 container 插件 D2 真执行。不新增命令名（命令数仍 27），不新增语句形状，不新增执行机制；所有约束仍在 `pkg/pluginapi` 协议层。

### 2.1 语句形状与闭集

| 命令 | 声明 argv（info.json 固定） | Tail（运行期，逐位） | 引擎包用途 |
| --- | --- | --- | --- |
| `apt-get` | `update` | 无（禁止追加） | 元数据刷新，无包名 |
| `apt-get` | `install -y --no-install-recommends` | `shapeContainerEnginePackage`（恰好 1 个） | 安装引擎包 |
| `apt-get` | `install -y --only-upgrade --no-install-recommends` | `shapeContainerEnginePackage`（恰好 1 个） | 原地仅升级（非跨版本迁移） |
| `dnf` | `makecache` | 无 | 元数据刷新，无包名 |
| `dnf` | `install -y` | `shapeContainerEnginePackage`（恰好 1 个） | 安装引擎包 |
| `dnf` | `upgrade -y` | `shapeContainerEnginePackage`（恰好 1 个） | 原地仅升级（非跨版本迁移） |
| `apt-get` / `dnf` | `remove -y` | 仅 `shapeManagedDBPackage`，**不认引擎包** | 不开放引擎卸载（见 §2.2 第 5 条） |

新闭集（新增 shape，名字 `shapeContainerEnginePackage`）：

```
docker.io | docker-ce | containerd.io
```

`podman` **不纳入**：无真实消费者，且「未使用的包不进表」是 ADR-0022 / ADR-0074 的既有口径。数据库闭集 `shapeManagedDBPackage` 原文不变，两个闭集并列、互不放宽。

### 2.2 逐条安全面

1. **不加命令名、不加执行机制**：仍走 ADR-0018 的内核代理 root 动作 + ADR-0022 的「子命令 + 参数形状」两级校验；命令数仍 27，插件进程依然永不获得 root。
2. **闭集而非通用包名**：Tail 只接受上述 3 个包名，逐位校验（声明层 + 执行层各一次）；闭集外（含 `podman`、任意包名）如实 `E_UNSUPPORTED`，不绕道字符集校验。
3. **拒绝面不放松**：`-o` / `--force-yes` / `--allow-unauthenticated` / `-t`、`dist-upgrade` / `upgrade`（不带包名）、`purge` / `autoremove` / `distro-sync`、版本钉、通配符、架构后缀、多包，全部沿用 ADR-0074 §2.1 的拒绝口径。
4. **安装进账本可回滚**：引擎安装动作必须 `writes_host=true` + `target` + `purge_kind=package.remove`（ADR-0023 §12、ADR-0074 §5.2），成功后内核在 `changes.jsonl` 追加可回滚记录；执行前必须确认目标引擎包未安装，否则回滚会误删用户已装软件。begin/end 提权审计照旧保留。
5. **不开放引擎卸载与跨版本升级迁移**：`remove` 形状的 Tail 不认引擎包；不新增类似 `pg_upgradecluster` 的迁移工具。原地 `only-upgrade` / `dnf upgrade -y <pkg>` 只更新当前闭集包，不承诺跨大版本数据迁移；需要卸载 / 回滚执行或迁移时，按 §5 先补新 ADR。
6. **错误语义诚实**：无闭集命中 `E_UNSUPPORTED`；dnf 外部仓库缺包 / 装不上回 `E_UPSTREAM`；执行后必须回读包版本，**未变化不得报告成功**，也不得把 `install_hint` 文案冒充执行结果。
7. **装引擎 ≠ 容器编排**：本 ADR 只为引擎软件安装补执行通道；集群 / 多机 / 编排仍属 G-11 明确不做，不因本 ADR 重开。

### 2.3 与 ADR-0074 的边界

本 ADR 是**追加式扩展**：ADR-0074 的语句形状、`writes_host` 取舍、数据库卸载 / 回滚与 PostgreSQL 跨版本路径一字不改；其 §4 复审条件继续有效。引擎包只复用已裁决的语句形状，不修改 `shapeManagedDBPackage` 的闭集定义。

### 2.4 全链同步清单

| 环节 | 落点 | 本 ADR 的动作 |
| --- | --- | --- |
| 形状表 | `pkg/pluginapi/rootpolicy.go:1036-1045`（并核对 `:151` 注释纪律） | 新增 `shapeContainerEnginePackage` 并挂到 apt-get / dnf 的安装与仅升级语句 Tail；**本卡不改 `.go`，交后续实现卡** |
| 协议真源 | `docs/PLUGIN-PROTOCOL.md` §3.1.3 包管理面 | 补一句闭集扩展指向本 ADR，不复制大段；本卡已改 |
| 前序 ADR | `docs/DECISIONS/0074-package-manager-root-surface.md` 文末 | append-only 注记「本 ADR 扩展闭集，其余继续有效」；本卡已改 |
| 判断留痕 | `.agents/LOG/DECISIONS.md` G-23 | 新增一行，含被否选项与依据；本卡已改 |
| 插件侧 | `kore-plugin-container`：`info.json` 的 root_actions、安装 / 仅升级执行与回读、错误语义单测 | 后续实现卡；本卡不写插件仓、不碰运行态 |
| 对标矩阵 | `docs/PARITY-MATRIX-2026-12.md` D2 行 | 待真执行 + 回读证据齐备后由对应卡更新；本卡不代写、不提前改判 |

## 3. 被否项

- **A 只给计划面**：PARITY-MATRIX §8 明写「只有计划没有执行」= 未达标，等于承认 D2 缺失。
- **B 通用包名**：apt/dnf 的 postinst / scriptlet 以 root 运行，任意包 ≈ 任意 root 代码执行；ADR-0022 已否决「命令名即边界」，包名同理。
- **D 新 helper 二进制**：多一个常驻 root 攻击面与发布 / 签名链，违反 ADR-0023 零侵入，且子命令仍要逐条论证。
- **引擎卸载 / 回滚执行**：回滚需重装旧版本，当前无法保证；不得伪造回滚信息（沿用 ADR-0074 §5.2 口径）。
- **跨版本升级迁移**：新工具可迁移 / 删除引擎运行数据，属高影响面，必须独立 ADR + 用户显式确认。
- **podman 与任何闭集外引擎**：无消费者，且属 ADR-0074 §4 的复审条件，必须新 ADR。

## 4. 检查方法

```bash
bash scripts/docs-check.sh          # 期望 exit 0
bash scripts/log-check.sh           # 期望 exit 0
grep -rn "0075" docs/DECISIONS docs/PLUGIN-PROTOCOL.md .agents/LOG/DECISIONS.md
git diff --stat                     # 已跟踪文件仅本 ADR 之外的三份；新 ADR 未跟踪，用下一条核对
git status --short -- docs/DECISIONS/0075-container-engine-package-surface.md docs/DECISIONS/0074-package-manager-root-surface.md docs/PLUGIN-PROTOCOL.md .agents/LOG/DECISIONS.md
```

grep 口径：命中应落在本 ADR、ADR-0074 文末注记、PLUGIN-PROTOCOL §3.1.3 的一句扩展、DECISIONS 台账的一行，共四文件；不得出现在 `.go` 或其他文档。本卡只跑文档 / 台账门禁；形状表实现后的单测（闭集内放行、闭集外与危险参数全拒、账本回滚、回读失败不伪造成功）由后续实现卡跑，本卡不代跑也不宣称其通过。

## 5. 复审条件（任一触发即重审，必须新 ADR）

1. 新增引擎包（如 `podman` 或其他发行版包名变体）——须为该包单独定义闭集并补 ADR，不得放宽为通用包名。
2. 需要引擎卸载 / 回滚执行（含在 `remove` 形状挂引擎包）——须新 ADR 并给出可信回滚口径，不得伪造。
3. 出现通用包名诉求（任意包名、版本钉、通配符、多包）——须新 ADR；默认否决，与 ADR-0022 冲突。
4. 需要引擎跨版本升级迁移，或包管理器超出 apt / dnf（如 apk / pacman）且有真实消费者——须新 ADR。
5. 容器编排边界变化（G-11 重开）——须新 ADR，本 ADR 不隐含授权。

## 6. 验证记录（2026-12-08，本卡）

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `make docs-check` | 0 | `docs-check: 5 pass, 1 warn, 0 fail`；WARN 为存量 docs/*.md 行数越界，非本卡引入 |
| `bash scripts/log-check.sh` | 0 | `log-check: 8 pass, 0 warn`；DECISIONS 条目 132 |
| `grep -rn "0075" docs/DECISIONS docs/PLUGIN-PROTOCOL.md .agents/LOG/DECISIONS.md` | 0 | 命中四文件：ADR-0075 本体、ADR-0074 文末注记、PLUGIN-PROTOCOL §3.1.3、G-23 台账 |
| `git diff --stat` | 0 | 三份已跟踪文档各 +1 / +4 / +1；新 ADR 未跟踪，另用 `git status --short -- <四路径>` 核对 |

形状表与插件侧实现未在本卡执行，其验证由后续实现卡产出；本卡不代跑、不宣称通过。
