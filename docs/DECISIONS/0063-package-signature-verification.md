> 状态: accepted · 归属: pkg-sign-decision（task-469，architect 只做查证与裁决；本 ADR 不含实现）· 更新: 2026-11-30 · 里程碑: M5
> ADR 状态: accepted（2026-11-30 lead 裁决：采纳 B 案 + B1/B2/B3；A 案留待 M5 第三方生态复审条件（§8）触发时重开）· 关联: [ADR-0025](./0025-index-signing-redesign.md)、[ADR-0012](./0012-scenario-presets-and-store.md)、[PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md) §2.3、[SIGNING-KEY-SOP](../SIGNING-KEY-SOP.md)、[CORE](../CORE.md) §2.4、[AGENTS](../../AGENTS.md) G-14 / G-17 / G-23
> 纪律: 只登记证据、裁决建议、被否项与复审条件。不写实现、不改任何 Go 文件与 `SECURITY.md` / `ROADMAP.md` / `PARITY-GAP.md`、不碰运行实例 / 8787 / `.kore-local-*` / 宿主。所有 `file:line` 均相对 `kore` 仓根（`git rev-parse --show-toplevel` = `kore`）。

# ADR-0063：插件包级 ed25519 验签——实装（A）还是退役并改文档（B）

## 1. 背景与问题陈述

`internal/core/installer/signature.go` 自称「当前只读取、不验签」，24 个插件仓的 `make dist` 不产出 `signature` 文件，而 `docs/SECURITY.md` §10 与 `ROADMAP` M5 对外承诺「M4 起叠加 ed25519 签名校验」「篡改包拒装」。三方不一致，必须裁决：**补齐实现（A）**，还是**退役该机制并把文档改成事实（B）**。

任务卡初判为「不是安全漏洞，而是文档与实现不一致」，理由是商店路径把已验签索引里的 `sha256` 作为 `ExpectedSHA256` 传给 installer，篡改包会被摘要拒绝。本 ADR 的职责是证实或推翻它；结论是**初判方向成立，但有三处必须修正**（见 §5）：初判漏了一条**未被任何校验覆盖的本地安装路径**（CLI `--package`）、把「文档承诺」的落点记成了 `docs/SECURITY.md` §5.1（实际不是）、以及 A 案存在一个「密钥分离」的真实价值点，不能只用「同钥签两样无增益」否掉。

## 2. 现状实证

### 2.1 签名侧：24 仓 `make dist` 不产出 `signature`

实测 24 个插件仓最新 dist 包（`tar tzf <repo>/dist/<id>-<ver>.tar.gz | grep -cx signature`）全部为 **0**；包内固定 4 个条目：`info.json`、`bin/`（目录项）、`bin/<id>`、`SHA256SUMS`——**24 仓全部无 `web/`、无 `signature`**。抽证（覆盖 5 个不同插件域）：

| 仓 | dist 产物 | 条目数 | `signature` | 旁路 `.sha256` |
| --- | --- | --- | --- | --- |
| `kore-plugin-echo` | `dist/echo-0.1.7.tar.gz` | 4 | 0 | 有 |
| `kore-plugin-waf` | `dist/waf-0.6.0.tar.gz` | 4 | 0 | 有 |
| `kore-plugin-file` | `dist/file-0.3.7.tar.gz` | 4 | 0 | 有 |
| `kore-plugin-site` | `dist/site-0.9.0.tar.gz` | 4 | 0 | 有 |
| `kore-plugin-ssh-guard` | `dist/ssh-guard-0.5.3.tar.gz` | 4 | 0 | 有 |

`dist` 目标本体见 `kore-plugin-echo/Makefile:35` 起的 `mkpkg()`：sed 回填 `size_bytes` → `sha256sum info.json bin/$ID > SHA256SUMS` → `tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX'`。**归一化后的 dist 代码块 23/24 仓逐字一致**，仅 `kore-plugin-container/Makefile` 的 `size_bytes` 搜索用 `seq` 变形，语义等价。

**没有模板真源可改**：`kore/scripts/plugin-templates/plugin-repo/` 只有 `Makefile.race.mk`；`scripts/plugin-templates/README.md:54` 明写「**不归模板管**：`LICENSE`、`CHANGELOG.md`、`info.json`、`manifest.json`、`Makefile`」。→ A 案要么手改 24 份（并发写域风险），要么先造一套 Makefile 模板机制。

### 2.2 验签侧：读取函数零调用方，"已签名"标记只落库

`internal/core/installer/signature.go` 全文 28 行，关键三处：

```go
10: const signatureName = "signature"
12: // ReadSignature 读取包内 signature 文件内容；当前只读取、不验签。
14: // TODO(M4)：按 SECURITY §5.1 接入 ed25519 验签（签名对象为除 signature 外
15: // 所有文件的规范化清单）。返回 fs.ErrNotExist 表示包未带签名。
16: func ReadSignature(dir string) ([]byte, error) {
25: func hasSignature(dir string) bool {
```

