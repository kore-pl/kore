# Round 67 · site「连接已检测容器」真机复跑 —— 独立验收复核（G-09）

- **总评：BLOCKED**
- 复核者：`site-connect-verifier`（独立 verifier，G-09）｜任务：`task-387`（rev1 → claim 后 rev2）
- 复核对象：`site-connect-live` 报告 `.agents/verify/site-connect-container-live.md`（148 行，commit `30467daebe5be6ef170680640a67cdf035d96d76`，总评自称 PASS）
- 复核时间：2026-11-29 21:34（本机）
- 复核方式：**全程只读**。未重跑容器、未联网业务、未改 8787 / `.kore-local-*` / 宿主 `/etc`；仅允许只读 `curl -s healthz`、`docker ps -a` / `docker network ls`。仅写本验收报告一个文件。
- 独立性：本报告不复用实现者结论，所有数字均回读报告原文 + 交叉核对源码 + 独立复跑只读门禁后得出。

## 结论摘要

报告**事实层面全部成立**：六步数字自洽、源码逐条吻合、清理回读当前态全绿、git 合规、门禁复跑通过，**无数字编造、无清理不实、无夸大断言、无源码冲突**。

但**第④维「诚实边界」有两处披露缺失**，均为任务卡（`task-386` 诚实边界段、`task-387` 第④维）明文要求而报告未落实：

1. 未做可选对照（`task-386` 步骤 6「停掉容器再 `site.list`」），报告既未执行也未标注「未做」——`task-386` 明确要求「可选对照未做都要如实记」。
2. 未显式声明「只证明本机隔离环境、不代表所有发行版 / 所有 nginx 容器」的适用边界——`task-386` 诚实边界段要求此声明；报告仅描述隔离环境本身，未给出「不外推」的否定式边界。

按「六维任一 FAIL → BLOCKED」验收口径判 **BLOCKED**。两处均为**文档披露补句即可修正**，不涉及任何数据/清理/源码问题：implementer 补两句后本复核可即时转 PASS，无需重跑任何实验。

## 六维逐项

### ① 六步证据自洽 — PASS

逐条回读报告与源码交叉，全部数字有出处、前后一致：

- 步骤 1：`nginx_mode=off`、`nginx_reason="nginx_mode=off：已关闭 nginx 校验与重载"`、`nginx_container=sitebench-kore-1795958739` 与 `inspect.go:17-20` off 分支回填 `InstallCommand` + `detectNginxContainer()` 一致。
- 步骤 2：`BROWSER_JSON` 的 `steps=[login clicked, onboarding skipped, connect button visible, connect button clicked]`、`buttonText="连接已检测容器 · sitebench-kore-1795958739"`、`buttonDisabled=false`、`statusText="已切换到容器模式：现在建站会真正校验并 reload nginx"`、`relist.nginx_mode=docker` —— 与 `sites.js:456/472/474-475` 文案和禁用逻辑逐字吻合。
- 步骤 3 / 步骤 4：`site.list` `nginx_mode=docker`（off→docker 真切换）；`site.create` 的 `test_passed=true / reloaded=true / applied=true / config_saved=true / status=applied / created=true / test_skipped=false / reload_skipped=false / php_enabled=false` 与 `apply.go:100` `applied := testOutcome.ran && testOutcome.err==nil && reloadOutcome.ran && reloadOutcome.err==nil` 及 `apply.go:119-122` applied 覆盖 `saved_not_applied` 的判定完全一致；`default_root_base` 与隔离 KORE_STATE_DIR 一致。
- 步骤 5 三重回读：`docker exec nginx -T` 含 `server_name site.kore.test` / `curl` HTTP200 且 body 含标记串 `site-connect-container-ok` / `site.list.reloaded=true,test_ok=true` —— 三者互相印证，且 `outside_install=true` 有合理解释（站点根在容器 `/var/www`，零侵入边界外），不影响 applied 判定。
- 步骤 6：清理命令逐条贴出退出码（kored terminated rc0、`docker rm -f` rc0、`docker network rm` rc0、inspect rc1 no such object、`ps -a` 空、`ss` 空、healthz 200、`bin/kored version` 0.1.9、`ls /tmp/ksc*` 空）。

标识一致性复核：容器名 `sitebench-kore-1795958739` 出现 8 处、网络名 `sitebench-net-1795958739` 出现 3 处、标记串 `site-connect-container-ok` 出现 2 处，全文一致，无矛盾。

### ② 源码交叉实证 — PASS

