# site v0.12.1 发版执行报告（round23 / agent site-v0121）

> 执行时间：2026-12-12 18:03–18:12 +08:00。角色：执行子 agent（lead 派发，深度 1，无下级可派）。
> 目标：仅把 `requires_kore` 下界 `>=0.1.19` → `>=0.1.20`（v0.1.19 含四位 mode 绕过缺陷，v0.1.20 修复），版本 `0.12.0` → `0.12.1`（patch），dist 重打；代码逻辑与测试零改动。
> 写域：`kore-plugin-site/{info.json,manifest.json,CHANGELOG.md,README.md,dist/site-0.12.1.tar.gz,dist/site-0.12.1.tar.gz.sha256}` + 本报告 `kore/.agents/verify/site-v0121-round23.md`（kore 仓未跟踪证据）。未改内核 / 索引 / 运行态。
> **结论：本地侧全部完成（commit / tag / dist / 门禁 / 运行态复核）；`origin` 推送被 Gitea 502 阻塞，见 §6。**

## 1. 前置复核（只读）

```text
$ cd /home/pt/Work/GolandProjects/kore-pl/kore-plugin-site
$ git status -sb            → ## develop                       EXIT=0
$ git log --oneline -5      → be1857c 头（0.12.0 / develop）  EXIT=0
$ git branch --show-current → develop                          EXIT=0
$ git tag -l "v0.12*"       → v0.12.0                          EXIT=0
$ git rev-parse -q --verify refs/tags/v0.12.1 → TAG_ABSENT     EXIT=0（无 v0.12.1）
$ git rev-list --left-right --count origin/develop...develop → 0 0   EXIT=0
$ git remote -v             → origin/gitee/github（本次只推 origin） EXIT=0
```

## 2. 元数据改动（代码 / 测试 / go.mod / go.sum 零改动）

```text
info.json:4    version 0.12.0 → 0.12.1
info.json:117  requires_kore ">=0.1.19 <0.2.0" → ">=0.1.20 <0.2.0"（上界不变）
manifest.json:3/:5 同步 version / requires_kore（make dist 前置一致性校验依赖此同步）
CHANGELOG.md   新增 [0.12.1] - 2026-12-12 修复条目：下界抬到含四位 mode 修复的 v0.1.20；代码与测试零改动
README.md:210/:252/:254  发布产物文件名与 requires_kore 同步到 0.12.1 / >=0.1.20
info.json:129  size_bytes 由 make dist 回填 3026247 → 3026255
```

$ git diff --stat（改动前，未含 dist）：
```text
 CHANGELOG.md  | 11 +++++++++++
 README.md     |  6 +++---
 info.json     |  4 ++--
 manifest.json |  4 ++--
 4 files changed, 18 insertions(+), 7 deletions(-)
```
$ git status --short go.mod go.sum → 空（未改依赖）
$ grep -rnE "0\.12\.0|0\.1\.19|3026247" --include="*.go" . → roots.go:20 注释残留「requires_kore 下界已抬到 0.1.19」；按 lead「代码零改动」指令未改，仅留痕（无功能影响）。

## 3. 构建与 dist 重打

### 3.1 环境与离线依赖（宿主，可写隔离缓存）

默认 GOCACHE `/home/pt/.cache/go-build` 与 GOMODCACHE `/home/pt/go/pkg/mod` 均为 read-only filesystem，直接 `make dist` 报：
```text
apply.go:8:2: open /home/pt/go/pkg/mod/cache/download/github.com/pengtang1024/kore/pkg/pluginapi/@v/v0.6.3.lock: read-only file system
make: *** [Makefile:17：build] 错误 1    EXIT=2
```
按任务卡允许的「可写 GOCACHE」路径处理，不联网、不改仓内依赖文件：
```text
BASE=/home/pt/Work/GolandProjects/kore-pl/.tmp/site-v0121-offline
git archive pkg/pluginapi/v0.6.3（kore 仓本地 tag，peeled 3d8f98d）→ 取 pkg/pluginapi 源码 + 仓库根 LICENSE
find github.com -type f | zip -q -@ …/@v/v0.6.3.zip（避免显式目录条目，R3 报告 §2.4 ATTEMPT2 口径）
GOCACHE=$BASE/gocache GOMODCACHE=$BASE/modcache GOWORK=off GOPROXY=file://$BASE/proxy GOSUMDB=off
$ go mod download -json github.com/pengtang1024/kore/pkg/pluginapi@v0.6.3   EXIT=0
  Sum      = h1:xPQi46PWtd0eBw333f1vOEmYzot/6rteSGS1jR3Nmv4=   ← 与 go.sum 逐字一致
  GoModSum = h1:yg6DLNEISL1kqt4tlppm2xICAaTb42zcsX1MKk8SAvU=   ← 与 go.sum 逐字一致
```
说明：两个公共 proxy 均无该嵌套 module（R3 已证 404），离线 file proxy 是唯一可复现来源；只用 tag 源码，零跨仓 replace / go.work。