- **`ReadSignature` 全仓零调用方**（`grep -rn "ReadSignature" internal/ cmd/` 只命中定义与本文件注释）——导出 API 但无人使用，是死代码。
- `hasSignature` 唯一调用点 `internal/core/installer/record.go:124`：`Signed: hasSignature(manifest.Dir)`；字段定义 `record.go:53-54`「Signed 是否带签名文件；M1 只记录存在性，不验签」`json:"signed"`。
- `Signed` 落 state 库后**没有任何读取方**：`grep -rn "Signed\b" internal/ web/ --include='*.go' --include='*.js'`（排除 `_test.go`）只命中 record 赋值、`config` 的 `AllowUnsigned` 字段与 migrate 导出，**API / 前端均不展示**。→ 目前不构成「已验签」的误导性 UI 信号，但它是「看起来已实现」的残留证据。
- **`plugins.allow_unsigned` 是死配置**：`internal/core/config/types.go:90-91` 定义、`:218` 默认 `true`、`parse_nested.go:99-100` 解析、`reload.go:145-147` 可热更、`handlers_migrate.go:253` 导出，但 `grep -rn "Plugins.AllowUnsigned" internal/ cmd/`（排除 `_test.go`）**没有任何执行侧消费者**——安装链路从不读它。[CORE](../CORE.md):279 却写「`plugins.allow_unsigned` 是/下一次安装校验生效」，[DATA-MODEL](../DATA-MODEL.md):61 也记为默认 `true`「M4 起默认 false」。
- **审计事件 `signature.absent` / `signature.reject` 零 emit 点**：全仓 Go 代码无命中；§11 的审计清单把它们列为已有事件。

### 2.3 商店路径：`ExpectedSHA256` 恒非空（逐跳调用点）

这是本 ADR 最关键的一跳，逐层追完：

1. **入口** `internal/core/httpapi/handlers_store.go:214-243` `handleStoreInstall`：`req.Download && req.Force → svc.InstallDownloadForce`；`req.Download → svc.InstallDownload`；`req.Force → svc.InstallForce`；`default → svc.Install(req.ID, req.Version, req.PackagePath)`。**四条分支都走 `market` 服务，没有一条直达 installer。**
2. **下载安装** `internal/core/market/download.go:44-79` `installDownload`：
   - `:45` `index, err := s.readTrusted()`（已验签索引）
   - `:49` `findEntry(index, id, version)`（id@version 必须存在）
   - `:55-57` 注释原文「sha256 的存在性与格式由 parseIndex→validateIndex 在加载期强制（缺摘要的条目根本进不来），installer 侧还会再校验一次形态」
   - `:58` `sha := strings.ToLower(found.SHA256)`
   - `:74-77` / `:67-70` `InstallFromURL(ctx, found.ID, found.Version, found.DownloadURL, sha)`（force 分支同值）
3. **本地包安装（HTTP）** `internal/core/market/market.go:263-285` `installFrom`：`:272` `expected := strings.ToLower(found.SHA256)`；`:281` `s.installer.Install(packagePath, expected)`。即**HTTP 传本机路径也必须 id@version 在已验签索引里登记过**，摘要仍来自索引。
4. **加载期强制非空** `internal/core/market/market.go:96-109` `parseIndex` → `internal/core/market/validate.go:25-27`：`if !sha256Pattern.MatchString(p.SHA256) { return protocolError("E_INVALID", fmt.Sprintf("%s.sha256 非 64 位小写 hex", p.ID)) }`，`sha256Pattern = ^[0-9a-f]{64}$`。→ 缺摘要或格式非法的条目**在索引加载期就进不了内存**。
5. **装配层** `cmd/kored/serve_boot.go:244-248` `installerAdapter` 注释「每次安装按索引声明的 expectedSHA 新建 installer」；`:260-264` `marketInstaller.Install` → `newInstaller(expectedSHA, false)`；`:389-404` `installer.New(Options{… ExpectedSHA256: expectedSHA …})`；`:279-285` `InstallFromURL` 同源传参。
6. **installer 内的强校验** `internal/core/installer/download.go:59-62`：`want, ok := parseSHA256Hex(wantSHA256); if !ok { return wrap(ErrInvalid, "索引未声明合法 sha256，拒绝下载安装") }`；`:82-87` 不符返回 `fmt.Errorf("%w: %w: 下载包 sha256 与索引声明不符：声明 %s，实际 %s", ErrUpstream, ErrChecksum, want, actual)`。
7. **索引本身的信任根** `internal/core/market/verify.go:16` `const IndexPublicKeyHex = "3e461a…f1c0"`；`:39-47` `verifySignature`；`:51-62` `verifyWithKey`（签名长度非 64 或验签失败 → `E_UNAUTHORIZED`）；`internal/core/market/market.go:117-133` `readTrusted`（唯一信任门，列表/预设/安装/下载共用），`store.allow_unsigned=true` 才降级放行并 WARN 审计。

**结论（①）**：商店两条安装路径（下载安装 / 本地包安装）传入 installer 的 `ExpectedSHA256` **恒为非空且格式合法**，来源是已 ed25519 验签的索引；篡改包在 `checkExpectedSHA256` 处被 `ErrChecksum` 拒绝。测试侧亦有对应断言：`internal/core/installer/download_test.go:83 TestInstallFromURLSHA256Mismatch`、`:168 TestInstallFromURLRejectsMissingSHA`。

### 2.4 空值兜底路径：只有 CLI `--package` 可达（这是初判漏掉的一条）

`internal/core/installer/checksum.go:43-89`：

```go
44: // declaredSHA256 取调用方期望值；为空时回退到包旁同名 .sha256 文件（校验 step 2）。
46: func declaredSHA256(path, expected string) (string, error) {
      if strings.TrimSpace(expected) != "" { … }
      candidates := []string{path + ".sha256", strings.TrimSuffix(path, packageSuffix) + ".sha256"}
      … // 两个候选都不存在 → return "", nil
77: // checkExpectedSHA256 比对声明值与自算值；无任何声明时跳过（不采信包内哈希）。
      if want == "" { return nil }
```

