# R3 site 插件报告：ADR-0079 方案 A 的受控目录预置声明 / requires_kore 抬版 / defaultRoot 动态化 / dist 重打（round23）

> 状态：**实现完成；VM 内 gofmt / vet / test / -race 四门禁全绿，正反例逐条 PASS/REJECT，dist 连打两包 + git archive 干净树复现 sha 三合一**（证据见 §2–§3）。角色：implementer（site-root-r3）。完成时间：2026-12-12 16:44–16:53 +08:00。
> 写域仅 site 插件仓 12 个文件：`info.json`、`manifest.json`、`go.mod`、`go.sum`、`roots.go`、`sites.go`、`apply.go`、`rootactions.go`、`rootactions_test.go`、`roots_test.go`、`CHANGELOG.md`、`README.md` + `dist/site-0.12.0.tar.gz`（+.sha256）；报告落 `kore/.agents/verify/site-root-r3-round23.md`。未碰内核/backup/索引/运行态；未提交、未 push、未打 tag。
> 依据：ADR-0079（accepted 分阶段）§2.1 / §3.2 R3-a/b/c / §3.3 G-15；ADR-0069 §2/§3；ADR-0023 §3.4 C / §3.5；R1 SDK 报告 `.agents/verify/site-root-r1-sdk-round23.md`，R2 内核报告 `.agents/verify/site-root-r2-round23.md`，SDK tag 报告 `.agents/verify/sdk-tag-v063-round23.md`。

## 1. 改动内容

### 1.1 info.json / manifest.json（R3-a）

- `version`: `0.11.1` → **`0.12.0`**（默认路径变更 = minor，ADR-0079 §2.5）；`manifest.json` 同步 `version`。
- `requires_kore`: `>=0.1.15 <0.2.0` → **`>=0.1.19 <0.2.0`**（下界抬到首个含 R2 受控目录预置执行器的内核版本；上界不变）；`manifest.json` 同步（否则 `make dist` 的前置一致性校验会拒）。
- 新增第 7 条 `root_actions`（`info.json:75-84`，排在既有 argv/file_write/file_delete 之后，形状对齐）：

```json
{
  "id": "site-dir-provision",
  "dir_provision": {
    "target_template": "<install>/sites/<domain>",
    "mode": "0755",
    "owner_source": "plugin_identity"
  },
  "writes_host": false,
  "description": "预置站点文档根 <install>/sites/<domain>（ADR-0079 方案 A）：内核按插件身份以 0755 kore-site 属主建目录，domain 为不透明参数；安装内 A 圈 writes_host=false，不写 changes.jsonl，不执行外部命令；既有站点不迁移"
}
```

- 三字段逐字钉住 SDK 常量 `DirProvisionTargetTemplate` / `DirProvisionMode` / `DirProvisionOwnerSourcePluginIdentity`（v0.6.3），`description` 78 字 < 200 上限；`writes_host=false`、无 `target` / `purge_op` / `purge_kind` / `argv`，不放开第二提权面。
- `rootactions.go` 增 `rootActionDirProvision` 与 `declaredOnlyRootActionIDs`：新动作是**内核侧受控原语**，插件进程不调用它；测试把「代码调用集合 + 内核侧声明集合」拼成完整声明顺序做双向守护，避免把「声明了没人用」误当成漂移。

### 1.2 SDK bump（go.mod / go.sum）

- `go.mod`: `github.com/pengtang1024/kore/pkg/pluginapi v0.3.0` → **`v0.6.3`**（tag peeled sha `e2723ca`）。`go mod tidy` 在 VM 内执行，未改 go.sum 校验规则、未加跨仓 `replace` / `go.work`。
- 两个公共 proxy 均未收录该嵌套 module（宿主只读探测：`goproxy.cn` 404、`proxy.golang.org` 404）；VM 内用 `git archive pkg/pluginapi/v0.6.3` 的源码 + 仓库根 `LICENSE` 组成本地 file proxy 后 `go mod tidy`。**LICENSE 必须包含**：Go 的 module zip 会把它放进模块根，漏掉会算出不同的 h1（中途实测过这一坑并修正，见 §2.4）。最终 go.sum：

