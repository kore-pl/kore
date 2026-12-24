# R1/R2 检查点一批一次推送 origin（第 23 轮）— 验证报告

- 执行子 agent：`r1r2-batch-push`
- 仓库：`/home/pt/Work/GolandProjects/kore-pl/kore`（真实 git 仓）
- origin：`https://gitea.iouf.cn/kore-pl/kore.git`（Gitea 权威源）
- 授权：用户已授权自动推送；一批一次；不 force push；不改旧 tag；不推 github/gitee
- 证据口径：以下命令均在推送前/推送后实时执行，命令、退出码与原文按当时输出逐字记录。
- 结论：**成功**。origin/main = `871207f2cdc046ec1d490038e30318c22ead07b0`，本地 0 领先 0 落后，运行态健康，报告落盘。

## 推送前核对

## 1. git status -sb（推送前）

命令：
```bash
git status -sb
```

退出码：`0`

判定：`## main...origin/main [领先 3]`，无落后；其余为未跟踪证据文件，不参与推送。PASS

原文：
```text
## main...origin/main [领先 3]
 M .agents/LOG/DECISIONS.md
 M web/shell.js
?? .agents/.agents/
?? .agents/specs/0013-status-combined-size-fix/
?? .agents/specs/0014-local-uninstall/
?? .agents/specs/0015-leftover-cleanup/
?? .agents/verify/appdeploy-templates-e2e-round23.md
?? .agents/verify/appdeploy-write-e2e-round22.md
?? .agents/verify/container-engine-ui-verify.md
?? .agents/verify/d1-checkpoint-push-round23.md
?? .agents/verify/d2-checkpoint-push-round23.md
?? .agents/verify/deploy-d2.md
?? .agents/verify/deploy-r67.md
?? .agents/verify/direction-vs-version-diagnosis-2026-12-12.md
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
?? .agents/verify/module-correctness-review-2026-12-12.md
?? .agents/verify/offline-dir-doc-drift-round23.md
?? .agents/verify/portable-main-migration-round23.md
?? .agents/verify/portable-unified-dir-isolated-round23.md
?? .agents/verify/post-fix-gate-mem-round23d.md
?? .agents/verify/push-origin-round23.md
?? .agents/verify/r1-checkpoint-commit-round23.md
?? .agents/verify/r1r2-batch-push-round23.md
?? .agents/verify/r2-checkpoint-commit-round23.md
?? .agents/verify/r20-scribe.md
?? .agents/verify/r21-scribe.md
?? .agents/verify/race-cache-fallback-round23.md
?? .agents/verify/redis-timeout-msg.md
?? .agents/verify/rel-doc-fix.md
?? .agents/verify/release-0.1.17-final-round23.md
?? .agents/verify/release-0.1.17-round23.md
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
?? .agents/verify/runtime-recovery-round23.md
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
?? .agents/verify/site-root-k2-adr-round23.md
?? .agents/verify/sup-golden-d.md
?? .agents/verify/sup-golden-p.md
?? .agents/verify/unified-dir-survey-round23.md
?? .agents/verify/v10-gate-status-final-round23.md
?? .agents/verify/v10-gate-status-round17.md
?? .agents/verify/v10-gate-status-round23.md
?? .agents/verify/v10-host-evidence.md
?? .agents/verify/v10-measure-round23.md
?? .agents/verify/v10-mem-ab-round23c.md
?? .agents/verify/v10-mem-fresh-round23b.md
?? .agents/verify/v10-perf-sameversion-round23.md
?? .agents/verify/waf-e2e-rootcause-round23.md
?? config/
?? data/
?? docs/DECISIONS/0078-server-management-panel-is-a-plugin.md
?? docs/DECISIONS/0079-site-root-controlled-dir-action.md
?? docs/prototypes/
```

## 2. git rev-list --left-right --count origin/main...HEAD（推送前）

命令：
```bash
git rev-list --left-right --count origin/main...HEAD
```

退出码：`0`

判定：`0 3`（落后 0 / 领先 3）。PASS

原文：
```text
0	3
```