`grep -rn "\.Install(\|\.InstallFromURL(\|installer\.New(" internal/ cmd/ --include='*.go'`（排除 `_test.go`）的**完整调用方清单**：

| 调用点 | 是否传 expectedSHA | 可达性 |
| --- | --- | --- |
| `internal/core/installer/download.go:88` | 是（本函数入参，已前置拒绝空值） | 下载链内部 |
| `internal/core/market/market.go:281` | 是（`:272` 取索引值） | HTTP 商店本地包 |
| `cmd/kored/serve_boot.go:262 / :270` | 是（`newInstaller(expectedSHA)`） | HTTP 商店两条路径 |
| `cmd/kored/serve_boot.go:284 / :290` | 是（透传 `wantSHA256`） | HTTP 下载安装 |
| **`cmd/kored/install.go:129`** | **否**（`:118-127` 构造 `installer.Options{…}` 不含 `ExpectedSHA256`） | **CLI `kored install --package <tar.gz>`** |
| `cmd/kored/serve_plugin_uninstall.go:34` | 不涉及（只卸载） | — |

**结论（②）**：空值兜底路径**唯一可达调用方是 CLI 单包安装**。其行为是：优先读包旁 `<path>.sha256` 或 `<path 去 .tar.gz>.sha256` 的首字段；**两个旁路文件都不存在时 `checkExpectedSHA256` 返回 nil，等于完全不校验**。而旁路 `.sha256` 与包体同源、无任何认证，攻击者能替换包体就能同时替换旁路文件——所以这条路径的真实语义是「**未认证的本地输入**」，不是「只信包旁 .sha256」所暗示的弱认证。

同时必须指出：文档承诺的「离线 `--offline-dir` 走同一条安装链路」在代码里**不存在**。[CORE](../CORE.md):122 自承「预设解析与 `--scenario` / `--offline-dir` / `--yes` 属 M2 未实现」；`--scenario` 直接返回 `E_UNSUPPORTED`（[ADR-0059](./0059-silent-update-trigger-and-supply-chain.md):117 亦记此事实）。`store.mirror` 在 Go 代码中**完全不存在**（全仓仅 docs 提及）。HTTP 也没有本地上传入口：`internal/core/httpapi/handlers.go:83` 把 `POST /api/v1/plugins` 接到 `handleUnsupported`，`handlers_plugins.go:152-155` 回 `501 E_UNSUPPORTED "该端点尚未实现（M2 支持）"`。

### 2.5 文档承诺原文（逐字）

**根 `SECURITY.md` 没有包签名承诺**：第 3 行「本文是**漏洞披露流程**，不是安全设计文档……安全设计见 `docs/SECURITY.md`」；全文 `grep -n "签名\|ed25519\|验签"` **零命中**。任务卡「`SECURITY.md` 也有承诺」不成立，应记 `docs/SECURITY.md`。

**`docs/SECURITY.md` §5.1 也不是签名章节**——它是「授权（capabilities）→ 5.1 校验点」的三行表格：

> ### 5.1 校验点
> | 阶段 | 触发 | 校验内容 | 失败码 |
> | 安装声明 | `POST /api/v1/plugins` 解析 `info.json` | 按 §5.2 顺序校验：非空（≥1 项）、语法合法、域为 6 特权之一或等于自身 id、无重复、≤16 项 | `E_INVALID` |
> | 启用授予 | `POST /api/v1/plugins/{id}/enable` | 确认授予记录…… | … |
> | 调用校验 | 每个 `POST /api/v1/invoke/{plugin}/{method}` 帧 | … | `403 E_UNAUTHORIZED`…… |

→ `signature.go:14` 的「按 SECURITY §5.1 接入 ed25519 验签」是一处**失效引用**（签名内容在 §10，不在 §5.1）。**结论（③）**：`docs/SECURITY.md` 里真正的承诺在 §10 / §12.1 / §13，原文如下（逐字）：

> §10 :303「**来源与校验链**：包由 `kore-plugin-<id>` 仓库的 release 提供（`<id>-<version>.tar.gz` + 同名 `.sha256`）→ 安装时 kore 自行计算并记录 `plugins.package_sha256`（**不采信包内或索引声明的哈希**）→ M4 起叠加 ed25519 签名校验 → `info.json.requires_kore` 不兼容直接拒绝（`E_UNSUPPORTED`）。」
> §10 :307「**签名对象**：包内除 `signature` 外所有文件的规范化清单（路径 + sha256，按路径字节序排序）拼接后做 **ed25519** 签名，结果存包内 `signature`。公钥内置二进制，可选追加 `/etc/kore/trusted_keys/*.pub`（root 所有，0644）。」
> §10 :308「**校验顺序**：先按 8 节上限解压到临时目录 → 计算清单摘要 → 验证签名 → 通过才 `rename` 落位。即使签名未过，恶意内容也只存在于受限临时目录且从未执行。」
> §10 :309「**M0–M3**：`plugins.allow_unsigned` 默认 `true`，安装未签名包必须在 UI 二次确认，并写审计 `signature.absent`。」
> §13 :380「| 插件签名 | `allow_unsigned=true`（M4 改 `false`） | 配置 | 未签名期无法证明来源 |」
> 威胁表 :34「| 恶意插件包 | 安装来路不明的包 | 以 `kore-<id>` 执行任意代码 | M4 起 ed25519 强制签名；独立 uid + cgroup | M0–M3 未签名期无法证明来源 |」
> 威胁表 :35「| 索引仓库被篡改 | 索引指向恶意包，或把 sha256 换成攻击者的值 | 用户安装到恶意插件 | 索引只是**发现渠道，不是信任源**：kore 只信安装时计算并记录的 `plugins.package_sha256`，M4 起以 ed25519 验包 | 首次安装前索引与包同时被篡改且用户未核对来源时，sha256 自洽但包仍恶意（M4 签名后消失） |」
> §12.1 :355「**索引签名前移到 M2（信任空窗 = 0）**……插件包签名仍按 M4 时间线（见 ADR-0012）。」