```text
github.com/pengtang1024/kore/pkg/pluginapi v0.6.3 h1:xPQi46PWtd0eBw333f1vOEmYzot/6rteSGS1jR3Nmv4=
github.com/pengtang1024/kore/pkg/pluginapi v0.6.3/go.mod h1:yg6DLNEISL1kqt4tlppm2xICAaTb42zcsX1MKk8SAvU=
```

### 1.3 defaultRoot 动态化（R3-b）

- `sites.go`: `defaultRoot = "/var/www/%s"` 保留为**回退**模板，新增 `installSiteRoot = "%s/sites/%s"`（与 R1 常量同布局）。
- `roots.go` 新增 `installRootFromEnv()`：只接受**规范化绝对路径**，拒绝 `..`、相对/非规范路径、控制字符、`\` / `@` / `->` 软链特征；非法值一次性 WARN 后**安全回退** `/var/www/<domain>`，不把不可信环境值拼进 vhost。realpath / Lstat 收口仍属 R2 执行器，插件不猜安装目录。
- `defaultSiteRoot` / `defaultSiteRootBase` / `mustDefaultSiteRoot` 同源改写：注入合法 `KORE_INSTALL_DIR` → 默认根 `<install>/sites/<domain>`、父目录 `<install>/sites`；未注入/非法 → `/var/www/<domain>` / `/var/www`。第二个返回值语义更新为「是否落在安装根内」（调用点均忽略，不改签名）。
- `siteRootOutsideInstall` 改用校验后的安装根；`outsideInstallHint` / `pluginDataNotice` 文案按 ADR-0069 回退 + ADR-0079 R3 安装内默认双分支重写，不提示不存在的 `site.move`、不暗示 `KORE_PLUGIN_DATA` 已是默认根。
- **ADR-0069 §2 #2 显式 root 永远优先保留**：`apply.go` 只在 `p.Root` 为空时用计算默认根，结果回显 `default_root`；既有站点重写不迁移（单测逐字断言）。

### 1.4 测试与文档

- `roots_test.go`：既有 8 条用例显式清空 `KORE_INSTALL_DIR` 做隔离（零回归）；新增 5 条正例（注入取安装内根 / 建站落安装内 / 显式 root 优先 / 安装内根过 `pluginapi.NginxPolicyWithSiteRoots` 形状 / 默认回退）与 2 组反例（8 种非法安装根值 + 建站端到端安全回退）。
- `rootactions_test.go`：`dir_provision` 形状逐字段钉住 + SDK `ValidateRootAction` 实跑；声明对照集合扩为 6 调用 + 1 内核侧原语。
- `CHANGELOG.md` 新增 `[0.12.0] - 2026-12-12`；`README.md` 默认根表、root actions 段、兼容性 `requires_kore`、发布产物文件名同步到 0.12.0。

## 2. VM 验证（宿主只读）

### 2.1 环境与前置

- 域 `kore-r3-site`（4 vCPU / 4 GiB / 20 GiB overlay），Ubuntu 24.04.5 LTS（Noble, x86_64），IP `192.168.122.125`；cloud-image + `cloud-localds` seed + `virt-install --import`，SSH 统一 `-F /dev/null -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null`。
- Go 1.26.8 官方 tarball（VM 内 `curl -fL`，sha256 `d0f743b33e8d8945e6b1f432edd15785c70507121d6e2a723b21285eddf8b57b`），`tar -hxzf` 解引用展开；gcc 13.3.0（VM 内 apt `build-essential`，供 `-race` 用）。
- 宿主只读：仅 `tar -czf` 打包未提交源码、`git archive pkg/pluginapi/v0.6.3` 取 SDK、`scp` 入 VM；最终宿主/VM 源码 sha256 逐项对齐：

```text
6750f313b03b3dab7c41d73ddc8b4d9b76686fb0bfdc978fde247661b5f91278  go.mod
70a83537d050c0b01ff09c05a6876a3b3af865ce9ba073c7d143e265b3c014dd  go.sum
7c7638250764f0a41bf0521d89460ba1bd76fe7141129784f134b8d736189958  info.json
806726e0eabbc789c28385050a50142f0e8c75e81f64e90bb7e01dbba84d9410  roots.go
4c63cc02a2b12e050d7f3dd00f2273021e0786f0875ec2dedb9bc9d66e267948  rootactions.go
2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556  dist/site-0.12.0.tar.gz
```

- 统一前置：`cd /home/kore/r3/work && export PATH=/home/kore/toolchain/go/bin:$PATH GOCACHE=/home/kore/gocache GOPATH=/home/kore/gopath GOMODCACHE=/home/kore/gopath-modcache2 GOWORK=off CGO_ENABLED=1 GOPROXY=file:///home/kore/proxy GOSUMDB=off`。
- 前置退出码原文：`EXIT[seed]=0`、`EXIT[qemu-img-create]=0`、`EXIT[virt-install]=0`、`VM_IP=192.168.122.125`、`EXIT[ssh-ready]=0`、`EXIT[apt]=0`、`EXIT[go-tarball]=0`、`EXIT[sha-go]=0`（`/home/kore/go.tgz: OK`）、`EXIT[tar-go]=0`、`EXIT[scp]=0`、`EXIT[extract]=0`、`go version go1.26.8 linux/amd64`、`gcc (Ubuntu 13.3.0-6ubuntu2~24.04.2) 13.3.0`。