### 3.2 dist 两打 + 干净树复现

```text
$ make dist（A）：CGO_ENABLED=0 GOWORK=off GOAMD64=v1 go build -trimpath -buildvcs=false -ldflags="-s -w" -o bin/site .
  打包完成: dist/site-0.12.1.tar.gz sha256=756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4 size_bytes=3026255 实际=3026257
  EXIT[dist-A]=0
$ make dist（B）：同上原文，sha256=756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4
  EXIT[dist-B]=0
$ cd dist && sha256sum -c site-0.12.1.tar.gz.sha256 → site-0.12.1.tar.gz: OK   EXIT=0
$ git ls-files -z | tar --null -T - -cf - | tar -xf - -C clean-src
  && cd clean-src && git init && git add -A && git commit -m "clean tree snapshot"   EXIT=0
$ git archive HEAD | tar -x -C clean-archive && cd clean-archive && make dist
  打包完成: dist/site-0.12.1.tar.gz sha256=756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4 size_bytes=3026255 实际=3026257
  EXIT[dist-archive]=0
MATCH[A-B]=yes   MATCH[A-C]=yes
```
产物核对：
```text
$ tar -tzf dist/site-0.12.1.tar.gz → info.json / bin/ / bin/site / SHA256SUMS
$ tar -xOzf … info.json | grep -E version|requires_kore|size_bytes
  4:  "version": "0.12.1"
  117:"requires_kore": ">=0.1.20 <0.2.0"
  129:"size_bytes": 3026255
$ tar -xOzf … info.json | cmp - info.json → CMP_OK（包内与仓库清单逐字节一致）
$ cat dist/site-0.12.1.tar.gz.sha256
  756ffb608c85f11980ceee8e1d53d693c10a96c19698c386152a91962c95b8d4  site-0.12.1.tar.gz
旧产物 dist/site-0.12.0.tar.gz sha 2e13d9a08067d0908bf3b8bb9360f7439ed4f6bcb6c6636d1c3202e03d4d6556 保留未改。
```

## 4. 门禁 make check（同一隔离环境）

```text
$ make check   EXIT=0
gofmt: clean
GOWORK=off go vet ./...
GOWORK=off go test -timeout 200s ./...
ok  github.com/pengtang1024/kore-plugin-site  0.365s
ok  github.com/pengtang1024/kore-plugin-site/tests/boundary  13.982s
?   github.com/pengtang1024/kore-plugin-site/tests/e2e  [no test files]
ok  github.com/pengtang1024/kore-plugin-site/tests/fault  2.527s
[RUN ] race: CGO_ENABLED=1 go test -race -count=1 -timeout 300s ./tests/boundary/...
ok  github.com/pengtang1024/kore-plugin-site/tests/boundary  7.954s   （零 DATA RACE）
```

## 5. 提交与 tag

```text
$ git add -f dist/site-0.12.1.tar.gz dist/site-0.12.1.tar.gz.sha256   EXIT=0（dist/ 被 .gitignore 忽略，需 -f；既成惯例入库）
$ git commit -s -m "[agent:site-v0121] fix(site): requires_kore 抬到 >=0.1.20（ADR-0079 R5 四位 mode 修复）" -- info.json manifest.json CHANGELOG.md README.md dist/site-0.12.1.tar.gz dist/site-0.12.1.tar.gz.sha256
  [develop 489aa79] …  6 files changed, 20 insertions(+), 8 deletions(-)   EXIT=0
  commit sha = 489aa79ef99e3c97290108a9e92541fe4d1a5225
  subject 与 lead 指定逐字一致；按 site 仓 AGENTS.md 追加 DCO trailer Signed-off-by: pengtang1024 <pengtang1024@qq.com>
$ git status -sb → ## develop（干净）
$ git tag -a v0.12.1 489aa79ef99e3c97290108a9e92541fe4d1a5225 -m "site v0.12.1: requires_kore>=0.1.20（四位 mode 修复）"   EXIT=0
$ git cat-file -t refs/tags/v0.12.1 → tag   EXIT=0
$ git rev-parse refs/tags/v0.12.1^{} → 489aa79ef99e3c97290108a9e92541fe4d1a5225   EXIT=0
$ git rev-list --left-right --count origin/develop...develop → 0 1（FF）
```

