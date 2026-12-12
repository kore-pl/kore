> 状态: D1 实现完成待审（未放行 D2）· 归属: implementer（site-root-d1）· 日期: 2026-12-12 · 依据: ADR-0076（proposed）§3 P1/P2、§4 F2
> 写域: 仅 kore/pkg/pluginapi/nginxconf.go、kore/pkg/pluginapi/nginxconf_siteroot_test.go；报告本文件。未改 cmd/internal、未改插件仓、未改 ADR 原文、未改 info.json/索引/版本/门禁脚本、未碰运行态、未提交、未 push、未打 tag。

# 站点根 D1：SDK 策略注入与 realpath 安全收口（round23）

## 1. 结论先行

D1 的 P1（运行时注入）与 P2（realpath 收口）**已实现、已验证、待 lead 审阅**。判定要点：

- **软链逃逸被真正挡住**：用 `t.TempDir()` 建真目录 + 真 `os.Symlink`，root 与 alias 两条链上，指向 `<install>/config`、`<install>/data`、兄弟目录 `<install>/sites-evil`、`/etc`、`/`、悬空软链共 6 类 × 2 指令 = 12 条反例全部 REJECT，错误同时带原文与解析后真实路径。没有用字符串 mock 冒充解析。
- **既有站点不回归**：`DefaultNginxPolicy()` 仍为 `[]string{"/var/www/"}`；未注入时 `/var/www/d.example.com` 的 root/alias 继续通过；注入后 `/var/www/` 仍合法（集合扩大而非替换，ADR-0076 §8）。
- **放行判定：不放行 D2**。按 ADR-0076 §0/§2，R1-a/b/c 的裁决与蓝军反例须由 lead 完成；本报告只到「实现完成待审」，不是裁决，也不是发版许可。

> 验证环境说明：任务卡明确指定 `GOCACHE=kore/.tmp/gocache-deps-container`（工作区内可写目录）与 `cd kore/pkg/pluginapi && GOWORK=off go vet/go test` 原文命令，故本轮按该明确指令在宿主机执行；这是纯 Go 单元测试，未装包、未改系统配置、未触碰 `.kore-local*` / `data/` / `bin/kored` 等运行态资产。

## 2. P1：运行时注入 helper

**API**：`pluginapi.NginxPolicyWithSiteRoots(siteRoots []string) NginxPolicy`（`nginxconf.go:89`）

D2 接线形态：

```go
policy := pluginapi.NginxPolicyWithSiteRoots([]string{installDir + "/sites"})
```

设计要点（与 `FileWriteOptionsWithDirs` 同范式）：

| 维度 | 口径 |
| --- | --- |
| 默认值 | 基于 `DefaultNginxPolicy()` 派生；该函数本身**继续只含** `/var/www/`，不触发 ADR-0069 §5 R2 |
| 其它字段 | `FastCGIDirs` / `ForbiddenProxyPorts` / `MaxDirectives` / 空的 `CertPrefixes` 与 `AuthFilePrefixes` 逐字段原样保留；测试用整结构 `reflect.DeepEqual` 锁定 |
| 合并语义 | 注入目录与 `/var/www/` **合并而非替换**（ADR-0076 §8「合法默认集合是扩大而非替换」），既有 `/var/www` 站点不迁移 |
| 目录规范化 | 复用现成的 `normalizeFileWritePrefixDirs`：绝对、无 `$`/反斜杠/控制字符/`..` 段、非根、补尾斜杠；补尾斜杠挡 `<install>/sites-evil/` 前缀边界；非法条目逐条丢弃、等价写法去重 |
| 失败口径 | 全非法时只有默认 `/var/www/` 生效——不放宽；helper 自身纯词法，不 stat、不解析软链（与 `filewrite_dirs.go` §4 一致） |

## 3. P2：realpath 收口实现与边界

链路：`checkSiteRoot`（`nginxconf.go:653`）与 `checkAlias`（:662）不再直连 `checkPathInPrefixes`，改走 `checkSitePathInPrefixes`（:701）= **词法门 → realpath 门**。