| 报告声称 | 源码证据 | 结论 |
| --- | --- | --- |
| 浏览器点按钮真调 `site.config.set {nginx_mode:'docker', docker_container}` | `kore/web/sites.js:445-461` `connectNginxContainer()` → `invoke('site.config.set', {values:{nginx_mode:'docker', docker_container:name}})` | ✅ |
| 状态文案「已切换到容器模式：现在建站会真正校验并 reload nginx」 | `kore/web/sites.js:456` `setStatus('已切换到容器模式：现在建站会真正校验并 reload nginx','ok')` | ✅ |
| 按钮文案与禁用态由检测容器决定 | `kore/web/sites.js:472` `'连接已检测容器 · '+name`；`:474` `data-action="site-connect-container"`；`:475` `connect.disabled=!name` | ✅ |
| `off` 注入由环境变量支持 | `kore/internal/core/supervisor/start.go:108` `cmd.Env = append(os.Environ(), env...)` | ✅ |
| file 配置优先于环境变量 | `kore-plugin-site/settings.go:36-43` 注释「config.json > 环境变量 > 代码默认值」；`loadPluginSettings()` `:87-118` 仅 `source!="file"` 时套 env；`configapi.go:127` `writePluginConfig()` 落盘 | ✅ |
| `docker ps` 检测 nginx 容器 | `kore-plugin-site/nginxdocker.go:128-159` `detectNginxContainer()` → `exec.CommandContext(ctx,"docker","ps","--format","{{.Names}} {{.Image}}")`，`firstNginxContainer` 取镜像含 `nginx` 且 `validateContainerName` 通过者 | ✅ |
| applied / status 判定 | `kore-plugin-site/apply.go:100` applied 公式；`:112` 默认 `saved_not_applied`；`:119-122` applied 时覆盖为 `applied` | ✅ |
| 首轮 `E_INVALID` 方法域契约 | `kore/internal/core/httpapi/handlers_invoke.go:81-82` `if domain,_,ok:=strings.Cut(method,"."); ok && domain!=plugin { return errf(pluginapi.E_INVALID,"方法 %q 的域与插件 %q 不一致",method,plugin) }` —— 与报告 `{"code":"E_INVALID","message":"方法 \"config.set\" 的域与插件 \"site\" 不一致"}` 逐字吻合 | ✅ |
| `site.config.set` 声明存在 | `kore-plugin-site/info.json:82` `"site.config.set": "system:admin"` | ✅ |
| dist sha256 属实 | 实算 `../kore-plugin-site/dist/site-0.9.0.tar.gz` = `781ffe8b99764ee98a802466e4c16a4fe8435138e078fa221835665a3a9850f3`，与报告第 6 行一致 | ✅ |

### ③ 清理回读当前态 — PASS

独立只读复查（复核时刻）：

- `docker ps -a --filter name=sitebench-` → 空（无残留容器）
- `docker network ls --filter name=sitebench-` → 空（无残留网络）
- `ss -ltnp | grep -E ':18990|:18991'` → 空（端口 FREE）
- `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8787/-/healthz` → `200`
- `bin/kored version` → `kored 0.1.9 / 协议 kore.plugin.v1`
- `ls -d /tmp/ksc*` → `No such file or directory`（隔离临时目录已删）
- `.tmp/site-connect-live` → 不存在

与报告步骤 6 声称完全一致，清理**属实**。

### ④ 诚实边界 — FAIL（BLOCKED 的唯一原因）

| 子项 | 判定 | 说明 |
| --- | --- | --- |
| 首轮两处失败如实留痕且判定非产品缺陷 | PASS | 报告 §2 逐条贴出①onboarding `.kore-onboard-backdrop` 拦截（`locator.click: Timeout 30000ms exceeded` → `.kore-onboard-skip` 修复）②`config.set` 方法域 `E_INVALID` 原文（→ `site.config.set` 修复），并明确「两处都是 harness/环境问题，**不是被测产品缺陷**」。 |
| 不作超越断言 | PASS | 全文无「全面超越竞品」「所有发行版都通」等夸大表述；`grep` 关键词「超越/竞品/全面/所有」均 0 命中。 |
| 未做可选对照如实标注 | **FAIL** | `task-386` 步骤 6 要求「可选对照：停掉容器再 `site.list`，如实记录……」；报告步骤 6 实为清理，全文无「停掉容器 / 停止容器 / 可选对照」任何表述，既未执行也未标注「未做」。`task-386` 诚实边界段明确「可选对照未做都要如实记」，`task-387` 第④维要求「未做可选对照如实标注」——均未落实。 |
| 适用边界（本机隔离，不外推）显式声明 | **FAIL** | `task-386` 诚实边界段要求「只证明该路径在本机隔离环境真跑通，不等于所有发行版 / 所有 nginx 容器都通」。报告 §0 仅描述隔离环境配置与 G-29 运行态边界，**未给出不外推的否定式声明**；`grep`「不代表 / 发行版 / 仅本机 / 不等于」均 0 命中。 |