### 2.2 门禁命令 + 退出码 + 原文（最终轮，`vm-final.sh`）

```text
=== FINAL gofmt -l . ===
EXIT[gofmt]=0                       # 无输出
=== FINAL go vet ./... ===
EXIT[vet]=0                         # 无诊断
=== FINAL go test -count=1 -timeout 200s ./... ===
ok  	github.com/pengtang1024/kore-plugin-site	1.170s
ok  	github.com/pengtang1024/kore-plugin-site/tests/boundary	8.848s
?   	github.com/pengtang1024/kore-plugin-site/tests/e2e	[no test files]
ok  	github.com/pengtang1024/kore-plugin-site/tests/fault	2.603s
EXIT[test]=0
=== FINAL go test -race -count=1 -timeout 200s ./... ===
ok  	github.com/pengtang1024/kore-plugin-site	2.387s
ok  	github.com/pengtang1024/kore-plugin-site/tests/boundary	9.743s
?   	github.com/pengtang1024/kore-plugin-site/tests/e2e	[no test files]
ok  	github.com/pengtang1024/kore-plugin-site/tests/fault	3.651s
EXIT[race]=0                        # 零 DATA RACE
```

### 2.3 正反例逐条原文（VM 内 `go test -v`，未删改）

```text
=== RUN   TestRootActionsDeclared
--- PASS: TestRootActionsDeclared (0.00s)
=== RUN   TestRootActionsShape
--- PASS: TestRootActionsShape (0.00s)
=== RUN   TestDefaultSiteRootIgnoresPluginData
--- PASS: TestDefaultSiteRootIgnoresPluginData (0.00s)
=== RUN   TestDefaultSiteRootWithoutEnv
--- PASS: TestDefaultSiteRootWithoutEnv (0.00s)
=== RUN   TestDefaultSiteRootBaseIsVarWww
--- PASS: TestDefaultSiteRootBaseIsVarWww (0.00s)
=== RUN   TestPluginDataNoticeMentionsPolicyReview
--- PASS: TestPluginDataNoticeMentionsPolicyReview (0.00s)
=== RUN   TestCreateUsesDefaultRoot
--- PASS: TestCreateUsesDefaultRoot (0.01s)
=== RUN   TestExplicitRootWins
--- PASS: TestExplicitRootWins (0.00s)
=== RUN   TestDefaultSiteRootUsesInstallDir
--- PASS: TestDefaultSiteRootUsesInstallDir (0.00s)
=== RUN   TestCreateUsesInstallRootWhenInjected
--- PASS: TestCreateUsesInstallRootWhenInjected (0.01s)
=== RUN   TestExplicitRootWinsWithInstallDir
--- PASS: TestExplicitRootWinsWithInstallDir (0.00s)
=== RUN   TestInstallRootPassesSiteRootPolicy
--- PASS: TestInstallRootPassesSiteRootPolicy (0.00s)
=== RUN   TestInstallDirUnsafeValuesFallBack
=== RUN   TestInstallDirUnsafeValuesFallBack//opt/kore/../etc
[WARN] KORE_INSTALL_DIR="/opt/kore/../etc" 非法（须为规范化绝对路径，不得含 .. / 控制字符 / 软链特征）：忽略，默认根回退 /var/www/<domain>。
=== RUN   TestInstallDirUnsafeValuesFallBack/relative/install
=== RUN   TestInstallDirUnsafeValuesFallBack/./install
=== RUN   TestInstallDirUnsafeValuesFallBack/install
=== RUN   TestInstallDirUnsafeValuesFallBack//opt/kore/./sites
=== RUN   TestInstallDirUnsafeValuesFallBack//opt/kore_bad
=== RUN   TestInstallDirUnsafeValuesFallBack//opt/kore@evil
=== RUN   TestInstallDirUnsafeValuesFallBack//opt/kore->/etc
--- PASS: TestInstallDirUnsafeValuesFallBack (0.00s)
    --- PASS: .../../etc (0.00s) / relative/install / ./install / install / /opt/kore/./sites / 控制字符 / @evil / ->/etc（8 条全 PASS）
=== RUN   TestCreateWithUnsafeInstallDirFallsBack
--- PASS: TestCreateWithUnsafeInstallDirFallsBack (0.00s)
PASS
ok  	github.com/pengtang1024/kore-plugin-site	0.039s
EXIT[verbose]=0
```

