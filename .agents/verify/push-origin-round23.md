# push origin main — round23（4 个检查点一批一次）

- 时间：2026-12-11 约 23:43 +08:00（Asia/Shanghai）
- 执行：子 agent push-origin-r23；用户已明确授权本次推送
- 权威源：origin = https://gitea.iouf.cn/kore-pl/kore.git
- 边界：只对 origin 的 main 执行一次普通 push；无 --force、无 tag、无 --all；未改任何文件、未提交、未打/改/删 tag；未碰运行态；未打印凭据。

## 一、推送前核对（原文 + 退出码）

### 1. `git status -sb`  [exit=0]

```
## main...origin/main [领先 4]
?? .agents/.agents/
?? .agents/verify/appdeploy-templates-e2e-round23.md
?? .agents/verify/appdeploy-write-e2e-round22.md
?? .agents/verify/container-engine-ui-verify.md
?? .agents/verify/deploy-d2.md
?? .agents/verify/deploy-r67.md
?? .agents/verify/dns-engine-ui-verify.md
?? .agents/verify/doc-drift-r25.md
?? .agents/verify/docker-group-grant-round21.md
?? .agents/verify/e2e-content-write.md
?? .agents/verify/e2e-deploy-write.md
?? .agents/verify/e2e-system-write.md
?? .agents/verify/fault-serial.md
?? .agents/verify/fd-hygiene-gogc-round23.md
?? .agents/verify/g11-nongoal-gate-round23.md
?? .agents/verify/g18-presets-isolated-round17.md
?? .agents/verify/g18-presets-round23.md
?? .agents/verify/g28-appdeploy-discover-maturity.md
?? .agents/verify/g28-dns-container-engine-ui.md
?? .agents/verify/g28-engine-install-fixed.md
?? .agents/verify/g28-engine-install-ui.md
?? .agents/verify/local-deploy-round14.md
?? .agents/verify/local-plugin-067-round20.md
?? .agents/verify/local-update-plan.md
?? .agents/verify/make-check-cache-unified-round23.md
?? .agents/verify/make-check-green-round23.md
?? .agents/verify/offline-dir-doc-drift-round23.md
?? .agents/verify/post-fix-gate-mem-round23d.md
?? .agents/verify/r20-scribe.md
?? .agents/verify/r21-scribe.md
?? .agents/verify/race-cache-fallback-round23.md
?? .agents/verify/redis-timeout-msg.md
?? .agents/verify/rel-doc-fix.md
?? .agents/verify/release-backfill-round23.md
?? .agents/verify/release-batch-plan.md
?? .agents/verify/release-batch-prep.md
?? .agents/verify/release-d2-r80.md
?? .agents/verify/release-doc-align-2026-12-08.md
?? .agents/verify/release-doc-verify-independent.md
?? .agents/verify/release-inject-verify.md
?? .agents/verify/release-prep-r2.md
?? .agents/verify/release-r67.md
?? .agents/verify/release-r79.md
?? .agents/verify/release-v0112.md
?? .agents/verify/run-user-model.md
?? .agents/verify/screenshots/adp-debug-desktop-01.png
?? .agents/verify/screenshots/appdeploy-maturity-desktop-01.png
?? .agents/verify/screenshots/appdeploy-maturity-mobile-01.png
?? .agents/verify/screenshots/container-engine-ui-desktop-01.png
?? .agents/verify/screenshots/container-engine-ui-mobile-01.png
?? .agents/verify/screenshots/discover-maturity-desktop-01.png
?? .agents/verify/screenshots/discover-maturity-mobile-01.png
?? .agents/verify/screenshots/dns-engine-ui-desktop-01.png
?? .agents/verify/screenshots/dns-engine-ui-mobile-01.png
?? .agents/verify/screenshots/engine-install-empty-desktop-01.png
?? .agents/verify/screenshots/engine-install-empty-mobile-01.png
?? .agents/verify/screenshots/engine-install-fixed-desktop-01.png
?? .agents/verify/screenshots/engine-install-fixed-mobile-01.png
?? .agents/verify/screenshots/engine-install-ui-desktop-01.png
?? .agents/verify/screenshots/engine-install-ui-mobile-01.png
?? .agents/verify/screenshots/firstscreen-90k-after-clean-desktop-01.png
?? .agents/verify/screenshots/firstscreen-90k-after-clean-mobile-01.png
?? .agents/verify/screenshots/firstscreen-90k-before-clean-desktop-01.png
?? .agents/verify/screenshots/firstscreen-90k-before-clean-mobile-01.png
?? .agents/verify/screenshots/firstscreen-90k-degrade-desktop-01.png
?? .agents/verify/screenshots/migrate-rewrite-desktop-01.png
?? .agents/verify/screenshots/migrate-rewrite-mobile-01.png
?? .agents/verify/screenshots/probe-850215-desktop-01.png
?? .agents/verify/screenshots/probe-f3b21e-desktop-01.png
?? .agents/verify/screenshots/r13-firstscreen-desktop-01.png
?? .agents/verify/screenshots/site-rewrite-desktop-01.png
?? .agents/verify/screenshots/site-rewrite-inline-desktop-01.png
?? .agents/verify/screenshots/site-rewrite-inline-mobile-01.png
?? .agents/verify/screenshots/site-rewrite-mobile-01.png
?? .agents/verify/screenshots/svc-baseline-desktop-01.png
?? .agents/verify/sup-golden-d.md
?? .agents/verify/sup-golden-p.md
?? .agents/verify/v10-gate-status-round17.md
?? .agents/verify/v10-gate-status-round23.md
?? .agents/verify/v10-host-evidence.md
?? .agents/verify/v10-measure-round23.md
?? .agents/verify/v10-mem-ab-round23c.md
?? .agents/verify/v10-mem-fresh-round23b.md
?? .agents/verify/v10-perf-sameversion-round23.md
?? .agents/verify/waf-e2e-rootcause-round23.md
?? data/
?? dist/kore-0.1.1.tar.gz
?? dist/kore-0.1.1.tar.gz.sha256
?? dist/kore-0.1.10.tar.gz
?? dist/kore-0.1.10.tar.gz.sha256
?? dist/kore-0.1.12.tar.gz
?? dist/kore-0.1.12.tar.gz.sha256
?? dist/kore-0.1.13.tar.gz
?? dist/kore-0.1.13.tar.gz.sha256
?? dist/kore-0.1.15.tar.gz
?? dist/kore-0.1.15.tar.gz.sha256
?? dist/kore-0.1.16.tar.gz
?? dist/kore-0.1.16.tar.gz.sha256
?? dist/kore-0.1.16/
?? dist/kore-0.1.2.tar.gz
?? dist/kore-0.1.2.tar.gz.sha256
?? dist/kore-0.1.3.tar.gz
?? dist/kore-0.1.3.tar.gz.sha256
?? dist/kore-0.1.4.tar.gz
?? dist/kore-0.1.4.tar.gz.sha256
?? dist/kore-0.1.5.tar.gz
?? dist/kore-0.1.5.tar.gz.sha256
?? dist/kore-0.1.6.tar.gz
?? dist/kore-0.1.6.tar.gz.sha256
?? dist/kore-0.1.7.tar.gz
?? dist/kore-0.1.7.tar.gz.sha256
?? dist/kore-0.1.8.tar.gz
?? dist/kore-0.1.8.tar.gz.sha256
?? dist/kore-0.1.9.tar.gz
?? dist/kore-0.1.9.tar.gz.sha256
```