其中 `:355` 指向的 [ADR-0012](./0012-scenario-presets-and-store.md) **全文 54 行不含「签名 / signature / ed25519 / M4 / M5」任何一词**（逐词 grep 零命中）——又一处失效引用。

**ROADMAP**：`docs/ROADMAP.md:54` M5 行「`kore`：ed25519 校验 + 三平台分发……| **篡改包拒装**；第三方按 SDK 30 分钟跑通 hello……」，`docs/ROADMAP.md:174` M5 退出条件「**篡改包被拒装**；第三方按 SDK 30 分钟跑通 hello 与业务方法……」，`:167` M4 段「**明确不做**：签名、市场页、SDK（留 M5）」。

**PARITY-GAP**：`docs/PARITY-GAP.md:78` G04 原文「`internal/core/installer/signature.go:14` 注释写明「按 SECURITY §5.1 接入 ed25519 验签」，`ReadSignature` 只读取、`hasSignature` 只记存在性；索引级验签已实现（`internal/core/market/verify.go:41`）| ROADMAP M5 退出条件「篡改包被拒装」不成立；商店信任链只到索引层，安装包被替换无法察觉 | 是（v1.x）；前置：先定「除 signature 外全部文件的规范化清单」格式」。

**两条「前置」自相矛盾**：PARITY-GAP 说「前置：先定规范化清单格式」，但 [PLUGIN-PROTOCOL](../PLUGIN-PROTOCOL.md):42-44 §2.3 **已经定了格式**——「`signature` 为 base64 Ed25519，签名对象是**清单摘要**（包内除 signature 外文件按路径字典序拼接 `<path>\0<sha256(file)>\n` 后取 SHA-256）」；`:27` 也写明「可选 `signature`（Ed25519 base64，M4 起强制）」。真正没定的是三件工程细节（base64 还是 raw bytes；`signature` 是否排除在 `SHA256SUMS` 之外；清单里 `web/` 目录与权限位是否参与），不是格式本身。

**另一处「文档声称已校验、代码未做」**：[ADR-0025](./0025-index-signing-redesign.md):38 的缓解项②写「`download_url` 限定 `https://github.com/kore-pl/*`（内核已校验）」，但 `grep -rn "github.com/kore-pl\|downloadHost\|allowedHost" internal/core/market/ internal/core/installer/` **零命中**，`download.go:107-119 requireHTTPSURL` 只校验 scheme 与 host 非空。→ 索引私钥泄漏时，攻击者可把 `download_url` 指向任意 https 主机（见 §3.2 R3）。

### 2.6 现行链式完整性实证（可复跑）

- **索引 → dist 摘要**：`kore-plugins/index/plugins.json` 24 条条目全部为合法 64 位小写 hex；逐条与 `<repo>/dist/<id>-<ver>.tar.gz` 实算 sha256 比对 → **match 24 / mismatch 0 / dist-missing 0**。
- **索引签名**：`index/plugins.json.sig` 64 字节，用 `verify.go:16` 内置公钥做 ed25519 验签 → **OK**。
- 复跑命令见 §10。

## 3. 威胁模型：这是不是安全漏洞

### 3.1 攻击者与路径

| 编号 | 攻击者能力 | 现实路径 | 现行结果 |
| --- | --- | --- | --- |
| R1 | 篡改网络传输 / CDN / 第三方镜像 | 替换下载中的 tar.gz | **拒绝**：sha256 与已验签索引不符 → `ErrChecksum` + `E_UPSTREAM` |
| R2 | 篡改磁盘上的索引文件 | 改 `download_url` 与 `sha256` 指向恶意包 | **拒绝**：`verifyWithKey` 验签失败 → `E_UNAUTHORIZED`（除非 `store.allow_unsigned=true`，那是显式选择） |
| R3 | 拿到索引签名私钥 | 重签一份"合法"索引 | **可装任意包**（A 案能拦、B 案不能拦——这是 A 的唯一实质增益，见 §5.4） |
| R4 | 本地同权限用户 | 替换 `--package` 指向的 tar.gz 及其旁路 `.sha256` | **可装任意包**，但该攻击者本就能写插件目录/二进制 → 不构成提权 |
| R5 | 包内容恶意（源码级后门，摘要正确） | 走正常 release 流程 | **sha256 链无能为力**；包级签名同样无能为力（签名只证明"是这个发布者发的"，不证明"包是安全的"） |

### 3.2 结论

**R1/R2 已封死，R4 不构成提权，R5 两案皆无能为力。所以「包级验签缺实现」不是可远程利用的漏洞**——任务卡初判成立。但必须补三句：