1. **词法门**（`checkPathInPrefixes` 未改动）：`$` 变量 / 绝对 / `path.Clean` 规范 / 非 `/` / 白名单非空 / 前缀 + `len(value)>len(prefix)`。
2. **realpath 门**（`checkRealpathInPrefixes` :712）：`filepath.EvalSymlinks` 解析后，结果必须仍严格落在某个允许前缀内；前缀自身含软链（macOS `/tmp → /private/tmp` 类）时，同时接受其解析后前缀，避免把真实站点误判成逃逸。拒绝信息格式：`原文 %q → 真实路径 %q（允许：…）`，并带 `fail-closed` 字样。
3. **不存在目标**（`evalSymlinksAllowMissing` :748）：`EvalSymlinks` 返回 ENOENT 时，向前找最长存在祖先做 `EvalSymlinks`，再拼接未存在部分的字面量；这样「尚未建目录的新站点」不被误拒，而中间目录的软链仍被解析。末段自身是**悬空软链**时先 `Lstat`+`Readlink` 解析其目标再回退，防止被「最长存在前缀」洗成字面路径。
4. **fail-closed**：非 ENOENT 错误（EACCES / ELOOP / Readlink 失败 / 连 `/` 都解析不了）一律原样返回并拒绝，不静默放行；测试用自指软链实测 `EvalSymlinks: too many links` → REJECT。
5. **范围收口**：只对 `root`/`alias` 启用。证书 / 口令文件 / FPM socket 仍走原来的纯词法 `checkPathInPrefixes`，避免把启动期「目录尚未创建」变成安全条件（`filewrite_dirs.go` §4 的既定口径）。
6. **不引入第三方依赖**（无新 import 除标准库 `os`/`path/filepath`），**无 goroutine / ticker / 定时器**，协议字段形状与指令 allowlist 均未变（G-14 零变更）。

**已知残余（不宣称消灭）**：校验时刻之后软链被替换仍属 TOCTOU（ADR-0076 §7 已登记）；`disable_symlinks` 白名单核对属 D2 合约，本卡不改策略指令表。

## 4. 正反例矩阵

正例（全部 PASS）：

| 用例 | 条件 | 结果 |
| --- | --- | --- |
| 安装内 `<install>/sites/d.example.com` root | 真实目录 + 注入 | PASS |
| 同上 alias | 真实目录 + 注入 | PASS |
| 尚未创建的 `pending.example.com` root/alias | 最长存在前缀回退 | PASS |
| 前缀内真软链 `link.example.com → real.example.com` | 目标仍在前缀内 | PASS |
| `/var/www/d.example.com` root/alias | 未注入（默认） | PASS |
| `/var/www/d.example.com` root/alias | 注入后（集合扩大） | PASS |

反例（逐条 REJECT，见 §5 证据）：

| 类别 | 用例 | 命中门 |
| --- | --- | --- |
| 软链逃逸 | → `<install>/config`（含哨兵文件 admin.hash） | realpath，root + alias 各 REJECT |
| 软链逃逸 | → `<install>/data`（含哨兵文件 state.db） | realpath，root + alias 各 REJECT |
| 软链逃逸 | → 兄弟目录 `<install>/sites-evil` | realpath，root + alias 各 REJECT |
| 软链逃逸 | → `/etc`、→ `/` | realpath，root + alias 各 REJECT |
| 软链逃逸 | 悬空软链 → 尚不存在的 `<install>/config-missing` | realpath，root + alias 各 REJECT |
| fail-closed | 自指软链（软链环） | `realpath 解析失败（fail-closed）` |
| 词法 | `$` 变量、相对路径、`../` 逃逸、尾斜杠、重复分隔符 | 词法门 |
| 词法 | `root /`、前缀本身、前缀边界 `sites-evil/`、`/etc` | 词法门 |
| 词法 | 白名单为空（`SiteRootPrefixes=nil`） | `白名单为空 … fail-closed` |

## 5. 验证证据（命令 + 退出码 + 关键输出）

统一前置：

```
cd /home/pt/Work/GolandProjects/kore-pl/kore/pkg/pluginapi
export GOCACHE=/home/pt/Work/GolandProjects/kore-pl/kore/.tmp/gocache-deps-container
```

| 命令 | 退出码 | 关键输出 |
| --- | --- | --- |
| `gofmt -l .` | 0 | 无输出（全部已格式化） |
| `GOWORK=off go vet ./...` | 0 | 无诊断 |
| `GOWORK=off go test -count=1 -timeout 200s ./...` | 0 | `ok github.com/pengtang1024/kore/pkg/pluginapi 0.034s` / `ok …/pluginapitest 0.007s` |
| `GOWORK=off go test -race -count=1 -timeout 200s ./...`（附加） | 0 | 两包 ok，零 DATA RACE |
| `GOWORK=off go test -count=1 -timeout 200s -v -run 'TestNginxPolicyWithSiteRootsKeepsDefaults\|TestSiteRoot' .` | 0 | `--- PASS` ×7 + 全部 REJECT 行，`PASS` / `ok … 0.009s` |

新增用例名（全部 PASS）：