## 6. origin 推送（阻塞：Gitea 502）

```text
$ git push origin develop
fatal: 无法访问 'https://gitea.iouf.cn/kore-pl/kore-plugin-site.git/'：The requested URL returned error: 502
PUSH_DEVELOP_EXIT=128
$ git push origin v0.12.1
fatal: 同上 502
PUSH_TAG_EXIT=128
$ curl -sS -o /dev/null -w "%{http_code}" https://gitea.iouf.cn/            → 502
$ curl … https://gitea.iouf.cn/api/health                                  → 502
$ curl … "…/info/refs?service=git-receive-pack"                            → 502
$ curl -4 … https://gitea.iouf.cn/                                         → 502（IPv4 同）
$ curl -v … https://gitea.iouf.cn/  → < HTTP/2 502 / server: nginx（反代后端不可用）
$ env | grep -iE "^(http|https|all|no)_proxy=" → NO_PROXY_ENV（排除本地代理因素）
$ git ls-remote origin refs/tags/v0.12.1^{} → 502（EXIT=128；远端尚未收到 tag）
```
结论：502 来自 gitea.iouf.cn 的 nginx 反代，根路径 / API / 仓库端点全部 502，IPv4/IPv6 一致，非本地 git 配置或凭据问题。**origin develop 与 v0.12.1 tag 尚未推送**，完成判据中「tag 推 origin」一项未完成。已即时 send_message 通知 lead。未推 github/gitee、未 force push、未改旧 tag、未带 --all。

## 7. 运行态复核（只读，未改动）

```text
$ curl -sS -o - -w "HTTP_HEALTHZ=%{http_code}\n" http://127.0.0.1:8787/-/healthz
HTTP_HEALTHZ=200   EXIT=0
body={"status":"ok","invoke_budget":"16 MiB",…}
$ systemctl show kore.service -p MainPID -p ActiveState -p SubState
ActiveState=active  SubState=running  MainPID=2469315（与基线一致）
```
本轮未改 `.kore-local.yaml` / `.kore-local-state/` / `.kore-local-run/` / `bin/kored`，未重启服务（G-29）。

## 8. 清理与边界

- 离线 proxy / 隔离缓存 / 干净树副本均在 `kore-pl/.tmp/site-v0121-offline/`，仅验证用途，不入库；收尾删除。
- 索引仓 kore-plugins 未收录本版（本卡不碰索引仓）；github/gitee 镜像未推（按 lead 指令）。
- roots.go:20 注释仍写 0.1.19，按「代码零改动」未动；如需清理另开卡。
- 未验证：v0.1.19 四位 mode 绕过缺陷本身（属内核 R5，lead 已只读确认 v0.1.20 修复）、真实安装升级路径。

## 9. 完成判据核对

| 判据 | 状态 | 证据 |
| --- | --- | --- |
| v0.12.1 tag 推 origin | **阻塞** | §6 Gitea 502，本地 tag 已建且 peeled 正确 |
| requires_kore >=0.1.20 | ✓ | §2 info/manifest/README/CHANGELOG + §3.2 包内 info.json |
| dist sha 一致 | ✓ | §3.2 三打同值 756ffb60… + sha256sum -c OK |
| 运行态健康 | ✓ | §7 healthz 200 / MainPID 2469315 |
| 报告落盘 | ✓ | 本文件 |
| 门禁全绿 | ✓ | §4 make check exit 0（gofmt/vet/test/race） |

## 10. 推送重试记录

写完本报告后再重试一次（不 sleep、不轮询）：
```text
$ curl -sS -o /dev/null -w "%{http_code}" https://gitea.iouf.cn/api/health → 502
$ git push origin develop  → 同上 502   PUSH_DEVELOP_RETRY_EXIT=128
$ git push origin v0.12.1  → 同上 502   PUSH_TAG_RETRY_EXIT=128
$ git ls-remote origin refs/heads/develop refs/tags/v0.12.1 → 502   LSREMOTE_EXIT=128
```
两次尝试（共 4 条 push）均 128；`origin/develop` 仍落后本地 1 提交、远端无 v0.12.1。**阻塞项是 Gitea 服务端 502，本地产物与提交已就绪，服务端恢复后只需 `git push origin develop` + `git push origin v0.12.1` 各一次即可收口（无需重建、无需 amend/tag 重打）。**