1. **R4 是一条真实存在的未认证路径**（§2.4），它不是漏洞级别（需本地写权限 + 管理员主动执行），但「只信包旁 `.sha256`」这个措辞给出的是**虚假的弱认证感**：旁路文件与包同源，攻击者能换包就能换摘要。
2. **R3 让 A 案有了不可忽略的价值**：若包签名用**与索引不同的密钥**，索引钥泄漏不再直接等于任意代码执行。这条价值与「篡改检测」无关，是**密钥分离**。
3. **失效引用三处**（`signature.go:14` → §5.1、`SECURITY:355` → ADR-0012、ADR-0025:38 声称的 `download_url` 白名单）说明这套文档从未与代码同步过——这正是 B 案要修的东西。

## 4. A / B 方案对比

| 维度 | **A：实装包级验签** | **B：退役机制 + 文档改事实** |
| --- | --- | --- |
| 解决什么 | R3（密钥分离时）/ 第三方发布者可自带签名 | 不解决新威胁，只消除「文档说有、代码没有」 |
| 签名生产 | 24 仓 `Makefile` 增加生成步骤（**无模板真源**，需手改或先造模板）；24 仓各自 bump 版本 + 重打 dist + 同步索引 `versions.lock.json` | 无 |
| 内核实现 | 解包后计算规范化清单 → ed25519 验签 → 失败删除 staging；需定义 base64/raw、清单排除项；`ReadSignature` 接上验签 | 删 `ReadSignature`（零调用方）与 `signed` 字段（零读取方），或改注释为「存在性≠已验证」 |
| 私钥面 | 要么复用索引长期钥（`~/.config/kore/signing/index-signing.seed`，于是 R3 无增益），要么新增第二把钥（密钥面 ×2，[SIGNING-KEY-SOP](../SIGNING-KEY-SOP.md) 的备份/轮换/演练全部 ×2） | 不变（仍是一把索引钥） |
| 公钥分发 | 与索引公钥同源（`verify.go` 常量）或新增 `trusted_keys` 目录——后者是**新的 root 写面**（G-31 需另开 ADR） | 不变 |
| 迁移窗口 | 存量 24 个未签名包 + 已装实例：`fail-open`（无签名放行）则机制名存实亡；`fail-closed` 则必须先重建并发布全部 24 个包，否则商店装不了任何插件 | 无迁移 |
| `requires_kore` | 若 fail-closed，旧内核装新包/新内核装旧包都要靠区间表达 → 需 bump（G-14：破坏性协议改动需主版本递增 + ADR） | 不需要 |
| 门禁影响 | G-17（24 仓三件套）需逐仓验证新产物；索引 sha256 全部变更；`DIST_SHA_DIFF` 一次性全量 WARN | 无 |
| 交付成本（估算） | 24 仓构建发布 + 内核验签 + 清单规范 + 密钥 SOP 扩写 + 迁移脚本，**单独立项，跨 25 个仓库** | 1 篇 ADR + 改 3 处文档（SECURITY / ROADMAP / PARITY-GAP）+ 删死代码 |
| 对「篡改包拒装」 | 满足，且不依赖索引 | **同样满足**（对商店路径，见 §2.3 实证），但表述要改成「sha256 锚定于已验签索引」 |
| 对「第三方发布」 | 有价值：第三方可自带签名，索引只背书 id↔key | 弱：索引发布方替第三方背书（sha256 钉住），是「审核模型」而非「发布者签名模型」 |
| 失败模式 | 绿：签名 1 bit 不对就拒；红：清单规范化一旦与 dist 不一致，全部 24 仓装不上（历史上正是这类"格式约定"最容易漂） | 无新增失败模式 |
| 不可逆性 | 高（一旦对外承诺并发布，去除即为安全属性回退） | 低（可随时重启 A，代价是要重新走 24 仓发布） |

## 5. 裁决与理由

### 5.1 建议：**采纳 B（v1.0 / v1.1 范围内），但必须带三个附带条件**

理由按权重排序：

1. **A 在当前单发布者模型下的净增益只有「密钥分离」，而密钥分离可以用更便宜的方式部分达成。** 24 个插件仓同属 `kore-pl` 组织、同一维护者发布；索引钥与包钥都由同一人保管时，A 对 R3 的增益为零（同钥签两样）。真正的缓解是把 [ADR-0025](./0025-index-signing-redesign.md):38 声称已做、实际没做的 `download_url` 主机白名单落实（约 10 行 + 一次文档修正），让索引钥泄漏的攻击者仍无法从任意主机托管恶意包——这比 24 仓签名发布的成本低两个数量级。
2. **A 的成本与失败面被严重低估。** 无模板真源（24 份手改）、24 仓 bump+重打+索引重签、fail-open/fail-closed 迁移窗口、`requires_kore` 区间设计、清单规范化与 `SHA256SUMS` 的边界；且「规范化清单」这一最容易漂的约定一旦错，症状是**全部插件装不上**（fail-closed 下是商店整体不可用）。
3. **「篡改包拒装」对唯一已交付的安装路径（商店）已经成立**，且有 24/24 的链式实证（§2.6）。M5 退出条件可以靠**改准表述 + 补证据**达成，不必靠新机制。
4. **文档失真本身就是安全债。** 现在的状态是「文档承诺验签、代码不验，且 `allow_unsigned` 开关不生效、审计事件不存在、UI 二次确认也不存在」。这种状态比「明确不验签」更危险：运维会据此做错误的风险判断。B 案的第一价值是**消除虚假安全承诺**。