判定：`main...origin/main [领先 4]`，无落后；tracked 干净（无任何 modified/staged）；仅有未跟踪的评审文档、截图与 dist 产物。符合预期。

### 2. `git log --oneline origin/main..HEAD`  [exit=0]

```
2e91fa0 [agent:check-cache] fix(gates): make check 统一回退可写 Go 缓存
c0f69f5 [agent:race-cache] fix(gates): race 门禁在只读缓存下回退可写 GOMODCACHE
c66ab3d [agent:offline-dir-doc] docs(docs): --offline-dir 表述改为已实现入口与 ADR 引用
8a7a303 [agent:fd-hygiene] fix(core/fd): 只关闭无 CLOEXEC 的继承 fd，避免误关 runtime netpoll
```

判定：恰好 4 个提交，hash / 顺序 / 描述与预期完全一致，无额外提交。符合预期。

### 3. `git rev-list --left-right --count origin/main...HEAD`  [exit=0]

```
0	4
```

判定：本地领先 4、远端落后 0。符合预期。

→ 三项推送前核对全部通过，执行推送。

## 二、推送（一次）

命令：`git push origin main`（无 --force、不带 tag、不带 --all）

退出码：**0**

原文（stdout）：

```
===== CMD: git push origin main =====
[exit=0]
```

原文（stderr）：

```
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
To https://gitea.iouf.cn/kore-pl/kore.git
   53e34a5..2e91fa0  main -> main
```

说明：stderr 中「无法在 1000 ms 获得凭证存储锁: 只读文件系统」是非致命告警，未含凭据；推送本体成功，`53e34a5..2e91fa0  main -> main`。未重试、未改 refspec 换方式绕过。

## 三、推送后核对（原文 + 退出码）

### 1. `git status -sb`（前 3 行）[exit=0]

```
## main...origin/main
?? .agents/.agents/
?? .agents/verify/appdeploy-templates-e2e-round23.md
```

判定：无领先、无落后。符合预期。

### 2. `git rev-list --left-right --count origin/main...HEAD`  [exit=0]

```
0	0
```

判定：本地与 origin 完全一致。符合预期。

### 3. `git log -1 --oneline`  [exit=0]

```
2e91fa0 [agent:check-cache] fix(gates): make check 统一回退可写 Go 缓存
```

判定：HEAD 为 2e91fa0。符合预期。

### 4. 远端引用值补验

```
$ git rev-parse origin/main   → 2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4   [exit=0]
$ git rev-parse HEAD          → 2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4   [exit=0]
```

→ origin/main 指向 2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4，本地与 origin 0/0。

## 四、运行态复核（推送不应影响运行态）

### 1. `curl -s -o /dev/null -w "HTTP:%{http_code}\n" http://127.0.0.1:8787/-/healthz`  [exit=0]

```
HTTP:200
```

### 2. `systemctl show kore.service -p MainPID --value`  [exit=0]

```
1885
```

判定：8787 /-/healthz 返回 200；MainPID 仍为 1885，未变化。推送未影响运行态。未碰 .kore-local* / bin/kored / kore.service。

## 五、未推 github / gitee 的说明

本轮只推了 origin（https://gitea.iouf.cn/kore-pl/kore.git）的 main。仓库虽配置了 github、gitee、gitea 三个远端，但按约定 github / gitee（及 gitea ssh 远端）只在发版 tag 时推；本轮非发版，故未推、未建/改/删任何 tag，未刷屏其它远端。

## 完成判据核对

- [x] origin/main 指向 2e91fa0（2e91fa06449eebe6d1a25f9bb9c5eec7ccdad1b4）
- [x] 本地与 origin 0/0
- [x] 报告落盘（本文件，未跟踪）