## 3. git log --oneline origin/main..HEAD（推送前）

命令：
```bash
git log --oneline origin/main..HEAD
```

退出码：`0`

判定：恰好 3 个提交，hash / [agent:*] 前缀 / type(scope) 与预期逐条吻合（交付文案为同一语义的完整版）。PASS

原文：
```text
871207f [agent:r2-checkpoint-commit] feat(core/privilege): 落 ADR-0079 R2 受控目录预置执行器/分派/thin-shell 精确豁免检查点
e2723ca [agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）
127e474 [agent:lead] docs(core): 落 C5 复验 PASS 报告与证据并回填台账
```

## 3b. git rev-parse HEAD（推送前）

命令：
```bash
git rev-parse HEAD
```

退出码：`0`

判定：HEAD = `871207f2cdc046ec1d490038e30318c22ead07b0`，与预期一致。PASS

原文：
```text
871207f2cdc046ec1d490038e30318c22ead07b0
```

## 4. git merge-base --is-ancestor origin/main HEAD

命令：
```bash
git merge-base --is-ancestor origin/main HEAD
```

退出码：`0`

判定：exit 0 → origin/main 是 HEAD 祖先，可快进；无需强推。PASS

原文：
```text
```

### 本批提交清单（origin/main..HEAD，共 3 个）

| 顺序 | 短 hash | 提交 |
|---|---|---|
| 1（最新 / HEAD） | `871207f` | `[agent:r2-checkpoint-commit] feat(core/privilege): 落 ADR-0079 R2 受控目录预置执行器/分派/thin-shell 精确豁免检查点` |
| 2 | `e2723ca` | `[agent:r1-checkpoint-push] feat(pluginapi): 落 R1 受控目录预置声明与校验及验证报告（ADR-0079 方案 A）` |
| 3 | `127e474` | `[agent:lead] docs(core): 落 C5 复验 PASS 报告与证据并回填台账` |

与任务下发的 3 个预期提交逐条吻合，无额外提交 → 允许推送。

### 远端拓扑（推送前核对 origin 指向 Gitea）

```text
gitea	ssh://git@gitea.iouf.cn:2222/kore-pl/kore.git (fetch)
gitea	ssh://git@gitea.iouf.cn:2222/kore-pl/kore.git (push)
gitee	git@gitee.com:pengtang1024/kore.git (fetch)
gitee	git@gitee.com:pengtang1024/kore.git (push)
github	git@github.com:kore-pl/kore.git (fetch)
github	git@github.com:kore-pl/kore.git (push)
origin	https://gitea.iouf.cn/kore-pl/kore.git (fetch)
origin	https://gitea.iouf.cn/kore-pl/kore.git (push)
```

## 推送

## 5. git push origin main（仅一次；无 tag / --all / --force）

命令：
```bash
git push origin main
```

退出码：`0`

判定：exit 0，`b91e13a..871207f  main -> main` 推送成功。凭证存储锁告警为非致命（只读文件系统），按任务口径忽略；未重试、未强推、未带 tag、未 --all。

原文：
```text
fatal: 无法在 1000 ms 获得凭证存储锁: 只读文件系统
To https://gitea.iouf.cn/kore-pl/kore.git
   b91e13a..871207f  main -> main
```

## 推后核对

## 6a. git status -sb

命令：
```bash
git status -sb
```

退出码：`0`

判定：`## main...origin/main`，无 `[领先 N]` / `[落后 N]` → 0 领先 0 落后。PASS