### 5.2 附带条件（缺一不可，否则不建议 B）

- **B1（P1，安全）**：CLI 单包安装必须收紧——`kored install --package` 要求显式 `--sha256 <hex>`，或改为先按索引解析 id@version 后复用 `market.Install`。理由见 §2.4/R4：这是今天唯一完全没有认证摘要的安装路径。**没有这条，B 就只是把文档改软，把一个真实弱点留在原地。**
- **B2（P1，文档诚实）**：`docs/SECURITY.md` §10 的签名段、§13「插件签名」行、§11 的 `signature.absent`/`signature.reject`、§12.1 的「插件包签名仍按 M4 时间线（见 ADR-0012）」、[CORE](../CORE.md):279 的 `plugins.allow_unsigned` 生效声明、[DATA-MODEL](../DATA-MODEL.md):61/122 的同一项，全部改成事实；`ROADMAP` M5 的「篡改包拒装」改成可验证的精确表述（例：「商店路径下，包 sha256 必须与已 ed25519 验签的索引一致，不一致拒装」）并注明对 CLI 单包安装的边界。
- **B3（P2，清理）**：删 `ReadSignature`（零调用方）；`signed` 字段与 `hasSignature` 二选一——删，或保留但**必须**在注释与（未来）UI 中写明「存在性 ≠ 已验证」；`plugins.allow_unsigned` 从配置面移除，或在配置文档与 `parse` 处显式标注「未实现、不生效」，不留"看起来能开"的开关。

### 5.3 为什么不选 A（现在）

不是「A 无价值」，而是 **A 的收益（R3 密钥分离）可以用 B1+B2+主机白名单以 1/50 的成本拿到大部分，剩余那部分（第三方发布者自带签名）属于 M5「生态开放」的范畴**——而 M5 的第三方生态今天并不存在（索引里 24 个插件全为自研）。在第三方发布落地前实装 A，等于为一个尚不存在的生态预付跨 25 仓的发布成本。

### 5.4 若最终选 A，最小可行形态（备查）

同钥复用（不新增第二把钥）→ A 对 R3 增益为零，只买「第三方可自带签名」；此时不如直接做 B。要买 R3，必须**独立包密钥** + 公钥分发方案（`verify.go` 再嵌一个常量，或 `trusted_keys` 目录——后者是新的 root 写面，需先过 G-31/ADR-0023）；`requires_kore` 一次性 bump 并写迁移说明；迁移窗口建议 `fail-open + 审计` 一个版本、下个版本转 `fail-closed`，并把 24 仓重发与索引重签排进同一变更集（G-15）。

## 6. 被否决项与依据

| 被否方案 | 依据 |
| --- | --- |
| 「保持现状，只补文档不提 CLI 弱点」 | 等于把「未认证的本地输入」包装成已认可的信任模型；B1 成本极低，没有不做的理由 |
| 「A 案全量实装（现在就做）」 | §5.3：收益推迟到第三方生态才兑现，成本现在就要付；且 fail-closed 迁移会把「商店整体不可用」的风险一次性挂上 |
| 「A 案 fail-open 实现（有签名才验、没签名放行）」 | 24 仓都不产签名 → 机制在可预见的未来 100% 走放行分支，等于用一个跨 25 仓的工程换一行 `if`；这正是当前 `hasSignature` 的现状，只是包装得更好看 |
| 「把 sha256 当签名对外宣传」 | §10:307 明确签名对象是**规范化清单摘要**、语义是发布者身份；把索引钉的 sha256 说成"包签名"是偷换概念，第三方生态下不成立（索引发布方 ≠ 包发布者） |
| 「每版换钥（原 `resign-*` 仪式）」 | [ADR-0025](./0025-index-signing-redesign.md) 已裁决改为长期密钥（方案 A），39 次重建/重启事故链是直接教训；本 ADR 不回退该决定 |
| 「顺手把 `download_url` 白名单一起做进本 ADR」 | 越权：本卡写域只有本文档；且主机白名单与「第三方镜像」场景有设计张力（镜像自带主机就绕不过去），需要单独 ADR 定镜像的信任边界 |

## 7. B 案是否削弱任何已承诺的安全属性（逐条正面回答）

| 承诺 | 现状实现 | B 案后 | 是否削弱 |
| --- | --- | --- | --- |
| 商店安装「篡改包拒装」 | sha256 与已验签索引比对，不符 `E_UPSTREAM`+`ErrChecksum` | **不变**（B 不动代码路径） | **不削弱**，只是把写法改准（见 B2） |
| 「从第三方镜像装包」 | **功能不存在**（`store.mirror` 无 Go 实现；全仓仅 docs 提及） | 同前 | **不可削弱**：无可削弱之物。若未来实现，必须沿用「已验签索引 + sha256」；B 案要求在复审条件里写死「镜像不得自带信任根」 |
| 「离线包安装」 | `--offline-dir` 未实现（[CORE](../CORE.md):122 自承）；实际只有 CLI `--package`，且无认证摘要 | B1 让它要求 `--sha256`；文档把 CLI 定位为「本地可信输入」 | **不削弱，反而加强**（B1）；现状是把无认证路径写成"只信包旁 `.sha256`"，B 案消除这一误导 |
| 索引级 ed25519 验签 | **已实现且验证通过**（§2.6） | 不变 | 不削弱 |
| 「未签名包需 UI 二次确认 + `signature.absent` 审计」（§10:309） | **均未实现**（`allow_unsigned` 死配置、审计零 emit、UI 无确认） | 删除该承诺（插件包签名退役后不存在"未签名包"概念） | **不削弱已承诺属性——它从未被实现**；削弱的是"文档承诺"，而这正是 B 的目标 |
| 「第三方发布者可被独立验证」 | 未实现，也无第三方 | 明确记为**不做**（在 M5 第三方发布落地时重议） | **是，放弃该（尚未承诺交付的）能力**——这是 A 唯一不可替代的部分，必须以复审条件兜住 |
| 「包内容安全」 | 无（两案皆无） | 无 | 不削弱（从未承诺） |