正例覆盖：注入安装根取 `<install>/sites/<domain>`（`defaultSiteRoot` 双返回值 true、父目录 `<install>/sites`）→ 建站 vhost 与结果 root/default_root 一致 → 显式 root 优先 → 注入后默认根过 `NginxPolicyWithSiteRoots` 形状并渲染通过 → 未注入 / 注入非法仍 `/var/www`（既有站点不迁移）。
反例覆盖：`KORE_INSTALL_DIR` 为 `..` 逃逸、相对路径、裸相对、`./` 非规范、控制字符（VM 输出显示为换行后的 `_bad`）、`@` / `->` 软链特征，共 8 种，全部安全回退且建站端到端落到 `/var/www`。

### 2.4 尝试历史与清理（不重写历史，如实留痕）

- ATTEMPT1：`cloud-localds` 用相对路径，systemd-run 下 cwd 不继承 → `cp: 对 './meta-data' 调用 stat 失败`；改绝对路径后 `EXIT[seed]=0`，未产生误导性门禁结果。
- ATTEMPT2：本地 file proxy 的 zip 用 `zip -qr` 生成，含显式目录条目 → `go: zip ... has unexpected file github.com/`；改用 `find -type f | zip -@` 后 `go mod tidy` 通过。
- ATTEMPT3：首轮 `gofmt -l .` 报 `roots.go` / `roots_test.go`；VM 内 `gofmt -w` 后回写宿主，最终 `gofmt -l .` 零输出。首轮 `go test` 两条红：`TestRootActionsDeclared`（声明 7 vs 代码调用 6）与 `TestRootActionsShape`（dir_provision 无 argv）；按「内核侧声明原语」语义补 `declaredOnlyRootActionIDs` 与形状分支后全绿。
- ATTEMPT4：发现本地 proxy zip 漏 `LICENSE` → h1 与规范 module zip 不同（`atNTkj4l4k9…`）；补 tag 根 `LICENSE` 并用全新 `GOMODCACHE` 重算得最终 `xPQi46PWtd…`。该改动进入二进制 build info，dist sha 随之从 `e5973be7…` 变为最终 `2e13d9a0…`，已按最终 go.sum 重跑全门禁与三打验证。
- 清理原文：`域 'kore-r3-site' 已销毁` `EXIT[destroy]=0`；`domain 'kore-r3-site' 已被解除定义` + 删除两个卷 `EXIT[undefine]=0`；`virsh list --all` 仅剩 `tiny10-live` / `win11-live`（既有域，未触碰）；`ls /mnt/data/vm/kore-evidence/r3*` → 无此文件；一次性 ssh key / seed / 脚本 / 源码 tar / scratch 目录已删除 `EXIT[rm-scratch]=0` / `SCRATCH_GONE`。`dsh-root` 的只读审计日志告警为非致命 warning，命令退出码均为 0。

## 3. dist 两打 + 干净树复现（R3-c）

- 命令（`vm-dist-final.sh`，与 §2.1 同一 VM/工具链/缓存）：`make dist` → `make dist` → `tar` 快照（排除 `bin/`、`dist/`、`.git`）→ `git init && git add -A && git commit` → `git archive HEAD | tar -x -C archive2` → `make dist`。