原文：
```text
## main...origin/main
 M .agents/LOG/DECISIONS.md
 M web/shell.js
?? .agents/.agents/
?? .agents/specs/0013-status-combined-size-fix/
?? .agents/specs/0014-local-uninstall/
?? .agents/specs/0015-leftover-cleanup/
?? .agents/verify/appdeploy-templates-e2e-round23.md
?? .agents/verify/appdeploy-write-e2e-round22.md
?? .agents/verify/container-engine-ui-verify.md
?? .agents/verify/d1-checkpoint-push-round23.md
?? .agents/verify/d2-checkpoint-push-round23.md
?? .agents/verify/deploy-d2.md
?? .agents/verify/deploy-r67.md
?? .agents/verify/direction-vs-version-diagnosis-2026-12-12.md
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
?? .agents/verify/module-correctness-review-2026-12-12.md
?? .agents/verify/offline-dir-doc-drift-round23.md
?? .agents/verify/portable-main-migration-round23.md
?? .agents/verify/portable-unified-dir-isolated-round23.md
?? .agents/verify/post-fix-gate-mem-round23d.md
?? .agents/verify/push-origin-round23.md
?? .agents/verify/r1-checkpoint-commit-round23.md
?? .agents/verify/r1r2-batch-push-round23.md
?? .agents/verify/r2-checkpoint-commit-round23.md
?? .agents/verify/r20-scribe.md
?? .agents/verify/r21-scribe.md
?? .agents/verify/race-cache-fallback-round23.md
?? .agents/verify/redis-timeout-msg.md
?? .agents/verify/rel-doc-fix.md
?? .agents/verify/release-0.1.17-final-round23.md
?? .agents/verify/release-0.1.17-round23.md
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
?? .agents/verify/runtime-recovery-round23.md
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
?? .agents/verify/site-root-k2-adr-round23.md
?? .agents/verify/sup-golden-d.md
?? .agents/verify/sup-golden-p.md
?? .agents/verify/unified-dir-survey-round23.md
?? .agents/verify/v10-gate-status-final-round23.md
?? .agents/verify/v10-gate-status-round17.md
?? .agents/verify/v10-gate-status-round23.md
?? .agents/verify/v10-host-evidence.md
?? .agents/verify/v10-measure-round23.md
?? .agents/verify/v10-mem-ab-round23c.md
?? .agents/verify/v10-mem-fresh-round23b.md
?? .agents/verify/v10-perf-sameversion-round23.md
?? .agents/verify/waf-e2e-rootcause-round23.md
?? config/
?? data/
?? docs/DECISIONS/0078-server-management-panel-is-a-plugin.md
?? docs/DECISIONS/0079-site-root-controlled-dir-action.md
?? docs/prototypes/
```

## 6b. git rev-list --left-right --count origin/main...HEAD

命令：
```bash
git rev-list --left-right --count origin/main...HEAD
```

退出码：`0`

判定：`0 0`。PASS

原文：
```text
0	0
```

## 6c. git rev-parse HEAD

命令：
```bash
git rev-parse HEAD
```

退出码：`0`

判定：本地 HEAD = `871207f2cdc046ec1d490038e30318c22ead07b0`。

原文：
```text
871207f2cdc046ec1d490038e30318c22ead07b0
```

## 6d. git ls-remote origin refs/heads/main

命令：
```bash
git ls-remote origin refs/heads/main
```

退出码：`0`

判定：远端 main = `871207f2cdc046ec1d490038e30318c22ead07b0`，等于本地 HEAD。PASS

原文：
```text
871207f2cdc046ec1d490038e30318c22ead07b0	refs/heads/main
```

## 运行态复核（推送不应影响运行态）

## 7a. healthz

命令：
```bash
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8787/-/healthz
```

退出码：`0`

判定：HTTP 200。PASS

原文：
```text
200
```

## 7b. systemctl is-active kore

命令：
```bash
systemctl is-active kore
```

退出码：`0`

判定：`active`。PASS

原文：
```text
active
```

## 7c. systemctl show kore -p MainPID

命令：
```bash
systemctl show kore -p MainPID
```

退出码：`0`

判定：`MainPID=2469315`，与预期一致、未变。PASS

原文：
```text
MainPID=2469315
```

## 完成判据核对

| 判据 | 结果 |
|---|---|
| origin/main = 871207f | PASS（`871207f2cdc046ec1d490038e30318c22ead07b0`） |
| 本地 0/0 | PASS（`0	0`） |
| 运行态健康 | PASS（200 / active / MainPID=2469315 未变） |
| 报告落盘 | PASS（本文件，未跟踪证据） |
| 未推 github/gitee、无 tag | PASS（仅执行 `git push origin main`） |