说明：两处 FAIL 均为**披露缺失**，不是数据造假 —— 报告没有因此把未做的实验写成做过、也没有做出超越性结论。属可修正的文档问题。

### ⑤ git 合规 — PASS

- `git rev-parse HEAD` = `30467da`；`git show --stat 30467da` 显示**精确单文件 148 insertions**（`kore/.agents/verify/site-connect-container-live.md`），无其他文件。
- commit message：`[agent:site-connect-live] docs(verify): Round 67 site 连接已检测容器真机复跑 PASS 证据`，含 `Signed-off-by: pengtang1024@qq.com`（DCO `-s` 合规），agent 前缀合规。
- `git status --short` 中他人 dirty 原样保留：`M scripts/usability-pending.txt`，多个 `?? .agents/verify/*.md`、`?? .agents/.agents/`、`?? .gocache-kore-014..017/`、`?? data/`、`?? dist/` —— 实现者未触碰，符合 G-12。
- 未 push：`git rev-list --left-right --count origin/main...HEAD` = `0 1`（落后 0 / 领先 1），提交停在 local。

### ⑥ 门禁复跑 — PASS

- `bash scripts/secret-check.sh .agents/verify/site-connect-container-live.md` → `secret-check: 0 FAIL / 0 处匹配（占位写法 / grep 正则模式均合规，0 WARN）`，rc=0。
- `git diff --check` → 无输出，rc=0。
- go 隔离 cache：本轮为纯文档复核，未改动任何 Go 源码 / 测试，故未触发 go 构建；按任务约束「go 用隔离 cache」在此无适用对象，如实记录。

## 复验结论与建议

- **总评：BLOCKED**（唯一原因：第④维诚实边界的两处披露缺失）。
- 无数字编造、无清理不实、无夸大断言、无源码冲突；①②③⑤⑥ 五维均 PASS。
- 修正建议（交回原 owner `site-connect-live`，本报告不代改他人文件）：
  1. 在报告中补一句适用边界：「本结论只证明该路径在本机隔离环境（nginx:alpine 容器）真跑通，不代表所有发行版 / 所有 nginx 容器都通，不作全面超越竞品断言。」
  2. 在报告中补一句可选对照说明：「`task-386` 步骤 6 的可选对照（停容器后 `site.list`）本轮未执行，故未留该类证据；不影响主链路结论。」
  补这两句后无需重跑任何实验，本复核可转 PASS。

---
复核者：`site-connect-verifier`（独立 verifier，G-09）｜G-09 角色不可兼任：本复核与实现者 `site-connect-live` 完全独立。

## 终态复验（2026-11-29，回派补披露后）

> 本节为追加复验记录，**不改写上方原六维结论与 BLOCKED 判定历史**；上方内容按复核当时事实保留。

- 复验触发：implementer `site-connect-live` 追加 commit `d91a49c20218c9af44b0500315995abf83ae1e17`（`[agent:site-connect-live] docs(verify): 补充适用边界与未做对照披露`）。
- 只读核对 `git show --stat d91a49c`：单文件 +5 insertions（`.agents/verify/site-connect-container-live.md`），无其它改动，含 `Signed-off-by`。
- 回读报告 `:150-153` 新增「## 4. 诚实边界与未执行项」，两条披露齐备：
  - (a) 适用边界：`:152`「仅证明本机隔离环境（`nginx:alpine` + 隔离 `kored` 0.1.9）真跑通，**不代表所有发行版 / 所有 nginx 容器形态都通，不作『全面超越竞品』断言**」。
  - (b) 未执行项：`:153`「任务卡步骤 6 的可选对照（停容器后再 `site.list`）本轮未执行；如实标注，不夸大结论」。
- 判定：第④维 BLOCKED 的两处根因均已消除；**④由 FAIL 转 PASS**，最终结论由 BLOCKED **转 PASS**。①②③⑤⑥ 五维事实层面无变化，仍 PASS。全程未重跑任何实验，事实数据未变。
- 复验后六维终态：①PASS ②PASS ③PASS ④PASS(补披露后) ⑤PASS ⑥PASS → **最终总评：PASS**。

复核者：`site-connect-verifier`（独立 verifier，G-09）｜终态复验仅回读补披露 commit，不复用实现者实验结论。