**结论**：B 案不削弱任何**已实现**的安全属性；它明确放弃一项**尚未实现、当前无使用场景**的属性（第三方发布者签名），并通过 §8 的复审条件在该场景出现时强制重新裁决。唯一需要 B1 兜底的，是那条被初判漏掉的 CLI 未认证路径。

## 8. 复审条件（任一发生即重开本 ADR）

1. **第三方发布落地**：`kore-plugins` 索引收录任何非 `kore-pl` 组织发布的插件，或对第三方开放 PR 收录流程。
2. **多发布者 / 多密钥**：出现第二个持包发布权的主体。
3. **索引钥轮换或泄漏事件**：即便不重开本 ADR，也必须按 [SIGNING-KEY-SOP](../SIGNING-KEY-SOP.md) §4/§5 处置，并复核「主机白名单是否已实现」。
4. **`store.mirror` / `--offline-dir` 实装**：实现时必须回答「镜像/离线目录里的索引由谁签名」，并确认不引入第二条信任链。
5. **合规或用户要求**：用户或审计方要求「包来源可脱离索引被独立验证」。
6. **M5 收口评审**：届时若第三方生态仍未启动，应把本 ADR 的结论写进 M5 收口证据，而不是留一句「签名未做」。

## 9. 下一步实施建议（由 lead 另开卡，本卡不实施）

| 卡 | 内容 | 依赖 | 建议优先级 |
| --- | --- | --- | --- |
| C1 | 本 ADR 裁决（lead 审阅 → 用户拍板 A/B） | 本文件 | P0 |
| C2（仅当 B） | 改 `docs/SECURITY.md` §10/§11/§12.1/§13、`docs/ROADMAP.md` M5、`docs/PARITY-GAP.md` G04、`docs/CORE.md:279`、`docs/DATA-MODEL.md:61,122` 为事实表述；同步删 `signature.go` 的 `ReadSignature` 与 `signed` 字段的"已签名"歧义、处理 `plugins.allow_unsigned` | C1 | P1 |
| C3（仅当 B，安全） | CLI `kored install --package` 收紧：新增 `--sha256`（必填）或改为经 `market.Install` 解析索引 | C1 | P1 |
| C4（A/B 都该做） | 落实 [ADR-0025](./0025-index-signing-redesign.md):38 声称的 `download_url` 主机白名单（或修订该 ADR 承认未做，并改由镜像 ADR 定义边界） | 需先定镜像信任边界 | P1 |
| C5（仅当 A） | 包级签名实装：Makefile 模板机制 → 24 仓生成 → 内核验签 → 清单规范 → 迁移窗口 → `requires_kore` bump，按 G-15 登记变更集 | C1 | 排 M5 |

## 10. 证据与复核命令

```bash
# ① dist 内无 signature（在 kore-pl 工作区根）
for r in kore-plugin-*/; do f=$(ls -1 "$r"dist/*.tar.gz 2>/dev/null | tail -1); \
  printf '%-32s %s\n' "$(basename "$r")" "$(tar tzf "$f" 2>/dev/null | grep -cx signature)"; done

# ② 索引 → dist 摘要一致性（24/24）
cd kore-plugins && python3 - <<'EOF'
import json, hashlib, os
d = json.load(open('index/plugins.json'))
ok = bad = miss = 0
for p in d['plugins']:
    f = f"../kore-plugin-{p['id']}/dist/{p['id']}-{p['version']}.tar.gz"
    if not os.path.exists(f):
        miss += 1
        continue
    if hashlib.sha256(open(f, 'rb').read()).hexdigest() == p['sha256']:
        ok += 1
    else:
        bad += 1
        print('MISMATCH', p['id'], p['version'])
print(f"match={ok} mismatch={bad} dist-missing={miss} total={len(d['plugins'])}")
EOF

# ③ 索引 ed25519 验签（仓库自带的权威脚本；默认 fail-closed 全量验签 + schema + 版本账本）
bash scripts/validate-index.sh        # 在 kore-plugins 内执行，exit 0 = 全部通过

# ④ 本 ADR 引用的代码事实
grep -rn "ReadSignature" internal/ cmd/                     # 只有定义
grep -rn "Plugins.AllowUnsigned" internal/ cmd/ | grep -v _test.go   # 无执行侧消费者
grep -rn "signature.absent\|signature.reject" internal/ cmd/         # 零命中
```