```
--- PASS: TestNginxPolicyWithSiteRootsKeepsDefaults (0.00s)
--- PASS: TestSiteRootInstallDirRootAndAliasAccepted (0.00s)
--- PASS: TestSiteRootDefaultVarWWWStillAccepted (0.00s)
--- PASS: TestSiteRootSymlinkEscapeRejected (0.00s)
    --- PASS: …/软链到_<install>/config/root (0.00s)
    --- PASS: …/软链到_<install>/config/alias (0.00s)
    --- PASS: …/软链到_<install>/data/root (0.00s)
    --- PASS: …/软链到_<install>/data/alias (0.00s)
    --- PASS: …/软链到兄弟目录_<install>/sites-evil/root (0.00s)
    --- PASS: …/软链到兄弟目录_<install>/sites-evil/alias (0.00s)
    --- PASS: …/软链到_/etc/root (0.00s)
    --- PASS: …/软链到_/etc/alias (0.00s)
    --- PASS: …/软链到_//root (0.00s)
    --- PASS: …/软链到_//alias (0.00s)
    --- PASS: …/悬空软链到尚不存在的_<install>/config-missing/root (0.00s)
    --- PASS: …/悬空软链到尚不存在的_<install>/config-missing/alias (0.00s)
--- PASS: TestSiteRootRealpathResolveErrorFailClosed (0.00s)
--- PASS: TestSiteRootLexicalRejects (0.00s)   # 9 个子用例全 PASS
--- PASS: TestSiteRootEmptyPrefixesFailClosed (0.00s)
```

反例 REJECT 关键行（原文 → 真实路径均逐条输出，路径中 `<tmp>` 为本轮 `t.TempDir()` 实例）：

```
REJECT 软链到 <install>/config/root: … root 站点根 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/escape-0.example.com" → 真实路径 "<tmp>/config"（允许：/var/www/、<tmp>/sites/）
REJECT 软链到 <install>/config/alias: … alias alias 目标 解析符号链接后落在允许前缀外（fail-closed）：原文 "<tmp>/sites/escape-0.example.com" → 真实路径 "<tmp>/config"（允许：…）
REJECT 软链到 <install>/data/root: … → 真实路径 "<tmp>/data"（…）
REJECT 软链到 <install>/data/alias: … → 真实路径 "<tmp>/data"（…）
REJECT 软链到兄弟目录 <install>/sites-evil/root: … → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链到兄弟目录 <install>/sites-evil/alias: … → 真实路径 "<tmp>/sites-evil"（…）
REJECT 软链到 /etc/root: … → 真实路径 "/etc"（…）
REJECT 软链到 /etc/alias: … → 真实路径 "/etc"（…）
REJECT 软链到 //root: … → 真实路径 "/"（…）
REJECT 软链到 //alias: … → 真实路径 "/"（…）
REJECT 悬空软链到尚不存在的 <install>/config-missing/root: … → 真实路径 "<tmp>/config-missing"（…）
REJECT 悬空软链到尚不存在的 <install>/config-missing/alias: … → 真实路径 "<tmp>/config-missing"（…）
REJECT 软链环/fail-closed: … root 站点根 realpath 解析失败（fail-closed）：原文 "<tmp>/sites/loop.example.com" —— EvalSymlinks: too many links
REJECT 变量: … 站点根 不接受变量（"<tmp>/sites/$domain"）：路径必须可静态判定
REJECT 点点逃逸 / 尾斜杠 / 重复分隔符: … 必须是规范路径（拒绝 .. / 重复分隔符 / 尾斜杠）
REJECT 根目录: … 拒绝 /（会把整机根目录当站点根，ADR-0052 §2 #1）（当前 "/"）
REJECT 前缀本身: … 不在允许前缀内："<tmp>/sites"（…）
REJECT 前缀边界兄弟目录: … 不在允许前缀内："<tmp>/sites-evil/d.example.com"（…）
REJECT 宿主 /etc: … 不在允许前缀内："/etc"（…）
REJECT 白名单为空: … 白名单为空（运行时未注入允许目录，fail-closed）："/var/www/d.example.com"
```

## 6. 写域核对

```
cd kore && git status --short -- pkg/pluginapi/
 M pkg/pluginapi/nginxconf.go
?? pkg/pluginapi/nginxconf_siteroot_test.go
```

改动位置：`nginxconf.go:3-12`（两个标准库 import）、:72-106（helper）、:653/:662（两条调用链）、:695-790（realpath 收口四函数）。测试新文件 274 行。**写域外零改动**；未提交、未 push、未打 tag。

## 7. 放行判定

- D1 自身完成判据：vet 0 / test 0 / 12 条软链反例全 REJECT / 默认仍 `/var/www/` / 报告落盘 —— **全部满足**。
- **是否放行 D2：否，仅「实现完成待审」。** ADR-0076 仍为 proposed；R1-b 的 lead 裁决 + 蓝军反例（尤其 §9 #1 realpath 能否在 v2 受控写内挡住软链逃逸）尚未完成；F1/F3 属主与 nginx 读权限、F5 backup 允许根、`disable_symlinks` 白名单核对属 D2–D4 合约，本卡不做也未改相关策略。
- 下一步：lead 审阅本报告与 diff → 视裁决决定 D1 是否发版（SDK tag 不在本卡权限内），再决定是否派 D2。