```text
打包完成: dist/site-0.12.0.tar.gz sha256=2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556 size_bytes=3026247 实际=3026247
EXIT[dist-A]=0   SHA_A=2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556
EXIT[dist-B]=0   SHA_B=2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556
EXIT[git-commit]=0
EXIT[dist-archive]=0  SHA_C=2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556
MATCH[A-B]=yes   MATCH[A-C]=yes
site-0.12.0.tar.gz: OK   EXIT[sha-check]=0
tarball_bytes=3026247  info.json size_bytes=3026247（包内相同）
```

- 宿主静态复核（纯文件操作）：`sha256sum -c` OK；包内 `info.json` 与仓库 `info.json` 逐字节 `cmp` 相同；包内 `root_actions` 7 条，末条 `dir_provision` = `{"target_template":"<install>/sites/<domain>","mode":"0755","owner_source":"plugin_identity"}`、`writes_host=false`；未含 `rewrite.d` / `.inc` 旁路。
- 产物：`kore-plugin-site/dist/site-0.12.0.tar.gz` + `.sha256`（`dist/` 被 .gitignore 忽略，与历史 0.1.x–0.11.1 产物同样不入库）。

## 4. 完成判据核对

- [x] VM 全绿：gofmt 0 / vet 0 / test 0 / race 0（原文 §2.2）；正反例逐条 PASS（§2.3）。
- [x] dist 三打（含 git archive 干净树）sha 完全一致 + sha256sum -c OK + size_bytes 逐字节自洽（§3）。
- [x] 报告落盘（本文件）；未提交、未 push、未打 tag；VM 已销毁、scratch 已删。

## 5. 未验证项与放行结论

- 未验证（属 R5，本卡不越界）：真 nginx + `curl` 的 0755/0644 属主契约 E2E（F3）、独立蓝军反例（`..` / 软链到 `config`、`data` / `sites-evil` 兄弟目录 / group-writable / 四位 mode / 非 `kore-site` owner / 已存在内容冲突）、`requires_kore` 抬版后的存量 site 升级路径、`zero-intrusion-check` 新断言（D5）。R1 的 `k2-contract.log` 只是契约形状验证，不是生产路径。
- 未验证（属其它仓/后续卡）：backup 插件允许根（R4）、`kore-plugins` 索引版本/sha 同步（G-15 第 5 步）、DESIGN-CLEAN-SITE 与 PLUGIN-PROTOCOL 更新（R6）。
- 文档漂移：本卡写域只含 `README.md` / `CHANGELOG.md`；`CONTRIBUTING.md` 仍写 0.11.1 示例（本次未获授权修改），`store-check` 会按 G-17 记非阻断 WARN，需在 R6 统一收口。
- **放行结论**：R3 自身门禁全绿、产物可复现，**技术层面可放行 R4（backup 允许根，与 R3 可并行）与 R5（测试 + 独立蓝军）**。按 ADR-0079 §3.2 顺序硬约束，**R5 蓝军反例未全过、R2 内核 `v0.1.19` 未发版前，site 默认根不得在真机切换**；ADR-0069 accepted 原文不动，未注入 `KORE_INSTALL_DIR` 的部署继续 `/var/www/<domain>`，不触发 R2 新执行面。本报告不代表发版或跨仓变更集完成。

## 6. G-15 顺序位置

变更集 `site-root-k2-controlled-dir` 的 5 步顺序中，本卡是**第 3 步**：

1. `kore` SDK：`pkg/pluginapi/v0.6.3`（peeled `e2723ca`，已推 origin）—— 已完成。
2. `kore` 内核：`v0.1.19`（R2 受控目录预置执行器 + thin-shell 精确豁免）—— 实现已完成，**tag 未发**。
3. **`kore-plugin-site` `v0.12.0`（本卡）：新动作声明 + `requires_kore>=0.1.19` + 默认根动态化 + dist 重打** —— 实现完成，未提交/未打 tag。
4. `kore-plugin-backup`：允许根 + 文案（R4）—— 未开始。
5. `kore-plugins` 索引：site 新版本 / sha / presets —— 永远最后。

顺序硬约束：site `v0.12.0` 必须在 kore `v0.1.19` **之后**发版/上架（其 `requires_kore` 下界已依赖该内核）；索引仓 tag 最后。推送顺序 origin（Gitea 权威源）先、github/gitee 镜像后；本卡均未执行。