> 本次取证（2026-11-30）实际执行：① dist `signature` 计数 **24 仓全 0**（`tar tzf | grep -cx signature`；每包固定 4 条目、无 `web/`）；② 索引↔dist 摘要 **match=24 / mismatch=0 / dist-missing=0**（`plugins.json` 24 条 sha256 全为合法 64-hex）；③ 索引验签 **OK**——因本卡写域不含索引仓（§3 脚本会在 `kore-plugins/` 临时落 `.validate-pub.der`），未运行 `validate-index.sh`，改用 python3 `cryptography` 以**同一把** `verify.go:16` 公钥做等价验签：`Ed25519PublicKey.from_public_bytes(bytes.fromhex(pub)).verify(sig, data)`，`index/plugins.json.sig` 64 字节 → 通过。

## 11. 后果

- **正面**：文档与代码一致；不再有「看起来已验签」的死代码与死开关；「篡改包拒装」的表述可被 24/24 证据支撑；closes PARITY-GAP G04 的文档侧。
- **负面**：放弃包级「发布者签名」这一属性（当前无使用场景）；未来若要做，需重走 24 仓发布 + 迁移窗口。
- **中性**：本 ADR 不改变任何运行时行为；R4 路径的收紧由 B1/C3 单独完成，落地前该弱点仍在（已在 §2.4 明示，不掩盖）。

## 12. lead 裁决记录（2026-11-30）

- **裁决**：采纳 **B 案**（退役包级 ed25519 验签、把文档改成事实），并落地 §5.2 三个附带条件 **B1 / B2 / B3**（B1 CLI `--sha256` 必填、B2 文档改事实、B3 死代码与死开关清理）。
- **被否**：**A 案**（本轮实装包级验签）不做。理由见 §5.3：第三方发布生态尚未存在，A 的收益（R3 密钥分离 / 第三方自带签名）要等生态落地才兑现，而成本现在就要跨 25 仓支付；同钥复用下 A 对 R3 增益为零。
- **复审条件**：A 案留待 **M5 第三方生态复审**——§8 任一条件触发时重开本 ADR，尤其条件 1（第三方发布落地）、条件 2（多发布者 / 多密钥）、条件 5（合规或用户要求脱离索引独立验证）。
- **落地范围**：B1 `kored install --package` 强制 `--sha256 <64位小写hex>` 并传入 `installer.Options.ExpectedSHA256`；B2 修订 SECURITY / CORE / DATA-MODEL / ROADMAP / PARITY-GAP / RUNBOOK-INSTALL；B3 删除 `signature.go`（`ReadSignature` / `hasSignature`）、删除 `plugins` 记录的 `signed` 字段、`plugins.allow_unsigned` 退役（解析器识别旧键但只发 WARN、不生效、不再热更/导出）。
- **证据**：实现与验收命令、退出码、残余风险见 `.agents/verify/sig-retire.md`；判断留痕见 `.agents/LOG/DECISIONS.md` 2026-11-30 条。

## 13. 实施后订正（append-only，2026-11-30）

> 本节为落地后的追加订正，**不改 §2.4 原句与证据**（原句保留可追溯）；凡本节与 §2.4 措辞冲突，以本节为准。

- **§2.4「空值兜底路径唯一可达调用方是 CLI 单包安装」应表述为两条本地输入路径**：
  1. **CLI `--package`**：B1 落地后已强制显式 `--sha256 <64位小写hex>`（`cmd/kored/install.go:155` 传入 `installer.Options.ExpectedSHA256`），缺失 / 非法在打开状态库前以退出码 2 拒绝，**不再回退包旁 `.sha256`**。
  2. **`--scenario` 离线批量**：`--scenario` 已实现（`cae416b`），`cmd/kored/install_scenario.go:89` 的 `scenarioSingleInstall = runPackageInstall` 逐条复用单装链路，`:152-156` 只传 `config` / `stateDir` / `packagePath`，因此仍以空 `ExpectedSHA256` 依赖包旁 `.sha256`；`cmd/kored/install.go:108-111` 注释明写「`--sha256` 由 CLI `--package` 入口强制校验非空；`--scenario` 离线批量复用本函数时保持旧行为（不要求摘要），两者语义差异只在调用方」。该路径是管理员显式指定的本地预设 / 包目录、需停服，[SECURITY](../SECURITY.md) §12.1 已披露为既有边界，本次不改其参数契约。
- **§2.4 中「`--scenario` 直接返回 `E_UNSUPPORTED`」已过时**：实现见 `cae416b`；当前行为是规划期 fail-closed（未提供预设 / 包目录时退出码 2 报可操作原因），不是 `E_UNSUPPORTED`。
- **不变项**：§2.4 对「旁路 `.sha256` 与包体同源、可被同时替换」的判断对 `--scenario` 批量路径仍然成立，R4（本地同权限用户）威胁结论不变；B1 只关闭了 `--package` 单包路径的未认证摘要缺口。

## 14. 后续订正（append-only，2026-11-30）

- **`--scenario` 的未认证摘要缺口已由 [ADR-0067](./0067-scenario-offline-package-digest.md) 收口**：批量逐条按「索引 `id@version` → 包旁 `<pkg>.sha256` / `<pkg 去 .tar.gz>.sha256` → 两者都缺即该条失败」解析期望摘要，缺失 / 非法 / 不符都不再跳过或静默放行。§13 第 2 条中「仍以空 `ExpectedSHA256` 依赖包旁 `.sha256`」「本次不改其参数契约」与 `install.go:108-111` 的旧行为描述自 ADR-0067 落地起不再适用（原文保留可追溯）；§13 对「旁路 `.sha256` 与包体同源、可被同时替换」的判断与 R4 威胁结论不变。
